// Editor session commands made for AI clients (tools/hb-mcp.mjs): search nodes and components from the live registries,
// write a blueprint graph or many scene objects in one undoable edit, compact readable views, project validation.
// `access` is the part of the editor session they need; every write is prepared on a copy and applied once.
import fs from 'node:fs/promises';
import path from 'node:path';
import * as THREE from 'three';
import {catalog,defaultInputValue,effectivePins,basePins,fieldsFor,graphContext,localVariableOwner,localVariablesOf,makeDefinition,makeNode,nodeTitle,splitPin,validBlueprint,validValue,variableTypes,defaultsFor} from '../prototype/blueprint-model.js';
import {connectAutomatic,nodeBounds} from '../prototype/blueprint-connections.js';
import {editBookmark,listBookmarks} from '../prototype/blueprint-bookmarks.js';
import {editBlueprintVariable} from '../prototype/blueprint-variables.js';
import {addSceneComponent,componentDefinitions,componentDefaults,editComponentProperty,objectComponents,physicsGeometryError,validComponentProperties} from '../prototype/scene-components.js';
import {createPlacedObject,placementCatalog} from '../prototype/placement-catalog.js';
import {removeSceneObjects,validParent} from '../prototype/scene-editor.js';
import {assetSuffix,assetTypes,assetValidationError,createAsset,validAsset} from '../prototype/asset-documents.js';
import {blueprintClasses} from '../prototype/class-types.js';
import {createBlueprintResolver} from '../prototype/blueprint-inheritance.js';
import {defaultRuntimeSettings,defaultSurface,validRuntimeSettings,validScene} from '../prototype/model.js';
import {assetKind,assetReferences} from './project-service.mjs';
import {describeWidget,editWidget} from './mcp-widgets.mjs';
import {synthesizeSound} from '../prototype/sound-synth.js';
import {effectCatalog,effectErrorText,normalizeEffect} from '../prototype/vfx-graph.js';
import {effectTemplates} from '../prototype/vfx-templates.js';
import {rigCatalog,rigWorkspace,describeRig,writePoses,readRig,rigValuesAt} from './control-rig-authoring.mjs';
import {autoControlRig} from '../prototype/control-rig-auto.js';
import {bakeRigClip,clipToControls,controlSequence} from '../prototype/control-rig-animation.js';
import {describeEffect} from '../prototype/vfx-editing.js';
import {crowdBehaviorError,crowdConditions,crowdMoves,crowdPresets,crowdSuffix} from '../prototype/crowd-behavior.js';
import {crowdSetupError} from '../prototype/crowd-setup.js';
import {normalizePlacement,placementCatalog as placementNodeCatalog,placementErrorText} from '../prototype/placement-graph.js';
import {placementTemplates} from '../prototype/placement-templates.js';
import {describePlacement} from '../prototype/placement-editing.js';
import {pluginNamesIn} from './project-plugins.mjs';
import {completeObject,makePhysics,physicsAssets,physicsTypes} from './native-editor-physics.mjs';
import {featureNodes,missingPluginMessage} from '../prototype/features/index.js';

// Node settings that are not pins. `inputs` accepts them next to pin values so a caller needs one place only.
const nodeSettings={
  input:{key:'keyboard/mouse/gamepad key name such as "Space", "W", "ArrowLeft", "LeftMouseButton"'},
  inputAction:{action:'inputaction asset path',valueType:'bool|float|vec2|vec3'},
  inputAxis:{key:'key or axis name'},customEvent:{eventName:'event name used by callers'},
  getVariable:{variable:'blueprint variable name'},setVariable:{variable:'blueprint variable name'},
  interfaceCall:{function:'name declared in interfaces, the same as the function in the other blueprint'},dispatcherCall:{dispatcher:'name declared in dispatchers'},dispatcherBind:{dispatcher:'name declared in dispatchers'},dispatcherUnbind:{dispatcher:'name declared in dispatchers'},
  callFunction:{function:'blueprint function name'},callMacro:{function:'blueprint macro name'},
  tick:{tickInterval:'seconds between calls, 0 = every frame'},
  sequence:{outputs:'number of exec outputs: first, second, then2, then3 …'},
};
const variableNodes=[
  {key:'getVariable',title:'Get Variable',ko:'변수 가져오기',group:'변수',keywords:'variable read get',inputs:[],outputs:[{id:'value',type:'any'}],ai:'Reads a blueprint variable.'},
  {key:'setVariable',title:'Set Variable',ko:'변수 설정',group:'변수',keywords:'variable write set store',inputs:[{id:'exec',type:'exec'},{id:'value',type:'any'}],outputs:[{id:'then',type:'exec'}],ai:'Stores a value in a blueprint variable.'},
  {key:'callFunction',title:'Call Function',ko:'함수 호출',group:'함수',keywords:'function call blueprint',inputs:[],outputs:[],ai:'Calls a function of this blueprint; pins are its declared inputs and outputs. For a function of another object use interfaceCall.'},
  {key:'interfaceCall',title:'Call Function On Another Object',ko:'다른 오브젝트의 함수 호출',group:'통신',keywords:'message interface communicate blueprint actor event send',inputs:[{id:'exec',type:'exec'},{id:'target',type:'object'}],outputs:[{id:'then',type:'exec'}],ai:'Runs a function of the blueprint on target and waits for its outputs. Declare it once in this blueprint with interfaces:[{name,inputs,outputs}], exactly as the target blueprint declares it in functions.'},
  {key:'dispatcherCall',title:'Call Event Dispatcher',ko:'이벤트 디스패처 호출',group:'통신',keywords:'broadcast signal notify event',inputs:[{id:'exec',type:'exec'},{id:'target',type:'object'}],outputs:[{id:'then',type:'exec'}],ai:'Tells every object bound to this dispatcher of target that something happened. Declare dispatchers:[{name,inputs}] in both blueprints.'},
  {key:'dispatcherBind',title:'Bind Event Dispatcher',ko:'이벤트 디스패처 연결',group:'통신',keywords:'subscribe listen signal event',inputs:[{id:'exec',type:'exec'},{id:'target',type:'object'},{id:'event',type:'string'}],outputs:[{id:'then',type:'exec'}],ai:'From now on runs the customEvent named event of this blueprint whenever target calls the dispatcher.'},
  {key:'dispatcherUnbind',title:'Unbind Event Dispatcher',ko:'이벤트 디스패처 해제',group:'통신',keywords:'unsubscribe signal event',inputs:[{id:'exec',type:'exec'},{id:'target',type:'object'},{id:'event',type:'string'}],outputs:[{id:'then',type:'exec'}],ai:'Stops the binding made with Bind Event Dispatcher.'},
];
// What the built-in nodes most often used in whole games need to be told (feature modules carry their own ai text).
const coreHints={
  componentEnabled:'target is a component, not an object: connect getComponent.return to it.',
  customEvent:'Runs when a screen button, timer, dispatcher or callEvent uses its eventName on the same object.',
  timer:'After duration seconds runs the customEvent named event of this blueprint. Timers wait while the game is paused.',
  gamePaused:'Stops physics, tick and timers. Screens and their button events keep working.',
  statGet:'A number kept between runs of the game (best score). 0 until it is set.',statSet:'Keeps a number between runs of the game (best score). Write max(old, new) for a best score.',
  gameStateWrite:'JSON text that survives loading another scene or reloading this one, but not closing the game.',
  reloadScene:'Starts the current scene from the beginning; blueprint variables return to their defaults.',
  setCheckpoint:'Where respawnActor puts a player back.',respawnActor:'Moves target to the last setCheckpoint position, or to where it started, and stops it.',
  tagHas:'The usual way to ask "is this the player?": give the player object tags:["Player"] and connect beginOverlap.other to target.',
};
const shapeSizes={cube:'1 x 1 x 1 m',sphere:'1.2 m across',cylinder:'0.9 m across, 1.2 m high',cone:'1.2 m across, 1.2 m high',capsule:'0.7 m across, 1.5 m high',sprite:'SpriteRenderer width x height metres; starts with a solid BoxCollider2D, pass solid:false for decoration'};
const aiOf=n=>n.ai||coreHints[n.key];
const synonyms={move:['translate','setposition'],actor:['target'],show:['visible'],hide:['visible'],remove:['destroy'],delete:['destroy'],create:['spawn'],position:['location'],text:['string'],log:['print'],if:['branch'],compare:['greater','less','equal'],press:['input'],keyboard:['key'],sound:['audio'],collide:['overlap','hit'],loop:['for'],wait:['delay'],timer:['delay'],body:['rigidbody'],player:['character'],enemy:['character'],score:['variable']};
const short=(value,limit=120)=>{const text=JSON.stringify(value)??'null';return text.length>limit?text.slice(0,limit)+'…':text;};
const typeOf=pin=>pin.type+(pin.array?'[]':'');
const own=(object,key)=>Object.hasOwn(object||{},key);

