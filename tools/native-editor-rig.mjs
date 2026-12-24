// Control rig documents in the native editor. rigEditor (session side) shows a rig as a virtual scene whose objects are the
// controls, so the ordinary viewport, gizmo, outliner and undo work on them; a drag becomes a control value or, in setup
// mode, a new rest place. createRigView (viewport side) poses the drawn model with the same solver while a control moves
// and draws the control shapes, the motion path and the onion skin.
import * as THREE from 'three';
import {ControlRig,controlShapes,controlTypes,isPoseControl} from '../prototype/control-rig.js';
import {RigPlayback,bakeRigClip,clipToControls,controlSequence,controlTracks,keyControls,poseRigAt,restValue} from '../prototype/control-rig-animation.js';
import {autoControlRig} from '../prototype/control-rig-auto.js';
import {rigGraphInputs} from '../prototype/control-rig-editing.js';
import {rememberAnimationBindPose} from '../prototype/animation-skeleton.js';
import {assetSuffix} from '../prototype/asset-documents.js';
import {createPlacedObject} from '../prototype/placement-catalog.js';
import {defaultEnvironment,defaultSurface} from '../prototype/model.js';

const deg=THREE.MathUtils.radToDeg,rad=THREE.MathUtils.degToRad,near=(a,b)=>Math.abs(a-b)<1e-4,clean=v=>Math.round(v*1e4)/1e4+0;
const matrixOf=g=>new THREE.Matrix4().compose(g.p,g.q,g.s),objectMatrix=o=>new THREE.Matrix4().compose(new THREE.Vector3(...o.position),new THREE.Quaternion().setFromEuler(new THREE.Euler(...o.rotation.map(rad))),new THREE.Vector3(...o.scale));
// Details show Unreal axes like scene objects do: [component, sign] of X, Y and Z.
const axes={position:[[2,1],[0,-1],[1,1]],rotation:[[2,1],[0,-1],[1,-1]],scale:[[2,1],[0,1],[1,1]]};
const transformActions=new Set(['translate','rotate','scale','setWorldTransform','pasteTransform','snapToGrid']);

