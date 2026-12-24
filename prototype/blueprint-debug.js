// What a paused blueprint node shows: where it is, its input pins, watched pins, variables and the objects sharing the class.
import {basePins,blueprintGraphView,defaultInputValue,fieldsFor,graphContext,localVariablesOf,nodeTitle} from './blueprint-model.js';

export const debugValue=value=>{
 if(value===undefined)return '미실행';
 if(typeof value==='string')return value.slice(0,256);
 if(value===null||typeof value!=='object')return String(value);
 if(Array.isArray(value))return '['+value.slice(0,8).map(item=>item!==null&&typeof item==='object'?'…':String(item).slice(0,32)).join(', ')+(value.length>8?', …':'')+']';
 return '{'+Object.keys(value).slice(0,8).map(key=>key.slice(0,24)).join(', ')+'}';
};
export function nodeLocation(vm,node,frame){
 const {b,g}=frame,root=b.root,inherited=root.inheritance?.nodeOrigins?.[node.id],actor=vm.object(b.self);
 return {file:inherited?.path||actor?.blueprintAsset||root.inheritance?.path||'',view:inherited?.view||blueprintGraphView(root,g),node:inherited?.node||node.id,actor:b.self,title:nodeTitle(node,g).slice(0,256)};
}
// Values an input pin has now: the last output of the connected node, or the pin's own default.
export function inputValues(node,frame){
 const {g,outputs}=frame;
 return basePins(node,'in',g).filter(p=>p.type!=='exec').slice(0,32).map(p=>{const edge=g.edges.find(e=>e.to.node===node.id&&e.to.pin===p.id),[pin,...members]=(edge?.from.pin||'').split('.');
  let value=edge?outputs.get(edge.from.node)?.[pin]:defaultInputValue(node,p);if(members.length&&value!==undefined){const source=g.nodes.find(n=>n.id===edge.from.node),output=source&&basePins(source,'out',g).find(row=>row.id===pin);value=member(value,members,output,g);}
  return {id:p.id,label:p.label||p.id,value};});
}
function member(value,members,pin,graph){let type=pin?.type,info=pin?.structInfo;for(const name of members){const fields=fieldsFor(type,info,graph.native),index=fields.findIndex(row=>row.id===name);value=Array.isArray(value)?value[index]:value?.[name];type=fields[index]?.type;info=fields[index]?.structInfo;}return value;}
export function debugSnapshot(vm,node,frame){
 const {b,g,outputs,stack}=frame,root=b.root,location=nodeLocation(vm,node,frame),view=location.view,watched=[];
 for(const watch of root.watches||[]){
  if(watch.direction!=='out'||watch.view!==view||watched.length>=40)continue;
  const graph=graphContext(root,watch.view),source=graph.nodes.find(row=>row.id===watch.node);if(!source)continue;
  const [pin,...members]=watch.pin.split('.');
  watched.push({title:nodeTitle(source,graph).slice(0,100)+' · '+watch.pin.slice(0,100),value:debugValue(member(outputs.get(source.id)?.[pin],members,basePins(source,'out',graph).find(row=>row.id===pin),graph))});
 }
 // Another chosen object of the same class shows its own variables; pins, locals and the call stack belong to the paused one.
 const instances=vm.bindings.filter(row=>row.classKey===b.classKey).slice(0,200),shown=instances.find(row=>row.self===vm.debugTarget)||b;
 return {...location,stack:stack.slice(-16).map(row=>row.slice(0,100)),watched,
  pins:inputValues(node,frame).map(row=>({title:row.label.slice(0,100),value:debugValue(row.value)})),
  instances:instances.map(row=>({id:row.self,name:String(vm.object(row.self)?.name||row.self).slice(0,100)})),target:vm.debugTarget||'',shown:shown.self,
  variables:[...localVariablesOf(root,view).filter(row=>frame.locals?.has(row.id)).slice(0,32).map(row=>({title:'로컬 · '+row.name.slice(0,100),value:debugValue(frame.locals.get(row.id))})),...shown.root.variables.slice(0,32).map(row=>({title:row.name.slice(0,100),value:debugValue(shown.variables.get(row.id))}))]};
}
