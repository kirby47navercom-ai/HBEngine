import {Vector3} from 'three';
import {componentDefaultValues,enabledComponent,objectComponents} from '../scene-components.js';
import {objectsWhere} from '../object-revision.js';
import {waterAt,waterBodies} from '../water.js';
const SPOT=1/Math.sqrt(3),point=v=>{if(!Array.isArray(v)||v.length!==3||!v.every(Number.isFinite))throw Error('물을 확인할 위치를 확인하세요.');return v;};
const settings=(o,type)=>{const p=enabledComponent(o,type);return p&&{...componentDefaultValues(type),...p};};
function halfSize(o,p){if(p.size.some(v=>v>0))return p.size.map((v,i)=>Math.max(.001,v/2)*Math.abs(o.scale[i]));const s=o.scale.map(Math.abs);
  for(const c of objectComponents(o)){if(c.properties?.enabled===false)continue;const v={...componentDefaultValues(c.type),...c.properties};
    if(/^BoxCollider/.test(c.type))return [0,1,2].map(i=>(v.extent[i]??.5)*s[i]);if(/^(Sphere|Circle)Collider/.test(c.type))return [1,1,1].map(k=>k*v.radius*Math.max(...s));if(/^CapsuleCollider/.test(c.type))return [v.radius*s[0],v.height/2*s[1],v.radius*s[2]];}
  return s.map(v=>v/2);}
