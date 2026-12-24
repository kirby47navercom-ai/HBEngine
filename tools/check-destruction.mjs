// Destruction: exact Voronoi pieces with shared inner faces, open meshes refused, a wall that keeps its supported part and
// drops the rest, a crate that breaks by a hard fall only, a ball through a thin wall, explosions, debris clean-up and
// budget, a saved asset, repair, events, and the same result twice.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import * as THREE from 'three';
import {connect,makeNode} from '../prototype/blueprint-model.js';
import {makeSceneComponent as component} from '../prototype/scene-components.js';
import {createPlacedObject} from '../prototype/placement-catalog.js';
import {fractureError,fractureMesh} from '../prototype/fracture.js';
import {meshData} from '../prototype/source-mesh.js';
import {createProject} from './project-manifest.mjs';
import {runProject} from './run-project.mjs';

const near=(a,b,e,label)=>assert.ok(Math.abs(a-b)<=e,label+': '+a+' vs '+b);
// Pieces: volumes add up exactly, every piece is a closed surface, both sides of a bond exist, bytes repeat.
const table=new THREE.Group();table.add(new THREE.Mesh(new THREE.BoxGeometry(.3,2,.3)).translateX(-1),new THREE.Mesh(new THREE.BoxGeometry(.3,2,.3)).translateX(1));
for(const [label,root,volume] of [['box',new THREE.Mesh(new THREE.BoxGeometry(1,1,1)),1],['legs',table,.36],['torus',new THREE.Mesh(new THREE.TorusGeometry(1,.3,12,24)),0]])for(const pattern of ['uniform','splinters']){
  const mesh=meshData(root),asset=fractureMesh(mesh,{pieces:24,seed:5,pattern});assert.equal(fractureError(asset),'',label);let whole=0;const v=[0,1,2].map(()=>new THREE.Vector3());for(let i=0;i<mesh.triangles.length;i+=3){v.forEach((p,k)=>p.fromArray(mesh.positions,mesh.triangles[i+k]*3));whole+=v[0].dot(v[1].clone().cross(v[2]))/6;}if(volume)near(whole,volume,1e-6,label);
  near(asset.parts.reduce((n,p)=>n+p.volume,0)/whole,1,1e-5,label+' '+pattern+' volume');assert.ok(asset.parts.length>=20);
  for(const p of asset.parts){const sum=new THREE.Vector3();for(let i=0;i<p.index.length;i+=3){v.forEach((q,k)=>q.fromArray(p.positions,p.index[i+k]*3));sum.add(v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])));}assert.ok(sum.length()<2e-3,'closed piece: '+sum.length());assert.ok(p.groups.some(g=>g[0]===-1),'has an inner face');}
  assert.equal(JSON.stringify(fractureMesh(mesh,{pieces:24,seed:5,pattern})),JSON.stringify(asset),'same bytes');assert.notEqual(JSON.stringify(fractureMesh(mesh,{pieces:24,seed:6,pattern}).parts),JSON.stringify(asset.parts));
}
assert.throws(()=>fractureMesh(meshData(new THREE.Mesh(new THREE.PlaneGeometry(1,1)))),/닫혀 있지 않아/);

