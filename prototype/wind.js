// Wind shared by the renderer packet, particles, cloth and the gameplay nodes. hbWindAt in
// native/include/HBEngine/SceneNature.hpp repeats windAt with the numbers of windPacket, so foliage leans the way the
// nodes say. Gusts are sine waves of the seed and the time only: the same input always gives the same wind.
import {Box3,Matrix4,Vector3} from 'three';
import {componentDefaultValues,enabledComponent} from './scene-components.js';
import {objectsWhere} from './object-revision.js';
import {sceneWorldMatrix} from './scene-runtime.js';
import {seedRandom} from './water.js';
export const maxWindVolumes=8;
const TAU=Math.PI*2,parts=[[1,.35,.5,1],[2.3,-.9,.3,1.7],[4.7,1.6,.2,2.9]],clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),smooth=v=>{v=clamp(v,0,1);return v*v*(3-2*v);};
const shown=(o,objects)=>{const seen=new Set();for(let at=o;at;at=(at.parentId||at.parent)?objects.find(p=>p.id===(at.parentId||at.parent)):null){if(seen.has(at.id)||at.visible===false||at.poolActive===false)return false;seen.add(at.id);}return true;};
// The scene wind (first enabled Wind whose shape is global) and the local ones, or null without any.
export function windSources(objects){
  const list=objects?.length?objectsWhere(objects,'wind',o=>!!o.components?.some(c=>c.type==='Wind')):[];if(!list.length)return null;let global=null;const volumes=[];
  for(const o of list){const c=enabledComponent(o,'Wind');if(!c||!shown(o,objects))continue;const p={...componentDefaultValues('Wind'),...c},world=sceneWorldMatrix(o,objects),direction=new Vector3(...p.direction).transformDirection(world),random=seedRandom(p.seed);
    const wind={id:o.id,p,strength:p.strength,direction:direction.lengthSq()>0?direction.toArray():[1,0,0],k:TAU/p.gustLength,phases:parts.map(()=>random()*TAU),turns:parts.map(v=>TAU/p.gustTime*v[3])};
    if(p.shape==='global'){global??=wind;continue;}
    const inverse=world.clone().scale(new Vector3(...p.size.map(v=>Math.max(.005,v/2))));if(!(Math.abs(inverse.determinant())>1e-12))continue;const e=inverse.invert().elements;wind.center=new Vector3().setFromMatrixPosition(world).toArray();wind.rows=[[e[0],e[4],e[8],e[12]],[e[1],e[5],e[9],e[13]],[e[2],e[6],e[10],e[14]]];volumes.push(wind);}
  return global||volumes.length?{global,volumes}:null;
}
const phases=(w,time)=>w.phases.map((v,i)=>v-w.turns[i]*time);
// Strength factor of a local wind: its gusts reach the whole volume at once.
const pulse=(w,time)=>Math.max(0,1+w.p.gusts*phases(w,time).reduce((sum,v,i)=>sum+parts[i][2]*Math.sin(v),0));
// Wind velocity (m/s) at a world position.
export function windAt(sources,position,time){
  const out=[0,0,0];if(!sources)return out;const g=sources.global;
  if(g){const d=g.direction,along=(d[0]*position[0]+d[1]*position[1]+d[2]*position[2])*g.k,across=(position[2]*d[0]-position[0]*d[2])*g.k,gust=phases(g,time).reduce((sum,v,i)=>sum+parts[i][2]*Math.sin(along*parts[i][0]+across*parts[i][1]+v),0),speed=g.strength*Math.max(0,1+g.p.gusts*gust);for(let i=0;i<3;i++)out[i]=d[i]*speed;}
  for(const w of sources.volumes){const q=w.rows.map(r=>r[0]*position[0]+r[1]*position[1]+r[2]*position[2]+r[3]),edge=1-(w.p.shape==='sphere'?Math.hypot(...q):Math.max(...q.map(Math.abs)));if(edge<=0)continue;
    const speed=w.strength*smooth(edge/Math.max(w.p.edgeFade,1e-3))*pulse(w,time);let d=w.direction;if(w.p.radial){d=position.map((v,i)=>v-w.center[i]);const l=Math.max(1e-3,Math.hypot(...d));d=d.map(v=>v/l);}for(let i=0;i<3;i++)out[i]+=d[i]*speed;}
  return out;
}
const wrap=v=>v-Math.floor(v/TAU)*TAU;
// The 44 float4 before the waters in the shader's Nature buffer. waters: how many of them follow.
export function windPacket(sources,waters,eye,now,before){
  const g=sources?.global,far=w=>w.center.reduce((sum,v,i)=>sum+(v-eye[i])**2,0),volumes=(sources?.volumes||[]).slice().sort((a,b)=>far(a)-far(b)).slice(0,maxWindVolumes),values=[waters,volumes.length,wrap(now*7),wrap(before*7)];
  values.push(...(g?[...g.direction,g.strength,...phases(g,now).map(wrap),g.k,...phases(g,before).map(wrap),g.p.gusts]:new Array(12).fill(0)));
  for(const w of volumes)values.push(...w.rows.flat(),...(w.p.radial?w.center:w.direction.map(v=>v*w.strength)),w.p.radial?w.strength:0,Math.max(w.p.edgeFade,1e-3),w.p.shape==='sphere'?1:0,pulse(w,now),pulse(w,before));
  while(values.length<176)values.push(0);return values;
}
// How a mesh leans: hbNature=[water, flexibility, flutter, height] and hbNatureRoot=[ground point, 0], both in the mesh's
// own space. root holds the whole plant, so a separate leaf mesh bends together with its trunk.
export function markSway(meshes,root,{flexibility=1,flutter=.4}={}){
  root.updateMatrixWorld(true);const inverse=root.matrixWorld.clone().invert(),box=new Box3(),local=new Matrix4(),part=new Box3(),scale=new Vector3();
  for(const {source} of meshes){source.geometry.boundingBox??source.geometry.computeBoundingBox();box.union(part.copy(source.geometry.boundingBox).applyMatrix4(local.multiplyMatrices(inverse,source.matrixWorld)));}
  if(box.isEmpty())return;const ground=new Vector3((box.min.x+box.max.x)/2,box.min.y,(box.min.z+box.max.z)/2),height=Math.max(1e-3,box.max.y-box.min.y);
  for(const {source,mesh} of meshes){local.multiplyMatrices(inverse,source.matrixWorld);local.decompose(new Vector3(),source.quaternion.clone(),scale);
    mesh.userData.hbNature=[0,flexibility,flutter,height/Math.max(1e-6,Math.cbrt(Math.abs(scale.x*scale.y*scale.z)))];mesh.userData.hbNatureRoot=[...ground.clone().applyMatrix4(local.invert()).toArray(),0];}
}
// Wind Response of an object: its own meshes lean; on foliage it changes (0 turns off) the default sway.
export function swayObject(object,group){
  const c=enabledComponent(object,'WindResponse');if(!c)return;const p={...componentDefaultValues('WindResponse'),...c},plain=[];
  group.traverse(node=>{if(!node.isMesh||node.userData.editorHelper||node.userData.sprite||node.userData.objectId!==undefined&&node.userData.objectId!==object.id)return;if(node.userData.hbNatureRoot)node.userData.hbNature=[0,p.flexibility,p.flutter,node.userData.hbNature[3]];else if(!node.userData.hbNature)plain.push({source:node,mesh:node});});
  if(plain.length)markSway(plain,group,p);
}
