// Procedural placement graphs (.hbplacement.json): rules that fill an area with meshes, foliage, blueprints or prefabs.
// A graph is a list of nodes. Sources make points, filters drop some, transforms turn them, place nodes put assets there.
// Candidates sit on a grid that belongs to the placement object and every random number comes from the place in that grid,
// so one part of the area gives exactly the points the whole area gives: cells can be filled one by one during play.
// No files and no scene graph here; tools/placement.mjs gives the world to sample.
import {Euler,Matrix4,Quaternion,Vector3} from 'three';
import {hashText,random} from './vfx-graph.js';

export const placementSuffix='.hbplacement.json',placementLimits={nodes:200,candidates:400000,depth:8,items:64};
export const placementAssetType={label:'절차적 배치',prefix:'PG_',group:'월드'};
export const primitiveItems=['cube','sphere','cylinder','cone','capsule'];

const num=(ko,en,value,min=-1e6,max=1e6)=>({ko,en,type:'number',value,min,max}),points=(ko='점',en='Points')=>({ko,en,type:'points'}),pick=(ko,en,value,options)=>({ko,en,type:'option',value,options}),flag=(ko,en,value)=>({ko,en,type:'flag',value}),text=(ko,en,value='')=>({ko,en,type:'text',value});
const op=(ko,en,group,pins,ai)=>({ko,en,group,pins,ai}),fade=num('경계 흐림','Fade',0,0,1e5);
export const placementGroups={source:['점 만들기','Sources'],filter:['고르기','Filters'],transform:['바꾸기','Transforms'],place:['놓기','Place']};
export const placementNodes={
  surface:op('표면에 뿌리기','Surface','source',{spacing:num('간격 (m)','Spacing',4,.05,10000),jitter:num('흐트러뜨리기 (0-1)','Jitter',1,0,1),on:pick('어디에','On','ground',{ground:['땅 (지형, 없으면 바닥 오브젝트)','Ground'],terrain:['지형만','Terrain'],objects:['오브젝트 윗면','Objects'],all:['가장 위에 있는 면','Topmost']}),object:text('오브젝트 이름 (비우면 모두)','Object')},'One candidate per spacing x spacing metres on the surface below the area. on ground: terrain, or the floor object where there is no terrain.'),
  volume:op('공간에 뿌리기','Volume','source',{spacing:num('간격 (m)','Spacing',4,.05,10000),jitter:num('흐트러뜨리기 (0-1)','Jitter',1,0,1)},'Candidates through the whole box, for floating things.'),
  spline:op('스플라인을 따라','Spline','source',{object:text('오브젝트 이름 (비우면 이 오브젝트)','Object'),spacing:num('간격 (m)','Spacing',10,.05,10000),offset:num('옆으로 거리 (m)','Offset',0,-10000,10000),sides:pick('어느 쪽','Sides','both',{both:['양쪽','Both'],left:['왼쪽','Left'],right:['오른쪽','Right']}),face:pick('바라보는 쪽','Face','spline',{spline:['스플라인을 봄','Towards the spline'],along:['스플라인 방향','Along'],out:['바깥을 봄','Away']}),jitter:num('흐트러뜨리기 (0-1)','Jitter',0,0,1),ground:flag('땅에 붙이기','On ground',true)},'Points every spacing metres along a spline, offset metres to its sides, turned towards it. For streets, fences, lamps, hedges.'),
  around:op('점 둘레에','Around points','source',{points:points(),count:num('점마다 개수','Count',5,1,1000),near:num('가까운 거리 (m)','Near',.5,0,1000),far:num('먼 거리 (m)','Far',3,.01,1000),ground:flag('땅에 붙이기','On ground',true)},'count new points around every point, for bushes near trees or stones near rocks.'),
  input:op('들어온 점','Input','source',{},'The points a parent graph hands to this sub-graph.'),
  graph:op('다른 배치 그래프','Sub-graph','source',{asset:{ko:'배치 그래프',en:'Asset',type:'asset',value:'',assetKind:'placement'},points:{...points(),optional:true,chain:true},parameters:{ko:'매개변수 (JSON)',en:'Parameters',type:'json',value:{}}},'Runs another placement graph in the same area. points reach its Input node, its Output node gives points back, and what it places is added.'),
  merge:op('합치기','Merge','source',{a:points('점 A','A'),b:points('점 B','B')},'All points of both.'),
  slope:op('경사','Slope','filter',{points:points(),min:num('최소 각도','Min',0,0,180),max:num('최대 각도','Max',30,0,180),fade},'Keeps points whose ground slope in degrees is inside min..max. fade: over how many degrees the chance falls to zero outside.'),
  height:op('높이','Height','filter',{points:points(),min:num('최저 (m)','Min',-10000),max:num('최고 (m)','Max',10000),fade},'Keeps points whose world height is inside min..max.'),
  layer:op('지형 레이어','Terrain layer','filter',{points:points(),layer:text('레이어 이름이나 번호','Layer','0'),min:num('최소 비율','Min',.5,0,1),fade},'Keeps points where a painted terrain layer (name, or number from 0) covers at least min of the ground.'),
  distance:op('거리','Distance','filter',{points:points(),to:pick('무엇까지','To','spline',{spline:['스플라인','Spline'],objects:['오브젝트','Objects'],points:['다른 점','Points']}),object:text('오브젝트 이름','Object'),other:{...points('다른 점','Other points'),optional:true},min:num('최소 (m)','Min',0,0),max:num('최대 (m)','Max',1e6,0),fade},'Keeps points whose distance to a spline, to objects (by name, "Rock*" or "tag:road") or to the points of another node is inside min..max.'),
  noise:op('무늬','Noise','filter',{points:points(),size:num('무늬 크기 (m)','Size',30,.1,100000),coverage:num('남기는 비율 (0-1)','Coverage',.5,0,1),softness:num('경계 흐림 (0-1)','Softness',.1,0,1)},'Keeps patches: about coverage of the area in blobs of size metres.'),
  exclude:op('오브젝트 피하기','Exclude','filter',{points:points(),object:text('오브젝트 이름 (비우면 모두)','Object'),margin:num('여유 (m)','Margin',.5,0,1000)},'Drops points inside or closer than margin to objects of the level (not the one they stand on).'),
  chance:op('확률','Chance','filter',{points:points(),keep:num('남기는 비율 (0-1)','Keep',.5,0,1)},'Keeps this share at random.'),
  prune:op('서로 떨어뜨리기','Self-prune','filter',{points:points(),radius:num('최소 간격 (m)','Radius',3,.01,1000)},'No two points closer than radius.'),
  transform:op('크기와 회전','Transform','transform',{points:points(),scaleMin:num('최소 크기','Scale min',.8,.001,1000),scaleMax:num('최대 크기','Scale max',1.2,.001,1000),yaw:num('무작위 회전 (도)','Yaw',360,0,360),tilt:num('무작위 기울기 (도)','Tilt',0,0,180),align:num('땅에 맞춰 기울이기 (0-1)','Align',0,0,1),raise:num('들어 올리기 (m)','Raise',0,-1000,1000)},'Random scale, turn and lean; align 1 follows the ground, raise below 0 sinks into it.'),
  place:op('놓기','Place','place',{points:points(),items:{ko:'놓을 것',en:'Items',type:'items',value:[{asset:'cube',weight:1}]},collide:flag('충돌','Collide',false),castShadow:flag('그림자','Cast shadow',true)},'Puts one item on every point, chosen by weight. items: [{asset, weight, scale, yaw, raise, color, material}] where asset is a model, mesh, LOD or foliage asset, a blueprint or prefab, or '+primitiveItems.join('/')+'.'),
  output:op('내보내기','Output','place',{points:points()},'The points a parent graph gets back from this sub-graph.'),
};
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k),finite=v=>typeof v==='number'&&Number.isFinite(v),plain=v=>!!v&&typeof v==='object'&&!Array.isArray(v),rad=Math.PI/180;
export const isPointsPin=p=>p.type==='points';
const itemKeys=['asset','weight','scale','yaw','raise','color','material'];
const assetItem=/^Assets\/.+\.(gltf|glb|obj|fbx|hb(mesh|lod|foliage|blueprint|prefab)\.json)$/i;

