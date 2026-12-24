// Soft bodies: a jelly that lands, squashes under a load and keeps its volume, a balloon that inflates, cloth from an
// imported open mesh that hangs from its pins and blows in the wind, a dense mesh on a cage, moving and pushing, the budget,
// readable errors, and the same result twice.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import * as THREE from 'three';
import {makeSceneComponent as component} from '../prototype/scene-components.js';
import {createPlacedObject} from '../prototype/placement-catalog.js';
import {meshData} from '../prototype/source-mesh.js';
import {prepareSoftMesh} from '../prototype/soft-body.js';
import {createProject} from './project-manifest.mjs';
import {runProject} from './run-project.mjs';
import {skinnedGLB} from './skeletal-fixture.mjs';

const near=(a,b,e,label)=>assert.ok(Math.abs(a-b)<=e,label+': '+a+' vs '+b);
// Mesh preparation: a cube gets points to bend with and stays closed; a dense ball gets a cage that follows it exactly.
const box=prepareSoftMesh(meshData(new THREE.Mesh(new THREE.BoxGeometry(1,1,1))),[1,1,1],200);assert.ok(box.closed&&box.particles.length>=100&&box.particles.length<=450,'cube points: '+box.particles.length);assert.equal(box.bind,null);assert.equal(new Set(box.smooth).size,box.smoothCount);
const ball=prepareSoftMesh(meshData(new THREE.Mesh(new THREE.SphereGeometry(.5,64,48))),[1,1,1],150);assert.ok(ball.particles.length<=200&&ball.bind.length>2500,'cage: '+ball.particles.length);
const at=(b,m)=>{const [a,c,d]=b.slice(0,3).map(i=>new THREE.Vector3(...m.particles[i])),n=c.clone().sub(a).cross(d.clone().sub(a)).normalize();return a.clone().multiplyScalar(b[3]).addScaledVector(c,b[4]).addScaledVector(d,b[5]).addScaledVector(n,b[6]);};for(const b of ball.bind.filter((_,i)=>i%97===0))near(at(b,ball).length(),.5,1e-4,'the skin starts on the ball');
{const edges=new Map();for(const t of ball.triangles)for(let k=0;k<3;k++){const a=t[k],b=t[(k+1)%3],key=a<b?a+'_'+b:b+'_'+a;edges.set(key,(edges.get(key)||0)+(a<b?1:-1));}assert.ok([...edges.values()].every(n=>!n),'the cage is closed');}
assert.equal(prepareSoftMesh(meshData(new THREE.Mesh(new THREE.PlaneGeometry(1,1))),[1,1,1],100).closed,false);

