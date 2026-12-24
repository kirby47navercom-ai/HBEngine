import {objectsWhere} from '../object-revision.js';
import {componentDefaults,enabledComponent} from '../scene-components.js';
import {dressCrowdMember} from '../crowd-bake.js';
import {healthOf,healthState} from '../health-component.js';
import {sceneWorldMatrix} from '../scene-runtime.js';
import {buildCrowd} from '../crowd-setup.js';
import {crowdMover,crowdObstacles,colliderBounds} from '../crowd-ground.js';
import {Vector3} from 'three';
const crowdOf=o=>(o.components||[]).find(c=>c.type==='Crowd');
export const runtime={id:'crowd',create({hooks,operation,physics,target,sceneWorldPosition,setSceneWorldPosition}){
  const items=new Map();let current=null,tick=0,movers=[];
  const settings=c=>({...componentDefaults('Crowd'),...c.properties});
  const api={rows:()=>[...items.values()].filter(r=>r.world&&r.shown).map(r=>({id:r.object.id,world:r.world,looks:r.looks,shadow:r.p.shadows!==false,settings:{detail:r.p.detail,shadowDistance:r.p.shadowDistance,viewDistance:r.p.viewDistance}}))};
  const readBehavior=async name=>{const file=await hooks.asset(name,'crowd');if(!file)throw Error('군중 행동 에셋을 찾지 못했어요: '+name);return hooks.readAsset(file);};
  async function build(row,vm){
    const o=row.object,p=row.p=settings(crowdOf(o));row.key=JSON.stringify([p.preset,p.count,p.size,p.seed,p.cars,p.speed,p.radius,p.health,p.behavior,p.paths,p.pathWidth,p.models,p.vehicles,p.colors,p.groups,p.capacity]);row.error='';row.actors=new Map();row.arrived=new Set();row.world=null;const began=performance.now();
    try{const system=physics(vm);await system.ready?.(3);const solid=system.solids?.(),m=sceneWorldMatrix(o,vm.objects),e=m.elements;
      const built=await buildCrowd({object:o,properties:p,objects:vm.objects,position:[e[12],e[13],e[14]],yaw:Math.atan2(e[8],e[10]),solids:solid?.list,library:solid?.R,loadModel:hooks.crowdModel||null,readBehavior,worldOf:q=>sceneWorldPosition(q,vm.objects),worldPoint:(q,v)=>new Vector3(...v).applyMatrix4(sceneWorldMatrix(q,vm.objects)).toArray()});
      Object.assign(row,built,{buildMs:performance.now()-began});}
    catch(error){row.error=error.message;console.error('군중 "'+(o.name||o.id)+'": '+error.message);}
  }
  const find=(a,binding,vm)=>{const o=target(a,binding,vm),row=items.get(o.id);if(!crowdOf(o))throw Error('Crowd 컴포넌트가 있는 오브젝트를 연결해 주세요: '+(o.name||o.id));if(!row?.world)throw Error(row?.error||'군중이 아직 준비되지 않았어요. 시작한 다음 프레임부터 쓸 수 있어요.');return row;};
  const groupIds=(row,name)=>{const ids=row.world.groups.map((g,i)=>i);if(!name)return ids;const at=row.world.groups.findIndex(g=>g.name===name);if(at<0)throw Error('군중 묶음 "'+name+'"이(가) 없어요. 있는 것: '+row.world.groups.map(g=>g.name).join(', '));return [at];};
  const emit=async(vm,row,key,args)=>{for(const b of vm.bindings.filter(b=>b.self===row.object.id))await vm.emit(b,key,args);};
  const drop=async(row,actor,vm)=>{if(vm.object(actor))await operation('sceneDestroy',{target:actor},{self:row.object.id,root:{components:[]}},vm);};
  async function promote(row,member,name,vm,fallen=false){
    const m=row.world.member(member);if(!m||m.health<=0&&!fallen)throw Error('바꿀 군중이 없어요. 살아 있는 번호를 넣어 주세요: '+member);if(m.promoted)return row.actors.get(member)?.id||null;const cls=name||row.p.promoteTo;if(!cls)throw Error('군중을 무엇으로 바꿀지 promoteTo나 Blueprint에 클래스 이름을 적어 주세요.');
    if(/^Assets\//.test(cls))await hooks.spawnCatalog?.ensure?.(cls);const b={self:row.object.id,root:{components:[]}},{return:id}=await operation('sceneSpawn',{class:cls,transform:{position:m.position,rotation:[0,m.yaw,0],scale:[1,1,1]}},b,vm),o=id&&vm.object(id);if(!o)throw Error('군중을 "'+cls+'"(으)로 바꾸지 못했어요. 클래스 이름을 확인하세요.');
    // The feet of the object, not its origin, go where the member stood.
    let low=Infinity;for(const s of physics(vm).solids?.().list||[])if(s.object===o&&!s.p.trigger){const box=colliderBounds(s.collider);if(box)low=Math.min(low,box.min[1]);}const lift=Number.isFinite(low)?m.position[1]+.02-low:0;if(lift)setSceneWorldPosition(o,[m.position[0],m.position[1]+lift,m.position[2]],vm.objects);
    const mesh=hooks.mesh(id);if(mesh)dressCrowdMember(mesh,row.looks[m.look],m.seed);if(mesh?.userData.animations?.some(c=>c.name===m.clip)&&!o.components?.some(c=>c.type==='AnimationGraph'&&c.properties?.enabled!==false))await operation('playAnimation',{target:id,clip:m.clip,loop:true,time:m.clipTime},b,vm);
    const h=healthOf(o);if(h){const s=healthState(o,h);s.current=h.maxHealth*Math.min(1,m.health/(row.p.health||100));s.dead=fallen;}
    row.world.promote(member);row.actors.set(member,{id,lift});await emit(vm,row,'onCrowdPromoted',{member,actor:id});return id;
  }
  // A member that lost all health falls as a ragdoll with the speed and push it had, and is removed with its body like any other.
  async function fall(row,member,vm){
    const w=row.world,velocity=[w.vx[member]+w.kx[member],0,w.vz[member]+w.kz[member]],id=await promote(row,member,'',vm,true),o=vm.object(id);
    try{if(!enabledComponent(o,'Ragdoll'))throw Error('바꿀 블루프린트에 Ragdoll 컴포넌트가 없어요: '+row.p.promoteTo);await vm.ragdolls.start(vm,o,{velocity});row.actors.get(member).fell=w.time;}
    catch(error){row.noFall=true;row.notes=[...(row.notes||[]),'쓰러질 때 래그돌을 쓰지 못했어요. '+error.message];console.error('군중 "'+(row.object.name||row.object.id)+'": '+row.notes.at(-1));await demote(row,member,vm);}
  }
  async function demote(row,member,vm){const a=row.actors.get(member);if(!a)return -1;row.actors.delete(member);const o=vm.object(a.id),h=healthOf(o);row.world.demote(member);if(h){const left=healthState(o,h).current/h.maxHealth;if(left<=0)row.world.hurt(member,Infinity);else row.world.health[member]=left*(row.p.health||100);}await drop(row,a.id,vm);await emit(vm,row,'onCrowdDemoted',{member});return member;}
  const players=vm=>[...new Set([...(vm.localPlayers?.views?.()||[]).map(v=>v?.pawn?.id??v?.pawn),hooks.gameplay?.pawn?.id??hooks.gameplay?.pawn])].map(id=>id&&vm.object(id)).filter(Boolean);
  return {services:{
    async crowdSpawn(a,{binding,vm}){const row=find(a,binding,vm),w=row.world,[id]=groupIds(row,a.group);let added=0;w.used=new Set();for(let i=0;i<Math.min(20000,Math.max(0,Math.floor(a.count)));i++){const t=(w.spawned*2.399963)%(Math.PI*2),r=Math.sqrt((i+.5)/Math.max(1,a.count))*Math.max(0,a.radius);if(w.add(id,{position:[a.position[0]+Math.sin(t)*r,a.position[1],a.position[2]+Math.cos(t)*r],yaw:t})<0)break;added++;}w.used=null;return {added};},
    async crowdClear(a,{binding,vm}){const row=find(a,binding,vm);for(const {id} of row.actors.values())await drop(row,id,vm);row.actors.clear();for(let i=0;i<row.world.high;i++)row.world.remove(i);},
    async crowdGoal(a,{binding,vm}){const row=find(a,binding,vm);for(const id of groupIds(row,a.group)){row.world.setGoal(id,a.position);row.arrived.delete(id);}},
    async crowdDanger(a,{binding,vm}){if(!(a.radius>0)||!(a.seconds>0))throw Error('위험의 반경과 시간은 0보다 크게 적어 주세요.');find(a,binding,vm).world.addDanger(a.position[0],a.position[2],a.radius,a.seconds);},
    async crowdSignal(a,{binding,vm}){if(!a.name)throw Error('신호 이름을 적어 주세요.');const w=find(a,binding,vm).world;w.signals.set(a.name,w.time+Math.max(1/60,a.seconds));},
    async crowdDamage(a,{binding,vm}){const row=find(a,binding,vm),w=row.world,near=w.within(...a.position,a.radius);let downed=0;for(const i of near){const dx=w.x[i]-a.position[0],dz=w.z[i]-a.position[2],d=Math.hypot(dx,dz)||1,k=1-.7*Math.min(1,d/a.radius);if(w.hurt(i,a.damage*k,dx/d*a.push*k,dz/d*a.push*k))downed++;}return {hit:near.length,downed};},
    async crowdDamageMember(a,{binding,vm}){const row=find(a,binding,vm);if(!row.world.member(a.member))throw Error('그 번호의 군중이 없어요: '+a.member);const actor=row.actors.get(a.member);if(actor){await vm.damage(actor.id,a.damage,binding.self);return {downed:false};}return {downed:row.world.hurt(a.member,a.damage,a.push[0],a.push[2])};},
    async crowdPromote(a,{binding,vm}){return {actor:await promote(find(a,binding,vm),a.member,a.class,vm)};},
    async crowdDemote(a,{binding,vm}){const row=find(a,binding,vm),id=typeof a.actor==='object'?a.actor?.id:a.actor,member=[...row.actors].find(([,v])=>v.id===id)?.[0];if(member===undefined)throw Error('이 군중에서 나온 오브젝트가 아니에요: '+id);return {member:await demote(row,member,vm)};},
    async crowdRebuild(a,{binding,vm}){const o=target(a,binding,vm),row=items.get(o.id);if(!row)throw Error('Crowd 컴포넌트가 있는 오브젝트를 연결해 주세요: '+(o.name||o.id));for(const {id} of row.actors?.values()||[])await drop(row,id,vm);await build(row,vm);if(row.error)throw Error(row.error);},
    async crowdNearest(a,{binding,vm}){const w=find(a,binding,vm).world,i=w.nearest(a.position[0],a.position[2],a.distance);return i<0?{found:false,member:-1,at:[0,0,0],gap:0}:{found:true,member:i,at:[w.x[i],w.y[i],w.z[i]],gap:Math.hypot(w.x[i]-a.position[0],w.z[i]-a.position[2])};},
    async crowdWithin(a,{binding,vm}){const members=find(a,binding,vm).world.within(...a.position,Math.max(0,a.radius));return {members,count:members.length};},
    async crowdRaycast(a,{binding,vm}){const h=find(a,binding,vm).world.raycast(a.start,a.end);return h?{hit:true,member:h.member,at:h.position,normal:h.normal}:{hit:false,member:-1,at:[0,0,0],normal:[0,0,0]};},
    async crowdMember(a,{binding,vm}){const row=find(a,binding,vm),m=row.world.member(a.member);return m?{exists:true,position:m.position,yaw:m.yaw,speed:m.speed,state:m.state,group:m.group,health:m.health,actor:row.actors.get(a.member)?.id||null}:{exists:false,position:[0,0,0],yaw:0,speed:0,state:'',group:'',health:0,actor:null};},
    async crowdState(a,{binding,vm}){const row=items.get(target(a,binding,vm).id),s=row?.world?.stats();return {members:s?.members||0,moving:s?.moving||0,waiting:s?.waiting||0,stuck:s?.stuck||0,down:s?.down||0,promoted:s?.promoted||0,averageSpeed:s?.averageSpeed||0,stepMs:s?.stepMs||0,error:row?.error||''};},
  },
  async step(vm,delta){
    current=vm;vm.crowds=api;const objects=objectsWhere(vm.objects,'crowds',o=>!!o.components?.some(c=>c.type==='Crowd'));if(!objects.length&&!items.size)return;const live=new Set();tick++;
    for(const o of objects){const c=crowdOf(o),p=settings(c);if(p.enabled===false||o.poolActive===false)continue;live.add(o.id);let row=items.get(o.id);if(!row||row.object!==o){items.set(o.id,row={object:o,world:null,actors:new Map()});await build(row,vm);}row.p=p;row.shown=p.visible!==false&&o.visible!==false;}
    for(const [id,row] of items)if(!live.has(id)){for(const a of row.actors.values())await drop(row,a.id,vm);items.delete(id);}
    const rows=[...items.values()].filter(r=>r.world&&r.world.high);if(rows.length&&delta>0){
      // Which bodies move is looked up twice a second; where they are, every frame.
      if(tick%30===1||rows.some(r=>r.actors.size))movers=(physics(vm).solids?.().list||[]).filter(crowdMover);const pawns=players(vm),ids=new Set(pawns.map(o=>o.id));
      for(const row of rows){const w=row.world;row.before??=new Map();const dead=[];for(const [member,a] of row.actors){const o=vm.object(a.id);if(!o||o.destroying){dead.push(member);continue;}const at=sceneWorldPosition(o,vm.objects),e=sceneWorldMatrix(o,vm.objects).elements;w.follow(member,[at[0],at[1]-a.lift,at[2]],Math.atan2(e[8],e[10]));}
        for(const m of dead){row.actors.delete(m);w.remove(m);}
        const g=w.grid;w.externals=w.posts.concat(crowdObstacles(movers.filter(s=>vm.object(s.object.id)===s.object),{before:row.before,dt:delta,players:ids}).filter(c=>{const cell=g.at(c.x,c.z);return cell>=0&&c.high>g.height[cell]+.2&&c.low<g.height[cell]+2;})).slice(0,512);for(const e of w.externals)e.radius=Math.min(e.radius,1.1);
        for(const o of pawns)if(!w.externals.some(e=>e.id===o.id)){const at=sceneWorldPosition(o,vm.objects);w.externals.push({x:at[0],z:at[2],vx:o.velocity?.[0]||0,vz:o.velocity?.[2]||0,radius:.35,player:true,id:o.id});}
        w.advance(delta);
        for(const e of w.events.splice(0)){if(e.key!=='down')continue;const position=[w.x[e.member],w.y[e.member],w.z[e.member]];if(row.p.ragdollOnDown&&row.p.promoteTo&&!row.noFall&&w.alive[e.member]===1&&row.actors.size<row.p.promoteMax)await fall(row,e.member,vm);await emit(vm,row,'onCrowdDown',{member:e.member,position});}
        for(const [member,a] of [...row.actors])if(a.fell!==undefined&&w.time-a.fell>(w.groups[w.group[member]].corpseSeconds??8)){row.actors.delete(member);await drop(row,a.id,vm);w.remove(member);}
        if(tick%10===0)for(const [id,group] of w.groups.entries())if(group.goal&&group.count&&!row.arrived.has(id)){let there=0;for(let i=0;i<w.high;i++)if(w.group[i]===id&&w.alive[i]===1&&w.flags[i]&4)there++;if(there>=group.count*.8){row.arrived.add(id);await emit(vm,row,'onCrowdArrived',{group:group.name});}}
        if(row.p.promoteTo&&tick%6===0){const far=row.p.promoteDistance,places=pawns.map(o=>sceneWorldPosition(o,vm.objects)),gap=i=>Math.min(...places.map(q=>Math.hypot(q[0]-w.x[i],q[2]-w.z[i])));
          if(far>0&&places.length){for(const member of [...row.actors.keys()])if(gap(member)>far*1.4)await demote(row,member,vm);for(const q of places)for(const i of w.within(q[0],q[1],q[2],far)){if(row.actors.size>=row.p.promoteMax)break;await promote(row,i,'',vm);}}
          if(row.p.promoteOnHit)for(let i=0;i<w.high&&row.actors.size<row.p.promoteMax;i++)if(w.alive[i]===1&&w.flags[i]&8&&w.health[i]>0)await promote(row,i,'',vm);}
      }}
    if(tick%6===1||delta===0)for(const row of items.values()){const s=row.world?.stats(),draw=hooks.crowds?.stats?.()||null;row.object.gameplayDebug={...row.object.gameplayDebug,crowd:{...(s||{members:0}),promotedActors:[...row.actors.values()].map(a=>a.id),paths:row.world?.paths.length||0,spots:row.world?.spots.length||0,buildMs:row.buildMs||0,notes:row.notes||[],flatGround:!!row.flat,drawn:draw,error:row.error||''}};}
  },
  dispose(){items.clear();if(current?.crowds===api)current.crowds=null;}};
}};