export function createPlacement(name='새 배치'){return normalizePlacement({name,nodes:[{op:'surface',spacing:4},{op:'slope',max:30},{op:'prune',radius:2.5},{op:'transform'},{op:'place',items:[{asset:'cube'}]}]}).data;}
// Reads a hand-written or AI-written graph: fills in ids and defaults, chains nodes whose points are left out to the node
// before them, and lists everything that is wrong as {at,message}.
export function normalizePlacement(source){
  const errors=[],fail=(at,message)=>{if(errors.length<40)errors.push({at,message});},data={version:1,name:'',parameters:[],nodes:[]};
  if(!plain(source)){fail('','배치 그래프는 {name, nodes:[...]} 모양의 객체로 적어 주세요.');return {data,errors};}
  for(const key of Object.keys(source))if(!own(data,key))fail(key,'배치 그래프에 없는 항목이에요. 쓸 수 있는 항목: '+Object.keys(data).join(', '));
  if(source.version!==undefined&&source.version!==1)fail('version','이 엔진이 읽을 수 있는 배치 그래프 버전은 1이에요.');data.name=typeof source.name==='string'?source.name.slice(0,120):'';
  for(const [i,p] of (Array.isArray(source.parameters)?source.parameters:[]).entries()){if(!plain(p)||typeof p.name!=='string'||!p.name.trim()||!finite(p.value)||data.parameters.some(q=>q.name===p.name))fail('parameters/'+i,'매개변수는 {name, value:숫자}이고 이름이 서로 달라야 해요.');else data.parameters.push({name:p.name,value:p.value});}
  if(!Array.isArray(source.nodes)){fail('nodes','nodes에 노드 목록을 적어 주세요. 예: [{"op":"surface","spacing":4},{"op":"place","items":[{"asset":"cube"}]}]');return {data,errors};}
  if(source.nodes.length>placementLimits.nodes)fail('nodes','노드는 '+placementLimits.nodes+'개까지 넣을 수 있어요.');
  const open=new Set(),ids=new Set(source.nodes.map(n=>n?.id).filter(Boolean)),given=new Set();let serial=1,previous='';
  for(const [i,n] of source.nodes.slice(0,placementLimits.nodes).entries()){const at='nodes/'+i,spec=plain(n)&&own(placementNodes,n.op)&&placementNodes[n.op];
    if(!spec){fail(at+'/op','없는 노드예요: '+n?.op+'. 쓸 수 있는 노드: '+Object.keys(placementNodes).join(', '));continue;}
    let id=n.id;if(id===undefined){do id=n.op+serial++;while(ids.has(id));ids.add(id);}if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,40}$/.test(id)||given.has(id)){fail(at+'/id','노드 id는 서로 다른 영문·숫자 1~40자로 적어 주세요.');continue;}given.add(id);
    const out={id,op:n.op};for(const key of Object.keys(n))if(!own(spec.pins,key)&&!['id','op','x','y','name','enabled'].includes(key))fail(at+'/'+key,n.op+' 노드에 없는 항목이에요. 쓸 수 있는 항목: '+Object.keys(spec.pins).join(', '));
    if(n.name)out.name=String(n.name).slice(0,60);if(n.enabled===false)out.enabled=false;for(const k of ['x','y'])if(finite(n[k]))out[k]=n[k];
    for(const [key,p] of Object.entries(spec.pins)){const v=n[key],here=at+'/'+key;
      if(isPointsPin(p)){out[key]=v===undefined?(p.optional&&!p.chain?'':previous):v===null?'':v;if(v===null||v===''){out[key]=null;open.add(id+'/'+key);continue;}if(typeof out[key]!=='string')fail(here,'점을 주는 노드의 id를 적어 주세요.');}
      else if(v===undefined)out[key]=structuredClone(p.value);
      else if(plain(v)&&typeof v.param==='string'&&p.type==='number'){out[key]={param:v.param};if(!data.parameters.some(q=>q.name===v.param))fail(here,'매개변수 "'+v.param+'"이(가) 없어요. parameters에 {name, value}로 먼저 적어 주세요.');}
      else if(p.type==='number'){out[key]=v;if(!finite(v)||v<p.min||v>p.max)fail(here,`${p.min}–${p.max} 사이 숫자나 {"param":"이름"}으로 적어 주세요.`);}
      else if(p.type==='option'){out[key]=v;if(!own(p.options,v))fail(here,'다음 중에서 고르세요: '+Object.keys(p.options).join(', '));}
      else if(p.type==='flag'){out[key]=v;if(typeof v!=='boolean')fail(here,'true 또는 false로 적어 주세요.');}
      else if(p.type==='text'){out[key]=String(v).slice(0,200);}
      else if(p.type==='asset'){out[key]=v;if(typeof v!=='string'||v&&!v.endsWith(placementSuffix))fail(here,'배치 그래프 에셋('+placementSuffix+') 경로를 적어 주세요.');}
      else if(p.type==='json'){out[key]=v;if(!plain(v)||!Object.values(v).every(finite))fail(here,'{"매개변수": 숫자}로 적어 주세요.');}
      else if(p.type==='items'){const list=(Array.isArray(v)?v:[v]).map(item=>typeof item==='string'?{asset:item}:item);out[key]=[];if(!list.length||list.length>placementLimits.items)fail(here,'놓을 것을 1~'+placementLimits.items+'개 적어 주세요.');
        for(const [k,item] of list.entries()){const where=here+'/'+k;if(!plain(item)){fail(where,'{"asset": 경로 또는 cube, "weight": 1}로 적어 주세요.');continue;}for(const key of Object.keys(item))if(!itemKeys.includes(key))fail(where+'/'+key,'없는 항목이에요. 쓸 수 있는 항목: '+itemKeys.join(', '));
          if(typeof item.asset!=='string'||!primitiveItems.includes(item.asset)&&!assetItem.test(item.asset))fail(where+'/asset','Assets 안의 모델·메시·LOD·폴리지·블루프린트·프리팹 경로나 '+primitiveItems.join(', ')+' 중 하나를 적어 주세요.');
          for(const [key,min,max] of [['weight',0,1e6],['scale',.001,1000],['yaw',-360,360],['raise',-1000,1000]])if(item[key]!==undefined&&(!finite(item[key])||item[key]<min||item[key]>max))fail(where+'/'+key,`${min}–${max} 사이 숫자로 적어 주세요.`);
          if(item.color&&!/^#[0-9a-f]{6}$/i.test(item.color))fail(where+'/color','색은 "#5a7a3c"처럼 적어 주세요.');if(item.material&&!/^Assets\/.+\.hbmaterial(instance)?\.json$/.test(item.material))fail(where+'/material','머테리얼 에셋 경로를 적어 주세요.');
          out[key].push({asset:item.asset,weight:item.weight??1,...Object.fromEntries(['scale','yaw','raise','color','material'].filter(k=>item[k]!==undefined&&item[k]!=='').map(k=>[k,item[k]]))});}}}
    data.nodes.push(out);if(n.op!=='place'&&n.op!=='output')previous=id;}
  const known=new Map(data.nodes.map(n=>[n.id,n])),state=new Map();
  for(const n of data.nodes)for(const [key,p] of Object.entries(placementNodes[n.op].pins))if(isPointsPin(p)){const from=n[key];if(!from){if(!p.optional&&!open.has(n.id+'/'+key))fail(n.id+'/'+key,'점을 주는 노드를 이어 주세요.');}else if(!known.has(from))fail(n.id+'/'+key,'없는 노드예요: '+from);else if(['place','output'].includes(known.get(from).op))fail(n.id+'/'+key,from+' 노드는 점을 내보내지 않아요.');}
  const visit=id=>{if(state.get(id)===2)return;if(state.get(id)===1){fail(id,'노드 연결이 돌고 돌아요. 연결을 끊어 주세요.');return;}state.set(id,1);const n=known.get(id);for(const [key,p] of Object.entries(placementNodes[n.op].pins))if(isPointsPin(p)&&known.has(n[key]))visit(n[key]);state.set(id,2);};for(const id of known.keys())visit(id);
  return {data,errors};
}
export const placementErrorText=errors=>errors.map(e=>(e.at?e.at+': ':'')+e.message).join('\n');
export function placementError(data){const {errors}=normalizePlacement(data);return errors.length?placementErrorText(errors.slice(0,5)):'';}
export const placementCatalog=()=>({nodes:Object.fromEntries(Object.entries(placementNodes).map(([k,n])=>[k,{group:n.group,does:n.ai,pins:Object.fromEntries(Object.entries(n.pins).map(([key,p])=>[key,isPointsPin(p)?'node id'+(p.optional&&!p.chain?' (optional)':', default: the node before'):p.type==='number'?{default:p.value,min:p.min,max:p.max}:p.type==='option'?{default:p.value,options:Object.keys(p.options)}:{default:p.value}]))}])),notes:['Nodes run as a pipeline: leave points out to use the node before.','A number can be {"param":"Name"} of parameters:[{name,value}]; each placement object can override them.','Same graph, seed and level give the same result.'],limits:placementLimits});

