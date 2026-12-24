// One game world of a multiplayer session. The server world is the only one that decides: it reads the commands of the
// players, never their state, and sends every player what changed since the state that player confirmed. The client world
// shows other objects a moment in the past (interpolation), runs the player's own character ahead of the server
// (prediction) and repeats it from the server's answer when the two disagree (reconciliation).
import {Quaternion,Euler,Vector3,MathUtils} from 'three';
import {componentDefaults,enabledComponent} from './scene-components.js';
import {touchComponents,touchTransform} from './object-revision.js';
import {sceneWorldPosition} from './scene-runtime.js';
import {healthOf,healthState} from './health-component.js';
import {ByteWriter,ByteReader,replicaFields,encodeField,sameBytes,quantizeCommand,writeCommands,readCommands} from './network-codec.js';
import {CharacterReplay} from './character-replay.js';

export const MESSAGE={control:1,command:2,snapshot:3,fields:4};
const FIELD=Object.fromEntries(replicaFields.map((f,i)=>[f.key,i])),COUNT=replicaFields.length,TRANSFORM=new Set([FIELD.position,FIELD.rotation,FIELD.scale,FIELD.parent]);
const BIG=900,IDLE_TICKS=60,MAX_AHEAD=60,HISTORY=64,DEG=MathUtils.DEG2RAD;
const settingsOf=row=>({...componentDefaults('NetworkReplica'),...row.component.properties});
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const same=(a,b)=>a===b||Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>v===b[i]);
const quaternion=r=>new Quaternion().setFromEuler(new Euler(r[0]*DEG,r[1]*DEG,r[2]*DEG)),euler=q=>new Euler().setFromQuaternion(q).toArray().slice(0,3).map(v=>v/DEG);
const variableNames=p=>String(p.replicatedVariables||'').split(',').map(s=>s.trim()).filter(Boolean);
const jsonSafe=value=>{const text=JSON.stringify(value);if(text===undefined||text.length>16384)throw Error('복제할 값이 JSON이 아니거나 16 KB를 넘어요.');return text;};

class NetworkWorldBase{
  constructor(session,host){
    this.session=session;this.host=host;this.network=host.network;this.epoch=session.epoch;this.now=session.now;this.physics=null;this.step=1/60;this.disposed=false;this.stepsThisFrame=0;
    this.network.attach(this,{peer:session.me,authority:this.authority});
  }
  object(id){return this.network.replicas.get(id)?.object;}
  bindingsOf(vm,id){return vm.bindings.filter(b=>b.self===id);}
  async begin(vm){this.vm=vm;this.physics=this.host.physics(vm);await this.physics.ready?.();this.step=this.physics.fixedStep||1/60;}
  late(){}
  dispose(){this.disposed=true;this.network.attach(null);}
}

