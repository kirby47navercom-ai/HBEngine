// Multiplayer test without looking at a screen: a server and N players as separate hidden processes on this PC (loopback
// only), scripted inputs per player, a simulated bad line, and a comparison of all worlds at the end.
//   import {runMultiplayerTest} from './net-playtest.mjs'   or   node tools/net-playtest.mjs <project> '{"players":2,...}'
import path from 'node:path';
import {spawn} from 'node:child_process';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {componentDefaults} from '../prototype/scene-components.js';
import {checkKey} from './mcp-steps.mjs';
import {catalog,makeNode} from '../prototype/blueprint-model.js';
const self=fileURLToPath(import.meta.url);
const round=v=>Array.isArray(v)?v.map(n=>Math.round(n*1000)/1000):typeof v==='number'?Math.round(v*1000)/1000:v;

// The replicated objects of one world in a form that two machines can compare.
export function worldDigest(network,vm){
  const out={},link=network.link,systems=link?.session.systems;for(const [id,row] of network.replicas){const o=row.object;if(vm.object(o.id)!==o||o.poolActive===false||row.hiddenState)continue;const p={...componentDefaults('NetworkReplica'),...row.component.properties},names=String(p.replicatedVariables||'').split(',').map(s=>s.trim()).filter(Boolean),variables={};for(const b of vm.bindings)if(b.self===o.id)for(const v of b.root.variables||[])if(names.includes(v.name))variables[v.name]=b.variables.get(v.id);
    const looks=systems?.read(link,o)||{};out[id]={name:o.name,owner:network.stateFor(id,o)?.owner||p.ownerPeer||'host',position:round(o.position),rotation:round(o.rotation),visible:o.visible!==false,parent:o.parentId||o.parent||'',crouched:!!o.crouched,...(o.healthState?{health:round(o.healthState.current),dead:!!o.healthState.dead}:{}),...(names.length?{variables}:{}),...(looks.ragdoll!==undefined?{fallen:!!looks.ragdoll}:{}),...(looks.destruction?{broken:looks.destruction}:{}),...(looks.animation?{animation:looks.animation}:{})};}
  return out;
}
export function compareWorlds(server,client,{tolerance=.02,own}={}){
  const differences=[];for(const id of new Set([...Object.keys(server),...Object.keys(client)])){const a=server[id],b=client[id];if(!a||!b){differences.push({id,name:(a||b).name,field:'exists',server:!!a,client:!!b});continue;}
    // A fallen body lies where each machine's own ragdoll put it.
    if(!a.fallen||!b.fallen)for(const key of ['position','rotation'])if(a[key].some((v,i)=>{let d=Math.abs(v-b[key][i]);if(key==='rotation')d=Math.min(d,Math.abs(360-d));return d>(key==='rotation'?.5:tolerance);}))differences.push({id,name:a.name,field:key,server:a[key],client:b[key]});
    for(const key of ['owner','visible','parent','crouched','health','dead','variables','fallen','broken',...(a.owner===own?[]:['animation'])])if(JSON.stringify(a[key])!==JSON.stringify(b[key]))differences.push({id,name:a.name,field:key,server:a[key],client:b[key]});}
  return differences;
}

