// Loaded into the bundled node.exe. libuv before 1.53 calls RtlGetVersion for every TCP connection without setting
// dwOSVersionInfoSize; when the leftover stack value happens to be 284, 292 or 300, Windows writes past the structure and
// the process dies with 0xC0000409 (about 1 in 600 TLS connections). libuv keeps the function in a plain variable, so it is
// replaced by one that sets the size first. A node.exe without that call sequence is left alone.
#include <windows.h>
#include <cstring>
using Version=LONG(WINAPI*)(OSVERSIONINFOW*);
static Version original=nullptr;
static int state=0; // 0: call sequence not found, 1: guarded
static LONG WINAPI guarded(OSVERSIONINFOW* info){info->dwOSVersionInfoSize=sizeof(*info);return original(info);}
static void guard(){
    auto* base=reinterpret_cast<BYTE*>(GetModuleHandleW(nullptr));
    auto* nt=reinterpret_cast<IMAGE_NT_HEADERS*>(base+reinterpret_cast<IMAGE_DOS_HEADER*>(base)->e_lfanew);
    const auto real=reinterpret_cast<Version>(reinterpret_cast<void*>(GetProcAddress(GetModuleHandleW(L"ntdll.dll"),"RtlGetVersion")));
    BYTE *from=nullptr,*to=nullptr;auto* section=IMAGE_FIRST_SECTION(nt);
    for(int i=0;i<nt->FileHeader.NumberOfSections;i++)if(!std::memcmp(section[i].Name,".text",6)){from=base+section[i].VirtualAddress;to=from+section[i].Misc.VirtualSize;}
    // mov rax,[rip+pointer]; test rax,rax; je ...; lea rcx,[rsp+...]; call rax; cmp dword [rsp+...],10
    for(auto* p=from;real&&p&&p+37<to;p++){
        p=static_cast<BYTE*>(std::memchr(p,0x48,size_t(to-37-p)));if(!p)break;
        if(p[1]!=0x8b||p[2]!=0x05||p[7]!=0x48||p[8]!=0x85||p[9]!=0xc0||p[10]!=0x0f||p[11]!=0x84||p[16]!=0x48||p[17]!=0x8d||p[18]!=0x8c||p[19]!=0x24||p[24]!=0xff||p[25]!=0xd0||p[26]!=0x83||p[27]!=0xbc||p[28]!=0x24||p[33]!=0x0a)continue;
        LONG offset;std::memcpy(&offset,p+3,4);auto** pointer=reinterpret_cast<Version*>(p+7+offset);MEMORY_BASIC_INFORMATION page{};
        if(!VirtualQuery(pointer,&page,sizeof(page))||page.State!=MEM_COMMIT||!(page.Protect&(PAGE_READWRITE|PAGE_WRITECOPY))||*pointer!=real)continue;
        original=real;*pointer=guarded;state=1;return;
    }
}
extern "C" __declspec(dllexport) void* napi_register_module_v1(void* env,void* exports){
    static bool once=false;if(!once){once=true;guard();}
    // The result is readable from JavaScript as { guarded: 0 | 1 }.
    using Int=int(*)(void*,int,void**);using Set=int(*)(void*,void*,const char*,void*);void* value=nullptr;const auto node=GetModuleHandleW(nullptr);
    const auto make=reinterpret_cast<Int>(reinterpret_cast<void*>(GetProcAddress(node,"napi_create_int32")));const auto set=reinterpret_cast<Set>(reinterpret_cast<void*>(GetProcAddress(node,"napi_set_named_property")));
    if(make&&set&&!make(env,state,&value))set(env,exports,"guarded",value);
    return exports;
}
BOOL WINAPI DllMain(HINSTANCE self,DWORD reason,void*){if(reason==DLL_PROCESS_ATTACH)DisableThreadLibraryCalls(self);return TRUE;}
