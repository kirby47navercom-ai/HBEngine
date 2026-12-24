#!/usr/bin/env node
// HBEngine MCP server (stdio): lets AI apps (Claude Desktop / Claude Code / any MCP client) build, run and check games.
//   With the editor open (changes appear live there):   claude mcp add hbengine -- node "<engine>/tools/hb-mcp.mjs"
//   Without an editor, on one project:                  claude mcp add hbengine -- node "<engine>/tools/hb-mcp.mjs" --project "<game>/<name>.hbproject"
// Options: --data <user data folder> (default: newest ai-bridge.json under %LOCALAPPDATA%/HBEngine).
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import {fileURLToPath} from 'node:url';
import {denied,deniedMessage} from './ai-bridge.mjs';
import {guide,instructions} from './mcp-guide.mjs';
import {playTest,renderFrame} from './mcp-play.mjs';
import {stepsHelp} from './mcp-steps.mjs';
import {soundHelp} from '../prototype/sound-synth.js';

const args=process.argv.slice(2),option=name=>args.includes(name)?args[args.indexOf(name)+1]:undefined,dataArg=option('--data')||process.env.HB_USER_DATA_DIR,projectArg=option('--project');
const dataRoot=()=>path.join(process.env.LOCALAPPDATA||path.join(os.homedir(),'AppData','Local'),'HBEngine');
async function bridgeFile(){
  if(dataArg)return path.join(dataArg,'ai-bridge.json');
  const base=dataRoot(),found=[];
  for(const dir of [base,path.join(base,'User'),...(await fs.readdir(base,{withFileTypes:true}).catch(()=>[])).filter(e=>e.isDirectory()).map(e=>path.join(base,e.name))]){
    const file=path.join(dir,'ai-bridge.json');const stat=await fs.stat(file).catch(()=>null);if(stat)found.push([stat.mtimeMs,file]);}
  found.sort((a,b)=>b[0]-a[0]);if(!found.length)throw Error('실행 중인 HBEngine 편집기를 찾지 못했어요. 편집기를 열고 프로젝트를 연 뒤 다시 시도하세요. 편집기 없이 쓰려면 서버를 --project <파일.hbproject>로 등록하세요.');return found[0][1];
}
// --project: the same editor session runs inside this process, for the one project the person registered.
let local,localQueue=Promise.resolve();
async function callHeadless(method,params){
  if(denied.has(method))throw Error(deniedMessage(method));
  local??=(async()=>{process.env.HB_USER_DATA_DIR??=path.join(dataRoot(),'Mcp');const {nativeEditorSession}=await import('./native-editor-session.mjs'),dispatch=nativeEditorSession(null);await dispatch('project.open',{file:path.resolve(projectArg)});return dispatch;})();
  let dispatch;try{dispatch=await local;}catch(error){local=null;throw error;}
  const run=localQueue.then(()=>dispatch(method,params));localQueue=run.catch(()=>{});return run;
}
export async function callEditor(method,params={}){
  if(projectArg)return callHeadless(method,params);
  const info=JSON.parse(await fs.readFile(await bridgeFile(),'utf8').catch(()=>{throw Error('편집기 연결 정보가 없어요. 편집기를 열고 프로젝트를 여세요.');}));
  const response=await fetch(`http://127.0.0.1:${info.port}/rpc`,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+info.token},body:JSON.stringify({method,params})}).catch(()=>{throw Error('편집기 연결이 끊겼어요. 편집기가 열려 있는지 확인하세요.');});
  const body=await response.json();if(!body.ok)throw Error(body.error||'편집기 명령 실패');return body.value;
}
// Edits need the document's current revision; fetch it so the AI never has to.
const sceneEdit=async(path,edit)=>{const doc=await callEditor('document.open',{path});return callEditor('scene.edit',{...edit,path,expectedRevision:doc.revision});};
const summary=doc=>({path:doc.path,kind:doc.kind,revision:doc.revision,dirty:doc.dirty,selection:doc.selection});
const image=picture=>({type:'image',data:picture.png,mimeType:'image/png'});
const withContent=(value,...extra)=>({mcpContent:[{type:'text',text:JSON.stringify(value)},...extra]});
let lastPlay=null;

