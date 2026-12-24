import {createLocalPlatform} from '../platform-local.js';
import {validPlatformId} from '../distribution-settings.js';
const pages=['friends','achievements','stats','community','players'],ranges=['top','aroundUser','friends'];
const saveKey=slot=>'hbengine.savegame.'+slot;
export const runtime={id:'platform',create({hooks}){
  // hooks.platform outlives levels (run-project.mjs); other players of the engine get the local platform over their storage.
  const settings=hooks.distribution||{achievements:[],stats:[],leaderboards:[]},storage=()=>hooks.storage||globalThis.localStorage;let own;
  const platform=()=>hooks.platform||(own??=createLocalPlatform({storage:storage()}));
  const pages100=hooks.platformPages||(hooks.platformPages=new Map());let live=true;const done=[];
  // Requests run outside the frame; their answers become events in the next step.
  const ask=(operation,work,event)=>{void Promise.resolve().then(work).then(value=>{if(live&&event)done.push(event(value));},error=>{if(live)done.push(['onPlatformFailed',{operation,reason:error.message}]);});};
  const attempt=(operation,work)=>{try{return work();}catch(error){done.push(['onPlatformFailed',{operation,reason:error.message}]);}};
  const board=id=>{const row=settings.leaderboards.find(b=>b.id===id);if(!row)throw Error('배포 설정에 없는 순위표예요: "'+id+'". '+(settings.leaderboards.length?'있는 순위표: '+settings.leaderboards.map(b=>b.id).join(', '):'프로젝트의 배포 설정에 순위표를 추가해 주세요.'));return row;};
  const slotName=slot=>{if(typeof slot!=='string'||!slot||slot.length>80||/[\\/\x00-\x1f]/.test(slot))throw Error('저장 슬롯 이름을 확인하세요.');return slot;};
  const key=slot=>(hooks.storageKey||(k=>k))(saveKey(slot)),json=(op,args)=>hooks.persistentQueries?.(op,args);
  const stat=name=>hooks.progress?.().stat(name)??0,unlocked=id=>hooks.progress?.().unlocked(id)??false;
  return {services:{
    platformInfo(){const i=platform().info();return {provider:i.provider,connected:i.available,reason:i.reason,userId:i.userId,userName:i.userName,language:i.language,overlayActive:i.overlayActive};},
    richPresenceSet(a){attempt('richPresenceSet',()=>{if(!validPlatformId(a.key))throw Error('상태 문구 키는 영문·숫자·밑줄로 적어 주세요.');const value=String(a.value??'');if(value.length>255)throw Error('상태 문구는 255자까지예요.');platform().presence(a.key,value);});},
    richPresenceClear(){platform().presence();},
    platformOverlayOpen(a){attempt('platformOverlayOpen',()=>{if(!pages.includes(a.page))throw Error('오버레이 화면은 '+pages.join(', ')+' 중 하나예요: '+a.page);platform().overlay(a.page);});},
    dlcOwned(a){const r=platform().ownsDlc(String(a.pack??''));return {return:r.owned,reason:r.reason};},
    achievementInfo(a){const row=settings.achievements.find(x=>x.id===a.id),got=unlocked(a.id);if(!row)return {return:false,unlocked:got,title:'',description:'',hidden:false,progress:0,goal:0};const show=got||!row.hidden;return {return:true,unlocked:got,title:show?row.title||row.id:'',description:show?row.description:'',hidden:row.hidden,progress:row.stat?Math.min(row.goal,stat(row.stat)):Number(got),goal:row.stat?row.goal:1};},
    achievementDefined(){return {return:settings.achievements.map(x=>x.id)};},
    leaderboardSubmit(a){ask('leaderboardSubmit',()=>{const row=board(a.board);if(!Number.isInteger(a.score)||Math.abs(a.score)>2147483647)throw Error('점수는 정수예요(최대 2147483647). 시간은 밀리초로 바꿔 올려 주세요.');return platform().submit(row,a.score,{keepBest:a.keepBest!==false});},r=>['onLeaderboardSubmitted',{board:a.board,rank:r.rank,changed:r.changed}]);},
    leaderboardLoad(a){ask('leaderboardLoad',async()=>{const row=board(a.board),range=a.range||'top',start=a.start??1,count=a.count??10;if(!ranges.includes(range))throw Error('순위 범위는 '+ranges.join(', ')+' 중 하나예요: '+range);if(!Number.isInteger(start)||start<1||!Number.isInteger(count)||count<1||count>100)throw Error('시작 순위는 1부터, 개수는 1~100이에요.');const rows=await platform().scores(row,{range,start,count});pages100.set(row.id,rows);return rows.length;},count=>['onLeaderboardLoaded',{board:a.board,count}]);},
    leaderboardRow(a){const row=pages100.get(a.board)?.[a.index];return row?{return:true,rank:row.rank,userName:row.userName,score:row.score,isUser:row.userId===platform().info().userId}:{return:false,rank:0,userName:'',score:0,isUser:false};},
    cloudSaveUpload(a){ask('cloudSaveUpload',async()=>{const slot=slotName(a.slot),game=storage().getItem(key(slot)),text=await json('saveJsonRead',{slot}),data=text&&text!=='null'?JSON.parse(text):null;if(game===null&&data===null)throw Error('이 PC에 저장 슬롯이 없어요: '+slot);await platform().cloud.write(slot,JSON.stringify({version:1,game,data}));},()=>['onCloudSaveDone',{slot:a.slot,operation:'upload',found:true}]);},
    cloudSaveDownload(a){ask('cloudSaveDownload',async()=>{const slot=slotName(a.slot),text=await platform().cloud.read(slot);if(text===null)return false;let saved;try{saved=JSON.parse(text);}catch{}if(saved?.version!==1||saved.game!==null&&typeof saved.game!=='string')throw Error('클라우드의 저장 데이터를 읽을 수 없어요: '+slot);if(saved.game!==null){JSON.parse(saved.game);storage().setItem(key(slot),saved.game);}if(saved.data!==null&&saved.data!==undefined)await json('saveJsonWrite',{slot,json:JSON.stringify(saved.data)});return true;},found=>['onCloudSaveDone',{slot:a.slot,operation:'download',found}]);},
    cloudSaveDelete(a){ask('cloudSaveDelete',()=>platform().cloud.remove(slotName(a.slot)),found=>['onCloudSaveDone',{slot:a.slot,operation:'delete',found:!!found}]);},
    cloudSaveList(){ask('cloudSaveList',()=>platform().cloud.list(),slots=>['onCloudSaveList',{slots}]);},
    lobbyCreate(a){ask('lobbyCreate',()=>platform().lobby.create({access:a.access||'public',maxMembers:a.maxMembers??4}));},
    lobbyFind(a){ask('lobbyFind',async()=>{const rows=await platform().lobby.find({key:a.key||'',value:a.value??''});pages100.set('\0lobbies',rows);return rows;},rows=>['onLobbiesFound',{lobbies:rows.map(r=>r.id)}]);},
    lobbyJoin(a){ask('lobbyJoin',()=>platform().lobby.join(String(a.lobbyId??'')));},
    lobbyLeave(){attempt('lobbyLeave',()=>{const id=platform().lobby.leave();if(id)done.push(['onLobbyLeft',{lobbyId:id}]);});},
    lobbyInvite(){attempt('lobbyInvite',()=>platform().lobby.invite());},
    lobbySetData(a){attempt('lobbySetData',()=>platform().lobby.setData(a.key,a.value));},
    lobbyData(a){const state=platform().lobby.state(),id=a.lobbyId||state?.id,row=state?.id===id?state:pages100.get('\0lobbies')?.find(r=>r.id===id);return {return:row&&Object.hasOwn(row.data,a.key)?row.data[a.key]:''};},
    lobbyInfo(){const r=platform().lobby.state();return r?{return:true,lobbyId:r.id,isOwner:r.isOwner,ownerId:r.ownerId,members:r.members.map(m=>m.name),memberIds:r.members.map(m=>m.id),maxMembers:r.maxMembers}:{return:false,lobbyId:'',isOwner:false,ownerId:'',members:[],memberIds:[],maxMembers:0};},
  },async step(vm){
    for(const {type,...args} of (hooks.platform||own)?.poll()||[])done.push([{overlay:'onPlatformOverlay',lobbyJoined:'onLobbyJoined',lobbyLeft:'onLobbyLeft',lobbyMember:'onLobbyMember',lobbyData:'onLobbyData',lobbyInvite:'onLobbyInvite',failed:'onPlatformFailed'}[type],args]);
    for(const [name,args] of done.splice(0))for(const binding of [...vm.bindings])await vm.emit(binding,name,args);
  },dispose(){live=false;own?.close();}};
}};
