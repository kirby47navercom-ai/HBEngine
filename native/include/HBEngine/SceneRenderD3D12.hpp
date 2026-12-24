#pragma once
// D3D12 port: SceneRenderer's own scene VS/PS on real D3D12 command lists.
// Phase 2: meshes, material constants, six material maps with sampler keys, lights, blend/depth/cull,
// viewport and scissor. Phase 3-1: shadow maps, instancing/shot positions, skinning/morphs, light tiles.
// Phase 3-2: reflection probe capture/filter (SceneProbes kernels), local probe bindings, sky HDRI,
// global probe atlas (SceneProbeAtlas packing/padding), baked lightmaps.
// Phase 3-3a: HDR scene target, bloom, post composite (grade/vignette/lens/bokeh/occlusion/exposure/LUT/FXAA),
// transmission capture, GPU mip generation. Phase 3-3b: screen effects (ScreenEffectsPass Resolve kernels: path/GI/SSR/
// SSGI/AO/TAA/motion blur/denoise/caustics), Hi-Z, MRT surface targets, motion vectors.
// Phase 3-4a: material node programs (graph PS, surface PS, shadow PS), dynamic mesh streams, viewport clear.
// Phase 3-4b: 2D render-target textures (RGBA8 + D24S8 stencil), begin2D/end2D offscreen modes 1..6, Bindings2D
// (b1 settings, t31..t38 maps, s13..s15), 2D array cookies. Phase 3-4c: GPU particles (Particles step/clear kernels,
// ParticleRenderer compaction, bitonic sort, indirect draw). Phase 4 prep: self-managed frames, window present/resize,
// GPU timestamps, texture region / ray-scene row updates, explicit mip levels. Still D3D11-only: particle emit/interact.
#include "SceneRender.hpp"
#include "D3D12Direct.hpp"
#include "RayTracingD3D12.hpp"
#include "TemporalUpscaler.hpp"
#include "D3D12Particles.hpp"
#include "TextureCompression.hpp"
#include "DenseMesh.hpp"
#if defined(_WIN32) && !defined(HB_COMPUTE_UNAVAILABLE)
#include <d3d11shader.h>
#include <map>
#include <future>
#include <chrono>

