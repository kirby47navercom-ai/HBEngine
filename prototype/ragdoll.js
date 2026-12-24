// Runs a physics asset on one skeletal model: limp, partial (one limb), powered (follows the animation) and getting up.
// Per frame the owner calls restore() before animation, prepare() after it, drive() before every fixed physics step and
// write() after physics. A body frame is its bone's world frame, so reading a body back is reading the bone.
import {AnimationMixer,Matrix3,Matrix4,Quaternion,Vector3} from 'three';
import {animationBindTransform} from './animation-skeleton.js';
import {eulerQuaternion,boneKind,boneSide,ragdollError} from './ragdoll-asset.js';
import {applyJointFrames} from './joint-frames.js';
const rad=Math.PI/180,one=new Vector3(1,1,1),xyz=v=>({x:v.x,y:v.y,z:v.z}),quat=q=>({x:q.x,y:q.y,z:q.z,w:q.w}),smooth=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);};
const spin=(from,to,out)=>{const q=to.clone().multiply(from.clone().invert());if(q.w<0)q.set(-q.x,-q.y,-q.z,-q.w);const s=Math.hypot(q.x,q.y,q.z);return s<1e-9?out.set(0,0,0):out.set(q.x,q.y,q.z).multiplyScalar(2*Math.atan2(s,q.w)/s);};
const symmetric=(m,body)=>{const i=body.effectiveWorldInvInertia();return m.set(i.m11,i.m12,i.m13,i.m12,i.m22,i.m23,i.m13,i.m23,i.m33);};
const aliases={head:['head',0],leftarm:['upperarm',1],rightarm:['upperarm',-1],leftleg:['thigh',1],rightleg:['thigh',-1],upperbody:['spine',0]};
export const ragdollAliases=['head','leftArm','rightArm','leftLeg','rightLeg','upperBody'];

export class Ragdoll{
  constructor({object,group,asset,space,physics,component,settings,moved}){
    const error=ragdollError(asset);if(error||!asset.bodies.length)throw Error('물리 에셋을 고쳐 주세요: '+(error||'몸이 없어요. 모델에서 다시 만드세요.'));
    Object.assign(this,{object,group,asset,space,physics,component,settings,moved,state:'off',weight:0,rows:[],queue:[],settled:false,still:0,age:0});
    const nodes=new Map();group.traverse(n=>{if(n.name&&!nodes.has(n.name))nodes.set(n.name,n);});
    const byName=new Map();for(const data of asset.bodies){const bone=nodes.get(data.bone);if(!bone)throw Error((object.name||object.id)+': 물리 에셋의 뼈가 이 모델에 없어요: '+data.bone+'. 이 모델로 물리 에셋을 다시 만드세요.');
      const row={index:this.rows.length,data,bone,parent:data.parent?byName.get(data.parent):null,kind:boneKind(data.bone),side:boneSide(data.bone),position:new Vector3(),rotation:new Quaternion(),previous:null,body:null,on:false};byName.set(data.bone,row);this.rows.push(row);}
    this.byName=byName;this.byNode=new Map(this.rows.map(r=>[r.bone,r]));this.root=this.rows[0];this.bones=[];this.root.bone.traverse(n=>this.bones.push({node:n,anim:{p:n.position.clone(),q:n.quaternion.clone()},hold:{p:n.position.clone(),q:n.quaternion.clone()}}));
    this.facing=new Vector3(...(asset.facing||[0,0,1]));this.wrote=false;
  }
  get active(){return this.state!=='off';}
  get full(){return this.state==='full';}
  // A body name, any bone inside a body, or an alias such as "leftArm" or "upperBody". '' is the whole body.
  find(name){if(!name)return this.root;const exact=this.byName.get(name);if(exact)return exact;
    const alias=aliases[name.toLowerCase().replace(/[\s_]/g,'')];if(alias){const row=this.rows.find(r=>r.kind===alias[0]&&(!alias[1]||r.side===alias[1]));if(row)return row;}
    let node=null;this.group.traverse(n=>{if(!node&&n.name===name)node=n;});for(;node;node=node.parent)if(this.byName.has(node.name))return this.byName.get(node.name);
    throw Error((this.object.name||this.object.id)+': "'+name+'" 뼈가 래그돌에 없어요. 쓸 수 있는 이름: '+[...ragdollAliases,...this.rows.map(r=>r.data.bone)].join(', '));}
  within(row,top){for(let r=row;r;r=r.parent)if(r===top)return true;return false;}
  // World pose of every body's bone as the scene graph holds it now.
  readBones(){this.group.updateWorldMatrix(true,true);const scale=new Vector3();for(const r of this.rows){r.previous??={position:new Vector3(),rotation:new Quaternion()};r.previous.position.copy(r.position);r.previous.rotation.copy(r.rotation);r.bone.matrixWorld.decompose(r.position,r.rotation,scale);}this.scale=Math.cbrt(Math.abs(this.group.getWorldScale(scale).x*scale.y*scale.z))||1;}
  saveAnimation(){for(const b of this.bones){b.anim.p.copy(b.node.position);b.anim.q.copy(b.node.quaternion);}}
  apply(pose){for(const b of this.bones){b.node.position.copy(b[pose].p);b.node.quaternion.copy(b[pose].q);}}
  hold(){for(const b of this.bones){b.hold.p.copy(b.node.position);b.hold.q.copy(b.node.quaternion);}}

