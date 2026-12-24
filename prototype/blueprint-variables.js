// Add, rename, retype, set the default of or delete a blueprint variable, or a local variable of the function in `view`.
import {allGraphContexts,canConnect,defaultsFor,localVariableOwner,validValue,variableTypes} from './blueprint-model.js';

const own=(object,key)=>Object.hasOwn(object||{},key);
const checkName=(list,name,except)=>{const text=typeof name==='string'?name.trim():'';if(!text||text.length>80)throw Error('변수 이름을 1~80자로 적으세요.');if(list.some(v=>v!==except&&v.name===text))throw Error('같은 이름의 변수가 있어요: '+text);return text;};
const validDefault=(v,value)=>v.container==='array'?Array.isArray(value)&&value.length<=128&&value.every(x=>validValue(v.type,x)):validValue(v.type,value);

export function editBlueprintVariable(root,{action,id,view,local=false,name,type,array,value}){
  const owner=localVariableOwner(root,view);
  if(action==='add'){
    if(local&&!owner)throw Error('로컬 변수는 함수 그래프에서만 만들 수 있어요. 함수를 여세요.');
    const list=local?owner.localVariables??=[]:root.variables;if(list.length>=100)throw Error('변수는 100개까지 만들 수 있어요.');
    if(!own(variableTypes,type)||type==='record')throw Error('변수 자료형을 확인하세요: '+Object.keys(variableTypes).filter(t=>t!=='record').join(', '));
    const text=checkName(list,name);if(local&&root.variables.some(v=>v.name===text))throw Error('같은 이름의 블루프린트 변수가 있어요: '+text);
    const variable={id:(local?'local_':'var_')+crypto.randomUUID().replaceAll('-',''),name:text,type,container:array?'array':'single'};
    variable.value=value===undefined?array?[]:defaultsFor(type):structuredClone(value);if(!validDefault(variable,variable.value))throw Error('변수 기본값의 자료형을 확인하세요: '+text);
    list.push(variable);return {id:variable.id,local,variable};
  }
  const holder=(root.functions||[]).find(d=>d.localVariables?.some(v=>v.id===id)),list=holder?.localVariables||root.variables,variable=list.find(v=>v.id===id);
  if(!variable)throw Error('변수를 찾을 수 없어요.');
  const contexts=allGraphContexts(root),uses=n=>n.variableId===id&&['getVariable','setVariable'].includes(n.key);let nodes=0,connections=0;
  if(action==='rename')variable.name=checkName(list,name,variable);
  else if(action==='value'){if(!validDefault(variable,value))throw Error('변수 기본값의 자료형을 확인하세요: '+variable.name);variable.value=structuredClone(value);}
  else if(action==='type'){
    if(!own(variableTypes,type)||type==='record')throw Error('변수 자료형을 확인하세요.');const container=(array??variable.container==='array')?'array':'single';
    if(type===variable.type&&container===variable.container)return {id,local:!!holder,variable,nodes,connections};
    delete variable.structName;delete variable.enumName;Object.assign(variable,{type,container,value:container==='array'?[]:defaultsFor(type)});
    // Nodes keep their place; links the new type cannot carry are removed.
    for(const g of contexts){const touched=g.nodes.filter(uses);if(!touched.length)continue;nodes+=touched.length;for(const n of touched){n.splitPins=[];n.inputValues={};}const ids=new Set(touched.map(n=>n.id)),before=g.edges.length;
      g.edges=g.edges.filter(e=>!ids.has(e.from.node)&&!ids.has(e.to.node)||canConnect({...g,edges:g.edges.filter(x=>x!==e)},e.from,e.to).ok);connections+=before-g.edges.length;}
  }else if(action==='delete'){
    for(const g of contexts){const gone=new Set(g.nodes.filter(uses).map(n=>n.id));if(!gone.size)continue;nodes+=gone.size;const before=g.edges.length;g.nodes=g.nodes.filter(n=>!gone.has(n.id));g.edges=g.edges.filter(e=>!gone.has(e.from.node)&&!gone.has(e.to.node));connections+=before-g.edges.length;
      if(g.comments?.length)g.comments=g.comments.map(c=>({...c,nodeIds:c.nodeIds.filter(n=>!gone.has(n))}));if(root.watches)root.watches=root.watches.filter(w=>!gone.has(w.node));}
    list.splice(list.indexOf(variable),1);
  }else throw Error('변수 편집 명령을 확인하세요: add, rename, type, value, delete');
  return {id,local:!!holder,variable,nodes,connections};
}
