// What a game or a sequence asks of the controls of one object, and the rig that answers. Kept beside the object, so the
// Control Rig component, the animation graph node, sequences and blueprint nodes all speak about the same controls.
import {Matrix4,PropertyBinding,Quaternion,Vector3,Euler} from 'three';
import {ControlRig,rigNodes} from './control-rig.js';
import {sceneWorldMatrix} from './scene-runtime.js';

const states=new WeakMap(),rad=Math.PI/180;
export const controlSpaces=['local','component','world'];
export function rigStateOf(object){let s=states.get(object);if(!s)states.set(object,s={rows:new Map(),version:0,instance:null});return s;}
export const peekRigState=object=>states.get(object);
const rowOf=(s,name)=>{let row=s.rows.get(name);if(!row)s.rows.set(name,row={weight:1,goal:1,rate:0,channels:new Map(),follow:null});return row;};
// channel: position, rotation (degrees), scale or value; null takes the request back.
export function setRigChannel(object,name,channel,value,space='local'){const s=rigStateOf(object);s.version++;if(value===null||value===undefined){const row=s.rows.get(name);row?.channels.delete(channel);if(row&&!row.channels.size&&!row.follow)s.rows.delete(name);return;}const row=rowOf(s,name);row.channels.set(channel,{value,space});if(row.goal===0){row.goal=1;row.rate=0;row.weight=1;}}
export const rigChannel=(object,name,channel)=>{const c=states.get(object)?.rows.get(name)?.channels.get(channel);return c&&c.space==='local'?c.value:null;};
export function followRigObject(object,name,target,{position=[0,0,0],rotation=[0,0,0],rotate=true}={}){const s=rigStateOf(object);rowOf(s,name).follow={target,position,rotation,rotate};s.version++;}
// Blends the request in or out over seconds; at 0 the request is forgotten.
export function weighRigControl(object,name,goal,seconds=0,start){const s=rigStateOf(object),row=s.rows.get(name);if(!row)return;if(start!==undefined)row.weight=start;row.goal=Math.max(0,Math.min(1,goal));row.rate=seconds>0?Math.abs(row.goal-row.weight)/seconds:Infinity;if(!(seconds>0))row.weight=row.goal;s.version++;}
export function clearRigControls(object,name,seconds=0){const s=states.get(object);if(!s)return;for(const key of name?[name]:[...s.rows.keys()])if(seconds>0)weighRigControl(object,key,0,seconds);else s.rows.delete(key);s.version++;}
// The number control that switches the IK whose goal is this control.
export const switchOf=(data,name)=>data.nodes.find(n=>['twoBone','fabrik','ccd','spline'].includes(n.type)&&(n.goal?.control===name||n.pole?.control===name||n.points?.some(p=>p.control===name))&&n.weight?.control)?.weight.control||'';

// True when solving back and forward again changes nothing until a control is asked for, so an untouched rig costs nothing.
const transparent=data=>{const start=new Map(data.controls.map(c=>[c.name,Number(c.value??0)])),off=v=>v===0||v?.control!==undefined&&start.get(v.control)===0,values=new Map(data.nodes.filter(n=>n.type==='math'&&n.op==='multiply').map(n=>[n.id,off(n.a)||off(n.b)])),silent=v=>off(v)||v?.node!==undefined&&values.get(v.node);
  return data.nodes.every(n=>n.enabled===false||rigNodes[n.type].out&&n.type!=='spring'||(n.type==='transform'?n.from?.control!==undefined&&(n.weight??1)===1:n.type==='twoBone'?n.goal?.control!==undefined&&(!n.pole||n.pole.control!==undefined)&&!n.stretch:n.type==='rotate'?silent(n.amount??1):silent(n.weight??1)));};
