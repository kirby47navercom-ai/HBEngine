// A small online game for the multiplayer checks: a floor, a wall, four start points and a character prefab with health,
// a replicated variable and a "Fire" event that hurts what the lag compensated ray hits on the server.
import fs from 'node:fs/promises';
import path from 'node:path';
import {connect,makeNode} from '../prototype/blueprint-model.js';
import {createProject} from './project-manifest.mjs';
const c=(id,type,properties={})=>({id,name:type,type,properties:{enabled:true,...properties}}),o=(id,position,scale,components,extra={})=>({id,name:id,kind:'cube',group:'WORLD',visible:true,position,rotation:[0,0,0],scale,components,...extra});
export async function multiplayerProject(work,{extraObjects=[],pawnComponents=[],replica={},rules={},floor=60,edit}={}){
  const record=await createProject('NetArena',work,'3d'),dir=path.dirname(record.file),read=async file=>JSON.parse(await fs.readFile(path.join(dir,file),'utf8')),write=(file,data)=>fs.writeFile(path.join(dir,file),JSON.stringify(data));
  const blueprint=record.manifest.startupBlueprint,graph=await read(blueprint);graph.nodes=[];graph.edges=[];graph.variables=[{id:'score',name:'Score',type:'float',container:'single',value:0}];
  const node=(key,values={},options)=>{const n=makeNode(key);n.inputValues={...n.inputValues,...values};if(options)n.options={...n.options,...options};graph.nodes.push(n);return n;},wire=(a,ap,b,bp)=>{const r=connect(graph,{node:a.id,pin:ap},{node:b.id,pin:bp});if(!r.ok)throw Error(a.key+'.'+ap+' -> '+b.key+'.'+bp+': '+r.reason);};
  await edit?.({graph,node,wire});await write(blueprint,graph);
  const prefab='Assets/Player.hbprefab.json';await fs.mkdir(path.join(dir,'Assets'),{recursive:true});
  await write(prefab,{version:1,name:'Player',root:'root',objects:[o('root',[0,0,0],[1,1,1],[c('col','CapsuleCollider',{height:2,radius:.4}),c('move','CharacterMovement',{speed:5,acceleration:30,jumpSpeed:6}),c('hp','Health',{maxHealth:100}),c('net','NetworkReplica',{rpcEvents:'Fire',rpcHandler:'OnNetworkRPC',replicatedVariables:'Score',...replica}),...pawnComponents],{name:'Player',kind:'character',blueprintAsset:blueprint})]});
  const sceneFile=record.manifest.startupScene,scene=await read(sceneFile);
  scene.objects=[o('floor',[0,-.5,0],[floor,1,floor],[c('col','BoxCollider',{extent:[.5,.5,.5]})]),o('wall',[0,1,-6],[20,4,1],[c('col','BoxCollider',{extent:[.5,.5,.5]})]),o('rules',[0,0,0],[1,1,1],[c('rules','MultiplayerGame',{playerPawn:prefab,...rules})],{kind:'empty'}),
    ...[[0,1.1,6],[4,1.1,6],[-4,1.1,6],[8,1.1,6]].map((p,i)=>o('start'+i,p,[1,1,1],[],{kind:'playerStart'})),...extraObjects];
  await write(sceneFile,scene);return {record,dir,file:record.file,scene:sceneFile,prefab,blueprint,read,write};
}
export const component=c,sceneObject=o;
