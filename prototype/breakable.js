// Runs a fracture asset on one object. While nothing has split, the object keeps its own mesh, collider and body and only
// bond damage is counted. At the first split it is replaced by clusters of pieces: one rigid body per connected cluster,
// fixed while a cluster still holds on to its support. A body frame is the object's frame at that moment, so every piece
// of a cluster is drawn with the pose of the body.
import {Bone,BufferAttribute,BufferGeometry,Group,Matrix4,Quaternion,Skeleton,SkinnedMesh,Vector3} from 'three';
const xyz=v=>({x:v[0],y:v[1],z:v[2]}),list=v=>[v.x,v.y,v.z],fade=.6;

export class Breakable{
  constructor({object,group,asset,space,physics,component,settings,inner}){
    Object.assign(this,{object,group,asset,space,physics,component,settings,inner,clusters:[],split:false,age:0});
    let mean=0;for(const b of asset.bonds)mean+=b[2];this.mean=mean/(asset.bonds.length||1);this.hp=asset.bonds.map(b=>b[2]/this.mean);this.total=asset.parts.length;
    this.links=asset.parts.map(()=>[]);asset.bonds.forEach((b,i)=>{this.links[b[0]].push(i);this.links[b[1]].push(i);});this.loosePieces=0;this.serial=0;
  }
  rows(){if(this.structure!==this.space.structure||!this.own){this.structure=this.space.structure;this.own=[...this.space.colliders.values()].filter(r=>r.object===this.object&&!r.collider.isSensor());}return this.own;}
  frame(){this.group.updateWorldMatrix(true,false);const position=new Vector3(),rotation=new Quaternion(),scale=new Vector3();this.group.matrixWorld.decompose(position,rotation,scale);return {position,rotation,scale};}
  // World positions of all bonds that still hold, with the cluster they belong to.
  *bonds(){const f=this.split?null:this.frame(),q=new Quaternion();for(const c of this.split?this.clusters:[null]){if(c?.gone||c&&c.pieces.length<2&&!c.fixed)continue;const at=c?c.body.translation():f.position,turn=c?q.copy(c.body.rotation()):f.rotation,scale=c?this.scale:f.scale;
      for(const i of c?c.bonds:this.hp.keys())if(this.hp[i]>0){const b=this.asset.bonds[i];yield {i,at:new Vector3(b[3],b[4],b[5]).multiply(scale).applyQuaternion(turn).add(at)};}
      if(c)for(const [piece,hp] of c.anchors||[])if(hp>0)yield {anchor:c,piece,at:new Vector3(...this.asset.parts[piece].center).multiply(scale).applyQuaternion(turn).add(at)};}}
  weaken(row,hit){if(row.anchor){const old=row.anchor.anchors.get(row.piece);row.anchor.anchors.set(row.piece,old-hit);hit=Math.min(hit,old);}else{const old=this.hp[row.i];this.hp[row.i]=old-hit;hit=Math.min(hit,old);}this.dirty=true;return hit*this.settings.strength;}
  // Weakens every bond within radius of a world point; damage is in joules, falling to zero at radius.
  hurt(point,radius,damage){const p=new Vector3(...point);for(const row of [...this.bonds()]){const hit=damage*(1-row.at.distanceTo(p)/radius)/this.settings.strength;if(hit>0)this.weaken(row,hit);}}
  // A hit spends its energy on the nearest bonds first, so a harder hit makes a bigger hole. Returns the joules used.
  spend(point,energy){const p=new Vector3(...point),rows=[...this.bonds()].map(r=>({...r,d:r.at.distanceTo(p)})).sort((a,b)=>a.d-b.d);let left=energy/this.settings.strength;for(const r of rows){if(left<=1e-9)break;left-=this.weaken(r,Math.min(left,r.anchor?r.anchor.anchors.get(r.piece):this.hp[r.i]))/this.settings.strength;}return energy-left*this.settings.strength;}
  breakAll(){this.hp.fill(0);for(const c of this.clusters)c.anchors?.clear();this.dirty=true;this.release=true;}
  // Splits clusters whose bonds broke. Returns the number of pieces that came loose from support now.
  update(){
    if(!this.dirty)return 0;this.dirty=false;const before=this.loosePieces;
    if(!this.split){const groups=this.components(this.asset.parts.map((_,i)=>i));if(groups.length<2&&!this.release)return 0;this.begin(groups);}
    else for(const c of [...this.clusters]){if(c.gone)continue;const groups=this.components(c.pieces);if(groups.length<2&&!(c.fixed&&!this.held(c)))continue;this.divide(c,groups);}
    this.release=false;this.count();return this.loosePieces-before;
  }
  held(c){for(const hp of c.anchors.values())if(hp>0)return true;return false;}
  components(pieces){const left=new Set(pieces),groups=[];for(const start of pieces){if(!left.delete(start))continue;const group=[start];for(let k=0;k<group.length;k++)for(const i of this.links[group[k]])if(this.hp[i]>0){const b=this.asset.bonds[i],o=b[0]===group[k]?b[1]:b[0];if(left.delete(o))group.push(o);}groups.push(group.sort((a,b)=>a-b));}return groups;}
  begin(groups){
    const f=this.frame(),{R,world}=this.space,rows=this.rows(),body=rows[0]?.collider.parent(),dynamic=!!body?.isDynamic();this.scale=f.scale.clone();this.split=true;
    const volume=this.asset.parts.reduce((n,p)=>n+p.volume,0)*Math.abs(f.scale.x*f.scale.y*f.scale.z);this.density=(dynamic?body.mass():this.settings.density*volume)/volume;this.material={friction:rows[0]?.p.friction??.7,restitution:rows[0]?.p.restitution??0};this.layers={layer:rows[0]?.p.layer??0,mask:rows[0]?.p.mask??-1};
    // Hulls are a little smaller than the pieces: neighbours start without touching.
    this.hulls=this.asset.parts.map(p=>{const points=new Float32Array(p.positions.length);for(let i=0;i<points.length;i++){const k=i%3,s=f.scale.getComponent(k);points[i]=(p.center[k]+(p.positions[i]-p.center[k])*.98)*s;}return points;});
    const anchored=new Map();if(!dynamic&&this.settings.anchor!=='none'&&!this.release){let low=Infinity,high=-Infinity;for(const p of this.asset.parts)for(let i=1;i<p.positions.length;i+=3){low=Math.min(low,p.positions[i]);high=Math.max(high,p.positions[i]);}
      this.asset.parts.forEach((p,i)=>{let holds=false;if(this.settings.anchor==='bottom'){for(let k=1;k<p.positions.length;k+=3)if(p.positions[k]<low+(high-low)*.03){holds=true;break;}}
        else{const shape=(R.ColliderDesc.roundConvexHull(this.hulls[i],.03)||R.ColliderDesc.ball(.03)).shape;world.intersectionsWithShape(f.position,f.rotation,shape,c=>{const row=this.space.colliders.get(c.handle);if(row&&row.object!==this.object&&row.part===undefined&&!c.isSensor()&&c.parent()?.isFixed()){holds=true;return false;}return true;});}
        if(holds)anchored.set(i,1);});}
    const motion=dynamic?{v:list(body.linvel()),w:list(body.angvel()),com:list(body.worldCom())}:null;
    for(const pieces of groups)this.cluster(pieces,f.position,f.rotation,motion,anchored);
    this.record={object:this.object,p:{},dim:3,body:this.clusters[0].body,colliders:new Map()};this.physics.ownBodies(this.object,this.record);
    // The replaced collider stays in the world until the next synchronisation; it must not push anything meanwhile.
    for(const r of rows)r.collider.setEnabled(false);this.show(f);
  }
  cluster(pieces,position,rotation,motion,anchors){
    const {R,world}=this.space,own=new Map(pieces.filter(p=>anchors?.get(p)>0).map(p=>[p,anchors.get(p)])),fixed=own.size>0,desc=(fixed?R.RigidBodyDesc.fixed():R.RigidBodyDesc.dynamic()).setTranslation(position.x,position.y,position.z).setRotation({x:rotation.x,y:rotation.y,z:rotation.z,w:rotation.w}).setAngularDamping(.4).setLinearDamping(.05),body=world.createRigidBody(desc);
    const c={id:this.serial++,pieces,fixed,anchors:own,body,colliders:[],age:0,bonds:[...new Set(pieces.flatMap(p=>this.links[p]))].filter(i=>this.hp[i]>0),shrink:0};this.clusters.push(c);
    for(const i of pieces)this.collider(c,i);if(motion&&!fixed)this.move(body,motion);return c;
  }
  collider(c,i){const {R,world}=this.space,p=this.asset.parts[i],shape=R.ColliderDesc.convexHull(this.hulls[i])||R.ColliderDesc.ball(Math.cbrt(p.volume)*.3).setTranslation(...p.center.map((v,k)=>v*this.scale.getComponent(k)));shape.setMass(Math.max(1e-4,p.volume*Math.abs(this.scale.x*this.scale.y*this.scale.z)*this.density)).setFriction(this.material.friction).setRestitution(this.material.restitution).setActiveHooks(R.ActiveHooks.FILTER_CONTACT_PAIRS|R.ActiveHooks.FILTER_INTERSECTION_PAIRS).setActiveCollisionTypes(R.ActiveCollisionTypes.ALL);
    const collider=world.createCollider(shape,c.body);c.colliders.push({piece:i,collider});this.physics.addPart(this.space,{object:this.object,component:this.component,collider,part:i,p:this.layers});}
  // The speed of a rigid motion at the new centre of mass.
  move(body,{v,w,com}){const c=body.worldCom(),r=[c.x-com[0],c.y-com[1],c.z-com[2]];body.setLinvel({x:v[0]+w[1]*r[2]-w[2]*r[1],y:v[1]+w[2]*r[0]-w[0]*r[2],z:v[2]+w[0]*r[1]-w[1]*r[0]},true);body.setAngvel(xyz(w),true);}
  divide(c,groups){const at=c.body.translation(),turn=c.body.rotation(),motion=c.fixed?null:{v:list(c.body.linvel()),w:list(c.body.angvel()),com:list(c.body.worldCom())};this.drop(c);this.clusters=this.clusters.filter(o=>o!==c);for(const g of groups){const next=this.cluster(g,at,turn,motion,c.anchors);if(!c.fixed)next.age=0;}if(!this.clusters.some(o=>o.body===this.record.body))this.record.body=this.clusters[0].body;}
  drop(c){if(c.dropped)return;c.dropped=true;for(const {collider} of c.colliders)this.physics.removePart(this.space,collider.handle);c.last={p:c.body.translation(),q:c.body.rotation()};this.space.world.removeRigidBody(c.body);c.colliders=[];
    // Impulses meant for the object go on to a body that is still there.
    if(this.record?.body===c.body)this.record.body=(this.clusters.find(o=>o!==c&&!o.dropped)||{}).body||(this.rest??=this.space.world.createRigidBody(this.space.R.RigidBodyDesc.dynamic().setAdditionalMass(1).setEnabled(false)));}
  count(){this.loosePieces=this.split?this.clusters.reduce((n,c)=>n+(c.fixed?0:c.pieces.length),0)+(this.cleaned||0):0;}
  // Loose clusters disappear after the debris time by shrinking; expire() does it at once for the shared budget.
  expire(c){if(!c.shrink){c.shrink=1e-6;this.drop(c);}}
  tick(delta){if(!this.split)return;const life=this.settings.debrisTime;for(const c of this.clusters){if(c.fixed)continue;c.age+=delta;if(!c.shrink&&life>0&&c.age>life)this.expire(c);if(c.shrink){c.shrink+=delta/fade;if(c.shrink>=1)c.gone=true;}}
    const gone=this.clusters.filter(c=>c.gone);if(gone.length){this.cleaned=(this.cleaned||0)+gone.reduce((n,c)=>n+c.pieces.length,0);for(const c of gone)for(const i of c.pieces)this.bones?.[i].scale.setScalar(1e-5);this.clusters=this.clusters.filter(c=>!c.gone);}}
  // One skinned mesh per material, one bone per piece, drawn in world space under the object.
  show(f){
    const source=this.group.children.filter(c=>c.visible&&(!c.userData.objectId||c.userData.objectId===this.object.id));if(!this.materials?.length)return;
    this.holder=new Group();this.holder.matrixAutoUpdate=false;this.holder.name='HB Fracture';this.bones=this.asset.parts.map(()=>new Bone());for(const b of this.bones)this.holder.add(b);
    const by=new Map(),scale=f.scale,flip=scale.x*scale.y*scale.z<0;for(const [i,p] of this.asset.parts.entries()){let start=0;for(const [material,count] of p.groups){let row=by.get(material);if(!row)by.set(material,row={positions:[],normals:[],uvs:[],index:[],bones:[]});const known=new Map();for(let k=0;k<count;k++){const v=p.index[start+(flip?k-k%3+2-k%3:k)];let id=known.get(v);if(id===undefined){known.set(v,id=row.bones.length);row.bones.push(i);for(let q=0;q<3;q++){row.positions.push(p.positions[v*3+q]*scale.getComponent(q));row.normals.push(p.normals[v*3+q]/scale.getComponent(q));}row.uvs.push(p.uvs[v*2],p.uvs[v*2+1]);}row.index.push(id);}start+=count;}}
    const skeleton=this.skeleton=new Skeleton(this.bones,this.bones.map(()=>new Matrix4())),model=this.group.getObjectByProperty('isMesh',true);
    for(const [material,row] of by){const g=new BufferGeometry(),skin=new Uint16Array(row.bones.length*4),weight=new Float32Array(row.bones.length*4);row.bones.forEach((b,i)=>{skin[i*4]=b;weight[i*4]=1;});g.setAttribute('position',new BufferAttribute(new Float32Array(row.positions),3));g.setAttribute('normal',new BufferAttribute(new Float32Array(row.normals),3));g.setAttribute('uv',new BufferAttribute(new Float32Array(row.uvs),2));g.setAttribute('skinIndex',new BufferAttribute(skin,4));g.setAttribute('skinWeight',new BufferAttribute(weight,4));g.setIndex(row.index);g.normalizeNormals();
      const mesh=new SkinnedMesh(g,material<0?this.inner:this.materials[material]||this.materials[0]);mesh.castShadow=model?.castShadow??true;mesh.receiveShadow=model?.receiveShadow??true;mesh.frustumCulled=false;mesh.userData.objectId=this.object.id;this.holder.add(mesh);mesh.bind(skeleton,new Matrix4());}
    this.hidden=source;for(const c of source)c.visible=false;this.group.add(this.holder);this.write();
  }
  write(){if(!this.holder)return;const v=new Vector3();for(const c of this.clusters){const p=c.dropped?c.last.p:c.body.translation(),q=c.dropped?c.last.q:c.body.rotation(),s=c.shrink?Math.max(1e-5,1-c.shrink):1;for(const i of c.pieces){const b=this.bones[i];b.quaternion.set(q.x,q.y,q.z,q.w);b.position.set(p.x,p.y,p.z);b.scale.setScalar(s);if(s<1)b.position.add(v.set(...this.asset.parts[i].center).multiply(this.scale).applyQuaternion(b.quaternion).multiplyScalar(1-s));}}
    this.group.updateWorldMatrix(true,false);this.holder.matrix.copy(this.group.matrixWorld).invert();this.holder.matrixWorldNeedsUpdate=true;this.holder.updateMatrixWorld(true);}
  dispose(){for(const c of this.clusters)this.drop(c);this.clusters=[];if(this.rest){this.space.world.removeRigidBody(this.rest);this.rest=null;}if(this.record){this.record=null;this.physics.ownBodies(this.object,null);}if(this.holder){this.holder.removeFromParent();this.holder.traverse(n=>n.geometry?.dispose());this.skeleton.dispose();for(const c of this.hidden)c.visible=true;this.holder=null;}}
  snapshot(){const loose=this.clusters.filter(c=>!c.fixed&&!c.dropped),held=this.hp.reduce((n,h)=>n+(h>0),0);let lowest=null;for(const c of loose){const p=c.body.worldCom();lowest=lowest===null?p.y:Math.min(lowest,p.y);}
    return {state:this.split?'broken':'intact',pieces:this.total,bonds:held,broken:+(this.loosePieces/this.total).toFixed(4),standing:this.split?this.total-this.loosePieces:this.total,loose:loose.length,awake:loose.filter(c=>!c.body.isSleeping()).length,cleaned:this.cleaned||0,lowest:lowest===null?null:+lowest.toFixed(4)};}
}
