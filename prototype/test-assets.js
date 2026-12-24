// Automatic test of the user's game (.hbgametest.json, editor only: never packaged). A run opens `scene` (default: the
// startup scene), adds one hidden object with the test `blueprint` when set, replays `inputs` and waits for Finish Test.
// steps (optional, instead of inputs) use the steps of hbengine_play: walk to objects, press keys, wait.
// performance (optional) makes it a performance test: the level is drawn in the native player along `camera` or `inputs` and
// must keep the target, e.g. {targetFps:60,quality:"high",budgets:{gpuMs:8,drawCalls:2000}} (performance-budgets.js).
// inputs use the format of hbengine_play: {key:"D",at:0,until:1.5} or {click:[x,y],at:1} in game seconds.
import {feature} from './features/testing.js';
import {performanceError} from './performance-budgets.js';

export const testAssetSuffix='.hbgametest.json';
export const testAssetType={label:'자동 테스트',prefix:'T_',group:'프로젝트',editorOnly:true};
export const createTestAsset=name=>({version:1,name,scene:'',blueprint:'',seconds:10,passAtEnd:false,timeoutSeconds:120,inputs:[]});
const text=v=>typeof v==='string'&&v.length<=1000;
export function testAssetError(data){
  if(!data||typeof data!=='object'||Array.isArray(data)||data.version!==1||!text(data.name)||!data.name)return '이름과 version:1이 필요해요.';
  if(!text(data.scene)||data.scene&&!data.scene.endsWith('.hbscene.json'))return 'scene은 .hbscene.json 경로이거나 빈 값(시작 장면)이에요.';
  if(!text(data.blueprint)||data.blueprint&&!data.blueprint.endsWith('.hbblueprint.json'))return 'blueprint는 .hbblueprint.json 경로이거나 빈 값이에요.';
  if(!Number.isFinite(data.seconds)||data.seconds<=0||data.seconds>600)return 'seconds(게임 시간 제한)는 0보다 크고 600 이하인 초예요.';
  if(typeof data.passAtEnd!=='boolean')return 'passAtEnd는 true 또는 false예요.';
  if(!Number.isFinite(data.timeoutSeconds)||data.timeoutSeconds<1||data.timeoutSeconds>600)return 'timeoutSeconds(실제 시간 제한)는 1~600초예요.';
  if(!Array.isArray(data.inputs)||data.inputs.length>500||data.inputs.some(row=>!row||typeof row!=='object'||Array.isArray(row)))return 'inputs는 500개 이하 목록이에요. 예: {"key":"D","at":0,"until":1.5}';
  if(data.steps!==undefined&&(!Array.isArray(data.steps)||!data.steps.length||data.inputs.length))return 'steps는 할 일 목록이고 inputs와 함께 쓸 수 없어요. 예: [{"press":"Enter"},{"walk":"Coin"},{"wait":1}]';
  if(data.performance!==undefined){const error=performanceError(data.performance);if(error)return error;if(data.steps||data.blueprint)return '성능 테스트(performance)는 inputs나 performance.camera로 움직여요. steps와 blueprint는 비워 두세요.';}
  return '';
}

const testNodes=new Set(feature.nodes.map(n=>n.key));
// Packaging: test nodes leave the graph and what they led to runs straight after what led to them.
function stripGraph(graph){
  if(!Array.isArray(graph?.nodes)||!Array.isArray(graph.edges))return false;let changed=false;
  for(const node of graph.nodes.filter(n=>testNodes.has(n.key))){
    changed=true;const next=graph.edges.filter(e=>e.from.node===node.id&&e.from.pin==='then'&&e.to.node!==node.id);
    graph.edges=graph.edges.flatMap(e=>e.from.node===node.id?[]:e.to.node!==node.id?[e]:e.to.pin==='exec'?next.map(n=>({...e,to:{...n.to}})):[]);
    graph.nodes=graph.nodes.filter(n=>n!==node);
  }
  return changed;
}
export function stripTestNodes(data,kind){
  if(!['blueprint','scene'].includes(kind))return data;
  const copy=structuredClone(data),root=kind==='scene'?copy.blueprint:copy;if(!root||typeof root!=='object')return data;
  const graphs=[root,root.construction,...[...root.functions||[],...root.macros||[]].map(d=>d.graph)];
  return graphs.map(stripGraph).some(Boolean)?copy:data;
}
