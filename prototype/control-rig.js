// Control Rig: controls a person drags or a game sets, and an ordered list of nodes that turns them into a bone pose.
// Forward solve: controls -> bones. Backward solve: a bone pose -> controls, so any animation can be edited with controls.
// The rig works in component space (the model's own space, metres). A control's value is relative to its rest pose, so
// zero position and rotation always means "as the model was made", in the model's axes, whatever axes the bones have.
import {Euler,Matrix4,Quaternion,Vector3} from 'three';
import {AnimationIK,animationIKDefaults} from './animation-ik.js';
import {FullBodyIK} from './animation-full-body.js';
import {animationBindTransform} from './animation-skeleton.js';
import {controlRigErrors,isPoseControl,rigErrorText,rigNodeDefaults,rigNodes} from './control-rig-assets.js';
export * from './control-rig-assets.js';

const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v),own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k),reference=v=>object(v)&&(own(v,'control')||own(v,'bone')||own(v,'node'));
const vector=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
const rad=Math.PI/180,xform=()=>({p:new Vector3(),q:new Quaternion(),s:new Vector3(1,1,1)}),copyT=(o,a)=>{o.p.copy(a.p);o.q.copy(a.q);o.s.copy(a.s);return o;};
const v1=new Vector3(),v2=new Vector3(),v3=new Vector3(),v4=new Vector3(),q1=new Quaternion(),q2=new Quaternion(),euler=new Euler();
// out may be b.
function mulT(o,a,b){v1.copy(b.p).multiply(a.s).applyQuaternion(a.q).add(a.p);o.q.multiplyQuaternions(a.q,b.q);o.s.multiplyVectors(a.s,b.s);o.p.copy(v1);return o;}
function invMulT(o,a,b){q1.copy(a.q).conjugate();v1.copy(b.p).sub(a.p).applyQuaternion(q1).divide(a.s);o.q.multiplyQuaternions(q1,b.q);o.s.set(b.s.x/a.s.x,b.s.y/a.s.y,b.s.z/a.s.z);o.p.copy(v1);return o;}
const eulerQ=(q,r)=>q.setFromEuler(euler.set(r[0]*rad,r[1]*rad,r[2]*rad,'XYZ')),toEuler=(q,out=[0,0,0])=>{euler.setFromQuaternion(q,'XYZ');out[0]=euler.x/rad;out[1]=euler.y/rad;out[2]=euler.z/rad;return out;};
const identity=xform();
// The same rotation written with angles close to the previous ones, so keys never spin the long way round.
export function closestEuler(r,previous){if(!previous)return [...r];const near=(v,p)=>v+Math.round((p-v)/360)*360,a=r.map((v,i)=>near(v,previous[i])),b=[r[0]+180,180-r[1],r[2]+180].map((v,i)=>near(v,previous[i])),far=e=>e.reduce((n,v,i)=>n+Math.abs(v-previous[i]),0);return far(b)<far(a)-1e-6?b:a;}

