// An AI client tests an online game through MCP only: three players with their own inputs on a bad line, unsaved rules
// included, whether their worlds agree, helpful answers to mistakes; and the editor's several-player play, which joins
// the other windows to the first one through a file.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import dgram from 'node:dgram';
import net from 'node:net';
import path from 'node:path';
import readline from 'node:readline';
import {multiplayerProject} from './multiplayer-fixture.mjs';
import {editorPlayers} from './editor-players.mjs';
import {runProject} from './run-project.mjs';
import {createLanSessions} from './lan-sessions.mjs';
import {framePacer} from './game-server.mjs';
const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/multiplayer-tools-'));process.env.HB_USER_DATA_DIR=path.join(work,'UserData');process.env.HB_NET_BIND='127.0.0.1';
let mcp;
try{
  const game=await multiplayerProject(work);mcp=spawn(process.execPath,[path.join(root,'tools/hb-mcp.mjs'),'--project',game.file],{stdio:['pipe','pipe','inherit'],windowsHide:true});const waiting=new Map();let id=0;
  readline.createInterface({input:mcp.stdout}).on('line',line=>{const m=JSON.parse(line);waiting.get(m.id)?.(m);waiting.delete(m.id);});mcp.on('exit',code=>{for(const done of waiting.values())done({error:{message:'server exit '+code}});});
  const raw=(name,args)=>new Promise(done=>{const ask=++id;waiting.set(ask,done);mcp.stdin.write(JSON.stringify({jsonrpc:'2.0',id:ask,method:'tools/call',params:{name:'hbengine_'+name,arguments:args}})+'\n');}),call=async(name,args)=>{const m=await raw(name,args);assert.ok(m.result&&!m.result.isError,JSON.stringify(m.error||m.result));return JSON.parse(m.result.content[0].text);},fails=async(args,pattern)=>{const m=await raw('multiplayer',args);assert.ok(m.result?.isError,JSON.stringify(m));assert.match(m.result.content[0].text,pattern);};
  await fails({inputs:[{player:3,key:'W',at:0}]},/1–2 번호/);await fails({inputs:[{player:1,at:0}]},/key, op, rpc, drop/);await fails({inputs:[{player:1,key:'gamepad_a',at:0}]},/gamepad_facebutton_bottom/);
  await fails({inputs:[{player:0,op:'damage',at:0}]},/노드는 없어요/);await call('scene_write',{path:game.scene,add:[{id:'Unsaved',kind:'cube',position:[20,1,3],components:{NetworkReplica:{}}}]});await fails({action:'buildServer'},/저장/);
  const run=await call('multiplayer',{players:3,seconds:4,network:{delay:50,jitter:10,loss:.05},inputs:[{player:1,key:'W',at:.2,until:1.2},{player:2,key:'A',at:.2,until:1.5},{player:0,op:'applyDamage',args:{target:'player:Player 3',damage:30},at:1}],objects:['Unsaved','Player']});
  assert.equal(run.agree,true,JSON.stringify(run.differences));assert.equal(run.players.length,3);const pawns=Object.values(run.server.objects).filter(o=>o.player);assert.equal(pawns.length,3);assert.equal(pawns.find(p=>p.player==='Player 3').health,70);assert.ok(run.server.objects.Unsaved,'unsaved edits are part of the test');assert.ok(run.players.every(p=>p.corrections.snaps===0));assert.ok(pawns.find(p=>p.player==='Player 1').position[2]<4,'player 1 walked');
  // Other programs hold the first two ports, one over TCP and one over UDP: hosting moves on and stays reachable.
  {const lan=createLanSessions({bind:'127.0.0.1'}),tcp=net.createServer().on('error',()=>{}).listen(47800,'127.0.0.1'),udp=dgram.createSocket('udp4').on('error',()=>{});udp.bind(47801,'127.0.0.1');await new Promise(r=>setTimeout(r,100));
    const hosts=[];for(let i=0;i<2;i++)hosts.push(await lan.host({name:'Ports',players:1,maxPlayers:2,joinable:true,visibility:'public',state:'lobby',game:'ports',version:'1'},()=>{}));assert.ok(hosts.every(h=>h.port>47801));assert.notEqual(hosts[0].port,hosts[1].port);(await lan.connect({address:hosts[1].address})).close('closed');await lan.dispose();tcp.close();udp.close();}
  // Editor play with three players.
  const file=path.join(work,'players.json'),nets=[0,1,2].map(i=>editorPlayers(i+',3,'+file,{scene:game.scene})),ended=[];
  await Promise.all(nets.map(async(net,i)=>{const pace=framePacer(60),limit=Date.now()+40000;let after=0;await runProject(game.file,{interactive:true,captureState:false,session:net.session,beforeFrame:async()=>{assert.ok(Date.now()<limit,'timeout '+i);if(net.over||!i&&net.full&&++after>90){ended[i]=net.stats()?.players;return {stop:true};}return {delta:await pace()};}});await net.close();}));
  assert.deepEqual([...ended[0]].sort(),['Player 1','Player 2','Player 3']);assert.equal(ended.length,3);assert.equal(await fs.access(file).then(()=>true,()=>false),false);assert.throws(()=>editorPlayers('5,3,x'));
  console.log(JSON.stringify({passed:true,agree:run.agree,players:run.players.map(p=>[p.name,p.rttMs,p.corrections]),serverCpuPercent:run.server.cpuPercent,editorPlayers:ended[0]}));
}finally{mcp?.stdin.end();await new Promise(done=>{if(!mcp||mcp.exitCode!==null)return done();mcp.once('exit',done);});await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});}
