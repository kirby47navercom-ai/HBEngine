#pragma once
// Volumetric fog (froxels): one compute pass fills a view-aligned 3D grid with the light scattered towards the eye and
// the extinction of the height fog and of local fog volumes, blended with the previous frame; a second pass adds it up
// front to back. The scene pixel shader reads the result once (hbVolumetricFog in SceneRender.hpp).
// Direct3D12 only: on Direct3D11 fogRange.z stays 0 and the scene keeps the analytic height fog.
// Included by SceneRenderD3D12.hpp after ReflectedLayout.
#if defined(_WIN32) && !defined(HB_COMPUTE_UNAVAILABLE)
namespace hb::gpu::d3d12 {
struct VolumetricFogVolume {
    // rows: world position -> [-1,1] volume space. color.w: extinction per metre. options: shape (0 box, 1 sphere),
    // soft edge (part of the half size), density falloff over the volume height, share of scene light it scatters.
    std::array<std::array<float,4>,3> rows{};std::array<float,4> color{},options{};
};
struct VolumetricFogSettings {
    std::uint32_t cell=12,slices=64;float distance=100,anisotropy=.3f,scattering=1;
    bool global=false;std::vector<VolumetricFogVolume> volumes;
};
class VolumetricFog {
    static constexpr D3D12_RESOURCE_STATES readable=D3D12_RESOURCE_STATES(D3D12_RESOURCE_STATE_PIXEL_SHADER_RESOURCE|D3D12_RESOURCE_STATE_NON_PIXEL_SHADER_RESOURCE);
public:
    static constexpr std::size_t maxVolumes=32,maxLights=64;
    struct Report {bool active=false;std::string reason="off";std::array<UINT,3> grid{};UINT lights=0,volumes=0;std::uint64_t dispatches=0;};
    Report report;
private:
    struct Constants {
        std::array<float,4> origin[3],ray[3];
        Matrix previousVP;std::array<float,4> previousEye,previousBack,eye;std::array<UINT,4> grid;
        std::array<float,4> media,color,tint,scatter,jitter;std::array<UINT,4> counts,lightIndex[16];
        VolumetricFogVolume volumes[maxVolumes];
    };
    struct State {std::array<d3d12::Texture,2> scattered;d3d12::Texture result;std::array<UINT,3> grid{};UINT index=0;bool valid=false;Matrix vp{};std::array<float,4> eye{},back{};std::uint64_t used=0;};
    std::map<std::string,State> states;ReflectedLayout layout;Com<ID3D12PipelineState> scatter,integrate;std::uint64_t serial=0;std::string failure;
    static constexpr const char* source=R"HLSL(
struct Volume{float4 rows[3],color,options;};
cbuffer Fog:register(b0){float4 origin[3],ray[3];float4x4 previousVP;float4 previousEye,previousBack,eye;uint4 grid;float4 media,color,tint,scatter,jitter;uint4 counts,lightIndex[16];Volume volumes[32];};
Texture3D<float4> previousFog:register(t0);RWTexture3D<float4> target:register(u0);SamplerState fogSampler:register(s0);
float3 cellRay(float2 at){return ray[0].xyz+at.x*ray[1].xyz+at.y*ray[2].xyz;}
float3 cellAt(float3 p){float2 at=float2(p.x*2-1,1-p.y*2);return origin[0].xyz+at.x*origin[1].xyz+at.y*origin[2].xyz+cellRay(at)*(scatter.z*p.z*p.z);}
float phase(float c){float g=scatter.y;return (1-g*g)/(12.5663706*pow(max(1+g*g-2*g*c,1e-4),1.5));}
[numthreads(4,4,4)]void Scatter(uint3 id:SV_DispatchThreadID){
 if(any(id>=grid.xyz))return;
 float3 p=(id+jitter.xyz)/grid.xyz,at=cellAt(p);float z0=id.z/(float)grid.z,z1=(id.z+1)/(float)grid.z,stepLength=length(cellRay(float2(p.x*2-1,1-p.y*2)))*scatter.z*(z1*z1-z0*z0);
 float3 toEye=eye.xyz-at;float away=length(toEye);float3 view=toEye/max(away,1e-5),light=0,own=0;float extinction=0;
 if(media.x>0&&away>eye.w){
  // The analytic optical depth up to here ends the fog where the height fog reaches its maximum opacity.
  float start=eye.y+(at.y-eye.y)*eye.w/max(away,1e-4),span=media.y*(at.y-start),integral=abs(span)<.001?1:(1-exp(-clamp(span,-40,40)))/span,deep=media.x*exp(clamp(-media.y*(start-media.z),-40,40))*(away-eye.w)*integral,here=media.x*exp(clamp(-media.y*(at.y-media.z),-40,40));
  here*=saturate((media.w-deep)/max(here*stepLength,1e-6)+.5);extinction+=here;own+=here*color.rgb;light+=here*tint.rgb*scatter.x;
 }
 for(uint v=0;v<counts.y;v++){
  float3 q=float3(dot(volumes[v].rows[0],float4(at,1)),dot(volumes[v].rows[1],float4(at,1)),dot(volumes[v].rows[2],float4(at,1)));
  float edge=1-(volumes[v].options.x>.5?length(q):max(abs(q.x),max(abs(q.y),abs(q.z))));if(edge<=0)continue;
  float here=volumes[v].color.w*smoothstep(0,1,saturate(edge/max(volumes[v].options.y,1e-3)))*exp(-volumes[v].options.z*(q.y+1));float3 c=volumes[v].color.rgb;
  extinction+=here;own+=here*c;light+=here*volumes[v].options.w*c/max(max(c.r,max(c.g,c.b)),1e-4);
 }
 float3 arriving=0;
 [branch]if(any(light>0))for(uint n=0;n<counts.x;n++){
  Light l=lights[lightIndex[n/4][n%4]];float3 delta=l.position.xyz-at,toLight=safeNormal(l.position.w<.5?l.direction.xyz:delta);float attenuation=1;
  if(l.position.w>.5){float range=max(length(delta),stepLength*.5);attenuation=1/max(pow(range,l.cone.z),.01);if(l.direction.w>0)attenuation*=pow(saturate(1-pow(range/l.direction.w,4)),2);if(l.position.w>1.5){float angle=dot(-toLight,safeNormal(l.direction.xyz));attenuation*=l.cone.y>l.cone.x?smoothstep(l.cone.x,l.cone.y,angle):step(l.cone.x,angle);}}
  [branch]if(attenuation>0)arriving+=l.color.rgb*l.color.a*attenuation*shadowFactor(l,at,0)*phase(dot(-toLight,view));
 }
 float4 result=float4(own+light*arriving,extinction);
 float3 middle=cellAt((id+.5)/grid.xyz);float4 clip=mul(previousVP,float4(middle,1));float depth=dot(previousEye.xyz-middle,previousBack.xyz);
 if(scatter.w>0&&clip.w>0&&depth>0){float3 old=float3(clip.xy/clip.w*float2(.5,-.5)+.5,sqrt(depth/previousBack.w));if(all(old>=0)&&all(old<=1))result=lerp(result,previousFog.SampleLevel(fogSampler,old,0),scatter.w);}
 target[id]=result;
}
[numthreads(8,8,1)]void Integrate(uint3 id:SV_DispatchThreadID){
 if(any(id.xy>=grid.xy))return;float2 p=(id.xy+.5)/grid.xy;float across=length(cellRay(float2(p.x*2-1,1-p.y*2)))*scatter.z;float3 sum=0;float through=1;
 for(uint k=0;k<grid.z;k++){float4 cell=previousFog.Load(int4(id.xy,k,0));float z0=k/(float)grid.z,z1=(k+1)/(float)grid.z,size=across*(z1*z1-z0*z0),kept=exp(-cell.a*size);
  sum+=through*cell.rgb*(cell.a>1e-6?(1-kept)/cell.a:size);through*=kept;target[uint3(id.xy,k)]=float4(sum,through);}
}
)HLSL";
    // The scene's own light and shadow lookup, with one shadow tap (the frame blend does the softening).
    static std::string build(const std::string& scene){
        const auto part=[&](const char* from,const char* to){const auto a=scene.find(from),b=a==std::string::npos?a:scene.find(to,a);if(b==std::string::npos)throw std::runtime_error(std::string("Volumetric fog shader source: ")+from);return scene.substr(a,b-a);};
        std::string shadow=part("float shadowFactor(","float3 srgb(");const std::string taps="int radius=(int)ceil(s.parameters.z);";const auto at=shadow.find(taps);if(at==std::string::npos)throw std::runtime_error("Volumetric fog shader source: shadow taps");shadow.replace(at,taps.size(),"int radius=0;");
        return part("struct Light{","Texture2D baseMap")+part("Texture2DArray<float> shadowMap","struct Instance{")+part("float3 safeNormal(","float3 hbBuiltinNormalUnit")+shadow+source;
    }
    void prepare(Device& gpu,const std::string& scene){
        if(scatter.p)return;const auto code=build(scene);const auto a=Device::shader(code,"HBVolumetricFog","Scatter","cs_5_0"),b=Device::shader(code,"HBVolumetricFog","Integrate","cs_5_0");
        layout={};layout.reflect(a);layout.reflect(b);layout.build(gpu,{ReflectedLayout::linearClamp()});integrate=gpu.computePipeline(layout.root.p,b);scatter=gpu.computePipeline(layout.root.p,a);
    }
    static d3d12::Texture volume(Device& gpu,const std::array<UINT,3>& grid){
        D3D12_RESOURCE_DESC d{};d.Dimension=D3D12_RESOURCE_DIMENSION_TEXTURE3D;d.Width=grid[0];d.Height=grid[1];d.DepthOrArraySize=UINT16(grid[2]);d.MipLevels=1;d.Format=DXGI_FORMAT_R16G16B16A16_FLOAT;d.SampleDesc.Count=1;d.Flags=D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS;
        d3d12::Texture t;t.value=gpu.committed(D3D12_HEAP_TYPE_DEFAULT,d,readable,nullptr,"Direct3D12 volumetric fog");t.state=readable;t.width=grid[0];t.height=grid[1];t.format=d.Format;return t;
    }
    static void release(Device& gpu,State& s){for(auto* t:{&s.scattered[0],&s.scattered[1],&s.result}){gpu.retire(std::move(t->value));t->width=t->height=0;}s.valid=false;}
    // Point at view depth d of a clip-space position, relative to the eye: affine in d and, for one d, in x and y.
    static bool solve(const Matrix& m,const std::array<float,4>& eye,const std::array<float,4>& back,double x,double y,double d,std::array<double,3>& out){
        double a[3][4]{};const double at[2]={x,y};
        for(int r=0;r<2;r++){for(int c=0;c<3;c++)a[r][c]=double(m[c*4+r])-at[r]*m[c*4+3];a[r][3]=-(double(m[12+r])-at[r]*m[15]);for(int c=0;c<3;c++)a[r][3]-=a[r][c]*eye[c];}
        for(int c=0;c<3;c++)a[2][c]=back[c];a[2][3]=-d;
        const auto det=[&](int q){double b[3][3];for(int r=0;r<3;r++)for(int c=0;c<3;c++)b[r][c]=c==q?a[r][3]:a[r][c];return b[0][0]*(b[1][1]*b[2][2]-b[1][2]*b[2][1])-b[0][1]*(b[1][0]*b[2][2]-b[1][2]*b[2][0])+b[0][2]*(b[1][0]*b[2][1]-b[1][1]*b[2][0]);};
        const double whole=det(3);if(!std::isfinite(whole)||std::abs(whole)<1e-20)return false;for(int c=0;c<3;c++)out[c]=det(c)/whole;return true;
    }
public:
    void clear(Device& gpu){for(auto& s:states)release(gpu,s.second);states.clear();report.active=false;report.reason="off";report.grid={};report.lights=report.volumes=0;}
    // Fills the volume of one camera and returns it, or nullptr with report.reason. frame.viewDirection points to the viewer.
    ID3D12Resource* render(Device& gpu,const std::string& scene,const std::string& camera,const SceneFrame& frame,const VolumetricFogSettings& settings,const std::array<float,4>& area,const std::vector<SceneLight>& lights,const Upload& lightData,D3D12_CPU_DESCRIPTOR_HANDLE shadowView,D3D12_CPU_DESCRIPTOR_HANDLE shadowDataView,Matrix* background=nullptr){
        report.active=false;report.lights=report.volumes=0;const auto stop=[&](const char* reason){report.reason=reason;return static_cast<ID3D12Resource*>(nullptr);};
        if(!failure.empty())return stop(failure.c_str());
        if(settings.volumes.size()>maxVolumes||settings.cell<4||settings.cell>64||settings.slices<8||settings.slices>128||!(settings.distance>=1&&settings.distance<=10000)||!(std::abs(settings.anisotropy)<=.95f)||!(settings.scattering>=0&&settings.scattering<=1000))throw std::runtime_error("Volumetric fog settings invalid");
        if(area[2]<8||area[3]<8)return stop("viewport too small");
        try{prepare(gpu,scene);}catch(const std::exception& e){failure=e.what();return stop(failure.c_str());}
        Constants c{};const auto& eye=frame.eye;auto back=frame.viewDirection;back[3]=0;
        std::array<double,3> p[3][2];const double corner[3][2]={{0,0},{1,0},{0,1}};for(int i=0;i<3;i++)for(int d=0;d<2;d++)if(!solve(frame.viewProjection,eye,back,corner[i][0],corner[i][1],d,p[i][d]))return stop("camera projection unusable");
        for(int a=0;a<3;a++){c.origin[0][a]=float(p[0][0][a]+eye[a]);c.ray[0][a]=float(p[0][1][a]-p[0][0][a]);for(int i=1;i<3;i++){c.origin[i][a]=float(p[i][0][a]-p[0][0][a]);c.ray[i][a]=float((p[i][1][a]-p[i][0][a])-(p[0][1][a]-p[0][0][a]));}}
        // Plane that covers the view at the fog distance: x and y in clip units.
        if(background){auto& b=*background;b=identity;for(int a=0;a<3;a++){for(int i=0;i<2;i++)b[i*4+a]=c.origin[i+1][a]+c.ray[i+1][a]*settings.distance;b[12+a]=c.origin[0][a]+c.ray[0][a]*settings.distance;b[8+a]=back[a];}}
        const std::array<UINT,3> grid{std::max(1u,UINT(std::ceil(area[2]/settings.cell))),std::max(1u,UINT(std::ceil(area[3]/settings.cell))),settings.slices};
        ++serial;for(auto i=states.begin();i!=states.end();)if(serial-i->second.used>64){release(gpu,i->second);i=states.erase(i);}else ++i;
        auto& s=states[camera];s.used=serial;if(s.grid!=grid||!s.result.value.p){release(gpu,s);for(auto& t:s.scattered)t=volume(gpu,grid);s.result=volume(gpu,grid);s.grid=grid;}
        const auto halton=[](std::uint64_t i,UINT base){float f=1,r=0;for(;i;i/=base){f/=base;r+=f*float(i%base);}return r;};const auto step=serial%16+1;
        c.previousVP=s.vp;c.previousEye=s.eye;c.previousBack=s.back;c.eye={eye[0],eye[1],eye[2],std::max(0.f,frame.fogRange[0])};c.grid={grid[0],grid[1],grid[2],0};
        const float opaque=std::min(.99999f,std::max(0.f,frame.heightFog[3]));c.media={settings.global?frame.fog[3]:0,frame.heightFog[1],frame.heightFog[2],-std::log(1-opaque)};c.color=frame.fog;
        const float brightest=std::max(frame.fog[0],std::max(frame.fog[1],frame.fog[2]));for(int i=0;i<3;i++)c.tint[i]=brightest>1e-4f?frame.fog[i]/brightest:1;
        c.scatter={settings.scattering,settings.anisotropy,settings.distance,s.valid?.94f:0};c.jitter=s.valid?std::array<float,4>{halton(step,2),halton(step,3),halton(step,5),0}:std::array<float,4>{.5f,.5f,.5f,0};
        // Nearest lights that can reach the fogged range; suns first.
        std::vector<std::pair<float,UINT>> reachable;for(UINT i=0;i<lights.size();i++){const auto& l=lights[i];if(l.position[3]>2.5f||l.color[3]<=0)continue;float gap=-1;if(l.position[3]>.5f){float d=0;for(int a=0;a<3;a++)d+=(l.position[a]-eye[a])*(l.position[a]-eye[a]);d=std::sqrt(d);if(l.direction[3]>0&&d-l.direction[3]>settings.distance*2)continue;gap=std::max(0.f,d-l.direction[3]);}reachable.push_back({gap,i});}
        if(reachable.size()>maxLights){std::nth_element(reachable.begin(),reachable.begin()+maxLights,reachable.end());reachable.resize(maxLights);std::sort(reachable.begin(),reachable.end());}
        for(UINT i=0;i<reachable.size();i++)c.lightIndex[i/4][i%4]=reachable[i].second;c.counts={UINT(reachable.size()),UINT(settings.volumes.size()),0,0};std::copy(settings.volumes.begin(),settings.volumes.end(),c.volumes);
        const auto address=gpu.constants(&c,sizeof(c));auto& now=s.scattered[s.index];auto& old=s.scattered[1-s.index];
        const auto run=[&](ID3D12PipelineState* kernel,d3d12::Texture& input,d3d12::Texture& output,UINT x,UINT y,UINT z){
            gpu.transition(input,readable);gpu.transition(output,D3D12_RESOURCE_STATE_UNORDERED_ACCESS);gpu.reserveTables(UINT(layout.srvs.size()+layout.uavs.size()));auto t=layout.srvTable(gpu),u=layout.uavTable(gpu);
            gpu.device->CreateShaderResourceView(input.get(),nullptr,t.cpuAt(0));gpu.device->CreateUnorderedAccessView(output.get(),nullptr,nullptr,u.cpuAt(0));
            if(lightData.resource){D3D12_SHADER_RESOURCE_VIEW_DESC v{};v.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;v.ViewDimension=D3D12_SRV_DIMENSION_BUFFER;v.Buffer.FirstElement=lightData.offset/sizeof(SceneLight);v.Buffer.NumElements=UINT(lights.size());v.Buffer.StructureByteStride=sizeof(SceneLight);gpu.device->CreateShaderResourceView(lightData.resource,&v,t.cpuAt(6));}
            if(shadowView.ptr)gpu.device->CopyDescriptorsSimple(1,t.cpuAt(24),shadowView,D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV);if(shadowDataView.ptr)gpu.device->CopyDescriptorsSimple(1,t.cpuAt(25),shadowDataView,D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV);
            layout.apply(gpu,true,{{0,address}},&t,&u);gpu.list->SetPipelineState(kernel);gpu.list->Dispatch(x,y,z);gpu.transition(output,readable);
        };
        run(scatter.p,old,now,(grid[0]+3)/4,(grid[1]+3)/4,(grid[2]+3)/4);run(integrate.p,now,s.result,(grid[0]+7)/8,(grid[1]+7)/8,1);
        s.index=1-s.index;s.valid=true;s.vp=frame.viewProjection;s.eye=eye;s.back={back[0],back[1],back[2],settings.distance};
        report.active=true;report.reason="";report.grid=grid;report.lights=c.counts[0];report.volumes=c.counts[1];report.dispatches+=2;return s.result.get();
    }
};
}
#endif
