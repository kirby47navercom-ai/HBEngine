// Sixteen players for a minute against one dedicated server: 4 processes with 4 players each, everybody running, jumping
// and firing on a 100 ms line with 5% loss. Prints bandwidth, server CPU and the largest correction.
//   node tools/check-multiplayer-load.mjs [players] [seconds]
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {multiplayerProject,component as c,sceneObject as o} from './multiplayer-fixture.mjs';
import {runMultiplayerTest} from './net-playtest.mjs';
import {seeded} from '../prototype/network-simulator.js';
const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/multiplayer-load-')),players=Number(process.argv[2]||16),seconds=Number(process.argv[3]||60);process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
try{
  const game=await multiplayerProject(work,{floor:1000,extraObjects:Array.from({length:40},(_,i)=>o('crate'+i,[(i%8)*3-12,.5,-12-Math.floor(i/8)*3],[1,1,1],[c('col','BoxCollider',{extent:[.5,.5,.5]}),c('rb','Rigidbody',{mass:2}),c('net','NetworkReplica',{})]))}),random=seeded(7);
  const inputs=Object.fromEntries(Array.from({length:players},(_,p)=>{const rows=[];for(let at=.3;at<seconds-1.5;){const key='wasd'[Math.floor(random()*4)],hold=.4+random()*1.4;rows.push({at,key},{at:at+hold,key,value:0});if(random()<.3)rows.push({at:at+.1,key:' '},{at:at+.2,key:' ',value:0});at+=hold+random()*.4;}return [p,rows];}));
  const r=await runMultiplayerTest(game.file,{players,perProcess:Math.max(1,Math.ceil(players/4)),seconds,settle:2.5,network:{delay:50,jitter:20,loss:.05},inputs}),of=key=>r.clients.map(x=>x.stats.world.corrections[key]),n=v=>Math.round(v*1000)/1000;
  const report={players,seconds,agree:r.agree,serverCpuPercent:r.server.peak.averageCpuPercent,serverCpuPeakPercent:r.server.peak.cpuPercent,serverFrameMs:r.server.frameMs,serverFramesPerSecond:r.server.framesPerSecond,sendMsPerPass:n(r.server.stats.world.sendMs),upKBps:n(r.server.peak.averageSentPerSecond/1000),perPlayerDownKBps:n(r.server.peak.averageSentPerSecond/1000/players),perPlayerUpKBps:n(r.clients.reduce((a,x)=>a+x.stats.total.sent,0)/players/(seconds+2.5)/1000),largestCorrection:n(Math.max(...of('largest'))),largestShown:n(Math.max(...of('largestShown'))),fastestShownMetresPerSecond:n(Math.max(...of('fastestShown'))),corrections:of('count').reduce((a,b)=>a+b,0),snaps:of('snaps').reduce((a,b)=>a+b,0),warnings:r.server.stats.warnings.length};
  if(process.env.HB_NET_DETAIL)for(const x of r.clients)console.log(x.name,JSON.stringify(x.stats.world.corrections),JSON.stringify(r.server.stats.world.players.find(p=>p.id===x.player)),x.smooth.largestStep);
  console.log(JSON.stringify(report));for(const x of r.compared)if(x.differences.length)console.log(x.name,JSON.stringify(x.differences.slice(0,4)));
  assert.ok(r.agree,'worlds agree');assert.equal(r.clients.length,players);assert.equal(report.snaps,0);/* players bump into each other here, which prediction cannot know; it must still be shown as a glide */const fastest=Math.max(...r.clients.map(x=>x.stats.world.corrections.fastestShown));assert.ok(fastest<=6.01,'corrections glide: '+fastest+' m/s');assert.ok(report.perPlayerDownKBps<48,'below the limit per player');console.log(JSON.stringify({passed:true}));
}finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});}
