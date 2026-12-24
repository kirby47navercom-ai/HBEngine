// Static object groups (docs/CHANGE_TRACKING_DESIGN.md, off-screen skip). A watched group is the visual root of one
// scene object. While the object's transform/component revisions equal those of the group's last real matrix update,
// the group is clean: updateMatrixWorld returns at once (its subtree matrices are already current), and the renderer
// may skip visiting it when its cached bounding sphere misses the camera and every shadow frustum.
// Only eligible groups are clean: whitelisted components, a subtree of plain meshes (no skinning, morphs, instancing,
// LOD, lines, points, lights, cameras, particles, material programs, custom onBeforeRender except non-billboard engine
// sprites) under a parent whose world matrix is the identity.
// Safety net: one in SAMPLE_EVERY clean updates runs the real update and compares every subtree world matrix; a
// difference is reported and switches static skipping off (every group updates and is visited again).
import {Object3D,Sphere,Box3} from 'three';
import {reflectionProbeMeshBounds} from './reflection-probe-bounds.js';
import {objectRevision,reportRevisionMismatch,revisionConfig,subscribeObjectChanges} from './object-revision.js';

export const staticConfig={enabled:true,sampleEvery:64,skippedUpdates:0};
const records=new WeakMap(),baseUpdate=Object3D.prototype.updateMatrixWorld,baseBeforeRender=Object3D.prototype.onBeforeRender;
const allowedComponents=new Set(['Transform','SpriteRenderer','MeshRenderer','BoxCollider','SphereCollider','CapsuleCollider','MeshCollider','BoxCollider2D','CircleCollider2D','CapsuleCollider2D','PolygonCollider2D','EdgeCollider2D','Rigidbody','Rigidbody2D']);
let samples=0,changes=null,knownEpoch=0;const objectRecords=new WeakMap();
// Known-clean records: a record found clean stays known until its object announces a change (subscription), its parent
// changes or it really updates; the revision check is then skipped. Unannounced moves are still caught by sampling.
function drain(){if(changes.size>100000){knownEpoch++;changes.clear();return;}for(const o of changes){const list=objectRecords.get(o);if(list)for(const r of list)r.known=-1;}changes.clear();}

