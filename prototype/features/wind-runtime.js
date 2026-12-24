import {componentDefaultValues,enabledComponent,objectComponents} from '../scene-components.js';
import {objectsWhere} from '../object-revision.js';
import {sceneWorldPosition} from '../scene-runtime.js';
import {windAt,windSources} from '../wind.js';
export const runtime={id:'wind',create(host){
  let physics=null,vmNow=null,offset=0;
  const cloths=vm=>objectsWhere(vm.objects,'windCloth',o=>!!o.components?.some(c=>c.type==='Cloth'||c.type==='Rope2D'||c.type==='SoftBody'));
  // Wind pushes cloth like an acceleration of its own speed (4 m/s: 4 m/s2), set before every fixed physics step.
  function blow(dt,elapsed){const vm=vmNow,sources=windSources(vm.objects);
    for(const o of cloths(vm)){const p=enabledComponent(o,'Cloth')||enabledComponent(o,'Rope2D')||enabledComponent(o,'SoftBody'),share=p?.windInfluence??1;if(!sources||!p||!share){delete o.windForce;continue;}
      const mass=p.mass??componentDefaultValues('Cloth').mass;o.windForce=windAt(sources,sceneWorldPosition(o,vm.objects),elapsed+offset).map(v=>v*mass*share);if(enabledComponent(o,'Rope2D'))o.windForce[2]=0;}}
  return {services:{
    windAt(a,{vm}){if(!Array.isArray(a.position)||a.position.length!==3||!a.position.every(Number.isFinite))throw Error('바람을 확인할 위치를 확인하세요.');const v=windAt(windSources(vm.objects),a.position,vm.core.time);return {return:v,speed:Math.hypot(...v)};},
    setWind(a,{binding,vm}){const o=host.target(a,binding,vm),c=objectComponents(o).find(c=>c.type==='Wind');if(!c)throw Error((o.name||o.id)+': Wind 컴포넌트를 추가하세요.');if(!Number.isFinite(a.strength)||Math.abs(a.strength)>200||!Number.isFinite(a.gusts))throw Error('바람 세기는 -200~200 m/s로 입력하세요.');
      c.properties={...c.properties,strength:a.strength,gusts:Math.max(0,Math.min(1,a.gusts))};return host.hooks.update?.(o);},
  },
  step(vm){if(!cloths(vm).length)return;const system=host.physics(vm);if(!system?.stepForces)return;if(physics!==system){physics?.stepForces.delete(blow);physics=system;system.stepForces.add(blow);}vmNow=vm;const gap=vm.core.time-system.elapsed;if(Math.abs(gap-offset)>.05+vm.core.delta)offset=Math.round(gap*60)/60;},
  dispose(){physics?.stepForces.delete(blow);}
  };
}};
