#pragma once
// Dense meshes: cluster hierarchies built by tools/dense-mesh-core.mjs, selected on the GPU for every pass.
// A compute pass keeps a cluster when its own error is below the pixel threshold and its parent's is not, drops clusters
// outside the view and (main view) behind last frame's depth, and writes indexed draw arguments. The renderer then draws
// them with its ordinary pipelines through ExecuteIndirect, so materials, lights, shadows and lightmaps are unchanged.
// Clusters rejected by last frame's depth are tested again against this frame's depth and drawn late, so nothing goes
// missing when the view or an occluder moves.
#include "D3D12Direct.hpp"
#include <map>
#include <memory>
#include <string>
#include <vector>
#if defined(_WIN32) && !defined(HB_COMPUTE_UNAVAILABLE)
namespace hb::gpu::d3d12 {
struct DenseCluster {std::array<float,3> center,extent;std::array<float,4> self;float error;std::array<float,4> parent;float parentError;UINT first,count,material,unused;};
static_assert(sizeof(DenseCluster)==80,"HLSL dense cluster layout");
// One material range: clusters sorted by falling parent error; fallbackFirst names the index range that callers draw.
struct DenseRange {UINT first=0,clusters=0,fallbackFirst=0,fallbackCount=0;std::vector<float> parentErrors;};
struct DenseClusters {
    Buffer vertices,indices,clusters;UINT indexCount=0,vertexCount=0,clusterCount=0,leafClusters=0;std::uint64_t sourceTriangles=0;std::array<float,4> bounds{};std::vector<DenseRange> ranges;
    std::vector<std::array<float,2>> uv1;// kept for lightmaps: every binding places the same UV1 elsewhere in its atlas
    std::uint64_t bytes()const{return vertices.size+indices.size+clusters.size;}
};
struct DenseStats {std::uint32_t clusters=0,triangles=0,shadowClusters=0,shadowTriangles=0,occludedClusters=0,lateClusters=0;};
struct DenseItem {const DenseClusters* mesh=nullptr;Matrix world=identity;UINT first=0,count=0;bool occlusion=false;};

class DenseCulling {
    static constexpr const char* source=R"HLSL(
struct Cluster{float3 center;float3 extent;float4 self;float error;float4 parent;float parentError;uint first,count,material,unused;};
cbuffer Cull:register(b0){float4x4 clip,oldClip;float4 pixels;float4 area;uint4 range;uint4 mode;};
StructuredBuffer<Cluster> clusters:register(t0);Texture2D<float> pyramid:register(t1);
RWByteAddressBuffer arguments:register(u0),counters:register(u1),hidden:register(u2),totals:register(u3);
// Neighbouring clusters read the same sphere and error, so they always decide together: no cracks.
float projected(float4 sphere,float error){precise float w=dot(clip[3],float4(sphere.xyz,1))-sphere.w*pixels.y;precise float p=error*pixels.x/max(w,1e-6);return p;}
bool outside(float4 plane,float3 c,float3 e){return dot(plane.xyz,c)+plane.w<-dot(abs(plane.xyz),e);}
bool behind(float3 c,float3 e){
 float3 lo=1e30,hi=-1e30;[loop]for(uint i=0;i<8;i++){float4 p=mul(oldClip,float4(c+e*(float3(i&1,i>>1&1,i>>2)*2-1),1));if(p.w<=1e-5)return false;p.xyz/=p.w;lo=min(lo,p.xyz);hi=max(hi,p.xyz);}
 if(lo.z<=0||hi.x<=-1||lo.x>=1||hi.y<=-1||lo.y>=1)return false;
 int2 last=int2(area.xy)-1,a=clamp(int2(floor((float2(lo.x,-hi.y)*.5+.5)*area.xy)),0,last),b=clamp(int2(floor((float2(hi.x,-lo.y)*.5+.5)*area.xy)),0,last);
 int size=max(b.x-a.x,b.y-a.y),level=1;[loop]while((size>>level)>2&&level<(int)area.z)level++;
 int2 extent=(int2(area.xy)+1)/2;int row=0;[loop]for(int k=1;k<level;k++){row+=extent.y;extent=(extent+1)/2;}
 int2 from=a>>level,to=b>>level;float depth=0;[loop]for(int y=from.y;y<=to.y;y++)[loop]for(int x=from.x;x<=to.x;x++)depth=max(depth,pyramid.Load(int3(x,y+row,0)));
 return lo.z>depth;
}
[numthreads(64,1,1)]void Select(uint3 id:SV_DispatchThreadID){
 uint i=id.x;if(i>=range.y)return;uint slot=(range.z+i)*4;
 if(mode.x==2){if(!hidden.Load(slot))return;}else if(mode.x==1)hidden.Store(slot,0);
 Cluster c=clusters[range.x+i];
 if(mode.x!=2){
  if(!(projected(c.parent,c.parentError)>pixels.z)||projected(c.self,c.error)>pixels.z)return;
  float4 x=clip[0],y=clip[1],z=clip[2],w=clip[3];
  if(outside(w+x,c.center,c.extent)||outside(w-x,c.center,c.extent)||outside(w+y,c.center,c.extent)||outside(w-y,c.center,c.extent)||outside(z,c.center,c.extent)||outside(w-z,c.center,c.extent))return;
 }
 uint before;
 if(mode.x!=0&&behind(c.center,c.extent)){if(mode.x==1)hidden.Store(slot,1);else totals.InterlockedAdd(16,1,before);return;}
 uint at;counters.InterlockedAdd(mode.y*4,1,at);
 if(at<mode.w){at=(range.w+at)*20;arguments.Store4(at,uint4(c.count,1,c.first,0));arguments.Store(at+16,0);}
 totals.InterlockedAdd(mode.z*8,1,before);totals.InterlockedAdd(mode.z*8+4,c.count/3,before);if(mode.x==2)totals.InterlockedAdd(20,1,before);
}
)HLSL";
    // Farthest depth per 2x2, all levels stacked in one texture (level 1 = half size, rounded up).
    static constexpr const char* reduce=R"HLSL(
cbuffer Level:register(b0){int4 input,output;};Texture2D<float> depth:register(t0);RWTexture2D<float> pyramid:register(u0);
[numthreads(8,8,1)]void Reduce(uint3 id:SV_DispatchThreadID){int2 at=id.xy;if(any(at>=output.xy))return;float far=0;
 [unroll]for(int i=0;i<4;i++){int2 p=min(at*2+int2(i&1,i>>1),input.xy-1)+input.zw;far=max(far,output.w?depth.Load(int3(p,0)):pyramid[p]);}
 pyramid[at+int2(0,output.z)]=far;}
)HLSL";
    struct Constants {Matrix clip,oldClip;std::array<float,4> pixels,area;std::array<UINT,4> range,mode;};
    struct Pass {const DenseClusters* mesh;UINT cluster,count,hidden,arguments,capacity,counter;Matrix clip,oldClip;std::array<float,4> pixels;bool occlusion;};
    struct View {Texture pyramid;D3D12_CPU_DESCRIPTOR_HANDLE srv{},uav{};UINT width=0,height=0,levels=0;Matrix viewProjection=identity;std::uint64_t ticket=0;};
    Device& gpu;DescriptorPool views;Com<ID3D12RootSignature> cullRoot,reduceRoot;Com<ID3D12PipelineState> cullKernel,reduceKernel;Com<ID3D12CommandSignature> signature;
    Buffer arguments,counters,hidden,totals;std::array<Buffer,FrameCount> readback;std::array<bool,FrameCount> pending{};std::uint64_t ticket=0;
    std::map<std::string,View> history;std::vector<Pass> passes;std::array<float,4> area{};Matrix viewProjection=identity;std::string camera;View* previous=nullptr;UINT statistics=0;
    static constexpr D3D12_RESOURCE_STATES readable=D3D12_RESOURCE_STATE_NON_PIXEL_SHADER_RESOURCE|D3D12_RESOURCE_STATE_PIXEL_SHADER_RESOURCE;
    static float length3(const Matrix& m,int row){return std::sqrt(m[row]*m[row]+m[4+row]*m[4+row]+m[8+row]*m[8+row]);}
    void grow(Buffer& b,std::uint64_t bytes){if(b.size>=bytes)return;const auto size=std::max(bytes,b.size*2);gpu.retire(std::move(b.value));b=gpu.buffer(size,D3D12_RESOURCE_STATE_UNORDERED_ACCESS,D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS);}
    void prepareKernels(){
        if(signature.p)return;views.create(gpu.device.p,D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV,16);
        const auto parameter=[](D3D12_ROOT_PARAMETER_TYPE type,UINT at){D3D12_ROOT_PARAMETER p{};p.ParameterType=type;p.Descriptor={at,0};return p;};const auto table=[](const D3D12_DESCRIPTOR_RANGE* r){D3D12_ROOT_PARAMETER p{};p.ParameterType=D3D12_ROOT_PARAMETER_TYPE_DESCRIPTOR_TABLE;p.DescriptorTable={1,r};return p;};
        const D3D12_DESCRIPTOR_RANGE pyramid{D3D12_DESCRIPTOR_RANGE_TYPE_SRV,1,1,0,0},depth{D3D12_DESCRIPTOR_RANGE_TYPE_SRV,1,0,0,0},output{D3D12_DESCRIPTOR_RANGE_TYPE_UAV,1,0,0,0};
        std::vector<D3D12_ROOT_PARAMETER> cull{parameter(D3D12_ROOT_PARAMETER_TYPE_CBV,0),parameter(D3D12_ROOT_PARAMETER_TYPE_SRV,0),table(&pyramid)};for(UINT i=0;i<4;i++)cull.push_back(parameter(D3D12_ROOT_PARAMETER_TYPE_UAV,i));
        const D3D12_ROOT_PARAMETER down[]={parameter(D3D12_ROOT_PARAMETER_TYPE_CBV,0),table(&depth),table(&output)};
        D3D12_ROOT_SIGNATURE_DESC d{};d.NumParameters=UINT(cull.size());d.pParameters=cull.data();cullRoot=gpu.rootSignature(d);d.NumParameters=3;d.pParameters=down;reduceRoot=gpu.rootSignature(d);
        cullKernel=gpu.computePipeline(cullRoot.p,Device::shader(source,"HBDenseMesh","Select","cs_5_0"));reduceKernel=gpu.computePipeline(reduceRoot.p,Device::shader(reduce,"HBDensePyramid","Reduce","cs_5_0"));
        D3D12_INDIRECT_ARGUMENT_DESC a{};a.Type=D3D12_INDIRECT_ARGUMENT_TYPE_DRAW_INDEXED;D3D12_COMMAND_SIGNATURE_DESC s{};s.ByteStride=20;s.NumArgumentDescs=1;s.pArgumentDescs=&a;
        totals=gpu.buffer(32,D3D12_RESOURCE_STATE_UNORDERED_ACCESS,D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS);
        for(auto& b:readback){D3D12_RESOURCE_DESC r{};r.Dimension=D3D12_RESOURCE_DIMENSION_BUFFER;r.Width=32;r.Height=1;r.DepthOrArraySize=1;r.MipLevels=1;r.SampleDesc.Count=1;r.Layout=D3D12_TEXTURE_LAYOUT_ROW_MAJOR;b.size=32;b.value=gpu.committed(D3D12_HEAP_TYPE_READBACK,r,D3D12_RESOURCE_STATE_COPY_DEST,nullptr,"Direct3D12 dense mesh statistics");b.state=D3D12_RESOURCE_STATE_COPY_DEST;}
        check(gpu.device->CreateCommandSignature(&s,nullptr,__uuidof(ID3D12CommandSignature),reinterpret_cast<void**>(&signature.p)),"Direct3D12 dense mesh draw signature");
    }
    // First use in a frame: read the counts this frame slot wrote last time, then start from zero.
    void startFrame(){
        if(ticket==gpu.ticket())return;ticket=gpu.ticket();const UINT slot=gpu.frameIndex();
        if(pending[slot]){void* data=nullptr;const D3D12_RANGE all{0,sizeof(DenseStats)},none{0,0};check(readback[slot].value->Map(0,&all,&data),"Direct3D12 dense mesh statistics");std::memcpy(&stats,data,sizeof(stats));readback[slot].value->Unmap(0,&none);pending[slot]=false;}
        const std::array<UINT,8> zero{};gpu.update(totals,zero.data(),32);
        for(auto i=history.begin();i!=history.end();)if(i->second.ticket+120<ticket){release(i->second);i=history.erase(i);}else ++i;
    }
    void release(View& v){views.give(v.srv);views.give(v.uav);gpu.retire(std::move(v.pyramid.value));v=View{};}
    void dispatch(bool late){
        auto* list=gpu.list.p;UINT count=0;for(const auto& p:passes)count=std::max(count,p.counter+1);if(!count)return;
        const std::vector<UINT> zero(count);gpu.update(counters,zero.data(),count*4);
        for(auto* b:{&arguments,&counters,&hidden})gpu.transition(*b,D3D12_RESOURCE_STATE_UNORDERED_ACCESS);
        if(previous)gpu.transition(previous->pyramid,readable);
        auto table=gpu.table(1);if(previous)gpu.device->CopyDescriptorsSimple(1,table.cpu,previous->srv,D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV);
        else{D3D12_SHADER_RESOURCE_VIEW_DESC v{};v.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;v.Format=DXGI_FORMAT_R32_FLOAT;v.ViewDimension=D3D12_SRV_DIMENSION_TEXTURE2D;v.Texture2D.MipLevels=1;gpu.device->CreateShaderResourceView(nullptr,&v,table.cpu);}
        list->SetComputeRootSignature(cullRoot.p);list->SetPipelineState(cullKernel.p);list->SetComputeRootDescriptorTable(2,table.gpu);
        {UINT at=3;for(const auto* b:{&arguments,&counters,&hidden,&totals})list->SetComputeRootUnorderedAccessView(at++,b->address());}
        for(const auto& p:passes){if(late&&!p.occlusion)continue;
            const Constants c{p.clip,p.oldClip,p.pixels,{previous?float(previous->width):0,previous?float(previous->height):0,previous?float(previous->levels):0,0},{p.cluster,p.count,p.hidden,p.arguments},{late?2u:p.occlusion?1u:0u,p.counter,statistics,p.capacity}};
            list->SetComputeRootConstantBufferView(0,gpu.constants(&c,sizeof(c)));list->SetComputeRootShaderResourceView(1,p.mesh->clusters.address());gpu.keep(p.mesh->clusters.get());list->Dispatch((p.count+63)/64,1,1);}
        gpu.transition(arguments,D3D12_RESOURCE_STATE_INDIRECT_ARGUMENT);gpu.transition(counters,D3D12_RESOURCE_STATE_INDIRECT_ARGUMENT);
        {D3D12_RESOURCE_BARRIER b{};b.Type=D3D12_RESOURCE_BARRIER_TYPE_UAV;b.UAV.pResource=hidden.get();list->ResourceBarrier(1,&b);}
        gpu.transition(totals,D3D12_RESOURCE_STATE_COPY_SOURCE);list->CopyBufferRegion(readback[gpu.frameIndex()].get(),0,totals.get(),0,32);gpu.transition(totals,D3D12_RESOURCE_STATE_UNORDERED_ACCESS);pending[gpu.frameIndex()]=true;
    }
