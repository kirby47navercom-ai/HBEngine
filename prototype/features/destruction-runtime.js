import {Color,MeshStandardMaterial} from 'three';
import {enabledComponent,objectComponents} from '../scene-components.js';
import {objectsWhere} from '../object-revision.js';
import {healthOf} from '../health-component.js';
import {sceneWorldPosition} from '../scene-runtime.js';
import {fractureMesh} from '../fracture.js';
import {meshData,withModelGeometry} from '../source-mesh.js';
import {Breakable} from '../breakable.js';
const vector=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite),range=(v,low,high,label)=>{if(!Number.isFinite(v)||v<low||v>high)throw Error(label+'은 '+low+'–'+high+' 사이로 적어 주세요: '+v);return v;};
export const runtime={id:'destruction',create(host){
  const {hooks}=host,rows=new Map(),made=new Map();let physics=null,budget=200,quota=0;
  // Pieces that may be cut loose in one frame; more objects that break at once follow in the next frames (a count, not a
  // time, so a replay breaks them in the same frames).
  const perFrame=128,waiting=new Map();
  const owners=vm=>objectsWhere(vm.objects,'destructible',o=>!!o.components?.some(c=>c.type==='Destructible')),name=o=>o.name||o.id,publish=(o,value)=>{o.gameplayDebug={...o.gameplayDebug,destruction:value};};
  async function space(vm){const system=host.physics(vm);if(!system.space)throw Error('파괴에는 Rapier 물리가 필요해요.');await system.ready(3);if(physics!==system){physics?.afterStep.delete(impacts);physics=system;system.afterStep.add(impacts);}return system.space(3);}
  async function assetOf(o,p,group){
    if(p.asset){const file=await hooks.asset(p.asset,'fracture');if(!file)throw Error(name(o)+': 파괴 에셋을 찾지 못했어요: '+p.asset);const data=await hooks.readAsset(file);if(data.parts?.length)return data;p={...p,pieces:data.pieces,seed:data.seed,pattern:data.pattern};}
    const model=enabledComponent(o,'MeshRenderer')?.mesh||o.asset||'',key=JSON.stringify([model||[o.kind,o.pivot||''],p.pieces,p.seed,p.pattern]);if(!made.has(key))made.set(key,withModelGeometry(group,model,hooks,root=>fractureMesh(meshData(root),{pieces:p.pieces,seed:p.seed,pattern:p.pattern,model}),o));
    try{return await made.get(key);}catch(error){made.delete(key);throw Error(name(o)+': '+error.message);}}
  async function prepare(vm,o){
    const p=enabledComponent(o,'Destructible'),row={object:o,breakable:null,events:[],first:true};rows.set(o.id,row);if(!p)return row;const group=hooks.mesh(o.id);await group?.userData.ready;if(!group)throw Error(name(o)+': 메시가 아직 준비되지 않았어요.');
    const asset=await assetOf(o,p,group),materials=meshData(group).materials;row.group=group;row.inner=materials.length?p.innerMaterial&&hooks.standaloneMaterial?await hooks.standaloneMaterial(await hooks.asset(p.innerMaterial,'material')||p.innerMaterial):new MeshStandardMaterial({color:new Color().fromArray(p.innerColor),roughness:.9}):null;
    row.breakable=new Breakable({object:o,group,asset,space:await space(vm),physics:host.physics(vm),component:objectComponents(o).find(c=>c.type==='Destructible'),settings:p,inner:row.inner});row.breakable.materials=materials;publish(o,row.breakable.snapshot());return row;}
  const release=row=>{row.breakable?.dispose();row.inner?.dispose();};
  function apply(row,position,by=null,now=false){const b=row.breakable;if(!b.dirty)return 0;if(!now&&quota<=0){waiting.set(row,{position:[...position],by});return 0;}waiting.delete(row);const fresh=!b.split,pieces=b.update();if(fresh&&b.split)quota-=b.total;if(pieces>0){row.events.push({first:row.first,pieces,broken:b.loosePieces/b.total,position:[...position],by});row.first=false;}return pieces;}
  // Contact forces of the step that just ran. A hit spends its energy on bonds; what is left stays with the moving body,
  // so a fast ball goes through a thin wall instead of bouncing off a wall that is no longer there.
  function impacts(){
    const s=physics.space(3);for(const row of rows.values()){const b=row.breakable;if(!b||row.object.netFollows||!(b.settings.impactDamage>0)||b.split&&!b.clusters.some(c=>(c.pieces.length>1||c.fixed)&&!c.dropped))continue;const hits=new Map();
      const scan=(collider,body)=>{if(body.isDynamic()&&body.isSleeping())return;s.world.contactPairsWith(collider,other=>{const o=s.colliders.get(other.handle);if(!o||o.object===row.object||o.component?.type&&o.object.components?.some(c=>c.type==='CharacterMovement'))return;const partner=other.parent();
        s.world.contactPair(collider,other,(m,flipped)=>{let sum=0,best=0,at=null;for(let i=0;i<m.numContacts();i++){const j=m.contactImpulse(i);sum+=j;if(j>best){best=j;at=i;}}if(!(sum>0))return;const n=m.normal(),sign=flipped?1:-1,key=body.handle+'_'+(partner?.handle??'s'),hit=hits.get(key)||{sum:0,best:0,body,partner,other:o.object,direction:[0,0,0],position:null};hit.sum+=sum;for(const [k,v] of [n.x,n.y,n.z].entries())hit.direction[k]+=v*sign*sum;if(best>hit.best){hit.best=best;const q=m.numSolverContacts()?m.solverContactPoint(Math.min(at,m.numSolverContacts()-1)):partner?.translation()||collider.translation();hit.position=[q.x,q.y,q.z];}hits.set(key,hit);});});};
      if(b.split){for(const c of b.clusters)if(!c.dropped&&(c.pieces.length>1||c.fixed))for(const {collider} of c.colliders)scan(collider,c.body);}else for(const r of b.rows()){const body=r.collider.parent();if(body)scan(r.collider,body);}
      // An earlier hit of this step may have broken the body of a later one.
      for(const hit of hits.values()){if(!hit.body.isValid())continue;const mine=hit.body.isDynamic()?hit.body.mass():Infinity,other=hit.partner?.isDynamic()?hit.partner.mass():Infinity,mass=mine===Infinity?other:other===Infinity?mine:mine*other/(mine+other);if(!Number.isFinite(mass)||!(mass>0))continue;const energy=hit.sum*hit.sum/(2*mass)*b.settings.impactDamage;if(energy<b.settings.strength*.1)continue;
        const radius=b.asset.size*Math.max(Math.abs(b.object.scale[0]),Math.abs(b.object.scale[1]),Math.abs(b.object.scale[2]))*.25,absorbed=b.spend(hit.position,energy),pieces=apply(row,hit.position,hit.other.id);if(!pieces)continue;
        const keep=Math.sqrt(Math.max(0,1-absorbed/energy)),l=Math.hypot(...hit.direction)||1,push=hit.direction.map(v=>v/l*hit.sum);if(other!==Infinity)hit.partner.applyImpulse({x:push[0]*keep,y:push[1]*keep,z:push[2]*keep},true);
        if(mine===Infinity)shove(b,hit.position,radius,push.map(v=>v*(1-keep)));else shove(b,hit.position,1e6,push.map(v=>-v*keep));}}
  }
  // Shares an impulse in newton-seconds among the loose bodies near a point.
  function shove(b,position,radius,impulse){if(!b.split||!impulse.some(Boolean))return;const near=b.clusters.filter(c=>!c.fixed&&!c.dropped).map(c=>{const p=c.body.worldCom(),d=Math.hypot(p.x-position[0],p.y-position[1],p.z-position[2]);return {c,w:c.body.mass()/(1+(d/radius)**2)};}).filter(r=>r.w>0),total=near.reduce((n,r)=>n+r.w,0);for(const {c,w} of near)c.body.applyImpulse({x:impulse[0]*w/total,y:impulse[1]*w/total,z:impulse[2]*w/total},true);}
  function push(space,position,radius,speed,only){const bodies=new Map();for(const r of space.colliders.values())if(!r.softBody&&(!only||r.object===only)){const b=r.collider.parent();if(b?.isDynamic()&&b.isEnabled())bodies.set(b.handle,b);}let count=0;for(const b of bodies.values()){const c=b.worldCom(),d=[c.x-position[0],c.y-position[1],c.z-position[2]],l=Math.hypot(...d);if(l>=radius)continue;const m=b.mass(),v=speed*(1-l/radius)*Math.min(1,50/m)*m,n=l>1e-4?d.map(x=>x/l):[0,1,0];b.applyImpulse({x:n[0]*v,y:n[1]*v,z:n[2]*v},true);count++;}return count;}
  async function breakableOf(a,binding,vm){const o=host.target(a,binding,vm);if(!enabledComponent(o,'Destructible'))throw Error(name(o)+': Destructible 컴포넌트를 추가하세요.');let row=rows.get(o.id);if(row?.object!==o||!row.breakable)row=await prepare(vm,o);return row;}
  // For the network: which bonds and supports are broken, in a form that a second machine can apply. netFollows objects
  // break only by what the server says; where the pieces fly is each machine's own.
  const bits=(count,test)=>{const bytes=new Uint8Array(Math.ceil(count/8));for(let i=0;i<count;i++)if(test(i))bytes[i>>3]|=1<<(i&7);return btoa(String.fromCharCode(...bytes));},unpack=text=>{const raw=atob(text);return i=>!!(raw.charCodeAt(i>>3)>>(i&7)&1);};
  function broken(o){if(!o.components?.some(c=>c.type==='Destructible'))return undefined;const b=rows.get(o.id)?.breakable;if(!b?.split)return {};const held=new Set(b.clusters.flatMap(c=>c.fixed?[...c.anchors].filter(([,hp])=>hp>0).map(([i])=>i):[]));return {bonds:bits(b.hp.length,i=>b.hp[i]<=0)||'AA==',held:bits(b.total,i=>held.has(i))};}
  async function follow(vm,o,value){
    let row=rows.get(o.id);if(row?.object!==o||!row.breakable)row=await prepare(vm,o);const b=row.breakable;if(!b)return false;if(!value?.bonds){if(!b.split)return false;waiting.delete(row);release(row);await prepare(vm,o);return true;}
    const gone=unpack(value.bonds),held=unpack(value.held);if(b.hp.some((hp,i)=>hp<=0&&!gone(i))){waiting.delete(row);release(row);await prepare(vm,o);return follow(vm,o,value);}
    const at=sceneWorldPosition(o,vm.objects),nothing=!b.asset.parts.some((_,i)=>held(i));b.hp.forEach((hp,i)=>{if(gone(i))b.hp[i]=0;});if(!b.split&&nothing)b.release=true;b.dirty=true;apply(row,at,null,true);
    // Supports are only known after the first split, so they are cut in a second pass.
    for(const c of b.clusters)if(c.fixed)for(const i of [...c.anchors.keys()])if(!held(i)){c.anchors.delete(i);b.dirty=true;}apply(row,at,null,true);return true;}
  const follows=o=>!!o.netFollows;
  return {broken,follow,services:{
    async fractureDamage(a,{binding,vm}){if(!vector(a.position))throw Error('위치를 확인하세요.');if(follows(host.target(a,binding,vm)))return {pieces:0};const row=await breakableOf(a,binding,vm),radius=range(a.radius,.001,1e5,'반경'),impulse=a.impulse||[0,0,0];if(!vector(impulse))throw Error('충격(N·s)을 확인하세요.');row.breakable.hurt(a.position,radius,range(a.damage,0,1e12,'피해'));const pieces=apply(row,a.position,null,true);shove(row.breakable,a.position,radius,impulse);return {pieces};},
    async fractureBreak(a,{binding,vm}){if(follows(host.target(a,binding,vm)))return;const row=await breakableOf(a,binding,vm),b=row.breakable,position=vector(a.position)?a.position:sceneWorldPosition(row.object,vm.objects);b.breakAll();apply(row,position,null,true);const speed=range(a.speed??2,0,1000,'속도');if(speed)push(physics.space(3),position,1e6,speed,row.object);},
    async explosion(a,{vm}){if(!vector(a.position))throw Error('위치를 확인하세요.');const s=await space(vm),radius=range(a.radius,.001,1e5,'반경'),damage=range(a.damage,0,1e12,'피해'),speed=range(a.speed,0,1000,'속도');if(damage)for(const row of rows.values())if(row.breakable&&!follows(row.object)){row.breakable.hurt(a.position,radius,damage);apply(row,a.position);}return {count:push(s,a.position,radius,speed)};},
    async fractureReset(a,{binding,vm}){const o=host.target(a,binding,vm),row=rows.get(o.id);if(row){waiting.delete(row);release(row);}await prepare(vm,o);},
    fractureState(a,{binding,vm}){const s=rows.get(host.target(a,binding,vm).id)?.breakable?.snapshot();return {isBroken:s?.state==='broken',broken:s?.broken||0,standing:s?.standing||0,loose:s?.loose||0};},
    debrisBudget(a){if(!Number.isInteger(a.count)||a.count<0||a.count>5000)throw Error('파편 수는 0–5000으로 적어 주세요.');budget=a.count;},
  },
  async step(vm){
    vm.destruction=this;quota=perFrame;for(const [id,row] of rows)if(vm.object(id)!==row.object||row.object.poolActive===false||row.group&&hooks.mesh(id)!==row.group){release(row);waiting.delete(row);rows.delete(id);}
    for(const [row,{position,by}] of [...waiting])apply(row,position,by);
    for(const o of owners(vm)){if(o.poolActive===false)continue;let row=rows.get(o.id);if(!row){try{row=await prepare(vm,o);}catch(error){publish(o,{state:'intact',error:error.message});console.error('파괴: '+error.message);}continue;}
      const dead=!!healthOf(o)&&!!o.healthState?.dead;if(dead&&!row.dead&&!follows(o)&&row.breakable?.settings.breakOnDeath){row.breakable.breakAll();apply(row,sceneWorldPosition(o,vm.objects));}row.dead=dead;}
  },
  async late(vm,delta){
    const loose=[];for(const row of rows.values()){const b=row.breakable;if(!b?.split)continue;b.tick(delta);for(const c of b.clusters)if(!c.fixed&&!c.shrink)loose.push({b,c,size:c.pieces.reduce((n,i)=>n+b.asset.parts[i].volume,0)*Math.abs(b.scale.x*b.scale.y*b.scale.z)});}
    if(loose.length>budget){loose.sort((x,y)=>x.size/(1+x.c.age)-y.size/(1+y.c.age));for(const {b,c} of loose.slice(0,loose.length-budget))b.expire(c);}
    for(const row of rows.values()){const b=row.breakable;if(!b)continue;if(b.split)b.write();if(b.split||!row.shown){row.shown=true;publish(row.object,b.snapshot());}for(const e of row.events.splice(0))for(const binding of vm.bindings.filter(x=>x.self===row.object.id))await vm.emit(binding,'onFractured',e);}
  },
  dispose(){physics?.afterStep.delete(impacts);for(const row of rows.values())release(row);rows.clear();}
  };
}};
