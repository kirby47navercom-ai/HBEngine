// Steam behind the same shape as prototype/platform-local.js. The player process talks to steam_api64.dll
// (native/desktop/SteamPlatform.hpp); this side keeps what blueprints read without waiting and turns answers into events.
import {createLocalPlatform,lobbySettings,lobbyText} from '../prototype/platform-local.js';
import {createSteamSessions} from './steam-sessions.mjs';
const cloudName=slot=>'save_'+encodeURIComponent(slot)+'.json',slotOf=file=>{const m=/^save_(.+)\.json$/.exec(file);try{return m&&decodeURIComponent(m[1]);}catch{return null;}};
const pages={friends:'friends',achievements:'achievements',stats:'stats',community:'community',players:'players'};

// send(call,values): one command to the player. Without Steam the local platform comes back with the reason; only a
// packaged game marked "steamRequired" stops (error.restart: the client starts it again).
export async function openPlatform({settings,storage,lobbies,session='',library='',send,installed=()=>true,log=()=>{},allowRestart=false}){
  const ownsDlc=id=>!settings.packs.some(p=>p.id===id)?{owned:false,reason:'배포 설정에 없는 콘텐츠 팩이에요: '+id}:installed(id)?{owned:true,reason:''}:{owned:false,reason:'이 콘텐츠 팩이 설치되어 있지 않아요: '+id};
  const local=reason=>createLocalPlatform({storage,lobbies,session,requested:settings.platform.provider,reason,ownsDlc});
  if(settings.platform.provider!=='steam')return local('');
  if(!send)return local('Steam은 Windows 게임 창에서만 연결돼요. 화면 없는 실행은 로컬 플랫폼을 써요.');
  const {steamAppId:appId,steamRequired}=settings.platform;let info;
  try{info=await send('init',{appId,library,required:allowRestart&&steamRequired});}catch(error){info={ok:false,reason:error.message};}
  if(!info.ok){log('Steam 연결 안 됨: '+info.reason);if(allowRestart&&steamRequired)throw Object.assign(Error(info.reason),{restart:info.restart===true});return local(info.reason);}
  const events=[],presence={},types=new Map(settings.stats.map(s=>[s.id,s.type])),stats=new Map(),unlocked=new Set(),owned=new Map();let lobby=null,overlayActive=false,storing=false,failures=0;
  const failed=(operation,error)=>{if(failures++<100)log('Steam '+operation+': '+error.message);events.push({type:'failed',operation,reason:error.message});};
  const tell=(operation,call,values)=>{void send(call,values).catch(error=>failed(operation,error));};
  const progress=await send('progress',{achievements:settings.achievements.map(a=>a.id),stats:settings.stats});
  for(const id of progress.unlocked)unlocked.add(id);for(const [id,value] of Object.entries(progress.stats))stats.set(id,value);
  if(progress.missing.length)log('Steamworks에 없거나 형식이 다른 통계예요. 이 PC에만 저장해요: '+progress.missing.join(', '));
  const readDlc=async()=>{const packs=settings.packs.filter(p=>p.steamAppId);if(packs.length){const answer=await send('dlc',{apps:packs.map(p=>p.steamAppId)});for(const p of packs)owned.set(p.id,answer[p.steamAppId]===true);}};await readDlc().catch(error=>failed('dlcOwned',error));
  // Statistics reach Valve's servers together, a moment after the last change; they are kept by the client until then.
  const store=()=>{if(storing)return;storing=true;setTimeout(()=>{storing=false;tell('statSet','store',{});},1000).unref?.();};
  let refreshing=false;const refresh=async()=>{if(!lobby||refreshing)return;refreshing=true;const id=lobby.id;try{const row=await send('lobbyState',{id});if(lobby?.id===id)lobby=row;}catch(error){failed('lobbyInfo',error);}finally{refreshing=false;}};
  // The state is read before the event is told, so On Lobby Joined already sees members and data.
  // Steam tells it twice (event and answer); one event reaches the game. A lobby left for another one goes last.
  let entering=null;const joined=id=>{if(lobby?.id===id)return Promise.resolve(id);if(entering?.id===id)return entering.done;const old=lobby?.id,done=(async()=>{try{const row=await send('lobbyState',{id});if(old)tell('lobbyLeave','lobbyLeave',{id:old});lobby=row;events.push({type:'lobbyJoined',lobbyId:id});return id;}finally{entering=null;}})();entering={id,done};return done;};
  const provider={
    info:()=>({provider:'steam',requested:'steam',available:true,reason:'',userId:info.userId,userName:info.userName,language:info.language,overlay:info.overlay,overlayActive}),
    receive(row){ // one event of the player process
      if(row.type==='netData')provider.sessions.receive(row);
      else if(row.type==='overlay'){overlayActive=row.active;events.push(row);if(!row.active)void readDlc().catch(()=>{});}
      else if(row.type==='lobbyJoined')void joined(row.lobbyId).catch(error=>failed('lobbyJoin',error));
      else if(row.type==='lobbyInvite')events.push(row);
      else if(lobby&&row.lobbyId===lobby.id)void refresh().then(()=>events.push(row));},
    poll:()=>events.splice(0),
    achieved:id=>settings.achievements.some(a=>a.id===id)?unlocked.has(id):undefined,
    achievedList:()=>[...unlocked],
    statValue:id=>stats.get(id),
    unlock(id){if(!settings.achievements.some(a=>a.id===id))return failed('achievementUnlock',Error('배포 설정의 업적 목록에 없어요: '+id));unlocked.add(id);tell('achievementUnlock','unlock',{id});},
    stat(id,value){if(!stats.has(id))return;const next=types.get(id)==='int'?Math.trunc(value):value;stats.set(id,next);tell('statSet','stat',{id,type:types.get(id),value:next});store();},
    resetProgress(){unlocked.clear();for(const id of stats.keys())stats.set(id,0);tell('achievementReset','reset',{});},
    submit:(board,score,{keepBest=true}={})=>send('submit',{board,score,keepBest}),
    scores:(board,options)=>send('scores',{board,...options}),
    cloud:{write:(slot,text)=>send('cloudWrite',{name:cloudName(slot),text}),read:slot=>send('cloudRead',{name:cloudName(slot)}),remove:slot=>send('cloudRemove',{name:cloudName(slot)}),list:async()=>(await send('cloudList')).map(slotOf).filter(Boolean).sort()},
    presence(key,value){if(key===undefined){for(const k of Object.keys(presence))delete presence[k];tell('richPresenceClear','presence',{});}else{presence[key]=value;tell('richPresenceSet','presence',{key,value});}return {...presence};},
    overlay(page){tell('platformOverlayOpen','overlay',{page:pages[page]});},
    ownsDlc(id){const pack=settings.packs.find(p=>p.id===id);if(!pack)return {owned:false,reason:'배포 설정에 없는 콘텐츠 팩이에요: '+id};if(!pack.steamAppId)return ownsDlc(id);return owned.get(id)?{owned:true,reason:''}:{owned:false,reason:'이 Steam 계정에 설치된 DLC가 아니에요.'};},
    lobby:{
      async create(options){return joined((await send('lobbyCreate',lobbySettings(options))).id);},
      find:options=>send('lobbyFind',{key:options?.key||'',value:String(options?.value??'')}),
      async join(id){if(lobby?.id===id)return id;return joined((await send('lobbyJoin',{id})).id);},
      leave(){const id=lobby?.id;lobby=null;if(id)tell('lobbyLeave','lobbyLeave',{id});return id||null;},
      invite(){if(!lobby)throw Error('들어가 있는 로비가 없어요. 먼저 로비를 만들거나 들어가 주세요.');tell('lobbyInvite','overlay',{lobby:lobby.id});},
      setData(key,value){if(!lobby)throw Error('들어가 있는 로비가 없어요. 먼저 로비를 만들거나 들어가 주세요.');const text=lobbyText(key,value);tell('lobbySetData','lobbySet',{id:lobby.id,key,value:text});},
      state:()=>lobby&&structuredClone(lobby),
    },
    inspect:()=>({presence:{...presence},unlocked:[...unlocked],stats:Object.fromEntries(stats),lobby:lobby&&structuredClone(lobby)}),
    close(){provider.lobby.leave();},
  };
  provider.sessions=createSteamSessions({send,lobby:provider.lobby,info:provider.info,log});
  return provider;
}
