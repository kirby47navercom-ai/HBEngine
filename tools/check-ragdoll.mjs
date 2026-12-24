// Ragdoll: bodies made from a skeleton and its skin, falling limp from the running pose, joint limits, hits through normal
// raycasts, partial and powered ragdolls, getting up into the animation, sleeping and the budget, the same result twice.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {MathUtils,Quaternion,Vector3} from 'three';
import {connect,makeNode} from '../prototype/blueprint-model.js';
import {makeSceneComponent as component} from '../prototype/scene-components.js';
import {createPlacedObject} from '../prototype/placement-catalog.js';
import {generateRagdoll,ragdollError} from '../prototype/ragdoll-asset.js';
import {loadHeadlessModel,disposeHeadlessModel} from './headless-model.mjs';
import {createProject} from './project-manifest.mjs';
import {runProject} from './run-project.mjs';
import {humanoid,quadruped} from './skeletal-fixture.mjs';

const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/ragdoll-'));process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
const near=(a,b,e,label)=>assert.ok(Math.abs(a-b)<=e,label+': '+a+' vs '+b);
try{
  const record=await createProject('Ragdoll',work,'3d'),write=(name,data)=>record.project.write(name,data),read=async name=>JSON.parse(await fs.readFile(path.join(record.root,name),'utf8'));
  await fs.writeFile(path.join(record.root,'Assets/Hero.glb'),humanoid());await fs.writeFile(path.join(record.root,'Assets/HeroSmall.glb'),humanoid({armatureScale:.01}));await fs.writeFile(path.join(record.root,'Assets/Dog.glb'),quadruped());
  // Generation: one body per limb, fingers and toes merged, plausible masses, knees fold backwards, and the scale of the armature does not matter.
  const make=async name=>{const m=await loadHeadlessModel(record.project,name,{geometry:true});try{return generateRagdoll(m.object,{name:'T',model:name});}finally{disposeHeadlessModel(m.object);}};
  const hero=await make('Assets/Hero.glb'),small=await make('Assets/HeroSmall.glb'),dog=await make('Assets/Dog.glb');
  assert.equal(hero.bodies.length,18,'a person has 18 parts');assert.ok(!hero.bodies.some(b=>/Index|Toe|Shoulder/.test(b.bone)));assert.equal(ragdollError(hero),'');assert.equal(dog.bodies.length,19);assert.equal(dog.bodies[0].bone,'pelvis');
  for(const [i,b] of hero.bodies.entries())b.size.forEach((v,k)=>near(small.bodies[i].size[k],v,.002,b.bone+' size with a scaled armature'));
  const thigh=hero.bodies.find(b=>b.bone==='mixamorigLeftUpLeg');assert.equal(thigh.shape,'capsule');near(thigh.size[1],.44,.03,'thigh length');near(thigh.position[1],-.22,.02,'thigh centre');near(hero.facing[2],1,.01,'faces +Z');
  assert.match(ragdollError({...hero,bodies:[hero.bodies[1]]}),/parent/);

  const scene=await read(record.manifest.startupScene),floor={...createPlacedObject('cube',{id:'Floor',position:[0,-.5,0]}),scale:[60,1,60]};
  const person=(id,x,mesh='Assets/Hero.glb',ragdoll={},z=0)=>({id,name:id,kind:'empty',visible:true,position:[x,0,z],rotation:[0,0,0],scale:[1,1,1],components:[component('MeshRenderer',{mesh}),component('Ragdoll',ragdoll)]});
  const walker={...person('Walker',0,undefined,{getUpFaceUp:'GetUpBack',getUpFaceDown:'GetUpBack'}),rotation:[0,30,0],blueprintAsset:record.manifest.startupBlueprint};walker.components.push(component('Rigidbody',{mass:70}),component('CapsuleCollider',{center:[0,.9,0],radius:.3,height:1.8}),component('CharacterMovement',{}),component('Health',{maxHealth:10}),component('Animator',{clip:'Idle'}));
  const wall={...createPlacedObject('cube',{id:'Wall',position:[0,1,6]}),scale:[30,2,.5]};
  scene.objects=[createPlacedObject('camera',{id:'Camera',position:[0,2,8]}),floor,wall,walker,person('Limb',3),person('Powered',6),person('Dog',-3,'Assets/Dog.glb'),{...person('Small',-6,'Assets/HeroSmall.glb'),scale:[2,2,2]}];const first=JSON.stringify(scene);await write(record.manifest.startupScene,first);
  const graph=await read(record.manifest.startupBlueprint);graph.nodes=[];graph.edges=[];graph.components=(graph.components||[]).filter(c=>!c.type.includes('Collider'));for(const [key,text] of [['onRagdollSettled','settled'],['onRagdollGotUp','up']]){const e=makeNode(key),p=makeNode('print');p.inputValues={...p.inputValues,message:text};graph.nodes.push(e,p);assert.ok(connect(graph,{node:e.id,pin:'then'},{node:p.id,pin:'exec'}).ok);}
  await write(record.manifest.startupBlueprint,JSON.stringify(graph));

  const bend=(group,name)=>{const a=new Quaternion();let n;group.traverse(x=>{if(x.name===name)n=x;});n.updateWorldMatrix(true,false);return {bone:n,world:n.getWorldQuaternion(a).clone(),at:n.getWorldPosition(new Vector3())};};
  async function run(){
    const logs=[],trail=[],seen={};
    await runProject(record.file,{frames:560,onLog:l=>logs.push(String(l?.text??l)),beforeFrame:async(frame,vm,services)=>{
      const call=(key,args)=>services.operation(key,args,{self:args.target,root:{components:[]}},vm),state=id=>vm.object(id).gameplayDebug?.ragdoll,o=id=>vm.object(id);
      if(frame===2){seen.ready=state('Walker');seen.bone=await call('ragdollBoneAt',{target:'Walker',position:[0,1.7,0]});await call('setVelocity',{target:'Walker',velocity:[0,0,3]});await vm.damage('Walker',20,null);
        await call('ragdollHit',{target:'Limb',bone:'leftArm',impulse:[0,0,-12],strength:.2,duration:.6});await call('ragdollStart',{target:'Powered',bone:'',strength:.9,balance:1});await call('ragdollStart',{target:'Dog'});await call('ragdollStart',{target:'Small'});await call('ragdollImpulse',{target:'Small',bone:'head',impulse:[0,0,3000]});}
      if(frame===10){seen.limb=state('Limb');}
      if(frame===40){const s=state('Walker');seen.falling=s;seen.hit=(await call('physicsRaycast',{start:[s.position[0],3,s.position[2]],end:[s.position[0],-3,s.position[2]],dimension:3,mask:-1,includeTriggers:false,ignore:null})).return;}
      if(frame===75){seen.limbAfter=state('Limb');seen.powered=state('Powered');}
      if(frame===330){seen.still=state('Walker');seen.stillAt=[...o('Walker').position];seen.dog=state('Dog');seen.small=state('Small');await call('ragdollStop',{target:'Walker',getUp:true,blendTime:.3});await call('setHealth',{target:'Walker',health:10});}
      if(frame===335)seen.getup=state('Walker').state;
      if(frame===430){seen.up=state('Walker');seen.upAt=[...o('Walker').position];await call('ragdollBudget',{count:1});await call('ragdollStart',{target:'Walker'});}
      if(frame===445){seen.budget=['Dog','Small','Walker'].map(id=>state(id).frozen);await call('ragdollBudget',{count:3});await call('ragdollImpulse',{target:'Dog',bone:'',position:o('Dog').position,impulse:[0,60,0]});}
      if(frame===450)seen.kicked=state('Dog');
      if(frame>2&&frame%20===0)trail.push(...state('Walker').position,...state('Dog').position);
    },onFrame:(frame,vm,{meshes})=>{
      if(frame===8)seen.arm=bend(meshes.get('Limb'),'mixamorigLeftArm').world;if(frame===74)seen.armBack=bend(meshes.get('Limb'),'mixamorigLeftArm').world;
      if(frame===74)seen.poweredHips=bend(meshes.get('Powered'),'mixamorigHips').at.y;
      if(frame===325){const g=meshes.get('Walker'),hips=bend(g,'mixamorigHips');seen.hips=hips.at;seen.head=bend(g,'mixamorigHead').at;seen.lengths=[['UpLeg','Leg'],['Arm','ForeArm']].map(([a,b])=>bend(g,'mixamorigLeft'+a).at.distanceTo(bend(g,'mixamorigLeft'+b).at));
        seen.knees=['Left','Right'].map(s=>{const a=bend(g,'mixamorig'+s+'UpLeg').world,b=bend(g,'mixamorig'+s+'Leg').world,q=a.invert().multiply(b);if(q.w<0)q.set(-q.x,-q.y,-q.z,-q.w);return {fold:2*Math.atan2(q.x,q.w)*MathUtils.RAD2DEG,side:2*Math.asin(Math.hypot(q.y,q.z))*MathUtils.RAD2DEG};});seen.low=Math.min(...g.children.length?(()=>{const y=[];g.traverse(n=>{if(n.isBone)y.push(n.getWorldPosition(new Vector3()).y);});return y;})():[0]);}
      if(frame===429){seen.standing=bend(meshes.get('Walker'),'mixamorigHips').at.y;}
    }});
    return {logs,trail,seen};
  }
  const {logs,trail,seen}=await run();
  assert.equal(seen.ready.state,'off');assert.equal(seen.ready.error,undefined);assert.equal(seen.bone.kind,'head','the bone at a hit');
  assert.equal(seen.falling.state,'full','health 0 starts the ragdoll');assert.equal(seen.falling.bodies,18);assert.ok(seen.falling.position[1]<.9,'it falls: '+seen.falling.position);assert.ok(seen.falling.position[2]>.3,'with the speed it had: '+seen.falling.position);assert.equal(seen.hit.actor,'Walker','rays hit the limbs');
  assert.ok(seen.still.settled&&seen.still.awake===0,'comes to rest and sleeps: '+JSON.stringify(seen.still));near(seen.hips.y,.15,.12,'lies on the floor');assert.ok(seen.head.y<.35);assert.ok(seen.low>-.02,'nothing under the floor: '+seen.low);near(seen.lengths[0],.45,1e-3,'limbs keep their length');
  for(const k of seen.knees){assert.ok(k.fold>-12&&k.fold<148,'knee folds backwards only: '+k.fold);assert.ok(k.side<20,'knee has no side bend: '+k.side);}
  near(seen.stillAt[0],seen.still.position[0],.05,'the object follows its pelvis');near(seen.stillAt[1],0,.02,'and stays on the floor');assert.ok(logs.includes('settled'));
  assert.equal(seen.getup,'getup');assert.equal(seen.up.state,'off');near(seen.standing,1,.03,'standing again');near(seen.upAt[0],seen.stillAt[0],.1,'where it lay');near(seen.upAt[1],0,.03,'feet on the floor');assert.ok(logs.includes('up'));
  assert.equal(seen.limb.state,'partial');assert.equal(seen.limb.bodies,3,'arm, forearm and hand');assert.ok(seen.arm.angleTo(new Quaternion())>.15,'the hit moves the arm: '+seen.arm.angleTo(new Quaternion()));assert.ok(seen.armBack.angleTo(new Quaternion())<.02,'and it returns to the animation');assert.equal(seen.limbAfter.state,'off');
  near(seen.poweredHips,1,.08,'a powered ragdoll with balance stays up');assert.ok(seen.dog.settled&&seen.dog.position[1]<.3,'the dog lies down');assert.ok(seen.small.settled&&seen.small.position[1]<.6&&seen.small.position[2]>.3,'the scaled one was pushed by the head: '+JSON.stringify(seen.small));
  assert.deepEqual(seen.budget,[true,true,false],'resting ones freeze first');assert.ok(!seen.kicked.frozen&&seen.kicked.speed>.3,'a hit wakes a frozen one: '+JSON.stringify(seen.kicked));
  // A pile of bodies that touch comes to rest instead of trembling or exploding.
  scene.objects=[floor,...Array.from({length:8},(_,i)=>({...person('Pile'+i,i%4*.8,undefined,{startOnPlay:true},Math.floor(i/4)*.8),rotation:[0,i*40,0]}))];await write(record.manifest.startupScene,JSON.stringify(scene));
  let late=0,pile;await runProject(record.file,{frames:420,onFrame:(frame,vm)=>{pile=vm.objects.filter(o=>o.id.startsWith('Pile')).map(o=>o.gameplayDebug.ragdoll);if(frame>240)late=Math.max(late,...pile.map(s=>s.speed));}});
  assert.equal(pile.length,8);assert.ok(late<2,'a pile stays calm: '+late);assert.ok(pile.every(s=>s.settled&&s.position[1]<1),'and settles');
  await write(record.manifest.startupScene,first);
  const again=await run();assert.deepEqual(again.trail,trail,'same result twice');
  console.log(JSON.stringify({passed:true,parts:hero.bodies.length,kg:+hero.bodies.reduce((n,b)=>n+b.mass,0).toFixed(1),hips:+seen.hips.y.toFixed(3),pile:+late.toFixed(2),knees:seen.knees.map(k=>+k.fold.toFixed(1))}));
}finally{await fs.rm(work,{recursive:true,force:true}).catch(()=>{});}
