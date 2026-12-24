// Graph bookmarks: add, move by the same name, list, remove, undo and save through the editor session; from MCP at a node; a child blueprint keeps only its own.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createProject} from './project-manifest.mjs';
import {nativeEditorSession} from './native-editor-session.mjs';
import {resolveCachedBlueprint,serializeBlueprint} from '../prototype/blueprint-inheritance.js';
import {createAsset} from '../prototype/asset-documents.js';
import {validBlueprint} from '../prototype/blueprint-model.js';

const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/blueprint-bookmarks-'));
process.env.HB_USER_DATA_DIR=path.join(work,'UserData');process.env.HB_EDITOR_TRASH_DIR=path.join(work,'Trash');
try{
  const record=await createProject('Marks',work,'3d'),bp='Assets/Blueprints/BP_Marks.hbblueprint.json',session=nativeEditorSession(null);await session('project.open',{file:record.file});
  await session('ai.graphWrite',{path:bp,create:true,functions:[{name:'Jump'}],nodes:[{id:'go',key:'print'}],connections:['tick -> go'],bookmarks:[{name:'Start',node:'go'}]});
  let doc=await session('document.open',{path:bp});const jump=JSON.parse(doc.text).functions[0].id,go=JSON.parse(doc.text).nodes.find(n=>n.id==='go').position,list=async()=>(await session('graph.read',{path:bp})).bookmarks,edit=async params=>{doc=await session('graph.bookmark',{path:bp,expectedRevision:doc.revision,...params});};
  assert.deepEqual((await list()).map(b=>[b.name,b.graph,b.x,b.y]),[['Start','이벤트 그래프',go.x,go.y]]);
  await edit({view:jump,name:'Take off',x:120,y:-40,zoom:.8});await edit({view:'event',name:'Start',x:5,y:6});assert.deepEqual((await list()).map(b=>[b.name,b.view,b.x,b.zoom]),[['Start','event',5,1],['Take off',jump,120,.8]]);
  assert.deepEqual((await session('ai.graphRead',{path:bp})).bookmarks.map(b=>b.graph),['이벤트 그래프','Jump']);
  await assert.rejects(edit({view:'event',name:' ',x:0,y:0}),/책갈피 이름/);await assert.rejects(edit({view:'nope',name:'A',x:0,y:0}),/그래프가 없어요/);await assert.rejects(edit({view:'event',name:'A'}),/위치/);
  doc=await session('document.save',{path:bp,expectedRevision:doc.revision});const saved=JSON.parse(await fs.readFile(path.join(record.root,bp),'utf8'));assert.equal(saved.bookmarks.length,2);
  await edit({id:(await list())[0].id,remove:true});assert.equal((await list()).length,1);doc=await session('editor.historyJump',{path:bp,steps:-1,expectedRevision:doc.revision});assert.equal((await list()).length,2);
  const child=createAsset('blueprint','Child',bp);child.bookmarks=[{id:'own',name:'Mine',view:'event',x:0,y:0,zoom:1}];const composed=resolveCachedBlueprint('child',file=>file==='child'?child:saved);
  assert.deepEqual(composed.bookmarks.map(b=>b.name),['Mine']);assert.deepEqual(serializeBlueprint(composed).bookmarks.map(b=>b.name),['Mine']);assert.equal(validBlueprint({...saved,bookmarks:[{id:'a',name:'',view:'event',x:0,y:0,zoom:1}]}),false);
  console.log('PASS graph bookmarks: add, move, list, remove, undo, save, MCP, inheritance');
}finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});}
