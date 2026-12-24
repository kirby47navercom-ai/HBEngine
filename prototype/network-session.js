// A multiplayer session: who plays, from the lobby to the end, across scene changes. One lives on the running game
// (RuntimeGame.session) and gives every networked scene a ServerWorld or ClientWorld (network-world.js).
//
// The host decides everything. A client can only: say hello, be ready, send movement commands, and call allowed events
// (Network RPC) on objects it owns; each is checked, limited in size and rate, and anything else ends the connection.
//
// When the host leaves the session ends with a clear reason. It is not handed to another player on purpose: variables,
// timers, AI and physics of the host's world exist only there, so a new host would continue from a damaged world. Use a
// dedicated server (tools/game-server.mjs) when a match must outlive a player.
import {sessionProvider,validSessionInfo} from './session-provider.js';
import {simulateConnection,validSimulation} from './network-simulator.js';
import {ByteReader} from './network-codec.js';
import {MESSAGE,ServerWorld,ClientWorld} from './network-world.js';
import {validNetworkRPC,validReplica} from './network-state.js';
import {validGameJson} from './game-json.js';

export const PROTOCOL=1;
const encoder=new TextEncoder(),decoder=new TextDecoder();
const words=(value,limit)=>String(value??'').replace(/[\x00-\x1f\x7f]/g,'').trim().slice(0,limit);
class Bucket{constructor(rate,burst){Object.assign(this,{rate,burst,left:burst,at:performance.now()});}take(n=1){const now=performance.now();this.left=Math.min(this.burst,this.left+(now-this.at)/1000*this.rate);this.at=now;if(this.left<n)return false;this.left-=n;return true;}}
export const refusals={version:'게임 버전이 달라요. 같은 버전으로 업데이트해 주세요.',game:'다른 게임의 세션이에요.',full:'세션이 가득 찼어요.',playing:'이미 시작해서 들어갈 수 없는 세션이에요.',kicked:'호스트가 내보냈어요.',hostLeft:'호스트가 나가서 세션이 끝났어요.',closed:'세션이 닫혔어요.',lost:'연결이 끊겼어요.',flood:'너무 많은 메시지를 보내 연결을 끊었어요.',protocol:'잘못된 네트워크 메시지를 받아 연결을 끊었어요.',leave:'세션에서 나갔어요.'};

