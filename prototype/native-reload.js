import {validNative,nativeMember} from './native-model.js';
import {validValue,defaultsFor,validBlueprint,allGraphContexts} from './blueprint-model.js';
import {nativeRecordDefault,nativeRecordDefinition,validNativeRecordPin} from './native-records.js';
import {nativeEnumDefinition,validNativeEnumPin} from './native-enums.js';
import {installNativeLifecycle} from './native-lifecycle.js';
import {resetNativePlans} from './native-tick-batch.js';
import {touchComponents} from './object-revision.js';
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const typeName=p=>(p.structName||p.enumName||p.type)+(p.array?'[]':'');
const defaultOf=(metadata,pin)=>pin.value!==undefined?structuredClone(pin.value):pin.array?[]:pin.type==='record'?nativeRecordDefault(metadata,pin):structuredClone(defaultsFor(pin.type));
const fits=(metadata,p,v)=>validNativeEnumPin(metadata,p,v,{runtime:true})&&(p.type==='record'?validNativeRecordPin(metadata,p,v,{runtime:true}):p.array?Array.isArray(v)&&v.length<=100000&&v.every(v=>validValue(p.type,v)):validValue(p.type,v));
// One value of the old layout as the new type: by field name in structs, by entry name in enums. undefined = no mapping.
function convert(before,after,from,to,value){
 if(from.array!==to.array){if(to.array){const one=convert(before,after,{...from,array:false},{...to,array:false},value);return one===undefined?undefined:[one];}return undefined;}
 if(to.array){const rows=value.map(v=>convert(before,after,{...from,array:false},{...to,array:false},v));return rows.includes(undefined)?undefined:rows;}
 if(from.type==='record'&&to.type==='record'){
  const old=nativeRecordDefinition(before,from),next=nativeRecordDefinition(after,to);if(!old||!next)return undefined;
  return Object.fromEntries(next.fields.map(field=>{const was=old.fields.find(f=>f.name===field.name);if(!was||!Object.hasOwn(value,field.name))return [field.name,defaultOf(after,field)];const result=convert(before,after,was,field,value[field.name]);return [field.name,result===undefined?defaultOf(after,field):result];}));
 }
 if(from.type==='record'||to.type==='record')return undefined;
 if(from.enumName&&to.enumName){const old=nativeEnumDefinition(before,from),next=nativeEnumDefinition(after,to),entry=old?.entries.find(e=>e.value===value),match=entry&&next?.entries.find(e=>e.name===entry.name);return match?match.value:next?.entries.some(e=>e.value===value)?value:undefined;}
 if(from.type===to.type)return structuredClone(value);
 const number=v=>to.type==='int'?(Number.isFinite(v)&&Math.abs(v)<=2147483647?Math.trunc(v):undefined):Number.isFinite(v)?Math.fround(v):undefined;
 if(['int','float'].includes(to.type)){if(['int','float'].includes(from.type))return number(value);if(from.type==='bool')return value?1:0;if(from.type==='string'&&value.trim()!=='')return number(Number(value));return undefined;}
 if(to.type==='bool'&&['int','float'].includes(from.type))return value!==0;
 if(to.type==='string'&&['int','float','bool'].includes(from.type))return String(value);
 if(['vec3','color'].includes(to.type)&&['vec3','color'].includes(from.type))return structuredClone(value);
 return undefined;
}
const stripped=root=>{const plain=graph=>{const drop=new Set(graph.nodes.filter(n=>n.runtimeLifecycle).map(n=>n.id));return drop.size?{...graph,nodes:graph.nodes.filter(n=>!drop.has(n.id)),edges:graph.edges.filter(e=>!drop.has(e.from.node)&&!drop.has(e.to.node))}:graph;};return {...plain(root),...(root.construction?{construction:plain(root.construction)}:{})};};
// Blueprint variables typed with a C++ struct or enum follow its new layout too.
const cppVariable=v=>v.type==='record'||!!v.enumName;
function moveVariable(before,after,variable,value){const pin={...variable,array:variable.container==='array',value:undefined},next=convert(before,after,pin,pin,value);return next===undefined?defaultOf(after,pin):next;}
// Which blueprint node keeps the running game from taking the new module, in words that say what to do.
function checkBlueprint(root,before,after,path){
 const next={...stripped(root),native:after,variables:root.variables.map(v=>cppVariable(v)&&(v.enumName?nativeEnumDefinition(after,v):nativeRecordDefinition(after,v))?{...v,value:moveVariable(before,after,v,v.value)}:v)},where=path||root.name||'블루프린트';
 for(const g of allGraphContexts(next))for(const n of g.nodes){
  if(!n.nativeId)continue;const old=nativeMember({native:before},n),now=nativeMember({native:after},n);
  if(old.c&&!now.c)throw Error(where+'의 노드가 C++ 클래스 '+old.c.name+'를 써요. 클래스 이름을 되돌리거나, 플레이를 멈추고 블루프린트를 새 클래스로 바꾼 뒤 다시 실행하세요.');
  if((old.f||old.p)&&!now.f&&!now.p)throw Error(where+'의 노드가 사라진 '+n.nativeId+'을(를) 써요. C++에 되돌리거나, 플레이를 멈추고 그 노드를 바꾼 뒤 다시 실행하세요.');
 }
 if(!validBlueprint(next,{resolved:!!next.inheritance})){
  const signature=f=>JSON.stringify([f.static,f.pure,f.event,f.inputs.map(p=>[p.id,typeName(p)]),f.outputs.map(p=>[p.id,typeName(p)])]);
  const used=new Set(allGraphContexts(next).flatMap(g=>g.nodes.filter(n=>n.nativeId).map(n=>n.nativeId))),changed=[...used].filter(id=>{const old=nativeMember({native:before},{nativeId:id}),now=nativeMember({native:after},{nativeId:id});return old.f&&now.f&&signature(old.f)!==signature(now.f)||old.p&&now.p&&typeName(old.p)!==typeName(now.p);});
  throw Error(where+'의 노드·변수가 바뀐 C++ 선언과 맞지 않아요'+(changed.length?': '+changed.join(', '):'')+'. 플레이를 멈추고 블루프린트의 연결을 고친 뒤 다시 실행하세요.');
 }
}
// Reflected values of the running objects, by name, in the new module's layout. Private C++ storage cannot cross modules.
// Nothing is changed here: a refused reload leaves the old module and every object as they were.
export function nativeReloadPlan(before,after,objects,{roots=[],warnings=[]}={}){
 if(!validNative(before,validValue)||!validNative(after,validValue))throw Error('재적용 C++ 메타데이터 오류');
 const classes=new Map(after.classes.map(c=>[c.name,c])),used=objects.filter(o=>o.nativeClass&&before.classes.some(c=>c.name===o.nativeClass)),warn=text=>{if(!warnings.includes(text))warnings.push(text);};
 for(const object of used){const old=before.classes.find(c=>c.name===object.nativeClass),next=classes.get(object.nativeClass);
  if(!next)throw Error("실행 중인 '"+(object.name||object.id)+"'이(가) C++ 클래스 "+old.name+'를 써요. 클래스 이름을 되돌리거나, 플레이를 멈추고 블루프린트의 부모 클래스를 새 이름으로 바꾼 뒤 다시 실행하세요.');
  if(next.base!==old.base)throw Error('실행 중인 클래스의 부모를 바꿀 수 없어요: '+old.name+' ('+old.base+' → '+next.base+'). 부모를 되돌리거나 플레이를 멈추고 다시 실행하세요.');
 }
 for(const {root,path} of roots)checkBlueprint(root,before,after,path);
 return used.map(object=>{
  const old=before.classes.find(c=>c.name===object.nativeClass),next=classes.get(object.nativeClass),values=object.nativeProperties||{},properties={};
  for(const p of next.properties){
   const was=old.properties.find(q=>q.name===p.name),fresh=defaultOf(after,p),has=was&&Object.hasOwn(values,p.name);let value=fresh;
   // A value nobody changed follows an edited default; a played value stays.
   if(has&&!(same(values[p.name],defaultOf(before,was))&&!same(defaultOf(before,was),fresh))){value=convert(before,after,was,p,values[p.name]);
    if(value===undefined||!fits(after,p,value)){value=fresh;warn(next.name+'.'+p.name+': '+typeName(was)+' 값을 '+typeName(p)+'(으)로 옮길 수 없어 기본값을 썼어요.');}}
   if(!fits(after,p,value))throw Error('공개 실행 값이 새 클래스와 맞지 않아요: '+next.name+'.'+p.name);
   Object.defineProperty(properties,p.name,{value,writable:true,configurable:true,enumerable:true});
  }
  for(const q of old.properties)if(!next.properties.some(p=>p.name===q.name)&&Object.hasOwn(values,q.name))warn(next.name+'.'+q.name+': 사라진 속성의 값은 버렸어요. 이름만 바꿨다면 새 이름은 기본값으로 시작해요.');
  return {object,properties};
 });
}
// Puts a planned module into the running world. Object ids, components, blueprint variables, timers and waiting nodes stay.
export function applyNativeReload(vm,before,native,changes,bindings,catalogRoots=[]){
 for(const {object,properties} of changes)object.nativeProperties=properties;
 const metadata=vm.nativeMetadataSnapshot(native);
 // Spawn catalog roots stay plain: each new actor makes its own runtime copy from them.
 for(const root of catalogRoots){for(const v of root.variables)if(cppVariable(v))v.value=moveVariable(before,native,v,v.value);root.native=native;}
 for(const {root,self,variables} of bindings){
  const plain=stripped(root);
  if(plain.nodes!==root.nodes){root.nodes=plain.nodes;root.edges=plain.edges;}if(root.construction&&plain.construction.nodes!==root.construction.nodes){root.construction.nodes=plain.construction.nodes;root.construction.edges=plain.construction.edges;}
  for(const variable of root.variables)if(cppVariable(variable)){variable.value=moveVariable(before,metadata,variable,variable.value);if(variables?.has(variable.id))variables.set(variable.id,moveVariable(before,metadata,variable,variables.get(variable.id)));}
  root.native=metadata;installNativeLifecycle(root,(self&&vm.object(self)?.nativeClass)||root.settings?.parentClass);
 }
 resetNativePlans();for(const {object} of changes)touchComponents(object);
 return metadata;
}
