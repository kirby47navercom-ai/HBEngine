#pragma once
// Steam for the game player, through the flat C functions of steam_api64.dll. The DLL belongs to Valve: it is loaded only
// when the developer has put it into the project (Platform/Steam), and nothing of the SDK is part of the engine. Only the
// functions called here are declared, by name, from Valve's public documentation. Without the DLL, the app id or a running
// client init() answers with the reason and the game goes on with the local platform (prototype/platform-local.js).
#include <windows.h>
#include <algorithm>
#include <cstdint>
#include <cstddef>
#include <cstdio>
#include <cstring>
#include <functional>
#include <map>
#include <stdexcept>
#include <string>
#include <vector>
#include <nlohmann/json.hpp>

class SteamPlatform {
    using Json=nlohmann::json;using Call=std::uint64_t;
    HMODULE library=nullptr;bool started=false;std::int32_t pipe=0;std::uint64_t user=0;
    void *users=nullptr,*friends=nullptr,*stats=nullptr,*utils=nullptr,*apps=nullptr,*storage=nullptr,*matchmaking=nullptr,*network=nullptr;
    std::map<std::string,std::uint64_t> boards;
    struct Pending{int callback=0;int bytes=0;std::function<void(const std::uint8_t*)> done;std::function<void(const std::string&)> failed;};
    std::map<Call,Pending> pending;std::function<void()> whenStats;ULONGLONG statsDeadline=0;

    // Records of the callbacks used, as documented for 64-bit Windows (8-byte packing).
    struct Message{std::int32_t user;std::int32_t callback;std::uint8_t* data;std::int32_t bytes;};
    struct CallCompleted{Call call;std::int32_t callback;std::uint32_t bytes;};
    struct BoardFound{std::uint64_t board;std::uint8_t found;};
    struct ScoresLoaded{std::uint64_t board,entries;std::int32_t count;};
    struct ScoreUploaded{std::uint8_t success;std::uint64_t board;std::int32_t score;std::uint8_t changed;std::int32_t rank,before;};
    struct BoardEntry{std::uint64_t user;std::int32_t rank,score,details;std::uint64_t attachment;};
    struct LobbyCreated{std::int32_t result;std::uint64_t lobby;};
    struct LobbyEntered{std::uint64_t lobby;std::uint32_t permissions;bool blocked;std::uint32_t response;};
    struct LobbyMember{std::uint64_t lobby,changed,by;std::uint32_t state;};
    struct LobbyChanged{std::uint64_t lobby,member;std::uint8_t ok;};
    struct LobbyWanted{std::uint64_t lobby,from;};
    static_assert(sizeof(Message)==24&&sizeof(CallCompleted)==16&&sizeof(ScoresLoaded)==24&&sizeof(ScoreUploaded)==32&&sizeof(BoardEntry)==32&&sizeof(LobbyCreated)==16&&sizeof(LobbyEntered)==24&&sizeof(LobbyMember)==32,"Steam record layout");