export class ServerWorld extends NetworkWorldBase{
  get authority(){return true;}
  constructor(session,host){super(session,host);this.tick=session.tick;this.entries=new Map();this.byObject=new Map();this.byIndex=[];this.tombstones=new Map();this.rules=null;this.sinceSend=0;this.sends=0;this.sendMs=0;for(const player of session.players.values())player.link=null;}
  async begin(vm){
    await super.begin(vm);const rules=vm.objects.map(o=>enabledComponent(o,'MultiplayerGame')).find(Boolean);this.rules={...componentDefaults('MultiplayerGame'),...rules};this.interval=Math.max(1,Math.round(1/this.step/this.rules.sendRate));
    if(this.rules.playerPawn)await dropScenePawn(this.host,vm);for(const player of [...this.session.players.values()])await this.admit(vm,player);
  }
  // A player of this world: gets a pawn when the scene names one, and state once its own world is loaded.
  async admit(vm,player){
    player.commands=new Map();player.last=null;player.lead=null;player.missed=0;player.viewTick=null;player.commandPacket=0;player.pawn='';if(player.id!==this.session.me)player.link=null;
    if(this.rules.playerPawn){
      const starts=vm.objects.filter(o=>o.kind==='playerStart'),start=starts[player.index%Math.max(1,starts.length)],position=start?sceneWorldPosition(start,vm.objects):[0,1,0];if(player.index>=starts.length)position[0]+=1.5*(player.index-Math.max(0,starts.length-1));
      await this.host.hooks.spawnCatalog?.ensure?.(this.rules.playerPawn);
      const id=(await this.host.operation('sceneSpawn',{blueprintOrPrefab:this.rules.playerPawn,transform:{position,rotation:start?[...start.rotation]:[0,0,0],scale:[1,1,1]},networkOwner:player.id},{self:undefined,root:{components:[]}},vm)).return;
      if(id&&!enabledComponent(vm.object(id),'NetworkReplica'))throw Error('플레이어 폰에 Network Replica 컴포넌트를 넣어 주세요: '+this.rules.playerPawn);
      await this.setPawn(vm,player,id);
    }
    this.session.emit('onPlayerJoined',{player:player.id,name:player.name,pawn:player.pawn});
  }
  async setPawn(vm,player,id){
    for(const o of vm.objects)if(o.id===id||o.spawnRoot===id)o.netRemote=player.id!==this.session.me;
    const object=vm.object(id);if(!object)throw Error('플레이어에게 줄 폰이 없어요.');const row=[...this.network.replicas.values()].find(r=>r.object===object);if(!row)throw Error('플레이어 폰에 Network Replica 컴포넌트를 넣어 주세요: '+(object.name||id));
    if(player.pawn)this.physics.commands?.delete(player.pawn);row.component.properties={...row.component.properties,ownerPeer:player.id};player.pawn=id;player.last=null;
    if(player.id===this.session.me)await possess(this.host,vm,id);this.session.playersChanged();
  }
  async remove(vm,player){const pawn=player.pawn;player.pawn='';this.physics.commands?.delete(pawn);this.session.emit('onPlayerLeft',{player:player.id,name:player.name,pawn});if(pawn&&vm.object(pawn))await this.host.operation('sceneDestroy',{target:pawn},{self:undefined,root:{components:[]}},vm);}
  ready(player){player.commandPacket=0;player.link={index:new Map(),dirty:new Set(),log:new Map(),sequence:0,credit:0,joined:this.tick,bytes:0,fresh:true};}
  // ---- simulation
  tickFrame(){this.stepsThisFrame=0;}
  beforeStep(){
    this.tick++;this.session.tick=this.tick;
    for(const player of this.session.players.values()){
      const object=player.pawn&&this.vm.object(player.pawn);if(!object||player.id===this.session.me)continue;
      // Exactly one command per server step: a client that sends faster gains nothing, one that sends nothing stands still.
      let command=player.commands.get(this.tick);if(command)player.missed=0;else{player.missed++;if(player.last)player.missedTotal=(player.missedTotal||0)+1;player.longest=Math.max(player.longest||0,player.missed);command=player.last&&player.connected&&player.missed<15?{...player.last,jump:false}:{direction:[0,0,0],look:player.last?.look||object.rotation.slice(),jump:false,crouch:player.last?.crouch||false};}
      player.last=command;
      for(const tick of player.commands.keys())if(tick<=this.tick)player.commands.delete(tick);
      const p=this.byObject.get(object)?.settings;if(p&&!p.prediction)continue;
      this.physics.commands?.set(object.id,command);if(command.look.some((v,i)=>v!==object.rotation[i])){object.rotation=[...command.look];touchTransform(object);}
      if(!!command.crouch!==!!player.crouch&&this.canCrouch(object)){player.crouch=command.crouch;this.physics.crouch(object,command.crouch);}
    }
  }
  canCrouch(object){return !!(enabledComponent(object,'CharacterMovement')||enabledComponent(object,'CharacterMovement2D'))&&!!this.physics.crouch;}
  afterStep(){
    const history=Math.min(HISTORY,Math.ceil(this.rules.rewindLimit/this.step)+2);
    for(const player of this.session.players.values()){const object=player.pawn&&this.vm.object(player.pawn);player.state=object&&this.physics.characterState?{tick:this.tick,...this.physics.characterState(object)}:null;}
    for(const entry of this.entries.values()){if(!entry.settings.lagCompensation||!entry.moves)continue;const o=entry.object;(entry.past??=[]).push({tick:this.tick,position:sceneWorldPosition(o,this.vm.objects),rotation:[...o.rotation]});if(entry.past.length>history)entry.past.shift();}
    this.sinceSend++;
  }
  // ---- what changed
  read(entry){
    const {object:o,settings:p}=entry,out=entry.raw,put=(key,value)=>{const i=FIELD[key];if(value===undefined||same(out[i],value))return;out[i]=Array.isArray(value)?[...value]:value;const bytes=encodeField(replicaFields[i],value),before=entry.bytes[i];if(sameBytes(before,bytes))return;entry.bytes[i]=bytes;entry.versions[i]=++this.serial;entry.changed=this.tick;if(before&&TRANSFORM.has(i))entry.moves=true;for(const player of this.session.players.values())player.link?.index.get(entry)?.known&&player.link.dirty.add(entry);};
    if(p.replicateTransform){put('position',o.position);put('rotation',o.rotation);put('scale',o.scale);put('parent',o.parentId||o.parent||'');}
    put('owner',p.ownerPeer||'host');
    const state=p.replicateState,health=state&&healthOf(o)?healthState(o,healthOf(o)):null;
    put('flags',(p.replicateVisibility&&o.visible===false?0:1)|(state&&o.crouched?2:0)|(state&&o.grounded?4:0)|(o.collisionEnabled===false?0:8)|(health?.dead?16:0));
    if(p.replicateProperties)putJson('properties',o.nativeProperties||{});
    const names=variableNames(p);if(names.length){const values={};for(const b of this.bindingsOf(this.vm,o.id))for(const v of b.root.variables||[])if(names.includes(v.name))values[v.name]=b.variables.get(v.id);putJson('variables',values);}
    if(state){if(o.velocity)put('velocity',o.velocity);if(health)put('health',health.current);for(const [key,value] of Object.entries(this.session.systems.read(this,o)))putJson(key,value);}
    function putJson(key,value){if(value===undefined)return;const i=FIELD[key],text=jsonSafe(value);if(entry.text?.[i]===text)return;(entry.text??={})[i]=text;put(key,value);}
  }
  scan(){
    this.serial??=0;
    for(const [id,row] of this.network.replicas){
      const o=row.object;if(this.vm.object(o.id)!==o||o.destroying)continue;let entry=this.entries.get(id);
      if(entry&&entry.object!==o){this.drop(entry);entry=null;}
      if(o.poolActive===false){if(entry)this.drop(entry);continue;}
      if(!entry){entry={id,index:this.byIndex.length,object:o,row,settings:settingsOf(row),raw:[],bytes:[],versions:new Array(COUNT).fill(0),changed:this.tick,moves:false,placed:!o.spawnRoot};this.byIndex.push(entry);this.entries.set(id,entry);this.byObject.set(o,entry);this.tombstones.delete(id);}
      // ponytail: objects that rest are looked at every fourth send; event-driven marks would make huge scenes cheaper.
      else if(!entry.moves&&this.tick-entry.changed>IDLE_TICKS&&(entry.index+this.sends)%4)continue;
      entry.settings=settingsOf(row);if(!entry.settings.enabled){this.drop(entry);continue;}
      try{this.read(entry);}catch(error){this.session.warn((o.name||id)+': '+error.message);}
    }
    for(const [id,entry] of this.entries)if(!this.network.replicas.has(id)||this.vm.object(entry.object.id)!==entry.object)this.drop(entry);
  }
  drop(entry){this.entries.delete(entry.id);this.byObject.delete(entry.object);this.byIndex[entry.index]=null;if(entry.placed)this.tombstones.set(entry.id,entry.settings.ownerPeer||'host');for(const player of this.session.players.values())if(player.link?.index.delete(entry)|player.link?.dirty.delete(entry)|entry.placed&&!!player.link)this.session.control(player,{type:'remove',epoch:this.epoch,ids:[entry.id]});}
  relevant(entry,player,known){
    const root=entry.object.spawnRoot&&this.byObject.get(this.vm.object(entry.object.spawnRoot))||entry,p=root.settings,owner=p.ownerPeer||'host';if(owner===player.id)return true;if(p.ownerOnly)return false;if(!p.relevancyRadius)return true;
    const pawn=player.pawn&&this.vm.object(player.pawn);return !!pawn&&distance(sceneWorldPosition(root.object,this.vm.objects),sceneWorldPosition(pawn,this.vm.objects))<=p.relevancyRadius*(known?1.1:1);
  }
  // ---- what each player gets
  introduce(player){
    const link=player.link,rows=[],hidden=[];if(link.fresh&&player.seen===this.epoch)this.session.control(player,{type:'present',epoch:this.epoch,ids:[...this.entries.keys()]});player.seen=this.epoch;if(link.fresh&&this.tombstones.size)this.session.control(player,{type:'remove',epoch:this.epoch,ids:[...this.tombstones.keys()]});
    for(const entry of this.entries.values()){
      let state=link.index.get(entry);const all=!entry.settings.relevancyRadius&&!entry.settings.ownerOnly&&!entry.object.spawnRoot;if(state?.known&&(all||(entry.index+this.sends)%5))continue;
      const wanted=this.relevant(entry,player,state?.known);if(!state)link.index.set(entry,state={known:false,acked:new Array(COUNT).fill(0),sent:new Array(COUNT).fill(0),at:new Array(COUNT).fill(0),priority:0,told:false});
      if(wanted&&!state.known){
        if(rows.length>=64)continue;const o=entry.object,root=o.spawnRoot&&this.vm.object(o.spawnRoot);state.known=true;state.told=true;state.acked.fill(0);state.sent.fill(0);link.dirty.add(entry);
        rows.push({index:entry.index,id:entry.id,owner:entry.settings.ownerPeer||'host',position:[...o.position],rotation:[...o.rotation],scale:[...o.scale],visible:o.visible!==false,...(root?{spawn:{asset:root.spawnAsset,root:root.id,local:o.spawnLocalId}}:{})});
      }else if(!wanted&&(state.known||!state.told&&entry.placed)){state.known=false;state.told=true;link.dirty.delete(entry);if(hidden.length<256)hidden.push(entry.id);}
    }
    link.fresh=false;if(rows.length)this.session.control(player,{type:'add',epoch:this.epoch,rows});if(hidden.length)this.session.control(player,{type:'hide',epoch:this.epoch,ids:hidden});
  }
  pack(player){
    const link=player.link,budget=this.rules.bytesPerSecond*this.interval*this.step,limit=Math.min(1150,player.connection.maxDatagram),resend=Math.max(4,Math.ceil((player.ping||0)/1000/this.step*1.5)+this.interval*2);link.credit=Math.min(budget*4,link.credit+budget);
    const pawn=player.pawn&&this.vm.object(player.pawn),near=pawn?sceneWorldPosition(pawn,this.vm.objects):null,queue=[];
    for(const entry of link.dirty){const state=link.index.get(entry);if(!state?.known){link.dirty.delete(entry);continue;}const far=near&&entry.settings.replicateTransform?distance(near,sceneWorldPosition(entry.object,this.vm.objects)):0;state.priority+=entry.settings.priority*(entry.object===pawn?4:1)/(1+far/30);queue.push([entry,state]);}
    queue.sort((a,b)=>b[1].priority-a[1].priority);let at=0,first=true;
    do{
      const w=new ByteWriter(1200),sequence=++link.sequence,log=[];w.u8(MESSAGE.snapshot).uint(this.epoch).uint(sequence).uint(this.tick);
      if(first){const s=player.state;w.u8(1|(s?2:0)).int(player.lead??0).u8(player.lead===null?0:1).uint(player.commandPacket);if(s){const under=s.ground&&this.byObject.get(this.vm.object(s.ground)),ground=under?.moves?under:null,base=ground?sceneWorldPosition(ground.object,this.vm.objects):[0,0,0];w.uint(s.tick).uint(ground?ground.index+1:0);for(const [i,v] of s.position.entries())w.f32(v-base[i]);for(const v of s.velocity)w.f32(v);w.u8((s.grounded?1:0)|(s.crouched?2:0)).int(s.launched);}player.lead=null;}else w.u8(0);
      for(;at<queue.length;at++){
        const [entry,state]=queue[at];if(!first&&link.credit<=0)break;const fields=[];let mask=0,size=8;
        for(let i=0;i<COUNT;i++){const version=entry.versions[i];if(!version||version<=state.acked[i]||version===state.sent[i]&&this.tick-state.at[i]<resend)continue;const bytes=entry.bytes[i];
          if(bytes.length>BIG){const big=new ByteWriter(bytes.length+16).u8(MESSAGE.fields).uint(this.epoch).uint(this.tick).uint(entry.index).u16(1<<i).raw(bytes).done();this.session.sendTo(player,big,true);state.acked[i]=state.sent[i]=version;link.credit-=big.length;continue;}
          if(w.length+size+bytes.length>limit)continue;mask|=1<<i;size+=bytes.length;fields.push([i,version,bytes]);}
        if(!mask){if(entry.versions.every((v,i)=>v<=state.acked[i]))link.dirty.delete(entry);if(w.length>limit-40)break;continue;}
        w.uint(entry.index).u16(mask);for(const [i,version,bytes] of fields){w.raw(bytes);state.sent[i]=version;state.at[i]=this.tick;log.push([entry,i,version]);}state.priority=0;if(w.length>limit-60){at++;break;}
      }
      const bytes=w.done();link.log.set(sequence,log);if(link.log.size>256)link.log.delete(link.log.keys().next().value);link.credit-=bytes.length;link.bytes+=bytes.length;this.session.sendTo(player,bytes,false);first=false;
    }while(at<queue.length&&link.credit>0);
  }
  late(){
    if(this.sinceSend<this.interval)return;this.sinceSend=0;this.sends++;const started=performance.now();this.scan();
    for(const player of this.session.players.values())if(player.link&&player.connection){this.introduce(player);this.pack(player);}
    this.sendMs+=performance.now()-started;
  }
  // ---- what players say (already limited in size and rate by the session)
  command(player,reader){
    const epoch=reader.uint();if(epoch!==this.epoch||!player.link)return;const packet=reader.uint(),ack=reader.uint(),bits=reader.uint(),view=reader.uint()/16,ping=reader.u16(),{from,commands}=readCommands(reader);if(reader.left)throw Error('입력 명령 길이 오류');
    player.ping=ping;const fresh=packet>player.commandPacket;if(fresh)player.commandPacket=packet;if(view)player.viewTick=Math.min(this.tick,view);
    for(let i=0;i<32;i++)if(i===0||bits/2**(i-1)&1)this.acknowledge(player,ack-i);
    if(!commands.length)return;const newest=from+commands.length-1;if(fresh)player.lead=Math.min(player.lead??Infinity,newest-this.tick);
    commands.forEach((command,i)=>{const tick=from+i;if(tick>this.tick&&tick<=this.tick+MAX_AHEAD&&!player.commands.has(tick)){player.commands.set(tick,command);player.missed=0;}});
  }
  acknowledge(player,sequence){const log=player.link.log.get(sequence);if(!log)return;player.link.log.delete(sequence);for(const [entry,i,version] of log){const state=player.link.index.get(entry);if(state&&state.acked[i]<version)state.acked[i]=version;}}
  // Replicated objects where this player saw them, never further back than the rewind limit of the scene.
  rewound(view){const oldest=this.tick-this.rules.rewindLimit/this.step,at=Math.max(oldest,Math.min(this.tick,view??this.tick)),rows=new Map();for(const entry of this.entries.values()){const past=entry.past;if(!past?.length||!entry.settings.lagCompensation)continue;let i=past.length-1;while(i>0&&past[i].tick>at)i--;const a=past[i],b=past[Math.min(i+1,past.length-1)],t=b.tick>a.tick?Math.max(0,Math.min(1,(at-a.tick)/(b.tick-a.tick))):0;rows.set(entry.object,{position:a.position.map((v,k)=>v+(b.position[k]-v)*t),rotation:quaternion(a.rotation).slerp(quaternion(b.rotation),t)});}return {tick:at,rows};}
  // A ray against the world as the player saw it: moving targets are tested where they were, everything else where it is.
  trace({start,end,ignore=[],player}){
    const who=player&&this.session.players.get(player),view=player===this.session.me||!who?this.tick:who.rpcView??who.viewTick,{tick,rows}=this.rewound(view),skip=new Set(ignore),result={hit:false,position:[0,0,0],normal:[0,0,0],actor:'',rewound:(this.tick-tick)*this.step};
    let best=Infinity;const length=distance(start,end),take=(hit,back)=>{if(!hit?.hit)return;const point=back?back(hit.position,true):hit.position,far=distance(start,point);if(far<best){best=far;Object.assign(result,{hit:true,position:point,normal:back?back(hit.normal,false):hit.normal,actor:hit.actor});}};
    take(this.physics.query('physicsRaycast',{start,end,ignore:[...skip,...[...rows.keys()].map(o=>o.id)]}));
    for(const [object,then] of rows){
      if(skip.has(object.id)||object.collisionEnabled===false)continue;const direction=new Vector3(...end).sub(new Vector3(...start)).normalize(),toTarget=new Vector3(...then.position).sub(new Vector3(...start)),along=Math.max(0,Math.min(length,toTarget.dot(direction)));if(toTarget.addScaledVector(direction,-along).length()>10*Math.max(1,...object.scale.map(Math.abs)))continue;
      const now=sceneWorldPosition(object,this.vm.objects),turned=quaternion(object.rotation).multiply(then.rotation.clone().invert()),into=(v,point)=>{const p=new Vector3(...v);if(point)p.sub(new Vector3(...then.position));p.applyQuaternion(turned);if(point)p.add(new Vector3(...now));return p.toArray();},inverse=turned.clone().invert(),back=(v,point)=>{const p=new Vector3(...v);if(point)p.sub(new Vector3(...now));p.applyQuaternion(inverse);if(point)p.add(new Vector3(...then.position));return p.toArray();};
      take(this.physics.query('physicsRaycast',{start:into(start,true),end:into(end,true),ignore:[]},{allowed:new Set([object.id])}),back);
    }
    return result;
  }
  rpc(packet){this.session.rpc(this,packet);}
  receiving(event){this.caller=event?.sender||null;const player=event&&this.session.players.get(event.sender);if(player)player.rpcView=event.view;else for(const p of this.session.players.values())delete p.rpcView;}
  stats(){return {tick:this.tick,objects:this.entries.size,sendRate:1/(this.interval*this.step),sendMs:this.sends?this.sendMs/this.sends:0,players:[...this.session.players.values()].filter(p=>p.link&&p.connection).map(p=>({id:p.id,waiting:p.link.dirty.size,stateBytes:p.link.bytes,missedCommands:p.missedTotal||0,longestGap:p.longest||0}))};}
}