export class ControlRig{
  constructor(data,group){
    this.data=data;this.group=group;this.object={id:'control-rig',position:[0,0,0],rotation:[0,0,0],scale:[1,1,1]};this.slots=[];this.slotKeys=new Map();this.pose=[];this.stamp=1;this.bones=[];this.byName=new Map();this.world=null;
    // Bones with the fixed nodes between them (an Armature node with its own scale or turn) folded into one transform.
    const index=new Map();group.traverse(o=>{if(!o.isBone)return;if(this.byName.has(o.name))throw Error('뼈 이름이 겹쳐요: '+o.name);const bind=animationBindTransform(o),rest={p:bind.position.clone(),q:bind.quaternion.clone(),s:bind.scale.clone()};let parent=o.parent,fixed=null;while(parent&&parent!==group&&!index.has(parent)){const t=animationBindTransform(parent),local={p:t.position.clone(),q:t.quaternion.clone(),s:t.scale.clone()};fixed=fixed?mulT(fixed,local,fixed):local;parent=parent.parent;}
      const i=this.bones.length,row={object:o,name:o.name,parent:index.has(parent)?index.get(parent):-1,fixed,rest,g:xform(),frame:xform(),restG:xform(),stamp:0};index.set(o,i);this.bones.push(row);this.byName.set(o.name,i);
      for(const [k,key] of ['position','quaternion','scale'].entries()){const value=[rest.p,rest.q,rest.s][k].toArray();this.slotKeys.set(o.uuid+'|'+key+'|',this.slots.length);this.slots.push({rest:Float64Array.from(value)});this.pose.push(Float64Array.from(value));}});
    if(!this.bones.length)throw Error('뼈가 있는 모델이 필요해요: '+(data.model||group.name));
    const errors=controlRigErrors(data,this.byName.keys());if(errors.length)throw Error('컨트롤 릭을 고쳐 주세요: '+rigErrorText(errors));
    for(let i=0;i<this.bones.length;i++)copyT(this.bones[i].restG,this.global(i));
    this.controls=data.controls.map(c=>{const bind=c.bone&&this.bones[this.byName.get(c.bone)].restG,rest=xform();if(c.position)rest.p.fromArray(c.position);else if(bind)rest.p.copy(bind.p);if(c.rotation)eulerQ(rest.q,c.rotation);return {name:c.name,spec:c,type:c.type||'transform',pose:isPoseControl(c),parent:-1,rest,offset:xform(),v:xform(),r:[0,0,0],number:Number(c.value??0),g:xform(),frame:xform(),stamp:0};});
    this.controlIndex=new Map(this.controls.map((c,i)=>[c.name,i]));for(const c of this.controls){if(c.spec.parent)c.parent=this.controlIndex.get(c.spec.parent);invMulT(c.offset,c.parent<0?identity:this.controls[c.parent].rest,c.rest);}
    this.order=[];const visit=i=>{if(this.order.includes(i))return;if(this.controls[i].parent>=0)visit(this.controls[i].parent);this.order.push(i);};this.controls.forEach((_,i)=>visit(i));
    this.outputs=new Map();this.drivers=new Map();this.neutral=new Set();this.solvers=[];this.springs=[];this.nodes=data.nodes.filter(n=>n.enabled!==false||rigNodes[n.type].out).map(n=>this.compile({...rigNodeDefaults(n.type),...n}));this.error=0;
  }
  // AnimationIK and FullBodyIK ask their owner for pose slots; every bone already has one.
  slot(key){const i=this.slotKeys.get(key);if(i===undefined)throw Error('릭 뼈를 찾지 못했어요.');return i;}
  rootLocked(){return true;}
  global(i){const b=this.bones[i];if(b.stamp===this.stamp)return b.g;const parent=b.parent<0?identity:this.global(b.parent);if(b.fixed)mulT(b.frame,parent,b.fixed);else copyT(b.frame,parent);const k=i*3,l=local;l.p.fromArray(this.pose[k]);l.q.fromArray(this.pose[k+1]);l.s.fromArray(this.pose[k+2]);mulT(b.g,b.frame,l);b.stamp=this.stamp;return b.g;}
  // Moves a bone to a component-space transform; children follow.
  place(i,t,w=1,position=true,rotation=true,scale=false){if(w<=0)return;this.global(i);const b=this.bones[i],k=i*3,l=invMulT(local,b.frame,t);
    if(position){if(w<1)l.p.lerp(v1.fromArray(this.pose[k]),1-w);l.p.toArray(this.pose[k]);}if(rotation){l.q.normalize();if(w<1)l.q.slerp(q1.fromArray(this.pose[k+1]),1-w);l.q.toArray(this.pose[k+1]);}if(scale){if(w<1)l.s.lerp(v1.fromArray(this.pose[k+2]),1-w);l.s.toArray(this.pose[k+2]);}this.stamp++;}
  controlStamp=1;
  controlGlobal(i){const c=this.controls[i];if(c.stamp===this.controlStamp)return c.g;mulT(c.frame,c.parent<0?identity:this.controlGlobal(c.parent),c.offset);mulT(c.g,c.frame,c.v);c.stamp=this.controlStamp;return c.g;}
  control(name){const i=this.controlIndex.get(name);if(i===undefined)throw Error('릭에 없는 컨트롤이에요: '+name);return this.controls[i];}
  // position, rotation (degrees) and scale are relative to the rest pose; value is for number and on/off controls.
  set(name,{position,rotation,quaternion,scale,value}={}){const c=this.control(name),limits=c.spec.limits||{},clamp=(v,range)=>range?v.map((x,i)=>Math.max(range[0][i],Math.min(range[1][i],x))):v;
    if(!c.pose){if(value===undefined)return;const v=Number(value);if(!Number.isFinite(v))throw Error('숫자를 적어 주세요: '+name);const range=c.type==='bool'?[0,1]:limits.value;c.number=range?Math.max(range[0],Math.min(range[1],v)):v;return;}
    for(const v of [position,rotation,scale])if(v!==undefined&&!vector(v))throw Error('숫자 세 개를 적어 주세요: '+name);
    if(position)c.v.p.fromArray(clamp(position,limits.position));if(quaternion){c.v.q.copy(quaternion);c.r=closestEuler(toEuler(c.v.q),c.r);if(limits.rotation)rotation=c.r;}if(rotation){c.r=clamp([...rotation],limits.rotation);eulerQ(c.v.q,c.r);}if(scale)c.v.s.fromArray(clamp(scale,limits.scale));this.controlStamp++;}
  // The same in component space, where scene tools and gameplay think.
  setGlobal(name,{position,quaternion}={}){const i=this.controlIndex.get(name),c=this.control(name);if(!c.pose)return;const g=this.controlGlobal(i),t=copyT(target,g);if(position)t.p.copy(position);if(quaternion)t.q.copy(quaternion);invMulT(t,c.frame,t);this.set(name,{...(position?{position:t.p.toArray()}:{}),...(quaternion?{quaternion:t.q}:{})});}
  read(name){const c=this.control(name);return c.pose?{position:c.v.p.toArray(),rotation:[...c.r],scale:c.v.s.toArray()}:{value:c.type==='bool'?c.number>.5:c.number};}
  readGlobal(name){const c=this.control(name);if(!c.pose)return {value:c.number};const g=this.controlGlobal(this.controlIndex.get(name));return {position:g.p.toArray(),rotation:toEuler(g.q)};}
  resetControl(c){copyT(c.v,identity);c.r=[0,0,0];c.number=Number(c.spec.value??0);this.controlStamp++;}
  reset(names){for(const c of this.controls)if(!names||names.includes(c.name))this.resetControl(c);if(!names)this.resetSprings();}
  resetSprings(){for(const s of this.springs)s.ready=false;}
  // Only what differs from the rest pose, for saving.
  values(){const out={},near=(a,b,e)=>a.every((v,i)=>Math.abs(v-b[i])<e);for(const c of this.controls){if(!c.pose){if(c.number!==Number(c.spec.value??0))out[c.name]={value:c.type==='bool'?c.number>.5:c.number};continue;}const v=this.read(c.name),row={};if(!near(v.position,[0,0,0],1e-6))row.position=v.position;if(!near(v.rotation,[0,0,0],1e-4))row.rotation=v.rotation;if(!near(v.scale,[1,1,1],1e-6))row.scale=v.scale;if(Object.keys(row).length)out[c.name]=row;}return out;}
  load(values){for(const c of this.controls)this.resetControl(c);for(const [name,v] of Object.entries(values||{}))if(this.controlIndex.has(name))this.set(name,v);}
  shown(name){const v=this.control(name).spec.visible;if(!v)return true;const on=this.control(v.replace(/^!/,'')).number>.5;return v[0]==='!'?!on:on;}
  // Pose of the real skeleton in and out.
  readBones(){for(let i=0;i<this.bones.length;i++){const o=this.bones[i].object,k=i*3;o.position.toArray(this.pose[k]);o.quaternion.toArray(this.pose[k+1]);o.scale.toArray(this.pose[k+2]);}this.stamp++;}
  restPose(){for(let i=0;i<this.slots.length;i++)this.pose[i].set(this.slots[i].rest);this.stamp++;}
  writeBones(){for(let i=0;i<this.bones.length;i++){const o=this.bones[i].object,k=i*3;o.position.fromArray(this.pose[k]);o.quaternion.fromArray(this.pose[k+1]);o.scale.fromArray(this.pose[k+2]);}}
  bonePosition(name){const i=this.byName.get(name);if(i===undefined)throw Error('모델에 없는 뼈예요: '+name);return this.global(i).p.toArray();}

