// Control rigs outside a running game: a model's skeleton loaded once, keys written from poses, clips baked and read
// back. The editor session and the AI command share it.
import * as THREE from 'three';
import {loadHeadlessModel} from './headless-model.mjs';
import {projectBytes} from './project-bytes.mjs';
import {ControlRig,controlRigErrors,rigErrorText,rigNodes,controlShapes,controlTypes,rigLimits,isPoseControl} from '../prototype/control-rig.js';
import {rememberAnimationBindPose} from '../prototype/animation-skeleton.js';
import {switchOf} from '../prototype/control-rig-state.js';
import {RigPlayback,keyControls,poseRigAt,restValue} from '../prototype/control-rig-animation.js';

const round=v=>Array.isArray(v)?v.map(round):typeof v==='number'?Math.round(v*1e4)/1e4:v,own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
export async function loadRigModel(project,name){
  if(typeof name!=='string'||!/\.(glb|gltf|fbx)$/i.test(name))throw Error('뼈가 있는 모델 파일(.glb, .gltf, .fbx)을 골라 주세요. 받은 값: '+(name||'없음'));let model;
  if(/\.fbx$/i.test(name)){const {installNativeAssets}=await import('./native-game-platform.mjs'),assets=installNativeAssets({url:n=>'hbasset:'+encodeURIComponent(n),manifest:{width:1,height:1},readBytes:n=>projectBytes(project,n)});try{const {loadModel}=await import('../prototype/engine-services.js');model=await loadModel(name);}finally{assets.restore();}}else model=await loadHeadlessModel(project,name);
  const group=new THREE.Group();group.add(model.object);rememberAnimationBindPose(group);let bones=0;group.traverse(o=>{if(o.isBone)bones++;});if(!bones)throw Error('이 모델에는 뼈가 없어요: '+name);return {group,animations:model.animations||[]};
}
// One model per path and file version; rigs are rebuilt when their data changes.
export function rigWorkspace(project){
  const models=new Map(),rigs=new Map();let owner=null;const fresh=()=>{if(owner!==project()){owner=project();models.clear();rigs.clear();}};
  const model=async name=>{fresh();const {file,size}=await project().read(name),stamp=file+'|'+size+'|'+(await (await import('node:fs/promises')).stat(file).then(s=>s.mtimeMs,()=>0));let row=models.get(name);if(!row||row.stamp!==stamp){row={stamp,data:await loadRigModel(project(),name)};models.set(name,row);if(models.size>4)models.delete(models.keys().next().value);}return row.data;};
  const rig=async data=>{fresh();const loaded=await model(data.model),errors=controlRigErrors(data,(()=>{const names=[];loaded.group.traverse(o=>{if(o.isBone)names.push(o.name);});return names;})());if(errors.length)throw Error('컨트롤 릭을 고쳐 주세요:\n'+rigErrorText(errors));const row=rigs.get(data.model);if(row&&row.data===data&&row.group===loaded.group)return row.rig;row?.rig.dispose();const value=new ControlRig(data,loaded.group);rigs.set(data.model,{data,group:loaded.group,rig:value});return value;};
  return {model,rig};
}
export const rigCatalog=()=>({
  how:'Call with path and auto:"Assets/Models/Hero.glb" to get a complete rig for a person or a four-legged animal. Then author movement with animation:{sequence,clip,length,loop,keys:[{time,pose}]}. The clip plays in an animation graph clip node; the sequence keeps the editable keys.',
  space:'Component space: metres in the model\'s own axes, Y up, the model faces +Z, its left hand is on +X. A control\'s position and rotation are offsets from the rest pose, so 0 is always the pose the model was made in.',
  pose:'{control: value}. value: a number for number controls; {position, rotation, scale} offsets; at:[x,y,z] places the control at a component-space point instead of position. Naming hand_r, foot_l, elbow_l or knee_r switches that limb to IK, naming a *_fk control switches it to FK; set arm_r_ik yourself to decide otherwise. Rotations are degrees XYZ.',
  autoControls:'root, hips, spine_1.., neck, head, shoulder_l/r, upperarm_l_fk, forearm_l_fk, hand_l_fk, thigh_l_fk, calf_l_fk, foot_l_fk, toe_l (FK); hand_l, elbow_l, foot_l, knee_l (IK goals and bend directions); arm_l_ik, leg_l_ik (0 FK, 1 IK; legs start at 1); fist_l (0 open, 1 closed); look, look_weight. Animals: paw_front_l, paw_back_l, elbow_front_l, knee_back_l, front_l_ik, back_l_ik, tail_1.., tail_ik with tail_curve_1..3.',
  use:'component ControlRig {rig, follow, weight, controls} lays it over the playing animation; animation graph node controlRig {asset}; nodes rigSetPosition, rigSetRotation, rigSetNumber, rigReach, rigLookAt, rigClear, rigGetControl, rigState.',
  control:{name:'text without spaces',parent:'control',bone:'takes its rest position from this bone',type:Object.keys(controlTypes),shape:Object.keys(controlShapes),color:'#rrggbb',size:'metres',position:'rest position, component space',rotation:'rest rotation, degrees',limits:{position:'[[min],[max]]',rotation:'[[min],[max]]',value:'[min,max]'},value:'start value of number and bool',mirror:'control on the other side',visible:'show only while this number control is on; ! for off'},
  reference:'{"control":"name"}, {"bone":"name"} or {"node":"id"} of an earlier node; add get: position, rotation, scale (component space), localPosition, localRotation (a control\'s own value) to read a vector',
  nodes:Object.fromEntries(Object.entries(rigNodes).map(([type,n])=>[type,{does:n.ai,...(n.out?{out:n.out}:{}),fields:Object.fromEntries(Object.entries(n.fields).map(([k,p])=>[k,p.type==='option'?Object.keys(p.options):p.type==='goals'?'[{bone,from,weight,rotation}]':p.type==='parents'?'[{from,weight}]':p.type==='points'?'[transform reference, 2 to 32]':p.type+(p.value!==null&&p.value!==''?' = '+JSON.stringify(p.value):'')]))}])),
  order:'nodes run from first to last; put FK (transform) before IK so that IK/FK switching and backward solving work',limits:rigLimits,
});
export const describeRig=data=>({name:data.name,model:data.model,controls:data.controls.map(c=>({...c})),nodes:data.nodes});

