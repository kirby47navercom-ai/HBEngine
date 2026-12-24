// A stand-in OpenXR runtime for tools/check-vr.mjs: it plays the headset's side without a headset. It answers only calls that
// are allowed in the current state, moves a head and two hands along a fixed path, gives out its own Direct3D 12 images and
// writes what it saw: every broken rule, vibrations, session changes, and the colour and depth of both eyes of one frame.
#include <windows.h>
#include "../native/desktop/OpenXR.hpp"
#include <array>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <deque>
#include <fstream>
#include <map>
#include <set>
#include <string>
#include <vector>
using namespace hb::xr;
namespace {
std::string setting(const char* name){char text[1024]{};GetEnvironmentVariableA(name,text,sizeof(text));return text;}
std::wstring folder(){wchar_t text[1024]{};GetEnvironmentVariableW(L"HB_XR_TEST_OUT",text,1024);return text;}
void say(const std::string& line){static FILE* file=_wfopen((folder()+L"/runtime.log").c_str(),L"ab");if(file){std::fprintf(file,"%s\n",line.c_str());std::fflush(file);}}
Result bad(Result code,const std::string& why){say("BROKEN "+why);return code;}
#define NEED(condition,code,why) do{if(!(condition))return bad(code,why);}while(0)
struct Chain {SwapchainCreateInfo info;std::vector<ID3D12Resource*> images;int next=0,held=-1;bool waited=false,released=false;};
struct SpaceRow {int kind=0,hand=0;}; // 1 view, 2 local, 3 stage, 4 grip, 5 aim
struct Located {Time time;std::array<View,2> views;Space space;};
int run=0;bool instance=false,session=false,begun=false,waited=false,attached=false;State state=State::Unknown;std::deque<EventBuffer> events;ID3D12Device* device=nullptr;ID3D12CommandQueue* queue=nullptr;
std::map<Path,std::string> paths;std::map<Action,std::pair<std::string,ActionType>> actions;std::map<Action,std::set<std::string>> bound;std::set<Space> spaces;std::set<Chain*> chains;std::deque<Located> located;Time shown=0,start=0;int frame=-1,frames=0,pictures=0;std::int64_t due=0,tick=0;bool synced=false;
Instance const theInstance=reinterpret_cast<Instance>(std::uintptr_t(0x1001));Session const theSession=reinterpret_cast<Session>(std::uintptr_t(0x2002));ActionSet const theSet=reinterpret_cast<ActionSet>(std::uintptr_t(0x3003));
template<class T> void push(const T& e){EventBuffer b;std::memset(static_cast<void*>(&b),0,sizeof(b));std::memcpy(static_cast<void*>(&b),&e,sizeof(e));events.push_back(b);}
void become(State next){state=next;auto e=make<EventState>(Type::EventSessionStateChanged);e.session=theSession;e.state=next;e.time=shown;push(e);static const char* names[]={"unknown","idle","ready","synchronized","visible","focused","stopping","lost","exiting"};say("state "+std::to_string(run)+" "+names[int(next)]+" at "+std::to_string(frame));}
float mix(float a,float b,float t){return a+(b-a)*(t<0?0:t>1?1:t);}
Vec3 mix(Vec3 a,Vec3 b,float t){return {mix(a.x,b.x,t),mix(a.y,b.y,t),mix(a.z,b.z,t)};}
// The path, by frame number. The ball of the check's level lies at .2,1.3,-.6 and is carried to -.25,1.5,-.8.
Pose headAt(int n){const float angle=.1f*std::sin(n*.05f);return {{0,std::sin(angle/2),0,std::cos(angle/2)},{.05f*std::sin(n*.03f),1.65f,.02f}};}
Pose handAt(int hand,int n){
    if(!hand)return {{0,0,0,1},{-.2f,1.2f,-.3f}};const Vec3 rest{.2f,1.2f,-.3f},ball{.2f,1.3f,-.6f},carry{-.25f,1.5f,-.8f};
    Vec3 p=mix(rest,ball,(n-10)/10.f);if(n>=36)p=mix(ball,carry,(n-36)/14.f);if(n>=80)p=mix(carry,{-.25f,1.5f,-1.3f},(n-80)/8.f);return {{0,0,0,1},p};
}
bool gripAt(int n){return n>=26&&n<86;}
Time timeOf(int n){return start+Time(n+1)*tick;}
int frameOf(Time t){return int((t-start)/tick)-1;}
Vec3 rotate(Quat q,Vec3 v){const Vec3 t{2*(q.y*v.z-q.z*v.y),2*(q.z*v.x-q.x*v.z),2*(q.x*v.y-q.y*v.x)};return {v.x+q.w*t.x+q.y*t.z-q.z*t.y,v.y+q.w*t.y+q.z*t.x-q.x*t.z,v.z+q.w*t.z+q.x*t.y-q.y*t.x};}
std::array<View,2> viewsAt(int n){std::array<View,2> out;const auto head=headAt(n);for(int i=0;i<2;i++){const auto side=rotate(head.q,{i?.032f:-.032f,0,0});out[i].pose={head.q,{head.p.x+side.x,head.p.y+side.y,head.p.z+side.z}};out[i].fov=i?Fov{-.70f,.85f,.75f,-.80f}:Fov{-.85f,.70f,.75f,-.80f};}return out;}
constexpr UINT eyeWidth=640,eyeHeight=704;
Result __stdcall extensions(const char*,std::uint32_t capacity,std::uint32_t* count,ExtensionProperties* list){*count=2;if(!capacity)return Success;if(capacity<2)return ErrorSizeInsufficient;for(int i=0;i<2;i++)NEED(list[i].type==Type::ExtensionProperties,ErrorHandleInvalid,"extension struct type");strcpy_s(list[0].name,"XR_KHR_D3D12_enable");strcpy_s(list[1].name,"XR_KHR_composition_layer_depth");return Success;}
Result __stdcall createInstance(const InstanceCreateInfo* info,Instance* out){
    NEED(!instance,ErrorCallOrderInvalid,"second instance");NEED(info->type==Type::InstanceCreateInfo&&info->application.name[0]&&info->application.api>>48==1,ErrorHandleInvalid,"instance info");bool graphics=false;for(std::uint32_t i=0;i<info->extensionCount;i++)graphics|=!std::strcmp(info->extensions[i],"XR_KHR_D3D12_enable");NEED(graphics,ErrorExtensionNotPresent,"Direct3D 12 extension not enabled");
    run=std::atoi(setting("HB_XR_TEST_RUN").c_str())+1;SetEnvironmentVariableA("HB_XR_TEST_RUN",std::to_string(run).c_str());instance=true;say("instance "+std::to_string(run));*out=theInstance;return Success;
}
Result __stdcall destroyInstance(Instance i){NEED(instance&&i==theInstance,ErrorHandleInvalid,"destroy instance");NEED(!session,ErrorCallOrderInvalid,"instance destroyed before its session");instance=false;say("instance closed "+std::to_string(run));return Success;}
Result __stdcall instanceProperties(Instance,InstanceProperties* p){strcpy_s(p->name,"HB Test Runtime");p->version=version(1,0,0);return Success;}
Result __stdcall poll(Instance,EventBuffer* out){NEED(out->type==Type::EventBuffer,ErrorHandleInvalid,"event buffer type");if(events.empty())return EventUnavailable;*out=events.front();events.pop_front();return Success;}
Result __stdcall getSystem(Instance,const SystemGetInfo* info,Id* out){NEED(info->formFactor==headMounted,ErrorFormFactorUnavailable,"form factor");if(setting("HB_XR_TEST_MODE")=="nohmd")return ErrorFormFactorUnavailable;*out=7;return Success;}
Result __stdcall systemProperties(Instance,Id,SystemProperties* p){strcpy_s(p->name,"HB Test Headset");p->maxWidth=p->maxHeight=4096;p->maxLayers=16;p->orientation=p->position=1;return Success;}
Result __stdcall viewSizes(Instance,Id id,std::int32_t kind,std::uint32_t capacity,std::uint32_t* count,ViewConfigurationView* v){NEED(id==7&&kind==primaryStereo,ErrorHandleInvalid,"view configuration");*count=2;if(!capacity)return Success;for(int i=0;i<2;i++){v[i].width=eyeWidth;v[i].height=eyeHeight;v[i].maxWidth=v[i].maxHeight=4096;v[i].samples=v[i].maxSamples=1;}return Success;}
bool asked=false;
Result __stdcall graphics(Instance,Id,GraphicsRequirements* r){
    // The card the player uses by default: the first hardware adapter.
    ID3D12Device* d=nullptr;if(SUCCEEDED(D3D12CreateDevice(nullptr,D3D_FEATURE_LEVEL_11_0,__uuidof(ID3D12Device),reinterpret_cast<void**>(&d)))){r->adapter=d->GetAdapterLuid();d->Release();}if(setting("HB_XR_TEST_MODE")=="adapter")r->adapter.LowPart^=1;r->level=D3D_FEATURE_LEVEL_11_0;asked=true;return Success;
}
Result __stdcall createSession(Instance,const SessionCreateInfo* info,Session* out){
    NEED(asked,ErrorCallOrderInvalid,"session before graphics requirements");NEED(!session&&info->system==7,ErrorCallOrderInvalid,"session create");const auto* binding=static_cast<const GraphicsBinding*>(info->next);NEED(binding&&binding->type==Type::GraphicsBindingD3D12&&binding->device&&binding->queue,ErrorHandleInvalid,"graphics binding");
    device=binding->device;queue=binding->queue;device->AddRef();queue->AddRef();session=true;begun=waited=attached=synced=false;frame=-1;LARGE_INTEGER f;QueryPerformanceFrequency(&f);tick=11111111;start=1000000000LL*run;due=0;become(State::Idle);become(State::Ready);*out=theSession;return Success;
}
Result __stdcall destroySession(Session){NEED(session,ErrorHandleInvalid,"destroy session");NEED(chains.empty()&&spaces.empty(),ErrorCallOrderInvalid,"session destroyed with "+std::to_string(chains.size())+" swapchains, "+std::to_string(spaces.size())+" spaces left");session=false;events.clear();device->Release();queue->Release();say("session closed "+std::to_string(run)+" frames "+std::to_string(frames)+" pictures "+std::to_string(pictures));actions.clear();bound.clear();return Success;}
bool running=false;
Result __stdcall beginSession(Session,const SessionBeginInfo* info){NEED(state==State::Ready,ErrorSessionNotReady,"begin session before ready");NEED(info->views==primaryStereo,ErrorHandleInvalid,"begin session views");running=true;say("begin session "+std::to_string(run));become(State::Synchronized);return Success;}
Result __stdcall endSession(Session){NEED(running&&state==State::Stopping,ErrorSessionNotRunning,"end session while not stopping");NEED(!begun,ErrorCallOrderInvalid,"end session inside a frame");running=false;say("end session "+std::to_string(run));become(State::Idle);become(State::Exiting);return Success;}
Result __stdcall referenceSpaces(Session,std::uint32_t capacity,std::uint32_t* count,Reference* list){*count=3;if(!capacity)return Success;list[0]=Reference::View;list[1]=Reference::Local;list[2]=Reference::Stage;return Success;}
Space addSpace(int kind,int hand){auto* s=new SpaceRow{kind,hand};spaces.insert(reinterpret_cast<Space>(s));return reinterpret_cast<Space>(s);}
Result __stdcall createSpace(Session,const ReferenceSpaceCreateInfo* info,Space* out){NEED(info->pose.q.w==1,ErrorHandleInvalid,"space pose");*out=addSpace(int(info->reference),0);return Success;}
Result __stdcall createActionSpace(Session,const ActionSpaceCreateInfo* info,Space* out){NEED(actions.count(info->action)&&actions[info->action].second==ActionType::Pose&&paths.count(info->hand),ErrorHandleInvalid,"action space");*out=addSpace(actions[info->action].first=="aim_pose"?5:4,paths[info->hand]=="/user/hand/right");return Success;}
Result __stdcall destroySpace(Space s){NEED(spaces.erase(s),ErrorHandleInvalid,"destroy space");delete reinterpret_cast<SpaceRow*>(s);return Success;}
Result __stdcall locateSpace(Space s,Space base,Time time,SpaceLocation* out){
    NEED(spaces.count(s)&&spaces.count(base),ErrorHandleInvalid,"locate space");NEED(time==shown,ErrorHandleInvalid,"space located for another time than the frame's");const auto& row=*reinterpret_cast<SpaceRow*>(s);NEED(row.kind<4||state==State::Focused,ErrorCallOrderInvalid,"hands read without focus");
    const int n=frameOf(time);out->flags=0xf;out->pose=row.kind==1?headAt(n):handAt(row.hand,n);if(auto* v=static_cast<SpaceVelocity*>(out->next)){v->flags=1;const auto a=handAt(row.hand,n-1).p,b=handAt(row.hand,n).p;v->linear={(b.x-a.x)*90,(b.y-a.y)*90,(b.z-a.z)*90};}return Success;
}
Result __stdcall formats(Session,std::uint32_t capacity,std::uint32_t* count,std::int64_t* list){*count=2;if(!capacity)return Success;list[0]=DXGI_FORMAT_R8G8B8A8_UNORM_SRGB;list[1]=DXGI_FORMAT_D32_FLOAT;return Success;}
Result __stdcall createSwapchain(Session,const SwapchainCreateInfo* info,Swapchain* out){
    const bool depth=info->format==DXGI_FORMAT_D32_FLOAT;NEED(info->samples==1&&info->faces==1&&info->mips==1&&(depth?(info->usage&useDepth):(info->usage&useColor)),ErrorHandleInvalid,"swapchain usage");auto* c=new Chain{*info};
    // Typeless like the images of real runtimes, in the state the specification promises.
    for(int i=0;i<3;i++){D3D12_HEAP_PROPERTIES heap{};heap.Type=D3D12_HEAP_TYPE_DEFAULT;D3D12_RESOURCE_DESC d{};d.Dimension=D3D12_RESOURCE_DIMENSION_TEXTURE2D;d.Width=info->width;d.Height=info->height;d.DepthOrArraySize=UINT16(info->layers);d.MipLevels=1;d.SampleDesc.Count=1;d.Format=depth?DXGI_FORMAT_R32_TYPELESS:DXGI_FORMAT_R8G8B8A8_TYPELESS;d.Flags=depth?D3D12_RESOURCE_FLAG_ALLOW_DEPTH_STENCIL:D3D12_RESOURCE_FLAG_ALLOW_RENDER_TARGET;ID3D12Resource* image=nullptr;NEED(SUCCEEDED(device->CreateCommittedResource(&heap,D3D12_HEAP_FLAG_NONE,&d,depth?D3D12_RESOURCE_STATE_DEPTH_WRITE:D3D12_RESOURCE_STATE_RENDER_TARGET,nullptr,__uuidof(ID3D12Resource),reinterpret_cast<void**>(&image))),ErrorHandleInvalid,"image creation");c->images.push_back(image);}
    chains.insert(c);*out=reinterpret_cast<Swapchain>(c);return Success;
}
Chain* chainOf(Swapchain s){auto* c=reinterpret_cast<Chain*>(s);return chains.count(c)?c:nullptr;}
Result __stdcall destroySwapchain(Swapchain s){auto* c=chainOf(s);NEED(c,ErrorHandleInvalid,"destroy swapchain");for(auto* i:c->images)i->Release();chains.erase(c);delete c;return Success;}
Result __stdcall images(Swapchain s,std::uint32_t capacity,std::uint32_t* count,SwapchainImage* list){auto* c=chainOf(s);NEED(c,ErrorHandleInvalid,"swapchain images");*count=3;if(!capacity)return Success;for(int i=0;i<3;i++){NEED(list[i].type==Type::SwapchainImageD3D12,ErrorHandleInvalid,"image struct type");list[i].texture=c->images[i];}return Success;}
Result __stdcall acquire(Swapchain s,const Base*,std::uint32_t* out){auto* c=chainOf(s);NEED(c&&c->held<0,ErrorCallOrderInvalid,"acquire twice");NEED(begun,ErrorCallOrderInvalid,"acquire outside a frame");c->held=c->next;c->next=(c->next+1)%3;c->waited=false;*out=std::uint32_t(c->held);return Success;}
Result __stdcall waitImage(Swapchain s,const ImageWaitInfo*){auto* c=chainOf(s);NEED(c&&c->held>=0&&!c->waited,ErrorCallOrderInvalid,"wait image");c->waited=true;return Success;}
Result __stdcall releaseImage(Swapchain s,const Base*){auto* c=chainOf(s);NEED(c&&c->held>=0&&c->waited,ErrorCallOrderInvalid,"release image before wait");c->held=-1;c->released=true;return Success;}
Result __stdcall waitFrame(Session,const Base*,FrameState* out){
    NEED(running,ErrorSessionNotRunning,"wait frame while not running");NEED(!waited,ErrorCallOrderInvalid,"wait frame twice");LARGE_INTEGER now,f;QueryPerformanceCounter(&now);QueryPerformanceFrequency(&f);const auto time=now.QuadPart*1000/f.QuadPart*1000000;if(due>time)Sleep(DWORD((due-time)/1000000));due=std::max(due,std::int64_t(time))+tick;
    waited=true;synced=false;shown=timeOf(++frame);++frames;out->displayTime=shown;out->period=tick;out->shouldRender=state==State::Visible||state==State::Focused;
    if(state==State::Synchronized&&frame==2)become(State::Visible);if(state==State::Visible&&(frame==4||frame==120))become(State::Focused);if(frame==110)become(State::Visible);
    if(frame==130){auto e=make<EventSpaceChange>(Type::EventReferenceSpaceChange);e.session=theSession;e.reference=Reference::Stage;e.time=shown;push(e);}
    if(run==1&&frame==140)become(State::LossPending);if(run==2&&frame==40)become(State::Stopping);return Success;
}
Result __stdcall beginFrame(Session,const Base*){NEED(waited&&!begun,ErrorCallOrderInvalid,"begin frame without wait");waited=false;begun=true;return Success;}
// Reads one image back for the check, on the player's queue after its work.
void save(ID3D12Resource* image,UINT layers,D3D12_RESOURCE_STATES at,const std::wstring& file){
    ID3D12CommandAllocator* allocator=nullptr;ID3D12GraphicsCommandList* list=nullptr;ID3D12Fence* fence=nullptr;device->CreateCommandAllocator(D3D12_COMMAND_LIST_TYPE_DIRECT,__uuidof(ID3D12CommandAllocator),reinterpret_cast<void**>(&allocator));device->CreateCommandList(0,D3D12_COMMAND_LIST_TYPE_DIRECT,allocator,nullptr,__uuidof(ID3D12GraphicsCommandList),reinterpret_cast<void**>(&list));device->CreateFence(0,D3D12_FENCE_FLAG_NONE,__uuidof(ID3D12Fence),reinterpret_cast<void**>(&fence));
    const auto d=image->GetDesc();std::vector<D3D12_PLACED_SUBRESOURCE_FOOTPRINT> at2(layers);UINT64 total=0;device->GetCopyableFootprints(&d,0,layers,0,at2.data(),nullptr,nullptr,&total);D3D12_HEAP_PROPERTIES heap{};heap.Type=D3D12_HEAP_TYPE_READBACK;D3D12_RESOURCE_DESC b{};b.Dimension=D3D12_RESOURCE_DIMENSION_BUFFER;b.Width=total;b.Height=b.DepthOrArraySize=b.MipLevels=1;b.SampleDesc.Count=1;b.Layout=D3D12_TEXTURE_LAYOUT_ROW_MAJOR;ID3D12Resource* back=nullptr;device->CreateCommittedResource(&heap,D3D12_HEAP_FLAG_NONE,&b,D3D12_RESOURCE_STATE_COPY_DEST,nullptr,__uuidof(ID3D12Resource),reinterpret_cast<void**>(&back));
    D3D12_RESOURCE_BARRIER r{};r.Transition.pResource=image;r.Transition.Subresource=D3D12_RESOURCE_BARRIER_ALL_SUBRESOURCES;r.Transition.StateBefore=at;r.Transition.StateAfter=D3D12_RESOURCE_STATE_COPY_SOURCE;list->ResourceBarrier(1,&r);
    for(UINT i=0;i<layers;i++){D3D12_TEXTURE_COPY_LOCATION to{},from{};to.pResource=back;to.Type=D3D12_TEXTURE_COPY_TYPE_PLACED_FOOTPRINT;to.PlacedFootprint=at2[i];from.pResource=image;from.SubresourceIndex=i;list->CopyTextureRegion(&to,0,0,0,&from,nullptr);}
    std::swap(r.Transition.StateBefore,r.Transition.StateAfter);list->ResourceBarrier(1,&r);list->Close();ID3D12CommandList* lists[]={list};queue->ExecuteCommandLists(1,lists);HANDLE done=CreateEventW(nullptr,FALSE,FALSE,nullptr);queue->Signal(fence,1);fence->SetEventOnCompletion(1,done);WaitForSingleObject(done,10000);CloseHandle(done);
    const unsigned char* data=nullptr;back->Map(0,nullptr,const_cast<void**>(reinterpret_cast<const void**>(&data)));if(FILE* out=_wfopen(file.c_str(),L"wb")){for(UINT i=0;i<layers;i++)for(UINT y=0;y<d.Height;y++)std::fwrite(data+at2[i].Offset+std::size_t(y)*at2[i].Footprint.RowPitch,1,std::size_t(d.Width)*4,out);std::fclose(out);}back->Unmap(0,nullptr);back->Release();fence->Release();list->Release();allocator->Release();
}
bool same(const Pose& a,const Pose& b){return !std::memcmp(&a,&b,sizeof(a));}
Result __stdcall endFrame(Session,const FrameEndInfo* info){
    NEED(begun,ErrorCallOrderInvalid,"end frame without begin");begun=false;NEED(info->displayTime==shown,ErrorHandleInvalid,"end frame with another display time");NEED(info->blend==blendOpaque,ErrorHandleInvalid,"blend mode");if(!info->count){say("no picture at "+std::to_string(frame));return Success;}NEED(info->count==1&&info->layers[0]->type==Type::LayerProjection,ErrorHandleInvalid,"layers");
    const auto& layer=*static_cast<const LayerProjection*>(info->layers[0]);NEED(layer.count==2&&spaces.count(layer.space)&&!located.empty()&&located.back().time==shown,ErrorHandleInvalid,"projection layer without located views");
    for(int i=0;i<2;i++){
        const auto& v=layer.views[i];const auto& want=located.back();NEED(v.type==Type::LayerProjectionView&&layer.space==want.space&&same(v.pose,want.views[i].pose)&&!std::memcmp(&v.fov,&want.views[i].fov,sizeof(Fov)),ErrorHandleInvalid,"eye "+std::to_string(i)+" shown with another pose than it was given");auto* c=chainOf(v.image.swapchain);NEED(c&&c->held<0&&c->released,ErrorCallOrderInvalid,"picture not released");NEED(v.image.x>=0&&v.image.width>0&&std::uint32_t(v.image.x+v.image.width)<=c->info.width&&std::uint32_t(v.image.height)<=c->info.height,ErrorHandleInvalid,"image rectangle");
        const auto* z=static_cast<const LayerDepthInfo*>(v.next);NEED(z&&z->type==Type::LayerDepthInfo&&z->nearZ>0&&z->farZ>z->nearZ&&chainOf(z->image.swapchain)&&z->image.layer==std::uint32_t(i),ErrorHandleInvalid,"depth layer");
    }
    ++pictures;
    if(run==1&&frame==70){const auto& v=layer.views[0];const auto* z=static_cast<const LayerDepthInfo*>(v.next);auto* c=chainOf(v.image.swapchain);auto* d=chainOf(z->image.swapchain);save(c->images[(c->next+2)%3],1,D3D12_RESOURCE_STATE_RENDER_TARGET,folder()+L"/eyes.rgba");save(d->images[(d->next+2)%3],2,D3D12_RESOURCE_STATE_DEPTH_WRITE,folder()+L"/eyes.depth");
        const auto eyes=viewsAt(frame);char text[400];std::snprintf(text,sizeof(text),"picture {\"size\":[%u,%u],\"near\":%g,\"far\":%g,\"eyes\":[[%g,%g,%g],[%g,%g,%g]],\"yaw\":%g,\"hand\":[%g,%g,%g]}",c->info.width,c->info.height,z->nearZ,z->farZ,eyes[0].pose.p.x,eyes[0].pose.p.y,eyes[0].pose.p.z,eyes[1].pose.p.x,eyes[1].pose.p.y,eyes[1].pose.p.z,.1*std::sin(frame*.05),handAt(1,frame).p.x,handAt(1,frame).p.y,handAt(1,frame).p.z);say(text);}
    return Success;
}
Result __stdcall locateViews(Session,const ViewLocateInfo* info,ViewState* valid,std::uint32_t capacity,std::uint32_t* count,View* out){NEED(info->time==shown&&spaces.count(info->space)&&capacity>=2,ErrorHandleInvalid,"locate views for another time than the frame's");*count=2;const auto v=viewsAt(frameOf(info->time));for(int i=0;i<2;i++){NEED(out[i].type==Type::View,ErrorHandleInvalid,"view struct type");out[i].pose=v[i].pose;out[i].fov=v[i].fov;}valid->flags=0xf;located.push_back({info->time,v,info->space});if(located.size()>4)located.pop_front();return Success;}
Result __stdcall toPath(Instance,const char* text,Path* out){for(const auto& p:paths)if(p.second==text){*out=p.first;return Success;}*out=100+paths.size();paths[*out]=text;return Success;}
Result __stdcall fromPath(Instance,Path p,std::uint32_t capacity,std::uint32_t* count,char* out){NEED(paths.count(p),ErrorHandleInvalid,"unknown path");*count=std::uint32_t(paths[p].size()+1);if(capacity>=*count)std::memcpy(out,paths[p].c_str(),*count);return Success;}
Result __stdcall createSet(Instance,const ActionSetCreateInfo* info,ActionSet* out){NEED(info->name[0]&&info->label[0],ErrorHandleInvalid,"action set name");*out=theSet;return Success;}
Result __stdcall createAction(ActionSet,const ActionCreateInfo* info,Action* out){NEED(!attached,ErrorCallOrderInvalid,"action after attach");for(const char* c=info->name;*c;c++)NEED((*c>='a'&&*c<='z')||(*c>='0'&&*c<='9')||*c=='_'||*c=='-'||*c=='.',ErrorHandleInvalid,"action name");*out=reinterpret_cast<Action>(std::uintptr_t(0x4000+actions.size()));actions[*out]={info->name,info->kind};return Success;}
Result __stdcall suggest(Instance,const SuggestedBinding* info){NEED(!attached,ErrorCallOrderInvalid,"bindings after attach");NEED(paths.count(info->profile),ErrorHandleInvalid,"profile path");for(std::uint32_t i=0;i<info->count;i++){const auto& text=paths[info->bindings[i].path];NEED(actions.count(info->bindings[i].action)&&(text.rfind("/user/hand/left/",0)==0||text.rfind("/user/hand/right/",0)==0),ErrorHandleInvalid,"binding path "+text);if(paths[info->profile]=="/interaction_profiles/oculus/touch_controller")bound[info->bindings[i].action].insert(text);}return Success;}
Result __stdcall attach(Session,const ActionSetsAttachInfo* info){NEED(!attached&&info->count==1&&info->sets[0]==theSet,ErrorCallOrderInvalid,"attach");attached=true;push(make<Base>(Type::EventInteractionProfileChanged));return Success;}
Result __stdcall sync(Session,const ActionsSyncInfo* info){NEED(attached&&info->count==1,ErrorCallOrderInvalid,"sync before attach");if(state!=State::Focused)return SessionNotFocused;synced=true;return Success;}
bool isRight(Path p){return paths[p]=="/user/hand/right";}
#define ACTION(kind) NEED(synced,ErrorCallOrderInvalid,"action state before sync");NEED(actions.count(info->action)&&actions[info->action].second==kind&&paths.count(info->hand),ErrorHandleInvalid,"action type");const auto name=actions[info->action].first;out->active=1;(void)name
Result __stdcall boolean(Session,const ActionStateGetInfo* info,ActionStateBoolean* out){ACTION(ActionType::Boolean);out->value=0;return Success;}
Result __stdcall number(Session,const ActionStateGetInfo* info,ActionStateFloat* out){ACTION(ActionType::Float);out->value=name=="squeeze"&&isRight(info->hand)&&gripAt(frame)?1.f:0.f;return Success;}
Result __stdcall vector(Session,const ActionStateGetInfo* info,ActionStateVector2f* out){ACTION(ActionType::Vector2f);out->x=out->y=0;return Success;}
Result __stdcall poseState(Session,const ActionStateGetInfo* info,ActionStatePose* out){ACTION(ActionType::Pose);return Success;}
Result __stdcall profile(Session,Path,InteractionProfileState* out){Path p=0;toPath(theInstance,"/interaction_profiles/oculus/touch_controller",&p);out->profile=p;return Success;}
Result __stdcall haptic(Session,const HapticActionInfo* at,const HapticVibration* v){NEED(actions.count(at->action)&&actions[at->action].second==ActionType::Vibration&&v->type==Type::HapticVibration&&v->amplitude>0&&v->amplitude<=1,ErrorHandleInvalid,"vibration");char text[120];std::snprintf(text,sizeof(text),"vibrate %s %.2f at %d",isRight(at->hand)?"right":"left",v->amplitude,frame);say(text);return Success;}
Result __stdcall stopHaptic(Session,const HapticActionInfo*){return Success;}
Result __stdcall getProc(Instance,const char* name,VoidFunction* out){
#define ROW(text,f) if(!std::strcmp(name,"xr" text)){*out=reinterpret_cast<VoidFunction>(f);return Success;}
    ROW("EnumerateInstanceExtensionProperties",extensions) ROW("CreateInstance",createInstance) ROW("DestroyInstance",destroyInstance) ROW("GetInstanceProperties",instanceProperties) ROW("PollEvent",poll) ROW("GetSystem",getSystem) ROW("GetSystemProperties",systemProperties)
    ROW("EnumerateViewConfigurationViews",viewSizes) ROW("GetD3D12GraphicsRequirementsKHR",graphics) ROW("CreateSession",createSession) ROW("DestroySession",destroySession) ROW("BeginSession",beginSession) ROW("EndSession",endSession) ROW("EnumerateReferenceSpaces",referenceSpaces)
    ROW("CreateReferenceSpace",createSpace) ROW("CreateActionSpace",createActionSpace) ROW("LocateSpace",locateSpace) ROW("DestroySpace",destroySpace) ROW("EnumerateSwapchainFormats",formats) ROW("CreateSwapchain",createSwapchain) ROW("DestroySwapchain",destroySwapchain) ROW("EnumerateSwapchainImages",images)
    ROW("AcquireSwapchainImage",acquire) ROW("WaitSwapchainImage",waitImage) ROW("ReleaseSwapchainImage",releaseImage) ROW("WaitFrame",waitFrame) ROW("BeginFrame",beginFrame) ROW("EndFrame",endFrame) ROW("LocateViews",locateViews) ROW("StringToPath",toPath) ROW("PathToString",fromPath)
    ROW("CreateActionSet",createSet) ROW("CreateAction",createAction) ROW("SuggestInteractionProfileBindings",suggest) ROW("AttachSessionActionSets",attach) ROW("SyncActions",sync) ROW("GetActionStateBoolean",boolean) ROW("GetActionStateFloat",number) ROW("GetActionStateVector2f",vector) ROW("GetActionStatePose",poseState)
    ROW("GetCurrentInteractionProfile",profile) ROW("ApplyHapticFeedback",haptic) ROW("StopHapticFeedback",stopHaptic)
#undef ROW
    *out=nullptr;return bad(ErrorFunctionUnsupported,std::string("unknown function ")+name);
}
}
extern "C" __declspec(dllexport) Result __stdcall xrNegotiateLoaderRuntimeInterface(const NegotiateLoaderInfo* info,NegotiateRuntimeRequest* request){
    NEED(info->kind==1&&info->size==sizeof(NegotiateLoaderInfo)&&info->minInterface<=1&&info->maxInterface>=1&&info->minApi<=version(1,0,0)&&info->maxApi>=version(1,0,0)&&request->kind==3&&request->size==sizeof(NegotiateRuntimeRequest),ErrorHandleInvalid,"loader negotiation");request->interfaceVersion=1;request->api=version(1,0,0);request->getProc=getProc;return Success;
}
