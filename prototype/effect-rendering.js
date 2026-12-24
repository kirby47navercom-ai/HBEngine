// Hands running visual effects (vfx-world.js) to the Direct3D 12 renderer: one GPU effect per instance, one draw per output.
// Owns meshes, textures and surface samples; scenes without effects do nothing here.
import {BufferGeometry,Float32BufferAttribute,Matrix4,Mesh,MeshBasicMaterial,Vector3,BoxGeometry,IcosahedronGeometry} from 'three';
import {packValues} from './vfx-graph.js';
import {sortSource} from './vfx-shader.js';

const base64=array=>Buffer.from(array.buffer,array.byteOffset,array.byteLength).toString('base64'),noGeometry=new BufferGeometry(),surfacePoints=4096;
// Position, normal, uv per vertex and triangle indices of everything below a node, in the node's own space.
function meshData(object){
  object.updateWorldMatrix(true,true);const vertices=[],indices=[],inverse=object.matrixWorld.clone().invert(),m=new Matrix4(),p=new Vector3(),n=new Vector3();let map=null;
  object.traverse(node=>{const g=node.isMesh&&node.geometry,position=g?.attributes?.position;if(!position)return;if(!g.attributes.normal)g.computeVertexNormals();m.copy(inverse).multiply(node.matrixWorld);const base=vertices.length/8,{normal,uv}=g.attributes;map??=(Array.isArray(node.material)?node.material[0]:node.material)?.map||null;
    for(let i=0;i<position.count;i++){p.fromBufferAttribute(position,i).applyMatrix4(m);n.fromBufferAttribute(normal,i).transformDirection(m);vertices.push(p.x,p.y,p.z,n.x,n.y,n.z,uv?uv.getX(i):0,uv?1-uv.getY(i):0);}
    if(g.index)for(let i=0;i<g.index.count;i++)indices.push(base+g.index.getX(i));else for(let i=0;i<position.count;i++)indices.push(base+i);});
  return {vertices:Float32Array.from(vertices),indices:Uint32Array.from(indices),map};
}
const triangles=list=>{const g=new BufferGeometry();g.setAttribute('position',new Float32BufferAttribute(list.flat(),3));g.computeVertexNormals();return g;};
const primitives={
  cube:()=>new BoxGeometry(1,1,1),sphere:()=>new IcosahedronGeometry(.5,2),
  shard:()=>{const g=new IcosahedronGeometry(.5,0),p=g.attributes.position;for(let i=0;i<p.count;i++){const [x,y,z]=[p.getX(i),p.getY(i),p.getZ(i)],k=1+.35*Math.sin(x*7+y*13+z*5);p.setXYZ(i,x*k,y*k*.6,z*k*.8);}g.computeVertexNormals();return g;},
  leaf:()=>{const tip=[0,0,-.5],end=[0,0,.5],a=[.2,.06,0],b=[-.2,.06,0];return triangles([tip,a,end,tip,end,b]);},
};
// Evenly spread points over the triangles of the meshes below object (skinned ones keep joints and weights), the same every run.
function surfaceData(object){
  const meshes=[];object.traverse(node=>{if(node.isMesh&&node.geometry?.attributes?.position&&!node.userData.hbNativeEffect&&!node.userData.hbOutline&&!node.userData.hbNativeParticle)meshes.push(node);});if(!meshes.length)return null;
  const rows=[],p=[new Vector3(),new Vector3(),new Vector3()],e=new Vector3(),f=new Vector3();let total=0;const joints=[];let joint=0;
  for(const [index,mesh] of meshes.entries()){joints.push(joint);joint+=mesh.isSkinnedMesh?mesh.skeleton.bones.length:1;const g=mesh.geometry,position=g.attributes.position,count=g.index?.count??position.count;for(let i=0;i+2<count;i+=3){const t=[0,1,2].map(k=>g.index?g.index.getX(i+k):i+k);t.forEach((v,k)=>p[k].fromBufferAttribute(position,v));total+=e.subVectors(p[1],p[0]).cross(f.subVectors(p[2],p[0])).length();rows.push([total,index,t]);}}
  if(!(total>0))return null;const data=new Float32Array(surfacePoints*16),ints=new Uint32Array(data.buffer);let at=0,seed=1;const next=()=>{seed=Math.imul(seed^seed>>>15,seed|1);seed^=seed+Math.imul(seed^seed>>>7,seed|61);return ((seed^seed>>>14)>>>0)/4294967296;};
  const order=Array.from({length:surfacePoints},(_,i)=>i);for(let i=order.length-1;i>0;i--){const k=Math.floor(next()*(i+1));[order[i],order[k]]=[order[k],order[i]];}
  for(let i=0;i<surfacePoints;i++){const want=(i+.5)/surfacePoints*total;while(at<rows.length-1&&rows[at][0]<want)at++;const [,index,t]=rows[at],mesh=meshes[index],a=mesh.geometry.attributes,normal=a.normal;let u=next(),v=next();if(u+v>1){u=1-u;v=1-v;}const w=[1-u-v,u,v],o=order[i]*16;
    for(let k=0;k<3;k++)for(const [c,get] of ['getX','getY','getZ'].entries()){data[o+c]+=a.position[get](t[k])*w[k];if(normal)data[o+4+c]+=normal[get](t[k])*w[k];}
    if(mesh.isSkinnedMesh){const share=new Map();for(let k=0;k<3;k++)for(const get of ['getX','getY','getZ','getW']){const v=w[k]*a.skinWeight[get](t[k]);if(v>0){const joint=a.skinIndex[get](t[k]);share.set(joint,(share.get(joint)||0)+v);}}
      const best=[...share].sort((x,y)=>y[1]-x[1]).slice(0,4),sum=best.reduce((n,x)=>n+x[1],0)||1;for(let c=0;c<4;c++){ints[o+8+c]=joints[index]+(best[c]?.[0]||0);data[o+12+c]=(best[c]?.[1]||0)/sum;}}else{ints[o+8]=joints[index];data[o+12]=1;}}
  // Where the joints are now, seen from the effect.
  const bones=inverse=>{const out=[],m=new Matrix4(),b=new Matrix4();for(const mesh of meshes){mesh.updateWorldMatrix(true,false);if(!mesh.isSkinnedMesh){out.push(...m.copy(inverse).multiply(mesh.matrixWorld).elements);continue;}
    for(const [i,bone] of mesh.skeleton.bones.entries()){m.copy(inverse).multiply(mesh.matrixWorld).multiply(mesh.bindMatrixInverse).multiply(b.multiplyMatrices(bone.matrixWorld,mesh.skeleton.boneInverses[i])).multiply(mesh.bindMatrix);out.push(...m.elements);}}return out;};
  return {data,bones};
}

