#pragma once
// HBEngine's own temporal upscaler: a jittered lower-resolution frame is gathered into an output-resolution history with
// motion vectors (moving, skinned and camera motion), depth-tested history, colour clipping and a contrast-limited sharpen.
#include "GpuPassTimers.hpp"
#include "SceneRender.hpp"
#if defined(_WIN32) && !defined(HB_COMPUTE_UNAVAILABLE)
namespace hb::gpu::d3d12 {
class TemporalUpscaler {
    static constexpr D3D12_RESOURCE_STATES readable=D3D12_RESOURCE_STATE_NON_PIXEL_SHADER_RESOURCE|D3D12_RESOURCE_STATE_PIXEL_SHADER_RESOURCE;
    static constexpr UINT Inputs=5;
    static constexpr auto code=R"hlsl(
cbuffer Upscale:register(b0){float4x4 inverseVP,previousVP;float4 sizes;float4 jitter;float4 options;};// sizes: render, output; jitter: current, previous (uv); options: history valid, sharpness, orthographic
Texture2D<float4> source:register(t0);Texture2D<float> depthMap:register(t1);Texture2D<float4> motionMap:register(t2),history:register(t3);Texture2D<float> previousDepth:register(t4);
RWTexture2D<float4> target:register(u0);SamplerState linearClamp:register(s0);
float3 toYCoCg(float3 c){return float3(dot(c,float3(.25,.5,.25)),dot(c,float3(.5,0,-.5)),dot(c,float3(-.25,.5,-.25)));}
float3 toRGB(float3 c){return float3(c.x+c.y-c.z,c.x+c.z,c.x-c.y-c.z);}
float3 pixel(int2 p){return source.Load(int3(clamp(p,0,int2(sizes.xy)-1),0)).rgb;}
float4 historyAt(float2 uv){// Catmull-Rom from five bilinear reads
 const float2 at=uv*sizes.zw,c=floor(at-.5)+.5,f=at-c,w0=f*(-.5+f*(1-.5*f)),w1=1+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2-1.5*f)),w3=f*f*(-.5+.5*f),w12=w1+w2,o12=(c+w2/w12)/sizes.zw,o0=(c-1)/sizes.zw,o3=(c+2)/sizes.zw;
 float4 sum=0;float total=0,w;
 w=w12.x*w0.y;sum+=history.SampleLevel(linearClamp,float2(o12.x,o0.y),0)*w;total+=w;w=w0.x*w12.y;sum+=history.SampleLevel(linearClamp,float2(o0.x,o12.y),0)*w;total+=w;
 w=w12.x*w12.y;sum+=history.SampleLevel(linearClamp,o12,0)*w;total+=w;w=w3.x*w12.y;sum+=history.SampleLevel(linearClamp,float2(o3.x,o12.y),0)*w;total+=w;w=w12.x*w3.y;sum+=history.SampleLevel(linearClamp,float2(o12.x,o3.y),0)*w;total+=w;
 return max(sum/total,0);
}
[numthreads(8,8,1)]void Resolve(uint3 id:SV_DispatchThreadID){
 const int2 p=int2(id.xy);if(any(p>=int2(sizes.zw)))return;
 const float2 uv=(p+.5)/sizes.zw,at=(uv+jitter.xy)*sizes.xy;const int2 center=int2(floor(at));const float2 ratio=sizes.zw/sizes.xy;
 // Current samples around this output pixel: a narrow kernel for the image, moments for clipping, the nearest depth for motion.
 float3 sum=0,mean=0,square=0,low=1e9,high=-1e9;float total=0,nearest=0,closest=2;int2 front=center;
 for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){const int2 q=center+int2(x,y);const float3 c=toYCoCg(pixel(q));const float2 d=(q+.5-at);const float w=exp(-2.4*dot(d,d));
  sum+=c*w;total+=w;mean+=c;square+=c*c;low=min(low,c);high=max(high,c);const float2 o=d*ratio;nearest=max(nearest,exp(-1.4*dot(o,o)));
  const int2 k=clamp(q,0,int2(sizes.xy)-1);const float z=depthMap.Load(int3(k,0));if(z<closest){closest=z;front=k;}}
 const float3 now=sum/total;mean/=9;const float3 spread=sqrt(max(square/9-mean*mean,0));
 // Motion of the nearest surface, so edges move with their object.
 const float2 cell=(front+.5)/sizes.xy;const float4 motion=motionMap.Load(int3(front,0));float2 velocity=0;float oldDepth=closest;bool usable=options.x>.5;const bool flowing=motion.a>3.5&&abs(motion.a-4-closest)<.002;// water: its light runs on faster than its points move
 if(motion.a>1.5&&abs(motion.a-2-closest)<.002){}
 else if(flowing||motion.a!=0&&closest<1&&abs(abs(motion.a)-closest)<.002){if(motion.a<0)usable=false;velocity=motion.xy-jitter.zw-(cell-jitter.xy);oldDepth=motion.z;}
 else{const float4 q=mul(previousVP,mul(inverseVP,float4(cell.x*2-1,1-cell.y*2,closest,1)));const float2 old=q.xy/q.w*float2(.5,-.5)+.5;oldDepth=q.z/q.w;velocity=old-jitter.zw-(cell-jitter.xy);if(q.w==0)usable=false;}
 const float2 oldUV=uv+velocity;if(any(oldUV<0)||any(oldUV>1))usable=false;
 if(usable&&closest<1){// Another, nearer surface was here before: the history shows that one.
  const int2 o=int2(floor((oldUV+jitter.zw)*sizes.xy));float best=1e9;for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){const float z=previousDepth.Load(int3(clamp(o+int2(i,j),0,int2(sizes.xy)-1),0));best=min(best,options.z>.5?abs(z-oldDepth)*25:abs((1-oldDepth)/max(1-z,1e-7)-1));}
  if(best>.05)usable=false;}
 float4 result=float4(now,min(nearest,.5));
 if(usable){const float4 old=historyAt(oldUV);const float speed=length(velocity*sizes.zw),calm=flowing?0:saturate(1-speed*.5);float3 c=toYCoCg(old.rgb);
  const float gamma=lerp(1,1.75,calm);const float3 from=max(mean-spread*gamma,low-.004),to=min(mean+spread*gamma,high+.004),clipped=clamp(c,from,to);
  // Clipped history is less trusted; still pixels collect more samples than moving ones.
  const float doubt=saturate(length(c-clipped)*6);const float weight=min(old.a,flowing?1.5:lerp(4,14,calm))*(1-doubt*.6);result.rgb=lerp(clipped,now,nearest/max(weight+nearest,1e-4));result.a=weight+nearest;}
 target[p]=float4(saturate(toRGB(result.rgb)),result.a);
}
[numthreads(8,8,1)]void Sharpen(uint3 id:SV_DispatchThreadID){
 const int2 p=int2(id.xy);if(any(p>=int2(sizes.zw)))return;const int2 m=int2(sizes.zw)-1;const float3 c=history.Load(int3(p,0)).rgb,n=history.Load(int3(clamp(p+int2(0,-1),0,m),0)).rgb,s=history.Load(int3(clamp(p+int2(0,1),0,m),0)).rgb,w=history.Load(int3(clamp(p+int2(-1,0),0,m),0)).rgb,e=history.Load(int3(clamp(p+int2(1,0),0,m),0)).rgb;
 const float3 low=min(c,min(min(n,s),min(w,e))),high=max(c,max(max(n,s),max(w,e))),room=saturate(min(low,1-high)/max(high,1e-4)),amount=sqrt(room)*options.y*.5;
 target[p]=float4(clamp(c+(c*4-n-s-w-e)*.25*amount*2,low,high),1);
}
)hlsl";
    struct Constants {Matrix inverseVP,previousVP;std::array<float,4> sizes,jitter,options;};
    Device& gpu;PassTimers timers;Com<ID3D12RootSignature> root;Com<ID3D12PipelineState> resolve,sharpen;std::array<d3d12::Texture,2> history;d3d12::Texture oldDepth,output_;UINT index=0,width=0,height=0;bool valid=false;
    d3d12::Texture image(UINT w,UINT h,DXGI_FORMAT format,D3D12_RESOURCE_FLAGS flags){
        D3D12_RESOURCE_DESC d{};d.Dimension=D3D12_RESOURCE_DIMENSION_TEXTURE2D;d.Width=w;d.Height=h;d.DepthOrArraySize=1;d.MipLevels=1;d.Format=format;d.SampleDesc.Count=1;d.Flags=flags;d3d12::Texture t;t.width=w;t.height=h;t.format=format;t.value=gpu.committed(D3D12_HEAP_TYPE_DEFAULT,d,readable,nullptr,"Upscaler image");t.state=readable;return t;
    }
    void prepare(){
        if(root.p)return;const D3D12_DESCRIPTOR_RANGE ranges[2]={{D3D12_DESCRIPTOR_RANGE_TYPE_SRV,Inputs,0,0,0},{D3D12_DESCRIPTOR_RANGE_TYPE_UAV,1,0,0,0}};D3D12_ROOT_PARAMETER p[3]{};p[0].ParameterType=D3D12_ROOT_PARAMETER_TYPE_CBV;for(UINT i=0;i<2;i++){p[1+i].ParameterType=D3D12_ROOT_PARAMETER_TYPE_DESCRIPTOR_TABLE;p[1+i].DescriptorTable={1,&ranges[i]};}
        D3D12_STATIC_SAMPLER_DESC s{};s.Filter=D3D12_FILTER_MIN_MAG_MIP_LINEAR;s.AddressU=s.AddressV=s.AddressW=D3D12_TEXTURE_ADDRESS_MODE_CLAMP;s.MaxLOD=D3D12_FLOAT32_MAX;s.ComparisonFunc=D3D12_COMPARISON_FUNC_NEVER;D3D12_ROOT_SIGNATURE_DESC d{};d.NumParameters=3;d.pParameters=p;d.NumStaticSamplers=1;d.pStaticSamplers=&s;root=gpu.rootSignature(d);
        resolve=gpu.computePipeline(root.p,Device::shader(code,"HBTemporalUpscale","Resolve","cs_5_0"));sharpen=gpu.computePipeline(root.p,Device::shader(code,"HBTemporalUpscale","Sharpen","cs_5_0"));
    }
    void run(ID3D12PipelineState* pipeline,const Constants& c,const std::array<d3d12::Texture*,Inputs>& inputs,d3d12::Texture& target){
        gpu.reserveTables(Inputs+1);auto srvs=gpu.table(Inputs),uavs=gpu.table(1);for(UINT i=0;i<Inputs;i++){D3D12_SHADER_RESOURCE_VIEW_DESC v{};v.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;v.ViewDimension=D3D12_SRV_DIMENSION_TEXTURE2D;v.Texture2D.MipLevels=1;v.Format=i==1||i==4?DXGI_FORMAT_R32_FLOAT:DXGI_FORMAT_R16G16B16A16_FLOAT;auto* t=inputs[i];if(t&&i!=1&&i!=4)v.Format=t->format;if(t)gpu.transition(*t,readable);gpu.device->CreateShaderResourceView(t?t->get():nullptr,&v,srvs.cpuAt(i));if(t)gpu.keep(t->get());}
        gpu.transition(target,D3D12_RESOURCE_STATE_UNORDERED_ACCESS);D3D12_UNORDERED_ACCESS_VIEW_DESC u{};u.ViewDimension=D3D12_UAV_DIMENSION_TEXTURE2D;u.Format=target.format;gpu.device->CreateUnorderedAccessView(target.get(),nullptr,&u,uavs.cpuAt(0));gpu.keep(target.get());
        auto* l=gpu.list.p;l->SetComputeRootSignature(root.p);l->SetPipelineState(pipeline);l->SetComputeRootConstantBufferView(0,gpu.constants(&c,sizeof(c)));l->SetComputeRootDescriptorTable(1,srvs.gpu);l->SetComputeRootDescriptorTable(2,uavs.gpu);l->Dispatch((target.width+7)/8,(target.height+7)/8,1);gpu.transition(target,readable);
    }
