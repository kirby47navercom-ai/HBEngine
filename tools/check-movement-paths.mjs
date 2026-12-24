// Splines, crouch and launch in a real run with real physics: even speed along an uneven curve, ends and events, pause and
// time scale, repeated meshes and their collision, feet fixed while crouching, no standing under a ceiling, launch height
// near v²/2g, landing events. Two runs give the same result.
import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import * as THREE from 'three';
import {connect,makeNode} from '../prototype/blueprint-model.js';
import {addSceneComponent,validComponentProperties} from '../prototype/scene-components.js';
import {splineCurve,splinePlacements,directionRotation} from '../prototype/spline-curve.js';
import {instanceAlongSpline} from '../prototype/world-rendering.js';
import {visualComponentSignature} from '../prototype/scene-component-signature.js';
import {nativeEditorSession} from './native-editor-session.mjs';
import {createProject} from './project-manifest.mjs';import {runProject} from './run-project.mjs';
const near=(a,b,e,m)=>assert.ok(Math.abs(a-b)<=e,m+': '+a+' vs '+b),gap=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));

{ // Curve math.
  const points=[[0,0,0],[1,0,4],[9,2,5],[10,0,0]],c=splineCurve(points);let last=c.sample(0).position;const steps=[];
  for(let i=1;i<=200;i++){const p=c.sample(c.length*i/200).position;steps.push(gap(p,last));last=p;}
  assert.ok(Math.min(...steps)/Math.max(...steps)>.98,'even steps '+Math.min(...steps)/Math.max(...steps));
  points.forEach((p,i)=>near(gap(c.sample(c.pointDistance(i)).position,p),0,1e-9,'through point '+i));
  const n=c.nearest([1,3,4]);near(n.gap,gap([1,3,4],c.sample(n.distance).position),1e-9,'nearest gap');
  const square=splineCurve([[0,0,0],[2,0,0],[2,0,2],[0,0,2]],{mode:'linear',closed:true});near(square.length,8,1e-9,'closed length');near(gap(square.sample(9).position,[1,0,0]),0,1e-9,'closed wraps');
  near(directionRotation([1,0,0])[1],90,1e-9,'yaw');near(directionRotation([0,1,0],'path2d')[2],90,1e-9,'2D');
  assert.equal(validComponentProperties('Spline',{points:[[0,0,0]]}),false);assert.equal(validComponentProperties('Spline',{points:[[0,0,0],[1,0,'x']]}),false);
}
const actor=(id,position,components=[],kind='empty')=>{const o={id,name:id,kind,position,rotation:[0,0,0],scale:[1,1,1],visible:true,locked:false,components:[]};for(const [type,properties] of components){addSceneComponent(o,type);Object.assign(o.components.at(-1).properties,properties);}return o;};
{ // Repeated meshes reuse instancing.
  const o=actor('Fence',[0,0,0],[['Spline',{points:[[0,0,0],[0,0,10]],mode:'linear'}],['SplineMesh',{spacing:3,offset:[0,1,0]}]]),group=new THREE.Group();group.add(new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial()));
  const [mesh]=instanceAlongSpline(o,group),m=new THREE.Matrix4();assert.equal(mesh.count,4,'fit 10 m at ~3 m');mesh.getMatrixAt(3,m);near(gap(new THREE.Vector3().setFromMatrixPosition(m).toArray(),[0,1,10]),0,1e-5,'last fence');assert.equal(group.children.length,1);
  const ring={points:[[0,0,0],[2,0,0],[2,0,2],[0,0,2]],mode:'linear',closed:true};assert.equal(splinePlacements(ring,{spacing:2}).length,4,'closed ring has no doubled post');
  const before=visualComponentSignature(o);o.components.find(c=>c.type==='Spline').properties.points[1][2]=12;assert.notEqual(visualComponentSignature(o),before,'point edit redraws');
}
const root=path.resolve(import.meta.dirname,'..');await fs.mkdir(path.join(root,'native/build'),{recursive:true});const work=await fs.mkdtemp(path.join(root,'native/build/movement-paths-'));process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
try{
  const record=await createProject('Paths',work,'3d'),dir=path.dirname(record.file),startScene=record.manifest.startupScene,blueprintAsset=record.manifest.startupBlueprint,graphFile=path.join(dir,blueprintAsset),graph=JSON.parse(await fs.readFile(graphFile,'utf8')),sceneFile=path.join(dir,startScene),scene=JSON.parse(await fs.readFile(sceneFile,'utf8'));
  const add=(key,values={})=>{const n=makeNode(key);n.inputValues={...n.inputValues,...values};graph.nodes.push(n);return n;},wire=(a,ap,b,bp)=>{const r=connect(graph,{node:a.id,pin:ap},{node:b.id,pin:bp});assert.ok(r.ok,r.reason);};
  const say=(eventKey,output,prefix)=>{const e=add(eventKey),text=add('toString'),name=add('print',{message:prefix}),print=add('print');wire(e,'then',name,'exec');wire(name,'then',print,'exec');wire(e,output,text,'value');wire(text,'return',print,'message');};
  {const e=add('onSplineEnd'),name=add('print',{message:'end'}),branch=add('branch');wire(e,'then',name,'exec');wire(name,'then',branch,'exec');wire(e,'atStart',branch,'condition');for(const side of ['true','false'])wire(branch,side,add('print',{message:side}),'exec');}
  say('onLanded','height','landed');graph.components=(graph.components||[]).filter(c=>!c.type.includes('Collider'));await fs.writeFile(graphFile,JSON.stringify(graph));
  const pawn=(id,position,extra={})=>Object.assign(actor(id,position,[['CapsuleCollider',{radius:.35,height:1.8}],['Rigidbody',{}],['CharacterMovement',extra]]),{blueprintAsset});
  const follow=(id,p)=>Object.assign(actor(id,[0,50,0],[['SplineMovement',{spline:'Path',speed:3,...p}]]),{blueprintAsset});
  scene.objects=[...scene.objects.filter(o=>o.kind==='camera'||o.kind==='light'),
    actor('Floor',[0,-.5,0],[['BoxCollider',{extent:[200,.5,200]}]]),actor('Path',[0,20,0],[['Spline',{points:[[0,0,0],[1,0,4],[9,2,5],[10,0,0]],debugDraw:true}]]),
    follow('Once',{orient:'path',speed:4}),follow('Loop',{mode:'loop',speed:30}),follow('Ping',{mode:'pingpong',speed:-20}),
    pawn('Hero',[0,1,0]),pawn('Jumper',[20,1,0]),pawn('Knock',[40,1,0]),pawn('Control',[60,1,0],{launchControl:1}),
    actor('Ceiling',[8.6,1.45,0],[['BoxCollider',{extent:[1.2,.2,5]}]]),
    actor('Fence',[0,0,-20],[['Spline',{points:[[0,0,0],[10,0,0]],mode:'linear'}],['SplineMesh',{spacing:1,collision:true}]]),
    actor('Hero2D',[100,1,0],[['BoxCollider2D',{extent:[.4,.9,.5]}],['Rigidbody2D',{freezeRotation:[0,0,1]}],['CharacterMovement2D',{}]]),actor('Floor2D',[100,-.5,0],[['BoxCollider2D',{extent:[50,.5,.5]}]])];
  await fs.writeFile(sceneFile,JSON.stringify(scene));

  // Details form: list size and point values edited with ordinary fields.
  const editor=nativeEditorSession(),call=(method,params)=>editor(method,params);await call('project.open',{file:record.file});await call('document.open',{path:startScene});
  const at=scene.objects.findIndex(o=>o.id==='Path'),ci=scene.objects[at].components.findIndex(c=>c.type==='Spline'),parts=['objects',String(at),'components',String(ci),'properties','points'],read=()=>call('document.read',{path:startScene});
  assert.equal((await call('asset.fields',{path:startScene,parts})).find(r=>r.key==='length').control.value,'4');
  await call('asset.fieldEdit',{path:startScene,parts,key:'length',value:'5',expectedRevision:(await read()).revision});
  await call('asset.fieldEdit',{path:startScene,parts:[...parts,'4'],key:'1',value:'7',expectedRevision:(await read()).revision});
  assert.deepEqual(JSON.parse((await read()).text).objects[at].components[ci].properties.points[4],[11,7,-5],'continues the last step, then edited');

  const play=async()=>{
    const logs=[],rows=[],out={};let vm,services;const op=(key,args)=>services.operation(key,args,{self:args.target,root:{components:[]}},vm),of=id=>vm.object(id);
    const ray=async(start,end,dimension=3)=>(await op('physicsRaycast',{target:'Hero',start,end,dimension,mask:-1,includeTriggers:false,ignore:null})).return;
    await runProject(record.file,{frames:360,onLog:l=>logs.push(String(l?.text??l)),beforeFrame:async(f,state,s)=>{vm=state;services=s;if(!f)return;
      const hero=of('Hero'),row={f,once:[...of('Once').position],ping:[...of('Ping').position],hero:[...hero.position],jumper:[...of('Jumper').position],knock:[...of('Knock').position],control:[...of('Control').position],two:[...of('Hero2D').position]};rows.push(row);
      if(f===1){const p=await op('splineAtProgress',{target:'Path',progress:1});near(gap(p.position,[10,20,0]),0,1e-6,'progress 1 in world space');const n=await op('splineNearest',{target:'Path',point:[0,20,-3]});near(n.gap,3,1e-6,'nearest in world');
        assert.equal((await op('splineMeshInfo',{target:'Fence',index:10})).count,11);await op('splineAddPoint',{target:'Fence',position:[20,0,-20],index:-1});near((await op('splineLength',{target:'Fence'})).return,20,1e-6,'point added in world space');await op('splineRemovePoint',{target:'Fence',index:2});near((await op('splineLength',{target:'Fence'})).return,10,1e-6,'removed');
        const hit=await ray([5,.5,-10],[5,.5,-30]);assert.equal(hit.actor,'Fence','fence is solid');near(hit.position[2],-19.5,1e-4,'fence face');
        await assert.rejects(op('splineRemovePoint',{target:'Path',index:9}),/번호/);await assert.rejects(op('crouch',{target:'Once'}),/Character Movement/);}
      if(f===30){out.stand=hero.position[1];out.two=row.two[1];assert.ok((await op('isGrounded',{target:'Hero'})).return);await op('crouch',{target:'Hero'});await op('crouch',{target:'Hero2D'});}
      if(f===34){out.crouched=hero.position[1];out.top=(await ray([0,5,0],[0,-3,0])).position[1];out.top2=(await ray([100,5,0],[100,-3,0],2)).position[1];out.two2=row.two[1];assert.equal((await op('isCrouched',{target:'Hero'})).return,true);await op('jump',{target:'Hero'});await op('unCrouch',{target:'Hero2D'});}
      if(f===36)assert.ok(hero.velocity[1]<.1,'no jump while crouched');
      if(f>=36&&f<276)await op('addMovementInput',{target:'Hero',direction:[1,0,0],scale:1});
      if(f===59)out.speed=hero.velocity[0];
      if(f===40){await op('launchCharacter',{target:'Jumper',velocity:[0,8,0],overrideHorizontal:false,overrideVertical:true});for(const id of ['Knock','Control'])await op('launchCharacter',{target:id,velocity:[6,4,0],overrideHorizontal:true,overrideVertical:true});}
      if(f>=41&&f<60)await op('addMovementInput',{target:'Control',direction:[-1,0,0],scale:1});
      if(f===60)vm.core.paused=true;if(f===80)vm.core.paused=false;if(f===110)vm.core.scale=.5;if(f===130)vm.core.scale=1;
      if(f===285){out.under=hero.position[0];await op('unCrouch',{target:'Hero'});}
      if(f===288){const s=await op('isCrouched',{target:'Hero'});out.blocked=[s.return,s.blocked];}
      if(f>=290)await op('addMovementInput',{target:'Hero',direction:[1,0,0],scale:1});
      if(f===359){const s=await op('isCrouched',{target:'Hero'});out.after=[s.return,s.blocked];out.y=hero.position[1];}}});
    return {logs,rows,out};
  };
  const a=await play(),{rows,out,logs}=a,row=f=>rows.find(r=>r.f===f),moved=(k,x,y)=>gap(row(x)[k],row(y)[k]);
  const speeds=[];for(let f=5;f<55;f++)speeds.push(moved('once',f,f+1)*60);assert.ok(Math.min(...speeds)>3.9&&Math.max(...speeds)<4.001,'even speed '+Math.min(...speeds)+'..'+Math.max(...speeds));
  assert.equal(moved('once',62,79),0,'pause holds the follower');assert.equal(moved('jumper',62,79),0,'pause holds the launch');near(moved('once',115,116)*60,2,.02,'half time scale');
  near(gap(row(359).once,[10,20,0]),0,1e-6,'stops at the end');const said=(name)=>logs.filter((l,i)=>logs[i-1]===name);assert.ok(said('end').includes('true')&&said('end').includes('false'),'end events '+said('end'));
  near(out.crouched,out.stand,.002,'body stays while crouching');near(out.top,out.stand-.9+1,.005,'crouched top');near(out.two2,out.two,.002,'2D body stays');near(out.top2,out.two-.9+1,.005,'2D crouched top');assert.ok(out.speed>2.2&&out.speed<2.501,'crouched speed (ground friction included) '+out.speed);
  assert.ok(Math.abs(out.under-8.6)<1.2,'under the ceiling at '+out.under);assert.deepEqual(out.blocked,[true,true],'blocked by the ceiling');assert.ok(row(359).hero[0]>10.2,'walked out '+row(359).hero[0]);assert.deepEqual(out.after,[false,false],'stood up with room');near(out.y,out.stand,.005,'standing feet');
  const ground=row(40).jumper[1],peak=Math.max(...rows.filter(r=>r.f>40).map(r=>r.jumper[1]))-ground;near(peak,64/(2*9.81),.1,'launch height');
  const knock=row(359).knock[0]-40,control=row(359).control[0]-60;assert.ok(knock>4.4&&knock<5.4&&control<knock-3,'knockback carries '+knock+', full control turns it '+control);
  const falls=said('landed').map(Number);assert.ok(falls.some(h=>Math.abs(h-peak)<.05),'landed with height '+falls);
  const b=await play();assert.deepEqual(b.rows,a.rows,'deterministic');assert.deepEqual(b.logs,a.logs);
  console.log(JSON.stringify({passed:true,speed:[Math.min(...speeds),Math.max(...speeds)],launch:peak,ideal:64/19.62,crouch:{stand:out.stand,crouched:out.crouched,top:out.top},knockback:knock,events:logs.length}));
}finally{await fs.rm(work,{recursive:true,force:true});}