const string={type:'string'},number={type:'number'},boolean={type:'boolean'},vec3={type:'array',items:number,minItems:3,maxItems:3},list=items=>({type:'array',items}),object=(properties,required=[])=>({type:'object',properties,...(required.length?{required}:{})});
const read={readOnlyHint:true,openWorldHint:false},edit={readOnlyHint:false,destructiveHint:false,openWorldHint:false},destructive={readOnlyHint:false,destructiveHint:true,openWorldHint:false};
const scenePath={type:'string',description:'Scene path, e.g. Assets/Scenes/Garden.hbscene.json. Default: the startup scene.'};
const objectFields={name:string,position:{...vec3,description:'metres, relative to the parent'},rotation:{...vec3,description:'degrees'},scale:{description:'[x,y,z] or one number'},parent:{type:'string',description:'object name or id; "" for none'},visible:boolean,tags:list(string),
  blueprint:{type:'string',description:'blueprint asset path that runs on this object; "" removes it'},material:{type:'string',description:'material asset path'},color:{type:'string',description:'"#rrggbb" for shapes without a material'},glow:{type:'string',description:'"#rrggbb" light the shape gives off itself, "#000000" for none'},solid:{type:'boolean',description:'false removes the collider that shapes and sprites start with (decoration)'},
  components:{type:'object',description:'{"ComponentType":{"property":value}} changes that component, adding it when missing'}};
const inputs={type:'array',description:'Scripted player input in seconds: {key:"D",at:0,until:1.5} holds a key (without until to the end; menu buttons react to the release); {click:[x,y],at:1} clicks at pixels of a 1280x720 view; value -1..1 for gamepad axes. Gamepad keys: gamepad_leftx, gamepad_lefty, gamepad_facebutton_bottom (A), gamepad_facebutton_right (B), gamepad_dpad_up … Both also work on menus.',items:object({key:string,at:number,until:number,value:number,click:list(number),move:list(number)})};

