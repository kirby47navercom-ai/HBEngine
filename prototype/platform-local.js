// The platform of a game without a store, and of every game while it is made: scores, cloud saves and lobbies live in the
// game's own save data. tools/steam-platform.mjs has the same shape, so blueprints never see which one runs.
//   info() poll() close() presence(key,value) overlay(page) ownsDlc(pack)
//   submit(board,score,{keepBest}) scores(board,{range,start,count})   cloud.write/read/remove/list
//   lobby.create/find/join/leave/invite/setData/state                   (the only part multiplayer sessions have to connect to)
// Optional, when the platform is the authority for progress: achieved(id) achievedList() statValue(name) unlock(id) stat(name,value) resetProgress()
const key='hbengine.platform',textLimit=1048576;
const fail=text=>{throw Error(text);};
export function memoryLobbies(){const rows=new Map();return {list:()=>[...rows.keys()],read:id=>rows.has(id)?JSON.parse(rows.get(id)):null,write:(id,row)=>rows.set(id,JSON.stringify(row)),remove:id=>rows.delete(id)};}
export function lobbyText(name,value){if(typeof name!=='string'||!/^[A-Za-z0-9_.-]{1,64}$/.test(name))fail('로비 데이터 이름은 영문·숫자·밑줄로 64자까지예요: '+name);const text=String(value??'');if(text.length>4096)fail('로비 데이터 값은 4096자까지예요: '+name);return text;}
export const lobbyAccess=['public','friends','private'];
export function lobbySettings({access='public',maxMembers=4}={}){if(!lobbyAccess.includes(access))fail('로비 공개 범위는 public, friends, private 중 하나예요.');if(!Number.isInteger(maxMembers)||maxMembers<1||maxMembers>250)fail('로비 인원은 1~250명이에요.');return {access,maxMembers};}