export async function runMultiplayerTest(project,{players=2,perProcess=1,seconds=5,settle=2,scene,inputs={},network={},dedicated=true,maxPlayers,tolerance=.02,simulateServer,actions,lateJoin=0,env={},maxOldSpace,overlay,signal}={}){
  if(!Number.isInteger(players)||players<1||players>32)throw Error('플레이어 수는 1–32로 정해 주세요.');if(!Number.isFinite(seconds)||seconds<=0||seconds>300||!Number.isFinite(settle)||settle<0||settle>30)throw Error('검사 시간은 300초, 안정 시간은 30초까지예요.');
  signal?.throwIfAborted();const children=[],failures=[],any=promise=>Promise.race([promise,...failures]),start=options=>{const child=spawn(process.execPath,[...(maxOldSpace?['--max-old-space-size='+maxOldSpace]:[]),self,'--child'],{stdio:['ignore','pipe','pipe','ipc'],windowsHide:true,env:{...process.env,...env,HB_NET_BIND:'127.0.0.1'}});let text='';for(const stream of [child.stdout,child.stderr])stream.on('data',d=>{text=(text+d).slice(-6000);});const waits=new Map(),seen=new Map();child.on('message',m=>{seen.set(m.event,m);waits.get(m.event)?.resolve(m);});const row={child,name:options.role==='server'?'서버':'플레이어 '+(options.first+1),last:()=>[...seen.keys()].at(-1)+' '+(seen.get('state')?.text||'')+text.slice(-300),log:()=>text,next:event=>seen.has(event)?Promise.resolve(seen.get(event)):new Promise(resolve=>waits.set(event,{resolve}))};row.failed=new Promise((_,reject)=>child.on('exit',code=>{setTimeout(()=>reject(Error((options.role==='server'?'서버':'플레이어 '+(options.first+1))+' 프로세스가 끝났어요 ('+code+', 마지막 단계 '+([...seen.keys()].at(-1)||'시작 전')+'): '+(text.split('\n').find(line=>/Error\b.*:/.test(line))||'')+'\n'+text.slice(-1500))),options.role==='server'?0:300);}));row.failed.catch(()=>{});failures.push(row.failed);child.send({project:path.resolve(project),overlay,...options});children.push(row);return row;};
  const cancel=()=>{failures.push(Promise.reject(Error('실행을 취소했어요.')));for(const {child} of children)child.kill();};signal?.addEventListener('abort',cancel,{once:true});
  const timeout=setTimeout(()=>{failures.push(Promise.reject(Error('시험이 시간 안에 끝나지 않았어요: '+children.map(c=>c.name+' '+(c.last()||'시작 중')).join(', '))));for(const {child} of children)child.kill();},(seconds+settle+lateJoin+60)*1000);
  try{
    const host=start({role:'server',players,dedicated,scene,seconds,settle,maxPlayers:maxPlayers||Math.max(players,2),simulate:simulateServer,actions,inputs:dedicated?undefined:inputs[0]}),{address}=await any(host.next('ready')),clients=[],late=[];
    for(let first=dedicated?0:1;first<players;first+=perProcess){const count=Math.min(perProcess,players-first);const make=seconds=>start({role:'client',address,first,count,seconds,settle,network,inputs:Array.from({length:count},(_,i)=>inputs[first+i]||[])});if(lateJoin&&first+perProcess>=players)late.push(()=>make(Math.max(.1,seconds-lateJoin)));else clients.push(make(seconds));}
    await any(Promise.all(clients.map(c=>c.next('playing'))));for(const c of [host,...clients])c.child.send({go:true});
    for(const join of late){await new Promise(resolve=>setTimeout(resolve,lateJoin*1000));const c=join();clients.push(c);await any(c.next('playing'));c.child.send({go:true});}
    const reports=await any(Promise.all(clients.map(c=>c.next('report'))));host.child.send({finish:true});const server=await any(host.next('report')),rows=reports.flatMap(r=>r.players);for(const c of children)if(c.child.connected)c.child.send({quit:true});
    const compared=rows.map(r=>({player:r.player,name:r.name,differences:compareWorlds(server.world,r.world,{tolerance,own:r.player})}));
    return {players,agree:compared.every(c=>!c.differences.length),compared,server:{world:server.world,...server.measured,peak:server.peak,stats:server.stats,scene:server.scene,events:server.events,logs:server.logs},clients:rows.map(({world,...r})=>r)};
  }finally{clearTimeout(timeout);signal?.removeEventListener('abort',cancel);await Promise.all(children.map(({child})=>new Promise(resolve=>{if(child.exitCode!==null||child.signalCode!==null)return resolve();const timer=setTimeout(()=>child.kill(),4000);child.on('exit',()=>{clearTimeout(timer);resolve();});})));}
}

