// Function local variables: written and read through the MCP server, played with recursion and repeated calls, edited like
// class variables (rename, type, default, delete), copied to another function, collapsed, and refused where they do not belong.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createProject} from './project-manifest.mjs';
import {nativeEditorSession} from './native-editor-session.mjs';
import {playTest} from './mcp-play.mjs';
import {validBlueprint,graphContext} from '../prototype/blueprint-model.js';

const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/blueprint-locals-'));
process.env.HB_USER_DATA_DIR=path.join(work,'UserData');process.env.HB_EDITOR_TRASH_DIR=path.join(work,'Trash');
try{
  const record=await createProject('Locals',work,'3d'),scene=record.manifest.startupScene,bp='Assets/Blueprints/BP_Locals.hbblueprint.json';
  const session=nativeEditorSession(null);await session('project.open',{file:record.file});
  const write=args=>session('ai.graphWrite',{path:bp,...args}),read=view=>session('ai.graphRead',{path:bp,view}),data=async()=>JSON.parse((await session('document.open',{path:bp})).text);
  const functionId=async name=>(await data()).functions.find(d=>d.name===name).id;

  // Sum(n) = n + Sum(n-1). `mine` is set before the recursive call and read after it, `calls` starts at its default each time.
  await write({create:true,variables:[{name:'total',type:'int',value:0}],functions:[{name:'Sum',inputs:['n:int'],outputs:['sum:int'],locals:[{name:'mine',type:'int'},{name:'calls',type:'int',value:10},{name:'items',type:'int',array:true}]},{name:'Other'}],nodes:[]});
  await write({view:'Sum',nodes:[
    {id:'keep',key:'setVariable',inputs:{variable:'mine'}},{id:'up',key:'getVariable',inputs:{variable:'calls'}},{id:'plus',key:'intAdd',inputs:{b:1}},{id:'count',key:'setVariable',inputs:{variable:'calls'}},
    {id:'items',key:'getVariable',inputs:{variable:'items'}},{id:'push',key:'arrayAdd',valueType:'int'},{id:'length',key:'arrayLength',valueType:'int'},{id:'more',key:'intGreater',inputs:{b:0}},{id:'if',key:'branch'},
    {id:'less',key:'intSubtract',inputs:{b:1}},{id:'again',key:'callFunction',inputs:{function:'Sum'}},{id:'mine',key:'getVariable',inputs:{variable:'mine'}},{id:'add',key:'intAdd'},{id:'calls',key:'getVariable',inputs:{variable:'calls'}},
    {id:'textCalls',key:'intToString'},{id:'textItems',key:'intToString'},{id:'join',key:'concat'},{id:'say',key:'print'},{id:'result',key:'setVariable',inputs:{variable:'mine'}},{id:'final',key:'getVariable',inputs:{variable:'mine'}}],
    connections:['entry -> keep','entry.n -> keep.value','keep -> count','up.value -> plus.a','plus.return -> count.value','count -> push','items.value -> push.array','entry.n -> push.item','push -> if','entry.n -> more.a','more.return -> if.condition',
      'if.true -> again','entry.n -> less.a','less.return -> again.n','again.then -> result','mine.value -> add.a','again.sum -> add.b','add.return -> result.value','result -> say','calls.value -> textCalls.value','items.value -> length.array','length.return -> textItems.value','textCalls.return -> join.a','textItems.return -> join.b','join.return -> say.message','say -> return','if.false -> return','final.value -> return.sum']}).catch(error=>{throw Error('graph: '+error.message);});
  await write({nodes:[{id:'begin',key:'beginPlay'},{id:'call',key:'callFunction',inputs:{function:'Sum',n:4}},{id:'store',key:'setVariable',inputs:{variable:'total'}}],connections:['begin -> call','call -> store','call.sum -> store.value']});
  const seen=await read('Sum');assert.deepEqual(seen.locals,['mine:int=0','calls:int=10','items:int[]=[]']);assert.equal((await read()).locals,undefined);assert.equal(seen.nodes.find(n=>n.id==='keep').variable,'mine');
  await session('ai.sceneWrite',{add:[{id:'Hero',kind:'cube',blueprint:bp}]});
  const play=async()=>playTest(await session('ai.playSource'),{seconds:.1,watch:['Hero']}),run=await play();
  assert.equal(run.ok,true,JSON.stringify(run.error));assert.equal(run.objects[0].variables.total,10,'recursive calls keep their own local');assert.deepEqual(run.logs.map(l=>l.message),['111','111','111','111'],'every call starts from the defaults');

  // Editor edits: rename, default, type (breaks only what no longer fits), delete, all undoable.
  let doc=await session('document.open',{path:bp});const sum=await functionId('Sum'),local=async name=>(await data()).functions.find(d=>d.id===sum).localVariables.find(v=>v.name===name);
  const edit=async params=>{doc=await session('blueprint.variableEdit',{path:bp,...params,expectedRevision:doc.revision});return doc;};
  const made=await edit({action:'add',view:sum,local:true,name:'extra',type:'vec3'});assert.equal(made.local,true);assert.deepEqual((await local('extra')).value,[0,0,0]);
  await edit({action:'rename',id:made.variable.id,name:'offset'});assert.ok(await local('offset'));await edit({action:'value',id:made.variable.id,value:[1,2,3]});assert.deepEqual((await local('offset')).value,[1,2,3]);
  await assert.rejects(edit({action:'add',view:sum,local:true,name:'mine',type:'int'}),/같은 이름/);await assert.rejects(edit({action:'add',view:'event',local:true,name:'x',type:'int'}),/함수 그래프/);
  const members=await session('blueprint.members');assert.deepEqual(members.locals.map(g=>[g.name,g.variables.length]),[['Sum',4]]);
  const palette=(await session('graph.read',{path:bp,view:sum})).palette.map(p=>p.title);assert.ok(palette.includes('Get offset')&&palette.includes('Set offset'));assert.ok(!(await session('graph.read',{path:bp})).palette.some(p=>p.title==='Get offset'));
  const typed=await edit({action:'type',id:(await local('mine')).id,type:'string'});assert.ok(typed.removedConnections>0);assert.ok(validBlueprint(await data()));
  doc=await session('editor.historyJump',{path:bp,steps:-1,expectedRevision:doc.revision});assert.equal((await local('mine')).type,'int');

  // Copy to another function brings the local along; in the event graph it needs an equal class variable.
  const other=await functionId('Other'),clip=await session('graph.copy',{path:bp,view:sum,ids:['keep','count']});assert.deepEqual(clip.localVariables.map(v=>v.name),['mine','calls']);
  doc=await session('graph.edit',{path:bp,view:other,action:'paste',clipboard:clip,x:200,y:200,expectedRevision:doc.revision});
  const copied=(await data()).functions.find(d=>d.id===other);assert.deepEqual(copied.localVariables.map(v=>v.name),['mine','calls']);assert.notEqual(copied.localVariables[0].id,(await local('mine')).id);
  await assert.rejects(session('graph.edit',{path:bp,view:'event',action:'paste',clipboard:clip,x:0,y:900,expectedRevision:doc.revision}),/로컬 변수 "mine"/);
  // A collapsed graph inside the function still reads the local; a macro may not take it.
  await assert.rejects(session('graph.edit',{path:bp,view:sum,action:'collapse',key:'macro',ids:['say','calls','textCalls'],value:'M',expectedRevision:doc.revision}),/로컬 변수 "calls"/);
  const {collapseNodes}=await import('../prototype/blueprint-model.js'),folded=await data(),view=graphContext(folded,sum),group=collapseNodes(folded,view,['keep'],'graph','Fold',sum);assert.ok(group.ok,group.reason);assert.ok(validBlueprint(folded));
  await session('document.replace',{path:bp,text:JSON.stringify(folded),expectedRevision:doc.revision});const again=await play();assert.equal(again.ok,true,JSON.stringify(again.error));assert.equal(again.objects[0].variables.total,10,'collapsed graph uses the function locals');

  const {expandBlueprintNode}=await import('../prototype/blueprint-folding.js');assert.match(expandBlueprintNode(await data(),'event','call').reason,/로컬 변수/);
  // MCP: change, rename and delete by name.
  const gone=await write({view:'Sum',locals:[{name:'offset',remove:true},{name:'calls',value:20},{name:'items',rename:'list'}]});assert.equal(gone.view,sum);assert.deepEqual((await read('Sum')).locals,['mine:int=0','calls:int=20','list:int[]=[]']);
  await assert.rejects(write({locals:[{name:'x',type:'int'}]}),/view에 함수/);const removed=await write({view:'Sum',locals:[{name:'list',remove:true}]});assert.match(removed.warnings.join(),/노드 1개|지웠어요/);

  // Wrong data is refused: locals on a macro, repeated ids, a node in another graph.
  const base=await data(),bad=change=>{const next=structuredClone(base);change(next);return validBlueprint(next);};assert.ok(bad(()=>{}));
  assert.equal(bad(d=>{d.functions[0].localVariables.push(structuredClone(d.functions[0].localVariables[0]));}),false);assert.equal(bad(d=>{d.macros[0].localVariables=[];}),false);
  assert.equal(bad(d=>{d.nodes.push({id:'stray',key:'getVariable',variableId:d.functions[0].localVariables[0].id,position:{x:0,y:0},splitPins:[]});}),false);
  console.log('PASS function local variables: per-call values, recursion, editing, copy, collapse, MCP, validation');
}finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});}
