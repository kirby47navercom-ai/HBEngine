// Connects water (and what else moves with the weather) to the renderer: the water mesh, and once a frame the numbers of
// the shader's Nature buffer (native/include/HBEngine/SceneNature.hpp). Nothing is sent while a scene has none of it.
import * as THREE from 'three';
import {touchMaterial,touchTransform} from './object-revision.js';
import {windAt,windPacket,windSources} from './wind.js';
import {nearestWaters,underwaterFog,waterAt,waterBodies,waterMesh,waterPacket} from './water.js';
const meshes=new WeakMap(),lastTimes=new WeakMap();
export function buildWater(object,group,own){
  const d=waterMesh(object),geometry=new THREE.BufferGeometry();for(const [name,values,size] of [['position',d.positions,3],['normal',d.normals,3],['uv',d.uvs,2],['uv1',d.uv1,2]])geometry.setAttribute(name,new THREE.Float32BufferAttribute(values,size));geometry.setIndex(d.index);
  // Transmission puts it after the opaque picture, which it bends and tints. Without the Direct3D 12 shader it is flat tinted glass.
  const material=new THREE.MeshPhysicalMaterial({color:0xffffff,roughness:.05,metalness:0,transmission:1,ior:1.333,side:THREE.DoubleSide});
  const mesh=new THREE.Mesh(geometry,material);mesh.userData.hbNature=[0,0,0,0];mesh.userData.objectId=object.id;mesh.userData.hbModelOverrides={castShadow:false};
  // The shader moves the vertices: the sphere has to hold the highest wave.
  geometry.computeBoundingSphere();geometry.boundingSphere.radius+=20;own(group,geometry);own(group,material);group.add(mesh);meshes.set(object,mesh);touchMaterial(material);
}
// Before the draw records are built: gives every water its number in the shader's list (0: too far away, drawn as plain glass).
export function prepareNature(scene,objects,renderer){
  const waters=waterBodies(objects),wind=windSources(objects),old=scene.userData.nature;if(renderer)renderer.hbWindAt=wind?at=>windAt(wind,at,scene.userData.nature.time):null;if(!waters.length&&!wind&&!old)return;const nature=scene.userData.nature={eye:old?.eye,time:old?.time||0,wind,waters:nearestWaters(waters,old?.eye||[0,0,0])};
  const slots=new Map(nature.waters.map((w,i)=>[w.object,i+1]));for(const w of waters){const n=meshes.get(w.object)?.userData,slot=slots.get(w.object)||0;if(n&&n.hbNature[0]!==slot){n.hbNature=[slot,0,0,0];touchTransform(w.object);}}
}
export function naturePacket(scene,camera,eye,time,lights,ambient){
  const nature=scene.userData.nature;if(!nature?.waters.length&&!nature?.wind)return {};
  // Previous positions (motion vectors) use the time this camera was drawn last; a paused or repeated picture has none.
  const before=lastTimes.get(camera)??time;lastTimes.set(camera,time);nature.time=time;const at=nature.eye=eye.toArray(),{waters}=nature,previous=time>=before&&time-before<.5?before:time;
  const surface=waterAt(waters,at,time),light=[0,1,2].map(i=>ambient[i]/Math.PI+lights.reduce((sum,l)=>sum+(l[3]===0?l[8+i]*l[11]*Math.max(0,l[5])/Math.PI:l[3]===3?l[8+i]*l[11]/Math.PI:0),0));
  return {values:[...windPacket(nature.wind,waters.length,at,time,previous),...waterPacket(waters,time,previous)],fog:surface?.depth>0?underwaterFog(surface,light):null};
}