// Offsets a pose entry asks for, given where the rest of the pose stands. Returns what to key; switched collects the
// IK/FK switches it chose itself.
export function resolvePose(rig,pose,where='pose',switched=new Set()){
  if(!pose||typeof pose!=='object'||Array.isArray(pose))throw Error(where+': {컨트롤: 값} 형식으로 적어 주세요.');const names=Object.keys(pose),missing=names.filter(n=>!rig.controlIndex.has(n));if(missing.length)throw Error(where+': 릭에 없는 컨트롤이에요: '+missing.join(', ')+'. 있는 컨트롤: '+rig.controls.map(c=>c.name).join(', '));
  const out={},ordered=rig.order.map(i=>rig.controls[i]).filter(c=>own(pose,c.name));
  for(const c of ordered){const v=pose[c.name],at=where+'.'+c.name;if(!c.pose){const value=v&&typeof v==='object'?v.value:v;if(typeof value!=='number'&&typeof value!=='boolean')throw Error(at+': 숫자로 적어 주세요.');rig.set(c.name,{value});out[c.name]={value:c.type==='bool'?!!value:c.number};continue;}
    if(!v||typeof v!=='object')throw Error(at+': {position, rotation, scale, at} 중에서 적어 주세요.');const unknown=Object.keys(v).filter(k=>!['position','rotation','scale','at'].includes(k));if(unknown.length)throw Error(at+': 없는 항목이에요: '+unknown.join(', '));if(v.at&&v.position)throw Error(at+': at과 position 중 하나만 적어 주세요.');for(const k of Object.keys(v))if(!(Array.isArray(v[k])&&v[k].length===3&&v[k].every(Number.isFinite)))throw Error(at+'.'+k+': 숫자 세 개를 적어 주세요.');
    const {at:point,...row}=v;rig.set(c.name,row);if(point)rig.setGlobal(c.name,{position:new THREE.Vector3(...point)});const now=rig.read(c.name);out[c.name]={...(v.position||point?{position:now.position}:{}),...(v.rotation?{rotation:v.rotation}:{}),...(v.scale?{scale:now.scale}:{})};}
  // A named hand or foot goal means IK, a named FK control means FK, unless the pose says it.
  for(const c of ordered){if(!c.pose)continue;const ik=switchOf(rig.data,c.name),fk=/^!(.+)$/.exec(c.spec.visible||'')?.[1],name=ik||fk;if(!name||own(pose,name)||own(out,name)&&!ik)continue;rig.set(name,{value:ik?1:0});switched.add(name);out[name]={value:ik?1:0};}
  return out;
}
export function writePoses(rig,sequence,keys,{loop=sequence.loop,interpolation}={}){
  if(!Array.isArray(keys)||!keys.length||keys.length>2000)throw Error('keys는 [{time, pose}] 1~2000개예요.');const sorted=keys.map((k,i)=>({k,i})).sort((a,b)=>a.k?.time-b.k?.time);
  for(const {k,i} of sorted){const where='keys['+i+']';if(!Number.isFinite(k?.time)||k.time<0||k.time>sequence.length+1e-6)throw Error(where+'.time: 0~'+sequence.length+'초 사이로 적어 주세요.');new RigPlayback(sequence).apply(rig,k.time);const chosen=new Set(),pose=resolvePose(rig,k.pose,where+'.pose',chosen);keyControls(sequence,Math.min(k.time,sequence.length),pose,{start:(c,p)=>chosen.has(c)?undefined:restValue(rig,c,p),interpolation:k.interpolation||interpolation});}
  // A loop ends where it began.
  if(loop)for(const t of sequence.tracks)if(t.type==='control'&&t.keys.length>1&&sequence.length-t.keys.at(-1).time>1e-4)t.keys.push({...structuredClone(t.keys[0]),time:sequence.length});
  return sequence;
}
// Where controls and bones are at given times.
export function readRig(rig,{sequence,times=[0],controls,bones=[]}={}){
  if(!Array.isArray(times)||times.length>200||!times.every(Number.isFinite))throw Error('times는 200개 이하 초 목록이에요.');const playback=sequence&&new RigPlayback(sequence),names=controls||(playback?[...new Set(playback.tracks.map(t=>t.control))]:rig.controls.filter(c=>c.pose&&!/_fk$/.test(c.name)&&c.spec.group!=='extra'&&!/finger/.test(c.spec.group||'')).map(c=>c.name));
  return times.map(time=>{if(playback)poseRigAt(rig,playback,time);else{rig.restPose();rig.solve();}return {time,controls:Object.fromEntries(names.map(n=>{const c=rig.control(n);if(!c.pose)return [n,round(c.number)];const g=rig.readGlobal(n);return [n,{at:round(g.position),...(g.rotation.some(v=>Math.abs(v)>.01)?{rotation:round(g.rotation)}:{})}];})),...(bones.length?{bones:Object.fromEntries(bones.map(b=>[b,round(rig.bonePosition(b))]))}:{}),reachErrorMm:round(rig.error*1000)};});
}
export function rigValuesAt(rig,sequence,time){new RigPlayback(sequence).apply(rig,time);return Object.entries(rig.values()).map(([name,v])=>({name,...v}));}
export {isPoseControl};