  // {t(): transform now, rest: transform at rest or null} of a reference.
  source(ref){if(ref.control!==undefined){const i=this.controlIndex.get(ref.control);return {t:()=>this.controlGlobal(i),rest:this.controls[i].rest,control:i};}if(ref.bone!==undefined){const i=this.byName.get(ref.bone);return {t:()=>this.global(i),rest:this.bones[i].restG};}const row=this.outputs.get(ref.node);return {t:()=>row.value,rest:row.rest};}
  // Reads a number or an array of three.
  value(v){if(!reference(v)){const constant=v;return ()=>constant;}
    if(v.control!==undefined){const c=this.control(v.control);if(!c.pose)return ()=>c.number;if(v.get==='localPosition')return ()=>c.v.p.toArray();if(v.get==='localRotation')return ()=>c.r;}
    else if(v.node!==undefined){const row=this.outputs.get(v.node);if(!row.value?.q)return ()=>row.value;}
    const {t}=this.source(v),out=[0,0,0];return v.get==='rotation'?()=>toEuler(t().q,out):v.get==='scale'?()=>t().s.toArray(out):()=>t().p.toArray(out);}
  weight(v){const read=this.value(v);return ()=>Math.max(0,Math.min(1,read()));}
  // Where a bone goes when it follows a source: the source, with the bone's offset at rest kept.
  attached(ref,bone){const s=this.source(ref),b=this.bones[bone],out=xform(),offset=s.rest?invMulT(xform(),s.rest,b.restG):{p:new Vector3(),q:b.restG.q.clone(),s:b.restG.s.clone()},back=invMulT(xform(),offset,identity);
    // back undoes the offset: the control's transform for a given bone transform.
    return {get:()=>mulT(out,s.t(),offset),invert:s.control===undefined?null:g=>mulT(xform(),g,back),control:s.control};}
  drive(control,rank,solve){if(control===undefined)return;const old=this.drivers.get(control);if(!old||rank<old.rank)this.drivers.set(control,{rank,solve});}
  compile(n){
    const bone=n.bone&&this.byName.get(n.bone),w=n.weight===undefined?null:this.weight(n.weight),output=(value,rest)=>{const row={value,rest};this.outputs.set(n.id,row);return row;};
    if(n.type==='transform'){const a=this.attached(n.from,bone);if(a.invert)this.drive(a.control,0,()=>a.invert(this.global(bone)));return ()=>this.place(bone,a.get(),w(),n.position,n.rotation,n.scale);}
    if(n.type==='parent'){const rows=n.parents.map(p=>({a:this.attached(p.from,bone),w:this.weight(p.weight??1)})),out=xform();if(rows[0].a.invert)this.drive(rows[0].a.control,0,()=>rows[0].a.invert(this.global(bone)));
      return ()=>{let total=0;for(const r of rows){const k=r.w();if(k<=0)continue;const t=r.a.get();total+=k;if(total===k)copyT(out,t);else{out.p.lerp(t.p,k/total);out.q.slerp(t.q,k/total);}}if(total)this.place(bone,out,w(),n.position,n.rotation);};}
    if(n.type==='aim'){const s=this.source(n.target),axis=this.value(n.axis),up=this.value(n.up),limit=this.value(n.limit),b=this.bones[bone],inverse=b.restG.q.clone().conjugate(),out=xform();
      if(s.control!==undefined)this.drive(s.control,3,()=>{const g=this.global(bone);copyT(out,s.rest);out.p.fromArray(axis()).normalize().applyQuaternion(q1.multiplyQuaternions(g.q,inverse)).multiplyScalar(s.rest.p.distanceTo(b.restG.p)).add(g.p);return out;});
      return ()=>{const k=w();if(k<=0)return;const g=copyT(out,this.global(bone)),delta=q2.multiplyQuaternions(g.q,inverse),from=v2.fromArray(axis()).normalize().applyQuaternion(delta),to=v3.copy(s.t().p).sub(g.p);if(to.lengthSq()<1e-12)return;to.normalize();q1.setFromUnitVectors(from,to);const angle=2*Math.acos(Math.min(1,Math.abs(q1.w))),most=limit()*rad;if(angle>most)q1.slerp(q2.identity(),1-most/angle);g.q.premultiply(q1);
        const u=up();if(u[0]||u[1]||u[2]){const dir=v2.fromArray(axis()).normalize().applyQuaternion(q2.multiplyQuaternions(g.q,inverse)),now=v3.fromArray(u).applyQuaternion(q2).addScaledVector(dir,-v3.dot(dir)),want=v4.fromArray(u);want.addScaledVector(dir,-want.dot(dir));if(now.lengthSq()>1e-8&&want.lengthSq()>1e-8)g.q.premultiply(q1.setFromUnitVectors(now.normalize(),want.normalize()));}this.place(bone,g,k,false,true);};}
    if(n.type==='rotate'){const r=this.value(n.rotation),amount=this.value(n.amount),b=this.bones[bone],inverse=b.restG.q.clone().conjugate(),turn=new Quaternion();for(const v of [n.rotation,n.amount])if(v?.control!==undefined&&!this.control(v.control).pose)this.neutral.add(v.control);
      return ()=>{const k=amount();if(!k)return;const v=r(),t=copyT(target,this.global(bone));eulerQ(turn,[v[0]*k,v[1]*k,v[2]*k]);t.q.multiply(inverse).multiply(turn).multiply(b.restG.q);this.place(bone,t,1,false,true);};}
    if(n.type==='copy'){const from=this.byName.get(n.source),b=this.bones[bone],s=this.bones[from],out=xform(),inverse=s.restG.q.clone().conjugate();return ()=>{const g=this.global(from);out.q.multiplyQuaternions(g.q,inverse).multiply(b.restG.q);out.p.copy(g.p).sub(s.restG.p).add(b.restG.p);this.place(bone,out,w(),n.position,n.rotation);};}
    if(['twoBone','fabrik','ccd'].includes(n.type))return this.compileChain(n,w);
    if(n.type==='fullBody')return this.compileFullBody(n,w);
    if(n.type==='spline')return this.compileSpline(n,w);
    if(n.type==='blend'){const a=this.source(n.a),b=this.source(n.b),t=this.weight(n.t),row=output(xform(),a.rest),offset=a.rest&&b.rest?invMulT(xform(),b.rest,a.rest):null,moved=xform();
      // b is read through its rest offset to a, so two controls that rest apart blend their motion, not their gap.
      return ()=>{const k=t(),x=a.t(),y=offset?mulT(moved,b.t(),offset):b.t();row.value.p.lerpVectors(x.p,y.p,k);row.value.q.slerpQuaternions(x.q,y.q,k);row.value.s.lerpVectors(x.s,y.s,k);};}
    if(n.type==='compose'){const p=this.value(n.position),r=this.value(n.rotation),s=this.value(n.scale),base=n.in&&this.source(n.in),row=output(xform(),null);return ()=>{const t=row.value;t.p.fromArray(p());eulerQ(t.q,r());t.s.fromArray(s());if(base)mulT(t,base.t(),t);};}
    if(n.type==='remap'){const read=['value','fromMin','fromMax','toMin','toMax'].map(k=>this.value(n[k])),row=output(0,null);return ()=>{const [x,a,b,c,d]=read.map(r=>r());let t=b===a?0:(x-a)/(b-a);if(n.clamp)t=Math.max(0,Math.min(1,t));row.value=c+(d-c)*t;};}
    if(n.type==='math'){const [a,b,c]=['a','b','c'].map(k=>this.value(n[k])),row=output(0,null),run=mathOps[n.op];return ()=>{row.value=run(a(),b(),c());};}
    return this.compileSpring(n,output);
  }
  compileChain(n,w){
    const type={twoBone:'twoBoneIK',fabrik:'fabrik',ccd:'ccdIK'}[n.type],tip=this.byName.get(n.tip),goal=this.attached(n.goal,tip),pole=n.pole&&this.source(n.pole),mid=this.bones[tip].parent,root=n.type==='twoBone'?mid<0?-1:this.bones[mid].parent:this.byName.get(n.root);if(root<0)throw Error('IK 끝 뼈 위로 뼈가 두 개 있어야 해요: '+n.tip);
    const maxStretch=n.type==='twoBone'?this.value(n.maxStretch):null,solver=new AnimationIK(this,{id:n.id,name:n.id,type,properties:{...animationIKDefaults(type),root:this.bones[root].name,tip:n.tip,rotationMode:{goal:'target',keep:'component',free:'local'}[n.rotation],...(n.type==='twoBone'?{hintWeight:pole?1:0,allowStretch:n.stretch}:{iterations:n.iterations,precision:n.precision})}},key=>this.slot(key));this.solvers.push(solver);const o=solver.override={target:[0,0,0],hint:[0,0,0],rotation:[0,0,0]};
    if(goal.invert)this.drive(goal.control,1,()=>{const t=goal.invert(this.global(tip));t.s.copy(this.controls[goal.control].rest.s);return t;});
    if(pole?.control!==undefined)this.drive(pole.control,2,()=>{const a=this.global(root),b=this.global(mid),c=this.global(tip),rest=this.bones[mid].restG,dir=v2.copy(c.p).sub(a.p).normalize(),bend=v3.copy(b.p).sub(a.p),length=bend.length(),out=copyT(xform(),pole.rest),distance=pole.rest.p.distanceTo(rest.p);bend.addScaledVector(dir,-bend.dot(dir));
      // A straight limb has no bend to read: use where the pole rests, carried by the upper bone.
      if(bend.length()<length*1e-3)bend.copy(pole.rest.p).sub(rest.p).applyQuaternion(q2.copy(this.bones[root].restG.q).conjugate().premultiply(a.q)).addScaledVector(dir,-bend.dot(dir));if(bend.lengthSq()<1e-12)return out;out.p.copy(b.p).addScaledVector(bend.normalize(),distance);return out;});
    return ()=>{const k=w();if(k<=0)return;const g=goal.get();g.p.toArray(o.target);toEuler(g.q,o.rotation);if(pole)pole.t().p.toArray(o.hint);if(maxStretch)solver.p.maxStretch=Math.max(1,maxStretch());solver.apply(this.pose,k);this.stamp++;};
  }
  compileFullBody(n,w){
    const goals=n.goals.map((g,i)=>({id:'g'+i,bone:g.bone,at:this.attached(g.from,this.byName.get(g.bone)),w:this.weight(g.weight??1),r:this.weight(g.rotation??1)})),solver=new FullBodyIK(this,{id:n.id,name:n.id,type:'fullBodyIK',properties:{...animationIKDefaults('fullBodyIK'),root:n.root,iterations:n.iterations,precision:n.precision,rootBehavior:n.rootBehavior,effectors:goals.map(g=>({id:g.id,bone:g.bone,target:[0,0,0],targetActor:'',space:'component',weight:1,rotation:[0,0,0],rotationWeight:1}))}},key=>this.slot(key));this.solvers.push(solver);
    for(const g of goals)if(g.at.invert)this.drive(g.at.control,1,()=>{const t=g.at.invert(this.global(this.byName.get(g.bone)));t.s.copy(this.controls[g.at.control].rest.s);return t;});
    return ()=>{const k=w();if(k<=0)return;for(const g of goals){const t=g.at.get(),o=solver.effectors.get(g.id).override;t.p.toArray(o.target??=[0,0,0]);toEuler(t.q,o.rotation??=[0,0,0]);o.weight=g.w();o.rotationWeight=g.r();}solver.apply(this.pose,k);this.stamp++;};
  }
  compileSpline(n,w){
    const chain=[];for(let i=this.byName.get(n.tip);i>=0;i=this.bones[i].parent){chain.unshift(i);if(this.bones[i].name===n.root)break;}if(this.bones[chain[0]].name!==n.root||chain.length<2)throw Error('스플라인 시작 뼈는 끝 뼈의 조상이어야 해요: '+n.root);
    const points=n.points.map(p=>this.source(p)),count=chain.length,rest=chain.map(i=>this.bones[i].restG),along=[0];for(let i=1;i<count;i++)along.push(along[i-1]+rest[i].p.distanceTo(rest[i-1].p));const total=along[count-1],samples=8*(points.length-1)*4,line=Array.from({length:samples+1},()=>new Vector3()),lengths=new Float64Array(samples+1),spots=chain.map(()=>new Vector3()),out=xform(),ends=[points[0],points.at(-1)].map(s=>({s,inverse:(s.rest||identity).q.clone().conjugate(),d:new Quaternion()}));
    const at=(p,d)=>{if(d>=lengths[samples]){const a=line[samples-1],b=line[samples];return p.copy(b).addScaledVector(v2.copy(b).sub(a).normalize(),d-lengths[samples]);}let k=1;while(lengths[k]<d)k++;return p.lerpVectors(line[k-1],line[k],(d-lengths[k-1])/Math.max(1e-12,lengths[k]-lengths[k-1]));};
    const curve=()=>{const p=points.map(s=>s.t().p),last=p.length-1,get=(i,o)=>i<0?o.copy(p[0]).multiplyScalar(2).sub(p[1]):i>last?o.copy(p[last]).multiplyScalar(2).sub(p[last-1]):o.copy(p[i]);for(let i=0;i<=samples;i++){const u=i/samples*last,k=Math.min(last-1,Math.floor(u)),t=u-k,a=get(k-1,v1),b=get(k,v2),c=get(k+1,v3),d=get(k+2,v4),t2=t*t,t3=t2*t;line[i].set(0,0,0).addScaledVector(a,(-t3+2*t2-t)/2).addScaledVector(b,(3*t3-5*t2+2)/2).addScaledVector(c,(-3*t3+4*t2+t)/2).addScaledVector(d,(t3-t2)/2);lengths[i]=i?lengths[i-1]+line[i].distanceTo(line[i-1]):0;}};
    // Points read back from the bones they were nearest to at rest.
    points.forEach((s,k)=>{if(s.control===undefined)return;let best=0;for(let i=1;i<count;i++)if(rest[i].p.distanceToSquared(s.rest.p)<rest[best].p.distanceToSquared(s.rest.p))best=i;const offset=invMulT(xform(),rest[best],s.rest);this.drive(s.control,2,()=>mulT(xform(),this.global(chain[best]),offset));});
    return ()=>{const weight=w();if(weight<=0)return;curve();
      if(n.stretch)for(let i=0;i<count;i++)at(spots[i],along[i]/total*lengths[samples]);
      // Lengths kept: every joint is the first curve point one bone length away from the joint before.
      else{spots[0].copy(line[0]);let d=0;for(let i=1;i<count;i++){const length=along[i]-along[i-1];let a=d,b=d+length;for(let guard=0;guard<16&&at(v3,b).distanceTo(spots[i-1])<length;guard++){a=b;b+=length;}for(let step=0;step<24;step++){const m=(a+b)/2;if(at(v3,m).distanceTo(spots[i-1])<length)a=m;else b=m;}d=b;at(spots[i],d);v3.copy(spots[i]).sub(spots[i-1]).setLength(length);spots[i].copy(spots[i-1]).add(v3);}}
      for(const e of ends)e.d.multiplyQuaternions(e.s.t().q,e.inverse);
      for(let i=0;i<count;i++){copyT(out,this.global(chain[i]));out.p.copy(spots[i]);out.q.slerpQuaternions(ends[0].d,ends[1].d,total?along[i]/total:0).multiply(rest[i].q);if(i<count-1){v2.copy(rest[i+1].p).sub(rest[i].p).applyQuaternion(q2.copy(rest[i].q).conjugate().premultiply(out.q)).normalize();v3.copy(spots[i+1]).sub(spots[i]).normalize();out.q.premultiply(q2.setFromUnitVectors(v2,v3));}this.place(chain[i],out,weight,i===0||n.stretch,true);}};
  }
  compileSpring(n,output){
    const isRef=reference(n.value)&&!n.value.get,isTransform=isRef&&(n.value.bone!==undefined||n.value.control!==undefined&&this.control(n.value.control).pose||!!this.outputs.get(n.value.node)?.value?.q),source=isTransform?this.source(n.value):null,read=isTransform?()=>{const t=source.t();return [t.p.x,t.p.y,t.p.z,t.q.x,t.q.y,t.q.z,t.q.w];}:this.value(n.value),frequency=this.value(n.frequency),damping=this.value(n.damping),state={ready:false,x:[],v:[]},row=output(isTransform?xform():0,source?.rest||null);this.springs.push(state);const world=n.space==='world',point=new Vector3(),turn=new Quaternion();
    return delta=>{let goal=read();const single=typeof goal==='number';goal=single?[goal]:[...goal];const W=world&&!single&&this.world;if(W){point.fromArray(goal).applyMatrix4(W);point.toArray(goal);if(isTransform){turn.setFromRotationMatrix(rotationOnly(W));turn.multiply(q2.fromArray(goal,3)).toArray(goal,3);}}
      if(!state.ready||state.x.length!==goal.length){state.x=[...goal];state.v=goal.map(()=>0);state.ready=true;}if(isTransform&&goal[3]*state.x[3]+goal[4]*state.x[4]+goal[5]*state.x[5]+goal[6]*state.x[6]<0)for(let i=3;i<7;i++)goal[i]=-goal[i];
      const rate=2*Math.PI*Math.max(0,Math.min(30,frequency())),d=2*Math.max(0,damping())*rate,steps=Math.max(1,Math.min(60,Math.ceil(delta*240))),dt=Math.min(delta,.25)/steps;for(let s=0;s<steps&&dt>0;s++)for(let i=0;i<goal.length;i++){state.v[i]=(state.v[i]+rate*rate*(goal[i]-state.x[i])*dt)/(1+d*dt);state.x[i]+=state.v[i]*dt;}
      const x=state.x;if(isTransform){const t=row.value;t.p.fromArray(x);t.q.fromArray(x,3).normalize();if(W){t.p.applyMatrix4(inverseOf(W));t.q.premultiply(turn.setFromRotationMatrix(rotationOnly(W)).conjugate());}t.s.copy(source.t().s);}else if(single)row.value=x[0];else row.value=W?point.fromArray(x).applyMatrix4(inverseOf(W)).toArray():[...x];};
  }
  // Controls -> pose. The pose that is there first (rest or an animation) stays where no node writes.
  solve(delta=0){for(const run of this.nodes)run(delta);this.error=0;for(const s of this.solvers)if(s.debug.weight>=1&&s.debug.error>this.error)this.error=s.debug.error;return this;}
  // Pose -> controls. Solving forward again gives the same pose: FK controls hold every bone, IK goals and poles sit where
  // the limb already is. Number controls that add rotation go back to their start value; switches keep theirs.
  invert(){for(const name of this.neutral){const c=this.control(name);c.number=Number(c.spec.value??0);}for(const i of this.order){const c=this.controls[i],driver=this.drivers.get(i);if(!c.pose||!driver)continue;const t=driver.solve();this.controlGlobal(i);invMulT(c.v,c.frame,t);c.v.q.normalize();c.r=closestEuler(toEuler(c.v.q),c.r);this.controlStamp++;}return this;}
  // Same pose on the other side: values from each named control (or all) go to its mirror control across the model's X.
  mirror(names){const rows=[],plane=new Quaternion();for(const c of this.controls){const to=c.spec.mirror||(c.pose&&c.spec.mirror!==''?c.name:'');if(names&&!names.includes(c.name))continue;if(!to)continue;const other=this.control(to);if(!c.pose){rows.push([to,{value:c.number}]);continue;}
      // Into the parent's axes, reflected, and back into the other control's rest axes.
      plane.copy(c.offset.q);const p=c.v.p.clone().applyQuaternion(plane),q=plane.clone().multiply(c.v.q).multiply(plane.conjugate());p.x=-p.x;q.y=-q.y;q.z=-q.z;const back=other.offset.q.clone().conjugate();p.applyQuaternion(back);q.premultiply(back).multiply(other.offset.q);rows.push([to,{position:p.toArray(),rotation:closestEuler(toEuler(q),other.r),scale:c.v.s.toArray()}]);}
    for(const [name,v] of rows)this.set(name,v);return rows.map(r=>r[0]);}
  dispose(){for(const s of this.solvers)s.dispose();this.solvers.length=0;}
}
const local=xform(),target=xform();
const matrix=new Matrix4(),inverted=new Matrix4(),rotationOnly=m=>matrix.extractRotation(m),inverseOf=m=>inverted.copy(m).invert();
const each=(a,b,run)=>typeof a==='number'&&typeof b==='number'?run(a,b):[0,1,2].map(i=>run(typeof a==='number'?a:a[i],typeof b==='number'?b:b[i])),one=(a,run)=>typeof a==='number'?run(a):a.map(run),vec=a=>typeof a==='number'?[a,a,a]:a;
const mathOps={add:(a,b)=>each(a,b,(x,y)=>x+y),subtract:(a,b)=>each(a,b,(x,y)=>x-y),multiply:(a,b)=>each(a,b,(x,y)=>x*y),divide:(a,b)=>each(a,b,(x,y)=>y?x/y:0),min:(a,b)=>each(a,b,Math.min),max:(a,b)=>each(a,b,Math.max),lerp:(a,b,c)=>each(a,each(each(b,a,(x,y)=>x-y),c,(x,y)=>x*y),(x,y)=>x+y),clamp:(a,b,c)=>each(each(a,b,Math.max),c,Math.min),select:(a,b,c)=>(typeof a==='number'?a:a[0])>0?b:c,abs:a=>one(a,Math.abs),sin:a=>one(a,x=>Math.sin(x*rad)),cos:a=>one(a,x=>Math.cos(x*rad)),
  length:a=>Math.hypot(...vec(a)),distance:(a,b)=>Math.hypot(...each(vec(a),vec(b),(x,y)=>x-y)),dot:(a,b)=>vec(a).reduce((n,x,i)=>n+x*vec(b)[i],0),normalize:a=>{const v=vec(a),l=Math.hypot(...v);return l?v.map(x=>x/l):[0,0,0];},x:a=>vec(a)[0],y:a=>vec(a)[1],z:a=>vec(a)[2],combine:(a,b,c)=>[a,b,c].map(v=>typeof v==='number'?v:v[0])};
