// VR player logic: the same code for a headset (hooks.vr, tools/native-game-runner.mjs) and the simulator (mouse and keys, or
// scripted poses from play tests). Tracking poses are metres in the play space; world() puts them on the VRPlayer object.
import {Euler,Matrix4,Quaternion,Vector3} from 'three';
import {componentDefaults,enabledComponent,objectComponents} from '../scene-components.js';
import {objectsWhere} from '../object-revision.js';
import {sceneWorldMatrix,sceneWorldPosition,setSceneWorldPosition} from '../scene-runtime.js';
import {cameraCandidates} from '../game-camera.js';
const rad=Math.PI/180,names=['left','right'],up=new Vector3(0,1,0),forward=new Vector3(0,0,-1),name=o=>o.name||o.id;
const vec=(v,n=3)=>Array.isArray(v)&&v.length===n&&v.every(Number.isFinite),clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),V=v=>new Vector3(...v);
const quat=r=>new Quaternion().setFromEuler(new Euler(r[0]*rad,r[1]*rad,r[2]*rad)),degrees=q=>{const e=new Euler().setFromQuaternion(q);return [e.x/rad,e.y/rad,e.z/rad];};
const yawOf=q=>{const f=forward.clone().applyQuaternion(q);return Math.hypot(f.x,f.z)>1e-4?Math.atan2(-f.x,-f.z):0;},about=yaw=>new Quaternion().setFromAxisAngle(up,yaw);
const pose=(p,q)=>({p:V(p),q:new Quaternion(...q).normalize()}),buttons=['trigger','grip','stick','stickclick','primary','secondary','menu'];
const freshHand=()=>({tracked:false,p:new Vector3(),q:new Quaternion(),aim:{p:new Vector3(),q:new Quaternion()},trigger:0,grip:0,stick:[0,0],stickclick:0,primary:0,secondary:0,menu:0,trail:[],sent:{},held:null});
const has=type=>o=>!!o.components?.some(c=>c.type===type);
// Checked where a script is written, so a mistake is named before the game runs.
export function checkVRInput(row,where='vr'){
  const known=['hand','position','rotation','head',...buttons],bad=Object.keys(row||{}).find(k=>!known.includes(k));if(!row||typeof row!=='object'||bad)throw Error(where+': '+(bad?'"'+bad+'" 항목은 없어요. ':'')+'쓸 수 있는 항목은 '+known.join(', ')+'예요.');
  if(!row.head&&!names.includes(row.hand))throw Error(where+': hand는 "left"나 "right"로, 머리는 head:{position,rotation}으로 적으세요.');
  for(const part of [row,row.head||{}])for(const k of ['position','rotation'])if(part[k]!==undefined&&!vec(part[k]))throw Error(where+'.'+k+': [x,y,z]로 적으세요.');
  if(row.stick!==undefined&&!(vec(row.stick,2)&&row.stick.every(v=>Math.abs(v)<=1)))throw Error(where+'.stick: [x,y]를 -1~1로 적으세요.');for(const k of buttons)if(k!=='stick'&&row[k]!==undefined&&!(row[k]>=0&&row[k]<=1))throw Error(where+'.'+k+': 0~1로 적으세요.');return row;
}

