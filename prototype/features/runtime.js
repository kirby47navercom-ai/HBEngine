// Feature registry (runtime). See ./index.js. host: {hooks,operation,target,sceneWorldPosition,setSceneWorldPosition,trace}.
import {runtime as video} from './video-runtime.js';
import {runtime as spline} from './spline-runtime.js';
import {runtime as characterMovement} from './character-movement-runtime.js';
import {runtime as uiNavigation} from './ui-navigation-runtime.js';
import {runtime as splitScreen} from './split-screen-runtime.js';
import {runtime as outline} from './outline-runtime.js';
import {runtime as http} from './http-runtime.js';
import {runtime as testing} from './testing-runtime.js';
export const runtimes=[
  spline,
  characterMovement,
  http,
  outline,
  splitScreen,
  testing,
  uiNavigation,
  video,
];
export function createFeatureRuntime(host,list=runtimes){
  const services=new Map(),live=[];
  for(const definition of list){const instance=definition.create(host)||{};live.push({id:definition.id,...instance,step:instance.step?.bind(instance),dispose:instance.dispose?.bind(instance)});
    for(const [key,run] of Object.entries(instance.services||{})){if(services.has(key))throw Error('같은 노드를 두 기능이 처리해요: '+key);services.set(key,run.bind(instance));}}
  return {
    has:key=>services.has(key),
    call:async(key,args,context)=>await services.get(key)(args,context)||{},
    async step(vm,delta,rawDelta){for(const f of live)if(f.step)await f.step(vm,delta,rawDelta);},
    dispose(){let first;for(const f of live)try{f.dispose?.();}catch(error){first??=error;}if(first)throw first;},
  };
}
