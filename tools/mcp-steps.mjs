// A scripted player for play tests: walk to a place or object, press keys, wait for something to come near. Runs one step after
// the other against the live game state, so a test does not depend on guessed times. Every packet is recorded for replays.
import {enabledComponent} from '../prototype/scene-components.js';
import {sceneWorldPosition} from '../prototype/scene-runtime.js';
const movers=['CharacterMovement2D','TopDownMovement2D','CharacterMovement','PawnMovement'];
export const stepsHelp='Plays step by step instead of by the clock; each step starts when the one before is done. {"walk":"Goal"} or {"walk":[x,y,z]} steers the player with WASD until it is within 0.4 m (sideways only in a platformer) or the object is picked up ("gone":true keeps after it until then, for stomping or catching); {"press":"Enter"} taps a key; {"wait":1} seconds; {"near":["Platform","Player"],"within":2} waits until two objects are that close. "keys":["Space"] holds keys during a walk or wait. Also "within" metres, "timeout" seconds (default 15) and "object" for who walks. The run ends after the last step; the result lists when each step was done.';
const gamepadKeys=new Set(['leftx','lefty','rightx','righty','lefttriggeraxis','righttriggeraxis','facebutton_bottom','facebutton_right','facebutton_left','facebutton_top','dpad_up','dpad_down','dpad_left','dpad_right','leftshoulder','rightshoulder','lefttrigger','righttrigger','leftthumbstick','rightthumbstick','special_left','special_right'].map(k=>'gamepad_'+k));
export function checkKey(key,where){
  if(typeof key!=='string'||!key||key.length>80)throw Error(where+': 키 이름을 적으세요. 예: "D", "Space", "Enter", "gamepad_facebutton_bottom"');
  if(/^gamepad/i.test(key)&&!gamepadKeys.has(key.toLowerCase()))throw Error(where+': "'+key+'"는 없는 게임패드 키예요. A 버튼은 gamepad_facebutton_bottom이에요. 있는 키: '+[...gamepadKeys].join(', '));
}
export function checkSteps(steps){
  if(!Array.isArray(steps)||!steps.length||steps.length>200)throw Error('steps는 1~200개 목록이에요.');
  const place=v=>typeof v==='string'&&v||Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
  for(const [i,s] of steps.entries()){const where='steps['+i+']',kinds=['walk','press','wait','near'].filter(k=>s?.[k]!==undefined);if(kinds.length!==1)throw Error(where+': walk, press, wait, near 중 하나를 적으세요. '+stepsHelp);
    for(const key of Object.keys(s))if(!['walk','press','wait','near','keys','gone','within','timeout','object'].includes(key))throw Error(where+': "'+key+'" 항목은 없어요.');
    if(s.walk!==undefined&&!place(s.walk))throw Error(where+'.walk: 오브젝트 id나 [x,y,z]를 적으세요.');if(s.press!==undefined)checkKey(s.press,where+'.press');if(s.wait!==undefined&&!(s.wait>=0&&s.wait<=120))throw Error(where+'.wait: 0~120초예요.');
    if(s.near!==undefined&&!(Array.isArray(s.near)&&s.near.length===2&&s.near.every(place)))throw Error(where+'.near: 오브젝트 id 두 개를 적으세요.');if(s.keys!==undefined){if(!Array.isArray(s.keys))throw Error(where+'.keys: 키 이름 목록이에요.');for(const key of s.keys)checkKey(key,where+'.keys');}}
  return steps;
}
const deviceOf=key=>/^gamepad/i.test(key)?'gamepad':/mouse/i.test(key)?'mouse':'keyboard';
export function stepPlayer(steps,fps=60){
  const held=new Map(),report=[];// The first frames are left alone: menus opened at the start take a moment to draw and accept keys.
  const warmUp=10;let index=0,since=warmUp,done=false,seen=-1;
  return {report,get done(){return done;},frame(at,vm){
    const out=[];if(at<warmUp)return out;const set=(key,value)=>{if((held.get(key)||0)===value)return;value?held.set(key,value):held.delete(key);out.push({device:deviceOf(key),key,value});};
    const find=ref=>vm.objects.find(o=>o.id===ref)||vm.objects.find(o=>o.name===ref),point=ref=>{if(Array.isArray(ref))return ref;const o=find(ref);return o?sceneWorldPosition(o,vm.objects):null;};
    const next=(ok,extra)=>{const s=steps[index];report.push({step:index,...Object.fromEntries(Object.entries(s).filter(([k])=>['walk','press','wait','near'].includes(k))),ok,at:Math.round(at/fps*100)/100,...extra});for(const key of [...held.keys()])set(key,0);index++;since=at;if(!ok||index>=steps.length)done=true;};
    while(!done){
      const s=steps[index],spent=(at-since)/fps;if(at===since||spent===0)for(const key of s.keys||[])set(key,1);
      if(s.press!==undefined){if(at===since){set(s.press,1);return out;}if(at-since<4)return out;next(true);continue;}
      if(s.wait!==undefined){if(spent<s.wait)return out;next(true);continue;}
      const late=spent>=(s.timeout??15);
      if(s.near){const [a,b]=s.near.map(point),gap=a&&b?Math.hypot(...a.map((v,i)=>v-b[i])):Infinity;if(gap<=(s.within??2)){next(true);continue;}if(late)next(false,{message:a&&b?'끝까지 '+gap.toFixed(1)+'m 떨어져 있었어요.':'오브젝트를 찾지 못했어요.'});return out;}
      const who=s.object?find(s.object):vm.object(vm.hooks.gameplay?.pawn)||vm.objects.find(o=>movers.some(t=>enabledComponent(o,t)?.autoPossess)),to=point(s.walk);
      if(to)seen=index;else if(who&&seen===index){next(true,{message:s.walk+' was picked up or removed'});continue;}
      if(!who||!to){next(false,{message:who?'오브젝트가 없어요: '+s.walk:'걸을 플레이어를 찾지 못했어요. object에 id를 적으세요.'});return out;}
      const from=sceneWorldPosition(who,vm.objects),side=!!enabledComponent(who,'CharacterMovement2D'),flat=side||!!enabledComponent(who,'TopDownMovement2D'),dx=to[0]-from[0],up=side?0:flat?to[1]-from[1]:from[2]-to[2],far=Math.hypot(dx,up);
      const level=flat||typeof s.walk!=='string'||Math.abs(to[1]-from[1])<3;if(far<=(s.within??.4)&&!s.gone&&level){next(true);continue;}
      if(late){next(false,{message:'걷다가 막혔거나 떨어졌어요. '+who.id+' 위치 ['+from.map(v=>v.toFixed(1))+'], 남은 거리 '+far.toFixed(1)+'m'+(level?'':', 높이 차이 '+Math.abs(to[1]-from[1]).toFixed(1)+'m')});return out;}
      const part=v=>{const a=far<.03?0:Math.min(1,Math.abs(v)/far);return a<.15?0:Math.round(a*100)/100;},x=part(dx),y=part(up);set('d',dx>0?x:0);set('a',dx<0?x:0);set('w',up>0?y:0);set('s',up<0?y:0);return out;
    }
    return out;
  }};
}