    // Multiplayer bytes: a peer is its Steam ID (type 16). Only the fields read here are named; the rest keeps the size.
#pragma pack(push,1)
    struct Identity{std::int32_t type=16,size=8;std::uint64_t user=0;std::uint8_t rest[120]={};};
#pragma pack(pop)
    struct Packet{const std::uint8_t* data;std::int32_t bytes;std::uint32_t connection;Identity from;};
    static_assert(sizeof(Identity)==136&&offsetof(Packet,from)==16,"Steam network record layout");
    static constexpr const char* digits="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    static std::string encode(const std::uint8_t* at,std::size_t size){std::string out;out.reserve((size+2)/3*4);for(std::size_t i=0;i<size;i+=3){const std::uint32_t v=std::uint32_t(at[i])<<16|(i+1<size?std::uint32_t(at[i+1])<<8:0)|(i+2<size?at[i+2]:0);out+=digits[v>>18];out+=digits[v>>12&63];out+=i+1<size?digits[v>>6&63]:'=';out+=i+2<size?digits[v&63]:'=';}return out;}
    static std::vector<std::uint8_t> decode(const std::string& text){std::vector<std::uint8_t> out;out.reserve(text.size()/4*3);std::uint32_t value=0;int bits=0;for(const char c:text){if(c=='=')break;const char* at=c?std::strchr(digits,c):nullptr;if(!at)throw std::runtime_error("Steam 메시지 형식을 확인하세요.");value=value<<6|std::uint32_t(at-digits);if((bits+=6)>=8){bits-=8;out.push_back(std::uint8_t(value>>bits));}}return out;}
    void receive(){
        Packet* rows[64]={};for(int round=0;round<16;round++){
            const int count=call<int>("SteamAPI_ISteamNetworkingMessages_ReceiveMessagesOnChannel",network,0,static_cast<void*>(rows),64);
            for(int i=0;i<count;i++){if(rows[i]->from.type==16&&rows[i]->bytes>0&&rows[i]->bytes<=524288)emit({{"type","netData"},{"from",std::to_string(rows[i]->from.user)},{"data",encode(rows[i]->data,std::size_t(rows[i]->bytes))}});call<void>("SteamAPI_SteamNetworkingMessage_t_Release",static_cast<void*>(rows[i]));}
            if(count<64)return;}
    }
    template<class T> T address(const char* name,bool optional=false){const auto at=GetProcAddress(library,name);if(!at&&!optional)throw std::runtime_error(std::string("steam_api64.dll에 필요한 기능이 없어요: ")+name+". 최신 Steamworks SDK의 파일로 바꿔 주세요.");return reinterpret_cast<T>(reinterpret_cast<void*>(at));}
    template<class R,class... A> R call(const char* name,A... values){return address<R(__cdecl*)(A...)>(name)(values...);}
    // Each SDK exports its interfaces with the version in the name; the one that is there is the right one.
    void* interfaceOf(const char* name){char full[96];for(int version=60;version>0;--version){std::snprintf(full,sizeof(full),"SteamAPI_Steam%s_v%03d",name,version);if(const auto get=address<void*(__cdecl*)()>(full,true))if(void* at=get())return at;}throw std::runtime_error(std::string("Steam 인터페이스를 열지 못했어요: ")+name);}
    static std::string text(const char* value){return value?value:"";}
    static std::uint64_t id(const Json& data,const char* key){const auto value=data.at(key).get<std::string>();if(value.empty()||value.size()>20||value.find_first_not_of("0123456789")!=std::string::npos)throw std::runtime_error("Steam ID 형식을 확인하세요: "+value);return std::stoull(value);}
    void need()const{if(!started)throw std::runtime_error("Steam에 연결되어 있지 않아요.");}
    void wait(Call handle,int callback,int bytes,std::function<void(const std::uint8_t*)> done,std::function<void(const std::string&)> failed){if(!handle){failed("Steam이 요청을 받지 않았어요. 로그인 상태를 확인해 주세요.");return;}pending[handle]={callback,bytes,std::move(done),std::move(failed)};}