public:
    explicit TemporalUpscaler(Device& d):gpu(d),timers(d){}
    ~TemporalUpscaler(){release();}
    void release(){for(auto& t:history)if(t.value.p)gpu.release(t);if(oldDepth.value.p)gpu.release(oldDepth);if(output_.value.p)gpu.release(output_);valid=false;}
    d3d12::Texture& output(){return output_;}double milliseconds()const{const auto i=timers.milliseconds().find("upscale");return i==timers.milliseconds().end()?0:i->second;}
    // color, depth and motion are render-resolution images; the result is in output() at w x h.
    void apply(d3d12::Texture& color,d3d12::Texture& depth,d3d12::Texture& motion,const Matrix& inverseVP,const Matrix& previousVP,const std::array<float,4>& jitter,bool historyValid,bool orthographic,float sharpness,UINT w,UINT h){
        prepare();if(output_.width!=w||output_.height!=h||width!=color.width||height!=color.height||!output_.value.p){release();width=color.width;height=color.height;for(auto& t:history)t=image(w,h,DXGI_FORMAT_R16G16B16A16_FLOAT,D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS);output_=image(w,h,DXGI_FORMAT_R8G8B8A8_UNORM,D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS|D3D12_RESOURCE_FLAG_ALLOW_RENDER_TARGET);output_.rtv=gpu.rtvs.take();gpu.device->CreateRenderTargetView(output_.get(),nullptr,output_.rtv);oldDepth=image(width,height,DXGI_FORMAT_R32_TYPELESS,D3D12_RESOURCE_FLAG_NONE);}
        timers.measure("upscale",[&]{Constants c{inverseVP,previousVP,{float(width),float(height),float(w),float(h)},jitter,{valid&&historyValid?1.f:0.f,sharpness,orthographic?1.f:0.f,0}};
            run(resolve.p,c,{&color,&depth,&motion,&history[index],&oldDepth},history[1-index]);index=1-index;run(sharpen.p,c,{nullptr,nullptr,nullptr,&history[index],nullptr},output_);
            const auto before=depth.state;gpu.transition(depth,D3D12_RESOURCE_STATE_COPY_SOURCE);gpu.transition(oldDepth,D3D12_RESOURCE_STATE_COPY_DEST);gpu.list->CopyResource(oldDepth.get(),depth.get());gpu.transition(depth,before);gpu.transition(oldDepth,readable);});valid=true;
    }
};
}
#endif
