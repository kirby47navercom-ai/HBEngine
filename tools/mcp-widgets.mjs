// Game screens for AI clients: write many widget elements in one edit with short fields, and read them back compactly.
import {addWidget,createWidgetNode,removeWidget,reparentWidget,setWidgetAnchorPreset,validWidgetAsset,validWidgetProperties,widgetAnchorPresets,widgetContainers,widgetEvents,widgetTypes} from '../prototype/ui-assets.js';
const bindings=['text','value','visible','enabled','checked'],optional=['outlineColor','outlineWidth','imageFit','imageRendering','clipPolygon','vectorTexture'];
const presetOf=slot=>Object.entries(widgetAnchorPresets).find(([,[a,b]])=>JSON.stringify([slot.anchors,slot.alignment])===JSON.stringify([a,b]))?.[0];
export function editWidget(data,{elements=[],remove=[],referenceSize,scaleMode}={}){
  for(const [name,list] of Object.entries({elements,remove}))if(!Array.isArray(list)||list.length>256)throw Error(name+'는 256개 이하 목록이에요.');
  const names=()=>data.nodes.map(n=>n.name).join(', '),find=(name,where)=>{const node=data.nodes.find(n=>n.name===name)||data.nodes.find(n=>n.id===name);if(!node)throw Error(where+': "'+name+'" 요소가 없어요. 있는 요소: '+names());return node;};
  if(referenceSize!==undefined)data.referenceSize=referenceSize;if(scaleMode!==undefined)data.scaleMode=scaleMode;
  for(const name of remove)removeWidget(data,find(name,'remove').id);
  const added=[],changed=[];
  for(const [index,row] of elements.entries()){
    const where='elements['+index+']'+(row?.name?' "'+row.name+'"':'');if(typeof row?.name!=='string'||!row.name.trim()||row.name.length>80)throw Error(where+': name을 1~80자로 적으세요.');
    const {name,type,parent,anchor,offset,zIndex,fill,on,bind,...properties}=row;let node=data.nodes.find(n=>n.name===name);
    if(!node){if(!Object.hasOwn(widgetTypes,type))throw Error(where+': type은 '+Object.keys(widgetTypes).join(', ')+' 중에서 고르세요.');const owner=parent?find(parent,where+'.parent'):data.nodes.find(n=>!n.parent);if(!widgetContainers.has(owner.type))throw Error(where+'.parent: "'+owner.name+'"('+owner.type+')에는 넣을 수 없어요. 담을 수 있는 종류: '+[...widgetContainers].join(', '));const id=addWidget(data,type,{parent:owner.id,name,id:/^[\w-]{1,80}$/.test(name)&&!data.nodes.some(n=>n.id===name)?name:undefined});node=data.nodes.find(n=>n.id===id);added.push(name);}
    else{if(type!==undefined&&type!==node.type)throw Error(where+': 이미 있는 '+node.type+' 요소예요. 종류를 바꾸려면 remove에 넣고 다시 추가하세요.');if(parent!==undefined)reparentWidget(data,node.id,find(parent,where+'.parent').id);changed.push(name);}
    if(anchor!==undefined){if(!Object.hasOwn(widgetAnchorPresets,anchor))throw Error(where+'.anchor는 '+Object.keys(widgetAnchorPresets).join(', ')+' 중에서 고르세요.');setWidgetAnchorPreset(node,anchor);}
    if(offset!==undefined)node.slot.offset=offset;if(zIndex!==undefined)node.slot.zIndex=zIndex;if(fill!==undefined)node.slot.fill=fill;
    const known={...createWidgetNode(node.type).properties,...node.properties};
    for(const [key,value] of Object.entries(properties)){
      if(!Object.hasOwn(known,key)&&!optional.includes(key))throw Error(where+' ('+node.type+'): "'+key+'" 속성이 없어요. 자주 쓰는 속성: text, texture, fontSize, color, background, accent, hover, pressed, borderColor, borderWidth, radius, opacity, align, padding, gap, value, min, max, visible, enabled. 배치: anchor, offset [x,y,너비,높이], fill, zIndex');
      const next={...node.properties,[key]:value};if(!validWidgetProperties({...node,properties:next})&&validWidgetProperties(node))throw Error(where+'.'+key+': 값 '+JSON.stringify(value)+'을 쓸 수 없어요. 기본값 예: '+JSON.stringify(known[key]??null));node.properties=next;
    }
    for(const [key,value] of Object.entries(on||{})){if(!widgetEvents.includes(key))throw Error(where+'.on은 '+widgetEvents.join(', ')+' 중에서 고르세요.');if(value)node.events[key]=value;else delete node.events[key];}
    for(const [key,value] of Object.entries(bind||{})){if(!bindings.includes(key))throw Error(where+'.bind는 '+bindings.join(', ')+' 중에서 고르세요.');if(value)node.bindings[key]=value;else delete node.bindings[key];}
    if(!validWidgetProperties(node))throw Error(where+': 배치 값을 확인하세요. offset은 [x,y,너비,높이], fill은 0~100, zIndex는 정수예요. min은 max보다 작고 value는 그 사이여야 해요.');
  }
  if(!validWidgetAsset(data))throw Error('위젯 규칙에 맞지 않아요. 이름 중복과 이벤트 이름 길이(80자)를 확인하세요.');
  return {...(added.length?{added}:{}),...(changed.length?{changed}:{}),elements:data.nodes.length-1};
}
export function describeWidget(data){
  return {referenceSize:data.referenceSize,scaleMode:data.scaleMode,elements:data.nodes.filter(n=>n.parent).map(n=>{const base=createWidgetNode(n.type).properties,parent=data.nodes.find(p=>p.id===n.parent),anchor=presetOf(n.slot);
    return {name:n.name,type:n.type,...(parent.parent?{parent:parent.name}:{}),...(anchor?{anchor}:{anchors:n.slot.anchors,alignment:n.slot.alignment}),offset:n.slot.offset,...(n.slot.zIndex?{zIndex:n.slot.zIndex}:{}),...(n.slot.fill?{fill:n.slot.fill}:{}),...Object.fromEntries(Object.entries(n.properties).filter(([k,v])=>JSON.stringify(v)!==JSON.stringify(base[k]))),...(Object.keys(n.events).length?{on:n.events}:{}),...(Object.keys(n.bindings).length?{bind:n.bindings}:{})};})};
}
