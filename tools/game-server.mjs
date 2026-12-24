// Dedicated multiplayer server: runs a project or a server build (tools/build-server.mjs) without a window, GPU or player,
// and decides everything in the match. No Windows calls, so it also runs on Linux with Node 24.
//   node tools/game-server.mjs <game.hbproject | game.hbpack.json> [--scene Assets/Scenes/Arena.hbscene.json] [--port 47800]
//     [--bind 0.0.0.0] [--name "..."] [--max-players 16] [--key secret] [--private] [--start ready|now] [--min-players 1]
//     [--data folder for saved games] [--no-late-join] [--reconnect 30] [--status-seconds 10] [--json]
// Stop it with Ctrl+C, SIGTERM or a line "quit" on standard input: players are told, the world is stopped, exit code 0.
// Standard input also takes: status | kick <player> [reason] | start.
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import readline from 'node:readline';
import {runProject} from './run-project.mjs';
import {createLanSessions} from './lan-sessions.mjs';
import {registerSessionProvider} from '../prototype/session-provider.js';
import {createLocalPlatform} from '../prototype/platform-local.js';
import {nativeGameStorage} from './native-game-storage.mjs';
import {NetworkSession} from '../prototype/network-session.js';

// Real-time pacing for runs without a display: each call waits for the next frame and returns the time that passed.
export function framePacer(rate=60){let last=performance.now(),due=last;return async()=>{due=Math.max(due+1000/rate,performance.now()-250);const wait=due-performance.now();await new Promise(resolve=>wait>1?setTimeout(resolve,wait):setImmediate(resolve));const now=performance.now(),delta=Math.max(1e-6,Math.min(.25,(now-last)/1000));last=now;return delta;};}

export async function runGameServer(file,{scene,saveDirectory,port,bind,name,maxPlayers=16,key,visibility='public',start='now',minPlayers=1,lateJoin=true,reconnectTime=30,rate=60,storage,openProject,nativeHost,developerRun=true,onReady,onLog,onFrame,signal,simulate}={}){
  if(!['now','ready'].includes(start))throw Error('--start는 now 또는 ready로 적어 주세요.');
  let session,started=performance.now(),busy=0,frames=0,since=performance.now(),cpu=process.cpuUsage(),measured={cpuPercent:0,frameMs:0,framesPerSecond:0};const pace=framePacer(rate),provider=createLanSessions({bind:bind||process.env.HB_NET_BIND||'0.0.0.0',port});
  const release=registerSessionProvider({...provider,id:'server'});
  try{
    await runProject(file,{interactive:true,developerRun,storage,scene,saveDirectory,captureState:false,onLog,platformServices:createLocalPlatform({storage}),/* no player is signed in on a server, so no store client starts */...(openProject?{openProject,nativeHost}:{}),
      session:async game=>{
        session=new NetworkSession({game:game.id,version:game.version,log:message=>onLog?.(message)});if(simulate)session.simulate(simulate);
        await session.host({name:name||'',maxPlayers,visibility,lateJoin,reconnectTime,provider:'server',dedicated:true,key,port});
        if(start==='now'){session.start(scene||'');session.travel=null;}
        await onReady?.({session,...session.status(),key:key||undefined,port:session.hosted.port});return session;
      },
      beforeFrame:async(frame,vm,services)=>{
        if(frame)busy+=performance.now()-started;if(signal?.aborted)return {stop:true};const delta=await pace();started=performance.now();frames++;
        if(started-since>=1000){const used=process.cpuUsage(cpu),span=(started-since)/1000;measured={cpuPercent:Math.round((used.user+used.system)/10000/span*10)/10,frameMs:Math.round(busy/frames*100)/100,framesPerSecond:Math.round(frames/span)};cpu=process.cpuUsage();busy=0;frames=0;since=started;}
        // In a lobby the match starts by itself once enough players are ready.
        if(start==='ready'&&session.state==='lobby'){const list=session.list();if(list.length>=minPlayers&&list.every(p=>p.ready))session.start(scene||'');}
        await onFrame?.({frame,vm,services,session,measured});return {delta};
      }});
  }finally{release();await session?.close();await provider.dispose();}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const args=process.argv.slice(2),options={},flags=new Set(['private','no-late-join','json']);let file;
  for(let i=0;i<args.length;i++){if(!args[i].startsWith('--'))file=args[i];else if(flags.has(args[i].slice(2)))options[args[i].slice(2)]=true;else options[args[i].slice(2)]=args[++i];}
  const number=(name,fallback)=>{if(options[name]===undefined)return fallback;const v=Number(options[name]);if(!Number.isFinite(v))throw Error('--'+name+' 값은 숫자로 적어 주세요.');return v;};
  const say=(event,data={})=>console.log(options.json?JSON.stringify({event,...data}):'['+new Date().toISOString()+'] '+event+' '+Object.entries(data).map(([k,v])=>k+'='+(typeof v==='object'?JSON.stringify(v):v)).join(' '));
  const stop=new AbortController();let session,measured={},shown=performance.now();for(const name of ['SIGINT','SIGTERM'])process.on(name,()=>stop.abort());
  const lines=readline.createInterface({input:process.stdin});lines.on('line',line=>{const [command,...rest]=line.trim().split(/\s+/);try{if(command==='quit')stop.abort();else if(command==='status')say('status',{...session.status(),...measured,stats:session.stats()});else if(command==='kick'){session.kick(rest[0],rest.slice(1).join(' '));say('kicked',{player:rest[0]});}else if(command==='start')session.start(options.scene||'',{force:true});else if(command)say('error',{message:'명령: status, kick <플레이어> [이유], start, quit'});}catch(error){say('error',{message:error.message});}});
  try{
    if(!file)throw Error('실행할 프로젝트나 서버 빌드를 적어 주세요: node tools/game-server.mjs <game.hbproject>');
    let openProject,pack;if(/\.json$/.test(file)){const {openNativePackage}=await import('./native-package.mjs');pack=await openNativePackage(path.dirname(path.resolve(file)));openProject=async()=>pack;}
    const known=new Set();
    await runGameServer(file,{scene:options.scene,...(options.data?{saveDirectory:path.join(options.data,'Saves'),storage:nativeGameStorage(path.resolve(options.data))}:{}),port:number('port'),bind:options.bind,name:options.name,maxPlayers:number('max-players',16),key:options.key,visibility:options.private?'private':'public',start:options.start||'now',minPlayers:number('min-players',1),lateJoin:!options['no-late-join'],reconnectTime:number('reconnect',30),openProject,nativeHost:pack?.host,developerRun:!pack,signal:stop.signal,onLog:line=>say('log',{message:String(line?.text??line)}),
      onReady:info=>{session=info.session;say('ready',{address:info.address,code:info.code||'',name:info.name,maxPlayers:info.maxPlayers});},
      onFrame:({session,measured:now})=>{measured=now;const names=new Map(session.list().map(p=>[p.id,p.name]));for(const [id,name] of names)if(!known.has(id)){known.add(id);say('join',{player:id,name});}for(const id of known)if(!names.has(id)){known.delete(id);say('left',{player:id});}
        const every=number('status-seconds',0);if(every&&performance.now()-shown>every*1000){shown=performance.now();const s=session.stats();say('status',{players:names.size,...measured,sent:s.sentPerSecond,received:s.receivedPerSecond});}}});
    await pack?.close?.();say('stopped');lines.close();process.exit(0);
  }catch(error){say('error',{message:error.message});process.exit(1);}
}
