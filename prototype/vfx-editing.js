// A visual effect in the node graph panel: one graph per emitter. Four stage nodes start chains of modules that run in
// order; expression nodes plug into module values. The same commands serve the native editor and AI clients.
import {moduleCatalog,nodeCatalog,stages,normalizeEffect,effectErrorText,maxEmitters} from './vfx-graph.js';
import {effectTemplates} from './vfx-templates.js';

const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k),valueTypes=['number','vector','color','any'],attribute=op=>!!nodeCatalog[op]&&!Object.keys(nodeCatalog[op].args).length;
const typeName={number:'float',vector:'vec3',color:'color',any:'any'},outType=n=>({0:'any',1:'float',3:'vec3',4:'color'})[n],title=m=>m.ko+' · '+m.en;
export const emitterOf=(data,view)=>data.emitters.find(e=>e.id===view||e.name===view)||data.emitters[0];
const find=(e,id)=>{for(const stage of Object.keys(stages)){const index=e[stage].findIndex(m=>m.id===id);if(index>=0)return {stage,index,item:e[stage][index],pins:moduleCatalog[stage][e[stage][index].type].pins};}const item=e.nodes.find(n=>n.id===id);return item?{item,pins:nodeCatalog[item.op].args,node:true}:null;};
const valuesOf=found=>found.node?found.item.inputs:found.item;

// Values as people type them: 1.5, 1 ~ 2, [0,1,0], #ff8800, =Parameter, or the full JSON form.
export function formatValue(v){
  const one=x=>Array.isArray(x)?'['+x.map(n=>Math.round(n*1e4)/1e4).join(', ')+']':typeof x==='number'?String(Math.round(x*1e4)/1e4):String(x);
  if(v&&typeof v==='object'&&!Array.isArray(v)){if(v.random)return v.random.map(one).join(' ~ ');if(v.param!==undefined)return '='+v.param;if(v.curve)return '곡선 '+v.curve.map(k=>k.map(one).join(':')).join('  ');if(v.gradient)return '색띠 '+v.gradient.map(k=>k.map(one).join(':')).join('  ');return JSON.stringify(v);}return one(v);}
