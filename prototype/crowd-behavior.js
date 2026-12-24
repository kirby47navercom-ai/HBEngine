// What crowd members do: a small state machine, the same for thousands of members (.hbcrowd.json asset).
// {version:1,name,start:'walk',states:[{name,move,speed:[min,max],clip,distance,next:[{to,after:[min,max],when,distance,chance}]}]}
export const crowdSuffix='.hbcrowd.json',crowdAssetType={label:'군중 행동 · 상태와 조건',prefix:'CB_',group:'AI'};
export const crowdMoves={path:'follows the paths of its group and waits at signals',wander:'walks to random places in the group area',goal:'walks to the goal of the group and stands there',flee:'runs from the nearest danger',stand:'stays where it is',fight:'walks to the goal, attacks members of other teams on the way',down:'lies down and is removed after the timer'};
export const crowdConditions={always:'as soon as the timer allows',danger:'a danger is within its radius',safe:'no danger is near any more',arrived:'the goal is reached',near:'a player is within distance meters',far:'no player is within distance meters',blocked:'no progress for two seconds',hit:'the member was damaged',enemy:'a member of another team is within distance meters',clear:'no enemy is within distance meters'};
const range=(v,low,high)=>Array.isArray(v)&&v.length===2&&v.every(n=>Number.isFinite(n)&&n>=low&&n<=high)&&v[0]<=v[1],name=v=>typeof v==='string'&&/^[A-Za-z_가-힣][\w가-힣-]{0,39}$/.test(v);
export function crowdBehaviorError(data){
  if(data?.version!==1)return 'version은 1이에요.';if(typeof data.name!=='string'||!data.name||data.name.length>80)return '이름을 1~80자로 적으세요.';
  if(!Array.isArray(data.states)||!data.states.length||data.states.length>32)return 'states에 상태를 1~32개 적으세요.';const names=data.states.map(s=>s?.name);
  for(const [i,s] of data.states.entries()){const at='states['+i+']';if(!name(s?.name)||names.indexOf(s.name)!==i)return at+'.name은 서로 다른 이름이어야 해요.';if(!Object.hasOwn(crowdMoves,s.move))return at+'.move는 '+Object.keys(crowdMoves).join(', ')+' 중 하나예요.';
    if(s.speed!==undefined&&!range(s.speed,0,60))return at+'.speed는 [최소, 최대] 0~60 m/s예요.';if(s.clip!==undefined&&(typeof s.clip!=='string'||s.clip.length>80))return at+'.clip은 애니메이션 이름이에요.';
    if(s.next!==undefined&&(!Array.isArray(s.next)||s.next.length>12))return at+'.next는 12개까지예요.';
    for(const [k,n] of (s.next||[]).entries()){const where=at+'.next['+k+']';if(!names.includes(n?.to))return where+'.to에 있는 상태 이름을 적으세요: '+names.join(', ');if(n.when!==undefined&&!Object.hasOwn(crowdConditions,n.when)&&!/^signal:[\w가-힣-]{1,40}$/.test(n.when))return where+'.when은 '+Object.keys(crowdConditions).join(', ')+' 또는 signal:이름이에요.';
      if(n.after!==undefined&&!range(n.after,0,3600))return where+'.after는 [최소, 최대] 초예요.';if(n.chance!==undefined&&!(n.chance>=0&&n.chance<=1))return where+'.chance는 0~1이에요.';if(n.distance!==undefined&&!(n.distance>0&&n.distance<=100))return where+'.distance는 0보다 크고 100 이하인 미터예요.';if(n.when===undefined&&n.after===undefined)return where+': when(조건)이나 after(시간)를 적으세요.';}}
  if(!names.includes(data.start))return 'start에 처음 상태 이름을 적으세요: '+names.join(', ');return '';
}
const flee=[{to:'flee',when:'danger'}],calm=start=>({name:'flee',move:'flee',speed:[3.2,4.6],next:[{to:start,when:'safe',after:[2,5]}]}),down={name:'down',move:'down',clip:'Down',next:[]};
export const crowdPresets={
  street:{version:1,name:'Street',start:'walk',states:[{name:'walk',move:'path',speed:[1,1.7],next:[...flee,{to:'pause',after:[25,90],chance:.5}]},{name:'pause',move:'stand',next:[...flee,{to:'walk',after:[2,7]}]},calm('walk'),down]},
  wander:{version:1,name:'Wander',start:'walk',states:[{name:'walk',move:'wander',speed:[.8,1.4],next:[...flee,{to:'rest',after:[6,20]}]},{name:'rest',move:'stand',next:[...flee,{to:'walk',after:[3,12]}]},calm('walk'),down]},
  stand:{version:1,name:'Stand',start:'stand',states:[{name:'stand',move:'stand',next:flee},calm('stand'),down]},
  goal:{version:1,name:'Goal',start:'go',states:[{name:'go',move:'goal',speed:[1.1,1.7],next:flee},calm('go'),down]},
  battle:{version:1,name:'Battle',start:'charge',states:[{name:'charge',move:'goal',speed:[2.4,3.4],next:[{to:'fight',when:'enemy',distance:7}]},{name:'fight',move:'fight',speed:[2,3],clip:'Attack',next:[{to:'charge',when:'clear',distance:9,after:[.5,1.5]}]},down]},
  traffic:{version:1,name:'Traffic',start:'drive',states:[{name:'drive',move:'path',speed:[8,13],next:[]},down]},
};
export const createCrowdBehavior=name=>({...structuredClone(crowdPresets.wander),name});
export const MOVE={path:0,wander:1,goal:2,flee:3,stand:4,fight:5,down:6},WHEN={always:0,danger:1,safe:2,arrived:3,near:4,far:5,blocked:6,hit:7,enemy:8,clear:9,signal:10};
// Names become numbers once, so the per-member loop compares integers only.
export function compileCrowdBehavior(data){
  const error=crowdBehaviorError(data);if(error)throw Error('군중 행동: '+error);const names=data.states.map(s=>s.name);
  const states=data.states.map(s=>({name:s.name,move:MOVE[s.move],speed:s.speed||[1.2,1.2],clip:s.clip||'',next:(s.next||[]).map(n=>({to:names.indexOf(n.to),when:n.when?.startsWith('signal:')?WHEN.signal:WHEN[n.when??'always'],signal:n.when?.startsWith('signal:')?n.when.slice(7):'',after:n.after||[0,0],chance:n.chance??1,distance:n.distance??3}))}));
  if(!names.includes('down'))states.push({name:'down',move:MOVE.down,speed:[0,0],clip:'Down',next:[]});
  return {start:names.indexOf(data.start),states,down:states.findIndex(s=>s.move===MOVE.down)};
}