    using Reply=std::function<void(Json)>;using Failure=std::function<void(const std::string&)>;
    void board(const Json& row,std::function<void(std::uint64_t)> done,Failure failed){
        const auto name=row.at("id").get<std::string>();const auto known=boards.find(name);if(known!=boards.end()){done(known->second);return;}
        const int order=row.value("order",std::string())=="ascending"?1:2,display=row.value("display",std::string())=="seconds"?2:row.value("display",std::string())=="milliseconds"?3:1;
        wait(call<Call>("SteamAPI_ISteamUserStats_FindOrCreateLeaderboard",stats,name.c_str(),order,display),1104,sizeof(BoardFound),[this,name,done](const std::uint8_t* at){const auto& found=*reinterpret_cast<const BoardFound*>(at);if(!found.found)throw std::runtime_error("Steam에서 순위표를 열지 못했어요: "+name);boards[name]=found.board;done(found.board);},failed);
    }
    Json lobbyRow(std::uint64_t lobby){
        Json data=Json::object();const int count=std::min(64,call<int>("SteamAPI_ISteamMatchmaking_GetLobbyDataCount",matchmaking,lobby));std::vector<char> key(256),value(8193);
        for(int i=0;i<count;i++)if(call<bool>("SteamAPI_ISteamMatchmaking_GetLobbyDataByIndex",matchmaking,lobby,i,key.data(),int(key.size()),value.data(),int(value.size())))data[text(key.data())]=text(value.data());
        return {{"id",std::to_string(lobby)},{"members",call<int>("SteamAPI_ISteamMatchmaking_GetNumLobbyMembers",matchmaking,lobby)},{"maxMembers",call<int>("SteamAPI_ISteamMatchmaking_GetLobbyMemberLimit",matchmaking,lobby)},{"data",data}};
    }
    Json lobbyState(std::uint64_t lobby){
        auto row=lobbyRow(lobby);const auto owner=call<std::uint64_t>("SteamAPI_ISteamMatchmaking_GetLobbyOwner",matchmaking,lobby);Json members=Json::array();const int count=std::min(250,row.at("members").get<int>());
        for(int i=0;i<count;i++){const auto member=call<std::uint64_t>("SteamAPI_ISteamMatchmaking_GetLobbyMemberByIndex",matchmaking,lobby,i);members.push_back({{"id",std::to_string(member)},{"name",name(member)}});}
        row["members"]=members;row["ownerId"]=std::to_string(owner);row["isOwner"]=owner==user;return row;
    }
    std::string name(std::uint64_t who){return text(who==user?call<const char*>("SteamAPI_ISteamFriends_GetPersonaName",friends):call<const char*>("SteamAPI_ISteamFriends_GetFriendPersonaName",friends,who));}