// ---- running a graph ----
const PRUNE_ROUNDS=3,hash=(...v)=>{let h=2166136261;for(const x of v)h=Math.imul(h^(x|0),16777619)^((x|0)>>>13);return h>>>0;};
const chanceOf=(v,min,max,soft)=>{const out=v<min?min-v:v>max?v-max:0;return out===0?1:soft>0?Math.max(0,1-out/soft):0;};
// Two octaves of value noise, turned into an even 0..1 spread so that "coverage" is a share of the area.
const lattice=(x,z,seed)=>random(hash(x,z,seed),1),smooth=t=>t*t*(3-2*t);
function pattern(x,z,seed){const at=(x,z,s)=>{const i=Math.floor(x),j=Math.floor(z),u=smooth(x-i),v=smooth(z-j);return (lattice(i,j,s)*(1-u)+lattice(i+1,j,s)*u)*(1-v)+(lattice(i,j+1,s)*(1-u)+lattice(i+1,j+1,s)*u)*v;};
  const t=((at(x,z,seed)*2+at(x*2.1+7,z*2.1+3,seed+1))/3-.5)/.155,a=1/(1+.2316419*Math.abs(t)),tail=.3989423*Math.exp(-t*t/2)*a*(.3193815+a*(-.3565638+a*(1.781478+a*(-1.821256+a*1.330274))));return t>0?1-tail:tail;}
