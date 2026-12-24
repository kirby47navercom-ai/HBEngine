// Feature registry (runtime). See ./index.js. host: {hooks,operation,target,sceneWorldPosition,setSceneWorldPosition,trace}.
import {runtime as video} from './video-runtime.js';
import {runtime as spline} from './spline-runtime.js';
import {runtime as characterMovement} from './character-movement-runtime.js';
import {runtime as crowd} from './crowd-runtime.js';
import {runtime as uiNavigation} from './ui-navigation-runtime.js';
import {runtime as splitScreen} from './split-screen-runtime.js';
import {runtime as rayTracing} from './ray-tracing-runtime.js';
import {runtime as adaptiveQuality} from './adaptive-quality-runtime.js';
import {runtime as upscaling} from './upscaling-runtime.js';
import {runtime as outline} from './outline-runtime.js';
import {runtime as http} from './http-runtime.js';
import {runtime as platform} from './platform-runtime.js';
import {runtime as updates} from './updates-runtime.js';
import {runtime as packs} from './packs-runtime.js';
import {runtime as localFog} from './local-fog-runtime.js';
import {runtime as water} from './water-runtime.js';
import {runtime as wind} from './wind-runtime.js';
import {runtime as testing} from './testing-runtime.js';
import {runtime as vfx} from './vfx-runtime.js';
import {runtime as ragdoll} from './ragdoll-runtime.js';
import {runtime as softBody} from './soft-body-runtime.js';
import {runtime as destruction} from './destruction-runtime.js';
import {runtime as controlRig} from './control-rig-runtime.js';
import {runtime as worldPartition} from './world-partition-runtime.js';
import {runtime as multiplayer} from './multiplayer-runtime.js';
import {runtime as proceduralPlacement} from './procedural-placement-runtime.js';
import {runtime as vr} from './vr-runtime.js';
import {pluginOfKey,missingPluginMessage} from './index.js';
import {costOf} from '../frame-cost.js';
export const runtimes=[
  spline,
  characterMovement,
  controlRig,
  crowd,
  http,
  localFog,
  outline,
  platform,
  updates,
  packs,
  destruction,
  ragdoll,
  softBody,
  proceduralPlacement,
  rayTracing,
  splitScreen,
  testing,
  uiNavigation,
  adaptiveQuality,
  upscaling,
  vfx,
  video,
  vr,
  water,
  wind,
  worldPartition,
  multiplayer, // last: it reads and smooths what all others wrote this frame
];
let pluginRuntimes=[];
export function setPluginRuntimes(list){pluginRuntimes=list;}
export function createFeatureRuntime(host,list=runtimes){
  const services=new Map(),live=[],failed=new Map();
  // A plugin that fails to start is reported and left out; only nodes that need it fail.
  for(const {id,runtime} of list===runtimes?pluginRuntimes:[])try{const instance=runtime.create(host)||{},entries=Object.entries(instance.services||{});
    for(const [key,run] of entries)if(pluginOfKey(key)!==id||typeof run!=='function')throw Error('services의 이름은 "'+id+'.노드" 형식이고 값은 함수여야 해요: '+key);
    live.push({id,step:instance.step?.bind(instance),pose:instance.pose?.bind(instance),late:instance.late?.bind(instance),dispose:instance.dispose?.bind(instance)});for(const [key,run] of entries)services.set(key,run.bind(instance));
  }catch(error){failed.set(id,error?.message||String(error));console.error('플러그인 "'+id+'"을(를) 시작하지 못해 이번 실행에서 건너뛰어요: '+(error?.stack||error));}
  for(const definition of list){const instance=definition.create(host)||{};live.push({id:definition.id,...instance,step:instance.step?.bind(instance),pose:instance.pose?.bind(instance),late:instance.late?.bind(instance),dispose:instance.dispose?.bind(instance)});
    for(const [key,run] of Object.entries(instance.services||{})){if(services.has(key))throw Error('같은 노드를 두 기능이 처리해요: '+key);services.set(key,run.bind(instance));}}
  return {
    has:key=>services.has(key)||pluginOfKey(key)!==null,
    async call(key,args,context){const run=services.get(key);if(run)return await run(args,context)||{};const id=pluginOfKey(key);
      throw Error(failed.has(id)?'플러그인 "'+id+'"이(가) 시작하지 못해 "'+key+'"을(를) 실행할 수 없어요: '+failed.get(id):pluginRuntimes.some(r=>r.id===id)?'플러그인 "'+id+'"의 runtime.js에 "'+key+'" 처리가 없어요.':missingPluginMessage(key));},
    async step(vm,delta,rawDelta){for(const f of live)if(f.step)await costOf('feature:'+f.id,()=>f.step(vm,delta,rawDelta));},
    // pose: after animation wrote the bones, before physics. late: after physics and sequences, before attachments and drawing; a ragdoll writes after a control rig.
    async pose(vm,delta){for(const f of live)if(f.pose)await costOf('feature:'+f.id,()=>f.pose(vm,delta));},
    async late(vm,delta){for(const f of live)if(f.late)await costOf('feature:'+f.id,()=>f.late(vm,delta));},
    dispose(){let first;for(const f of live)try{f.dispose?.();}catch(error){first??=error;}if(first)throw first;},
  };
}