const tools=[
  {name:'hbengine_status',annotations:read,description:'Open project, startup scene, unsaved documents and asset counts. Call first.',inputSchema:object({}),run:async()=>{const status=await callEditor('ai.status');return {mode:projectArg?'headless project (no editor window)':'running editor',...status};}},
  {name:'hbengine_find',annotations:read,description:'Look up exact names before writing anything. kind "node": blueprint nodes with key, input/output pins ("id:type=default") and settings. "component": object components; search one exact type for its properties, defaults, ranges and choices. "object": kinds for hbengine_scene_write add. "asset": asset kinds and file suffixes. "class": blueprint parent classes. Query with English or Korean words, e.g. "move actor", "key down".',inputSchema:object({kind:{type:'string',enum:['node','component','object','asset','class']},query:string,limit:{type:'integer',minimum:1,maximum:100,description:'default 12'}},['kind']),run:a=>callEditor('ai.discover',a)},
  {name:'hbengine_scene_objects',annotations:read,description:'Read a scene: every object with id, name, kind, parent, transform, blueprint and component types. Pass objects (names or ids) to get their component property values, or query to filter.',inputSchema:object({path:scenePath,objects:list(string),query:string}),run:a=>callEditor('ai.sceneRead',a)},
  {name:'hbengine_scene_write',annotations:destructive,description:'Build or change a scene in one undoable edit: add, modify and remove any number of objects with transforms, parents, components, colours and blueprints. All or nothing: on an error the scene is unchanged and the message names the item and the valid choices. Prefer this to the single-object tools.',inputSchema:object({path:scenePath,create:{type:'boolean',description:'make a new scene when the path does not exist'},
    add:list(object({id:{type:'string',description:'readable id for blueprints to refer to, e.g. "Goal"'},kind:{type:'string',description:'cube, sphere, plane, cylinder, capsule, empty, character, trigger, camera, directionalLight, pointLight, sprite … (hbengine_find kind "object")'},asset:{type:'string',description:'instead of kind: place a prefab, model, blueprint, sprite or audio asset'},...objectFields})),
    modify:list(object({object:{type:'string',description:'name or id'},...objectFields,removeComponents:list(string)},['object'])),remove:{...list(string),description:'names or ids; children are removed too'}}),run:a=>callEditor('ai.sceneWrite',a)},
  {name:'hbengine_blueprint_read',annotations:read,description:'Compact view of a blueprint graph: variables, nodes with ids and unconnected input values, connections as "node.pin -> node.pin", and warnings such as nodes that never run.',inputSchema:object({path:string,view:{type:'string',description:'"event" (default), "construction" or a function name'}},['path']),run:a=>callEditor('ai.graphRead',a)},
  {name:'hbengine_blueprint_write',annotations:destructive,description:'Create or change a blueprint (game logic) in one undoable edit: variables, functions, nodes and connections, laid out automatically. All or nothing: errors name the node or pin and list the valid ones. Nodes whose id already exists are updated. Event nodes without settings (beginPlay, tick, beginOverlap …) need no entry in nodes: connect from their key.',inputSchema:object({path:{type:'string',description:'e.g. Assets/Blueprints/BP_Player.hbblueprint.json'},create:{type:'boolean',description:'make the blueprint when the path does not exist'},parent:{type:'string',description:'parent class for a new blueprint, default Actor'},view:{type:'string',description:'graph to edit: "event" (default), "construction" or a function name (its nodes are "entry" and "return")'},
    variables:list(object({name:string,type:{type:'string',enum:['bool','int','float','string','vec2','vec3','color','transform','object']},array:boolean,value:{}},['name','type'])),
    functions:{...list(object({name:string,inputs:{...list(string),description:'["amount:float"]'},outputs:list(string),nodes:list({type:'object'}),connections:list(string)},['name'])),description:'nodes and connections write the body right away; "entry" and "return" are its ends'},
    interfaces:{...list(object({name:string,inputs:list(string),outputs:list(string)},['name'])),description:'functions of OTHER objects this graph calls with interfaceCall nodes; same name, inputs and outputs as in their blueprint'},
    dispatchers:{...list(object({name:string,inputs:list(string)},['name'])),description:'events other objects can bind to (dispatcherCall, dispatcherBind)'},
    components:{type:'object',description:'components every object with this blueprint gets: {"Type":{"property":value}}'},
    nodes:list(object({id:{type:'string',description:'your own name, used in connections'},key:{type:'string',description:'node key from hbengine_find'},inputs:{type:'object',description:'values for unconnected input pins and node settings, e.g. {"target":"self","value":[0,1,0]} or {"key":"Space"} or {"variable":"score"}'},valueType:{type:'string',description:'element type for array and any-type nodes'},comment:string,at:list(number)},['id'])),
    connections:{...list(string),description:'"tick.then -> move.exec", or "tick -> move" for exec pins; "start -> show -> play" chains several. "pos.return.x" uses one field of a vector.'},disconnect:list(string),remove:{...list(string),description:'node ids'}},['path']),run:a=>callEditor('ai.graphWrite',a)},
  {name:'hbengine_widget_read',annotations:read,description:'Compact view of a widget (game screen: HUD, menu): elements with parent, anchor, offset, changed properties, click events and variable bindings.',inputSchema:object({path:string},['path']),run:a=>callEditor('ai.widgetRead',a)},
  {name:'hbengine_widget_write',annotations:destructive,description:'Create or change a game screen in one undoable edit. Show it with a UIWidget component {asset} or the uiShow node on an object; that object receives the events and owns the bound variables. Units are pixels of a 1280x720 reference that scales with the window.',inputSchema:object({path:{type:'string',description:'e.g. Assets/UI/W_Hud.hbwidget.json'},create:{type:'boolean',description:'make the widget when the path does not exist'},
    elements:list({...object({name:{type:'string',description:'unique name; an existing one is changed'},type:{type:'string',description:'Text, Button, Image, Panel (box with padding), ProgressBar, Slider, CheckBox, TextInput, HorizontalBox, VerticalBox, Grid, ScrollBox, ListView, Joystick, TouchButton …'},parent:{type:'string',description:'container element name; default the full-screen root'},anchor:{type:'string',enum:['topLeft','topRight','bottomLeft','bottomRight','center','wide','stretch'],description:'screen point the offset starts from; wide = full width at the top, stretch = fill the parent'},offset:{...list(number),description:'[x,y,width,height] from the anchor; margins [left,top,right,bottom] on stretched axes. Boxes place their children themselves and use only the size.'},text:string,texture:{type:'string',description:'png or svg asset path'},fontSize:number,color:{type:'string',description:'"#rrggbb" or "#rrggbbaa"'},background:string,align:{type:'string',enum:['left','center','right']},visible:boolean,on:{type:'object',description:'{"click":"StartGame"} runs the customEvent StartGame of the showing object. Events: click, changed, submit, focus, blur, pressed, released'},bind:{type:'object',description:'{"text":"score"} keeps a property equal to a blueprint variable: text, value, visible, enabled, checked'}},['name']),description:'any other widget property may be given as well: radius, borderColor, borderWidth, hover, pressed, accent, opacity, padding, gap, value, min, max …'}),remove:{...list(string),description:'element names; children are removed too'},referenceSize:list(number)},['path']),run:a=>callEditor('ai.widgetWrite',a)},
  {name:'hbengine_play',annotations:read,description:'Run the game without a window, unsaved edits included, and return ok, printed logs, the error with its blueprint node and object, the final state of objects (position, variables), sounds that played, the game screens with their texts, and saved game data. Fixed 1/60 s steps, so results repeat. Physics, blueprints and C++ run; screenshot:true also returns the last frame as an image.',inputSchema:object({seconds:{type:'number',description:'game seconds, default 2, up to 120'},steps:{type:'array',items:{type:'object'},description:stepsHelp},inputs,watch:{...list(string),description:'object names or ids to report; default: objects that moved or have blueprints'},sampleEvery:{type:'number',description:'also record watched positions every so many seconds'},saved:{type:'object',description:'saved game data to start with: the saved value of an earlier run, to test a later visit'},scene:{type:'string',description:'default: the startup scene'},screenshot:boolean,timeoutSeconds:{type:'number',description:'real time limit, default 60, up to 600 (first C++ build)'}}),
    long:true,run:async(a,signal,source)=>{const {played,...result}=await playTest(source,a,signal);lastPlay=result;if(!a.screenshot||result.error)return result;
      try{return withContent(result,image(await renderFrame(source,{seconds:result.frames/60,inputs:a.inputs,played,scene:a.scene},signal)));}catch(error){return {...result,screenshotError:error.message};}}},
  {name:'hbengine_screenshot',annotations:read,description:'See the scene as an image. With camera {position,target} (metres) it renders the scene from there in the background; without camera it returns what the editor viewport shows, or the game camera when no editor is open.',inputSchema:object({camera:object({position:vec3,target:vec3},['position','target']),scene:scenePath,width:{type:'integer',description:'320-1920, default 960'},height:{type:'integer',description:'180-1080, default 540'}}),
    long:true,run:async(a,signal,source)=>{if(!a.camera&&!a.scene&&!projectArg){const shot=await callEditor('scene.screenshot',{data:true}).catch(()=>null);if(shot?.png)return withContent({source:'editor viewport',width:shot.width,height:shot.height},image(shot));}
      const shot=await renderFrame(source,a,signal);return withContent({source:a.camera?'given camera':'game camera',width:shot.width,height:shot.height},image(shot));}},
  {name:'hbengine_validate',annotations:read,description:'Check one asset or the whole project: broken files, references to missing assets, blueprint graphs that cannot load, nodes that never run, scenes without a camera.',inputSchema:object({path:string}),run:a=>callEditor('ai.validate',a)},
  {name:'hbengine_history',annotations:destructive,description:'Undo or redo edits of one document, or list its edit history.',inputSchema:object({path:string,action:{type:'string',enum:['undo','redo','list']},steps:{type:'integer',minimum:1,description:'default 1'}},['path','action']),run:async a=>{
    const doc=await callEditor('document.load',{path:a.path}),rows=(await callEditor('editor.history',{path:a.path})).rows;if(a.action==='list')return {path:a.path,rows};
    if(!['undo','redo'].includes(a.action))throw Error('action은 undo, redo, list 중에서 고르세요.');const steps=a.steps??1,available=rows.filter(r=>a.action==='undo'?r.step<0:r.step>0).length;
    if(!Number.isInteger(steps)||steps<1||steps>available)throw Error((a.action==='undo'?'되돌릴':'다시 할')+' 수 있는 단계는 '+available+'개예요.');
    return {...summary(await callEditor('editor.historyJump',{path:a.path,steps:a.action==='undo'?-steps:steps,expectedRevision:doc.revision})),[a.action]:steps};}},
  {name:'hbengine_log',annotations:read,description:'Read output: the last hbengine_play result and the newest log of a game the person played from the editor.',inputSchema:object({lines:{type:'integer',minimum:1,maximum:1000,description:'default 100'},errorsOnly:boolean}),run:async a=>{
    const folder=path.join(projectArg?process.env.HB_USER_DATA_DIR||path.join(dataRoot(),'Mcp'):path.dirname(await bridgeFile()),'Sessions'),files=[];for(const name of await fs.readdir(folder).catch(()=>[]))if(/^play-\d+\.log$/.test(name))files.push([(await fs.stat(path.join(folder,name))).mtimeMs,name]);
    files.sort((x,y)=>y[0]-x[0]);let lines=files.length?(await fs.readFile(path.join(folder,files[0][1]),'utf8')).split(/\r?\n/).filter(Boolean):[];if(a.errorsOnly)lines=lines.filter(l=>/error|오류|실패|exception/i.test(l));
    return {lastPlayTest:lastPlay?{ok:lastPlay.ok,error:lastPlay.error,logs:lastPlay.logs?.slice(-(a.lines??100))}:null,editorPlay:files.length?{ended:new Date(files[0][0]).toISOString(),lines:lines.slice(-(a.lines??100))}:null};}},
  {name:'hbengine_list_assets',annotations:read,description:'List project assets (recursive). Optional query filters by name.',inputSchema:object({query:string}),run:async a=>(await callEditor('content.list',{query:a.query||'',recursive:true})).entries.map(e=>({path:e.path,kind:e.kind}))},
  {name:'hbengine_open',annotations:edit,description:'Open any document in the editor and return its full JSON or source text. For blueprints and scenes the compact hbengine_blueprint_read and hbengine_scene_objects are smaller.',inputSchema:object({path:string},['path']),run:async a=>{const doc=await callEditor('document.open',{path:a.path});return {...summary(doc),text:doc.text};}},
  {name:'hbengine_create_asset',annotations:edit,description:'Create an asset with default content and return it: kind (material, prefab, inputaction, data … see hbengine_find kind "asset"), folder (e.g. Assets/Materials), name.',inputSchema:object({kind:string,folder:string,name:string},['kind','folder','name']),run:a=>callEditor('content.create',{kind:a.kind,folder:a.folder,name:a.name})},
  {name:'hbengine_sound_write',annotations:edit,description:'Make a sound effect or a short music loop from notes and store it as a WAV asset, for audioPlay, audioMusic and AudioSource. Replaces the file when it exists.',inputSchema:object({path:{type:'string',description:'e.g. Assets/Audio/Jump.wav'},sound:{type:'object',description:soundHelp}},['path','sound']),run:a=>callEditor('ai.soundWrite',a)},
  {name:'hbengine_patch',annotations:destructive,description:'Change any document in one undoable edit: operations is a JSON Patch, e.g. [{"op":"replace","path":"/surface/color","value":"#ff0000"}]; for C++, SVG pictures and other text files pass text instead, with create:true for a new file (Source/Hero.h, Assets/Textures/star.svg).',inputSchema:object({path:string,operations:list(object({op:{type:'string',enum:['add','replace','remove','test']},path:string,value:{}},['op','path'])),text:string,create:{type:'boolean',description:'make a new text file from text'}},['path']),run:async a=>{if(a.create)return callEditor('ai.fileCreate',{path:a.path,text:a.text});if((a.text===undefined)===(a.operations===undefined))throw Error('operations와 text 중 하나만 적으세요.');const doc=await callEditor('document.load',{path:a.path});return summary(await callEditor(a.text!==undefined?'document.replace':'document.patch',{path:a.path,expectedRevision:doc.revision,...(a.text!==undefined?{text:a.text}:{operations:a.operations})}));}},
  {name:'hbengine_save',annotations:edit,description:'Save every changed open document to disk.',inputSchema:object({}),run:async()=>({saved:(await callEditor('document.saveAll',{})).saved})},
  {name:'hbengine_methods',annotations:read,description:'List every editor command name usable with hbengine_call.',inputSchema:object({}),run:()=>callEditor('editor.methods',{})},
  {name:'hbengine_call',annotations:destructive,description:'Run any other editor command: {method, params}. Edits need expectedRevision from hbengine_open. Use only when no other tool fits.',inputSchema:object({method:string,params:{type:'object'}},['method']),run:a=>callEditor(a.method,a.params||{})},
  {name:'hbengine_add_object',annotations:edit,description:'Add one object to a scene (hbengine_scene_write adds many and sets them up). kind: cube, sphere, empty, camera …',inputSchema:object({path:string,kind:string,position:vec3},['path','kind']),run:async a=>summary(await sceneEdit(a.path,{action:'add',key:a.kind,...(a.position?{position:a.position}:{})}))},
  {name:'hbengine_edit_object',annotations:destructive,description:'One scene.edit action for what hbengine_scene_write does not cover: translate (delta), rotate (axis 0-2, value radians), scale, rename, delete, duplicate, component, removeComponent, resetTransform, groupParent (ids), reparent (target, keeps the world position), lock.',inputSchema:object({path:string,action:string,id:string,ids:list(string),key:string,value:{},delta:vec3,axis:number,target:string},['path','action']),run:async a=>{const {path,...rest}=a;return summary(await sceneEdit(path,rest));}},
  {name:'hbengine_set_property',annotations:destructive,description:'Set one field with the editor rules of asset.fieldEdit. parts is the JSON path inside the document, e.g. ["objects","2","components","1","properties"] with key "intensity".',inputSchema:object({path:string,parts:list(string),key:string,value:{}},['path','key','value']),run:async a=>{const doc=await callEditor('document.open',{path:a.path});return summary(await callEditor('asset.fieldEdit',{path:a.path,parts:a.parts||[],key:a.key,value:a.value,expectedRevision:doc.revision}));}},
];