class Near{constructor(list,size){this.size=size;this.map=new Map();for(const p of list){const k=Math.floor(p.p[0]/size)+'_'+Math.floor(p.p[2]/size);let row=this.map.get(k);if(!row)this.map.set(k,row=[]);row.push(p);}}
  *around(p){const i=Math.floor(p[0]/this.size),j=Math.floor(p[2]/this.size);for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++)yield* this.map.get((i+a)+'_'+(j+b))||[];}}
const apart=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
export const valueOf=(v,params)=>v&&typeof v==='object'&&v.param!==undefined?params[v.param]??0:v;

// How far a point can depend on others: a cell is worked out with this much around it.
function reach(data,params,graphs){const byId=new Map(data.nodes.map(n=>[n.id,n])),known=new Map();
  const of=id=>{if(!id)return 0;if(known.has(id))return known.get(id);const n=byId.get(id),spec=placementNodes[n.op].pins;let far=0;for(const [k,p] of Object.entries(spec))if(isPointsPin(p))far=Math.max(far,of(n[k]));
    const own=n.op==='prune'?valueOf(n.radius,params)*2*PRUNE_ROUNDS:n.op==='around'?valueOf(n.far,params):n.op==='distance'&&n.to==='points'?Math.min(500,Math.max(valueOf(n.min,params),valueOf(n.max,params)<1e5?valueOf(n.max,params):0)+valueOf(n.fade,params)):n.op==='graph'&&graphs.get(n.asset)?reach(graphs.get(n.asset),paramsOf(graphs.get(n.asset),n.parameters),graphs):0;known.set(id,far+own);return far+own;};
  return Math.max(...data.nodes.map(n=>of(n.id)),0);}