const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/destruction-'));process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
try{
  const record=await createProject('Destruction',work,'3d'),write=(name,data)=>record.project.write(name,data),read=async name=>JSON.parse(await fs.readFile(path.join(record.root,name),'utf8'));
  await write('Assets/Glass.hbfracture.json',JSON.stringify(fractureMesh(meshData(new THREE.Mesh(new THREE.BoxGeometry(1,1,1))),{pieces:12,seed:9,name:'Glass'})));
  const cube=(id,position,scale,components=[],more={})=>{const o={...createPlacedObject('cube',{id,position}),name:id,scale,...more};o.components.push(...components);return o;},breaks=p=>component('Destructible',p);
  const scene=await read(record.manifest.startupScene);scene.objects=[createPlacedObject('camera',{id:'Camera',position:[0,3,12]}),cube('Floor',[0,-.5,0],[80,1,80]),
    cube('Wall',[0,1.5,0],[4,3,.3],[breaks({pieces:40,strength:40,debrisTime:1})],{blueprintAsset:record.manifest.startupBlueprint}),
    cube('Low',[8,.9,0],[.8,.8,.8],[component("Rigidbody",{mass:10}),breaks({})]),cube('High',[11,8,0],[.8,.8,.8],[component('Rigidbody',{mass:10}),breaks({debrisTime:0})]),
    cube('Window',[-8,1.5,0],[2,3,.02],[breaks({asset:'Assets/Glass.hbfracture.json',strength:2})]),cube('Ball',[-8,1.6,3],[.3,.3,.3],[component('Rigidbody',{mass:20,useGravity:false})]),
    cube('Stand',[-14,1,0],[.4,2,.4],[breaks({pieces:12,strength:30})]),cube('Roof',[-14,2.2,0],[1.5,.3,1.5],[component('Rigidbody',{mass:20})]),{...cube('Bad',[20,1,0],[1,1,1],[breaks({})]),kind:'empty'}];await write(record.manifest.startupScene,JSON.stringify(scene));
  const graph=await read(record.manifest.startupBlueprint);graph.nodes=[];graph.edges=[];graph.components=[];const e=makeNode('onFractured'),p=makeNode('print');p.inputValues={...p.inputValues,message:'fractured'};graph.nodes.push(e,p);assert.ok(connect(graph,{node:e.id,pin:'then'},{node:p.id,pin:'exec'}).ok);await write(record.manifest.startupBlueprint,JSON.stringify(graph));
  async function run(){const logs=[],trail=[],seen={};await runProject(record.file,{frames:330,onLog:l=>logs.push(String(l?.text??l)),beforeFrame:async(frame,vm,services)=>{
    const call=(key,args)=>services.operation(key,args,{self:args.target,root:{components:[]}},vm),state=id=>({...vm.object(id).gameplayDebug?.destruction}),at=id=>[...vm.object(id).position];
    if(frame===2){seen.wall0=state('Wall');seen.bad=state('Bad');await call('setVelocity',{target:'Ball',velocity:[0,0,-20]});}
    if(frame===5)seen.weak=await call('fractureDamage',{target:'Wall',position:[1.5,2.5,0],radius:.9,damage:10});
    if(frame===10)seen.hole=await call('fractureDamage',{target:'Wall',position:[1.5,2.5,0],radius:1.4,damage:900,impulse:[0,0,-15]});
    if(frame===12){seen.wall1=state('Wall');seen.wallRay=(await call('physicsRaycast',{start:[-1.5,.5,5],end:[-1.5,.5,-5],dimension:3,mask:-1,includeTriggers:false,ignore:null})).return;}
    if(frame===30)await call('fractureBreak',{target:'Stand',position:[-14,1,0],speed:0});
    if(frame===60){seen.ball=at('Ball');seen.window=state('Window');seen.low=state('Low');}
    if(frame===130){seen.wall2=state('Wall');seen.high=state('High');seen.roof=at('Roof');seen.stand=state('Stand');}
    if(frame===140)seen.blast=await call('explosion',{position:[11,.1,0],radius:3,damage:5000,speed:6});
    if(frame===141)seen.high2=state('High');
    if(frame===200){await call('debrisBudget',{count:5});}
    if(frame===300){seen.budget=['Wall','High','Window','Stand'].reduce((n,id)=>n+(state(id).loose||0),0);await call('fractureReset',{target:'Wall'});}
    if(frame===305){seen.reset=state('Wall');seen.resetRay=(await call('physicsRaycast',{start:[1.5,2.5,5],end:[1.5,2.5,-5],dimension:3,mask:-1,includeTriggers:false,ignore:null})).return;}
    if(frame%15===0)trail.push(JSON.stringify([at('Ball'),state('High'),state('Window')]));
  }});return {logs,trail,seen};}
  const {logs,trail,seen}=await run();
  assert.equal(seen.wall0.state,'intact');assert.ok(seen.wall0.pieces>=36);assert.match(seen.bad.error||'',/부술 메시가 없어요/,'an object without a mesh says why');
  assert.equal(seen.weak.pieces,0,'a light hit only weakens');assert.ok(seen.hole.pieces>=2,'pieces come loose: '+seen.hole.pieces);assert.equal(seen.wall1.state,'broken');assert.ok(seen.wall1.standing>seen.wall1.pieces*.6,'the rest stands: '+JSON.stringify(seen.wall1));assert.equal(seen.wallRay.actor,'Wall','rays hit standing pieces');
  assert.ok(seen.wall2.cleaned>=seen.hole.pieces&&seen.wall2.loose===0,'debris disappears: '+JSON.stringify(seen.wall2));assert.ok(logs.includes('fractured'));
  assert.equal(seen.low.state,'intact','a small fall is survived');assert.equal(seen.high.state,'broken','a 7 m fall is not: '+JSON.stringify(seen.high));assert.ok(seen.high.lowest>0&&seen.high.lowest<.6);
  assert.equal(seen.window.state,'broken');assert.ok(seen.ball[2]<-1,'the ball flies on through the window: '+seen.ball);assert.ok(seen.roof[1]<1.4,'what stood on a broken pillar falls: '+seen.roof);
  assert.ok(seen.blast.count>=2);assert.ok(seen.high2.bonds<seen.high.bonds,'an explosion breaks more');assert.ok(seen.budget<=5,'budget: '+seen.budget);
  assert.equal(seen.reset.state,'intact');assert.equal(seen.resetRay.actor,'Wall','repaired');
  const again=await run();assert.deepEqual(again.trail,trail,'same result twice');
  console.log(JSON.stringify({passed:true,wall:seen.wall1,high:seen.high,ball:seen.ball.map(v=>+v.toFixed(2)),blast:seen.blast.count}));
}finally{await fs.rm(work,{recursive:true,force:true}).catch(()=>{});}
