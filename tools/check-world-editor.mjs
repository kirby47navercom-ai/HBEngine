// World partition in the editor and for AI clients: the map of a large level, loading a part of it in the viewport data,
// and the loaded cells in a play test. node tools/check-world-editor.mjs
import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';
import {createProject} from './project-manifest.mjs';import {largeLevel} from './large-level.mjs';import {nativeEditorSession} from './native-editor-session.mjs';import {playTest} from './mcp-play.mjs';import {place} from './native-shot.mjs';
import {worldEditor} from './world-editor.mjs';import {divideLevel} from './world-cells.mjs';
await fs.mkdir('native/build',{recursive:true});const work=await fs.mkdtemp(path.resolve('native/build/world-editor-'));process.env.HB_USER_DATA_DIR=path.join(work,'User');
try{
  const record=await createProject('Large',path.join(work,'Large'),'3d'),root=path.dirname(record.file),level=largeLevel({size:1600,props:4500,plants:4000,crates:10}),file=path.join(root,record.manifest.startupScene),scene=JSON.parse(await fs.readFile(file,'utf8'));
  for(const [name,data] of Object.entries(level.files))await fs.writeFile(path.join(root,name),JSON.stringify(data));
  scene.objects=[...level.objects,place('camera',{id:'cam',position:[600,20,600]})];scene.runtime={...scene.runtime,...level.runtime};await fs.writeFile(file,JSON.stringify(scene));
  const session=nativeEditorSession(null);await session('project.open',{file:record.file});const at=record.manifest.startupScene;await session('document.open',{path:at});
  const opened=await session('world.map',{path:at});assert.equal(opened.enabled,true);assert.deepEqual(opened.region,[344,344,856,856]);assert(opened.inViewport<1200&&opened.inViewport>50,'only the surroundings of the start: '+opened.inViewport);assert(opened.cells.length===opened.cellCount&&opened.loadedCells<opened.cellCount/2);assert(opened.alwaysLoaded.objects>=1);
  const far=await session('world.map',{path:at,standIns:true,cells:false});assert.equal(far.standIns.state,'ready',JSON.stringify(far.standIns));assert(far.standIns.cells>100&&far.standIns.blocks>=9);
  const near=await session('world.map',{path:at,region:[-100,-100,100,100],cells:false});assert(near.inViewport<600&&!near.cells);
  const all=await session('world.map',{path:at,region:'all'});assert.equal(all.inViewport,all.objects);assert.equal(all.loadedCells,all.cellCount);
  const one=await session('world.map',{path:at,object:'block7'});assert(one.inViewport<all.objects/2);
  await assert.rejects(session('world.map',{path:at,region:[1,2]}),/region/);
  // The viewport document keeps new objects and leaves the level itself alone.
  const doc={path:'x',kind:'scene',data:{...scene}},editor=worldEditor({project:()=>record.project,documents:()=>new Map(),text:async p=>fs.readFile(path.join(root,p),'utf8'),source:d=>d.data});
  const part=await editor.view(doc);assert(part.objects.length<1200&&doc.data.objects.length===scene.objects.length);assert.equal(await editor.view(doc),part,'same data, same view: nothing is rebuilt');
  doc.data={...doc.data,objects:[...doc.data.objects,place('cube',{id:'new',position:[-700,0,-700]})]};assert((await editor.view(doc)).objects.some(o=>o.id==='new'));
  const play=await playTest(await session('ai.playSource'),{seconds:.5,timeoutSeconds:100});assert.equal(play.ok,true,JSON.stringify(play.error));assert(play.world.enabled&&play.world.loaded>0&&play.world.loaded<play.world.cells/2);
  assert.equal(await divideLevel({...scene,runtime:{}},{}),null);
  console.log(JSON.stringify({passed:true,objects:all.objects,cells:all.cellCount,openedWith:opened.inViewport,playing:play.world.loaded}));
}finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
process.exit(0);