  start({bone='',strength=0,balance=0,duration=0,velocity=null,now=false}={}){
    const top=this.find(bone);if(this.state==='getup')this.finishGetUp();
    // From limp to a request for one limb: the whole body is loose already.
    if(this.full&&!this.balance&&top!==this.root){this.duration=0;return;}
    this.strength=strength;this.balance=top===this.root?balance:1;this.duration=duration;this.velocity=velocity;this.leaving=false;this.settled=false;this.still=0;
    if(this.active&&this.top===top&&!this.pending){this.mode();return;}
    if(!this.active||this.pending){this.readBones();this.saveAnimation();}else this.readBones();
    this.top=top;this.pending=true;this.state=top===this.root?'full':'partial';this.age=0;this.hold();this.weight=1;if(now){this.readBones();this.create(0);}
  }
  // Limp full ragdolls own the object: its collider and movement stop until it is up again.
  mode(){const owns=this.full&&!this.balance&&!this.leaving,record=owns?{object:this.object,p:{},dim:3,body:this.root.body,colliders:new Map()}:null;if(owns!==!!this.owns||owns&&this.record?.body!==this.root.body){this.owns=owns;this.record=record;this.physics.ownBodies(this.object,record);}}
  create(delta){
    const {R,world}=this.space,s=this.settings,total=this.asset.bodies.reduce((n,b)=>n+b.mass,0),mass=(s.mass||total*this.scale**3)/total,vector=new Vector3(),base=this.velocity||this.object.velocity||[0,0,0];this.pending=false;
    for(const r of this.rows){const on=this.within(r,this.top),anchor=!on&&this.top.parent===r;r.anchor=anchor;if(!on&&!anchor){this.destroyBody(r);continue;}if(r.body&&r.on===on)continue;const old=r.body&&{v:r.body.linvel(),w:r.body.angvel()};this.destroyBody(r);r.on=on;
      const desc=(on?R.RigidBodyDesc.dynamic():R.RigidBodyDesc.kinematicPositionBased()).setTranslation(r.position.x,r.position.y,r.position.z).setRotation(quat(r.rotation)).setLinearDamping(s.drag).setAngularDamping(s.angularDrag).setGravityScale(s.gravityScale).setSoftCcdPrediction(.2);r.body=world.createRigidBody(desc);
      if(!on)continue;
      const d=r.data,size=d.size.map(v=>Math.max(1e-3,v*this.scale)),shape=d.shape==='box'?R.ColliderDesc.cuboid(size[0]/2,size[1]/2,size[2]/2):d.shape==='sphere'?R.ColliderDesc.ball(size[0]/2):R.ColliderDesc.capsule(Math.max(1e-3,(size[1]-size[0])/2),size[0]/2),offset=vector.set(...d.position).multiplyScalar(this.scale);
      shape.setTranslation(offset.x,offset.y,offset.z).setRotation(quat(eulerQuaternion(d.rotation))).setMass(Math.max(1e-4,d.mass*mass)).setFriction(s.friction).setRestitution(s.restitution).setActiveHooks(R.ActiveHooks.FILTER_CONTACT_PAIRS|R.ActiveHooks.FILTER_INTERSECTION_PAIRS).setActiveCollisionTypes(R.ActiveCollisionTypes.ALL);
      r.collider=world.createCollider(shape,r.body);this.physics.addPart(this.space,{object:this.object,component:this.component,collider:r.collider,part:r.index,apart:r.apart=new Set(),p:{layer:s.layer,mask:s.mask}});
      if(old){r.body.setLinvel(old.v,true);r.body.setAngvel(old.w,true);continue;}
      // Limbs keep the speed the animation gave them, on top of the speed of the object.
      const linear=new Vector3(...base),angular=new Vector3();if(delta>0&&r.previous){linear.addScaledVector(vector.copy(r.position).sub(r.previous.position),1/delta).clampLength(0,60);spin(r.previous.rotation,r.rotation,angular).multiplyScalar(1/delta).clampLength(0,20);}r.body.setLinvel(xyz(linear),true);r.body.setAngvel(xyz(angular),true);
    }
    const live=this.rows.filter(r=>r.on);
    for(const r of live){const p=r.parent;if(!p?.body||r.joint?.isValid())continue;const back=p.rotation.clone().invert(),j=r.data.joint,angles=[j.twist,j.bend,j.side],locked=angles.reduce((m,a,i)=>a[0]===a[1]?m|1<<(i+3):m,7),anchor=r.position.clone().sub(p.position).applyQuaternion(back);
      const joint=world.createImpulseJoint(R.JointData.generic(xyz(anchor),{x:0,y:0,z:0},{x:1,y:0,z:0},locked),p.body,r.body,true);r.joint=joint;joint.setContactsEnabled(false);
      const second=eulerQuaternion(j.frame),first=eulerQuaternion(j.parentFrame);angles.forEach((a,i)=>{if(a[0]!==a[1])joint.rawSet.jointSetLimits(joint.handle,i+3,a[0]*rad,a[1]*rad);else if(a[0])second.multiply(new Quaternion().setFromAxisAngle(new Vector3(i===0?1:0,i===1?1:0,i===2?1:0),-a[0]*rad));});
      applyJointFrames(R,joint,{anchorA:anchor,anchorB:new Vector3(),first,second},3);}
    // Parts that already touch in this pose (thighs, upper arm and chest) never push each other apart.
    for(const a of live)for(const b of live)if(a.index<b.index&&(this.neighbours(a,b)||a.collider.contactCollider(b.collider,.005)))a.apart.add(b.index);
    this.mode();this.flush();
  }
  neighbours(a,b){return a.parent===b||b.parent===a||a.parent&&a.parent===b.parent;}
  destroyBody(r){if(!r.body)return;if(r.joint?.isValid())this.space.world.removeImpulseJoint(r.joint,true);r.joint=null;if(r.collider)this.physics.removePart(this.space,r.collider.handle);this.space.world.removeRigidBody(r.body);r.body=r.collider=null;r.on=false;
    for(const child of this.rows)if(child.parent===r)child.joint=null;}
  destroy(){for(const r of this.rows)this.destroyBody(r);if(this.stand){this.space.world.removeRigidBody(this.stand);this.stand=null;}if(this.owns){this.owns=false;this.record=null;this.physics.ownBodies(this.object,null);}this.frozen=false;this.pending=false;}
  // Newton-seconds on one part: by bone name, else the part nearest to a world position.
  impulse({bone='',value,position}){this.queue.push({bone,value,position});if(!this.pending&&this.root)this.flush();}
  flush(){const live=this.rows.filter(r=>r.on&&r.body);if(!live.length)return;if(this.frozen)this.thaw();for(const {bone,value,position} of this.queue.splice(0)){let row=bone?this.find(bone):position?this.nearest(position):this.top;while(row&&!row.on)row=row.parent;row??=this.top;const at=!bone&&position?{x:position[0],y:position[1],z:position[2]}:row.body.worldCom();row.body.applyImpulseAtPoint({x:value[0],y:value[1],z:value[2]},at,true);if(this.settled)this.calm(false);}}
  nearest(position){const p={x:position[0],y:position[1],z:position[2]},live=this.rows.filter(r=>r.collider);let best=null,distance=Infinity;
    if(live.length)for(const r of live){const h=r.collider.projectPoint(p,true),d=Math.hypot(h.point.x-p.x,h.point.y-p.y,h.point.z-p.z);if(d<distance){distance=d;best=r;}}
    else{this.readBones();for(const r of this.rows){const c=new Vector3(...r.data.position).multiplyScalar(this.scale).applyQuaternion(r.rotation).add(r.position),d=c.distanceTo(new Vector3(...position))-Math.max(...r.data.size)*this.scale/2;if(d<distance){distance=d;best=r;}}}return best;}
  // A frozen ragdoll keeps its pose and can still be hit, but costs the solver nothing.
  freeze(){if(this.frozen||!this.full)return;this.frozen=true;const type=this.space.R.RigidBodyType.Fixed;for(const r of this.rows)r.body?.setBodyType(type,false);this.space.structure=(this.space.structure||0)+1;}
  thaw(){this.frozen=false;const type=this.space.R.RigidBodyType.Dynamic;for(const r of this.rows)if(r.on)r.body.setBodyType(type,true);this.space.structure=(this.space.structure||0)+1;}

