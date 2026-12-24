// Blueprint debugging: step into, over and out through functions, recursion and custom events, one chosen object among
// several sharing a blueprint, and the same for AI clients in a play test (breakpoints with steps, executed node trace).
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createProject} from './project-manifest.mjs';
import {nativeEditorSession} from './native-editor-session.mjs';
import {playTest} from './mcp-play.mjs';
import {runProject} from './run-project.mjs';
import {debugSnapshot} from '../prototype/blueprint-debug.js';

const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/blueprint-debug-'));
process.env.HB_USER_DATA_DIR=path.join(work,'UserData');process.env.HB_EDITOR_TRASH_DIR=path.join(work,'Trash');
try{
  const record=await createProject('Debug',work,'3d'),bp='Assets/Blueprints/BP_Debug.hbblueprint.json',session=nativeEditorSession(null);await session('project.open',{file:record.file});
  const write=args=>session('ai.graphWrite',{path:bp,...args});
  await write({create:true,variables:[{name:'score',type:'int',value:3}],functions:[{name:'Outer',inputs:['n:int'],locals:[{name:'mine',type:'int',value:7}]},{name:'Inner'}],nodes:[]});
  await write({view:'Inner',nodes:[{id:'inner',key:'print',inputs:{message:'inner'}}],connections:['entry -> inner','inner -> return']});
  await write({view:'Outer',nodes:[{id:'outer1',key:'print',inputs:{message:'outer1'}},{id:'callInner',key:'callFunction',inputs:{function:'Inner'}},{id:'outer2',key:'print',inputs:{message:'outer2'}}],connections:['entry -> outer1','outer1 -> callInner','callInner -> outer2','outer2 -> return']});
  await write({nodes:[{id:'begin',key:'beginPlay'},{id:'first',key:'print',inputs:{message:'first'}},{id:'callOuter',key:'callFunction',inputs:{function:'Outer',n:5}},{id:'if',key:'branch',inputs:{condition:false}},{id:'never',key:'print',inputs:{message:'never'}},{id:'last',key:'print',inputs:{message:'last'}}],
    connections:['begin -> first','first -> callOuter','callOuter -> if','if.true -> never','if.false -> last']});
  await session('ai.sceneWrite',{add:[{id:'A',kind:'cube',blueprint:bp},{id:'B',kind:'cube',blueprint:bp}]});await session('document.saveAll',{}).catch(()=>{});for(const file of [bp,record.manifest.startupScene]){const doc=await session('document.open',{path:file});if(doc.dirty)await session('document.save',{path:file,expectedRevision:doc.revision});}

  // The debugger the native player uses. plan: what to do at each stop.
  const data=JSON.parse(await fs.readFile(path.join(record.root,bp),'utf8'));data.nodes.find(n=>n.id==='first').breakpoint=true;await fs.writeFile(path.join(record.root,bp),JSON.stringify(data));
  const walk=async(modes,target)=>{const stops=[];await runProject(record.file,{frames:1,captureState:false,debugBreakpoint:(vm,node,scope)=>{const shot=debugSnapshot(vm,node,scope);if(target&&!vm.debugTarget){vm.debugTarget=target;vm.continue();return;}stops.push({at:shot.actor+'.'+node.id,shot});queueMicrotask(()=>vm.continue(modes[stops.length-1]||false));}});return stops;};
  const over=await walk(['over','over','over'],'B');assert.deepEqual(over.map(s=>s.at),['B.first','B.callOuter','B.if','B.last'],'over skips the function body');
  const into=await walk(['into','into','over','over','over'],'B');assert.deepEqual(into.map(s=>s.at),['B.first','B.callOuter','B.outer1','B.callInner','B.outer2','B.return'],'into enters, over stays in the function');
  const inner=await walk(['into','into','into','into','out','out'],'B');assert.deepEqual(inner.map(s=>s.at),['B.first','B.callOuter','B.outer1','B.callInner','B.inner','B.outer2','B.if'],'out returns to the caller, twice');
  const shot=inner[4].shot;assert.deepEqual(shot.stack,['Outer','Inner']);assert.deepEqual(shot.pins,[{title:'Message',value:'inner'}]);assert.deepEqual(shot.instances.map(i=>i.id),['A','B']);assert.equal(shot.variables.at(-1).value,'3');
  assert.ok(into[2].shot.variables.some(v=>v.title==='로컬 · mine'&&v.value==='7'));assert.deepEqual((await walk([])).map(s=>s.at),['A.first','B.first'],'without a target every object stops');

  // AI play test: breakpoints from the call, not from the file; results are bounded and the game runs the same.
  const source=await session('ai.playSource'),run=await playTest(source,{seconds:.1,breakpoints:[{blueprint:bp,node:'callOuter',object:'B',step:'over',count:2},{blueprint:bp,view:'Inner',node:'inner',object:'A'}]});
  assert.equal(run.ok,true,JSON.stringify(run.error));assert.equal(run.breaks.length,2);const hit=run.breaks.find(b=>b.object==='B'||b.node==='callOuter');assert.deepEqual(hit.in,{n:5});assert.equal(hit.variables.score,'3');assert.deepEqual(hit.steps.map(s=>s.node),['if','last']);
  const nested=run.breaks.find(b=>b.node==='inner');assert.equal(nested.view,'Inner');assert.deepEqual(nested.calls,['Outer','Inner']);assert.equal(run.logs.filter(l=>l.message==='last').length,2);
  const traced=await playTest(source,{seconds:.1,trace:{blueprint:'BP_Debug',object:'A'}});assert.equal(traced.ok,true,JSON.stringify(traced.error));
  assert.deepEqual(traced.trace.map(r=>r.node),['begin','first','callOuter','entry','outer1','callInner','entry','inner','return','outer2','return','if','last']);assert.ok(traced.trace.every(r=>r.object==='A'||r.object===traced.trace[0].object));
  const branch=traced.trace.find(r=>r.node==='if');assert.equal(branch.next,'false');assert.deepEqual(branch.in,{condition:false});assert.deepEqual(traced.logs.map(l=>l.message),run.logs.map(l=>l.message));
  const short=await playTest(source,{seconds:.1,trace:{limit:3}});assert.equal(short.trace.length,3);assert.ok(short.moreTrace>10);
  const missing=await playTest(source,{seconds:.1,breakpoints:[{blueprint:bp,node:'nope'}]});assert.equal(missing.ok,false);assert.match(missing.error.message,/nope/);await assert.rejects(playTest(source,{breakpoints:[{node:'x'}]}),/blueprint 경로/);
  console.log('PASS blueprint debugger: step into/over/out, chosen object, locals, AI breakpoints and trace');
}finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});}
