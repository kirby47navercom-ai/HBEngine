// Volumetric fog data shared by the renderer packet and the gameplay nodes: the height fog's volumetric settings and the
// Local Fog Volume components. Sizes in metres, density = part of the light lost per metre.
import {Matrix4,Vector3} from 'three';
import {componentDefaultValues,objectComponents} from './scene-components.js';
import {objectsWhere} from './object-revision.js';
import {sceneWorldMatrix} from './scene-runtime.js';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),finite=(v,fallback)=>Number.isFinite(v)?v:fallback;
export const maxFogVolumes=32;
const visible=(o,objects)=>{const seen=new Set();for(let at=o;at;at=(at.parentId||at.parent)?objects.find(p=>p.id===(at.parentId||at.parent)):null){if(seen.has(at.id)||at.visible===false||at.poolActive===false)return false;seen.add(at.id);}return true;};
// Enabled volumes in world space: rows turn a world position into the volume's own -1..1 space.
export function localFogVolumes(objects){
  const out=[],list=objects?.length?objectsWhere(objects,'localFog',o=>!!o.components?.some(c=>c.type==='LocalFogVolume')):[];if(!list.length)return out;
  for(const o of list){if(!visible(o,objects))continue;for(const c of objectComponents(o)){if(c.type!=='LocalFogVolume')continue;const p={...componentDefaultValues('LocalFogVolume'),...c.properties};if(p.enabled===false||!(p.density>0))continue;
    const world=sceneWorldMatrix(o,objects),half=p.size.map(v=>Math.max(.005,v/2)),inverse=world.clone().scale(new Vector3(...half));if(!(Math.abs(inverse.determinant())>1e-12))continue;const e=inverse.invert().elements,height=half[1]*new Vector3().setFromMatrixColumn(world,1).length();
    out.push({object:o.id,center:new Vector3().setFromMatrixPosition(world).toArray(),rows:[[e[0],e[4],e[8],e[12]],[e[1],e[5],e[9],e[13]],[e[2],e[6],e[10],e[14]]],sphere:p.shape==='sphere',density:p.density,color:p.color.slice(0,3).map(v=>v*p.brightness),edge:p.edgeFade,falloff:p.heightFalloff*height,scattering:p.lightScattering});}}
  return out;
}
const grids={low:[24,40],medium:[16,48],high:[12,64],epic:[10,80]};
export const usesVolumetricFog=environment=>!!(environment?.fog?.volumetric&&environment.fog.density>0||environment?.fogVolumes?.length);
// Settings of the native renderer's fog pass (VolumetricFog.hpp), or null when nothing needs it.
export function volumetricFogPacket(environment,quality,eye,origin=[0,0,0]){
  if(!usesVolumetricFog(environment))return null;const fog=environment.fog,global=!!(fog?.volumetric&&fog.density>0),[cell,slices]=grids[quality]||grids.epic,far=v=>v.center.reduce((sum,x,i)=>sum+(x-origin[i]-eye.getComponent(i))**2,0);
  const volumes=environment.fogVolumes.length>maxFogVolumes?[...environment.fogVolumes].sort((a,b)=>far(a)-far(b)).slice(0,maxFogVolumes):environment.fogVolumes;
  return {cell,slices,distance:clamp(finite(fog?.volumetricDistance,100),1,10000),anisotropy:clamp(finite(fog?.anisotropy,.3),-.9,.9),scattering:clamp(finite(fog?.lightScattering,1),0,1000),global,volumes:volumes.map(v=>[...v.rows.flatMap(r=>[r[0],r[1],r[2],r[3]+r[0]*origin[0]+r[1]*origin[1]+r[2]*origin[2]]),...v.color,v.density,v.sphere?1:0,v.edge,v.falloff,v.scattering])};
}
const smooth=v=>{v=clamp(v,0,1);return v*v*(3-2*v);};
export function fogVolumeDensity(v,at){const q=v.rows.map(r=>r[0]*at[0]+r[1]*at[1]+r[2]*at[2]+r[3]),edge=1-(v.sphere?Math.hypot(...q):Math.max(...q.map(Math.abs)));return edge<=0?0:v.density*smooth(edge/Math.max(v.edge,1e-3))*Math.exp(-v.falloff*(q[1]+1));}
// Optical depth of one volume between two points: only the part of the line inside the volume is sampled.
export function fogVolumeDepth(v,a,b){
  const at=p=>v.rows.map(r=>r[0]*p[0]+r[1]*p[1]+r[2]*p[2]+r[3]),q=at(a),d=at(b).map((x,i)=>x-q[i]);let t0=0,t1=1;
  for(let i=0;i<3;i++){if(Math.abs(d[i])<1e-12){if(Math.abs(q[i])>=1)return 0;continue;}const x=(-1-q[i])/d[i],y=(1-q[i])/d[i];t0=Math.max(t0,Math.min(x,y));t1=Math.min(t1,Math.max(x,y));}
  if(t1<=t0)return 0;const length=Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2])*(t1-t0),n=32;let sum=0;for(let i=0;i<n;i++){const t=t0+(t1-t0)*(i+.5)/n;sum+=fogVolumeDensity(v,a.map((x,k)=>x+(b[k]-x)*t));}return sum*length/n;
}