const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/softbody-'));process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
try{
  const record=await createProject('SoftBody',work,'3d'),scene=JSON.parse(await fs.readFile(path.join(record.root,record.manifest.startupScene),'utf8'));
  // A flag model: one open sheet, 1.5 m wide and 1 m high.
  const sheet=new THREE.PlaneGeometry(1.5,1,2,1),bin=Buffer.concat([Buffer.from(sheet.attributes.position.array.buffer),Buffer.from(sheet.attributes.normal.array.buffer),Buffer.from(new Uint32Array(sheet.index.array).buffer)]),n=sheet.attributes.position.count,total=sheet.index.count;
  await fs.writeFile(path.join(record.root,'Assets/Flag.gltf'),JSON.stringify({asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0,name:'Flag'}],meshes:[{primitives:[{attributes:{POSITION:0,NORMAL:1},indices:2}]}],accessors:[{bufferView:0,componentType:5126,count:n,type:'VEC3',min:[-.75,-.5,0],max:[.75,.5,0]},{bufferView:1,componentType:5126,count:n,type:'VEC3'},{bufferView:2,componentType:5125,count:total,type:'SCALAR'}],bufferViews:[{buffer:0,byteOffset:0,byteLength:n*12},{buffer:0,byteOffset:n*12,byteLength:n*12},{buffer:0,byteOffset:n*24,byteLength:total*4}],buffers:[{byteLength:bin.length,uri:'data:application/octet-stream;base64,'+bin.toString('base64')}]}));
  await fs.writeFile(path.join(record.root,'Assets/Dense.glb'),skinnedGLB({bones:[{name:'Root',at:[0,0,0],box:[[-.5,0,-.5],[.5,1,.5]]}]}));
  const put=(kind,id,position,components=[],more={})=>{const o={...createPlacedObject(kind,{id,position}),name:id,...more};o.components.push(...components);return o;},soft=p=>component('SoftBody',p);
  const model=(id,mesh,position,components)=>({id,name:id,kind:'empty',visible:true,position,rotation:[0,0,0],scale:[1,1,1],components:[component('MeshRenderer',{mesh}),...components]});
  scene.objects=[createPlacedObject('camera',{id:'Camera',position:[0,2,8]}),put('cube','Floor',[0,-.5,0],[],{scale:[60,1,60]}),put('cube','Jelly',[0,1.5,0],[soft({stiffness:.3})]),put('cube','Load',[0,4,0],[component('Rigidbody',{mass:15})],{scale:[.8,.2,.8]}),
    put('sphere','Balloon',[4,.7,0],[soft({kind:'balloon',mass:.5})]),model('Flag','Assets/Flag.gltf',[-4,3,0],[soft({kind:'cloth',pins:'left',mass:.4,detail:150})]),put('sphere','Slide',[8,1,0],[soft({}),component('Rigidbody',{mass:5})]),model('Open','Assets/Flag.gltf',[12,3,0],[soft({kind:'balloon'})]),put('empty','Wind',[0,0,0],[component('Wind',{strength:0,gusts:0})])];
  await record.project.write(record.manifest.startupScene,JSON.stringify(scene));
  async function run(){const seen={},trail=[];await runProject(record.file,{frames:420,beforeFrame:async(frame,vm,services)=>{const call=(key,args)=>services.operation(key,args,{self:args.target,root:{components:[]}},vm),state=id=>vm.object(id).gameplayDebug?.softBody,ray=async(x,z)=>(await call('physicsRaycast',{start:[x,6,z],end:[x,-1,z],dimension:3,mask:-1,includeTriggers:false,ignore:null})).return;
    if(frame===2)seen.error=state('Open')?.error;
    if(frame===60){seen.landing=state('Jelly');seen.flagHang=state('Flag');}
    if(frame===150){seen.loaded=state('Jelly');seen.load=[...vm.object('Load').position];seen.balloon=state('Balloon');seen.flagCalm=state('Flag');seen.ray=await ray(4,0);await call('softBodySet',{target:'Balloon',stiffness:.4,pressure:2});await call('setWind',{target:'Wind',strength:14,gusts:0});await call('impulse',{target:'Slide',impulse:[15,0,0]});await call('softBodyPush',{target:'Jelly',position:[.5,.4,0],impulse:[-20,0,0],radius:1});}
    if(frame===240){seen.big=state('Balloon');seen.flagWind=state('Flag');seen.slide=state('Slide');seen.slideAt=[...vm.object('Slide').position];await call('setWorldPosition',{target:'Flag',position:[-4,5,0],value:[-4,5,0]});await call('destroy',{target:'Load'});}
    if(frame===300){seen.flagMoved=state('Flag');await call('softBodyBudget',{points:100});}
    if(frame===305)seen.frozen=['Jelly','Balloon','Slide','Flag'].filter(id=>state(id).frozen).length;
    if(frame===306){await call('softBodyBudget',{points:800});await call('softBodyReset',{target:'Jelly'});}
    if(frame===419){seen.end=state('Jelly');seen.live=await call('softBodyState',{target:'Jelly'});}
    if(frame%20===0)trail.push(JSON.stringify([state('Jelly'),state('Flag'),state('Balloon'),state('Slide')]));}});return {seen,trail};}
  const {seen,trail}=await run();
  assert.match(seen.error||'',/구멍이 없는 메시/,'a balloon needs a closed mesh');near(seen.landing.min[1],.02,.012,'touches the floor with its surface');near(seen.landing.volume,1,.08,'keeps its volume');
  const height=s=>s.max[1]-s.min[1];assert.ok(height(seen.loaded)<.93,'squashed by 15 kg: '+height(seen.loaded));assert.ok(seen.loaded.max[0]-seen.loaded.min[0]>1.02,'and bulges out');near(seen.loaded.volume,1,.05,'with the same volume');assert.ok(seen.load[1]>.5,'the load rests on it: '+seen.load);
  assert.equal(seen.ray.actor,'Balloon','rays hit the surface');assert.ok(seen.big.volume>1.4,'inflated: '+seen.big.volume);assert.ok(seen.slideAt[0]>8.5,'Apply Impulse moves it and the object follows: '+seen.slideAt);
  assert.ok(seen.flagHang.pinned>=3);near(seen.flagWind.min[0],-4.75,.03,'held at its left side');assert.ok(seen.flagWind.max[0]<-2.9,'and does not stretch: '+seen.flagWind.max);assert.ok(seen.flagHang.min[1]<2.3,'and sags: '+seen.flagHang.min);assert.ok(seen.flagWind.max[0]>seen.flagCalm.max[0]+.3,'the wind blows it out: '+seen.flagCalm.max[0]+' to '+seen.flagWind.max[0]);near(seen.flagMoved.max[1],5.5,.15,'pins follow the object');
  assert.ok(seen.frozen>=2,'budget');near(height(seen.end),1,.12,'reset');near(seen.live.size[1],height(seen.end),1e-3,'state node');
  const again=await run();assert.deepEqual(again.trail,trail,'same result twice');
  console.log(JSON.stringify({passed:true,points:seen.landing.particles,loaded:+height(seen.loaded).toFixed(3),volume:seen.loaded.volume,inflated:seen.big.volume,flag:[seen.flagCalm.max[0],seen.flagWind.max[0]]}));
}finally{await fs.rm(work,{recursive:true,force:true}).catch(()=>{});}
