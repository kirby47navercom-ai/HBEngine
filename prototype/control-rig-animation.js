// Control keys and clips: control tracks of a sequence pose a rig, a rig pose becomes keys, a sequence becomes a skeletal
// clip that any animation graph plays, and a clip becomes control tracks.
import {AnimationMixer,LoopOnce} from 'three';
import {SequenceSampler} from './sequence-sampling.js';
import {validRetargetAsset} from './animation-retarget-assets.js';
import {closestEuler} from './control-rig.js';

export const controlProperties=['position','rotation','scale','value'];
export const controlTrack=(control,property,target='')=>({id:crypto.randomUUID(),name:control+' · '+property,type:'control',target,control,property,keys:[],clips:[]});
export const controlTracks=(sequence,target)=>sequence.tracks.filter(t=>t.type==='control'&&(target===undefined||(t.target||'')===target));
export function controlSequence(name,{length=1,fps=30,loop=false}={}){return {version:1,name,length,rate:1,fps,loop,restoreState:true,tracks:[]};}
export const restValue=(rig,control,property)=>{const spec=rig.control(control).spec;return property==='value'?spec.type==='bool'?spec.value===true:Number(spec.value??0):rest[property];};
const rest={position:[0,0,0],rotation:[0,0,0],scale:[1,1,1]},near=(a,b,e)=>Array.isArray(a)?a.every((v,i)=>Math.abs(v-b[i])<=e):Math.abs(Number(a)-Number(b))<=e;
// Poses rig from the sequence at a time. Controls without a track stay at rest.
export class RigPlayback{
  constructor(sequence,target){this.tracks=controlTracks(sequence,target);this.sampler=new SequenceSampler(this.tracks);}
  apply(rig,time){for(const c of rig.controls)rig.resetControl(c);for(const track of this.tracks){if(!rig.controlIndex.has(track.control))continue;const value=this.sampler.sample(track,time,{discrete:typeof track.keys[0]?.value==='boolean'});if(value!==undefined)rig.set(track.control,{[track.property]:value});}return rig;}
}
export function poseRigAt(rig,playback,time,delta=0){rig.restPose();playback.apply(rig,time);return rig.solve(delta);}
// Writes values at a time: {control:{position,rotation,scale,value}}. A new track also gets a key at 0 with what
// start(control,property) gives (the rest value), so a control keyed late does not hold that value from the beginning.
export function keyControls(sequence,time,values,{interpolation='clampedAuto',target='',start}={}){
  const count=new Set();for(const [control,row] of Object.entries(values))for(const [property,value] of Object.entries(row)){if(!controlProperties.includes(property)||value===undefined)continue;let track=sequence.tracks.find(t=>t.type==='control'&&t.control===control&&t.property===property&&(t.target||'')===target);if(!track){track=controlTrack(control,property,target);sequence.tracks.push(track);const from=time>1e-6?start?.(control,property):undefined;if(from!==undefined)track.keys.push({time:0,value:structuredClone(from),interpolation:typeof from==='boolean'?'step':interpolation});}
    const at=track.keys.findIndex(k=>Math.abs(k.time-time)<.5/(sequence.fps*2)),before=[...track.keys].reverse().find(k=>k.time<time-1e-6),v=property==='rotation'&&before?closestEuler(value,before.value):Array.isArray(value)?[...value]:value,key={time:at<0?time:track.keys[at].time,value:v,interpolation:typeof v==='boolean'?'step':interpolation};if(at<0)track.keys.push(key);else track.keys[at]={...track.keys[at],value:v};track.keys.sort((a,b)=>a.time-b.time);count.add(control);}
  return [...count];
}
// Fewest linear keys that stay within a tolerance of every sample.
export function thinKeys(keys,tolerance){if(tolerance<=0||keys.length<3)return keys;const keep=new Set([0,keys.length-1]),work=[[0,keys.length-1]],off=(k,a,b)=>{const t=(k.time-a.time)/(b.time-a.time),each=(v,x,y)=>Math.abs(v-(x+(y-x)*t));return Array.isArray(k.value)?Math.max(...k.value.map((v,i)=>each(v,a.value[i],b.value[i]))):each(k.value,a.value,b.value);};
  while(work.length){const [a,b]=work.pop();let worst=tolerance,at=-1;for(let i=a+1;i<b;i++){const d=off(keys[i],keys[a],keys[b]);if(d>worst){worst=d;at=i;}}if(at>=0){keep.add(at);work.push([a,at],[at,b]);}}const thin=keys.filter((_,i)=>keep.has(i));return thin.length===2&&near(thin[0].value,thin[1].value,tolerance)?[thin[0]]:thin;}

