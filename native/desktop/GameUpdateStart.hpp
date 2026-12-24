#pragma once
// Before a packaged game opens: apply a downloaded update (tools/game-update-boot.mjs) and watch the first start of the
// new version. When it ends with an error before it was confirmed, the previous version comes back and starts instead.
#include <windows.h>
#include <filesystem>
#include <fstream>
#include <string>
#include <nlohmann/json.hpp>

namespace hb::update {
namespace fs=std::filesystem;
inline std::wstring quoted(const fs::path& value){return L"\""+value.wstring()+L"\"";}
// Runs a program to its end. app is given separately, so a renamed .old program works too.
inline int run(const fs::path& app,std::wstring line,const fs::path& directory){
    STARTUPINFOW start{sizeof(start)};PROCESS_INFORMATION process{};
    if(!CreateProcessW(app.c_str(),line.data(),nullptr,nullptr,FALSE,CREATE_NO_WINDOW,nullptr,directory.c_str(),&start,&process))return -1;
    CloseHandle(process.hThread);WaitForSingleObject(process.hProcess,INFINITE);DWORD code=1;GetExitCodeProcess(process.hProcess,&code);CloseHandle(process.hProcess);return int(code);
}
inline bool onTrial(const fs::path& state){std::error_code error;return GetEnvironmentVariableW(L"HB_UPDATE_TRIAL",nullptr,0)>0&&fs::exists(state/L"Update"/L"rollback.json",error);}
inline HANDLE runningGame=nullptr; // held as long as this process lives
// True when the game already ran to its end as the new version (code: its exit code); false: start the game here.
inline bool start(const fs::path& root,const fs::path& self,const fs::path& node,const fs::path& state,int& code){
    std::error_code error;const auto script=root/L"tools"/L"game-update-boot.mjs";
    if(GetEnvironmentVariableW(L"HB_UPDATE_TRIAL",nullptr,0)||!fs::exists(script,error))return false;
    bool pending=fs::exists(state/L"Update"/L"ready.json",error);for(const auto& entry:fs::directory_iterator(root,error))if(entry.path().filename().wstring().rfind(L".hbpatch-",0)==0)pending=true;
    // Files stay as they are while another window of this game is open.
    const auto name=L"Local\\HBEngine.Game."+std::to_wstring(std::hash<std::wstring>{}(root.wstring()));runningGame=CreateMutexW(nullptr,FALSE,name.c_str());
    const bool again=GetEnvironmentVariableW(L"HB_RELAUNCH",nullptr,0)>0;SetEnvironmentVariableW(L"HB_RELAUNCH",nullptr);const auto wait=WaitForSingleObject(runningGame,again?5000:0);
    if(!pending||wait==WAIT_TIMEOUT||wait==WAIT_FAILED)return false;
    const auto arguments=L" --package "+quoted(root)+L" --state "+quoted(state);
    const int boot=run(node,quoted(node)+L" "+quoted(script)+arguments,root);if(boot==21){code=run(root/self.filename(),GetCommandLineW(),root);return true;}if(boot!=20)return false;
    SetEnvironmentVariableW(L"HB_UPDATE_TRIAL",L"1");code=run(root/self.filename(),GetCommandLineW(),root);SetEnvironmentVariableW(L"HB_UPDATE_TRIAL",nullptr);
    if(code==0||!fs::exists(state/L"Update"/L"rollback.json",error))return true;
    // With the old script engine and the copied scripts: nothing of the broken version is used.
    nlohmann::json back;{std::ifstream file(state/L"Update"/L"rollback.json");back=nlohmann::json::parse(file,nullptr,false);}if(!back.is_object())return true;
    const auto oldNode=fs::u8path(back.value("node",std::string())),oldScript=fs::u8path(back.value("script",std::string()));
    run(oldNode,quoted(oldNode)+L" "+quoted(oldScript)+arguments+L" --rollback",state);return false;
}
// The game asked to start again: same command line, after this window is gone.
inline void relaunch(const fs::path& root,const fs::path& self){SetEnvironmentVariableW(L"HB_UPDATE_TRIAL",nullptr);SetEnvironmentVariableW(L"HB_RELAUNCH",L"1");STARTUPINFOW start{sizeof(start)};PROCESS_INFORMATION process{};std::wstring line=GetCommandLineW();if(CreateProcessW((root/self.filename()).c_str(),line.data(),nullptr,nullptr,FALSE,0,nullptr,root.c_str(),&start,&process)){CloseHandle(process.hThread);CloseHandle(process.hProcess);}}
}
