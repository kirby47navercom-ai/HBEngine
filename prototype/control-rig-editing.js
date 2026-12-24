// A control rig in the node graph panel: nodes run in one chain, value nodes plug into later ones. References to controls
// and bones are typed as text, "control:hand_l.position". The native editor's graph view uses these commands.
import {rigNodes,rigNodeDefaults,isPoseControl} from './control-rig-assets.js';

const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k),gets=['position','rotation','scale','localPosition','localRotation'];
const reference=v=>!!v&&typeof v==='object'&&!Array.isArray(v)&&['control','bone','node'].some(k=>own(v,k)),wired=['transform','number','vector','any','spring'];
const pinType={transform:'transform',number:'float',vector:'vec3'},rows=type=>type==='points'||type==='parents'||type==='goals';
export function formatRigValue(v){
  if(v===null||v===undefined)return '';if(reference(v)){const kind=['control','bone','node'].find(k=>own(v,k));return kind+':'+v[kind]+(v.get?'.'+v.get:'');}
  if(Array.isArray(v)&&v.some(x=>x&&typeof x==='object'))return v.map(x=>reference(x)?formatRigValue(x):[x.bone,formatRigValue(x.from),x.weight===undefined?'':formatRigValue(x.weight)].filter(Boolean).join(' ')).join(', ');
  return typeof v==='string'?v:JSON.stringify(v);
}
export function parseRigValue(text,type){
  text=String(text).trim();const one=part=>{part=part.trim();const m=/^(control|bone|node):(.+)$/.exec(part);if(m){const get=gets.find(g=>m[2].endsWith('.'+g));return {[m[1]]:get?m[2].slice(0,-get.length-1):m[2],...(get?{get}:{})};}try{return JSON.parse(part);}catch{throw Error(`"${part}"을(를) 읽지 못했어요. 1.5, [0, 1, 0], control:이름, bone:이름처럼 적어 주세요.`);}};
  if(!rows(type))return text?one(text):null;
  return text.split(/,(?![^[]*\])/).filter(p=>p.trim()).map(part=>{if(type==='points')return one(part);const words=part.trim().split(/\s+/),bone=type==='goals'?words.shift():undefined,row={...(bone?{bone}:{}),from:one(words[0]||'')};if(words[1])row.weight=one(words[1]);return row;});
}
const defaultId=(data,type)=>{let n=1;while(data.nodes.some(x=>x.id===type+n))n++;return type+n;},valueOf=(node,key)=>own(node,key)?node[key]:rigNodes[node.type].fields[key].value;
const outType=(data,node)=>{const out=rigNodes[node.type].out;return out==='number'?'float':out==='transform'?'transform':'any';};
export function rigGraphModel(data,colorOf=()=>undefined){
  const pin=(id,label,type)=>({id,label,color:colorOf(type),type}),nodes=[],edges=[];let last=null,x=0,y=0;const columns=24;
  data.nodes.forEach((n,i)=>{const spec=rigNodes[n.type],fields=Object.entries(spec.fields),inputs=[pin('exec','이전','exec')];
    for(const [key,p] of fields){const v=valueOf(n,key);if(wired.includes(p.type)){inputs.push(pin(key,p.ko,pinType[p.type]||'any'));if(own(v||{},'node'))edges.push({from:{node:v.node,pin:'out'},to:{node:n.id,pin:key}});}
      else if(rows(p.type))for(const [k,row] of (v||[]).entries()){const from=p.type==='points'?row:row.from;if(own(from||{},'node')){inputs.push(pin(key+':'+k,p.ko+' '+(k+1),'transform'));edges.push({from:{node:from.node,pin:'out'},to:{node:n.id,pin:key+':'+k}});}}}
    if(i&&i%columns===0){x+=330;y=0;}const bone=n.bone||n.tip||n.root||'';
    nodes.push({id:n.id,title:(n.enabled===false?'(꺼짐) ':'')+spec.ko+(bone?' · '+bone:' · '+spec.en),x:n.x??x,y:n.y??y,inputs,outputs:[pin('next','다음','exec'),...(spec.out?[pin('out','값',outType(data,n))]:[])],tip:spec.ai});y+=72+inputs.length*24;
    if(last)edges.push({from:{node:last,pin:'next'},to:{node:n.id,pin:'exec'}});last=n.id;});
  return {kind:'controlrig',view:'graph',views:[['graph','노드 그래프'],['rig','3D 보기']],nodes,edges,comments:[],palette:Object.entries(rigNodes).map(([type,n])=>({id:type,title:(n.group==='drive'?'뼈 | ':'값 | ')+n.ko+' · '+n.en}))};
}
export function rigGraphInputs(data,id,bones=[]){
  const at=data.nodes.findIndex(n=>n.id===id);if(at<0)throw Error('노드가 없어요.');const n=data.nodes[at],row=(id,label,value,extra={})=>({id,label,value,linked:false,property:true,...extra});
  const refs=data.controls.filter(isPoseControl).map(c=>['control:'+c.name,c.name]),numbers=data.controls.filter(c=>!isPoseControl(c)).map(c=>['control:'+c.name,c.name]);
  const list=[row('enabled','사용',n.enabled!==false)];
  for(const [key,p] of Object.entries(rigNodes[n.type].fields)){const v=valueOf(n,key);
    if(p.type==='bone')list.push(row(key,p.ko,v,bones.length?{options:[['','고르기'],...bones.map(b=>[b,b])]}:{}));
    else if(p.type==='option')list.push(row(key,p.ko,v,{options:Object.entries(p.options).map(([k,l])=>[k,l.join(' · ')])}));
    else if(p.type==='bool')list.push(row(key,p.ko,v));
    else if(p.type==='transform'&&refs.length&&!own(v||{},'node')&&!v?.get){const text=formatRigValue(v);list.push(row(key,p.ko,text,{options:[['','없음'],...(text&&!refs.some(r=>r[0]===text)?[[text,text]]:[]),...refs]}));}
    else list.push(row(key,p.ko,formatRigValue(v),{linked:own(v||{},'node')}));}
  if(numbers.length&&Object.values(rigNodes[n.type].fields).some(p=>p===rigNodes[n.type].fields.weight))list.push(row('weightControl','영향을 정할 컨트롤',formatRigValue(own(valueOf(n,'weight')||{},'control')?valueOf(n,'weight'):null),{options:[['','없음'],...numbers]}));
  list.push(row('up','순서','',{button:'위로',linked:!at}),row('down','순서','',{button:'아래로',linked:at===data.nodes.length-1}));return list;
}
// Applies one graph command to data; the asset check afterwards says what does not fit.
export function editRigGraph(data,{action,id,ids,x,y,key,from,to,pin,output,value},bones=[]){
  const node=id=>data.nodes.find(n=>n.id===id),need=id=>{const n=node(id);if(!n)throw Error('노드가 없어요.');return n;};
  const place=(id,x,y)=>{if(![x,y].every(Number.isFinite))throw Error('노드 위치를 확인하세요.');const n=node(id);if(n)Object.assign(n,{x:Math.max(-1e5,Math.min(1e5,x)),y:Math.max(-1e5,Math.min(1e5,y))});};
  // A value that loses its node goes back to the default of its pin; a list row or a target that must have something follows the first control.
  const fallback={control:data.controls.find(isPoseControl)?.name||'root'},clear=(n,pin)=>{const [key,k]=pin.split(':'),p=rigNodes[n.type].fields[key];if(!p)throw Error('끊을 연결을 선택하세요.');if(k!==undefined){if(p.type==='points')n[key][k]={...fallback};else n[key][k].from={...fallback};}else n[key]=p.type==='transform'&&!p.optional?{...fallback}:structuredClone(p.value);};
  const release=gone=>{for(const n of data.nodes)for(const [key,p] of Object.entries(rigNodes[n.type].fields)){const v=n[key];if(rows(p.type))(v||[]).forEach((r,k)=>{if(gone.has((p.type==='points'?r:r.from)?.node))clear(n,key+':'+k);});else if(gone.has(v?.node))clear(n,key);}};
  if(action==='add'){if(!own(rigNodes,key))throw Error('노드 종류를 확인하세요.');const n={id:defaultId(data,key),type:key,...rigNodeDefaults(key)};for(const [k,p] of Object.entries(rigNodes[key].fields)){if(p.type==='bone')n[k]=data.controls.find(c=>c.bone)?.bone||bones[0]||'';else if(p.type==='transform'&&!p.optional)n[k]={...fallback};else if(p.type==='points')n[k]=[{...fallback},{...fallback}];else if(p.type==='parents')n[k]=[{from:{...fallback}}];else if(p.type==='goals')n[k]=[{bone:data.controls.find(c=>c.bone)?.bone||bones[0]||'',from:{...fallback}}];}data.nodes.push(n);place(n.id,x,y);return n.id;}
  if(action==='move')place(id,x,y);else if(action==='moveMany')for(const r of value||[])place(r.id,r.x,r.y);
  else if(action==='delete'||action==='deleteMany'){const gone=new Set(action==='delete'?[id]:ids||[]);if(!data.nodes.some(n=>gone.has(n.id)))throw Error('지울 노드를 선택하세요.');data.nodes=data.nodes.filter(n=>!gone.has(n.id));release(gone);}
  else if(action==='connect'){const target=need(to?.node),source=need(from?.node),at=n=>data.nodes.indexOf(n);
    if(from.pin==='next'||to.pin==='exec'){if(from.pin!=='next'||to.pin!=='exec'||source===target)throw Error('순서 핀끼리 이어 주세요.');data.nodes.splice(at(target),1);data.nodes.splice(at(source)+1,0,target);}
    else{const [key,k]=String(to.pin).split(':');if(from.pin!=='out'||!rigNodes[target.type].fields[key])throw Error('값 노드의 출력을 입력 핀에 이어 주세요.');const ref={node:source.id};if(k===undefined)target[key]=ref;else if(rigNodes[target.type].fields[key].type==='points')target[key][k]=ref;else target[key][k].from=ref;if(at(source)>at(target)){data.nodes.splice(at(source),1);data.nodes.splice(at(target),0,source);}}}
  else if(action==='disconnect'||action==='disconnectEdge'){const n=action==='disconnect'?id:to?.node,p=action==='disconnect'?pin:to?.pin;if(['exec','next'].includes(p))throw Error('순서는 끊을 수 없어요. 쓰지 않으려면 사용을 끄거나 지워 주세요.');if(output)release(new Set([n]));else clear(need(n),p);}
  else if(action==='input'||action==='property'){const n=need(id),at=data.nodes.indexOf(n);if(pin==='enabled'){if(value)delete n.enabled;else n.enabled=false;}
    else if(pin==='up'||pin==='down'){const other=at+(pin==='up'?-1:1);if(other>=0&&other<data.nodes.length)[data.nodes[at],data.nodes[other]]=[data.nodes[other],data.nodes[at]];}
    else if(pin==='weightControl')n.weight=value?parseRigValue(value):1;
    else{const p=rigNodes[n.type].fields[pin];if(!p)throw Error('편집할 항목이 없어요: '+pin);n[pin]=typeof value==='string'&&!['bone','option'].includes(p.type)?parseRigValue(value,p.type):value;}}
  else throw Error('릭 그래프에서 쓸 수 없는 명령이에요: '+action);
}
