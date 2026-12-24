// Runs the session of the game (network-session.js) inside each scene: opens the network world, takes players along when
// the host changes the scene, and turns session news into Blueprint events.
import {NetworkSession} from '../network-session.js';
import {enabledComponent} from '../scene-components.js';
import {sceneWorldPosition} from '../scene-runtime.js';
import {networkSystems} from '../network-systems.js';
export const runtime={id:'multiplayer',create(host){
  const {hooks,operation}=host,game=hooks.game;let world=null;
  if(game?.session?.active){game.session.systems=networkSystems(host);game.session.announce(hooks.scenePath||'',game.arguments||{});world=game.session.openWorld(host);}
  const session=()=>{if(!game)throw Error('이 실행 환경에서는 멀티플레이 세션을 쓸 수 없어요.');return game.session??=new NetworkSession({game:hooks.sessionGame?.id,version:hooks.sessionGame?.version,storage:hooks.storage,log:message=>console.error(message)});};
  const later=promise=>{Promise.resolve(promise).catch(error=>game.session.emit('onSessionFailed',{message:error.message}));};
  const mine=o=>{const id=owner(o);return !game?.session?.world||id===game.session.me;},row=o=>[...host.network.replicas].find(([,r])=>r.object===o);
  const owner=o=>{for(let at=o,depth=0;at&&depth<32;depth++){const found=row(at);if(found)return host.network.stateFor(found[0],at)?.owner||found[1].component.properties?.ownerPeer||'host';at=host.network.link?.vm?.object(at.parent||at.parentId||(at.spawnRoot!==at.id?at.spawnRoot:''));}return 'host';};
  return {services:{
    sessionHost(a){later(session().host({name:a.name,maxPlayers:a.maxPlayers,visibility:a.public===false?'private':'public',playerName:a.playerName,lateJoin:a.lateJoin!==false,reconnectTime:a.reconnectTime,provider:a.provider||'lan'}));},
    sessionFind(a){const s=session();later(s.find({provider:a.provider||'lan',timeout:Math.max(.1,Math.min(10,a.timeout||1))*1000,address:a.address||undefined}).then(rows=>s.emit('onSessionsFound',{count:rows.length,json:JSON.stringify(rows)})));},
    sessionJoin(a){const text=String(a.session||'').trim(),target=/^[0-9a-f]{32}$/.test(text)?{id:text}:/^[A-Za-z0-9]{4}-?[A-Za-z0-9]{4}-?[A-Za-z0-9]{4}$/.test(text)?{code:text}:a.provider&&a.provider!=='lan'?{id:text}:{address:text};if(a.key)target.key=a.key;later(session().join(target,{provider:a.provider||'lan',playerName:a.name}));},
    sessionLeave(){return game?.session?.leave();},
    sessionReady(a){session().setReady(a.ready!==false);},
    sessionStart(a){session().start(a.scene,{force:a.force===true});},
    sessionKick(a){session().kick(a.player,a.reason);},
    sessionSetData(a){let data;try{data=JSON.parse(a.json||'{}');}catch{throw Error('세션 자료는 JSON으로 적어 주세요.');}session().setData(data);},
    sessionInfo(){const s=game?.session?.status()||{state:'none',players:[]};return {state:s.state,isHost:!!s.host,code:s.code||'',address:s.address||'',playerId:s.me||'',count:s.players.length,maxPlayers:s.maxPlayers||0,allReady:s.players.length>0&&s.players.every(p=>p.ready),json:JSON.stringify(s)};},
    sessionPlayer(a){const s=game?.session,p=s?.players.get(a.player||s.me);return {return:!!p,name:p?.name||'',ready:!!p?.ready,connected:!!p?.connected,ping:Math.round(p?.ping||0),pawn:p?.pawn||''};},
    isLocallyControlled(a,{binding,vm}){return {return:mine(host.target(a,binding,vm))};},
    getOwnerPlayer(a,{binding,vm}){return {player:owner(host.target(a,binding,vm))};},
    async setPlayerPawn(a,{vm}){const s=game?.session;if(!s?.world?.authority)throw Error('플레이어 폰은 세션의 서버에서만 바꿀 수 있어요.');const player=s.players.get(a.player);if(!player)throw Error('플레이어가 없어요: '+a.player);await s.world.setPawn(vm,player,a.pawn);},
    async lagCompensatedTrace(a,{binding,vm}){
      const shooter=a.instigator?vm.object(a.instigator==='self'?binding.self:a.instigator):vm.object(binding.self),link=host.network.link,none={return:false,position:[0,0,0],normal:[0,0,0],actor:'',rewound:0};
      if(link&&!link.authority)throw Error('지연 보정 검사는 서버에서만 할 수 있어요. 서버에서 실행되는 RPC 이벤트에 연결하세요.');if(![a.start,a.end].every(v=>Array.isArray(v)&&v.every(Number.isFinite))||Math.hypot(...a.end.map((v,i)=>v-a.start[i]))>10000)throw Error('광선의 시작과 끝을 확인하세요.');
      const ignore=shooter?vm.objects.filter(o=>o===shooter||o.spawnRoot===shooter.id||o.parent===shooter.id).map(o=>o.id):[];
      if(!link){const system=host.physics(vm);await system.ready();const hit=system.query('physicsRaycast',{start:a.start,end:a.end,ignore});return {...none,return:hit.hit,position:hit.position,normal:hit.normal,actor:hit.actor||''};}
      if(shooter&&Math.hypot(...sceneWorldPosition(shooter,vm.objects).map((v,i)=>v-a.start[i]))>4)return none;
      const hit=link.trace({start:a.start,end:a.end,ignore,player:shooter?owner(shooter):null});return {return:hit.hit,position:hit.position,normal:hit.normal,actor:hit.actor,rewound:hit.rewound};
    },
    networkSimulate(a){session().simulate(['delay','jitter','loss','duplicate','reorder'].some(k=>a[k])?{delay:a.delay||0,jitter:a.jitter||0,loss:a.loss||0,duplicate:a.duplicate||0,reorder:a.reorder||0}:null);},
    networkStats(){const s=game?.session?.stats(),c=s?.world?.corrections;return {ping:s?.world?.rttMs||0,sent:(s?.sentPerSecond||0)/1000,received:(s?.receivedPerSecond||0)/1000,corrections:c?.count||0,largest:c?.largest||0,json:JSON.stringify(s||{state:'none'})};},
  },
  async step(vm){
    const s=game?.session;if(!s)return;if(world&&!world.vm&&s.world===world)await world.begin(vm);if(s.world===world)await s.frame(vm);
    for(const {key,args} of s.events.splice(0)){for(const b of [...vm.bindings])if(vm.bindings.includes(b))await vm.emit(b,key,args);if(vm.active===false||vm.stopping)return;}
    if(s.travel&&!vm.sceneRequest){const {path,args}=s.travel;s.travel=null;await operation('openSceneArgs',{scene:path||vm.hooks.scenePath||vm.hooks.startupScene,json:args||{},session:true},{self:undefined,root:{components:[]}},vm);}
  },
  late(vm,delta){if(world?.vm&&game.session.world===world)world.late(vm,delta);},
  dispose(){if(world)game.session.closeWorld(world);}};
}};