const sun={...createPlacedObject('directionalLight',{id:' sun'}),position:[0,5,0],rotation:[-45,25,0],locked:true};
export function rigEditor({project,rigs,load,change,readAsset,makeFile}){
  const states=new WeakMap(),scenes=new WeakMap(),links=new WeakMap();
  const state=doc=>{let s=states.get(doc);if(!s)states.set(doc,s={mode:'rig',time:0,setup:false,playing:0,onion:false,path:true});return s;};
  const editorOf=data=>data.editor||{},sequenceOf=async doc=>{const file=editorOf(doc.data).sequence;if(!file)return null;try{return await readAsset(file,'sequenceasset','sequence');}catch{return null;}};
  // The solver posed as the editor shows it: keys at the time, then the pose that is not keyed yet.
  async function posed(doc){
    const s=state(doc),sequence=await sequenceOf(doc),rig=await rigs.rig(doc.data);if(sequence&&s.time>sequence.length)s.time=sequence.length;
    if(sequence)new RigPlayback(sequence).apply(rig,s.time);else rig.reset();const {pose}=editorOf(doc.data);if(pose&&near(pose.time,sequence?s.time:pose.time))for(const [name,v] of Object.entries(pose.values))if(rig.controlIndex.has(name))rig.set(name,v);return {rig,sequence,s};
  }
  const local=(rig,i)=>{const c=rig.controls[i],m=matrixOf(rig.controlGlobal(i));if(c.parent>=0)m.premultiply(matrixOf(rig.controlGlobal(c.parent)).invert());return m;};
  function objectsOf(rig){
    return rig.controls.map((c,i)=>{const p=new THREE.Vector3(),q=new THREE.Quaternion(),k=new THREE.Vector3(1,1,1);if(c.pose)local(rig,i).decompose(p,q,k);const e=new THREE.Euler().setFromQuaternion(q);
      return {id:c.name,name:c.name,kind:'empty',...(c.spec.parent?{parent:c.spec.parent}:{}),position:p.toArray(),rotation:[e.x,e.y,e.z].map(deg),scale:k.toArray(),visible:rig.shown(c.name),locked:!c.pose,components:[],...(!c.spec.parent&&c.spec.group?{folder:c.spec.group}:{})};});
  }
  async function scene(doc,{selected='',dragging=false}={}){
    const s=state(doc);if(!doc.data.model)return {objects:[],surface:defaultSurface,environment:defaultEnvironment};
    const running=s.playing&&editorOf(doc.data).sequence;if(running){const sequence=await sequenceOf(doc);s.time=sequence?((performance.now()-s.playing)/1000*(sequence.rate||1))%sequence.length:0;if(!sequence)s.playing=0;}
    const sequenceNow=await sequenceOf(doc),key=[s.time,s.setup,s.onion,s.path,selected].join('|'),old=scenes.get(doc);if(old&&old.data===doc.data&&old.key===key&&old.sequence===sequenceNow)return old.scene;
    const {rig,sequence}=await posed(doc),objects=objectsOf(rig),values=rig.values(),lines=[],tracks=sequence&&controlTracks(sequence).length;
    if(tracks&&!s.playing&&!dragging){const playback=new RigPlayback(sequence),c=rig.controlIndex.has(selected)&&rig.control(selected);
      if(s.path&&c?.pose){const n=Math.min(96,Math.max(8,Math.round(sequence.length*sequence.fps))),points=[];for(let i=0;i<=n;i++){playback.apply(rig,sequence.length*i/n);points.push(rig.readGlobal(selected).position);}for(let i=1;i<points.length;i++)lines.push({color:'#ffd84d',a:points[i-1],b:points[i]});}
      if(s.onion)for(const [shift,color] of [[-2,'#5f8fd6'],[-1,'#7fb2ff'],[1,'#ffb27f'],[2,'#d68a5f']]){const time=s.time+shift*3/sequence.fps;if(time<0||time>sequence.length)continue;poseRigAt(rig,playback,time);rig.bones.forEach((b,i)=>{if(b.parent>=0)lines.push({color,a:rig.global(b.parent).p.toArray(),b:rig.global(i).p.toArray()});});}}
    const out={objects:[{id:' model',name:'Model',kind:'empty',position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],visible:true,locked:true,components:[{id:'mesh',type:'MeshRenderer',properties:{mesh:doc.data.model}}]},sun,...objects],surface:defaultSurface,environment:defaultEnvironment,rig:{data:doc.data,values,lines,setup:s.setup,animating:!!running}};
    scenes.set(doc,{data:doc.data,key,sequence:sequenceNow,scene:out});return out;
  }
  // Writes control values: into the pose of the current time, or straight into the keys when automatic keys are on.
  async function commit(doc,names,write,mergeKey,{key=false}={}){
    const s=state(doc);s.playing=0;const {rig,sequence}=await posed(doc);write(rig);const next=structuredClone(doc.data),editor=next.editor??={},rows=rig.values(),values={};
    // A key on an IK goal or an FK control also keys the switch that makes it count.
    if(key||editor.autoKey&&editor.sequence)names=[...new Set([...names,...names.map(n=>rig.control(n).spec.visible?.replace(/^!/,'')).filter(Boolean)])];
    for(const n of names){const now=rig.read(n),c=rig.control(n);values[n]=c.pose?{...(rows[n]||{}),...(!rows[n]?.position?{position:now.position}:{}),...(!rows[n]?.rotation?{rotation:now.rotation}:{}),...(rows[n]?.scale||sequence?.tracks.some(t=>t.control===n&&t.property==='scale')?{scale:now.scale}:{})}:now;}
    if(key||editor.autoKey&&editor.sequence){await writeKeys(doc,next,rig,values);return;}
    const pose=editor.pose&&near(editor.pose.time,s.time)?editor.pose:{time:s.time,values:{}};Object.assign(pose.values,values);editor.pose=pose;change(doc,next,mergeKey);
  }
  const link=async(doc,next,file,update)=>{const target=await load(file),before=target.data;change(target,update);next.editor.edits=(next.editor.edits||0)+1;change(doc,next);links.set(doc.data,{file,before,after:target.data});};
  async function writeKeys(doc,next,rig,values){
    const s=state(doc),editor=next.editor;if(!editor.sequence){const base=doc.path.slice(0,-assetSuffix.controlrig.length)+'_Anim';let file=base,n=2;while(await project().read(file+assetSuffix.sequenceasset).then(()=>true,()=>false))file=base+n++;editor.sequence=await makeFile(file,'sequenceasset');const made=await load(editor.sequence);change(made,controlSequence(file.split('/').pop(),{length:2,loop:true}));}
    const sequence=structuredClone((await load(editor.sequence)).data);keyControls(sequence,s.time,values,{start:(c,p)=>restValue(rig,c,p)});
    if(editor.pose&&near(editor.pose.time,s.time)){for(const n of Object.keys(values))delete editor.pose.values[n];if(!Object.keys(editor.pose.values).length)delete editor.pose;}await link(doc,next,editor.sequence,sequence);
  }
  // Undo and redo of a step that wrote keys also moves the sequence, unless somebody edited it since.
  async function restored(doc,previous,undo){const l=links.get(undo?previous:doc.data);if(!l)return;const target=await load(l.file);if(target.data===(undo?l.after:l.before))change(target,undo?l.before:l.after);}

  // A committed gizmo or transform edit of the virtual scene.
  async function commitScene(doc,before,next,action){
    const old=new Map(before.objects.map(o=>[o.id,o])),moved=next.objects.filter(o=>['position','rotation','scale'].some(k=>o[k].some((v,i)=>Math.abs(v-old.get(o.id)[k][i])>1e-9))&&!o.locked);if(!moved.length)return;
    const s=state(doc);
    if(s.setup){const {rig}=await posed(doc);rig.reset();const data=structuredClone(doc.data),globals=new Map(),delta=new Map(moved.map(o=>[o.id,objectMatrix(old.get(o.id)).invert().premultiply(objectMatrix(o))]));
      const global=i=>{if(globals.has(i))return globals.get(i);const c=rig.controls[i],m=local(rig,i);if(delta.has(c.name))m.premultiply(delta.get(c.name));if(c.parent>=0)m.premultiply(global(c.parent));globals.set(i,m);return m;};
      const inside=i=>{for(let k=i;k>=0;k=rig.controls[k].parent)if(delta.has(rig.controls[k].name))return true;return false;};
      rig.controls.forEach((c,i)=>{if(!c.pose||!inside(i)||c.spec.bone&&!delta.has(c.name))return;const p=new THREE.Vector3(),q=new THREE.Quaternion();global(i).decompose(p,q,new THREE.Vector3());const e=new THREE.Euler().setFromQuaternion(q),row=data.controls[i];row.position=p.toArray().map(v=>Math.round(v*1e5)/1e5);row.rotation=[e.x,e.y,e.z].map(v=>clean(deg(v)));if(row.rotation.every(v=>!v))delete row.rotation;});change(doc,data);return;}
    const turned=['rotate','setWorldTransform','pasteTransform'].includes(action),sized=['scale','pasteTransform'].includes(action),placed=!['rotate','scale'].includes(action);
    await commit(doc,moved.map(o=>o.id),rig=>{for(const i of rig.order){const c=rig.controls[i],o=moved.find(x=>x.id===c.name);if(!o)continue;const m=objectMatrix(o);if(c.parent>=0)m.premultiply(matrixOf(rig.controlGlobal(c.parent)));const p=new THREE.Vector3(),q=new THREE.Quaternion();m.decompose(p,q,new THREE.Vector3());rig.setGlobal(c.name,{...(placed?{position:p}:{}),...(turned?{quaternion:q}:{})});if(sized)rig.set(c.name,{scale:o.scale});}});
  }

  const button=(op,text,extra={})=>({kind:'button',text,op,...extra}),name=file=>file?file.split('/').pop().replace(/\.hb\w+\.json$/,''):'';
  // Details rows of the panel; every control carries the edit it makes.
  async function fields(doc,{id='',ids=[]}={}){
    const s=state(doc),data=doc.data,editor=editorOf(data),rows=[],heading=text=>rows.push({kind:'heading',text}),row=(label,...controls)=>rows.push({label,controls}),text=(op,value,extra={})=>({kind:'text',value:String(value),op,...extra}),check=(op,checked)=>({kind:'checkbox',checked:!!checked,op}),select=(op,value,options)=>({kind:'select',value,options,op});
    let live=null,problem='';if(data.model)try{live=await posed(doc);}catch(error){problem=error.message;}const spec=data.controls.find(c=>c.name===id);
    if(problem)rows.push({kind:'message',text:problem});
    if(spec&&live){const c=live.rig.control(id),now=live.rig.read(id);heading(id);
      if(c.pose&&!s.setup)for(const [key,label] of [['position','위치'],['rotation','회전'],['scale','스케일']]){if((spec.type==='position'||spec.type==='rotation')&&key!==spec.type)continue;row(label,...axes[key].map(([k,sign])=>text('value',clean(now[key][k]*sign),{step:key==='rotation'?.5:.01,channel:key,component:k,sign})));}
      else if(!c.pose)row('값',spec.type==='bool'?check('value',now.value):text('value',clean(now.value),{step:.01}));
      if(!s.setup)row('',button('key','키 넣기'),button('reset','초기화'),button('mirror','반대쪽에 복사'));
      else{row('이름',text('spec',spec.name,{key:'name'}));row('종류',select('spec',spec.type||'transform',Object.entries(controlTypes).map(([k,l])=>[k,l.join(' · ')])));rows.at(-1).controls[0].key='type';
        if(c.pose){row('모양',{...select('spec',spec.shape||'circle',Object.entries(controlShapes).map(([k,l])=>[k,l.join(' · ')])),key:'shape'});row('색',{kind:'color',value:spec.color||'#ffd84d',op:'spec',key:'color'});row('크기',text('spec',spec.size??.1,{key:'size',step:.01}));
          row('뼈 위치 사용',{...select('spec',spec.position?'':spec.bone||'',[['','없음'],...live.rig.bones.map(b=>[b.name,b.name])]),key:'bone'});for(const [key,label] of [['position','위치 제한'],['rotation','회전 제한']])row(label,text('spec',spec.limits?.[key]?JSON.stringify(spec.limits[key]):'',{key:'limits.'+key}));}
        else row('값 제한',text('spec',spec.limits?.value?JSON.stringify(spec.limits.value):'',{key:'limits.value'}));
        const others=[['','없음'],...data.controls.filter(x=>x!==spec&&isPoseControl(x)).map(x=>[x.name,x.name])];row('부모',{...select('spec',spec.parent||'',others),key:'parent'});row('반대쪽',{...select('spec',spec.mirror||'',others),key:'mirror'});row('',button('remove','컨트롤 삭제'));}}
    heading('릭');row('모델',button('model',name(data.model)||'고르기',{assetKind:'model',value:data.model}));if(data.model)row('',button('auto',data.controls.length>1?'자동 릭 다시 만들기':'자동 릭 만들기'));
    row('컨트롤 자리 편집',check('setup',s.setup));if(s.setup)row('',button('add','컨트롤 추가'));row('',button('graph','노드 그래프'));
    if(live&&!s.setup){const q=live.sequence;heading('애니메이션');row('시퀀스',button('sequence',name(editor.sequence)||'고르기',{assetKind:'sequenceasset',value:editor.sequence||''}),button('newSequence','새로 만들기'));
      if(q){row('시간 (초)',text('time',clean(s.time),{step:.02}),button('previousKey','|◀'),button('play',s.playing?'멈춤':'재생'),button('nextKey','▶|'));row('길이 (초)',text('length',q.length,{step:.1}));row('',button('deleteKey','이 시간의 키 삭제'));}
      row('자동 키',check('autoKey',editor.autoKey));const {animations}=await rigs.model(data.model);if(animations.length)row('클립에서 가져오기',select('import','',[['','고르기'],...animations.map(a=>[a.name,a.name])]));row('',button('keyAll','모두 키 넣기'),...(q?[button('bake','클립으로 굽기')]:[]));
      heading('자세');row('',button('mirrorAll','좌우 바꾸기'),button('resetAll','모두 초기화'),button('match','IK·FK 맞추기'));heading('보기');row('이동 경로',check('path',s.path));row('앞뒤 자세 겹쳐 보기',check('onion',s.onion));}
    const edits=[];for(const r of rows)for(const c of r.controls||[]){const {op,channel,component,sign,key,assetKind,value}=c;c.i=edits.length;edits.push({op,...(channel?{channel,component,sign}:{}),...(key?{key}:{}),...(assetKind?{assetKind,current:value||''}:{})});for(const k of ['op','channel','component','sign','key','assetKind'])delete c[k];if(c.kind==='button')delete c.value;}
    return {rows,edits,selected:ids};
  }
  async function edit(doc,{edit,value,id='',ids=[],merge=false}){
    const {op}=edit,s=state(doc),data=()=>structuredClone(doc.data),many=[...new Set([id,...ids])].filter(n=>doc.data.controls.some(c=>c.name===n)),number=v=>{const n=Number(v);if(!Number.isFinite(n))throw Error('숫자를 적어 주세요.');return n;},editor=patch=>{const next=data();next.editor={...next.editor,...patch};for(const [k,v] of Object.entries(patch))if(v===undefined)delete next.editor[k];change(doc,next);};
    const mark=merge?'rig:'+id+':'+(edit.channel||op)+(edit.component??''):undefined,all=()=>doc.data.controls.map(c=>c.name),selected=()=>{if(!many.length)throw Error('컨트롤을 먼저 선택하세요.');return many;},keyTimes=async()=>{const q=await sequenceOf(doc);return q?[...new Set(controlTracks(q).filter(t=>!many.length||many.includes(t.control)).flatMap(t=>t.keys.map(k=>k.time)))].sort((a,b)=>a-b):[];};
    if(op==='setup'){s.setup=value===true;s.playing=0;}else if(op==='path'||op==='onion')s[op]=value===true;
    else if(op==='time'){const q=await sequenceOf(doc);s.playing=0;s.time=Math.max(0,Math.min(q?.length??0,number(value)));}
    else if(op==='play'){s.playing=s.playing?0:performance.now()-s.time*1000;}
    else if(op==='previousKey'||op==='nextKey'){const times=await keyTimes(),t=op==='nextKey'?times.find(t=>t>s.time+1e-4):times.findLast(t=>t<s.time-1e-4);s.playing=0;if(t!==undefined)s.time=t;}
    else if(op==='graph'||op==='rig')s.mode=op;
    else if(op==='value')await commit(doc,[id],rig=>{const c=rig.control(id);if(!c.pose){rig.set(id,{value:typeof value==='boolean'?value:number(value)});return;}const v=rig.read(id)[edit.channel];v[edit.component]=number(value)*(edit.sign||1);rig.set(id,{[edit.channel]:v});},mark);
    else if(op==='key')await commit(doc,selected(),()=>{},undefined,{key:true});else if(op==='keyAll')await commit(doc,all(),()=>{},undefined,{key:true});
    else if(op==='reset')await commit(doc,selected(),rig=>rig.reset(many));else if(op==='resetAll')await commit(doc,all(),rig=>rig.reset());
    else if(op==='mirror'){const rig=await rigs.rig(doc.data),names=selected();await commit(doc,[...new Set(names.map(n=>rig.control(n).spec.mirror||n))],rig=>rig.mirror(names));}else if(op==='mirrorAll')await commit(doc,all(),rig=>rig.mirror());
    // Every control takes the place that gives the pose on screen, so switching a limb between FK and IK does not jump.
    else if(op==='match')await commit(doc,all(),rig=>{rig.restPose();rig.solve();rig.invert();});
    else if(op==='autoKey')editor({autoKey:value===true||undefined});
    else if(op==='sequence'){s.time=0;editor({sequence:value||undefined,pose:undefined});}
    else if(op==='newSequence'){const folder=doc.path.slice(0,-assetSuffix.controlrig.length)+'_Anim';let file=folder,n=2;while(await project().read(file+assetSuffix.sequenceasset).then(()=>true,()=>false))file=folder+n++;const path=await makeFile(file,'sequenceasset');change(await load(path),controlSequence(file.split('/').pop(),{length:2,loop:true}));s.time=0;editor({sequence:path});}
    else if(op==='length'){const file=editorOf(doc.data).sequence,next=data(),q=structuredClone((await load(file)).data);q.length=number(value);if(!(q.length>0&&q.length<=600)||controlTracks(q).some(t=>t.keys.some(k=>k.time>q.length)))throw Error('길이는 마지막 키보다 길고 600초보다 짧아야 해요.');next.editor??={};await link(doc,next,file,q);}
    else if(op==='deleteKey'){const next=data(),file=editorOf(doc.data).sequence,q=structuredClone((await load(file)).data);let gone=0;for(const t of controlTracks(q))if(!many.length||many.includes(t.control)){const n=t.keys.length;t.keys=t.keys.filter(k=>Math.abs(k.time-s.time)>.01);gone+=n-t.keys.length;}if(!gone)throw Error('이 시간에는 키가 없어요.');q.tracks=q.tracks.filter(t=>t.type!=='control'||t.keys.length);next.editor??={};await link(doc,next,file,q);}
    else if(op==='import'){if(!value)return;const {animations}=await rigs.model(doc.data.model),clip=animations.find(a=>a.name===value);if(!clip)throw Error('모델에 없는 클립이에요: '+value);if(!editorOf(doc.data).sequence)await edit_(doc,{op:'newSequence'});const next=data(),file=next.editor.sequence,r=clipToControls(await rigs.rig(doc.data),clip,{name:file.split('/').pop().slice(0,-assetSuffix.sequenceasset.length)});delete next.editor.pose;s.time=0;await link(doc,next,file,r.sequence);return {message:'가져온 동작의 차이: '+clean(r.error*1000)+' mm'};}
    else if(op==='bake'){const file=editorOf(doc.data).sequence,r=bakeRigClip(await rigs.rig(doc.data),(await load(file)).data),path=file.slice(0,-assetSuffix.sequenceasset.length)+assetSuffix.skeletalclip;if(!await project().read(path).then(()=>true,()=>false))await makeFile(path.slice(0,-assetSuffix.skeletalclip.length),'skeletalclip');change(await load(path),r.clip);return {message:'클립: '+path};}
    else if(op==='model'){await rigs.model(value);const next=data();next.model=value;delete next.editor;change(doc,next);}
    else if(op==='auto'){const {group}=await rigs.model(doc.data.model),r=autoControlRig(group,{name:doc.data.name,model:doc.data.model});change(doc,{...r.data,...(doc.data.editor?.sequence?{editor:{sequence:doc.data.editor.sequence}}:{})});if(r.notes.length)return {message:r.notes[0]};}
    else if(op==='add'){const next=data();let n=1;while(next.controls.some(c=>c.name==='control_'+n))n++;const parent=doc.data.controls.find(c=>c.name===id&&isPoseControl(c)),at=parent?(await rigs.rig(doc.data)).control(id).rest.p.toArray():[0,1,0];next.controls.push({name:'control_'+n,type:'transform',shape:'circle',color:'#ffd84d',size:.2,position:at,...(parent?{parent:id}:{})});change(doc,next);return {selection:'control_'+n};}
    else if(op==='remove'){remove(doc,selected());return {selection:''};}
    else if(op==='spec'){const next=data(),c=next.controls.find(c=>c.name===id);let selection=id;
      if(edit.key==='name'){const to=String(value).trim();walk(next,id,to);selection=to;}
      else if(edit.key==='size')c.size=number(value);else if(edit.key==='type'){c.type=value;if(!isPoseControl(c)){delete c.limits;delete c.position;delete c.rotation;delete c.bone;}delete c.value;}
      else if(edit.key==='bone'){const rest=(await rigs.rig(doc.data)).control(id).rest;if(value){c.bone=value;delete c.position;}else{delete c.bone;c.position=rest.p.toArray();}}
      else if(edit.key.startsWith('limits.')){const k=edit.key.slice(7);let v;if(String(value).trim())try{v=JSON.parse(value);}catch{throw Error('제한은 [[최소 셋], [최대 셋]]처럼 적어 주세요.');}c.limits={...c.limits,[k]:v};if(v===undefined)delete c.limits[k];if(!Object.keys(c.limits).length)delete c.limits;}
      else if(value===''&&['parent','mirror'].includes(edit.key))delete c[edit.key];else c[edit.key]=value;
      await rigs.rig(next);change(doc,next);return {selection};}
    else throw Error('릭 편집 명령을 확인하세요.');
  }
  const edit_=(doc,e)=>edit(doc,{edit:e});
  function walk(data,from,to){if(data.controls.some(c=>c.name===to))throw Error('같은 이름의 컨트롤이 있어요.');for(const c of data.controls){if(c.name===from)c.name=to;for(const k of ['parent','mirror'])if(c[k]===from)c[k]=to;if(c.visible===from)c.visible=to;else if(c.visible==='!'+from)c.visible='!'+to;}const each=v=>{if(Array.isArray(v))v.forEach(each);else if(v&&typeof v==='object'){if(v.control===from)v.control=to;Object.values(v).forEach(each);}};each(data.nodes);const values=data.editor?.pose?.values;if(values?.[from]){values[to]=values[from];delete values[from];}}
  function remove(doc,names){const next=structuredClone(doc.data),gone=new Set(names),used=[];const each=(v,n)=>{if(Array.isArray(v))v.forEach(x=>each(x,n));else if(v&&typeof v==='object'){if(gone.has(v.control))used.push(n.id);Object.values(v).forEach(x=>each(x,n));}};for(const n of next.nodes)each(n,n);
    if(used.length)throw Error('노드가 쓰고 있는 컨트롤이에요. 먼저 노드를 바꿔 주세요: '+[...new Set(used)].slice(0,5).join(', '));for(const c of next.controls)for(const k of ['parent','mirror','visible'])if(c[k]&&gone.has(c[k].replace(/^!/,'')))delete c[k];next.controls=next.controls.filter(c=>!gone.has(c.name));if(!next.controls.length)throw Error('컨트롤이 하나는 있어야 해요.');change(doc,next);}
  return {
    is:doc=>doc.kind==='controlrig',graphMode:doc=>doc.kind==='controlrig'&&state(doc).mode==='graph',state,scene,commitScene,fields,edit,restored,remove,
    // Which scene edits make sense on controls.
    edits:action=>transformActions.has(action),
    reset:(doc,names,channel)=>commit(doc,names,rig=>{for(const n of names)if(rig.control(n).pose)rig.set(n,{[channel]:channel==='scale'?[1,1,1]:[0,0,0]});}),
    graphInputs:async(doc,id)=>rigGraphInputs(doc.data,id,await bones(doc)),bones,
  };
  async function bones(doc){if(!doc.data.model)return [];const list=[];(await rigs.model(doc.data.model)).group.traverse(o=>{if(o.isBone)list.push(o.name);});return list;}
}

