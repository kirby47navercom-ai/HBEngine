// The authored geometry of an object for physics that is made from it (ragdolls, broken pieces, soft bodies). The game
// window already holds it; the runner without a window loads only poses, so it reads the model once more with its mesh.
import {Matrix3,Matrix4,Vector3} from 'three';
import {scenePrimitives} from './scene-primitives.js';
const drawn=n=>n.isMesh&&!n.isInstancedMesh&&n.geometry?.attributes.position&&!n.userData.hbHelper;
const loaded=root=>{let found=false;root?.traverse(n=>{if(drawn(n))found=true;});return found;};
let primitives=null;
export async function withModelGeometry(group,model,hooks,use,object){
  if(loaded(group))return use(group);
  if(model&&hooks.modelGeometry){const source=await hooks.modelGeometry(model);try{return use(source.object);}finally{source.release?.();}}
  if(object&&!model){primitives??=scenePrimitives({color:'#ffffff',roughness:.8,metalness:0});const built=primitives.build(object);built.position.set(0,0,0);built.rotation.set(0,0,0);built.scale.set(1,1,1);if(loaded(built))return use(built);}
  return use(group);
}
// Every triangle under root in the space of root: {positions,normals,uvs,triangles:[a,b,c,...],faceMaterials:[one per triangle],materials}.
export function meshData(root){
  const positions=[],normals=[],uvs=[],triangles=[],faceMaterials=[],materials=[],inverse=new Matrix4(),matrix=new Matrix4(),turn=new Matrix3(),v=new Vector3();
  if(!root)return {positions,normals,uvs,triangles,faceMaterials,materials};root.updateWorldMatrix(true,true);inverse.copy(root.matrixWorld).invert();
  root.traverse(node=>{if(!drawn(node))return;let shown=true;for(let n=node;n&&n!==root;n=n.parent)if(!n.visible)shown=false;if(!shown)return;
    const g=node.geometry,p=g.attributes.position,n=g.attributes.normal,uv=g.attributes.uv,base=positions.length/3,order=g.index,count=order?order.count:p.count,list=[node.material].flat();matrix.multiplyMatrices(inverse,node.matrixWorld);turn.getNormalMatrix(matrix);const flip=matrix.determinant()<0;
    for(let i=0;i<p.count;i++){v.fromBufferAttribute(p,i).applyMatrix4(matrix);positions.push(v.x,v.y,v.z);if(n)v.fromBufferAttribute(n,i).applyMatrix3(turn).normalize();else v.set(0,0,0);normals.push(v.x,v.y,v.z);uvs.push(uv?uv.getX(i):0,uv?uv.getY(i):0);}
    const start=Math.max(0,g.drawRange.start),end=Math.min(count,start+g.drawRange.count),groups=Array.isArray(node.material)&&g.groups.length?g.groups:[{start:0,count,materialIndex:0}];
    for(const part of groups){const material=list[part.materialIndex]||list[0];let at=materials.indexOf(material);if(at<0)at=materials.push(material)-1;
      for(let i=Math.max(start,part.start);i+2<Math.min(end,part.start+part.count);i+=3){const t=[0,1,2].map(k=>base+(order?order.getX(i+k):i+k));if(flip)t.reverse();triangles.push(...t);faceMaterials.push(at);}}
  });
  return {positions,normals,uvs,triangles,faceMaterials,materials};
}