// The same test for AI clients: inputs in one list with a player number, a short answer, unsaved documents included.
export async function playersReport(source,{players=2,seconds=5,settle=2,inputs=[],network,scene,dedicated=true,lateJoinSeconds=0,objects=[]}={},signal){
  if(!Array.isArray(inputs)||inputs.length>2000)throw Error('inputs는 2000개 이하 목록이에요.');const perPlayer={},actions=[];
  for(const [i,{player,until,...row}] of inputs.entries()){
    const where='inputs['+i+']';if(!Number.isInteger(player)||player<0||player>players)throw Error(where+'.player는 1–'+players+' 번호예요. 서버에서 할 일은 0으로 적으세요.');if(!(row.at>=0&&row.at<seconds))throw Error(where+'.at은 0 이상 '+seconds+'초보다 작게 적으세요.');
    if([row.key,row.op,row.rpc,row.drop].filter(Boolean).length!==1)throw Error(where+': key, op, rpc, drop 중 하나를 적으세요.');if(!player&&!row.op)throw Error(where+': 서버(0)에는 op만 쓸 수 있어요.');if(!player&&!dedicated)throw Error(where+': 전용 서버일 때만 0번을 쓸 수 있어요.');
    const list=player?perPlayer[player-1]??=[]:actions;if(row.key)checkKey(row.key,where+'.key');if(row.op&&!catalog.some(s=>s.key===row.op))throw Error(where+'.op: "'+row.op+'" 노드는 없어요. hbengine_find로 노드 key를 찾으세요.');list.push(row);if(until!==undefined){if(!row.key||!(until>row.at))throw Error(where+'.until은 key를 떼는 시간이고 at보다 커야 해요.');list.push({at:until,key:row.key,value:0});}
  }
  const r=await runMultiplayerTest(source.file,{players,seconds,settle,scene,inputs:perPlayer,actions,network,dedicated,lateJoin:lateJoinSeconds,overlay:source.overlay,signal}),n=v=>round(v??0),named=id=>r.clients.find(c=>c.pawn===id)?.name;
  const rows=Object.entries(r.server.world),wanted=objects.length?rows.filter(([id,o])=>objects.includes(id)||objects.includes(o.name)):rows.filter(([id])=>named(id)||rows.length<=20);
  return {ok:r.agree,agree:r.agree,differences:r.compared.filter(c=>c.differences.length).map(c=>({player:c.name,...(c.differences.length>20?{more:c.differences.length-20}:{}),fields:c.differences.slice(0,20)})),
    server:{objects:Object.fromEntries(wanted.map(([id,o])=>[id,{...o,...(named(id)?{player:named(id)}:{})}])),objectCount:rows.length,...(dedicated?{cpuPercent:r.server.peak.averageCpuPercent,frameMs:r.server.frameMs,sentBytesPerSecond:r.server.peak.averageSentPerSecond}:{}),refused:r.server.stats.refused,warnings:r.server.stats.warnings,events:r.server.events.slice(0,60),logs:r.server.logs.slice(-60)},
    players:r.clients.map(c=>({name:c.name,pawn:c.pawn,...(c.ended?{ended:true}:{}),scene:c.scene,largestStepBeyondSpeed:c.smooth?.largestStep,rttMs:c.stats?.world?.rttMs,interpolationMs:c.stats?.world?.interpolationMs,corrections:c.stats?.world?{count:c.stats.world.corrections.count,largest:n(c.stats.world.corrections.largest),snaps:c.stats.world.corrections.snaps}:undefined,sentBytes:c.stats?.total.sent,receivedBytes:c.stats?.total.received,events:c.events.slice(0,30),logs:c.logs.slice(-30)}))};
}

