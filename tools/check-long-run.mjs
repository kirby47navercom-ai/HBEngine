// A long session keeps its memory and handles: two levels full of physics, crowds, particles, sprites, lights and sounds
// load each other again and again while a spawner makes and destroys objects, in the hidden player.
//   node tools/check-long-run.mjs [--seconds 90] [--keep file.json]
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {performanceDefaults} from '../prototype/performance-budgets.js';
const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/long-run-'));process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
const value=name=>{const i=process.argv.indexOf(name);return i<0?undefined:process.argv[i+1];},seconds=Number(value('--seconds')||90);
if(!(seconds>=60))throw Error("--seconds must be 60 or more: caches fill during the first 30 seconds and would look like a leak");
const {createProject}=await import('./project-manifest.mjs'),{nativeEditorSession}=await import('./native-editor-session.mjs'),{measure}=await import('./performance-test.mjs');
const median=list=>{const s=[...list].sort((a,b)=>a-b);return s[s.length>>1];},round=v=>Math.round(v*100)/100;
try{
  const record=await createProject('LongRun',work,'3d'),first=record.manifest.startupScene,second='Assets/Scenes/Second.hbscene.json',call=nativeEditorSession(null);await call('project.open',{file:record.file});
  const bp=(name,spec)=>call('ai.graphWrite',{path:'Assets/Blueprints/'+name+'.hbblueprint.json',create:true,...spec}).then(()=>'Assets/Blueprints/'+name+'.hbblueprint.json');
  const shot=await bp('BP_Shot',{nodes:[{id:'wait',key:'delay',inputs:{duration:.2}},{id:'gone',key:'sceneDestroy',inputs:{target:'self'}}],connections:['beginPlay -> wait','wait -> gone']});
  const objects=()=>[{id:'Base',kind:'cube',position:[0,-.5,0],scale:[60,1,60],components:{BoxCollider:{}}},
    {id:'People',kind:'empty',components:{Crowd:{preset:'plaza',count:200,size:[30,4,30]}}},{id:'Smoke',kind:'particles',position:[4,1,0]},{id:'Lamp',kind:'pointLight',position:[0,4,0]},
    ...Array.from({length:4},(_,i)=>({id:'Jelly'+i,kind:'cube',position:[i*2-3,3,-3],components:{SoftBody:{kind:'jelly'}}})),
    ...Array.from({length:6},(_,i)=>({id:'Crate'+i,kind:'cube',position:[i*1.5-4,3,3],components:{BoxCollider:{},Rigidbody:{mass:20},Destructible:{pieces:8,strength:10}}})),
    ...Array.from({length:20},(_,i)=>({id:'Sprite'+i,kind:'sprite',position:[i*.5-5,2,-8]}))];
  const text=await fs.readFile(path.join(record.root,first),'utf8');await fs.writeFile(path.join(record.root,second),text);
  for(const [scene,next] of [[first,second],[second,first]]){
    const logic=await bp(scene===first?'BP_First':'BP_Second',{nodes:[{id:'wait',key:'delay',inputs:{duration:.5}},{id:'go',key:'openScene',inputs:{scene:next}},{id:'make',key:'sceneSpawn',inputs:{blueprintOrPrefab:shot,transform:{position:[0,5,0],rotation:[0,0,0],scale:[1,1,1]}}}],connections:['beginPlay -> wait','wait -> go','tick -> make']});
    await call('ai.sceneWrite',{path:scene,add:[...objects(),{id:'Logic',kind:'empty',blueprint:logic}]});
  }
  await call('document.saveAll');
  const data=await measure({file:record.file},{...performanceDefaults,targetFps:60,resolution:[640,360],seconds,warmup:0,collect:true,timeoutSeconds:600});
  if(value('--keep'))await fs.writeFile(value('--keep'),JSON.stringify(data));
  const loads=data.loads.length;assert.ok(loads>=seconds,'levels were loaded: '+loads);
  // The first half fills caches; after it the level a sample falls into varies, so medians are compared.
  const report={loads},growth=(name,rows,limit)=>{const half=rows.slice(rows.length>>1),n=half.length>>2,early=median(half.slice(0,n)),late=median(half.slice(-n)),perLoad=(late-early)/(loads*.375);report[name]={start:round(rows[0]),middle:round(early),end:round(late),perLoad:round(perLoad)};return perLoad>limit?name+' grows '+round(perLoad)+' with every level: '+early+' → '+late:null;};
  const problems=[growth('scriptHeapMB',data.memory.map(m=>m.heapMB),.1),growth('scriptMB',data.memory.map(m=>m.scriptMB),.6),growth('playerMB',data.host.map(m=>m.memoryMB),.4),growth('videoMB',data.memory.map(m=>m.videoMB),.4),growth('handles',data.host.map(m=>m.handles),.3)].filter(Boolean);
  console.log(JSON.stringify({passed:!problems.length,...report}));assert.deepEqual(problems,[]);
}finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});}
