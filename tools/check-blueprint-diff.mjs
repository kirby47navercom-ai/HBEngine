// Blueprint diff through the editor session: against the saved file and the last Git commit, every graph and member, bounded rows.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createProject} from './project-manifest.mjs';
import {nativeEditorSession} from './native-editor-session.mjs';

const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/blueprint-diff-'));
process.env.HB_USER_DATA_DIR=path.join(work,'UserData');process.env.HB_EDITOR_TRASH_DIR=path.join(work,'Trash');
try{
  const record=await createProject('Diff',work,'3d'),bp='Assets/Blueprints/BP_Diff.hbblueprint.json',session=nativeEditorSession(null);await session('project.open',{file:record.file});
  const write=args=>session('ai.graphWrite',{path:bp,...args}),compare=against=>session('ai.graphRead',{path:bp,compare:against}),find=(d,kind,change)=>d.rows.filter(r=>r.kind===kind&&r.change===change);
  await write({create:true,variables:[{name:'speed',type:'float',value:1}],functions:[{name:'Jump',locals:[{name:'power',type:'float'}]}],nodes:[{id:'go',key:'print',inputs:{message:'a'}},{id:'old',key:'print'}],connections:['tick -> go','go -> old']});
  const save=async()=>{const doc=await session('document.open',{path:bp});return session('document.save',{path:bp,expectedRevision:doc.revision});};await save();
  assert.equal((await compare('saved')).same,true);await assert.rejects(compare('commit'),/아직 커밋/);await assert.rejects(compare('other'),/saved 또는 commit/);
  const git=(...args)=>execFileSync('git',['-C',record.root,'-c','user.name=check','-c','user.email=check@example.invalid',...args],{windowsHide:true,stdio:'pipe'});git('init','-q');await assert.rejects(compare('commit'),/아직 커밋/);git('add','-A');git('commit','-qm','base');

  await write({variables:[{name:'speed',value:2},{name:'lives',type:'int'}],nodes:[{id:'go',key:'print',inputs:{message:'b'}},{id:'extra',key:'delay'}],remove:['old'],connections:['go -> extra'],functions:[{name:'Land'}]});
  await write({view:'Jump',locals:[{name:'power',value:5}],nodes:[{id:'hop',key:'print'}],connections:['entry -> hop']});
  const diff=await compare('saved');assert.equal(diff.same,false);
  assert.deepEqual(find(diff,'node','added').map(r=>[r.graph,r.id,r.focus]),[['이벤트 그래프','extra','extra'],['Jump','hop','hop'],['Land','entry','entry'],['Land','return','return']]);assert.deepEqual(find(diff,'node','removed').map(r=>[r.id,r.focus]),[['old',undefined]]);
  const changed=find(diff,'node','changed');assert.deepEqual(changed.map(r=>[r.id,r.keys,r.title]),[['go',['inputValues'],'Print String']]);
  assert.ok(find(diff,'connection','added').some(r=>r.title==='Print String.then -> Delay.exec'&&r.focus==='extra'));assert.ok(find(diff,'connection','removed').some(r=>r.to.node==='old'&&r.focus==='go'));
  assert.deepEqual(find(diff,'variable','changed').map(r=>[r.title,r.keys]),[['speed',['value']]]);assert.deepEqual(find(diff,'variable','added').map(r=>r.title),['lives']);assert.deepEqual(find(diff,'localVariable','changed').map(r=>[r.graph,r.title]),[['Jump','power']]);assert.deepEqual(find(diff,'graph','added').map(r=>r.title),['Land']);
  assert.equal(diff.counts.nodes.added,4);const view=diff.rows.find(r=>r.id==='hop').view;assert.ok((await session('graph.read',{path:bp,view})).nodes.some(n=>n.id==='hop'));

  // Saved now equals the file, while the commit still shows every change; moving a node is reported as a move only.
  await save();assert.equal((await compare('saved')).same,true);const committed=await compare('commit');assert.deepEqual(committed.rows,diff.rows);
  let doc=await session('document.open',{path:bp});await session('graph.edit',{path:bp,view:'event',action:'move',id:'go',x:900,y:20,expectedRevision:doc.revision});const moved=await compare('saved');assert.deepEqual(moved.rows.map(r=>[r.kind,r.change,r.id]),[['node','moved','go']]);
  // More nodes than one page of the merge view: links between far apart nodes are still reported.
  await save();const ids=Array.from({length:150},(_,i)=>'n'+i);await write({nodes:ids.map(id=>({id,key:'print'})),connections:['n0 -> n149']});const wide=await compare('saved');assert.equal(wide.counts.nodes.added,150);assert.equal(wide.counts.connections.added,1);
  console.log('PASS blueprint diff: saved file and commit, nodes, connections, members, locals, moves, large graphs');
}finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});}