namespace hb::gpu::d3d12 {
// Root signature and null-filled descriptor tables built from shader reflection:
// one root CBV per cbuffer, one SRV table (t0..), one UAV table (u0..), static samplers.
class ReflectedLayout {
public:
    struct Srv {D3D12_SRV_DIMENSION dimension=D3D12_SRV_DIMENSION_TEXTURE2D;UINT stride=0;bool raw=false;};
    struct Uav {D3D12_UAV_DIMENSION dimension=D3D12_UAV_DIMENSION_TEXTURE2D;UINT stride=0;bool raw=false;};
    std::map<UINT,UINT> cbuffers;std::vector<Srv> srvs;std::vector<Uav> uavs;UINT samplers=0;Com<ID3D12RootSignature> root;UINT srvRoot=0,uavRoot=0;
    void reflect(const std::vector<unsigned char>& code){
        static const GUID id{0x8d536ca1,0x0cca,0x4956,{0xa8,0x37,0x78,0x69,0x63,0x75,0x55,0x84}};// d3dcompiler_47 IID_ID3D11ShaderReflection
        const auto reflectShader=detail::libraries().symbol<decltype(&D3DReflect)>(detail::libraries().compiler,"D3DReflect");
        Com<ID3D11ShaderReflection> r;check(reflectShader(code.data(),code.size(),id,reinterpret_cast<void**>(&r.p)),"Direct3D12 shader reflection");
        D3D11_SHADER_DESC desc{};check(r->GetDesc(&desc),"Direct3D12 shader description");
        for(UINT i=0;i<desc.BoundResources;i++){D3D11_SHADER_INPUT_BIND_DESC b{};check(r->GetResourceBindingDesc(i,&b),"Direct3D12 shader binding");const UINT end=b.BindPoint+b.BindCount;
            switch(b.Type){
            case D3D_SIT_CBUFFER:{D3D11_SHADER_BUFFER_DESC c{};check(r->GetConstantBufferByName(b.Name)->GetDesc(&c),"Direct3D12 constant buffer");auto& size=cbuffers[b.BindPoint];size=std::max(size,c.Size);break;}
            case D3D_SIT_SAMPLER:samplers=std::max(samplers,end);break;
            case D3D_SIT_TEXTURE:case D3D_SIT_STRUCTURED:case D3D_SIT_BYTEADDRESS:if(srvs.size()<end)srvs.resize(end);for(UINT k=b.BindPoint;k<end;k++){auto& v=srvs[k];v.raw=b.Type==D3D_SIT_BYTEADDRESS;v.stride=b.Type==D3D_SIT_STRUCTURED?b.NumSamples:0;v.dimension=b.Type==D3D_SIT_TEXTURE&&b.Dimension!=D3D_SRV_DIMENSION_BUFFER?static_cast<D3D12_SRV_DIMENSION>(b.Dimension):D3D12_SRV_DIMENSION_BUFFER;}break;
            case D3D_SIT_UAV_RWTYPED:case D3D_SIT_UAV_RWSTRUCTURED:case D3D_SIT_UAV_RWBYTEADDRESS:if(uavs.size()<end)uavs.resize(end);for(UINT k=b.BindPoint;k<end;k++){auto& v=uavs[k];v.raw=b.Type==D3D_SIT_UAV_RWBYTEADDRESS;v.stride=b.Type==D3D_SIT_UAV_RWSTRUCTURED?b.NumSamples:0;v.dimension=b.Type==D3D_SIT_UAV_RWTYPED&&b.Dimension!=D3D_SRV_DIMENSION_BUFFER?static_cast<D3D12_UAV_DIMENSION>(b.Dimension):D3D12_UAV_DIMENSION_BUFFER;}break;
            default:throw std::runtime_error("Direct3D12 shader uses an unsupported binding");}
        }
    }
    // Every reflected sampler register must be covered by staticSamplers (register = index).
    void build(Device& gpu,std::vector<D3D12_STATIC_SAMPLER_DESC> staticSamplers,bool inputLayout=false){
        if(staticSamplers.size()<samplers){throw std::runtime_error("Direct3D12 reflected sampler without a static sampler");}
        staticSamplers.resize(samplers);
        for(UINT i=0;i<samplers;i++){staticSamplers[i].ShaderRegister=i;staticSamplers[i].ShaderVisibility=D3D12_SHADER_VISIBILITY_ALL;}
        std::vector<D3D12_ROOT_PARAMETER> params;for(const auto& c:cbuffers){D3D12_ROOT_PARAMETER p{};p.ParameterType=D3D12_ROOT_PARAMETER_TYPE_CBV;p.Descriptor={c.first,0};p.ShaderVisibility=D3D12_SHADER_VISIBILITY_ALL;params.push_back(p);}
        const D3D12_DESCRIPTOR_RANGE srv{D3D12_DESCRIPTOR_RANGE_TYPE_SRV,UINT(srvs.size()),0,0,0},uav{D3D12_DESCRIPTOR_RANGE_TYPE_UAV,UINT(uavs.size()),0,0,0};
        D3D12_ROOT_PARAMETER table{};table.ParameterType=D3D12_ROOT_PARAMETER_TYPE_DESCRIPTOR_TABLE;table.ShaderVisibility=D3D12_SHADER_VISIBILITY_ALL;
        if(!srvs.empty()){table.DescriptorTable={1,&srv};srvRoot=UINT(params.size());params.push_back(table);}
        if(!uavs.empty()){table.DescriptorTable={1,&uav};uavRoot=UINT(params.size());params.push_back(table);}
        D3D12_ROOT_SIGNATURE_DESC rd{};rd.NumParameters=UINT(params.size());rd.pParameters=params.data();rd.NumStaticSamplers=samplers;rd.pStaticSamplers=staticSamplers.data();rd.Flags=inputLayout?D3D12_ROOT_SIGNATURE_FLAG_ALLOW_INPUT_ASSEMBLER_INPUT_LAYOUT:D3D12_ROOT_SIGNATURE_FLAG_NONE;root=gpu.rootSignature(rd);
    }
    static D3D12_SHADER_RESOURCE_VIEW_DESC nullSrv(const Srv& s){
        D3D12_SHADER_RESOURCE_VIEW_DESC v{};v.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;v.ViewDimension=s.dimension;v.Format=DXGI_FORMAT_R8G8B8A8_UNORM;
        switch(s.dimension){
        case D3D12_SRV_DIMENSION_BUFFER:v.Format=s.raw?DXGI_FORMAT_R32_TYPELESS:s.stride?DXGI_FORMAT_UNKNOWN:DXGI_FORMAT_R32G32B32A32_FLOAT;v.Buffer.NumElements=1;v.Buffer.StructureByteStride=s.stride;v.Buffer.Flags=s.raw?D3D12_BUFFER_SRV_FLAG_RAW:D3D12_BUFFER_SRV_FLAG_NONE;break;
        case D3D12_SRV_DIMENSION_TEXTURE2D:v.Texture2D.MipLevels=1;break;
        case D3D12_SRV_DIMENSION_TEXTURE2DARRAY:v.Texture2DArray.MipLevels=1;v.Texture2DArray.ArraySize=1;break;
        case D3D12_SRV_DIMENSION_TEXTURE3D:v.Texture3D.MipLevels=1;break;
        case D3D12_SRV_DIMENSION_TEXTURECUBE:v.TextureCube.MipLevels=1;break;
        case D3D12_SRV_DIMENSION_TEXTURECUBEARRAY:v.TextureCubeArray.MipLevels=1;v.TextureCubeArray.NumCubes=1;break;
        default:throw std::runtime_error("Direct3D12 shader resource dimension unsupported");}
        return v;
    }
    static D3D12_UNORDERED_ACCESS_VIEW_DESC nullUav(const Uav& u){
        D3D12_UNORDERED_ACCESS_VIEW_DESC v{};v.ViewDimension=u.dimension;v.Format=DXGI_FORMAT_R32G32B32A32_FLOAT;
        switch(u.dimension){
        case D3D12_UAV_DIMENSION_BUFFER:v.Format=u.raw?DXGI_FORMAT_R32_TYPELESS:u.stride?DXGI_FORMAT_UNKNOWN:DXGI_FORMAT_R32_FLOAT;v.Buffer.NumElements=1;v.Buffer.StructureByteStride=u.stride;v.Buffer.Flags=u.raw?D3D12_BUFFER_UAV_FLAG_RAW:D3D12_BUFFER_UAV_FLAG_NONE;break;
        case D3D12_UAV_DIMENSION_TEXTURE2DARRAY:v.Texture2DArray.ArraySize=1;break;
        case D3D12_UAV_DIMENSION_TEXTURE3D:v.Texture3D.WSize=1;break;
        case D3D12_UAV_DIMENSION_TEXTURE2D:break;
        default:throw std::runtime_error("Direct3D12 unordered access dimension unsupported");}
        return v;
    }
    DescriptorTable srvTable(Device& gpu)const{auto t=gpu.table(UINT(srvs.size()));for(UINT i=0;i<srvs.size();i++){const auto v=nullSrv(srvs[i]);gpu.device->CreateShaderResourceView(nullptr,&v,t.cpuAt(i));}return t;}
    DescriptorTable uavTable(Device& gpu)const{auto t=gpu.table(UINT(uavs.size()));for(UINT i=0;i<uavs.size();i++){const auto v=nullUav(uavs[i]);gpu.device->CreateUnorderedAccessView(nullptr,nullptr,&v,t.cpuAt(i));}return t;}
    // cbvs: register -> address; missing registers get a zero-filled upload.
    void apply(Device& gpu,bool compute,const std::map<UINT,D3D12_GPU_VIRTUAL_ADDRESS>& cbvs,const DescriptorTable* srvTableValue,const DescriptorTable* uavTableValue)const{
        auto* list=gpu.list.p;if(compute)list->SetComputeRootSignature(root.p);else list->SetGraphicsRootSignature(root.p);UINT index=0;
        for(const auto& c:cbuffers){auto found=cbvs.find(c.first);D3D12_GPU_VIRTUAL_ADDRESS at;if(found!=cbvs.end())at=found->second;else{auto u=gpu.upload(c.second,256);std::memset(u.cpu,0,c.second);at=u.gpu;}if(compute)list->SetComputeRootConstantBufferView(index++,at);else list->SetGraphicsRootConstantBufferView(index++,at);}
        if(srvTableValue){if(compute)list->SetComputeRootDescriptorTable(srvRoot,srvTableValue->gpu);else list->SetGraphicsRootDescriptorTable(srvRoot,srvTableValue->gpu);}
        if(uavTableValue){if(compute)list->SetComputeRootDescriptorTable(uavRoot,uavTableValue->gpu);else list->SetGraphicsRootDescriptorTable(uavRoot,uavTableValue->gpu);}
    }
    static D3D12_STATIC_SAMPLER_DESC linearClamp(){D3D12_STATIC_SAMPLER_DESC s{};s.Filter=D3D12_FILTER_MIN_MAG_MIP_LINEAR;s.AddressU=s.AddressV=s.AddressW=D3D12_TEXTURE_ADDRESS_MODE_CLAMP;s.MaxLOD=D3D12_FLOAT32_MAX;s.ComparisonFunc=D3D12_COMPARISON_FUNC_NEVER;return s;}
};

// Same 2x2 linear downsample as D3D11 GenerateMips; sRGB levels are written through a UNORM view.
inline constexpr const char* mipShader=R"HLSL(
cbuffer Mip:register(b0){uint4 info;};Texture2D<float4> source:register(t0);RWTexture2D<float4> destination:register(u0);SamplerState linearClamp:register(s0);
float3 toSrgb(float3 v){return lerp(12.92*v,1.055*pow(max(v,0),1.0/2.4)-.055,step(.0031308,v));}
[numthreads(8,8,1)]void Down(uint3 id:SV_DispatchThreadID){if(any(id.xy>=info.xy))return;float4 c=source.SampleLevel(linearClamp,(id.xy+.5)/float2(info.xy),0);destination[id.xy]=info.z?float4(toSrgb(c.rgb),c.a):c;}
)HLSL";

}
#include "VolumetricFog.hpp"
namespace hb::gpu::d3d12 {
// A headset (native/desktop/VRSession.hpp). eye: a finished camera view, true when it is one of the two eyes; ui is the game
// UI image. compose: both eyes are in image. mirror: draws the picture for the desktop window. submitted: work is on the queue.
struct StereoTarget {
    virtual ~StereoTarget()=default;virtual bool eye(Device&,const std::string& view,Texture& image,Texture& depth,Texture* ui)=0;
    virtual void compose(Device&,Texture& image)=0;virtual void mirror(Device&,Texture& image,Texture& target,UINT width,UINT height)=0;virtual void submitted()=0;
};
class SceneMeshRenderer {
public:
    struct Mesh {Buffer vertices,indices,uv1;UINT count=0,vertexCount=0;std::uint64_t serial=0,revision=0;std::vector<SceneVertex> streamVertices;std::shared_ptr<DenseClusters> dense;
        std::uint64_t bufferBytes()const{return vertices.size+indices.size+uv1.size+(dense&&dense.use_count()==1?dense->bytes():0);}std::uint64_t cpuBytes()const{return std::uint64_t(streamVertices.capacity())*sizeof(SceneVertex);}};
    // Node material: graph PS (single target), surface PS (screen-effect MRT), shadow PS, float parameters in t7.
    struct Program {std::vector<unsigned char> ps,surface,shadow;Buffer parameters;std::vector<float> current;
        std::array<std::shared_ptr<detail::ShaderPreparationQueue::Job>,3> preparation{};
        std::shared_ptr<const std::string> preparationBase,preparationSurface;
        mutable std::array<Com<ID3D12PipelineState>,144> pipelines;mutable std::map<UINT,Com<ID3D12PipelineState>> surfacePipelines;mutable std::array<Com<ID3D12PipelineState>,12> shadowPipelines;mutable std::map<UINT,Com<ID3D12PipelineState>> pipelines2D;
        bool ready()const{return !ps.empty()&&!surface.empty()&&!shadow.empty();}
        SceneProgramPreparation::Info preparationInfo()const{
            using Status=detail::ShaderPreparationQueue::Status;
            SceneProgramPreparation::Info info;info.ready=ready();info.pending=!info.ready;
            const auto stage=[&](std::size_t i,bool adopted){
                if(adopted)return 3u;
                if(!preparation[i])return 1u;
                switch(preparation[i]->status.load(std::memory_order_acquire)){
                    case Status::failed:info.error=preparation[i]->error;return 4u;
                    case Status::ready:return 3u;
                    case Status::compiling:return 2u;
                    default:return 1u;
                }
            };
            const auto base=stage(0,!ps.empty()),mrt=stage(2,!surface.empty());
            info.stages={base==4||mrt==4?4u:std::min(base,mrt),stage(1,!shadow.empty())};
            info.pending=info.pending&&info.error.empty();return info;
        }};
    struct TextureRegion {std::uint32_t level,x,y,z,width,height,depth;std::vector<std::uint8_t> rgba;};
    struct OverlayRegion {std::uint32_t x,y,width,height;};
    struct RayScenePatch {std::uint32_t row,rows;std::vector<std::uint8_t> bytes;};
    struct TextureMipLevel {std::uint32_t width=0,height=0;std::vector<std::uint8_t> rgba;std::uint32_t layers=1;};
    struct Texture : d3d12::Texture {D3D12_CPU_DESCRIPTOR_HANDLE srv{};UINT mips=1;bool generatedMips=false;Resource stencil;D3D12_CPU_DESCRIPTOR_HANDLE stencilView{};bool renderTarget()const{return rtv.ptr!=0;}
        // GPU bytes from the resource description (every mip, layer and slice).
        std::uint64_t storageBytes()const{if(!value.p)return 0;const auto d=value->GetDesc();std::uint64_t texel=4;switch(d.Format){case DXGI_FORMAT_R32G32B32A32_FLOAT:case DXGI_FORMAT_R32G32B32A32_TYPELESS:texel=16;break;case DXGI_FORMAT_R16G16B16A16_FLOAT:case DXGI_FORMAT_R16G16B16A16_TYPELESS:case DXGI_FORMAT_R32G32_FLOAT:texel=8;break;default:break;}
            const bool volume=d.Dimension==D3D12_RESOURCE_DIMENSION_TEXTURE3D;std::uint64_t bytes=0;for(UINT level=0;level<d.MipLevels;level++)bytes+=std::max<std::uint64_t>(1,d.Width>>level)*std::max(1u,d.Height>>level)*(volume?std::max(1u,UINT(d.DepthOrArraySize)>>level):d.DepthOrArraySize)*texel;return bytes+(stencil.value.p?std::uint64_t(width)*height*4:0);}};
    struct VideoLayer {const Texture* texture=nullptr;std::array<float,4> rect{0,0,1,1};int fit=1;bool above=false;}; // fit: 0 fill, 1 contain, 2 cover; above: over the UI too
    struct Bindings2D {Scene2D settings;std::array<const Texture*,8> maps{};std::uint32_t maskSampling=16;};
    // Particle pools live in d3d12::Particles (D3D12Particles.hpp).
    using Particles=d3d12::Particles;
    struct Instances {Buffer data,previous;std::vector<Matrix> previousValues;UINT capacity=0,count=0,stride=sizeof(SceneInstance);bool mirrored=false;std::vector<std::array<float,12>> rayRows;std::uint64_t bytes()const{return data.size+previous.size;}
        bool positionsOnly()const{return stride==16;}std::uint32_t capacityCount()const{return capacity;}};
    struct Deformation {Buffer skin,morph,pose,previousPose;std::uint32_t vertexCount=0,boneCount=0,morphCount=0,poseBytes=0;std::uint64_t serial=0,revision=0;std::vector<float> current,previous;std::uint64_t bytes()const{return skin.size+morph.size+pose.size+previousPose.size;}};
    // HDR cube capture (R16G16B16A16F), prefiltered mip chain, 9 SH irradiance coefficients.
    struct Probe {d3d12::Texture capture,filtered,depth;Buffer coefficients;std::array<D3D12_CPU_DESCRIPTOR_HANDLE,6> faces{};D3D12_CPU_DESCRIPTOR_HANDLE source{},view{},irradiance{};UINT size=0,mips=0;bool ready=false;std::uint64_t identity=0,revision=0;
        bool available()const{return ready;}
        std::uint64_t storageBytes()const{std::uint64_t pixels=0;for(UINT s=size;s;s/=2)pixels+=std::uint64_t(s)*s;return size?std::uint64_t(size)*size*52+pixels*48+9*16:0;}};
    struct ProbeBinding {const Probe* resource=nullptr;ProbeSettings settings;};
private:
    static constexpr D3D12_RESOURCE_STATES readable=D3D12_RESOURCE_STATE_NON_PIXEL_SHADER_RESOURCE|D3D12_RESOURCE_STATE_PIXEL_SHADER_RESOURCE;
    d3d12::Texture overlay;
    Com<ID3D12RootSignature> overlayRoot;
    Com<ID3D12PipelineState> overlayPipeline;
    std::uint64_t overlayDraws_=0,overlayUploadBytes_=0;
    // Display pass: render scale (upscale or supersampling), display gamma/brightness and HDR output. Without any of them
    // the frame is a plain copy. The UI overlay is drawn after scaling at window size.
    UINT outputWidth=0,outputHeight=0;float upscaleSharpness=.4f,displayGamma=1,displayBrightness=1,displayColorblind=0,hdrPaper=2.5f,hdrPeak=1;bool hdrRequested=false,hdrActive=false;std::uint64_t upscales_=0;
    Com<ID3D12RootSignature> displayRoot;std::map<DXGI_FORMAT,Com<ID3D12PipelineState>> displayPipelines;d3d12::Texture displayImage;
    bool scaledOutput()const{return swapchain&&outputWidth&&(outputWidth!=surfaceWidth||outputHeight!=surfaceHeight);}
    void displayPass(d3d12::Texture& source,UINT sourceWidth,UINT sourceHeight,d3d12::Texture& target,UINT targetWidth,UINT targetHeight,std::array<float,4> options){
        auto& pipeline=displayPipelines[target.format];
        if(!pipeline.p){
            static constexpr auto code=R"hlsl(
Texture2D<float4> src : register(t0);
cbuffer Display : register(b0) { float4 size; float4 options; float4 hdr; };
float4 VS(uint id : SV_VertexID) : SV_Position {
    float2 p = float2((id << 1) & 2, id & 2);
    return float4(p * float2(2,-2) + float2(-1,1), 0, 1);
}
float3 L(int2 p) { return src.Load(int3(clamp(p, int2(0,0), int2(size.xy) - 1), 0)).rgb; }
float W(float x) { x = abs(x); return x < 1 ? (1.5 * x - 2.5) * x * x + 1 : x < 2 ? ((-.5 * x + 2.5) * x - 4) * x + 2 : 0; }
float3 toLinear(float3 c) { return c <= .04045 ? c / 12.92 : pow((c + .055) / 1.055, 2.4); }
// Colorblind correction (daltonize): simulate the deficiency, then move the lost difference into channels still seen.
float3 daltonize(float3 c, float mode) {
    float3x3 sim = mode < 1.5 ? float3x3(.567,.433,0, .558,.442,0, 0,.242,.758) : mode < 2.5 ? float3x3(.625,.375,0, .7,.3,0, 0,.3,.7) : float3x3(.95,.05,0, 0,.433,.567, 0,.475,.525);
    float3 e = c - mul(sim, c);
    return saturate(c + float3(0, e.r * .7 + e.g, e.r * .7 + e.b));
}
float4 PS(float4 pixel : SV_Position) : SV_Target {
    float3 color;
    float2 ratio = size.xy / size.zw;
    if (ratio.x > 1.001 || ratio.y > 1.001) {
        // Supersampling: average every source texel under this output pixel.
        float2 start = (pixel.xy - .5) * ratio; int2 n = int2(ceil(ratio - .001)), at = int2(start);
        float3 sum = 0;
        [unroll] for (int j = 0; j < 4; j++) [unroll] for (int i = 0; i < 4; i++) if (i < n.x && j < n.y) sum += L(at + int2(i, j));
        color = sum / (n.x * n.y);
    } else {
        float2 s = pixel.xy * ratio - .5, f = s - floor(s);
        int2 b = int2(floor(s));
        float3 sum = 0; float total = 0;
        [unroll] for (int j = -1; j <= 2; j++) { float wy = W(j - f.y); [unroll] for (int i = -1; i <= 2; i++) { float w = W(i - f.x) * wy; sum += L(b + int2(i, j)) * w; total += w; } }
        float3 a = L(b), c = L(b + int2(1,0)), d = L(b + int2(0,1)), e = L(b + int2(1,1));
        float3 lo = min(min(a, c), min(d, e)), hi = max(max(a, c), max(d, e));
        color = clamp(sum / total, lo, hi);
        float3 amount = options.x * saturate(min(lo, 1 - hi) / max(hi, 1e-4));
        color += (color - (a + c + d + e) * .25) * amount;
    }
    color = pow(saturate(color), 1 / options.y) * options.z;
    if (hdr.z > .5) color = daltonize(saturate(color), hdr.z);
    if (options.w > .5) {
        // scRGB (1.0 = 80 nits): SDR white at paper white, near-white expanded toward the display peak.
        float3 lin = toLinear(saturate(color)); float l = dot(lin, float3(.2126, .7152, .0722));
        return float4(lin * hdr.x * (1 + (hdr.y - 1) * pow(saturate((l - .8) / .2), 2)), 1);
    }
    return float4(saturate(color), 1);
}
)hlsl";
            if(!displayRoot.p){
                D3D12_DESCRIPTOR_RANGE range{D3D12_DESCRIPTOR_RANGE_TYPE_SRV,1,0,0,0};
                D3D12_ROOT_PARAMETER params[2]{};params[0].ParameterType=D3D12_ROOT_PARAMETER_TYPE_DESCRIPTOR_TABLE;params[0].DescriptorTable={1,&range};params[0].ShaderVisibility=D3D12_SHADER_VISIBILITY_PIXEL;
                params[1].ParameterType=D3D12_ROOT_PARAMETER_TYPE_32BIT_CONSTANTS;params[1].Constants={0,0,12};params[1].ShaderVisibility=D3D12_SHADER_VISIBILITY_PIXEL;
                D3D12_ROOT_SIGNATURE_DESC rootDesc{};rootDesc.NumParameters=2;rootDesc.pParameters=params;displayRoot=gpu.rootSignature(rootDesc);
            }
            const auto vs=Device::shader(code,"HBDisplay","VS","vs_5_0"),ps=Device::shader(code,"HBDisplay","PS","ps_5_0");
            auto desc=Device::defaults(displayRoot.p,vs,ps,target.format);desc.RasterizerState.CullMode=D3D12_CULL_MODE_NONE;desc.DepthStencilState.DepthEnable=FALSE;desc.DSVFormat=DXGI_FORMAT_UNKNOWN;
            pipeline=gpu.pipeline(desc);
        }
        auto table=gpu.table(1);gpu.device->CreateShaderResourceView(source.get(),nullptr,table.cpuAt(0));gpu.transition(source,readable);gpu.transition(target,D3D12_RESOURCE_STATE_RENDER_TARGET);
        const float constants[12]={float(sourceWidth),float(sourceHeight),float(targetWidth),float(targetHeight),options[0],options[1],options[2],options[3],hdrPaper,hdrPeak,displayColorblind,0};
        auto* list=gpu.list.p;const D3D12_VIEWPORT viewport{0,0,float(targetWidth),float(targetHeight),0,1};const D3D12_RECT scissor{0,0,LONG(targetWidth),LONG(targetHeight)};
        list->RSSetViewports(1,&viewport);list->RSSetScissorRects(1,&scissor);list->OMSetRenderTargets(1,&target.rtv,FALSE,nullptr);
        list->SetGraphicsRootSignature(displayRoot.p);list->SetGraphicsRootDescriptorTable(0,table.gpu);list->SetGraphicsRoot32BitConstants(1,12,constants,0);
        list->SetPipelineState(pipeline.p);list->IASetPrimitiveTopology(D3D_PRIMITIVE_TOPOLOGY_TRIANGLELIST);list->DrawInstanced(3,1,0,0);
        if(sourceWidth!=targetWidth||sourceHeight!=targetHeight)++upscales_;
    }
    // Screen fracture: the presented frame (with the UI overlay) is copied once per id; animate draws it as 288 triangle shards.
    int fracturePhase=0;std::uint64_t fractureId=0,fractureCaptured=0,fractureCopies_=0;float fractureTime=0;d3d12::Texture fractureImage;Com<ID3D12RootSignature> fractureRoot;Com<ID3D12PipelineState> fracturePipeline;
    void releaseFracture(){if(fractureImage.value.p)gpu.release(fractureImage);fractureImage={};fractureCaptured=0;}
    void fracturePass(){
        if(!fracturePhase){if(fractureImage.value.p)releaseFracture();return;}
        if(fractureImage.value.p&&(fractureImage.width!=surfaceWidth||fractureImage.height!=surfaceHeight))releaseFracture();
        if(fractureCaptured!=fractureId){
            if(!fractureImage.value.p)fractureImage=gpu.renderTarget(surfaceWidth,surfaceHeight,color.format);
            gpu.transition(color,D3D12_RESOURCE_STATE_COPY_SOURCE);gpu.transition(fractureImage,D3D12_RESOURCE_STATE_COPY_DEST);gpu.list->CopyResource(fractureImage.get(),color.get());gpu.transition(color,D3D12_RESOURCE_STATE_RENDER_TARGET);
            drawOverlay(fractureImage,surfaceWidth,surfaceHeight);fractureCaptured=fractureId;++fractureCopies_;
        }
        if(fracturePhase!=2)return;
        if(!fracturePipeline.p){
            static constexpr auto code=R"hlsl(
Texture2D<float4> src : register(t0);
cbuffer Fracture : register(b0) { float4 info; };
struct O { float4 p : SV_Position; float2 uv : TEXCOORD; };
float N(uint n) { n = (n ^ 61u) ^ (n >> 16); n *= 9u; n ^= n >> 4; n *= 0x27d4eb2du; n ^= n >> 15; return float(n & 65535u) / 65535.0; }
float2 G(int x, int y) { float jx = (x == 0 || x == 16) ? 0 : (N(uint(x + y * 31)) - .5) * .6, jy = (y == 0 || y == 9) ? 0 : (N(uint(x * 71 + y)) - .5) * .6; return float2((x + jx) / 16.0, (y + jy) / 9.0); }
O VS(uint id : SV_VertexID) {
    uint tri = id / 3, k = id % 3, cell = tri / 2, lower = tri % 2; int x = int(cell % 16), y = int(cell / 16);
    float2 a = G(x, y), b = lower ? G(x + 1, y + 1) : G(x + 1, y), c = lower ? G(x, y + 1) : G(x + 1, y + 1), m = (a + b + c) / 3;
    uint index = tri + 1; float r = N(index * 17), delay = r * .1, q = saturate((info.x - delay) / (1 - delay)), angle = (r - .5) * q * 8, cs = cos(angle), sn = sin(angle), scale = 1 - q * .85;
    float dx = (m.x - .5) * (q * 1.8 + q * q * 2) + (N(index * 41) - .5) * q * .7, dy = (m.y - .5) * q * 1.5 + q * q * (1.2 + r * 2);
    float2 p = k == 0 ? a : k == 1 ? b : c; float px = (p.x - m.x) * info.y, py = p.y - m.y;
    O o; o.p = float4(2 * (m.x + dx + (px * cs - py * sn) * scale / info.y) - 1, 1 - 2 * (m.y + dy + (px * sn + py * cs) * scale), 0, 1); o.uv = p; return o;
}
float4 PS(O i) : SV_Target { return src.Load(int3(min(int2(i.uv * info.zw), int2(info.zw) - 1), 0)); }
)hlsl";
            const D3D12_DESCRIPTOR_RANGE range{D3D12_DESCRIPTOR_RANGE_TYPE_SRV,1,0,0,0};
            D3D12_ROOT_PARAMETER params[2]{};params[0].ParameterType=D3D12_ROOT_PARAMETER_TYPE_DESCRIPTOR_TABLE;params[0].DescriptorTable={1,&range};params[0].ShaderVisibility=D3D12_SHADER_VISIBILITY_PIXEL;
            params[1].ParameterType=D3D12_ROOT_PARAMETER_TYPE_32BIT_CONSTANTS;params[1].Constants={0,0,4};params[1].ShaderVisibility=D3D12_SHADER_VISIBILITY_ALL;
            D3D12_ROOT_SIGNATURE_DESC rootDesc{};rootDesc.NumParameters=2;rootDesc.pParameters=params;fractureRoot=gpu.rootSignature(rootDesc);
            const auto vs=Device::shader(code,"HBScreenFracture","VS","vs_5_0"),ps=Device::shader(code,"HBScreenFracture","PS","ps_5_0");
            auto desc=Device::defaults(fractureRoot.p,vs,ps,color.format);desc.RasterizerState.CullMode=D3D12_CULL_MODE_NONE;desc.DepthStencilState.DepthEnable=FALSE;desc.DSVFormat=DXGI_FORMAT_UNKNOWN;
            fracturePipeline=gpu.pipeline(desc);
        }
        const float constants[4]={fractureTime,float(surfaceWidth)/float(surfaceHeight),float(surfaceWidth),float(surfaceHeight)};
        auto table=gpu.table(1);gpu.device->CreateShaderResourceView(fractureImage.get(),nullptr,table.cpuAt(0));gpu.transition(fractureImage,readable);gpu.transition(color,D3D12_RESOURCE_STATE_RENDER_TARGET);gpu.keep(fractureImage.get());
        auto* list=gpu.list.p;const float black[4]={0,0,0,1};list->ClearRenderTargetView(color.rtv,black,0,nullptr);
        const D3D12_VIEWPORT viewport{0,0,float(surfaceWidth),float(surfaceHeight),0,1};const D3D12_RECT scissor{0,0,LONG(surfaceWidth),LONG(surfaceHeight)};
        list->RSSetViewports(1,&viewport);list->RSSetScissorRects(1,&scissor);list->OMSetRenderTargets(1,&color.rtv,FALSE,nullptr);
        list->SetGraphicsRootSignature(fractureRoot.p);list->SetGraphicsRootDescriptorTable(0,table.gpu);list->SetGraphicsRoot32BitConstants(1,4,constants,0);
        list->SetPipelineState(fracturePipeline.p);list->IASetPrimitiveTopology(D3D_PRIMITIVE_TOPOLOGY_TRIANGLELIST);list->DrawInstanced(16*9*2*3,1,0,0);
    }
    // Video layers: decoded pictures over the finished scene, under or over the UI, letterboxed to the picture's own shape.
    std::vector<VideoLayer> videoLayers;Com<ID3D12RootSignature> videoRoot;Com<ID3D12PipelineState> videoPipeline;
    void drawVideoLayers(d3d12::Texture& target,UINT targetWidth,UINT targetHeight,bool above){
        if(std::none_of(videoLayers.begin(),videoLayers.end(),[&](const auto& layer){return layer.above==above;}))return;
        if(!videoPipeline.p){
            static constexpr auto source=R"hlsl(
Texture2D<float4> picture : register(t0);
SamplerState pictureSampler : register(s0);
cbuffer Layer : register(b0) { float4 rect; float4 scale; };
struct O { float4 p : SV_Position; float2 uv : TEXCOORD; };
O VS(uint id : SV_VertexID) {
    float2 k = float2(id & 1, id >> 1), at = rect.xy + k * rect.zw;
    O o; o.p = float4(at.x * 2 - 1, 1 - at.y * 2, 0, 1); o.uv = .5 + (k - .5) * scale.xy; return o;
}
float4 PS(O i) : SV_Target { return any(i.uv != saturate(i.uv)) ? float4(0,0,0,1) : float4(picture.SampleLevel(pictureSampler, i.uv, 0).rgb, 1); }
)hlsl";
            const D3D12_DESCRIPTOR_RANGE range{D3D12_DESCRIPTOR_RANGE_TYPE_SRV,1,0,0,0};
            D3D12_ROOT_PARAMETER params[2]{};params[0].ParameterType=D3D12_ROOT_PARAMETER_TYPE_DESCRIPTOR_TABLE;params[0].DescriptorTable={1,&range};params[0].ShaderVisibility=D3D12_SHADER_VISIBILITY_PIXEL;
            params[1].ParameterType=D3D12_ROOT_PARAMETER_TYPE_32BIT_CONSTANTS;params[1].Constants={0,0,8};params[1].ShaderVisibility=D3D12_SHADER_VISIBILITY_ALL;
            D3D12_STATIC_SAMPLER_DESC sampler{};sampler.Filter=D3D12_FILTER_MIN_MAG_LINEAR_MIP_POINT;sampler.AddressU=sampler.AddressV=sampler.AddressW=D3D12_TEXTURE_ADDRESS_MODE_CLAMP;sampler.MaxLOD=D3D12_FLOAT32_MAX;sampler.ComparisonFunc=D3D12_COMPARISON_FUNC_NEVER;sampler.ShaderVisibility=D3D12_SHADER_VISIBILITY_PIXEL;
            D3D12_ROOT_SIGNATURE_DESC rootDesc{};rootDesc.NumParameters=2;rootDesc.pParameters=params;rootDesc.NumStaticSamplers=1;rootDesc.pStaticSamplers=&sampler;videoRoot=gpu.rootSignature(rootDesc);
            const auto vs=Device::shader(source,"HBVideoLayer","VS","vs_5_0"),ps=Device::shader(source,"HBVideoLayer","PS","ps_5_0");
            auto desc=Device::defaults(videoRoot.p,vs,ps,DXGI_FORMAT_R8G8B8A8_UNORM);desc.RasterizerState.CullMode=D3D12_CULL_MODE_NONE;desc.DepthStencilState.DepthEnable=FALSE;desc.DSVFormat=DXGI_FORMAT_UNKNOWN;
            videoPipeline=gpu.pipeline(desc);
        }
        gpu.transition(target,D3D12_RESOURCE_STATE_RENDER_TARGET);auto* list=gpu.list.p;
        const D3D12_VIEWPORT viewport{0,0,float(targetWidth),float(targetHeight),0,1};const D3D12_RECT scissor{0,0,LONG(targetWidth),LONG(targetHeight)};
        for(const auto& layer:videoLayers){
            if(layer.above!=above)continue;
            const float picture=float(layer.texture->width)/float(layer.texture->height),box=layer.rect[2]*float(targetWidth)/std::max(1e-6f,layer.rect[3]*float(targetHeight)),ratio=box/picture;
            const bool wider=(ratio>1)==(layer.fit==1);const float constants[8]={layer.rect[0],layer.rect[1],layer.rect[2],layer.rect[3],layer.fit&&wider?ratio:1.f,layer.fit&&!wider?1/ratio:1.f,0,0};
            auto table=gpu.table(1);gpu.device->CreateShaderResourceView(layer.texture->get(),nullptr,table.cpuAt(0));gpu.keep(layer.texture->get());
            list->RSSetViewports(1,&viewport);list->RSSetScissorRects(1,&scissor);list->OMSetRenderTargets(1,&target.rtv,FALSE,nullptr);
            list->SetGraphicsRootSignature(videoRoot.p);list->SetGraphicsRootDescriptorTable(0,table.gpu);list->SetGraphicsRoot32BitConstants(1,8,constants,0);
            list->SetPipelineState(videoPipeline.p);list->IASetPrimitiveTopology(D3D_PRIMITIVE_TOPOLOGY_TRIANGLESTRIP);list->DrawInstanced(4,1,0,0);
        }
    }
    void drawOverlay(d3d12::Texture& target,UINT targetWidth,UINT targetHeight){
        drawVideoLayers(target,targetWidth,targetHeight,false);drawHUD(target,targetWidth,targetHeight);drawVideoLayers(target,targetWidth,targetHeight,true);
    }
    void drawHUD(d3d12::Texture& target,UINT targetWidth,UINT targetHeight){
        if(!overlay.value.p||overlay.width!=targetWidth||overlay.height!=targetHeight)return;
        if(!overlayPipeline.p){
            static constexpr auto source=R"hlsl(
Texture2D<float4> hud : register(t0);
float4 VS(uint id : SV_VertexID) : SV_Position {
    float2 p = float2((id << 1) & 2, id & 2);
    return float4(p * float2(2,-2) + float2(-1,1), 0, 1);
}
float4 PS(float4 pixel : SV_Position) : SV_Target { return hud.Load(int3(int2(pixel.xy),0)); }
)hlsl";
            const D3D12_DESCRIPTOR_RANGE range{D3D12_DESCRIPTOR_RANGE_TYPE_SRV,1,0,0,0};
            D3D12_ROOT_PARAMETER param{};param.ParameterType=D3D12_ROOT_PARAMETER_TYPE_DESCRIPTOR_TABLE;param.DescriptorTable={1,&range};param.ShaderVisibility=D3D12_SHADER_VISIBILITY_PIXEL;
            D3D12_ROOT_SIGNATURE_DESC rootDesc{};rootDesc.NumParameters=1;rootDesc.pParameters=&param;
            overlayRoot=gpu.rootSignature(rootDesc);
            const auto vs=Device::shader(source,"HBGameOverlay","VS","vs_5_0"),ps=Device::shader(source,"HBGameOverlay","PS","ps_5_0");
            auto desc=Device::defaults(overlayRoot.p,vs,ps,DXGI_FORMAT_R8G8B8A8_UNORM);
            desc.RasterizerState.CullMode=D3D12_CULL_MODE_NONE;
            desc.DepthStencilState.DepthEnable=FALSE;desc.DSVFormat=DXGI_FORMAT_UNKNOWN;
            auto& blend=desc.BlendState.RenderTarget[0];blend.BlendEnable=TRUE;
            blend.SrcBlend=D3D12_BLEND_ONE;blend.DestBlend=D3D12_BLEND_INV_SRC_ALPHA;
            blend.SrcBlendAlpha=D3D12_BLEND_ONE;blend.DestBlendAlpha=D3D12_BLEND_INV_SRC_ALPHA;
            blend.BlendOp=blend.BlendOpAlpha=D3D12_BLEND_OP_ADD;blend.LogicOp=D3D12_LOGIC_OP_NOOP;
            overlayPipeline=gpu.pipeline(desc);
        }
        auto table=gpu.table(1);
        gpu.device->CreateShaderResourceView(overlay.get(),nullptr,table.cpuAt(0));
        gpu.transition(target,D3D12_RESOURCE_STATE_RENDER_TARGET);gpu.keep(overlay.get());
        auto* list=gpu.list.p;
        const D3D12_VIEWPORT viewport{0,0,float(targetWidth),float(targetHeight),0,1};
        const D3D12_RECT scissor{0,0,LONG(targetWidth),LONG(targetHeight)};
        list->RSSetViewports(1,&viewport);list->RSSetScissorRects(1,&scissor);
        list->OMSetRenderTargets(1,&target.rtv,FALSE,nullptr);
        list->SetGraphicsRootSignature(overlayRoot.p);list->SetGraphicsRootDescriptorTable(0,table.gpu);
        list->SetPipelineState(overlayPipeline.p);list->IASetPrimitiveTopology(D3D_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
        list->DrawInstanced(3,1,0,0);++overlayDraws_;
    }
    using Constants=SceneRenderer::Constants;
    struct Slot {D3D12_SRV_DIMENSION dimension=D3D12_SRV_DIMENSION_TEXTURE2D;UINT stride=0;bool raw=false;};
    Device& gpu;UINT surfaceWidth,surfaceHeight;
    std::vector<unsigned char> vs,ps,shadowPs,surfacePs;Com<ID3D12RootSignature> root;std::array<Com<ID3D12PipelineState>,144> pipelines;std::map<UINT,Com<ID3D12PipelineState>> surfacePipelines;std::array<Com<ID3D12PipelineState>,12> shadowPipelines;
    std::map<UINT,UINT> cbuffers;std::vector<Slot> slots;UINT samplerCount=0,srvRoot=0,samplerRoot=0;
    Com<ID3D12DescriptorHeap> nulls;DescriptorPool views;
    std::map<std::vector<std::uint32_t>,D3D12_GPU_DESCRIPTOR_HANDLE> samplerTables;UINT samplerUsed=0;
    d3d12::Texture color,depth;SceneFrame frame;bool begun=false;Mesh background;
    // Window output and GPU frame timing (timestamp pair per frame in flight).
    std::unique_ptr<Swapchain> swapchain;Com<ID3D12QueryHeap> timestamps;Buffer timestampReadback;std::array<bool,FrameCount> timingPending{};bool timingOpen=false;std::optional<double> gpuMilliseconds;StageTimers stages{gpu};
    std::uint64_t compressedTextures_=0,compressedBytes_=0,draws_=0,presents_=0,uploads_=0,meshUpdates_=0,meshUpdateBytes_=0,textureRegionUpdates_=0,textureRegionUpdateBytes_=0,raySceneUpdates_=0,raySceneUpdateBytes_=0;
    std::uint64_t draws2D_=0,passes2D_=0,shadowDraws_=0,shadowPasses_=0,transmissionAllocations_=0,transmissionCopies_=0,bloomAllocations_=0,bloomDispatches_=0,bloomComposites_=0,lightTileDispatches_=0;
    std::uint64_t probeCaptures_=0,probeDispatches_=0,atlasCopies_=0,atlasUploads_=0,atlasPaddingDispatches_=0,atlasMetadataBytes_=0,particleSortPasses_=0,particleIndexAllocations_=0,particleCountReadbacks_=0,captures_=0,timedFrames_=0,constantUploads_=0;std::size_t atlasMaps_=0;Texture* active2D=nullptr;SceneFrame saved2D;std::map<UINT,Com<ID3D12PipelineState>> pipelines2D;
    // Particles: ParticleRenderer::shader VS/PS/Compact/SortInitial/SortStep, Particles::source Main/Clear.
    Com<ID3D12RootSignature> particleDrawRoot,particleComputeRoot;Com<ID3D12CommandSignature> particleDrawSignature;std::map<UINT,Com<ID3D12PipelineState>> particlePipelines;
    Com<ID3D12PipelineState> particleCompact,particleSortInitial,particleSortStep;std::vector<unsigned char> particleVS,particlePS;
    Buffer particleAlive,particleCounter,particleArguments,particleKeys;std::size_t particleCapacity=0;
    std::vector<SceneLight> lights;std::uint64_t uploaded=~std::uint64_t(0);std::map<UINT,D3D12_GPU_VIRTUAL_ADDRESS> frameBuffers;Upload lightData{};
    // Shadow array: one DSV per layer, sampled as t24 with matrices in t25.
    d3d12::Texture shadowImage;Com<ID3D12DescriptorHeap> shadowTargets;UINT dsvStride=0;D3D12_CPU_DESCRIPTOR_HANDLE shadowView{},shadowDataView{};Buffer shadowBuffer;
    std::vector<float> natureData;VolumetricFog volumetric;ID3D12Resource* fogVolume=nullptr;std::vector<SceneShadow> shadows;UINT shadowWidth=0,shadowHeight=0;int activeShadow=-1;SceneFrame shadowFrame;
    // Light tiles: SceneLightTiles' compute shader, bits in t48, settings in b3.
    Com<ID3D12RootSignature> tileRoot;Com<ID3D12PipelineState> tilePipeline;Buffer tileBits;bool tilesActive=false;SceneLightTiles::Settings tileSettings{};
    // Probe filtering: SceneProbes' Prefilter/Integrate/Diffuse/Equirect kernels, BRDF LUT in t43.
    Com<ID3D12RootSignature> probeRoot;std::array<Com<ID3D12PipelineState>,4> probeKernels;d3d12::Texture brdf;D3D12_CPU_DESCRIPTOR_HANDLE brdfView{};
    std::array<std::shared_ptr<detail::ShaderPreparationQueue::Job>,4> probePreparation;
    bool asynchronousShaders=false,probeRequested=false;
    // Asynchronous preparation: the driver may take over a second to build the first pipeline of a large pixel shader.
    // Base (non-program) pipelines are then created on a worker; until one is ready its draws are skipped and the raster
    // preparation reports pending (the bridge and the JS side refresh shadows/probes once it is ready).
    std::map<Com<ID3D12PipelineState>*,std::future<Com<ID3D12PipelineState>>> pipelineJobs;
    ID3D12PipelineState* created(Com<ID3D12PipelineState>& p,D3D12_GRAPHICS_PIPELINE_STATE_DESC d,const Program* program){
        if(program||!asynchronousShaders){p=gpu.pipeline(d);return p.p;}
        auto job=pipelineJobs.find(&p);
        if(job==pipelineJobs.end()){
            const auto bytes=[](const D3D12_SHADER_BYTECODE& b){const auto* c=static_cast<const unsigned char*>(b.pShaderBytecode);return std::vector<unsigned char>(c,c+(c?b.BytecodeLength:0));};
            Com<ID3D12RootSignature> rootRef;rootRef.p=d.pRootSignature;if(rootRef.p)rootRef.p->AddRef();Com<ID3D12Device> device;device.p=gpu.device.p;device.p->AddRef();
            job=pipelineJobs.emplace(&p,std::async(std::launch::async,[d,vs=bytes(d.VS),ps=bytes(d.PS),rootRef=std::move(rootRef),device=std::move(device)]()mutable{
                d.VS={vs.empty()?nullptr:vs.data(),vs.size()};d.PS={ps.empty()?nullptr:ps.data(),ps.size()};d.pRootSignature=rootRef.p;
                Com<ID3D12PipelineState> out;check(device->CreateGraphicsPipelineState(&d,__uuidof(ID3D12PipelineState),reinterpret_cast<void**>(&out.p)),"Direct3D12 graphics pipeline");return out;})).first;
        }
        if(job->second.wait_for(std::chrono::seconds(0))!=std::future_status::ready)return nullptr;
        p=job->second.get();pipelineJobs.erase(job);return p.p;
    }
    Probe* activeProbe=nullptr;bool probeIndirect=false;UINT probeFace=0;SceneFrame savedProbe;
    Probe skyProbe;const Texture* skySource=nullptr;std::uint32_t skySize=0;ProbeSettings skySettings{};std::uint64_t probeIdentities=0;
    // HDR scene + BloomPass port (same shaderCode, constants and level chain).
    // Previous screen positions need full floats: half floats are off by up to .6 pixels at 1280, which drifts temporal history.
    static constexpr DXGI_FORMAT motionFormat=DXGI_FORMAT_R32G32B32A32_FLOAT;
    struct Image {d3d12::Texture texture;D3D12_CPU_DESCRIPTOR_HANDLE rtv{};};
    ReflectedLayout bloomCompute,bloomGraphics,mipLayout;Com<ID3D12PipelineState> extractKernel,blurKernel,meterKernel,compositePipeline,fxaaPipeline,mipKernel;
    Image hdr,aaImage;std::vector<std::array<Image,2>> levels;std::array<Image,2> exposureImages;std::size_t exposureIndex=0;bool exposureValid=false,hdrPending=false;
    SceneBloom bloomSettings;ScenePostProcess post;std::array<float,4> postArea{};const Texture* postLookup=nullptr;
    // Transmission: HDR opaque copy with mips (t44) and depth copy (t45).
    d3d12::Texture transmissionImage,transmissionDepth;D3D12_CPU_DESCRIPTOR_HANDLE transmissionView{},transmissionDepthView{};UINT transmissionMips=0;bool transmissionReady=false;
    // Screen effects: ScreenEffectsPass sources/validation, same image set, Resolve stages 0..5, Hi-Z atlas.
    std::optional<SceneScreenEffects> screen;std::vector<RayProgram> rayPrograms;std::string raySource,rayDefines;bool raySourceReady=false;
    ReflectedLayout screenLayout,hizLayout;std::map<std::string,Com<ID3D12PipelineState>> screenKernels;Com<ID3D12PipelineState> hizKernel;
    Image surfaceNormal,surfaceAlbedo,surfaceMotion,surfaceAmbient,denoiseGuide,denoiseAux,photons,denoisePreviousGuide;std::array<Image,2> history,filtered,denoiseHistory;
    std::size_t historyIndex=0,filterIndex=0;bool historyValid=false,filterValid=false;std::array<float,4> lastFilter{},lastDenoise{},lastLens{},lastGeometryRecords{},lastEye{};std::array<float,16> lastVP{};
    std::array<std::string,6> stageVariants;
    // Multi-camera: each camera keeps its own temporal post state (exposure, TAA/denoise history), like SceneRenderer's per-camera BloomPass.
    struct CameraState {std::array<Image,2> exposure,history,denoiseHistory;Image denoisePreviousGuide;std::size_t exposureIndex=0,historyIndex=0,filterIndex=0;bool exposureValid=false,historyValid=false,filterValid=false;std::array<float,4> lastFilter{},lastDenoise{},lastLens{},lastGeometryRecords{},lastEye{};std::array<float,16> lastVP{};std::array<std::string,6> stageVariants;};
    std::map<std::string,CameraState> cameraStates;std::string activeCamera;d3d12::Texture cameraComposite;std::vector<std::string> cameraSequence;std::size_t cameraIndex=0;std::array<UINT,4> cameraRect{};std::vector<std::array<float,2>> cameraPolygon;bool cameraOverlay=false;Com<ID3D12RootSignature> cameraMaskRoot;Com<ID3D12PipelineState> cameraMaskPipeline;std::unique_ptr<DenseCulling> dense;std::size_t denseBatch=0;std::vector<Image> hizLevels;Image hizAtlas;std::array<UINT,2> hizSize{};std::array<D3D12_CPU_DESCRIPTOR_HANDLE,4> nullTargets{};
    const Texture *geometryScene=nullptr,*pathEnvironment=nullptr,*distanceField=nullptr;
    // Global probe atlas: t50 image, t51 records + spatial index, t52 SH. ponytail: any change rebuilds the whole atlas; port DX11's incremental paths if profiling asks.
    d3d12::Texture atlasImage;Buffer atlasTable,atlasSH;D3D12_CPU_DESCRIPTOR_HANDLE atlasView{},atlasTableView{},atlasSHView{};UINT atlasCount=0;bool atlasInfluence=false;
    std::vector<std::array<std::uint64_t,2>> atlasStamps;std::vector<ProbeSettings> atlasSettings;ProbeSpatialIndex atlasSpatial;Com<ID3D12RootSignature> paddingRoot;Com<ID3D12PipelineState> paddingKernel;

    void reflect(const std::vector<unsigned char>& code){
        // d3dcompiler_47's IID_ID3D11ShaderReflection.
        static const GUID id{0x8d536ca1,0x0cca,0x4956,{0xa8,0x37,0x78,0x69,0x63,0x75,0x55,0x84}};
        const auto reflectShader=detail::libraries().symbol<decltype(&D3DReflect)>(detail::libraries().compiler,"D3DReflect");
        Com<ID3D11ShaderReflection> r;check(reflectShader(code.data(),code.size(),id,reinterpret_cast<void**>(&r.p)),"Direct3D12 scene shader reflection");
        D3D11_SHADER_DESC desc{};check(r->GetDesc(&desc),"Direct3D12 scene shader description");
        for(UINT i=0;i<desc.BoundResources;i++){
            D3D11_SHADER_INPUT_BIND_DESC b{};check(r->GetResourceBindingDesc(i,&b),"Direct3D12 scene shader binding");
            if(b.Type==D3D_SIT_CBUFFER){D3D11_SHADER_BUFFER_DESC c{};check(r->GetConstantBufferByName(b.Name)->GetDesc(&c),"Direct3D12 scene constant buffer");auto& size=cbuffers[b.BindPoint];size=std::max(size,c.Size);}
            else if(b.Type==D3D_SIT_SAMPLER)samplerCount=std::max(samplerCount,b.BindPoint+b.BindCount);
            else if(b.Type==D3D_SIT_TEXTURE||b.Type==D3D_SIT_STRUCTURED||b.Type==D3D_SIT_BYTEADDRESS){
                if(slots.size()<b.BindPoint+b.BindCount)slots.resize(b.BindPoint+b.BindCount);
                for(UINT k=0;k<b.BindCount;k++){auto& s=slots[b.BindPoint+k];s.raw=b.Type==D3D_SIT_BYTEADDRESS;s.stride=b.Type==D3D_SIT_STRUCTURED?b.NumSamples:0;s.dimension=b.Type==D3D_SIT_TEXTURE&&b.Dimension!=D3D_SRV_DIMENSION_BUFFER?static_cast<D3D12_SRV_DIMENSION>(b.Dimension):D3D12_SRV_DIMENSION_BUFFER;}
            }else throw std::runtime_error("Direct3D12 scene shader uses an unsupported binding");
        }
    }
    static D3D12_SHADER_RESOURCE_VIEW_DESC nullView(const Slot& s){
        D3D12_SHADER_RESOURCE_VIEW_DESC v{};v.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;v.ViewDimension=s.dimension;v.Format=DXGI_FORMAT_R8G8B8A8_UNORM;
        switch(s.dimension){
        case D3D12_SRV_DIMENSION_BUFFER:v.Format=s.raw?DXGI_FORMAT_R32_TYPELESS:s.stride?DXGI_FORMAT_UNKNOWN:DXGI_FORMAT_R32G32B32A32_FLOAT;v.Buffer.NumElements=1;v.Buffer.StructureByteStride=s.stride;v.Buffer.Flags=s.raw?D3D12_BUFFER_SRV_FLAG_RAW:D3D12_BUFFER_SRV_FLAG_NONE;break;
        case D3D12_SRV_DIMENSION_TEXTURE2D:v.Texture2D.MipLevels=1;break;
        case D3D12_SRV_DIMENSION_TEXTURE2DARRAY:v.Texture2DArray.MipLevels=1;v.Texture2DArray.ArraySize=1;break;
        case D3D12_SRV_DIMENSION_TEXTURE3D:v.Texture3D.MipLevels=1;break;
        case D3D12_SRV_DIMENSION_TEXTURECUBE:v.TextureCube.MipLevels=1;break;
        case D3D12_SRV_DIMENSION_TEXTURECUBEARRAY:v.TextureCubeArray.MipLevels=1;v.TextureCubeArray.NumCubes=1;break;
        default:throw std::runtime_error("Direct3D12 scene shader resource dimension unsupported");
        }
        return v;
    }
    // Same sampler key encoding as SceneRenderer::samplerState.
    static D3D12_SAMPLER_DESC samplerDesc(std::uint32_t key){
        D3D12_SAMPLER_DESC s{};s.MaxLOD=D3D12_FLOAT32_MAX;s.MaxAnisotropy=1;s.ComparisonFunc=D3D12_COMPARISON_FUNC_NEVER;
        if(key>=54&&(!(key&65536u)||(key&~81919u)||(key&127u)>=54u))throw std::runtime_error("Scene sampler ID invalid");
        const auto base=key&127u;const bool pointMin=key<54?base%2!=0:(key&128u)!=0,pointMag=base%2!=0,linearMip=key<54?base%2==0:(key&512u)!=0;const UINT anisotropy=key<54?1u:1u+((key>>10u)&15u);
        s.Filter=anisotropy>1?D3D12_FILTER_ANISOTROPIC:D3D12_ENCODE_BASIC_FILTER(pointMin?D3D12_FILTER_TYPE_POINT:D3D12_FILTER_TYPE_LINEAR,pointMag?D3D12_FILTER_TYPE_POINT:D3D12_FILTER_TYPE_LINEAR,linearMip?D3D12_FILTER_TYPE_LINEAR:D3D12_FILTER_TYPE_POINT,D3D12_FILTER_REDUCTION_TYPE_STANDARD);
        s.AddressU=static_cast<D3D12_TEXTURE_ADDRESS_MODE>(1+(base/2)%3);s.AddressV=static_cast<D3D12_TEXTURE_ADDRESS_MODE>(1+(base/6)%3);s.AddressW=static_cast<D3D12_TEXTURE_ADDRESS_MODE>(1+base/18);s.MaxAnisotropy=anisotropy;if(key>=54&&(key&256u))s.MaxLOD=0;
        return s;
    }
    D3D12_GPU_DESCRIPTOR_HANDLE samplerTable(const std::vector<std::uint32_t>& keys){
        const auto found=samplerTables.find(keys);if(found!=samplerTables.end())return found->second;
        // ponytail: tables are immutable; a full heap waits for the GPU once and starts over.
        const UINT n=UINT(keys.size());if(samplerUsed+n>SamplerCapacity){gpu.end();gpu.waitIdle();gpu.begin();samplerTables.clear();samplerUsed=0;}
        const auto cpu=gpu.samplers->GetCPUDescriptorHandleForHeapStart();auto at=gpu.samplers->GetGPUDescriptorHandleForHeapStart();
        for(UINT i=0;i<n;i++){auto d=samplerDesc(keys[i]);d.MipLODBias=samplerBias;gpu.device->CreateSampler(&d,{cpu.ptr+SIZE_T(samplerUsed+i)*gpu.samplerStride});}
        at.ptr+=UINT64(samplerUsed)*gpu.samplerStride;samplerUsed+=n;return samplerTables[keys]=at;
    }
    // Screen-effect MRT: color, normal, albedo, motion, ambient (SceneRenderer::surfaceShader outputs).
    void prepareParticles(){
        if(particleCompact.p){return;}
        const char* src=ParticleRenderer::shader;particleVS=Device::shader(src,"HBParticleRender","VS","vs_5_0");particlePS=Device::shader(src,"HBParticleRender","PS","ps_5_0");
        // VS and PS both use t0 (particles vs sprite), so each stage gets its own SRV table.
        const D3D12_DESCRIPTOR_RANGE vsRange{D3D12_DESCRIPTOR_RANGE_TYPE_SRV,2,0,0,0},psRange{D3D12_DESCRIPTOR_RANGE_TYPE_SRV,3,0,0,0},samplerRange{D3D12_DESCRIPTOR_RANGE_TYPE_SAMPLER,1,0,0,0};
        D3D12_ROOT_PARAMETER draw[4]{};draw[0].ParameterType=D3D12_ROOT_PARAMETER_TYPE_CBV;draw[0].ShaderVisibility=D3D12_SHADER_VISIBILITY_ALL;
        for(int i=1;i<4;i++){draw[i].ParameterType=D3D12_ROOT_PARAMETER_TYPE_DESCRIPTOR_TABLE;}
        draw[1].DescriptorTable={1,&vsRange};draw[1].ShaderVisibility=D3D12_SHADER_VISIBILITY_VERTEX;draw[2].DescriptorTable={1,&psRange};draw[2].ShaderVisibility=D3D12_SHADER_VISIBILITY_PIXEL;draw[3].DescriptorTable={1,&samplerRange};draw[3].ShaderVisibility=D3D12_SHADER_VISIBILITY_PIXEL;
        D3D12_ROOT_SIGNATURE_DESC rd{};rd.NumParameters=4;rd.pParameters=draw;particleDrawRoot=gpu.rootSignature(rd);
        const D3D12_DESCRIPTOR_RANGE srv{D3D12_DESCRIPTOR_RANGE_TYPE_SRV,1,0,0,0},uav{D3D12_DESCRIPTOR_RANGE_TYPE_UAV,2,0,0,0};D3D12_ROOT_PARAMETER compute[3]{};compute[0].ParameterType=D3D12_ROOT_PARAMETER_TYPE_CBV;compute[1].ParameterType=compute[2].ParameterType=D3D12_ROOT_PARAMETER_TYPE_DESCRIPTOR_TABLE;compute[1].DescriptorTable={1,&srv};compute[2].DescriptorTable={1,&uav};
        rd.NumParameters=3;rd.pParameters=compute;particleComputeRoot=gpu.rootSignature(rd);
        particleCompact=gpu.computePipeline(particleComputeRoot.p,Device::shader(src,"HBParticleRender","Compact","cs_5_0"));particleSortInitial=gpu.computePipeline(particleComputeRoot.p,Device::shader(src,"HBParticleSort","SortInitial","cs_5_0"));particleSortStep=gpu.computePipeline(particleComputeRoot.p,Device::shader(src,"HBParticleSort","SortStep","cs_5_0"));
        D3D12_INDIRECT_ARGUMENT_DESC argument{};argument.Type=D3D12_INDIRECT_ARGUMENT_TYPE_DRAW;D3D12_COMMAND_SIGNATURE_DESC sig{};sig.ByteStride=16;sig.NumArgumentDescs=1;sig.pArgumentDescs=&argument;
        check(gpu.device->CreateCommandSignature(&sig,nullptr,__uuidof(ID3D12CommandSignature),reinterpret_cast<void**>(&particleDrawSignature.p)),"Direct3D12 particle draw signature");
        const UINT args[4]={6,0,0,0};particleArguments=gpu.buffer(args,16,D3D12_RESOURCE_STATE_INDIRECT_ARGUMENT);particleCounter=gpu.buffer(4,D3D12_RESOURCE_STATE_UNORDERED_ACCESS,D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS);
    }
    D3D12_SHADER_RESOURCE_VIEW_DESC particleView(UINT count)const{D3D12_SHADER_RESOURCE_VIEW_DESC v{};v.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;v.ViewDimension=D3D12_SRV_DIMENSION_BUFFER;v.Buffer.NumElements=count;v.Buffer.StructureByteStride=32;return v;}
    // One compute dispatch over n particles: t0 particles SRV (or none), u0/u1 views written by the caller's lambda.
    template<class Views> void particleDispatch(ID3D12PipelineState* kernel,const void* constants,std::size_t bytes,std::size_t n,Views views){
        gpu.reserveTables(3);auto srvs=gpu.table(1),uavs=gpu.table(2);views(srvs,uavs);auto* list=gpu.list.p;list->SetComputeRootSignature(particleComputeRoot.p);list->SetPipelineState(kernel);
        list->SetComputeRootConstantBufferView(0,gpu.constants(constants,bytes));list->SetComputeRootDescriptorTable(1,srvs.gpu);list->SetComputeRootDescriptorTable(2,uavs.gpu);const auto groups=UINT((n+63)/64);list->Dispatch(std::min(groups,65535u),(groups+65534)/65535,1);
    }
    void particleUav(const DescriptorTable& t,UINT slot,ID3D12Resource* r,UINT count,UINT stride,ID3D12Resource* counter=nullptr){D3D12_UNORDERED_ACCESS_VIEW_DESC u{};u.ViewDimension=D3D12_UAV_DIMENSION_BUFFER;u.Buffer.NumElements=count;u.Buffer.StructureByteStride=stride;gpu.device->CreateUnorderedAccessView(r,counter,&u,t.cpuAt(slot));}
    void nullParticleUav(const DescriptorTable& t,UINT slot){particleUav(t,slot,nullptr,1,4);}
    // SceneRenderer 2D offscreen states: blends2D (ONE/ONE with ADD or MAX, write mask off for mode 6) and stencils2D
    // (depth off; stencil off / always-replace / not-equal / equal), RGBA8 target with optional D24S8.
    ID3D12PipelineState* pipeline2D(std::size_t raster,int blend2,int stencil,bool depthStencil,const Program* program){
        auto& p=(program?program->pipelines2D:pipelines2D)[UINT(raster)+6u*(UINT(blend2)+3u*(UINT(stencil)+4u*(depthStencil?1u:0u)))];if(p.p)return p.p;
        static const D3D12_INPUT_ELEMENT_DESC elements[]={{"POSITION",0,DXGI_FORMAT_R32G32B32_FLOAT,0,0,D3D12_INPUT_CLASSIFICATION_PER_VERTEX_DATA,0},{"NORMAL",0,DXGI_FORMAT_R32G32B32_FLOAT,0,12,D3D12_INPUT_CLASSIFICATION_PER_VERTEX_DATA,0},{"TEXCOORD",0,DXGI_FORMAT_R32G32_FLOAT,0,24,D3D12_INPUT_CLASSIFICATION_PER_VERTEX_DATA,0},{"COLOR",0,DXGI_FORMAT_R32G32B32A32_FLOAT,0,32,D3D12_INPUT_CLASSIFICATION_PER_VERTEX_DATA,0},{"TEXCOORD",1,DXGI_FORMAT_R32G32_FLOAT,1,0,D3D12_INPUT_CLASSIFICATION_PER_VERTEX_DATA,0}};
        auto d=Device::defaults(root.p,vs,program?program->ps:ps,DXGI_FORMAT_R8G8B8A8_UNORM,depthStencil?DXGI_FORMAT_D24_UNORM_S8_UINT:DXGI_FORMAT_UNKNOWN);d.InputLayout={elements,5};
        d.RasterizerState.CullMode=raster%3==0?D3D12_CULL_MODE_BACK:raster%3==1?D3D12_CULL_MODE_FRONT:D3D12_CULL_MODE_NONE;d.RasterizerState.FrontCounterClockwise=raster<3;
        auto& t=d.BlendState.RenderTarget[0];t.BlendEnable=TRUE;t.SrcBlend=t.DestBlend=t.SrcBlendAlpha=t.DestBlendAlpha=D3D12_BLEND_ONE;t.BlendOp=t.BlendOpAlpha=blend2==1?D3D12_BLEND_OP_ADD:D3D12_BLEND_OP_MAX;t.RenderTargetWriteMask=blend2==2?0:D3D12_COLOR_WRITE_ENABLE_ALL;t.LogicOp=D3D12_LOGIC_OP_NOOP;
        auto& ds=d.DepthStencilState;ds.DepthEnable=FALSE;ds.DepthWriteMask=D3D12_DEPTH_WRITE_MASK_ZERO;ds.DepthFunc=D3D12_COMPARISON_FUNC_ALWAYS;ds.StencilEnable=stencil!=0;ds.StencilReadMask=ds.StencilWriteMask=255;
        ds.FrontFace.StencilFunc=stencil==2?D3D12_COMPARISON_FUNC_NOT_EQUAL:stencil==3?D3D12_COMPARISON_FUNC_EQUAL:D3D12_COMPARISON_FUNC_ALWAYS;ds.FrontFace.StencilFailOp=ds.FrontFace.StencilDepthFailOp=D3D12_STENCIL_OP_KEEP;ds.FrontFace.StencilPassOp=D3D12_STENCIL_OP_REPLACE;ds.BackFace=ds.FrontFace;
        return created(p,d,program);
    }
    // targets: bit i set when surface target i+1 exists; absent targets are UNKNOWN slots bound to null RTVs.
    ID3D12PipelineState* surfacePipeline(std::size_t raster,std::size_t blend,std::size_t depthMode,UINT targets,const Program* program=nullptr){
        auto& p=(program?program->surfacePipelines:surfacePipelines)[UINT(raster+6*(blend+3*depthMode))+72u*targets];if(p.p)return p.p;
        static const D3D12_INPUT_ELEMENT_DESC elements[]={{"POSITION",0,DXGI_FORMAT_R32G32B32_FLOAT,0,0,D3D12_INPUT_CLASSIFICATION_PER_VERTEX_DATA,0},{"NORMAL",0,DXGI_FORMAT_R32G32B32_FLOAT,0,12,D3D12_INPUT_CLASSIFICATION_PER_VERTEX_DATA,0},{"TEXCOORD",0,DXGI_FORMAT_R32G32_FLOAT,0,24,D3D12_INPUT_CLASSIFICATION_PER_VERTEX_DATA,0},{"COLOR",0,DXGI_FORMAT_R32G32B32A32_FLOAT,0,32,D3D12_INPUT_CLASSIFICATION_PER_VERTEX_DATA,0},{"TEXCOORD",1,DXGI_FORMAT_R32G32_FLOAT,1,0,D3D12_INPUT_CLASSIFICATION_PER_VERTEX_DATA,0}};
        auto d=Device::defaults(root.p,vs,program?program->surface:surfacePs,DXGI_FORMAT_R16G16B16A16_FLOAT,DXGI_FORMAT_D32_FLOAT);d.InputLayout={elements,5};d.NumRenderTargets=5;for(UINT i=1;i<5;i++)d.RTVFormats[i]=(targets>>(i-1))&1?(i==3?motionFormat:DXGI_FORMAT_R16G16B16A16_FLOAT):DXGI_FORMAT_UNKNOWN;
        d.RasterizerState.CullMode=raster%3==0?D3D12_CULL_MODE_BACK:raster%3==1?D3D12_CULL_MODE_FRONT:D3D12_CULL_MODE_NONE;d.RasterizerState.FrontCounterClockwise=raster<3;
        // IndependentBlendEnable stays FALSE: RT0's blend applies to every target, as with the D3D11 blend state.
        auto& t=d.BlendState.RenderTarget[0];t.BlendEnable=blend!=2;t.SrcBlend=D3D12_BLEND_SRC_ALPHA;t.DestBlend=blend==1?D3D12_BLEND_ONE:D3D12_BLEND_INV_SRC_ALPHA;t.BlendOp=D3D12_BLEND_OP_ADD;t.SrcBlendAlpha=D3D12_BLEND_ONE;t.DestBlendAlpha=D3D12_BLEND_INV_SRC_ALPHA;t.BlendOpAlpha=D3D12_BLEND_OP_ADD;t.LogicOp=D3D12_LOGIC_OP_NOOP;
        d.DepthStencilState.DepthEnable=TRUE;d.DepthStencilState.DepthFunc=(depthMode&1)?D3D12_COMPARISON_FUNC_LESS_EQUAL:D3D12_COMPARISON_FUNC_ALWAYS;d.DepthStencilState.DepthWriteMask=(depthMode&2)?D3D12_DEPTH_WRITE_MASK_ALL:D3D12_DEPTH_WRITE_MASK_ZERO;
        return created(p,d,program);
    }
    ID3D12PipelineState* pipeline(std::size_t raster,std::size_t blend,std::size_t depthMode,bool hdr=false,const Program* program=nullptr){
        auto& p=(program?program->pipelines:pipelines)[raster+6*(blend+3*depthMode)+(hdr?72:0)];if(p.p)return p.p;
        static const D3D12_INPUT_ELEMENT_DESC elements[]={{"POSITION",0,DXGI_FORMAT_R32G32B32_FLOAT,0,0,D3D12_INPUT_CLASSIFICATION_PER_VERTEX_DATA,0},{"NORMAL",0,DXGI_FORMAT_R32G32B32_FLOAT,0,12,D3D12_INPUT_CLASSIFICATION_PER_VERTEX_DATA,0},{"TEXCOORD",0,DXGI_FORMAT_R32G32_FLOAT,0,24,D3D12_INPUT_CLASSIFICATION_PER_VERTEX_DATA,0},{"COLOR",0,DXGI_FORMAT_R32G32B32A32_FLOAT,0,32,D3D12_INPUT_CLASSIFICATION_PER_VERTEX_DATA,0},{"TEXCOORD",1,DXGI_FORMAT_R32G32_FLOAT,1,0,D3D12_INPUT_CLASSIFICATION_PER_VERTEX_DATA,0}};
        auto d=Device::defaults(root.p,vs,program?program->ps:ps,hdr?DXGI_FORMAT_R16G16B16A16_FLOAT:DXGI_FORMAT_R8G8B8A8_UNORM,DXGI_FORMAT_D32_FLOAT);d.InputLayout={elements,5};
        d.RasterizerState.CullMode=raster%3==0?D3D12_CULL_MODE_BACK:raster%3==1?D3D12_CULL_MODE_FRONT:D3D12_CULL_MODE_NONE;d.RasterizerState.FrontCounterClockwise=raster<3;
        auto& t=d.BlendState.RenderTarget[0];t.BlendEnable=blend!=2;t.SrcBlend=D3D12_BLEND_SRC_ALPHA;t.DestBlend=blend==1?D3D12_BLEND_ONE:D3D12_BLEND_INV_SRC_ALPHA;t.BlendOp=D3D12_BLEND_OP_ADD;t.SrcBlendAlpha=D3D12_BLEND_ONE;t.DestBlendAlpha=D3D12_BLEND_INV_SRC_ALPHA;t.BlendOpAlpha=D3D12_BLEND_OP_ADD;t.LogicOp=D3D12_LOGIC_OP_NOOP;
        d.DepthStencilState.DepthEnable=TRUE;d.DepthStencilState.DepthFunc=(depthMode&1)?D3D12_COMPARISON_FUNC_LESS_EQUAL:D3D12_COMPARISON_FUNC_ALWAYS;d.DepthStencilState.DepthWriteMask=(depthMode&2)?D3D12_DEPTH_WRITE_MASK_ALL:D3D12_DEPTH_WRITE_MASK_ZERO;
        return created(p,d,program);
    }
    // Starts a frame when needed, so callers may use the renderer like the D3D11 one (begin/draw/present) or
    // drive Device::begin/end themselves. Reads the GPU time of the frame slot being reused.
    void record(){
        if(gpu.isRecording()){return;}
        gpu.begin();const UINT slot=gpu.frameIndex();
        if(!timestamps.p){D3D12_QUERY_HEAP_DESC q{};q.Type=D3D12_QUERY_HEAP_TYPE_TIMESTAMP;q.Count=2*FrameCount;check(gpu.device->CreateQueryHeap(&q,__uuidof(ID3D12QueryHeap),reinterpret_cast<void**>(&timestamps.p)),"Direct3D12 timestamp heap");
            auto d=D3D12_RESOURCE_DESC{};d.Dimension=D3D12_RESOURCE_DIMENSION_BUFFER;d.Width=16*FrameCount;d.Height=1;d.DepthOrArraySize=1;d.MipLevels=1;d.SampleDesc.Count=1;d.Layout=D3D12_TEXTURE_LAYOUT_ROW_MAJOR;timestampReadback.value=gpu.committed(D3D12_HEAP_TYPE_READBACK,d,D3D12_RESOURCE_STATE_COPY_DEST,nullptr,"Direct3D12 timestamp readback");timestampReadback.size=16*FrameCount;}
        if(timingPending[slot]){std::uint64_t* ticks=nullptr;const D3D12_RANGE range{slot*16,slot*16+16};check(timestampReadback.value->Map(0,&range,reinterpret_cast<void**>(&ticks)),"Direct3D12 timestamp map");std::uint64_t frequency=0;
            ++timedFrames_;const auto begin=ticks[slot*2],end=ticks[slot*2+1];const D3D12_RANGE none{0,0};timestampReadback.value->Unmap(0,&none);if(SUCCEEDED(gpu.queue->GetTimestampFrequency(&frequency))&&frequency&&end>=begin)gpuMilliseconds=double(end-begin)*1000.0/double(frequency);timingPending[slot]=false;}
        gpu.list->EndQuery(timestamps.p,D3D12_QUERY_TYPE_TIMESTAMP,slot*2);timingOpen=true;stages.begin("setup");
    }
    void closeTiming(){if(!timingOpen)return;const UINT slot=gpu.frameIndex();stages.end();gpu.list->EndQuery(timestamps.p,D3D12_QUERY_TYPE_TIMESTAMP,slot*2+1);gpu.list->ResolveQueryData(timestamps.p,D3D12_QUERY_TYPE_TIMESTAMP,slot*2,2,timestampReadback.get(),slot*16);timingPending[slot]=true;timingOpen=false;}
    // exact: the unbiased scene depth that shadow rays start from.
    ID3D12PipelineState* shadowPipeline(std::size_t raster,const Program* program=nullptr,bool exact=false){
        auto& p=(program?program->shadowPipelines:shadowPipelines)[raster+(exact?6:0)];if(p.p)return p.p;
        auto d=Device::defaults(root.p,vs,program?program->shadow:shadowPs,DXGI_FORMAT_UNKNOWN,DXGI_FORMAT_D32_FLOAT);d.NumRenderTargets=0;
        static const D3D12_INPUT_ELEMENT_DESC elements[]={{"POSITION",0,DXGI_FORMAT_R32G32B32_FLOAT,0,0,D3D12_INPUT_CLASSIFICATION_PER_VERTEX_DATA,0},{"NORMAL",0,DXGI_FORMAT_R32G32B32_FLOAT,0,12,D3D12_INPUT_CLASSIFICATION_PER_VERTEX_DATA,0},{"TEXCOORD",0,DXGI_FORMAT_R32G32_FLOAT,0,24,D3D12_INPUT_CLASSIFICATION_PER_VERTEX_DATA,0},{"COLOR",0,DXGI_FORMAT_R32G32B32A32_FLOAT,0,32,D3D12_INPUT_CLASSIFICATION_PER_VERTEX_DATA,0},{"TEXCOORD",1,DXGI_FORMAT_R32G32_FLOAT,1,0,D3D12_INPUT_CLASSIFICATION_PER_VERTEX_DATA,0}};d.InputLayout={elements,5};
        auto& rs=d.RasterizerState;rs.CullMode=raster%3==0?D3D12_CULL_MODE_BACK:raster%3==1?D3D12_CULL_MODE_FRONT:D3D12_CULL_MODE_NONE;rs.FrontCounterClockwise=raster<3;if(!exact){rs.SlopeScaledDepthBias=1;rs.DepthBiasClamp=.01f;}
        return created(p,d,program);
    }
    void structured(const DescriptorTable& t,UINT slot,const Buffer& b,UINT stride,UINT count,UINT first=0){
        D3D12_SHADER_RESOURCE_VIEW_DESC v{};v.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;v.ViewDimension=D3D12_SRV_DIMENSION_BUFFER;v.Buffer.FirstElement=first;v.Buffer.NumElements=count;v.Buffer.StructureByteStride=stride;gpu.device->CreateShaderResourceView(b.get(),&v,t.cpuAt(slot));
    }
    // Same dispatch as SceneLightTiles::prepare, recomputed every begin().
    void cullLights(const std::array<float,4>& rect){
        tilesActive=false;const UINT count=UINT(lights.size());if(!frame.rasterLightCulling||count<16)return;
        const UINT x=static_cast<UINT>(std::ceil(rect[2]/16)),y=static_cast<UINT>(std::ceil(rect[3]/16)),words=(count+31)/32;const std::uint64_t entries=std::uint64_t(x)*y*words;
        if(!x||!y||entries>UINT_MAX/4||((words+31)/32)>65535||x>65535||y>65535)return;
        if(!tilePipeline.p){
            D3D12_ROOT_PARAMETER params[3]{};params[0].ParameterType=D3D12_ROOT_PARAMETER_TYPE_CBV;params[1].ParameterType=D3D12_ROOT_PARAMETER_TYPE_SRV;params[2].ParameterType=D3D12_ROOT_PARAMETER_TYPE_UAV;for(auto& p:params)p.ShaderVisibility=D3D12_SHADER_VISIBILITY_ALL;
            D3D12_ROOT_SIGNATURE_DESC rd{};rd.NumParameters=3;rd.pParameters=params;tileRoot=gpu.rootSignature(rd);tilePipeline=gpu.computePipeline(tileRoot.p,Device::shader(SceneLightTiles::source,"HBLightTiles","Cull","cs_5_0"));
        }
        if(tileBits.size!=entries*4){if(tileBits.value.p)gpu.retire(std::move(tileBits.value));tileBits=gpu.buffer(entries*4,D3D12_RESOURCE_STATE_UNORDERED_ACCESS,D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS);}
        tileSettings={frame.viewProjection,rect,{x,y,words,count}};tilesActive=true;uploadFrame();
        gpu.transition(tileBits,D3D12_RESOURCE_STATE_UNORDERED_ACCESS);auto* list=gpu.list.p;list->SetComputeRootSignature(tileRoot.p);list->SetPipelineState(tilePipeline.p);
        list->SetComputeRootConstantBufferView(0,frameBuffers.at(3));list->SetComputeRootShaderResourceView(1,lightData.gpu);list->SetComputeRootUnorderedAccessView(2,tileBits.address());list->Dispatch((words+31)/32,x,y);++lightTileDispatches_;
        gpu.transition(tileBits,readable);
    }
    // Kernel order: Prefilter, Integrate, Diffuse, Equirect. Root: b0 CBV, t0..t1 table, u0..u2 table, static s0 (clamp) and s1 (wrap U).
    static std::shared_ptr<detail::ShaderPreparationQueue::Job> prepareBytecode(std::shared_ptr<const std::string> source,const char* group,const char* entry,const char* target){
        const std::string key=std::string(group)+":"+entry+":"+target+":"+*source;
        return ScreenEffectsPass::sharedPreparationQueue().submit(key,256+key.size()*2+source->size(),[source,group,entry,target]{return Device::shader(*source,group,entry,target);});
    }
    bool prepareProbes(bool wait=true){
        probeRequested=true;
        if(brdfView.ptr)return true;
        static const char* names[]={"Prefilter","Integrate","Diffuse","Equirect"};
        if(asynchronousShaders&&!wait){
            using Status=detail::ShaderPreparationQueue::Status;
            static const auto source=std::make_shared<const std::string>(SceneProbes::shader);
            for(std::size_t i=0;i<4;++i)if(!probePreparation[i])probePreparation[i]=prepareBytecode(source,"HBProbeFilter",names[i],"cs_5_0");
            for(const auto& job:probePreparation){
                if(!job) return false;
                const auto status=job->status.load(std::memory_order_acquire);
                if(status==Status::failed)throw std::runtime_error(job->error);
                if(status!=Status::ready)return false;
            }
        }
        const D3D12_DESCRIPTOR_RANGE srv{D3D12_DESCRIPTOR_RANGE_TYPE_SRV,2,0,0,0},uav{D3D12_DESCRIPTOR_RANGE_TYPE_UAV,3,0,0,0};
        D3D12_ROOT_PARAMETER params[3]{};params[0].ParameterType=D3D12_ROOT_PARAMETER_TYPE_CBV;params[1].ParameterType=params[2].ParameterType=D3D12_ROOT_PARAMETER_TYPE_DESCRIPTOR_TABLE;params[1].DescriptorTable={1,&srv};params[2].DescriptorTable={1,&uav};
        D3D12_STATIC_SAMPLER_DESC samplers[2]{};for(UINT i=0;i<2;i++){auto& t=samplers[i];t.Filter=D3D12_FILTER_MIN_MAG_MIP_LINEAR;t.AddressU=i?D3D12_TEXTURE_ADDRESS_MODE_WRAP:D3D12_TEXTURE_ADDRESS_MODE_CLAMP;t.AddressV=t.AddressW=D3D12_TEXTURE_ADDRESS_MODE_CLAMP;t.MaxLOD=D3D12_FLOAT32_MAX;t.ShaderRegister=i;t.ShaderVisibility=D3D12_SHADER_VISIBILITY_ALL;t.ComparisonFunc=D3D12_COMPARISON_FUNC_NEVER;}
        D3D12_ROOT_SIGNATURE_DESC rd{};rd.NumParameters=3;rd.pParameters=params;rd.NumStaticSamplers=2;rd.pStaticSamplers=samplers;probeRoot=gpu.rootSignature(rd);
        for(std::size_t i=0;i<4;i++)probeKernels[i]=gpu.computePipeline(probeRoot.p,asynchronousShaders&&!wait?probePreparation[i]->code:Device::shader(SceneProbes::shader,"HBProbeFilter",names[i],"cs_5_0"));
        probePreparation={};
        D3D12_RESOURCE_DESC d{};d.Dimension=D3D12_RESOURCE_DIMENSION_TEXTURE2D;d.Width=d.Height=128;d.DepthOrArraySize=1;d.MipLevels=1;d.Format=DXGI_FORMAT_R32G32_FLOAT;d.SampleDesc.Count=1;d.Flags=D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS;
        brdf.value=gpu.committed(D3D12_HEAP_TYPE_DEFAULT,d,D3D12_RESOURCE_STATE_UNORDERED_ACCESS,nullptr,"Direct3D12 probe BRDF");brdf.state=D3D12_RESOURCE_STATE_UNORDERED_ACCESS;brdf.width=brdf.height=128;brdf.format=d.Format;
        D3D12_UNORDERED_ACCESS_VIEW_DESC u{};u.Format=d.Format;u.ViewDimension=D3D12_UAV_DIMENSION_TEXTURE2D;
        probeDispatch(1,{0,0,0,0},nullptr,nullptr,nullptr,nullptr,brdf.get(),&u,16,16,1);
        gpu.transition(brdf,readable);brdfView=views.take();gpu.device->CreateShaderResourceView(brdf.get(),nullptr,brdfView);return true;
    }
    // Null descriptors fill every unbound kernel slot.
    void probeDispatch(std::size_t kernel,const std::array<float,4>& settings,const D3D12_CPU_DESCRIPTOR_HANDLE* cube,const D3D12_CPU_DESCRIPTOR_HANDLE* panorama,ID3D12Resource* u0,const D3D12_UNORDERED_ACCESS_VIEW_DESC* u0Desc,ID3D12Resource* u2,const D3D12_UNORDERED_ACCESS_VIEW_DESC* u2Desc,UINT x,UINT y,UINT z,ID3D12Resource* u1=nullptr){
        gpu.reserveTables(5);auto srvs=gpu.table(2),uavs=gpu.table(3);
        D3D12_SHADER_RESOURCE_VIEW_DESC s{};s.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;s.Format=DXGI_FORMAT_R16G16B16A16_FLOAT;s.ViewDimension=D3D12_SRV_DIMENSION_TEXTURECUBE;s.TextureCube.MipLevels=1;
        if(cube)gpu.device->CopyDescriptorsSimple(1,srvs.cpuAt(0),*cube,D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV);else gpu.device->CreateShaderResourceView(nullptr,&s,srvs.cpuAt(0));
        s.ViewDimension=D3D12_SRV_DIMENSION_TEXTURE2D;s.Texture2D.MipLevels=1;
        if(panorama)gpu.device->CopyDescriptorsSimple(1,srvs.cpuAt(1),*panorama,D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV);else gpu.device->CreateShaderResourceView(nullptr,&s,srvs.cpuAt(1));
        D3D12_UNORDERED_ACCESS_VIEW_DESC n0{};n0.Format=DXGI_FORMAT_R16G16B16A16_FLOAT;n0.ViewDimension=D3D12_UAV_DIMENSION_TEXTURE2DARRAY;n0.Texture2DArray.ArraySize=1;
        D3D12_UNORDERED_ACCESS_VIEW_DESC n1{};n1.ViewDimension=D3D12_UAV_DIMENSION_BUFFER;n1.Buffer.NumElements=9;n1.Buffer.StructureByteStride=16;
        D3D12_UNORDERED_ACCESS_VIEW_DESC n2{};n2.Format=DXGI_FORMAT_R32G32_FLOAT;n2.ViewDimension=D3D12_UAV_DIMENSION_TEXTURE2D;
        gpu.device->CreateUnorderedAccessView(u0,nullptr,u0?u0Desc:&n0,uavs.cpuAt(0));gpu.device->CreateUnorderedAccessView(u1,nullptr,&n1,uavs.cpuAt(1));gpu.device->CreateUnorderedAccessView(u2,nullptr,u2?u2Desc:&n2,uavs.cpuAt(2));
        auto* list=gpu.list.p;list->SetComputeRootSignature(probeRoot.p);list->SetPipelineState(probeKernels[kernel].p);list->SetComputeRootConstantBufferView(0,gpu.constants(settings.data(),16));
        list->SetComputeRootDescriptorTable(1,srvs.gpu);list->SetComputeRootDescriptorTable(2,uavs.gpu);list->Dispatch(x,y,z);++probeDispatches_;
    }
    void filterStepInternal(Probe& target,std::uint32_t stage){
        if(stage==0){target.ready=false;gpu.transition(target.capture,D3D12_RESOURCE_STATE_COPY_SOURCE);gpu.transition(target.filtered,D3D12_RESOURCE_STATE_COPY_DEST);
            for(UINT f=0;f<6;f++){D3D12_TEXTURE_COPY_LOCATION dst{},src{};dst.pResource=target.filtered.get();dst.Type=src.Type=D3D12_TEXTURE_COPY_TYPE_SUBRESOURCE_INDEX;dst.SubresourceIndex=f*target.mips;src.pResource=target.capture.get();src.SubresourceIndex=f;gpu.list->CopyTextureRegion(&dst,0,0,0,&src,nullptr);}
            gpu.transition(target.filtered,readable);return;}
        gpu.transition(target.capture,readable);
        if(stage<target.mips){
            gpu.transition(target.filtered,D3D12_RESOURCE_STATE_UNORDERED_ACCESS);D3D12_UNORDERED_ACCESS_VIEW_DESC u{};u.Format=DXGI_FORMAT_R16G16B16A16_FLOAT;u.ViewDimension=D3D12_UAV_DIMENSION_TEXTURE2DARRAY;u.Texture2DArray.MipSlice=stage;u.Texture2DArray.ArraySize=6;
            const UINT edge=target.size>>stage;probeDispatch(0,{float(edge),float(stage)/float(target.mips-1),0,0},&target.source,nullptr,target.filtered.get(),&u,nullptr,nullptr,(edge+7)/8,(edge+7)/8,6);gpu.transition(target.filtered,readable);
        }else{gpu.transition(target.coefficients,D3D12_RESOURCE_STATE_UNORDERED_ACCESS);probeDispatch(2,{0,0,0,0},&target.source,nullptr,nullptr,nullptr,nullptr,nullptr,1,1,1,target.coefficients.get());gpu.transition(target.coefficients,readable);target.ready=true;++target.revision;++probeCaptures_;}
    }
    Image image(UINT w,UINT h,bool renderTarget,DXGI_FORMAT format=DXGI_FORMAT_R16G16B16A16_FLOAT,UINT mips=1){
        D3D12_RESOURCE_DESC d{};d.Dimension=D3D12_RESOURCE_DIMENSION_TEXTURE2D;d.Width=w;d.Height=h;d.DepthOrArraySize=1;d.MipLevels=UINT16(mips);d.Format=format;d.SampleDesc.Count=1;d.Flags=renderTarget?D3D12_RESOURCE_FLAG_ALLOW_RENDER_TARGET:D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS;
        Image out;out.texture.value=gpu.committed(D3D12_HEAP_TYPE_DEFAULT,d,readable,nullptr,"Direct3D12 post image");out.texture.state=readable;out.texture.width=w;out.texture.height=h;out.texture.format=format;
        if(renderTarget){out.rtv=gpu.rtvs.take();gpu.device->CreateRenderTargetView(out.texture.get(),nullptr,out.rtv);}return out;
    }
    void release(Image& i){if(i.rtv.ptr){gpu.rtvs.give(i.rtv);i.rtv={};}gpu.retire(std::move(i.texture.value));i.texture.width=i.texture.height=0;}
    void releaseHDR(){release(hdr);release(aaImage);for(auto& l:levels){release(l[0]);release(l[1]);}levels.clear();for(auto& e:exposureImages)release(e);exposureValid=false;hdrPending=false;}
    void prepareBloom(){
        if(compositePipeline.p){return;}
        const auto& code=BloomPass::shaderCode();
        const auto extract=Device::shader(code,"HBBloom","Extract","cs_5_0"),blur=Device::shader(code,"HBBloom","Blur","cs_5_0"),meter=Device::shader(code,"HBBloom","Meter","cs_5_0"),vsCode=Device::shader(code,"HBBloom","VS","vs_5_0"),psCode=Device::shader(code,"HBBloom","PS","ps_5_0"),fxaa=Device::shader(code,"HBBloom","PFxaa","ps_5_0");
        for(const auto* c:{&extract,&blur,&meter}){bloomCompute.reflect(*c);}
        bloomCompute.build(gpu,{ReflectedLayout::linearClamp()});
        for(const auto* c:{&vsCode,&psCode,&fxaa}){bloomGraphics.reflect(*c);}
        bloomGraphics.build(gpu,{ReflectedLayout::linearClamp()});
        extractKernel=gpu.computePipeline(bloomCompute.root.p,extract);blurKernel=gpu.computePipeline(bloomCompute.root.p,blur);meterKernel=gpu.computePipeline(bloomCompute.root.p,meter);
        auto d=Device::defaults(bloomGraphics.root.p,vsCode,psCode,DXGI_FORMAT_R8G8B8A8_UNORM);d.DepthStencilState.DepthEnable=FALSE;compositePipeline=gpu.pipeline(d);d.PS={fxaa.data(),fxaa.size()};fxaaPipeline=gpu.pipeline(d);
    }
    void reserveLayout(const ReflectedLayout& layout){gpu.reserveTables(UINT(layout.srvs.size()+layout.uavs.size()));}
    void srvAt(const DescriptorTable& t,UINT slot,ID3D12Resource* r,const D3D12_SHADER_RESOURCE_VIEW_DESC* desc=nullptr){gpu.device->CreateShaderResourceView(r,desc,t.cpuAt(slot));}
    void bloomDispatch(ID3D12PipelineState* kernel,ID3D12Resource* input,Image& output,const BloomPass::Constants& values){
        gpu.transition(output.texture,D3D12_RESOURCE_STATE_UNORDERED_ACCESS);reserveLayout(bloomCompute);auto s=bloomCompute.srvTable(gpu),u=bloomCompute.uavTable(gpu);srvAt(s,0,input);gpu.device->CreateUnorderedAccessView(output.texture.get(),nullptr,nullptr,u.cpuAt(0));
        bloomCompute.apply(gpu,true,{{0,gpu.constants(&values,sizeof(values))}},&s,&u);gpu.list->SetPipelineState(kernel);gpu.list->Dispatch((output.texture.width+7)/8,(output.texture.height+7)/8,1);gpu.transition(output.texture,readable);++bloomDispatches_;
    }
    static ScreenEffectsPass::DataInfo dataInfo(const Texture* t){ScreenEffectsPass::DataInfo info;if(!t)return info;info.present=true;info.width=t->width;info.height=t->height;info.rgba32f=t->format==DXGI_FORMAT_R32G32B32A32_FLOAT;return info;}
    void releaseScreen(){stageVariants={};for(auto* i:{&surfaceNormal,&surfaceAlbedo,&surfaceMotion,&surfaceAmbient,&denoiseGuide,&denoiseAux,&photons,&denoisePreviousGuide,&hizAtlas})release(*i);for(auto* a:{&history,&filtered,&denoiseHistory})for(auto& i:*a)release(i);for(auto& l:hizLevels)release(l);hizLevels.clear();hizSize={};historyValid=filterValid=false;historyIndex=filterIndex=0;screen.reset();}
    ID3D12PipelineState* screenKernel(int stage){
        auto& settings=*screen;if(!raySourceReady||rayPrograms.size()!=settings.rayPrograms.size()||!std::equal(rayPrograms.begin(),rayPrograms.end(),settings.rayPrograms.begin(),[](const auto&a,const auto&b){return a.key==b.key&&a.fieldMask==b.fieldMask&&a.instructions==b.instructions;})){raySource=rayProgramShader(settings.rayPrograms,&rayDefines);rayPrograms=settings.rayPrograms;raySourceReady=true;}
        const auto key=ScreenEffectsPass::programVariant(settings,stage)+raySource;auto& kernel=screenKernels[key];if(kernel.p)return kernel.p;
        if(!screenLayout.root.p){screenLayout.cbuffers[0]=sizeof(ScreenEffectsPass::Constants);screenLayout.srvs.resize(16);screenLayout.uavs.resize(1);screenLayout.samplers=1;screenLayout.build(gpu,{ReflectedLayout::linearClamp()});}
        // ponytail: every variant stays cached for the renderer's lifetime; evict like the D3D11 bytecode cache if editors churn variants.
        const auto code=ScreenEffectsPass::compileSource({key,ScreenEffectsPass::programSource(settings,raySource,rayDefines,stage)});kernel=gpu.computePipeline(screenLayout.root.p,code);return kernel.p;
    }
    // HierarchicalDepth::build: min/max pyramid of the viewport depth, stacked into one atlas.
    ID3D12Resource* buildHierarchy(const std::array<float,4>& area){
        const UINT w=UINT(area[2]),h=UINT(area[3]);if(!w||!h)throw std::runtime_error("Hi-Z depth/area invalid");
        if(!hizKernel.p){const auto code=Device::shader(HierarchicalDepth::source,"HBHiZ","Downsample","cs_5_0");hizLayout.reflect(code);hizLayout.build(gpu,{});hizKernel=gpu.computePipeline(hizLayout.root.p,code);}
        if(hizSize[0]!=w||hizSize[1]!=h){for(auto& l:hizLevels)release(l);hizLevels.clear();release(hizAtlas);hizSize={w,h};UINT a=w,b=h,offset=0;std::vector<UINT> offsets;do{a=(a+1)/2;b=(b+1)/2;hizLevels.push_back(image(a,b,false,DXGI_FORMAT_R32G32_FLOAT));offsets.push_back(offset);offset+=b;}while(a>1||b>1);
            D3D12_RESOURCE_DESC d{};d.Dimension=D3D12_RESOURCE_DIMENSION_TEXTURE2D;d.Width=hizLevels.front().texture.width;d.Height=offset;d.DepthOrArraySize=1;d.MipLevels=1;d.Format=DXGI_FORMAT_R32G32_FLOAT;d.SampleDesc.Count=1;hizAtlas.texture.value=gpu.committed(D3D12_HEAP_TYPE_DEFAULT,d,readable,nullptr,"Direct3D12 Hi-Z atlas");hizAtlas.texture.state=readable;hizAtlas.texture.width=UINT(d.Width);hizAtlas.texture.height=offset;hizAtlas.texture.format=d.Format;}
        gpu.transition(depth,readable);ID3D12Resource* source=depth.get();UINT sw=w,sh=h,offset=0;bool first=true;
        for(auto& l:hizLevels){const std::array<UINT,8> c{sw,sh,first?UINT(area[0]):0,first?UINT(area[1]):0,l.texture.width,l.texture.height,first?1u:0u,0};
            gpu.transition(l.texture,D3D12_RESOURCE_STATE_UNORDERED_ACCESS);reserveLayout(hizLayout);auto srvs=hizLayout.srvTable(gpu),uavs=hizLayout.uavTable(gpu);
            if(first){D3D12_SHADER_RESOURCE_VIEW_DESC v{};v.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;v.Format=DXGI_FORMAT_R32_FLOAT;v.ViewDimension=D3D12_SRV_DIMENSION_TEXTURE2D;v.Texture2D.MipLevels=1;srvAt(srvs,0,source,&v);}else srvAt(srvs,0,source);
            gpu.device->CreateUnorderedAccessView(l.texture.get(),nullptr,nullptr,uavs.cpuAt(0));hizLayout.apply(gpu,true,{{0,gpu.constants(c.data(),sizeof(c))}},&srvs,&uavs);gpu.list->SetPipelineState(hizKernel.p);gpu.list->Dispatch((l.texture.width+7)/8,(l.texture.height+7)/8,1);
            gpu.transition(l.texture,D3D12_RESOURCE_STATE_COPY_SOURCE);gpu.transition(hizAtlas.texture,D3D12_RESOURCE_STATE_COPY_DEST);D3D12_TEXTURE_COPY_LOCATION dst{},src{};dst.pResource=hizAtlas.texture.get();src.pResource=l.texture.get();dst.Type=src.Type=D3D12_TEXTURE_COPY_TYPE_SUBRESOURCE_INDEX;const D3D12_BOX box{0,0,0,l.texture.width,l.texture.height,1};gpu.list->CopyTextureRegion(&dst,0,offset,0,&src,&box);
            gpu.transition(l.texture,readable);offset+=l.texture.height;source=l.texture.get();sw=l.texture.width;sh=l.texture.height;first=false;}
        gpu.transition(hizAtlas.texture,readable);gpu.transition(depth,D3D12_RESOURCE_STATE_DEPTH_WRITE);return hizAtlas.texture.get();
    }
    // ScreenEffectsPass::resolve: same constants, stage order, history/denoise ping-pong and validity rules.
    ID3D12Resource* resolveScreen(const std::array<float,4>& area){
        if(!screen){return hdr.texture.get();}
        auto& settings=*screen;
        ScreenEffectsPass::validateScene(settings,dataInfo(geometryScene),dataInfo(pathEnvironment),dataInfo(distanceField));
        for(const auto* t:{geometryScene,pathEnvironment,distanceField})if(t)gpu.keep(t->get());
        ID3D12Resource* hierarchy=nullptr;if(settings.hierarchy[3]>0&&(settings.reflection[0]>0||settings.indirect[0]>0)){hierarchy=buildHierarchy(area);settings.hierarchy={float(hizAtlas.texture.width),float(hizAtlas.texture.height),float(hizLevels.size()),1};}else{for(auto& l:hizLevels)release(l);hizLevels.clear();release(hizAtlas);hizSize={};settings.hierarchy={};}
        // ScreenEffectsPass::begin recompiles changed stage variants and then drops history/filter validity.
        {const bool denoise=settings.path[0]>0&&settings.pathDenoise[0]>0;std::array<bool,6> used{true,denoise,denoise,photons.texture.value.p!=nullptr,denoise&&settings.pathFilter[0]>0,denoise&&(settings.pathLens[0]>0||settings.pathFilter[0]>0)};
            if(!raySourceReady||rayPrograms.size()!=settings.rayPrograms.size()||!std::equal(rayPrograms.begin(),rayPrograms.end(),settings.rayPrograms.begin(),[](const auto&a,const auto&b){return a.key==b.key&&a.fieldMask==b.fieldMask&&a.instructions==b.instructions;})){raySource=rayProgramShader(settings.rayPrograms,&rayDefines);rayPrograms=settings.rayPrograms;raySourceReady=true;}
            for(int stage=0;stage<6;stage++)if(used[stage]){const auto key=ScreenEffectsPass::programVariant(settings,stage)+raySource;if(key!=stageVariants[stage]){stageVariants[stage]=key;historyValid=filterValid=false;}}}
        ScreenEffectsPass::Constants c{settings.path,settings.pathQuality,settings.pathEnvironment,settings.pathLens,settings.pathMap,settings.pathOptions,settings.pathDenoise,settings.pathCaustics,settings.pathCausticTargets,settings.pathFilter,settings.transport,settings.ambientAO,settings.geometry,settings.geometryInfo,settings.geometryRecords,settings.geometryLimits,settings.hierarchy,settings.temporal,settings.motion,settings.reflection,settings.indirect,settings.coordinates,settings.jitter,settings.eye,settings.forward,settings.camera,{float(surfaceWidth),float(surfaceHeight),0,0},area,settings.inverseVP,settings.currentVP,settings.previousVP};
        if(!historyValid){c.temporal[3]=0;c.path[3]=0;}
        if((settings.pathFilter[3]>0?settings.pathFilter[2]==0:settings.path[3]==0||settings.eye!=lastEye||settings.currentVP!=lastVP)||settings.pathFilter[0]!=lastFilter[0]||settings.pathFilter[1]!=lastFilter[1]||settings.pathDenoise!=lastDenoise||settings.pathLens!=lastLens||settings.geometryRecords[3]!=lastGeometryRecords[3])filterValid=false;
        c.pathFilter[2]=filterValid?1.f:0.f;gpu.transition(hdr.texture,readable);
        for(auto* i:{&surfaceNormal,&surfaceAlbedo,&surfaceMotion,&surfaceAmbient})if(i->texture.value.p)gpu.transition(i->texture,readable);
        const auto run=[&](int stage,ID3D12Resource* input,Image& destination,float stride=0){
            c.pathOptions[3]=stage==2?stride:settings.pathOptions[3];auto* kernel=screenKernel(stage);reserveLayout(screenLayout);auto srvs=screenLayout.srvTable(gpu),uavs=screenLayout.uavTable(gpu);
            const auto put=[&](UINT slot,const Image& i){if(i.texture.value.p)srvAt(srvs,slot,i.texture.get());};
            if(input){srvAt(srvs,0,input);}
            D3D12_SHADER_RESOURCE_VIEW_DESC dv{};dv.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;dv.Format=DXGI_FORMAT_R32_FLOAT;dv.ViewDimension=D3D12_SRV_DIMENSION_TEXTURE2D;dv.Texture2D.MipLevels=1;gpu.transition(depth,readable);srvAt(srvs,1,depth.get(),&dv);
            put(2,history[historyIndex]);put(3,surfaceNormal);put(4,surfaceAlbedo);put(5,surfaceMotion);if(hierarchy)srvAt(srvs,6,hierarchy);if(geometryScene)gpu.device->CopyDescriptorsSimple(1,srvs.cpuAt(7),geometryScene->srv,D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV);put(8,surfaceAmbient);
            if(stage==2||stage==4){put(9,denoiseGuide);}
            if(pathEnvironment){gpu.device->CopyDescriptorsSimple(1,srvs.cpuAt(10),pathEnvironment->srv,D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV);}
            if(stage!=3){put(11,photons);}
            if(stage==4){put(12,denoiseHistory[filterIndex]);put(13,denoisePreviousGuide);}if(stage==2||stage==4)put(14,denoiseAux);if(distanceField)gpu.device->CopyDescriptorsSimple(1,srvs.cpuAt(15),distanceField->srv,D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV);
            gpu.transition(destination.texture,D3D12_RESOURCE_STATE_UNORDERED_ACCESS);gpu.device->CreateUnorderedAccessView(destination.texture.get(),nullptr,nullptr,uavs.cpuAt(0));
            screenLayout.apply(gpu,true,{{0,gpu.constants(&c,sizeof(c))}},&srvs,&uavs);gpu.list->SetPipelineState(kernel);gpu.list->Dispatch(stage==3?16:(UINT(area[2])+7)/8,stage==3?2:(UINT(area[3])+7)/8,1);gpu.transition(destination.texture,readable);
        };
        if(photons.texture.value.p&&c.path[3]<c.path[2])run(3,hdr.texture.get(),photons);
        run(0,hdr.texture.get(),history[1-historyIndex]);historyIndex=1-historyIndex;historyValid=true;
        if(denoiseGuide.texture.value.p){run(1,hdr.texture.get(),denoiseGuide);if(settings.pathLens[0]>0||settings.pathFilter[0]>0)run(5,hdr.texture.get(),denoiseAux);
            ID3D12Resource* current=history[historyIndex].texture.get();int last=0;for(int step=0;step<int(settings.pathDenoise[1]);step++){last=step%2;run(2,current,filtered[last],float(1<<step));current=filtered[last].texture.get();}
            if(denoisePreviousGuide.texture.value.p){run(4,current,denoiseHistory[1-filterIndex]);filterIndex=1-filterIndex;gpu.transition(denoiseGuide.texture,D3D12_RESOURCE_STATE_COPY_SOURCE);gpu.transition(denoisePreviousGuide.texture,D3D12_RESOURCE_STATE_COPY_DEST);gpu.list->CopyResource(denoisePreviousGuide.texture.get(),denoiseGuide.texture.get());gpu.transition(denoiseGuide.texture,readable);gpu.transition(denoisePreviousGuide.texture,readable);
                filterValid=true;lastFilter=settings.pathFilter;lastDenoise=settings.pathDenoise;lastLens=settings.pathLens;lastGeometryRecords=settings.geometryRecords;lastEye=settings.eye;lastVP=settings.currentVP;current=denoiseHistory[filterIndex].texture.get();}
            gpu.transition(depth,D3D12_RESOURCE_STATE_DEPTH_WRITE);return current;}
        gpu.transition(depth,D3D12_RESOURCE_STATE_DEPTH_WRITE);return history[historyIndex].texture.get();
    }
    // ScreenEffectsPass::begin image allocation and per-frame surface clears.
    void beginScreen(const SceneFrame& value){
        if(!value.screenEffects){releaseScreen();return;}auto settings=*value.screenEffects;ScreenEffectsPass::validateSettings(settings);if(value.screenEffects->motion[3]>0)settings.motion[3]=1;screen=settings;// ray tracing and upscaling need motion without a screen effect
        const auto keep=[&](Image& i,bool want,bool target,DXGI_FORMAT format=DXGI_FORMAT_R16G16B16A16_FLOAT,UINT w=0,UINT h=0){if(!want){release(i);return false;}if(!i.texture.value.p){i=image(w?w:surfaceWidth,h?h:surfaceHeight,target,format);return true;}return false;};
        keep(photons,settings.path[0]>0&&settings.pathCaustics[0]>0&&settings.pathCaustics[3]>0,false,DXGI_FORMAT_R32G32B32A32_FLOAT,128,16);
        const bool denoise=settings.path[0]>0&&settings.pathDenoise[0]>0;keep(denoiseAux,denoise&&(settings.pathLens[0]>0||settings.pathFilter[0]>0),false);
        if(keep(denoiseGuide,denoise,false)){release(filtered[0]);release(filtered[1]);filtered[0]=image(surfaceWidth,surfaceHeight,false);filtered[1]=image(surfaceWidth,surfaceHeight,false);}if(!denoise){release(filtered[0]);release(filtered[1]);}
        if(denoiseGuide.texture.value.p&&settings.pathFilter[0]>0){if(keep(denoisePreviousGuide,true,false)){denoiseHistory[0]=image(surfaceWidth,surfaceHeight,false);denoiseHistory[1]=image(surfaceWidth,surfaceHeight,false);filterValid=false;}}else{release(denoisePreviousGuide);release(denoiseHistory[0]);release(denoiseHistory[1]);filterValid=false;}
        if(!history[0].texture.value.p){history[0]=image(surfaceWidth,surfaceHeight,false);history[1]=image(surfaceWidth,surfaceHeight,false);historyValid=false;}
        const bool surfaces=rayLighting()||upscaler!=nullptr||settings.reflection[0]>0||settings.indirect[0]>0||settings.geometry[0]>0||settings.ambientAO[2]>0;keep(surfaceNormal,surfaces,true);keep(surfaceAlbedo,surfaces,true);keep(surfaceMotion,settings.motion[3]>0,true,motionFormat);keep(surfaceAmbient,settings.ambientAO[2]>0,true);
        const float neutral[4]={.5f,.5f,.5f,1},zero[4]={};
        for(auto [i,clear]:{std::pair<Image*,const float*>{&surfaceNormal,neutral},{&surfaceAlbedo,zero},{&surfaceMotion,zero},{&surfaceAmbient,zero}})if(i->texture.value.p){gpu.transition(i->texture,D3D12_RESOURCE_STATE_RENDER_TARGET);gpu.list->ClearRenderTargetView(i->rtv,clear,0,nullptr);}
        if(!nullTargets[0].ptr)for(auto& t:nullTargets){t=gpu.rtvs.take();D3D12_RENDER_TARGET_VIEW_DESC v{};v.Format=DXGI_FORMAT_R16G16B16A16_FLOAT;v.ViewDimension=D3D12_RTV_DIMENSION_TEXTURE2D;gpu.device->CreateRenderTargetView(nullptr,&v,t);}
    }
    // Same sequence as BloomPass::complete; the extract/composite source is the screen-effect resolve.
    void completeHDR(){
        if(!hdrPending){return;}
        traceRayLighting();stages.mark("post");
        ID3D12Resource* screenSource=resolveScreen(postArea);
        BloomPass::Constants values;values.effect={bloomSettings.threshold,bloomSettings.strength,bloomSettings.radius,frame.exposure};gpu.transition(hdr.texture,readable);
        for(std::size_t index=0;index<levels.size();index++){auto& layer=levels[index];auto* input=index?levels[index-1][0].texture.get():screenSource;const auto inputWidth=index?levels[index-1][0].texture.width:hdr.texture.width,inputHeight=index?levels[index-1][0].texture.height:hdr.texture.height;
            values.dimensions={float(inputWidth),float(inputHeight),float(layer[0].texture.width),float(layer[0].texture.height)};values.area=index?std::array<float,4>{0,0,float(inputWidth),float(inputHeight)}:postArea;values.options={0,0,index==0?1.f:0.f,0};bloomDispatch(extractKernel.p,input,layer[0],values);
            values.dimensions={float(layer[0].texture.width),float(layer[0].texture.height),float(layer[0].texture.width),float(layer[0].texture.height)};values.options={1,0,0,0};bloomDispatch(blurKernel.p,layer[0].texture.get(),layer[1],values);values.options={0,1,0,0};bloomDispatch(blurKernel.p,layer[1].texture.get(),layer[0],values);}
        values.grade=post.grade;values.filter=post.filter;values.effects=post.effects;values.vignette=post.vignette;values.vignetteColor=post.vignetteColor;values.balance=post.balance;values.lift=post.lift;values.gamma=post.gamma;values.gain=post.gain;values.lens=post.lens;values.bokeh=post.bokeh;values.focus=post.focus;values.occlusion=post.occlusion;values.lookup=post.lookup;values.camera=post.camera;values.exposure=post.exposure;values.adapt=post.adapt;
        values.dimensions={float(hdr.texture.width),float(hdr.texture.height),0,0};values.area=postArea;values.options={0,0,float(levels.size()),0};
        const bool needsDepth=post.focus[3]>0||post.occlusion[2]>0;
        if(post.exposure[0]>0){
            if(!exposureImages[0].texture.value.p){exposureImages[0]=image(1,1,false);exposureImages[1]=image(1,1,false);exposureValid=false;}
            values.adapt[3]=exposureValid&&post.adapt[3]>.5f?1.f:0.f;auto& result=exposureImages[1-exposureIndex];gpu.transition(result.texture,D3D12_RESOURCE_STATE_UNORDERED_ACCESS);
            reserveLayout(bloomCompute);auto s=bloomCompute.srvTable(gpu),u=bloomCompute.uavTable(gpu);srvAt(s,0,hdr.texture.get());srvAt(s,8,exposureImages[exposureIndex].texture.get());gpu.device->CreateUnorderedAccessView(result.texture.get(),nullptr,nullptr,u.cpuAt(0));
            bloomCompute.apply(gpu,true,{{0,gpu.constants(&values,sizeof(values))}},&s,&u);gpu.list->SetPipelineState(meterKernel.p);gpu.list->Dispatch(1,1,1);++bloomDispatches_;gpu.transition(result.texture,readable);exposureIndex=1-exposureIndex;exposureValid=true;
        }else{for(auto& e:exposureImages)release(e);exposureValid=false;}
        if(post.occlusion[3]>0){if(aaImage.texture.width!=hdr.texture.width||aaImage.texture.height!=hdr.texture.height){release(aaImage);aaImage=image(hdr.texture.width,hdr.texture.height,true,DXGI_FORMAT_R8G8B8A8_UNORM);}}else release(aaImage);
        auto s=bloomGraphics.srvTable(gpu);srvAt(s,0,screenSource);srvAt(s,9,hdr.texture.get());for(std::size_t i=0;i<levels.size();i++)srvAt(s,UINT(i+1),levels[i][0].texture.get());
        if(needsDepth){gpu.transition(depth,readable);D3D12_SHADER_RESOURCE_VIEW_DESC v{};v.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;v.Format=DXGI_FORMAT_R32_FLOAT;v.ViewDimension=D3D12_SRV_DIMENSION_TEXTURE2D;v.Texture2D.MipLevels=1;srvAt(s,6,depth.get(),&v);}
        if(postLookup){gpu.device->CopyDescriptorsSimple(1,s.cpuAt(7),postLookup->srv,D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV);gpu.keep(postLookup->get());}
        if(post.exposure[0]>0)srvAt(s,8,exposureImages[exposureIndex].texture.get());
        const D3D12_VIEWPORT viewport{postArea[0],postArea[1],postArea[2],postArea[3],0,1};const auto crop=frame.scissor.value_or(postArea);const D3D12_RECT rect{LONG(std::floor(crop[0])),LONG(std::floor(crop[1])),LONG(std::ceil(crop[0]+crop[2])),LONG(std::ceil(crop[1]+crop[3]))};
        const auto address=gpu.constants(&values,sizeof(values));auto* list=gpu.list.p;
        const auto drawPass=[&](ID3D12PipelineState* pso,D3D12_CPU_DESCRIPTOR_HANDLE target,const DescriptorTable& table){bloomGraphics.apply(gpu,false,{{0,address}},&table,nullptr);list->SetPipelineState(pso);list->OMSetRenderTargets(1,&target,FALSE,nullptr);list->RSSetViewports(1,&viewport);list->RSSetScissorRects(1,&rect);list->IASetPrimitiveTopology(D3D_PRIMITIVE_TOPOLOGY_TRIANGLELIST);list->DrawInstanced(3,1,0,0);};
        if(post.occlusion[3]>0){gpu.transition(aaImage.texture,D3D12_RESOURCE_STATE_RENDER_TARGET);drawPass(compositePipeline.p,aaImage.rtv,s);gpu.transition(aaImage.texture,readable);auto a=bloomGraphics.srvTable(gpu);srvAt(a,0,aaImage.texture.get());gpu.transition(color,D3D12_RESOURCE_STATE_RENDER_TARGET);drawPass(fxaaPipeline.p,color.rtv,a);}
        else{gpu.transition(color,D3D12_RESOURCE_STATE_RENDER_TARGET);drawPass(compositePipeline.p,color.rtv,s);}
        if(needsDepth){gpu.transition(depth,D3D12_RESOURCE_STATE_DEPTH_WRITE);}
        hdrPending=false;++bloomComposites_;
    }
    void prepareMips(){if(mipKernel.p)return;const auto code=Device::shader(mipShader,"HBMipDown","Down","cs_5_0");mipLayout.reflect(code);mipLayout.build(gpu,{ReflectedLayout::linearClamp()});mipKernel=gpu.computePipeline(mipLayout.root.p,code);}
    // Levels 1.. from level 0. view: format to sample (sRGB decodes), write: UAV format (UNORM for sRGB data).
    void generateMips(d3d12::Texture& t,UINT mips,DXGI_FORMAT view,DXGI_FORMAT write,bool srgb){
        prepareMips();for(UINT level=1;level<mips;level++){const UINT w=std::max(1u,t.width>>level),h=std::max(1u,t.height>>level);
            D3D12_RESOURCE_BARRIER b[2]{};for(UINT i=0;i<2;i++){b[i].Type=D3D12_RESOURCE_BARRIER_TYPE_TRANSITION;b[i].Transition.pResource=t.get();}
            // Per-subresource: source level readable, target level writable; the whole resource returns to t.state afterwards.
            b[0].Transition.Subresource=level-1;b[0].Transition.StateBefore=level==1?t.state:D3D12_RESOURCE_STATE_UNORDERED_ACCESS;b[0].Transition.StateAfter=readable;
            b[1].Transition.Subresource=level;b[1].Transition.StateBefore=t.state;b[1].Transition.StateAfter=D3D12_RESOURCE_STATE_UNORDERED_ACCESS;
            UINT count=0;D3D12_RESOURCE_BARRIER use[2];if(b[0].Transition.StateBefore!=b[0].Transition.StateAfter)use[count++]=b[0];if(b[1].Transition.StateBefore!=b[1].Transition.StateAfter)use[count++]=b[1];if(count)gpu.list->ResourceBarrier(count,use);
            reserveLayout(mipLayout);auto s=mipLayout.srvTable(gpu),u=mipLayout.uavTable(gpu);D3D12_SHADER_RESOURCE_VIEW_DESC sv{};sv.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;sv.Format=view;sv.ViewDimension=D3D12_SRV_DIMENSION_TEXTURE2D;sv.Texture2D.MostDetailedMip=level-1;sv.Texture2D.MipLevels=1;srvAt(s,0,t.get(),&sv);
            D3D12_UNORDERED_ACCESS_VIEW_DESC uv{};uv.Format=write;uv.ViewDimension=D3D12_UAV_DIMENSION_TEXTURE2D;uv.Texture2D.MipSlice=level;gpu.device->CreateUnorderedAccessView(t.get(),nullptr,&uv,u.cpuAt(0));
            const std::array<UINT,4> info{w,h,srgb?1u:0u,0};mipLayout.apply(gpu,true,{{0,gpu.constants(info.data(),16)}},&s,&u);gpu.list->SetPipelineState(mipKernel.p);gpu.list->Dispatch((w+7)/8,(h+7)/8,1);}
        // Return every level to t.state: levels 0..mips-2 are readable, the last level is UAV.
        std::vector<D3D12_RESOURCE_BARRIER> back;for(UINT level=0;level<mips;level++){const auto from=level+1<mips?readable:D3D12_RESOURCE_STATE_UNORDERED_ACCESS;if(mips==1||from==t.state)continue;D3D12_RESOURCE_BARRIER b{};b.Type=D3D12_RESOURCE_BARRIER_TYPE_TRANSITION;b.Transition.pResource=t.get();b.Transition.Subresource=level;b.Transition.StateBefore=from;b.Transition.StateAfter=t.state;back.push_back(b);}
        if(!back.empty())gpu.list->ResourceBarrier(UINT(back.size()),back.data());
    }
    // Frame data lives in the upload ring; re-upload after any submit (read, sampler flush).
    // Hardware ray tracing (RayTracingD3D12.hpp); null until a project turns it on.
    static constexpr int rayDepthPass=INT_MAX;bool rayDepthKept=true,rayPaused=false;std::unique_ptr<RayTracing> ray;RayTracingSettings raySettings;std::vector<RayTracing::Item> rayItems;std::array<std::array<float,4>,4> raySky{};std::string rayReason;bool rayChecked=false;std::uint64_t resourceSerial=0;
    RayTracing* rays()const{return rayPaused?nullptr:ray.get();}
    bool rayLighting()const{return rays()&&(raySettings.reflections||raySettings.diffuse);}
    // Temporal upscaling to the output size (TemporalUpscaler.hpp); null until a project turns it on.
    std::unique_ptr<TemporalUpscaler> upscaler;bool upscaled=false;Matrix upscaleInverse=identity,upscalePrevious=identity;std::array<float,4> upscaleJitter{};bool upscaleReady=false,upscaleHistory=false,upscaleOrthographic=false;d3d12::Texture captureImage;
    float mipBias()const{return upscaler&&scaledOutput()?std::log2(float(surfaceWidth)/float(outputWidth))-.25f:0.f;}float samplerBias=0;
    void uploadFrame(){
        frameBuffers.clear();std::array<ProbeSettings,3> probeData{};for(auto& p:probeData)p.options[0]=0;const Scene2D settings{};
        for(const auto& [reg,size]:cbuffers){if(reg==0)continue;auto u=gpu.upload(size,256);std::memset(u.cpu,0,size);
            if(reg==1){std::memcpy(u.cpu,&settings,std::min<std::size_t>(size,sizeof(settings)));}
            if(reg==2){std::memcpy(u.cpu,probeData.data(),std::min<std::size_t>(size,sizeof(probeData)));}
            if(reg==3&&tilesActive){std::memcpy(u.cpu,&tileSettings,std::min<std::size_t>(size,sizeof(tileSettings)));}
            if(reg==4&&!natureData.empty()){std::memcpy(u.cpu,natureData.data(),std::min<std::size_t>(size,natureData.size()*4));}
            frameBuffers[reg]=u.gpu;}
        lightData={};if(!lights.empty()){lightData=gpu.upload(lights.size()*sizeof(SceneLight),sizeof(SceneLight));std::memcpy(lightData.cpu,lights.data(),lights.size()*sizeof(SceneLight));
            // cone.w: shadow map index + 1, plus 4096 * (ray traced mask channel + 1).
            if(rays()&&ray->shadowsReady())for(std::size_t i=0;i<lights.size();i++){const int channel=ray->channel(i);if(channel>=0)reinterpret_cast<SceneLight*>(lightData.cpu)[i].cone[3]+=4096.f*float(channel+1);}}
        uploaded=gpu.submitted();
    }
