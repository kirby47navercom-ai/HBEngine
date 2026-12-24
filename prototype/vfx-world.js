// Running visual effects without a renderer: when particles are born, what parameters say, when an effect is over.
// Particles themselves move on the GPU (native/desktop/VisualEffects.hpp). effect-rendering.js hands the queued steps over.
import {Matrix4,Vector3} from 'three';
import {compileEffect,particleSeed,hashText} from './vfx-graph.js';

const stepLimit=1/15,queueLimit=1800,compiledEffects=new WeakMap();
// One compile per loaded asset object.
export function compiledEffect(data){let c=compiledEffects.get(data);if(!c)compiledEffects.set(data,c=compileEffect(data));return c;}
const sampleOf=(emitter,seed,parameters)=>({seed:hashText(seed+'/'+emitter.id),parameters,time:0,life:0});

export class VfxInstance {
  constructor(id,effect,{seed=1,parameters={}}={}){
    this.id=id;this.effect=effect;this.seed=seed;this.parameters={};this.queue=[];this.version=1;this.valuesVersion=1;this.stats=null;this.error='';this.rendered=false;this.extra=[];
    for(const [name,value] of Object.entries(parameters))this.setParameter(name,value);this.reset();
  }
  // Largest emission this effect can have at once, used when the asset leaves the capacity to the engine.
  capacities(){
    const rows=[];for(const e of this.effect.emitters){const c=sampleOf(e,1,this.parameters),life=e.longest(this.parameters);let rate=0,burst=0;
      const top=run=>{let m=0;for(let i=0;i<=16;i++)m=Math.max(m,run({...c,life:i/16,time:i/16*this.effect.duration,seed:i+1}));return m;};
      for(const s of e.spawn){if(s.type==='rate')rate+=top(s.rate);else if(s.type==='distance')rate+=top(s.perMeter)*25;else{const count=top(s.count),interval=Math.max(.01,s.interval(c)),again=Math.min(s.cycles,Math.ceil(life/interval)+1);burst+=count*again*(this.effect.loop?Math.ceil(life/this.effect.duration)+1:1);}}
      if(e.event){const parent=rows[e.parent],bounces=e.event.on==='collision'?2:1;rate+=parent.rate*e.event.count*bounces;burst+=parent.burst*e.event.count*bounces;}
      rows.push({rate,burst,capacity:e.capacity||Math.min(200000,Math.max(16,Math.ceil((rate*(life+.1)*1.1+burst)/16)*16))});}
    return rows.map(r=>r.capacity);
  }
  seeds(){return this.effect.emitters.map(e=>hashText(this.seed+'/'+e.id+'/'+e.seed));}
  reset(){this.time=0;this.emitTime=0;this.emitting=false;this.finished=false;this.endTime=0;this.last=null;this.spawned=0;this.emitters=this.effect.emitters.map(()=>({rest:0,travel:0,next:0,batches:[]}));this.extra=[];}
  // Longest time until the particles of emitter i and everything they cause are gone.
  tail(i){const e=this.effect.emitters[i];return e.longest(this.parameters)+this.effect.emitters.reduce((m,c,k)=>c.parent===i?Math.max(m,this.tail(k)):m,0);}
  setParameter(name,value){
    const p=this.effect.parameters.find(p=>p.name===name);if(!p)throw Error(`이펙트에 매개변수 "${name}"이(가) 없어요. 있는 매개변수: ${this.effect.parameters.map(p=>p.name).join(', ')||'없음'}`);
    if(p.type==='number'){value=Array.isArray(value)?value[0]:value;if(!Number.isFinite(value))throw Error(name+' 값은 숫자로 적어 주세요.');}
    else{const n=p.type==='vector'?3:4;if(Number.isFinite(value))value=Array(n).fill(value);value=Array.isArray(value)?value.slice(0,n):null;if(value&&n===4&&value.length===3)value.push(1);if(!value||value.length!==n||!value.every(Number.isFinite))throw Error(name+` 값은 숫자 ${n}개로 적어 주세요.`);}
    if(JSON.stringify(this.parameters[name])!==JSON.stringify(value)){this.parameters[name]=value;++this.valuesVersion;}
  }
  play(){if(this.emitting)return;if(this.finished||!this.time)this.restart();else{this.emitting=true;this.emitTime=0;}}
  restart(){this.reset();this.queue.length=0;this.push({op:'clear',seeds:this.seeds()});this.emitting=true;this.prewarm=this.effect.prewarm;}
  stop(clear=false){this.emitting=false;if(clear){this.reset();this.finished=true;this.queue.length=0;this.push({op:'clear',seeds:this.seeds()});}}
  // Extra particles on the next step: count on one emitter, or everything the burst modules make.
  burst(count,name=''){
    const targets=this.effect.emitters.map((e,i)=>[e,i]).filter(([e])=>name?e.name===name||e.id===name:e.spawn.some(s=>s.type==='burst'));if(!targets.length&&!name)targets.push(...this.effect.emitters.map((e,i)=>[e,i]).filter(([e])=>!e.event).slice(0,1));
    if(!targets.length)throw Error(`이미터 "${name}"이(가) 없어요. 있는 이미터: ${this.effect.emitters.map(e=>e.name).join(', ')}`);if(targets.some(([e])=>e.event))throw Error('다른 이미터의 사건으로만 생기는 이미터예요: '+name);
    for(const [e,i] of targets){const own=e.spawn.filter(s=>s.type==='burst').reduce((n,s)=>n+Math.round(s.count(sampleOf(e,this.seed,this.parameters))),0);this.extra.push([i,Math.max(0,Math.floor(count>0?count:own||10))]);}
    if(!this.time||this.finished){this.finished=false;}
  }
  push(command){if(!this.rendered)return;this.queue.push(command);if(this.queue.length>queueLimit)this.queue.splice(0,this.queue.length-queueLimit);}
  get idle(){return !this.emitting&&!this.extra.length&&this.time>=this.endTime;}
  // matrix: world matrix of the effect. Returns true on the step it finishes.
  advance(delta,matrix,wind=[0,0,0]){
    if(!(delta>0))return false;if(this.idle){if(this.finished||!this.time)return false;return this.finished=true;}
    if(this.prewarm>0){const n=Math.ceil(this.prewarm*30);for(let i=0;i<n;i++)this.step(this.prewarm/n,matrix,wind);this.prewarm=0;}
    const n=Math.min(8,Math.ceil(delta/stepLimit));for(let i=0;i<n;i++)this.step(delta/n,matrix,wind);
    if(this.idle&&!this.finished){this.finished=true;return true;}return false;
  }
  step(dt,matrix,wind){
    const before=this.last||matrix.clone(),from=new Vector3().setFromMatrixPosition(before),to=new Vector3().setFromMatrixPosition(matrix),moved=from.distanceTo(to),effect=this.effect,spawn=[];
    const a=this.emitTime,b=a+dt,duration=effect.duration,end=effect.loop?Infinity:duration;
    effect.emitters.forEach((e,i)=>{const s=this.emitters[i];let rate=0,burst=0;
      if(this.emitting&&a<end)for(const m of e.spawn){const c={...sampleOf(e,this.seed+'/'+Math.floor(a/duration),this.parameters),time:a,life:(a%duration)/duration},part=Math.min(b,end)-a;
        if(m.type==='rate'){s.rest+=m.rate(c)*part;}else if(m.type==='distance'){s.rest+=m.perMeter(c)*moved;}
        else for(let loop=Math.floor(a/duration);loop*duration<Math.min(b,end);loop++){const start=loop*duration+m.time(c),gap=Math.max(.001,m.interval(c)),last=Math.min(m.cycles-1,Math.ceil((duration-m.time(c))/gap)-1);
          for(let k=Math.max(0,Math.ceil((a-start)/gap-1e-9));k<=last;k++){const at=start+k*gap;if(at>=b-1e-12)break;if(at>=a-1e-12)burst+=Math.round(m.count({...c,seed:(c.seed+k)>>>0}));}}}
      rate=Math.floor(s.rest+1e-9);s.rest=Math.max(0,s.rest-rate);for(const [k,n] of this.extra)if(k===i)burst+=n;
      if(rate+burst){this.endTime=Math.max(this.endTime,this.time+dt+this.tail(i));this.spawned+=rate+burst;s.batches.push({at:this.time,dt,first:s.next,rate,burst});s.next=(s.next+rate+burst)>>>0;}
      if(s.batches.length&&s.batches.length%64===0){const oldest=this.time-e.longest(this.parameters)-.2;s.batches=s.batches.filter(x=>x.at>=oldest);}
      spawn.push([rate,burst]);});
    this.extra=[];
    if(this.rendered){const move=matrix.clone().multiply(before.clone().invert());
      this.push({op:'step',spawn,values:[...matrix.elements,...move.elements,from.x,from.y,from.z,dt,to.x,to.y,to.z,this.time+dt,...wind,0,...effect.emitters.map(e=>e.space==='local'?1:0)]});}
    this.last=matrix.clone();this.time+=dt;if(this.emitting){this.emitTime=b;if(b>=end)this.emitting=false;}
  }
  // Living particles worked out from births and lifetimes alone; null for emitters only the GPU can count (events, kills).
  expected(){const seeds=this.seeds();return this.effect.emitters.map((e,i)=>{if(e.event||e.kills)return null;let n=0;for(const b of this.emitters[i].batches){const total=b.rate+b.burst;for(let k=0;k<total;k++){const first=k<b.rate?b.dt*(1-(k+.5)/b.rate):0,age=this.time-b.at-b.dt+first;if(age<e.lifeOf(particleSeed(seeds[i],(b.first+k)>>>0),this.parameters))n++;}}return n;});}
  state(){
    const s=this.stats,expected=s?.reads?null:this.expected();
    return {playing:this.emitting,finished:this.finished,time:Math.round(this.time*1000)/1000,alive:this.idle&&this.finished?0:s?.reads?s.alive:expected.reduce((n,v)=>n+(v||0),0),source:s?.reads?'gpu':'estimate',emitters:Object.fromEntries(this.effect.emitters.map((e,i)=>[e.name,s?.reads?s.emitters[i]:expected[i]])),spawned:this.spawned,
      ...(s?.bounds?{bounds:{min:s.bounds.slice(0,3),max:s.bounds.slice(3)}}:{}),gpuMs:s?.reads?Math.round(s.gpuMs*1000)/1000:null,ready:s?s.ready:null,parameters:{...Object.fromEntries(this.effect.parameters.map(p=>[p.name,p.value])),...this.parameters},...(this.error||s?.error?{error:this.error||s.error}:{})};
  }
}

