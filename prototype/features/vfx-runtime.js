import {objectsWhere} from '../object-revision.js';
import {componentDefaults} from '../scene-components.js';
import {sceneMatrixCache,sceneWorldMatrix} from '../scene-runtime.js';
import {VfxInstance,compiledEffect,colliderRows} from '../vfx-world.js';
import {effectError} from '../vfx-graph.js';
import {windAt,windSources} from '../wind.js';
const componentsOf=o=>(o.components||[]).filter(c=>c.type==='VisualEffect');
export const runtime={id:'vfx',create({hooks,target}){
  // One item per Visual Effect component; spawned effects have no object. rows and colliders are what effect-rendering.js draws.
  const items=new Map(),spawned=new Set(),loading=new Map();let colliders=null,current=null,serial=0;
  const load=path=>{let entry=loading.get(path);if(!entry){loading.set(path,entry={data:null,error:''});entry.promise=(async()=>{const file=await hooks.asset(path,'vfx');if(!file)throw Error('이펙트 에셋을 찾지 못했어요: '+path);const data=await hooks.readAsset(file),error=effectError(data);if(error)throw Error('이펙트를 고쳐 주세요 ('+file+'): '+error);compiledEffect(data);entry.data=data;})().catch(error=>{entry.error=error.message;console.error(error.message);});}return entry;};
  const properties=c=>({...componentDefaults('VisualEffect'),...c.properties});
  const build=(id,data,options)=>{const instance=new VfxInstance(id,compiledEffect(data),options);instance.rendered=!!hooks.effects;return instance;};
  // Waits for the file the first time, so a run is the same however fast the disk is.
  async function item(o,c){
    const p=properties(c);let row=items.get(c);if(row&&row.path!==p.effect){items.delete(c);row=null;}if(!row){if(!p.effect)return null;items.set(c,row={objectId:o.id,object:o,path:p.effect,instance:null,entry:load(p.effect),autoplay:p.playOnStart!==false});}if(!row.instance)await row.entry.promise;
    if(!row.instance&&row.entry.data){row.instance=build(o.id+':'+(c.id||'vfx'),row.entry.data,{seed:p.seed});if(row.autoplay)row.instance.play();}
    if(row.instance){row.visible=p.visible!==false&&o.visible!==false;row.order=p.sortingOrder||0;row.wind=p.wind;const given=JSON.stringify(p.parameters||[]);if(given!==row.given){row.given=given;for(const v of p.parameters||[])row.instance.setParameter(v?.name,v?.value);}}return row;
  }
  const each=async(a,binding,vm,call)=>{const o=target(a,binding,vm),list=(await Promise.all(componentsOf(o).map(c=>item(o,c)))).filter(Boolean);if(!list.length)throw Error('Visual Effect 컴포넌트에 이펙트를 넣어 주세요: '+(o.name||o.id));for(const row of list){if(row.entry.error)throw Error(row.entry.error);call(row.instance);}};
  const api={rows:()=>[...items.values(),...spawned].filter(r=>r.instance&&(!r.object||r.active)).map(r=>({instance:r.instance,objectId:r.objectId,visible:r.visible!==false,order:r.order||0})),colliders:()=>{const list=colliders;colliders=null;return list;}};
  return {services:{
    async vfxPlay(a,{binding,vm}){await each(a,binding,vm,i=>i.play());},async vfxStop(a,{binding,vm}){await each(a,binding,vm,i=>i.stop(a.clear===true));},async vfxBurst(a,{binding,vm}){await each(a,binding,vm,i=>i.burst(a.count,a.emitter||''));},
    async vfxSetNumber(a,{binding,vm}){await each(a,binding,vm,i=>i.setParameter(a.name,a.value));},async vfxSetVector(a,{binding,vm}){await each(a,binding,vm,i=>i.setParameter(a.name,a.value));},async vfxSetColor(a,{binding,vm}){await each(a,binding,vm,i=>i.setParameter(a.name,a.value));},
    async vfxSpawn(a){const entry=load(a.effect);await entry.promise;if(entry.error)throw Error(entry.error);if(!(a.scale>0))throw Error('이펙트 크기는 0보다 크게 적어 주세요.');const o={position:a.position,rotation:a.rotation,scale:[a.scale,a.scale,a.scale],id:'spawn'},instance=build('spawn',entry.once||={...entry.data,loop:false},{seed:++serial});
      instance.play();spawned.add({instance,matrix:sceneWorldMatrix(o,[o])});},
    async vfxState(a,{binding,vm}){const o=target(a,binding,vm),c=componentsOf(o)[0],row=c&&await item(o,c),s=row?.instance?.state();return {playing:!!s?.playing,finished:!!s?.finished,alive:s?.alive||0,boundsMin:s?.bounds?.min||[0,0,0],boundsMax:s?.bounds?.max||[0,0,0],gpuMs:s?.gpuMs||0,error:s?.error||row?.entry.error||''};},
  },
  async step(vm,delta){
    current=vm;vm.visualEffects=api;const objects=objectsWhere(vm.objects,'visualEffects',o=>!!o.components?.some(c=>c.type==='VisualEffect'));if(!objects.length&&!items.size&&!spawned.size)return;
    const matrices=sceneMatrixCache(vm.objects),live=new Set(),finished=[];let near=null;const collides=i=>i.effect.emitters.some(e=>e.collides.includes('scene'))&&!i.idle;
    const sources=windSources(vm.objects),wind=(matrix,extra)=>{const scene=windAt(sources,matrix.elements.slice(12,15),vm.core.time);return scene.map((v,k)=>v+(extra?.[k]||0));};
    for(const o of objects)for(const c of componentsOf(o)){const p=properties(c);if(p.enabled===false||o.poolActive===false){const row=items.get(c);if(row){live.add(c);if(row.active){row.active=false;row.instance?.stop(true);}}continue;}
      const row=await item(o,c);if(!row)continue;live.add(c);if(row.active===false&&row.autoplay)row.instance?.play();row.active=true;
      if(row.instance){const matrix=sceneWorldMatrix(o,vm.objects,matrices);if(collides(row.instance))near??=matrix;if(row.instance.advance(delta,matrix.clone(),wind(matrix,row.wind)))finished.push(o);}
      o.gameplayDebug={...o.gameplayDebug,vfx:row.instance?{effect:row.path,...row.instance.state()}:{effect:row.path,error:row.entry.error}};}
    for(const c of items.keys())if(!live.has(c))items.delete(c);
    for(const row of spawned){if(collides(row.instance))near??=row.matrix;if(row.instance.advance(delta,row.matrix,wind(row.matrix)))spawned.delete(row);}
    if(near&&hooks.effects){const e=near.elements;colliders=colliderRows(vm.objects,{x:e[12],y:e[13],z:e[14]},{matrixOf:o=>sceneWorldMatrix(o,vm.objects,matrices)});}
    for(const o of finished)for(const binding of vm.bindings.filter(b=>b.self===o.id))await vm.emit(binding,'onVfxFinished',{});
  },
  dispose(){items.clear();spawned.clear();loading.clear();if(current?.visualEffects===api)current.visualEffects=null;}};
}};
