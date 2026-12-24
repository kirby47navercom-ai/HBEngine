// Feature registry: a module added to the two registries becomes a component, palette nodes, a runtime service, a per-frame
// step (game time and real time) and an event, with no other engine edit. Real features must describe themselves for AI.
import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';
import {action,enabled,event,field,pin,pure} from '../prototype/features/define.js';
import {features} from '../prototype/features/index.js';

for(const f of features){assert.ok(f.id&&f.title&&f.ai,'feature text: '+f.id);for(const [type,c] of Object.entries(f.components||{}))assert.ok(c.label&&c.ai&&c.properties?.enabled,'component text: '+type);for(const n of f.nodes||[])assert.ok(n.title&&n.ko&&n.ai,'node text: '+n.key);}
const seen=[];let disposed=0;
features.push({id:'checkfeature',title:'Check',ai:'Check only.',components:{CheckSpin:{label:'Check Spin · 검사',group:'게임플레이',icon:'cube',ai:'Check.',properties:{enabled:enabled(),speed:field('속도','number',3)}}},nodes:[
  pure('checkDouble','Check Double','검사 두 배','검사',[pin('value','Value','float')],[pin('return','Result','float')],'Doubles.'),
  action('checkMark','Check Mark','검사 표시','검사',[pin('value','Value','float')],[],'Records and fires the event.'),
  event('onCheckMark','On Check Mark','검사 이벤트','검사',[pin('value','Value','float')],'Fired by Check Mark.')]});
// Runtime modules load the component definitions, so the check feature is registered above first.
const {runtimes}=await import('../prototype/features/runtime.js');
runtimes.push({id:'checkfeature',create:()=>({steps:0,services:{checkDouble:a=>({return:a.value*2}),async checkMark(a,{binding,vm}){seen.push(a.value);await vm.emit(binding,'onCheckMark',{value:a.value});}},step(vm,delta,rawDelta){this.steps++;seen.steps=this.steps;assert.ok(rawDelta>0&&delta>=0);},dispose(){disposed++;}})});
const {connect,makeNode,catalog}=await import('../prototype/blueprint-model.js'),{componentDefaults,componentDefinitions}=await import('../prototype/scene-components.js');
const {createProject}=await import('./project-manifest.mjs'),{runProject}=await import('./run-project.mjs');
assert.equal(componentDefinitions.CheckSpin.feature,'checkfeature');assert.equal(componentDefaults('CheckSpin').speed,3);assert.equal(catalog.find(n=>n.key==='checkMark').feature,'checkfeature');
const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/features-'));process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
try{
  const record=await createProject('Features',work,'3d'),dir=path.dirname(record.file),file=path.join(dir,record.manifest.startupBlueprint),graph=JSON.parse(await fs.readFile(file,'utf8'));
  const add=(key,values={})=>{const n=makeNode(key);n.inputValues={...n.inputValues,...values};graph.nodes.push(n);return n;},wire=(a,ap,b,bp)=>{const r=connect(graph,{node:a.id,pin:ap},{node:b.id,pin:bp});assert.ok(r.ok,r.reason);};
  const twice=add('checkDouble',{value:21}),mark=add('checkMark'),on=add('onCheckMark'),text=add('toString'),print=add('print');
  wire(graph.nodes.find(n=>n.key==='beginPlay'),'then',mark,'exec');wire(twice,'return',mark,'value');wire(on,'then',print,'exec');wire(on,'value',text,'value');wire(text,'return',print,'message');
  await fs.writeFile(file,JSON.stringify(graph));const sceneFile=path.join(dir,record.manifest.startupScene),scene=JSON.parse(await fs.readFile(sceneFile,'utf8'));scene.objects[0].blueprintAsset=record.manifest.startupBlueprint;await fs.writeFile(sceneFile,JSON.stringify(scene));
  const logs=[];await runProject(record.file,{frames:3,onLog:l=>logs.push(String(l?.text??l))});
  assert.deepEqual([...seen],[42]);assert.ok(logs.includes('42'),'event reached the graph: '+logs);assert.ok(seen.steps>=3,'stepped each frame');assert.equal(disposed,1);
  console.log(JSON.stringify({passed:true,features:features.length-1}));
}finally{await fs.rm(work,{recursive:true,force:true});}