export class NetworkSession{
  constructor({game='',version='1',storage=null,systems={read:()=>({}),apply:()=>false,holds:()=>false},now=()=>performance.now(),log=()=>{}}={}){
    Object.assign(this,{game:words(game,200),version:words(version,80),storage,systems,now,log});this.players=new Map();this.events=[];this.warnings=[];this.simulation=null;this.traffic={sent:0,received:0,sentPackets:0,receivedPackets:0};this.refused={};this.reset();
  }
  reset(){this.state='none';this.role='none';this.me='';this.epoch=0;this.tick=0;this.scene=null;this.world?.dispose();this.world=null;this.players.clear();this.info=null;this.hosted=null;this.connection=null;this.settings=null;this.travel=null;this.dirtyPlayers=false;this.generation=(this.generation||0)+1;this.dedicated=false;clearTimeout(this.retry);}
  get active(){return this.state!=='none';}
  get isHost(){return this.role==='host';}
  emit(key,args={}){if(this.events.length<1024)this.events.push({key,args});}
  warn(message){if(!this.warnings.includes(message)){this.warnings.push(message);if(this.warnings.length>50)this.warnings.shift();this.log('멀티플레이: '+message);}}
  changed(reason=''){this.emit('onSessionChanged',{state:this.state,reason});}
  // ---- hosting
  async host({name='',maxPlayers=8,visibility='public',playerName='',lateJoin=true,reconnectTime=30,data={},provider='lan',dedicated=false,key,port}={}){
    if(this.active)throw Error('이미 세션에 있어요. 먼저 세션 나가기를 실행하세요.');
    if(!Number.isInteger(maxPlayers)||maxPlayers<1||maxPlayers>256)throw Error('최대 인원은 1–256으로 적어 주세요.');if(!Number.isFinite(reconnectTime)||reconnectTime<0||reconnectTime>3600)throw Error('재접속 대기 시간은 0–3600초로 적어 주세요.');if(!validGameJson(data))throw Error('세션 자료 JSON을 확인하세요.');
    const source=sessionProvider(provider),user=source.user?.(),generation=this.generation;this.state='connecting';this.role='host';this.me=dedicated?'server':'p0';this.dedicated=dedicated;this.settings={lateJoin,reconnectTime,provider};
    this.info={name:words(name,80)||'HBEngine',players:dedicated?0:1,maxPlayers,joinable:true,visibility,state:'lobby',game:this.game,version:this.version,data};if(!validSessionInfo(this.info)){this.reset();throw Error('세션 이름·공개 설정·자료를 확인하세요.');}
    try{const hosted=await source.host({...this.info},connection=>this.accept(connection),{key,port});if(this.generation!==generation){await hosted.close('closed');return;}this.hosted=hosted;}catch(error){if(this.generation===generation)this.reset();throw error;}
    if(!dedicated)this.players.set('p0',{id:'p0',index:0,name:words(playerName||user?.name,24)||'Player 1',ready:true,connected:true,ping:0,pawn:''});
    this.state='lobby';this.changed();return this.status();
  }
  accept(raw){
    const connection=simulateConnection(raw,this.simulation||{});let player=null;const generation=this.generation,timer=setTimeout(()=>{if(!player)connection.close('protocol');},8000),talk=new Bucket(60,240),commands=new Bucket(90,180),bytes=new Bucket(65536,262144);
    const refuse=reason=>{this.refused[reason]=(this.refused[reason]||0)+1;this.tell(connection,{type:'refused',reason});connection.close(reason);};
    connection.onclose=reason=>{clearTimeout(timer);if(player&&player.connection===connection)this.lose(player,reason);};
    connection.onmessage=(message,reliable)=>{
      if(this.generation!==generation)return;this.count(message,false);
      try{
        if(!bytes.take(message.length)||reliable&&!talk.take())return refuse('flood');
        if(!reliable||message[0]===MESSAGE.command){if(message[0]!==MESSAGE.command)throw Error('kind');/* datagrams can overtake the hello */if(player&&commands.take()&&this.world){const reader=new ByteReader(message);reader.u8();this.world.command(player,reader);}return;}
        if(message[0]!==MESSAGE.control||message.length>32768)throw Error('kind');const packet=JSON.parse(decoder.decode(message.subarray(1)));
        if(!player){if(packet.type!=='hello')throw Error('hello');const result=this.greet(connection,packet);if(typeof result==='string')return refuse(result);player=result;clearTimeout(timer);return;}
        this.hear(player,packet);
      }catch(error){this.warn('잘못된 메시지를 보낸 연결을 끊었어요 ('+(player?.name||raw.remote)+'): '+error.message);refuse('protocol');}
    };
  }
  greet(connection,hello){
    if(hello.protocol!==PROTOCOL||hello.version!==this.version)return hello.game!==this.game?'game':'version';if(hello.game!==this.game)return 'game';
    const back=typeof hello.resume==='string'&&hello.resume.length===36&&[...this.players.values()].find(p=>p.resume===hello.resume);
    if(back){back.connection?.close('replaced');clearTimeout(back.timer);back.connection=connection;back.connected=true;back.link=null;this.welcome(back);this.emit('onPlayerReconnected',{player:back.id,name:back.name});this.playersChanged();return back;}
    if(this.playerCount()>=this.info.maxPlayers)return 'full';if(this.state==='playing'&&!this.settings.lateJoin)return 'playing';
    const used=new Set([...this.players.values()].map(p=>p.index));let index=0;while(used.has(index))index++;let serial=this.serial=(this.serial||0)+1;const name=words(hello.name||connection.userId,24)||'Player '+(index+1),names=new Set([...this.players.values()].map(p=>p.name));let shown=name;for(let i=2;names.has(shown);i++)shown=name+' '+i;
    const player={id:'p'+serial,index,name:shown,ready:false,connected:true,ping:0,pawn:'',connection,resume:crypto.randomUUID(),userId:connection.userId,rpc:new Bucket(30,60)};this.players.set(player.id,player);this.welcome(player);this.playersChanged();
    if(this.state==='playing'&&this.world?.vm)this.joining=[...(this.joining||[]),player];else if(this.state==='lobby')this.emit('onPlayerJoined',{player:player.id,name:player.name,pawn:''});return player;
  }
  playerCount(){return this.players.size;}
  welcome(player){this.control(player,{type:'welcome',me:player.id,resume:player.resume,session:this.hosted?.id||'',name:this.info.name,maxPlayers:this.info.maxPlayers,data:this.info.data,state:this.state,reconnectTime:this.settings.reconnectTime,players:this.list()});if(this.state==='playing'&&this.scene)this.control(player,{type:'travel',epoch:this.epoch,...this.scene});}
  hear(player,packet){
    if(packet.type==='ready'&&typeof packet.ready==='boolean'){player.ready=packet.ready;this.playersChanged();}
    else if(packet.type==='world'){if(packet.epoch===this.epoch&&this.world?.vm)this.world.ready(player);else if(packet.epoch===this.epoch)player.waiting=true;}
    else if(packet.type==='rpc'){
      if(!player.rpc.take()){this.refused.rpcRate=(this.refused.rpcRate||0)+1;player.rpcDropped=(player.rpcDropped||0)+1;if(player.rpcDropped>600)throw Error('RPC 과다');return;}
      const rpc={target:packet.target,event:packet.event,args:packet.args,multicast:false},row=this.world?.network.replicas.get(packet.target);if(!validNetworkRPC(rpc)||!Number.isFinite(packet.view??0))throw Error('RPC 형식');if(packet.epoch!==this.epoch||!row)return;
      const p=row.component.properties||{};if((p.ownerPeer||'host')!==player.id||!String(p.rpcEvents||'').split(',').map(s=>s.trim()).includes(packet.event)){this.refused.rpc=(this.refused.rpc||0)+1;return;}
      if(this.world.network.events.length<1024)this.world.network.events.push({type:'rpc',...rpc,sender:player.id,view:packet.view});
    }else if(packet.type==='leave'){player.leaving=true;player.connection.close('leave');}
    else throw Error('알 수 없는 메시지 '+words(packet.type,40));
  }
  lose(player,reason){player.connection=null;player.connected=false;player.link=null;player.ready=false;if(player.leaving||reason==='kicked'||reason==='flood'||reason==='protocol'||this.state!=='playing'||!this.settings.reconnectTime)return this.forget(player);player.timer=setTimeout(()=>this.forget(player),this.settings.reconnectTime*1000);player.timer.unref?.();this.emit('onPlayerDisconnected',{player:player.id,name:player.name});this.playersChanged();}
  forget(player){if(this.players.get(player.id)!==player)return;clearTimeout(player.timer);this.players.delete(player.id);if(this.world)this.leaving=[...(this.leaving||[]),player];else this.emit('onPlayerLeft',{player:player.id,name:player.name,pawn:''});this.playersChanged();}
  kick(id,reason=''){if(!this.isHost)throw Error('플레이어 내보내기는 호스트만 할 수 있어요.');const player=this.players.get(id);if(!player||id===this.me)throw Error('내보낼 플레이어가 없어요: '+id);player.leaving=true;if(player.connection){this.control(player,{type:'kicked',reason:words(reason,200)});player.connection.close('kicked');}else this.forget(player);}
  setData(data){if(!this.isHost)throw Error('세션 자료는 호스트만 바꿀 수 있어요.');if(!validGameJson(data)||JSON.stringify(data).length>1024)throw Error('세션 자료는 1 KB 이하 JSON이어야 해요.');this.info.data=structuredClone(data);this.publishInfo();this.broadcast({type:'data',data:this.info.data});}
  publishInfo(){if(this.hosted)this.hosted.update({...this.info,players:Math.min(this.info.maxPlayers,this.playerCount()),state:this.state==='playing'?'playing':'lobby',joinable:this.playerCount()<this.info.maxPlayers&&(this.state!=='playing'||this.settings.lateJoin)});}
  playersChanged(){this.dirtyPlayers=true;}
  list(){return [...this.players.values()].map(({id,index,name,ready,connected,ping,pawn})=>({id,index,name,ready,connected,ping:Math.round(ping||0),pawn,host:this.isHost&&id===this.me}));}
  // Lobby → game. The scene is opened by the running world (features/multiplayer-runtime.js), which then calls announce().
  start(scene,{force=false}={}){
    if(!this.isHost)throw Error('게임 시작은 호스트만 할 수 있어요.');if(this.state!=='lobby')throw Error('로비에 있을 때만 시작할 수 있어요.');const waiting=[...this.players.values()].filter(p=>!p.ready&&p.connected);if(waiting.length&&!force)throw Error('아직 준비하지 않은 플레이어가 있어요: '+waiting.map(p=>p.name).join(', '));
    this.state='playing';this.travel={path:scene||'',args:{}};this.changed();
  }
  // The host opened a scene: everybody follows. epoch tells messages of the old scene from those of the new one.
  announce(path,args={}){if(!this.isHost||this.state!=='playing')return;this.epoch++;this.scene={path,args};for(const player of this.players.values()){player.link=null;player.waiting=false;}this.broadcast({type:'travel',epoch:this.epoch,...this.scene});this.publishInfo();}
  // ---- joining
  async find({provider='lan',timeout=1000,address}={}){return (await sessionProvider(provider).list({timeout,address})).filter(row=>row.game===this.game).map(row=>({...row,joinable:row.joinable&&row.version===this.version,...(row.version===this.version?{}:{reason:refusals.version})}));}
  async join(target,{provider='lan',playerName='',timeout=8000}={}){
    if(this.active)throw Error('이미 세션에 있어요. 먼저 세션 나가기를 실행하세요.');const source=sessionProvider(provider),generation=this.generation;this.state='connecting';this.role='client';this.settings={provider,target,name:words(playerName||source.user?.().name,24),timeout};this.changed();
    try{await this.connect(source,target,generation,timeout);}catch(error){if(this.generation===generation){this.reset();this.changed(error.message);}throw error;}return this.status();
  }
  async connect(source,target,generation,timeout,resume){
    const raw=await source.connect(target,{timeout});if(this.generation!==generation){raw.close('closed');throw Error('세션 연결을 취소했어요.');}
    const connection=simulateConnection(raw,this.simulation||{});this.connection=connection;
    if(!resume)try{const saved=JSON.parse(this.storage?.getItem('hb.session.resume')||'null');if(saved&&saved.session===raw.info?.id&&saved.until>Date.now())resume=saved.token;}catch{/* an unreadable old ticket: join as a new player */}
    await new Promise((resolve,reject)=>{
      let done=false;const timer=setTimeout(()=>{if(!done)connection.close('lost');},timeout);
      connection.onclose=reason=>{clearTimeout(timer);if(!done){done=true;reject(Error(refusals[this.refusal||reason]||refusals.lost));return;}if(this.connection===connection&&this.generation===generation)this.dropped(this.refusal||reason);};
      connection.onmessage=(message,reliable)=>{if(this.generation!==generation)return;this.count(message,false);
        try{
          if(message[0]===MESSAGE.control){const packet=JSON.parse(decoder.decode(message.subarray(1)));if(packet.type==='refused'){this.refusal=words(packet.reason,40);return;}if(packet.type==='welcome'){this.arrive(packet);done=true;clearTimeout(timer);resolve();return;}if(done)this.obey(packet);return;}
          if(!done||!this.world)return;const reader=new ByteReader(message),kind=reader.u8();if(kind===MESSAGE.snapshot)this.world.snapshot(reader);else if(kind===MESSAGE.fields)this.world.fields(reader);else throw Error('알 수 없는 메시지');
        }catch(error){this.warn('호스트 메시지 오류: '+error.message);connection.close('protocol');}
      };
      this.refusal=null;this.tell(connection,{type:'hello',protocol:PROTOCOL,game:this.game,version:this.version,name:this.settings.name,...(resume?{resume}:{})});
    });
  }
  arrive(packet){
    if(typeof packet.me!=='string'||typeof packet.resume!=='string'||!Array.isArray(packet.players))throw Error('환영 메시지 오류');const again=this.me===packet.me&&this.world;this.me=packet.me;this.resume=packet.resume;this.info={name:words(packet.name,80),maxPlayers:packet.maxPlayers,data:validGameJson(packet.data)?packet.data:{},id:words(packet.session,160)};this.settings.reconnectTime=Number(packet.reconnectTime)||0;this.state=packet.state==='playing'?'playing':'lobby';this.takePlayers(packet.players);this.saveTicket();
    if(again){this.reattach=true;this.emit('onSessionChanged',{state:this.state,reason:'reconnected'});}else this.changed();
  }
  saveTicket(){try{this.storage?.setItem('hb.session.resume',JSON.stringify({session:this.info.id,token:this.resume,until:Date.now()+this.settings.reconnectTime*1000+60000}));}catch{/* without storage only this run can come back */}}
  takePlayers(rows){const old=new Map(this.players),fresh=[];this.players.clear();for(const row of rows.slice(0,256)){if(typeof row?.id!=='string')continue;const player={id:row.id,index:Number(row.index)||0,name:words(row.name,40),ready:!!row.ready,connected:!!row.connected,ping:Number(row.ping)||0,pawn:String(row.pawn||''),host:!!row.host};if(!old.has(row.id))fresh.push(player);old.delete(row.id);this.players.set(row.id,player);}for(const p of fresh)if(p.id!==this.me)this.emit('onPlayerJoined',{player:p.id,name:p.name,pawn:p.pawn});for(const p of old.values())this.emit('onPlayerLeft',{player:p.id,name:p.name,pawn:p.pawn});}
  obey(packet){
    const world=packet.epoch===this.epoch?this.world:null,ids=()=>{if(!Array.isArray(packet.ids)||packet.ids.some(id=>typeof id!=='string'))throw Error('오브젝트 목록 오류');return packet.ids;};
    switch(packet.type){
      case 'players':this.takePlayers(packet.players);break;
      case 'data':if(validGameJson(packet.data)){this.info.data=packet.data;this.changed('data');}break;
      case 'travel':if(!Number.isInteger(packet.epoch)||typeof packet.path!=='string'||!validGameJson(packet.args||{}))throw Error('장면 이동 오류');if(this.reattach&&packet.epoch===this.epoch&&this.world){this.reattach=false;this.world.reconnected();break;}this.reattach=false;this.state='playing';this.epoch=packet.epoch;this.travel={path:packet.path,args:packet.args||{}};this.changed();break;
      case 'add':if(!Array.isArray(packet.rows)||packet.rows.some(({index,...row})=>!Number.isInteger(index)||!validReplica(row)))throw Error('오브젝트 추가 오류');world?.add(packet.rows);break;
      case 'remove':world?.remove(ids());break;case 'hide':world?.hide(ids());break;case 'present':world?.present(ids());break;
      case 'rpc':if(!validNetworkRPC({...packet,multicast:true}))throw Error('RPC 오류');if(world&&world.network.events.length<1024)world.network.events.push({type:'rpc',target:packet.target,event:packet.event,args:packet.args,multicast:!!packet.multicast,sender:words(packet.sender,160)});break;
      case 'kicked':this.refusal='kicked';this.kickMessage=words(packet.reason,200);break;
      default:throw Error('알 수 없는 메시지 '+words(packet.type,40));
    }
  }
  dropped(reason){
    this.connection=null;const wait=this.settings.reconnectTime*1000;if(reason!=='lost'||!wait||this.state!=='playing')return this.finish(reason);
    this.saveTicket();const until=Date.now()+wait,generation=this.generation;this.changed('reconnecting');let tries=0;
    const attempt=async()=>{if(this.generation!==generation)return;try{await this.connect(sessionProvider(this.settings.provider),this.settings.target,generation,4000,this.resume);}catch(error){if(this.generation!==generation)return;if(this.refusal||Date.now()>until)return this.finish(this.refusal||'lost');this.retry=setTimeout(attempt,Math.min(3000,300*2**tries++));}};
    this.retry=setTimeout(attempt,200);
  }
  finish(reason){if(!this.active)return;const text=(refusals[reason]||refusals.lost)+(reason==='kicked'&&this.kickMessage?' ('+this.kickMessage+')':'');if(!['lost'].includes(reason))try{this.storage?.removeItem('hb.session.resume');}catch{}this.kickMessage='';this.reset();this.emit('onSessionEnded',{reason,message:text});this.changed(text);}
  setReady(ready){if(this.state!=='lobby')throw Error('준비는 로비에서만 바꿀 수 있어요.');const me=this.players.get(this.me);if(!me)return;me.ready=ready;if(this.isHost)this.playersChanged();else this.control(null,{type:'ready',ready});}
  async leave(){if(!this.active)return;const {hosted,connection,isHost}=this;if(isHost){for(const player of this.players.values()){clearTimeout(player.timer);player.connection?.close('hostLeft');}this.finish('leave');await hosted?.close('hostLeft');}else{if(connection)this.control(null,{type:'leave'});this.connection=null;this.finish('leave');connection?.close('leave');}}
  // ---- sending
  count(message,out){this.traffic[out?'sent':'received']+=message.length;this.traffic[out?'sentPackets':'receivedPackets']++;}
  sendTo(player,bytes,reliable){const connection=player?player.connection:this.connection;if(!connection)return;this.count(bytes,true);connection.send(bytes,reliable);}
  tell(connection,packet){const body=encoder.encode(JSON.stringify(packet)),bytes=new Uint8Array(body.length+1);bytes[0]=MESSAGE.control;bytes.set(body,1);this.count(bytes,true);connection.send(bytes,true);}
  control(player,packet){const connection=player?player.connection:this.connection;if(connection)this.tell(connection,packet);}
  broadcast(packet){for(const player of this.players.values())if(player.connection)this.control(player,packet);}
  rpc(world,packet){
    if(!this.isHost){const row=world.network.replicas.get(packet.target);if((world.network.stateFor(packet.target,row.object)?.owner||row.component.properties?.ownerPeer)!==this.me)throw Error('RPC는 내가 소유한 오브젝트에서만 서버로 보낼 수 있어요.');this.control(null,{type:'rpc',epoch:this.epoch,target:packet.target,event:packet.event,args:packet.args,view:Math.round((world.view||0)*16)/16});return;}
    const out={type:'rpc',epoch:this.epoch,target:packet.target,event:packet.event,args:packet.args,multicast:packet.multicast,sender:this.me},local=()=>world.network.events.push({...out});
    if(packet.multicast){this.broadcast(out);local();return;}const owner=world.network.replicas.get(packet.target).component.properties?.ownerPeer||'host',player=this.players.get(owner);if(player&&player.id!==this.me)this.control(player,out);else local();
  }
  simulate(options){this.simulation=options?validSimulation(options):null;const next=this.simulation||{};this.connection?.simulate(next);for(const player of this.players.values())player.connection?.simulate?.(next);}
  // Is this object decided by the host, so that damage and rules on this machine must leave it alone?
  follows(object){return !this.isHost&&!!object.netFollows;}
  // ---- worlds
  openWorld(host){if(this.state!=='playing'||!this.epoch)return null;this.world?.dispose();return this.world=this.isHost?new ServerWorld(this,host):new ClientWorld(this,host);}
  closeWorld(world){world.dispose();if(this.world===world)this.world=null;}
  // Once per frame of the running game, before its network tick.
  async frame(vm){
    if(this.isHost&&this.world?.vm){for(const player of (this.joining||[]).splice(0))if(this.players.get(player.id)===player)await this.world.admit(vm,player);for(const player of (this.leaving||[]).splice(0))await this.world.remove(vm,player);for(const player of this.players.values())if(player.waiting){player.waiting=false;this.world.ready(player);}}
    if(this.isHost&&(this.dirtyPlayers||this.now()-(this.listed||0)>2000)){this.dirtyPlayers=false;this.listed=this.now();this.broadcast({type:'players',players:this.list()});this.publishInfo();}
  }
  status(){const me=this.players.get(this.me);return {state:this.state,host:this.isHost,dedicated:this.dedicated,me:this.me,name:this.info?.name||'',code:this.hosted?.code||'',address:this.hosted?.address||'',id:this.hosted?.id||this.info?.id||'',maxPlayers:this.info?.maxPlayers||0,ready:!!me?.ready,pawn:me?.pawn||'',scene:this.scene?.path||this.travel?.path||'',data:this.info?.data||{},players:this.active?this.list():[]};}
  stats(){const seconds=Math.max(.001,(this.now()-(this.measured?.at??this.now()))/1000),t=this.traffic,last=this.measured||{...t,at:this.now()},rate=key=>Math.round((t[key]-last[key])/seconds);const out={state:this.state,players:this.players.size,sentPerSecond:rate('sent'),receivedPerSecond:rate('received'),sentPacketsPerSecond:rate('sentPackets'),receivedPacketsPerSecond:rate('receivedPackets'),total:{...t},refused:{...this.refused},warnings:[...this.warnings],simulation:this.simulation,connection:this.connection?.stats()||null,world:this.world?.stats()||null};if(!this.measured||seconds>=1){this.measured={...t,at:this.now()};this.shown=out;}return this.shown&&seconds<1?{...out,...Object.fromEntries(['sentPerSecond','receivedPerSecond','sentPacketsPerSecond','receivedPacketsPerSecond'].map(k=>[k,this.shown[k]]))}:out;}
  async close(){await this.leave();}
}
