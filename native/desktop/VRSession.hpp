#ifndef HBENGINE_VR_SESSION_HPP
#define HBENGINE_VR_SESSION_HPP
// VR headset output of the game player. The runtime (SteamVR, Meta, Windows Mixed Reality …) is found the standard way: the
// XR_RUNTIME_JSON variable, else the ActiveRuntime registry value, names a manifest whose library is loaded directly.
// One frame: wait() at the tick (poses for the time this frame will be seen) -> the game draws both eyes as two camera views
// -> eye() after each view, compose() at the end -> submitted() hands the pictures to the runtime with exactly those poses.
#include "OpenXR.hpp"
#include <HBEngine/SceneRenderD3D12.hpp>
#include <nlohmann/json.hpp>
#include <filesystem>
#include <fstream>
#include <map>
#include <string>
#include <vector>
namespace hb::xr {
using Json=nlohmann::json;
inline Json json(const Pose& p){return {{"p",{p.p.x,p.p.y,p.p.z}},{"q",{p.q.x,p.q.y,p.q.z,p.q.w}}};}
class VRSession : public gpu::d3d12::StereoTarget {
    using Device=gpu::d3d12::Device;using Texture=gpu::d3d12::Texture;
    struct Chain {Swapchain handle=nullptr;std::vector<Texture> images;std::int64_t format=0;UINT index=0;bool acquired=false;};
    struct Hand {Path path=0;Space grip=nullptr,aim=nullptr;};
    Device* device=nullptr;HMODULE library=nullptr;GetProc getProc=nullptr;Functions xr;Instance instance=nullptr;Id system=0;Session session=nullptr;Space space=nullptr,head=nullptr;State state=State::Unknown;
    bool running_=false,waited=false,begun=false,depthLayer=false;std::string runtime,headset,reason,profile;Chain color,depth;UINT width=0,height=0;
    std::array<Hand,2> hands;ActionSet actions=nullptr;std::map<std::string,Action> action;
    FrameState frame{};std::array<View,2> views;bool viewsValid=false;UINT eyes=0;bool composed=false;std::uint64_t submitted_=0,skipped_=0;
    gpu::d3d12::Com<ID3D12RootSignature> root;std::map<std::pair<int,DXGI_FORMAT>,gpu::d3d12::Com<ID3D12PipelineState>> pipelines;gpu::d3d12::Com<ID3D12DescriptorHeap> targets;
    static void fail(const std::string& message){throw std::runtime_error(message);}
    void check(Result result,const char* what){if(result<0){if(result==ErrorSessionLost||result==ErrorInstanceLost)state=State::LossPending;fail(std::string("VR 런타임 오류 (")+what+", "+std::to_string(result)+")");}}
    static std::wstring wide(const std::string& s){std::wstring out(MultiByteToWideChar(CP_UTF8,0,s.data(),int(s.size()),nullptr,0),L'\0');MultiByteToWideChar(CP_UTF8,0,s.data(),int(s.size()),out.data(),int(out.size()));return out;}
    static std::wstring manifest(){
        std::wstring path(32768,L'\0');const DWORD n=GetEnvironmentVariableW(L"XR_RUNTIME_JSON",path.data(),DWORD(path.size()));if(n&&n<path.size()){path.resize(n);return path;}
        wchar_t value[2048]{};DWORD size=sizeof(value);
        for(const auto root:{HKEY_CURRENT_USER,HKEY_LOCAL_MACHINE})if(size=sizeof(value);RegGetValueW(root,L"SOFTWARE\\Khronos\\OpenXR\\1",L"ActiveRuntime",RRF_RT_REG_SZ,nullptr,value,&size)==ERROR_SUCCESS&&value[0])return value;
        fail("이 컴퓨터에 VR 런타임(OpenXR)이 없어요. SteamVR이나 헤드셋 프로그램을 설치하고 기본 OpenXR 런타임으로 정하세요.");return {};
    }
    template<class F> void load(const char* name,F& target){VoidFunction f=nullptr;if(getProc(instance,name,&f)<0||!f)fail(std::string("VR 런타임에 필요한 기능이 없어요: ")+name);static_assert(sizeof(f)==sizeof(target));std::memcpy(&target,&f,sizeof(f));}
    void open(){
        const std::filesystem::path file=manifest();std::ifstream in(file);if(!in)fail("VR 런타임 정보 파일을 열 수 없어요: "+file.u8string());
        Json data;try{in>>data;}catch(const std::exception&){fail("VR 런타임 정보 파일이 잘못됐어요: "+file.u8string());}
        const auto name=data.value("runtime",Json::object()).value("library_path",std::string());if(name.empty())fail("VR 런타임 정보 파일에 library_path가 없어요: "+file.u8string());
        std::filesystem::path path=wide(name);
        // A path with a folder is relative to the manifest; a bare file name uses the system search order (loader specification).
        if(path.is_relative()&&path.has_parent_path())path=std::filesystem::absolute(file).parent_path()/path;
        library=LoadLibraryExW(path.c_str(),nullptr,path.is_absolute()?LOAD_WITH_ALTERED_SEARCH_PATH:0);if(!library)fail("VR 런타임을 불러올 수 없어요: "+path.u8string());
        const auto raw=GetProcAddress(library,"xrNegotiateLoaderRuntimeInterface");Negotiate negotiate=nullptr;std::memcpy(&negotiate,&raw,sizeof(raw));NegotiateLoaderInfo info;info.minApi=version(1,0,0);info.maxApi=version(1,0,0xffffffff);NegotiateRuntimeRequest request;
        if(!negotiate||negotiate(&info,&request)<0||!request.getProc)fail("VR 런타임이 OpenXR 1.0 연결에 응답하지 않아요: "+path.u8string());
        getProc=request.getProc;
#define HB_XR_LOAD(name,parameters) load("xr" #name,xr.name);
        HB_XR_GLOBAL_FUNCTIONS(HB_XR_LOAD)
        std::uint32_t count=0;check(xr.EnumerateInstanceExtensionProperties(nullptr,0,&count,nullptr),"확장 목록");std::vector<ExtensionProperties> list(count,make<ExtensionProperties>(Type::ExtensionProperties));check(xr.EnumerateInstanceExtensionProperties(nullptr,count,&count,list.data()),"확장 목록");
        const auto has=[&](const char* wanted){for(const auto& e:list)if(!std::strcmp(e.name,wanted))return true;return false;};
        if(!has("XR_KHR_D3D12_enable"))fail("이 VR 런타임은 Direct3D 12를 지원하지 않아요.");
        std::vector<const char*> names{"XR_KHR_D3D12_enable"};depthLayer=has("XR_KHR_composition_layer_depth");if(depthLayer)names.push_back("XR_KHR_composition_layer_depth");
        auto create=make<InstanceCreateInfo>(Type::InstanceCreateInfo);strcpy_s(create.application.name,"HBEngine Game");strcpy_s(create.application.engine,"HBEngine");create.application.api=version(1,0,34);create.extensionCount=std::uint32_t(names.size());create.extensions=names.data();
        check(xr.CreateInstance(&create,&instance),"시작");
        HB_XR_FUNCTIONS(HB_XR_LOAD)
#undef HB_XR_LOAD
        auto about=make<InstanceProperties>(Type::InstanceProperties);if(xr.GetInstanceProperties(instance,&about)>=0)runtime=about.name;
        auto get=make<SystemGetInfo>(Type::SystemGetInfo);const auto found=xr.GetSystem(instance,&get,&system);if(found==ErrorFormFactorUnavailable)fail("VR 헤드셋이 연결돼 있지 않아요. 헤드셋을 켜고 연결한 뒤 다시 시작하세요.");check(found,"헤드셋 찾기");
        auto about2=make<SystemProperties>(Type::SystemProperties);if(xr.GetSystemProperties(instance,system,&about2)>=0)headset=about2.name;
    }
    Path path(const std::string& text){Path out=0;check(xr.StringToPath(instance,text.c_str(),&out),text.c_str());return out;}
    void createActions(){
        auto set=make<ActionSetCreateInfo>(Type::ActionSetCreateInfo);strcpy_s(set.name,"game");strcpy_s(set.label,"Game");check(xr.CreateActionSet(instance,&set,&actions),"입력 묶음");
        hands[0].path=path("/user/hand/left");hands[1].path=path("/user/hand/right");const Path both[2]={hands[0].path,hands[1].path};
        const auto add=[&](const char* name,const char* label,ActionType kind){auto info=make<ActionCreateInfo>(Type::ActionCreateInfo);strcpy_s(info.name,name);strcpy_s(info.label,label);info.kind=kind;info.handCount=2;info.hands=both;check(xr.CreateAction(actions,&info,&action[name]),name);};
        add("grip_pose","Hand",ActionType::Pose);add("aim_pose","Pointer",ActionType::Pose);add("trigger","Trigger",ActionType::Float);add("squeeze","Grip",ActionType::Float);add("stick","Stick",ActionType::Vector2f);
        for(const auto& b:{std::pair{"stick_click","Stick Click"},std::pair{"primary","Primary Button"},std::pair{"secondary","Secondary Button"},std::pair{"menu","Menu"}})add(b.first,b.second,ActionType::Boolean);
        add("haptic","Vibration",ActionType::Vibration);
        struct Row {const char* action;const char* left;const char* right;};
        const auto suggest=[&](const char* profile,std::vector<Row> rows){
            for(const auto& pose:{Row{"grip_pose","input/grip/pose","input/grip/pose"},Row{"aim_pose","input/aim/pose","input/aim/pose"},Row{"haptic","output/haptic","output/haptic"}})rows.push_back(pose);
            std::vector<Binding> list;for(const auto& row:rows){if(row.left)list.push_back({action[row.action],path(std::string("/user/hand/left/")+row.left)});if(row.right)list.push_back({action[row.action],path(std::string("/user/hand/right/")+row.right)});}
            auto info=make<SuggestedBinding>(Type::SuggestedBinding);info.profile=path(std::string("/interaction_profiles/")+profile);info.count=std::uint32_t(list.size());info.bindings=list.data();
            check(xr.SuggestInteractionProfileBindings(instance,&info),profile);
        };
        suggest("khr/simple_controller",{{"trigger","input/select/click","input/select/click"},{"menu","input/menu/click","input/menu/click"}});
        suggest("oculus/touch_controller",{{"trigger","input/trigger/value","input/trigger/value"},{"squeeze","input/squeeze/value","input/squeeze/value"},{"stick","input/thumbstick","input/thumbstick"},{"stick_click","input/thumbstick/click","input/thumbstick/click"},{"primary","input/x/click","input/a/click"},{"secondary","input/y/click","input/b/click"},{"menu","input/menu/click",nullptr}});
        suggest("valve/index_controller",{{"trigger","input/trigger/value","input/trigger/value"},{"squeeze","input/squeeze/value","input/squeeze/value"},{"stick","input/thumbstick","input/thumbstick"},{"stick_click","input/thumbstick/click","input/thumbstick/click"},{"primary","input/a/click","input/a/click"},{"secondary","input/b/click","input/b/click"}});
        suggest("microsoft/motion_controller",{{"trigger","input/trigger/value","input/trigger/value"},{"squeeze","input/squeeze/click","input/squeeze/click"},{"stick","input/thumbstick","input/thumbstick"},{"stick_click","input/thumbstick/click","input/thumbstick/click"},{"menu","input/menu/click","input/menu/click"}});
        suggest("htc/vive_controller",{{"trigger","input/trigger/value","input/trigger/value"},{"squeeze","input/squeeze/click","input/squeeze/click"},{"stick","input/trackpad","input/trackpad"},{"stick_click","input/trackpad/click","input/trackpad/click"},{"menu","input/menu/click","input/menu/click"}});
        for(auto& hand:hands)for(const bool aim:{false,true}){auto info=make<ActionSpaceCreateInfo>(Type::ActionSpaceCreateInfo);info.action=action[aim?"aim_pose":"grip_pose"];info.hand=hand.path;check(xr.CreateActionSpace(session,&info,aim?&hand.aim:&hand.grip),"손 위치");}
        auto attach=make<ActionSetsAttachInfo>(Type::ActionSetsAttachInfo);attach.count=1;attach.sets=&actions;check(xr.AttachSessionActionSets(session,&attach),"입력 연결");
    }
    Space reference(Reference kind){auto info=make<ReferenceSpaceCreateInfo>(Type::ReferenceSpaceCreateInfo);info.reference=kind;Space out=nullptr;check(xr.CreateReferenceSpace(session,&info,&out),"기준 공간");return out;}
    void createChain(Device& gpu,Chain& chain,Flags usage,const std::vector<std::int64_t>& wanted,UINT w,UINT h,UINT layers,bool optional){
        std::uint32_t count=0;check(xr.EnumerateSwapchainFormats(session,0,&count,nullptr),"화면 형식");std::vector<std::int64_t> formats(count);check(xr.EnumerateSwapchainFormats(session,count,&count,formats.data()),"화면 형식");
        for(const auto format:wanted)if(std::find(formats.begin(),formats.end(),format)!=formats.end()){chain.format=format;break;}
        if(!chain.format){if(optional)return;fail("VR 런타임이 엔진의 화면 형식을 받지 않아요.");}
        auto info=make<SwapchainCreateInfo>(Type::SwapchainCreateInfo);info.usage=usage;info.format=chain.format;info.width=w;info.height=h;info.layers=layers;
        const auto made=xr.CreateSwapchain(session,&info,&chain.handle);if(made<0&&optional){chain={};return;}check(made,"화면 버퍼");
        check(xr.EnumerateSwapchainImages(chain.handle,0,&count,nullptr),"화면 버퍼");std::vector<SwapchainImage> images(count,make<SwapchainImage>(Type::SwapchainImageD3D12));check(xr.EnumerateSwapchainImages(chain.handle,count,&count,images.data()),"화면 버퍼");
        const auto stride=gpu.device->GetDescriptorHandleIncrementSize(D3D12_DESCRIPTOR_HEAP_TYPE_RTV);
        if(!optional){D3D12_DESCRIPTOR_HEAP_DESC heap{};heap.Type=D3D12_DESCRIPTOR_HEAP_TYPE_RTV;heap.NumDescriptors=count;gpu::detail::check(gpu.device->CreateDescriptorHeap(&heap,__uuidof(ID3D12DescriptorHeap),reinterpret_cast<void**>(&targets.p)),"VR render targets");}
        for(UINT i=0;i<count;i++){
            Texture t;t.width=w;t.height=h;t.format=DXGI_FORMAT(chain.format);images[i].texture->AddRef();t.value.p=images[i].texture;t.state=optional?D3D12_RESOURCE_STATE_DEPTH_WRITE:D3D12_RESOURCE_STATE_RENDER_TARGET;
            // The runtime may hand out typeless textures, so the view names the format.
            if(!optional){t.rtv=targets->GetCPUDescriptorHandleForHeapStart();t.rtv.ptr+=SIZE_T(i)*stride;D3D12_RENDER_TARGET_VIEW_DESC v{};v.Format=t.format;v.ViewDimension=D3D12_RTV_DIMENSION_TEXTURE2D;gpu.device->CreateRenderTargetView(t.get(),&v,t.rtv);}
            chain.images.push_back(std::move(t));
        }
    }
    void acquire(Chain& chain){if(!chain.handle||chain.acquired)return;check(xr.AcquireSwapchainImage(chain.handle,nullptr,&chain.index),"화면 받기");chain.acquired=true;const auto wait=make<ImageWaitInfo>(Type::ImageWaitInfo);check(xr.WaitSwapchainImage(chain.handle,&wait),"화면 기다리기");}
    void release(Chain& chain){if(!chain.acquired)return;chain.acquired=false;check(xr.ReleaseSwapchainImage(chain.handle,nullptr),"화면 돌려주기");}
    void begin(){if(begun||!waited)return;check(xr.BeginFrame(session,nullptr),"프레임 시작");begun=true;}
    // Ends the waited frame: with both eyes, or without a picture when the game did not draw it.
    void end(bool picture){
        if(!waited)return;begin();waited=begun=false;
        std::array<LayerProjectionView,2> list;std::array<LayerDepthInfo,2> depths;auto layer=make<LayerProjection>(Type::LayerProjection);
        for(int i=0;i<2;i++){
            list[i]=make<LayerProjectionView>(Type::LayerProjectionView);list[i].pose=views[i].pose;list[i].fov=views[i].fov;list[i].image={color.handle,std::int32_t(width)*i,0,std::int32_t(width),std::int32_t(height),0};
            if(depth.handle&&farPlane>nearPlane){depths[i]=make<LayerDepthInfo>(Type::LayerDepthInfo);depths[i].image={depth.handle,std::int32_t(width)*i,0,std::int32_t(width),std::int32_t(height),std::uint32_t(i)};depths[i].nearZ=nearPlane;depths[i].farZ=farPlane;list[i].next=&depths[i];}
        }
        layer.space=space;layer.count=2;layer.views=list.data();const Base* layers[]={&layer};auto info=make<FrameEndInfo>(Type::FrameEndInfo);info.displayTime=frame.displayTime;info.count=picture?1:0;info.layers=picture?layers:nullptr;
        (picture?submitted_:skipped_)++;check(xr.EndFrame(session,&info),"프레임 보내기");
    }
    ID3D12PipelineState* pipeline(Device& gpu,int kind,DXGI_FORMAT format){
        auto& out=pipelines[{kind,format}];if(out.p)return out.p;
        static constexpr auto source=R"hlsl(
Texture2D<float4> src : register(t0);SamplerState smooth : register(s0);
cbuffer Draw : register(b0) {float4 corner[4];float4 area;float4 option;};
struct V {float4 at:SV_Position;float2 uv:TEXCOORD0;};
V Panel(uint id:SV_VertexID){V o;o.at=corner[id];o.uv=area.xy+float2(id&1,id>>1)*area.zw;return o;}
V Full(uint id:SV_VertexID){V o;float2 p=float2(id&1,id>>1);o.at=float4(p*float2(2,-2)+float2(-1,1),0,1);o.uv=area.xy+p*area.zw;return o;}
float3 toLinear(float3 c){return c<=.04045?c/12.92:pow((c+.055)/1.055,2.4);}
float4 PanelPS(V i):SV_Target{return src.Sample(smooth,i.uv);}
float4 CopyPS(V i):SV_Target{float3 c=src.SampleLevel(smooth,i.uv,0).rgb;return float4(option.x>0?toLinear(c)*option.x:c,1);}
// Tunnel for moving players: black outside a circle around the point straight ahead. option: centre xy, amount, aspect.
float4 TunnelPS(V i):SV_Target{float2 d=(i.uv*2-1)*float2(1,-1)-option.xy;d.x*=option.w;return float4(0,0,0,smoothstep(0,.25,length(d)-lerp(1.6,.35,option.z))*step(.001,option.z));}
)hlsl";
        if(!root.p){
            const D3D12_DESCRIPTOR_RANGE range{D3D12_DESCRIPTOR_RANGE_TYPE_SRV,1,0,0,0};D3D12_ROOT_PARAMETER p[2]{};p[0].ParameterType=D3D12_ROOT_PARAMETER_TYPE_32BIT_CONSTANTS;p[0].Constants={0,0,24};p[1].ParameterType=D3D12_ROOT_PARAMETER_TYPE_DESCRIPTOR_TABLE;p[1].DescriptorTable={1,&range};p[1].ShaderVisibility=D3D12_SHADER_VISIBILITY_PIXEL;
            D3D12_STATIC_SAMPLER_DESC s{};s.Filter=D3D12_FILTER_MIN_MAG_LINEAR_MIP_POINT;s.AddressU=s.AddressV=s.AddressW=D3D12_TEXTURE_ADDRESS_MODE_CLAMP;s.ComparisonFunc=D3D12_COMPARISON_FUNC_ALWAYS;s.ShaderVisibility=D3D12_SHADER_VISIBILITY_PIXEL;s.MaxLOD=D3D12_FLOAT32_MAX;
            D3D12_ROOT_SIGNATURE_DESC d{};d.NumParameters=2;d.pParameters=p;d.NumStaticSamplers=1;d.pStaticSamplers=&s;root=gpu.rootSignature(d);
        }
        const auto vs=Device::shader(source,"HBVR",kind==0?"Panel":"Full","vs_5_0"),ps=Device::shader(source,"HBVR",kind==0?"PanelPS":kind==1?"CopyPS":"TunnelPS","ps_5_0");
        auto d=Device::defaults(root.p,vs,ps,format);d.RasterizerState.CullMode=D3D12_CULL_MODE_NONE;d.DepthStencilState.DepthEnable=kind==0;d.DepthStencilState.DepthWriteMask=D3D12_DEPTH_WRITE_MASK_ZERO;d.DepthStencilState.DepthFunc=D3D12_COMPARISON_FUNC_LESS_EQUAL;d.DSVFormat=kind==0?DXGI_FORMAT_D32_FLOAT:DXGI_FORMAT_UNKNOWN;
        if(kind!=1){auto& b=d.BlendState.RenderTarget[0];b.BlendEnable=TRUE;b.SrcBlend=b.SrcBlendAlpha=D3D12_BLEND_ONE;b.DestBlend=b.DestBlendAlpha=D3D12_BLEND_INV_SRC_ALPHA;b.BlendOp=b.BlendOpAlpha=D3D12_BLEND_OP_ADD;b.LogicOp=D3D12_LOGIC_OP_NOOP;}
        out=gpu.pipeline(d);return out.p;
    }
    // kind 0: UI panel in the scene, 1: copy of an image area, 2: comfort tunnel.
    void draw(Device& gpu,int kind,Texture& target,Texture* source,const D3D12_VIEWPORT& view,const std::array<float,24>& values,const D3D12_CPU_DESCRIPTOR_HANDLE* dsv=nullptr){
        auto* list=gpu.list.p;auto* state=pipeline(gpu,kind,target.format);const D3D12_RECT rect{LONG(view.TopLeftX),LONG(view.TopLeftY),LONG(view.TopLeftX+view.Width),LONG(view.TopLeftY+view.Height)};
        list->SetGraphicsRootSignature(root.p);if(source){auto table=gpu.table(1);gpu.device->CreateShaderResourceView(source->get(),nullptr,table.cpuAt(0));gpu.keep(source->get());list->SetGraphicsRootDescriptorTable(1,table.gpu);}
        list->SetGraphicsRoot32BitConstants(0,24,values.data(),0);list->SetPipelineState(state);list->RSSetViewports(1,&view);list->RSSetScissorRects(1,&rect);list->OMSetRenderTargets(1,&target.rtv,FALSE,dsv);
        list->IASetPrimitiveTopology(D3D_PRIMITIVE_TOPOLOGY_TRIANGLESTRIP);list->DrawInstanced(4,1,0,0);
    }
    float nearPlane=0,farPlane=0,tunnel=0;std::array<std::array<float,2>,2> centers{};std::string mirrorEye="left";
    struct Panel {std::array<std::array<float,16>,2> corners;std::array<float,4> area;};std::vector<Panel> panels;
public:
    static constexpr const char* eyeNames[2]={"hb-vr-left","hb-vr-right"};
    ~VRSession(){stop();}
    bool running()const{return running_;}
    // Starts the session. Throws a readable Korean reason when there is no runtime, headset or matching graphics card.
    Json start(const Json& options,Device& gpu){
        stop();reason.clear();device=&gpu;
        try{
            open();
            auto need=make<GraphicsRequirements>(Type::GraphicsRequirementsD3D12);check(xr.GetD3D12GraphicsRequirementsKHR(instance,system,&need),"그래픽 조건");
            const auto mine=gpu.device->GetAdapterLuid();
            // ponytail: the renderer keeps the adapter it started on; picking the headset's adapter needs the runtime before the device exists.
            if(mine.LowPart!=need.adapter.LowPart||mine.HighPart!=need.adapter.HighPart)fail("헤드셋이 연결된 그래픽 카드와 게임이 쓰는 그래픽 카드가 달라요. Windows 그래픽 설정에서 게임을 헤드셋이 꽂힌 카드로 지정하세요.");
            std::uint32_t count=0;std::array<ViewConfigurationView,2> eye;for(auto& v:eye)v=make<ViewConfigurationView>(Type::ViewConfigurationView);check(xr.EnumerateViewConfigurationViews(instance,system,primaryStereo,2,&count,eye.data()),"화면 크기");if(count!=2)fail("두 눈 화면을 지원하지 않는 VR 런타임이에요.");
            const float scale=std::clamp(options.value("resolutionScale",1.f),.3f,2.f);const auto size=[&](UINT wanted,UINT most){return std::clamp(UINT(std::lround(wanted*scale/8))*8,64u,std::max(64u,most));};
            width=std::min(size(std::max(eye[0].width,eye[1].width),std::min(eye[0].maxWidth,eye[1].maxWidth)),UINT(D3D12_REQ_TEXTURE2D_U_OR_V_DIMENSION/2));height=std::min(size(std::max(eye[0].height,eye[1].height),std::min(eye[0].maxHeight,eye[1].maxHeight)),UINT(D3D12_REQ_TEXTURE2D_U_OR_V_DIMENSION));
            auto binding=make<GraphicsBinding>(Type::GraphicsBindingD3D12);binding.device=gpu.device.p;binding.queue=gpu.queue.p;auto info=make<SessionCreateInfo>(Type::SessionCreateInfo,&binding);info.system=system;check(xr.CreateSession(instance,&info,&session),"세션");
            check(xr.EnumerateReferenceSpaces(session,0,&count,nullptr),"기준 공간");std::vector<Reference> kinds(count);check(xr.EnumerateReferenceSpaces(session,count,&count,kinds.data()),"기준 공간");
            const bool stage=options.value("space",std::string("standing"))!="seated"&&std::find(kinds.begin(),kinds.end(),Reference::Stage)!=kinds.end();
            space=reference(stage?Reference::Stage:Reference::Local);head=reference(Reference::View);createActions();
            createChain(gpu,color,useColor|useSampled,{DXGI_FORMAT_R8G8B8A8_UNORM_SRGB,DXGI_FORMAT_B8G8R8A8_UNORM_SRGB,DXGI_FORMAT_R8G8B8A8_UNORM,DXGI_FORMAT_R16G16B16A16_FLOAT},width*2,height,1,false);
            // A Direct3D 12 depth copy moves a whole image, so each eye gets its own layer of the side-by-side size.
            if(depthLayer)createChain(gpu,depth,useDepth|useTransferDst,{DXGI_FORMAT_D32_FLOAT},width*2,height,2,true);
            state=State::Idle;return {{"active",true},{"runtime",runtime},{"headset",headset},{"eye",{width,height}},{"space",stage?"floor":"head"},{"depth",depth.handle!=nullptr}};
        }catch(const std::exception& error){const std::string why=error.what();stop();reason=why;throw;}
    }
    void stop(){
        if(session&&device&&!device->isRecording())device->waitIdle();
        if(session&&running_){try{end(false);}catch(const std::exception&){}}
        running_=waited=begun=false;for(auto* c:{&color,&depth}){if(c->handle&&xr.DestroySwapchain)xr.DestroySwapchain(c->handle);*c={};}
        for(auto& h:hands){if(h.grip)xr.DestroySpace(h.grip);if(h.aim)xr.DestroySpace(h.aim);h={};}if(head)xr.DestroySpace(head);if(space)xr.DestroySpace(space);head=space=nullptr;
        if(session)xr.DestroySession(session);session=nullptr;if(instance&&xr.DestroyInstance)xr.DestroyInstance(instance);instance=nullptr;system=0;actions=nullptr;action.clear();xr={};getProc=nullptr;if(library)FreeLibrary(library);library=nullptr;state=State::Unknown;panels.clear();tunnel=0;eyes=0;composed=false;
    }
    // Session events; then, while the session runs, waits for the runtime's frame time and reads poses and controllers for it.
    // ponytail: waits on the window thread, so a runtime that holds a frame back also delays window messages; a thread of its own when that hurts.
    Json tick(){
        if(!session)return nullptr;Json out=Json::object();
        try{
            for(auto event=make<EventBuffer>(Type::EventBuffer);xr.PollEvent(instance,&event)==Success;event=make<EventBuffer>(Type::EventBuffer)){
                if(event.type==Type::EventSessionStateChanged){
                    EventState e;std::memcpy(&e,&event,sizeof(e));state=e.state;
                    if(state==State::Ready){const auto info=make<SessionBeginInfo>(Type::SessionBeginInfo);check(xr.BeginSession(session,&info),"세션 시작");running_=true;}
                    else if(state==State::Stopping){end(false);running_=false;check(xr.EndSession(session),"세션 멈춤");}
                }else if(event.type==Type::EventInstanceLossPending)state=State::LossPending;
                else if(event.type==Type::EventReferenceSpaceChange)out["recentered"]=true;
                else if(event.type==Type::EventInteractionProfileChanged)for(const auto& h:hands){auto p=make<InteractionProfileState>(Type::InteractionProfileState);char text[256]{};std::uint32_t n=0;if(xr.GetCurrentInteractionProfile(session,h.path,&p)>=0&&p.profile&&xr.PathToString(instance,p.profile,sizeof(text),&n,text)>=0)profile=text;}
            }
            if(state==State::Exiting||state==State::LossPending){const bool quit=state==State::Exiting;stop();return {{"state",quit?"exited":"lost"},{"reason",quit?"헤드셋에서 VR을 끝냈어요.":"헤드셋 연결이 끊겼어요."}};}
            if(running_){
                if(waited)end(false); // the last frame was never drawn
                frame=make<FrameState>(Type::FrameState);check(xr.WaitFrame(session,nullptr,&frame),"프레임 기다리기");waited=true;eyes=0;composed=false;read(out);
            }
        }catch(const std::exception& error){stop();return {{"state","lost"},{"reason",error.what()}};}
        static constexpr const char* names[]={"unknown","idle","ready","synchronized","visible","focused","stopping","lost","exited"};
        out["state"]=names[int(state)];out["submitted"]=submitted_;out["profile"]=profile;return out;
    }
    void read(Json& out){
        const auto time=frame.displayTime;auto locate=make<ViewLocateInfo>(Type::ViewLocateInfo);locate.time=time;locate.space=space;auto valid=make<ViewState>(Type::ViewState);std::uint32_t count=0;std::array<View,2> next;for(auto& v:next)v=make<View>(Type::View);
        check(xr.LocateViews(session,&locate,&valid,2,&count,next.data()),"눈 위치");viewsValid=(valid.flags&orientationValid)&&(valid.flags&positionValid);if(viewsValid)views=next;
        out["shouldRender"]=frame.shouldRender!=0;out["period"]=double(frame.period)/1e9;out["valid"]=viewsValid;
        const auto fov=[](const Fov& f){return Json{f.left,f.right,f.up,f.down};};if(viewsValid)out["eyes"]={{{"pose",json(views[0].pose)},{"fov",fov(views[0].fov)}},{{"pose",json(views[1].pose)},{"fov",fov(views[1].fov)}}};
        auto at=make<SpaceLocation>(Type::SpaceLocation);if(xr.LocateSpace(head,space,time,&at)>=0&&(at.flags&orientationValid)&&(at.flags&positionValid))out["head"]=json(at.pose);
        if(state!=State::Focused)return; // no controllers while a system menu is open
        const ActiveActionSet active{actions,0};auto sync=make<ActionsSyncInfo>(Type::ActionsSyncInfo);sync.count=1;sync.sets=&active;if(xr.SyncActions(session,&sync)!=Success)return;
        auto list=Json::array();
        for(auto& h:hands){
            Json row=Json::object();auto get=make<ActionStateGetInfo>(Type::ActionStateGetInfo);get.hand=h.path;
            for(const bool aim:{false,true}){auto velocity=make<SpaceVelocity>(Type::SpaceVelocity);auto l=make<SpaceLocation>(Type::SpaceLocation,&velocity);
                if(xr.LocateSpace(aim?h.aim:h.grip,space,time,&l)>=0&&(l.flags&orientationValid)&&(l.flags&positionValid)){row[aim?"aim":"grip"]=json(l.pose);if(!aim){row["tracked"]=(l.flags&positionTracked)!=0;if(velocity.flags&1)row["velocity"]={velocity.linear.x,velocity.linear.y,velocity.linear.z};if(velocity.flags&2)row["spin"]={velocity.angular.x,velocity.angular.y,velocity.angular.z};}}}
            for(const char* name:{"trigger","squeeze"}){get.action=action[name];auto v=make<ActionStateFloat>(Type::ActionStateFloat);if(xr.GetActionStateFloat(session,&get,&v)>=0&&v.active)row[name]=v.value;}
            get.action=action["stick"];auto stick=make<ActionStateVector2f>(Type::ActionStateVector2f);if(xr.GetActionStateVector2f(session,&get,&stick)>=0&&stick.active)row["stick"]={stick.x,stick.y};
            for(const char* name:{"stick_click","primary","secondary","menu"}){get.action=action[name];auto v=make<ActionStateBoolean>(Type::ActionStateBoolean);if(xr.GetActionStateBoolean(session,&get,&v)>=0&&v.active)row[name]=v.value!=0;}
            list.push_back(std::move(row));
        }
        out["hands"]=std::move(list);
    }
    // What the frame that is about to be drawn adds: UI panels, the comfort tunnel and the depth range of the eyes.
    void frameData(const Json& data){
        nearPlane=data.value("near",0.f);farPlane=data.value("far",0.f);tunnel=std::clamp(data.value("tunnel",0.f),0.f,1.f);mirrorEye=data.value("mirror",std::string("left"));panels.clear();
        for(std::size_t i=0;i<2&&i<data.value("centers",Json::array()).size();i++)centers[i]=data.at("centers").at(i).get<std::array<float,2>>();
        for(const auto& p:data.value("panels",Json::array())){if(panels.size()>=64)break;panels.push_back({{p.at("corners").at(0).get<std::array<float,16>>(),p.at("corners").at(1).get<std::array<float,16>>()},p.at("area").get<std::array<float,4>>()});}
    }
    void frameDone(){if(session&&waited)try{end(false);}catch(const std::exception&){}}
    void haptic(int hand,float strength,float seconds,float frequency){
        if(!running_||hand<0||hand>1)return;auto at=make<HapticActionInfo>(Type::HapticActionInfo);at.action=action["haptic"];at.hand=hands[hand].path;if(strength<=0){xr.StopHapticFeedback(session,&at);return;}
        auto v=make<HapticVibration>(Type::HapticVibration);v.amplitude=std::min(strength,1.f);v.duration=seconds>0?Time(double(seconds)*1e9):-1;v.frequency=std::max(0.f,frequency);xr.ApplyHapticFeedback(session,&at,&v);
    }
    Json info()const{return {{"state",int(state)},{"submitted",submitted_},{"skipped",skipped_},{"runtime",runtime},{"headset",headset}};}
    // ---- called by the renderer ----
    bool eye(Device& gpu,const std::string& view,Texture& image,Texture& z,Texture* ui) override {
        const int index=view==eyeNames[0]?0:view==eyeNames[1]?1:-1;if(index<0)return false;
        const float w=float(image.width)/2;const D3D12_VIEWPORT port{w*index,0,w,float(image.height),0,1};
        gpu.transition(image,D3D12_RESOURCE_STATE_RENDER_TARGET);
        if(ui&&!panels.empty()){gpu.transition(z,D3D12_RESOURCE_STATE_DEPTH_WRITE);for(const auto& p:panels){std::array<float,24> v{};std::copy(p.corners[index].begin(),p.corners[index].end(),v.begin());std::copy(p.area.begin(),p.area.end(),v.begin()+16);draw(gpu,0,image,ui,port,v,&z.dsv);}}
        if(tunnel>0){std::array<float,24> v{};v[18]=v[19]=1;v[20]=centers[index][0];v[21]=centers[index][1];v[22]=tunnel;v[23]=w/float(image.height);draw(gpu,2,image,nullptr,port,v);}
        if(!waited||!viewsValid||image.width!=width*2||image.height!=height)return true; // drawn for the window only
        begin();if(!frame.shouldRender)return true;acquire(color);acquire(depth);eyes|=1u<<index;
        if(depth.acquired){
            auto& to=depth.images[depth.index];gpu.keep(to.get());const auto restore=z.state;gpu.transition(z,D3D12_RESOURCE_STATE_COPY_SOURCE);
            D3D12_RESOURCE_BARRIER b{};b.Transition.pResource=to.get();b.Transition.Subresource=UINT(index);b.Transition.StateBefore=D3D12_RESOURCE_STATE_DEPTH_WRITE;b.Transition.StateAfter=D3D12_RESOURCE_STATE_COPY_DEST;gpu.list->ResourceBarrier(1,&b);
            D3D12_TEXTURE_COPY_LOCATION dst{},src{};dst.pResource=to.get();dst.SubresourceIndex=UINT(index);src.pResource=z.get();gpu.list->CopyTextureRegion(&dst,0,0,0,&src,nullptr);
            std::swap(b.Transition.StateBefore,b.Transition.StateAfter);gpu.list->ResourceBarrier(1,&b);gpu.transition(z,restore);
        }
        return true;
    }
    void compose(Device& gpu,Texture& image) override {
        if(!waited||eyes!=3||!color.acquired)return;auto& to=color.images[color.index];gpu.keep(to.get());gpu.transition(image,D3D12_RESOURCE_STATE_PIXEL_SHADER_RESOURCE);
        // sRGB and float targets take light values, a plain target takes the picture as it is.
        std::array<float,24> v{};v[18]=v[19]=1;v[20]=to.format==DXGI_FORMAT_R8G8B8A8_UNORM?0.f:1.f;draw(gpu,1,to,&image,{0,0,float(to.width),float(to.height),0,1},v);composed=true;
    }
    void mirror(Device& gpu,Texture& image,Texture& target,UINT tw,UINT th) override {
        gpu.transition(image,D3D12_RESOURCE_STATE_PIXEL_SHADER_RESOURCE);gpu.transition(target,D3D12_RESOURCE_STATE_RENDER_TARGET);const float black[4]={0,0,0,1};gpu.list->ClearRenderTargetView(target.rtv,black,0,nullptr);
        const float hdr=target.format==DXGI_FORMAT_R16G16B16A16_FLOAT?2.5f:0.f;const bool both=mirrorEye=="both";if(mirrorEye=="off")return;
        const float eyeWidth=float(image.width)/(both?1.f:2.f),eyeHeight=float(image.height),wanted=float(tw)/float(th),have=eyeWidth/eyeHeight;std::array<float,24> v{};v[20]=hdr;
        const float span=both?1.f:.5f,x=!both&&mirrorEye=="right"?.5f:0.f;
        if(both){v[16]=0;v[18]=v[19]=1;const float w=std::min(float(tw),th*have),h=w/have;draw(gpu,1,target,&image,{std::floor((tw-w)/2),std::floor((th-h)/2),std::floor(w),std::floor(h),0,1},v);return;}
        // One eye fills the window; the longer side is cut evenly.
        const float cw=have>wanted?wanted/have:1.f,ch=have>wanted?1.f:have/wanted;v[16]=x+span*(1-cw)/2;v[17]=(1-ch)/2;v[18]=span*cw;v[19]=ch;draw(gpu,1,target,&image,{0,0,float(tw),float(th),0,1},v);
    }
    // The pictures are on the GPU queue now, so the runtime may use them.
    void submitted() override {
        if(!waited)return;const bool picture=composed;try{if(begun){release(color);release(depth);}end(picture);}catch(const std::exception&){/* the next tick reports the lost session */}eyes=0;composed=false;
    }
};
}
#endif