public:
    // Water and wind numbers of the next frame (SceneNature.hpp b4 layout); empty turns them off.
    void setNature(std::vector<float> values){if(values.size()*4>natureBytes)throw std::runtime_error("Scene nature data too large");natureData=std::move(values);}
    void updateOverlay(const std::vector<std::uint8_t>& pixels,UINT width,UINT height,const std::vector<OverlayRegion>* regions){
        if(!width||!height||pixels.size()!=std::uint64_t(width)*height*4)throw std::runtime_error("Direct3D12 HUD dimensions invalid");
        if(regions)for(const auto& r:*regions)if(!r.width||!r.height||r.x>=width||r.y>=height||r.width>width-r.x||r.height>height-r.y)throw std::runtime_error("Direct3D12 HUD region invalid");
        record();
        const UINT pitch=width*4;
        if(overlay.width!=width||overlay.height!=height){
            if(overlay.value.p)gpu.release(overlay);
            overlay=gpu.texture(width,height,DXGI_FORMAT_B8G8R8A8_UNORM,pixels.data(),pitch);
            overlayUploadBytes_+=pixels.size();
        }else if(!regions){
            gpu.updateTexture(overlay,0,0,0,width,height,pixels.data(),pitch);
            overlayUploadBytes_+=pixels.size();
        }else for(const auto& r:*regions){
            gpu.updateTexture(overlay,0,r.x,r.y,r.width,r.height,pixels.data()+(std::size_t(r.y)*width+r.x)*4,r.width*4,pitch);
            overlayUploadBytes_+=std::uint64_t(r.width)*r.height*4;
        }
    }
    void setVideoLayers(std::vector<VideoLayer> layers){videoLayers=std::move(layers);}
    std::uint64_t overlayDraws()const{return overlayDraws_;}
    std::uint64_t overlayUploadBytes()const{return overlayUploadBytes_;}
    // hwnd is optional and borrowed; present() copies the final image into its flip swapchain.
    SceneMeshRenderer(Device& device,UINT targetWidth,UINT targetHeight,void* hwnd=nullptr):gpu(device),surfaceWidth(targetWidth),surfaceHeight(targetHeight){
        // fxc takes ~10 s per uncached scene pixel shader; compile the independent stages on parallel threads.
        const auto source=SceneRenderer::shaderSource(),surface=SceneRenderer::surfaceShader(source);auto basePs=std::async(std::launch::async,[&]{return Device::shader(source,"HBSceneRender","PS","ps_5_0");}),surfaceCode=std::async(std::launch::async,[&]{return Device::shader(surface,"HBSceneRender","PS","ps_5_0");});
        vs=Device::shader(source,"HBSceneRender","VS","vs_5_0");shadowPs=Device::shader(source,"HBSceneRender","ShadowPS","ps_5_0");ps=basePs.get();surfacePs=surfaceCode.get();
        reflect(vs);reflect(ps);reflect(surfacePs);if(slots.empty()||samplerCount>16||!cbuffers.count(0))throw std::runtime_error("Direct3D12 scene shader layout unexpected");
        // Node programs may bind t7..t23 and any of s0..s15 (D3D11 binds 16 samplers and 53 views).
        samplerCount=16;if(slots.size()<59)slots.resize(59);// t57, t58: ray traced shadow masks
        std::vector<D3D12_ROOT_PARAMETER> params;for(const auto& c:cbuffers){D3D12_ROOT_PARAMETER p{};p.ParameterType=D3D12_ROOT_PARAMETER_TYPE_CBV;p.Descriptor={c.first,0};p.ShaderVisibility=D3D12_SHADER_VISIBILITY_ALL;params.push_back(p);}
        const D3D12_DESCRIPTOR_RANGE srvRange{D3D12_DESCRIPTOR_RANGE_TYPE_SRV,UINT(slots.size()),0,0,0},samplerRange{D3D12_DESCRIPTOR_RANGE_TYPE_SAMPLER,samplerCount,0,0,0};
        D3D12_ROOT_PARAMETER table{};table.ParameterType=D3D12_ROOT_PARAMETER_TYPE_DESCRIPTOR_TABLE;table.ShaderVisibility=D3D12_SHADER_VISIBILITY_ALL;table.DescriptorTable={1,&srvRange};srvRoot=UINT(params.size());params.push_back(table);
        if(samplerCount){table.DescriptorTable={1,&samplerRange};samplerRoot=UINT(params.size());params.push_back(table);}
        D3D12_ROOT_SIGNATURE_DESC rd{};rd.NumParameters=UINT(params.size());rd.pParameters=params.data();rd.Flags=D3D12_ROOT_SIGNATURE_FLAG_ALLOW_INPUT_ASSEMBLER_INPUT_LAYOUT;root=gpu.rootSignature(rd);
        D3D12_DESCRIPTOR_HEAP_DESC h{};h.Type=D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV;h.NumDescriptors=UINT(slots.size());
        check(gpu.device->CreateDescriptorHeap(&h,__uuidof(ID3D12DescriptorHeap),reinterpret_cast<void**>(&nulls.p)),"Direct3D12 null view template");
        const auto stride=gpu.device->GetDescriptorHandleIncrementSize(D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV);
        for(std::size_t i=0;i<slots.size();i++){const auto v=nullView(slots[i]);gpu.device->CreateShaderResourceView(nullptr,&v,{nulls->GetCPUDescriptorHandleForHeapStart().ptr+i*stride});}
        views.create(gpu.device.p,D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV,4096);
        color=gpu.renderTarget(surfaceWidth,surfaceHeight,DXGI_FORMAT_R8G8B8A8_UNORM);depth=gpu.depthTarget(surfaceWidth,surfaceHeight);if(hwnd)swapchain=std::make_unique<Swapchain>(gpu,static_cast<HWND>(hwnd),surfaceWidth,surfaceHeight);dsvStride=gpu.device->GetDescriptorHandleIncrementSize(D3D12_DESCRIPTOR_HEAP_TYPE_DSV);
    }
    ~SceneMeshRenderer(){try{if(gpu.isRecording()){closeTiming();gpu.end();}gpu.waitIdle();}catch(...){}}
    SceneMeshRenderer(const SceneMeshRenderer&)=delete;SceneMeshRenderer& operator=(const SceneMeshRenderer&)=delete;

    // Creation and drawing must happen between Device::begin and Device::end.
    Mesh createMesh(const std::vector<SceneVertex>& vertices,const std::vector<std::uint32_t>& indices,const std::vector<std::array<float,2>>& uv1={},bool dynamic=false){record();
        if(vertices.empty()||indices.empty()||indices.size()%3||(!uv1.empty()&&uv1.size()!=vertices.size())||std::any_of(indices.begin(),indices.end(),[&](std::uint32_t i){return i>=vertices.size();}))throw std::runtime_error("Direct3D12 scene mesh invalid");
        ++uploads_;Mesh m;m.count=UINT(indices.size());m.vertexCount=UINT(vertices.size());
        m.serial=++resourceSerial;m.vertices=gpu.buffer(vertices.data(),vertices.size()*sizeof(SceneVertex),D3D12_RESOURCE_STATE_VERTEX_AND_CONSTANT_BUFFER|D3D12_RESOURCE_STATE_NON_PIXEL_SHADER_RESOURCE);m.indices=gpu.buffer(indices.data(),indices.size()*4,D3D12_RESOURCE_STATE_INDEX_BUFFER|D3D12_RESOURCE_STATE_NON_PIXEL_SHADER_RESOURCE);
        if(!uv1.empty()){m.uv1=gpu.buffer(uv1.data(),uv1.size()*8,D3D12_RESOURCE_STATE_VERTEX_AND_CONSTANT_BUFFER);}
        if(dynamic){m.streamVertices=vertices;}
        return m;
    }
    // Dense mesh: the cluster hierarchy lives on the GPU; count is the index count of its light stand-in, whose group ranges
    // callers keep using to name materials.
    Mesh createDenseMesh(DenseClusters&& info,const std::vector<SceneVertex>& vertices,const std::vector<std::uint32_t>& indices,const std::vector<DenseCluster>& clusters,std::vector<std::array<float,2>>&& uv1){record();
        ++uploads_;Mesh m;m.dense=std::make_shared<DenseClusters>(std::move(info));auto& d=*m.dense;m.vertexCount=d.vertexCount;for(const auto& r:d.ranges)m.count=std::max(m.count,r.fallbackFirst+r.fallbackCount);
        d.vertices=gpu.buffer(vertices.data(),vertices.size()*sizeof(SceneVertex),D3D12_RESOURCE_STATE_VERTEX_AND_CONSTANT_BUFFER);d.indices=gpu.buffer(indices.data(),indices.size()*4,D3D12_RESOURCE_STATE_INDEX_BUFFER);d.clusters=gpu.buffer(clusters.data(),clusters.size()*sizeof(DenseCluster),D3D12_RESOURCE_STATE_NON_PIXEL_SHADER_RESOURCE);
        if(!uv1.empty())m.uv1=gpu.buffer(uv1.data(),uv1.size()*8,D3D12_RESOURCE_STATE_VERTEX_AND_CONSTANT_BUFFER);d.uv1=std::move(uv1);return m;
    }
    // The same dense mesh with its lightmap UV moved to one atlas place (scale xy, offset zw).
    Mesh denseLightmapMesh(const Mesh& source,const std::array<float,4>& place){record();
        if(!source.dense||source.dense->uv1.empty()||!SceneRenderer::finite(place))throw std::runtime_error("Dense mesh lightmap UV missing");
        auto uv=source.dense->uv1;for(auto& v:uv)v={v[0]*place[0]+place[2],v[1]*place[1]+place[3]};Mesh m;m.dense=source.dense;m.count=source.count;m.vertexCount=source.vertexCount;m.uv1=gpu.buffer(uv.data(),uv.size()*8,D3D12_RESOURCE_STATE_VERTEX_AND_CONSTANT_BUFFER);return m;
    }
    // Chooses clusters for the pass that is open now (camera view, shadow layer or probe face). Then selectDense(i) + draw().
    void prepareDense(const std::vector<DenseItem>& items){record();
        if(!begun)throw std::runtime_error("Dense mesh pass invalid");const auto& r=frame.viewport;const bool custom=r[2]>0&&r[3]>0;const bool main=activeShadow<0&&!activeProbe;
        if(items.empty()&&!dense)return;
        if(!dense)dense=std::make_unique<DenseCulling>(gpu);
        dense->select(items,frame.viewProjection,custom?r:std::array<float,4>{0,0,float(surfaceWidth),float(surfaceHeight)},main,activeCamera);
    }
    bool selectDense(std::size_t index,bool late=false){const auto& b=dense->batches.at(index);denseBatch=index;return b.visible&&(!late||b.occlusion);}
    bool prepareDenseLate(){record();return dense&&dense->selectLate(depth);}
    void setDenseQuality(float pixels,bool occlusion){if(!std::isfinite(pixels)||pixels<.1f||pixels>64)throw std::runtime_error("Dense mesh pixel error invalid");if(!dense)dense=std::make_unique<DenseCulling>(gpu);dense->threshold=pixels;dense->occlusionEnabled=occlusion;}
    const DenseCulling* denseCulling()const{return dense.get();}
    // Same packing as SceneRenderer::updateMeshVertices; the copy is ordered on the queue after earlier draws.
    void updateMeshVertices(Mesh& mesh,const std::vector<std::array<float,6>>& values){record();
        if(mesh.streamVertices.empty()||values.size()!=mesh.streamVertices.size()||std::any_of(values.begin(),values.end(),[](const auto& v){return !SceneRenderer::finite(v);}))throw std::runtime_error("Dynamic mesh vertex count/data invalid");
        for(std::size_t i=0;i<values.size();i++){std::copy_n(values[i].begin(),3,mesh.streamVertices[i].position.begin());std::copy_n(values[i].begin()+3,3,mesh.streamVertices[i].normal.begin());}
        gpu.update(mesh.vertices,mesh.streamVertices.data(),mesh.streamVertices.size()*sizeof(SceneVertex));++mesh.revision;++meshUpdates_;meshUpdateBytes_+=mesh.streamVertices.size()*sizeof(SceneVertex);
    }
    // ponytail: one mip level; SceneRenderer's GPU mip generation lands with phase 3 compute.
    Texture createTexture(UINT w,UINT h,const std::vector<std::uint8_t>& rgba,bool srgb=true,bool mipmaps=true){record();
        if(!w||!h||rgba.size()!=std::size_t(w)*h*4)throw std::runtime_error("Scene texture dimensions or bytes invalid");
        UINT mips=1;if(mipmaps)for(UINT extent=std::max(w,h);extent>1;extent/=2)++mips;
        // Mipmapped colour textures upload block-compressed (BC1 opaque, BC3 with alpha): 4-8x less video memory.
        if(textureCompression&&srgb&&mips>1&&w%4==0&&h%4==0){
            const bool alpha=TextureCompression::hasAlpha(rgba);const auto levels=TextureCompression::compress(w,h,rgba,mips,alpha);const auto format=alpha?DXGI_FORMAT_BC3_UNORM_SRGB:DXGI_FORMAT_BC1_UNORM_SRGB;
            D3D12_RESOURCE_DESC d{};d.Dimension=D3D12_RESOURCE_DIMENSION_TEXTURE2D;d.Width=w;d.Height=h;d.DepthOrArraySize=1;d.MipLevels=UINT16(mips);d.Format=format;d.SampleDesc.Count=1;
            std::vector<const void*> data;for(const auto& level:levels){data.push_back(level.bytes.data());compressedBytes_+=level.bytes.size();}
            ++uploads_;++compressedTextures_;Texture t;static_cast<d3d12::Texture&>(t)=gpu.texture(d,data);t.mips=mips;t.generatedMips=true;
            D3D12_SHADER_RESOURCE_VIEW_DESC v{};v.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;v.Format=format;v.ViewDimension=D3D12_SRV_DIMENSION_TEXTURE2D;v.Texture2D.MipLevels=mips;
            t.srv=views.take();gpu.device->CreateShaderResourceView(t.get(),&v,t.srv);return t;
        }
        const auto format=srgb?DXGI_FORMAT_R8G8B8A8_UNORM_SRGB:DXGI_FORMAT_R8G8B8A8_UNORM;
        ++uploads_;Texture t;static_cast<d3d12::Texture&>(t)=gpu.texture(w,h,format,rgba.data(),w*4,mips,mips>1?D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS:D3D12_RESOURCE_FLAG_NONE,mips>1?DXGI_FORMAT_R8G8B8A8_TYPELESS:DXGI_FORMAT_UNKNOWN);t.mips=mips;
        if(mips>1){generateMips(t,mips,format,DXGI_FORMAT_R8G8B8A8_UNORM,srgb);t.generatedMips=true;}
        D3D12_SHADER_RESOURCE_VIEW_DESC v{};v.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;v.Format=format;v.ViewDimension=D3D12_SRV_DIMENSION_TEXTURE2D;v.Texture2D.MipLevels=mips;
        t.srv=views.take();gpu.device->CreateShaderResourceView(t.get(),&v,t.srv);return t;
    }
    // Explicit RGBA8 mip chain (no automatic generation), like SceneRenderer::createTexture(..., mipLevels).
    Texture createTexture(UINT w,UINT h,const std::vector<std::uint8_t>& rgba,bool srgb,const std::vector<TextureMipLevel>& mipLevels){
        record();if(!w||!h||rgba.size()!=std::size_t(w)*h*4)throw std::runtime_error("Scene texture dimensions or bytes invalid");
        UINT lw=w,lh=h;for(const auto& level:mipLevels){if(lw==1&&lh==1)throw std::runtime_error("Explicit mip count exceeds the texture dimensions");lw=std::max(1u,lw/2);lh=std::max(1u,lh/2);if(level.width!=lw||level.height!=lh||level.layers!=1||level.rgba.size()!=std::uint64_t(lw)*lh*4)throw std::runtime_error("Explicit mip dimensions or bytes invalid");}
        const auto format=srgb?DXGI_FORMAT_R8G8B8A8_UNORM_SRGB:DXGI_FORMAT_R8G8B8A8_UNORM;const UINT mips=UINT(mipLevels.size()+1);
        ++uploads_;Texture t;static_cast<d3d12::Texture&>(t)=gpu.texture(w,h,format,rgba.data(),w*4,mips);t.mips=mips;
        for(UINT level=1;level<mips;level++){const auto& m=mipLevels[level-1];gpu.updateTexture(t,level,0,0,m.width,m.height,m.rgba.data(),m.width*4);}
        D3D12_SHADER_RESOURCE_VIEW_DESC v{};v.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;v.Format=format;v.ViewDimension=D3D12_SRV_DIMENSION_TEXTURE2D;v.Texture2D.MipLevels=mips;t.srv=views.take();gpu.device->CreateShaderResourceView(t.get(),&v,t.srv);return t;
    }
    // SceneRenderer::updateTextureRegions for 2D RGBA8 textures with explicit levels; validates every box first.
    void updateTextureRegions(Texture& value,const std::vector<TextureRegion>& patches){
        record();if(!value.srv.ptr||value.renderTarget()||patches.empty()||value.generatedMips)throw std::runtime_error("Texture region ownership or batch invalid");
        if(value.format!=DXGI_FORMAT_R8G8B8A8_UNORM&&value.format!=DXGI_FORMAT_R8G8B8A8_UNORM_SRGB)throw std::runtime_error("Texture region requires RGBA8");
        for(const auto& p:patches){if(p.level>=value.mips)throw std::runtime_error("Texture region mip invalid");const auto w=std::max(1u,value.width>>p.level),h=std::max(1u,value.height>>p.level);if(!p.width||!p.height||p.depth!=1||p.z!=0||p.x>=w||p.width>w-p.x||p.y>=h||p.height>h-p.y||p.rgba.size()!=std::uint64_t(p.width)*p.height*4)throw std::runtime_error("Texture region bounds or bytes invalid");}
        for(const auto& p:patches){gpu.updateTexture(value,p.level,p.x,p.y,p.width,p.height,p.rgba.data(),p.width*4);++textureRegionUpdates_;textureRegionUpdateBytes_+=p.rgba.size();}
    }
    // SceneRenderer::updateRayScenes: ordered RGBA32F row bands of a ray/geometry scene texture.
    void updateRayScenes(Texture& value,std::uint32_t w,std::uint32_t h,const std::vector<RayScenePatch>& patches){
        record();const auto pitch=std::uint64_t(w)*16;if(!value.srv.ptr||value.width!=w||value.height!=h||!w||!h||patches.empty()||patches.size()>h||value.format!=DXGI_FORMAT_R32G32B32A32_FLOAT||value.mips!=1)throw std::runtime_error("Ray scene update dimensions invalid");
        std::uint32_t end=0;for(const auto& p:patches){if(p.row<end||p.row>=h||!p.rows||p.rows>h-p.row||p.bytes.size()!=pitch*p.rows)throw std::runtime_error("Ray scene update rows or bytes invalid");end=p.row+p.rows;for(std::size_t i=0;i<p.bytes.size();i+=4){float v;std::memcpy(&v,p.bytes.data()+i,4);if(!std::isfinite(v))throw std::runtime_error("Ray scene update must be finite");}}
        for(const auto& p:patches){gpu.updateTexture(value,0,0,p.row,w,p.rows,p.bytes.data(),UINT(pitch));++raySceneUpdates_;raySceneUpdateBytes_+=p.bytes.size();}
    }
    void updateRayScene(Texture& value,std::uint32_t w,std::uint32_t h,std::uint32_t row,std::uint32_t rows,const std::vector<std::uint8_t>& bytes){updateRayScenes(value,w,h,{{row,rows,bytes}});}
    void release(Texture& t){views.give(t.srv);t.srv={};if(t.rtv.ptr){gpu.rtvs.give(t.rtv);t.rtv={};}if(t.stencilView.ptr){gpu.dsvs.give(t.stencilView);t.stencilView={};}gpu.retire(std::move(t.stencil.value));gpu.retire(std::move(t.value));}
    void release(Mesh& m){gpu.retire(std::move(m.vertices.value));gpu.retire(std::move(m.indices.value));gpu.retire(std::move(m.uv1.value));m.count=0;}
    void setLights(const std::vector<SceneLight>& values){
        for(const auto& l:values)if(!SceneRenderer::finite(l.position)||!SceneRenderer::finite(l.direction)||!SceneRenderer::finite(l.color)||!SceneRenderer::finite(l.cone)||l.position[3]<0||l.position[3]>3||l.cone[3]<0)throw std::runtime_error("Direct3D12 scene light invalid");
        lights=values;uploaded=~std::uint64_t(0);
    }
    // A crowd draw (native/desktop/CrowdRender.hpp owns the buffers): set before draw() and cleared after it.
    using CrowdBuffer=Buffer;struct CrowdDraw {const Buffer *rows=nullptr,*skin=nullptr,*pose=nullptr,*order=nullptr;UINT rowCount=0,vertexCount=0,poseRows=0,bones=0,colors=0,first=0,count=0;};
    const CrowdDraw* crowd=nullptr;
    Buffer crowdBuffer(const void* data,std::uint64_t size){record();++uploads_;return data?gpu.buffer(data,size,readable):gpu.buffer(size,readable,D3D12_RESOURCE_FLAG_NONE);}
    void crowdUpdate(Buffer& b,const void* data,std::uint64_t size){record();gpu.update(b,data,size);}
    void crowdRetire(Buffer& b){gpu.retire(std::move(b.value));b.size=0;}
    Instances createInstances(std::size_t capacity,bool positionsOnly=false){record();++uploads_;
        const UINT stride=positionsOnly?16:sizeof(SceneInstance);if(!capacity||capacity>UINT_MAX/stride)throw std::runtime_error("Instance buffer capacity invalid");
        Instances out;out.capacity=UINT(capacity);out.stride=stride;out.data=gpu.buffer(std::uint64_t(capacity)*stride,readable,D3D12_RESOURCE_FLAG_NONE);return out;
    }
    void setInstances(Instances& target,const std::vector<SceneInstance>& values){record();
        if(target.stride!=sizeof(SceneInstance)||values.size()>target.capacity)throw std::runtime_error("Instance data format invalid");
        for(const auto& item:values)if(!SceneRenderer::finite(item.world)||!SceneRenderer::finite(item.normal)||!SceneRenderer::finite(item.color))throw std::runtime_error("Instance values must be finite");
        gpu.update(target.data,values.data(),values.size()*sizeof(SceneInstance));target.count=UINT(values.size());target.mirrored=std::any_of(values.begin(),values.end(),[](const SceneInstance& i){return SceneRenderer::orientation(i.world)<0;});
        target.rayRows.clear();if(keepRayRows){target.rayRows.resize(values.size());for(std::size_t i=0;i<values.size();i++)for(int y=0;y<3;y++)for(int x=0;x<4;x++)target.rayRows[i][y*4+x]=values[i].world[x*4+y];}
    }
    void setShotPositions(Instances& target,const std::vector<std::array<float,4>>& values){record();
        if(target.stride!=16||values.size()>target.capacity)throw std::runtime_error("Shot position format invalid");
        for(const auto& item:values)if(!SceneRenderer::finite(item))throw std::runtime_error("Shot positions must be finite");
        gpu.update(target.data,values.data(),values.size()*16);target.count=UINT(values.size());target.mirrored=false;
    }
    Deformation createDeformation(std::uint32_t vertexCount,std::uint32_t boneCount,std::uint32_t morphCount,const std::vector<SceneSkin>& skin,const std::vector<SceneMorph>& morph){record();++uploads_;
        const auto poseSize=(std::uint64_t(boneCount)*4+(std::uint64_t(morphCount)+3)/4+(boneCount?1:0))*16;
        if(!vertexCount||(!boneCount&&!morphCount)||skin.size()!=(boneCount?vertexCount:0)||std::uint64_t(vertexCount)*morphCount!=morph.size()||poseSize>UINT_MAX)throw std::runtime_error("Deformation dimensions invalid");
        for(const auto& v:skin){if(!SceneRenderer::finite(v.weights)||std::any_of(v.weights.begin(),v.weights.end(),[](float w){return w<0;})||std::none_of(v.weights.begin(),v.weights.end(),[](float w){return w>0;}))throw std::runtime_error("Skin weights invalid");for(auto j:v.joints)if(j>=boneCount)throw std::runtime_error("Skin joint out of bounds");}
        for(const auto& v:morph)if(!SceneRenderer::finite(v.position)||!SceneRenderer::finite(v.normal)||!SceneRenderer::finite(v.color))throw std::runtime_error("Morph values must be finite");
        Deformation out;out.serial=++resourceSerial;out.vertexCount=vertexCount;out.boneCount=boneCount;out.morphCount=morphCount;out.poseBytes=UINT(poseSize);
        if(boneCount)out.skin=gpu.buffer(skin.data(),skin.size()*sizeof(SceneSkin),readable);
        if(morphCount)out.morph=gpu.buffer(morph.data(),morph.size()*sizeof(SceneMorph),readable);
        out.pose=gpu.buffer(poseSize,readable,D3D12_RESOURCE_FLAG_NONE);return out;
    }
    // Same packing as SceneRenderer::setPose; previous=true fills the motion-vector pose.
    bool setPose(Deformation& target,const std::vector<Matrix>& bones,const std::vector<float>& weights,const std::array<float,3>& bindTranslation={},bool previous=false){record();
        if(bones.size()!=target.boneCount||weights.size()!=target.morphCount||!SceneRenderer::finite(weights)||!SceneRenderer::finite(bindTranslation))throw std::runtime_error("Deformation pose dimensions invalid");
        std::vector<float> values;values.reserve(target.poseBytes/4);for(const auto& m:bones){if(!SceneRenderer::finite(m))throw std::runtime_error("Bone matrix must be finite");values.insert(values.end(),m.begin(),m.end());}
        values.insert(values.end(),weights.begin(),weights.end());values.resize(target.poseBytes/4,0);if(target.boneCount)std::copy(bindTranslation.begin(),bindTranslation.end(),values.end()-4);
        if(previous){if(values==target.previous)return false;if(!target.previousPose.value.p)target.previousPose=gpu.buffer(target.poseBytes,readable,D3D12_RESOURCE_FLAG_NONE);gpu.update(target.previousPose,values.data(),values.size()*4);target.previous=std::move(values);return true;}
        if(values==target.current)return false;
        gpu.update(target.pose,values.data(),values.size()*4);++target.revision;target.current=std::move(values);return true;
    }
    void release(Instances& t){gpu.retire(std::move(t.data.value));t.count=t.capacity=0;}
    void release(Deformation& t){gpu.retire(std::move(t.skin.value));gpu.retire(std::move(t.morph.value));gpu.retire(std::move(t.pose.value));t.current.clear();}
    void setShadows(const std::vector<SceneShadow>& values){record();
        if(activeShadow>=0)throw std::runtime_error("Shadow pass is active");
        if(values.size()>D3D12_REQ_TEXTURE2D_ARRAY_AXIS_DIMENSION)throw std::runtime_error("Shadow array exceeds D3D12 resource limits");
        UINT w=0,h=0;
        for(const auto& s:values){if(!SceneRenderer::finite(s.viewProjection)||!SceneRenderer::finite(s.parameters)||!SceneRenderer::finite(s.size)||s.parameters[2]<0||s.parameters[2]>16||s.parameters[3]<0||s.parameters[3]>1)throw std::runtime_error("Shadow settings invalid");for(std::size_t i=0;i<2;i++)if(s.size[i]<1||s.size[i]>D3D12_REQ_TEXTURE2D_U_OR_V_DIMENSION||std::floor(s.size[i])!=s.size[i])throw std::runtime_error("Shadow dimensions invalid");w=std::max(w,UINT(s.size[0]));h=std::max(h,UINT(s.size[1]));}
        if(values==shadows)return;
        if(values.empty()||w!=shadowWidth||h!=shadowHeight||values.size()!=shadows.size()){
            gpu.retire(std::move(shadowImage.value));gpu.retire(std::move(shadowBuffer.value));shadowTargets={};views.give(shadowView);views.give(shadowDataView);shadowView=shadowDataView={};shadowWidth=shadowHeight=0;
            if(values.empty()){shadows.clear();return;}
            D3D12_RESOURCE_DESC d{};d.Dimension=D3D12_RESOURCE_DIMENSION_TEXTURE2D;d.Width=w;d.Height=h;d.DepthOrArraySize=UINT16(values.size());d.MipLevels=1;d.Format=DXGI_FORMAT_R32_TYPELESS;d.SampleDesc.Count=1;d.Flags=D3D12_RESOURCE_FLAG_ALLOW_DEPTH_STENCIL;
            D3D12_CLEAR_VALUE c{};c.Format=DXGI_FORMAT_D32_FLOAT;c.DepthStencil.Depth=1;
            shadowImage.value=gpu.committed(D3D12_HEAP_TYPE_DEFAULT,d,readable,&c,"Direct3D12 shadow array");shadowImage.state=readable;shadowImage.width=w;shadowImage.height=h;shadowImage.format=d.Format;
            D3D12_DESCRIPTOR_HEAP_DESC hd{};hd.Type=D3D12_DESCRIPTOR_HEAP_TYPE_DSV;hd.NumDescriptors=UINT(values.size());check(gpu.device->CreateDescriptorHeap(&hd,__uuidof(ID3D12DescriptorHeap),reinterpret_cast<void**>(&shadowTargets.p)),"Direct3D12 shadow layers");
            for(UINT i=0;i<values.size();i++){D3D12_DEPTH_STENCIL_VIEW_DESC v{};v.Format=DXGI_FORMAT_D32_FLOAT;v.ViewDimension=D3D12_DSV_DIMENSION_TEXTURE2DARRAY;v.Texture2DArray.FirstArraySlice=i;v.Texture2DArray.ArraySize=1;gpu.device->CreateDepthStencilView(shadowImage.get(),&v,{shadowTargets->GetCPUDescriptorHandleForHeapStart().ptr+SIZE_T(i)*dsvStride});}
            D3D12_SHADER_RESOURCE_VIEW_DESC v{};v.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;v.Format=DXGI_FORMAT_R32_FLOAT;v.ViewDimension=D3D12_SRV_DIMENSION_TEXTURE2DARRAY;v.Texture2DArray.MipLevels=1;v.Texture2DArray.ArraySize=UINT(values.size());shadowView=views.take();gpu.device->CreateShaderResourceView(shadowImage.get(),&v,shadowView);
            shadowBuffer=gpu.buffer(values.size()*sizeof(SceneShadow),readable,D3D12_RESOURCE_FLAG_NONE);
            D3D12_SHADER_RESOURCE_VIEW_DESC b{};b.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;b.ViewDimension=D3D12_SRV_DIMENSION_BUFFER;b.Buffer.NumElements=UINT(values.size());b.Buffer.StructureByteStride=sizeof(SceneShadow);shadowDataView=views.take();gpu.device->CreateShaderResourceView(shadowBuffer.get(),&b,shadowDataView);
            shadowWidth=w;shadowHeight=h;
        }
        gpu.update(shadowBuffer,values.data(),values.size()*sizeof(SceneShadow));shadows=values;
    }
    void beginShadow(std::size_t index){record();stages.mark("shadowMaps");
        if(!begun||activeShadow>=0||index>=shadows.size())throw std::runtime_error("Shadow pass index invalid");
        ++shadowPasses_;shadowFrame=frame;frame.viewProjection=shadows[index].viewProjection;frame.viewport={0,0,shadows[index].size[0],shadows[index].size[1]};frame.scissor.reset();activeShadow=int(index);
        gpu.transition(shadowImage,D3D12_RESOURCE_STATE_DEPTH_WRITE);gpu.list->ClearDepthStencilView({shadowTargets->GetCPUDescriptorHandleForHeapStart().ptr+index*dsvStride},D3D12_CLEAR_FLAG_DEPTH,1,0,0,nullptr);
    }
    // ---- ray tracing: the bridge lists this frame's draws, then the passes hook in around the main pass ----
    std::string rayUnavailable(){if(!rayChecked){rayReason=RayTracing::unavailable(gpu);rayChecked=true;}return rayReason;}
    bool keepRayRows=false;// set by the bridge before setInstances while ray tracing is on
    bool rayActive()const{return rays()!=nullptr;}const RayTracing* rayTracing()const{return ray.get();}const RayTracingSettings& rayTracingSettings()const{return raySettings;}
    // paused: this camera view (an overlay) draws without rays; the other views keep their state.
    void setRayTracing(const RayTracingSettings& value,bool paused=false){
        rayPaused=paused;if(paused)return;
        raySettings=value.any()&&rayUnavailable().empty()?value:RayTracingSettings{};if(!raySettings.any()){if(ray){if(gpu.isRecording()){closeTiming();gpu.end();}gpu.waitIdle();begun=false;ray.reset();}return;}
        if(!ray)ray=std::make_unique<RayTracing>(gpu);ray->configure(raySettings);
    }
    // sceneRows/rows: CPU transforms when the draw is instanced by a host set; mask 1 = seen by reflections and bounces, 2 = casts shadows.
    void addRayDraw(const Mesh& mesh,const Matrix& world,const SceneMaterial& material,const std::array<const Texture*,6>& maps,const std::array<std::uint32_t,6>& sampling,std::uint32_t first,std::uint32_t count,const Instances* instances,const std::vector<SceneInstance>* sceneRows,const Deformation* deformation,unsigned mask,const std::vector<std::array<float,4>>* program=nullptr,const std::vector<std::pair<std::uint32_t,RayTracing::Map>>* programMaps=nullptr,float gap=0){
        if(!mesh.vertices.value.p||!mesh.indices.value.p||material.nature[0]>0)return;// water is moved by its shader and lets light through
        RayTracing::Item i;i.gap=gap;if(material.nature[1]>0&&natureData.size()>16)i.lean=windLean(material.nature[1]);i.mesh=mesh.serial;i.revision=mesh.revision;i.dynamic=!mesh.streamVertices.empty();i.vertices=mesh.vertices.get();i.indices=mesh.indices.get();i.vertexCount=mesh.vertexCount;i.first=first;i.count=count?count:mesh.count-first;i.world=world;i.material=&material;i.sampling=sampling;i.mask=mask;i.program=program;i.programMaps=programMaps;
        for(std::size_t k=0;k<6;k++)if(maps[k])i.maps[k]={maps[k]->get(),maps[k]->srv};
        if(instances){i.instances=instances->data.get();i.sceneRows=sceneRows?sceneRows->data():nullptr;i.rows=instances->rayRows.data();i.rowCount=sceneRows?UINT(std::min<std::size_t>(sceneRows->size(),instances->count)):UINT(std::min<std::size_t>(instances->rayRows.size(),instances->count));if(!i.rowCount)return;}
        if(deformation){if(deformation->current.empty())return;i.deformation=deformation->serial;i.pose=deformation->revision;i.skin=deformation->skin.get();i.morph=deformation->morph.get();i.poseData=deformation->pose.get();i.boneCount=deformation->boneCount;i.morphCount=deformation->morphCount;}
        rayItems.push_back(i);
    }
    // Strongest lean of a plant (hbSway in SceneNature.hpp), radians: global wind with its gusts plus the local volumes.
    float windLean(float flexibility)const{
        float speed=natureData[7]*(1+natureData[15]);for(std::size_t i=0;i<std::size_t(natureData[1])&&16+i*20+16<=natureData.size();i++){const float* v=&natureData[16+i*20+12];speed+=v[3]!=0?std::abs(v[3]):std::sqrt(v[0]*v[0]+v[1]*v[1]+v[2]*v[2]);}
        return 1.2f*1.12f*(1-std::exp(-speed*flexibility*.05f));
    }
    static RayTracing::Map rayMap(const Texture& texture){return {texture.get(),texture.srv};}
    void setRaySky(const SceneMaterial& m){raySky={m.skyTop,m.skyHorizon,m.sunDirection,m.sunColor};raySky[0][3]=1;}
    void buildRayScene(){
        if(!rays()){rayItems.clear();return;}record();stages.mark("rayStructures");RayTracing::FrameInput f;f.viewProjection=frame.viewProjection;const auto& rect=frame.viewport;f.area=rect[2]>0&&rect[3]>0?rect:std::array<float,4>{0,0,float(surfaceWidth),float(surfaceHeight)};f.eye=frame.eye;f.eye[3]=frame.viewDirection[3];f.viewDirection=frame.viewDirection;f.ambient=frame.ambient;f.fog=frame.fog;f.fogRange=frame.fogRange;f.heightFog=frame.heightFog;f.camera=activeCamera;
        f.clear=hdrClear(frame);
        if(frame.screenEffects){f.previousVP=frame.screenEffects->previousVP;f.jitter=frame.screenEffects->jitter;f.historyValid=frame.screenEffects->temporal[3]>0;}
        if(skyProbe.ready){f.sky=skyProbe.filtered.get();f.skyView=skyProbe.view;f.skyRotation={skySettings.minimum[0],skySettings.minimum[1],skySettings.center[3],float(skyProbe.mips-1)};f.skyDiffuse=skySettings.options[1];gpu.keep(f.sky);}
        ray->beginFrame(surfaceWidth,surfaceHeight);f.drawnSky=raySky;f.drawnSky[1][3]=frame.keepDisplayColors?1/std::max(frame.exposure,1e-4f):0;ray->buildScene(rayItems,lights,f);rayItems.clear();raySky={};rayDepthKept=false;
    }
    // Opaque depth before the lit pass, so every light's rays start at the visible surface.
    bool beginRayDepth(){if(!rays()||!ray->wantsShadows()||activeShadow>=0)return false;record();stages.mark("rayDepth");shadowFrame=frame;activeShadow=rayDepthPass;return true;}
    void endRayDepth(){endShadow();stages.mark("rayShadows");ray->traceShadows(depth);gpu.transition(depth,D3D12_RESOURCE_STATE_DEPTH_WRITE);gpu.list->ClearDepthStencilView(depth.dsv,D3D12_CLEAR_FLAG_DEPTH,1,0,0,nullptr);uploadFrame();}
    // After the opaque draws and before transparent ones; completeHDR runs it for scenes without transparency.
    void traceRayLighting(){
        if(!rays())return;record();if(ray->wantsLighting()&&hdr.texture.value.p&&surfaceNormal.texture.value.p&&surfaceAlbedo.texture.value.p){stages.mark("rayLighting");ray->traceLighting(depth,surfaceNormal.texture,surfaceAlbedo.texture,surfaceMotion.texture,hdr.texture,hdr.rtv);rayDepthKept=false;}
        if(!rayDepthKept){ray->keepDepth(depth);rayDepthKept=true;}gpu.transition(depth,D3D12_RESOURCE_STATE_DEPTH_WRITE);
    }
    void endShadow(){if(activeShadow<0)return;frame=shadowFrame;activeShadow=-1;}
    std::size_t shadowLayers()const{return shadows.size();}
    bool pollProbePreparation(bool request=false){if(!request&&!probeRequested)return true;record();return prepareProbes(false);}
    Probe createProbe(std::uint32_t size){record();++uploads_;
        if(size<16||size>2048||(size&(size-1)))throw std::runtime_error("Probe resolution must be a power of two (16..2048)");
        prepareProbes();Probe out;out.size=size;out.identity=++probeIdentities;for(UINT n=size;n;n/=2)++out.mips;
        D3D12_RESOURCE_DESC d{};d.Dimension=D3D12_RESOURCE_DIMENSION_TEXTURE2D;d.Width=d.Height=size;d.DepthOrArraySize=6;d.MipLevels=1;d.Format=DXGI_FORMAT_R16G16B16A16_FLOAT;d.SampleDesc.Count=1;d.Flags=D3D12_RESOURCE_FLAG_ALLOW_RENDER_TARGET|D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS;
        out.capture.value=gpu.committed(D3D12_HEAP_TYPE_DEFAULT,d,readable,nullptr,"Direct3D12 probe capture");out.capture.state=readable;out.capture.width=out.capture.height=size;out.capture.format=d.Format;
        for(UINT f=0;f<6;f++){D3D12_RENDER_TARGET_VIEW_DESC v{};v.Format=d.Format;v.ViewDimension=D3D12_RTV_DIMENSION_TEXTURE2DARRAY;v.Texture2DArray.FirstArraySlice=f;v.Texture2DArray.ArraySize=1;out.faces[f]=gpu.rtvs.take();gpu.device->CreateRenderTargetView(out.capture.get(),&v,out.faces[f]);}
        D3D12_SHADER_RESOURCE_VIEW_DESC cube{};cube.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;cube.Format=d.Format;cube.ViewDimension=D3D12_SRV_DIMENSION_TEXTURECUBE;cube.TextureCube.MipLevels=1;out.source=views.take();gpu.device->CreateShaderResourceView(out.capture.get(),&cube,out.source);
        d.MipLevels=UINT16(out.mips);d.Flags=D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS;out.filtered.value=gpu.committed(D3D12_HEAP_TYPE_DEFAULT,d,readable,nullptr,"Direct3D12 probe filtered cube");out.filtered.state=readable;out.filtered.width=out.filtered.height=size;out.filtered.format=d.Format;
        cube.TextureCube.MipLevels=out.mips;out.view=views.take();gpu.device->CreateShaderResourceView(out.filtered.get(),&cube,out.view);
        out.depth=gpu.depthTarget(size,size);
        out.coefficients=gpu.buffer(9*16,readable,D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS);D3D12_SHADER_RESOURCE_VIEW_DESC b{};b.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;b.ViewDimension=D3D12_SRV_DIMENSION_BUFFER;b.Buffer.NumElements=9;b.Buffer.StructureByteStride=16;out.irradiance=views.take();gpu.device->CreateShaderResourceView(out.coefficients.get(),&b,out.irradiance);
        return out;
    }
    void release(Probe& t){for(auto& f:t.faces){gpu.rtvs.give(f);f={};}views.give(t.source);views.give(t.view);views.give(t.irradiance);t.source=t.view=t.irradiance={};gpu.release(t.depth);gpu.retire(std::move(t.capture.value));gpu.retire(std::move(t.filtered.value));gpu.retire(std::move(t.coefficients.value));t.ready=false;}
    void beginProbe(Probe& target,std::uint32_t faceIndex,const Matrix& projection,const std::array<float,4>& eye,const std::array<float,4>& clear,bool indirect=false,bool environment=false){record();stages.mark("probes");
        if(!begun||activeProbe||activeShadow>=0||faceIndex>=6||!target.capture.value.p||!SceneRenderer::finite(projection)||!SceneRenderer::finite(eye)||!SceneRenderer::finite(clear))throw std::runtime_error("Probe capture binding invalid");
        savedProbe=frame;frame.viewProjection=projection;frame.eye=eye;frame.viewDirection[3]=0;frame.viewport={0,0,float(target.size),float(target.size)};frame.scissor.reset();activeProbe=&target;probeIndirect=indirect;probeFace=faceIndex;
        if(environment){frame.fog={0,0,0,0};frame.fogRange={0,0,0,0};frame.heightFog={0,0,0,1};}
        gpu.transition(target.capture,D3D12_RESOURCE_STATE_RENDER_TARGET);gpu.list->ClearRenderTargetView(target.faces[faceIndex],clear.data(),0,nullptr);gpu.list->ClearDepthStencilView(target.depth.dsv,D3D12_CLEAR_FLAG_DEPTH,1,0,0,nullptr);
    }
    void endProbe(){if(!activeProbe)return;activeProbe=nullptr;frame=savedProbe;}
    bool filterProbeStep(Probe& target,std::uint32_t stage){record();stages.mark("probes");if(activeProbe)throw std::runtime_error("End probe capture before filtering");if(stage>target.mips)throw std::runtime_error("Probe filter stage invalid");prepareProbes();filterStepInternal(target,stage);return target.ready;}
    void filterProbe(Probe& target){for(std::uint32_t stage=0;stage<=target.mips;stage++)filterProbeStep(target,stage);}
    // Same settings packing as SceneRenderer::setSkyEnvironment / setSkyProbe.
    void setSkyEnvironment(const Texture* texture,std::uint32_t size=128,float rotation=0,float intensity=1){record();
        if(!std::isfinite(rotation)||!std::isfinite(intensity)||intensity<0)throw std::runtime_error("Sky HDRI settings invalid");
        if(!texture||intensity==0){if(skyProbe.capture.value.p)release(skyProbe);skyProbe=Probe{};skySource=nullptr;skySize=0;skySettings.options[0]=0;return;}
        if(size<16||size>2048||(size&(size-1)))throw std::runtime_error("Sky HDRI resolution invalid");
        if(skySource!=texture||skySize!=size){auto next=createProbe(size);gpu.transition(next.capture,D3D12_RESOURCE_STATE_UNORDERED_ACCESS);D3D12_UNORDERED_ACCESS_VIEW_DESC u{};u.Format=DXGI_FORMAT_R16G16B16A16_FLOAT;u.ViewDimension=D3D12_UAV_DIMENSION_TEXTURE2DARRAY;u.Texture2DArray.ArraySize=6;
            probeDispatch(3,{float(size),0,0,0},nullptr,&texture->srv,next.capture.get(),&u,nullptr,nullptr,(size+7)/8,(size+7)/8,6);filterProbe(next);if(skyProbe.capture.value.p)release(skyProbe);skyProbe=std::move(next);skySource=texture;skySize=size;}
        const float radians=rotation*.01745329252f;skySettings.center={0,0,0,intensity};skySettings.minimum={std::sin(radians),std::cos(radians),0,0};skySettings.maximum={0,0,0,float(skyProbe.mips-1)};skySettings.options={1,1,1,0};
    }
    void setSkyProbe(Probe&& target,float intensity=1){if(!target.ready)throw std::runtime_error("Sky probe invalid");if(!std::isfinite(intensity)||intensity<0)throw std::runtime_error("Sky intensity invalid");if(skyProbe.capture.value.p)release(skyProbe);skyProbe=std::move(target);skySource=nullptr;skySize=0;skySettings.center={0,0,0,intensity};skySettings.minimum={0,1,0,0};skySettings.maximum={0,0,0,float(skyProbe.mips-1)};skySettings.options={1,1,1,0};}
    void releaseAtlas(){views.give(atlasView);views.give(atlasTableView);views.give(atlasSHView);atlasView=atlasTableView=atlasSHView={};gpu.retire(std::move(atlasImage.value));gpu.retire(std::move(atlasTable.value));gpu.retire(std::move(atlasSH.value));atlasCount=0;atlasInfluence=false;atlasStamps.clear();atlasSettings.clear();atlasSpatial.clear();}
    // Same record/region/spatial layout as SceneProbeAtlas::update.
    void setGlobalProbes(const std::vector<ProbeBinding>& bindings){record();
        if(bindings.empty()){releaseAtlas();return;}
        std::vector<std::array<std::uint64_t,2>> stamps;std::vector<ProbeSettings> settings;
        for(const auto& b:bindings){
            if(!b.resource||!b.resource->ready||!probeVolumeBasisUsable(b.settings)||!probeProjectionUsable(b.settings)||!probeInfluenceUsable(b.settings))throw std::runtime_error("Probe atlas resource owner/pose invalid");
            for(const auto* row:{&b.settings.center,&b.settings.minimum,&b.settings.maximum,&b.settings.options,&b.settings.localX,&b.settings.localY,&b.settings.localZ,&b.settings.faceScale})if(!SceneRenderer::finite(*row))throw std::runtime_error("Probe atlas settings nonfinite");
            for(std::size_t j=0;j<3;j++)if(b.settings.minimum[j]>=b.settings.maximum[j]||b.settings.faceScale[j]<=0)throw std::runtime_error("Probe atlas bounds invalid");
            if(b.settings.center[3]<0||b.settings.minimum[3]<0||b.settings.options[1]<0)throw std::runtime_error("Probe atlas light invalid");
            stamps.push_back({b.resource->identity,b.resource->revision});settings.push_back(b.settings);}
        if(stamps==atlasStamps&&settings.size()==atlasSettings.size()&&!std::memcmp(settings.data(),atlasSettings.data(),settings.size()*sizeof(ProbeSettings)))return;
        const auto tableCount=bindings.size()+((bindings.size()*2-1)*3+19)/20;
        std::vector<const Probe*> unique;std::vector<UINT> indices;
        for(const auto& b:bindings){const auto found=std::find(unique.begin(),unique.end(),b.resource);indices.push_back(UINT(found-unique.begin()));if(found==unique.end())unique.push_back(b.resource);}
        struct Packed {const Probe* resource;};std::vector<Packed> packing;for(auto* p:unique)packing.push_back({p});
        UINT w=0,h=0;const auto regions=SceneProbeAtlas::layout(packing,w,h);
        std::vector<ProbeSpatialShape> shapes;for(const auto& b:bindings){const auto& p=b.settings;shapes.push_back({p.minimum[0],p.minimum[1],p.minimum[2],p.maximum[0],p.maximum[1],p.maximum[2],p.localX[0],p.localX[1],p.localX[2],p.localX[3],p.localY[0],p.localY[1],p.localY[2],p.localY[3],p.localZ[0],p.localZ[1],p.localZ[2],p.localZ[3]});}
        releaseAtlas();atlasSpatial.update(shapes);
        if(!paddingKernel.p){const D3D12_DESCRIPTOR_RANGE srv{D3D12_DESCRIPTOR_RANGE_TYPE_SRV,1,0,0,0},uav{D3D12_DESCRIPTOR_RANGE_TYPE_UAV,1,0,0,0};D3D12_ROOT_PARAMETER params[3]{};params[0].ParameterType=D3D12_ROOT_PARAMETER_TYPE_CBV;params[1].ParameterType=params[2].ParameterType=D3D12_ROOT_PARAMETER_TYPE_DESCRIPTOR_TABLE;params[1].DescriptorTable={1,&srv};params[2].DescriptorTable={1,&uav};
            D3D12_ROOT_SIGNATURE_DESC rd{};rd.NumParameters=3;rd.pParameters=params;paddingRoot=gpu.rootSignature(rd);paddingKernel=gpu.computePipeline(paddingRoot.p,Device::shader(probeAtlasPaddingSource,"HBProbeAtlasPadding","Fill","cs_5_0"));}
        D3D12_RESOURCE_DESC d{};d.Dimension=D3D12_RESOURCE_DIMENSION_TEXTURE2D;d.Width=w;d.Height=h;d.DepthOrArraySize=1;d.MipLevels=1;d.Format=DXGI_FORMAT_R16G16B16A16_FLOAT;d.SampleDesc.Count=1;d.Flags=D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS;
        atlasImage.value=gpu.committed(D3D12_HEAP_TYPE_DEFAULT,d,D3D12_RESOURCE_STATE_COPY_DEST,nullptr,"Direct3D12 probe atlas");atlasImage.state=D3D12_RESOURCE_STATE_COPY_DEST;atlasImage.width=w;atlasImage.height=h;atlasImage.format=d.Format;
        atlasSH=gpu.buffer(unique.size()*9*16,D3D12_RESOURCE_STATE_COPY_DEST,D3D12_RESOURCE_FLAG_NONE);
        for(std::size_t i=0;i<unique.size();i++){const auto& p=*unique[i];const auto& rect=regions[i];auto& filtered=const_cast<d3d12::Texture&>(p.filtered);auto& coefficients=const_cast<Buffer&>(p.coefficients);
            gpu.transition(filtered,D3D12_RESOURCE_STATE_COPY_SOURCE);gpu.transition(atlasImage,D3D12_RESOURCE_STATE_COPY_DEST);
            for(UINT level=0;level<p.mips;level++){const UINT size=p.size>>level;for(UINT face=0;face<6;face++){D3D12_TEXTURE_COPY_LOCATION dst{},src{};dst.pResource=atlasImage.get();src.pResource=filtered.get();dst.Type=src.Type=D3D12_TEXTURE_COPY_TYPE_SUBRESOURCE_INDEX;src.SubresourceIndex=level+face*p.mips;gpu.list->CopyTextureRegion(&dst,rect.x+face*(size+2)+1,rect.y+2*p.size-2*size+2*level+1,0,&src,nullptr);++atlasCopies_;}}
            gpu.transition(filtered,readable);gpu.transition(atlasImage,D3D12_RESOURCE_STATE_UNORDERED_ACCESS);
            for(UINT level=0;level<p.mips;level++){const UINT size=p.size>>level;const std::array<UINT,8> values{rect.x,rect.y,p.size,p.mips,level,size,0,0};gpu.reserveTables(2);auto srvs=gpu.table(1),uavs=gpu.table(1);
                D3D12_SHADER_RESOURCE_VIEW_DESC v{};v.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;v.Format=DXGI_FORMAT_R16G16B16A16_FLOAT;v.ViewDimension=D3D12_SRV_DIMENSION_TEXTURE2DARRAY;v.Texture2DArray.MipLevels=p.mips;v.Texture2DArray.ArraySize=6;gpu.device->CreateShaderResourceView(filtered.get(),&v,srvs.cpu);
                D3D12_UNORDERED_ACCESS_VIEW_DESC u{};u.Format=d.Format;u.ViewDimension=D3D12_UAV_DIMENSION_TEXTURE2D;gpu.device->CreateUnorderedAccessView(atlasImage.get(),nullptr,&u,uavs.cpu);
                auto* list=gpu.list.p;list->SetComputeRootSignature(paddingRoot.p);list->SetPipelineState(paddingKernel.p);list->SetComputeRootConstantBufferView(0,gpu.constants(values.data(),sizeof(values)));list->SetComputeRootDescriptorTable(1,srvs.gpu);list->SetComputeRootDescriptorTable(2,uavs.gpu);list->Dispatch((4*size+4+63)/64,6,1);++atlasPaddingDispatches_;++probeDispatches_;}
            gpu.transition(coefficients,D3D12_RESOURCE_STATE_COPY_SOURCE);gpu.list->CopyBufferRegion(atlasSH.get(),i*9*16,coefficients.get(),0,9*16);gpu.transition(coefficients,readable);}
        gpu.transition(atlasImage,readable);gpu.transition(atlasSH,readable);
        std::vector<SceneProbeAtlas::Record> packet;for(std::size_t i=0;i<bindings.size();i++){const auto& p=*bindings[i].resource;auto set=bindings[i].settings;set.maximum[3]=float(p.mips-1);const auto& rect=regions[indices[i]];packet.push_back({set,{float(rect.x),float(rect.y),float(p.size),float(indices[i])}});}
        packet.resize(tableCount);std::memcpy(reinterpret_cast<char*>(packet.data())+bindings.size()*sizeof(SceneProbeAtlas::Record),atlasSpatial.data().data(),atlasSpatial.data().size()*16);
        atlasTable=gpu.buffer(packet.data(),packet.size()*sizeof(SceneProbeAtlas::Record),readable);++atlasUploads_;atlasMetadataBytes_+=packet.size()*sizeof(SceneProbeAtlas::Record);atlasMaps_=unique.size();
        atlasView=views.take();gpu.device->CreateShaderResourceView(atlasImage.get(),nullptr,atlasView);
        D3D12_SHADER_RESOURCE_VIEW_DESC b{};b.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;b.ViewDimension=D3D12_SRV_DIMENSION_BUFFER;b.Buffer.StructureByteStride=16;
        b.Buffer.NumElements=UINT(packet.size()*sizeof(SceneProbeAtlas::Record)/16);atlasTableView=views.take();gpu.device->CreateShaderResourceView(atlasTable.get(),&b,atlasTableView);
        b.Buffer.NumElements=UINT(unique.size()*9);atlasSHView=views.take();gpu.device->CreateShaderResourceView(atlasSH.get(),&b,atlasSHView);
        atlasCount=UINT(bindings.size());atlasInfluence=std::any_of(bindings.begin(),bindings.end(),[](const ProbeBinding& b){return b.settings.blendPositive[3]>0;});atlasStamps=std::move(stamps);atlasSettings=std::move(settings);
    }
    void setSkyIntensity(float intensity){if(!std::isfinite(intensity)||intensity<0)throw std::runtime_error("Sky intensity invalid");skySettings.center[3]=intensity;}
    // SceneRenderer::createDataTexture: 2D/array/cube/volume, RGBA8 (unorm/sRGB), RG/RGBA 16F/32F, explicit RGBA8 mips.
    // ponytail: generated mips only for 2D RGBA8 (the D3D12 mip kernel's format); others throw until a game needs them.
    Texture createDataTexture(std::uint32_t w,std::uint32_t h,const std::vector<std::uint8_t>& bytes,std::uint32_t channels=4,bool floating=false,std::uint32_t layers=1,bool srgb=false,bool array=false,const std::string& dimension="2d",bool mipmaps=false,bool half=false,const std::vector<TextureMipLevel>& mipLevels={}){record();
        if(half&&!floating)throw std::runtime_error("Half texture must be floating");
        const std::uint32_t componentBytes=half?2u:floating?4u:1u;const bool cube=dimension=="cube",volume=dimension=="volume";const UINT limit=volume?D3D12_REQ_TEXTURE3D_U_V_OR_W_DIMENSION:D3D12_REQ_TEXTURE2D_U_OR_V_DIMENSION;
        if((dimension!="2d"&&!cube&&!volume)||(array&&(cube||volume))||!w||!h||w>limit||h>limit||!layers||layers>D3D12_REQ_TEXTURE2D_ARRAY_AXIS_DIMENSION||(cube&&(layers!=6||w!=h))||(!array&&!cube&&!volume&&layers!=1)||(channels!=4&&!(floating&&channels==2))||(srgb&&(floating||channels!=4)))throw std::runtime_error("Material texture dimensions or bytes invalid");
        const std::uint64_t pitch=std::uint64_t(w)*channels*componentBytes;if(pitch*h*layers!=bytes.size())throw std::runtime_error("Material texture dimensions or bytes invalid");
        if(half){for(std::size_t i=0;i<bytes.size();i+=2){std::uint16_t v;std::memcpy(&v,bytes.data()+i,2);if((v&0x7c00u)==0x7c00u)throw std::runtime_error("Half texture must be finite");}}
        else if(floating){for(std::size_t i=0;i<bytes.size();i+=4){float v;std::memcpy(&v,bytes.data()+i,4);if(!std::isfinite(v))throw std::runtime_error("2D float texture must be finite");}}
        if(!mipLevels.empty()){
            if(mipmaps||floating||channels!=4)throw std::runtime_error("Explicit mips require RGBA8 without automatic generation");
            auto lw=w,lh=h,ld=layers;
            for(const auto& level:mipLevels){if(lw==1&&lh==1&&(!volume||ld==1))throw std::runtime_error("Explicit mip count exceeds the texture dimensions");lw=std::max(1u,lw/2);lh=std::max(1u,lh/2);if(volume)ld=std::max(1u,ld/2);if(level.width!=lw||level.height!=lh||level.layers!=ld||level.rgba.size()!=std::uint64_t(lw)*lh*ld*4)throw std::runtime_error("Explicit mip dimensions or bytes invalid");}
        }
        if(mipmaps){if(floating||array||cube||volume)throw std::runtime_error("Direct3D12 generated mips need a 2D RGBA8 data texture");return createTexture(w,h,bytes,srgb,true);}
        const DXGI_FORMAT format=half?(channels==2?DXGI_FORMAT_R16G16_FLOAT:DXGI_FORMAT_R16G16B16A16_FLOAT):floating?(channels==2?DXGI_FORMAT_R32G32_FLOAT:DXGI_FORMAT_R32G32B32A32_FLOAT):(srgb?DXGI_FORMAT_R8G8B8A8_UNORM_SRGB:DXGI_FORMAT_R8G8B8A8_UNORM);
        const UINT mips=UINT(mipLevels.size()+1);D3D12_RESOURCE_DESC d{};d.Dimension=volume?D3D12_RESOURCE_DIMENSION_TEXTURE3D:D3D12_RESOURCE_DIMENSION_TEXTURE2D;d.Width=w;d.Height=h;d.DepthOrArraySize=UINT16(layers);d.MipLevels=UINT16(mips);d.Format=format;d.SampleDesc.Count=1;
        // Subresource order is mip + layer*mips; each explicit level holds every layer (or slice) back to back.
        std::vector<const void*> data;const auto level=[&](UINT m)->const std::uint8_t*{return m?mipLevels[m-1].rgba.data():bytes.data();};
        if(volume){for(UINT m=0;m<mips;m++)data.push_back(level(m));}
        else{for(UINT layer=0;layer<layers;layer++)for(UINT m=0;m<mips;m++){const std::uint64_t lw=std::max(1u,w>>m),lh=std::max(1u,h>>m);data.push_back(level(m)+layer*lw*lh*channels*componentBytes);}}
        ++uploads_;Texture t;static_cast<d3d12::Texture&>(t)=gpu.texture(d,data);t.mips=mips;
        // A one-layer cookie still binds to Texture2DArray in HLSL.
        D3D12_SHADER_RESOURCE_VIEW_DESC v{};v.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;v.Format=format;
        if(volume){v.ViewDimension=D3D12_SRV_DIMENSION_TEXTURE3D;v.Texture3D.MipLevels=mips;}
        else if(cube){v.ViewDimension=D3D12_SRV_DIMENSION_TEXTURECUBE;v.TextureCube.MipLevels=mips;}
        else if(array){v.ViewDimension=D3D12_SRV_DIMENSION_TEXTURE2DARRAY;v.Texture2DArray.MipLevels=mips;v.Texture2DArray.ArraySize=layers;}
        else{v.ViewDimension=D3D12_SRV_DIMENSION_TEXTURE2D;v.Texture2D.MipLevels=mips;}
        t.srv=views.take();gpu.device->CreateShaderResourceView(t.get(),&v,t.srv);return t;
    }
    void setProgramParameters(Program& program,const std::vector<float>& values){record();
        if(!SceneRenderer::finite(values)){throw std::runtime_error("Material parameters invalid");}
        if(program.current==values&&program.parameters.value.p)return;
        const std::vector<float> defaults{0};const auto& data=values.empty()?defaults:values;
        if(program.current.size()!=values.size()||!program.parameters.value.p){gpu.retire(std::move(program.parameters.value));program.parameters=gpu.buffer(data.size()*4,readable,D3D12_RESOURCE_FLAG_NONE);}
        gpu.update(program.parameters,data.data(),data.size()*4);program.current=values;
    }
    void validateProgram(const Program& out){
        ReflectedLayout check;for(const auto* code:{&out.ps,&out.shadow,&out.surface})check.reflect(*code);
        if(check.srvs.size()>slots.size()||check.samplers>16||!check.uavs.empty()||std::any_of(check.cbuffers.begin(),check.cbuffers.end(),[&](const auto& c){return !cbuffers.count(c.first)||c.second>cbuffers.at(c.first);}))throw std::runtime_error("Material program bindings exceed the scene root signature");
    }
    Program createProgram(const std::string& declarations,const std::string& evaluation,const std::vector<float>& parameters){
        if(!SceneRenderer::finite(parameters))throw std::runtime_error("Material parameters invalid");
        const auto base=SceneRenderer::materialProgramBase(declarations,evaluation),surface=SceneRenderer::surfaceShader(base);Program out;
        auto ps=std::async(std::launch::async,[&]{return Device::shader(base,"HBNodeMaterial","PS","ps_5_0");}),surfaceCode=std::async(std::launch::async,[&]{return Device::shader(surface,"HBNodeMaterial","PS","ps_5_0");});out.shadow=Device::shader(base,"HBNodeMaterial","ShadowPS","ps_5_0");out.ps=ps.get();out.surface=surfaceCode.get();
        validateProgram(out);
        setProgramParameters(out,parameters);return out;
    }
    Program createProgramAsync(const std::string& declarations,const std::string& evaluation,const std::vector<float>& parameters){
        if(!SceneRenderer::finite(parameters))throw std::runtime_error("Material parameters invalid");
        Program out;
        out.preparationBase=std::make_shared<const std::string>(SceneRenderer::materialProgramBase(declarations,evaluation));
        out.preparationSurface=std::make_shared<const std::string>(SceneRenderer::surfaceShader(*out.preparationBase));
        pollProgramPreparation(out);
        setProgramParameters(out,parameters);return out;
    }
    Program createSurfaceProgram(const std::string& declarations,const std::string& evaluation,const std::vector<float>& parameters){return createProgram("#define HB_NODE_SURFACE 1\n"+declarations,evaluation,parameters);}
    Program createSurfaceProgramAsync(const std::string& declarations,const std::string& evaluation,const std::vector<float>& parameters){return createProgramAsync("#define HB_NODE_SURFACE 1\n"+declarations,evaluation,parameters);}
    bool pollProgramPreparation(Program& program){
        if(program.ready())return true;
        if(!program.preparationBase)return false;
        for(std::size_t i=0;i<program.preparation.size();++i)if(!program.preparation[i]){
            program.preparation[i]=prepareBytecode(i==2?program.preparationSurface:program.preparationBase,"HBNodeMaterial",i==1?"ShadowPS":"PS","ps_5_0");
        }
        using Status=detail::ShaderPreparationQueue::Status;
        for(const auto& job:program.preparation)if(!job||job->status.load(std::memory_order_acquire)!=Status::ready)return false;
        program.ps=program.preparation[0]->code;program.shadow=program.preparation[1]->code;program.surface=program.preparation[2]->code;
        try{validateProgram(program);}catch(...){program.ps.clear();program.shadow.clear();program.surface.clear();throw;}
        program.preparation={};program.preparationBase.reset();program.preparationSurface.reset();return true;
    }
    void release(Program& program){gpu.retire(std::move(program.parameters.value));program={};}
    void setGeometryScene(const Texture* value){geometryScene=value;}
    void setPathEnvironment(const Texture* value){pathEnvironment=value;}
    void setDistanceFieldScene(const Texture* value){distanceField=value;}
    void setPreviousInstances(Instances& target,const std::vector<Matrix>& values){record();
        if(target.positionsOnly()||values.size()!=target.count){throw std::runtime_error("Previous instance dimensions invalid");}
        for(const auto& m:values){if(!SceneRenderer::finite(m))throw std::runtime_error("Previous instance matrix invalid");}
        if(values==target.previousValues){return;}
        if(!target.previous.value.p){target.previous=gpu.buffer(std::uint64_t(target.capacity)*64,readable,D3D12_RESOURCE_FLAG_NONE);}
        gpu.update(target.previous,values.data(),values.size()*64);target.previousValues=values;
    }
    void releaseMotion(Instances& t){gpu.retire(std::move(t.previous.value));t.previous.size=0;t.previousValues.clear();}
    void releaseMotion(Deformation& t){gpu.retire(std::move(t.previousPose.value));t.previousPose.size=0;t.previous.clear();}
    Texture createRenderTarget(std::uint32_t w,std::uint32_t h,bool stencil=false){record();++uploads_;
        if(!w||!h||w>D3D12_REQ_TEXTURE2D_U_OR_V_DIMENSION||h>D3D12_REQ_TEXTURE2D_U_OR_V_DIMENSION)throw std::runtime_error("2D target dimensions invalid");
        Texture out;static_cast<d3d12::Texture&>(out)=gpu.renderTarget(w,h,DXGI_FORMAT_R8G8B8A8_UNORM,{0,0,0,0});out.srv=views.take();gpu.device->CreateShaderResourceView(out.get(),nullptr,out.srv);
        if(stencil){D3D12_RESOURCE_DESC d{};d.Dimension=D3D12_RESOURCE_DIMENSION_TEXTURE2D;d.Width=w;d.Height=h;d.DepthOrArraySize=1;d.MipLevels=1;d.Format=DXGI_FORMAT_D24_UNORM_S8_UINT;d.SampleDesc.Count=1;d.Flags=D3D12_RESOURCE_FLAG_ALLOW_DEPTH_STENCIL;
            D3D12_CLEAR_VALUE c{};c.Format=d.Format;c.DepthStencil.Depth=1;out.stencil.value=gpu.committed(D3D12_HEAP_TYPE_DEFAULT,d,D3D12_RESOURCE_STATE_DEPTH_WRITE,&c,"Direct3D12 2D stencil");out.stencil.state=D3D12_RESOURCE_STATE_DEPTH_WRITE;out.stencilView=gpu.dsvs.take();gpu.device->CreateDepthStencilView(out.stencil.get(),nullptr,out.stencilView);}
        gpu.transition(out,readable);return out;
    }
    void begin2D(Texture& target,const SceneFrame& value,bool clear=false){record();
        if(!begun||activeProbe||active2D||activeShadow>=0||!target.renderTarget()||!SceneRenderer::finite(value.viewProjection)||!SceneRenderer::finite(value.viewport)||!SceneRenderer::finite(value.clear)||(value.scissor&&!SceneRenderer::finite(*value.scissor)))throw std::runtime_error("2D pass invalid");
        if(value.viewport[2]<=0||value.viewport[3]<=0||value.viewport[0]<0||value.viewport[1]<0||value.viewport[0]+value.viewport[2]>target.width||value.viewport[1]+value.viewport[3]>target.height)throw std::runtime_error("2D pass viewport invalid");
        saved2D=frame;frame=value;active2D=&target;++passes2D_;gpu.transition(target,D3D12_RESOURCE_STATE_RENDER_TARGET);
        if(clear){gpu.list->ClearRenderTargetView(target.rtv,value.clear.data(),0,nullptr);if(target.stencilView.ptr)gpu.list->ClearDepthStencilView(target.stencilView,D3D12_CLEAR_FLAG_DEPTH|D3D12_CLEAR_FLAG_STENCIL,1,0,0,nullptr);}
    }
    void end2D(){if(!active2D)return;gpu.transition(*active2D,readable);active2D=nullptr;frame=saved2D;}
    // Same sequence as SceneRenderer::drawParticles -> ParticleRenderer::drawInto (compact, optional bitonic sort, indirect draw).
    // ponytail: compaction and sorting run on every draw; cache by revision/camera like ParticleRenderer if profiling asks.
    void drawParticles(const Particles& particles,ParticleStyle style={},const Texture* texture=nullptr,std::uint32_t sampling=0,const Bindings2D* twoD=nullptr){record();
        if(!begun||activeShadow>=0||sampling>=54){throw std::runtime_error("Particle scene pass or texture invalid");}
        if(active2D)throw std::runtime_error("Particle offscreen pass invalid");
        style.maskMode=twoD?static_cast<std::uint32_t>(twoD->settings.pass[1]):0;const auto* mask=twoD?twoD->maps[0]:nullptr;style.viewProjection=frame.viewProjection;style.exposure=frame.exposure;const bool toHDR=hdr.texture.value.p&&!activeProbe;style.hdr=toHDR;
        const auto blend=static_cast<std::size_t>(style.blend);
        if(!SceneRenderer::finite(style.sheet)||style.sheet[0]<1||style.sheet[0]>256||style.sheet[1]<1||style.sheet[1]>256||style.sheet[2]<0||style.sheet[2]>100||style.sheet[3]<0||!SceneRenderer::finite(style.viewProjection)||!SceneRenderer::finite(style.world)||!SceneRenderer::finite(style.view)||!SceneRenderer::finite(style.eye)||!SceneRenderer::finite(style.right)||!SceneRenderer::finite(style.up)||!SceneRenderer::finite(style.color)||!SceneRenderer::finite(style.endColor)||!std::isfinite(style.size)||style.size<0||!std::isfinite(style.endScale)||style.endScale<0||!std::isfinite(style.projectionY)||style.projectionY<=0||!std::isfinite(style.minSize)||style.minSize<0||!std::isfinite(style.maxSize)||style.maxSize<style.minSize||!std::isfinite(style.exposure)||style.exposure<0||blend>=3||static_cast<unsigned>(style.sort)>6||style.maskMode>2||(style.maskMode&&!mask))throw std::runtime_error("GPU particle render style invalid");
        prepareParticles();auto& source=const_cast<Buffer&>(particles.records());gpu.transition(source,readable);
        if(particleCapacity<particles.count()){std::size_t capacity=1;while(capacity<particles.count())capacity*=2;gpu.retire(std::move(particleAlive.value));gpu.retire(std::move(particleKeys.value));particleAlive=gpu.buffer(capacity*4,readable,D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS);particleKeys=gpu.buffer(capacity*4,D3D12_RESOURCE_STATE_UNORDERED_ACCESS,D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS);particleCapacity=capacity;++particleIndexAllocations_;}
        ParticleRenderer::Constants data{style.viewProjection,style.world,style.view,{style.right[0],style.right[1],style.right[2],style.size},{style.up[0],style.up[1],style.up[2],style.endScale},style.color,style.endColor,{texture?1.f:0.f,style.hdr?1.f:0.f,style.toneMapped?1.f:0.f,style.exposure},{style.projectionY,style.minSize,style.maxSize,style.perspective?1.f:0.f},{style.eye[0],style.eye[1],style.eye[2],style.textureFlipY?1.f:0.f},{0,static_cast<UINT>(style.sort),0,0},{float(style.maskMode),0,0,0},style.sheet};
        // Compact living indices with an append counter, then copy the count into the indirect draw arguments.
        const UINT zero=0;gpu.update(particleCounter,&zero,4);gpu.transition(particleAlive,D3D12_RESOURCE_STATE_UNORDERED_ACCESS);
        particleDispatch(particleCompact.p,&data,sizeof(data),particles.count(),[&](const DescriptorTable& s,const DescriptorTable& u){const auto v=particleView(UINT(particles.count()));gpu.device->CreateShaderResourceView(source.get(),&v,s.cpu);particleUav(u,0,particleAlive.get(),UINT(particleCapacity),4,particleCounter.get());nullParticleUav(u,1);});
        gpu.transition(particleCounter,D3D12_RESOURCE_STATE_COPY_SOURCE);gpu.transition(particleArguments,D3D12_RESOURCE_STATE_COPY_DEST);gpu.list->CopyBufferRegion(particleArguments.get(),4,particleCounter.get(),0,4);gpu.transition(particleArguments,D3D12_RESOURCE_STATE_INDIRECT_ARGUMENT);gpu.transition(particleCounter,D3D12_RESOURCE_STATE_UNORDERED_ACCESS);
        if(data.sorting[1]){
            std::size_t sortCapacity=1;while(sortCapacity<particles.count())sortCapacity*=2;data.sorting[0]=UINT(sortCapacity);
            const auto sortViews=[&](const DescriptorTable& s,const DescriptorTable& u){const auto v=particleView(UINT(particles.count()));gpu.device->CreateShaderResourceView(source.get(),&v,s.cpu);particleUav(u,0,particleAlive.get(),UINT(particleCapacity),4);particleUav(u,1,particleKeys.get(),UINT(particleCapacity),4);};
            const auto uavBarrier=[&]{D3D12_RESOURCE_BARRIER b[2]{};b[0].Type=b[1].Type=D3D12_RESOURCE_BARRIER_TYPE_UAV;b[0].UAV.pResource=particleAlive.get();b[1].UAV.pResource=particleKeys.get();gpu.list->ResourceBarrier(2,b);};
            uavBarrier();particleDispatch(particleSortInitial.p,&data,sizeof(data),sortCapacity,sortViews);
            for(std::size_t stage=2;stage<=sortCapacity;stage*=2)for(std::size_t stride=stage/2;stride;stride/=2){data.sorting[2]=UINT(stage);data.sorting[3]=UINT(stride);uavBarrier();++particleSortPasses_;particleDispatch(particleSortStep.p,&data,sizeof(data),sortCapacity,sortViews);}
            uavBarrier();
        }
        gpu.transition(particleAlive,readable);
        const UINT key=UINT(blend)+3u*((style.depthTest?1u:0u)|(style.depthWrite?2u:0u))+12u*(toHDR?1u:0u);auto& pso=particlePipelines[key];
        if(!pso.p){auto d=Device::defaults(particleDrawRoot.p,particleVS,particlePS,toHDR?DXGI_FORMAT_R16G16B16A16_FLOAT:DXGI_FORMAT_R8G8B8A8_UNORM,DXGI_FORMAT_D32_FLOAT);
            auto& t=d.BlendState.RenderTarget[0];t.BlendEnable=blend!=2;t.SrcBlend=D3D12_BLEND_SRC_ALPHA;t.DestBlend=blend==1?D3D12_BLEND_ONE:D3D12_BLEND_INV_SRC_ALPHA;t.BlendOp=D3D12_BLEND_OP_ADD;t.SrcBlendAlpha=D3D12_BLEND_ONE;t.DestBlendAlpha=D3D12_BLEND_INV_SRC_ALPHA;t.BlendOpAlpha=D3D12_BLEND_OP_ADD;t.LogicOp=D3D12_LOGIC_OP_NOOP;
            d.DepthStencilState.DepthFunc=style.depthTest?D3D12_COMPARISON_FUNC_LESS_EQUAL:D3D12_COMPARISON_FUNC_ALWAYS;d.DepthStencilState.DepthWriteMask=style.depthWrite?D3D12_DEPTH_WRITE_MASK_ALL:D3D12_DEPTH_WRITE_MASK_ZERO;pso=gpu.pipeline(d);}
        gpu.reserveTables(5);auto vsTable=gpu.table(2),psTable=gpu.table(3);{const auto v=particleView(UINT(particles.count()));gpu.device->CreateShaderResourceView(source.get(),&v,vsTable.cpuAt(0));D3D12_SHADER_RESOURCE_VIEW_DESC a{};a.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;a.ViewDimension=D3D12_SRV_DIMENSION_BUFFER;a.Buffer.NumElements=UINT(particleCapacity);a.Buffer.StructureByteStride=4;gpu.device->CreateShaderResourceView(particleAlive.get(),&a,vsTable.cpuAt(1));}
        {D3D12_SHADER_RESOURCE_VIEW_DESC n{};n.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;n.Format=DXGI_FORMAT_R8G8B8A8_UNORM;n.ViewDimension=D3D12_SRV_DIMENSION_TEXTURE2D;n.Texture2D.MipLevels=1;for(UINT i=0;i<3;i++)gpu.device->CreateShaderResourceView(nullptr,&n,psTable.cpuAt(i));
            if(texture){gpu.device->CopyDescriptorsSimple(1,psTable.cpuAt(0),texture->srv,D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV);}
            if(mask)gpu.device->CopyDescriptorsSimple(1,psTable.cpuAt(2),mask->srv,D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV);}
        const auto samplers=samplerTable({sampling});
        const auto& r=frame.viewport;const bool custom=r[2]>0&&r[3]>0;const D3D12_VIEWPORT viewport{custom?r[0]:0,custom?r[1]:0,custom?r[2]:float(surfaceWidth),custom?r[3]:float(surfaceHeight),0,1};const auto crop=frame.scissor.value_or(std::array<float,4>{viewport.TopLeftX,viewport.TopLeftY,viewport.Width,viewport.Height});const D3D12_RECT scissor{LONG(std::floor(crop[0])),LONG(std::floor(crop[1])),LONG(std::ceil(crop[0]+crop[2])),LONG(std::ceil(crop[1]+crop[3]))};
        if(toHDR){gpu.transition(hdr.texture,D3D12_RESOURCE_STATE_RENDER_TARGET);hdrPending=true;}else gpu.transition(color,D3D12_RESOURCE_STATE_RENDER_TARGET);
        auto* list=gpu.list.p;list->SetGraphicsRootSignature(particleDrawRoot.p);list->SetPipelineState(pso.p);list->SetGraphicsRootConstantBufferView(0,gpu.constants(&data,sizeof(data)));list->SetGraphicsRootDescriptorTable(1,vsTable.gpu);list->SetGraphicsRootDescriptorTable(2,psTable.gpu);list->SetGraphicsRootDescriptorTable(3,samplers);
        list->OMSetRenderTargets(1,toHDR?&hdr.rtv:&color.rtv,FALSE,&depth.dsv);list->RSSetViewports(1,&viewport);list->RSSetScissorRects(1,&scissor);list->IASetPrimitiveTopology(D3D_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
        list->ExecuteIndirect(particleDrawSignature.p,1,particleArguments.get(),0,nullptr,0);++draws_;
        gpu.keep(source.get());if(texture)gpu.keep(texture->get());if(mask)gpu.keep(mask->get());
    }
    // For passes kept outside this class (VisualEffects.hpp): the picture and depth being drawn. drawing marks the HDR picture as used.
    struct EffectTarget {Device& gpu;D3D12_CPU_DESCRIPTOR_HANDLE rtv;d3d12::Texture& depth;const SceneFrame& frame;UINT width,height;bool hdr,depthTest;};
    EffectTarget effectTarget(bool drawing){record();const bool toHDR=hdr.texture.value.p;if(drawing){if(!begun||activeProbe||active2D||activeShadow>=0)throw std::runtime_error("Visual effect scene pass invalid");if(toHDR){gpu.transition(hdr.texture,D3D12_RESOURCE_STATE_RENDER_TARGET);hdrPending=true;}else gpu.transition(color,D3D12_RESOURCE_STATE_RENDER_TARGET);++draws_;}return {gpu,toHDR?hdr.rtv:color.rtv,depth,frame,surfaceWidth,surfaceHeight,toHDR,true};}
    void setPostLookup(const Texture* value){if(value&&(value->height<2||value->height>64||value->width!=value->height*value->height))throw std::runtime_error("Post lookup texture owner/dimensions invalid");postLookup=value;}
    void releaseTransmission(){views.give(transmissionView);views.give(transmissionDepthView);transmissionView=transmissionDepthView={};gpu.retire(std::move(transmissionImage.value));gpu.retire(std::move(transmissionDepth.value));transmissionImage.width=transmissionImage.height=0;transmissionMips=0;transmissionReady=false;}
    // Same as SceneRenderer::captureTransmission: copy the HDR opaque pass and depth, then build the mip chain.
    void captureTransmission(){record();
        if(!frame.transmission||!hdr.texture.value.p||activeProbe||activeShadow>=0)throw std::runtime_error("Transmission opaque pass required");
        if(transmissionImage.width!=surfaceWidth||transmissionImage.height!=surfaceHeight){
            releaseTransmission();UINT mips=1;for(UINT extent=std::max(surfaceWidth,surfaceHeight);extent>1;extent/=2)++mips;
            D3D12_RESOURCE_DESC d{};d.Dimension=D3D12_RESOURCE_DIMENSION_TEXTURE2D;d.Width=surfaceWidth;d.Height=surfaceHeight;d.DepthOrArraySize=1;d.MipLevels=UINT16(mips);d.Format=DXGI_FORMAT_R16G16B16A16_FLOAT;d.SampleDesc.Count=1;d.Flags=D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS;
            transmissionImage.value=gpu.committed(D3D12_HEAP_TYPE_DEFAULT,d,readable,nullptr,"Direct3D12 transmission HDR");transmissionImage.state=readable;transmissionImage.width=surfaceWidth;transmissionImage.height=surfaceHeight;transmissionImage.format=d.Format;transmissionMips=mips;
            transmissionView=views.take();gpu.device->CreateShaderResourceView(transmissionImage.get(),nullptr,transmissionView);++transmissionAllocations_;
            d.MipLevels=1;d.Format=DXGI_FORMAT_R32_TYPELESS;d.Flags=D3D12_RESOURCE_FLAG_NONE;transmissionDepth.value=gpu.committed(D3D12_HEAP_TYPE_DEFAULT,d,readable,nullptr,"Direct3D12 transmission depth");transmissionDepth.state=readable;transmissionDepth.width=surfaceWidth;transmissionDepth.height=surfaceHeight;
            D3D12_SHADER_RESOURCE_VIEW_DESC v{};v.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;v.Format=DXGI_FORMAT_R32_FLOAT;v.ViewDimension=D3D12_SRV_DIMENSION_TEXTURE2D;v.Texture2D.MipLevels=1;transmissionDepthView=views.take();gpu.device->CreateShaderResourceView(transmissionDepth.get(),&v,transmissionDepthView);
        }
        gpu.transition(hdr.texture,D3D12_RESOURCE_STATE_COPY_SOURCE);gpu.transition(transmissionImage,D3D12_RESOURCE_STATE_COPY_DEST);
        D3D12_TEXTURE_COPY_LOCATION dst{},src{};dst.pResource=transmissionImage.get();src.pResource=hdr.texture.get();dst.Type=src.Type=D3D12_TEXTURE_COPY_TYPE_SUBRESOURCE_INDEX;gpu.list->CopyTextureRegion(&dst,0,0,0,&src,nullptr);
        gpu.transition(depth,D3D12_RESOURCE_STATE_COPY_SOURCE);gpu.transition(transmissionDepth,D3D12_RESOURCE_STATE_COPY_DEST);gpu.list->CopyResource(transmissionDepth.get(),depth.get());
        gpu.transition(depth,D3D12_RESOURCE_STATE_DEPTH_WRITE);gpu.transition(transmissionDepth,readable);gpu.transition(hdr.texture,D3D12_RESOURCE_STATE_RENDER_TARGET);gpu.transition(transmissionImage,readable);
        generateMips(transmissionImage,transmissionMips,DXGI_FORMAT_R16G16B16A16_FLOAT,DXGI_FORMAT_R16G16B16A16_FLOAT,false);transmissionReady=true;++transmissionCopies_;
    }
    // Display clear colour in the HDR target; keepDisplayColors: the value that tone mapping turns back into it.
    static std::array<float,4> hdrClear(const SceneFrame& value){auto c=value.clear;for(std::size_t i=0;i<3;i++){float& v=c[i];v=v<=.04045f?v/12.92f:std::pow((v+.055f)/1.055f,2.4f);if(value.keepDisplayColors){v=std::clamp(v,0.f,1.f);const float a=2.51f-2.43f*v,b=.03f-.59f*v;v=(std::sqrt(b*b+.56f*a*v)-b)/(2*a)/std::max(value.exposure,1e-4f);}}return c;}
    void begin(const SceneFrame& value){
        // Sharper mips while upscaling: the output has more pixels than the rendered image.
        if(const float bias=mipBias();std::abs(bias-samplerBias)>.01f){samplerBias=bias;if(gpu.isRecording()){closeTiming();gpu.end();}gpu.waitIdle();samplerTables.clear();samplerUsed=0;}
        record();
        endProbe();end2D();endShadow();for(const auto& light:lights)if(light.position[3]<3&&light.cone[3]>0&&light.cone[3]+(light.position[3]==1?5:0)>shadows.size())throw std::runtime_error("Shadow light reference invalid");
        // ponytail: post settings are range-checked by BloomPass::begin on the D3D11 path; here only finiteness is enforced.
        if(value.postProcess)for(const auto* row:{&value.postProcess->grade,&value.postProcess->filter,&value.postProcess->effects,&value.postProcess->vignette,&value.postProcess->vignetteColor,&value.postProcess->balance,&value.postProcess->lift,&value.postProcess->gamma,&value.postProcess->gain,&value.postProcess->lens,&value.postProcess->bokeh,&value.postProcess->focus,&value.postProcess->occlusion,&value.postProcess->lookup,&value.postProcess->camera,&value.postProcess->exposure,&value.postProcess->adapt})if(!SceneRenderer::finite(*row))throw std::runtime_error("Post-process non-finite value");
        if(value.postProcess&&value.postProcess->lookup[1]>0&&(!postLookup||value.postProcess->lookup[1]!=float(postLookup->height)))throw std::runtime_error("Post lookup size mismatch");
        if(!SceneRenderer::finite(value.viewProjection)||!SceneRenderer::finite(value.clear)||!SceneRenderer::finite(value.viewport)||!std::isfinite(value.exposure))throw std::runtime_error("Scene frame invalid");
        upscaleReady=false;if(upscaler&&value.screenEffects&&(value.viewport[2]<=0||(value.viewport[2]>=surfaceWidth-1.f&&value.viewport[3]>=surfaceHeight-1.f))){const auto& e=*value.screenEffects;upscaleReady=true;upscaleInverse=e.inverseVP;upscalePrevious=e.previousVP;upscaleJitter=e.jitter;upscaleHistory=e.temporal[3]>0;upscaleOrthographic=e.eye[3]>.5f;}
        frame=value;        if(dense)dense->used=false;frame=value;frame.fogRange[2]=frame.fogRange[3]=0;fogVolume=nullptr;begun=true;draws_=shadowDraws_=0;// per-frame counters, like SceneRenderer::begin
        gpu.transition(color,D3D12_RESOURCE_STATE_RENDER_TARGET);gpu.transition(depth,D3D12_RESOURCE_STATE_DEPTH_WRITE);
        gpu.list->ClearRenderTargetView(color.rtv,frame.clear.data(),0,nullptr);gpu.list->ClearDepthStencilView(depth.dsv,D3D12_CLEAR_FLAG_DEPTH,1,0,0,nullptr);tilesActive=false;uploadFrame();
        // Overlay camera view (Unity camera stack): draws over the views composed so far instead of the clear color.
        if(cameraOverlay&&!cameraSequence.empty()){gpu.transition(cameraComposite,D3D12_RESOURCE_STATE_COPY_SOURCE);gpu.transition(color,D3D12_RESOURCE_STATE_COPY_DEST);gpu.list->CopyResource(color.get(),cameraComposite.get());gpu.transition(color,D3D12_RESOURCE_STATE_RENDER_TARGET);}
        transmissionReady=false;if(!value.transmission)releaseTransmission();hdrPending=false;
        // BloomPass::begin: HDR target when bloom, transmission or post processing is requested.
        post=value.postProcess.value_or(ScenePostProcess{});
        if((!value.bloom||value.bloom->strength==0)&&!value.transmission&&!value.postProcess&&!value.screenEffects){releaseHDR();releaseScreen();}
        else{
            bloomSettings=value.bloom.value_or(SceneBloom{});if(!value.bloom)bloomSettings.strength=0;postArea=value.viewport;if(postArea[2]==0||postArea[3]==0)postArea={0,0,float(surfaceWidth),float(surfaceHeight)};
            const float right=std::min(float(surfaceWidth),postArea[0]+postArea[2]),bottom=std::min(float(surfaceHeight),postArea[1]+postArea[3]);postArea[0]=std::max(0.f,postArea[0]);postArea[1]=std::max(0.f,postArea[1]);postArea[2]=std::max(0.f,right-postArea[0]);postArea[3]=std::max(0.f,bottom-postArea[1]);
            if(postArea[2]==0||postArea[3]==0)releaseHDR();
            else{prepareBloom();const auto bw=std::max(1u,static_cast<UINT>(std::round(postArea[2]*bloomSettings.resolutionScale))),bh=std::max(1u,static_cast<UINT>(std::round(postArea[3]*bloomSettings.resolutionScale)));
                if(hdr.texture.width!=surfaceWidth||hdr.texture.height!=surfaceHeight||((bloomSettings.strength>0)&&(levels.empty()||levels.front()[0].texture.width!=bw||levels.front()[0].texture.height!=bh))||((bloomSettings.strength==0)&&!levels.empty())){
                    releaseHDR();hdr=image(surfaceWidth,surfaceHeight,true);++bloomAllocations_;for(UINT x=bw,y=bh;bloomSettings.strength>0&&levels.size()<5;){levels.push_back({image(x,y,false),image(x,y,false)});if(x==1&&y==1)break;x=std::max(1u,x/2);y=std::max(1u,y/2);}}
                const auto linear=hdrClear(value);
                gpu.transition(hdr.texture,D3D12_RESOURCE_STATE_RENDER_TARGET);gpu.list->ClearRenderTargetView(hdr.rtv,linear.data(),0,nullptr);hdrPending=true;beginScreen(value);}
        }
        cullLights(frame.viewport[2]>0?frame.viewport:std::array<float,4>{0,0,float(surfaceWidth),float(surfaceHeight)});
        if(value.viewportClear){if(!background.count)background=createMesh({{{-1,-1,0}},{{1,-1,0}},{{1,1,0}},{{-1,1,0}}},{0,1,2,0,2,3});SceneMaterial fill;fill.color=*value.viewportClear;fill.unlit=true;fill.toneMapped=false;fill.depthTest=fill.depthWrite=false;const auto vp=frame.viewProjection;frame.viewProjection=identity;draw(background,identity,identity,fill);frame.viewProjection=vp;}
    }
    // Volumetric fog of this view, after its shadow maps and before its draws; nullptr turns it off. clearSky: no sky is
    // drawn, so the fog also goes over the clear colour.
    void prepareVolumetricFog(const VolumetricFogSettings* settings,bool clearSky){
        fogVolume=nullptr;frame.fogRange[2]=frame.fogRange[3]=0;if(!settings){if(volumetric.report.active||volumetric.report.reason!="off")volumetric.clear(gpu);return;}
        record();if(uploaded!=gpu.submitted())uploadFrame();if(shadowImage.value.p)gpu.transition(shadowImage,readable);
        const auto area=frame.viewport[2]>0&&frame.viewport[3]>0?frame.viewport:std::array<float,4>{0,0,float(surfaceWidth),float(surfaceHeight)};Matrix plane=identity;
        fogVolume=volumetric.render(gpu,SceneRenderer::shader,activeCamera,frame,*settings,area,lights,lightData,shadowView,shadowDataView,&plane);if(!fogVolume)return;
        frame.fogRange[2]=settings->distance;frame.fogRange[3]=settings->global?1.f:0.f;
        if(!clearSky||cameraOverlay)return;
        SceneMaterial fill;fill.sky=true;fill.unlit=true;fill.toneMapped=false;fill.depthTest=fill.depthWrite=false;fill.doubleSided=true;fill.skyTop=frame.clear;if(frame.viewportClear)fill.skyTop=*frame.viewportClear;else for(std::size_t i=0;i<3;i++)fill.skyTop[i]=frame.clear[i]<=.04045f?frame.clear[i]/12.92f:std::pow((frame.clear[i]+.055f)/1.055f,2.4f);
        fill.skyHorizon=fill.skyTop;if(!background.count)background=createMesh({{{-1,-1,0}},{{1,-1,0}},{{1,1,0}},{{-1,1,0}}},{0,1,2,0,2,3});draw(background,plane,identity,fill);
    }
    const VolumetricFog::Report& volumetricFogReport()const{return volumetric.report;}
    void draw(const Mesh& mesh,const Matrix& world,const Matrix& normal,const SceneMaterial& material={},const std::array<const Texture*,6>& maps={},const std::array<std::uint32_t,6>& sampling={},std::uint32_t first=0,std::uint32_t count=0,const Program* program=nullptr,const std::vector<const Texture*>& programMaps={},const std::vector<std::uint32_t>& programSampling={},const Instances* instances=nullptr,const Deformation* deformation=nullptr,const Bindings2D* twoD=nullptr,const std::array<ProbeBinding,2>* probeBindings=nullptr,const Matrix* previousWorld=nullptr,float motionFlag=0,const Texture* lightmap=nullptr,bool globalProbes=false){record();
        if((previousWorld&&!SceneRenderer::finite(*previousWorld))||!std::isfinite(motionFlag)||(motionFlag!=-1&&motionFlag!=0&&motionFlag!=1&&motionFlag!=2))throw std::runtime_error("Object motion input invalid");
        if(lightmap&&!mesh.uv1.value.p)throw std::runtime_error("Baked lightmap texture or UV1 invalid");
        if(!std::isfinite(material.lightmapIntensity)||material.lightmapIntensity<0)throw std::runtime_error("Baked lightmap intensity invalid");
        // Same Scene2D validation as SceneRenderer::draw.
        Scene2D settings=twoD?twoD->settings:Scene2D{};
        if(!SceneRenderer::finite(settings.pass)||!SceneRenderer::finite(settings.screen)||!SceneRenderer::finite(settings.origin)||!SceneRenderer::finite(settings.modes)||!SceneRenderer::finite(settings.channels)||!SceneRenderer::finite(settings.maskX)||!SceneRenderer::finite(settings.maskY)||!SceneRenderer::finite(settings.project)||settings.pass[0]<0||settings.pass[0]>6||settings.pass[1]<0||settings.pass[1]>2||settings.screen[2]<0||settings.screen[2]>=64||settings.screen[3]<0||settings.screen[3]>64||settings.screen[0]<=0||settings.screen[1]<=0||settings.pass[2]<0||settings.pass[2]>1||settings.pass[3]<0||settings.pass[3]>1||settings.origin[2]<-1||settings.origin[2]>=64)throw std::runtime_error("2D settings invalid");
        for(float v:{settings.pass[0],settings.pass[1],settings.pass[2],settings.screen[2],settings.screen[3],settings.origin[2]})if(std::floor(v)!=v)throw std::runtime_error("2D index must be integral");
        for(std::size_t i=0;i<4;i++)if(settings.modes[i]<0||settings.modes[i]>2||std::floor(settings.modes[i])!=settings.modes[i]||settings.channels[i]<-1||settings.channels[i]>7||std::floor(settings.channels[i])!=settings.channels[i])throw std::runtime_error("2D blend style invalid");
        if(twoD){if(programMaps.size()>13)throw std::runtime_error("2D effects reserve three material samplers");for(const auto* t:twoD->maps)if(t&&t==active2D)throw std::runtime_error("2D texture binding invalid");if(twoD->maskSampling>=54)throw std::runtime_error("2D mask sampler invalid");}
        int mode2D=0,blend2D=0,stencil2D=0;
        if(active2D){mode2D=int(settings.pass[0]);if(mode2D<1||mode2D>6)throw std::runtime_error("2D offscreen mode invalid");blend2D=mode2D==6?2:mode2D==3?1:0;stencil2D=mode2D==1||mode2D==2?0:mode2D==4?2:mode2D==5?3:1;if(stencil2D&&!active2D->stencilView.ptr)throw std::runtime_error("2D stencil target required");}
        if(program&&(!program->ready()||programMaps.size()>16||programMaps.size()!=programSampling.size()||std::any_of(programMaps.begin(),programMaps.end(),[](const Texture* t){return !t;})))throw std::runtime_error("Material program bindings invalid");
        if(!program&&(!programMaps.empty()||!programSampling.empty()))throw std::runtime_error("Material program bindings invalid");
        if(deformation&&(deformation->vertexCount!=mesh.vertexCount||deformation->current.empty()||(instances&&instances->positionsOnly())))throw std::runtime_error("Deformation draw binding invalid");
        if(mesh.dense&&(instances||deformation||active2D||!dense||denseBatch>=dense->batches.size()))throw std::runtime_error("Dense mesh draw invalid");
        if(instances&&!instances->count)return;
        if(crowd&&(instances||deformation||mesh.dense||active2D||crowd->vertexCount!=mesh.vertexCount||!crowd->count))throw std::runtime_error("Crowd draw binding invalid");
        const auto blend=static_cast<std::size_t>(material.blend);
        if(!begun||!mesh.count||blend>=3||first>mesh.count||!SceneRenderer::finite(world)||!SceneRenderer::finite(normal))throw std::runtime_error("Direct3D12 scene draw invalid");
        if(!count){count=mesh.count-first;}
        if(count>mesh.count-first||count%3||first%3)throw std::runtime_error("Scene draw range invalid");
        std::vector<std::uint32_t> keys(samplerCount,52);// 52 = linear clamp, D3D11's default for unbound samplers.
        for(std::size_t i=0;i<6&&i<samplerCount;i++)keys[i]=sampling[i];
        for(std::size_t i=0;i<programSampling.size();i++)keys[i]=programSampling[i];
        if(twoD&&samplerCount>15){keys[13]=twoD->maskSampling;keys[14]=16;keys[15]=17;}
        // Probe/sky selection mirrors SceneRenderer::draw; t39..t43, t46/t47, b2, sampler s14 = key 16.
        std::array<ProbeSettings,3> probeData{};for(auto& p:probeData)p.options[0]=0;std::array<const Probe*,2> bound{};bool probeSampler=false;
        if(probeBindings&&(!activeProbe||probeIndirect)&&activeShadow<0&&!active2D){for(std::size_t i=0;i<2;i++){const auto& b=(*probeBindings)[i];if(!b.resource)continue;const auto& p=*b.resource;if(activeProbe&&!p.ready)continue;
            if(!p.ready||!SceneRenderer::finite(b.settings.center)||!SceneRenderer::finite(b.settings.minimum)||!SceneRenderer::finite(b.settings.maximum)||!SceneRenderer::finite(b.settings.options)||!SceneRenderer::finite(b.settings.localX)||!SceneRenderer::finite(b.settings.localY)||!SceneRenderer::finite(b.settings.localZ)||!SceneRenderer::finite(b.settings.faceScale)||!probeVolumeBasisUsable(b.settings)||!probeProjectionUsable(b.settings)||!probeInfluenceUsable(b.settings)||b.settings.faceScale[0]<=0||b.settings.faceScale[1]<=0||b.settings.faceScale[2]<=0||b.settings.center[3]<0||b.settings.minimum[3]<0||b.settings.options[1]<0||b.settings.options[2]<0)throw std::runtime_error("Probe draw binding invalid");
            for(std::size_t j=0;j<3;j++)if(b.settings.minimum[j]>=b.settings.maximum[j])throw std::runtime_error("Probe bounds invalid");
            probeData[i]=b.settings;probeData[i].maximum[3]=float(p.mips-1);bound[i]=&p;probeSampler=true;}}
        const bool sky=skyProbe.ready&&activeShadow<0&&!active2D;if(sky){probeData[2]=skySettings;probeSampler=true;}
        const bool atlas=globalProbes&&atlasCount&&(!activeProbe||probeIndirect)&&activeShadow<0&&!active2D;
        if(atlas){probeData[0].blendNegative[3]=atlasInfluence?1.f:0.f;probeData[0].faceScale[3]=float(atlasCount%65536);probeData[1].faceScale[3]=float(atlasCount/65536);probeSampler=true;}
        const bool transmissive=transmissionReady&&(material.transmission||material.volume[0]>0)&&!activeProbe&&activeShadow<0&&!active2D;
        if((probeSampler||transmissive)&&programMaps.size()>14)throw std::runtime_error("Reflections and transmission reserve one material sampler");
        if((probeSampler||transmissive)&&samplerCount>14)keys[14]=16;
        const auto samplerHandle=samplerCount?samplerTable(keys):D3D12_GPU_DESCRIPTOR_HANDLE{};
        if(uploaded!=gpu.submitted())uploadFrame();
        auto srvs=gpu.table(UINT(slots.size()));gpu.device->CopyDescriptorsSimple(UINT(slots.size()),srvs.cpu,nulls->GetCPUDescriptorHandleForHeapStart(),D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV);
        std::uint32_t mask=0;for(std::size_t i=0;i<6;i++)if(maps[i]){gpu.device->CopyDescriptorsSimple(1,srvs.cpuAt(UINT(i)),maps[i]->srv,D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV);mask|=1u<<i;}
        if(lightData.resource){D3D12_SHADER_RESOURCE_VIEW_DESC v{};v.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;v.ViewDimension=D3D12_SRV_DIMENSION_BUFFER;v.Buffer.FirstElement=lightData.offset/sizeof(SceneLight);v.Buffer.NumElements=UINT(lights.size());v.Buffer.StructureByteStride=sizeof(SceneLight);gpu.device->CreateShaderResourceView(lightData.resource,&v,srvs.cpuAt(6));}
        mask|=(mesh.uv1.value.p?16384u:0u)|(material.receiveShadow?64u:0u);
        if(activeShadow<0&&shadowView.ptr){gpu.transition(shadowImage,readable);gpu.device->CopyDescriptorsSimple(1,srvs.cpuAt(24),shadowView,D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV);}
        if(shadowDataView.ptr)gpu.device->CopyDescriptorsSimple(1,srvs.cpuAt(25),shadowDataView,D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV);
        if(instances){mask|=instances->positionsOnly()?512u:256u;structured(srvs,instances->positionsOnly()?27:26,instances->data,instances->stride,instances->capacity);if(!instances->positionsOnly()&&!material.doubleSided)mask|=material.backSide?131072u:65536u;}
        if(deformation){mask|=1024u;if(deformation->boneCount)structured(srvs,28,deformation->skin,sizeof(SceneSkin),deformation->vertexCount);if(deformation->morphCount)structured(srvs,29,deformation->morph,sizeof(SceneMorph),deformation->vertexCount*deformation->morphCount);structured(srvs,30,deformation->pose,16,deformation->poseBytes/16);structured(srvs,31,deformation->previousPose.value.p?deformation->previousPose:deformation->pose,16,deformation->poseBytes/16);}
        if(crowd){mask|=1536u;structured(srvs,27,*crowd->rows,16,crowd->rowCount*4);structured(srvs,28,*crowd->skin,sizeof(SceneSkin),crowd->vertexCount);structured(srvs,30,*crowd->pose,16,crowd->poseRows);structured(srvs,31,*crowd->order,16,(crowd->count+3)/4,crowd->first);}
        if(instances&&!instances->positionsOnly()&&instances->previous.value.p)structured(srvs,32,instances->previous,64,instances->capacity);
        if(twoD){for(UINT i=0;i<8;i++)if(twoD->maps[i]){gpu.device->CopyDescriptorsSimple(1,srvs.cpuAt(31+i),twoD->maps[i]->srv,D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV);}}
        if(tilesActive&&activeShadow<0&&!activeProbe&&!active2D){mask|=8192u;structured(srvs,48,tileBits,4,UINT(tileBits.size/4));}
        if(activeProbe)mask|=2048u;
        if(fogVolume&&activeShadow<0&&!activeProbe&&!active2D)gpu.device->CreateShaderResourceView(fogVolume,nullptr,srvs.cpuAt(53));
        const auto copy=[&](UINT slot,D3D12_CPU_DESCRIPTOR_HANDLE h){gpu.device->CopyDescriptorsSimple(1,srvs.cpuAt(slot),h,D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV);};
        for(UINT i=0;i<2;i++)if(bound[i]){copy(39+i,bound[i]->view);copy(41+i,bound[i]->irradiance);copy(43,brdfView);}
        if(sky){copy(46,skyProbe.view);copy(47,skyProbe.irradiance);copy(43,brdfView);}
        if(atlas){copy(50,atlasView);copy(51,atlasTableView);copy(52,atlasSHView);copy(43,brdfView);}
        if(program){structured(srvs,7,program->parameters,4,UINT(program->parameters.size/4));for(std::size_t i=0;i<programMaps.size();i++)copy(UINT(8+i),programMaps[i]->srv);}
        if(transmissive){copy(44,transmissionView);copy(45,transmissionDepthView);mask|=4096u;}
        const bool toHDR=hdr.texture.value.p&&!activeProbe&&activeShadow<0&&!active2D;if(toHDR){mask|=128u;hdrPending=true;gpu.transition(hdr.texture,D3D12_RESOURCE_STATE_RENDER_TARGET);}
        if(rays()&&activeShadow<0&&!activeProbe&&!active2D&&material.blend==ParticleBlend::Opaque&&!material.transmission&&material.depthWrite){if(ray->shadowsReady()){mask|=2097152u;for(UINT i=0;i<RayTracing::MaskCount;i++)if(ray->mask(i).value.p)srvAt(srvs,57+i,ray->mask(i).get());}if(toHDR&&ray->wantsLighting()){if(raySettings.reflections)mask|=4194304u;if(raySettings.diffuse)mask|=8388608u;}}
        if(material.nature[0]>0&&!natureData.empty()&&!active2D)mask|=natureWaterFlag;
        if(material.nature[1]>0&&natureData.size()>7&&(natureData[1]>0||natureData[7]!=0)&&!active2D)mask|=natureWindFlag;
        if(lightmap){copy(49,lightmap->srv);mask|=32768u|(material.lightmapReflectionMix?262144u:0u);}
        const auto& rect=frame.viewport;const bool custom=rect[2]>0&&rect[3]>0;const std::array<float,4> area=custom?rect:std::array<float,4>{0,0,float(surfaceWidth),float(surfaceHeight)};
        const auto* screenSettings=frame.screenEffects?&*frame.screenEffects:nullptr;Matrix prior=identity;if(screenSettings&&motionFlag!=0)prior=SceneRenderer::multiplyMatrix(screenSettings->previousVP,previousWorld?*previousWorld:world);
        Constants data{frame.viewProjection,world,normal,prior,{screenSettings?motionFlag:0,screenSettings?screenSettings->jitter[0]-screenSettings->jitter[2]:0,screenSettings?screenSettings->jitter[1]-screenSettings->jitter[3]:0,(mask&natureWaterFlag)&&upscaler?2.f:instances&&instances->previous.value.p?1.f:0.f},material.color,material.emissive,{material.roughness,material.metalness,material.alphaCutoff,material.unlit?1.f:0.f},frame.eye,frame.ambient,material.uvX,material.uvY,{float(mask),float(lights.size()),material.toneMapped?1.f:toHDR&&frame.keepDisplayColors?-1.f:0.f,material.sky?2.f:material.vertexColors?1.f:0.f},{material.normalScale[0],material.normalScale[1],frame.exposure,frame.time},frame.fog,frame.fogRange,frame.heightFog,material.skyTop,material.skyHorizon,material.sunDirection,material.sunColor,material.shotShape,material.physical,{material.volume[0],material.volume[1],float(surfaceWidth),float(surfaceHeight)},area,material.absorption,material.sheenColor,material.lobes,material.film,material.specular,material.scatter,material.scatterColor,material.hairTangent,{deformation?deformation->vertexCount:0,crowd?crowd->colors:deformation?deformation->morphCount:0,crowd?crowd->bones:deformation?deformation->boneCount:0,transmissionReady?transmissionMips-1:0},material.moonDirection,material.moonColor,frame.viewDirection,material.nature,material.natureRoot};
        data.shotShape[3]=material.lightmapIntensity;
        auto u=gpu.upload(std::max<std::size_t>(sizeof(data),cbuffers.at(0)),256);std::memset(u.cpu,0,std::max<std::size_t>(sizeof(data),cbuffers.at(0)));std::memcpy(u.cpu,&data,sizeof(data));
        const std::size_t raster=(SceneRenderer::orientation(world)<0?3:0)+(material.doubleSided||(instances&&instances->mirrored)?2:material.backSide?1:0);
        auto* list=gpu.list.p;list->SetGraphicsRootSignature(root.p);const bool mrt=!active2D&&toHDR&&screen&&(surfaceNormal.texture.value.p||surfaceMotion.texture.value.p);UINT surfaceTargets=0;{UINT bit=1;for(auto* i:{&surfaceNormal,&surfaceAlbedo,&surfaceMotion,&surfaceAmbient}){if(i->texture.value.p)surfaceTargets|=bit;bit<<=1;}}
        auto* state=active2D?pipeline2D(raster,blend2D,stencil2D,active2D->stencilView.ptr!=0,program):activeShadow>=0?shadowPipeline(raster,program,activeShadow==rayDepthPass):mrt?surfacePipeline(raster,blend,(material.depthTest?1:0)|(material.depthWrite?2:0),surfaceTargets,program):pipeline(raster,blend,(material.depthTest?1:0)|(material.depthWrite?2:0),activeProbe!=nullptr||toHDR,program);if(!state)return;list->SetPipelineState(state);
        if(program)gpu.keep(state);// program PSOs belong to the caller's Program;
        const auto probeAddress=gpu.constants(probeData.data(),sizeof(probeData)),settingsAddress=gpu.constants(&settings,sizeof(settings));
        UINT index=0;for(const auto& c:cbuffers)list->SetGraphicsRootConstantBufferView(index++,c.first==0?u.gpu:c.first==1?settingsAddress:c.first==2?probeAddress:frameBuffers.at(c.first));
        list->SetGraphicsRootDescriptorTable(srvRoot,srvs.gpu);if(samplerCount)list->SetGraphicsRootDescriptorTable(samplerRoot,samplerHandle);
        const D3D12_VIEWPORT viewport{area[0],area[1],area[2],area[3],0,1};const auto crop=frame.scissor.value_or(area);
        const D3D12_RECT scissor{static_cast<LONG>(std::floor(crop[0])),static_cast<LONG>(std::floor(crop[1])),static_cast<LONG>(std::ceil(crop[0]+crop[2])),static_cast<LONG>(std::ceil(crop[1]+crop[3]))};
        if(active2D){list->OMSetRenderTargets(1,&active2D->rtv,FALSE,active2D->stencilView.ptr?&active2D->stencilView:nullptr);list->OMSetStencilRef(mode2D==6?0:1);}
        else if(activeProbe){list->OMSetRenderTargets(1,&activeProbe->faces[probeFace],FALSE,&activeProbe->depth.dsv);}
        else if(mrt){std::array<D3D12_CPU_DESCRIPTOR_HANDLE,5> targets{hdr.rtv,nullTargets[0],nullTargets[1],nullTargets[2],nullTargets[3]};std::size_t k=1;for(auto* i:{&surfaceNormal,&surfaceAlbedo,&surfaceMotion,&surfaceAmbient}){if(i->texture.value.p){gpu.transition(i->texture,D3D12_RESOURCE_STATE_RENDER_TARGET);targets[k]=i->rtv;}++k;}list->OMSetRenderTargets(5,targets.data(),FALSE,&depth.dsv);}
        else if(activeShadow<0){list->OMSetRenderTargets(1,toHDR?&hdr.rtv:&color.rtv,FALSE,&depth.dsv);}
        else{const D3D12_CPU_DESCRIPTOR_HANDLE layer=activeShadow==rayDepthPass?depth.dsv:D3D12_CPU_DESCRIPTOR_HANDLE{shadowTargets->GetCPUDescriptorHandleForHeapStart().ptr+SIZE_T(activeShadow)*dsvStride};list->OMSetRenderTargets(0,nullptr,FALSE,&layer);}
        list->RSSetViewports(1,&viewport);list->RSSetScissorRects(1,&scissor);
        const UINT64 bytes=UINT64(mesh.vertexCount)*sizeof(SceneVertex);const Buffer& vertexData=mesh.dense?mesh.dense->vertices:mesh.vertices;const Buffer& indexData=mesh.dense?mesh.dense->indices:mesh.indices;
        const D3D12_VERTEX_BUFFER_VIEW buffers[2]={{vertexData.address(),UINT(bytes),sizeof(SceneVertex)},mesh.uv1.value.p?D3D12_VERTEX_BUFFER_VIEW{mesh.uv1.address(),mesh.vertexCount*8,8}:D3D12_VERTEX_BUFFER_VIEW{vertexData.address()+24,UINT(bytes-24),sizeof(SceneVertex)}};
        const D3D12_INDEX_BUFFER_VIEW indexView{indexData.address(),(mesh.dense?mesh.dense->indexCount:mesh.count)*4,DXGI_FORMAT_R32_UINT};
        list->IASetPrimitiveTopology(D3D_PRIMITIVE_TOPOLOGY_TRIANGLELIST);list->IASetVertexBuffers(0,2,buffers);list->IASetIndexBuffer(&indexView);if(mesh.dense)dense->draw(dense->batches.at(denseBatch));else list->DrawIndexedInstanced(count,crowd?crowd->count:instances?instances->count:1,first,0,0);if(active2D)++draws2D_;else if(activeShadow<0)++draws_;else ++shadowDraws_;constantUploads_+=3;
        for(auto* r:{vertexData.get(),indexData.get(),mesh.uv1.get(),lightmap?lightmap->get():nullptr,program?program->parameters.get():nullptr}){gpu.keep(r);}
        for(const auto* t:maps){if(t)gpu.keep(t->get());}
        for(const auto* t:programMaps){gpu.keep(t->get());}
        if(twoD){for(const auto* t:twoD->maps)if(t)gpu.keep(t->get());}
        if(instances){gpu.keep(instances->data.get());gpu.keep(instances->previous.get());}
        if(crowd)for(const auto* b:{crowd->rows,crowd->skin,crowd->pose,crowd->order})gpu.keep(b->get());
        if(deformation){for(auto* r:{deformation->skin.get(),deformation->morph.get(),deformation->pose.get(),deformation->previousPose.get()})gpu.keep(r);}
        for(const auto* b:bound)if(b){gpu.keep(b->filtered.get());gpu.keep(b->coefficients.get());}
    }
    // The picture the player sees: upscaled, with the UI on top, when the scene renders at another size than the output.
    std::vector<std::uint8_t> readPixels(){
        finish();++captures_;if(!scaledOutput()&&!stereoShown)return gpu.read(color);const UINT outputWidth=captureWidth(),outputHeight=captureHeight();
        if(captureImage.width!=outputWidth||captureImage.height!=outputHeight){if(captureImage.value.p)gpu.release(captureImage);captureImage=gpu.renderTarget(outputWidth,outputHeight,DXGI_FORMAT_R8G8B8A8_UNORM);}
        record();if(stereoShown)stereo->mirror(gpu,color,captureImage,outputWidth,outputHeight);else if(upscaled)displayPass(upscaler->output(),outputWidth,outputHeight,captureImage,outputWidth,outputHeight,{0,1,1,0});else displayPass(color,surfaceWidth,surfaceHeight,captureImage,outputWidth,outputHeight,{upscaleSharpness,1,1,0});if(!stereoShown)drawOverlay(captureImage,outputWidth,outputHeight);
        gpu.transition(color,D3D12_RESOURCE_STATE_RENDER_TARGET);return gpu.read(captureImage);
    }
    std::uint32_t captureWidth()const{return scaledOutput()?outputWidth:surfaceWidth;}std::uint32_t captureHeight()const{return scaledOutput()?outputHeight:surfaceHeight;}
    StereoTarget* stereo=nullptr;bool stereoView=false,stereoShown=false;
    // Temporal instead of spatial upscaling whenever the scene is smaller than the output.
    void setTemporalUpscaling(bool on){if(on==(upscaler!=nullptr))return;if(gpu.isRecording()){closeTiming();gpu.end();}gpu.waitIdle();begun=false;if(on)upscaler=std::make_unique<TemporalUpscaler>(gpu);else upscaler.reset();upscaled=false;}
    double upscaleMilliseconds()const{return upscaler?upscaler->milliseconds():0;}bool temporalUpscaled()const{return upscaled;}
    void finish(){record();endProbe();end2D();endShadow();completeHDR();}
    // GPU milliseconds of each part of the frame (they add up to gpuTimeMs); stage() starts the next part.
    void stage(const char* name){record();stages.mark(name);}const std::map<std::string,double>& gpuStages()const{return stages.milliseconds();}
    void swapCamera(CameraState& c){
        using std::swap;swap(c.exposure,exposureImages);swap(c.history,history);swap(c.denoiseHistory,denoiseHistory);swap(c.denoisePreviousGuide,denoisePreviousGuide);swap(c.exposureIndex,exposureIndex);swap(c.historyIndex,historyIndex);swap(c.filterIndex,filterIndex);
        swap(c.exposureValid,exposureValid);swap(c.historyValid,historyValid);swap(c.filterValid,filterValid);swap(c.lastFilter,lastFilter);swap(c.lastDenoise,lastDenoise);swap(c.lastLens,lastLens);swap(c.lastGeometryRecords,lastGeometryRecords);swap(c.lastEye,lastEye);swap(c.lastVP,lastVP);swap(c.stageVariants,stageVariants);
    }
    // The member state belongs to activeCamera ("" = no camera views); park it and load id's.
    void useCamera(const std::string& id){if(id==activeCamera)return;swapCamera(cameraStates[activeCamera]);activeCamera=id;swapCamera(cameraStates[id]);cameraStates.erase(id);}
    void releaseCamera(CameraState& c){for(auto* a:{&c.exposure,&c.history,&c.denoiseHistory})for(auto& i:*a)release(i);release(c.denoisePreviousGuide);}
    static std::uint64_t cameraBytes(const CameraState& c){std::uint64_t n=0;for(const auto* a:{&c.exposure,&c.history,&c.denoiseHistory})for(const auto& i:*a)n+=std::uint64_t(i.texture.width)*i.texture.height*8;return n+std::uint64_t(c.denoisePreviousGuide.texture.width)*c.denoisePreviousGuide.texture.height*8;}
    // Polygon camera view: copies the view's pixels inside the convex polygon (pixel coordinates) into the composite.
    void cameraMaskCopy(){
        if(!cameraMaskPipeline.p){
            static constexpr auto code=R"hlsl(
Texture2D<float4> src : register(t0);
cbuffer Mask : register(b0) { float4 info; float4 corners[4]; };
float4 VS(uint id : SV_VertexID) : SV_Position { float2 p = float2((id << 1) & 2, id & 2); return float4(p * float2(2,-2) + float2(-1,1), 0, 1); }
float4 PS(float4 pixel : SV_Position) : SV_Target {
    uint n = uint(info.x);
    float2 q[8] = { corners[0].xy, corners[0].zw, corners[1].xy, corners[1].zw, corners[2].xy, corners[2].zw, corners[3].xy, corners[3].zw };
    [unroll] for (uint i = 0; i < 8; i++) if (i < n) { float2 a = q[i], b = i + 1 < n ? q[(i + 1) & 7] : q[0]; if (((b.x - a.x) * (pixel.y - a.y) - (b.y - a.y) * (pixel.x - a.x)) * info.y < 0) discard; }
    return src.Load(int3(int2(pixel.xy), 0));
}
)hlsl";
            const D3D12_DESCRIPTOR_RANGE range{D3D12_DESCRIPTOR_RANGE_TYPE_SRV,1,0,0,0};
            D3D12_ROOT_PARAMETER params[2]{};params[0].ParameterType=D3D12_ROOT_PARAMETER_TYPE_DESCRIPTOR_TABLE;params[0].DescriptorTable={1,&range};params[0].ShaderVisibility=D3D12_SHADER_VISIBILITY_PIXEL;
            params[1].ParameterType=D3D12_ROOT_PARAMETER_TYPE_32BIT_CONSTANTS;params[1].Constants={0,0,20};params[1].ShaderVisibility=D3D12_SHADER_VISIBILITY_PIXEL;
            D3D12_ROOT_SIGNATURE_DESC rootDesc{};rootDesc.NumParameters=2;rootDesc.pParameters=params;cameraMaskRoot=gpu.rootSignature(rootDesc);
            const auto vs=Device::shader(code,"HBCameraMask","VS","vs_5_0"),ps=Device::shader(code,"HBCameraMask","PS","ps_5_0");
            auto desc=Device::defaults(cameraMaskRoot.p,vs,ps,cameraComposite.format);desc.RasterizerState.CullMode=D3D12_CULL_MODE_NONE;desc.DepthStencilState.DepthEnable=FALSE;desc.DSVFormat=DXGI_FORMAT_UNKNOWN;
            cameraMaskPipeline=gpu.pipeline(desc);
        }
        float constants[20]{};constants[0]=float(cameraPolygon.size());float area=0;
        for(std::size_t i=0;i<cameraPolygon.size();i++){const auto& a=cameraPolygon[i];const auto& b=cameraPolygon[(i+1)%cameraPolygon.size()];area+=a[0]*b[1]-b[0]*a[1];constants[4+2*i]=a[0];constants[5+2*i]=a[1];}
        constants[1]=area<0?-1.f:1.f;
        auto table=gpu.table(1);gpu.device->CreateShaderResourceView(color.get(),nullptr,table.cpuAt(0));gpu.transition(color,readable);gpu.transition(cameraComposite,D3D12_RESOURCE_STATE_RENDER_TARGET);
        auto* list=gpu.list.p;const D3D12_VIEWPORT viewport{0,0,float(surfaceWidth),float(surfaceHeight),0,1};const D3D12_RECT scissor{LONG(cameraRect[0]),LONG(cameraRect[1]),LONG(cameraRect[2]),LONG(cameraRect[3])};
        list->RSSetViewports(1,&viewport);list->RSSetScissorRects(1,&scissor);list->OMSetRenderTargets(1,&cameraComposite.rtv,FALSE,nullptr);
        list->SetGraphicsRootSignature(cameraMaskRoot.p);list->SetGraphicsRootDescriptorTable(0,table.gpu);list->SetGraphicsRoot32BitConstants(1,20,constants,0);
        list->SetPipelineState(cameraMaskPipeline.p);list->IASetPrimitiveTopology(D3D_PRIMITIVE_TOPOLOGY_TRIANGLELIST);list->DrawInstanced(3,1,0,0);gpu.keep(color.get());
    }