// Poses without a headset. Scripted rows win over mouse and keys.
class Simulator {
  constructor(){this.yaw=0;this.pitch=0;this.reach=.45;this.script={};this.hold=[[],[]];this.used=false;this.home={head:[0,1.6,0],left:[-.2,1.3,-.35],right:[.2,1.3,-.35]};}
  add(row,time,seconds){
    this.used=true;for(const [part,value] of [...(row.head?[['head',row.head]]:[]),...(row.hand&&(row.position||row.rotation)?[[row.hand,row]]:[])]){
      const now=this.at(part,time);this.script[part]={from:now,to:{p:value.position?V(value.position):now.p.clone(),q:value.rotation?quat(value.rotation):now.q.clone()},start:time,end:time+seconds};}
    if(row.hand)this.hold[names.indexOf(row.hand)].push({row,end:row.lasting?Infinity:time+seconds});
  }
  at(part,time){const s=this.script[part];if(!s)return {p:V(this.home[part]),q:new Quaternion()};const t=s.end>s.start?clamp((time-s.start)/(s.end-s.start),0,1):1;return {p:s.from.p.clone().lerp(s.to.p,t),q:s.from.q.clone().slerp(s.to.q,t)};}
  read(vm,time,live){
    const keys=k=>live?vm.inputState.keys.get(k)||0:0,mouse=vm.inputState.pointer,head=this.at('head',time);
    if(live&&!this.script.head){if(mouse.locked||keys('rightmousebutton')){this.yaw-=mouse.delta[0]*.0025;this.pitch=clamp(this.pitch-mouse.delta[1]*.0025,-1.5,1.5);}head.q.setFromEuler(new Euler(this.pitch,this.yaw,0,'YXZ'));this.reach=clamp(this.reach+keys('mousewheelaxis')*.08,.2,1.5);}
    const hands=names.map((hand,i)=>{
      const h={tracked:true,...this.at(hand,time)};
      if(live&&!this.script[hand]){
        // The right hand points where the mouse is; the left one ahead.
        h.q.copy(head.q);if(i&&mouse.valid&&!mouse.locked&&!keys('rightmousebutton')){const [w,ht]=mouse.size,t=Math.tan(35*rad),x=(mouse.position[0]/w*2-1)*t*w/ht,y=(1-mouse.position[1]/ht*2)*t;h.q.multiply(new Quaternion().setFromUnitVectors(forward,new Vector3(x,y,-1).normalize()));}
        h.p=new Vector3(i?.2:-.2,-.25,-(i?this.reach:.45)).applyQuaternion(head.q).add(head.p);
      }
      const held=i?{trigger:keys('leftmousebutton'),grip:keys('g'),stick:[keys('e')-keys('q'),keys('t')],primary:keys('c'),secondary:keys('v')}:{trigger:keys('r'),grip:keys('f'),stick:[keys('d')-keys('a'),keys('w')-keys('s')],primary:keys('z'),secondary:keys('x'),menu:keys('tab')};
      this.hold[i]=this.hold[i].filter(r=>r.end>time);for(const {row} of this.hold[i])for(const k of buttons)if(row[k]!==undefined)held[k]=row[k];
      return {...h,aim:{p:h.p,q:h.q},...held};
    });
    return {head,hands};
  }
}