// Best matches first; `best` counts the rows that hold the most words (usually all of them).
export function rank(rows,query,text){
  const words=String(query||'').toLowerCase().split(/[\s,]+/).filter(Boolean);if(!words.length)return rows;
  const scored=rows.map(row=>{const {strong,weak}=text(row),s=strong.toLowerCase(),tokens=s.split(/[^\p{L}\p{N}]+/u),w=weak.toLowerCase();let hits=0,score=0;
    for(const word of words){let best=0;for(const term of [word,...synonyms[word]||[]]){const cost=term===word?0:2;best=Math.max(best,tokens.includes(term)?8-cost:s.includes(term)?5-cost:w.includes(term)?3-cost:0);}if(best>0)hits++;score+=best;}
    if(s.split('\n').includes(words.join(' '))||tokens[0]===words.join(''))score+=20;return {row,hits,score,length:s.length};}).filter(r=>r.hits);
  const most=Math.max(0,...scored.map(r=>r.hits)),sorted=scored.sort((a,b)=>b.hits-a.hits||b.score-a.score||a.length-b.length).map(r=>r.row);
  sorted.best=scored.filter(r=>r.hits===most).length;return sorted;
}
const nodeText=n=>({strong:[n.key,n.title,n.ko].join('\n'),weak:[n.keywords,n.group,aiOf(n),...n.inputs.map(p=>p.id),...n.outputs.map(p=>p.id)].join(' ')});
const pinText=(node,pin)=>pin.id+':'+typeOf(pin)+(pin.type==='exec'||pin.default===undefined&&!own(node.defaults,pin.id)?'':'='+short(own(node.defaults,pin.id)?node.defaults[pin.id]:pin.default,60));
const nodeRow=n=>({key:n.key,title:n.title,...(n.ko?{ko:n.ko}:{}),group:n.group,...(n.kind==='event'?{event:true}:{}),in:n.inputs.map(p=>pinText(n,p)),out:n.outputs.map(p=>pinText(n,p)),...(own(nodeSettings,n.key)?{settings:nodeSettings[n.key]}:{}),...(n.arrayType?{typed:'set valueType to the element type'}:{}),...(aiOf(n)?{ai:aiOf(n)}:{})});
const propertyRow=(key,p)=>({key,type:p.assetKind?'asset:'+p.assetKind:p.objectReference?'object id':p.type,default:JSON.stringify(p.default)?.length>120?short(p.default):p.default,label:p.label,...(p.min!==undefined?{min:p.min}:{}),...(p.max!==undefined?{max:p.max}:{}),...(p.choices?{choices:p.choices.map(c=>Array.isArray(c)?c[0]:c)}:{}),...(p.ai?{ai:p.ai}:{})});
const searchable=()=>[...catalog.filter(n=>!n.internal),...variableNodes.filter(n=>!catalog.some(c=>c.key===n.key))];

export function discover({kind='node',query='',limit=12}={}){
  if(!Number.isInteger(limit)||limit<1||limit>100)throw Error('limit은 1~100 정수로 정하세요.');
  let rows,render,text;
  if(kind==='node'){rows=searchable();text=nodeText;render=nodeRow;}
  else if(kind==='component'){
    rows=Object.entries(componentDefinitions).map(([type,c])=>({type,...c}));text=c=>({strong:[c.type,c.label].join('\n'),weak:[c.group,c.ai,...Object.entries(c.properties).map(([k,p])=>k+' '+p.label)].join(' ')});
    const exact=rows.find(c=>c.type.toLowerCase()===String(query).trim().toLowerCase());if(exact){rows=[exact];query=exact.type;}
    render=(c,all)=>({type:c.type,label:c.label,group:c.group,...(c.ai?{ai:c.ai}:{}),properties:all.length<=2?Object.entries(c.properties).map(([key,p])=>propertyRow(key,p)):Object.keys(c.properties).join(', ')});
  }else if(kind==='object'){rows=placementCatalog;text=p=>({strong:[p.key,p.label].join('\n'),weak:p.category});render=p=>({kind:p.key,label:p.label,group:p.category,...(shapeSizes[p.key]?{size:shapeSizes[p.key]}:{})});}
  else if(kind==='asset'){rows=Object.keys(assetSuffix).map(key=>({key,...assetTypes[key]}));text=a=>({strong:[a.key,a.label||''].join('\n'),weak:a.group||''});render=a=>({kind:a.key,label:a.label,suffix:assetSuffix[a.key]});}
  else if(kind==='class'){rows=Object.entries(blueprintClasses).map(([key,c])=>({key,...c}));text=c=>({strong:[c.key,c.label,c.ko].join('\n'),weak:c.components.join(' ')});render=c=>({parent:c.key,ko:c.ko,base:c.base,components:c.components,placeable:c.placeable});}
  else throw Error('kind는 node, component, object, asset, class 중에서 고르세요.');
  const all=rank(rows,query,text),best=all.best??all.length,found=all.slice(0,best),shown=all.slice(0,Math.min(limit,Math.max(best,6)));
  return {kind,query,matched:found.length,shown:shown.length,...(found.length>shown.length?{more:(found.length-shown.length)+' more matched. Add words to narrow it or raise limit.'}:{}),...(shown.length>found.length?{partial:'only the first '+found.length+' match every word best; the rest are related'}:{}),...(!found.length?{hint:'Nothing matched. Try one simpler English or Korean word.'}:{}),...(kind==='component'&&shown.length>2?{hint:'Search the exact type name to get property types, defaults and ranges.'}:{}),results:shown.map(row=>render(row,shown))};
}
const suggest=(rows,wanted,text,name)=>{const words=String(wanted).replace(/([a-z])([A-Z])/g,'$1 $2');return rank(rows,words,text).slice(0,5).map(name).join(', ')||'검색 도구로 찾아보세요';};

