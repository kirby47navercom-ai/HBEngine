#pragma once
// Hardware ray tracing for SceneMeshRenderer (DXR 1.1 inline ray queries): acceleration structures of the drawn scene,
// ray traced shadows of the raster lights, reflections and one diffuse bounce, each with temporal and spatial denoising.
// Nothing here is created until a project turns one of the effects on. Without support reason() says why and the raster
// path (shadow maps, probes, screen-space effects) keeps drawing.
#include "GpuPassTimers.hpp"
#include "RayTracingShaders.hpp"
#include "SceneRender.hpp"
#include <cstdlib>
#if defined(_WIN32) && !defined(HB_COMPUTE_UNAVAILABLE)
namespace hb::gpu::d3d12 {
struct RayTracingSettings {bool reflections=false,shadows=false,diffuse=false;float distance=300,lightRadius=.06f;bool any()const{return reflections||shadows||diffuse;}};
struct RayTracingStats {std::uint64_t instances=0,structures=0,pending=0,builds=0,refits=0,structureBytes=0,shadowLights=0,droppedInstances=0;};

class RayTracing {
public:
    struct Map {ID3D12Resource* resource=nullptr;D3D12_CPU_DESCRIPTOR_HANDLE view{};};
    // One drawn part of a mesh; rows are the CPU copy of its instance transforms (3x4, row major).
    struct Item {
        std::uint64_t mesh=0,revision=0;bool dynamic=false;ID3D12Resource *vertices=nullptr,*indices=nullptr;UINT vertexCount=0,first=0,count=0;Matrix world=identity;
        const SceneMaterial* material=nullptr;std::array<Map,6> maps{};std::array<std::uint32_t,6> sampling{};unsigned mask=1;
        ID3D12Resource* instances=nullptr;const std::array<float,12>* rows=nullptr;const SceneInstance* sceneRows=nullptr;UINT rowCount=0;
        std::uint64_t deformation=0,pose=0;const std::vector<std::array<float,4>>* program=nullptr;const std::vector<std::pair<std::uint32_t,Map>>* programMaps=nullptr;// node material rows; pairs of (row, texture)
        ID3D12Resource *skin=nullptr,*morph=nullptr,*poseData=nullptr;UINT boneCount=0,morphCount=0;
        float gap=0,lean=0;// how far the drawn surface may lie off this mesh: dense mesh stand-in (object units); wind (radians at the top)
    };
    struct FrameInput {
        Matrix viewProjection=identity,previousVP=identity;std::array<float,4> area{},eye{},viewDirection{},jitter{},ambient{},clear{},fog{},fogRange{},heightFog{};
        D3D12_CPU_DESCRIPTOR_HANDLE skyView{};ID3D12Resource* sky=nullptr;std::array<float,4> skyRotation{0,1,1,0};float skyDiffuse=1;std::array<std::array<float,4>,4> drawnSky{};bool historyValid=false;std::string camera;
    };
    static constexpr UINT LightsPerMask=4,MaskCount=2;
private:
    static constexpr D3D12_RESOURCE_STATES readable=D3D12_RESOURCE_STATE_NON_PIXEL_SHADER_RESOURCE|D3D12_RESOURCE_STATE_PIXEL_SHADER_RESOURCE;
    static constexpr UINT Views=9,MaxInstances=262144;static constexpr std::uint64_t BuildTriangles=1500000,RefitTriangles=1000000;
    struct Constants {Matrix inverseVP,vp,previousVP;std::array<float,4> area,surfaceSize,eye,viewDirection,jitter,ambient,missColor,sky,skyExtra,fog,fogRange,heightFog;std::array<std::array<float,4>,4> drawnSky;std::array<std::uint32_t,4> counts,shadowLights;std::array<float,4> pass;};
    struct Record {std::uint32_t vertices,indices,first,flags;std::array<float,4> color,emissive,surface,uvX,uvY,emissiveX,emissiveY;std::array<std::uint32_t,4> maps;std::uint32_t instances,program,pad[2];std::array<float,4> loose;};
    static_assert(sizeof(Record)==176,"HLSL ray record layout");
    struct Structure {Buffer result,deformed;std::uint64_t revision=0,used=0,updated=0,triangles=0;UINT refits=0;bool built=false;};
    using Key=std::array<std::uint64_t,4>;// mesh, deformation, first, count
    struct View {std::array<d3d12::Texture,2> reflections,diffuse;std::array<std::array<d3d12::Texture,2>,MaskCount> shadows;d3d12::Texture depth,normal;UINT index=0,shadowIndex=0;std::uint32_t frame=0;bool valid=false,shadowValid=false;std::array<std::uint32_t,LightsPerMask*MaskCount> lights{};std::uint64_t used=0;};
    Device& gpu;PassTimers timers;Com<ID3D12Device5> device;Com<ID3D12GraphicsCommandList4> list;Com<ID3D12RootSignature> root;std::map<std::string,Com<ID3D12PipelineState>> kernels;Com<ID3D12PipelineState> composite;
    std::map<Key,Structure> structures;std::map<std::string,View> views;std::array<d3d12::Texture,3> work;std::array<d3d12::Texture,MaskCount> masks;UINT width=0,height=0;
    Buffer top,scratch,topScratch;std::uint64_t scratchUsed=0;std::vector<D3D12_RAYTRACING_INSTANCE_DESC> instances;std::vector<Record> records;std::vector<UINT> itemRecord;
    std::vector<ID3D12Resource*> bufferList;std::vector<Map> textureList;std::unordered_map<ID3D12Resource*,UINT> bufferIndex,textureIndex;std::unordered_map<ID3D12Resource*,std::uint64_t> bufferBytes;
    std::uint64_t topHash=0,frameId=0;D3D12_GPU_VIRTUAL_ADDRESS recordData=0,lightData=0,materialData=0;std::vector<std::array<float,4>> materialRows;std::unordered_map<const void*,UINT> programRow;UINT lightCount=0;std::array<std::uint32_t,LightsPerMask*MaskCount> shadowLights{};UINT shadowCount=0;
    FrameInput input;RayTracingSettings settings;RayTracingStats stats_;bool sceneReady=false,masksReady=false,lightingDone=false;

