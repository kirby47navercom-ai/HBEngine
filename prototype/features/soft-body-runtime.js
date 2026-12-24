import {Vector3} from 'three';
import {enabledComponent,objectComponents} from '../scene-components.js';
import {objectsWhere} from '../object-revision.js';
import {sceneWorldPosition,setSceneWorldPosition} from '../scene-runtime.js';
import {meshData,withModelGeometry} from '../source-mesh.js';
import {prepareSoftMesh,SoftObject} from '../soft-body.js';
const vector=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite),range=(v,low,high,label)=>{if(!Number.isFinite(v)||v<low||v>high)throw Error(label+'은 '+low+'–'+high+' 사이로 적어 주세요: '+v);return v;};
export const runtime={id:'soft-body',create(host){
  const {hooks}=host,rows=new Map(),meshes=new Map();let budget=800,vmNow=null;
  const owners=vm=>objectsWhere(vm.objects,'softBody',o=>!!o.components?.some(c=>c.type==='SoftBody')),name=o=>o.name||o.id,publish=(o,value)=>{o.gameplayDebug={...o.gameplayDebug,softBody:value};};
  const moved=(o,position)=>{setSceneWorldPosition(o,position,vmNow.objects);(hooks.moved||hooks.update)(o);};
  async function prepare(vm,o){
    vmNow=vm;const row={object:o,soft:null};rows.set(o.id,row);const p=enabledComponent(o,'SoftBody');if(!p)return row;const group=hooks.mesh(o.id);await group?.userData.ready;if(!group)throw Error(name(o)+': 메시가 아직 준비되지 않았어요.');
    const system=host.physics(vm);if(!system.space)throw Error('부드러운 물체에는 Rapier 물리가 필요해요.');await system.ready(3);group.updateWorldMatrix(true,false);const scale=group.getWorldScale(new Vector3()).toArray(),model=enabledComponent(o,'MeshRenderer')?.mesh||o.asset||'',key=JSON.stringify([model||[o.kind,o.pivot||''],scale,p.detail]);
    if(!meshes.has(key))meshes.set(key,withModelGeometry(group,model,hooks,root=>prepareSoftMesh(meshData(root),scale,p.detail),o));let mesh;try{mesh=await meshes.get(key);}catch(error){meshes.delete(key);throw Error(name(o)+': '+error.message);}
    row.group=group;row.settings={...p};row.soft=new SoftObject({object:o,group,mesh:{...mesh,materials:meshData(group).materials},space:system.space(3),physics:system,component:objectComponents(o).find(c=>c.type==='SoftBody'),settings:row.settings,moved});publish(o,row.soft.snapshot());return row;}
  const softOf=(a,binding,vm)=>{const o=host.target(a,binding,vm),soft=rows.get(o.id)?.soft;if(!soft)throw Error(name(o)+': '+(enabledComponent(o,'SoftBody')?'부드러운 물체가 아직 준비되지 않았어요.':'Soft Body 컴포넌트를 추가하세요.'));return soft;};
  return {services:{
    softBodyPush(a,{binding,vm}){const s=softOf(a,binding,vm);if(!vector(a.position)||!vector(a.impulse))throw Error('위치와 충격(N·s)을 확인하세요.');s.push({x:a.impulse[0],y:a.impulse[1],z:a.impulse[2]},{x:a.position[0],y:a.position[1],z:a.position[2]},range(a.radius,.001,1e5,'반경'));},
    softBodySet(a,{binding,vm}){const s=softOf(a,binding,vm);s.set({...s.settings,stiffness:range(a.stiffness,0,1,'단단함'),pressure:range(a.pressure,.2,3,'부풀기')});},
    async softBodyReset(a,{binding,vm}){const o=host.target(a,binding,vm);softOf(a,binding,vm).dispose();await prepare(vm,o);},
    softBodyState(a,{binding,vm}){const s=softOf(a,binding,vm).snapshot();return {volume:s.volume??1,size:s.max.map((v,k)=>v-s.min[k]),center:s.max.map((v,k)=>(v+s.min[k])/2),sleeping:s.sleeping};},
    softBodyBudget(a){if(!Number.isInteger(a.points)||a.points<0||a.points>100000)throw Error('점 수는 0–100000으로 적어 주세요.');budget=a.points;},
  },
  async step(vm,delta){
    vmNow=vm;for(const [id,row] of rows)if(vm.object(id)!==row.object||row.object.poolActive===false||row.group&&hooks.mesh(id)!==row.group){row.soft?.dispose();rows.delete(id);}
    const live=[];for(const o of owners(vm)){if(o.poolActive===false)continue;let row=rows.get(o.id);if(!row){try{row=await prepare(vm,o);}catch(error){publish(o,{error:error.message});console.error('부드러운 물체: '+error.message);continue;}}if(row.soft)live.push(row);}
    // Over the budget the farthest bodies stand still; order and distance decide, never the clock.
    const eye=hooks.camera?.()?.matrixWorld?.elements,far=row=>{const p=row.object.position;return eye?Math.hypot(p[0]-eye[12],p[1]-eye[13],p[2]-eye[14]):0;};let points=0;if(live.reduce((n,r)=>n+r.soft.mesh.particles.length,0)>budget)live.sort((a,b)=>far(a)-far(b));
    for(const row of live){const moving=row.soft.frozen||!row.soft.body.isSleeping(),count=row.soft.mesh.particles.length,fits=!moving||points+count<=budget;if(moving&&fits)points+=count;row.soft.freeze(!fits);if(fits)row.soft.before(delta);}
  },
  async late(vm){for(const row of rows.values())if(row.soft){row.soft.write();publish(row.object,row.soft.snapshot());}},
  dispose(){for(const row of rows.values())row.soft?.dispose();rows.clear();}
  };
}};
