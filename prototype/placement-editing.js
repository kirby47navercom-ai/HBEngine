// A placement graph in the node graph panel. The same commands serve the native editor and AI clients.
import {placementNodes,placementGroups,normalizePlacement,placementErrorText,isPointsPin,primitiveItems} from './placement-graph.js';
import {placementTemplates} from './placement-templates.js';
const title=(n,s)=>(n.enabled===false?'(꺼짐) ':'')+s.ko+' · '+s.en+(n.name?' · '+n.name:''),value=v=>v&&typeof v==='object'&&v.param!==undefined?'='+v.param:v,read=v=>typeof v==='string'&&v.trim().startsWith('=')?{param:v.trim().slice(1).trim()}:typeof v==='string'&&v.trim()&&Number.isFinite(+v)?+v:v;
const itemName=i=>i.asset.split('/').pop().replace(/\.(hb\w+\.json|gltf|glb|obj|fbx)$/i,'');

export function placementGraphModel(data,colorOf=()=>undefined){
  const color=colorOf('vec3'),pin=(id,label)=>({id,label,color,type:'points'}),nodes=[{id:'settings',title:'배치 설정 · Placement',x:-300,y:0,inputs:[],outputs:[],tip:'매개변수와 견본'}],edges=[],depth=new Map(),byId=new Map(data.nodes.map(n=>[n.id,n]));
  const deep=n=>{if(!depth.has(n.id)){depth.set(n.id,0);depth.set(n.id,Math.max(0,...Object.entries(placementNodes[n.op].pins).filter(([k,p])=>isPointsPin(p)&&byId.has(n[k])).map(([k])=>deep(byId.get(n[k]))+1)));}return depth.get(n.id);};
  // Every chain that begins at a source gets its own row.
  let row=-1;const rows=new Map(),filled=new Set();for(const n of data.nodes){const pins=Object.entries(placementNodes[n.op].pins).filter(([,p])=>isPointsPin(p)),from=pins.map(([k])=>n[k]).find(Boolean);let y=from&&rows.has(from)?rows.get(from):++row;const x=deep(n);while(filled.has(x+'_'+y))y++;row=Math.max(row,y);filled.add(x+'_'+y);rows.set(n.id,y);
    nodes.push({id:n.id,title:title(n,placementNodes[n.op]),x:n.x??x*250,y:n.y??y*170,inputs:pins.map(([k,p])=>pin(k,p.ko)),outputs:['place','output'].includes(n.op)?[]:[pin('out','점')],tip:placementNodes[n.op].ai});for(const [k] of pins)if(n[k])edges.push({from:{node:n[k],pin:'out'},to:{node:n.id,pin:k}});}
  return {kind:'placement',view:'',views:[],nodes,edges,comments:[],palette:Object.entries(placementNodes).map(([k,n])=>({id:k,title:placementGroups[n.group][0]+' | '+n.ko+' · '+n.en}))};
}
export function placementGraphInputs(data,id){
  const row=(id,label,value,extra={})=>({id,label,value,linked:false,property:true,...extra}),button=(id,label,text,extra={})=>row(id,label,'',{button:text,...extra});
  if(id==='settings')return [row('template','견본으로 바꾸기','',{options:[['','고르기'],...Object.entries(placementTemplates).map(([k,t])=>[k,t.ko+' · '+t.en])]}),...data.parameters.flatMap((p,i)=>[row('param:'+i+':name','매개변수',p.name),row('param:'+i+':value',p.name,p.value),button('param:'+i+':remove',p.name,'삭제')]),button('param:add','매개변수','추가')];
  const n=data.nodes.find(n=>n.id===id);if(!n)throw Error('노드가 없어요.');const rows=[row('enabled','사용',n.enabled!==false)];if(n.op==='place')rows.push(row('name','이름',n.name||''));
  for(const [key,p] of Object.entries(placementNodes[n.op].pins)){const v=n[key];if(isPointsPin(p))continue;
    if(p.type==='option')rows.push(row(key,p.ko,v,{options:Object.entries(p.options).map(([k,t])=>[k,t.join(' · ')])}));
    else if(p.type==='asset')rows.push(button(key,v?v.split('/').pop():p.ko,'고르기',{assetKind:p.assetKind,value:v}));
    else if(p.type==='json')rows.push(row(key,p.ko,JSON.stringify(v)));
    else if(p.type==='items'){v.forEach((item,i)=>{const at='item:'+i+':';rows.push(row(at+'shape',(i+1)+'. '+itemName(item),primitiveItems.includes(item.asset)?item.asset:'',{options:[['','에셋'],...primitiveItems.map(k=>[k,k])]}),button(at+'asset',itemName(item),'에셋 고르기',{assetKind:'model',value:primitiveItems.includes(item.asset)?'':item.asset}),row(at+'path','에셋 경로',primitiveItems.includes(item.asset)?'':item.asset),row(at+'weight','비중',item.weight),row(at+'scale','크기',item.scale??1),row(at+'color','색',item.color||''),button(at+'remove',itemName(item),'삭제',{linked:v.length<2}));});rows.push(button('item:add','놓을 것','추가'));}
    else rows.push(row(key,p.ko,value(v)));}
  return rows;
}
// Applies one graph command and returns the checked graph; throws what to do when it does not fit.
export function editPlacementGraph(data,command){
  const {action,id,ids,x,y,key,from,to,pin,output,value}=command,find=id=>data.nodes.find(n=>n.id===id),need=id=>{const n=find(id);if(!n)throw Error('노드가 없어요.');return n;},clamp=v=>Math.max(-10000,Math.min(10000,v));
  const move=(id,x,y)=>{if(![x,y].every(Number.isFinite))throw Error('노드 위치를 확인하세요.');const n=find(id);if(n)Object.assign(n,{x:clamp(x),y:clamp(y)});},pinsOf=n=>Object.entries(placementNodes[n.op].pins).filter(([,p])=>isPointsPin(p)).map(([k])=>k),unlink=gone=>{for(const n of data.nodes)for(const k of pinsOf(n))if(gone.has(n[k]))n[k]=null;};
  const remove=list=>{const gone=new Set(list);if(![...gone].some(find))throw Error('지울 노드를 선택하세요. 배치 설정 노드는 지울 수 없어요.');
    // What came in goes on to what followed, so a filter can be taken out of a chain.
    for(const id of gone){const n=find(id);if(!n)continue;const before=pinsOf(n).map(k=>n[k]).find(Boolean)||null;for(const o of data.nodes)for(const k of pinsOf(o))if(o[k]===id)o[k]=before;}data.nodes=data.nodes.filter(n=>!gone.has(n.id));unlink(gone);};
  const setting=(id,pin,value)=>{
    if(id==='settings'){const [,i,what]=pin.split(':');if(pin==='template'){if(value)Object.assign(data,normalizePlacement(placementTemplates[value].graph).data,{name:data.name});return;}if(pin==='param:add'){let n=1;while(data.parameters.some(p=>p.name==='Value'+n))n++;data.parameters.push({name:'Value'+n,value:1});return;}const p=data.parameters[i];if(!p)throw Error('매개변수가 없어요.');
      const uses=data.nodes.flatMap(n=>Object.entries(n).filter(([,v])=>v?.param===p.name));if(what==='value')p.value=+value;else if(what==='name'){for(const [,v] of uses)v.param=String(value).trim();p.name=String(value).trim();}else if(what==='remove'){if(uses.length)throw Error('매개변수 "'+p.name+'"을(를) 쓰는 값이 있어요. 먼저 그 값을 바꿔 주세요.');data.parameters.splice(i,1);}return;}
    const n=need(id);if(pin==='enabled'){n.enabled=value===true;return;}if(pin==='name'){n.name=String(value).trim();return;}if(pin==='item:add'){n.items.push({asset:'cube',weight:1});return;}
    if(pin.startsWith('item:')){const [,i,what]=pin.split(':'),item=n.items[i];if(!item)throw Error('놓을 것이 없어요.');if(what==='remove')n.items.splice(i,1);else if(what==='shape'){if(value)item.asset=value;}else if(what==='asset'||what==='path'){if(value)item.asset=value;}else if(what==='color')item.color=value||undefined;else item[what]=+value;return;}
    const p=placementNodes[n.op].pins[pin];if(!p||isPointsPin(p))throw Error('편집할 항목이 없어요: '+pin);if(p.type==='json')try{n[pin]=typeof value==='string'?JSON.parse(value||'{}'):value;}catch{throw Error('{"매개변수": 숫자}로 적어 주세요.');}else n[pin]=p.type==='number'?read(value):value;};
  if(action==='add'){if(!Object.hasOwn(placementNodes,key))throw Error('노드 종류를 확인하세요.');let i=1;while(find(key+i))i++;const n={id:key+i,op:key};data.nodes.push(n);for(const k of pinsOf(n))n[k]=null;move(n.id,x,y);}
  else if(action==='move')move(id,x,y);else if(action==='moveMany')for(const row of value||[])move(row.id,row.x,row.y);
  else if(action==='delete')remove([id]);else if(action==='deleteMany')remove(ids||[]);
  else if(action==='connect'){const n=need(to?.node);if(from?.pin!=='out'||!pinsOf(n).includes(to?.pin)||!find(from?.node))throw Error('점 출력을 점 입력에 이어 주세요.');n[to.pin]=from.node;}
  else if(action==='disconnect'||action==='disconnectEdge'){if(action==='disconnect'&&output)unlink(new Set([id]));else{const n=need(action==='disconnect'?id:to?.node),k=action==='disconnect'?pin:to?.pin;if(!pinsOf(n).includes(k))throw Error('끊을 연결을 선택하세요.');n[k]=null;}}
  else if(action==='input'||action==='property')setting(id,pin,value);
  else throw Error('배치 그래프에서 쓸 수 없는 명령이에요: '+action);
  // A node that waits for its connection is fine while editing: it does nothing yet.
  const {data:next,errors}=normalizePlacement(data);if(errors.length)throw Error(placementErrorText(errors.slice(0,3)));return next;
}
// The graph as a person or an AI would write it: only what differs from the defaults.
export function describePlacement(data){let previous='';return {name:data.name,...(data.parameters.length?{parameters:data.parameters}:{}),nodes:data.nodes.map(n=>{const out={id:n.id,op:n.op,...(n.name?{name:n.name}:{}),...(n.enabled===false?{enabled:false}:{})};for(const [k,p] of Object.entries(placementNodes[n.op].pins))if(isPointsPin(p)?n[k]!==(p.optional&&!p.chain?'':previous):JSON.stringify(n[k])!==JSON.stringify(p.value))out[k]=n[k]||null;else continue;for(const [k,p] of Object.entries(placementNodes[n.op].pins))if(k in out&&!isPointsPin(p))out[k]=n[k];if(!['place','output'].includes(n.op))previous=n.id;return out;})};}