  restore(){if(this.wrote){this.apply('anim');this.wrote=false;}}
  // After animation: remember its pose, build requested bodies and move the parts that only follow the animation.
  prepare(delta){
    if(!this.active)return;this.saveAnimation();
    if(this.state==='getup')return;this.readBones();if(this.pending)this.create(delta);
    for(const r of this.rows)if(r.anchor&&r.body){r.body.setNextKinematicTranslation(xyz(r.position));r.body.setNextKinematicRotation(quat(r.rotation));}
  }
  drive(dt){
    if(!this.active||this.pending||this.state==='getup'||this.frozen)return;const strength=Math.min(1,this.strength),e=new Vector3(),w=new Vector3(),a=new Matrix3(),b=new Matrix3(),q=new Quaternion(),target=new Quaternion();
    if(strength>0)for(const r of this.rows){if(!r.on||!r.parent?.body)continue;const p=r.parent;target.copy(p.body.rotation()).multiply(q.copy(p.rotation).invert()).multiply(r.rotation);
      // Turn towards the animated angle between the two bones; the solver-free impulse never overshoots, so any strength is stable.
      spin(q.copy(r.body.rotation()),target,e).multiplyScalar(Math.min(.5/dt,4+36*strength));w.copy(p.body.angvel()).sub(r.body.angvel()).add(e);symmetric(a,r.body);symmetric(b,p.body);for(let i=0;i<9;i++)a.elements[i]+=b.elements[i];
      const determinant=a.determinant();if(!(determinant>0))continue;w.applyMatrix3(a.invert()).multiplyScalar(strength);r.body.applyTorqueImpulse(xyz(w),true);if(p.on)p.body.applyTorqueImpulse(xyz(w.negate()),true);}
    if(this.full&&this.balance>0){const root=this.root.body,share=Math.min(1,this.balance),gain=Math.min(.5/dt,4+26*share),v=root.linvel(),at=root.translation(),pull=new Vector3().copy(this.root.position).sub(at).multiplyScalar(gain).sub(v).multiplyScalar(share),lift=9.81*dt*share*this.settings.gravityScale;
      for(const r of this.rows)if(r.on){const m=r.body.mass();r.body.applyImpulse({x:pull.x*m,y:(pull.y+lift)*m,z:pull.z*m},true);}
      spin(q.copy(root.rotation()),this.root.rotation,e).multiplyScalar(gain).sub(w.copy(root.angvel())).multiplyScalar(share);e.applyMatrix3(symmetric(a,root).invert());root.applyTorqueImpulse(xyz(e),true);}
  }
  // Writes the bodies into the bones. Bones between and below bodies keep the held or the live animation pose.
  write(delta){
    if(!this.active||this.pending)return;this.age+=delta;
    if(this.state==='getup')return this.writeGetUp(delta);
    if(this.duration>0&&this.age>=this.duration)this.leaving=true;
    if(this.leaving){this.weight-=delta/Math.max(1e-3,this.blend??this.settings.blendTime);if(this.weight<=0){this.apply('anim');this.wrote=false;this.destroy();this.state='off';this.weight=0;return 'stopped';}}
    const live=this.rows.filter(r=>r.on);
    if(this.full&&!this.balance)this.followRoot();
    const loose=this.strength<=0&&!this.leaving&&this.full;if(loose)this.apply('hold');
    const inverse=new Quaternion(),q=new Quaternion(),p=new Vector3(),s=new Vector3(),m=new Matrix4(),share=smooth(this.weight);
    this.root.bone.parent.updateWorldMatrix(true,false);
    for(const {node} of this.bones){const r=this.byNode.get(node),parent=node.parent;if(r?.on){parent.matrixWorld.decompose(p,inverse,s);inverse.invert().multiply(q.copy(r.body.rotation()));node.quaternion.slerp(inverse,share);
        if(r===this.root){p.copy(r.body.translation()).applyMatrix4(m.copy(parent.matrixWorld).invert());node.position.lerp(p,share);}}
      node.updateMatrix();node.matrixWorld.multiplyMatrices(parent.matrixWorld,node.matrix);}
    this.wrote=true;
    let speed=0,awake=0;for(const r of live){const v=r.body.linvel();speed=Math.max(speed,Math.hypot(v.x,v.y,v.z));if(!r.body.isSleeping()&&!this.frozen)awake++;}this.speed=speed;this.awake=awake;
    if(!loose)return;this.still=speed<(this.settled?.6:.2)||!awake?this.still+delta:0;
    if(this.settled){if(!this.still&&awake)this.calm(false);else if(awake&&this.still>=1)this.calm(true,3);}
    else if(this.still>=.5){this.calm(true);return 'settled';}
  }
  // A pile of jointed parts keeps trembling a little: at rest it is damped harder and harder until Rapier lets it sleep.
  // Never force body.sleep() here: a sleeping body jointed to or touching an awake one makes the solver blow up.
  calm(settled,more=1){this.settled=settled;this.still=0;const s=this.settings;for(const r of this.rows)if(r.on){r.body.setLinearDamping(settled?Math.max(2*more,s.drag):s.drag);r.body.setAngularDamping(settled?Math.max(10*more,s.angularDrag):s.angularDrag);}}
  // The floor below a point, ignoring this ragdoll and other loose parts.
  floor(point,reach){const {R,world}=this.space,hit=world.castRay(new R.Ray({x:point.x,y:point.y+.1*this.scale,z:point.z},{x:0,y:-1,z:0}),reach,true,undefined,undefined,undefined,undefined,c=>{const row=this.space.colliders.get(c.handle);return !!row&&row.object!==this.object&&row.part===undefined&&!c.isSensor();});return hit?point.y+.1*this.scale-hit.timeOfImpact:null;}
  // How far the object's position is above the ground it stands on (0 for a model whose origin is at its feet).
  footing(){let low=0;for(const c of this.object.components||[]){const p=c.properties||{};if(!/^(Capsule|Box|Sphere)Collider$/.test(c.type)||p.enabled===false||p.trigger)continue;const half=c.type==='BoxCollider'?p.extent?.[1]??.5:c.type==='SphereCollider'?p.radius??.5:(p.height??2)/2;low=Math.min(low,(p.center?.[1]??0)-half);}return -low*Math.abs(this.object.scale[1]);}
  followRoot(){const at=this.root.body.translation(),floor=this.floor(at,4*this.scale),height=this.footing();this.moved(this.object,[at.x,floor===null?at.y-(this.standing??=Math.max(0,this.root.position.y-this.object.position[1])):floor+height,at.z]);this.group.updateWorldMatrix(true,false);}
  faceUp(){const q=new Quaternion().copy(this.root.body?this.root.body.rotation():this.root.rotation);return this.facing.clone().applyQuaternion(q).y>0;}

