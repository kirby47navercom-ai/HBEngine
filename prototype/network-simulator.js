// A bad line for tests: wraps a session connection and delays, drops, repeats or reorders what goes through it, the same
// way for the same seed. Reliable messages keep their order: loss costs them a resend time instead, as TCP would.
export const simulationDefaults=Object.freeze({delay:0,jitter:0,loss:0,duplicate:0,reorder:0,seed:1});
export function validSimulation(options={}){
  const s={...simulationDefaults,...options};for(const [key,max] of [['delay',5000],['jitter',2000],['loss',.9],['duplicate',.9],['reorder',.9]])if(!Number.isFinite(s[key])||s[key]<0||s[key]>max)throw Error('네트워크 모의 조건 "'+key+'"은(는) 0–'+max+' 범위로 적어 주세요.');
  if(!Number.isInteger(s.seed))throw Error('모의 조건 seed는 정수로 적어 주세요.');return s;
}
// delay and jitter are milliseconds for one direction; loss, duplicate and reorder are shares from 0 to 1.
export function simulateConnection(inner,options,random=seeded((options?.seed??1)>>>0)){
  let settings=validSimulation(options),lastOut=0,lastIn=0,handler=null,closed=false;const waiting=[],queues=[[],[]],flush=()=>{for(const queue of queues)for(const run of queue.splice(0))run();},timers=new Set(),counts={sent:0,dropped:0,duplicated:0,reordered:0};
  const later=(ms,run)=>{const timer=setTimeout(()=>{timers.delete(timer);run();},ms);timers.add(timer);};
  const pass=(reliable,direction,run)=>{
    if(!settings.delay&&!settings.jitter&&!settings.loss&&!settings.duplicate&&!settings.reorder&&!timers.size)return run();
    counts.sent++;const now=performance.now();let wait=settings.delay+(random()*2-1)*settings.jitter;
    if(reliable){while(random()<settings.loss)wait+=settings.delay*2+settings.jitter+30;const at=Math.max(now+Math.max(0,wait),(direction?lastOut:lastIn)+.01);if(direction)lastOut=at;else lastIn=at;/* timers with nearly equal times may swap, a reliable stream never does */const queue=queues[direction?1:0];queue.push(run);return later(at-now,()=>queue.shift()?.());}
    if(random()<settings.loss){counts.dropped++;return;}
    if(random()<settings.reorder){counts.reordered++;wait+=settings.jitter+20;}
    later(Math.max(0,wait),run);if(random()<settings.duplicate){counts.duplicated++;later(Math.max(0,wait+random()*10),run);}
  };
  const deliver=(bytes,reliable)=>{if(closed)return;if(handler)handler(bytes,reliable);else waiting.push([bytes,reliable]);};
  inner.onmessage=(bytes,reliable)=>pass(reliable,false,()=>deliver(bytes,reliable));
  return {inner,get id(){return inner.id;},get remote(){return inner.remote;},get userId(){return inner.userId;},get info(){return inner.info;},get maxDatagram(){return inner.maxDatagram;},
    send:(bytes,reliable)=>{const copy=bytes.slice();pass(reliable,true,()=>{if(!closed)inner.send(copy,reliable);});},
    get onmessage(){return handler;},set onmessage(fn){handler=fn;for(const [bytes,reliable] of waiting.splice(0))fn(bytes,reliable);},
    get onclose(){return inner.onclose;},set onclose(fn){inner.onclose=reason=>{flush();closed=true;for(const timer of timers)clearTimeout(timer);timers.clear();fn(reason);};},
    close:reason=>{flush();closed=true;for(const timer of timers)clearTimeout(timer);timers.clear();inner.close(reason);},stats:()=>({...inner.stats(),simulation:{...settings,...counts}}),simulate:next=>{settings=validSimulation(next);}};
}
export function seeded(state){return ()=>{state=state+0x6D2B79F5>>>0;let t=state;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};}