function eligibleNode(node,root=node){
 if(node!==root&&records.has(node))return false;// another object's group inside: its own revisions move it
 if(node.isLight||node.isCamera||node.isLine||node.isPoints||node.isSprite||node.isLOD||node.isSkinnedMesh||node.isInstancedMesh||node.isBone)return false;
 if(node.userData.hbNativeParticle||node.userData.spriteSkin||node.userData.gameCamera)return false;
 if(node.isMesh){
  const g=node.geometry;if(!g||g.isInstancedBufferGeometry||Object.keys(g.morphAttributes||{}).length||node.morphTargetInfluences?.length)return false;
  for(const m of Array.isArray(node.material)?node.material:[node.material])if(!m||m.userData?.hbNativeProgram||m.isShaderMaterial)return false;
  if(node.onBeforeRender!==baseBeforeRender&&!(node.userData.sprite&&!node.userData.draw2d?.billboard))return false;
 }
 for(const child of node.children)if(!eligibleNode(child,root))return false;
 return true;
}
function eligible(group,object){
 if(!object||object.poolActive===false)return false;
 for(const c of object.components||[])if(!allowedComponents.has(c.type))return false;
 return eligibleNode(group);
}
function identityParent(group){const p=group.parent;if(!p)return false;const e=p.matrixWorld.elements;return e[0]===1&&e[1]===0&&e[2]===0&&e[3]===0&&e[4]===0&&e[5]===1&&e[6]===0&&e[7]===0&&e[8]===0&&e[9]===0&&e[10]===1&&e[11]===0&&e[12]===0&&e[13]===0&&e[14]===0&&e[15]===1;}
function revisions(object){const r=objectRevision(object);return r?[r.transform,r.components]:[0,0];}
function clean(r,group){
 if(!staticConfig.enabled||revisionConfig.verify||group.matrixWorldNeedsUpdate)return false;
 if(changes.size)drain();if(r.known===knownEpoch&&r.knownParent===group.parent)return identityParent(group);
 // The revision state object of an object is created once and kept (object-revision.js), so it is cached here.
 const rev=r.rev??=objectRevision(r.object),t=rev?rev.transform:0,c=rev?rev.components:0;
 if(c!==r.eligibleComponents){r.eligible=eligible(group,r.object);r.eligibleComponents=c;}
 const ok=r.eligible&&t===r.updatedTransform&&c===r.updatedComponents;r.known=ok?knownEpoch:-1;r.knownParent=group.parent;
 return ok&&identityParent(group);
}
function snapshot(group){const out=[];group.traverse(n=>out.push(n,n.matrixWorld.elements.slice()));return out;}
// Parent of watched groups (installed on first use when it still has three's own updateMatrixWorld): the same update as
// Object3D.updateMatrixWorld, but a known-clean static child under an identity parent is skipped in the loop without a
// call (exactly what its own update would do: the sampled real update still runs one in sampleEvery times).
function parentUpdateMatrixWorld(force){
 if(this.matrixAutoUpdate)this.updateMatrix();
 if(this.matrixWorldNeedsUpdate||force){if(this.matrixWorldAutoUpdate===true){if(this.parent===null)this.matrixWorld.copy(this.matrix);else this.matrixWorld.multiplyMatrices(this.parent.matrixWorld,this.matrix);}this.matrixWorldNeedsUpdate=false;force=true;}
 const children=this.children,e=this.matrixWorld.elements,fast=staticConfig.enabled&&!revisionConfig.verify&&e[0]===1&&e[1]===0&&e[2]===0&&e[3]===0&&e[4]===0&&e[5]===1&&e[6]===0&&e[7]===0&&e[8]===0&&e[9]===0&&e[10]===1&&e[11]===0&&e[12]===0&&e[13]===0&&e[14]===0&&e[15]===1;
 if(fast&&changes.size)drain();
 for(let i=0,l=children.length;i<l;i++){const child=children[i],r=child.hbStaticRecord;
  if(fast&&r!==undefined&&r.known===knownEpoch&&r.knownParent===this&&!child.matrixWorldNeedsUpdate&&++samples%staticConfig.sampleEvery!==0){staticConfig.skippedUpdates++;continue;}
  child.updateMatrixWorld(force);}
}
function staticUpdateMatrixWorld(force){
 const r=this.hbStaticRecord,parent=this.parent;if(parent&&parent.updateMatrixWorld===baseUpdate&&!parent.hbStaticRecord)Object.defineProperty(parent,'updateMatrixWorld',{value:parentUpdateMatrixWorld,writable:true,configurable:true,enumerable:false});
 if(r&&clean(r,this)){
  if(++samples%staticConfig.sampleEvery!==0){this.matrixWorldNeedsUpdate=false;staticConfig.skippedUpdates++;return;}
  const before=snapshot(this);baseUpdate.call(this,force);
  for(let i=0;i<before.length;i+=2){const now=before[i].matrixWorld.elements,old=before[i+1];for(let k=0;k<16;k++)if(now[k]!==old[k]){reportRevisionMismatch('staticGroup',r.object,{node:before[i].uuid});staticConfig.enabled=false;break;}if(!staticConfig.enabled)break;}
  return;
 }
 baseUpdate.call(this,force);
 if(r){[r.updatedTransform,r.updatedComponents]=revisions(r.object);r.sphereValid=r.boxValid=false;r.known=-1;}
}
// Called by the runtime for each object's visual root.
export function watchStaticGroup(group,object){
 if(!group||records.has(group))return;changes??=subscribeObjectChanges();if(changes.size>2000)drain();// a game that draws nothing never drains it otherwise
 const record={object,known:-1,knownParent:null,eligible:false,eligibleComponents:-1,updatedTransform:-1,updatedComponents:-1,sphere:new Sphere(),sphereValid:false,box:new Box3(),boxValid:false};records.set(group,record);let list=objectRecords.get(object);if(!list)objectRecords.set(object,list=[]);list.push(record);
 Object.defineProperty(group,'hbStaticRecord',{value:record,writable:true,configurable:true,enumerable:false});
 Object.defineProperty(group,'updateMatrixWorld',{value:staticUpdateMatrixWorld,writable:true,configurable:true,enumerable:false});
}
const part=new Sphere();
// Bounding sphere of a clean group (world space, every mesh), or null when the group is not clean/eligible.
// Clean record of a watched group (eligible and unchanged since its last real update), or null.
export function staticGroupRecord(group){const r=group.hbStaticRecord;return r&&clean(r,group)?r:null;}
export function staticGroupSphere(group,r=staticGroupRecord(group)){
 if(!r)return null;
 if(!r.sphereValid){r.sphere.makeEmpty();group.traverse(n=>{if(!n.isMesh)return;const g=n.geometry;if(g.boundingSphere===null)g.computeBoundingSphere();part.copy(g.boundingSphere).applyMatrix4(n.matrixWorld);if(r.sphere.isEmpty())r.sphere.copy(part);else r.sphere.union(part);});r.sphereValid=true;}
 return r.sphere.isEmpty()?null:r.sphere;
}
const meshBox=new Box3();
// Union of the meshes' reflection-probe bounds (what the renderer culls with when probes exist), or null if any is unknown.
export function staticGroupBox(group,r=staticGroupRecord(group)){
 if(!r)return null;
 if(!r.boxValid){r.box.makeEmpty();let valid=true;group.traverse(n=>{if(!valid||!n.isMesh)return;const b=reflectionProbeMeshBounds(n,meshBox);if(!b){valid=false;return;}r.box.union(b);});r.boxValid=true;r.boxOk=valid&&!r.box.isEmpty();}
 return r.boxOk?r.box:null;
}
