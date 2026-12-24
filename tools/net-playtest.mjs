// Multiplayer test without looking at a screen: a server and N players as separate hidden processes on this PC (loopback
// only), scripted inputs per player, a simulated bad line, and a comparison of all worlds at the end.
//   import {runMultiplayerTest} from './net-playtest.mjs'   or   node tools/net-playtest.mjs <project> '{"players":2,...}'
import path from 'node:path';
import {spawn} from 'node:child_process';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {componentDefaults} from '../prototype/scene-components.js';
const self=fileURLToPath(import.meta.url);
const round=v=>Array.isArray(v)?v.map(n=>Math.round(n*1000)/1000):typeof v==='number'?Math.round(v*1000)/1000:v;

// The replicated objects of one world in a form that two machines can compare.
export function worldDigest(network,vm){
  const out={};for(const [id,row] of network.replicas){const o=row.object;if(vm.object(o.id)!==o||o.poolActive===false||row.hiddenState)continue;const p={...componentDefaults('NetworkReplica'),...row.component.properties},names=String(p.replicatedVariables||'').split(',').map(s=>s.trim()).filter(Boolean),variables={};for(const b of vm.bindings)if(b.self===o.id)for(const v of b.root.variables||[])if(names.includes(v.name))variables[v.name]=b.variables.get(v.id);
    out[id]={name:o.name,owner:network.stateFor(id,o)?.owner||p.ownerPeer||'host',position:round(o.position),rotation:round(o.rotation),visible:o.visible!==false,parent:o.parentId||o.parent||'',crouched:!!o.crouched,...(o.healthState?{health:round(o.healthState.current),dead:!!o.healthState.dead}:{}),...(names.length?{variables}:{})};}
  return out;
}
export function compareWorlds(server,client,{tolerance=.02}={}){
  const differences=[];for(const id of new Set([...Object.keys(server),...Object.keys(client)])){const a=server[id],b=client[id];if(!a||!b){differences.push({id,name:(a||b).name,field:'exists',server:!!a,client:!!b});continue;}
    for(const key of ['position','rotation'])if(a[key].some((v,i)=>{let d=Math.abs(v-b[key][i]);if(key==='rotation')d=Math.min(d,Math.abs(360-d));return d>(key==='rotation'?.5:tolerance);}))differences.push({id,name:a.name,field:key,server:a[key],client:b[key]});
    for(const key of ['owner','visible','parent','crouched','health','dead','variables'])if(JSON.stringify(a[key])!==JSON.stringify(b[key]))differences.push({id,name:a.name,field:key,server:a[key],client:b[key]});}
  return differences;
}

export async function runMultiplayerTest(project,{players=2,perProcess=1,seconds=5,settle=2,scene,inputs={},network={},dedicated=true,maxPlayers,tolerance=.02,simulateServer,env={},maxOldSpace}={}){
  if(!Number.isInteger(players)||players<1||players>32)throw Error('플레이어 수는 1–32로 정해 주세요.');if(!Number.isFinite(seconds)||seconds<=0||seconds>300||!Number.isFinite(settle)||settle<0||settle>30)throw Error('검사 시간은 300초, 안정 시간은 30초까지예요.');
  const children=[],start=options=>{const child=spawn(process.execPath,[...(maxOldSpace?['--max-old-space-size='+maxOldSpace]:[]),self,'--child'],{stdio:['ignore','pipe','pipe','ipc'],windowsHide:true,env:{...process.env,...env,HB_NET_BIND:'127.0.0.1'}});let text='';for(const stream of [child.stdout,child.stderr])stream.on('data',d=>{text=(text+d).slice(-6000);});const waits=new Map(),seen=new Map();child.on('message',m=>{seen.set(m.event,m);waits.get(m.event)?.resolve(m);});const row={child,log:()=>text,next:event=>seen.has(event)?Promise.resolve(seen.get(event)):new Promise((resolve,reject)=>waits.set(event,{resolve,reject}))};child.on('exit',code=>{for(const w of waits.values())w.reject(Error((options.role==='server'?'서버':'플레이어 '+options.first)+' 프로세스가 끝났어요 ('+code+'): '+text.slice(-1500)));});child.send({project:path.resolve(project),...options});children.push(row);return row;};
  const timeout=setTimeout(()=>{for(const {child} of children)child.kill();},(seconds+settle+90)*1000);
  try{
    const host=start({role:'server',players,dedicated,scene,seconds,settle,maxPlayers:maxPlayers||Math.max(players,2),simulate:simulateServer,inputs:dedicated?undefined:inputs[0]}),{address}=await host.next('ready'),clients=[];
    for(let first=dedicated?0:1;first<players;first+=perProcess){const count=Math.min(perProcess,players-first);clients.push(start({role:'client',address,first,count,seconds,settle,network,inputs:Array.from({length:count},(_,i)=>inputs[first+i]||[])}));}
    await Promise.all(clients.map(c=>c.next('playing')));for(const c of [host,...clients])c.child.send({go:true});
    const reports=await Promise.all(clients.map(c=>c.next('report')));host.child.send({finish:true});const server=await host.next('report'),rows=reports.flatMap(r=>r.players);for(const c of children)if(c.child.connected)c.child.send({quit:true});
    const compared=rows.map(r=>({player:r.player,name:r.name,differences:compareWorlds(server.world,r.world,{tolerance})}));
    return {players,agree:compared.every(c=>!c.differences.length),compared,server:{world:server.world,...server.measured,peak:server.peak,stats:server.stats,logs:server.logs},clients:rows.map(({world,...r})=>r)};
  }finally{clearTimeout(timeout);await Promise.all(children.map(({child})=>new Promise(resolve=>{if(child.exitCode!==null||child.signalCode!==null)return resolve();const timer=setTimeout(()=>child.kill(),4000);child.on('exit',()=>{clearTimeout(timer);resolve();});})));}
}