// ---- blueprint ----
const safeId=/^[A-Za-z0-9_-]{1,100}$/;
function resolveNodeSpec(id,key){
  const rows=searchable(),wanted=String(key??'').trim(),exact=rows.find(n=>n.key===wanted);if(exact)return exact;
  const loose=rows.filter(n=>[n.key,n.title].some(t=>t.toLowerCase()===wanted.toLowerCase()));if(loose.length===1)return loose[0];
  throw Error('노드 "'+id+'": "'+wanted+'"'+(loose.length?'에 맞는 노드가 여러 개예요. 키로 고르세요: '+loose.map(n=>n.key).join(', '):' 노드가 없어요. 비슷한 노드: '+suggest(rows,wanted,nodeText,n=>n.key+' ('+n.title+')')));
}
const pinList=(node,direction,graph)=>effectivePins(node,direction,graph).map(p=>p.id+':'+typeOf(p)).join(', ')||'없음';
const examples={bool:'true',int:'3',float:'1.5',string:'"text"',vec2:'[0,1]',vec3:'[0,1,0]',color:'[1,0,0,1] (0~1)',transform:'{"position":[0,0,0],"rotation":[0,0,0],"scale":[1,1,1]}',object:'"self" 또는 오브젝트 id'};
function checkValue(where,pin,value){
  const ok=pin.array?Array.isArray(value)&&value.length<=128&&value.every(v=>pin.type==='any'||validValue(pin.type,v)):pin.type==='any'||validValue(pin.type,value);
  if(!ok)throw Error(where+': '+typeOf(pin)+' 값이 필요해요. 받은 값 '+short(value,80)+(examples[pin.type]?', 예: '+(pin.array?'['+examples[pin.type]+']':examples[pin.type]):''));
}
function findPin(graph,node,direction,name){
  const pins=effectivePins(node,direction,graph),lower=name.toLowerCase();
  return pins.find(p=>p.id===name)||(list=>list.length===1?list[0]:null)(pins.filter(p=>p.id.toLowerCase()===lower||String(p.label||'').toLowerCase()===lower));
}
function endpoint(graph,text,direction,where,eventNode){
  const at=text.indexOf('.'),id=(at<0?text:text.slice(0,at)).trim(),name=at<0?'':text.slice(at+1).trim(),node=graph.nodes.find(n=>n.id===id)||direction==='out'&&eventNode?.(id);
  if(!node)throw Error(where+': "'+id+'" 노드가 없어요. 있는 노드: '+graph.nodes.map(n=>n.id).slice(0,40).join(', '));
  if(!name){const exec=effectivePins(node,direction,graph).find(p=>p.type==='exec');if(!exec)throw Error(where+': "'+id+'"에는 실행 '+(direction==='out'?'출력':'입력')+'이 없어요. 핀을 적으세요. '+(direction==='out'?'출력':'입력')+' 핀: '+pinList(node,direction,graph));return {node:id,pin:exec.id,type:'exec'};}
  let pin=findPin(graph,node,direction,name);
  if(!pin&&name.includes('.')){ // one field of a vector or struct pin: split it, as the editor does
    const parent=name.slice(0,name.lastIndexOf('.')),whole=findPin(graph,node,direction,parent);
    if(whole&&fieldsFor(whole.type,whole.structInfo,graph.native).length){const used=graph.edges.some(e=>{const end=direction==='out'?e.from:e.to;return end.node===id&&end.pin===whole.id;});if(used)throw Error(where+': "'+id+'.'+whole.id+'" 핀이 통째로 연결돼 있어 나눌 수 없어요. breakStruct 노드를 쓰거나 기존 연결을 지우세요.');splitPin(graph,id,direction,whole.id);pin=findPin(graph,node,direction,whole.id+name.slice(name.lastIndexOf('.')));}
  }
  if(!pin)throw Error(where+': "'+id+'" ('+node.key+')에 '+(direction==='out'?'출력':'입력')+' 핀 "'+name+'"이 없어요. 있는 핀: '+pinList(node,direction,graph));
  return {node:id,pin:pin.id,type:pin.type};
}
// Inside a function its local variables win over a class variable of the same name.
function findVariable(graph,name){const locals=graph.localVariables||[];return locals.find(v=>v.name===name)||graph.variables.find(v=>v.id===name)||graph.variables.find(v=>v.name===name);}
const symbolNodes=['interfaceCall','dispatcherCall','dispatcherBind','dispatcherUnbind'];
function applySettings(root,graph,node,row,where){
  const inputs={...row.inputs},settings=nodeSettings[node.key]||{},options={...node.options};
  for(const key of ['valueType','variable','function','dispatcher','outputs'])if(row[key]!==undefined&&!own(inputs,key))inputs[key]=row[key];
  const take=key=>{const value=inputs[key];delete inputs[key];return value;};
  if(node.key==='getVariable'||node.key==='setVariable'){
    const name=own(inputs,'variable')?take('variable'):node.variableId,variable=findVariable(graph,name);
    if(!variable)throw Error(where+': 변수 "'+(name??'')+'"가 없어요. inputs.variable에 이름을 적으세요. 있는 변수: '+(graph.variables.map(v=>v.name+':'+v.type).join(', ')||'없음'));node.variableId=variable.id;
  }
  if(symbolNodes.includes(node.key)){
    const kind=node.key==='interfaceCall'?'interfaces':'dispatchers',field=kind==='interfaces'?'function':'dispatcher',list=root[kind]||[],name=own(inputs,field)?take(field):node.symbolId,d=list.find(d=>d.id===name||d.name===name);
    if(!d)throw Error(where+': "'+(name??'')+'"가 '+kind+'에 없어요. 이 블루프린트의 '+kind+':[{name:"'+(name||'AddScore')+'",inputs:["points:int"]}]로 먼저 선언하세요. 있는 이름: '+(list.map(d=>d.name).join(', ')||'없음'));node.symbolId=d.id;
  }
  if(node.key==='callFunction'||node.key==='callMacro'){
    const list=root[node.key==='callFunction'?'functions':'macros']||[],name=own(inputs,'function')?take('function'):node.definitionId,d=list.find(d=>d.id===name||d.name===name);
    if(!d)throw Error(where+': 함수 "'+(name??'')+'"가 없어요. 있는 함수: '+(list.map(d=>d.name).join(', ')||'없음'));node.definitionId=d.id;
  }
  if(own(inputs,'valueType')){const type=take('valueType');if(!own(variableTypes,type))throw Error(where+': valueType은 '+Object.keys(variableTypes).join(', ')+' 중에서 고르세요.');node.valueType=type;}
  if(row.array!==undefined)node.array=row.array===true;
  if(node.key==='sequence'&&own(inputs,'outputs')){const count=take('outputs');if(!Number.isInteger(count)||count<1||count>100)throw Error(where+': outputs는 1~100 정수예요.');node.flowOutputs=['first','second',...Array.from({length:98},(_,i)=>'then'+(i+2))].slice(0,count);}
  for(const key of Object.keys(settings))if(own(inputs,key)){const value=take(key);if(key==='tickInterval'?!(Number.isFinite(value)&&value>=0):typeof value!=='string'||!value)throw Error(where+': '+key+' 값을 확인하세요. '+settings[key]);options[key]=value;}
  if(Object.keys(options).length)node.options=options;
  if(node.key==='input'&&!node.options?.key)throw Error(where+': 어떤 키인지 inputs.key에 적으세요. 예: "Space"');
  const taken=new Map();for(const [name,value] of Object.entries(inputs)){
    const pin=findPin(graph,node,'in',name);if(pin&&taken.has(pin.id))throw Error(where+' ('+node.key+'): "'+taken.get(pin.id)+'"과 "'+name+'"은 같은 입력 '+pin.id+'이에요. 하나만 적으세요.');taken.set(pin?.id,name);
    if(!pin||pin.type==='exec')throw Error(where+' ('+node.key+'): 입력 "'+name+'"이 없어요. 넣을 수 있는 입력: '+([...effectivePins(node,'in',graph).filter(p=>p.type!=='exec').map(p=>p.id+':'+typeOf(p)),...Object.keys(settings)].join(', ')||'없음'));
    checkValue(where+'.'+pin.id,pin,value);(node.inputValues??={})[pin.id]=structuredClone(value);
  }
  if(row.title!==undefined)node.title=String(row.title).slice(0,80);
  if(row.comment!==undefined)node.comment=String(row.comment).slice(0,2000);
}
// Left to right by execution order, data nodes one column before their consumer, each connected group under the last one.
export function layoutNodes(graph,ids){
  const chosen=new Set(ids),nodes=graph.nodes.filter(n=>chosen.has(n.id));if(!nodes.length)return;
  const byId=new Map(nodes.map(n=>[n.id,n])),edges=graph.edges.filter(e=>chosen.has(e.from.node)&&chosen.has(e.to.node)),isExec=e=>effectivePins(byId.get(e.from.node),'out',graph).find(p=>p.id===e.from.pin)?.type==='exec';
  const flow=edges.filter(isExec),data=edges.filter(e=>!flow.includes(e)),column=new Map(),hasExec=new Set(flow.flatMap(e=>[e.from.node,e.to.node]));
  const depth=(id,seen)=>{if(column.has(id))return column.get(id);if(seen.has(id))return 0;seen.add(id);const value=Math.max(-1,...flow.filter(e=>e.to.node===id).map(e=>depth(e.from.node,seen)))+1;column.set(id,value);return value;};
  for(const n of nodes)if(hasExec.has(n.id)||!data.some(e=>e.from.node===n.id))depth(n.id,new Set());
  const place=(id,seen)=>{if(column.has(id))return column.get(id);if(seen.has(id))return 0;seen.add(id);const value=Math.min(...data.filter(e=>e.from.node===id).map(e=>place(e.to.node,seen)))-1;column.set(id,value);return value;};
  for(const n of nodes)place(n.id,new Set());
  const group=new Map(nodes.map(n=>[n.id,n.id])),root=id=>{while(group.get(id)!==id)id=group.get(id);return id;};for(const e of edges)group.set(root(e.from.node),root(e.to.node));
  const others=graph.nodes.filter(n=>!chosen.has(n.id)).map(n=>nodeBounds(n,graph));let top=others.length?Math.max(...others.map(b=>b.y+b.height))+70:50;
  for(const id of new Set(nodes.map(n=>root(n.id)))){
    const members=nodes.filter(n=>root(n.id)===id),first=Math.min(...members.map(n=>column.get(n.id))),last=Math.max(...members.map(n=>column.get(n.id)));let x=60,bottom=top;
    for(let c=first;c<=last;c++){const rows=members.filter(n=>column.get(n.id)===c).sort((a,b)=>hasExec.has(b.id)-hasExec.has(a.id));if(!rows.length)continue;let y=top,width=0;for(const n of rows){n.position={x:Math.min(10000,x),y:Math.min(10000,y)};const b=nodeBounds(n,graph);width=Math.max(width,b.width);y+=b.height+36;}x+=width+80;bottom=Math.max(bottom,y);}
    top=bottom+50;
  }
}
// rows: {name,type,array,value} makes or changes, {name,rename} renames, {name,remove:true} deletes with its nodes. view: the function whose local variables they are.
function declareVariables(root,rows,warnings,view){
  if(!Array.isArray(rows))throw Error((view?'locals':'variables')+'는 [{name,type,value}] 목록이에요.');
  const owner=view&&localVariableOwner(root,view);if(view&&!owner)throw Error('로컬 변수(locals)는 함수 그래프에만 있어요. view에 함수 이름을 적으세요.');
  const list=()=>owner?owner.localVariables??=[]:root.variables;
  for(const row of rows){
    const name=String(row?.name||'').trim(),where=(view?'로컬 변수 "':'변수 "')+name+'"';if(!name||name.length>80)throw Error('변수 이름을 1~80자로 적으세요.');
    const old=list().find(v=>v.name===name);
    if(row.remove===true||row.rename!==undefined){
      if(!old)throw Error(where+'가 없어요. 있는 변수: '+(list().map(v=>v.name).join(', ')||'없음'));
      if(row.remove===true){const gone=editBlueprintVariable(root,{action:'delete',id:old.id});if(gone.nodes)warnings.push(where+'와 이 변수를 쓰던 노드 '+gone.nodes+'개, 연결 '+gone.connections+'개를 지웠어요.');continue;}
      editBlueprintVariable(root,{action:'rename',id:old.id,name:row.rename});if(row.type===undefined&&row.array===undefined&&row.value===undefined)continue;
    }
    const type=row.type??old?.type;if(!own(variableTypes,type)||type==='record')throw Error(where+': type은 '+Object.keys(variableTypes).filter(t=>t!=='record').join(', ')+' 중에서 고르세요.');
    const array=row.array??(old?.container==='array'),same=old&&old.type===type&&(old.container==='array')===array;if(row.value!==undefined)checkValue(where,{type,array},row.value);
    if(!old){const made=editBlueprintVariable(root,{action:'add',view,local:!!view,name,type,array,value:row.value});if(!view&&safeId.test(name)&&![...root.variables,...(root.functions||[]).flatMap(d=>d.localVariables||[])].some(v=>v.id===name))made.variable.id=name;continue;}
    if(!same){const changed=editBlueprintVariable(root,{action:'type',id:old.id,type,array});if(changed.nodes)warnings.push(where+'의 자료형을 바꿨어요. 이 변수를 쓰던 연결 '+changed.connections+'개가 끊겼어요.');}
    if(row.value!==undefined)editBlueprintVariable(root,{action:'value',id:old.id,value:row.value});
  }
}
const parsePorts=where=>(list,label)=>(list||[]).map(text=>{const [id,type='']=String(text).split(':').map(s=>s.trim()),array=type.endsWith('[]'),base=type.replace('[]','');if(!safeId.test(id)||!own(variableTypes,base)||base==='record')throw Error(where+' '+label+': "'+text+'"를 "이름:자료형"으로 적으세요. 자료형: '+Object.keys(variableTypes).filter(t=>t!=='record').join(', '));return {id,label:id,type:base,array};});
// Signatures of functions on other objects (interfaces) and of events others can listen to (dispatchers).
function declareSymbols(root,kind,rows){
  if(!Array.isArray(rows))throw Error(kind+'는 [{name,inputs:["points:int"]}] 목록이에요.');
  for(const row of rows){const where=kind+' "'+row?.name+'"',ports=parsePorts(where);if(typeof row?.name!=='string'||!row.name.trim()||row.name.length>80)throw Error(where+': name을 1~80자로 적으세요.');if(kind==='dispatchers'&&row.outputs?.length)throw Error(where+': 디스패처에는 outputs가 없어요.');
    const list=root[kind]??=[],old=list.find(d=>d.name===row.name),next={id:old?.id||kind.slice(0,-1)+'_'+crypto.randomUUID().replaceAll('-',''),name:row.name,inputs:ports(row.inputs,'inputs'),outputs:ports(row.outputs,'outputs')};if(old)list[list.indexOf(old)]=next;else list.push(next);}
}
function declareFunctions(root,rows){
  if(!Array.isArray(rows))throw Error('functions는 [{name,inputs:["a:float"],outputs:["sum:float"]}] 목록이에요.');
  for(const row of rows){
    const where='함수 "'+row?.name+'"',ports=parsePorts(where);
    if([...(root.functions||[]),...(root.macros||[])].some(d=>d.name===row?.name)){if(row.nodes||row.connections)continue;throw Error(where+'가 이미 있어요. nodes와 connections를 함께 적어 고치세요.');}
    const made=makeDefinition(root,'function',row?.name);if(!made.ok)throw Error(where+': '+made.reason);
    const d=made.definition,[entry,exit]=d.graph.nodes;d.inputs.push(...ports(row.inputs,'inputs'));d.outputs.push(...ports(row.outputs,'outputs'));entry.id='entry';exit.id='return';d.graph.edges=[{from:{node:'entry',pin:'exec'},to:{node:'return',pin:'then'}}];
    if(row.locals!==undefined)declareVariables(root,row.locals,[],d.id);
  }
}
const viewId=(root,view)=>{if(view===undefined||view==='event')return 'event';if(view==='construction'&&root.construction)return view;const d=[...(root.functions||[]),...(root.macros||[])].find(d=>d.id===view||d.name===view);if(!d)throw Error('그래프 "'+view+'"가 없어요. 있는 그래프: '+['event',...(root.construction?['construction']:[]),...(root.functions||[]).map(d=>d.name),...(root.macros||[]).map(d=>d.name)].join(', '));return d.id;};
export function editBlueprint(root,{view,variables,functions,interfaces,dispatchers,locals,components,nodes=[],connections=[],disconnect=[],remove=[],bookmarks=[]}={}){
  const warnings=[],inserted=[],replaced=[];
  for(const [name,list] of Object.entries({nodes,connections,disconnect,remove,bookmarks}))if(!Array.isArray(list)||list.length>1000)throw Error(name+'는 1000개 이하 목록이에요.');
  if(variables!==undefined)declareVariables(root,variables,warnings);
  if(functions!==undefined)declareFunctions(root,functions);
  if(interfaces!==undefined)declareSymbols(root,'interfaces',interfaces);
  if(dispatchers!==undefined)declareSymbols(root,'dispatchers',dispatchers);
  // A function can be written with its body in the same call; all names exist by now, so bodies may call each other.
  for(const row of functions||[])if(row.nodes||row.connections){try{warnings.push(...editBlueprint(root,{view:row.name,nodes:row.nodes,connections:row.connections}).warnings||[]);}catch(error){throw Error('함수 "'+row.name+'": '+error.message);}}
  if(components!==undefined)applyComponents(root,components,'블루프린트');
  const id=viewId(root,view);if(locals!==undefined)declareVariables(root,locals,warnings,id);
  const graph=graphContext(root,id);
  for(const node of remove){if(!graph.nodes.some(n=>n.id===node))throw Error('지울 노드 "'+node+'"가 없어요. 있는 노드: '+graph.nodes.map(n=>n.id).slice(0,40).join(', '));}
  if(remove.length){const gone=new Set(remove);graph.nodes=graph.nodes.filter(n=>!gone.has(n.id));graph.edges=graph.edges.filter(e=>!gone.has(e.from.node)&&!gone.has(e.to.node));if(graph.comments?.length)graph.comments=graph.comments.map(c=>({...c,nodeIds:c.nodeIds.filter(n=>!gone.has(n))}));if(root.watches)root.watches=root.watches.filter(w=>w.view!==id||!gone.has(w.node));}
  const fresh=[],seen=new Set();
  // Event nodes need no declaration: writing "beginOverlap -> hit" is enough.
  const eventNode=key=>{if(id!=='event'||!catalog.some(n=>n.key===key&&n.kind==='event'&&!n.internal&&(key==='tick'||!own(nodeSettings,key))))return null;const node={...makeNode(key),id:key};graph.nodes.push(node);fresh.push(key);return node;};
  for(const row of nodes){
    const where='노드 "'+row?.id+'"';if(typeof row?.id!=='string'||!safeId.test(row.id))throw Error(where+': id는 영문·숫자·_·- 로 1~100자예요.');
    if(seen.has(row.id))throw Error(where+': 같은 id를 두 번 썼어요.');seen.add(row.id);
    let node=graph.nodes.find(n=>n.id===row.id);
    if(node){if(row.key!==undefined&&resolveNodeSpec(row.id,row.key).key!==node.key)throw Error(where+': 이미 '+node.key+' 노드가 쓰는 id예요. 다른 id를 쓰거나 remove에 넣으세요.');}
    else{const spec=resolveNodeSpec(row.id,row.key);node={...makeNode(spec.key),id:row.id};graph.nodes.push(node);if(!row.at)fresh.push(row.id);}
    if(row.at){if(!Array.isArray(row.at)||row.at.length!==2||!row.at.every(v=>Number.isFinite(v)&&Math.abs(v)<=10000))throw Error(where+': at은 [x,y]예요.');node.position={x:row.at[0],y:row.at[1]};}
    applySettings(root,graph,node,row,where);
  }
  const parse=text=>{const parts=String(text).split('->').map(s=>s.trim());if(parts.length!==2||parts.some(p=>!p))throw Error('연결 "'+text+'": "노드.핀 -> 노드.핀" 형식으로 적으세요.');return parts;};
  for(const text of disconnect){const [a,b]=parse(text),before=graph.edges.length,same=(end,name)=>end.node+'.'+end.pin===name;graph.edges=graph.edges.filter(e=>!(same(e.from,a)&&same(e.to,b)));if(graph.edges.length===before)throw Error('끊을 연결 "'+text+'"이 없어요. 있는 연결: '+graph.edges.slice(0,40).map(edgeText).join(', '));}
  // "a -> b -> c" chains nodes in execution order.
  const pairs=connections.flatMap(text=>{const parts=String(text).split('->').map(s=>s.trim());if(parts.length<3)return [text];const middle=parts.slice(1,-1).find(p=>p.includes('.'));if(middle)throw Error('연결 "'+text+'": 여러 노드를 이어 쓸 때 가운데에는 핀 없이 노드 이름만 적으세요("'+middle+'").');return parts.slice(1).map((p,i)=>parts[i]+' -> '+p);});
  const mine=new Set();
  for(const text of pairs){
    const where='연결 "'+text+'"',[a,b]=parse(text),from=endpoint(graph,a,'out',where,eventNode),to=endpoint(graph,b,'in',where),outKey='o:'+from.node+'.'+from.pin,inKey='i:'+to.node+'.'+to.pin;
    if(from.type==='exec'&&mine.has(outKey))throw Error(where+': 실행 출력 하나는 한 곳에만 이어져요. sequence 노드로 나누거나 차례로 이으세요.');
    if(to.type!=='exec'&&mine.has(inKey))throw Error(where+': 입력 "'+to.node+'.'+to.pin+'"에 이미 다른 값을 이었어요.');
    const old=graph.edges.filter(e=>(from.type==='exec'&&e.from.node===from.node&&e.from.pin===from.pin||to.type!=='exec'&&e.to.node===to.node&&e.to.pin===to.pin)&&!(e.from.node===from.node&&e.from.pin===from.pin&&e.to.node===to.node&&e.to.pin===to.pin));
    const result=connectAutomatic(graph,{node:from.node,pin:from.pin},{node:to.node,pin:to.pin});
    if(!result.ok)throw Error(where+': '+result.reason+' (출력 '+pinList(graph.nodes.find(n=>n.id===from.node),'out',graph)+' / 입력 '+pinList(graph.nodes.find(n=>n.id===to.node),'in',graph)+')');
    if(result.node){fresh.push(result.node.id);inserted.push(result.node.key+' for '+text);}
    if(mine.size<100000)mine.add(outKey).add(inKey);replaced.push(...old.filter(e=>edgeText(e)!=='entry.exec -> return.then'&&!graph.edges.some(x=>edgeText(x)===edgeText(e))).map(edgeText));
  }
  layoutNodes(graph,fresh);
  for(const row of bookmarks)editBookmark(root,{...row,view:id});
  if(!validBlueprint(root))throw Error('블루프린트 규칙에 맞지 않아요. 노드 설정(valueType, options)과 이름 길이를 확인하세요.');
  for(const row of graphWarnings(graph).filter(w=>seen.has(w.node)))warnings.push(row.message);
  return {view:id,nodes:graph.nodes.length,...(inserted.length?{converted:inserted}:{}),...(replaced.length?{replacedConnections:replaced}:{}),...(warnings.length?{warnings}:{})};
}
const edgeText=e=>e.from.node+'.'+e.from.pin+' -> '+e.to.node+'.'+e.to.pin;
// A node with exec input that nothing runs is the most common wiring mistake.
export function graphWarnings(graph){
  const rows=[],isEvent=n=>effectivePins(n,'in',graph).every(p=>p.type!=='exec');
  for(const n of graph.nodes){const inputs=effectivePins(n,'in',graph),exec=inputs.filter(p=>p.type==='exec');if(exec.length&&!graph.edges.some(e=>e.to.node===n.id&&exec.some(p=>p.id===e.to.pin))&&!(n.key==='functionOutput'&&inputs.length===1))rows.push({node:n.id,message:'노드 "'+n.id+'" ('+n.key+')에 실행 연결이 없어 실행되지 않아요.'});}
  if(graph.nodes.length&&!graph.nodes.some(isEvent))rows.push({node:'',message:'이벤트 노드가 없어 아무것도 실행되지 않아요. beginPlay, tick, input 중 하나로 시작하세요.'});
  return rows;
}
const variableText=v=>v.name+':'+v.type+(v.container==='array'?'[]':'')+'='+short(v.value,60);
export function describeBlueprint(root,view){
  const id=viewId(root,view),graph=graphContext(root,id);
  const nodes=graph.nodes.map(n=>{const linked=new Set(graph.edges.filter(e=>e.to.node===n.id).map(e=>e.to.pin)),values=Object.fromEntries(basePins(n,'in',graph).filter(p=>p.type!=='exec'&&!linked.has(p.id)&&!(n.splitPins||[]).includes('in:'+p.id)).map(p=>[p.id,defaultInputValue(n,p)])),variable=n.variableId&&graph.variables.find(v=>v.id===n.variableId)?.name;
    return {id:n.id,key:n.key,title:nodeTitle(n,graph),...(variable?{variable}:{}),...(symbol=>symbol?{[n.key==='interfaceCall'?'function':'dispatcher']:symbol}:{})([...(root.interfaces||[]),...(root.dispatchers||[])].find(d=>d.id===n.symbolId)?.name),...(n.options?n.options:{}),...(n.valueType?{valueType:n.valueType}:{}),...(Object.keys(values).length?{inputs:values}:{}),...(n.enabled===false?{enabled:false}:{})};});
  return {view:id==='event'?'event':view,parentClass:root.settings?.parentClass,graphs:['event',...(root.construction?['construction']:[]),...(root.functions||[]).map(d=>d.name),...(root.macros||[]).map(d=>d.name)],
    variables:root.variables.map(variableText),...(localVariableOwner(root,id)?{locals:localVariablesOf(root,id).map(variableText)}:{}),components:root.components.map(c=>c.type),...(rows=>rows.length?{bookmarks:rows.map(({name,graph,x,y})=>({name,graph,x,y}))}:{})(listBookmarks(root)),nodes,connections:graph.edges.map(edgeText),...(rows=>rows.length?{warnings:rows.map(r=>r.message)}:{})(graphWarnings(graph))};
}