export function parseValue(text){
  text=String(text).trim();const single=part=>{part=part.trim();if(/^#[0-9a-f]{6,8}$/i.test(part))return part;try{return JSON.parse(part);}catch{throw Error(`"${part}"을(를) 읽지 못했어요. 1.5, 1 ~ 2, [0, 1, 0], #ff8800, =매개변수처럼 적어 주세요.`);}};
  if(text.startsWith('='))return {param:text.slice(1).trim()};const list=/^(곡선|색띠|curve|gradient)\s+(.*)$/is.exec(text);
  if(list){const keys=list[2].match(/[-\d.eE]+\s*:\s*(\[[^\]]*\]|#[0-9a-fA-F]+|[-\d.eE]+)/g)||[];return {[/곡선|curve/i.test(list[1])?'curve':'gradient']:keys.map(k=>{const i=k.indexOf(':');return [Number(k.slice(0,i)),single(k.slice(i+1))];})};}
  const range=text.split('~');if(range.length===2)return {random:range.map(single)};return single(text);}

const rowHeight=24,headHeight=58;
export function vfxGraphModel(data,view,colorOf=()=>undefined){
  const e=emitterOf(data,view),nodes=[],edges=[],pin=(id,label,type)=>({id,label,color:colorOf(type),type}),size=n=>headHeight+Math.max(1,n)*rowHeight,used=new Set(),order=new Map();
  const wires=(id,found)=>{for(const [key,p] of Object.entries(found.pins))if(valueTypes.includes(p.type)){const v=valuesOf(found)[key];if(v&&typeof v==='object'&&v.node!==undefined){const from=e.nodes.some(n=>n.id===v.node)?v.node:'attr:'+v.node;edges.push({from:{node:from,pin:'out'},to:{node:id,pin:key}});if(from.startsWith('attr:'))used.add(v.node);if(!order.has(from))order.set(from,id);}}};
  const pinsOf=found=>Object.entries(found.pins).filter(([,p])=>valueTypes.includes(p.type)).map(([key,p])=>pin(key,p.ko,typeName[p.type]));
  nodes.push({id:'effect',title:'이펙트 설정 · Effect',x:-320,y:0,inputs:[],outputs:[],tip:'이펙트 전체의 길이, 반복, 매개변수'},{id:'emitter',title:'이미터 · '+e.name,x:-320,y:120,inputs:[],outputs:[],tip:'이 이미터의 이름, 공간, 최대 개수'});
  Object.entries(stages).forEach(([stage,label],column)=>{
    const x=column*560;let y=0,last='stage:'+stage;nodes.push({id:last,title:label.join(' · '),x,y,inputs:[],outputs:[pin('next','다음','exec')]});y+=size(1)+14;
    e[stage].forEach((m,index)=>{const found={item:m,pins:moduleCatalog[stage][m.type].pins},inputs=[pin('exec','이전','exec'),...pinsOf(found)];
      nodes.push({id:m.id,title:(m.enabled===false?'(꺼짐) ':'')+title(moduleCatalog[stage][m.type]),x:m.x??x,y:m.y??y,inputs,outputs:[pin('next','다음','exec')],tip:moduleCatalog[stage][m.type].ai});y+=size(inputs.length)+14;
      edges.push({from:{node:last,pin:'next'},to:{node:m.id,pin:'exec'}});last=m.id;wires(m.id,found);});});
  for(const n of e.nodes)wires(n.id,{item:n,pins:nodeCatalog[n.op].args,node:true});
  // Expression nodes sit left of what they feed.
  const at=id=>nodes.find(n=>n.id===id),stacked=new Map(),spot=(id,seen=new Set())=>{const n=at(id);if(n)return n;const target=order.get(id);if(!target||seen.has(id))return {x:-320,y:260+stackedY(-320)};seen.add(id);const to=spot(target,seen);return {x:to.x-250,y:to.y+(stacked.set(target,(stacked.get(target)??-1)+1).get(target))*90};},stackedY=x=>{const n=stacked.get(x)||0;stacked.set(x,n+1);return n*90;};
  for(const n of [...e.nodes].reverse()){const spec=nodeCatalog[n.op],p=n.x!==undefined?n:spot(n.id);nodes.push({id:n.id,title:n.op==='parameter'?'매개변수 · '+n.inputs.name:title(spec),x:p.x,y:p.y,inputs:pinsOf({pins:spec.args}),outputs:[pin('out',n.op==='parameter'?n.inputs.name:'값',n.op==='parameter'?typeName[data.parameters.find(q=>q.name===n.inputs.name)?.type]:outType(spec.out))]});}
  for(const op of used){const p=spot('attr:'+op);nodes.push({id:'attr:'+op,title:title(nodeCatalog[op]),x:p.x,y:p.y,inputs:[],outputs:[pin('out','값',outType(nodeCatalog[op].out))],tip:'파티클의 '+nodeCatalog[op].ko});}
  const palette=[...Object.entries(moduleCatalog).flatMap(([stage,list])=>Object.entries(list).map(([type,m])=>({id:stage+'/'+type,title:stages[stage][0]+' | '+title(m)}))),...Object.entries(nodeCatalog).map(([op,n])=>({id:'node/'+op,title:'값 | '+title(n)}))];
  return {kind:'vfx',view:e.id,views:data.emitters.map(x=>[x.id,(x.enabled?'':'(꺼짐) ')+x.name]),nodes,edges,comments:[],palette};
}

// Rows of the details panel for one node.
export function vfxGraphInputs(data,view,id){
  const e=emitterOf(data,view),row=(id,label,value,extra={})=>({id,label,value,linked:false,property:true,...extra}),button=(id,label,text,extra={})=>row(id,label,'',{button:text,...extra});
  if(id==='effect')return [row('template','견본으로 바꾸기','',{options:[['','고르기'],...Object.entries(effectTemplates).map(([k,t])=>[k,t.ko+' · '+t.en])]}),row('duration','길이 (초)',data.duration),row('loop','반복',data.loop),row('prewarm','미리 돌려 두기 (초)',data.prewarm),
    ...data.parameters.flatMap((p,i)=>[row('param:'+i+':name','매개변수',p.name),row('param:'+i+':value',p.name,formatValue(p.value)),button('param:'+i+':remove',p.name,'삭제')]),row('param:add','매개변수 추가','',{options:[['','고르기'],['number','숫자'],['vector','벡터'],['color','색']]})];
  if(id==='emitter')return [row('name','이름',e.name),row('enabled','사용',e.enabled),row('space','공간',e.space,{options:[['world','월드 · World'],['local','오브젝트를 따라감 · Local']]}),row('capacity','최대 개수 (0 자동)',e.capacity),row('seed','무작위 번호',e.seed),button('emitter:add','이미터','추가'),button('emitter:copy',e.name,'복제'),button('emitter:remove',e.name,'삭제',{linked:data.emitters.length<2})];
  if(id.startsWith('stage:'))return Object.entries(moduleCatalog[id.slice(6)]||{}).map(([type,m])=>button('add:'+type,title(m),'추가'));
  if(id.startsWith('attr:'))return [];
  const found=find(e,id);if(!found)throw Error('노드가 없어요.');const values=valuesOf(found),rows=[];if(!found.node)rows.push(row('enabled','사용',found.item.enabled!==false));
  for(const [key,p] of Object.entries(found.pins)){const v=values[key];
    if(valueTypes.includes(p.type)){const linked=!!v&&typeof v==='object'&&v.node!==undefined;rows.push({id:key,label:p.ko,value:linked?'연결됨':formatValue(v),linked});}
    else if(p.type==='option')rows.push(row(key,p.ko,v,{options:Object.entries(p.options).map(([k,n])=>[k,n.join(' · ')])}));
    else if(p.type==='emitter')rows.push(row(key,p.ko,v,{options:data.emitters.filter(x=>x!==e).map(x=>[x.id,x.name])}));
    else if(p.type==='parameter')rows.push(row(key,p.ko,v,{options:data.parameters.map(q=>[q.name,q.name])}));
    else if(p.type==='asset'){rows.push(button(key,v?v.split('/').pop():p.ko,'고르기',{assetKind:p.assetKind,value:v}));if(v)rows.push(button('clear:'+key,p.ko,'비우기'));}
    else rows.push(row(key,p.ko,['keys','colorKeys'].includes(p.type)?formatValue({[p.type==='keys'?'curve':'gradient']:v}):v));}
  if(!found.node)rows.push(button('up','순서','위로',{linked:!found.index}),button('down','순서','아래로',{linked:found.index===e[found.stage].length-1}));
  return rows;
}

const unlink=(e,ids)=>{for(const stage of Object.keys(stages))for(const m of e[stage])drop(m,moduleCatalog[stage][m.type].pins);for(const n of e.nodes)drop(n.inputs,nodeCatalog[n.op].args);
  function drop(values,pins){for(const [key,p] of Object.entries(pins)){const v=values[key];if(v&&typeof v==='object'&&ids.has(v.node))values[key]=structuredClone(p.value);}}};
const freshId=(e,prefix)=>{const used=new Set([...Object.keys(stages).flatMap(s=>e[s].map(m=>m.id)),...e.nodes.map(n=>n.id)]);let n=1;while(used.has(prefix+n))n++;return prefix+n;};
const freeName=(list,base)=>{let name=base,n=2;while(list.some(x=>x.name===name))name=base+' '+n++;return name;};
// Applies one graph command to data and returns the checked effect; throws what to do when it does not fit.
export function editVfxGraph(data,view,command){
  const {action,id,ids,x,y,key,from,to,pin,output}=command;let {value}=command;const e=emitterOf(data,view);
  const move=(id,x,y)=>{if(![x,y].every(Number.isFinite))throw Error('노드 위치를 확인하세요.');const f=find(e,id);if(f)Object.assign(f.item,{x:Math.max(-10000,Math.min(10000,x)),y:Math.max(-10000,Math.min(10000,y))});};
  const insert=(stage,type,index=e[stage].length)=>{const m={id:freshId(e,'m'),type};if(type==='event'){const other=data.emitters.find(x=>x!==e);if(!other)throw Error('사건을 낼 다른 이미터를 먼저 추가해 주세요.');m.from=other.id;}e[stage].splice(index,0,m);return m;};
  const remove=list=>{const gone=new Set(list);if([...gone].every(i=>!find(e,i)))throw Error('지울 모듈이나 값 노드를 선택하세요. 단계, 이펙트, 이미터 노드는 지울 수 없어요.');for(const stage of Object.keys(stages))e[stage]=e[stage].filter(m=>!gone.has(m.id));e.nodes=e.nodes.filter(n=>!gone.has(n.id));unlink(e,gone);};
  const setting=(id,pin,value)=>{
    if(id==='effect'){const [,i,what]=pin.split(':');if(pin==='template'){if(!value)return;const name=data.name;for(const k of Object.keys(data))delete data[k];Object.assign(data,structuredClone(effectTemplates[value].effect),{name});return;}if(pin==='param:add'){if(!value)return;data.parameters.push({name:freeName(data.parameters,{number:'Number',vector:'Vector',color:'Color'}[value]),type:value,value:value==='number'?1:value==='vector'?[0,0,0]:[1,1,1,1]});}
      else if(pin.startsWith('param:')){const p=data.parameters[i];if(!p)throw Error('매개변수가 없어요.');if(what==='value')p.value=typeof value==='string'?parseValue(value):value;else if(what==='name'){const name=String(value).trim();rename(data,p.name,name);p.name=name;}else if(what==='remove'){if(uses(data,p.name))throw Error('매개변수 "'+p.name+'"을(를) 쓰는 값이 있어요. 먼저 그 값을 바꿔 주세요.');data.parameters.splice(i,1);}}else data[pin]=value;return;}
    if(id==='emitter'){if(pin==='emitter:add'){if(data.emitters.length>=maxEmitters)throw Error('이미터는 '+maxEmitters+'개까지 넣을 수 있어요.');data.emitters.push({name:freeName(data.emitters,'Emitter'),spawn:[{type:'rate'}],initialize:[{type:'lifetime'},{type:'shape'},{type:'size'},{type:'color'}],update:[{type:'colorOverLife'}],output:[{type:'sprite'}]});}
      else if(pin==='emitter:copy')data.emitters.push({...structuredClone(e),id:undefined,name:freeName(data.emitters,e.name)});else if(pin==='emitter:remove')data.emitters.splice(data.emitters.indexOf(e),1);else e[pin]=value;return;}
    if(id.startsWith('stage:')){insert(id.slice(6),pin.slice(4));return;}
    const f=find(e,id);if(!f)throw Error('노드가 없어요.');const values=valuesOf(f);
    if(pin==='up'||pin==='down'){const list=e[f.stage],other=f.index+(pin==='up'?-1:1);if(other<0||other>=list.length)return;[list[f.index],list[other]]=[list[other],list[f.index]];for(const m of [list[f.index],list[other]]){delete m.x;delete m.y;}}
    else if(pin==='enabled'&&!f.node)f.item.enabled=value===true;else if(pin.startsWith('clear:'))values[pin.slice(6)]='';
    else{const p=f.pins[pin];if(!p)throw Error('편집할 항목이 없어요: '+pin);if(['keys','colorKeys'].includes(p.type)&&typeof value==='string'){value=parseValue(value);value=value.curve||value.gradient||value;}else if(valueTypes.includes(p.type)&&typeof value==='string')value=parseValue(value);values[pin]=value;}};
  if(action==='add'){const [group,type]=String(key).split('/');if(group==='node'&&own(nodeCatalog,type)){const n={id:freshId(e,'n'),op:type,inputs:{}};if(type==='parameter'){if(!data.parameters.length)throw Error('이펙트 설정 노드에서 매개변수를 먼저 추가해 주세요.');n.inputs.name=data.parameters[0].name;}e.nodes.push(n);move(n.id,x,y);}else if(moduleCatalog[group]&&own(moduleCatalog[group],type)){const m=insert(group,type);move(m.id,x,y);}else throw Error('노드 종류를 확인하세요.');}
  else if(action==='move')move(id,x,y);else if(action==='moveMany')for(const row of value||[])move(row.id,row.x,row.y);
  else if(action==='delete')remove([id]);else if(action==='deleteMany')remove(ids||[]);
  else if(action==='connect'){
    if(from?.pin==='next'||to?.pin==='exec'){const target=find(e,to?.node),stage=from?.node?.startsWith('stage:')?from.node.slice(6):find(e,from?.node)?.stage;if(from?.pin!=='next'||to?.pin!=='exec'||!target||target.stage!==stage||from.node===to.node)throw Error('모듈은 같은 단계 안에서만 순서를 바꿀 수 있어요.');const list=e[stage],[m]=list.splice(target.index,1);list.splice(from.node.startsWith('stage:')?0:list.findIndex(x=>x.id===from.node)+1,0,m);}
    else{const f=find(e,to?.node),p=f?.pins[to?.pin];if(!p||!valueTypes.includes(p.type)||from?.pin!=='out')throw Error('값 노드의 출력을 모듈의 값 핀에 이어 주세요.');valuesOf(f)[to.pin]={node:from.node.replace(/^attr:/,'')};}}
  else if(action==='disconnect'||action==='disconnectEdge'){const node=action==='disconnect'?id:to?.node,p=action==='disconnect'?pin:to?.pin;if(['exec','next'].includes(p))throw Error('모듈 순서는 끊을 수 없어요. 쓰지 않으려면 사용을 끄거나 지워 주세요.');if(action==='disconnect'&&output)unlink(e,new Set([node.replace(/^attr:/,'')]));else{const f=find(e,node);if(!f?.pins[p])throw Error('끊을 연결을 선택하세요.');valuesOf(f)[p]=structuredClone(f.pins[p].value);}}
  else if(action==='input'||action==='property')setting(id,pin,value);
  else throw Error('이펙트 그래프에서 쓸 수 없는 명령이에요: '+action);
  const {data:next,errors}=normalizeEffect(data);if(errors.length)throw Error(effectErrorText(errors.slice(0,3)));return next;
}
function walk(data,visit){const each=v=>{if(Array.isArray(v))v.forEach(each);else if(v&&typeof v==='object'){visit(v);Object.values(v).forEach(each);}};each(data.emitters);}
const uses=(data,name)=>{let n=0;walk(data,v=>{if(v.param===name||v.op==='parameter'&&v.inputs?.name===name)n++;});return n>0;};
const rename=(data,old,name)=>walk(data,v=>{if(v.param===old)v.param=name;if(v.op==='parameter'&&v.inputs?.name===old)v.inputs.name=name;});

// The effect as a person or an AI would write it: only what differs from the defaults, single-use nodes nested in place.
export function describeEffect(data){
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const emitters=data.emitters.map(e=>{
    const count=new Map(),visit=v=>{if(v&&typeof v==='object')Object.values(v).forEach(visit);if(typeof v?.node==='string')count.set(v.node,(count.get(v.node)||0)+1);};for(const stage of Object.keys(stages))visit(e[stage]);visit(e.nodes.map(n=>n.inputs));
    const value=v=>{const n=v&&typeof v==='object'&&v.node!==undefined&&count.get(v.node)===1&&e.nodes.find(n=>n.id===v.node);return n?{op:n.op,...pinsOf(n.inputs,nodeCatalog[n.op].args)}:v;};
    const pinsOf=(values,pins)=>Object.fromEntries(Object.entries(pins).filter(([k,p])=>!same(values[k],p.value)).map(([k,p])=>[k,p.type==='emitter'?data.emitters.find(x=>x.id===values[k])?.name||values[k]:value(values[k])]));
    const shared=e.nodes.filter(n=>count.get(n.id)!==1),out={name:e.name};for(const [k,d] of [['enabled',true],['space','world'],['capacity',0],['seed',0]])if(e[k]!==d)out[k]=e[k];
    for(const stage of Object.keys(stages))if(e[stage].length)out[stage]=e[stage].map(m=>({type:m.type,...(m.enabled===false?{enabled:false}:{}),...pinsOf(m,moduleCatalog[stage][m.type].pins)}));
    if(shared.length)out.nodes=shared.map(n=>({id:n.id,op:n.op,...pinsOf(n.inputs,nodeCatalog[n.op].args)}));return out;});
  return {name:data.name,duration:data.duration,loop:data.loop,...(data.prewarm?{prewarm:data.prewarm}:{}),...(data.parameters.length?{parameters:data.parameters}:{}),emitters};
}