const matrix=new Matrix4(),inverse=new Matrix4(),goalMatrix=new Matrix4(),p=new Vector3(),q=new Quaternion(),q2=new Quaternion(),s=new Vector3(),euler=new Euler(),toQuaternion=(out,r)=>out.setFromEuler(euler.set(r[0]*rad,r[1]*rad,r[2]*rad,'XYZ')),smooth=w=>w*w*(3-2*w);
export class RigInstance{
  constructor(data,group,object,objects){this.data=data;this.group=group;this.object=object;this.objects=objects;this.rig=new ControlRig(data,group);this.transparent=transparent(data);this.moving=data.nodes.some(n=>n.type==='spring'&&n.enabled!==false);this.input=this.rig.pose.map(v=>v.slice());this.output=this.rig.pose.map(v=>v.slice());this.held=false;this.solved=-1;this.debug={rig:'',ms:0,error:0,idle:false,overrides:[]};rigStateOf(object).instance=this;}
  world(){return sceneWorldMatrix(this.object,this.objects());}
  advance(state,delta){let live=false;for(const [name,row] of state.rows){if(row.weight!==row.goal){const step=row.rate*delta;row.weight=row.weight<row.goal?Math.min(row.goal,row.weight+step):Math.max(row.goal,row.weight-step);live=true;}if(row.goal===0&&row.weight===0){state.rows.delete(name);live=true;}if(row.follow||[...row.channels.values()].some(c=>c.space==='world'))live=true;}return live;}
  // rig.pose holds the incoming pose. Leaves the result there; false when nothing had to be done.
  run(delta,{follow=true,controls=null}={}){
    const start=performance.now(),state=rigStateOf(this.object),rig=this.rig,moving=this.advance(state,delta),initial=controls&&Object.keys(controls).length?controls:null;
    this.debug.idle=follow&&this.transparent&&!state.rows.size&&!initial;if(this.debug.idle){this.debug.overrides=[];return false;}
    if(!follow&&!moving&&!this.moving&&this.solved===state.version&&this.initial===initial)return null;this.initial=initial;this.solved=state.version;
    for(const c of rig.controls)rig.resetControl(c);if(follow)rig.invert();else rig.restPose();if(initial)for(const [name,v] of Object.entries(initial))if(rig.controlIndex.has(name))rig.set(name,v);
    if(state.rows.size||this.moving){matrix.copy(this.world());inverse.copy(matrix).invert();rig.world=matrix;}
    this.debug.overrides=[];if(state.rows.size)for(const i of rig.order){const c=rig.controls[i],row=state.rows.get(c.name);if(!row)continue;const w=smooth(row.weight);this.debug.overrides.push(c.name);if(w<=0)continue;this.override(c,row,w);}
    rig.solve(delta);this.debug.error=rig.error;this.debug.ms+=(performance.now()-start-this.debug.ms)*.1;return true;
  }
  override(c,row,w){
    const rig=this.rig,mix=(a,b)=>b.map((v,k)=>a[k]+(v-a[k])*w);
    if(!c.pose){const v=row.channels.get('value');if(v)rig.set(c.name,{value:c.type==='bool'?(w>.5?v.value:c.number):c.number+(Number(v.value)-c.number)*w});return;}
    const place=(position,quaternion)=>{const g=rig.controlGlobal(rig.controlIndex.get(c.name));rig.setGlobal(c.name,{...(position?{position:w<1?position.lerp(g.p,1-w):position}:{}),...(quaternion?{quaternion:w<1?quaternion.slerp(g.q,1-w):quaternion}:{})});};
    if(row.follow){const o=this.objects().find(o=>o.id===row.follow.target&&o.poolActive!==false&&!o.destroying);if(o){goalMatrix.copy(sceneWorldMatrix(o,this.objects()));goalMatrix.decompose(p,q,s);p.fromArray(row.follow.position).applyMatrix4(goalMatrix).applyMatrix4(inverse);q.multiply(toQuaternion(q2,row.follow.rotation));q.premultiply(q2.setFromRotationMatrix(turnOf(inverse)));place(p,row.follow.rotate?q:null);}}
    for(const [channel,{value,space}] of row.channels){
      if(channel==='scale'){rig.set(c.name,{scale:mix(c.v.s.toArray(),value)});continue;}
      if(space==='local'){if(channel==='position')rig.set(c.name,{position:mix(c.v.p.toArray(),value)});else if(w>=1)rig.set(c.name,{rotation:value});else rig.set(c.name,{quaternion:toQuaternion(q,value).slerp(c.v.q,1-w)});continue;}
      if(channel==='position'){p.fromArray(value);if(space==='world')p.applyMatrix4(inverse);place(p,null);}else{toQuaternion(q,value);if(space==='world')q.premultiply(q2.setFromRotationMatrix(turnOf(inverse)));place(null,q);}}
  }
  // After the animation has written the bones: reads them, solves and writes the result. A bone that still holds the last
  // result was not animated since, so its earlier value is the input; nothing builds up from frame to frame.
  post(delta,{weight=1,...options}={}){
    const rig=this.rig,w=Math.max(0,Math.min(1,weight)),same=(a,b)=>{for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;return true;};rig.readBones();for(let k=0;k<rig.pose.length;k++){if(this.held&&same(rig.pose[k],this.output[k]))rig.pose[k].set(this.input[k]);else this.input[k].set(rig.pose[k]);}
    const result=w>0?this.run(delta,options):false;if(result===false){if(this.held){rig.writeBones();this.held=false;}this.solved=-1;return false;}
    if(result){this.result??=rig.pose.map(v=>v.slice());for(let k=0;k<rig.pose.length;k++)this.result[k].set(rig.pose[k]);}else for(let k=0;k<rig.pose.length;k++)rig.pose[k].set(this.result[k]);rig.stamp++;
    if(w<1){blendPose(rig.pose,this.input,w);rig.stamp++;}rig.writeBones();for(let k=0;k<rig.pose.length;k++)this.output[k].set(rig.pose[k]);this.held=true;return true;
  }
  // A control in the wanted space after the last solve.
  read(name,space='component'){const rig=this.rig,c=rig.control(name);if(!c.pose)return {position:[0,0,0],rotation:[0,0,0],value:c.number};if(space==='local'){const v=rig.read(name);return {...v,value:0};}const g=rig.controlGlobal(rig.controlIndex.get(name));p.copy(g.p);q.copy(g.q);if(space==='world'){const m=this.world();p.applyMatrix4(m);q.premultiply(q2.setFromRotationMatrix(turnOf(m)));}euler.setFromQuaternion(q,'XYZ');return {position:p.toArray(),rotation:[euler.x/rad,euler.y/rad,euler.z/rad],value:0};}
  dispose(){const state=states.get(this.object);if(state?.instance===this)state.instance=null;this.rig.dispose();}
}
const turn=new Matrix4(),turnOf=m=>turn.extractRotation(m);
export function blendPose(pose,from,w){for(let k=0;k<pose.length;k++)if(k%3===1){q.fromArray(from[k]).slerp(q2.fromArray(pose[k]),w).toArray(pose[k]);}else for(let j=0;j<3;j++)pose[k][j]=from[k][j]+(pose[k][j]-from[k][j])*w;}