// ---- scene ----
const componentText=([type,c])=>({strong:type+'\n'+c.label,weak:c.group+' '+(c.ai||'')});
// components: {Type: {property: value}} changes the first component of that type (or the component id) and adds it when missing.
function applyComponents(owner,components,where){
  if(!components||typeof components!=='object'||Array.isArray(components))throw Error(where+': components는 {"타입": {속성: 값}} 형식이에요.');
  const list=objectComponents(owner);
  for(const [name,values] of Object.entries(components)){
    let component=list.find(c=>c.id===name)||list.find(c=>c.type===name);
    if(!component){if(!own(componentDefinitions,name))throw Error(where+': "'+name+'" 컴포넌트가 없어요. 비슷한 컴포넌트: '+suggest(Object.entries(componentDefinitions),name,componentText,([type])=>type));component=addSceneComponent(owner,name);}
    if(!values||typeof values!=='object'||Array.isArray(values))throw Error(where+' '+name+': {속성: 값} 형식으로 적으세요.');
    const definition=componentDefinitions[component.type]?.properties||{};
    for(const [key,value] of Object.entries(values)){
      const p=definition[key];if(!p)throw Error(where+' '+component.type+': "'+key+'" 속성이 없어요. 있는 속성: '+Object.keys(definition).join(', '));
      const next=editComponentProperty(component.type,component.properties,key,value);
      if(!validComponentProperties(component.type,{[key]:next[key]})&&!validComponentProperties(component.type,next))throw Error(where+' '+component.type+'.'+key+': 값 '+short(value,80)+'을 쓸 수 없어요. '+short({type:p.type,min:p.min,max:p.max,choices:p.choices?.map(c=>Array.isArray(c)?c[0]:c),default:p.default},400));
      component.properties=next;
    }
    if(!validComponentProperties(component.type,component.properties))throw Error(where+' '+component.type+': 속성을 함께 쓸 수 없는 값이에요. 최소·최대처럼 짝이 되는 값을 확인하세요.');
  }
  const reason=physicsGeometryError(list);if(reason)throw Error(where+': '+reason);
}
export function findObject(objects,ref){
  const byId=objects.find(o=>o.id===ref);if(byId)return byId;const named=objects.filter(o=>o.name===ref);if(named.length===1)return named[0];
  if(named.length)throw Error('이름이 "'+ref+'"인 오브젝트가 '+named.length+'개예요. id로 고르세요: '+named.slice(0,10).map(o=>o.id).join(', '));
  throw Error('오브젝트 "'+ref+'"가 없어요. 있는 오브젝트: '+objects.slice(0,40).map(o=>o.name===o.id?o.id:o.name+' ('+o.id+')').join(', '));
}
const objectKeys=['id','name','kind','asset','parent','position','rotation','scale','visible','tags','blueprint','material','color','glow','solid','components','removeComponents'];
const isCollider=c=>/Collider(2D)?$/.test(c.type);
async function applyObject(scene,object,row,where,access,doc){
  for(const key of ['position','rotation','scale'])if(row[key]!==undefined){const value=key==='scale'&&Number.isFinite(row[key])?[row[key],row[key],row[key]]:row[key];if(!Array.isArray(value)||value.length!==3||!value.every(Number.isFinite))throw Error(where+'.'+key+': [x,y,z] 숫자 세 개로 적으세요.');object[key]=[...value];}
  if(row.name!==undefined){if(typeof row.name!=='string'||!row.name.trim()||row.name.length>200)throw Error(where+'.name을 1~200자로 적으세요.');object.name=row.name.trim();}
  if(row.visible!==undefined)object.visible=row.visible!==false;
  if(row.tags!==undefined){if(!Array.isArray(row.tags)||row.tags.length>32||!row.tags.every(t=>typeof t==='string'&&t.length<=80))throw Error(where+'.tags는 32개 이하 글자 목록이에요.');object.tags=[...row.tags];}
  if(row.parent!==undefined){if(!row.parent)delete object.parent;else{const parent=findObject(scene.objects,row.parent);if(!validParent(scene.objects,object.id,parent.id))throw Error(where+'.parent: "'+row.parent+'"를 부모로 둘 수 없어요(자기 자신이나 자식이에요).');object.parent=parent.id;}}
  if(row.blueprint!==undefined){
    if(!row.blueprint){delete object.blueprint;delete object.blueprintAsset;}
    else{const data=await access.readAsset(row.blueprint,'blueprint',where+'.blueprint');object.blueprint=data.name;object.blueprintAsset=row.blueprint;}
  }
  if(row.material){await access.readAsset(row.material,['material','materialinstance'],where+'.material');await access.placeAsset(scene,doc,row.material,object,[0,0,0]);}
  for(const [key,field] of [['color','color'],['glow','emissive']])if(row[key]!==undefined){if(!/^#[0-9a-f]{6}$/i.test(row[key]))throw Error(where+'.'+key+'는 "#rrggbb"예요.');object.materialSurface={...defaultSurface,...object.materialSurface,[field]:row[key]};}
  if(row.removeComponents!==undefined)for(const name of [].concat(row.removeComponents)){const list=objectComponents(object),component=list.find(c=>c.id===name)||list.find(c=>c.type===name);if(!component||component.type==='Transform')throw Error(where+'.removeComponents: "'+name+'"를 제거할 수 없어요. 있는 컴포넌트: '+list.map(c=>c.type).join(', '));object.components=list.filter(c=>c!==component);}
  if(row.solid!==undefined){if(row.solid!==false)throw Error(where+'.solid: 통과할 수 있는 장식일 때만 false로 적으세요. 부딪히게 하려면 components에 BoxCollider나 BoxCollider2D를 적으세요.');object.components=objectComponents(object).filter(c=>!isCollider(c));}
  if(row.components!==undefined)applyComponents(object,row.components,where);
}
export async function editScene(scene,{add=[],modify=[],remove=[],settings},access,doc){
  for(const [name,list] of Object.entries({add,modify,remove}))if(!Array.isArray(list)||list.length>1000)throw Error(name+'는 1000개 이하 목록이에요.');
  if(!add.length&&!modify.length&&!remove.length&&!settings)throw Error('add, modify, remove, settings 중 하나를 채우세요.');
  if(settings){
    if(doc.kind!=='scene'||typeof settings!=='object')throw Error('settings는 장면의 실행 설정이에요. {"rayTracedReflections":true}처럼 적으세요.');
    for(const [key,value] of Object.entries(settings)){
      if(!own(defaultRuntimeSettings,key))throw Error('settings: "'+key+'" 설정은 없어요. 쓸 수 있는 설정: '+Object.keys(defaultRuntimeSettings).join(', '));
      const runtime={...defaultRuntimeSettings,...scene.runtime,[key]:value};if(!validRuntimeSettings(runtime))throw Error('settings.'+key+': 쓸 수 없는 값이에요: '+short(value));scene.runtime=runtime;
    }
  }
  const known=(row,where,extra=[])=>{for(const key of Object.keys(row))if(![...objectKeys,...extra].includes(key))throw Error(where+': "'+key+'" 항목은 없어요. 쓸 수 있는 항목: '+[...extra,...objectKeys].join(', ')+(Object.hasOwn(componentDefinitions,key)?'. 컴포넌트는 components 안에 적으세요.':''));};
  const removed=[],added=[],changed=[],pending=[];
  if(remove.length){const ids=remove.map(ref=>findObject(scene.objects,ref)).map(o=>{if(o.locked)throw Error('"'+o.name+'"은 잠겨 있어요. 편집기에서 잠금을 푸세요.');return o.id;});for(const o of removeSceneObjects(scene.objects,ids))removed.push(o.name);}
  for(const [index,row] of add.entries()){
    const where='add['+index+']'+(row?.name||row?.id?' "'+(row.name||row.id)+'"':'');if(!row||typeof row!=='object')throw Error(where+': 오브젝트 항목이 아니에요.');known(row,where);
    if(row.id!==undefined&&(typeof row.id!=='string'||!safeId.test(row.id)||scene.objects.some(o=>o.id===row.id)))throw Error(where+': id "'+row.id+'"가 이미 있거나 쓸 수 없는 글자예요.');
    if(!row.kind&&!row.asset)throw Error(where+': kind(예: cube, sphere, plane, empty, camera, directionalLight) 또는 asset 경로를 적으세요.');
    let object;
    if(row.asset){const id=await access.placeAsset(scene,doc,row.asset,null,row.position||[0,0,0]);object=scene.objects.find(o=>o.id===id);if(row.id&&!object.prefabLink){object.id=row.id;for(const o of scene.objects)if(o.parent===id)o.parent=row.id;}else if(row.id)throw Error(where+': 프리팹에는 id를 정할 수 없어요. name을 쓰세요.');}
    else{if(!placementCatalog.some(p=>p.key===row.kind))throw Error(where+': kind "'+row.kind+'"가 없어요. 비슷한 종류: '+suggest(placementCatalog,row.kind,p=>({strong:p.key+'\n'+p.label,weak:p.category}),p=>p.key));object=createPlacedObject(row.kind,{position:[0,0,0],...(row.id?{id:row.id}:{})});scene.objects.push(object);}
    if(row.id&&row.name===undefined)object.name=row.id;pending.push([object,row,where]);added.push(object);
  }
  for(const [object,row,where] of pending){const {position,...rest}=row;await applyObject(scene,object,row.asset&&object.prefabLink?rest:{...rest,...(position?{position}:{})},where,access,doc);}
  for(const [index,row] of modify.entries()){
    const where='modify['+index+'] "'+row?.object+'"';if(!row?.object)throw Error('modify['+index+']: object에 이름이나 id를 적으세요.');known(row,where,['object']);if(row.id!==undefined||row.kind!==undefined||row.asset!==undefined)throw Error(where+': id, kind, asset은 바꿀 수 없어요. 지우고 다시 추가하세요.');
    const object=findObject(scene.objects,row.object);if(object.locked)throw Error(where+': 잠긴 오브젝트예요. 편집기에서 잠금을 푸세요.');await applyObject(scene,object,row,where,access,doc);changed.push(object);
  }
  if(doc.kind==='scene'&&!validScene(scene))throw Error('장면 규칙에 맞지 않아요. 위치는 ±1000000, 크기 축은 0이 아닌 ±10000, 이름은 200자까지예요.');
  // Shapes and sprites come with a collider; say so, or scenery silently blocks the player.
  const solid=pending.filter(([o,row])=>row.solid===undefined&&!row.asset&&!Object.keys(row.components||{}).some(type=>isCollider({type}))&&objectComponents(o).some(c=>isCollider(c)&&!c.properties?.trigger)).map(([o])=>o.name);
  return {added:added.map(o=>o.name===o.id?o.id:{id:o.id,name:o.name}),...(solid.length?{solidByDefault:solid.slice(0,8).join(', ')+(solid.length>8?' and '+(solid.length-8)+' more':'')+'. These block the player; pass solid:false for decoration.'}:{}),modified:changed.map(o=>o.name),removed,objects:scene.objects.length};
}
export function describeScene(scene,{objects,query}={}){
  const brief=o=>({id:o.id,...(o.name!==o.id?{name:o.name}:{}),kind:o.kind,...(o.parent?{parent:o.parent}:{}),position:o.position,...(o.rotation.some(Boolean)?{rotation:o.rotation}:{}),...(o.scale.some(v=>v!==1)?{scale:o.scale}:{}),...(o.visible===false?{visible:false}:{}),...(o.blueprintAsset?{blueprint:o.blueprintAsset}:{}),...(o.tags?.length?{tags:o.tags}:{}),components:(o.components||[]).map(c=>c.type).filter(t=>t!=='Transform')});
  if(objects?.length)return {objects:objects.map(ref=>{const o=findObject(scene.objects,ref);return {...brief(o),components:Object.fromEntries((o.components||[]).filter(c=>c.type!=='Transform').map(c=>{const base=componentDefaults(c.type);return [c.type,Object.fromEntries(Object.entries(c.properties||{}).filter(([k,v])=>JSON.stringify(v)!==JSON.stringify(base[k])))];}))};}),note:'components show only values that differ from the defaults'};
  const rows=query?scene.objects.filter(o=>(o.name+' '+o.kind+' '+(o.tags||[]).join(' ')).toLowerCase().includes(String(query).toLowerCase())):scene.objects;
  const settings=Object.fromEntries(Object.entries(scene.runtime||{}).filter(([k,v])=>JSON.stringify(v)!==JSON.stringify(defaultRuntimeSettings[k])));
  return {total:rows.length,...(Object.keys(settings).length?{settings}:{}),...(rows.length>200?{more:(rows.length-200)+' more; use query'}:{}),objects:rows.slice(0,200).map(brief)};
}

// ---- session commands ----
export function authoringMethods(access){
  const {project,record,documents,load,change,editGraph,placeAsset}=access;
  const read=async file=>documents().get(file)?.data??JSON.parse((await access.text(file)).replace(/^\uFEFF/,''));
  const readAsset=async(file,kinds,where)=>{if(typeof file!=='string'||![].concat(kinds).includes(assetKind(file)))throw Error(where+': '+[].concat(kinds).join('/')+' 에셋 경로를 적으세요. 받은 값: '+short(file));try{return await read(file);}catch{throw Error(where+': 파일이 없어요: '+file);}};
  const helpers={readAsset,placeAsset},rigs=access.rigs??=rigWorkspace(project);
  // A new file from bytes or text; an existing one is never replaced here.
  const newFile=async(file,extensions,bytes)=>{
    if(typeof file!=='string'||!/^(Assets|Source)\/./.test(file)||!extensions.test(file))throw Error('새 파일 경로는 Assets/ 또는 Source/로 시작하고 '+extensions.source.replace(/[\\$()]|\?:/g,'').replaceAll('|',', ')+' 중 하나로 끝나야 해요. 받은 값: '+short(file));
    if(await project().read(file).then(()=>true,()=>false))throw Error('이미 있는 파일이에요: '+file);
    await project().mkdir(path.posix.dirname(file));return project().import(path.posix.dirname(file),path.posix.basename(file),bytes);
  };
  const target=async(file,kind,create)=>{
    if(typeof file!=='string'||!file.startsWith('Assets/'))throw Error('path는 Assets/로 시작하는 프로젝트 경로예요. 예: Assets/'+(kind==='scene'?'Scenes/Level1':'Blueprints/BP_Player')+assetSuffix[kind]);
    if(!file.endsWith(assetSuffix[kind])){if(/\.[a-z]+(\.json)?$/i.test(file))throw Error('이 경로는 '+kind+' 에셋이 아니에요: '+file);file+=assetSuffix[kind];}
    const exists=documents().has(file)||await project().read(file).then(()=>true,()=>false);
    if(exists)return {file,exists};
    if(create)return {file,exists,folder:path.posix.dirname(file),name:path.posix.basename(file).slice(0,-assetSuffix[kind].length)};
    const near=(await project().files()).map(f=>f.path).filter(p=>assetKind(p)===kind).slice(0,20);throw Error('파일이 없어요: '+file+'. 새로 만들려면 create:true를 넣으세요. 있는 '+kind+': '+(near.join(', ')||'없음'));
  };
  const summary=doc=>({path:doc.path,undoSteps:doc.history.length});
  // Writes a generated physics asset over the one in use, or as a new file named after the object.
  const savePhysics=async(object,type,data,file)=>{const {kind,folder,suffix}=physicsAssets[type];if(!file){const base=(object.name||object.id).replace(/\.(glb|gltf|fbx|obj)$/i,'').replace(/[^\p{L}\p{N}_-]+/gu,'_')+suffix;let name=base;for(let n=2;documents().has(folder+'/'+name+assetSuffix[kind])||await project().read(folder+'/'+name+assetSuffix[kind]).then(()=>true,()=>false);n++)name=base+n;file=await makeFile({folder,name},kind);}change(await load(file),data);return file;};
  const makeFile=async(t,kind,parent)=>{await project().mkdir(t.folder).catch(()=>{});return (await project().create(t.folder,kind,t.name,parent)).path;};
  return {
    'ai.discover':discover,
    'ai.status':async()=>{const open=[...documents().values()].map(d=>({path:d.path,kind:d.kind,unsaved:!!d.dirty}));let rec;try{rec=record();}catch{}
      if(!rec)return {project:null,next:'No project is open. Ask the person to open one in the editor.'};const files=await project().files(),counts={};for(const f of files)if(f.kind!=='folder'){const kind=assetKind(f.path);counts[kind]=(counts[kind]||0)+1;}
      return {project:rec.manifest.name,startupScene:rec.manifest.startupScene,gameConfig:rec.manifest.gameConfig||null,openDocuments:open,assets:counts};},
    'ai.graphRead':async({path:file,view,compare})=>{const t=await target(file,'blueprint'),doc=await load(t.file);if(compare!==undefined)return access.compare({path:doc.path,against:compare});return editGraph(doc,root=>({path:doc.path,...describeBlueprint(root,view)}),{apply:false});},
    'ai.graphWrite':async({path:file,create=false,parent='Actor',...edit})=>{
      const t=await target(file,'blueprint',create);if(!t.exists){
        if(!own(blueprintClasses,parent)&&!String(parent).endsWith(assetSuffix.blueprint))throw Error('parent는 '+Object.keys(blueprintClasses).join(', ')+' 또는 블루프린트 경로예요.');
        const starter=root=>{const used=new Set([...(edit.nodes||[]).map(n=>n?.id),...(edit.connections||[]).flatMap(c=>String(c).split('->').map(s=>s.trim().split('.')[0]))]);root.nodes=root.nodes.filter(n=>used.has(n.id));return root;};
        editBlueprint(starter(createAsset('blueprint',t.name,parent)),edit); // refuse a bad graph before any file exists
        const doc=await load(await makeFile(t,'blueprint',parent)),result=await editGraph(doc,root=>editBlueprint(starter(root),edit));return {created:true,...summary(doc),...result};
      }
      const doc=await load(t.file),result=await editGraph(doc,root=>editBlueprint(root,edit));return {...summary(doc),...result};
    },
    'ai.sceneRead':async({path:file,...options})=>{const prefab=String(file).endsWith(assetSuffix.prefab),t=await target(file??record().manifest.startupScene,prefab?'prefab':'scene'),doc=await load(t.file);return {path:doc.path,...describeScene(doc.data,options)};},
    'ai.sceneWrite':async({path:file,create=false,...edit})=>{
      const prefab=String(file).endsWith(assetSuffix.prefab),t=await target(file??record().manifest.startupScene,prefab?'prefab':'scene',create);
      if(!t.exists)await editScene(createAsset('scene',t.name),edit,helpers,{kind:'scene',path:t.file});
      const doc=await load(t.exists?t.file:await makeFile(t,'scene')),next=structuredClone(doc.data),result=await editScene(next,edit,helpers,doc);change(doc,next);
      return {...(t.exists?{}:{created:true}),...summary(doc),...result};
    },
    'ai.widgetRead':async({path:file})=>{const t=await target(file,'widget'),doc=await load(t.file);return {path:doc.path,...describeWidget(doc.data)};},
    'ai.widgetWrite':async({path:file,create=false,...edit})=>{
      const t=await target(file,'widget',create);if(!t.exists)editWidget({...createAsset('widget',t.name),scaleMode:'scale'},edit);
      const doc=await load(t.exists?t.file:await makeFile(t,'widget')),next=structuredClone(doc.data);if(!t.exists)next.scaleMode='scale';const result=editWidget(next,edit);change(doc,next);return {...(t.exists?{}:{created:true}),...summary(doc),...result};
    },
    'ai.fileCreate':async({path:file,text})=>{if(typeof text!=='string')throw Error('text에 파일 내용을 적으세요.');await newFile(file,/\.(?:svg|h|hpp|cpp|hlsl|csv|txt|md)$/i,Buffer.from(text));return {path:file,created:true};},
    'ai.soundWrite':async({path:file,sound})=>{
      const {bytes,seconds}=synthesizeSound(sound);if(!/\.wav$/i.test(String(file)))throw Error('path는 Assets/Audio/Jump.wav처럼 .wav로 끝나는 경로예요.');
      const exists=typeof file==='string'&&await project().read(file).then(r=>r.file,()=>null);if(exists)await fs.writeFile(exists,bytes);else await newFile(file,/\.wav$/i,Buffer.from(bytes));return {path:file,seconds:Math.round(seconds*100)/100,...(exists?{replaced:true}:{created:true})};
    },
    // Everything about visual effects in one command: how to write one, the templates, reading one back, writing one.
    'ai.effect':async({path:file,effect,template,create=false})=>{
      if(template!==undefined&&!own(effectTemplates,template))throw Error('견본은 '+Object.keys(effectTemplates).join(', ')+' 중 하나예요.');
      if(file===undefined){if(effect!==undefined)throw Error('path에 저장할 경로를 적으세요. 예: Assets/Effects/Fire'+assetSuffix.vfx);return template?{template,effect:effectTemplates[template].effect}:{...effectCatalog(),templates:Object.fromEntries(Object.entries(effectTemplates).map(([k,t])=>[k,t.en])),place:'component VisualEffect {effect:path}; nodes vfxPlay, vfxStop, vfxBurst, vfxSetNumber, vfxSetVector, vfxSetColor, vfxSpawn, vfxState; event onVfxFinished'};}
      const source=effect??(template&&effectTemplates[template].effect);if(!source){const t=await target(file,'vfx'),doc=await load(t.file);return {path:doc.path,effect:describeEffect(doc.data)};}
      const {data,errors}=normalizeEffect(source);if(errors.length)throw Error('이펙트를 저장하지 않았어요. 고칠 곳:\n'+effectErrorText(errors));
      const t=await target(file,'vfx',create);data.name||=path.posix.basename(t.file).slice(0,-assetSuffix.vfx.length);const doc=await load(t.exists?t.file:await makeFile(t,'vfx'));change(doc,data);
      return {...(t.exists?{}:{created:true}),...summary(doc),emitters:data.emitters.map(e=>({name:e.name,modules:e.spawn.length+e.initialize.length+e.update.length+e.output.length}))};
    },
    // One command that makes an object fall limp, break or bend: component, missing parts, a try on the real mesh, optional asset.
    'ai.physics':async({path:file,object:wanted,make,properties={},save=false})=>{
      const type=physicsTypes[make];if(!type)throw Error('make는 '+Object.keys(physicsTypes).join(', ')+' 중 하나예요.');const t=await target(file??record().manifest.startupScene,'scene'),doc=await load(t.file),next=structuredClone(doc.data);
      await editScene(next,{modify:[{object:wanted,components:{[type]:properties}}]},helpers,doc);const object=next.objects.find(o=>o.id===wanted||o.name===wanted),made=await makePhysics(project(),object,type,async f=>(await load(f)).data),notes=completeObject(object,type,made);
      const component=object.components.find(c=>c.type===type);if(save&&physicsAssets[type]){component.properties.asset=await savePhysics(object,type,made.data,component.properties.asset);}
      change(doc,next);return {...summary(doc),object:object.id,component:type,properties:component.properties,...made.summary,...(notes.length?{notes}:{}),check:'hbengine_play with this object in watch, then read '+({Ragdoll:'ragdoll',Destructible:'destruction',SoftBody:'softBody'})[type]};
    },
    // The button of the details panel: saves what the component generates as an asset and uses it.
    'physics.asset':async({path:file,id,component:componentId})=>{
      const doc=await load(file),next=structuredClone(doc.data),object=next.objects?.find(o=>o.id===id);if(!object)throw Error('장면에서 오브젝트를 고르세요.');const component=object.components.find(c=>c.id===componentId);if(!physicsAssets[component?.type])throw Error('래그돌이나 부서지는 물체 컴포넌트를 고르세요.');
      const old=component.properties.asset;component.properties.asset='';const made=await makePhysics(project(),object,component.type,async()=>null);component.properties.asset=await savePhysics(object,component.type,made.data,old);change(doc,next);return access.response(doc);
    },
    // Control rigs in one command: how they work, one made from a model, read, written, animated by poses, baked, read back.
    'ai.rig':async({path:file,auto,rig:given,create=false,animation,read:wanted})=>{
      if(file===undefined)return rigCatalog();
      const made=typeof auto==='string'?{model:auto}:auto,t=await target(file,'controlrig',create||!!made||!!given),result={};let data=t.exists?(await load(t.file)).data:null;
      if(made||given){
        if(made){const {group}=await rigs.model(made.model),r=autoControlRig(group,{name:made.name||path.posix.basename(t.file).slice(0,-assetSuffix.controlrig.length),model:made.model,fingers:made.fingers!==false});data=r.data;Object.assign(result,{type:r.type,parts:r.parts,...(r.notes.length?{notes:r.notes}:{})});}
        else data={version:1,name:path.posix.basename(t.file).slice(0,-assetSuffix.controlrig.length),model:'',...given};
        await rigs.rig(data);const doc=await load(t.exists?t.file:await makeFile(t,'controlrig'));change(doc,data);Object.assign(result,{...(t.exists?{}:{created:true}),...summary(doc),controls:data.controls.map(c=>c.name),nodes:data.nodes.length});if(!animation&&!wanted)return result;
      }else if(!animation&&!wanted)return {path:t.file,...describeRig(data)};
      const solver=await rigs.rig(data);let sequence=null;result.path=t.file;
      if(animation){
        const a=animation,s=await target(a.sequence||t.file.replace(/\.hbcontrolrig\.json$/,'')+'_'+(a.name||'Anim'),'sequenceasset',true),name=path.posix.basename(s.file).slice(0,-assetSuffix.sequenceasset.length),old=s.exists&&!a.replace?structuredClone((await load(s.file)).data):null;
        if(a.from){const {animations}=await rigs.model(data.model);let clip=animations.find(c=>c.name===a.from);if(!clip&&String(a.from).endsWith(assetSuffix.skeletalclip))clip=THREE.AnimationClip.parse(await readAsset(a.from,'skeletalclip','animation.from'));if(!clip)throw Error('animation.from: 모델에 없는 클립이에요: '+a.from+'. 있는 클립: '+(animations.map(c=>c.name).join(', ')||'없음'));const r=clipToControls(solver,clip,{name,fps:a.fps||30,tolerance:a.tolerance??1});sequence=r.sequence;result.backwardErrorMm=Math.round(r.error*1e6)/1e3;}
        else{sequence=old||controlSequence(name,{length:1});if(!a.keys&&!old)throw Error('animation.keys에 [{time, pose}]를 적거나 from에 클립 이름을 적으세요.');}
        for(const [k,ok] of [['length',v=>v>0&&v<=600],['fps',v=>Number.isInteger(v)&&v>=1&&v<=240]])if(a[k]!==undefined){if(!ok(a[k]))throw Error('animation.'+k+' 값을 확인하세요.');sequence[k]=a[k];}if(a.length===undefined&&!old&&!a.from&&a.keys)sequence.length=Math.max(.1,...a.keys.map(k=>Number(k?.time)||0));if(a.loop!==undefined)sequence.loop=a.loop===true;
        if(sequence.tracks.some(x=>x.keys.some(k=>k.time>sequence.length)))throw Error('animation.length보다 뒤에 있는 키가 있어요. 길이를 늘려 주세요.');if(a.keys)writePoses(solver,sequence,a.keys,{interpolation:a.interpolation});
        const doc=await load(s.exists?s.file:await makeFile(s,'sequenceasset'));change(doc,sequence);sequence=doc.data;result.sequence=doc.path;result.keys=sequence.tracks.reduce((n,x)=>n+x.keys.length,0);result.length=sequence.length;
        if(a.clip){const c=await target(a.clip===true?s.file.replace(assetSuffix.sequenceasset,''):a.clip,'skeletalclip',true),baked=bakeRigClip(solver,sequence,{name:path.posix.basename(c.file).slice(0,-assetSuffix.skeletalclip.length)}),out=await load(c.exists?c.file:await makeFile(c,'skeletalclip'));change(out,baked.clip);result.clip=out.path;result.worstReachErrorMm=Math.round(baked.error*1e4)/10;}
        if(!wanted&&a.keys)result.poses=readRig(solver,{sequence,times:[...new Set(a.keys.map(k=>k.time))].slice(0,24)});
      }
      if(wanted){if(wanted.sequence&&!sequence)sequence=await readAsset(wanted.sequence,'sequenceasset','read.sequence');result.poses=readRig(solver,{sequence,times:wanted.times,controls:wanted.controls,bones:wanted.bones});}
      return result;
    },
    // What a picture of a rig needs: the model and the control values at each time.
    'ai.rigPicture':async({path:file,sequence,times=[0]})=>{const data=(await load((await target(file,'controlrig')).file)).data,solver=await rigs.rig(data),keys=sequence?await readAsset(sequence,'sequenceasset','sequence'):null;const box=new THREE.Box3();for(let i=0;i<solver.bones.length;i++)box.expandByPoint(solver.bones[i].restG.p);return {model:data.model,size:box.getSize(new THREE.Vector3()).toArray(),center:box.getCenter(new THREE.Vector3()).toArray(),poses:times.map(t=>keys?rigValuesAt(solver,keys,t):[])};},
    // One call fills a street, a plaza or a battlefield: the crowd object, its settings and, when given, its behaviour asset.
    'ai.crowd':async({scene,name='Crowd',position,behavior,...properties})=>{
      const known=componentDefinitions.Crowd.properties;if(!Object.keys(properties).length&&behavior===undefined&&position===undefined)return {about:componentDefinitions.Crowd.ai,properties:Object.fromEntries(Object.entries(known).map(([k,f])=>[k,{default:f.default??f.value,...(f.choices?{choices:f.choices.map(c=>c[0])}:{})}])),behavior:{format:"{path:'Assets/AI/Name.hbcrowd.json',start,states:[{name,move,speed:[min,max],clip,next:[{to,when,after:[min,max],distance,chance}]}]}",moves:crowdMoves,conditions:{...crowdConditions,'signal:NAME':'node crowdSignal was called with NAME'},example:crowdPresets.wander},spots:componentDefinitions.CrowdSpot.ai,nodes:featureNodes().filter(n=>n.feature==='crowd').map(n=>n.key)};
      for(const key of Object.keys(properties))if(!own(known,key))throw Error('군중에 "'+key+'" 설정은 없어요. 쓸 수 있는 설정: '+Object.keys(known).join(', '));
      if(behavior&&typeof behavior==='object'){const {path:file,...rest}=behavior,data={version:1,name:path.posix.basename(String(file)).slice(0,-crowdSuffix.length)||'Crowd',...rest},wrong=crowdBehaviorError(data);if(wrong)throw Error('군중 행동을 저장하지 않았어요. '+wrong);const t=await target(file,'crowd',true),doc=await load(t.exists?t.file:await makeFile(t,'crowd'));change(doc,data);behavior=t.file;}
      if(behavior!==undefined)properties.behavior=behavior;const t=await target(scene??record().manifest.startupScene,'scene'),doc=await load(t.file),next=structuredClone(doc.data),found=next.objects.find(o=>o.id===name||o.name===name),old=found?.components?.find(c=>c.type==='Crowd');
      const problem=crowdSetupError({...componentDefaults('Crowd'),...old?.properties,...properties});if(problem)throw Error(problem);
      const row={...(position?{position}:{}),components:{Crowd:properties}},result=await editScene(next,found?{modify:[{object:found.id,...row}]}:{add:[{kind:'empty',name,...row}]},helpers,doc);change(doc,next);return {...summary(doc),...result,crowd:found?.id||next.objects.at(-1).id};
    },
    // Procedural placement in one command: write a graph (or take a ready-made one with own assets), put it in a level, count, bake.
    'ai.placement':async({path:file,graph,template,assets,create=true,place,bake})=>{
      if(template!==undefined&&!own(placementTemplates,template))throw Error('견본은 '+Object.keys(placementTemplates).join(', ')+' 중 하나예요.');const sample=placementTemplates[template];
      if(file===undefined&&!bake&&!place){if(graph!==undefined||assets)throw Error('path에 저장할 경로를 적으세요. 예: Assets/Placement/Forest'+assetSuffix.placement);return sample?{template,...sample}:{...placementNodeCatalog(),templates:Object.fromEntries(Object.entries(placementTemplates).map(([k,t])=>[k,t.ai])),place:'component ProceduralPlacement {placement:path, size:[x,y,z] metres, seed, parameters:[{name,value}]}'};}
      const out={};
      if(file!==undefined){
        const known=await project().read(String(file).endsWith(assetSuffix.placement)?file:file+assetSuffix.placement).then(()=>true,()=>documents().has(file)),source=structuredClone(graph??sample?.graph);
        if(!source&&!assets){const t=await target(file,'placement'),doc=await load(t.file);Object.assign(out,{path:doc.path,...(place||bake?{}:{graph:describePlacement(doc.data)})});}
        else{const from=source||(known?structuredClone((await load((await target(file,'placement')).file)).data):null);if(!from)throw Error('graph 또는 template을 적으세요.');const first=normalizePlacement(from);if(first.errors.length)throw Error('배치 그래프를 저장하지 않았어요. 고칠 곳:\n'+placementErrorText(first.errors));
          for(const [name,list] of Object.entries(assets||{})){const nodes=first.data.nodes.filter(n=>n.op==='place'&&(n.name===name||n.id===name));if(!nodes.length)throw Error('assets의 "'+name+'"에 맞는 놓기 노드가 없어요. 쓸 수 있는 이름: '+first.data.nodes.filter(n=>n.op==='place').map(n=>n.name||n.id).join(', '));for(const n of nodes)n.items=structuredClone(Array.isArray(list)?list:[list]);}
          const {data,errors}=normalizePlacement(first.data);if(errors.length)throw Error('배치 그래프를 저장하지 않았어요. 고칠 곳:\n'+placementErrorText(errors));for(const asset of assetReferences(data,'x'+assetSuffix.placement))if(!documents().has(asset)&&!await project().read(asset).then(()=>true,()=>false))throw Error('에셋이 없어요: '+asset);
          const t=await target(file,'placement',create);data.name||=path.posix.basename(t.file).slice(0,-assetSuffix.placement.length);const doc=await load(t.exists?t.file:await makeFile(t,'placement'));change(doc,data);Object.assign(out,{...(t.exists?{}:{created:true}),...summary(doc)});}}
      const level=await load(place?.scene??bake?.scene??record().manifest.startupScene);let id;
      if(place){const {object,position=[0,0,0],rotation=[0,0,0],size=sample?.size||[100,200,100],seed=1,parameters=[],spline,name}=place,next=structuredClone(level.data);let row=object&&next.objects.find(o=>o.id===object||o.name===object);if(object&&!row)throw Error('오브젝트가 없어요: '+object);
        if(!row){if(!out.path)throw Error('놓을 배치 그래프의 path를 적으세요.');row=createPlacedObject('empty',{position});row.name=name||path.posix.basename(out.path).split('.')[0];next.objects.push(row);}else if(place.position)row.position=position;if(place.rotation||!object)row.rotation=rotation;
        let part=row.components.find(c=>c.type==='ProceduralPlacement');const isNew=!part;part??=addSceneComponent(row,'ProceduralPlacement');Object.assign(part.properties,{enabled:true,...(out.path?{placement:out.path}:{}),...(isNew||place.size?{size}:{}),...(isNew||place.seed!==undefined?{seed}:{}),...(isNew||place.parameters?{parameters:Array.isArray(parameters)?parameters:Object.entries(parameters).map(([name,value])=>({name,value}))}:{})});
        const road=spline||(isNew&&sample?.spline?[[-size[0]*.45,0,0],[0,0,size[2]*.08],[size[0]*.45,0,0]]:null);if(road){const s=row.components.find(c=>c.type==='Spline')||addSceneComponent(row,'Spline');s.properties.points=road;}
        if(!validScene(next))throw Error('place의 값을 확인하세요: position, rotation, size, spline은 숫자 [x,y,z]예요.');change(level,next);id=row.id;}
      const wanted=bake?.object??id;if(bake){const row=level.data.objects.find(o=>o.id===wanted||o.name===wanted);if(!row)throw Error('구울 배치 오브젝트를 bake.object에 적으세요.');const done=await access.bakePlacement({path:level.path,id:row.id,instances:bake.instances!==false});return {...out,scene:level.path,object:row.id,baked:done.baked,counts:done.counts};}
      const made=await access.placements(level),rows=made.filter(p=>id?p.id===id:!out.path||level.data.objects.find(o=>o.id===p.id)?.components.some(c=>c.properties?.placement===out.path)).map(p=>{const o=level.data.objects.find(o=>o.id===p.id);return {object:p.id,name:p.name,position:o.position,size:o.components.find(c=>c.type==='ProceduralPlacement').properties.size,total:p.total,counts:p.counts,objects:p.rows.length,ms:p.ms,...(p.error?{error:p.error}:p.total?{}:{hint:'아무것도 놓이지 않았어요. 영역(size, position)이 땅과 겹치는지, 경사·레이어·제외 조건이 너무 좁지 않은지 확인하세요.'})};});
      return {...out,scene:level.path,placements:rows};
    },
    'ai.validate':async({path:only}={})=>{
      const files=(await project().files()).filter(f=>f.kind!=='folder').map(f=>f.path),known=new Set(files),issues=[];let checked=0;
      const add=(level,file,message,node)=>{issues.push({level,path:file,...(node?{node}:{}),message});};
      if(only&&!known.has(only))throw Error('파일이 없어요: '+only);
      const resolver=createBlueprintResolver(read,access.text);
      for(const file of only?[only]:files){
        const kind=assetKind(file);if(!own(assetSuffix,kind))continue;checked++;let data;
        try{data=await read(file);}catch(error){add('error',file,'읽지 못했어요: '+error.message);continue;}
        if(!validAsset(kind,data)){add('error',file,assetValidationError(kind,data));continue;}
        for(const reference of assetReferences(data,file))if(!known.has(reference.split('#')[0])&&!await project().read(reference.split('#')[0]).then(()=>true,()=>false))add('error',file,'없는 에셋을 가리켜요: '+reference);
        if(kind==='blueprint'){try{await resolver(file);}catch(error){add('error',file,error.message);continue;}for(const view of ['event',...(data.functions||[]).map(d=>d.id)])for(const row of graphWarnings(graphContext(data,view)))if(row.node)add('warning',file,row.message,row.node);}
        if(['blueprint','scene','prefab'].includes(kind))for(const key of pluginNamesIn(data))if(!catalog.some(n=>n.key===key)&&!own(componentDefinitions,key))add('error',file,missingPluginMessage(key));
        if(kind==='scene'&&!data.objects.some(o=>o.components?.some(c=>c.type==='Camera'&&c.properties?.enabled!==false)))add('warning',file,'카메라가 없어 기본 시점으로 보여요.');
      }
      const manifest=record().manifest;for(const file of [manifest.startupScene,manifest.startupBlueprint,manifest.gameConfig])if(file&&!known.has(file))add('error',path.basename(record().file),'시작 에셋이 없어요: '+file);
      const errors=issues.filter(i=>i.level==='error').length;issues.sort((a,b)=>(a.level!=='error')-(b.level!=='error'));
      return {ok:!errors,checked,errors,warnings:issues.length-errors,issues:issues.slice(0,100),...(issues.length>100?{more:issues.length-100}:{})};
    },
    // What a play test needs: the project file and every unsaved document, so the test runs the edits without saving them.
    'ai.playSource':()=>({file:record().file,startupScene:record().manifest.startupScene,overlay:Object.fromEntries([...documents().values()].filter(d=>d.dirty).map(d=>[d.path,d.kind==='text'?d.data:JSON.stringify(access.source(d))]))}),
  };
}
