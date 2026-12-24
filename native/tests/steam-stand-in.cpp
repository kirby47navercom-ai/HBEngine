// A small stand-in for steam_api64.dll, written for the engine's own checks (tools/check-platform-services.mjs). It holds
// no code or headers of Valve: functions carry the publicly documented names and remember calls in memory and in a log.
// Records are written as raw bytes, so a wrong structure in native/desktop/SteamPlatform.hpp shows up here.
//   HB_STANDIN_LOG   file that gets one line per call      HB_STANDIN_MODE  "noclient": Steam is not running, "restart", "locked": no score upload
#include <windows.h>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <deque>
#include <map>
#include <string>
#include <vector>
#define API extern "C" __declspec(dllexport)
using u64=std::uint64_t;using u32=std::uint32_t;using i32=std::int32_t;
static const u64 me=76561190000000001ull,friendId=76561190000000002ull,lobbyId=109775240000000007ull,otherLobby=109775240000000099ull;
static std::string mode(){char b[64]={};GetEnvironmentVariableA("HB_STANDIN_MODE",b,64);return b;}
static void note(const std::string& s){char f[1024]={};if(!GetEnvironmentVariableA("HB_STANDIN_LOG",f,1024))return;if(FILE* o=std::fopen(f,"ab")){std::fprintf(o,"%s\n",s.c_str());std::fclose(o);}}
struct Bytes:std::vector<unsigned char>{using vector::vector;template<class T>Bytes& at(std::size_t o,T v){if(size()<o+sizeof(T))resize(o+sizeof(T));std::memcpy(data()+o,&v,sizeof(T));return *this;}};
struct Item{i32 id;Bytes data;};static std::deque<Item> queue;static Item current;static std::map<u64,Item> results;static u64 nextCall=100;static int slot=1;
static void push(i32 id,Bytes data){queue.push_back({id,std::move(data)});}
static u64 answer(i32 id,Bytes data){const u64 call=nextCall++;push(703,Bytes().at(0,call).at(8,id).at(12,u32(data.size())));results[call]={id,std::move(data)};return call;}
static std::map<std::string,bool> achievements{{"FIRST",false},{"KILLER",false},{"OLD",true}};static std::map<std::string,i32> stats{{"kills",0}};
static std::map<std::string,std::vector<char>> files;static std::map<std::string,std::string> lobbyData;static bool inLobby=false;static i32 best=100;
struct Interface{const char* name;};static Interface users{"user"},friends{"friends"},userStats{"stats"},utils{"utils"},apps{"apps"},storage{"storage"},matchmaking{"matchmaking"};
static bool is(void* p,Interface& i){const bool ok=p==&i;if(!ok)note(std::string("WRONG INTERFACE ")+i.name);return ok;}
API int SteamAPI_InitFlat(char* message){char app[32]={};GetEnvironmentVariableA("SteamAppId",app,32);note(std::string("init ")+app);if(mode()=="noclient"){std::strcpy(message,"stand-in: no client");return 2;}return 0;}
API bool SteamAPI_RestartAppIfNecessary(u32 app){note("restart "+std::to_string(app));return mode()=="restart";}
API void SteamAPI_Shutdown(){note("shutdown");}
API void SteamAPI_ManualDispatch_Init(){note("manual");}
API i32 SteamAPI_GetHSteamPipe(){return 7;}
API void SteamAPI_ManualDispatch_RunFrame(i32 pipe){if(pipe!=7)note("WRONG PIPE");}
API bool SteamAPI_ManualDispatch_GetNextCallback(i32,void* out){if(queue.empty())return false;current=std::move(queue.front());queue.pop_front();auto* at=static_cast<unsigned char*>(out);const i32 user=1,size=i32(current.data.size());void* data=current.data.data();std::memcpy(at,&user,4);std::memcpy(at+4,&current.id,4);std::memcpy(at+8,&data,8);std::memcpy(at+16,&size,4);return true;}
API void SteamAPI_ManualDispatch_FreeLastCallback(i32){current={};}
API bool SteamAPI_ManualDispatch_GetAPICallResult(i32,u64 call,void* out,int size,int id,bool* failed){const auto at=results.find(call);if(at==results.end()||at->second.id!=id||size!=int(at->second.data.size())){note("WRONG RESULT");return false;}std::memcpy(out,at->second.data.data(),size);*failed=false;results.erase(at);return true;}
API void* SteamAPI_SteamUser_v023(){return &users;}
API void* SteamAPI_SteamFriends_v018(){return &friends;}
API void* SteamAPI_SteamUserStats_v013(){return &userStats;}
API void* SteamAPI_SteamUtils_v010(){return &utils;}
API void* SteamAPI_SteamApps_v008(){return &apps;}
API void* SteamAPI_SteamRemoteStorage_v016(){return &storage;}
API void* SteamAPI_SteamMatchmaking_v009(){return &matchmaking;}
API u64 SteamAPI_ISteamUser_GetSteamID(void* p){return is(p,users)?me:0;}
API const char* SteamAPI_ISteamFriends_GetPersonaName(void* p){return is(p,friends)?"\xEA\xB0\x80\xEB\x82\x98 Tester":"";}
API const char* SteamAPI_ISteamFriends_GetFriendPersonaName(void* p,u64 id){return !is(p,friends)?"":id==friendId?"Rival":"Unknown";}
API bool SteamAPI_ISteamFriends_SetRichPresence(void* p,const char* k,const char* v){note(std::string("presence ")+k+"="+v);return is(p,friends);}
API void SteamAPI_ISteamFriends_ClearRichPresence(void* p){is(p,friends);note("presence clear");}
API void SteamAPI_ISteamFriends_ActivateGameOverlay(void* p,const char* page){is(p,friends);note(std::string("overlay ")+page);push(331,Bytes().at(0,(unsigned char)1).at(4,u32(0)).at(8,u32(0)));push(331,Bytes().at(0,(unsigned char)0).at(4,u32(0)).at(8,u32(0)));}
API void SteamAPI_ISteamFriends_ActivateGameOverlayInviteDialog(void* p,u64 lobby){is(p,friends);note("invite "+std::to_string(lobby));push(333,Bytes().at(0,otherLobby).at(8,friendId));}
API bool SteamAPI_ISteamUtils_IsOverlayEnabled(void* p){return is(p,utils);}
API const char* SteamAPI_ISteamApps_GetCurrentGameLanguage(void* p){return is(p,apps)?"koreana":"";}
API bool SteamAPI_ISteamApps_BIsDlcInstalled(void* p,u32 app){return is(p,apps)&&app==481;}
API bool SteamAPI_ISteamUserStats_GetAchievement(void* p,const char* n,bool* got){const auto at=achievements.find(n);if(!is(p,userStats)||at==achievements.end())return false;*got=at->second;return true;}
API bool SteamAPI_ISteamUserStats_SetAchievement(void* p,const char* n){note(std::string("unlock ")+n);if(!is(p,userStats)||!achievements.count(n))return false;achievements[n]=true;return true;}
API bool SteamAPI_ISteamUserStats_GetStatInt32(void* p,const char* n,i32* v){const auto at=stats.find(n);if(!is(p,userStats)||at==stats.end())return false;*v=at->second;return true;}
API bool SteamAPI_ISteamUserStats_GetStatFloat(void*,const char*,float*){return false;}
API bool SteamAPI_ISteamUserStats_SetStatInt32(void* p,const char* n,i32 v){note(std::string("stat ")+n+"="+std::to_string(v));if(!is(p,userStats)||!stats.count(n))return false;stats[n]=v;return true;}
API bool SteamAPI_ISteamUserStats_SetStatFloat(void*,const char*,float){return false;}
API bool SteamAPI_ISteamUserStats_StoreStats(void* p){note("store");return is(p,userStats);}
API bool SteamAPI_ISteamUserStats_ResetAllStats(void* p,bool all){note(all?"reset all":"reset");return is(p,userStats);}
API u64 SteamAPI_ISteamUserStats_FindOrCreateLeaderboard(void* p,const char* n,int order,int display){is(p,userStats);note(std::string("board ")+n+" "+std::to_string(order)+" "+std::to_string(display));return answer(1104,Bytes().at(0,u64(55)).at(8,(unsigned char)1).at(12,u32(0)));}
API u64 SteamAPI_ISteamUserStats_UploadLeaderboardScore(void* p,u64 board,int method,i32 score,const i32* details,int count){is(p,userStats);note("score "+std::to_string(board)+" "+std::to_string(method)+" "+std::to_string(score)+(details||count?" details":""));const bool ok=mode()!="locked",up=score>best;if(ok&&up)best=score;return answer(1106,Bytes().at(0,(unsigned char)ok).at(8,board).at(16,score).at(20,(unsigned char)up).at(24,i32(2)).at(28,i32(5)));}
API u64 SteamAPI_ISteamUserStats_DownloadLeaderboardEntries(void* p,u64 board,int request,int first,int last){is(p,userStats);note("rows "+std::to_string(request)+" "+std::to_string(first)+" "+std::to_string(last));return answer(1105,Bytes().at(0,board).at(8,u64(77)).at(16,i32(2)).at(20,u32(0)));}
API bool SteamAPI_ISteamUserStats_GetDownloadedLeaderboardEntry(void* p,u64 entries,int index,void* out,i32*,int){if(!is(p,userStats)||entries!=77||index>1)return false;Bytes row=Bytes().at(0,index?me:friendId).at(8,i32(index+1)).at(12,index?best:i32(900)).at(16,i32(0)).at(24,u64(0));std::memcpy(out,row.data(),32);return true;}
API bool SteamAPI_ISteamRemoteStorage_FileWrite(void* p,const char* n,const void* d,i32 size){is(p,storage);note(std::string("cloud write ")+n);files[n].assign(static_cast<const char*>(d),static_cast<const char*>(d)+size);return true;}
API bool SteamAPI_ISteamRemoteStorage_FileExists(void* p,const char* n){return is(p,storage)&&files.count(n);}
API i32 SteamAPI_ISteamRemoteStorage_GetFileSize(void*,const char* n){return i32(files[n].size());}
API i32 SteamAPI_ISteamRemoteStorage_FileRead(void*,const char* n,void* out,i32 size){std::memcpy(out,files[n].data(),size);return size;}
API bool SteamAPI_ISteamRemoteStorage_FileDelete(void*,const char* n){return files.erase(n)>0;}
API i32 SteamAPI_ISteamRemoteStorage_GetFileCount(void*){return i32(files.size());}
API const char* SteamAPI_ISteamRemoteStorage_GetFileNameAndSize(void*,int i,i32* size){auto at=files.begin();std::advance(at,i);*size=i32(at->second.size());return at->first.c_str();}
API u64 SteamAPI_ISteamMatchmaking_CreateLobby(void* p,int type,int max){is(p,matchmaking);note("lobby create "+std::to_string(type)+" "+std::to_string(max));inLobby=true;push(504,Bytes().at(0,lobbyId).at(8,u32(0)).at(12,(unsigned char)0).at(16,u32(1)).at(20,u32(0)));return answer(513,Bytes().at(0,i32(1)).at(8,lobbyId));}
API u64 SteamAPI_ISteamMatchmaking_JoinLobby(void* p,u64 id){is(p,matchmaking);note("lobby join "+std::to_string(id));return answer(504,Bytes().at(0,id).at(8,u32(0)).at(12,(unsigned char)0).at(16,u32(id==otherLobby?4:1)).at(20,u32(0)));}
API void SteamAPI_ISteamMatchmaking_LeaveLobby(void* p,u64 id){is(p,matchmaking);note("lobby leave "+std::to_string(id));inLobby=false;}
API u64 SteamAPI_ISteamMatchmaking_RequestLobbyList(void* p){is(p,matchmaking);note("lobby list");return answer(510,Bytes().at(0,u32(1)));}
API void SteamAPI_ISteamMatchmaking_AddRequestLobbyListStringFilter(void*,const char* k,const char* v,int c){note(std::string("filter ")+k+"="+v+" "+std::to_string(c));}
API void SteamAPI_ISteamMatchmaking_AddRequestLobbyListResultCountFilter(void*,int n){note("limit "+std::to_string(n));}
API u64 SteamAPI_ISteamMatchmaking_GetLobbyByIndex(void*,int){return otherLobby;}
// Networking messages: the friend in the lobby answers the first greeting with a session hello and the welcome with a
// message that is no player's, so records and bytes pass through the real reading and writing code in both directions.
static Interface networking{"networking"};static std::deque<std::vector<unsigned char>> mail;
API void* SteamAPI_SteamNetworkingMessages_SteamAPI_v002(){return &networking;}
API int SteamAPI_ISteamNetworkingMessages_SendMessageToUser(void* p,const void* to,const void* data,u32 size,int flags,int channel){i32 type=0,length=0;u64 user=0;const auto* at=static_cast<const unsigned char*>(to),*bytes=static_cast<const unsigned char*>(data);std::memcpy(&type,at,4);std::memcpy(&length,at+4,4);std::memcpy(&user,at+8,8);
  if(!is(p,networking)||type!=16||length!=8||user!=friendId||channel||size<5||(flags!=0&&flags!=8)){note("WRONG MESSAGE");return 8;}note("net "+std::to_string(int(bytes[0]))+" "+std::to_string(size)+" "+std::to_string(flags));
  static bool said=false;if(!said){said=true;mail.push_back({3,77,0,0,0});}else if(bytes[0]==4)mail.push_back({2,77,0,0,0,'b','a','d'});return 1;}
