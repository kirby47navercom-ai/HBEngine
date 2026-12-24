#pragma once
// Process services of a game C++ module (editor Play, native games): a crash report the engine turns into function, file
// and line, and debugger notices. Included only by the module's own HBWorkerHost.cpp, so <windows.h> never meets game code.
#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <exception>
#include <typeinfo>

extern "C" IMAGE_DOS_HEADER __ImageBase;
namespace hb {
namespace worker_host {
inline void send(const char* text,int length){DWORD written=0;if(length>0)WriteFile(GetStdHandle(STD_OUTPUT_HANDLE),text,DWORD(length),&written,nullptr);}
// Frames inside this module, as offsets from its image base; other modules (system, compiler runtime) are skipped.
inline int frames(CONTEXT context,char* out,int size){
    const auto base=DWORD64(&__ImageBase),end=base+reinterpret_cast<IMAGE_NT_HEADERS64*>(base+DWORD64(__ImageBase.e_lfanew))->OptionalHeader.SizeOfImage;
    int used=0,count=0;
    for(int depth=0;depth<200&&count<48;++depth){
        if(context.Rip>=base&&context.Rip<end&&size-used>24){used+=std::snprintf(out+used,size_t(size-used),"%s%llu",count?",":"",static_cast<unsigned long long>(context.Rip-base-(depth?1:0)));++count;}
        DWORD64 image=0;const auto entry=context.Rip?RtlLookupFunctionEntry(context.Rip,&image,nullptr):nullptr;
        if(entry){void* handler=nullptr;DWORD64 frame=0;RtlVirtualUnwind(UNW_FLAG_NHANDLER,image,context.Rip,entry,&context,&handler,&frame,nullptr);}
        else{MEMORY_BASIC_INFORMATION memory{};if(!VirtualQuery(reinterpret_cast<void*>(context.Rsp),&memory,sizeof(memory))||memory.State!=MEM_COMMIT||(memory.Protect&(PAGE_NOACCESS|PAGE_GUARD)))break;context.Rip=*reinterpret_cast<DWORD64*>(context.Rsp);context.Rsp+=8;}
        if(!context.Rip)break;
    }
    return used;
}
inline void report(const char* kind,DWORD code,const char* access,DWORD64 address,const char* message,const CONTEXT& context){
    static LONG once=0;if(InterlockedExchange(&once,1))return;
    static char text[4096],stack[1400],safe[600];int length=0;
    for(;message&&*message&&length<500;++message){const auto c=static_cast<unsigned char>(*message);if(c<32||c=='"'||c=='\\')safe[length++]=' ';else safe[length++]=char(c);}
    safe[length]=0;frames(context,stack,sizeof(stack));
    send(text,std::snprintf(text,sizeof(text),"\nHB_CRASH\t{\"kind\":\"%s\",\"code\":%lu,\"access\":\"%s\",\"address\":\"0x%llx\",\"message\":\"%s\",\"frames\":[%s]}\n",kind,static_cast<unsigned long>(code),access,static_cast<unsigned long long>(address),safe,stack));
}
inline LONG WINAPI crashed(EXCEPTION_POINTERS* info){
    const auto& e=*info->ExceptionRecord;const bool access=e.ExceptionCode==EXCEPTION_ACCESS_VIOLATION&&e.NumberParameters>=2;
    report("exception",e.ExceptionCode,!access?"":e.ExceptionInformation[0]==0?"read":e.ExceptionInformation[0]==1?"write":"execute",access?e.ExceptionInformation[1]:0,"",*info->ContextRecord);
    return EXCEPTION_EXECUTE_HANDLER;
}
[[noreturn]] inline void ended(const char* kind,const char* message){CONTEXT context{};RtlCaptureContext(&context);report(kind,3,"",0,message,context);TerminateProcess(GetCurrentProcess(),3);std::abort();}
inline void terminated(){
    if(const auto current=std::current_exception()){try{std::rethrow_exception(current);}catch(const std::exception& e){ended("terminate",e.what());}catch(...){ended("terminate","unknown exception type");}}
    ended("terminate","");
}
inline void aborted(int){ended("abort","");}
}
void workerHostStart(){
    ULONG reserve=65536;SetThreadStackGuarantee(&reserve);// stack overflow still has room for the report
    SetErrorMode(SEM_FAILCRITICALERRORS|SEM_NOGPFAULTERRORBOX);
    SetUnhandledExceptionFilter(worker_host::crashed);std::set_terminate(worker_host::terminated);std::signal(SIGABRT,worker_host::aborted);
    // "Debug C++" starts Play with this wait, so breakpoints in the first call are hit.
    if(const char* wait=std::getenv("HB_CPP_DEBUG_WAIT"))if(const int seconds=std::atoi(wait);seconds>0&&!IsDebuggerPresent()){
        worker_host::send("HB_DEBUGGER\twait\n",17);
        for(int i=0;i<seconds*20&&!IsDebuggerPresent();++i)Sleep(50);
        worker_host::send("HB_DEBUGGER\tdone\n",17);
    }
}
// Called before each request: while a debugger is attached the engine does not limit the call's time.
void workerHostRequest(){if(IsDebuggerPresent())worker_host::send("HB_DEBUGGER\tattached\n",21);}
}
#else
namespace hb {void workerHostStart(){}void workerHostRequest(){}}
#endif
