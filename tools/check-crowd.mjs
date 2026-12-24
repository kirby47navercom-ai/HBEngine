// Crowds: a minute on a street with buildings, lights, cars and a bench (nobody in walls or in each other, nobody stuck,
// the same seed gives the same places), then danger, fight, damage, goal, promotion and back through the same nodes a game
// uses, a behaviour asset, and one MCP call. --render also draws near, far and thousands of members with the hidden player.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {Matrix4,PropertyBinding,Vector3} from 'three';
import {crowdPerson} from '../prototype/crowd-figure.js';
import {connect,makeNode} from '../prototype/blueprint-model.js';
import {createAsset} from '../prototype/asset-documents.js';
import {spawn} from 'node:child_process';
import readline from 'node:readline';
import {place,shot,sunRotation} from './native-shot.mjs';
import {createProject} from './project-manifest.mjs';
import {runProject} from './run-project.mjs';
const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/crowd-'));process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
const overlap=.25,report={};let serial=0;
async function run(objects,{frames,files={},graph,each,seen}){
  const record=await createProject('Crowd'+(++serial),work,'3d'),dir=path.dirname(record.file),sceneFile=path.join(dir,record.manifest.startupScene),scene=JSON.parse(await fs.readFile(sceneFile,'utf8')),logs=[];
  for(const [name,data] of Object.entries(files)){const file=path.join(dir,name);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,Buffer.isBuffer(data)?data:JSON.stringify(data));}
  if(graph){const file=path.join(dir,record.manifest.startupBlueprint),data=JSON.parse(await fs.readFile(file,'utf8'));graph(data);await fs.writeFile(file,JSON.stringify(data));objects[0].blueprintAsset=record.manifest.startupBlueprint;}
  scene.objects=objects;await fs.writeFile(sceneFile,JSON.stringify(scene));await runProject(record.file,{frames,delta:1/60,onLog:l=>logs.push(String(l?.text??l)),beforeFrame:async(f,vm,services)=>each?.(f,vm,services,vm.crowds?.rows()[0]?.world),onFrame:(f,vm,view)=>seen?.(f,vm,view)});return logs;
}
// The built-in person as a glTF file, so that an imported, skinned model goes through the same baking and promotion.
async function personFile(){globalThis.FileReader??=class{readAsArrayBuffer(blob){blob.arrayBuffer().then(b=>{this.result=b;this.onloadend();});}readAsDataURL(blob){blob.arrayBuffer().then(b=>{this.result='data:application/octet-stream;base64,'+Buffer.from(b).toString('base64');this.onloadend();});}};
  const {GLTFExporter}=await import('three/addons/exporters/GLTFExporter.js'),{object,animations}=crowdPerson();return Buffer.from(await new GLTFExporter().parseAsync(object,{binary:true,animations}));}