// Height of a character's middle above its position (the position is usually at the feet).
function middle(o){const c=objectComponents(o).find(c=>/^(Capsule|Box|Sphere|Circle)Collider/.test(c.type)&&c.properties?.enabled!==false);return (c?.properties?.center?.[1]??0)*Math.abs(o.scale[1]);}
export const runtime={id:'water',create(host){
  const states=new WeakMap();let physics=null,vmNow=null,offset=0;
  const having=(vm,type)=>objectsWhere(vm.objects,'water'+type,o=>!!o.components?.some(c=>c.type===type)).filter(o=>o.poolActive!==false);
  const state=o=>{let s=states.get(o);if(!s)states.set(o,s={inside:null,swim:null,vertical:0,part:0});return s;};
  const emit=async(vm,o,key,args)=>{for(const binding of vm.bindings.filter(b=>b.self===o.id))await vm.emit(binding,key,args);};
  // Drag grows with the displaced water (mass / density), so light things stop bobbing as soon as heavy ones.
  // Four columns of the body push up by the part of them that is under water: that also turns it upright on waves.
  function float(dt,elapsed){const vm=vmNow,bodies=waterBodies(vm.objects),time=elapsed+offset;
    for(const o of having(vm,'Buoyancy')){const p=settings(o,'Buoyancy'),s=state(o);s.part=0;if(!p||!(enabledComponent(o,'Rigidbody')||enabledComponent(o,'Rigidbody2D')||enabledComponent(o,'CharacterMovement'))||o.swimming)continue;
      let b;try{b=physics.bodyState(o);}catch{continue;}if(!bodies.length)continue;
      const half=halfSize(o,p),flat=b.dimension===2,up=[0,1,2].map(i=>new Vector3().setComponent(i,1).applyQuaternion(b.rotation).y*(flat&&i===2?0:half[i])).map(Math.abs),steep=up.indexOf(Math.max(...up)),level=[0,1,2].filter(i=>i!==steep),height=2*Math.max(1e-3,up[steep]);
      for(const [x,z] of [[-1,-1],[1,-1],[-1,1],[1,1]]){
        // The columns stand on the body's two most level axes.
        const r=new Vector3();r.setComponent(level[0],x*SPOT*half[level[0]]);if(!flat)r.setComponent(level[1],z*SPOT*half[level[1]]);r.applyQuaternion(b.rotation);
        const spot=[b.center[0]+r.x,b.center[1]+r.y,b.center[2]+r.z],water=waterAt(bodies,[spot[0],spot[1]+height/2,spot[2]],time);if(!water)continue;const part=Math.max(0,Math.min(1,(water.height-spot[1])/height+.5));if(!part)continue;s.part+=part/4;s.water=water.body.id;
        const w=b.angularVelocity,v=[b.velocity[0]+w[1]*r.z-w[2]*r.y,b.velocity[1]+w[2]*r.x-w[0]*r.z,b.velocity[2]+w[0]*r.y-w[1]*r.x],m=b.mass/4*part,resist=Math.min(p.drag/p.density,.5/dt),force=v.map((k,i)=>-m*resist*(k-water.flow[i]*p.current));force[1]+=m*b.gravity/p.density;if(flat)force[2]=0;
        // Pushed at the centre of the part that is under water.
        spot[1]+=height*(part-1)/2;physics.applyForce(o,force,'force',spot);}
    }}
  function connect(vm){const system=host.physics(vm);if(!system?.stepForces)return;if(physics!==system){physics?.stepForces.delete(float);physics=system;system.stepForces.add(float);}vmNow=vm;
    // The physics clock runs in whole steps; follow the game clock (which the picture uses) when they drift apart.
    const gap=vm.core.time-(system.elapsed??0);if(Math.abs(gap-offset)>.05+vm.core.delta)offset=Math.round(gap*60)/60;}
  async function touch(vm,o,s,inside,speed){if(!!inside===!!s.inside)return;const last=s.inside;s.inside=inside;await emit(vm,o,inside?'onWaterEnter':'onWaterExit',inside?{water:inside,speed}:{water:last});}
  return {services:{
    waterHeight(a,{vm}){const at=point(a.position),w=waterAt(waterBodies(vm.objects),at,vm.core.time);return w?{return:w.height,found:true,depth:w.depth,normal:w.normal,flow:w.flow,water:w.body.id}:{return:0,found:false,depth:0,normal:[0,1,0],flow:[0,0,0],water:null};},
    isUnderWater(a,{vm}){const w=waterAt(waterBodies(vm.objects),point(a.position),vm.core.time);return {return:!!w&&w.depth>0,depth:Math.max(0,w?.depth??0)};},
    swimState(a,{binding,vm}){const o=host.target(a,binding,vm),s=states.get(o),w=o.swimming;return {return:!!w,atSurface:!!w&&Math.abs(s.depth-w.floatDepth)<.2,depth:s?.depth??0,water:w?.water??null};},
    swimVertical(a,{binding,vm}){const o=host.target(a,binding,vm);if(!enabledComponent(o,'Swimming'))throw Error((o.name||o.id)+': 활성화된 Swimming 컴포넌트를 추가하세요.');if(!Number.isFinite(a.value))throw Error('위아래 값은 -1~1로 입력하세요.');state(o).vertical=Math.max(-1,Math.min(1,a.value));if(o.swimming)o.swimming.vertical=state(o).vertical;},
  },
  async step(vm,delta){
    const floating=having(vm,'Buoyancy'),swimmers=having(vm,'Swimming');if(!floating.length&&!swimmers.length)return;
    if(floating.length){connect(vm);for(const o of floating){const s=state(o);o.gameplayDebug={...o.gameplayDebug,water:{submerged:s.part,water:s.part?s.water:null}};if(!enabledComponent(o,'Swimming'))await touch(vm,o,s,s.part>0?s.water:null,Math.max(0,-(o.velocity?.[1]??0)));}}
    if(!swimmers.length||!(delta>0))return;const bodies=waterBodies(vm.objects);
    for(const o of swimmers){const p=settings(o,'Swimming'),s=state(o),up=middle(o),at=host.sceneWorldPosition(o,vm.objects),w=p&&waterAt(bodies,[at[0],at[1]+up,at[2]],vm.core.time),was=o.swimming;s.depth=w?w.depth:0;
      // A swimmer that stands in shallower water walks again; a leap out of the water ends it too.
      const swims=!!w&&(was?!(w.depth<p.floatDepth-(o.grounded?.05:.5)):w.depth>p.floatDepth+(o.grounded?.05:0));
      o.swimming=swims?{water:w.body.id,speed:p.speed,verticalSpeed:p.verticalSpeed,floatDepth:p.floatDepth,floats:p.floats,leap:p.leapSpeed,level:w.height-p.floatDepth-up,vertical:s.vertical}:undefined;if(!swims)delete o.swimming;
      o.gameplayDebug={...o.gameplayDebug,water:{swimming:swims,depth:s.depth,water:w?.body.id??null}};
      await touch(vm,o,s,w&&w.depth>0?w.body.id:null,Math.max(0,-(o.velocity?.[1]??0)));
      if(!!was!==swims)await emit(vm,o,swims?'onSwimStart':'onSwimEnd',{water:(was??o.swimming).water});}
  },
  dispose(){physics?.stepForces.delete(float);}
  };
}};
