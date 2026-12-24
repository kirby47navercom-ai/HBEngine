// The authored geometry of an object for physics that is made from it (ragdolls, broken pieces, soft bodies). The game
// window already holds it; the runner without a window loads only poses, so it reads the model once more with its mesh.
import {Matrix4,MeshStandardMaterial} from 'three';
import {scenePrimitives} from './scene-primitives.js';
const loaded=root=>{let found=false;root?.traverse(n=>{if(n.isMesh&&n.geometry?.attributes.position)found=true;});return found;};
export async function withModelGeometry(group,model,hooks,use){
  if(loaded(group))return use(group);
  if(model&&hooks.modelGeometry){const source=await hooks.modelGeometry(model);try{return use(source.object);}finally{source.release?.();}}
  return use(group);
}