const reply=(id,result,error)=>process.stdout.write(JSON.stringify(error?{jsonrpc:'2.0',id,error}:{jsonrpc:'2.0',id,result})+'\n');
const running=new Map(),versions=['2024-11-05','2025-03-26','2025-06-18'];
const guideInfo={uri:'hbengine://guide',name:'HBEngine game building guide',mimeType:'text/markdown'},promptInfo={name:'build_game',description:'How to build and test a game with these tools, plus what to make.',arguments:[{name:'idea',description:'the game to make',required:false}]};
const maxText=100000;
// Tools run in the order they were called. A play test or picture takes its turn only to copy the unsaved documents, then
// runs beside later calls, so it can be cancelled and never blocks editing.
let turns=Promise.resolve();
const inTurn=job=>{const run=turns.then(job);turns=run.catch(()=>{});return run;};
async function handle(message){
  const {id,method,params}=message;
  if(method==='notifications/cancelled'){running.get(params?.requestId)?.abort();return;}
  if(method==='initialize')return reply(id,{protocolVersion:versions.includes(params?.protocolVersion)?params.protocolVersion:versions.at(-1),capabilities:{tools:{},prompts:{},resources:{}},serverInfo:{name:'hbengine',title:'HBEngine',version:'0.2.0'},instructions});
  if(method==='ping')return reply(id,{});
  if(method==='tools/list')return reply(id,{tools:tools.map(({run,long,...t})=>t)});
  if(method==='resources/list')return reply(id,{resources:[guideInfo]});
  if(method==='resources/templates/list')return reply(id,{resourceTemplates:[]});
  if(method==='resources/read')return params?.uri===guideInfo.uri?reply(id,{contents:[{uri:guideInfo.uri,mimeType:guideInfo.mimeType,text:guide}]}):reply(id,null,{code:-32002,message:'resource not found'});
  if(method==='prompts/list')return reply(id,{prompts:[promptInfo]});
  if(method==='prompts/get')return params?.name===promptInfo.name?reply(id,{description:promptInfo.description,messages:[{role:'user',content:{type:'text',text:guide+(params.arguments?.idea?'\n\nMake this game: '+params.arguments.idea:'')}}]}):reply(id,null,{code:-32602,message:'unknown prompt'});
  if(method==='tools/call'){const tool=tools.find(t=>t.name===params?.name);if(!tool)return reply(id,null,{code:-32602,message:'unknown tool'});
    const known=Object.keys(tool.inputSchema.properties||{}),wrong=Object.keys(params.arguments||{}).find(key=>!known.includes(key));if(wrong)return reply(id,{content:[{type:'text',text:tool.name+': "'+wrong+'" 항목은 없어요. 쓸 수 있는 항목: '+(known.join(', ')||'없음')}],isError:true});
    const controller=new AbortController();running.set(id,controller);
    try{const value=tool.long?await tool.run(params.arguments||{},controller.signal,await inTurn(()=>callEditor('ai.playSource'))):await inTurn(()=>tool.run(params.arguments||{}));if(controller.signal.aborted)return;
      if(value?.mcpContent)return reply(id,{content:value.mcpContent});
      const text=JSON.stringify(value??null);return reply(id,{content:[{type:'text',text:text.length>maxText?text.slice(0,maxText)+'\n… cut: '+text.length+' characters in total. Ask for a smaller part.':text}]});}
    catch(error){if(!controller.signal.aborted)reply(id,{content:[{type:'text',text:error.message}],isError:true});}
    finally{running.delete(id);}return;}
  if(id!==undefined&&id!==null)reply(id,null,{code:-32601,message:'method not found'});
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(args.includes('--project')&&!/\.hbproject$/i.test(projectArg||'')){console.error('--project 뒤에 .hbproject 파일 경로를 적으세요.');process.exit(2);}
  console.log=(...values)=>console.error(...values); // stdout carries the protocol only
  const pending=new Set();
  for await(const line of readline.createInterface({input:process.stdin,crlfDelay:Infinity})){if(!line.trim())continue;let message;try{message=JSON.parse(line);}catch{continue;}const job=handle(message).catch(error=>console.error(error)).finally(()=>pending.delete(job));pending.add(job);}
  for(const controller of running.values())controller.abort();await Promise.all(pending);process.exit(0);
}
export {tools,handle};
