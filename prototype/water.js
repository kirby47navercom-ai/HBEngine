// Water shared by the renderer packet, the visual mesh and the gameplay nodes. The surface is one sum of Gerstner waves;
// native/include/HBEngine/SceneNature.hpp repeats hbWaterWave with the numbers of waterPacket, so a height asked here is
// the height drawn at the same time. Only sine waves of the seed and the time: the same input always gives the same water.
import {Quaternion,Vector3} from 'three';
import {componentDefaultValues,enabledComponent} from './scene-components.js';
import {objectsWhere} from './object-revision.js';
import {sceneWorldMatrix} from './scene-runtime.js';
import {splineCurve} from './spline-curve.js';
export const maxWaters=16,waveCount=8,waterGridCells=192;
const TAU=Math.PI*2,rad=Math.PI/180,clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),oceanHalf=10000;
export function seedRandom(seed){let a=seed|0;return ()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};}
export function waterWaves({waveHeight,waveLength,waveDirection,waveSpread,waveSpeed,choppiness,seed}){
  const random=seedRandom(seed),waves=[];let total=0,steep=0;
  for(let i=0;i<waveCount;i++){const length=waveLength*.72**i*(.9+.2*random()),angle=(waveDirection+(random()-.5)*waveSpread*(.3+.7*i/(waveCount-1)))*rad,k=TAU/length;
    waves.push({x:Math.cos(angle),z:Math.sin(angle),k,amplitude:length**1.2,speed:Math.sqrt(9.81*k)*waveSpeed,phase:random()*TAU});total+=waves[i].amplitude;}
  for(const w of waves){w.amplitude*=waveHeight/2/total;steep+=w.k*w.amplitude;}
  // Below 1 the surface never folds over itself, so every point has exactly one height.
  const q=choppiness*Math.min(1,.9/Math.max(steep,1e-9));for(const w of waves)w.push=w.amplitude*q;return waves;
}
const waveSets=new WeakMap(),rivers=new WeakMap(),waveKeys=['waveHeight','waveLength','waveDirection','waveSpread','waveSpeed','choppiness','seed'];
const cached=(map,o,key,make)=>{let row=map.get(o);if(row?.key!==key)map.set(o,row={key,value:make()});return row.value;};
const shown=(o,byId)=>{const seen=new Set();for(let at=o;at;at=byId(at.parentId||at.parent)){if(seen.has(at.id)||at.visible===false||at.poolActive===false)return false;seen.add(at.id);}return true;};
// Water bodies of a scene in world space. The surface is at the object's height; the object's tilt is ignored (water is level).
export function waterBodies(objects){
  const list=objects?.length?objectsWhere(objects,'waterBodies',o=>!!o.components?.some(c=>c.type==='WaterBody')):[];if(!list.length)return [];
  const out=[],byId=id=>id?objects.find(o=>o.id===id):null,position=new Vector3(),turn=new Quaternion(),scale=new Vector3(),side=new Vector3();
  for(const o of list){const c=enabledComponent(o,'WaterBody');if(!c||!shown(o,byId))continue;const p={...componentDefaultValues('WaterBody'),...c},matrix=sceneWorldMatrix(o,objects);matrix.decompose(position,turn,scale);side.set(1,0,0).applyQuaternion(turn);const yaw=Math.atan2(-side.z,side.x);
    const body={object:o,id:o.id,p,center:position.toArray(),axis:[Math.cos(yaw),Math.sin(yaw)],width:p.width*Math.abs(scale.x),half:p.shape==='ocean'?[oceanHalf,oceanHalf]:[Math.max(.01,Math.abs(p.width*scale.x)/2),Math.max(.01,Math.abs(p.length*scale.z)/2)],waves:cached(waveSets,o,waveKeys.map(k=>p[k]).join(),()=>waterWaves(p))};
    if(p.shape==='river'){const spline=enabledComponent(o,'Spline');if(!spline)continue;body.river=cached(rivers,o,JSON.stringify([spline.points,spline.mode,spline.closed])+matrix.elements.join(),()=>splineCurve(spline.points.map(v=>new Vector3(...v).applyMatrix4(matrix).toArray()),spline));}
    out.push(body);}
  return out;
}
// Displacement of the resting point (x, z): sideways and up.
function displaced(list,x,z,time){let dx=0,dy=0,dz=0;for(const w of list){const a=w.k*(w.x*x+w.z*z)-w.speed*time+w.phase,c=Math.cos(a)*w.push;dx+=w.x*c;dz+=w.z*c;dy+=w.amplitude*Math.sin(a);}return [dx,dy,dz];}
// Surface at a world (x, z), or null outside this body: height, normal and current (m/s).
export function waterSurface(body,x,z,time){
  let level=body.center[1],flow;const {p}=body;
  if(body.river){const s=nearestAcross(body.river,x,z);if(s.gap>body.width/2)return null;level=s.height;flow=s.direction.map(v=>v*p.flowSpeed);}
  else{const dx=x-body.center[0],dz=z-body.center[2],[c,s]=body.axis;if(Math.abs(dx*c-dz*s)>body.half[0]||Math.abs(dx*s+dz*c)>body.half[1])return null;const a=p.waveDirection*rad;flow=[Math.cos(a)*p.flowSpeed,0,Math.sin(a)*p.flowSpeed];}
  let rx=x,rz=z,at;for(let i=0;i<12;i++){at=displaced(body.waves,rx,rz,time);const ex=x-at[0]-rx,ez=z-at[2]-rz;rx+=ex;rz+=ez;if(Math.abs(ex)+Math.abs(ez)<1e-5)break;}
  at=displaced(body.waves,rx,rz,time);let nx=0,ny=1,nz=0;for(const w of body.waves){const a=w.k*(w.x*rx+w.z*rz)-w.speed*time+w.phase,c=w.k*w.amplitude*Math.cos(a);nx-=w.x*c;nz-=w.z*c;ny-=w.k*w.push*Math.sin(a);}
  const size=Math.hypot(nx,ny,nz);return {body,height:level+at[1],level,normal:[nx/size,ny/size,nz/size],flow};
}
// Closest point of a river's middle line seen from above. ponytail: walks every step of the curve; add a grid when rivers get kilometres long.
function nearestAcross(curve,x,z){const v=curve.vertices;let best=Infinity,index=0,at=0;for(let i=0;i<v.length-1;i++){const ax=v[i][0],az=v[i][2],ex=v[i+1][0]-ax,ez=v[i+1][2]-az,l=ex*ex+ez*ez,t=l>0?clamp(((x-ax)*ex+(z-az)*ez)/l,0,1):0,gx=x-ax-ex*t,gz=z-az-ez*t,g=gx*gx+gz*gz;if(g<best){best=g;index=i;at=t;}}
  const a=v[index],b=v[index+1],e=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],size=Math.hypot(...e)||1;return {gap:Math.sqrt(best),height:a[1]+e[1]*at,direction:e.map(k=>k/size)};}
