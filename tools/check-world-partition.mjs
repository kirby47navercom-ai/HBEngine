// World partition in running games without a window: how a level is divided, ground under a fast traveller, state that is
// kept while cells are away and in saves, data layers, references, navigation across cells, and the same result each time.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {connect,makeNode} from '../prototype/blueprint-model.js';
import {findNavigationPath} from '../prototype/scene-systems.js';
import {createProject} from './project-manifest.mjs';
import {runProject} from './run-project.mjs';
import {place} from './native-shot.mjs';
import {largeLevel} from './large-level.mjs';

const root=path.resolve(import.meta.dirname,'..');await fs.mkdir(path.join(root,'native/build'),{recursive:true});const work=await fs.mkdtemp(path.join(root,'native/build/partition-'));process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
const near=(a,b,e,text)=>assert.ok(Math.abs(a-b)<=e,text+': '+a+' / '+b);let games=0;const measured={};
async function play(level,options={},graphs={}){
  const record=await createProject('Partition'+(++games),work,'3d'),dir=path.dirname(record.file),template=await fs.readFile(path.join(dir,record.manifest.startupBlueprint),'utf8'),sceneFile=path.join(dir,record.manifest.startupScene),scene=JSON.parse(await fs.readFile(sceneFile,'utf8'));
  for(const [name,data] of Object.entries(level.files||{})){await fs.mkdir(path.dirname(path.join(dir,name)),{recursive:true});await fs.writeFile(path.join(dir,name),JSON.stringify(data));}
  const objects=structuredClone(level.objects);for(const [name,build] of Object.entries(graphs)){const graph=JSON.parse(template);graph.nodes=[];graph.edges=[];build(graph);const file=record.manifest.startupBlueprint.replace(/[^/]+$/,name+'.hbblueprint.json');await fs.writeFile(path.join(dir,file),JSON.stringify(graph));for(const o of objects)if(o.blueprintAsset===name)o.blueprintAsset=file;}
  scene.objects=objects;scene.runtime={...scene.runtime,...level.runtime};await fs.writeFile(sceneFile,JSON.stringify(scene));const logs=[];let vm,services;
  await runProject(record.file,{captureState:false,...options,onLog:l=>logs.push(String(l?.text??l)),beforeFrame:async(f,state,s)=>{vm=state;services=s;return options.each?.(f,state,s);}});return {vm,services,logs,dir};
}
const move=(vm,id,position)=>{const o=vm.object(id);o.position=position;return vm.hooks.updateObject(o);};
const link=(g,a,ap,b,bp)=>{const r=connect(g,{node:a.id,pin:ap},{node:b.id,pin:bp});assert.ok(r.ok,r.reason);},add=(g,key,values={})=>{const n=makeNode(key);n.inputValues={...n.inputValues,...values};g.nodes.push(n);return n;};
try{
  // A traveller crosses 1.5 km at 90 m/s. Under it there is always ground; far cells leave.
  const level=largeLevel({navigation:true}),hero=place('empty',{id:'hero',position:[-900,30,-700]},{StreamingSource:{}});level.objects.push(hero);
  const run=async()=>{const holes=[],trail=[],loads=[];let peak=0,state;const g=await play(level,{frames:1000,each:async(f,vm,s)=>{if(!f)s.partition.watch(e=>{loads.push(e.type+' '+e.cell.key);});const x=-900+f*1.5,z=-700+f*.8;move(vm,'hero',[x,30,z]);
      if(f%10===5){const y=level.height(x,z),hit=(await s.operation('lineTrace',{start:[x,y+60,z],end:[x,y-60,z],ignore:[]},{self:null},vm)).hit;if(!hit?.hit&&!hit?.actor||hit.position[1]<y-.2)holes.push([f,hit]);}
      state=s.partitionState();peak=Math.max(peak,vm.objects.length);if(f%100===0)trail.push([state.loaded,vm.objects.length]);if(f===999){const end=vm.object('hero').position,path=findNavigationPath(vm.objects,[end[0],level.height(end[0],end[2]),end[2]],[end[0]-230,level.height(end[0]-230,end[2]-60),end[2]-60],{radius:.4,plane:'XZ',ignore:[]});g0.path=path.length;}}});return {holes,trail,loads,peak,state,logs:g.logs};},g0={};
  if(process.argv[2]!=='state'){const a=await run();assert.deepEqual(a.holes,[],'ground under the traveller');assert.ok(a.state.cells>200,'cells: '+a.state.cells);assert.ok(a.peak<level.objects.length*.35,'most of the level stays away: '+a.peak+' of '+level.objects.length);assert.ok(a.state.stats.unloads>40,'cells leave: '+a.state.stats.unloads);assert.ok(g0.path>1,'a path across cells');
  const b=await run();assert.deepEqual(b.loads,a.loads,'same cells in the same order');assert.deepEqual(b.trail,a.trail);
  measured.travel={cells:a.state.cells,objects:a.state.objects.total,mostLoaded:a.peak,loads:a.state.stats.loads,unloads:a.state.stats.unloads,waited:a.state.stats.blocked};}

  // State. The traveller leaves (600 m away) and comes back.
  const far=[2000,0,0],box=(id,x,components={},extra={})=>place('cube',{id,position:[x,.5,0],...extra},{BoxCollider:{},...components}),floor=(id,x)=>place('cube',{id,position:[x,-.5,0],scale:[60,1,60]},{BoxCollider:{}});
  const yard=()=>({runtime:{worldPartition:true,partitionCellSize:64,partitionRange:100},objects:[floor('floor',0),floor('floor2',600),box('mover',2),box('doomed',5),box('ball',-6,{Rigidbody:{}},{position:[-6,4,0]}),box('wanderer',8),box('counter',11,{},{blueprintAsset:'Counter'}),box('named',620),box('pinned',640,{WorldStreaming:{placement:'always'}}),
    box('light',14,{WorldStreaming:{dataLayer:'Night'}}),place('empty',{id:'layers'},{DataLayer:{layer:'Night',loaded:false}}),place('empty',{id:'hero',position:[0,2,0]},{StreamingSource:{}}),place('empty',{id:'rules',blueprintAsset:'Rules'})]});
  const graphs={Counter:g=>{const v={id:'count',name:'Count',type:'int',value:0,container:'single'};g.variables=[v];const begin=add(g,'beginPlay'),line=add(g,'print',{message:'counter begins'});link(g,begin,'then',line,'exec');},
    Rules:g=>{g.variables=[];for(const key of ['onCellLoaded','onCellUnloaded']){const e=add(g,key),line=add(g,'print');link(g,e,'then',line,'exec');link(g,e,'cell',line,'message');}const e=add(g,'beginPlay'),own=add(g,'print',{message:'named'});link(g,e,'then',own,'exec');}};
  const go=(vm,x)=>move(vm,'hero',[x,2,0]),value=vm=>vm.bindings.find(b=>b.self==='counter')?.variables.get('count');let seen={};
  const visit=async(f,vm,s)=>{
    if(f===1){seen.start=['mover','named','pinned','light'].map(id=>!!vm.object(id));vm.bindings.find(b=>b.self==='counter').variables.set('count',7);move(vm,'mover',[3,2,1]);const o=vm.object('mover');seen.moved=[...o.position];await s.operation('destroy',{target:'doomed'},{self:'doomed'},vm);move(vm,'wanderer',[605,.5,3]);await s.operation('dataLayerSet',{layer:'Night',loaded:true},{self:null},vm);}
    if(f===30)seen.layer=!!vm.object('light');
    if(f===100){seen.ball=[...vm.object('ball').position];go(vm,600);}
    if(f===130){seen.away=['mover','counter','named','wanderer','floor','light'].map(id=>!!vm.object(id));go(vm,0);}
    if(f===170){seen.back=['mover','doomed','counter','wanderer'].map(id=>!!vm.object(id));seen.mover=vm.object('mover').position;seen.count=value(vm);seen.ball2=vm.object('ball').position;}
  };
  const c=await play(yard(),{frames:180,each:visit},graphs);
  assert.deepEqual(seen.start,[true,true,true,false],'"named" is in a graph text, so it stays loaded');assert.equal(seen.layer,true,'the data layer came in');assert.deepEqual(seen.away,[false,false,true,true,false,false],'the cell left; what wandered away stayed');
  assert.deepEqual(seen.back,[true,false,true,false],'destroyed stays destroyed, the wanderer is where it went');assert.deepEqual(seen.mover,seen.moved,'moved object');assert.equal(seen.count,7,'blueprint variable');near(seen.ball[1],.5,.05,'the ball rests');near(seen.ball2[1],seen.ball[1],.05,'the ball still rests');
  assert.equal(c.logs.filter(l=>l==='counter begins').length,2,'begin play again when it returns');assert.ok(c.logs.filter(l=>/^L\d_/.test(l)).length>=4,'cell events: '+c.logs.join('|'));

  // Saves: everything above is part of a save, also what is in cells that are away, and loads into a new session.
  let slot;const storage=()=>{const data=new Map(slot?[['s',slot]]:[]);return {getItem:k=>data.get('s')??null,setItem:(k,v)=>{slot=v;data.set('s',v);},removeItem(){},keys:()=>[]};};
  await play(yard(),{frames:140,storage:storage(),each:async(f,vm,s)=>{await visit(f===130?-1:f,vm,s);if(f===135)await s.operation('saveGame',{slot:'one'},{self:'rules'},vm);}},graphs);seen={};
  await play(yard(),{frames:120,storage:storage(),each:async(f,vm,s)=>{if(f===10){await s.operation('loadGame',{slot:'one'},{self:'rules'},vm);seen.hero=vm.object('hero').position[0];seen.away=!!vm.object('counter');seen.wanderer=vm.object('wanderer')?.position;}if(f===40)go(vm,0);if(f===90){seen.count=value(vm);seen.mover=vm.object('mover').position;seen.doomed=!!vm.object('doomed');seen.light=!!vm.object('light');}}},graphs);
  assert.deepEqual([seen.hero,seen.away,seen.count,seen.doomed,seen.light],[600,false,7,false,true],'loaded save '+JSON.stringify(seen));assert.deepEqual(seen.mover,[3,2,1]);near(seen.wanderer[0],605,1e-6,'wanderer in the save');
  // Waiting for a place before a teleport, and a jump without waiting: a body never falls through missing ground.
  {const y=yard();y.objects=y.objects.map(o=>o.id==='hero'?place('character',{id:'hero',position:[0,2,0]},{CapsuleCollider:{},CharacterMovement:{autoPossess:true}}):o);const at={};await play(y,{frames:200,each:async(f,vm,s)=>{if(f===50){await s.operation('worldLoadAround',{position:[600,0,0],radius:50},{self:null},vm);at.ready=(await s.operation('worldLoadedAt',{position:[600,0,0]},{self:null},vm)).return;}if(f===52)move(vm,'hero',[600,2,0]);if(f===120)move(vm,'hero',[0,2,0]);if(f===199)at.y=vm.object('hero').position[1];}},graphs);assert.equal(at.ready,true);assert.ok(at.y>.3,'stands on the floor: '+at.y);}
  console.log(JSON.stringify({passed:true,games,...measured}));
}finally{await fs.rm(work,{recursive:true,force:true});}