export async function possess(host,vm,id){
  const gameplay=host.hooks.gameplay;if(!gameplay||gameplay.pawn===id)return;await dropScenePawn(host,vm);
  if(gameplay.controller&&vm.object(gameplay.controller))await host.operation('possess',{controller:gameplay.controller,pawn:id},{self:undefined,root:{components:[]}},vm);gameplay.pawn=id;
}
// The scene's own start pawn is for playing alone; with network pawns it would stand around on every screen.
async function dropScenePawn(host,vm){
  const old=vm.object(host.hooks.gameplay?.pawn);if(old&&!enabledComponent(old,'NetworkReplica')&&old.frameworkRole==='pawn')await host.operation('sceneDestroy',{target:old.id},{self:undefined,root:{components:[]}},vm);
}

export class ClientWorld extends NetworkWorldBase{
  get authority(){return false;}
  constructor(session,host){
    super(session,host);this.entries=[];this.byId=new Map();this.byObject=new WeakMap();this.tick=0;this.view=0;this.clock=null;this.jitter=0;this.rate=1;this.interval=2;this.delay=.1;this.sequence=0;this.received=[];this.packet=0;this.sentAt=new Map();this.rtt=null;this.commands=[];this.own=null;this.replay=new CharacterReplay();this.offset=[0,0,0];this.pawn=null;this.settle=0;this.corrections={count:0,largest:0,largestShown:0,fastestShown:0,last:0,snaps:0,clockSteps:0,clockLargest:0};this.sinceSend=0;this.log=[];
  }
  async begin(vm){await super.begin(vm);this.session.control(null,{type:'world',epoch:this.epoch});}
  entry(index){return this.entries[index]??={index,id:'',ticks:[],value:{},samples:[],pending:new Set()};}
  // ---- messages
  add(rows){for(const {index,...row} of rows){const entry=this.entry(index);entry.id=row.id;this.byId.set(row.id,entry);entry.value={position:row.position,rotation:row.rotation,scale:row.scale,parent:'',...entry.value,owner:entry.value.owner??row.owner};if(!entry.samples.length)entry.samples.push(this.sampleOf(entry,0));/* moves may overtake this message and know only what changed */for(const sample of entry.samples)for(const key of ['position','rotation','scale','parent'])sample[key]??=entry.value[key];for(const key of Object.keys(entry.value))entry.pending.add(key);this.network.receive(row);}}
  remove(ids){for(const id of ids){const entry=this.byId.get(id);if(entry){this.entries[entry.index]=undefined;this.byId.delete(id);}this.network.receive({id,owner:'host',deleted:true});}}
  hide(ids){for(const id of ids){this.network.removals.set(id,{hidden:true,row:this.network.remote.get(id)});this.network.remote.delete(id);}}
  sampleOf(entry,tick){const {position,rotation,scale,parent}=entry.value;return {tick,position,rotation,scale,parent};}
  records(reader,tick){
    while(reader.left){const index=reader.uint(),mask=reader.u16(),entry=this.entry(index);if(index>1e6)throw Error('복제 번호 오류');let moved=false;
      for(let i=0;i<COUNT;i++){if(!(mask&1<<i))continue;const value=replicaFields[i].read(reader),key=replicaFields[i].key;if(tick<(entry.ticks[i]??-1))continue;entry.ticks[i]=tick;entry.value[key]=value;if(TRANSFORM.has(i))moved=true;else entry.pending.add(key);}
      if(moved)this.push(entry,tick);
    }
  }
  push(entry,tick){
    const last=entry.samples.at(-1),next=this.sampleOf(entry,tick);if(last&&last.tick>=tick){Object.assign(last,next,{tick:last.tick});return;}
    // Nothing was sent while the object rested, so it starts to move from its old place now, not since then.
    if(last&&tick-last.tick>this.interval*3)entry.samples.push({...last,tick:tick-this.interval});entry.samples.push(next);if(entry.samples.length>64)entry.samples.shift();
  }
  snapshot(reader){
    const epoch=reader.uint();if(epoch!==this.epoch)return;const sequence=reader.uint(),tick=reader.uint(),bits=reader.u8(),at=this.now();
    if(this.received.includes(sequence)||sequence<=this.sequence-32)return;this.received.push(sequence);if(this.received.length>40)this.received.shift();
    const step=this.step*1000,offset=tick*step-at;
    if(!this.clock||Math.abs(offset-this.clock.offset)>500)this.clock={offset,tick};else{const off=offset-this.clock.offset;this.jitter+=(Math.abs(off)-this.jitter)*.05;this.clock.offset+=off*.05;}
    if(sequence>this.sequence){if(this.sequence&&sequence===this.sequence+1&&tick>this.newest)this.interval+=(tick-this.newest-this.interval)*.1;this.sequence=sequence;this.newest=Math.max(this.newest||0,tick);}
    if(bits&1){
      const lead=reader.int(),known=reader.u8(),answered=reader.uint(),sent=this.sentAt.get(answered);
      if(sent!==undefined){const rtt=at-sent;this.rtt=this.rtt===null?rtt:this.rtt+(rtt-this.rtt)*.1;for(const key of this.sentAt.keys())if(key<=answered)this.sentAt.delete(key);}
      if(bits&2){const own={tick:reader.uint(),ground:reader.uint(),position:[reader.f32(),reader.f32(),reader.f32()],velocity:[reader.f32(),reader.f32(),reader.f32()]},flags=reader.u8();own.grounded=!!(flags&1);own.crouched=!!(flags&2);own.launched=reader.int();if(!this.own||own.tick>this.own.tick)this.own=own;}
      if(known&&answered>=this.settle){const target=3+Math.ceil(this.interval)+Math.ceil(this.jitter*2/step),error=target-lead;this.lead=lead;
        // Commands that come late are lost, so the clock steps ahead at once; the server repeats the last input meanwhile.
        if(lead<0){if(this.settled){this.corrections.clockSteps++;this.corrections.clockLargest=Math.max(this.corrections.clockLargest,error);}const last=this.commands.at(-1);for(let i=0;i<Math.min(error,120);i++){this.tick++;if(last)this.commands.push({...last,jump:false,state:null,tick:this.tick});}this.settle=this.packet+1;this.rate=1;}else this.settled=true;
        if(error<-30){this.tick=Math.max(1,this.tick+error);this.commands=[];this.settle=this.packet+1;this.rate=1;}else if(lead>=0)this.rate=1+Math.max(-.05,Math.min(.05,error*.01));}
    }
    if(!this.tick)this.tick=tick+10;this.records(reader,tick);
  }
  fields(reader){if(reader.uint()!==this.epoch)return;this.records(reader,reader.uint());}
  // ---- frame
  serverTick(){return this.clock?(this.now()+this.clock.offset)/(this.step*1000):0;}
  viewTick(){const wanted=Math.max(.05,Math.min(.25,(2*this.interval*this.step)+this.jitter*2.5/1000+.01));this.delay+=(wanted-this.delay)*.01;return Math.max(0,this.serverTick()-this.delay/this.step);}
  async tickFrame(delta,vm){
    if(!this.vm)return;this.frames=(this.frames||0)+1;
    this.stepsThisFrame=0;this.view=this.viewTick();const mine=vm.object(this.session.players.get(this.session.me)?.pawn||'');let pawnEntry=null;
    for(const entry of this.byId.values()){
      const row=this.network.replicas.get(entry.id),o=row?.object;if(!o||vm.object(o.id)!==o||o.destroying)continue;const p=settingsOf(row),own=o===mine,predicted=own&&p.prediction&&!!this.physics.commands;
      if(own)pawnEntry=entry;if(row.hiddenState){if(!this.network.remote.has(entry.id))continue;Object.assign(o,row.hiddenState);delete row.hiddenState;touchComponents(o);await this.host.hooks.update?.(o);}
      if(entry.object!==o){entry.object=o;o.netFollows=p.replicateState;this.byObject.set(o,entry);for(const key of Object.keys(entry.value))entry.pending.add(key);}
      const remote=this.network.remote.get(entry.id);if(remote&&entry.value.owner&&remote.owner!==entry.value.owner)remote.owner=entry.value.owner;
      const foreign=remote?.owner!==this.session.me;for(const part of o.spawnRoot===o.id?vm.objects.filter(x=>x.spawnRoot===o.id&&x.netRemote!==foreign):o.netRemote!==foreign?[o]:[])part.netRemote=foreign;
      if(own&&this.pawn!==o){this.pawn=o;this.commands=[];this.offset=[0,0,0];await possess(this.host,vm,o.id);if(this.disposed)return;}
      const proxy=p.replicateTransform&&!predicted;if(!!o.netProxy!==proxy){o.netProxy=proxy;touchComponents(o);}
      if(proxy&&!this.session.systems.holds(this,o,entry))this.place(o,entry);
      // Whatever a client changed by itself in values the server decides is put back within half a second.
      if((this.frames+entry.index)%30===0){entry.pending.add('flags');entry.pending.add('health');}if(entry.pending.size)await this.applyFields(vm,o,entry,p,own);
    }
    if(!pawnEntry)this.pawn=null;if(this.pawn&&this.own&&!this.pawn.netProxy&&!this.session.systems.holds(this,this.pawn,pawnEntry)){this.reconcile(vm,this.pawn);}
  }
  place(o,entry){
    const rows=entry.samples,at=this.view;while(rows.length>2&&rows[1].tick<=at)rows.shift();const a=rows[0];if(!a?.position)return;const b=rows[1]&&at>a.tick?rows[1]:a,t=b.tick>a.tick?Math.min(1,(at-a.tick)/(b.tick-a.tick)):1,jump=a.parent!==b.parent||distance(a.position,b.position)>Math.max(3,(b.tick-a.tick)*this.step*60);
    const position=t>=1||jump?b.position:a.position.map((v,i)=>v+(b.position[i]-v)*t),rotation=t>=1||jump?b.rotation:same(a.rotation,b.rotation)?a.rotation:euler(quaternion(a.rotation).slerp(quaternion(b.rotation),t)),scale=t>=1?b.scale:a.scale.map((v,i)=>v+(b.scale[i]-v)*t),parent=(t>=1?b:a).parent||'';
    if((o.parentId||o.parent||'')!==parent){const target=parent&&(this.vm.object(parent)||null);if(target===null)return;if(parent)o.parentId=o.parent=parent;else{delete o.parent;delete o.parentId;}const group=this.host.hooks.mesh?.(o.id),holder=target?this.host.hooks.mesh?.(target.id):this.host.hooks.scene?.();if(group&&holder)holder.add(group);touchComponents(o);}
    if(same(o.position,position)&&same(o.rotation,rotation)&&same(o.scale,scale))return;o.position=[...position];o.rotation=[...rotation];o.scale=[...scale];touchTransform(o);(this.host.hooks.moved||this.host.hooks.update)?.(o);
  }
  async applyFields(vm,o,entry,p,own){
    const v=entry.value,changed=[...entry.pending];entry.pending.clear();const say=[];
    for(const key of changed){const value=v[key];if(value===undefined)continue;
      if(key==='flags'){
        if(p.replicateVisibility&&o.visible!==!!(value&1)){o.visible=!!(value&1);this.host.hooks.update?.(o);say.push(['visible',o.visible]);}
        if((o.collisionEnabled!==false)!==!!(value&8)){o.collisionEnabled=!!(value&8);touchComponents(o);}
        const crouched=!!(value&2);if(!own&&this.physics.crouch&&(entry.crouched||false)!==crouched&&(enabledComponent(o,'CharacterMovement')||enabledComponent(o,'CharacterMovement2D'))){entry.crouched=crouched;try{this.physics.crouch(o,crouched);}catch{o.crouched=crouched;}say.push(['crouched',crouched]);}
        if(!own)o.grounded=!!(value&4);const h=healthOf(o);if(h&&p.replicateState){const s=healthState(o,h),dead=!!(value&16);if(s.dead!==dead){s.dead=dead;say.push(['dead',dead]);}}
      }else if(key==='health'){const h=healthOf(o);if(h){const s=healthState(o,h);if(s.current!==value){s.current=value;say.push(['health',value]);}}
      }else if(key==='velocity'){if(!own)o.velocity=[...value]; // for animation and sound; a proxy is placed, not pushed
      }else if(key==='owner'){say.push(['owner',value]);
      }else if(key==='properties'){if(this.network.applyProperties(o,value,vm))say.push(['properties',value]);
      }else if(key==='variables'){for(const b of this.bindingsOf(vm,o.id))for(const row of b.root.variables||[])if(Object.hasOwn(value,row.name)&&variableNames(p).includes(row.name)&&this.network.validVariable(row,value[row.name])){const next=structuredClone(value[row.name]);if(JSON.stringify(b.variables.get(row.id))!==JSON.stringify(next)){b.variables.set(row.id,next);say.push([row.name,next]);}}
      }else if(!TRANSFORM.has(FIELD[key]))try{if(await this.session.systems.apply(this,o,entry,key,value,own))say.push([key,value]);}catch(error){this.session.warn((o.name||o.id)+': '+error.message);}
    }
    for(const [name,value] of say)for(const b of this.bindingsOf(vm,o.id))await vm.emit(b,'onReplicated',{name,json:JSON.stringify(value)});
  }
  // ---- prediction
  beforeStep(){
    this.stepsThisFrame++;if(!this.clock)return;this.tick++;const o=this.pawn;if(!o||o.netProxy){this.commands=[];return;}
    // A second physics step in one frame has no new input of its own; the first step's input goes on.
    // Input counts from the moment the clock fits (about one round trip after loading); earlier commands would be lost.
    const own=this.stepsThisFrame>1&&this.intent?{...this.intent,jump:false}:this.physics.characterIntent(o),intent=this.settled?own:{...own,direction:[0,0,0],jump:false};this.intent=intent;const command={...quantizeCommand({...intent,look:o.rotation}),tick:this.tick};
    this.physics.commands.set(o.id,command);this.commands.push(command);if(this.commands.length>120)this.commands.shift();this.sinceSend++;
  }
  afterStep(){const o=this.pawn,last=this.commands.at(-1);if(!o||!last||last.tick!==this.tick)return;const s=this.physics.characterState(o);last.state={...s,...this.relative(s.position,s.ground)};}
  // On something that moves by the network the position counts from there: this client sees it later than the server.
  relative(position,ground){const entry=ground&&this.byObject.get(this.vm.object(ground));if(!entry||entry.samples.length<2)return {base:0,local:position};const base=sceneWorldPosition(entry.object,this.vm.objects);return {base:entry.index+1,local:position.map((v,i)=>v-base[i])};}
  reconcile(vm,o){
    const own=this.own;if(own.tick===this.handled)return;this.handled=own.tick;if(this.commands[0]?.tick>own.tick)return; // the clock was just moved; the first command after that is not answered yet
    const guess=this.commands.find(c=>c.tick===own.tick)?.state;this.commands=this.commands.filter(c=>c.tick>own.tick);
    const ground=own.ground?this.entries[own.ground-1]?.object:null;if(own.ground&&!ground)return;const base=ground?sceneWorldPosition(ground,vm.objects):[0,0,0],position=own.position.map((v,i)=>v+base[i]);
    if(guess){const mine=guess.base===own.ground?guess.local:guess.position,theirs=guess.base===own.ground?own.position:position;if(distance(mine,theirs)<.01&&distance(guess.velocity,own.velocity)<.15)return;}
    const before=sceneWorldPosition(o,vm.objects),start={position,velocity:own.velocity,grounded:own.grounded,crouched:own.crouched,launched:own.launched,ground:ground?.id||''},states=this.commands.length?this.replay.run(this.physics,o,start,this.commands):[];
    this.commands.forEach((c,i)=>{const s=states?.[i];if(s)c.state={...s,...this.relative(s.position,own.ground?ground.id:'')};});const final=states?.at(-1)||start,moved=distance(before,final.position);
    this.physics.setCharacterState(o,final);this.corrections.count++;this.corrections.last=moved;this.corrections.largest=Math.max(this.corrections.largest,moved);
    if(moved>3){this.offset=[0,0,0];this.corrections.snaps++;}else this.offset=this.offset.map((v,i)=>v+before[i]-final.position[i]);
  }
  late(vm,delta){
    const o=this.pawn;if(o&&!o.netProxy&&this.offset.some(v=>v)){
      // The screen slides over a correction: fast enough to stay honest, too slow to see as a jump.
      const far=Math.hypot(...this.offset),/* a large one glides at 6 m/s at most */keep=Math.max(Math.exp(-delta*10),1-6*delta/far),next=this.offset.map(v=>Math.abs(v*keep)<.0005?0:v*keep);this.corrections.largestShown=Math.max(this.corrections.largestShown,distance(this.offset,next));if(delta>0)this.corrections.fastestShown=Math.max(this.corrections.fastestShown,distance(this.offset,next)/delta);this.offset=next;const mesh=this.host.hooks.mesh?.(o.id);if(mesh&&!o.parentId&&!o.parent){mesh.position.set(o.position[0]+next[0],o.position[1]+next[1],o.position[2]+next[2]);touchTransform(o);}
    }
    if(!this.clock||this.commands.length&&this.sinceSend<2||!this.commands.length&&this.now()-(this.lastSend||0)<33)return;this.sinceSend=0;this.lastSend=this.now();
    let bits=0;for(const s of this.received){const back=this.sequence-s;if(back>0&&back<=31)bits+=2**(back-1);}
    const recent=this.commands.slice(-12),w=new ByteWriter(200);this.packet++;this.sentAt.set(this.packet,this.now());if(this.sentAt.size>256)this.sentAt.delete(this.sentAt.keys().next().value);
    w.u8(MESSAGE.command).uint(this.epoch).uint(this.packet).uint(this.sequence).uint(bits).uint(Math.max(0,Math.round(this.view*16))).u16(Math.min(65535,Math.round(this.rtt||0)));writeCommands(w,recent[0]?.tick||0,recent);this.session.sendTo(null,w.done(),false);
  }
  rpc(packet){this.session.rpc(this,packet);}
  // The line came back: ask for everything again; whatever the server does not name any more is gone.
  reconnected(){this.settled=false;this.sequence=0;this.newest=0;this.received=[];this.own=null;this.sentAt.clear();this.settle=this.packet+1;this.session.control(null,{type:'world',epoch:this.epoch});}
  present(ids){const keep=new Set(ids);this.remove([...this.byId.keys()].filter(id=>!keep.has(id)));}
  stats(){return {tick:this.tick,objects:this.byId.size,rttMs:this.rtt===null?null:Math.round(this.rtt),jitterMs:Math.round(this.jitter*10)/10,interpolationMs:Math.round(this.delay*1000),lead:this.lead??null,clockRate:this.rate,unconfirmedCommands:this.commands.length,corrections:{...this.corrections}};}
  dispose(){super.dispose();this.replay.dispose();for(const entry of this.byId.values())if(entry.object){delete entry.object.netProxy;delete entry.object.netRemote;delete entry.object.netFollows;touchComponents(entry.object);}}
}