public:
    static Matrix multiply(const Matrix& a,const Matrix& b){Matrix out{};for(int c=0;c<4;c++)for(int r=0;r<4;r++)for(int k=0;k<4;k++)out[c*4+r]+=a[k*4+r]*b[c*4+k];return out;}
    struct Batch {UINT arguments=0,capacity=0,counter=0;bool visible=false,occlusion=false;};
    std::vector<Batch> batches;DenseStats stats;float threshold=1;bool occlusionEnabled=true,used=false;
    explicit DenseCulling(Device& device):gpu(device){}
    std::uint64_t bytes()const{std::uint64_t n=arguments.size+counters.size+hidden.size;for(const auto& v:history)n+=std::uint64_t(v.second.width/2+1)*v.second.height*4;return n;}
    // Selects clusters for one pass. main: the camera's own view, with occlusion for items that ask for it.
    void select(const std::vector<DenseItem>& items,const Matrix& projection,const std::array<float,4>& viewport,bool main,const std::string& view){
        batches.assign(items.size(),{});passes.clear();if(items.empty())return;prepareKernels();startFrame();used=true;
        previous=nullptr;statistics=main?0:1;UINT totalArguments=0,totalHidden=0;
        if(main){area=viewport;viewProjection=projection;camera=view;auto found=history.find(view);if(occlusionEnabled&&found!=history.end()&&found->second.width==UINT(viewport[2])&&found->second.height==UINT(viewport[3]))previous=&found->second;}
        for(std::size_t n=0;n<items.size();n++){const auto& item=items[n];const auto clip=multiply(projection,item.world);const auto& s=item.mesh->bounds;bool inside=true;
            const auto plane=[&](int row,float sign,bool w){std::array<float,4> p;for(int k=0;k<4;k++)p[k]=(w?clip[k*4+3]:0)+sign*clip[k*4+row];if(p[0]*s[0]+p[1]*s[1]+p[2]*s[2]+p[3]<-s[3]*std::sqrt(p[0]*p[0]+p[1]*p[1]+p[2]*p[2]))inside=false;};
            plane(0,1,true);plane(0,-1,true);plane(1,1,true);plane(1,-1,true);plane(2,1,false);plane(2,-1,true);if(!inside)continue;
            const std::array<float,4> pixels{std::max(length3(clip,0)*viewport[2],length3(clip,1)*viewport[3])/2,length3(clip,3),threshold,0};
            const float nearest=std::max(clip[3]*s[0]+clip[7]*s[1]+clip[11]*s[2]+clip[15]-s[3]*pixels[1],1e-6f),least=threshold*nearest/std::max(pixels[0],1e-30f)*.999f;
            auto& batch=batches[n];batch.arguments=totalArguments;batch.counter=UINT(n);batch.occlusion=main&&item.occlusion;
            for(const auto& r:item.mesh->ranges){if(!r.clusters||r.fallbackFirst<item.first||(item.count&&r.fallbackFirst>=item.first+item.count))continue;
                const auto count=UINT(std::partition_point(r.parentErrors.begin(),r.parentErrors.end(),[&](float e){return e>least;})-r.parentErrors.begin());if(!count)continue;
                passes.push_back({item.mesh,r.first,count,totalHidden,batch.arguments,0,batch.counter,clip,previous?multiply(previous->viewProjection,item.world):clip,pixels,batch.occlusion&&previous});totalHidden+=count;batch.capacity+=count;}
            for(auto& p:passes)if(p.counter==batch.counter)p.capacity=batch.capacity;
            totalArguments+=batch.capacity;batch.visible=batch.capacity>0;}
        if(passes.empty())return;
        grow(arguments,std::uint64_t(totalArguments)*20);grow(counters,items.size()*4);grow(hidden,std::uint64_t(totalHidden)*4);dispatch(false);
    }
    // After the opaque pass: this frame's depth decides about the clusters that last frame's depth hid. Returns whether
    // the occluding batches have to be drawn once more.
    bool selectLate(Texture& depth){
        if(!occlusionEnabled||std::none_of(batches.begin(),batches.end(),[](const Batch& b){return b.occlusion;}))return false;
        const bool again=previous!=nullptr;auto& v=history[camera];const UINT w=UINT(area[2]),h=UINT(area[3]);if(!w||!h)return false;
        if(v.width!=w||v.height!=h){if(v.pyramid.value.p)release(v);v.width=w;v.height=h;UINT x=w,y=h,rows=0;do{x=(x+1)/2;y=(y+1)/2;rows+=y;++v.levels;}while(x>1||y>1);
            D3D12_RESOURCE_DESC d{};d.Dimension=D3D12_RESOURCE_DIMENSION_TEXTURE2D;d.Width=(w+1)/2;d.Height=rows;d.DepthOrArraySize=1;d.MipLevels=1;d.Format=DXGI_FORMAT_R32_FLOAT;d.SampleDesc.Count=1;d.Flags=D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS;
            v.pyramid.value=gpu.committed(D3D12_HEAP_TYPE_DEFAULT,d,D3D12_RESOURCE_STATE_UNORDERED_ACCESS,nullptr,"Direct3D12 dense mesh depth pyramid");v.pyramid.state=D3D12_RESOURCE_STATE_UNORDERED_ACCESS;v.srv=views.take();v.uav=views.take();gpu.device->CreateShaderResourceView(v.pyramid.get(),nullptr,v.srv);gpu.device->CreateUnorderedAccessView(v.pyramid.get(),nullptr,nullptr,v.uav);}
        auto* list=gpu.list.p;gpu.transition(depth,readable);gpu.transition(v.pyramid,D3D12_RESOURCE_STATE_UNORDERED_ACCESS);gpu.keep(v.pyramid.get());
        gpu.reserveTables(2);auto input=gpu.table(1),output=gpu.table(1);D3D12_SHADER_RESOURCE_VIEW_DESC s{};s.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;s.Format=DXGI_FORMAT_R32_FLOAT;s.ViewDimension=D3D12_SRV_DIMENSION_TEXTURE2D;s.Texture2D.MipLevels=1;gpu.device->CreateShaderResourceView(depth.get(),&s,input.cpu);gpu.device->CopyDescriptorsSimple(1,output.cpu,v.uav,D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV);
        list->SetComputeRootSignature(reduceRoot.p);list->SetPipelineState(reduceKernel.p);list->SetComputeRootDescriptorTable(1,input.gpu);list->SetComputeRootDescriptorTable(2,output.gpu);
        int x=int(w),y=int(h),row=0,before=0;for(UINT level=0;level<v.levels;level++){const int nx=(x+1)/2,ny=(y+1)/2;const std::array<int,8> c{x,y,level?0:int(area[0]),level?before:int(area[1]),nx,ny,row,level?0:1};list->SetComputeRootConstantBufferView(0,gpu.constants(c.data(),sizeof(c)));list->Dispatch(UINT(nx+7)/8,UINT(ny+7)/8,1);
            D3D12_RESOURCE_BARRIER b{};b.Type=D3D12_RESOURCE_BARRIER_TYPE_UAV;b.UAV.pResource=v.pyramid.get();list->ResourceBarrier(1,&b);before=row;row+=ny;x=nx;y=ny;}
        gpu.transition(depth,D3D12_RESOURCE_STATE_DEPTH_WRITE);v.viewProjection=viewProjection;v.ticket=ticket;
        if(!again)return false;previous=&v;for(auto& p:passes)p.oldClip=p.clip;dispatch(true);return true;
    }
    void draw(const Batch& batch){gpu.list->ExecuteIndirect(signature.p,batch.capacity,arguments.get(),std::uint64_t(batch.arguments)*20,counters.get(),std::uint64_t(batch.counter)*4);}
};
}
#endif
