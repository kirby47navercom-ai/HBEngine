// Adaptive quality: holds a target on a simulated GPU without swinging, keeps its limits, comes back, says when it cannot
// help; picks a first level from a short measurement and keeps it; --render also proves it with the hidden player.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {AdaptiveQuality,QualityChoice} from '../prototype/adaptive-quality.js';
import {defaultRuntimeSettings,validRuntimeSettings} from '../prototype/model.js';
import {createProject} from './project-manifest.mjs';
import {runProject} from './run-project.mjs';

// A GPU whose time follows pixels and level, 10% noise and a slow frame now and then. load(second) → ms at full quality.
let seed=3;const random=()=>(seed=(seed*16807)%2147483647)/2147483647,cost=[.35,.55,.8,1];
function play(control,seconds,load){const log=[];for(let f=0;f<seconds*60;f++){const ms=load(f/60)*(.15+.85*control.scale**2)*cost[control.quality]*(.95+random()*.1)*(random()<.01?3:1);if(control.sample(ms))log.push([f/60,control.scale,control.quality]);control.now=load(f/60)*(.15+.85*control.scale**2)*cost[control.quality];}return log;}
const settings={targetMs:1000/60,scale:1,minScale:.5,quality:3,minQuality:0,adaptScale:true,adaptQuality:true},fresh=(more={})=>{const c=new AdaptiveQuality();c.configure({...settings,...more});return c;};
{const c=fresh(),log=play(c,20,()=>8);assert.equal(log.length,0,'enough room: nothing changes, slow single frames included');assert.equal(c.state().reason,'full');}
const report={};
{const c=fresh(),down=play(c,30,()=>26);assert.ok(c.now<=settings.targetMs,'holds the target: '+c.now);assert.equal(c.quality,3,'the scale goes first');assert.ok(down.length<=4,'few steps: '+JSON.stringify(down));const later=play(c,120,()=>26);assert.ok(later.length<=2,'then stays: '+JSON.stringify(later));report.scale=c.scale;
  const up=play(c,60,()=>8);assert.equal(c.scale,1,'comes back');assert.ok(up.length>=2);}
{const c=fresh();play(c,40,()=>60);assert.ok(c.quality<3&&c.scale===.5&&c.now<=settings.targetMs,'quality follows at the lowest scale');const swing=play(c,300,()=>60);assert.ok(swing.length<=6,'no swinging in five minutes: '+JSON.stringify(swing));report.quality=c.state().quality;play(c,200,()=>8);assert.equal(c.quality,3);assert.equal(c.scale,1);}
// A load right between two levels is where a naive controller flips for ever.
for(let load=18;load<60;load+=1.5){const c=fresh();play(c,40,()=>load);const changes=play(c,240,()=>load);assert.ok(changes.length<=8,load+'ms: '+changes.length+' changes in four minutes');}
{const c=fresh({minScale:.7,minQuality:2});play(c,40,()=>200);const s=c.state();assert.deepEqual([s.renderScale,s.quality,s.atLimit],[.7,'high',true]);}
{const c=fresh({adaptQuality:false});play(c,40,()=>200);assert.equal(c.quality,3);const off=fresh({adaptScale:false,adaptQuality:false});assert.equal(play(off,10,()=>200).length,0);assert.equal(off.state().active,false);}
{const pick=ms=>{const c=new QualityChoice(3,1000/60);let n=0;while(!c.done){c.sample(ms*cost[c.quality]);n++;}return [c.quality,n];};assert.equal(pick(10)[0],3);assert.equal(pick(24)[0],1);assert.equal(pick(400)[0],0);assert.ok(pick(400)[1]<130,'two seconds at most');}
assert.ok(validRuntimeSettings({...defaultRuntimeSettings,adaptiveQuality:true,adaptiveMinQuality:'medium',adaptiveTargetFps:90,autoQuality:true}));
for(const bad of [{adaptiveQuality:1},{adaptiveMinQuality:'ultra'},{adaptiveTargetFps:5},{autoQuality:'yes'}])assert.equal(validRuntimeSettings({...defaultRuntimeSettings,...bad}),false);
assert.ok(validRuntimeSettings(Object.fromEntries(Object.entries(defaultRuntimeSettings).filter(([k])=>!/^adaptive|^auto/.test(k)))),'older scenes');

const work=await fs.mkdtemp(path.join(path.resolve(import.meta.dirname,'..'),'native/build/adaptive-'));process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
try{
  const record=await createProject('Adaptive',work,'3d');let state;
  await runProject(record.file,{frames:4,beforeFrame:async(frame,vm,services)=>{const call=(key,args={})=>services.operation(key,args,{self:vm.objects[0].id,root:{components:[]}},vm);if(frame!==2)return;state=await call('getAdaptiveQuality');await call('setAdaptiveQuality',{enabled:true,targetFps:60,quality:true,minQuality:'low',minRenderScale:50});await assert.rejects(async()=>call('setAdaptiveQuality',{enabled:true,targetFps:60,quality:true,minQuality:'ultra',minRenderScale:50}),/최소 품질/);await assert.rejects(async()=>call('setAdaptiveQuality',{enabled:true,targetFps:5,quality:true,minQuality:'low',minRenderScale:50}),/목표 FPS/);}});
  assert.deepEqual([state.active,state.reason],[false,'off'],'a run without pictures');
  if(process.argv.includes('--render')){
    const {shot,place,sunRotation}=await import('./native-shot.mjs'),objects=[place('directionalLight',{id:'sun',position:[0,20,0],rotation:sunRotation([.5,.8,.45])}),place('cube',{id:'Ground',position:[0,-.5,0],scale:[80,1,80]}),...Array.from({length:6},(_,i)=>place('sphere',{id:'S'+i,position:[i*2-5,1,0]}))],view={objects,camera:{position:[0,4,14],target:[0,1,0]},size:[1920,1080]};
    // A target the picture cannot keep at full size (half a millisecond) and one it always keeps.
    const rays={rayTracedShadows:true,rayTracedReflections:true,rayTracedGI:true},adaptive={dynamicResolution:true,adaptiveQuality:true,adaptiveMinQuality:'medium',minRenderScale:50};
    const plain=await shot(work,{...view,frames:200}),easy=await shot(work,{...view,frames:200,runtime:{...adaptive,adaptiveTargetFps:30}}),tight=await shot(work,{...view,frames:400,runtime:{...adaptive,...rays,adaptiveTargetFps:240},env:{HB_ADAPTIVE_TARGET_MS:'.5'}});
    let different=0;for(let i=0;i<plain.pixels.length;i++)if(plain.pixels[i]!==easy.pixels[i])different++;assert.equal(different,0,'with room to spare the picture is the same');
    assert.equal(easy.renderer.adaptiveQuality.reason,'full');const t=tight.renderer.adaptiveQuality;assert.deepEqual([t.renderScale,t.quality,t.atLimit],[.5,'medium',true],JSON.stringify(t));report.render={easy:easy.renderer.adaptiveQuality,tight:t};
  }
}finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});}
console.log(JSON.stringify({passed:true,...report}));