  stop({getUp=true,blend}={}){
    if(!this.active||this.state==='getup')return;this.blend=blend;if(this.pending||!this.full||this.balance>0||!getUp){if(this.pending){this.destroy();this.state='off';this.weight=0;return;}this.leaving=true;if(this.full&&!this.balance)this.mode();return;}
    this.standUp();
  }
  standUp(){
    const up=this.faceUp(),clipName=up?this.settings.getUpFaceUp:this.settings.getUpFaceDown,q=new Quaternion().copy(this.root.body.rotation()),rest=this.asset.up?new Vector3(...this.asset.up):new Vector3(0,1,0),along=rest.clone().applyQuaternion(q).setY(0);
    const clip=clipName?(this.group.userData.animations||[]).find(c=>c.name===clipName):null;if(clipName&&!clip)throw Error((this.object.name||this.object.id)+': 일어나기 클립이 모델에 없어요: '+clipName+'. 있는 클립: '+((this.group.userData.animations||[]).map(c=>c.name).join(', ')||'없음'));
    this.root.bone.updateWorldMatrix(true,true);const world=this.root.bone.matrixWorld.clone();this.hold();
    // Turn the object so that the first frame of the clip (or the standing pose) lies along the body.
    this.clip=clip;this.mixer=clip?new AnimationMixer(this.group):null;if(clip){this.mixer.clipAction(clip).play();this.mixer.setTime(0);}else this.apply('anim');
    this.group.updateWorldMatrix(true,true);const now=new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(this.root.bone.matrixWorld)),from=(clip?rest:this.facing).clone().applyQuaternion(now).setY(0);if(!clip&&up)along.negate();
    let yaw=0;if(from.length()>.05&&along.length()>.05)yaw=Math.atan2(along.x,along.z)-Math.atan2(from.x,from.z);
    const at=this.root.body.translation(),floor=this.floor(at,4*this.scale);this.destroy();const {R}=this.space;this.stand=this.space.world.createRigidBody(R.RigidBodyDesc.dynamic().setAdditionalMass(1).setEnabled(false));// takes pushes meant for the object until it is up
    this.owns=true;this.record={object:this.object,p:{},dim:3,body:this.stand,colliders:new Map()};this.physics.ownBodies(this.object,this.record);// still not walking
    this.moved(this.object,[at.x,floor===null?this.object.position[1]:floor+this.footing(),at.z],yaw);this.group.updateWorldMatrix(true,false);
    this.apply('hold');const bone=this.root.bone;bone.parent.updateWorldMatrix(true,false);new Matrix4().copy(bone.parent.matrixWorld).invert().multiply(world).decompose(bone.position,bone.quaternion,new Vector3());this.hold();
    this.state='getup';this.time=0;this.leaving=false;this.wrote=true;this.settled=false;
  }
  writeGetUp(delta){
    this.time+=delta;const blend=Math.max(.05,this.blend??this.settings.blendTime),length=this.clip?.duration||0,out=.25;
    const lerpFrom=(pose,share)=>{for(const b of this.bones){const p=b[pose].p.clone().lerp(b.node.position,share),q=b[pose].q.clone().slerp(b.node.quaternion,share);b.node.position.copy(p);b.node.quaternion.copy(q);}};
    if(this.clip&&this.time<length+out){this.mixer.setTime(Math.min(this.time,length-1e-4));if(this.time>length)lerpFrom('anim',1-smooth((this.time-length)/out));}else this.apply('anim');
    if(this.time<blend)lerpFrom('hold',smooth(this.time/blend));this.root.bone.updateWorldMatrix(true,true);this.wrote=true;
    if(this.time>=Math.max(blend,this.clip?length+out:0)){this.finishGetUp();return 'up';}
  }
  finishGetUp(){this.mixer?.stopAllAction();this.mixer=this.clip=null;this.apply('anim');this.wrote=false;this.destroy();this.state='off';this.weight=0;this.object.velocity=[0,0,0];}
  dispose(){if(this.active)this.restore();this.destroy();this.state='off';}
  snapshot(){const p=this.root.body?.translation()||this.root.position;return {state:this.state,bone:this.active?this.top.data.bone:'',bodies:this.rows.filter(r=>r.on).length,awake:this.awake||0,settled:this.settled,frozen:!!this.frozen,faceUp:this.faceUp(),strength:this.active?this.strength:0,weight:+this.weight.toFixed(3),speed:+(this.speed||0).toFixed(3),position:[p.x,p.y,p.z].map(v=>+v.toFixed(4))};}
}
