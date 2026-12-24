// The dedicated server as a shipped folder: built from a project, started alone without a window or GPU package, joined by
// a real client run of the game, commanded over standard input, and closed cleanly. Run a second time as if on Linux.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import {spawn,execFile} from 'node:child_process';import {promisify} from 'node:util';
process.env.HB_NET_BIND='127.0.0.1';
import {multiplayerProject} from './multiplayer-fixture.mjs';
import {buildServer} from './build-server.mjs';
import {defaultBuildProfile} from '../prototype/build-profile.js';
import {runProject} from './run-project.mjs';
import {framePacer} from './game-server.mjs';
import {worldDigest} from './net-playtest.mjs';
import {createLanSessions} from './lan-sessions.mjs';
import {registerSessionProvider} from '../prototype/session-provider.js';
import {NetworkSession} from '../prototype/network-session.js';
const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/game-server-'));process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
const result={};let child;registerSessionProvider(createLanSessions({bind:'127.0.0.1'}));
try{
  const game=await multiplayerProject(work),built=await buildServer(game.record,{...defaultBuildProfile(game.record.manifest)});result.files=built.files;result.megabytes=Math.round(built.bytes/1e6);result.systems=built.systems;
  const names=(await fs.readdir(built.output,{recursive:true})).map(n=>n.replaceAll('\\','/'));for(const no of [/native-scene-renderer/,/native-game-runner/,/napi-rs/,/node-web-audio/,/\.cso$/,/HBNativePlayer/])assert.ok(!names.some(n=>no.test(n)),'not in a server: '+names.filter(n=>no.test(n)).slice(0,3));
  if(process.platform==='win32')assert.equal((await promisify(execFile)(path.join(built.output,'runtime/node.exe'),['--input-type=module','-e',"process.stdout.write(String((await import('./tools/node-guard.mjs')).connectGuarded))"],{cwd:built.output,windowsHide:true})).stdout,'true','the packaged Node is guarded');
  for(const system of ['', 'linux']){
    const args=[...(system?['--import','data:text/javascript,Object.defineProperty(process,"platform",{value:"linux"})']:[]),path.join(built.output,'tools/game-server.mjs'),path.join(built.output,'game.hbpack.json'),'--bind','127.0.0.1','--key','check-key','--name','Arena','--max-players','2','--data',path.join(work,'Data'+system),'--json'],node=process.platform==='win32'?path.join(built.output,'runtime/node.exe'):process.execPath;
    child=spawn(node,args,{cwd:work,windowsHide:true,stdio:['pipe','pipe','pipe'],env:{...process.env,HB_USER_DATA_DIR:path.join(work,'ServerData')}});
    const rows=[],waits=[];let errors='',exit;child.stderr.on('data',d=>{errors+=d;});const ended=new Promise(resolve=>child.on('exit',code=>{exit=code;for(const w of waits.splice(0))w(null);resolve(code);})),next=async(event,from=0)=>{for(;;){const row=rows.slice(from).find(r=>r.event===event);if(row)return row;if(exit!==undefined)throw Error('서버가 끝났어요 ('+exit+'): '+errors.slice(-1500)+JSON.stringify(rows.at(-1)));await new Promise(resolve=>waits.push(resolve));}};
    readline.createInterface({input:child.stdout}).on('line',line=>{if(line.startsWith('{'))rows.push(JSON.parse(line));for(const w of waits.splice(0))w();});
    const ready=await next('ready');assert.equal(ready.name,'Arena');const version={game:game.record.manifest.id,version:defaultBuildProfile(game.record.manifest).windowsVersion||'1'},old=new NetworkSession({...version,version:'old'});await assert.rejects(old.join({address:ready.address,key:'check-key'}),/버전/);
    let session,digest,events=[];const pace=framePacer(60);
    await runProject(game.file,{interactive:true,captureState:false,session:async()=>{session=new NetworkSession(version);await session.join({address:ready.address,key:'check-key'},{playerName:'Player 1'});return session;},
      beforeFrame:async(frame,vm)=>{const delta=await pace();for(const e of session.events)events.push(e.key);if(!session.active)return {stop:true};if(frame===30)await vm.dispatchInput({key:'w',device:'keyboard',value:1});if(frame===90)await vm.dispatchInput({key:'w',device:'keyboard',value:0});
        if(frame===170){digest=worldDigest(session.world.network,vm);child.stdin.write('status\n');}if(frame===200){const s=await next('status');result.status={cpuPercent:s.cpuPercent,frameMs:s.frameMs,framesPerSecond:s.framesPerSecond};child.stdin.write('kick p1 bye\n');}return {delta};}});
    const mine=Object.values(digest)[0];assert.ok(mine.position[2]<3,'the client played on the built server: '+JSON.stringify(digest));assert.equal((await next('join')).name,'Player 1');assert.equal((await next('left')).player,'p1');assert.ok(events.includes('onSessionChanged'));
    const second=new NetworkSession(version);await second.join({address:ready.address,key:'check-key'});child.stdin.write('quit\n');assert.equal(await ended,0,errors);assert.ok(rows.some(r=>r.event==='stopped'));for(let i=0;i<100&&second.active;i++)await new Promise(r=>setTimeout(r,20));assert.equal(second.active,false);assert.equal(second.events.find(e=>e.key==='onSessionEnded').args.reason,'hostLeft');result[system||'native']='ok';child=null;
  }
  console.log(JSON.stringify({passed:true,...result}));
}finally{child?.kill();await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});}
process.exit(process.exitCode||0);