export const runtime={id:'vr',create(host){
  const {hooks}=host;let rig=null,owner=null,session=null;
  const owners=vm=>objectsWhere(vm.objects,'vr-player',has('VRPlayer')),tell=async(vm,id,key,args)=>{for(const b of vm.bindings.filter(b=>b.self===id))await vm.emit(b,key,args);};
  const need=()=>{if(!rig)throw Error('VR 플레이어가 없어요. 플레이어 오브젝트에 VR Player 컴포넌트를 추가하세요.');return rig;};
  const handOf=(value,r=need())=>{const i=names.indexOf(String(value||'right').toLowerCase());if(i<0)throw Error('손은 left나 right로 적어 주세요: '+value);return r.hands[i];};
  const moved=o=>(hooks.moved||hooks.update)?.(o);
  function place(o,p,q,vm){const parent=(o.parentId||o.parent)&&vm.object(o.parentId||o.parent);setSceneWorldPosition(o,p.toArray(),vm.objects);if(q)o.rotation=degrees(parent?new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(sceneWorldMatrix(parent,vm.objects))).invert().multiply(q):q);moved(o);}
  // Floor under the player object: the bottom of its capsule, else its origin.
  function floorOf(o){const c=enabledComponent(o,'CapsuleCollider');if(!c)return 0;const p={...componentDefaults('CapsuleCollider'),...c};return (p.center[1]-Math.max(p.height/2,p.radius))*o.scale[1];}
  const base=vm=>{const at=V(sceneWorldPosition(rig.object,vm.objects));at.y+=floorOf(rig.object);return at;};
  // Tracking pose -> world. origin is the point of the play space that stands on the player object.
  function world(p,q,vm,at=base(vm)){const turn=about(rig.object.rotation[1]*rad+rig.turn);return {p:p.clone().sub(rig.origin).applyQuaternion(turn).add(at),q:turn.multiply(q)};}
  function recenter(vm){const {head}=rig;rig.origin.set(head.p.x,rig.settings.space==='seated'||!rig.floor?head.p.y-rig.settings.eyeHeight:0,head.p.z);rig.turn=-yawOf(head.q);}
  function headCamera(vm){
    const wanted=rig.settings.camera;if(wanted){const o=vm.object(wanted)||vm.objects.find(o=>o.name===wanted);if(o&&enabledComponent(o,'Camera'))return o;}
    const all=[...cameraCandidates(vm.objects)].filter(o=>o.poolActive!==false&&enabledComponent(o,'Camera')),under=o=>{for(let at=o,i=0;at&&i<32;i++){if(at===rig.object)return true;at=vm.object(at.parentId||at.parent);}return false;};
    return all.find(under)||all.sort((a,b)=>{const x=enabledComponent(a,'Camera'),y=enabledComponent(b,'Camera');return (y.main?1:0)-(x.main?1:0)||(y.priority||0)-(x.priority||0);})[0]||null;
  }
  const useHeadset=()=>hooks.vr&&rig.settings.mode!=='simulator'&&!hooks.vr.simulateOnly;
  async function connect(vm){
    const settings=rig.settings;rig.retry=0;if(!useHeadset()){rig.reason=settings.mode==='simulator'?'시뮬레이터로 실행하도록 정했어요.':hooks.vr?.reason||'헤드셋 출력은 Windows 실행기에서만 돼요.';await hooks.vr?.simulate?.();return;}
    try{session=await hooks.vr.start({space:settings.space,resolutionScale:settings.resolutionScale});rig.headset=true;rig.device=session.headset||session.runtime||'';rig.floor=session.space==='floor';rig.reason='';rig.first=true;rig.focused=false;await tell(vm,rig.object.id,'onVRSession',{headset:true,reason:''});}
    catch(error){rig.reason=error.message;rig.headset=false;rig.floor=true;await hooks.vr.simulate?.();if(settings.mode==='headset')console.error('VR: '+error.message);}
  }
  async function disconnect(vm,reason,retry){
    for(const h of rig.hands){Object.assign(h,{tracked:false,trigger:0,grip:0,stick:[0,0],stickclick:0,primary:0,secondary:0,menu:0});}
    session=null;rig.headset=false;rig.floor=true;rig.reason=reason;rig.focused=true;rig.origin.set(0,0,0);rig.turn=0;rig.retry=retry?vm.core.time+5:0;await hooks.vr?.simulate?.();await tell(vm,rig.object.id,'onVRSession',{headset:false,reason});
  }
  async function dispose(vm){if(!rig)return;for(const h of rig.hands)if(h.held)await release(vm,h,false).catch(()=>{});await hooks.vr?.stop?.();hooks.vrUI?.leave();rig=null;session=null;if(vm)vm.vr=null;}

  // The first use starts it: a node in Begin Play comes before the first step.
  async function ensure(vm){
    const o=owners(vm).find(o=>o.poolActive!==false&&enabledComponent(o,'VRPlayer'));if(rig&&(rig.object!==o||owner!==vm))await dispose(owner);if(!o)return null;const settings=enabledComponent(o,'VRPlayer');
    if(!rig){owner=vm;rig={object:o,settings,simulator:new Simulator(),headset:false,floor:true,device:'',reason:'',focused:true,origin:new Vector3(),turn:0,head:{p:new Vector3(0,1.6,0),q:new Quaternion()},hands:[freshHand(),freshHand()],active:1,tunnel:0,blink:0,time:0,arc:null,eyes:null,live:!!hooks.vr&&!hooks.vr.scripted};refresh(vm);vm.vr=api;await connect(vm);}
    rig.settings=settings;return o;
  }
  // ---- hands ----
  const reachOf=async(vm,at,radius)=>host.physics(vm).query?(await host.operation('physicsOverlapSphere',{center:at,radius,dimension:3,includeTriggers:true},{self:null},vm)):null;
  const allowed=(o,i)=>{const p=enabledComponent(o,'VRGrabbable');return p&&o.poolActive!==false&&(p.hand==='either'||p.hand===names[i])?p:null;};
  async function candidate(vm,h,i){
    const all=objectsWhere(vm.objects,'vr-grabbable',has('VRGrabbable')).filter(o=>allowed(o,i));if(!all.length)return null;const w=h.world,at=w.p.toArray(),radius=rig.settings.grabDistance;
    const found=await reachOf(vm,at,radius),touching=new Set(found?.return||[]),far=o=>w.p.distanceTo(V(sceneWorldPosition(o,vm.objects)));
    const near=all.filter(o=>touching.has(o.id)||far(o)<=radius).sort((a,b)=>far(a)-far(b))[0];if(near||!rig.settings.pullDistance)return near||null;
    const dir=forward.clone().applyQuaternion(h.aimWorld.q),hit=await host.trace(vm,h.aimWorld.p.toArray(),h.aimWorld.p.clone().addScaledVector(dir,rig.settings.pullDistance).toArray(),[rig.object.id]);const o=hit?.hit&&vm.object(hit.actor);return o&&allowed(o,i)?o:null;
  }
  async function grab(vm,h,o){
    const i=rig.hands.indexOf(h),p=allowed(o,i);if(!p)throw Error(name(o)+': '+(enabledComponent(o,'VRGrabbable')?'이 손으로는 잡을 수 없어요.':'VR Grabbable 컴포넌트를 추가하세요.'));
    if(h.held)await release(vm,h);const other=rig.hands[1-i];if(other.held?.object===o)await release(vm,other,false);
    const inverse=h.world.q.clone().invert(),m=sceneWorldMatrix(o,vm.objects),at=new Vector3(),q=new Quaternion();m.decompose(at,q,new Vector3());const pulled=h.world.p.distanceTo(at)>rig.settings.grabDistance*2+1,snap=p.attach==='snap'||pulled;
    h.held={object:o,p:snap?V(p.offset):at.sub(h.world.p).applyQuaternion(inverse),q:snap?quat(p.rotation):inverse.clone().multiply(q),solid:o.collisionEnabled!==false,collide:p.collide&&!!enabledComponent(o,'Rigidbody')};
    // Without contact a held thing cannot push the person who holds it.
    if(!h.held.collide){o.collisionEnabled=false;moved(o);}await haptic(h,.4,.05);const args={hand:names[i],object:o.id};await tell(vm,o.id,'onVRGrabbed',args);await tell(vm,rig.object.id,'onVRGrabbed',args);
  }
  function speed(h){const trail=h.trail,a=trail[0],b=trail.at(-1),v=new Vector3(),w=new Vector3();if(!a||b.time-a.time<1e-3)return {v,w};const dt=b.time-a.time;v.copy(b.p).sub(a.p).divideScalar(dt);const q=b.q.clone().multiply(a.q.clone().invert());if(q.w<0)q.set(-q.x,-q.y,-q.z,-q.w);const angle=2*Math.acos(clamp(q.w,-1,1)),s=Math.sqrt(Math.max(0,1-q.w*q.w));if(s>1e-4)w.set(q.x,q.y,q.z).multiplyScalar(angle/s/dt);return {v,w};}
  async function release(vm,h,throwing=true){
    const held=h.held;if(!held)return;h.held=null;const o=held.object;if(vm.object(o.id)!==o)return;const p=enabledComponent(o,'VRGrabbable')||{},{v,w}=speed(h);if(!held.collide){o.collisionEnabled=held.solid;moved(o);}
    const at=V(sceneWorldPosition(o,vm.objects)),out=throwing?v.add(w.clone().cross(at.sub(h.world.p))).multiplyScalar(p.throwStrength??1):new Vector3();
    if(moving(o)){const system=host.physics(vm);await system.ready?.(3);system.velocity(o,out.toArray());system.angularVelocity?.(o,throwing?w.multiplyScalar(p.throwStrength??1).toArray():[0,0,0]);}
    const args={hand:names[rig.hands.indexOf(h)],object:o.id,velocity:out.toArray()};await tell(vm,o.id,'onVRReleased',args);await tell(vm,rig.object.id,'onVRReleased',args);
  }
  const moving=o=>{const p=enabledComponent(o,'Rigidbody');return p&&!p.isKinematic&&(p.bodyType||'dynamic')==='dynamic';};
  const haptic=async(h,strength,duration,frequency=0)=>{h.buzz={strength,duration,frequency,at:rig.time,count:(h.buzz?.count||0)+1};if(rig.headset)await hooks.vr.haptic({hand:rig.hands.indexOf(h),strength,duration,frequency});};
  function heldAt(h){return {p:h.held.p.clone().applyQuaternion(h.world.q).add(h.world.p),q:h.world.q.clone().multiply(h.held.q)};}

  // ---- moving ----
  const stop=async(vm,o)=>{if(moving(o)){const s=host.physics(vm);await s.ready?.(3);s.velocity(o,[0,0,0]);}else o.velocity=[0,0,0];};
  function turnBy(vm,angle){const h=world(rig.head.p,rig.head.q,vm),at=V(sceneWorldPosition(rig.object,vm.objects)),arm=at.clone().sub(h.p).setY(0),next=arm.clone().applyQuaternion(about(angle));at.add(next).sub(arm);rig.object.rotation=[rig.object.rotation[0],rig.object.rotation[1]+angle/rad,rig.object.rotation[2]];setSceneWorldPosition(rig.object,at.toArray(),vm.objects);moved(rig.object);}
  async function teleport(vm,to,yaw){
    const from=base(vm);if(yaw!==undefined){const now=yawOf(world(rig.head.p,rig.head.q,vm).q);turnBy(vm,yaw*rad-now);}const at=base(vm),h=world(rig.head.p,rig.head.q,vm),o=V(sceneWorldPosition(rig.object,vm.objects));
    o.add(new Vector3(to[0]-h.p.x,to[1]-at.y+.02,to[2]-h.p.z));setSceneWorldPosition(rig.object,o.toArray(),vm.objects);moved(rig.object);await stop(vm,rig.object);rig.blink=.15;await tell(vm,rig.object.id,'onVRTeleported',{from:from.toArray(),to:[...to]});
  }
  // A thrown curve from the hand; it lands on ground that is flat enough and has room for a person.
  async function aim(vm,h){
    const s=rig.settings,p=h.aimWorld.p.clone(),v=forward.clone().applyQuaternion(h.aimWorld.q).multiplyScalar(Math.sqrt(9.81*s.teleportDistance)),dt=.05,points=[p.toArray()],ignore=[rig.object.id,...rig.hands.flatMap(x=>x.held?[x.held.object.id]:[])];
    for(let i=0;i<60;i++){const next=p.clone().addScaledVector(v,dt);next.y-=9.81*dt*dt/2;v.y-=9.81*dt;const hit=await host.trace(vm,p.toArray(),next.toArray(),ignore);
      if(hit?.hit){points.push([...hit.position]);const flat=hit.normal[1]>.7,room=flat&&!(await host.trace(vm,[hit.position[0],hit.position[1]+.1,hit.position[2]],[hit.position[0],hit.position[1]+1.5,hit.position[2]],ignore))?.hit;return {points,target:[...hit.position],valid:!!room};}
      points.push(next.toArray());p.copy(next);}
    return {points,target:null,valid:false};
  }
  async function locomotion(vm,delta){
    const s=rig.settings,moveHand=rig.hands[s.moveHand==='right'?1:0],turnHand=rig.hands[s.moveHand==='right'?0:1],flat=v=>Math.abs(v)<.15?0:v,o=rig.object;let motion=0;
    const teleporting=['both','teleport'].includes(s.movement)?(s.movement==='teleport'?rig.hands.find(h=>h.stick[1]>.7||rig.arc?.hand===h):turnHand):null;
    if(teleporting&&(teleporting.stick[1]>.7||rig.arc&&teleporting.stick[1]>.3))rig.arc={hand:teleporting,...await aim(vm,teleporting)};
    else if(rig.arc){const arc=rig.arc;rig.arc=null;if(arc.valid)await teleport(vm,arc.target);}
    if(['both','smooth'].includes(s.movement)){
      const x=flat(moveHand.stick[0]),y=flat(moveHand.stick[1]);
      if(x||y){const face=about(yawOf(s.moveDirection==='hand'?moveHand.aimWorld.q:world(rig.head.p,rig.head.q,vm).q)),dir=new Vector3(x,0,-y).applyQuaternion(face),character=enabledComponent(o,'CharacterMovement');motion=Math.min(1,dir.length());
        if(character){if(!(character.autoPossess&&!rig.headset&&rig.live))host.physics(vm).movement(o,dir.normalize().toArray(),motion);}
        else{const at=base(vm),step=dir.normalize().multiplyScalar(s.moveSpeed*motion*delta),from=[at.x,at.y+.5,at.z],reach=step.clone().normalize().multiplyScalar(step.length()+.25);
          // ponytail: one ray at knee height stops an object without Character Movement; add that component for real walking.
          if(!(await host.trace(vm,from,[from[0]+reach.x,from[1],from[2]+reach.z],[o.id,...rig.hands.flatMap(h=>h.held?[h.held.object.id]:[])]))?.hit){setSceneWorldPosition(o,V(sceneWorldPosition(o,vm.objects)).add(step).toArray(),vm.objects);moved(o);}}}
    }
    if(s.turn!=='none'&&!rig.arc){const x=turnHand.stick[0];if(s.turn==='snap'){if(Math.abs(x)>.7&&!rig.turned){rig.turned=true;turnBy(vm,-Math.sign(x)*s.turnAngle*rad);}else if(Math.abs(x)<.3)rig.turned=false;}else if(flat(x)){turnBy(vm,-x*s.turnSpeed*rad*delta);motion=Math.max(motion,Math.abs(x));}}
    rig.tunnel+=((motion*s.comfort)-rig.tunnel)*Math.min(1,delta*8);if(rig.tunnel<.005)rig.tunnel=0;if(rig.blink>0)rig.blink=Math.max(0,rig.blink-delta);
  }
  // ---- UI and buttons ----
  function point(){
    const ui=hooks.vrUI;rig.pointed=null;if(!ui||!rig.settings.pointer)return;
    const rays=rig.hands.map(h=>h.tracked?ui.pick(h.aimWorld.p,forward.clone().applyQuaternion(h.aimWorld.q),rig.settings.pointerLength):null);if(rays[1-rig.active]&&(!rays[rig.active]||rig.hands[1-rig.active].trigger>.5&&!rig.pressing))rig.active=1-rig.active;
    const hit=rays[rig.active],h=rig.hands[rig.active];if(!hit&&!rig.pressing){ui.point(null);return;}if(hit){ui.point(hit);rig.pointed={hand:h,...hit};}
    const press=h.trigger>.5;if(press&&!rig.pressing&&hit&&!h.wasPressed&&ui.press(true)){rig.pressing=h;void haptic(h,.2,.02);}else if(!press&&rig.pressing===h){ui.press(false);rig.pressing=null;}
    if(hit&&Math.abs(h.stick[1])>.3)ui.scroll(h.stick[1]);
  }
  async function send(vm,h,i){
    const now={trigger:rig.pressing===h?0:h.trigger<.1?0:h.trigger,grip:h.grip<.1?0:h.grip,stickx:Math.abs(h.stick[0])<.15?0:h.stick[0],sticky:Math.abs(h.stick[1])<.15?0:h.stick[1],stickclick:h.stickclick,primary:h.primary,secondary:h.secondary,menu:h.menu};
    for(const [k,raw] of Object.entries(now)){const value=Math.round((Number(raw)||0)*100)/100;if((h.sent[k]||0)===value)continue;h.sent[k]=value;await vm.dispatchInput({device:'gamepad',source:'vr:'+names[i],key:'vr_'+names[i]+'_'+k,value});}
  }
  function read(vm){
    const tick=rig.headset?hooks.vr.take():null;let data;
    if(rig.headset){
      if(tick?.head)data={head:pose(tick.head.p,tick.head.q)};if(tick?.recentered)rig.first=true;
      if(tick?.hands)data={...data,hands:tick.hands.map(r=>({tracked:!!r.grip,...(r.grip?pose(r.grip.p,r.grip.q):{}),...(r.aim||r.grip?{aim:pose((r.aim||r.grip).p,(r.aim||r.grip).q)}:{}),trigger:r.trigger||0,grip:r.squeeze||0,stick:r.stick||[0,0],stickclick:+!!r.stick_click,primary:+!!r.primary,secondary:+!!r.secondary,menu:+!!r.menu}))};
      else if(tick)data={...data,hands:rig.hands.map(()=>({trigger:0,grip:0,stick:[0,0],stickclick:0,primary:0,secondary:0,menu:0}))}; // no controllers while the headset menu is open
      rig.eyes=tick?.eyes||rig.eyes;
    }else{for(const row of vm.vrInputs?.splice(0)||[])rig.simulator.add(row,rig.time,row.seconds||0);data=rig.simulator.read(vm,rig.time,rig.live&&!rig.simulator.used);rig.eyes=null;}
    if(data?.head)rig.head=data.head;data?.hands?.forEach((h,i)=>{const to=rig.hands[i],grip=to.grip;to.wasPressed=to.trigger>.5;Object.assign(to,h);to.gripped=grip;if(!h.aim)to.aim??={p:to.p,q:to.q};});return tick;
  }
  const refresh=vm=>{const at=base(vm);rig.headWorld=world(rig.head.p,rig.head.q,vm,at);for(const h of rig.hands){h.world=world(h.p,h.q,vm,at);h.aimWorld=world(h.aim.p,h.aim.q,vm,at);}};
  const debug=()=>{const round=v=>v.toArray().map(x=>Math.round(x*1000)/1000);rig.object.gameplayDebug={...rig.object.gameplayDebug,vr:{mode:rig.headset?'headset':'simulator',device:rig.device,reason:rig.reason,focused:rig.focused,head:round(rig.headWorld.p),hands:rig.hands.map((h,i)=>({hand:names[i],tracked:h.tracked,position:round(h.world.p),held:h.held?.object.id||'',vibrations:h.buzz?.count||0})),teleport:rig.arc?{target:rig.arc.target,valid:rig.arc.valid}:null,pointing:rig.pointed?{widget:rig.pointed.widget,at:rig.pointed.at}:null,tunnel:Math.round(rig.tunnel*100)/100}};};

  // Read by prototype/vr-rendering.js after the frame's logic.
  const api={
    get active(){return !!rig;},view(vm){
      if(!rig)return null;
      // The headset shows this frame with the poses of its own tick, also when the game itself is paused.
      const last=rig.headset&&hooks.vr.last;if(last?.head){rig.head=pose(last.head.p,last.head.q);rig.eyes=last.eyes||rig.eyes;rig.headWorld=world(rig.head.p,rig.head.q,vm);}
      const at=base(vm),{settings}=rig;
      return {headset:rig.headset,reason:rig.reason,settings,camera:rig.camera?.id||'',head:rig.headWorld,eyes:rig.eyes?.map(e=>({...world(V(e.pose.p),new Quaternion(...e.pose.q),vm,at),fov:e.fov})),eyeSize:session?.eye,hands:rig.hands.map((h,i)=>({hand:names[i],tracked:h.tracked,shown:settings.showHands&&!rig.covered?.[i],...h.world,aim:h.aimWorld})),
        arc:rig.arc,beam:rig.pointed?{from:rig.pointed.hand.aimWorld.p,to:rig.pointed.point,pressed:!!rig.pressing}:null,tunnel:Math.max(rig.tunnel,rig.blink>0?1:0)};
    }};

  return {services:{
    vrState(){return {active:!!rig,headset:!!rig?.headset,focused:!!rig?.focused,device:rig?.device||'',reason:rig?rig.reason:'VR Player 컴포넌트가 있는 오브젝트가 없어요.'};},
    async vrHead(a,{vm}){await ensure(vm);const w=need().headWorld;return {position:w.p.toArray(),rotation:degrees(w.q),forward:forward.clone().applyQuaternion(w.q).toArray()};},
    async vrHand(a,{vm}){await ensure(vm);const h=handOf(a.hand);return {tracked:h.tracked,position:h.world.p.toArray(),rotation:degrees(h.world.q),forward:forward.clone().applyQuaternion(h.aimWorld.q).toArray(),velocity:speed(h).v.toArray(),trigger:h.trigger,grip:h.grip,held:h.held?.object.id||''};},
    async vrHaptics(a,{vm}){await ensure(vm);if(![a.strength,a.duration,a.frequency].every(Number.isFinite)||a.strength<0||a.strength>1||a.duration<0||a.duration>10||a.frequency<0)throw Error('진동 세기는 0–1, 시간은 0–10초로 적어 주세요.');await haptic(handOf(a.hand),a.strength,a.duration,a.frequency);},
    async vrRecenter(a,{vm}){await ensure(vm);need();recenter(vm);refresh(vm);},
    async vrTeleport(a,{vm}){await ensure(vm);need();if(!vec(a.position)||!Number.isFinite(a.yaw))throw Error('순간 이동할 위치를 확인하세요.');await teleport(vm,a.position,a.turn?a.yaw:undefined);refresh(vm);},
    async vrGrab(a,{binding,vm}){await ensure(vm);const h=handOf(a.hand);await grab(vm,h,host.target(a,binding,vm));const w=heldAt(h);h.forced=true;place(h.held.object,w.p,w.q,vm);},
    async vrRelease(a,{vm}){await ensure(vm);const h=handOf(a.hand);h.forced=false;await release(vm,h);},
  },
  async step(vm,delta,rawDelta){
    const o=await ensure(vm);if(!o)return;const {settings}=rig;
    rig.time+=rawDelta||delta;if(rig.retry&&vm.core.time>=rig.retry&&useHeadset())await connect(vm);
    const tick=read(vm);
    if(rig.headset){if(['lost','exited'].includes(tick?.state)){await disconnect(vm,tick.reason,tick.state==='lost');read(vm);}
      else if(tick?.state){const focused=tick.state==='focused';if(focused!==rig.focused){rig.focused=focused;await tell(vm,o.id,'onVRFocus',{focused});}if(rig.first&&tick.head){rig.first=false;if(settings.space==='seated'||!rig.floor)recenter(vm);}}}
    if(!rig.headset&&settings.space==='seated'&&!rig.seated){rig.seated=true;recenter(vm);}
    refresh(vm);point();if(delta>0){await locomotion(vm,delta);refresh(vm);}
    for(const [i,h] of rig.hands.entries()){
      h.trail.push({time:rig.time,p:h.world.p.clone(),q:h.world.q.clone()});while(h.trail.length>2&&rig.time-h.trail[0].time>.1)h.trail.shift();
      if(h.held&&vm.object(h.held.object.id)!==h.held.object)h.held=null;
      if(h.grip>.6&&!(h.gripped>.6)){h.forced=false;if(!h.held){const found=await candidate(vm,h,i);if(found)await grab(vm,h,found);}}else if(h.grip<.3&&h.held&&!h.forced)await release(vm,h);
      h.gripped=h.grip;await send(vm,h,i);
    }
    debug();
  },
  async pose(vm,delta){
    if(!rig||!(delta>0))return;for(const h of rig.hands)if(h.held){const o=h.held.object,w=heldAt(h);if(!h.held.collide)continue;
      // Pulled by speed, so it stays outside walls and pushes other things.
      const system=host.physics(vm);await system.ready?.(3);const m=sceneWorldMatrix(o,vm.objects),p=new Vector3(),q=new Quaternion();m.decompose(p,q,new Vector3());const dt=Math.max(delta,1/60),turn=w.q.multiply(q.invert());if(turn.w<0)turn.set(-turn.x,-turn.y,-turn.z,-turn.w);const s=Math.sqrt(Math.max(0,1-turn.w*turn.w)),angle=2*Math.acos(clamp(turn.w,-1,1));
      system.velocity(o,w.p.sub(p).divideScalar(dt).clampLength(0,40).toArray());system.angularVelocity(o,s>1e-4?new Vector3(turn.x,turn.y,turn.z).multiplyScalar(angle/s/dt).clampLength(0,40).toArray():[0,0,0]);}
  },
  async late(vm){
    if(!rig)return;refresh(vm);for(const h of rig.hands)if(h.held&&!h.held.collide){const w=heldAt(h);place(h.held.object,w.p,w.q,vm);await stop(vm,h.held.object);}
    const camera=headCamera(vm);rig.camera=camera;if(camera)place(camera,rig.headWorld.p,rig.headWorld.q,vm);
    rig.covered=[false,false];for(const o of objectsWhere(vm.objects,'vr-hand',has('VRHand'))){const p=enabledComponent(o,'VRHand');if(!p||o.poolActive===false)continue;const w=p.hand==='head'?rig.headWorld:rig.hands[names.indexOf(p.hand)].world;if(p.hand!=='head')rig.covered[names.indexOf(p.hand)]=true;place(o,V(p.offset).applyQuaternion(w.q).add(w.p),w.q.clone().multiply(quat(p.rotation)),vm);}
    debug();
  },
  // A level change keeps the headset session; the runner ends it when the next level has no VR player.
  dispose(){hooks.vrUI?.leave();if(owner)owner.vr=null;rig=null;}};
}};