function* times(start,end,fps){const count=Math.ceil((end-start)*fps-1e-9)+1;for(let i=0;i<count;i++)yield i===count-1?end:start+i/fps;}
const checkRange=(start,end,fps)=>{if(![start,end].every(Number.isFinite)||start<0||end<=start||!(fps>=1&&fps<=240)||(end-start)*fps>36000)throw Error('굽기 범위와 초당 프레임(1~240)을 확인하세요.');};
export function bakeRigClip(rig,sequence,{name=sequence.name,fps=sequence.fps,start=0,end=sequence.length,target}={}){
  checkRange(start,end,fps);const playback=new RigPlayback(sequence,target);if(!playback.tracks.length)throw Error('시퀀스에 컨트롤 키가 없어요. 먼저 컨트롤에 키를 넣어 주세요.');rig.resetSprings();const rows=rig.bones.map(()=>[[],[],[]]),at=[];let error=0,last=start;
  for(const time of times(start,end,fps)){poseRigAt(rig,playback,time,time-last);last=time;error=Math.max(error,rig.error);at.push(time-start);rig.bones.forEach((_,i)=>{for(let k=0;k<3;k++)rows[i][k].push(rig.pose[i*3+k].slice());});}
  const tracks=[];rig.bones.forEach((b,i)=>['position','quaternion','scale'].forEach((property,k)=>{const list=rows[i][k],same=(a,c)=>a.every((v,n)=>Math.abs(v-c[n])<1e-7),still=list.every(v=>same(v,list[0]));if(still&&k!==1&&same(list[0],rig.slots[i*3+k].rest))return;tracks.push({name:b.name+'.'+property,type:k===1?'quaternion':'vector',times:still?[0]:at,values:still?[...list[0]]:list.flatMap(v=>[...v])});}));
  const clip={version:1,name,duration:end-start,tracks};if(!validRetargetAsset('skeletalclip',clip))throw Error('구운 애니메이션이 클립 형식에 맞지 않아요. 뼈가 너무 많거나 시간이 길지 않은지 확인하세요.');return {clip,error};
}
// Backward solve of a whole clip. Returns the sequence and how far a forward solve is from the clip, in metres.
export function clipToControls(rig,clip,{name=clip.name,fps=30,tolerance=1,keep={},target=''}={}){
  checkRange(0,clip.duration,fps);const mixer=new AnimationMixer(rig.group),action=mixer.clipAction(clip);action.setLoop(LoopOnce,1);action.clampWhenFinished=true;action.play();const sequence=controlSequence(name,{length:clip.duration,fps}),rows=new Map(),saved=rig.bones.map(b=>[b.object.position.clone(),b.object.quaternion.clone(),b.object.scale.clone()]);
  try{rig.restPose();rig.writeBones();for(const c of rig.controls)rig.resetControl(c);for(const [k,value] of Object.entries(keep))rig.set(k,{value});const wanted=[];
    for(const time of times(0,clip.duration,fps)){mixer.setTime(time);rig.readBones();wanted.push([time,rig.bones.map((_,i)=>rig.global(i).p.clone())]);rig.invert();for(const c of rig.controls){const v=rig.read(c.name);for(const [property,value] of Object.entries(v)){const key=c.name+'|'+property;let row=rows.get(key);if(!row)rows.set(key,row={c,property,keys:[]});row.keys.push({time,value,interpolation:typeof value==='boolean'?'step':'linear'});}}}
    for(const {c,property,keys} of rows.values()){const base=property==='value'?Number(c.spec.value??0):rest[property],e={position:1e-6,rotation:1e-4,scale:1e-6,value:1e-6}[property];if(keys.every(k=>near(k.value,base,e)))continue;const track=controlTrack(c.name,property,target);track.keys=property==='value'?[keys[0]]:thinKeys(keys,tolerance*{position:5e-5,rotation:.02,scale:1e-4}[property]);sequence.tracks.push(track);}
    const playback=new RigPlayback(sequence,target);let error=0,bone='';for(const [time,points] of wanted){poseRigAt(rig,playback,time);points.forEach((p,i)=>{const d=p.distanceTo(rig.global(i).p);if(d>error){error=d;bone=rig.bones[i].name;}});}return {sequence,error,bone};
  }finally{mixer.stopAllAction();mixer.uncacheRoot(rig.group);rig.bones.forEach((b,i)=>{b.object.position.copy(saved[i][0]);b.object.quaternion.copy(saved[i][1]);b.object.scale.copy(saved[i][2]);});}
}