// Unit shapes as line segments; a flat one lies across the bone it sits on.
const ring=(point,n=24)=>Array.from({length:n},(_,i)=>[point(i/n*Math.PI*2),point((i+1)/n*Math.PI*2)]).flat(),loop=points=>points.flatMap((p,i)=>[p,points[(i+1)%points.length]]);
const flat=a=>[Math.cos(a),0,Math.sin(a)],shapes={circle:ring(flat),sphere:[...ring(flat,16),...ring(a=>[Math.cos(a),Math.sin(a),0],16),...ring(a=>[0,Math.cos(a),Math.sin(a)],16)],square:loop([[-1,0,-1],[1,0,-1],[1,0,1],[-1,0,1]]),
  box:[...loop([[-1,-1,-1],[1,-1,-1],[1,-1,1],[-1,-1,1]]),...loop([[-1,1,-1],[1,1,-1],[1,1,1],[-1,1,1]]),...[[-1,-1],[1,-1],[1,1],[-1,1]].flatMap(([x,z])=>[[x,-1,z],[x,1,z]])],
  diamond:[...loop([[1,0,0],[0,0,1],[-1,0,0],[0,0,-1]]),...[[1,0,0],[0,0,1],[-1,0,0],[0,0,-1]].flatMap(p=>[p,[0,1,0],p,[0,-1,0]])],cross:[[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-1],[0,0,1]],
  arrows:loop([[0,0,-1],[.35,0,-.65],[.12,0,-.65],[.12,0,-.12],[.65,0,-.12],[.65,0,-.35],[1,0,0],[.65,0,.35],[.65,0,.12],[.12,0,.12],[.12,0,.65],[.35,0,.65],[0,0,1],[-.35,0,.65],[-.12,0,.65],[-.12,0,.12],[-.65,0,.12],[-.65,0,.35],[-1,0,0],[-.65,0,-.35],[-.65,0,-.12],[-.12,0,-.12],[-.12,0,-.65],[-.35,0,-.65]])};
