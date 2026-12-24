// Multiplayer with real processes on this PC: a dedicated server and players on a bad line (100 ms each way, 20 ms jitter,
// 5% loss). Prediction must not snap, worlds must agree, hits are judged where the shooter saw the target, the server
// decides health and destruction, and forged messages of a modified client change nothing. Then lobby rules and the end.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
process.env.HB_NET_BIND='127.0.0.1';
import {multiplayerProject,component as c,sceneObject as o} from './multiplayer-fixture.mjs';
import {runMultiplayerTest} from './net-playtest.mjs';
import {runGameServer} from './game-server.mjs';
import {createLanSessions} from './lan-sessions.mjs';
import {registerSessionProvider} from '../prototype/session-provider.js';
import {NetworkSession,PROTOCOL} from '../prototype/network-session.js';
import {MESSAGE} from '../prototype/network-world.js';
import {createAnimationGraph} from '../prototype/animation-graph-assets.js';
import {humanoid} from './skeletal-fixture.mjs';
import {ByteWriter,writeCommands} from '../prototype/network-codec.js';

const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/multiplayer-'));process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
const wait=ms=>new Promise(r=>setTimeout(r,ms)),until=async(test,label,ms=8000)=>{const end=Date.now()+ms;while(!test()){if(Date.now()>end)throw Error('시간 초과: '+label);await wait(15);}},result={};
try{
  // The server side of the Fire event, in Blueprint: ray from the arguments, 25 damage to what it hits, one point.
  const game=await multiplayerProject(work,{rules:{rewindLimit:.5},pawnComponents:[],extraObjects:[
    o('crate',[-8,1,0],[1,1,1],[c('col','BoxCollider',{extent:[.5,.5,.5]}),c('rb','Rigidbody',{mass:5}),c('net','NetworkReplica',{})]),
    o('glass',[8,1.5,-2],[2,3,.2],[c('col','BoxCollider',{extent:[.5,.5,.5]}),c('br','Destructible',{pieces:30,strength:200,impactDamage:0,anchor:'bottom'}),c('net','NetworkReplica',{})]),
    {...o('hero',[-12,0,0],[1,1,1],[c('mesh','MeshRenderer',{mesh:'Assets/Hero.glb'}),c('fall','Ragdoll',{}),c('graph','AnimationGraph',{asset:'Assets/AG_Hero.hbanimgraph.json'}),c('net','NetworkReplica',{})]),kind:'empty'},
    o('hat',[-4,3,-3],[.5,.5,.5],[c('net','NetworkReplica',{})])],
    edit:({graph,node,wire})=>{
      const pin=(id,label,type)=>({id,label,type,array:false}),event=node('customEvent',{}, {eventName:'OnNetworkRPC'});event.customOutputs=[pin('event','Event','string'),pin('sender','Sender','string'),pin('json','JSON','string')];
      const vector=name=>{const made=node('vec3');'xyz'.split('').forEach((axis,i)=>{const read=node('jsonValue',{path:name+'['+i+']'});wire(event,'json',read,'json');wire(read,'number',made,axis);});return made;},trace=node('lagCompensatedTrace',{instigator:'self'}),hit=node('branch'),hurt=node('applyDamage',{damage:25}),score=node('setVariable'),old=node('getVariable'),add=node('add',{b:1});score.variableId=old.variableId='score';
      wire(event,'then',trace,'exec');wire(vector('start'),'return',trace,'start');wire(vector('end'),'return',trace,'end');wire(trace,'then',hit,'exec');wire(trace,'return',hit,'condition');wire(hit,'true',hurt,'exec');wire(trace,'actor',hurt,'target');wire(hurt,'then',score,'exec');wire(old,'value',add,'a');wire(add,'return',score,'value');}});
  await game.write('Assets/Scenes/Second.hbscene.json',{...(await game.read(game.scene)),name:'Second'});
  await fs.writeFile(path.join(game.dir,'Assets/Hero.glb'),humanoid());const animation=createAnimationGraph('AG_Hero');animation.model='Assets/Hero.glb';await game.write('Assets/AG_Hero.hbanimgraph.json',animation);
  const bad={delay:100,jitter:20,loss:.05};
  {// Player 2 runs sideways, Player 1 fires at the place it sees. Without rewinding the ray would be over a metre behind.
    const r=await runMultiplayerTest(game.file,{players:2,seconds:5,settle:2,network:bad,
      inputs:{0:[{at:.2,key:'w'},{at:.9,key:'w',value:0},{at:1.2,key:' '},{at:1.3,key:' ',value:0},{at:2.4,rpc:'Fire',aimAt:'Player 2'},{at:3,key:'a'},{at:3.6,key:'a',value:0},{at:3.7,op:'crouch',args:{target:'pawn'}},
          // What a cheat does in its own memory: health, own place, another player's place.
          {at:4,op:'setHealth',args:{target:'pawn',health:9999}},{at:4.1,op:'setHealth',args:{target:'player:Player 2',health:1}},{at:4.2,op:'setPosition',args:{target:'player:Player 2',position:[0,30,0]}},{at:4.3,op:'setPosition',args:{target:'pawn',position:[20,5,20]}}],
        1:[{at:1.6,key:'a'},{at:3,key:'a',value:0}]},
      actions:[{at:1,op:'impulse',args:{target:'crate',impulse:[10,0,0]}},{at:2,op:'fractureDamage',args:{target:'glass',position:[8.6,2.6,-2],radius:1.2,damage:3000,impulse:[0,0,-1]}},{at:2.2,op:'animGraphSetFloat',args:{target:'hero',key:'Speed',value:2.5}},{at:3.4,op:'ragdollStart',args:{target:'hero',bone:'',strength:0,balance:0}},{at:2.5,op:'attach',args:{target:'hat',parent:'player:Player 2'}}]});
    const players=Object.values(r.server.world).filter(x=>x.name==='Player'),one=players.find(x=>x.owner===r.clients.find(p=>p.name==='Player 1').player),two=players.find(x=>x!==one);
    assert.deepEqual(r.compared.map(x=>x.differences),[[],[]],'worlds agree');assert.deepEqual(r.server.stats.warnings,[]);
    assert.equal(two.health,75,'the hit counted: '+JSON.stringify([one,two,r.server.logs]));assert.equal(one.variables.Score,1,'replicated variable');assert.equal(one.health,100,'health is the server\'s');assert.equal(one.crouched,true,'crouch travels');assert.ok(Math.abs(one.position[0])<15,'no teleport: '+one.position);assert.ok(r.server.world.crate.position[0]>-7.9,'pushed crate');assert.equal(r.server.world.hat.parent,players.length&&Object.keys(r.server.world).find(id=>r.server.world[id]===two),'attachment');
    const {hero,glass}=r.server.world;assert.equal(hero.fallen,true,'ragdoll');assert.equal(hero.animation.Speed,2.5);assert.ok(glass.broken.bonds&&glass.broken.held!=='AAAAAA==','partly broken: '+JSON.stringify([glass,r.server.logs]));result.glass=glass.broken;
    const p2=r.clients.find(p=>p.name==='Player 2');result.correction=p2.stats.world.corrections;result.rtt=p2.stats.world.rttMs;result.smooth=p2.smooth;assert.ok(p2.stats.world.corrections.largestShown<.2,'no visible snap: '+JSON.stringify(p2.stats.world.corrections));
    for(const p of r.clients)assert.equal(p.stats.connection.cipher,'ECDHE-PSK-CHACHA20-POLY1305');result.replicas=Object.keys(r.server.world).length;
  }
  {// Everybody follows the host to another scene; one player joins late, one loses the line and comes back to its pawn.
    const r=await runMultiplayerTest(game.file,{players:3,seconds:6,settle:1.5,lateJoin:2.5,network:{delay:30,jitter:5,loss:.01},actions:[{at:1,op:'openScene',args:{scene:'Assets/Scenes/Second.hbscene.json'}},{at:1.8,op:'fractureBreak',args:{target:'glass',speed:1}}],inputs:{0:[{at:3.2,drop:true},{at:4.8,key:'w'},{at:5.5,key:'w',value:0}]}});
    assert.deepEqual(r.compared.map(x=>x.differences),[[],[],[]],'worlds agree after travel, late join and reconnect');assert.equal(r.clients.length,3);assert.match(r.server.scene,/Second/);
    const events=r.server.events.map(e=>e.key);assert.ok(events.includes('onPlayerDisconnected')&&events.includes('onPlayerReconnected'),'reconnected: '+events);assert.equal(Object.values(r.server.world).filter(x=>x.name==='Player').length,3,'the same pawn, not a second one');assert.ok(r.clients.every(p=>/Second/.test(p.scene)),r.clients.map(p=>p.scene).join());
  }
  {// Forged messages straight to the server.
    const stop=new AbortController();let session,vm;const lan=createLanSessions({bind:'127.0.0.1'}),running=runGameServer(game.file,{signal:stop.signal,maxPlayers:3,onReady:i=>{session=i.session;},onFrame:x=>{vm=x.vm;}});await until(()=>session?.world?.vm,'server');
    const encoder=new TextEncoder(),text=(link,packet)=>{const body=encoder.encode(JSON.stringify(packet)),bytes=new Uint8Array(body.length+1);bytes[0]=MESSAGE.control;bytes.set(body,1);link.send(bytes,true);},status=session.status();
    const enter=async(name,over={})=>{const link=await lan.connect({address:status.address,key:session.hosted.key},{timeout:3000}),row={link,messages:[],closed:null};link.onmessage=(b,reliable)=>{if(reliable&&b[0]===MESSAGE.control)row.messages.push(JSON.parse(new TextDecoder().decode(b.subarray(1))));};link.onclose=reason=>{row.closed=reason;};text(link,{type:'hello',protocol:PROTOCOL,game:session.game,version:session.version,name,...over});await until(()=>row.closed||row.messages.some(m=>m.type==='welcome'),'hello '+name);row.me=row.messages.find(m=>m.type==='welcome')?.me;return row;};
    assert.equal((await enter('Old',{version:'0'})).closed,'version');assert.equal((await enter('Other',{game:'x'})).closed,'game');
    const cheat=await enter('Cheat'),victim=await enter('Victim');await until(()=>session.players.get(cheat.me)?.pawn&&session.players.get(victim.me)?.pawn,'pawns');for(const p of [cheat,victim])text(p.link,{type:'world',epoch:session.epoch});await until(()=>session.players.get(cheat.me).link,'world');
    const pawn=id=>vm.object(session.players.get(id).pawn),before=[...pawn(victim.me).position];
    text(cheat.link,{type:'rpc',epoch:session.epoch,target:session.players.get(victim.me).pawn,event:'Fire',args:{},view:0});text(cheat.link,{type:'rpc',epoch:session.epoch,target:session.players.get(cheat.me).pawn,event:'GiveHealth',args:{},view:0});await until(()=>session.refused.rpc===2,'refused RPCs');
    // Commands far faster than time, with a direction a hundred times too long.
    const from=[...pawn(cheat.me).position],started=session.tick;for(let i=1;i<=60;i++){const w=new ByteWriter(400),first=session.tick+1;w.u8(MESSAGE.command).uint(session.epoch).uint(i).uint(0).uint(0).uint(0).u16(1);writeCommands(w,first,Array.from({length:12},()=>({direction:[1,0,1],look:[0,0,0],jump:false,crouch:false})));cheat.link.send(w.done(),false);await wait(16);}
    const seconds=(session.tick-started)/60,moved=Math.hypot(pawn(cheat.me).position[0]-from[0],pawn(cheat.me).position[2]-from[2]);assert.ok(moved>1&&moved<=5*(seconds+.1),'no speed hack: '+moved+' m in '+seconds+' s');result.cheatSpeed=+(moved/seconds).toFixed(2);
    assert.ok(pawn(victim.me).position.every((v,i)=>i===1||Math.abs(v-before[i])<.05),'victim did not move');assert.equal(pawn(victim.me).healthState?.current??100,100);
    const third=await enter('Third');assert.equal((await enter('Fourth')).closed,'full');
    text(third.link,{type:'state',health:9999});await until(()=>third.closed,'unknown message');assert.equal(third.closed,'protocol');
    for(let i=0;i<400;i++)text(cheat.link,{type:'ready',ready:!!(i%2)});await until(()=>cheat.closed,'flood');assert.equal(cheat.closed,'flood');
    await assert.rejects(lan.connect({address:status.address,key:'wrong-key'},{timeout:2000}));
    stop.abort();await running;await until(()=>victim.closed,'server stopped');assert.equal(victim.closed,'hostLeft');await lan.dispose();result.refused=session.refused;
  }
  {// Lobby: private code, ready, start, kick, limits, the host leaves.
    const lan=createLanSessions({bind:'127.0.0.1'}),release=registerSessionProvider(lan),all=[],make=()=>{const s=new NetworkSession({game:'lobby',version:'1'});all.push(s);return s;},host=make(),a=make(),b=make(),d=make(),took=(s,key)=>s.events.filter(e=>e.key===key).map(e=>e.args);
    const info=await host.host({name:'방',maxPlayers:3,visibility:'private',playerName:'주인'});assert.match(info.code,/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);assert.deepEqual(await a.find({timeout:300}),[],'private sessions are not listed');
    await a.join({code:info.code},{playerName:'하나'});await b.join({code:info.code},{playerName:'하나'});await assert.rejects(d.join({code:info.code}),/가득/);await host.frame(null);await until(()=>a.players.size===3,'player list');assert.deepEqual([...a.players.values()].map(p=>p.name).sort(),['주인','하나','하나 2'].sort());
    assert.throws(()=>host.start('x'),/준비하지 않은/);assert.throws(()=>a.start('x'),/호스트만/);assert.throws(()=>a.kick(b.me),/호스트만/);a.setReady(true);await until(()=>host.players.get(a.me).ready,'ready');
    const kicked=b.me;host.kick(kicked,'장난');await until(()=>!b.active,'kick');assert.match(took(b,'onSessionEnded')[0].message,/장난/);await until(()=>host.players.size===2,'seat free');
    host.setData({map:'성'});await until(()=>a.info.data.map==='성','data');host.start('Assets/S.hbscene.json');host.announce('Assets/S.hbscene.json');await until(()=>a.travel?.path==='Assets/S.hbscene.json','start');
    await host.leave();await until(()=>!a.active,'host left');assert.equal(took(a,'onSessionEnded')[0].reason,'hostLeft');
    const open=make();await open.host({name:'열린 방',lateJoin:false,playerName:'x'});const listed=await d.find({timeout:400});assert.equal(listed.length,1);assert.equal(listed[0].name,'열린 방');open.start('s');await assert.rejects(d.join({id:listed[0].id}),/이미 시작/);for(const s of all)await s.close();release();await lan.dispose();
  }
  console.log(JSON.stringify({passed:true,...result}));
}finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
process.exit(process.exitCode||0);