const inverseScale=v=>1/Math.max(1e-6,v);
// Collider rows for the shader: world to shape space without scale, then half size (or radius, half height) and kind.
export function colliderRows(objects,near,{matrixOf,skip=null,limit=64}={}){
  const rows=[],local=new Matrix4(),x=new Vector3(),y=new Vector3(),z=new Vector3(),at=new Vector3();
  for(const o of objects){if(o===skip||!o.components?.length||o.poolActive===false||o.collisionEnabled===false)continue;
    for(const c of o.components){const kind=['BoxCollider','SphereCollider','CapsuleCollider'].indexOf(c.type),p=c.properties||{};if(kind<0||p.enabled===false||p.trigger||p.collisionMode==='none')continue;
      const m=matrixOf(o);m.extractBasis(x,y,z);const s=[x.length(),y.length(),z.length()];for(const [v,k] of [[x,s[0]],[y,s[1]],[z,s[2]]])v.multiplyScalar(inverseScale(k));at.set(...(p.center||[0,0,0])).applyMatrix4(m);
      const size=kind===0?(p.extent||[.5,.5,.5]).map((v,i)=>v*s[i]):kind===1?[(p.radius??.5)*Math.max(...s),0,0]:[(p.radius??.35)*Math.max(s[0],s[2]),Math.max(0,(p.height??1.8)/2*s[1]-(p.radius??.35)*Math.max(s[0],s[2])),0];
      const reach=Math.hypot(...size);rows.push([Math.max(0,at.distanceTo(near)-reach),[x.x,x.y,x.z,-x.dot(at),y.x,y.y,y.z,-y.dot(at),z.x,z.y,z.z,-z.dot(at),...size,kind]]);}}
  return rows.sort((a,b)=>a[0]-b[0]).slice(0,limit).flatMap(r=>r[1]);
}
