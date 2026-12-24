// Ragdolls, breakable meshes and soft bodies in the editor session: sets one up on an object and tries it on the real mesh,
// saves what it generated as an editable asset, and draws the bodies of a ragdoll in the viewport.
import {BufferAttribute,BufferGeometry,Group,LineBasicMaterial,LineSegments,Matrix4,Quaternion,SphereGeometry,BoxGeometry,CapsuleGeometry,EdgesGeometry,Vector3} from 'three';
import {addSceneComponent,componentDefaults} from '../prototype/scene-components.js';
import {generateRagdoll,eulerQuaternion,boneKind,ragdollError} from '../prototype/ragdoll-asset.js';
import {fractureError,fractureMesh} from '../prototype/fracture.js';
import {prepareSoftMesh} from '../prototype/soft-body.js';
import {meshData,withModelGeometry} from '../prototype/source-mesh.js';
import {loadHeadlessModel,disposeHeadlessModel} from './headless-model.mjs';
export const physicsTypes={ragdoll:'Ragdoll',destructible:'Destructible',softBody:'SoftBody'};
export const physicsAssets={Ragdoll:{kind:'physicsasset',folder:'Assets/Physics',suffix:'_Physics'},Destructible:{kind:'fracture',folder:'Assets/Physics',suffix:'_Fracture'}};
const nameOf=o=>o.name||o.id;
// What the game will make from this object. Throws the same readable errors as the game.
export async function makePhysics(project,object,type,readAsset){
  const properties={...componentDefaults(type),...object.components.find(c=>c.type===type)?.properties},model=object.components.find(c=>c.type==='MeshRenderer')?.properties?.mesh||object.asset||'',saved=properties.asset?await readAsset(properties.asset):null;
  const hooks={modelGeometry:async file=>{const loaded=await loadHeadlessModel(project,file,{geometry:true});return {object:loaded.object,release:()=>disposeHeadlessModel(loaded.object)};}};
  if(type==='Ragdoll'){if(!model)throw Error(nameOf(object)+': 래그돌에는 뼈가 있는 모델이 필요해요. MeshRenderer의 mesh에 모델을 지정하세요.');const data=saved?.bodies?.length?saved:await withModelGeometry(new Group(),model,hooks,root=>generateRagdoll(root,{name:nameOf(object),model})),error=ragdollError(data);if(error)throw Error(error);
    return {data,summary:{bodies:data.bodies.map(b=>({bone:b.bone,...(boneKind(b.bone)?{part:boneKind(b.bone)}:{}),shape:b.shape,kg:+b.mass.toFixed(2)})),kg:+data.bodies.reduce((n,b)=>n+b.mass,0).toFixed(1)}};}
  return withModelGeometry(new Group(),model,hooks,root=>{const mesh=meshData(root);let low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity];for(let i=0;i<mesh.positions.length;i++){low[i%3]=Math.min(low[i%3],mesh.positions[i]);high[i%3]=Math.max(high[i%3],mesh.positions[i]);}const bounds={extent:low.map((v,k)=>Math.max(.01,(high[k]-v)/2)),center:low.map((v,k)=>(v+high[k])/2)};
    if(type==='Destructible'){const data=saved?.parts?.length?saved:fractureMesh(mesh,{pieces:properties.pieces,seed:properties.seed,pattern:properties.pattern,name:nameOf(object),model}),error=fractureError(data);if(error)throw Error(error);const scale=Math.abs(object.scale[0]*object.scale[1]*object.scale[2]),volume=data.parts.reduce((n,p)=>n+p.volume,0)*scale;return {data,bounds,summary:{pieces:data.parts.length,connections:data.bonds.length,kg:+(object.components.find(c=>c.type==='Rigidbody')?.properties?.mass??volume*properties.density).toFixed(1),joulesToBreakApart:Math.round(data.bonds.length*properties.strength)}};}
    const soft=prepareSoftMesh(mesh,object.scale,properties.detail);if(properties.kind==='balloon'&&!soft.closed)throw Error(nameOf(object)+': 풍선은 구멍이 없는 메시가 필요해요. kind를 cloth로 바꾸거나 닫힌 모델을 쓰세요.');return {data:null,bounds,summary:{points:soft.particles.length,closedMesh:soft.closed}};},object);
}
// Adds what the component cannot work without. Returns readable notes.
export function completeObject(object,type,made){
  const has=pattern=>object.components.some(c=>pattern.test(c.type)),notes=[];
  if(type==='Destructible'&&!has(/^(Box|Sphere|Capsule|Mesh|Convex|Cylinder)\w*Collider$|^WorldCollision$/)&&made.bounds){Object.assign(addSceneComponent(object,'BoxCollider').properties,made.bounds);notes.push('BoxCollider added around the mesh');}
  if(type==='Ragdoll'&&!has(/^Health$/))notes.push('No Health component: start it with the node ragdollStart, or add Health so it falls at 0');
  return notes;
}
// Wire shapes of the bodies on the bones of a drawn model.
export function ragdollLines(group,asset){
  const positions=[],v=new Vector3(),matrix=new Matrix4(),bones=new Map();group.updateWorldMatrix(true,true);group.traverse(n=>{if(n.name&&!bones.has(n.name))bones.set(n.name,n);});const scale=Math.cbrt(Math.abs(group.getWorldScale(new Vector3()).toArray().reduce((a,b)=>a*b,1)));
  for(const b of asset.bodies){const bone=bones.get(b.bone);if(!bone)continue;const p=new Vector3(),q=new Quaternion(),[w,l,d]=b.size,source=b.shape==='box'?new BoxGeometry(w,l,d):b.shape==='sphere'?new SphereGeometry(w/2,10,6):new CapsuleGeometry(w/2,Math.max(0,l-w),3,8),edges=new EdgesGeometry(source,1);bone.matrixWorld.decompose(p,q,v);
    matrix.compose(new Vector3(...b.position).multiplyScalar(scale).applyQuaternion(q).add(p),q.multiply(eulerQuaternion(b.rotation)),new Vector3(scale,scale,scale));const at=edges.attributes.position;for(let i=0;i<at.count;i++){v.fromBufferAttribute(at,i).applyMatrix4(matrix);positions.push(v.x,v.y,v.z);}source.dispose();edges.dispose();}
  const lines=new LineSegments(new BufferGeometry().setAttribute('position',new BufferAttribute(new Float32Array(positions),3)),new LineBasicMaterial({color:0x7be0ff,depthTest:false,depthWrite:false,toneMapped:false,transparent:true}));lines.userData.editorHelper=true;lines.renderOrder=1001;lines.frustumCulled=false;return lines;
}