// The Control Rig node of an animation graph: the pose of its input goes through the rig.
export class GraphRig{
  constructor(player,node,data,slot,path){this.node=node;this.instance=new RigInstance(data,player.group,player.object,player.objects||(()=>[player.object]));this.instance.debug.rig=path;const rig=this.instance.rig;this.slots=[];
    for(const bone of rig.bones)for(const property of ['position','quaternion','scale']){const binding=PropertyBinding.create(bone.object,'.'+property);binding.displayName=bone.name+'.'+property;binding.bind();this.slots.push(slot(bone.object.uuid+'|'+property+'|',Array.from(rig.slots[this.slots.length].rest),property==='quaternion'?'quaternion':'number',bone.object,binding));}
    this.source=rig.pose.map(v=>v.slice());}
  apply(pose,weight,delta){const rig=this.instance.rig;for(let k=0;k<this.slots.length;k++){this.source[k].set(pose[this.slots[k]]);rig.pose[k].set(this.source[k]);}rig.stamp++;if(weight<=0)return;const p=this.node.properties,result=this.instance.run(delta,{follow:p.follow!==false});if(result===false)return;if(result===null)for(let k=0;k<rig.pose.length;k++)rig.pose[k].set(this.last[k]);else{this.last??=rig.pose.map(v=>v.slice());for(let k=0;k<rig.pose.length;k++)this.last[k].set(rig.pose[k]);}if(weight<1)blendPose(rig.pose,this.source,weight);rig.stamp++;for(let k=0;k<this.slots.length;k++)pose[this.slots[k]].set(rig.pose[k]);}
  dispose(){this.instance.dispose();}
}
