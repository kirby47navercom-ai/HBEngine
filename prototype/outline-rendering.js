// Object outlines with an exact pixel width and no renderer change: every mesh is drawn again, shifted by the outline width
// in several screen directions, and the object's own silhouette is masked out by an invisible copy that writes depth right
// in front of the camera. The shifts are affine in view space (x += k*depth), so they are plain world matrices and work for
// static, skinned and morphing meshes, hard edges included. Runs last in the transparent queue.
// ponytail: 9-17 draws per outlined mesh and view; a mask + dilate pass in the native renderer if hundreds are outlined at once.
import {Box3,Matrix4,Mesh,MeshBasicMaterial,SkinnedMesh,SRGBColorSpace,Sphere,Vector3,DoubleSide,DetachedBindMode} from 'three';
import {objectsWhere} from './object-revision.js';
import {componentDefaults} from './scene-components.js';

export const outlineOf=o=>{const c=o.components?.find(c=>c.type==='Outline'&&c.properties?.enabled!==false);return c?{...componentDefaults('Outline'),...c.properties}:null;};
export class OutlineRendering {
  constructor(world){this.world=world;this.items=new Map();this.drawn=new Map();}
  copy(node,material,order){
    const mesh=node.isSkinnedMesh?new SkinnedMesh(node.geometry,material):new Mesh(node.geometry,material);if(node.isSkinnedMesh){mesh.bindMode=DetachedBindMode;mesh.skeleton=node.skeleton;mesh.bindMatrix.copy(node.bindMatrix);}
    if(node.morphTargetInfluences)mesh.morphTargetInfluences=node.morphTargetInfluences;
    mesh.matrixAutoUpdate=mesh.matrixWorldAutoUpdate=mesh.frustumCulled=mesh.castShadow=mesh.receiveShadow=false;mesh.updateMatrixWorld=()=>{};mesh.updateWorldMatrix=()=>{};mesh.renderOrder=order;mesh.userData.hbOutline=true;this.world.add(mesh);return mesh;
  }
  release(item){for(const m of [item.mask,...item.rims])m.removeFromParent();item.maskMaterial.dispose();item.rimMaterial.dispose();}
  // Once per frame: which meshes are outlined and how.
  sync(objects,groupOf){
    const live=new Set();this.drawn.clear();
    for(const o of objectsWhere(objects,'outlines',o=>!!o.components?.some(c=>c.type==='Outline'))){
      const p=o.visible===false||o.poolActive===false?null:outlineOf(o),group=p&&groupOf(o.id);if(!group||!(p.thickness>0))continue;let count=0;
      group.traverseVisible(node=>{
        if(!node.isMesh||node.isInstancedMesh||node.userData.sprite||node.userData.hbOutline||node.layers.mask===0||!node.geometry?.attributes.position)return;
        if(!p.includeChildren){let at=node;while(at&&at.userData.objectId===undefined)at=at.parent;if(at!==group)return;}
        const directions=p.thickness>4?16:8;let item=this.items.get(node);if(item&&(item.geometry!==node.geometry||item.rims.length!==directions||item.skeleton!==node.skeleton)){this.release(item);this.items.delete(node);item=null;}
        if(!item){
          const maskMaterial=new MeshBasicMaterial({transparent:true,opacity:0,depthWrite:true,side:DoubleSide,toneMapped:false}),rimMaterial=new MeshBasicMaterial({transparent:true,depthWrite:true,side:DoubleSide,toneMapped:false,fog:false});
          item={geometry:node.geometry,skeleton:node.skeleton,maskMaterial,rimMaterial,mask:this.copy(node,maskMaterial,1e6)};item.rims=Array.from({length:directions},()=>this.copy(node,rimMaterial,1e6+1));this.items.set(node,item);
        }
        item.rimMaterial.color.setRGB(p.color[0],p.color[1],p.color[2],SRGBColorSpace);item.thickness=p.thickness;item.throughWalls=p.throughWalls===true;live.add(node);count++;
      });
      this.drawn.set(o.id,count);
    }
    for(const [node,item] of this.items)if(!live.has(node)){this.release(item);this.items.delete(node);}
  }
  // Once per rendered camera: put the copies in place for that view (height in the pixels thickness is measured in).
  view(camera,width,height){
    if(!this.items.size)return;camera.updateWorldMatrix(true,false);const box=new Box3(),inverse=new Matrix4().copy(camera.matrixWorld).invert(),e=camera.projectionMatrix.elements,sphere=new Sphere(),shape=new Matrix4(),center=new Vector3(),perspective=camera.isPerspectiveCamera;
    // Pull toward the eye by s: same pixels, smaller depth. Orthographic views slide along the view axis instead.
    const place=(mesh,node,dx,dy,s,slide)=>{const kx=dx*2/width/e[0],ky=dy*2/height/e[5];if(perspective)shape.set(s,0,-kx*s,0,0,s,-ky*s,0,0,0,s,0,0,0,0,1);else shape.set(1,0,0,kx,0,1,0,ky,0,0,1,slide,0,0,0,1);
      mesh.matrixWorld.copy(camera.matrixWorld).multiply(shape).multiply(inverse).multiply(node.matrixWorld);if(node.isSkinnedMesh)mesh.bindMatrixInverse.copy(node.bindMatrixInverse);};
    for(const [node,item] of this.items){
      node.updateWorldMatrix(true,false);if(!node.geometry.boundingSphere)node.geometry.computeBoundingSphere();sphere.copy(node.geometry.boundingSphere).applyMatrix4(node.matrixWorld);
      // Posed characters: the bones, with half the bind pose radius of flesh around them.
      if(node.isSkinnedMesh&&node.skeleton.bones.length){const flesh=sphere.radius/2;box.makeEmpty();for(const bone of node.skeleton.bones)box.expandByPoint(center.setFromMatrixPosition(bone.matrixWorld));box.getBoundingSphere(sphere);sphere.radius+=flesh;}
      const depth=-center.copy(sphere.center).applyMatrix4(inverse).z,near=camera.near,front=depth-sphere.radius,back=depth+sphere.radius,visible=back>near*1.5;
      item.mask.visible=visible;for(const rim of item.rims)rim.visible=visible;if(!visible)continue;
      // Closest and farthest possible depth; a camera inside the bounds still gets an outline of the part in front of it.
      const from=Math.max(front,near*1.2),spread=back/from,mask=Math.min(1,near*1.05/from),rim=item.throughWalls?Math.min(1,mask*spread*1.02):.98;
      const range=back-front,maskSlide=front-near*1.05,rimSlide=item.throughWalls?maskSlide-range*1.02:Math.min(.02*range,Math.max(0,front-near*1.05));
      place(item.mask,node,0,0,mask,maskSlide);item.rims.forEach((mesh,i)=>{const a=(i+.5)/item.rims.length*Math.PI*2;place(mesh,node,Math.cos(a)*item.thickness,Math.sin(a)*item.thickness,rim,rimSlide);});
    }
  }
  dispose(){for(const item of this.items.values())this.release(item);this.items.clear();this.drawn.clear();}
}