// lobbies: where lobbies are shared between running games; tools/local-lobbies.mjs lets two games on one PC meet.
export function createLocalPlatform({storage,lobbies=memoryLobbies(),user={id:'local',name:'Player'},session='',requested='local',reason='',ownsDlc=()=>({owned:true,reason:''})}={}){
  const events=[],presence={},read=()=>{try{const v=JSON.parse(storage?.getItem(key)||'null');if(v?.version===1&&v.boards&&v.cloud)return v;}catch{}return {version:1,boards:{},cloud:{}};},write=v=>storage?.setItem(key,JSON.stringify(v));
  let current=null,seen='',nextLook=0,nextTouch=0;const member={id:user.id+(session&&':'+session),name:user.name};// session tells two running games of one player apart
  const own=()=>current&&lobbies.read(current),leave=()=>{const row=own(),id=current;current=null;seen='';if(!row)return id;row.members=row.members.filter(m=>m.id!==member.id);if(row.owner===member.id&&row.members.length)row.owner=row.members[0].id;if(row.members.length)lobbies.write(id,row);else lobbies.remove(id);return id;};
  const need=()=>own()||fail('들어가 있는 로비가 없어요. 먼저 로비를 만들거나 들어가 주세요.');
  const enter=(id,row)=>{current=id;seen=JSON.stringify(row);events.push({type:'lobbyJoined',lobbyId:id});};
  return {
    info:()=>({provider:'local',requested,available:requested==='local',reason,userId:user.id,userName:user.name,language:'',overlay:false,overlayActive:false}),
    poll(now=Date.now()){
      // Other games on this PC write the same lobby; look a few times a second.
      if(current&&now>=nextLook){nextLook=now+250;const row=own();if(!row){const id=current;current=null;seen='';events.push({type:'lobbyLeft',lobbyId:id});}
        else{if(row.owner===member.id&&now>=nextTouch){nextTouch=now+120000;lobbies.write(current,row);}const text=JSON.stringify(row);if(text!==seen){const old=JSON.parse(seen||'null')||{members:[],data:{}};seen=text;for(const m of row.members)if(!old.members.some(o=>o.id===m.id))events.push({type:'lobbyMember',userId:m.id,userName:m.name,joined:true});for(const m of old.members)if(!row.members.some(o=>o.id===m.id))events.push({type:'lobbyMember',userId:m.id,userName:m.name,joined:false});if(JSON.stringify(old.data)!==JSON.stringify(row.data))events.push({type:'lobbyData',lobbyId:current});}}}
      return events.splice(0);
    },
    async submit(board,score,{keepBest=true}={}){const state=read(),list=state.boards[board.id]||[],old=list.find(r=>r.userId===user.id),up=board.order==='ascending',better=!old||(up?score<old.score:score>old.score),changed=better||!keepBest;
      if(changed){const next=[...list.filter(r=>r!==old),{userId:user.id,userName:user.name,score}].sort((a,b)=>up?a.score-b.score:b.score-a.score).slice(0,1000);state.boards[board.id]=next;write(state);}
      return {rank:read().boards[board.id].findIndex(r=>r.userId===user.id)+1,changed};},
    async scores(board,{range='top',start=1,count=10}={}){const rows=(read().boards[board.id]||[]).map((r,i)=>({...r,rank:i+1}));let from=start-1;if(range==='aroundUser'){const me=rows.findIndex(r=>r.userId===user.id);from=me<0?0:Math.max(0,me-Math.floor(count/2));}return rows.slice(from,from+count);},
    cloud:{
      async write(name,text){if(text.length>textLimit)fail('클라우드 저장은 한 칸에 1MB까지예요.');const s=read();s.cloud[name]=text;write(s);},
      async read(name){const s=read().cloud;return Object.hasOwn(s,name)?s[name]:null;},async remove(name){const s=read(),had=Object.hasOwn(s.cloud,name);delete s.cloud[name];write(s);return had;},async list(){return Object.keys(read().cloud).sort();},
    },
    presence(name,value){if(name===undefined)for(const k of Object.keys(presence))delete presence[k];else if(value==='')delete presence[name];else presence[name]=value;return {...presence};},
    overlay(){fail('로컬 플랫폼에는 오버레이가 없어요. 스토어 클라이언트에서 실행하면 쓸 수 있어요.');},
    ownsDlc,
    lobby:{
      async create(options){const {access,maxMembers}=lobbySettings(options);if(current)leave();const id='local-'+globalThis.crypto.randomUUID(),row={owner:member.id,access,maxMembers,members:[member],data:{}};lobbies.write(id,row);enter(id,row);return id;},
      async find({key:name='',value=''}={}){const out=[];for(const id of lobbies.list()){const row=lobbies.read(id);if(!row||row.access!=='public'||row.members.length>=row.maxMembers||name&&row.data[name]!==String(value))continue;out.push({id,members:row.members.length,maxMembers:row.maxMembers,data:{...row.data}});if(out.length>=50)break;}return out;},
      async join(id){const row=lobbies.read(String(id));if(!row)fail('로비를 찾을 수 없어요. 이미 닫혔거나 주소가 잘못됐어요: '+id);if(current===id)return id;if(row.members.length>=row.maxMembers)fail('로비가 가득 찼어요.');if(current)leave();if(!row.members.some(m=>m.id===member.id))row.members.push(member);lobbies.write(id,row);enter(id,row);return id;},
      leave(){return leave();},
      invite(){const row=need();if(row)fail('로컬 플랫폼에는 친구 목록이 없어요. 로비 ID를 직접 알려 주세요: '+current);},
      setData(name,value){const row=need();if(row.owner!==member.id)fail('로비 데이터는 방장만 바꿀 수 있어요.');const text=lobbyText(name,value);if(text)row.data[name]=text;else delete row.data[name];if(Object.keys(row.data).length>64)fail('로비 데이터는 64개까지예요.');lobbies.write(current,row);},
      state(){const row=own();return row?{id:current,ownerId:row.owner,isOwner:row.owner===member.id,maxMembers:row.maxMembers,members:row.members.map(m=>({...m})),data:{...row.data}}:null;},
    },
    inspect:()=>({presence:{...presence},boards:Object.fromEntries(Object.entries(read().boards).map(([id,rows])=>[id,rows.slice(0,10)])),cloud:Object.keys(read().cloud)}),
    close(){if(current)leave();},
  };
}