    Json connect(const Json& data){
        const auto app=data.value("appId",std::uint32_t(0));if(!app)return {{"ok",false},{"reason","Steam 앱 ID가 없어요. 배포 설정의 Steam 앱 ID를 채워 주세요."}};
        const auto file=std::filesystem::u8path(data.value("library",std::string()));std::error_code error;
        if(file.empty()||!std::filesystem::is_regular_file(file,error))return {{"ok",false},{"reason","steam_api64.dll이 없어요. 내려받은 Steamworks SDK의 redistributable_bin/win64/steam_api64.dll을 프로젝트의 Platform/Steam 폴더에 넣어 주세요."}};
        library=LoadLibraryExW(file.c_str(),nullptr,LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR|LOAD_LIBRARY_SEARCH_SYSTEM32);
        if(!library)return {{"ok",false},{"reason","steam_api64.dll을 읽지 못했어요(오류 "+std::to_string(GetLastError())+"). 64비트용 파일인지 확인해 주세요."}};
        // A copy started outside Steam is handed to the client, which starts it again.
        if(data.value("required",false)&&call<bool>("SteamAPI_RestartAppIfNecessary",app))return {{"ok",false},{"restart",true},{"reason","Steam이 게임을 다시 시작해요."}};
        const auto number=std::to_wstring(app);wchar_t old[2];if(!GetEnvironmentVariableW(L"SteamAppId",old,2)&&GetLastError()==ERROR_ENVVAR_NOT_FOUND){SetEnvironmentVariableW(L"SteamAppId",number.c_str());SetEnvironmentVariableW(L"SteamGameId",number.c_str());}
        int result=0;char message[1024]={};if(const auto init=address<int(__cdecl*)(char*)>("SteamAPI_InitFlat",true))result=init(message);
        else{auto old=address<bool(__cdecl*)()>("SteamAPI_InitSafe",true);if(!old)old=address<bool(__cdecl*)()>("SteamAPI_Init");result=old()?0:2;}
        message[1023]=0;
        if(result)return {{"ok",false},{"reason",(result==2?std::string("Steam이 실행 중이 아니에요. Steam을 켜고 로그인한 뒤 게임을 다시 시작해 주세요."):result==3?std::string("Steam 클라이언트가 오래됐어요. Steam을 업데이트해 주세요."):"Steam을 시작하지 못했어요. 이 계정이 앱 "+std::to_string(app)+"을 가지고 있는지 확인해 주세요.")+(message[0]?" ("+std::string(message)+")":"")}};
        started=true;call<void>("SteamAPI_ManualDispatch_Init");pipe=call<std::int32_t>("SteamAPI_GetHSteamPipe");
        users=interfaceOf("User");friends=interfaceOf("Friends");stats=interfaceOf("UserStats");utils=interfaceOf("Utils");apps=interfaceOf("Apps");storage=interfaceOf("RemoteStorage");matchmaking=interfaceOf("Matchmaking");
        user=call<std::uint64_t>("SteamAPI_ISteamUser_GetSteamID",users);
        return {{"ok",true},{"userId",std::to_string(user)},{"userName",name(user)},{"language",text(call<const char*>("SteamAPI_ISteamApps_GetCurrentGameLanguage",apps))},{"overlay",call<bool>("SteamAPI_ISteamUtils_IsOverlayEnabled",utils)}};
    }
    void event(const Message& message){
        const auto size=std::size_t(std::max(0,message.bytes));const auto lobbyEvent=[&](const char* type,std::uint64_t lobby){emit({{"type",type},{"lobbyId",std::to_string(lobby)}});};
        if(message.callback==703&&size>=sizeof(CallCompleted)){
            const auto done=*reinterpret_cast<const CallCompleted*>(message.data);const auto found=pending.find(done.call);if(found==pending.end())return;auto work=std::move(found->second);pending.erase(found);
            std::vector<std::uint64_t> bytes((std::max<std::size_t>(done.bytes,std::size_t(work.bytes))+7)/8+1);bool failed=false;
            if(done.callback!=work.callback||done.bytes>65536||!call<bool>("SteamAPI_ManualDispatch_GetAPICallResult",pipe,done.call,static_cast<void*>(bytes.data()),int(done.bytes),done.callback,&failed)||failed){work.failed("Steam 서버가 답하지 않았어요. 인터넷 연결을 확인해 주세요.");return;}
            try{work.done(reinterpret_cast<const std::uint8_t*>(bytes.data()));}catch(const std::exception& e){work.failed(e.what());}
        }else if(message.callback==1101){if(whenStats){auto next=std::move(whenStats);whenStats=nullptr;next();}}
        else if(message.callback==331&&size>=1)emit({{"type","overlay"},{"active",message.data[0]!=0}});
        else if(message.callback==333&&size>=sizeof(LobbyWanted))lobbyEvent("lobbyInvite",reinterpret_cast<const LobbyWanted*>(message.data)->lobby);
        else if(message.callback==504&&size>=20){const auto lobby=reinterpret_cast<const LobbyEntered*>(message.data);if(lobby->response==1)lobbyEvent("lobbyJoined",lobby->lobby);}
        else if(message.callback==505&&size>=17){const auto row=reinterpret_cast<const LobbyChanged*>(message.data);if(row->ok)lobbyEvent("lobbyData",row->lobby);}
        else if(message.callback==506&&size>=28){const auto row=reinterpret_cast<const LobbyMember*>(message.data);emit({{"type","lobbyMember"},{"lobbyId",std::to_string(row->lobby)},{"userId",std::to_string(row->changed)},{"userName",name(row->changed)},{"joined",(row->state&1)!=0}});}
    }
public:
    std::function<void(Json)> emit=[](Json){};
    ~SteamPlatform(){close();}
    void close(){pending.clear();whenStats=nullptr;if(started&&library)if(const auto stop=address<void(__cdecl*)()>("SteamAPI_Shutdown",true))stop();started=false;network=nullptr;if(library)FreeLibrary(library);library=nullptr;boards.clear();}
    bool active()const{return started;}
    // Called a few times a second and on every frame message; delivers answers and events.
    void pump(){
        if(!started)return;call<void>("SteamAPI_ManualDispatch_RunFrame",pipe);Message message{};
        while(started&&call<bool>("SteamAPI_ManualDispatch_GetNextCallback",pipe,static_cast<void*>(&message))){try{event(message);}catch(const std::exception&){}call<void>("SteamAPI_ManualDispatch_FreeLastCallback",pipe);}
        if(network)receive();
        if(whenStats&&GetTickCount64()>statsDeadline){auto next=std::move(whenStats);whenStats=nullptr;next();}
    }
    // Answers now through reply, or later when Steam does. Throws a readable reason.
    void command(const Json& data,Reply reply,Failure failed){
        const auto op=data.at("call").get<std::string>();const auto string=[&](const char* key){return data.at(key).get<std::string>();};
        if(op=="init"){
            if(started)throw std::runtime_error("Steam은 이미 시작했어요.");Json info;try{info=connect(data);}catch(const std::exception& e){info={{"ok",false},{"reason",e.what()}};}
            if(!info.at("ok").get<bool>()){close();reply(info);return;}
            // Older SDKs load the player's statistics on request; newer ones have them already.
            if(const auto request=address<bool(__cdecl*)(void*)>("SteamAPI_ISteamUserStats_RequestCurrentStats",true);request&&request(stats)){whenStats=[reply,info]{reply(info);};statsDeadline=GetTickCount64()+5000;}else reply(info);return;
        }
        need();
        if(op=="progress"){
            Json unlocked=Json::array(),values=Json::object();for(const auto& row:data.at("achievements")){const auto key=row.get<std::string>();bool got=false;if(call<bool>("SteamAPI_ISteamUserStats_GetAchievement",stats,key.c_str(),&got)&&got)unlocked.push_back(key);}
            Json missing=Json::array();for(const auto& row:data.at("stats")){const auto key=row.at("id").get<std::string>();std::int32_t whole=0;float part=0;if(row.value("type",std::string())=="float"?call<bool>("SteamAPI_ISteamUserStats_GetStatFloat",stats,key.c_str(),&part):call<bool>("SteamAPI_ISteamUserStats_GetStatInt32",stats,key.c_str(),&whole))values[key]=row.value("type",std::string())=="float"?double(part):double(whole);else missing.push_back(key);}
            reply({{"unlocked",unlocked},{"stats",values},{"missing",missing}});
        }else if(op=="unlock"){const auto key=string("id");if(!call<bool>("SteamAPI_ISteamUserStats_SetAchievement",stats,key.c_str()))throw std::runtime_error("Steamworks에 없는 업적이에요: "+key+". 파트너 사이트에서 업적을 만들고 게시해 주세요.");reply({{"stored",call<bool>("SteamAPI_ISteamUserStats_StoreStats",stats)}});}
        else if(op=="stat"){const auto key=string("id");const double value=data.at("value").get<double>();if(!(data.value("type",std::string())=="float"?call<bool>("SteamAPI_ISteamUserStats_SetStatFloat",stats,key.c_str(),float(value)):call<bool>("SteamAPI_ISteamUserStats_SetStatInt32",stats,key.c_str(),std::int32_t(std::clamp(value,-2147483648.0,2147483647.0)))))throw std::runtime_error("Steamworks에 없거나 형식이 다른 통계예요: "+key);reply({{"ok",true}});}
        else if(op=="store")reply({{"stored",call<bool>("SteamAPI_ISteamUserStats_StoreStats",stats)}});
        else if(op=="reset")reply({{"ok",call<bool>("SteamAPI_ISteamUserStats_ResetAllStats",stats,true)&&call<bool>("SteamAPI_ISteamUserStats_StoreStats",stats)}});
        else if(op=="presence"){if(data.contains("key")){const auto key=string("key"),value=string("value");if(!call<bool>("SteamAPI_ISteamFriends_SetRichPresence",friends,key.c_str(),value.c_str()))throw std::runtime_error("Steam이 상태 문구를 받지 않았어요: "+key);}else call<void>("SteamAPI_ISteamFriends_ClearRichPresence",friends);reply({{"ok",true}});}
        else if(op=="overlay"){
            if(!call<bool>("SteamAPI_ISteamUtils_IsOverlayEnabled",utils))throw std::runtime_error("Steam 오버레이가 꺼져 있거나 아직 준비되지 않았어요. Steam 설정의 게임 중 항목을 확인해 주세요.");
            if(data.contains("lobby"))call<void>("SteamAPI_ISteamFriends_ActivateGameOverlayInviteDialog",friends,id(data,"lobby"));else call<void>("SteamAPI_ISteamFriends_ActivateGameOverlay",friends,string("page").c_str());reply({{"ok",true}});}
        else if(op=="dlc"){Json owned=Json::object();for(const auto& app:data.at("apps"))owned[std::to_string(app.get<std::uint32_t>())]=call<bool>("SteamAPI_ISteamApps_BIsDlcInstalled",apps,app.get<std::uint32_t>());reply(owned);}
        else if(op=="submit"){const int score=data.at("score").get<int>(),method=data.value("keepBest",true)?1:2;
            board(data.at("board"),[this,score,method,reply,failed](std::uint64_t handle){wait(call<Call>("SteamAPI_ISteamUserStats_UploadLeaderboardScore",stats,handle,method,std::int32_t(score),static_cast<const std::int32_t*>(nullptr),0),1106,sizeof(ScoreUploaded),[reply](const std::uint8_t* at){const auto& row=*reinterpret_cast<const ScoreUploaded*>(at);if(!row.success)throw std::runtime_error("Steam이 점수를 받지 않았어요.");reply({{"changed",row.changed!=0},{"rank",row.changed?row.rank:row.before}});},failed);},failed);}
        else if(op=="scores"){const auto range=data.value("range",std::string("top"));const int request=range=="aroundUser"?1:range=="friends"?2:0,start=data.at("start").get<int>(),count=std::clamp(data.at("count").get<int>(),1,100);const int first=request==1?-(count/2):start,last=first+count-1;
            board(data.at("board"),[this,request,first,last,reply,failed](std::uint64_t handle){wait(call<Call>("SteamAPI_ISteamUserStats_DownloadLeaderboardEntries",stats,handle,request,first,last),1105,sizeof(ScoresLoaded),[this,reply](const std::uint8_t* at){const auto& loaded=*reinterpret_cast<const ScoresLoaded*>(at);Json rows=Json::array();
                for(int i=0;i<std::min(200,loaded.count);i++){BoardEntry entry{};if(call<bool>("SteamAPI_ISteamUserStats_GetDownloadedLeaderboardEntry",stats,loaded.entries,i,static_cast<void*>(&entry),static_cast<std::int32_t*>(nullptr),0))rows.push_back({{"rank",entry.rank},{"score",entry.score},{"userId",std::to_string(entry.user)},{"userName",name(entry.user)}});}
                reply(rows);},failed);},failed);}
        else if(op=="cloudWrite"){const auto file=string("name"),value=string("text");if(!call<bool>("SteamAPI_ISteamRemoteStorage_FileWrite",storage,file.c_str(),static_cast<const void*>(value.data()),std::int32_t(value.size())))throw std::runtime_error("Steam 클라우드에 저장하지 못했어요. Steamworks의 클라우드 용량과 사용자의 클라우드 설정을 확인해 주세요.");reply({{"ok",true}});}
        else if(op=="cloudRead"){const auto file=string("name");if(!call<bool>("SteamAPI_ISteamRemoteStorage_FileExists",storage,file.c_str())){reply(nullptr);return;}const int size=call<std::int32_t>("SteamAPI_ISteamRemoteStorage_GetFileSize",storage,file.c_str());if(size<0||size>16*1024*1024)throw std::runtime_error("Steam 클라우드 파일 크기를 확인하세요: "+file);std::string value(std::size_t(size),0);if(call<std::int32_t>("SteamAPI_ISteamRemoteStorage_FileRead",storage,file.c_str(),static_cast<void*>(&value[0]),std::int32_t(size))!=size)throw std::runtime_error("Steam 클라우드 파일을 읽지 못했어요: "+file);reply(value);}
        else if(op=="cloudRemove")reply(call<bool>("SteamAPI_ISteamRemoteStorage_FileDelete",storage,string("name").c_str()));
        else if(op=="cloudList"){Json names=Json::array();const int count=std::min(10000,call<std::int32_t>("SteamAPI_ISteamRemoteStorage_GetFileCount",storage));for(int i=0;i<count;i++){std::int32_t size=0;names.push_back(text(call<const char*>("SteamAPI_ISteamRemoteStorage_GetFileNameAndSize",storage,i,&size)));}reply(names);}
        else if(op=="lobbyCreate"){const auto access=string("access");wait(call<Call>("SteamAPI_ISteamMatchmaking_CreateLobby",matchmaking,access=="public"?2:access=="friends"?1:0,data.at("maxMembers").get<int>()),513,sizeof(LobbyCreated),[reply](const std::uint8_t* at){const auto& row=*reinterpret_cast<const LobbyCreated*>(at);if(row.result!=1)throw std::runtime_error("Steam이 로비를 만들지 못했어요(결과 "+std::to_string(row.result)+").");reply({{"id",std::to_string(row.lobby)}});},failed);}
        else if(op=="lobbyFind"){const auto key=data.value("key",std::string()),value=data.value("value",std::string());if(!key.empty())call<void>("SteamAPI_ISteamMatchmaking_AddRequestLobbyListStringFilter",matchmaking,key.c_str(),value.c_str(),0);call<void>("SteamAPI_ISteamMatchmaking_AddRequestLobbyListResultCountFilter",matchmaking,50);
            wait(call<Call>("SteamAPI_ISteamMatchmaking_RequestLobbyList",matchmaking),510,4,[this,reply](const std::uint8_t* at){Json rows=Json::array();const auto count=std::min<std::uint32_t>(50,*reinterpret_cast<const std::uint32_t*>(at));for(std::uint32_t i=0;i<count;i++)rows.push_back(lobbyRow(call<std::uint64_t>("SteamAPI_ISteamMatchmaking_GetLobbyByIndex",matchmaking,int(i))));reply(rows);},failed);}
        else if(op=="lobbyJoin")wait(call<Call>("SteamAPI_ISteamMatchmaking_JoinLobby",matchmaking,id(data,"id")),504,sizeof(LobbyEntered),[this,reply](const std::uint8_t* at){const auto& row=*reinterpret_cast<const LobbyEntered*>(at);if(row.response!=1)throw std::runtime_error(row.response==4?"로비가 가득 찼어요.":"로비에 들어가지 못했어요. 이미 닫혔을 수 있어요.");emit({{"type","lobbyJoined"},{"lobbyId",std::to_string(row.lobby)}});reply({{"id",std::to_string(row.lobby)}});},failed);
        else if(op=="lobbyLeave"){call<void>("SteamAPI_ISteamMatchmaking_LeaveLobby",matchmaking,id(data,"id"));reply({{"ok",true}});}
        else if(op=="lobbyState")reply(lobbyState(id(data,"id")));
        else if(op=="lobbySet"){if(!call<bool>("SteamAPI_ISteamMatchmaking_SetLobbyData",matchmaking,id(data,"id"),string("key").c_str(),string("value").c_str()))throw std::runtime_error("로비 데이터는 방장만 바꿀 수 있어요.");reply({{"ok",true}});}
        else if(op=="netStart"){if(!network)network=interfaceOf("NetworkingMessages_SteamAPI");reply({{"ok",true}});}
        else if(op=="netSend"){if(!network)throw std::runtime_error("Steam 네트워크를 아직 시작하지 않았어요.");int refused=0;
            for(const auto& row:data.at("messages")){const auto bytes=decode(row.at("data").get<std::string>());Identity to;to.user=id(row,"id");if(bytes.empty()||bytes.size()>524288)throw std::runtime_error("Steam 메시지 크기를 확인하세요.");
                // Flags: 8 reliable; 0 may be lost. Channel 0.
                if(call<int>("SteamAPI_ISteamNetworkingMessages_SendMessageToUser",network,static_cast<const void*>(&to),static_cast<const void*>(bytes.data()),std::uint32_t(bytes.size()),row.at("reliable").get<bool>()?8:0,0)!=1)refused++;}
            reply({{"refused",refused}});}
        else if(op=="netClose"){if(network){Identity to;to.user=id(data,"id");call<bool>("SteamAPI_ISteamNetworkingMessages_CloseSessionWithUser",network,static_cast<const void*>(&to));}reply({{"ok",true}});}
        else throw std::runtime_error("알 수 없는 Steam 명령이에요: "+op);
    }
};