export class EffectRendering {
  // world: three scene. groupOf: object id to its visual group. loadTexture(path), loadModel(path) give a three texture and {object}.
  constructor({world,renderer,groupOf=()=>null,loadTexture,loadModel}){Object.assign(this,{world,renderer,groupOf,loadTexture,loadModel});this.live=new Map();this.assets=new Map();this.serial=0;}
  asset(path,load){let entry=this.assets.get(path);if(!entry){entry={value:null,error:''};this.assets.set(path,entry);entry.promise=load(path).then(value=>{entry.value=value;},error=>{entry.error=path+': '+(error?.message||error);});}return entry;}
  // Every asset an effect draws with, or null while one still loads. A missing file is named and drawn without.
  resources(instance){
    const out=[];let error='',waiting=false;const need=(path,load)=>{if(!path)return null;const entry=this.asset(path,load);if(entry.error)error=entry.error;else if(!entry.value)waiting=true;return entry.value;};
    for(const e of instance.effect.emitters)out.push({surface:e.surface?need(e.surface,async p=>(await this.loadModel(p)).object):null,outputs:e.outputs.map(o=>({map:need(o.texture,this.loadTexture),model:o.type==='mesh'?need(o.mesh,async p=>(await this.loadModel(p)).object):null}))});
    if(error)instance.error=error;return waiting?null:out;
  }
  create(instance){
    const assets=this.resources(instance);if(!assets)return null;const id='vfx'+(++this.serial),queue=this.renderer.hbEffects.queue,capacities=instance.capacities(),seeds=instance.seeds(),item={id,version:instance.version,values:0,draws:[],surfaces:[]};
    queue({op:'create',id,sortSource,emitters:instance.effect.emitters.map((e,i)=>({capacity:capacities[i],seed:seeds[i],source:e.source,lights:e.lights,lightEvery:e.lights?Math.max(1,Math.floor(Math.min(capacities[i],e.lights*16)/e.lights)):1,...(e.event?{parent:e.parent,perEvent:e.event.count,event:e.event.on}:{}),
      outputs:e.outputs.map((o,k)=>{const row={type:o.type,blend:o.blend,sort:o.sort,soft:o.soft,source:o.source};let map=assets[i].outputs[k].map;
        if(o.type==='mesh'){const model=assets[i].outputs[k].model,data=meshData(model||new Mesh(primitives[o.primitive]()));if(!data.vertices.length)throw Error('이펙트 메시에 정점이 없어요: '+o.mesh);Object.assign(row,{vertices:base64(data.vertices),indices:base64(data.indices)});map??=data.map;}
        const mesh=new Mesh(noGeometry,new MeshBasicMaterial({transparent:o.blend!=='opaque'}));mesh.frustumCulled=false;mesh.matrixAutoUpdate=false;mesh.userData.hbNativeEffect={map,opaque:o.blend==='opaque',order:item.draws.length,style:camera=>this.style(instance,id,i,k,camera)};this.world.add(mesh);item.draws.push(mesh);return row;})}))});
    return item;
  }
  style(instance,id,emitter,output,camera){const e=camera.matrixWorld.elements,l=(a)=>{const n=Math.hypot(e[a],e[a+1],e[a+2])||1;return [e[a]/n,e[a+1]/n,e[a+2]/n];},p=instance.last?.elements;return {id,emitter,output,right:l(0),up:l(4),projectionY:camera.projectionMatrix.elements[5],time:instance.time,position:p?[p[12],p[13],p[14]]:[0,0,0]};}
  release(item){this.renderer.hbEffects?.queue({op:'release',id:item.id});for(const mesh of item.draws){mesh.removeFromParent();mesh.material.dispose();}}
  // Once per frame before drawing. rows: [{instance, objectId, visible, order}], colliders: packed rows or null when unchanged.
  sync(rows,colliders=null){
    if(!rows.length&&!this.live.size)return;const effects=this.renderer.hbEffects,seen=new Set();
    if(!effects?.supported){for(const {instance} of rows){instance.rendered=false;instance.queue.length=0;instance.error='비주얼 이펙트는 Direct3D 12로 실행할 때만 보여요. 프로젝트 설정의 그래픽 API를 Direct3D 12로 바꿔 주세요.';}return;}
    const stats=effects.stats();if(colliders)effects.queue({op:'colliders',values:colliders});
    for(const {instance,objectId,visible=true,order=0} of rows){
      seen.add(instance);let item=this.live.get(instance);if(item&&item.version!==instance.version){this.release(item);this.live.delete(instance);item=null;}
      if(!item){item=this.create(instance);if(!item)continue;this.live.set(instance,item);for(const mesh of item.draws)mesh.userData.objectId=objectId;}
      if(item.values!==instance.valuesVersion){item.values=instance.valuesVersion;instance.effect.emitters.forEach((e,i)=>effects.queue({op:'values',id:item.id,emitter:i,values:Array.from(packValues(e,instance.effect,instance.parameters))}));}
      let bones;const surfaces=instance.effect.emitters.map((e,i)=>{if(e.surface===undefined)return null;let entry=item.surfaces[i];const source=e.surface?this.assets.get(e.surface)?.value:this.groupOf(objectId);if(source&&entry?.source!==source){entry={source,...surfaceData(source)};if(entry.data){item.surfaces[i]=entry;effects.queue({op:'surface',id:item.id,emitter:i,data:base64(entry.data)});}else entry=null;}return entry;});
      if(surfaces.some(Boolean)&&instance.queue.length){const inverse=(instance.last||new Matrix4()).clone().invert();bones=surfaces.map((s,i)=>s?s.bones(instance.effect.emitters[i].surface?new Matrix4():inverse):[]);}
      for(const command of instance.queue)effects.queue({...command,id:item.id,...(bones&&command.op==='step'?{bones}:{})});instance.queue.length=0;
      const s=stats[item.id];if(s)instance.stats=s;for(const mesh of item.draws){mesh.visible=visible&&!(instance.finished&&instance.idle);mesh.renderOrder=order;if(instance.last){mesh.matrix.copy(instance.last);mesh.matrixWorldNeedsUpdate=true;}}
    }
    for(const [instance,item] of this.live)if(!seen.has(instance)){this.release(item);this.live.delete(instance);}
  }
  // Every living particle of an emitter from the GPU, for checks.
  read(instance,emitter=0){const item=this.live.get(instance);if(!item)throw Error('아직 그려지지 않은 이펙트예요.');return this.renderer.hbEffects.read(item.id,emitter);}
  dispose(){for(const item of this.live.values())this.release(item);this.live.clear();this.assets.clear();}
}
