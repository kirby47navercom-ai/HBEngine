import {Euler,Matrix4,Quaternion,Vector3} from 'three';
import {componentDefaultValues,enabledComponent,objectComponents,objectsWith} from '../scene-components.js';
import {sceneWorldMatrix} from '../scene-runtime.js';
import {directionRotation,splineCurve,splinePlacements} from '../spline-curve.js';

const rad=Math.PI/180;
export const runtime={id:'spline',create(host){
  const curves=new WeakMap(),followers=new WeakMap();
  const component=(o,type,label)=>{const c=enabledComponent(o,type);if(!c)throw Error((o.name||o.id)+': 활성화된 '+label+' 컴포넌트를 추가하세요.');return c;};
  // World-space curve, rebuilt only when the points, options or world matrix changed. Points may be edited in place.
  const curveOf=(o,vm)=>{const p=component(o,'Spline','Spline'),matrix=sceneWorldMatrix(o,vm.objects),key=JSON.stringify([p.points,p.mode,p.closed])+matrix.elements.join();let row=curves.get(o);
    if(row?.key!==key){row={key,points:p.points.map(v=>new Vector3(...v).applyMatrix4(matrix).toArray())};row.curve=splineCurve(row.points,p);curves.set(o,row);}return row;};
  const pose=(s,mode='path')=>({position:s.position,direction:s.direction,rotation:directionRotation(s.direction,mode)});
  const editPoints=(o,vm,edit)=>{component(o,'Spline','Spline');const properties=objectComponents(o).find(c=>c.type==='Spline'&&c.properties?.enabled!==false).properties,points=structuredClone(properties.points??componentDefaultValues('Spline').points),inverse=sceneWorldMatrix(o,vm.objects).clone().invert();
    edit(points,v=>{if(!Array.isArray(v)||v.length!==3||!v.every(Number.isFinite))throw Error('점의 위치를 확인하세요.');return new Vector3(...v).applyMatrix4(inverse).toArray();});splineCurve(points);properties.points=points;return host.hooks.update?.(o);};
  const indexOf=(index,points)=>{if(!Number.isInteger(index)||index<0||index>=points.length)throw Error('스플라인 점 번호는 0~'+(points.length-1)+'이에요.');return index;};
  const pathOf=(o,p,vm)=>{const id=followers.get(o)?.spline||p.spline,path=id&&vm.object(id);if(!path)throw Error((o.name||o.id)+': Spline Movement의 경로 오브젝트를 고르세요.');if(path===o)throw Error((o.name||o.id)+': 경로는 다른 오브젝트의 Spline이어야 해요.');return path;};
  const follower=(o,p)=>{let s=followers.get(o);if(!s)followers.set(o,s={spline:'',distance:p.startDistance,moving:p.playOnStart,sign:1});return s;};
  const movementOf=(a,binding,vm)=>{const o=host.target(a,binding,vm),p=component(o,'SplineMovement','Spline Movement');return {o,p,state:follower(o,p)};};
  const place=(o,p,curve,distance,vm)=>{const s=curve.sample(distance);host.setSceneWorldPosition(o,s.position,vm.objects);
    if(p.orient!=='none'){const q=new Quaternion().setFromEuler(new Euler(...directionRotation(s.direction,p.orient).map(v=>v*rad))),parentId=o.parentId||o.parent,parent=parentId&&vm.object(parentId);if(parent)q.premultiply(new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(sceneWorldMatrix(parent,vm.objects))).invert());o.rotation=new Euler().setFromQuaternion(q).toArray().slice(0,3).map(v=>v/rad);}
    (host.hooks.moved||host.hooks.update)?.(o);};
  const follow=async(o,p,vm,delta)=>{
    const s=follower(o,p);if(!s.moving||!p.speed)return;const {curve}=curveOf(pathOf(o,p,vm),vm),ends=[];if(!(curve.length>0))return;
    let left=Math.abs(p.speed)*delta;
    // Whole laps only repeat the same ends: skip all but the last two so a huge step stays cheap.
    const lap=curve.length*2;if(left>lap*2)left=left%lap+lap;
    s.distance=Math.min(curve.length,Math.max(0,s.distance));
    while(left>0){const sign=Math.sign(p.speed)*s.sign,room=sign>0?curve.length-s.distance:s.distance;
      if(left<room){s.distance+=sign*left;break;}
      left-=room;s.distance=sign>0?curve.length:0;if(room>0||p.mode!=='loop')ends.push(sign<0);
      if(p.mode==='once'){s.moving=false;break;}
      if(p.mode==='pingpong')s.sign*=-1;else s.distance=sign>0?0:curve.length;}
    place(o,p,curve,s.distance,vm);
    for(const atStart of ends)for(const binding of vm.bindings.filter(b=>b.self===o.id))await vm.emit(binding,'onSplineEnd',{atStart});
  };
  return {services:{
    splineLength(a,{binding,vm}){const {curve,points}=curveOf(host.target(a,binding,vm),vm);return {return:curve.length,points:points.length};},
    splineAtDistance(a,{binding,vm}){return pose(curveOf(host.target(a,binding,vm),vm).curve.sample(a.distance));},
    splineAtProgress(a,{binding,vm}){const {curve}=curveOf(host.target(a,binding,vm),vm),t=Math.min(1,Math.max(0,a.progress));return pose(curve.sample(t*curve.length));},
    splineNearest(a,{binding,vm}){const s=curveOf(host.target(a,binding,vm),vm).curve.nearest(a.point);return {distance:s.distance,...pose(s),gap:s.gap};},
    splineGetPoint(a,{binding,vm}){const {curve,points}=curveOf(host.target(a,binding,vm),vm),i=indexOf(a.index,points);return {position:[...points[i]],distance:curve.pointDistance(i)};},
    async splineSetPoint(a,{binding,vm}){await editPoints(host.target(a,binding,vm),vm,(points,local)=>{points[indexOf(a.index,points)]=local(a.position);});},
    async splineAddPoint(a,{binding,vm}){await editPoints(host.target(a,binding,vm),vm,(points,local)=>{points.splice(a.index===-1||a.index===points.length?points.length:indexOf(a.index,points),0,local(a.position));});},
    async splineRemovePoint(a,{binding,vm}){await editPoints(host.target(a,binding,vm),vm,points=>{indexOf(a.index,points);if(points.length<=2)throw Error('스플라인에는 점이 2개 이상 필요해요.');points.splice(a.index,1);});},
    splineMoveStart(a,{binding,vm}){const {o,p,state}=movementOf(a,binding,vm);if(a.spline){const path=host.target(a,binding,vm,'spline');component(path,'Spline','Spline');Object.assign(state,{spline:path.id,distance:p.startDistance,sign:1});}
      // Starting again at the end it stopped at runs the path from the other end.
      else if(p.mode==='once'&&!state.moving&&p.speed){const length=curveOf(pathOf(o,p,vm),vm).curve.length;if(p.speed>0&&state.distance>=length)state.distance=0;else if(p.speed<0&&state.distance<=0)state.distance=length;}
      pathOf(o,p,vm);state.moving=true;},
    splineMoveStop(a,{binding,vm}){movementOf(a,binding,vm).state.moving=false;},
    splineMoveSet(a,{binding,vm}){const {o,p,state}=movementOf(a,binding,vm),{curve}=curveOf(pathOf(o,p,vm),vm);if(!Number.isFinite(a.distance))throw Error('경로 거리를 확인하세요.');state.distance=curve.sample(a.distance).distance;place(o,p,curve,state.distance,vm);},
    splineMoveState(a,{binding,vm}){const {o,p,state}=movementOf(a,binding,vm),length=curveOf(pathOf(o,p,vm),vm).curve.length;return {moving:state.moving,distance:state.distance,progress:length>0?state.distance/length:0,backward:p.speed*state.sign<0};},
    splineMeshInfo(a,{binding,vm}){const o=host.target(a,binding,vm),rows=splinePlacements(component(o,'Spline','Spline'),component(o,'SplineMesh','Spline Mesh'));if(!rows.length)return {count:0,position:[0,0,0],rotation:[0,0,0]};return {count:rows.length,...rows[indexOf(a.index,rows)]};}},
  async step(vm,delta){
    if(!(delta>0))return;
    for(const o of objectsWith(vm.objects,'SplineMovement','Spline')){if(o.poolActive===false){followers.delete(o);continue;}if(!o.components)continue;
      const p=enabledComponent(o,'SplineMovement');if(p)await follow(o,p,vm,delta);
      const s=enabledComponent(o,'Spline');if(s?.debugDraw&&host.hooks.debugDraw){const {curve,points}=curveOf(o,vm),v=curve.vertices,skip=Math.max(1,Math.ceil((v.length-1)/256));for(let i=0;i<v.length-1;i+=skip)host.hooks.debugDraw({shape:'line',start:v[i],end:v[Math.min(v.length-1,i+skip)],color:[1,.85,.2],duration:0},vm);
        for(const center of points.slice(0,64))host.hooks.debugDraw({shape:'box',center,extent:[.06,.06,.06],color:[1,.5,.1],duration:0},vm);}
    }
  }};
}};