async function child(options){
  const {runProject}=await import('./run-project.mjs'),{runGameServer,framePacer}=await import('./game-server.mjs'),{NetworkSession}=await import('../prototype/network-session.js');
  // Unsaved editor documents (path to text) take the place of the files on disk.
  const openProject=options.overlay?async file=>{const [{readProjectManifest},{overlayProject}]=await Promise.all([import('./project-manifest.mjs'),import('./mcp-play.mjs')]),record=await readProjectManifest(file);overlayProject(record.project,options.overlay);return record;}:undefined;
  const gate={go:false,finish:false,quit:false};process.on('message',m=>Object.assign(gate,m));process.on('disconnect',()=>process.exit(0));const send=(event,data={})=>process.send({event,...data}),stop=new AbortController(),logs=[],log=line=>{logs.push(String(line?.text??line).slice(0,500));if(logs.length>200)logs.shift();};
  // Inputs count from the moment all players are in. A row has at (seconds) and one of: key and value; op and args (any
  // Blueprint node by key; "pawn" or "player:Name" stand for object ids); rpc with args and aimAt (adds start and end of a
  // ray to where that player is on this screen); drop (cuts the line).
  const play=(list=[])=>{let from=null,index=0;const rows=[...list].sort((a,b)=>a.at-b.at);return async(vm,services,session,now)=>{if(!gate.go)return;from??=now;while(index<rows.length&&(now-from)/1000>=rows[index].at){
    const {at,...row}=rows[index++],mine=session.players.get(session.me)?.pawn,byName=name=>[...session.players.values()].find(p=>p.name===name)?.pawn,id=v=>v==='pawn'?mine:typeof v==='string'&&v.startsWith('player:')?byName(v.slice(7)):v,self={self:mine,root:{components:[]}};
    try{
      if(row.drop)session.connection?.close('lost');
      else if(row.op){const args=Object.fromEntries(Object.entries(row.args||{}).map(([k,v])=>[k,id(v)])),spec=catalog.find(s=>s.key===row.op);if(!spec)throw Error('없는 노드예요.');
        if(spec.service||spec.feature)await services.operation(row.op,args,self,vm);else{const node=makeNode(row.op);node.inputValues={...node.inputValues,...args};await vm.execute(node,vm.frame({self:mine,root:{components:[],nodes:[node],edges:[],variables:[]},variables:new Map()}));}}
      else if(row.rpc){const args={...row.args};if(row.aimAt){const start=[...vm.object(mine).position],to=vm.object(byName(row.aimAt)).position;args.start=start;args.end=to.map((v,i)=>start[i]+(v-start[i])*1.5);}await services.operation('netRPC',{target:mine,event:row.rpc,json:JSON.stringify(args),multicast:false},self,vm);}
      else await vm.dispatchInput({device:'keyboard',value:1,...row});
    }catch(error){log('입력 '+JSON.stringify(row)+': '+error.message);}
  }return (now-from)/1000;};};
  const record=session=>{const events=[],emit=session.emit.bind(session);session.emit=(key,args)=>{if(events.length<500)events.push({key,...args});emit(key,args);};return events;};
  if(options.role==='server'&&options.dedicated!==false){
    let peak=0,events=[];const bandwidth=[],load=[],act=play(options.actions);await runGameServer(options.project,{openProject,scene:options.scene,maxPlayers:options.maxPlayers,simulate:options.simulate,signal:stop.signal,onLog:log,onReady:info=>{events=record(info.session);send('ready',{address:info.address});},onFrame:async({frame,vm,services,session,measured})=>{
      await act(vm,services,session,performance.now());if(gate.go){peak=Math.max(peak,measured.cpuPercent);if(frame%60===0){bandwidth.push(session.stats().sentPerSecond);load.push(measured.cpuPercent);}}if(gate.finish){gate.finish=false;const stats=session.stats();send('report',{world:worldDigest(session.world.network,vm),measured,peak:{cpuPercent:peak,averageCpuPercent:Math.round(load.reduce((a,b)=>a+b,0)/Math.max(1,load.length)*10)/10,sentPerSecond:Math.max(0,...bandwidth),averageSentPerSecond:Math.round(bandwidth.reduce((a,b)=>a+b,0)/Math.max(1,bandwidth.length))},stats,logs,events,scene:session.scene?.path});}if(gate.quit)stop.abort();}});return;
  }
  const run=async(i,hosting)=>{
    const memory=memoryStorage(),pace=framePacer(60),input=play(hosting?options.inputs:options.inputs[i]);let session,events=[],ready=false,last=null,done=false;const seen={largestStep:0,frames:0};
    await runProject(options.project,{interactive:true,captureState:false,...(openProject?{openProject}:{}),storage:memory,onLog:log,...(hosting?{scene:options.scene}:{}),
      session:async game=>{session=new NetworkSession({game:game.id,version:game.version,log,storage:memory});events=record(session);if(hosting){await session.host({maxPlayers:options.maxPlayers,playerName:'Player 1'});session.start(options.scene||'');session.travel=null;send('ready',{address:session.status().address});return session;}session.simulate(options.network);await session.join({address:options.address},{playerName:'Player '+(options.first+i+1)});return session;},
      beforeFrame:async(frame,vm,services)=>{
        if(gate.quit)return {stop:true};if(frame%120===0)send('state',{text:session.state+' '+(session.world?.stats()?JSON.stringify(session.world.stats()):'')+' settled '+session.world?.settled});if(!session.active&&!done){done=true;results[i]={player:session.me,name:'',world:{},ended:true,events,logs};if(!ready){ready=true;if(!--waiting)send('playing');}finish();}
        const delta=await pace(),now=performance.now(),world=session.world,pawn=world?.vm&&vm.object(session.players.get(session.me)?.pawn||'');
        if(hosting){await input(vm,services,session,now);if(gate.finish){gate.finish=false;send('report',{world:worldDigest(world.network,vm),stats:session.stats(),measured:{},peak:{},logs,events,scene:session.scene?.path});}return {delta};}
        if(pawn&&!ready&&(world.pawn===pawn||pawn.netProxy)&&world.settled){ready=true;waiting--;if(!waiting)send('playing');}
        const time=ready?await input(vm,services,session,now):undefined;
        if(time!==undefined&&pawn){
          const shown=world.host.hooks.mesh?.(pawn.id)?.position.toArray()||pawn.position;if(last){const moved=Math.hypot(...shown.map((v,k)=>v-last.shown[k])),speed=Math.max(Math.hypot(...(pawn.velocity||[0,0,0])),last.speed);seen.largestStep=Math.max(seen.largestStep,moved-speed*(last.delta+delta));}last={shown,speed:Math.hypot(...(pawn.velocity||[0,0,0])),delta};seen.frames++;
        }
        if(time>options.seconds+options.settle&&!done){done=true;results[i]={player:session.me,name:session.players.get(session.me)?.name,pawn:pawn?.id,world:worldDigest(world.network,vm),stats:session.stats(),smooth:{largestStep:round(Math.max(0,seen.largestStep)),frames:seen.frames},events,scene:vm.hooks.scenePath||'',logs};finish();}
        return {delta};
      }});
  };
  const results=[],finish=()=>{if(results.filter(Boolean).length===options.count)send('report',{players:results});};let waiting=options.count;if(options.role==='server'){await run(0,true);return;}
  await Promise.all(Array.from({length:options.count},(_,i)=>run(i,false)));
}
const memoryStorage=()=>{const map=new Map();return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};};

if(process.argv[2]==='--child')process.once('message',options=>child(options).then(()=>process.exit(0),error=>{console.error(error.stack);process.exit(1);}));
else if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{const result=await runMultiplayerTest(process.argv[2],JSON.parse(process.argv[3]||'{}'));delete result.server.world;console.log(JSON.stringify(result,null,1));process.exitCode=result.agree?0:1;}catch(error){console.error(error.message);process.exitCode=1;}}