API int SteamAPI_ISteamNetworkingMessages_ReceiveMessagesOnChannel(void* p,int channel,void** out,int max){int count=0;while(is(p,networking)&&!channel&&!mail.empty()&&count<max){auto* body=new std::vector<unsigned char>(std::move(mail.front()));mail.pop_front();auto* row=new unsigned char[256]();const void* data=body->data();const i32 size=i32(body->size()),type=16,length=8;std::memcpy(row,&data,8);std::memcpy(row+8,&size,4);std::memcpy(row+16,&type,4);std::memcpy(row+20,&length,4);std::memcpy(row+24,&friendId,8);std::memcpy(row+200,&body,8);out[count++]=row;}return count;}
API void SteamAPI_SteamNetworkingMessage_t_Release(void* message){auto* row=static_cast<unsigned char*>(message);std::vector<unsigned char>* body=nullptr;std::memcpy(&body,row+200,8);delete body;delete[] row;static int released=0;note("net released "+std::to_string(++released));}
API bool SteamAPI_ISteamNetworkingMessages_CloseSessionWithUser(void* p,const void* to){u64 user=0;std::memcpy(&user,static_cast<const unsigned char*>(to)+8,8);note("net close "+std::to_string(user));return is(p,networking);}
API int SteamAPI_ISteamMatchmaking_GetNumLobbyMembers(void*,u64){return 2;}
API u64 SteamAPI_ISteamMatchmaking_GetLobbyMemberByIndex(void*,u64,int i){return i?friendId:me;}
API int SteamAPI_ISteamMatchmaking_GetLobbyMemberLimit(void*,u64){return 4;}
API u64 SteamAPI_ISteamMatchmaking_GetLobbyOwner(void*,u64){return me;}
API int SteamAPI_ISteamMatchmaking_GetLobbyDataCount(void*,u64){return int(lobbyData.size());}
API bool SteamAPI_ISteamMatchmaking_GetLobbyDataByIndex(void*,u64,int i,char* k,int ks,char* v,int vs){auto at=lobbyData.begin();std::advance(at,i);std::snprintf(k,ks,"%s",at->first.c_str());std::snprintf(v,vs,"%s",at->second.c_str());return true;}
API bool SteamAPI_ISteamMatchmaking_SetLobbyData(void* p,u64 id,const char* k,const char* v){is(p,matchmaking);note(std::string("lobby data ")+k+"="+v);lobbyData[k]=v;push(505,Bytes().at(0,id).at(8,id).at(16,(unsigned char)1).at(20,u32(0)));return true;}
