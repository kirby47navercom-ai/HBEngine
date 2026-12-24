// Performance budgets: the verdict stands on repeated runs, not on one noisy one, and names what is to blame. The second
// half plays a level with one expensive blueprint in the hidden player (--judge-only leaves it out).
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {performanceDefaults,performanceError} from '../prototype/performance-budgets.js';
import {blueprintKey,FrameCost} from '../prototype/frame-cost.js';
const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/performance-'));process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
const {judge,performanceTable,performanceText}=await import('./performance-test.mjs');

let seed=7;const random=()=>(seed=(seed*16807)%2147483647)/2147483647;
const names={feature:v=>v,object:id=>id==='g1'?'Guard':id,node:(asset,id)=>id==='n1'?'For Loop':id},spec={...performanceDefaults,budgets:{gpuMs:12}};
// 300 frames of a game: 9 ms game thread, 6 ms GPU. noisy: part of the frames another program disturbs in this run.
const run=({cpu=9,gpu=6,noisy=0,spike=0,script=0}={})=>({warmup:0,startMs:2000,adapter:4318,loads:[],memory:[{scriptMB:200,videoMB:300}],host:[{memoryMB:200,handles:500}],
  census:[{meshes:[{asset:'Assets/Rock.glb',objects:4,triangles:900000,most:300000,name:'Rock'}],lights:[{object:'sun',name:'Sun',type:'DirectionalLight',shadowSize:2048,views:1}],post:['bloom']}],
  frames:Array.from({length:300},(_,frame)=>{const disturbed=random()<noisy?4+random()*20:0,extra=spike&&frame===150?spike:0,own=cpu+script+extra;return {frame,at:frame/60,scene:'S',ms:Math.max(own,gpu)+.5+disturbed,cpu:own,draw:1,gpu,calls:40,scale:1,stages:{opaque:gpu-2,shadowMaps:2},costs:{physics:cpu-4+extra,render:4,...(script?{[blueprintKey('Assets/BP_Guard.hbblueprint.json','g1','n1')]:script}:{})}};})});
{
  const single=judge([run({noisy:.3})],spec,names);assert.equal(single.ok,false,'one disturbed run is over');
  const repeated=judge([run({noisy:.3}),run({noisy:.3}),run({noisy:.3})],spec,names);assert.equal(repeated.ok,true,'the level itself is fast enough: '+repeated.message);assert.equal(repeated.metrics[0].runs.length,3,'the spread of the runs is in the answer');
  let wrong=0;for(let i=0;i<40;i++)if(!judge([run({noisy:.25}),run({noisy:.25}),run({noisy:.25})],spec,names).ok)wrong++;assert.equal(wrong,0,'never fails because of noise');
  for(let i=0;i<20;i++)assert.equal(judge([run({script:9,noisy:.1}),run({script:9}),run({script:9})],spec,names).ok,false,'a slow level never passes');
}
{
  const slow=judge([run({script:12})],spec,names);assert.equal(slow.limitedBy,'cpu');const [first]=slow.blame;assert.deepEqual([first.kind,first.name,first.objects[0].name,first.nodes[0].title],['blueprint','Assets/BP_Guard.hbblueprint.json','Guard','For Loop']);assert.match(slow.message,/60fps를 지키지 못해요.*BP_Guard.*For Loop/);
  const gpu=judge([run({gpu:20})],spec,names);assert.equal(gpu.limitedBy,'gpu');assert.equal(gpu.blame[0].key,'opaque');assert.equal(gpu.blame[0].by[0].asset,'Assets/Rock.glb');assert.deepEqual(gpu.metrics.filter(m=>m.ok===false).map(m=>m.key),['frameMs','gpuMs']);
  const spike=judge([run({spike:40})],spec,names);assert.equal(spike.ok,true,'one slow frame is not the 95th percentile');assert.deepEqual([spike.worstFrames.length,spike.worstFrames[0].frame,spike.worstFrames[0].cause.key],[1,150,'physics']);
  assert.ok(performanceTable(slow).some(r=>r.ok===false));assert.ok(performanceText(slow).some(l=>l.includes('Guard')));
}
{// Exclusive times: a section never contains what it called.
  let now=0;const cost=new FrameCost(()=>now);cost.begin();now=1;const outer=cost.enter('a');now=3;const inner=cost.enter('b');now=7;cost.leave(inner);now=8;cost.leave(outer);now=9;assert.deepEqual(Object.fromEntries(cost.end()),{engine:2,a:3,b:4});}
