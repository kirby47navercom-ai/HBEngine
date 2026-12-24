// Draws crowds in the Direct3D 12 renderer: one mesh per look, level of detail and material, however many members there are.
// The host (native/desktop/CrowdRender.hpp) picks who is visible, at which detail and in which shadow, from the rows sent here.
import {BufferGeometry,Float32BufferAttribute,BufferAttribute,Mesh,MeshStandardMaterial,Color} from 'three';
import {crowdRowFloats} from './crowd-world.js';
let serial=0;
const materials=new Map(),geometries=new WeakMap();
function materialOf(part){
  if(part.plain){const m=part.material,key=[m.side,m.roughness,m.metalness,m.emissive?.getHex(),m.emissiveIntensity].join();let out=materials.get(key);if(!out)materials.set(key,out=new MeshStandardMaterial({name:'Crowd',vertexColors:true,roughness:m.roughness??1,metalness:m.metalness||0,side:m.side,emissive:m.emissive||new Color(0),emissiveIntensity:m.emissiveIntensity??1}));return out;}
  let out=materials.get(part.material.uuid);if(!out){out=part.material.clone();out.vertexColors=true;if(part.joints[0]>>>16<8)out.color?.set(1,1,1);materials.set(part.material.uuid,out);}return out;
}
function geometryOf(part){let g=geometries.get(part);if(!g){g=new BufferGeometry();g.setAttribute('position',new Float32BufferAttribute(part.position,3));g.setAttribute('normal',new Float32BufferAttribute(part.normal,3));g.setAttribute('uv',new Float32BufferAttribute(part.uv,2));g.setAttribute('color',new Float32BufferAttribute(part.color,4));g.setIndex(new BufferAttribute(part.index,1));geometries.set(part,g);}return g;}
export function crowdLookPacket(look){
  // After the frames: 17 rows per colour slot, first how many colours, then the colours.
  const colors=new Float32Array(8*17*4);look.slots.forEach((s,k)=>{colors[k*68]=s.colors.length;s.colors.forEach((c,i)=>new Color(c).toArray(colors,(k*17+1+i)*4));});const pose=new Float32Array(look.pose.length+colors.length);pose.set(look.pose);pose.set(colors,look.pose.length);
  const choices=crowdChoices(look);
  return {kind:'crowdLook',id:look.id,bones:look.bones,frames:look.frames,height:look.height,reach:look.reach,pose,choices:choices.map(c=>[c.group,c.index,c.count]),levels:look.lods.map(parts=>parts.map(p=>{const n=p.joints.length/4,out=new Uint32Array(n*8),weights=new Float32Array(out.buffer);for(let i=0;i<n;i++){out.set(p.joints.subarray(i*4,i*4+4),i*8);weights.set(p.weights.subarray(i*4,i*4+4),i*8+4);}return out;}))};
}
function crowdChoices(look){const out=[];for(const level of look.lods)for(const p of level)if(p.variant&&!out.some(c=>c.group===p.variant.group&&c.index===p.variant.index))out.push(p.variant);return out;}
// Rays need real triangles: a few frozen poses of the second detail level per clip stand in for the animated members.
function rayPackets(look){
  const poses=[],clips=[];for(const c of look.clips){const steps=c.speed>0?8:c.loop?3:5;clips.push([c.start,c.frames]);for(let k=0;k<steps;k++)poses.push(c.start+Math.min(c.frames,Math.round(c.frames*(c.loop?k/steps:k/(steps-1)))));}
  const out=[{kind:'crowdRayPoses',id:look.id,poses,clips}];look.lods[1].forEach((part,at)=>{if(part.variant&&part.variant.index)return;const n=part.position.length/3;poses.forEach((frame,k)=>{const v=new Float32Array(n*12);for(let i=0;i<n;i++){let x=0,y=0,z=0,a=0,b=0,c=0;const px=part.position[i*3],py=part.position[i*3+1],pz=part.position[i*3+2],qx=part.normal[i*3],qy=part.normal[i*3+1],qz=part.normal[i*3+2];
      for(let q=0;q<4;q++){const w=part.weights[i*4+q];if(!w)continue;const o=(frame*look.bones+(part.joints[i*4+q]&65535))*12,m=look.pose;x+=w*(m[o]*px+m[o+1]*py+m[o+2]*pz+m[o+3]);y+=w*(m[o+4]*px+m[o+5]*py+m[o+6]*pz+m[o+7]);z+=w*(m[o+8]*px+m[o+9]*py+m[o+10]*pz+m[o+11]);a+=w*(m[o]*qx+m[o+1]*qy+m[o+2]*qz);b+=w*(m[o+4]*qx+m[o+5]*qy+m[o+6]*qz);c+=w*(m[o+8]*qx+m[o+9]*qy+m[o+10]*qz);}
      const l=Math.hypot(a,b,c)||1,slot=part.joints[i*4]>>>16,tint=slot<8?new Color(look.slots[slot].colors[0]):null;v.set([x,y,z,a/l,b/l,c/l,part.uv[i*2],part.uv[i*2+1],tint?tint.r:part.color[i*4],tint?tint.g:part.color[i*4+1],tint?tint.b:part.color[i*4+2],1],i*12);}
      out.push({kind:'mesh',id:look.id+':ray'+at+':'+k,vertexBytes:v,indexBytes:part.index});});});return out;
}
export class CrowdRendering {
  constructor({world,renderer}){Object.assign(this,{world,renderer,crowds:new Map(),looks:new Map(),rays:new Set(),error:renderer.hbCrowds?.supported?'':'군중은 Direct3D 12 그래픽에서만 보여요. 움직임과 판정은 그대로 동작해요.'});}
  // rows: [{id,world,looks,settings,shadow,layers}] of this frame, the crowds of vm.crowds.
  sync(rows=[]){
    const host=this.renderer.hbCrowds;if(this.error)return;const live=new Set(rows.map(r=>r.world));
    for(const [key,c] of this.crowds)if(!live.has(key)){for(const m of c.meshes)m.removeFromParent();host.queue({kind:'crowdRemove',id:c.id});this.crowds.delete(key);}
    for(const row of rows){
      for(const look of row.looks){if(!this.looks.has(look.id)){this.looks.set(look.id,look);host.queue(crowdLookPacket(look));}if(host.rayTraced&&!this.rays.has(look.id)){this.rays.add(look.id);for(const p of rayPackets(look))host.queue(p);}}
      let c=this.crowds.get(row.world);if(!c){c={id:'crowd-'+(++serial),meshes:[],rows:new Float32Array(row.world.capacity*crowdRowFloats)};this.crowds.set(row.world,c);
        row.looks.forEach((look,at)=>{const choices=crowdChoices(look);look.lods.forEach((parts,level)=>parts.forEach((part,k)=>{const mesh=new Mesh(geometryOf(part),materialOf(part));mesh.frustumCulled=false;mesh.matrixAutoUpdate=false;mesh.receiveShadow=true;mesh.name='Crowd';
          mesh.userData.hbCrowd={crowd:c.id,look:at,level,part:k,choice:part.variant?1+choices.findIndex(v=>v.group===part.variant.group&&v.index===part.variant.index):0,...(level===1&&!part.variant?.index?{rayMesh:look.id+':ray'+k}:{})};c.meshes.push(mesh);this.world.add(mesh);}));});}
      for(const m of c.meshes)m.castShadow=row.shadow!==false&&m.userData.hbCrowd.level>0;
      const count=row.world.pack(c.rows);if(count)host.queue({kind:'crowd',id:c.id,looks:row.looks.map(l=>l.id),settings:row.settings,rows:c.rows.slice(0,count*crowdRowFloats)});
    }
  }
  stats(){return this.error?{error:this.error}:this.renderer.hbCrowds.stats();}
  dispose(){for(const c of this.crowds.values()){for(const m of c.meshes)m.removeFromParent();this.renderer.hbCrowds.queue({kind:'crowdRemove',id:c.id});}for(const id of this.looks.keys())this.renderer.hbCrowds.queue({kind:'crowdRemove',id});this.crowds.clear();this.looks.clear();this.rays.clear();}
}
