// One performance run inside the native player (HB_PLAYTEST perf options, see tools/performance-test.mjs): what every
// frame cost on the game thread, the drawing thread and the GPU, who used it, and what stands in the picture.
import {PerformanceObserver} from 'node:perf_hooks';
import fs from 'node:fs/promises';
import v8 from 'node:v8';
import vm from 'node:vm';
import * as THREE from 'three';
import {FrameCost,frameCost} from '../prototype/frame-cost.js';

// The placed object a drawn node belongs to.
const ancestorObject=node=>{for(let at=node;at;at=at.parent)if(at.userData.objectId)return at.userData.objectId;return null;};
const round=(v,d=3)=>Number.isFinite(v)?Math.round(v*10**d)/10**d:null;
export class PerformanceRecorder{
  // camera: [{at,position,target}] in game seconds, or empty for the camera of the game. collect: free unused script memory before
  // it is read, for a check of memory that stays (check-long-run.mjs).
  constructor({out,camera=[],quality,censusEvery=0,collect=false}){Object.assign(this,{out,camera,quality,censusEvery});if(collect){v8.setFlagsFromString('--expose_gc');this.collect=vm.runInNewContext('gc');}this.frames=[];this.hosts=[];this.gc=[];this.loads=[];this.memory=[];this.census=[];this.skip=0;
    this.cost=frameCost.active=new FrameCost();this.observer=new PerformanceObserver(list=>{for(const e of list.getEntries())if(this.gc.length<20000)this.gc.push([e.startTime,e.duration]);});this.observer.observe({entryTypes:['gc']});}
  get path(){return this.camera.length>0;}
  pose(time,camera){
    const rows=this.camera;let i=0;while(i<rows.length-2&&time>=rows[i+1].at)i++;const a=rows[i],b=rows[i+1]||a,t=b.at>a.at?Math.min(1,Math.max(0,(time-a.at)/(b.at-a.at))):0;
    camera.position.fromArray(a.position).lerp(new THREE.Vector3().fromArray(b.position),t);camera.lookAt(new THREE.Vector3().fromArray(a.target).lerp(new THREE.Vector3().fromArray(b.target),t));
  }
  // After the player asked for a frame, before the game runs it.
  start(renderer){if(this.quality){renderer.hbSetPlayerSettings({quality:this.quality});this.quality='';}this.began=performance.now();}
  done(frame,vm,{renderer,world,camera}){
    const end=performance.now(),rows=this.costs||new Map(),stats=renderer.hbFrameStats||{},waited=rows.get('wait')||0,before=this.frames.at(-1);
    // A frame lasts until the next one begins.
    if(before&&!before.skip)before.ms=this.began-before.began;
    let used=0;for(const v of rows.values())used+=v;
    if(!this.collect)this.frames.push({frame,at:round(vm.core.time),began:this.began,end,scene:this.scene,ms:0,cpu:used-waited,gpu:Number.isFinite(stats.gpuTimeMs)?stats.gpuTimeMs:null,calls:stats.calls||0,scale:renderer.hbResolution?.renderScale,stages:stats.gpuStages||null,costs:rows,objects:vm.objects.length,skip:this.skip>0||undefined});
    if(this.skip)this.skip--;this.costs=null;
    if(frame%30===0){this.collect?.();const m=process.memoryUsage();this.memory.push({frame,scriptMB:round(m.rss/1048576,1),heapMB:round(m.heapUsed/1048576,1),videoMB:round(stats.videoMemoryBytes/1048576,1)});}
    if(this.censusEvery&&frame%this.censusEvery===this.censusEvery-1){this.census.push({frame,...censusOf(world,camera,vm,renderer)});this.skip=2;if(this.frames.length)this.frames.at(-1).skip=true;}
  }
  // A new level: its loading time is a budget of its own, not a slow frame.
  travel(scene,ms){this.loads.push({scene,seconds:round(ms/1000)});if(this.frames.length)this.frames.at(-1).skip=true;this.skip=2;}
  host(packet){this.hosts[packet.frame]=[packet.renderCommandMS,packet.renderCommands,packet.memoryBytes,packet.handles];}
  async finish(extra){
    this.observer.takeRecords().forEach(e=>this.gc.push([e.startTime,e.duration]));this.observer.disconnect();frameCost.active=null;
    const frames=this.frames.map(({began,end,costs,stages,...f})=>{const host=this.hosts[f.frame],gc=this.gc.reduce((n,[at,ms])=>at>=began&&at<end?n+ms:n,0);
      return {...f,ms:round(f.ms),cpu:round(f.cpu),gpu:round(f.gpu),draw:round(host?.[0]),...(gc>.5?{gc:round(gc)}:{}),stages:stages&&Object.fromEntries(Object.entries(stages).map(([k,v])=>[k,round(v)])),costs:Object.fromEntries([...costs].filter(([,v])=>v>=.02).map(([k,v])=>[k,round(v)]))};});
    const hostMemory=this.hosts.filter(h=>h?.[2]).map(h=>({memoryMB:round(h[2]/1048576,1),handles:h[3]}));
    await fs.writeFile(this.out,JSON.stringify({version:1,frames,memory:this.memory,host:hostMemory,loads:this.loads,census:this.census,...extra}));
  }
}
// What the picture holds, by object and asset: triangles and draws of the view, lights with shadows, see-through surfaces, post effects.
function censusOf(world,camera,vm,renderer){
  const frustum=new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)),sphere=new THREE.Sphere(),byId=new Map(vm.objects.map(o=>[o.id,o])),meshes=new Map(),lights=[];
  world.traverseVisible(node=>{
    const id=ancestorObject(node),object=id&&byId.get(id);
    if(node.isLight){if(node.castShadow&&node.intensity>0)lights.push({object:id,name:object?.name||node.type,type:node.type,shadowSize:node.shadow?.mapSize.x||0,views:node.isPointLight?6:1});return;}
    if(!node.isMesh||!node.geometry?.attributes.position||node.userData.editorHelper)return;
    const g=node.geometry,materials=Array.isArray(node.material)?node.material:[node.material];if(!node.isInstancedMesh&&node.frustumCulled!==false){if(!g.boundingSphere)g.computeBoundingSphere();if(!frustum.intersectsSphere(sphere.copy(g.boundingSphere).applyMatrix4(node.matrixWorld)))return;}
    const range=g.drawRange.count===Infinity?(g.index?.count??g.attributes.position.count):g.drawRange.count,asset=object?.components?.find(c=>c.type==='MeshRenderer')?.properties?.mesh||object?.asset||object?.kind||node.name||'?',key=asset+(materials.some(m=>m?.transparent)?' (transparent)':'');
    let row=meshes.get(key);if(!row)meshes.set(key,row={asset,transparent:materials.some(m=>m?.transparent)||undefined,objects:0,triangles:0,most:0});const triangles=range/3*(node.isInstancedMesh?node.count:1);row.objects++;row.triangles+=triangles;if(triangles>row.most){row.most=triangles;row.object=id;row.name=object?.name;}
  });
  const post=renderer.hbPostSettings||{},rays=renderer.hbRayTracing;
  return {meshes:[...meshes.values()].map(r=>({...r,triangles:Math.round(r.triangles),most:Math.round(r.most)})).sort((a,b)=>b.triangles-a.triangles).slice(0,20),lights,post:Object.keys(post).filter(k=>/Enabled$/.test(k)&&post[k]===true).map(k=>k.replace(/Enabled$/,'')),rays:rays?.active?{instances:rays.instances,...Object.fromEntries(['reflections','shadows','diffuse'].filter(k=>rays[k]).map(k=>[k,true]))}:null,crowds:renderer.hbCrowds?.stats?.()||null,effects:renderer.hbEffects?.stats?.()||null};
}