export const paramsOf=(data,given)=>Object.fromEntries(data.parameters.map(p=>[p.name,finite(given?.[p.name])?given[p.name]:p.value]));

// One part of the area. rect: [minX,minZ,maxX,maxZ] in the world, or null for all of it. area: {matrix, size, seed, spline}.
// A generator, so that a running game can spread the work over frames. Returns {placed:[{name,node,item,index,points}],stats}.
export function* runPlacement(data,{area,rect=null,parameters={},graphs=new Map(),world}){
  const at=new Vector3(),turn=new Quaternion(),frame=new Matrix4(),v=new Vector3();new Matrix4().copy(area.matrix).decompose(at,turn,v);frame.compose(at,turn,new Vector3(1,1,1));const inverse=frame.clone().invert(),half=area.size.map(s=>s/2);
  const margin=reach(data,paramsOf(data,parameters),graphs),wide=rect&&[rect[0]-margin,rect[1]-margin,rect[2]+margin,rect[3]+margin],result={placed:[],stats:{candidates:0,points:{}}};let work=0;
  const inside=p=>{v.set(p[0],p[1],p[2]).applyMatrix4(inverse);return Math.abs(v.x)<=half[0]+1e-6&&Math.abs(v.z)<=half[2]+1e-6;},wanted=p=>!wide||p[0]>=wide[0]&&p[0]<wide[2]&&p[2]>=wide[1]&&p[2]<wide[3],mine=p=>!rect||p[0]>=rect[0]&&p[0]<rect[2]&&p[2]>=rect[1]&&p[2]<rect[3];
  const top=at.y+half[1],bottom=at.y-half[1],count=n=>{result.stats.candidates+=n;if(result.stats.candidates>placementLimits.candidates*(rect?1:25))throw Error('한 번에 살펴볼 점이 너무 많아요. 간격(spacing)을 늘리거나 영역(size)을 줄여 주세요.');};
  const drop=(x,z,on,object,hi=top,lo=bottom)=>world.ray(x,z,hi,lo,on,object),fresh=(p,n,seed,extra)=>({p,n:n||[0,1,0],w:null,yaw:0,tilt:null,align:0,scale:1,seed,...extra});
  // The part of the local grid that can matter for this rect.
  const range=(spacing)=>{let lo=[-half[0],-half[2]],hi=[half[0],half[2]];if(wide){const c=[[0,1],[2,1],[0,3],[2,3]].map(([a,b])=>v.set(wide[a],at.y,wide[b]).applyMatrix4(inverse).toArray());lo=[Math.max(lo[0],Math.min(...c.map(p=>p[0]))),Math.max(lo[1],Math.min(...c.map(p=>p[2])))];hi=[Math.min(hi[0],Math.max(...c.map(p=>p[0]))),Math.min(hi[1],Math.max(...c.map(p=>p[2])))];}
    const r=[Math.floor(lo[0]/spacing)-1,Math.floor(lo[1]/spacing)-1,Math.ceil(hi[0]/spacing)+1,Math.ceil(hi[1]/spacing)+1];if(r[2]<r[0]||r[3]<r[1])return null;return r;};
  function* run(graph,params,seed,input,depth,prefix){
    if(depth>placementLimits.depth)throw Error('배치 그래프 안의 그래프가 너무 깊거나 서로를 불러요: '+prefix);
    const byId=new Map(graph.nodes.map(n=>[n.id,n])),made=new Map(),num=(n,k)=>valueOf(n[k],params);
    function* pointsOf(id){if(!id)return [];if(made.has(id))return made.get(id);const n=byId.get(id),list=yield* make(n);made.set(id,list);result.stats.points[prefix+id]=list.reduce((k,p)=>k+(mine(p.p)?1:0),0);return list;}
    function* keep(list,test){const out=[];for(const p of list){if(!(++work%256))yield;if(test(p))out.push(p);}return out;}
    function* make(n){
      const salt=hashText(prefix+n.id)%0xf00000,nodeSeed=hash(seed,salt),roll=(p,k=0)=>random(p.seed,(salt+k)%0xffffff);
      if(n.enabled===false){const first=Object.entries(placementNodes[n.op].pins).find(([,p])=>isPointsPin(p));return first&&n[first[0]]?yield* pointsOf(n[first[0]]):[];}
      if(n.op==='input')return input;
      if(n.op==='merge')return [...yield* pointsOf(n.a),...yield* pointsOf(n.b)];
      if(n.op==='surface'||n.op==='volume'){const s=num(n,'spacing'),j=num(n,'jitter'),r=range(s),out=[];if(!r)return out;const layers=n.op==='volume'?Math.max(1,Math.floor(area.size[1]/s)):1;count((r[2]-r[0]+1)*(r[3]-r[1]+1)*layers);
        for(let a=r[0];a<=r[2];a++)for(let b=r[1];b<=r[3];b++)for(let c=0;c<layers;c++){if(!(++work%256))yield;const id=hash(nodeSeed,a,b,c);v.set((a+.5+(random(id,1)-.5)*j)*s,0,(b+.5+(random(id,2)-.5)*j)*s);if(Math.abs(v.x)>half[0]||Math.abs(v.z)>half[2])continue;
          if(n.op==='volume'){v.y=-half[1]+(c+.5+(random(id,3)-.5)*j)*s;v.applyMatrix4(frame);const p=v.toArray();if(wanted(p))out.push(fresh(p,null,id));continue;}
          v.applyMatrix4(frame);if(!wanted([v.x,0,v.z]))continue;const x=v.x,z=v.z,hit=drop(x,z,n.on,n.object);if(hit)out.push(fresh([x,hit.y,z],hit.n,id,{w:hit.w,on:hit.on}));}
        return out;}
      if(n.op==='spline'){const out=[],s=num(n,'spacing'),off=num(n,'offset'),j=num(n,'jitter');for(const [index,curve] of world.curves(n.object).entries()){const steps=Math.max(1,Math.floor(curve.length/s));count(steps*2);
          for(let i=0;i<steps+(curve.closed?0:1);i++)for(const side of off===0?[0]:n.sides==='both'?[1,-1]:n.sides==='left'?[1]:[-1]){if(!(++work%64))yield;const id=hash(nodeSeed,index,i,side),q=curve.sample(Math.min(curve.length,i*s+(random(id,1)-.5)*j*s)),flat=Math.hypot(q.direction[0],q.direction[2])||1,nx=q.direction[2]/flat*side,nz=-q.direction[0]/flat*side,far=off*(1+(random(id,2)-.5)*j*.5),x=q.position[0]+nx*far,z=q.position[2]+nz*far;
            if(!wanted([x,0,z])||!inside([x,at.y,z]))continue;const hit=n.ground?drop(x,z,'ground',''):null;if(n.ground&&!hit)continue;const f=n.face==='along'||!side?[q.direction[0],q.direction[2]]:n.face==='out'?[nx,nz]:[-nx,-nz];out.push(fresh([x,hit?hit.y:q.position[1],z],hit?.n,id,{w:hit?.w,on:hit?.on,yaw:Math.atan2(f[0],f[1])/rad}));}}
        return out;}
      if(n.op==='around'){const list=yield* pointsOf(n.points),out=[],total=Math.round(num(n,'count')),near=num(n,'near'),far=Math.max(near,num(n,'far'));count(list.length*total);
        for(const p of list)for(let i=0;i<total;i++){if(!(++work%256))yield;const id=hash(p.seed,nodeSeed,i),a=random(id,1)*2*Math.PI,d=Math.sqrt(near*near+random(id,2)*(far*far-near*near)),x=p.p[0]+Math.cos(a)*d,z=p.p[2]+Math.sin(a)*d;if(!inside([x,at.y,z])||!wanted([x,0,z]))continue;const hit=n.ground?drop(x,z,'ground',''):null;if(n.ground&&!hit)continue;out.push(fresh([x,hit?hit.y:p.p[1],z],hit?.n,id,{w:hit?.w,on:hit?.on}));}
        return out;}
      if(n.op==='graph'){const child=graphs.get(n.asset);if(!child)throw Error('배치 그래프를 찾지 못했어요: '+(n.asset||n.id));const list=yield* pointsOf(n.points);const got=yield* run(child,paramsOf(child,n.parameters),nodeSeed,list,depth+1,prefix+n.id+'.');return got;}
      const list=yield* pointsOf(n.points);
      switch(n.op){
        case 'slope':{const a=num(n,'min'),b=num(n,'max'),f=num(n,'fade');return yield* keep(list,p=>{const c=chanceOf(Math.acos(Math.min(1,Math.max(-1,p.n[1])))/rad,a,b,f);return c>=1||c>0&&roll(p)<c;});}
        case 'height':{const a=num(n,'min'),b=num(n,'max'),f=num(n,'fade');return yield* keep(list,p=>{const c=chanceOf(p.p[1],a,b,f);return c>=1||c>0&&roll(p)<c;});}
        case 'layer':{const min=num(n,'min'),f=num(n,'fade');return yield* keep(list,p=>{if(!p.w)return false;const i=p.w.names.indexOf(n.layer),c=chanceOf(p.w.at[i>=0?i:/^\d+$/.test(n.layer)?+n.layer:-1]??0,min,1,f);return c>=1||c>0&&roll(p)<c;});}
        case 'noise':{const s=num(n,'size'),c=num(n,'coverage'),soft=num(n,'softness');return yield* keep(list,p=>{const u=pattern(p.p[0]/s,p.p[2]/s,nodeSeed),k=soft>0?(c-u)/soft+.5:u<c?1:0;return c>=1||k>=1||k>0&&roll(p)<k;});}
        case 'chance':{const k=num(n,'keep');return yield* keep(list,p=>roll(p)<k);}
        case 'exclude':{const m=num(n,'margin'),solids=world.solids(n.object);return yield* keep(list,p=>!solids.within(p.p,m,p.on));}
        case 'distance':{const a=num(n,'min'),b=num(n,'max'),f=num(n,'fade'),limit=Math.min(500,Math.max(a,b<1e5?b:0)+f);let far;
          if(n.to==='spline'){const curves=world.curves(n.object);far=p=>Math.min(...curves.map(c=>{const q=c.nearest([p[0],p[1],p[2]]);return Math.hypot(q.position[0]-p[0],q.position[2]-p[2]);}),Infinity);}
          else if(n.to==='objects'){const solids=world.solids(n.object);far=p=>solids.distance(p,limit);}
          else{const grid=new Near(yield* pointsOf(n.other),Math.max(limit,.1));far=p=>{let d=Infinity;for(const o of grid.around(p))d=Math.min(d,apart(o.p,p));return d;};}
          return yield* keep(list,p=>{const c=chanceOf(Math.min(far(p.p),1e6),a,b,f);return c>=1||c>0&&roll(p)<c;});}
        case 'prune':{// Rounds of "the highest number nearby stays and clears its surroundings": depends only on what is near, not on order.
          const r=num(n,'radius'),grid=new Near(list,r),rank=new Map(list.map(p=>[p,roll(p,1)]));let open=new Set(list);const kept=new Set(),before=(a,b)=>rank.get(a)-rank.get(b)||a.p[0]-b.p[0]||a.p[2]-b.p[2];
          for(let round=0;round<PRUNE_ROUNDS;round++){const stay=[];for(const p of open){if(!(++work%256))yield;let best=true;for(const o of grid.around(p.p))if(o!==p&&open.has(o)&&apart(o.p,p.p)<r&&before(o,p)>0){best=false;break;}if(best)stay.push(p);}for(const p of stay){kept.add(p);open.delete(p);}for(const p of stay)for(const o of grid.around(p.p))if(open.has(o)&&apart(o.p,p.p)<r)open.delete(o);}
          return list.filter(p=>kept.has(p));}
        case 'transform':{const a=num(n,'scaleMin'),b=Math.max(a,num(n,'scaleMax')),yaw=num(n,'yaw'),tilt=num(n,'tilt'),align=num(n,'align'),raise=num(n,'raise'),out=[];for(const p of list){if(!(++work%256))yield;out.push({...p,p:[p.p[0],p.p[1]+raise,p.p[2]],scale:p.scale*(a+(b-a)*roll(p,1)),yaw:p.yaw+(roll(p,2)-.5)*yaw,tilt:tilt?[tilt*roll(p,3),roll(p,4)*2*Math.PI]:p.tilt,align:align||p.align});}return out;}
      }
      throw Error('실행할 수 없는 노드예요: '+n.op);
    }
    for(const n of graph.nodes){if(n.op==='graph')yield* pointsOf(n.id);if(n.op!=='place'||n.enabled===false)continue;const list=(yield* pointsOf(n.points)).filter(p=>mine(p.p)),salt=hashText(prefix+n.id)%0xf00000,total=n.items.reduce((s,i)=>s+i.weight,0),groups=n.items.map(()=>[]);if(!total)continue;
      for(const p of list){let pick=random(p.seed,salt)*total,i=0;while(i<n.items.length-1&&(pick-=n.items[i].weight)>=0)i++;groups[i].push(p);}
      groups.forEach((points,index)=>{if(points.length)result.placed.push({node:prefix+n.id,name:n.name||n.id,item:n.items[index],index,collide:n.collide,castShadow:n.castShadow,points});});}
    const out=graph.nodes.find(n=>n.op==='output'&&n.enabled!==false);return out?yield* pointsOf(out.points):[];
  }
  yield* run(data,paramsOf(data,parameters),area.seed>>>0,[],0,'');return result;
}
// Position, rotation (degrees) and scale of a point for one item.
const up=new Vector3(0,1,0),euler=new Euler(),qa=new Quaternion(),qb=new Quaternion(),va=new Vector3();
export function pointTransform(p,item){
  qa.identity();if(p.align>0)qa.setFromUnitVectors(up,va.set(p.n[0]*p.align,1-p.align+p.n[1]*p.align,p.n[2]*p.align).normalize());if(p.tilt)qa.multiply(qb.setFromAxisAngle(va.set(Math.cos(p.tilt[1]),0,Math.sin(p.tilt[1])),p.tilt[0]*rad));
  qa.multiply(qb.setFromAxisAngle(up,(p.yaw+(item.yaw||0))*rad));euler.setFromQuaternion(qa);const s=p.scale*(item.scale??1),r=v=>Math.round(v*1000)/1000;return {position:[r(p.p[0]),r(p.p[1]+(item.raise||0)*s),r(p.p[2])],rotation:[euler.x,euler.y,euler.z].map(a=>r(a/rad)),scale:r(s)||.001};
}