for(const bad of [{targetFps:5},{quality:'ultra'},{budgets:{gpu:3}},{budgets:{gpuMs:0}},{runs:0},{camera:[{at:0,position:[0,0,0]}]},{fps:60}])assert.ok(performanceError(bad),JSON.stringify(bad));assert.equal(performanceError(performanceDefaults),'');

const report={};
try{
  if(!process.argv.includes('--judge-only')){
    const {createProject}=await import('./project-manifest.mjs'),{nativeEditorSession}=await import('./native-editor-session.mjs');
    const record=await createProject('Budget',work,'3d'),call=nativeEditorSession(null);await call('project.open',{file:record.file});await call('content.mkdir',{folder:'Assets',name:'Tests'});
    await call('ai.sceneWrite',{add:[{id:'Lazy',kind:'cube',position:[2,.5,0]},{id:'Guard',kind:'cube',position:[0,.5,0]}]});
    await call('ai.graphWrite',{path:'Assets/Blueprints/BP_Guard.hbblueprint.json',create:true,nodes:[{id:'loop',key:'forLoop',inputs:{first:0,last:4000}},{id:'turn',key:'rotate',inputs:{target:'self',value:[0,.001,0]}}],connections:['tick -> loop','loop.body -> turn']});
    const measured=async params=>{await call('performance.run',params);let s;for(const until=Date.now()+300000;(s=await call('performance.status')).status==='running';){assert.ok(Date.now()<until);await new Promise(r=>setTimeout(r,100));}assert.equal(s.status,'done',s.error);return s;};
    const small={resolution:[640,360],seconds:2,warmup:1};
    const good=await measured({...small,targetFps:30});assert.equal(good.result.ok,true,good.result.message);
    await call('ai.sceneWrite',{modify:[{object:'Guard',blueprint:'Assets/Blueprints/BP_Guard.hbblueprint.json'}]});
    const made=await call('content.create',{kind:'gametest',folder:'Assets/Tests',name:'P_Speed'});await call('document.patch',{path:made.path,expectedRevision:made.revision,operations:[{op:'add',path:'/performance',value:{targetFps:240,resolution:[640,360],warmup:1,runs:2}},{op:'replace',path:'/seconds',value:2}]});
    // Unsaved edits included, the goal comes from the test asset.
    const bad=await measured({});assert.equal(bad.test,'P_Speed');assert.equal(bad.result.ok,false,bad.result.message);assert.equal(bad.result.runs,2,'over budget is measured again');assert.equal(bad.result.limitedBy,'cpu');
    const [blame]=bad.result.blame;assert.equal(blame.name,'Assets/Blueprints/BP_Guard.hbblueprint.json',JSON.stringify(bad.result.blame));assert.equal(blame.objects[0].name,'Guard');assert.ok(['loop','turn'].includes(blame.nodes[0].id));
    assert.ok(bad.result.metrics.every(m=>m.value>0),'every budget has a number: '+JSON.stringify(bad.result.metrics.map(m=>[m.key,m.value])));
    // The same test on the command line: exit code and JUnit for CI.
    await call('document.saveAll');const xml=path.join(work,'r.xml'),ci=await new Promise(done=>execFile(process.execPath,[path.join(root,'tools/project-tests.mjs'),record.file,'P_Speed','--junit',xml],{env:process.env,windowsHide:true},(error,stdout)=>done({code:error?.code??0,stdout})));
    assert.equal(ci.code,1,ci.stdout);assert.match(await fs.readFile(xml,'utf8'),/failures="1"[\s\S]*BP_Guard/);
    Object.assign(report,{good:good.result.message,bad:bad.result.message});
  }
}finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});}
console.log(JSON.stringify({passed:true,...report}));