    static std::uint64_t mix(std::uint64_t h,const void* data,std::size_t bytes){const auto* p=static_cast<const unsigned char*>(data);while(bytes>=8){std::uint64_t v;std::memcpy(&v,p,8);h=(h^v)*0x9E3779B97F4A7C15ull;h^=h>>29;p+=8;bytes-=8;}return h;}
    static Matrix inverse(const Matrix& m){// Gauss-Jordan in double precision; the projection keeps very different magnitudes.
        double a[4][8]{};for(int r=0;r<4;r++){for(int c=0;c<4;c++)a[r][c]=m[c*4+r];a[r][4+r]=1;}
        for(int c=0;c<4;c++){int best=c;for(int r=c+1;r<4;r++)if(std::abs(a[r][c])>std::abs(a[best][c]))best=r;if(a[best][c]==0)return identity;std::swap(a[c],a[best]);const double d=a[c][c];for(double& v:a[c])v/=d;for(int r=0;r<4;r++)if(r!=c){const double f=a[r][c];for(int k=0;k<8;k++)a[r][k]-=a[c][k]*f;}}
        Matrix out;for(int r=0;r<4;r++)for(int c=0;c<4;c++)out[c*4+r]=float(a[r][4+c]);return out;
    }
    d3d12::Texture make(DXGI_FORMAT format,bool unordered=true){
        D3D12_RESOURCE_DESC d{};d.Dimension=D3D12_RESOURCE_DIMENSION_TEXTURE2D;d.Width=width;d.Height=height;d.DepthOrArraySize=1;d.MipLevels=1;d.Format=format;d.SampleDesc.Count=1;d.Flags=unordered?D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS:D3D12_RESOURCE_FLAG_NONE;
        d3d12::Texture t;t.width=width;t.height=height;t.format=format;t.value=gpu.committed(D3D12_HEAP_TYPE_DEFAULT,d,readable,nullptr,"Ray tracing image");t.state=readable;return t;
    }
    void ensure(d3d12::Texture& t,DXGI_FORMAT format,bool unordered=true){if(!t.value.p)t=make(format,unordered);}
    void releaseView(View& v){for(auto* a:{&v.reflections,&v.diffuse})for(auto& t:*a)gpu.release(t);for(auto& a:v.shadows)for(auto& t:a)gpu.release(t);gpu.release(v.depth);gpu.release(v.normal);v=View{};}
    ID3D12PipelineState* kernel(const char* name,const void* code,std::size_t bytes){
        auto& p=kernels[name];if(!p.p){D3D12_COMPUTE_PIPELINE_STATE_DESC d{};d.pRootSignature=root.p;d.CS={code,bytes};check(gpu.device->CreateComputePipelineState(&d,__uuidof(ID3D12PipelineState),reinterpret_cast<void**>(&p.p)),"Ray tracing pipeline");}return p.p;
    }
    void prepare(){
        if(root.p)return;check(gpu.device->QueryInterface(__uuidof(ID3D12Device5),reinterpret_cast<void**>(&device.p)),"Ray tracing device");check(gpu.list->QueryInterface(__uuidof(ID3D12GraphicsCommandList4),reinterpret_cast<void**>(&list.p)),"Ray tracing command list");
        const D3D12_DESCRIPTOR_RANGE ranges[4]={{D3D12_DESCRIPTOR_RANGE_TYPE_SRV,Views,3,0,0},{D3D12_DESCRIPTOR_RANGE_TYPE_UAV,1,0,0,0},{D3D12_DESCRIPTOR_RANGE_TYPE_SRV,UINT_MAX,0,1,0},{D3D12_DESCRIPTOR_RANGE_TYPE_SRV,UINT_MAX,0,2,0}};
        D3D12_ROOT_PARAMETER p[10]{};p[0].ParameterType=p[1].ParameterType=D3D12_ROOT_PARAMETER_TYPE_CBV;p[1].Descriptor.RegisterSpace=1;for(UINT i=0;i<3;i++){p[2+i].ParameterType=D3D12_ROOT_PARAMETER_TYPE_SRV;p[2+i].Descriptor.ShaderRegister=i;}
        for(UINT i=0;i<4;i++){p[5+i].ParameterType=D3D12_ROOT_PARAMETER_TYPE_DESCRIPTOR_TABLE;p[5+i].DescriptorTable={1,&ranges[i]};}
        D3D12_STATIC_SAMPLER_DESC samplers[2]{};for(UINT i=0;i<2;i++){samplers[i].Filter=D3D12_FILTER_MIN_MAG_MIP_LINEAR;samplers[i].AddressU=samplers[i].AddressV=samplers[i].AddressW=i?D3D12_TEXTURE_ADDRESS_MODE_CLAMP:D3D12_TEXTURE_ADDRESS_MODE_WRAP;samplers[i].MaxLOD=D3D12_FLOAT32_MAX;samplers[i].ComparisonFunc=D3D12_COMPARISON_FUNC_NEVER;samplers[i].ShaderRegister=i;}
        D3D12_ROOT_SIGNATURE_DESC d{};p[9].ParameterType=D3D12_ROOT_PARAMETER_TYPE_SRV;p[9].Descriptor.ShaderRegister=12;d.NumParameters=10;d.pParameters=p;d.NumStaticSamplers=2;d.pStaticSamplers=samplers;root=gpu.rootSignature(d);
    }
    void uavBarrier(ID3D12Resource* r=nullptr){D3D12_RESOURCE_BARRIER b{};b.Type=D3D12_RESOURCE_BARRIER_TYPE_UAV;b.UAV.pResource=r;gpu.list->ResourceBarrier(1,&b);}
    static D3D12_SHADER_RESOURCE_VIEW_DESC bufferView(std::uint64_t bytes,UINT stride=0){D3D12_SHADER_RESOURCE_VIEW_DESC v{};v.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;v.ViewDimension=D3D12_SRV_DIMENSION_BUFFER;v.Format=stride?DXGI_FORMAT_UNKNOWN:DXGI_FORMAT_R32_TYPELESS;v.Buffer.NumElements=UINT(bytes/(stride?stride:4));v.Buffer.StructureByteStride=stride;v.Buffer.Flags=stride?D3D12_BUFFER_SRV_FLAG_NONE:D3D12_BUFFER_SRV_FLAG_RAW;return v;}
    UINT bufferSlot(ID3D12Resource* r){const auto found=bufferIndex.find(r);if(found!=bufferIndex.end())return found->second;const UINT i=UINT(bufferList.size());bufferIndex.emplace(r,i);bufferList.push_back(r);gpu.keep(r);return i;}
    UINT textureSlot(const Map& m){const auto found=textureIndex.find(m.resource);if(found!=textureIndex.end())return found->second;const UINT i=UINT(textureList.size());textureIndex.emplace(m.resource,i);textureList.push_back(m);gpu.keep(m.resource);return i;}
    D3D12_GPU_VIRTUAL_ADDRESS scratchSpace(std::uint64_t bytes){
        bytes=(bytes+255)&~std::uint64_t(255);if(!scratch.value.p||scratchUsed+bytes>scratch.size){gpu.retire(std::move(scratch.value));scratch=gpu.buffer(std::max<std::uint64_t>(bytes,std::max<std::uint64_t>(16u<<20,scratch.size)),D3D12_RESOURCE_STATE_UNORDERED_ACCESS,D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS);scratchUsed=0;}
        const auto at=scratch.address()+scratchUsed;scratchUsed+=bytes;return at;
    }
    void buildStructure(Structure& s,const Item& item,bool refit){
        const bool changing=item.dynamic||item.deformation;D3D12_RAYTRACING_GEOMETRY_DESC g{};g.Type=D3D12_RAYTRACING_GEOMETRY_TYPE_TRIANGLES;auto& t=g.Triangles;t.VertexFormat=DXGI_FORMAT_R32G32B32_FLOAT;t.VertexCount=item.vertexCount;t.VertexBuffer={s.deformed.value.p?s.deformed.address():item.vertices->GetGPUVirtualAddress(),sizeof(SceneVertex)};t.IndexFormat=DXGI_FORMAT_R32_UINT;t.IndexCount=item.count;t.IndexBuffer=item.indices->GetGPUVirtualAddress()+std::uint64_t(item.first)*4;
        D3D12_BUILD_RAYTRACING_ACCELERATION_STRUCTURE_DESC d{};d.Inputs.Type=D3D12_RAYTRACING_ACCELERATION_STRUCTURE_TYPE_BOTTOM_LEVEL;d.Inputs.DescsLayout=D3D12_ELEMENTS_LAYOUT_ARRAY;d.Inputs.NumDescs=1;d.Inputs.pGeometryDescs=&g;d.Inputs.Flags=changing?D3D12_RAYTRACING_ACCELERATION_STRUCTURE_BUILD_FLAG_ALLOW_UPDATE|D3D12_RAYTRACING_ACCELERATION_STRUCTURE_BUILD_FLAG_PREFER_FAST_BUILD:D3D12_RAYTRACING_ACCELERATION_STRUCTURE_BUILD_FLAG_PREFER_FAST_TRACE;
        D3D12_RAYTRACING_ACCELERATION_STRUCTURE_PREBUILD_INFO info{};device->GetRaytracingAccelerationStructurePrebuildInfo(&d.Inputs,&info);
        if(!s.result.value.p){s.result=gpu.buffer(info.ResultDataMaxSizeInBytes,D3D12_RESOURCE_STATE_RAYTRACING_ACCELERATION_STRUCTURE,D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS);refit=false;}
        d.DestAccelerationStructureData=s.result.address();if(refit){d.Inputs.Flags|=D3D12_RAYTRACING_ACCELERATION_STRUCTURE_BUILD_FLAG_PERFORM_UPDATE;d.SourceAccelerationStructureData=s.result.address();s.refits++;stats_.refits++;}else{s.refits=0;stats_.builds++;}
        d.ScratchAccelerationStructureData=scratchSpace(refit?info.UpdateScratchDataSizeInBytes:info.ScratchDataSizeInBytes);list->BuildRaytracingAccelerationStructure(&d,0,nullptr);gpu.keep(s.result.get());gpu.keep(item.vertices);gpu.keep(item.indices);s.built=true;
    }
    void deform(Structure& s,const Item& item){
        const std::uint64_t bytes=std::uint64_t(item.vertexCount)*sizeof(SceneVertex);if(!s.deformed.value.p)s.deformed=gpu.buffer(bytes,readable,D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS);
        gpu.transition(s.deformed,D3D12_RESOURCE_STATE_UNORDERED_ACCESS);gpu.reserveTables(Views+1);auto srvs=gpu.table(Views),uavs=gpu.table(1);nullViews(srvs);
        const auto view=[&](UINT slot,ID3D12Resource* r,std::uint64_t size,UINT stride){if(!r)return;const auto v=bufferView(size,stride);gpu.device->CreateShaderResourceView(r,&v,srvs.cpuAt(slot));gpu.keep(r);};
        view(0,item.vertices,bytes,0);view(1,item.skin,std::uint64_t(item.vertexCount)*sizeof(SceneSkin),sizeof(SceneSkin));view(2,item.morph,std::uint64_t(item.vertexCount)*item.morphCount*sizeof(SceneMorph),sizeof(SceneMorph));view(3,item.poseData,item.poseData?item.poseData->GetDesc().Width:0,16);
        D3D12_UNORDERED_ACCESS_VIEW_DESC u{};u.ViewDimension=D3D12_UAV_DIMENSION_BUFFER;u.Format=DXGI_FORMAT_R32_TYPELESS;u.Buffer.NumElements=UINT(bytes/4);u.Buffer.Flags=D3D12_BUFFER_UAV_FLAG_RAW;gpu.device->CreateUnorderedAccessView(s.deformed.get(),nullptr,&u,uavs.cpuAt(0));
        const std::uint32_t c[4]={item.vertexCount,item.morphCount,item.boneCount,0};auto* l=gpu.list.p;l->SetComputeRootSignature(root.p);l->SetPipelineState(kernel("Deform",ray_shaders::Deform,sizeof(ray_shaders::Deform)));l->SetComputeRootConstantBufferView(1,gpu.constants(c,sizeof(c)));l->SetComputeRootDescriptorTable(5,srvs.gpu);l->SetComputeRootDescriptorTable(6,uavs.gpu);l->Dispatch((item.vertexCount+63)/64,1,1);gpu.transition(s.deformed,readable);gpu.keep(s.deformed.get());
    }
    void nullViews(const DescriptorTable& t){
        for(UINT i=0;i<Views;i++){D3D12_SHADER_RESOURCE_VIEW_DESC v{};v.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;v.Format=DXGI_FORMAT_R16G16B16A16_FLOAT;if(i==4){v.ViewDimension=D3D12_SRV_DIMENSION_TEXTURECUBE;v.TextureCube.MipLevels=1;}else{v.ViewDimension=D3D12_SRV_DIMENSION_TEXTURE2D;v.Texture2D.MipLevels=1;}gpu.device->CreateShaderResourceView(nullptr,&v,t.cpuAt(i));}
    }
    static D3D12_SHADER_RESOURCE_VIEW_DESC depthView(){D3D12_SHADER_RESOURCE_VIEW_DESC v{};v.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;v.Format=DXGI_FORMAT_R32_FLOAT;v.ViewDimension=D3D12_SRV_DIMENSION_TEXTURE2D;v.Texture2D.MipLevels=1;return v;}
    // A run of passes sharing one descriptor heap page: the scene tables are copied again because draws may have moved to another page.
    struct Bound {Constants c{};DescriptorTable buffers,textures;d3d12::Texture *depth=nullptr,*normal=nullptr,*albedo=nullptr,*motion=nullptr,*oldDepth=nullptr,*oldNormal=nullptr;};
    Bound bind(UINT passes){
        Bound b;const UINT bufferCount=std::max(1u,UINT(bufferList.size())),textureCount=std::max(1u,UINT(textureList.size()));gpu.reserveTables(bufferCount+textureCount+passes*(Views+1));b.buffers=gpu.table(bufferCount);b.textures=gpu.table(textureCount);
        for(UINT i=0;i<bufferList.size();i++){const auto v=bufferView(bufferBytes.at(bufferList[i]));gpu.device->CreateShaderResourceView(bufferList[i],&v,b.buffers.cpuAt(i));}
        for(UINT i=0;i<textureList.size();i++)gpu.device->CopyDescriptorsSimple(1,b.textures.cpuAt(i),textureList[i].view,D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV);
        auto& c=b.c;c.vp=input.viewProjection;c.inverseVP=inverse(input.viewProjection);c.previousVP=input.previousVP;c.area=input.area;c.eye=input.eye;c.viewDirection=input.viewDirection;c.jitter=input.jitter;c.ambient=input.ambient;c.ambient[3]=settings.distance;c.missColor=input.clear;c.missColor[3]=input.sky?1.f:0.f;c.sky=input.skyRotation;c.skyExtra={input.skyDiffuse,0,0,0};c.fog=input.fog;c.fogRange=input.fogRange;c.heightFog=input.heightFog;c.drawnSky=input.drawnSky;
        const auto at=[&](float x,float y){std::array<double,4> v{};const double p[4]={x,y,.5,1};for(int r=0;r<4;r++)for(int k=0;k<4;k++)v[r]+=double(c.inverseVP[k*4+r])*p[k];return std::array<double,3>{v[0]/v[3],v[1]/v[3],v[2]/v[3]};};
        const auto p0=at(0,0),p1=at(0,2/std::max(1.f,input.area[3]));double step=0,reach=0;for(int k=0;k<3;k++){step+=(p1[k]-p0[k])*(p1[k]-p0[k]);reach+=(p0[k]-input.eye[k])*(p0[k]-input.eye[k]);}
        c.surfaceSize={float(width),float(height),.0006f,float(std::sqrt(step)/(input.eye[3]>.5f?1:std::max(1e-6,std::sqrt(reach))))};c.counts={view().frame,lightCount,0,0};c.shadowLights.fill(~0u);return b;
    }
    View& view(){return views[input.camera];}
    void run(Bound& b,const char* name,const void* code,std::size_t bytes,d3d12::Texture* source,d3d12::Texture* history,d3d12::Texture& target){
        auto srvs=gpu.table(Views),uavs=gpu.table(1);inputs(b,srvs,source,history);gpu.transition(target,D3D12_RESOURCE_STATE_UNORDERED_ACCESS);gpu.device->CreateUnorderedAccessView(target.get(),nullptr,nullptr,uavs.cpuAt(0));
        auto* l=gpu.list.p;l->SetComputeRootSignature(root.p);l->SetPipelineState(kernel(name,code,bytes));l->SetComputeRootConstantBufferView(0,gpu.constants(&b.c,sizeof(b.c)));l->SetComputeRootShaderResourceView(2,top.address());l->SetComputeRootShaderResourceView(3,recordData);l->SetComputeRootShaderResourceView(4,lightData);l->SetComputeRootShaderResourceView(9,materialData);
        l->SetComputeRootDescriptorTable(5,srvs.gpu);l->SetComputeRootDescriptorTable(6,uavs.gpu);l->SetComputeRootDescriptorTable(7,b.buffers.gpu);l->SetComputeRootDescriptorTable(8,b.textures.gpu);l->Dispatch((UINT(std::ceil(input.area[2]))+7)/8,(UINT(std::ceil(input.area[3]))+7)/8,1);gpu.transition(target,readable);gpu.keep(target.get());
    }
    void inputs(Bound& b,const DescriptorTable& srvs,d3d12::Texture* source,d3d12::Texture* history){
        nullViews(srvs);const auto dv=depthView();const auto put=[&](UINT slot,d3d12::Texture* t,bool depth=false){if(!t||!t->value.p)return;gpu.transition(*t,readable);gpu.device->CreateShaderResourceView(t->get(),depth?&dv:nullptr,srvs.cpuAt(slot));};
        put(0,b.depth,true);put(1,b.normal);put(2,b.albedo);put(3,b.motion);if(input.sky)gpu.device->CopyDescriptorsSimple(1,srvs.cpuAt(4),input.skyView,D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV);put(5,b.oldDepth,true);put(6,b.oldNormal);put(7,source);put(8,history);
    }
#define HB_RAY_KERNEL(name) #name,ray_shaders::name,sizeof(ray_shaders::name)
    // Trace, accumulate, then blur; the first blurred image is the next frame's history. Returns the image to composite.
    d3d12::Texture* denoised(Bound& b,std::array<d3d12::Texture,2>& history,UINT index,int blurs,d3d12::Texture& keepResult){
        run(b,HB_RAY_KERNEL(Accumulate),&work[0],&history[index],work[1]);b.c.pass[1]=1;run(b,HB_RAY_KERNEL(Smooth),&work[1],nullptr,history[1-index]);d3d12::Texture* from=&history[1-index];
        for(int i=1;i<blurs;i++){auto& to=i==blurs-1?keepResult:work[i%2];b.c.pass[1]=float(1<<i);run(b,HB_RAY_KERNEL(Smooth),from,nullptr,to);from=&to;}return from;
    }
    void copy(d3d12::Texture& from,d3d12::Texture& to){const auto restore=from.state;gpu.transition(from,D3D12_RESOURCE_STATE_COPY_SOURCE);gpu.transition(to,D3D12_RESOURCE_STATE_COPY_DEST);gpu.list->CopyResource(to.get(),from.get());gpu.transition(from,restore);gpu.transition(to,readable);}
public:
    explicit RayTracing(Device& d):gpu(d),timers(d){}
    // Empty when hardware ray tracing works; otherwise a sentence for the user.
    static std::string unavailable(const Device& gpu){
        if(const char* off=std::getenv("HB_RAY_TRACING");off&&std::string(off)=="0")return "HB_RAY_TRACING=0 설정으로 레이 트레이싱을 껐어요.";
        if(gpu.software)return "소프트웨어 렌더링 중이라 레이 트레이싱을 쓸 수 없어요. 그래픽 카드 드라이버를 확인하세요.";
        D3D12_FEATURE_DATA_D3D12_OPTIONS5 options{};if(FAILED(gpu.device->CheckFeatureSupport(D3D12_FEATURE_D3D12_OPTIONS5,&options,sizeof(options)))||options.RaytracingTier<D3D12_RAYTRACING_TIER_1_1)return "이 그래픽 카드는 하드웨어 레이 트레이싱(DXR 1.1)을 지원하지 않아요.";
        D3D12_FEATURE_DATA_SHADER_MODEL model{static_cast<D3D_SHADER_MODEL>(0x65)};if(FAILED(gpu.device->CheckFeatureSupport(D3D12_FEATURE_SHADER_MODEL,&model,sizeof(model)))||model.HighestShaderModel<0x65)return "그래픽 드라이버가 셰이더 모델 6.5를 지원하지 않아요. 드라이버를 업데이트하세요.";
        D3D12_FEATURE_DATA_D3D12_OPTIONS binding{};if(FAILED(gpu.device->CheckFeatureSupport(D3D12_FEATURE_D3D12_OPTIONS,&binding,sizeof(binding)))||binding.ResourceBindingTier<D3D12_RESOURCE_BINDING_TIER_3)return "이 그래픽 카드는 레이 트레이싱에 필요한 리소스 연결 단계를 지원하지 않아요.";
        return {};
    }
    const RayTracingStats& stats()const{return stats_;}const std::map<std::string,double>& milliseconds()const{return timers.milliseconds();}
    const RayTracingSettings& active()const{return settings;}
    void configure(const RayTracingSettings& value){
        if(settings.reflections&&!value.reflections)timers.clear("reflections");if(settings.shadows&&!value.shadows)timers.clear("shadows");if(settings.diffuse&&!value.diffuse)timers.clear("diffuse");settings=value;
    }
    void beginFrame(UINT w,UINT h){
        if(w!=width||h!=height){for(auto& v:views)releaseView(v.second);views.clear();for(auto& t:work)gpu.release(t);for(auto& t:masks)gpu.release(t);width=w;height=h;}
        ++frameId;sceneReady=masksReady=lightingDone=false;for(auto i=views.begin();i!=views.end();){if(frameId-i->second.used>240){releaseView(i->second);i=views.erase(i);}else ++i;}
    }
    // Acceleration structures of this frame's draws. Large scenes build over several frames; parts not built yet are not hit.
    void buildScene(const std::vector<Item>& items,const std::vector<SceneLight>& lights,const FrameInput& frame){
        prepare();input=frame;auto& v=view();v.used=frameId;v.frame++;if(!frame.historyValid)v.valid=v.shadowValid=false;
        records.clear();bufferList.clear();textureList.clear();bufferIndex.clear();textureIndex.clear();bufferBytes.clear();materialRows.clear();programRow.clear();std::vector<D3D12_RAYTRACING_INSTANCE_DESC> next;next.reserve(instances.size()+16);stats_.pending=stats_.droppedInstances=0;scratchUsed=0;
        timers.measure("structures",[&]{
            uavBarrier();struct Task {Structure* s;const Item* item;};std::vector<Task> fresh,changed;
            for(const auto& item:items){const Key key{item.mesh,item.deformation,item.first,item.count};auto& s=structures[key];if(s.used==frameId)continue;s.used=frameId;s.triangles=item.count/3;const auto revision=item.revision*1000003+item.pose;if(!s.built)fresh.push_back({&s,&item});else if(s.revision!=revision&&(item.dynamic||item.deformation))changed.push_back({&s,&item});}
            std::stable_sort(changed.begin(),changed.end(),[](const Task& a,const Task& b){return a.s->updated<b.s->updated;});std::vector<Task> todo;std::uint64_t budget=0;
            for(const auto& t:fresh){if(budget&&budget+t.s->triangles>BuildTriangles){stats_.pending++;continue;}budget+=t.s->triangles;todo.push_back(t);}budget=0;
            for(const auto& t:changed){if(budget&&budget+t.s->triangles>RefitTriangles){stats_.pending++;continue;}budget+=t.s->triangles;todo.push_back(t);}
            for(const auto& t:todo)if(t.item->deformation)deform(*t.s,*t.item);
            // Refits loosen the tree; at most two worn ones are rebuilt in a frame.
            int rebuilds=0;for(const auto& t:todo){const bool refit=t.s->built&&!(t.s->refits>=64&&rebuilds++<2);buildStructure(*t.s,*t.item,refit);t.s->revision=t.item->revision*1000003+t.item->pose;t.s->updated=frameId;}
            if(!todo.empty())uavBarrier();
            for(const auto& item:items){auto& s=structures.at(Key{item.mesh,item.deformation,item.first,item.count});if(!s.built)continue;gpu.keep(s.result.get());const auto& m=*item.material;Record r{};
                auto* vertices=s.deformed.value.p?s.deformed.get():item.vertices;bufferBytes[vertices]=std::uint64_t(item.vertexCount)*sizeof(SceneVertex);bufferBytes[item.indices]=item.indices->GetDesc().Width;
                r.vertices=bufferSlot(vertices);r.indices=bufferSlot(item.indices);r.first=item.first;r.color=m.color;r.emissive=m.emissive;r.surface={m.roughness,m.metalness,m.alphaCutoff,0};r.uvX=m.uvX[0];r.uvY=m.uvY[0];r.emissiveX=m.uvX[4];r.emissiveY=m.uvY[4];const bool blended=m.blend!=ParticleBlend::Opaque||m.transmission;
                r.flags=(m.vertexColors?1u:0u)|(blended?2u:0u)|(m.unlit?4u:0u)|(item.maps[0].resource?8u:0u)|(item.maps[4].resource?16u:0u)|(item.maps[2].resource?32u:0u)|(item.maps[3].resource?64u:0u)|(item.instances?128u:0u)|(clampedMap(item.sampling[0])?256u:0u)|(blended||m.alphaCutoff>0?512u:0u);const bool loose=item.gap>0||item.lean>0;if(item.lean>0){r.loose={m.natureRoot[0],m.natureRoot[1],m.natureRoot[2],item.lean};std::memcpy(&r.pad[0],&m.nature[3],4);}else if(loose)r.loose[3]=-item.gap;
                const int order[4]={0,4,2,3};for(int i=0;i<4;i++)if(item.maps[order[i]].resource)r.maps[i]=textureSlot(item.maps[order[i]]);if(item.instances){bufferBytes[item.instances]=item.instances->GetDesc().Width;r.instances=bufferSlot(item.instances);}
                if(item.program&&!item.program->empty()){const auto known=programRow.find(item.program);if(known!=programRow.end())r.program=known->second;else{const auto start=UINT(materialRows.size());programRow.emplace(item.program,r.program=start+1);materialRows.insert(materialRows.end(),item.program->begin(),item.program->end());for(const auto& map:*item.programMaps)materialRows[start+map.first][0]=float(textureSlot(map.second));}}
                const auto record=UINT(records.size());records.push_back(r);D3D12_RAYTRACING_INSTANCE_DESC d{};d.InstanceID=record;d.InstanceMask=item.mask;d.AccelerationStructure=s.result.address();
                d.Flags=(m.doubleSided?D3D12_RAYTRACING_INSTANCE_FLAG_TRIANGLE_CULL_DISABLE:m.backSide?D3D12_RAYTRACING_INSTANCE_FLAG_TRIANGLE_FRONT_COUNTERCLOCKWISE:D3D12_RAYTRACING_INSTANCE_FLAG_NONE)|(blended||m.alphaCutoff>0||loose?D3D12_RAYTRACING_INSTANCE_FLAG_NONE:D3D12_RAYTRACING_INSTANCE_FLAG_FORCE_OPAQUE);
                const UINT count=item.instances?item.rowCount:1;for(UINT i=0;i<count;i++){if(next.size()>=MaxInstances){stats_.droppedInstances+=count-i;break;}transform(d,item,i);d.InstanceContributionToHitGroupIndex=i;next.push_back(d);}}
            std::uint64_t hash=next.size()+1;if(!next.empty())hash=mix(hash,next.data(),next.size()*sizeof(next[0]));
            if(!todo.empty()||hash!=topHash||!top.value.p)buildTop(next);topHash=hash;instances.swap(next);
        });
        if(frameId%30==0)for(auto i=structures.begin();i!=structures.end();){if(frameId-i->second.used>120){gpu.retire(std::move(i->second.result.value));gpu.retire(std::move(i->second.deformed.value));i=structures.erase(i);}else ++i;}
        stats_.instances=instances.size();stats_.structures=structures.size();stats_.structureBytes=top.size;for(const auto& s:structures)stats_.structureBytes+=s.second.result.size+s.second.deformed.size;
        if(records.empty())records.push_back({});{auto u=gpu.upload(records.size()*sizeof(Record),256);std::memcpy(u.cpu,records.data(),records.size()*sizeof(Record));recordData=u.gpu;}
        if(materialRows.empty())materialRows.push_back({});{auto u=gpu.upload(materialRows.size()*16,256);std::memcpy(u.cpu,materialRows.data(),materialRows.size()*16);materialData=u.gpu;}
        lightCount=UINT(lights.size());{auto u=gpu.upload(std::max<std::size_t>(1,lights.size())*sizeof(SceneLight),256);if(!lights.empty())std::memcpy(u.cpu,lights.data(),lights.size()*sizeof(SceneLight));lightData=u.gpu;}
        pickShadowLights(lights);sceneReady=true;
    }
    static bool clampedMap(std::uint32_t sampling){return sampling/2%3==2;}
    static void transform(D3D12_RAYTRACING_INSTANCE_DESC& d,const Item& item,UINT row){
        std::array<float,12> r;if(!item.instances){for(int y=0;y<3;y++)for(int x=0;x<4;x++)r[y*4+x]=item.world[x*4+y];std::memcpy(d.Transform,r.data(),48);return;}
        if(item.sceneRows){for(int y=0;y<3;y++)for(int x=0;x<4;x++)r[y*4+x]=item.sceneRows[row].world[x*4+y];}else r=item.rows[row];
        float out[12];for(int y=0;y<3;y++)for(int x=0;x<4;x++){float v=x==3?item.world[12+y]:0;for(int k=0;k<3;k++)v+=item.world[k*4+y]*r[k*4+x];out[y*4+x]=v;}std::memcpy(d.Transform,out,48);
    }
    void buildTop(const std::vector<D3D12_RAYTRACING_INSTANCE_DESC>& rows){
        const std::size_t count=std::max<std::size_t>(1,rows.size());auto u=gpu.upload(count*sizeof(rows[0]),256);std::memset(u.cpu,0,sizeof(rows[0]));if(!rows.empty())std::memcpy(u.cpu,rows.data(),rows.size()*sizeof(rows[0]));
        D3D12_BUILD_RAYTRACING_ACCELERATION_STRUCTURE_DESC d{};d.Inputs.Type=D3D12_RAYTRACING_ACCELERATION_STRUCTURE_TYPE_TOP_LEVEL;d.Inputs.DescsLayout=D3D12_ELEMENTS_LAYOUT_ARRAY;d.Inputs.NumDescs=UINT(rows.size());d.Inputs.InstanceDescs=u.gpu;d.Inputs.Flags=D3D12_RAYTRACING_ACCELERATION_STRUCTURE_BUILD_FLAG_PREFER_FAST_TRACE;
        D3D12_RAYTRACING_ACCELERATION_STRUCTURE_PREBUILD_INFO info{};device->GetRaytracingAccelerationStructurePrebuildInfo(&d.Inputs,&info);
        if(!top.value.p||top.size<info.ResultDataMaxSizeInBytes){gpu.retire(std::move(top.value));top=gpu.buffer(info.ResultDataMaxSizeInBytes*3/2,D3D12_RESOURCE_STATE_RAYTRACING_ACCELERATION_STRUCTURE,D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS);}
        d.DestAccelerationStructureData=top.address();d.ScratchAccelerationStructureData=scratchSpace(info.ScratchDataSizeInBytes);list->BuildRaytracingAccelerationStructure(&d,0,nullptr);uavBarrier();gpu.keep(top.get());
    }
    // Up to eight shadowed lights get a mask channel: suns first, then the lights that are strongest at the camera.
    void pickShadowLights(const std::vector<SceneLight>& lights){
        std::vector<std::pair<float,UINT>> ranked;for(UINT i=0;i<lights.size();i++){const auto& l=lights[i];if(l.position[3]>2.5f||l.cone[3]<=0)continue;float d=0;for(int k=0;k<3;k++)d+=(l.position[k]-input.eye[k])*(l.position[k]-input.eye[k]);ranked.push_back({l.position[3]<.5f?-1e30f:-l.color[3]/std::max(1.f,d),i});}
        std::stable_sort(ranked.begin(),ranked.end(),[](const auto& a,const auto& b){return a.first<b.first;});if(ranked.size()>shadowLights.size())ranked.resize(shadowLights.size());std::sort(ranked.begin(),ranked.end(),[](const auto& a,const auto& b){return a.second<b.second;});
        shadowLights.fill(~0u);shadowCount=UINT(ranked.size());for(UINT i=0;i<shadowCount;i++)shadowLights[i]=ranked[i].second;stats_.shadowLights=settings.shadows?shadowCount:0;auto& v=view();if(v.lights!=shadowLights){v.lights=shadowLights;v.shadowValid=false;}
    }
    bool wantsShadows()const{return sceneReady&&settings.shadows&&shadowCount>0;}
    bool wantsLighting()const{return sceneReady&&!lightingDone&&(settings.reflections||settings.diffuse);}
    bool shadowsReady()const{return masksReady;}
    const d3d12::Texture& mask(UINT i)const{return masks[i];}
    // Mask channel of a light, or -1 when the light keeps its shadow map.
    int channel(std::size_t light)const{if(masksReady)for(UINT i=0;i<shadowCount;i++)if(shadowLights[i]==light)return int(i);return -1;}
    // depth: the opaque scene of this frame, drawn before the lit pass.
    void traceShadows(d3d12::Texture& depth){
        auto& v=view();const UINT groups=(shadowCount+LightsPerMask-1)/LightsPerMask;for(UINT g=0;g<groups;g++){ensure(masks[g],DXGI_FORMAT_R8G8B8A8_UNORM);for(auto& t:v.shadows[g])if(!t.value.p){t=make(DXGI_FORMAT_R8G8B8A8_UNORM);v.shadowValid=false;}}ensure(work[2],DXGI_FORMAT_R16G16B16A16_FLOAT);
        timers.measure("shadows",[&]{auto b=bind(groups*3);b.depth=&depth;b.oldDepth=&v.depth;b.c.pass[0]=settings.lightRadius;b.c.counts[2]=v.shadowValid&&v.depth.value.p?1:0;
            for(UINT g=0;g<groups;g++){for(UINT i=0;i<LightsPerMask;i++)b.c.shadowLights[i]=shadowLights[g*LightsPerMask+i];auto& h=v.shadows[g];
                run(b,HB_RAY_KERNEL(Shadows),nullptr,nullptr,work[2]);run(b,HB_RAY_KERNEL(ShadowAccumulate),&work[2],&h[v.shadowIndex],h[1-v.shadowIndex]);run(b,HB_RAY_KERNEL(ShadowSmooth),&h[1-v.shadowIndex],nullptr,masks[g]);}});
        v.shadowIndex=1-v.shadowIndex;v.shadowValid=true;masksReady=true;
    }
    // Adds reflections and the diffuse bounce to the HDR colour, then keeps depth and normals for the next frame.
    void traceLighting(d3d12::Texture& depth,d3d12::Texture& normal,d3d12::Texture& albedo,d3d12::Texture& motion,d3d12::Texture& hdr,D3D12_CPU_DESCRIPTOR_HANDLE hdrTarget){
        auto& v=view();lightingDone=true;for(auto& t:work)ensure(t,DXGI_FORMAT_R16G16B16A16_FLOAT);d3d12::Texture *reflections=nullptr,*diffuse=nullptr;
        for(auto& t:v.reflections)if(settings.reflections){if(!t.value.p){t=make(DXGI_FORMAT_R16G16B16A16_FLOAT);v.valid=false;}}else gpu.release(t);for(auto& t:v.diffuse)if(settings.diffuse){if(!t.value.p){t=make(DXGI_FORMAT_R16G16B16A16_FLOAT);v.valid=false;}}else gpu.release(t);
        auto b=bind(20);b.depth=&depth;b.normal=&normal;b.albedo=&albedo;b.motion=&motion;b.oldDepth=&v.depth;b.oldNormal=&v.normal;b.c.counts[2]=v.valid&&v.normal.value.p?1:0;
        // The diffuse result stays in work[2]; reflections finish in their own history image (one blur after the first would need a third image).
        if(settings.diffuse)timers.measure("diffuse",[&]{b.c.pass={1,0,50,0};run(b,HB_RAY_KERNEL(Diffuse),nullptr,nullptr,work[0]);diffuse=denoised(b,v.diffuse,v.index,4,work[2]);});
        if(settings.reflections)timers.measure("reflections",[&]{b.c.pass={0,0,0,0};run(b,HB_RAY_KERNEL(Reflections),nullptr,nullptr,work[0]);reflections=denoised(b,v.reflections,v.index,2,work[1]);});
        timers.measure("composite",[&]{
            if(!composite.p){D3D12_GRAPHICS_PIPELINE_STATE_DESC d{};d.pRootSignature=root.p;d.VS={ray_shaders::FullScreen,sizeof(ray_shaders::FullScreen)};d.PS={ray_shaders::Composite,sizeof(ray_shaders::Composite)};auto& t=d.BlendState.RenderTarget[0];t.BlendEnable=TRUE;t.SrcBlend=t.DestBlend=D3D12_BLEND_ONE;t.BlendOp=t.BlendOpAlpha=D3D12_BLEND_OP_ADD;t.SrcBlendAlpha=D3D12_BLEND_ZERO;t.DestBlendAlpha=D3D12_BLEND_ONE;t.RenderTargetWriteMask=7;d.SampleMask=UINT_MAX;d.RasterizerState.FillMode=D3D12_FILL_MODE_SOLID;d.RasterizerState.CullMode=D3D12_CULL_MODE_NONE;d.PrimitiveTopologyType=D3D12_PRIMITIVE_TOPOLOGY_TYPE_TRIANGLE;d.NumRenderTargets=1;d.RTVFormats[0]=hdr.format;d.SampleDesc.Count=1;composite=gpu.pipeline(d);}
            b.c.pass={reflections?1.f:0.f,diffuse?1.f:0.f,0,0};auto srvs=gpu.table(Views);inputs(b,srvs,reflections,diffuse);gpu.transition(hdr,D3D12_RESOURCE_STATE_RENDER_TARGET);auto* l=gpu.list.p;const D3D12_VIEWPORT viewport{input.area[0],input.area[1],input.area[2],input.area[3],0,1};const D3D12_RECT rect{LONG(input.area[0]),LONG(input.area[1]),LONG(input.area[0]+input.area[2]),LONG(input.area[1]+input.area[3])};
            l->SetGraphicsRootSignature(root.p);l->SetPipelineState(composite.p);l->SetGraphicsRootConstantBufferView(0,gpu.constants(&b.c,sizeof(b.c)));l->SetGraphicsRootDescriptorTable(5,srvs.gpu);l->OMSetRenderTargets(1,&hdrTarget,FALSE,nullptr);l->RSSetViewports(1,&viewport);l->RSSetScissorRects(1,&rect);l->IASetPrimitiveTopology(D3D_PRIMITIVE_TOPOLOGY_TRIANGLELIST);l->DrawInstanced(3,1,0,0);});
        v.index=1-v.index;ensure(v.normal,normal.format,false);copy(normal,v.normal);v.valid=true;
    }
#undef HB_RAY_KERNEL
    void keepDepth(d3d12::Texture& depth){if(!sceneReady)return;auto& v=view();ensure(v.depth,DXGI_FORMAT_R32_TYPELESS,false);copy(depth,v.depth);}
};
}
#endif