public:
    void releaseCameraViews(){useCamera("");cameraPolygon.clear();cameraOverlay=false;for(auto& entry:cameraStates)releaseCamera(entry.second);cameraStates.clear();if(cameraComposite.value.p)gpu.release(cameraComposite);cameraComposite={};cameraSequence.clear();cameraIndex=0;}
    std::uint64_t cameraViewBytes()const{std::uint64_t bytes=std::uint64_t(cameraComposite.width)*cameraComposite.height*4;for(const auto& entry:cameraStates)if(!entry.first.empty())bytes+=cameraBytes(entry.second);
        if(!activeCamera.empty()){const auto image=[](const Image& i){return std::uint64_t(i.texture.width)*i.texture.height*8;};for(const auto* a:{&exposureImages,&history,&denoiseHistory})for(const auto& i:*a)bytes+=image(i);bytes+=image(denoisePreviousGuide);}return bytes;}
    // Same contract as SceneRenderer::selectCameraView: views render in order, each copies its rect into a composite shown after the last.
    void selectCameraView(const std::vector<std::string>& ids,const std::string& id,std::size_t index,const std::array<float,4>& rect,const std::vector<std::array<float,2>>& polygon={},bool overlay=false){
        if(ids.empty()){releaseCameraViews();return;}
        if(polygon.size()>8||(!polygon.empty()&&polygon.size()<3))throw std::runtime_error("Camera view polygon invalid");for(const auto& p:polygon)if(!std::isfinite(p[0])||!std::isfinite(p[1])||p[0]<-.01f||p[1]<-.01f||p[0]>surfaceWidth+.01f||p[1]>surfaceHeight+.01f)throw std::runtime_error("Camera view polygon invalid");
        if(index>=ids.size()||ids[index]!=id||std::set<std::string>(ids.begin(),ids.end()).size()!=ids.size()||!SceneRenderer::finite(rect)||rect[0]<0||rect[1]<0||rect[2]<1||rect[3]<1||rect[0]+rect[2]>surfaceWidth+.01f||rect[1]+rect[3]>surfaceHeight+.01f)throw std::runtime_error("Camera view bounds or sequence invalid");
        if(index==0){cameraSequence=ids;cameraIndex=0;useCamera("");for(auto it=cameraStates.begin();it!=cameraStates.end();)if(!it->first.empty()&&std::find(ids.begin(),ids.end(),it->first)==ids.end()){releaseCamera(it->second);it=cameraStates.erase(it);}else ++it;
            record();if(cameraComposite.width!=surfaceWidth||cameraComposite.height!=surfaceHeight){if(cameraComposite.value.p)gpu.release(cameraComposite);cameraComposite=gpu.renderTarget(surfaceWidth,surfaceHeight,DXGI_FORMAT_R8G8B8A8_UNORM);}
            gpu.transition(cameraComposite,D3D12_RESOURCE_STATE_RENDER_TARGET);const float black[4]={0,0,0,1};gpu.list->ClearRenderTargetView(cameraComposite.rtv,black,0,nullptr);
        }
        if(cameraSequence!=ids||cameraIndex!=index||cameraComposite.width!=surfaceWidth||cameraComposite.height!=surfaceHeight)throw std::runtime_error("Camera view order invalid");
        useCamera(id);cameraRect={UINT(std::lround(rect[0])),UINT(std::lround(rect[1])),UINT(std::lround(rect[0]+rect[2])),UINT(std::lround(rect[1]+rect[3]))};cameraPolygon=polygon;cameraOverlay=overlay;
    }
    // Copies the final image to the window back buffer, submits the frame and presents. Without a window it only submits.
    // With camera views, every view but the last only submits; the last shows the composite.
    bool present(std::uint32_t interval=0,bool allowTearing=false){
        finish();if(!cameraSequence.empty()){if(stereo&&stereo->eye(gpu,activeCamera,color,depth,overlay.value.p?&overlay:nullptr))stereoView=true;
            if(!cameraPolygon.empty())cameraMaskCopy();else{gpu.transition(color,D3D12_RESOURCE_STATE_COPY_SOURCE);gpu.transition(cameraComposite,D3D12_RESOURCE_STATE_COPY_DEST);
            D3D12_TEXTURE_COPY_LOCATION to{},from{};to.pResource=cameraComposite.get();from.pResource=color.get();to.Type=from.Type=D3D12_TEXTURE_COPY_TYPE_SUBRESOURCE_INDEX;const D3D12_BOX box{cameraRect[0],cameraRect[1],0,cameraRect[2],cameraRect[3],1};
            gpu.list->CopyTextureRegion(&to,cameraRect[0],cameraRect[1],0,&from,&box);}++cameraIndex;
            if(cameraIndex<cameraSequence.size()){gpu.transition(color,D3D12_RESOURCE_STATE_RENDER_TARGET);closeTiming();gpu.end();begun=false;return false;}
            gpu.transition(cameraComposite,D3D12_RESOURCE_STATE_COPY_SOURCE);gpu.transition(color,D3D12_RESOURCE_STATE_COPY_DEST);gpu.list->CopyResource(color.get(),cameraComposite.get());gpu.transition(color,D3D12_RESOURCE_STATE_RENDER_TARGET);
            cameraSequence.clear();cameraIndex=0;
        }
        if(ldrAA>0)ldrFxaa();
        stereoShown=stereoView;stereoView=false;
        if(stereoShown){
            const UINT ow=outputWidth?outputWidth:surfaceWidth,oh=outputHeight?outputHeight:surfaceHeight;
            stereo->compose(gpu,color);if(swapchain){auto& back=swapchain->acquire();stereo->mirror(gpu,color,back,ow,oh);swapchain->finish(back);}
            gpu.transition(color,D3D12_RESOURCE_STATE_RENDER_TARGET);upscaled=upscaleReady=false;closeTiming();gpu.end();begun=false;stereo->submitted();if(swapchain)swapchain->present(0,allowTearing);++presents_;return true;
        }
        fracturePass();
        const UINT ow=outputWidth?outputWidth:surfaceWidth,oh=outputHeight?outputHeight:surfaceHeight;d3d12::Texture* shown=&color;UINT shownWidth=surfaceWidth,shownHeight=surfaceHeight;upscaled=upscaler&&upscaleReady&&scaledOutput()&&!fracturePhase&&!activeCamera.size()&&surfaceMotion.texture.value.p;
        if(upscaled){upscaler->apply(color,depth,surfaceMotion.texture,upscaleInverse,upscalePrevious,upscaleJitter,upscaleHistory,upscaleOrthographic,upscaleSharpness,ow,oh);gpu.transition(depth,D3D12_RESOURCE_STATE_DEPTH_WRITE);shown=&upscaler->output();shownWidth=ow;shownHeight=oh;++upscales_;}
        upscaleReady=false;const bool scaled=!upscaled&&scaledOutput(),display=swapchain&&(scaled||displayGamma!=1||displayBrightness!=1||displayColorblind>0||hdrActive);
        stages.mark("display");if(!display)drawOverlay(*shown,shownWidth,shownHeight);
        if(swapchain){auto& back=swapchain->acquire();
            const std::array<float,4> tone{scaled?upscaleSharpness:0.f,displayGamma,displayBrightness,0};
            if(!display){gpu.transition(*shown,D3D12_RESOURCE_STATE_COPY_SOURCE);gpu.transition(back,D3D12_RESOURCE_STATE_COPY_DEST);gpu.list->CopyResource(back.get(),shown->get());}
            else if(!hdrActive){displayPass(*shown,shownWidth,shownHeight,back,ow,oh,tone);drawOverlay(back,ow,oh);}
            else{
                // HDR: scale and tone into an SDR image, add the UI there, then encode that image for the HDR swap chain.
                if(displayImage.width!=ow||displayImage.height!=oh){if(displayImage.value.p)gpu.release(displayImage);displayImage=gpu.renderTarget(ow,oh,DXGI_FORMAT_R8G8B8A8_UNORM);}
                displayPass(*shown,shownWidth,shownHeight,displayImage,ow,oh,tone);drawOverlay(displayImage,ow,oh);displayPass(displayImage,ow,oh,back,ow,oh,{0,1,1,1});
            }
            gpu.transition(color,D3D12_RESOURCE_STATE_RENDER_TARGET);
            swapchain->finish(back);}
        closeTiming();gpu.end();begun=false;if(swapchain)swapchain->present(interval,allowTearing);++presents_;return true;
    }
    // phase 0 off, 1 capture, 2 animate; progress = animation time / duration (0–1).
    void setScreenFracture(int phase,std::uint64_t id,float progress){if(phase<0||phase>2||(phase&&!id)||!std::isfinite(progress))throw std::runtime_error("Screen fracture invalid");fracturePhase=phase;fractureId=id;fractureTime=std::clamp(progress,0.f,1.f);}
    std::uint64_t fractureCopies()const{return fractureCopies_;}
    void releasePostProcess(){releaseFracture();releaseScreen();releaseHDR();releaseTransmission();postLookup=nullptr;geometryScene=pathEnvironment=distanceField=nullptr;}
    void releaseProbes(){endProbe();setGlobalProbes({});setSkyEnvironment(nullptr);}
    void releaseParticles(){gpu.retire(std::move(particleAlive.value));gpu.retire(std::move(particleKeys.value));particleCapacity=0;}
    void resize(std::uint32_t w,std::uint32_t h){
        if(!w||!h||w>D3D12_REQ_TEXTURE2D_U_OR_V_DIMENSION||h>D3D12_REQ_TEXTURE2D_U_OR_V_DIMENSION){throw std::runtime_error("GPU render dimensions invalid");}
        if(w==surfaceWidth&&h==surfaceHeight)return;
        releaseCameraViews();
        if(gpu.isRecording()){closeTiming();gpu.end();}gpu.waitIdle();begun=false;releasePostProcess();gpu.release(color);gpu.release(depth);surfaceWidth=w;surfaceHeight=h;color=gpu.renderTarget(surfaceWidth,surfaceHeight,DXGI_FORMAT_R8G8B8A8_UNORM);depth=gpu.depthTarget(surfaceWidth,surfaceHeight);if(swapchain)swapchain->resize(outputWidth?outputWidth:surfaceWidth,outputHeight?outputHeight:surfaceHeight);
    }
    // Window size when the scene renders at a smaller internal size; 0 or the internal size means a plain copy.
    void setOutput(std::uint32_t w,std::uint32_t h,float sharpness=.4f){
        upscaleSharpness=std::clamp(sharpness,0.f,1.f);
        if(!w||!h||(w==surfaceWidth&&h==surfaceHeight))w=h=0;
        if(w>D3D12_REQ_TEXTURE2D_U_OR_V_DIMENSION||h>D3D12_REQ_TEXTURE2D_U_OR_V_DIMENSION)throw std::runtime_error("GPU output dimensions invalid");
        const UINT current[2]={outputWidth?outputWidth:surfaceWidth,outputHeight?outputHeight:surfaceHeight},next[2]={w?w:surfaceWidth,h?h:surfaceHeight};
        outputWidth=w;outputHeight=h;
        if(swapchain&&(current[0]!=next[0]||current[1]!=next[1])){if(gpu.isRecording()){closeTiming();gpu.end();}gpu.waitIdle();begun=false;swapchain->resize(next[0],next[1]);}
    }
    std::uint64_t upscales()const{return upscales_;}
    bool textureCompression=true;std::uint64_t compressedTextures()const{return compressedTextures_;}std::uint64_t compressedTextureBytes()const{return compressedBytes_;}
    bool hdrOutput()const{return hdrActive;}
    // Display gamma/brightness and HDR output (scRGB swap chain on an HDR monitor; otherwise stays SDR).
    void setDisplay(float gamma,float brightness,bool hdr,int colorblind=0){
        displayGamma=std::clamp(gamma,.5f,2.5f);displayBrightness=std::clamp(brightness,.5f,2.f);displayColorblind=float(std::clamp(colorblind,0,3));
        if(!swapchain||hdr==hdrRequested)return;hdrRequested=hdr;
        float peak=0;const bool next=hdr&&swapchain->hdrDisplay(peak);if(next==hdrActive)return;
        if(gpu.isRecording()){closeTiming();gpu.end();}gpu.waitIdle();begun=false;
        swapchain->setFormat(next?DXGI_FORMAT_R16G16B16A16_FLOAT:DXGI_FORMAT_R8G8B8A8_UNORM);hdrActive=next;hdrPeak=next?std::max(1.f,(peak>0?peak:400.f)/200.f):1.f;
    }
    // FXAA on the final display image when anti-aliasing is the only screen effect (no HDR pass, so colours stay as drawn).
    float ldrAA=0;Image ldrAAImage;std::uint64_t ldrAAPasses_=0;
    void setLdrAntiAliasing(float strength){ldrAA=std::clamp(strength,0.f,1.f);if(ldrAA==0)release(ldrAAImage);}
    std::uint64_t ldrAntiAliasingPasses()const{return ldrAAPasses_;}
    void ldrFxaa(){
        prepareBloom();
        if(ldrAAImage.texture.width!=surfaceWidth||ldrAAImage.texture.height!=surfaceHeight){release(ldrAAImage);ldrAAImage=image(surfaceWidth,surfaceHeight,true,DXGI_FORMAT_R8G8B8A8_UNORM);}
        gpu.transition(color,D3D12_RESOURCE_STATE_COPY_SOURCE);gpu.transition(ldrAAImage.texture,D3D12_RESOURCE_STATE_COPY_DEST);gpu.list->CopyResource(ldrAAImage.texture.get(),color.get());gpu.transition(ldrAAImage.texture,readable);
        BloomPass::Constants values;values.dimensions={float(surfaceWidth),float(surfaceHeight),0,0};values.area={0,0,float(surfaceWidth),float(surfaceHeight)};values.occlusion={0,0,0,ldrAA};
        auto table=bloomGraphics.srvTable(gpu);srvAt(table,0,ldrAAImage.texture.get());gpu.transition(color,D3D12_RESOURCE_STATE_RENDER_TARGET);
        const D3D12_VIEWPORT viewport{0,0,float(surfaceWidth),float(surfaceHeight),0,1};const D3D12_RECT rect{0,0,LONG(surfaceWidth),LONG(surfaceHeight)};auto* list=gpu.list.p;
        bloomGraphics.apply(gpu,false,{{0,gpu.constants(&values,sizeof(values))}},&table,nullptr);list->SetPipelineState(fxaaPipeline.p);list->OMSetRenderTargets(1,&color.rtv,FALSE,nullptr);list->RSSetViewports(1,&viewport);list->RSSetScissorRects(1,&rect);list->IASetPrimitiveTopology(D3D_PRIMITIVE_TOPOLOGY_TRIANGLELIST);list->DrawInstanced(3,1,0,0);++ldrAAPasses_;
    }
    std::uint32_t width()const{return surfaceWidth;}std::uint32_t height()const{return surfaceHeight;}
    std::optional<double> gpuTimeMs()const{return gpuMilliseconds;}
    bool tearingSupported()const{return swapchain&&swapchain->tearingSupported();}
    UINT presentFlags()const{return swapchain?swapchain->presentFlags():0;}
    std::uint64_t draws()const{return draws_;}std::uint64_t presents()const{return presents_;}
    // SceneRenderer statistics with the same names; counted where the D3D12 path does the equivalent work.
    std::uint64_t uploads()const{return uploads_;}std::uint64_t captures()const{return captures_;}std::uint64_t gpuTimingFrame()const{return timedFrames_;}
    std::uint64_t meshUpdates()const{return meshUpdates_;}std::uint64_t meshUpdateBytes()const{return meshUpdateBytes_;}
    std::uint64_t textureRegionUpdates()const{return textureRegionUpdates_;}std::uint64_t textureRegionUpdateBytes()const{return textureRegionUpdateBytes_;}
    std::uint64_t raySceneUpdates()const{return raySceneUpdates_;}std::uint64_t raySceneUpdateBytes()const{return raySceneUpdateBytes_;}
    std::uint64_t draws2D()const{return draws2D_;}std::uint64_t passes2D()const{return passes2D_;}std::uint64_t shadowDraws()const{return shadowDraws_;}std::uint64_t shadowPasses()const{return shadowPasses_;}
    std::uint64_t shadowTextureBytes()const{return std::uint64_t(shadowWidth)*shadowHeight*shadows.size()*4;}
    std::uint64_t transmissionAllocations()const{return transmissionAllocations_;}std::uint64_t transmissionCopies()const{return transmissionCopies_;}
    std::uint64_t transmissionTextureBytes()const{std::uint64_t bytes=0;for(auto w=transmissionImage.width,h=transmissionImage.height;w&&h;w=std::max(1u,w/2),h=std::max(1u,h/2)){bytes+=std::uint64_t(w)*h*8;if(w==1&&h==1)break;}return bytes;}
    std::uint64_t bloomAllocations()const{return bloomAllocations_;}std::uint64_t bloomComposites()const{return bloomComposites_;}std::uint64_t bloomDispatches()const{return bloomDispatches_;}std::size_t bloomLevels()const{return levels.size();}
    std::uint64_t bloomTextureBytes()const{
        const auto bytes=[](const Image& i,std::uint64_t texel){return std::uint64_t(i.texture.width)*i.texture.height*texel;};std::uint64_t total=bytes(hdr,8);for(const auto& l:levels)total+=bytes(l[0],8)+bytes(l[1],8);for(const auto& e:exposureImages)total+=bytes(e,8);total+=bytes(aaImage,4);
        for(const auto* i:{&surfaceNormal,&surfaceAlbedo,&surfaceMotion,&surfaceAmbient,&denoiseGuide,&denoiseAux,&denoisePreviousGuide}){total+=bytes(*i,8);}
        for(const auto* a:{&history,&filtered,&denoiseHistory}){for(const auto& i:*a)total+=bytes(i,8);}
        total+=bytes(photons,16);for(const auto& l:hizLevels){total+=bytes(l,8);}
        return total+bytes(hizAtlas,8);
    }
    std::uint64_t lightTileBytes()const{return tileBits.size;}std::uint64_t lightTileDispatches()const{return lightTileDispatches_;}
    SceneLightTiles::PreparationInfo lightTilePreparationInfo()const{return {false,tilesActive,false,tilePipeline.p!=nullptr,tilePipeline.p?3u:0u,{}};}
    static std::uint64_t probeBytes(const Probe& p){return p.storageBytes();}
    std::uint64_t skyEnvironmentBytes()const{return skyProbe.ready?probeBytes(skyProbe):0;}
    std::uint64_t probeCaptures()const{return probeCaptures_;}std::uint64_t probeDispatches()const{return probeDispatches_;}
    std::uint64_t probeAtlasBytes()const{return std::uint64_t(atlasImage.width)*atlasImage.height*8+atlasTable.size+atlasSH.size;}
    std::uint64_t probeSharedBytes()const{return (brdfView.ptr?128*128*8:0)+probeAtlasBytes();}
    SceneProbes::PreparationInfo probePreparationInfo()const{
        using Status=detail::ShaderPreparationQueue::Status;
        SceneProbes::PreparationInfo info;info.enabled=asynchronousShaders;info.requested=probeRequested;info.ready=brdfView.ptr!=0;info.pending=info.requested&&!info.ready;
        if(info.ready)info.stages={3,3,3,3};
        else if(info.requested)for(std::size_t i=0;i<probePreparation.size();++i){
            const auto& job=probePreparation[i];const auto status=job?job->status.load(std::memory_order_acquire):Status::queued;
            info.stages[i]=status==Status::failed?4:status==Status::ready?3:status==Status::compiling?2:1;
            if(status==Status::failed)info.error=job->error;
        }
        info.pending=info.pending&&info.error.empty();return info;
    }
    std::size_t probeAtlasCPUBytes()const{return atlasSpatial.cpuBytes()+atlasSettings.capacity()*sizeof(ProbeSettings)+atlasStamps.capacity()*16;}
    std::uint64_t probeAtlasCopies()const{return atlasCopies_;}UINT probeAtlasCount()const{return atlasCount;}std::uint64_t probeAtlasLayoutBuilds()const{return atlasUploads_;}std::size_t probeAtlasMapCount()const{return atlasMaps_;}
    std::uint64_t probeAtlasMetadataBytes()const{return atlasMetadataBytes_;}std::uint64_t probeAtlasMetadataCalls()const{return atlasUploads_;}
    // The D3D12 atlas rebuilds instead of patching records in place, so there are no fast metadata updates.
    std::uint64_t probeAtlasMetadataFastUpdates()const{return 0;}std::uint64_t probeAtlasPaddingDispatches()const{return atlasPaddingDispatches_;}
    std::uint64_t probeAtlasSpatialBuilds()const{return atlasSpatial.builds();}std::size_t probeAtlasSpatialCPUBytes()const{return atlasSpatial.cpuBytes();}std::size_t probeAtlasSpatialNodes()const{return atlasSpatial.nodes();}std::uint64_t probeAtlasUploads()const{return atlasUploads_;}
    std::uint64_t particleStorageBytes()const{return particleAlive.size+particleKeys.size;}std::uint64_t particleSortPasses()const{return particleSortPasses_;}
    std::uint64_t particleIndexAllocations()const{return particleIndexAllocations_;}std::uint64_t particleCountReadbacks()const{return particleCountReadbacks_;}
    // Blocking living-particle count (SceneRenderer::particleCount also reads the count back synchronously).
    std::uint32_t particleCount(const Particles& particles){++particleCountReadbacks_;const auto values=const_cast<Particles&>(particles).read();std::uint32_t alive=0;for(std::size_t i=0;i+8<=values.size();i+=8)alive+=values[i+3]<values[i+7];return alive;}
    // Shaders compile synchronously on this backend, so every preparation query reports ready.
    ParticlePreparationInfo particlePreparationInfo()const{ParticlePreparationInfo info;const bool sort=particleSortStep.p!=nullptr;info.stages={particleCompact.p?3u:0u,particleCompact.p?3u:0u,particleCompact.p?3u:0u,sort?3u:0u,sort?3u:0u};return info;}
    bool pollParticlePreparation(bool request=false,bool=false){record();if(request)prepareParticles();return true;}
    // Moves finished pipeline jobs into their slots (a failed job rethrows here). Drawing never waits for them.
    bool pollRasterPreparation(){for(auto it=pipelineJobs.begin();it!=pipelineJobs.end();){if(it->second.wait_for(std::chrono::seconds(0))==std::future_status::ready){*it->first=it->second.get();it=pipelineJobs.erase(it);}else ++it;}return true;}
    SceneRasterPreparation::Info rasterPreparationInfo()const{const bool pending=!pipelineJobs.empty();return SceneRasterPreparation::Info{{3u,pending?2u:3u,3u},pending,!pending,{}};}
    void pollShaderPreparation(){}
    // Starts the first pipeline of each base pixel shader at once (the driver builds a shader once; later pipelines
    // with the same shader are quick), so it overlaps scene loading instead of the first frame.
    void setAsyncShaderPreparation(bool value){asynchronousShaders=value;if(value){pipeline(0,2,3,true);surfacePipeline(0,2,3,0);shadowPipeline(0);}}
    ScreenEffectsPass::PreparationInfo shaderPreparationInfo()const{ScreenEffectsPass::PreparationInfo info;info.enabled=screen.has_value();info.ready=info.enabled;if(info.ready)info.stages={3,3,3,3,3,3};return info;}
    std::array<std::uint64_t,9> shaderCompilationInfo()const{auto& c=ScreenEffectsPass::compiler();std::lock_guard<std::mutex> lock(c.mutex);return {c.compilations,c.cache.hits(),c.cache.misses(),c.cache.evictions(),c.cache.bytes(),c.cache.budget(),c.lastMS,c.totalMS,std::uint64_t(screenKernels.size())};}
    static auto shaderDiskCacheInfo(){return detail::ShaderBytecodeCompiler::info();}
    SceneConstantBufferStats constantBufferStats()const{return {constantUploads_,0,constantUploads_,0,0};}
    d3d12::Texture& target(){return color;}
};
}
#endif
