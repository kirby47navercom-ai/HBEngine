// The packaged Windows game (not the editor's Play) carries multiplayer: two hidden copies of the same build find each
// other on loopback, the second joins the first, both get a pawn and agree about it. No network beyond this PC.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {connect,makeNode} from '../prototype/blueprint-model.js';
import {defaultBuildProfile} from '../prototype/build-profile.js';
import {createAsset} from '../prototype/asset-documents.js';
import {buildGame} from './build-game.mjs';
import {multiplayerProject,sceneObject} from './multiplayer-fixture.mjs';
const root=path.resolve(import.meta.dirname,'..'),base=path.join(root,'native/build');await fs.mkdir(base,{recursive:true});const work=await fs.mkdtemp(path.join(base,'packaged-multiplayer-')),running=[];
try{
  // Every pawn: its player walks forward for as long as it runs, the server takes 30 health, and after some seconds each machine reports.
  const game=await multiplayerProject(work,{edit:({node,wire})=>{
    const tick=node('tick'),mine=node('isLocallyControlled'),if1=node('branch'),move=node('addMovementInput',{direction:[0,0,-1],scale:1});wire(tick,'then',if1,'exec');wire(mine,'return',if1,'condition');wire(if1,'true',move,'exec');
    const start=node('beginPlay'),server=node('netAuthority'),if2=node('branch'),hurt=node('applyDamage',{damage:30}),wait=node('delay',{duration:7}),text=node('formatText',{format:'PAWN|{0}|{1}|{2}|{3}'}),print=node('print'),health=node('getHealth'),at=node('location'),far=node('distance',{b:[0,0,0]}),own=node('isLocallyControlled'),stats=node('networkStats');
    wire(start,'then',if2,'exec');wire(server,'return',if2,'condition');wire(if2,'true',hurt,'exec');wire(hurt,'then',wait,'exec');wire(if2,'false',wait,'exec');wire(wait,'then',print,'exec');const s=[node('boolToString'),node('toString'),node('toString')];wire(own,'return',s[0],'value');wire(s[0],'return',text,'arg0');wire(health,'return',s[1],'value');wire(s[1],'return',text,'arg1');wire(at,'return',far,'a');wire(far,'return',s[2],'value');wire(s[2],'return',text,'arg2');wire(stats,'json',text,'arg3');wire(text,'return',print,'message');
  }});
  // The menu looks for a session and joins it; without one it hosts and starts the arena.
  const menu='Assets/BP_Menu.hbblueprint.json',graph=createAsset('blueprint','BP_Menu');graph.nodes=[];graph.edges=[];const node=(key,values={})=>{const n=makeNode(key);n.inputValues={...n.inputValues,...values};graph.nodes.push(n);return n;},wire=(a,ap,b,bp)=>{const r=connect(graph,{node:a.id,pin:ap},{node:b.id,pin:bp});if(!r.ok)throw Error(a.key+'.'+ap+' -> '+b.key+'.'+bp+': '+r.reason);};
  const start=node('beginPlay'),find=node('sessionFind',{timeout:1}),found=node('onSessionsFound'),if1=node('branch'),host=node('sessionHost',{name:'Packaged',maxPlayers:4,playerName:'Host'}),first=node('jsonValue',{path:'0.id'}),join=node('sessionJoin',{name:'Guest'}),changed=node('onSessionChanged'),lobby=node('stringEqual',{b:'lobby'}),if2=node('branch'),info=node('sessionInfo'),if3=node('branch'),go=node('sessionStart',{scene:game.scene}),failed=node('onSessionFailed'),say=node('print');
  wire(start,'then',find,'exec');wire(found,'then',if1,'exec');wire(first,'return',if1,'condition');wire(if1,'false',host,'exec');wire(if1,'true',join,'exec');wire(found,'json',first,'json');wire(first,'text',join,'session');wire(changed,'then',if2,'exec');wire(changed,'state',lobby,'a');wire(lobby,'return',if2,'condition');wire(if2,'true',if3,'exec');wire(info,'isHost',if3,'condition');wire(if3,'true',go,'exec');wire(failed,'then',say,'exec');wire(failed,'message',say,'message');
  await game.write(menu,graph);const scene=await game.read(game.scene),menuScene='Assets/Scenes/Menu.hbscene.json';await game.write(menuScene,{...scene,name:'Menu',objects:[sceneObject('menu',[0,0,0],[1,1,1],[],{kind:'empty',blueprintAsset:menu})]});
  const project=JSON.parse(await fs.readFile(game.file,'utf8'));project.startupScene=menuScene;await fs.writeFile(game.file,JSON.stringify(project,null,2));const {readProjectManifest}=await import('./project-manifest.mjs'),record=await readProjectManifest(game.file);
  const profile={...defaultBuildProfile(record.manifest),configuration:'release',width:640,height:360,framePacing:'fixed'};profile.scenes=[menuScene,game.scene].map(path=>({path,enabled:true}));const built=await buildGame(record,profile);
  const run=(name,frames)=>{const state=path.join(work,name),child=spawn(built.executable,['--hidden','--silent','--frames',String(frames),'--report',path.join(work,name+'.json')],{windowsHide:true,stdio:'ignore',env:{...process.env,HB_NATIVE_TEST_STATE:state,HB_NET_BIND:'127.0.0.1'}}),row={child,log:()=>fs.readFile(path.join(state,'Logs/game.log'),'utf8').catch(()=>''),done:new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve);})};running.push(row);return row;};
  const until=async(row,pattern,what)=>{for(const end=Date.now()+90000;;){const text=await row.log();if(pattern(text))return text;if(Date.now()>end||row.child.exitCode!==null)throw Error(what+'\n'+text.slice(-3000));await new Promise(r=>setTimeout(r,200));}};
  const reports=text=>[...text.matchAll(/PAWN\|(true|false)\|([\d.]+)\|([\d.]+)\|(\{.*\})/g)].map(m=>({own:m[1]==='true',health:+m[2],distance:+m[3],stats:JSON.parse(m[4])}));
  const first_=run('host',36000);await until(first_,t=>/Arena|장면|scene/i.test(t)||reports(t).length>0,'the host did not start');await new Promise(r=>setTimeout(r,6000));const second=run('guest',36000);
  const guest=reports(await until(second,t=>reports(t).length>=2,'the guest reported nothing')),hosted=reports(await until(first_,t=>reports(t).length>=2,'the host saw no second pawn'));
  assert.equal(guest.filter(r=>r.own).length,1);assert.equal(hosted.filter(r=>r.own).length,1);assert.ok([...guest,...hosted].every(r=>r.health===70),JSON.stringify([guest,hosted]));
  const mine=guest.find(r=>r.own),seen=hosted.find(r=>!r.own);assert.ok(Math.abs(mine.distance-seen.distance)<.05,'both see the guest at the same place: '+mine.distance+' '+seen.distance);const corrections=mine.stats.world.corrections;assert.equal(corrections.snaps,0);
  console.log(JSON.stringify({passed:true,executable:path.basename(built.executable),health:70,guestDistance:[mine.distance,seen.distance],corrections,connection:mine.stats.connection}));
}finally{for(const {child,done} of running)if(child.exitCode===null){child.kill();await done.catch(()=>{});}await new Promise(r=>setTimeout(r,500));if(!process.env.HB_KEEP)await fs.rm(work,{recursive:true,force:true,maxRetries:10,retryDelay:300}).catch(()=>{});}