const ground=(x=140,z=60)=>place('cube',{id:'Ground',position:[0,-.5,0],scale:[x,1,z]}),crowd=(p,id='Crowd',position=[0,0,0])=>place('empty',{id,position},{Crowd:p});
try{
  // A street: buildings along the pavements, a kiosk and a thin post standing on them, a bench, crossings with lights, cars.
  const street=()=>[ground(),...[-1,1].flatMap(s=>Array.from({length:6},(_,i)=>place('cube',{id:'House'+s+i,position:[-50+i*20,4,s*19],scale:[16,8,8]}))),place('cube',{id:'Kiosk',position:[-20,1.5,11],scale:[3,3,2.5]}),place('cube',{id:'Post',position:[10,1.5,-10],scale:[.2,3,.2]}),
    place('empty',{id:'Bench',position:[0,0,13],rotation:[0,180,0]},{CrowdSpot:{chance:1,minTime:5,maxTime:8}}),crowd({preset:'street',count:900,cars:24,size:[120,10,29],seed:7})];
  let first,state,sat=0,deepest=0,steps=[];
  await run(street(),{frames:3900,each:(f,vm,s,w)=>{if(f===600)first=w.hash();if(f&&f%60===0){const a=w.audit();deepest=Math.max(deepest,a.deepest);assert.equal(a.inWall,0,'in a wall at '+f/60+' s');assert.ok(a.deepest<=overlap,'overlap '+a.deepest+' at '+f/60+' s');const st=w.stats();steps.push(st.stepMs);for(let i=0;i<w.high;i++)if(w.member(i)?.clip==='Sit')sat++;}if(f===3899)state=vm.object('Crowd').gameplayDebug.crowd;}});
  assert.equal(state.error,'');assert.equal(state.members,924);assert.equal(state.stuck,0,'stuck after a minute');assert.ok(state.averageSpeed>.7&&state.averageSpeed<4,'speed '+state.averageSpeed);assert.ok(state.moving>500,'moving '+state.moving);assert.ok(sat>0,'somebody used the bench');
  let again;await run(street(),{frames:601,each:(f,vm,s,w)=>{if(f===600)again=w.hash();}});assert.equal(again,first,'same seed, same crowd');
  report.street={members:state.members,deepest:+deepest.toFixed(3),averageSpeed:+state.averageSpeed.toFixed(2),stuck:state.stuck,stepMs:+(steps.reduce((a,b)=>a+b)/steps.length).toFixed(3),buildMs:Math.round(state.buildMs)};

  // Nodes: a real graph promotes the nearest member, damages it and sends it back; events reach the graph.
  const hero=createAsset('blueprint','BP_Hero'),person=await personFile();hero.components=[...(hero.components||[]),{id:'body',name:'Mesh',type:'MeshRenderer',properties:{mesh:'Assets/Person.glb'}}];let promotedAt,actor,poseGap,bones=0;
  const logs=await run([place('empty',{id:'Boss',position:[0,0,0]},{Crowd:{preset:'plaza',count:60,size:[20,10,20],seed:3,models:['Assets/Person.glb']}}),ground()],{frames:200,files:{'Assets/BP_Hero.hbblueprint.json':hero,'Assets/Person.glb':person},
    graph:g=>{const add=(key,values={})=>{const n=makeNode(key);n.inputValues={...n.inputValues,...values};g.nodes.push(n);return n;},wire=(a,ap,b,bp)=>{const r=connect(g,{node:a.id,pin:ap},{node:b.id,pin:bp});assert.ok(r.ok,a.key+'.'+ap+' '+b.key+'.'+bp+' '+r.reason);};
      const begin=g.nodes.find(n=>n.key==='beginPlay'),wait=add('delay',{duration:.5}),near=add('crowdNearest',{position:[0,0,0],distance:20}),up=add('crowdPromote',{class:'Assets/BP_Hero.hbblueprint.json'}),hold=add('delay',{duration:1}),back=add('crowdDemote'),on=add('onCrowdPromoted'),off=add('onCrowdDemoted'),p1=add('print',{message:'promoted'}),p2=add('print',{message:'demoted'});
      wire(begin,'then',wait,'exec');wire(wait,wait.outputs?.[0]?.id||'then',up,'exec');wire(near,'member',up,'member');wire(up,'then',hold,'exec');wire(hold,hold.outputs?.[0]?.id||'then',back,'exec');wire(up,'actor',back,'actor');wire(on,'then',p1,'exec');wire(off,'then',p2,'exec');
      // Every other node once, and the numbers they leave behind.
      const list=[add('crowdSpawn',{count:5,position:[6,0,6],radius:2}),add('crowdDamage',{position:[6,0,6],radius:3,damage:5000,push:3}),add('crowdDamageMember',{damage:1}),add('crowdGoal',{position:[5,0,0]}),add('crowdDanger',{position:[-5,0,0],radius:4,seconds:1}),add('crowdSignal',{name:'go',seconds:1})],within=add('crowdWithin',{position:[-4,0,0],radius:10}),ray=add('crowdRaycast',{start:[-10,1,0],end:[10,1,0]}),one=add('crowdMember'),num=add('intToString'),num2=add('intToString'),num3=add('intToString'),out=add('print'),out2=add('print'),out3=add('print'),st=add('crowdState');
      wire(back,'then',list[0],'exec');for(let i=1;i<list.length;i++)wire(list[i-1],'then',list[i],'exec');wire(near,'member',list[2],'member');wire(near,'member',one,'member');wire(list.at(-1),'then',out,'exec');wire(out,'then',out2,'exec');wire(out2,'then',out3,'exec');wire(st,'members',num,'value');wire(num,'return',out,'message');wire(list[1],'downed',num2,'value');wire(num2,'return',out2,'message');wire(within,'count',num3,'value');wire(num3,'return',out3,'message');const hitText=add('boolToString'),lifeText=add('toString'),hitOut=add('print'),lifeOut=add('print');wire(ray,'hit',hitText,'value');wire(one,'health',lifeText,'value');wire(hitText,'return',hitOut,'message');wire(lifeText,'return',lifeOut,'message');wire(out3,'then',hitOut,'exec');wire(hitOut,'then',lifeOut,'exec');},
    // The object stands in the pose the member had: every bone is where the baked frame puts it.
    seen:(f,vm,view)=>{if(!actor||poseGap!==undefined)return;const w=vm.crowds.rows()[0].world,i=[...Array(w.high).keys()].find(i=>w.alive[i]===2),m=w.member(i),look=w.looks[m.look],clip=look.clips.find(c=>c.name===m.clip),group=view.meshes.get(actor),frame=clip.start+m.clipTime/clip.duration*clip.frames,at=new Vector3(),{object}=crowdPerson();object.updateMatrixWorld(true);group.updateMatrixWorld(true);poseGap=0;let hair=0;group.traverse(o=>{if(/^Hair~/.test(o.name)&&o.visible)hair++;});assert.equal(hair,1,'one hair style');
      object.traverse(rest=>{const bone=rest.isBone&&group.getObjectByName(PropertyBinding.sanitizeNodeName(rest.name));if(!bone)return;const now=bone.getWorldPosition(new Vector3());let best=1e9;for(let b=0;b<look.bones;b++){rest.getWorldPosition(at).applyMatrix4(new Matrix4().fromArray([...look.pose.subarray((Math.round(frame)*look.bones+b)*12,(Math.round(frame)*look.bones+b+1)*12),0,0,0,1]).transpose()).applyAxisAngle(new Vector3(0,1,0),m.yaw*Math.PI/180).add(new Vector3(...m.position));best=Math.min(best,at.distanceTo(now));}poseGap=Math.max(poseGap,best);bones++;});},
    each:(f,vm,s,w)=>{const row=vm.object('Boss').gameplayDebug?.crowd;if(row?.promotedActors.length&&!actor){actor=row.promotedActors[0];const i=[...Array(w.high).keys()].find(i=>w.alive[i]===2),m=w.member(i),o=vm.object(actor);promotedAt=Math.hypot(o.position[0]-m.position[0],o.position[2]-m.position[2]);assert.ok(Math.abs(((o.rotation[1]-m.yaw)%360+540)%360-180)<1,'same facing');}if(f===199){assert.equal(w.stats().promoted,0);assert.equal(w.stats().members,65);assert.ok(!vm.object(actor),'the object is gone');}}});
  assert.ok(promotedAt<.05,'same place: '+promotedAt);assert.equal(bones,13);assert.ok(poseGap<.12,'same pose: '+poseGap);assert.deepEqual(logs.filter(l=>/moted/.test(l)),['promoted','demoted']);assert.equal(logs[2],'65',JSON.stringify(logs));assert.ok(+logs[3]>=3,'downed '+logs[3]);assert.ok(+logs[4]>0,'within '+logs[4]);assert.match(logs[5],/true|false/);assert.ok(+logs[6]>0&&+logs[6]<=100,'health '+logs[6]);

  // A member that goes down falls as a ragdoll of the blueprint with the push it got, over the limit it plays its clip, and the bodies are cleaned up.
  {const limp=createAsset('blueprint','BP_Limp');limp.components=[...hero.components,{id:'limp',name:'Ragdoll',type:'Ragdoll',properties:{}}];let start,fallen,low=1e9,far=0,after;
    await run([crowd({preset:'plaza',count:40,size:[20,10,20],seed:3,models:['Assets/Person.glb'],promoteTo:'Assets/BP_Limp.hbblueprint.json',promoteMax:2,ragdollOnDown:true}),ground()],{frames:660,files:{'Assets/BP_Limp.hbblueprint.json':limp,'Assets/Person.glb':person},each:(f,vm,s,w)=>{
      if(f===30){start=[...Array(w.high).keys()].filter(i=>w.alive[i]===1).slice(0,3).map(i=>({i,at:w.member(i).position}));for(const {i} of start)w.hurt(i,1000,3,0);}
      if(f===150){fallen=vm.object('Crowd').gameplayDebug.crowd.promotedActors.map(id=>vm.object(id));assert.equal(fallen.length,2,'promoteMax');assert.equal(w.member(start[2].i).state,'down');for(const o of fallen){const r=o.gameplayDebug.ragdoll;assert.equal(r.state,'full',JSON.stringify(r));low=Math.min(low,r.position[1]);}far=w.member(start[0].i).position[0]-start[0].at[0];}
      if(f===659)after=w.stats();}});
    assert.ok(low<.5&&low>0,'pelvis on the ground: '+low);assert.ok(far>.15,'thrown by the push: '+far);assert.equal(after.members,37,'bodies are cleaned up');assert.equal(after.promoted,0);report.ragdoll={pelvis:+low.toFixed(3),thrown:+far.toFixed(2)};}

  // Danger, ray, damage and push, goal and arrival, a behaviour asset with a signal, a level member count of zero.
  const custom={version:1,name:'Guard',start:'stand',states:[{name:'stand',move:'stand',next:[{to:'go',when:'signal:alarm'}]},{name:'go',move:'goal',speed:[1.5,2],next:[]}]};
  await run([ground(),crowd({preset:'custom',size:[60,10,30],seed:5,groups:[{name:'guards',count:20,behavior:'Assets/Guard.hbcrowd.json',area:[[-12,0,-4],[-6,0,4]],goal:[10,0,0]},{name:'folk',count:80,behavior:'wander',area:[[-25,0,-14],[-16,0,14]]}]})],{frames:1200,files:{'Assets/Guard.hbcrowd.json':custom},each:async(f,vm,s,w)=>{
    if(f===60){assert.equal(w.stats().byState.stand,20);w.signals.set('alarm',w.time+.5);const i=w.nearest(-20,0,30),m=w.member(i),hit=w.raycast([m.position[0]-3,1,m.position[2]],[m.position[0]+3,1,m.position[2]]);assert.ok(hit,'ray');assert.equal(w.raycast([0,30,0],[0,40,0]),null);
      assert.equal(w.hurt(i,1000,4,0),true);w.addDanger(-20,0,8,3);}
    if(f===120){const s=w.stats();assert.equal(s.down,1);assert.ok(s.byState.flee>0,'some flee: '+JSON.stringify(s.byState));assert.equal(s.byState.go,20,'signal reached every guard');}
    if(f===1199){let there=0;for(let i=0;i<w.high;i++){const m=w.member(i);if(m?.group==='guards'&&Math.hypot(m.position[0]-10,m.position[2])<4)there++;}assert.ok(there>=18,'guards at the goal: '+there);assert.equal(w.stats().members,99,'a body is removed after a while');}}});
  let battle;await run([ground(),crowd({preset:'battlefield',count:300,size:[60,10,30],seed:2})],{frames:2400,each:(f,vm,s,w)=>{if(f%120===60)assert.equal(w.audit().inWall,0);if(f===2399)battle=w.stats();}});assert.ok(battle.alive<300,'the teams fought: '+JSON.stringify(battle));assert.equal(battle.stuck,0);
  report.battle={left:battle.alive,down:battle.down};

  // One MCP call fills a street in a new project and reads the numbers back; a wrong setting says which ones exist.
  const record=await createProject('McpCrowd',work,'3d'),mcp=spawn(process.execPath,[path.join(root,'tools/hb-mcp.mjs'),'--project',record.file],{stdio:['pipe','pipe','inherit'],windowsHide:true,env:{...process.env,HB_EDITOR_TRASH_DIR:path.join(work,'Trash')}}),waiting=new Map();let id=0;
  readline.createInterface({input:mcp.stdout}).on('line',line=>{const m=JSON.parse(line);waiting.get(m.id)?.(m);});mcp.on('exit',code=>{for(const done of waiting.values())done({error:{message:'server exit '+code}});});
  const rpc=(method,params)=>new Promise(done=>{waiting.set(++id,done);mcp.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');}),call=async args=>{const m=await rpc('tools/call',{name:'hbengine_crowd',arguments:args});assert.ok(m.result,JSON.stringify(m.error));return m.result;},read=r=>{assert.ok(!r.isError,r.content[0].text);return JSON.parse(r.content[0].text);};
  try{await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'check',version:'1'}});
    const help=read(await call({}));assert.ok(help.behavior.moves.path&&help.nodes.includes('crowdPromote'));const bad=await call({count:10,settings:{speeed:2}});assert.ok(bad.isError&&/promoteTo/.test(bad.content[0].text));
    const made=read(await call({preset:'plaza',count:300,size:[20,10,20],seconds:3,behavior:{path:'Assets/AI/Stroll.hbcrowd.json',start:'walk',states:[{name:'walk',move:'wander',speed:[1,1.4]}]}}));assert.equal(made.state?.members,300,JSON.stringify(made).slice(0,900));assert.equal(made.state.stuck,0);assert.ok(made.state.averageSpeed>.5&&made.state.stepMs>0);
    const again=read(await call({count:50,seconds:1}));assert.equal(again.state.members,50);assert.equal(again.crowd,made.crowd,'the same object changed');report.mcp={members:made.state.members,averageSpeed:made.state.averageSpeed,stepMs:made.state.stepMs};
  }finally{mcp.kill();}

  if(process.argv.includes('--render')){
    // Pictures from the hidden player: the members are there, cheaper levels keep the same poses, a wall saves the ones
    // behind it, and ten thousand members have a price. Every shot runs with the Direct3D checks on.
    const sun=place('directionalLight',{id:'sun',position:[0,20,0],rotation:sunRotation([.5,.8,.45])}),picture=(p,camera,more={},cubes=[])=>shot(work,{objects:[ground(160,160),sun,...cubes,...(p?[crowd({preset:'plaza',seed:4,...p})]:[])],camera,frames:60,env:{HB_D3D12_VALIDATION:'1'},...more}).then(s=>{assert.deepEqual(s.renderer.validation||[],[]);return s;});
    const differ=(a,b)=>{let n=0;for(let i=0;i<a.pixels.length;i+=4)if(Math.abs(a.pixels[i]-b.pixels[i])+Math.abs(a.pixels[i+1]-b.pixels[i+1])+Math.abs(a.pixels[i+2]-b.pixels[i+2])>60)n++;return n/(a.width*a.height);},camera={position:[0,1.6,9],target:[0,.9,0]},few={count:40,size:[10,10,6]};
    const empty=await picture(null,camera),near=await picture(few,camera),low=await picture({...few,detail:.1},camera),there=differ(empty,near),same=differ(near,low);
    assert.equal(near.renderer.crowds.visible,40);assert.ok(near.renderer.crowds.shadows>0);assert.ok(there>.04,'members cover '+there);assert.ok(same<there*.45,'the far form keeps the pose: '+same+' of '+there);assert.ok(low.renderer.crowds.levels[2]+low.renderer.crowds.levels[3]===40);
    const traced=await picture(few,camera,{runtime:{rayTracedShadows:true,rayTracedReflections:true}});assert.ok(traced.renderer.rayTracing.instances>=40,'members in the ray scene: '+traced.renderer.rayTracing.instances);
    const wall=[place('cube',{id:'Wall',position:[0,3,34],scale:[9,6,.4]})],behind=await picture({count:2000,size:[60,10,60]},{position:[0,1.7,40],target:[0,1,0]},{},wall);assert.ok(behind.renderer.crowds.occluded>200,'hidden behind the wall: '+JSON.stringify(behind.renderer.crowds));
    const high={position:[0,40,85],target:[0,0,0]},big={size:[1920,1080],env:{}},without=await picture(null,high,big),many=await picture({count:10000,size:[130,10,130]},high,big);assert.ok(many.renderer.crowds.visible>9000);
    report.render={covers:+there.toFixed(3),lowDetailDiffers:+same.toFixed(3),occluded:behind.renderer.crowds.occluded,visible:many.renderer.crowds.visible,gpuMs1080p:+many.renderer.gpuTimeMs.toFixed(2),gpuMsWithout:+without.renderer.gpuTimeMs.toFixed(2),prepareMs:+many.renderer.crowds.prepareMs.toFixed(2)};
  }
  console.log(JSON.stringify({passed:true,...report}));
}finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