async function child(options){
  const {runProject}=await import('./run-project.mjs'),{runGameServer,framePacer}=await import('./game-server.mjs'),{NetworkSession}=await import('../prototype/network-session.js');
  const gate={go:false,finish:false,quit:false};process.on('message',m=>Object.assign(gate,m));process.on('disconnect',()=>process.exit(0));const send=(event,data={})=>process.send({event,...data}),stop=new AbortController(),logs=[],log=line=>{logs.push(String(line?.text??line).slice(0,500));if(logs.length>200)logs.shift();};
  // Inputs count from the moment all players are in: [{at:seconds, key, value}].
  const play=(list=[])=>{let from=null,index=0;const rows=[...list].sort((a,b)=>a.at-b.at);return async(vm,now)=>{if(!gate.go)return;from??=now;while(index<rows.length&&(now-from)/1000>=rows[index].at){const {at,...packet}=rows[index++];await vm.dispatchInput({device:'keyboard',value:1,...packet});}return (now-from)/1000;};};
  if(options.role==='server'&&options.dedicated!==false){
    let peak=0;const bandwidth=[];await runGameServer(options.project,{scene:options.scene,maxPlayers:options.maxPlayers,simulate:options.simulate,signal:stop.signal,onLog:log,onReady:info=>send('ready',{address:info.address}),onFrame:async({frame,vm,services,session,measured})=>{
      if(gate.go){peak=Math.max(peak,measured.cpuPercent);if(frame%60===0)bandwidth.push(session.stats().sentPerSecond);}if(gate.finish){gate.finish=false;const stats=session.stats();send('report',{world:worldDigest(session.world.network,vm),measured,peak:{cpuPercent:peak,sentPerSecond:Math.max(0,...bandwidth),averageSentPerSecond:Math.round(bandwidth.reduce((a,b)=>a+b,0)/Math.max(1,bandwidth.length))},stats,logs});}if(gate.quit)stop.abort();}});return;
  }
  const run=async(i,hosting)=>{
    const pace=framePacer(60),input=play(hosting?options.inputs:options.inputs[i]);let session,ready=false,last=null,done=false;const seen={largestStep:0,frames:0};
    await runProject(options.project,{interactive:true,captureState:false,storage:memoryStorage(),onLog:log,...(hosting?{scene:options.scene}:{}),
      session:async game=>{session=new NetworkSession({game:game.id,version:game.version,log});if(hosting){await session.host({maxPlayers:options.maxPlayers,playerName:'Player 1'});session.start(options.scene||'');session.travel=null;send('ready',{address:session.status().address});return session;}session.simulate(options.network);await session.join({address:options.address},{playerName:'Player '+(options.first+i+1)});return session;},
      beforeFrame:async(frame,vm,services)=>{
        if(gate.quit)return {stop:true};if(!session.active&&!done){done=true;results[i]={player:session.me,name:'',world:{},ended:true,logs};}
        const delta=await pace(),now=performance.now(),world=session.world,pawn=world?.vm&&vm.object(session.players.get(session.me)?.pawn||'');
        if(hosting){await input(vm,now);if(gate.finish){gate.finish=false;send('report',{world:worldDigest(world.network,vm),stats:session.stats(),measured:{},peak:{},logs});}return {delta};}
        if(pawn&&!ready&&(world.pawn===pawn||pawn.netProxy)&&world.settled){ready=true;waiting--;if(!waiting)send('playing');}
        const time=ready?await input(vm,now):undefined;
        if(time!==undefined&&pawn){
          const shown=world.host.hooks.mesh?.(pawn.id)?.position.toArray()||pawn.position;if(last){const moved=Math.hypot(...shown.map((v,k)=>v-last.shown[k])),speed=Math.max(Math.hypot(...(pawn.velocity||[0,0,0])),last.speed);seen.largestStep=Math.max(seen.largestStep,moved-speed*(last.delta+delta));}last={shown,speed:Math.hypot(...(pawn.velocity||[0,0,0])),delta};seen.frames++;
        }
        if(time>options.seconds+options.settle&&!done){done=true;results[i]={player:session.me,name:session.players.get(session.me)?.name,pawn:pawn?.id,world:worldDigest(world.network,vm),stats:session.stats(),smooth:{largestStep:round(Math.max(0,seen.largestStep)),frames:seen.frames},logs};if(results.filter(Boolean).length===options.count)send('report',{players:results});}
        return {delta};
      }});
  };
  const results=[];let waiting=options.count;if(options.role==='server'){await run(0,true);return;}
  await Promise.all(Array.from({length:options.count},(_,i)=>run(i,false)));
}
const memoryStorage=()=>{const map=new Map();return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};};

if(process.argv[2]==='--child')process.once('message',options=>child(options).then(()=>process.exit(0),error=>{console.error(error.stack);process.exit(1);}));
else if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{const result=await runMultiplayerTest(process.argv[2],JSON.parse(process.argv[3]||'{}'));delete result.server.world;console.log(JSON.stringify(result,null,1));process.exitCode=result.agree?0:1;}catch(error){console.error(error.message);process.exitCode=1;}}