export function createRigView(world){
  let rig=null,source=null,root=null,drawn=[],mesh=null;const up=new THREE.Vector3(0,1,0),v=new THREE.Vector3(),color=new THREE.Color();
  const dispose=()=>{rig?.dispose();rig=null;if(mesh){mesh.removeFromParent();mesh.geometry.dispose();mesh.material.dispose();mesh=null;}};
  // Poses the drawn model from the control values, a dragged group overriding its own.
  const pose=(data,groups,dragged)=>{
    const group=groups.get(' model');if(!group){drawn=[];return;}
    if(root!==group||source!==data.data){rig?.dispose();rig=null;rememberAnimationBindPose(group);rig=new ControlRig(data.data,group);root=group;source=data.data;
      for(const c of rig.controls){const i=rig.byName.get(c.spec.bone),child=i===undefined?-1:rig.bones.findIndex(b=>b.parent===i);c.shape=(shapes[c.spec.shape||'circle']).map(p=>new THREE.Vector3(...p).multiplyScalar((c.spec.size??.1)/2));if(child>=0&&['circle','square','arrows'].includes(c.spec.shape||'circle')){const turn=new THREE.Quaternion().setFromUnitVectors(up,v.copy(rig.bones[child].restG.p).sub(rig.bones[i].restG.p).normalize());c.shape.forEach(p=>p.applyQuaternion(turn));}}}
    rig.restPose();rig.load(data.values);const moving=dragged&&rig.controlIndex.has(dragged)&&rig.control(dragged).pose&&groups.get(dragged);
    if(moving&&!data.setup){moving.updateWorldMatrix(true,false);const p=new THREE.Vector3(),q=new THREE.Quaternion();moving.matrixWorld.decompose(p,q,new THREE.Vector3());rig.setGlobal(dragged,{position:p,quaternion:q});rig.set(dragged,{scale:moving.scale.toArray()});}
    rig.solve();rig.writeBones();group.updateMatrixWorld(true);
    drawn=rig.controls.flatMap((c,i)=>{if(!c.pose||!rig.shown(c.name))return [];const m=moving&&data.setup&&groups.get(c.name)?(groups.get(c.name).updateWorldMatrix(true,false),groups.get(c.name).matrixWorld):matrixOf(rig.controlGlobal(i));return [{name:c.name,size:c.spec.size??.1,color:c.spec.color||'#ffd84d',points:c.shape.map(p=>p.clone().applyMatrix4(m))}];});
  };
  // The control whose line is nearest to the cursor, within a few pixels; the smaller one wins when lines cross.
  const pick=(screen,x,y,reach=7)=>{let best='',score=Infinity;for(const d of drawn){let near=Infinity;const at=d.points.map(screen);for(let i=0;i<at.length;i+=2){const [ax,ay]=at[i],bx=at[i+1][0]-ax,by=at[i+1][1]-ay,l=bx*bx+by*by,t=l?Math.max(0,Math.min(1,((x-ax)*bx+(y-ay)*by)/l)):0;near=Math.min(near,Math.hypot(ax+bx*t-x,ay+by*t-y));}if(near<=reach&&near+d.size*2<score){score=near+d.size*2;best=d.name;}}return best;};
  const draw=(lines,selected,hovered,shown)=>{
    const points=[],colors=[],add=(p,c)=>{points.push(p.x??p[0],p.y??p[1],p.z??p[2]);colors.push(c.r,c.g,c.b);};
    if(shown){for(const l of lines){color.set(l.color);add(l.a,color);add(l.b,color);}for(const d of drawn){color.set(selected.has(d.name)?'#ffffff':d.name===hovered?'#ffe9a3':d.color);for(const p of d.points)add(p,color);}}
    if(!mesh||mesh.geometry.attributes.position.array.length<points.length){if(mesh){mesh.removeFromParent();mesh.geometry.dispose();}const n=Math.max(3000,Math.ceil(points.length*1.5/6)*6),g=new THREE.BufferGeometry();for(const k of ['position','color'])g.setAttribute(k,new THREE.BufferAttribute(new Float32Array(n),3));mesh=new THREE.LineSegments(g,mesh?.material||new THREE.LineBasicMaterial({vertexColors:true,toneMapped:false,depthTest:false,depthWrite:false,transparent:true}));mesh.userData.editorHelper=true;mesh.frustumCulled=false;mesh.renderOrder=998;}
    if(mesh.parent!==world)world.add(mesh);const {position,color:tint}=mesh.geometry.attributes;position.array.set(points);tint.array.set(colors);position.needsUpdate=tint.needsUpdate=true;mesh.geometry.setDrawRange(0,points.length/3);mesh.visible=points.length>0;
  };
  return {pose,pick,draw,dispose,get rig(){return rig;}};
}
