// From a Crowd component to a running CrowdWorld: presets become groups, paths and signals on the ground of the level.
// Shared by the game (features/crowd-runtime.js) and the editor preview (tools/native-editor-crowd.mjs).
import {CrowdWorld,crowdLimit} from './crowd-world.js';
import {CrowdGrid,crowdGridLimit} from './crowd-grid.js';
import {crowdGround} from './crowd-ground.js';
import {bakeCrowdLook} from './crowd-bake.js';
import {crowdPerson,crowdCar} from './crowd-figure.js';
import {crowdPresets,compileCrowdBehavior,crowdBehaviorError} from './crowd-behavior.js';
import {splineCurve} from './spline-curve.js';
export const crowdScenes=[['street','길거리'],['plaza','광장'],['battlefield','전쟁터'],['traffic','차도'],['custom','직접 구성']];
const palette=(...rows)=>Object.fromEntries(rows.flatMap(v=>Array.isArray(v)?v.filter(r=>r?.material&&Array.isArray(r.colors)).map(r=>[r.material,r.colors]):Object.entries(v||{})));
const list=v=>Array.isArray(v)?v:[],vec=(v,n=3)=>Array.isArray(v)&&v.length===n&&v.every(Number.isFinite);
export function crowdSetupError(p){
  if(!Number.isInteger(p.count)||p.count<0||p.count>crowdLimit)return '인원은 0~'+crowdLimit+'명이에요.';if(!vec(p.size)||p.size.some(v=>v<=0||v>2000))return '영역 크기는 0보다 크고 2000 m 이하인 [x, y, z]예요.';
  for(const [i,g] of list(p.groups).entries()){const at='groups['+i+']';if(!g||typeof g!=='object')return at+'는 {name, count, …} 형식이에요.';if(!Number.isInteger(g.count)||g.count<0||g.count>crowdLimit)return at+'.count는 0~'+crowdLimit+'이에요.';if(g.area!==undefined&&!(Array.isArray(g.area)&&g.area.length===2&&g.area.every(v=>vec(v))))return at+'.area는 [[최소 x, y, z], [최대 x, y, z]]예요.';if(g.goal!==undefined&&!vec(g.goal))return at+'.goal은 [x, y, z]예요.';if(g.behavior&&typeof g.behavior==='string'&&!crowdPresets[g.behavior]&&!g.behavior.endsWith('.hbcrowd.json'))return at+'.behavior는 '+Object.keys(crowdPresets).join(', ')+' 또는 .hbcrowd.json 에셋이에요.';if(g.kind!==undefined&&!['walk','drive'].includes(g.kind))return at+'.kind는 walk나 drive예요.';}
  if(!list(p.groups).length&&p.preset==='custom')return '직접 구성에는 groups에 묶음을 하나 이상 적으세요.';if(list(p.groups).reduce((n,g)=>n+g.count,0)>crowdLimit)return '묶음 인원의 합은 '+crowdLimit+'명까지예요.';return '';
}
// What a preset stands for, in the area around the object. l runs along the longer side of the area, w across it.
function presetGroups(p,at,yaw,paths){
  const [sx,,sz]=p.size,along=sx>=sz,L=Math.max(sx,sz)/2,W=Math.min(sx,sz)/2,c=Math.cos(yaw),s=Math.sin(yaw),place=(l,w)=>{const x=along?l:w,z=along?w:l;return [at[0]+x*c+z*s,at[1],at[2]+z*c-x*s];},area=(l0,l1,w0,w1)=>{const q=[place(l0,w0),place(l1,w1),place(l0,w1),place(l1,w0)];return [[Math.min(...q.map(v=>v[0])),at[1],Math.min(...q.map(v=>v[2]))],[Math.max(...q.map(v=>v[0])),at[1],Math.max(...q.map(v=>v[2]))]];};
  const all=area(-L,L,-W,W),walkers=(name,count,behavior,more)=>({name,count,behavior,area:all,...more});
  if(p.preset==='plaza')return [walkers('strollers',Math.round(p.count*.7),'wander'),walkers('talkers',p.count-Math.round(p.count*.7),'stand',{cluster:true})];
  if(p.preset==='battlefield'){const half=Math.ceil(p.count/2);return [{name:'red',team:1,count:half,behavior:'battle',area:area(-L,-L*.35,-W,W),goal:place(L*.7,0),facing:Math.atan2(...(d=>[d[0],d[2]])(place(1,0).map((v,k)=>v-place(0,0)[k]))),colors:{Shirt:['#a8322c','#8c2622']}},{name:'blue',team:2,count:p.count-half,behavior:'battle',area:area(L*.35,L,-W,W),goal:place(-L*.7,0),facing:Math.atan2(...(d=>[d[0],d[2]])(place(-1,0).map((v,k)=>v-place(0,0)[k]))),colors:{Shirt:['#2f5fa8','#274c85']}}];}
  if(p.preset==='traffic')return [{name:'cars',kind:'drive',count:p.count,behavior:'traffic',paths:paths.length?paths:[1,-1].map(k=>({points:[place(-L*k,W/2*(along?k:-k)),place(L*k,W/2*(along?k:-k))],width:1,twoWay:false,end:'respawn'}))}];
  if(paths.length)return [walkers('people',p.count,'street',{paths})];
  // A street of its own: two pavements, crossings with lights, and lanes for cars between them.
  const cars=Math.min(p.cars||0,Math.max(0,crowdLimit-p.count)),road=cars||W>5?W*.5:0,walk=Math.max(1.2,(W-road)*.92),middle=road+(W-road)/2,out=[],group={paths:[]};
  if(!road)group.paths.push({points:[place(-L,0),place(L,0)],width:W*2*.92});else{for(const side of [-1,1])group.paths.push({points:[place(-L,middle*side),place(L,middle*side)],width:walk});}
  const crossings=road?Math.max(1,Math.floor(L*2/45)):0,green=8+(road*2+1.4)/1.3,red=18;for(let k=0;k<crossings;k++){const l=-L+(k+.5)*L*2/crossings;group.paths.push({points:[place(l,-road-.7),place(l,road+.7)],width:4,signal:{green,red,offset:0}});}
  out.push(walkers('people',p.count,'street',group));
  if(cars)out.push({name:'cars',kind:'drive',count:cars,behavior:'traffic',paths:[1,-1].map(k=>({points:[place(-L*k,road/2*(along?k:-k)),place(L*k,road/2*(along?k:-k))],width:1,twoWay:false,end:'respawn',stops:Array.from({length:crossings},(_,i)=>({at:(i+.5)*L*2/crossings-4,green:red-4,red:green+4,offset:-green-2}))}))});return out;
}
// objects: the level (paths and spots are read from it). position: world place of the object. load: async model loader or null.
export async function buildCrowd({object,properties:p,objects=[],position=[0,0,0],yaw=0,solids=null,library=null,loadModel=null,readBehavior=null,worldOf=o=>o.position||[0,0,0],worldPoint=(o,v)=>worldOf(o).map((x,k)=>x+v[k]),limit=crowdLimit}){
  const problem=crowdSetupError(p);if(problem)throw Error(problem);const notes=[];
  const pathOf=v=>{if(v&&typeof v==='object'&&!Array.isArray(v)&&Array.isArray(v.points))return v;if(Array.isArray(v))return {points:v,width:p.pathWidth};const o=objects.find(o=>o.id===v||o.name===v),s=o?.components?.find(c=>c.type==='Spline')?.properties;if(!s)throw Error('군중 경로로 쓸 Spline 오브젝트가 없어요: '+v);const closed=s.closed===true,curve=splineCurve(s.points,{closed,mode:s.mode}),n=Math.max(1,Math.ceil(curve.length/4));return {points:Array.from({length:closed?n:n+1},(_,k)=>worldPoint(o,curve.sample(Math.min(curve.length,curve.length*k/n)).position)),width:p.pathWidth,...(closed?{end:'loop'}:{})};};
  const groups=(list(p.groups).length?list(p.groups).map(g=>({behavior:'wander',...g})):presetGroups(p,position,yaw,list(p.paths).map(pathOf))).filter(g=>g.count>0||p.count===0);if(!groups.length)groups.push({name:'people',count:0,behavior:'wander'});
  const total=groups.reduce((n,g)=>n+g.count,0),share=total>limit?limit/total:1,half=p.size.map(v=>v/2),low=position.map((v,k)=>v-half[k]),high=position.map((v,k)=>v+half[k]);
  const reach=points=>{for(const q of points)for(const k of [0,2]){low[k]=Math.min(low[k],q[k]-3);high[k]=Math.max(high[k],q[k]+3);}};
  for(const g of groups){g.paths=list(g.paths).map(pathOf);for(const path of g.paths)reach(path.points);if(g.goal)reach([g.goal]);if(g.area)reach(g.area);}for(const k of [0,2]){low[k]-=1;high[k]+=1;}low[1]=position[1]-half[1]-3;high[1]=position[1]+half[1]+3;
  const wide=high[0]-low[0],deep=high[2]-low[2],cell=Math.max(.5,Math.ceil(Math.sqrt(wide*deep/crowdGridLimit)*20)/20);if(cell>.5)notes.push('넓은 영역이라 보행 격자가 '+cell+' m로 거칠어요.');
  const seeds=[];for(const g of groups){for(const path of g.paths)seeds.push(...path.points);if(g.goal)seeds.push(g.goal);}if(!seeds.length)for(let i=0;i<9;i++)for(let k=0;k<9;k++)seeds.push([low[0]+wide*(i+.5)/9,position[1],low[2]+deep*(k+.5)/9]);
  const ground=solids&&library?crowdGround(solids,{min:low,max:high,cell,seeds},library):{grid:CrowdGrid.build({min:low,max:high,cell,seeds:[[0,position[1],0]]}),posts:[],flat:true};if(!ground.grid.walkable)throw Error('군중이 걸을 바닥이 없어요. 오브젝트를 콜라이더가 있는 바닥 높이에 놓으세요.');
  // Looks: the models of the component, or people and cars made by code.
  const looks=[],indexOf=look=>{let i=looks.indexOf(look);if(i<0){i=looks.length;looks.push(look);}return i;};
  for(const g of groups){const models=list(g.models).length?g.models:g.kind==='drive'?list(p.vehicles):list(p.models),colors=palette(p.colors,g.colors);g.looks=[];
    for(const entry of models){const name=typeof entry==='string'?entry:entry?.model;if(!loadModel){notes.push('이 화면에서는 모델 대신 기본 사람을 보여요.');break;}g.looks.push(indexOf(bakeCrowdLook(await loadModel(name),{colors,...(typeof entry==='object'?{clips:entry.clips||{},height:entry.height||0}:{})})));}
    if(!g.looks.length)g.looks.push(indexOf(bakeCrowdLook(g.kind==='drive'?crowdCar():crowdPerson(),{colors})));}
  if(looks.length>255)throw Error('군중 하나에 모델은 255개까지예요.');
  const world=new CrowdWorld({grid:ground.grid,capacity:Math.max(1,Math.min(crowdLimit,p.capacity||0),Math.round(total*share)+(limit<crowdLimit?0:256)>crowdLimit?crowdLimit:Math.round(total*share)+256),seed:p.seed,looks,health:p.health});
  world.posts=ground.posts;world.externals=ground.posts.slice();
  for(const o of objects)for(const c of o.components||[])if(c.type==='CrowdSpot'&&c.properties?.enabled!==false){const s={clip:'Sit',minTime:8,maxTime:20,radius:6,capacity:1,chance:.25,...c.properties},at=worldOf(o);if(world.grid.at(at[0],at[2])>=0)world.addSpot({...s,duration:[Math.min(s.minTime,s.maxTime),s.maxTime],position:at,yaw:(o.rotation?.[1]||0)*Math.PI/180});}
  for(const [k,g] of groups.entries()){
    const source=typeof g.behavior==='object'&&g.behavior?g.behavior:crowdPresets[g.behavior]||await readBehavior?.(g.behavior),own=!list(p.groups).length&&p.behavior&&g.kind!=='drive'?await readBehavior?.(p.behavior):null,data=own||source;if(!data)throw Error('군중 행동 에셋을 찾지 못했어요: '+g.behavior);const wrong=crowdBehaviorError(data);if(wrong)throw Error('군중 행동: '+wrong);
    const paths=[];for(const path of g.paths)try{paths.push(world.addPath({width:p.pathWidth,...path,radius:g.kind==='drive'?1:p.radius}));}catch(error){if(g.paths.length===1)throw error;notes.push(error.message);}
    const id=world.addGroup({name:g.name||'group'+(k+1),kind:g.kind||'walk',radius:g.kind==='drive'?1.05:p.radius,behavior:compileCrowdBehavior(data),looks:g.looks,paths,area:g.area?.map(v=>[...v])||[low,high],goal:g.goal,team:g.team||0,facing:g.facing,cluster:g.cluster===true,pace:(g.pace||1)*p.speed,health:g.health??p.health,damage:g.damage});world.finishGroup(id);
    world.used=new Set();for(let i=Math.round(g.count*share);i>0;i--)if(world.add(id)<0){notes.push('자리가 가득 차서 "'+world.groups[id].name+'"은(는) '+i+'명(대)을 놓지 못했어요. 영역이나 경로를 넓히세요.');break;}world.used=null;}
  world.settle();return {world,looks,notes:[...new Set(notes)],flat:ground.flat};
}
