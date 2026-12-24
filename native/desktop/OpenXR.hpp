#ifndef HBENGINE_OPENXR_HPP
#define HBENGINE_OPENXR_HPP
// The part of the OpenXR 1.0 binary interface that HBEngine uses, written from the public specification of the Khronos Group
// (https://registry.khronos.org/OpenXR/specs/1.0/html/xrspec.html). No Khronos file is copied. The specification's own headers
// are "Apache-2.0 OR MIT"; names, values and struct layouts here follow them so that any conformant runtime can be called.
#include <d3d12.h>
#include <cstdint>
namespace hb::xr {
using Result=std::int32_t;using Bool=std::uint32_t;using Time=std::int64_t;using Flags=std::uint64_t;using Path=std::uint64_t;using Id=std::uint64_t;
using Instance=struct InstanceT*;using Session=struct SessionT*;using Space=struct SpaceT*;using Swapchain=struct SwapchainT*;using ActionSet=struct ActionSetT*;using Action=struct ActionT*;
constexpr Time noDuration=0,infinite=0x7fffffffffffffffLL;
constexpr std::uint64_t version(std::uint64_t major,std::uint64_t minor,std::uint64_t patch){return major<<48|minor<<32|patch;}
enum : Result {Success=0,TimeoutExpired=1,SessionLossPending=3,EventUnavailable=4,SessionNotFocused=8,FrameDiscarded=9,ErrorFunctionUnsupported=-7,ErrorExtensionNotPresent=-9,ErrorSizeInsufficient=-11,ErrorHandleInvalid=-12,
    ErrorInstanceLost=-13,ErrorSessionRunning=-14,ErrorSessionNotRunning=-16,ErrorSessionLost=-17,ErrorSwapchainFormatUnsupported=-26,ErrorSessionNotReady=-28,ErrorReferenceSpaceUnsupported=-31,ErrorFormFactorUnavailable=-35,ErrorCallOrderInvalid=-37,ErrorPoseInvalid=-39,ErrorRuntimeUnavailable=-51};
enum class Type : std::int32_t {ExtensionProperties=2,InstanceCreateInfo=3,SystemGetInfo=4,SystemProperties=5,ViewLocateInfo=6,View=7,SessionCreateInfo=8,SwapchainCreateInfo=9,SessionBeginInfo=10,ViewState=11,FrameEndInfo=12,HapticVibration=13,EventBuffer=16,
    EventInstanceLossPending=17,EventSessionStateChanged=18,ActionStateBoolean=23,ActionStateFloat=24,ActionStateVector2f=25,ActionStatePose=27,ActionSetCreateInfo=28,ActionCreateInfo=29,InstanceProperties=32,FrameWaitInfo=33,LayerProjection=35,
    ReferenceSpaceCreateInfo=37,ActionSpaceCreateInfo=38,EventReferenceSpaceChange=40,ViewConfigurationView=41,SpaceLocation=42,SpaceVelocity=43,FrameState=44,FrameBeginInfo=46,LayerProjectionView=48,SuggestedBinding=51,EventInteractionProfileChanged=52,
    InteractionProfileState=53,ImageAcquireInfo=55,ImageWaitInfo=56,ImageReleaseInfo=57,ActionStateGetInfo=58,HapticActionInfo=59,ActionSetsAttachInfo=60,ActionsSyncInfo=61,LayerDepthInfo=1000010000,GraphicsBindingD3D12=1000028000,SwapchainImageD3D12=1000028001,GraphicsRequirementsD3D12=1000028002};
enum class State : std::int32_t {Unknown,Idle,Ready,Synchronized,Visible,Focused,Stopping,LossPending,Exiting};
enum class ActionType : std::int32_t {Boolean=1,Float=2,Vector2f=3,Pose=4,Vibration=100};
enum class Reference : std::int32_t {View=1,Local=2,Stage=3};
constexpr std::int32_t headMounted=1,primaryStereo=2,blendOpaque=1;
constexpr Flags useColor=1,useDepth=2,useTransferDst=0x10,useSampled=0x20,orientationValid=1,positionValid=2,positionTracked=8;
struct Quat {float x=0,y=0,z=0,w=1;};struct Vec3 {float x=0,y=0,z=0;};struct Pose {Quat q;Vec3 p;};struct Fov {float left=0,right=0,up=0,down=0;};
struct Base {Type type{};void* next=nullptr;};
struct ExtensionProperties : Base {char name[128]{};std::uint32_t revision=0;};
struct ApplicationInfo {char name[128]{};std::uint32_t version=0;char engine[128]{};std::uint32_t engineVersion=0;std::uint64_t api=0;};
struct InstanceCreateInfo : Base {Flags flags=0;ApplicationInfo application;std::uint32_t layerCount=0;const char* const* layers=nullptr;std::uint32_t extensionCount=0;const char* const* extensions=nullptr;};
struct InstanceProperties : Base {std::uint64_t version=0;char name[128]{};};
struct SystemGetInfo : Base {std::int32_t formFactor=headMounted;};
struct SystemProperties : Base {Id system=0;std::uint32_t vendor=0;char name[256]{};std::uint32_t maxHeight=0,maxWidth=0,maxLayers=0;Bool orientation=0,position=0;};
struct ViewConfigurationView : Base {std::uint32_t width=0,maxWidth=0,height=0,maxHeight=0,samples=0,maxSamples=0;};
struct GraphicsRequirements : Base {LUID adapter{};D3D_FEATURE_LEVEL level{};};
struct GraphicsBinding : Base {ID3D12Device* device=nullptr;ID3D12CommandQueue* queue=nullptr;};
struct SessionCreateInfo : Base {Flags flags=0;Id system=0;};
struct SessionBeginInfo : Base {std::int32_t views=primaryStereo;};
struct ReferenceSpaceCreateInfo : Base {Reference reference{};Pose pose;};
struct ActionSpaceCreateInfo : Base {Action action=nullptr;Path hand=0;Pose pose;};
struct SpaceLocation : Base {Flags flags=0;Pose pose;};
struct SpaceVelocity : Base {Flags flags=0;Vec3 linear,angular;};
struct SwapchainCreateInfo : Base {Flags flags=0,usage=0;std::int64_t format=0;std::uint32_t samples=1,width=0,height=0,faces=1,layers=1,mips=1;};
struct SwapchainImage : Base {ID3D12Resource* texture=nullptr;};
struct ImageWaitInfo : Base {Time timeout=infinite;};
struct FrameState : Base {Time displayTime=0,period=0;Bool shouldRender=0;};
struct ViewLocateInfo : Base {std::int32_t views=primaryStereo;Time time=0;Space space=nullptr;};
struct ViewState : Base {Flags flags=0;};
struct View : Base {Pose pose;Fov fov;};
struct SubImage {Swapchain swapchain=nullptr;std::int32_t x=0,y=0,width=0,height=0;std::uint32_t layer=0;};
struct LayerDepthInfo : Base {SubImage image;float minDepth=0,maxDepth=1,nearZ=0,farZ=0;};
struct LayerProjectionView : Base {Pose pose;Fov fov;SubImage image;};
struct LayerProjection : Base {Flags flags=0;Space space=nullptr;std::uint32_t count=0;const LayerProjectionView* views=nullptr;};
struct FrameEndInfo : Base {Time displayTime=0;std::int32_t blend=blendOpaque;std::uint32_t count=0;const Base* const* layers=nullptr;};
struct EventBuffer : Base {unsigned char data[4000]{};};
struct EventState : Base {Session session=nullptr;State state{};Time time=0;};
struct EventSpaceChange : Base {Session session=nullptr;Reference reference{};Time time=0;Bool poseValid=0;Pose pose;};
struct ActionSetCreateInfo : Base {char name[64]{};char label[128]{};std::uint32_t priority=0;};
struct ActionCreateInfo : Base {char name[64]{};ActionType kind{};std::uint32_t handCount=0;const Path* hands=nullptr;char label[128]{};};
struct Binding {Action action;Path path;};
struct SuggestedBinding : Base {Path profile=0;std::uint32_t count=0;const Binding* bindings=nullptr;};
struct ActionSetsAttachInfo : Base {std::uint32_t count=0;const ActionSet* sets=nullptr;};
struct ActiveActionSet {ActionSet set;Path hand;};
struct ActionsSyncInfo : Base {std::uint32_t count=0;const ActiveActionSet* sets=nullptr;};
struct ActionStateGetInfo : Base {Action action=nullptr;Path hand=0;};
struct ActionStateBoolean : Base {Bool value=0,changed=0;Time time=0;Bool active=0;};
struct ActionStateFloat : Base {float value=0;Bool changed=0;Time time=0;Bool active=0;};
struct ActionStateVector2f : Base {float x=0,y=0;Bool changed=0;Time time=0;Bool active=0;};
struct ActionStatePose : Base {Bool active=0;};
struct InteractionProfileState : Base {Path profile=0;};
struct HapticActionInfo : Base {Action action=nullptr;Path hand=0;};
struct HapticVibration : Base {Time duration=0;float frequency=0,amplitude=0;};
template<class T> T make(Type type,void* next=nullptr){T value{};value.type=type;value.next=next;return value;}
static_assert(sizeof(Base)==16&&sizeof(SwapchainCreateInfo)==64&&sizeof(View)==64&&sizeof(LayerProjectionView)==96&&sizeof(FrameEndInfo)==40&&sizeof(EventBuffer)==4016&&sizeof(ActionStateFloat)==40&&sizeof(InstanceCreateInfo)==328,"OpenXR struct layout");
using VoidFunction=void(__stdcall*)();using GetProc=Result(__stdcall*)(Instance,const char*,VoidFunction*);
// Every function called, in the order of the X-macro: name and parameters.
#define HB_XR_GLOBAL_FUNCTIONS(X) \
    X(EnumerateInstanceExtensionProperties,(const char*,std::uint32_t,std::uint32_t*,ExtensionProperties*)) \
    X(CreateInstance,(const InstanceCreateInfo*,Instance*))
#define HB_XR_FUNCTIONS(X) \
    X(DestroyInstance,(Instance)) X(GetInstanceProperties,(Instance,InstanceProperties*)) X(PollEvent,(Instance,EventBuffer*)) \
    X(GetSystem,(Instance,const SystemGetInfo*,Id*)) X(GetSystemProperties,(Instance,Id,SystemProperties*)) \
    X(EnumerateViewConfigurationViews,(Instance,Id,std::int32_t,std::uint32_t,std::uint32_t*,ViewConfigurationView*)) \
    X(GetD3D12GraphicsRequirementsKHR,(Instance,Id,GraphicsRequirements*)) \
    X(CreateSession,(Instance,const SessionCreateInfo*,Session*)) X(DestroySession,(Session)) X(BeginSession,(Session,const SessionBeginInfo*)) X(EndSession,(Session)) \
    X(EnumerateReferenceSpaces,(Session,std::uint32_t,std::uint32_t*,Reference*)) X(CreateReferenceSpace,(Session,const ReferenceSpaceCreateInfo*,Space*)) \
    X(CreateActionSpace,(Session,const ActionSpaceCreateInfo*,Space*)) X(LocateSpace,(Space,Space,Time,SpaceLocation*)) X(DestroySpace,(Space)) \
    X(EnumerateSwapchainFormats,(Session,std::uint32_t,std::uint32_t*,std::int64_t*)) X(CreateSwapchain,(Session,const SwapchainCreateInfo*,Swapchain*)) X(DestroySwapchain,(Swapchain)) \
    X(EnumerateSwapchainImages,(Swapchain,std::uint32_t,std::uint32_t*,SwapchainImage*)) X(AcquireSwapchainImage,(Swapchain,const Base*,std::uint32_t*)) \
    X(WaitSwapchainImage,(Swapchain,const ImageWaitInfo*)) X(ReleaseSwapchainImage,(Swapchain,const Base*)) \
    X(WaitFrame,(Session,const Base*,FrameState*)) X(BeginFrame,(Session,const Base*)) X(EndFrame,(Session,const FrameEndInfo*)) \
    X(LocateViews,(Session,const ViewLocateInfo*,ViewState*,std::uint32_t,std::uint32_t*,View*)) \
    X(StringToPath,(Instance,const char*,Path*)) X(PathToString,(Instance,Path,std::uint32_t,std::uint32_t*,char*)) \
    X(CreateActionSet,(Instance,const ActionSetCreateInfo*,ActionSet*)) X(CreateAction,(ActionSet,const ActionCreateInfo*,Action*)) \
    X(SuggestInteractionProfileBindings,(Instance,const SuggestedBinding*)) X(AttachSessionActionSets,(Session,const ActionSetsAttachInfo*)) X(SyncActions,(Session,const ActionsSyncInfo*)) \
    X(GetActionStateBoolean,(Session,const ActionStateGetInfo*,ActionStateBoolean*)) X(GetActionStateFloat,(Session,const ActionStateGetInfo*,ActionStateFloat*)) \
    X(GetActionStateVector2f,(Session,const ActionStateGetInfo*,ActionStateVector2f*)) X(GetActionStatePose,(Session,const ActionStateGetInfo*,ActionStatePose*)) \
    X(GetCurrentInteractionProfile,(Session,Path,InteractionProfileState*)) X(ApplyHapticFeedback,(Session,const HapticActionInfo*,const HapticVibration*)) X(StopHapticFeedback,(Session,const HapticActionInfo*))
struct Functions {
#define HB_XR_POINTER(name,parameters) Result(__stdcall* name)parameters=nullptr;
    HB_XR_GLOBAL_FUNCTIONS(HB_XR_POINTER) HB_XR_FUNCTIONS(HB_XR_POINTER)
#undef HB_XR_POINTER
};
// Loader and runtime agree on an interface version (runtime side of the loader specification).
struct NegotiateLoaderInfo {std::int32_t kind=1;std::uint32_t version=1;std::size_t size=sizeof(NegotiateLoaderInfo);std::uint32_t minInterface=1,maxInterface=1;std::uint64_t minApi=0,maxApi=0;};
struct NegotiateRuntimeRequest {std::int32_t kind=3;std::uint32_t version=1;std::size_t size=sizeof(NegotiateRuntimeRequest);std::uint32_t interfaceVersion=0;std::uint64_t api=0;GetProc getProc=nullptr;};
using Negotiate=Result(__stdcall*)(const NegotiateLoaderInfo*,NegotiateRuntimeRequest*);
}
#endif