// The water at a world position: the highest surface whose water is not completely above it. depth > 0 means under water.
export function waterAt(bodies,position,time){let best=null;for(const body of bodies){const s=waterSurface(body,position[0],position[2],time);if(s&&position[1]>=s.level-body.p.depth&&(!best||s.height>best.height))best=s;}return best&&{...best,depth:best.height-position[1]};}
const wrap=v=>v-Math.floor(v/TAU)*TAU,lost=v=>-Math.log(clamp(v,.02,.98));
// Numbers of the shader's HBWater records, in the order of `bodies` (nearest first, at most maxWaters).
export function waterPacket(bodies,now,before){
  return bodies.flatMap(b=>{const p=b.p,near=half=>clamp(Math.max(.05,p.waveLength/12)*waterGridCells/2/half,0,1);
    return [...b.center,b.river?1:0,...b.axis,...b.half,near(b.half[0]),near(b.half[1]),p.foamWidth,p.foam,...p.deepColor.slice(0,3),p.refraction,...p.shallowColor.slice(0,3).map(v=>lost(v)/Math.max(.01,p.clarity)),p.roughness,p.flowSpeed,p.ripples,riverStep(p),0,
      ...b.waves.flatMap(w=>[w.x,w.z,w.k,w.amplitude]),...b.waves.flatMap(w=>[wrap(w.phase-w.speed*now),wrap(w.phase-w.speed*before),w.push,0])];});
}
export const nearestWaters=(bodies,eye)=>bodies.length<=maxWaters?bodies:[...bodies].sort((a,b)=>gapTo(a,eye)-gapTo(b,eye)).slice(0,maxWaters);
const gapTo=(b,eye)=>b.river?nearestAcross(b.river,eye[0],eye[2]).gap:Math.hypot(Math.max(0,Math.abs(eye[0]-b.center[0])-Math.max(...b.half)),Math.max(0,Math.abs(eye[2]-b.center[2])-Math.max(...b.half)));
// Fog that replaces the scene's fog while the camera is under water. light: what reaches the surface (linear RGB).
export function underwaterFog(surface,light){const {p}=surface.body;return {color:p.deepColor.slice(0,3).map((v,i)=>v*light[i]),density:p.shallowColor.slice(0,3).reduce((s,v)=>s+lost(v),0)/3/Math.max(.01,p.clarity)};}
const riverStep=p=>clamp(Math.min(p.width/8,p.waveLength/6),.1,4);
// Local-space mesh: lakes and seas are one unit grid the shader spreads around the camera; rivers follow their curve,
// with the flow direction in the normals and (across, along) metres in uv1.
export function waterMesh(object){
  const c=enabledComponent(object,'WaterBody'),p={...componentDefaultValues('WaterBody'),...c},positions=[],uvs=[],uv1=[],normals=[],index=[];let columns=waterGridCells,rows=waterGridCells;
  if(p.shape==='river'){const spline=enabledComponent(object,'Spline');if(!spline)throw Error((object.name||object.id)+': 강에는 활성화된 Spline 컴포넌트를 추가하세요.');
    const curve=splineCurve(spline.points,spline),step=riverStep(p);rows=clamp(Math.ceil(curve.length/step),1,4000);columns=clamp(Math.ceil(p.width/step),2,64);
    for(let r=0;r<=rows;r++){const along=curve.length*r/rows,s=curve.sample(curve.closed&&r===rows?0:along),d=s.direction,l=Math.hypot(d[0],d[2])||1,x=-d[2]/l,z=d[0]/l;for(let k=0;k<=columns;k++){const a=(k/columns-.5)*p.width;positions.push(s.position[0]+x*a,s.position[1],s.position[2]+z*a);normals.push(...d);uvs.push(k/columns,r/rows);uv1.push(a,along);}}
  }else{const half=p.shape==='ocean'?[oceanHalf,oceanHalf]:[p.width/2,p.length/2];for(let r=0;r<=rows;r++)for(let k=0;k<=columns;k++){positions.push((k/columns*2-1)*half[0],0,(r/rows*2-1)*half[1]);normals.push(0,1,0);uvs.push(k/columns,r/rows);uv1.push(0,0);}}
  for(let r=0;r<rows;r++)for(let k=0;k<columns;k++){const a=r*(columns+1)+k,b=a+1,d=a+columns+1,e=d+1;index.push(...(p.shape==='river'?[a,b,d,b,e,d]:[a,d,b,b,d,e]));}
  return {positions,normals,uvs,uv1,index};
}
