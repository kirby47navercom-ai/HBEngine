export const runtime={id:'rayTracing',create({hooks}){return {services:{
  setRayTracing(a){if(!Number.isFinite(a.maxDistance)||a.maxDistance<1||a.maxDistance>100000)throw Error('레이 트레이싱 최대 거리는 1–100000 미터로 적어 주세요: '+a.maxDistance);
    hooks.rayTracing?.set({reflections:a.reflections===true,shadows:a.shadows===true,globalIllumination:a.globalIllumination===true,distance:a.maxDistance});},
  resetRayTracing(){hooks.rayTracing?.set(null);},
  getRayTracing(){const s=hooks.rayTracing?.get()||{supported:false,active:false,reason:'화면을 그리지 않는 실행이라 레이 트레이싱을 쓸 수 없어요.'};
    return {supported:s.supported===true,active:s.active===true,reason:s.reason||(s.supported&&!s.requested?'레이 트레이싱 설정이 꺼져 있어요.':''),reflections:s.reflections===true,shadows:s.shadows===true,globalIllumination:s.globalIllumination===true,milliseconds:Object.values(s.milliseconds||{}).reduce((n,v)=>n+v,0)};},
},dispose(){hooks.rayTracing?.set(null);}};}};
