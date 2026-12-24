// Bounded play tests for AI clients. playTest runs the game logic of a project in a child process without a window (unsaved
// editor documents included) and returns logs, the failing blueprint node, and the final state. renderFrame runs the
// hidden native player for the same frames and returns its last picture. The editor queue is never held while they run.
import fs from 'node:fs/promises';
import {existsSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFile,spawn} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {checkKey,checkSteps,stepPlayer} from './mcp-steps.mjs';
import {checkVRInput} from '../prototype/features/vr-runtime.js';
import {VRWidgets} from '../prototype/vr-ui.js';

const self=fileURLToPath(import.meta.url),root=path.resolve(import.meta.dirname,'..');
const fps=60,clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

// The project with its startup scene swapped for one that only holds an effect asset over a floor.
export async function effectScene(source,path){
  const [{createAsset},{createPlacedObject},{addSceneComponent}]=await Promise.all([import('../prototype/asset-documents.js'),import('../prototype/placement-catalog.js'),import('../prototype/scene-components.js')]);
  const scene=createAsset('scene','Effect'),effect=createPlacedObject('empty',{id:'Effect'}),ground=createPlacedObject('plane',{id:'Ground'});ground.position=[0,-.08,0];ground.scale=[8,1,8];addSceneComponent(effect,'VisualEffect').properties.effect=path;scene.objects=[...scene.objects.filter(o=>o.components?.some(c=>/Light|Camera/.test(c.type))),ground,effect];
  return {...source,overlay:{...source.overlay,[source.startupScene]:JSON.stringify(scene)}};
}


// The model of a control rig several times in a row over a floor, each copy posed with its own control values.
export async function rigScene(source,path,{model,size,center,poses}){
  const [{createAsset},{createPlacedObject},{addSceneComponent}]=await Promise.all([import('../prototype/asset-documents.js'),import('../prototype/placement-catalog.js'),import('../prototype/scene-components.js')]);
  const scene=createAsset('scene','Rig'),ground=createPlacedObject('plane',{id:'Ground'}),span=Math.max(size[0]*.75,size[2]*.6,size[1]*.55),wide=span*Math.max(0,poses.length-1),people=poses.map((controls,i)=>{const o=createPlacedObject('empty',{id:'Pose'+i});o.position=[i*span-wide/2,0,0];addSceneComponent(o,'MeshRenderer').properties.mesh=model;Object.assign(addSceneComponent(o,'ControlRig').properties,{rig:path,follow:false,controls});return o;});
  ground.position=[0,-.08,0];ground.scale=[Math.max(6,wide+size[1]*4),1,Math.max(6,size[1]*4)];const sun=createPlacedObject('directionalLight',{id:'Sun'});sun.rotation=[-45,25,0];scene.objects=[...scene.objects,sun,ground,...people];const away=Math.max(size[1]*1.7,(wide+size[0]+size[2]*.5)*.55);
  return {source:{...source,overlay:{...source.overlay,[source.startupScene]:JSON.stringify(scene)}},camera:{position:[away*(poses.length>1?.12:.35),center[1]+size[1]*.35,center[2]+away],target:[0,center[1],center[2]]}};
}

// [{key,at,until,value}] or [{click:[x,y],at}] in seconds → per-frame engine input packets.
export function inputPackets(inputs=[],frames,size=[1280,720]){
  if(!Array.isArray(inputs)||inputs.length>500)throw Error('inputs는 500개 이하 목록이에요.');const packets=[];
  const frame=(seconds,where)=>{if(!Number.isFinite(seconds)||seconds<0)throw Error(where+': 0 이상의 초로 적으세요.');return Math.round(seconds*fps);};
  const add=(at,packet)=>{if(at<frames)packets.push({frame:at,...packet});};
  for(const [i,row] of inputs.entries()){
    const where='inputs['+i+']',at=frame(row?.at??0,where+'.at');
    if(at>=frames)throw Error(where+': 실행 시간('+(frames/fps)+'초) 안에서 시작해야 해요.');
    if(row.vr){checkVRInput(row.vr,where+'.vr');const end=row.until===undefined?at:frame(row.until,where+'.until');if(end<at)throw Error(where+': until은 at보다 커야 해요.');add(at,{vr:{...row.vr,...(row.until===undefined?{lasting:true}:{})},seconds:(end-at)/fps});continue;}
    const point=row.click||row.move;
    if(point){if(!Array.isArray(point)||point.length!==2||!point.every(Number.isFinite))throw Error(where+': [x,y] 화면 좌표('+size.join('x')+')로 적으세요.');add(at,{device:'mouse',pointer:{position:point,size},...(row.click?{key:'LeftMouseButton',value:1}:{})});if(row.click)add(at+Math.max(1,frame(row.until??row.at??0,where)-at),{device:'mouse',key:'LeftMouseButton',value:0});continue;}
    if(typeof row.key!=='string'||!row.key||row.key.length>80)throw Error(where+': key(예: "D", "Space", "ArrowLeft") 또는 click:[x,y]를 적으세요.');
    checkKey(row.key,where+'.key');const value=row.value??1;if(!Number.isFinite(value)||Math.abs(value)>1)throw Error(where+'.value는 -1~1이에요.');
    const device=/^gamepad/i.test(row.key)?'gamepad':/mouse/i.test(row.key)?'mouse':'keyboard';
    add(at,{device,key:row.key,value});if(row.until!==undefined){const end=frame(row.until,where+'.until');if(end<=at)throw Error(where+': until은 at보다 커야 해요.');add(end,{device,key:row.key,value:0});}
  }
  return packets.sort((a,b)=>a.frame-b.frame);
}
const secondsToFrames=(seconds,most=120)=>{if(!Number.isFinite(seconds)||seconds<=0||seconds>most)throw Error('seconds는 0보다 크고 '+most+' 이하로 정하세요.');return Math.max(1,Math.round(seconds*fps));};

// Child process: killed as a tree at the deadline or on cancel, so a stuck game or compiler never outlives the test.
export function bounded(command,args,{env,input,seconds,signal}){
  return new Promise((resolve,reject)=>{
    if(signal?.aborted)return reject(Error('실행을 취소했어요.'));
    const child=spawn(command,args,{env:{...process.env,...env},windowsHide:true,stdio:['pipe','pipe','pipe']}),out=[];let errors='',reason='';
    const stop=why=>{if(reason)return;reason=why;if(process.platform==='win32')execFile('taskkill',['/PID',String(child.pid),'/T','/F'],{windowsHide:true},()=>child.kill());else child.kill('SIGKILL');};
    const timer=setTimeout(()=>stop('timeout'),seconds*1000),cancel=()=>stop('cancel');signal?.addEventListener('abort',cancel,{once:true});
    child.stdout.on('data',d=>out.push(d));child.stderr.on('data',d=>{errors=(errors+d).slice(-20000);});child.stdin.on('error',()=>{});
    const end=()=>{clearTimeout(timer);signal?.removeEventListener('abort',cancel);};
    child.once('error',error=>{end();reject(error);});
    child.once('close',code=>{end();if(reason==='cancel')return reject(Error('실행을 취소했어요.'));resolve({code,out:Buffer.concat(out).toString('utf8'),errors,timedOut:reason==='timeout'});});
    child.stdin.end(input??'');
  });
}
// breakpoints: [{blueprint,node,view?,object?,step?,count?}], trace: true or {blueprint,object,view,from,limit}. Checked before the run starts.
function debugOptions(breakpoints=[],trace){
  if(!Array.isArray(breakpoints)||breakpoints.length>20)throw Error('breakpoints는 [{blueprint,node}] 20개까지예요.');
  for(const [i,row] of breakpoints.entries()){if(typeof row?.blueprint!=='string'||typeof row.node!=='string')throw Error('breakpoints['+i+']: blueprint 경로와 node id를 적으세요. hbengine_blueprint_read가 id를 보여줘요.');
    if(row.step!==undefined&&!['into','over','out'].includes(row.step))throw Error('breakpoints['+i+'].step은 into, over, out 중 하나예요.');if(row.count!==undefined&&!(Number.isInteger(row.count)&&row.count>=1&&row.count<=50))throw Error('breakpoints['+i+'].count는 1~50이에요.');}
  if(trace===undefined||trace===false)return {breakpoints};const options=trace===true?{}:trace;if(!options||typeof options!=='object')throw Error('trace는 true 또는 {blueprint,object,view,from,limit}이에요.');
  if(options.limit!==undefined&&!(Number.isInteger(options.limit)&&options.limit>=1&&options.limit<=500))throw Error('trace.limit은 1~500이에요.');return {breakpoints,trace:options};
}
// test: {blueprint} of a .hbgametest.json run (tools/project-tests.mjs); the result then has test:{checks,finished,failures}.
export async function playTest(source,{steps,seconds=steps?120:2,inputs,scene,watch,sampleEvery,saved,timeoutSeconds=60,breakpoints,trace,test},signal){
  if(steps!==undefined)checkSteps(steps);
  const frames=secondsToFrames(seconds,test?600:120);if(!Number.isFinite(timeoutSeconds)||timeoutSeconds<1||timeoutSeconds>600)throw Error('timeoutSeconds는 1~600으로 정하세요.');
  if(watch!==undefined&&(!Array.isArray(watch)||watch.some(w=>typeof w!=='string')))throw Error('watch는 오브젝트 이름이나 id 목록이에요.');
  if(sampleEvery!==undefined&&!(sampleEvery>0))throw Error('sampleEvery는 0보다 큰 초예요.');
  if(saved!==undefined&&(!saved||typeof saved!=='object'||Array.isArray(saved)))throw Error('saved는 앞선 실행 결과의 saved 값을 그대로 넣으세요.');
  const job={...source,frames,inputs:inputPackets(inputs,frames),scene,watch,sampleEvery,saved,steps,test,...debugOptions(breakpoints,trace),deadlineMs:timeoutSeconds*1000};
  const run=await bounded(process.execPath,[self,'--play-child'],{input:JSON.stringify(job),seconds:timeoutSeconds+5,signal});
  if(run.timedOut)return {ok:false,error:{message:'실행이 '+timeoutSeconds+'초 안에 끝나지 않아 멈췄어요. 끝나지 않는 반복이 있는지 보고, C++ 첫 컴파일이면 timeoutSeconds를 늘리세요.'},engineOutput:run.errors.slice(-1500)};
  const line=run.out.split('\n').find(l=>l.startsWith('HB_PLAY\t'));
  if(!line)return {ok:false,error:{message:'실행 프로세스가 결과 없이 끝났어요(코드 '+run.code+').'},engineOutput:run.errors.slice(-3000)};
  return JSON.parse(line.slice(8));
}

// ---- picture ----
// The folder with the engine files the player runs: beside it when built whole, else this source tree.
export const playerPackage=player=>existsSync(path.join(path.dirname(player),'tools/native-game-runner.mjs'))?path.dirname(player):root;
export function playerExecutable(){return [process.env.HB_NATIVE_PLAYER,path.join(root,'HBNativePlayer.exe'),path.join(root,'dist/HBEngineNative/HBNativePlayer.exe')].find(file=>file&&existsSync(file));}
export async function renderFrame(source,{seconds,inputs,played,scene,camera,width=960,height=540,timeoutSeconds=90},signal){
  const player=playerExecutable();if(!player)throw Error('네이티브 실행 파일(HBNativePlayer.exe)을 찾지 못해 화면을 그릴 수 없어요. 엔진을 빌드하거나 설치본의 tools/hb-mcp.mjs를 등록하세요.');
  if(![width,height].every(Number.isInteger)||width<320||width>1920||height<180||height>1080)throw Error('화면 크기는 320x180~1920x1080으로 정하세요.');
  const vector=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
  if(camera&&(!vector(camera.position)||!vector(camera.target)))throw Error('camera는 {position:[x,y,z],target:[x,y,z]}예요.');
  // The game stops after its last frame, but drawing goes on until the sky light and streamed textures have arrived.
  const hold=seconds?secondsToFrames(seconds):4,frames=Math.max(hold+1,60),work=await fs.mkdtemp(path.join(os.tmpdir(),'hb-mcp-render-')),report=path.join(work,'report.json'),job=path.join(work,'playtest.json');
  try{
    await fs.mkdir(path.join(work,'Profile'));await fs.writeFile(job,JSON.stringify({overlay:source.overlay,frames,hold,inputs:played||inputPackets(inputs,hold)}));
    const run=await bounded(player,['--hidden','--silent','--uncapped','--frames',String(frames),'--report',report,'--package',playerPackage(player),'--editor-project',source.file,'--editor-profile',path.join(work,'Profile'),'--editor-size',width+'x'+height,...(scene?['--editor-scene',scene]:[]),...(camera?['--editor-simulate',[...camera.position,...camera.target].join(',')]:[])],
      {env:{HB_PLAYTEST:job,HB_FIXED_DELTA:String(1/fps),HB_TRUST_DIR:(await import('./project-plugins.mjs')).trustDirectory(),HB_USER_DATA_DIR:path.join(work,'UserData')},seconds:timeoutSeconds,signal});
    const pixels=await fs.readFile(report+'.rgba').catch(()=>null);
    if(!pixels){const dir=path.join(work,'Profile','Sessions'),log=await fs.readdir(dir).then(async names=>(await Promise.all(names.filter(n=>n.endsWith('.log')).map(n=>fs.readFile(path.join(dir,n),'utf8')))).join('\n')).catch(()=>'');throw Error((run.timedOut?'화면을 '+timeoutSeconds+'초 안에 그리지 못했어요. ':'화면을 그리지 못했어요. ')+(log||run.errors).trim().slice(-2500));}
    const stats=JSON.parse(await fs.readFile(report,'utf8')),[w,h]=stats.capture||stats.canvas||[width,height],{encodePng}=await import('./png-encode.mjs');
    const {rayTracing,upscaling}=stats.graphics||{};
    return {width:w,height:h,...(rayTracing?.requested||(upscaling?.mode||'off')!=='off'?{graphics:{rayTracing,upscaling}}:{}),...(stats.renderer?.dense?{denseMeshes:{...stats.renderer.dense,gpuMs:stats.renderer.gpuTimeMs}}:{}),png:encodePng(w,h,pixels).toString('base64'),effects:stats.effects,...(stats.vr?{vr:stats.vr}:{}),...(stats.renderer?.crowds?{crowds:{...stats.renderer.crowds,gpuMs:stats.renderer.gpuTimeMs}}:{})};
  }finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});}
}

// ---- inside the running game ----
// Unsaved editor documents answer project.read, so every reader (scenes, blueprints, C++ sources) sees them.
export function overlayProject(project,overlay={}){
  const files=new Map(Object.entries(overlay).map(([name,text])=>[name,Buffer.from(text)])),read=project.read.bind(project);
  if(files.size)project.read=async name=>{const bytes=files.get(name);return bytes?{file:(await read(name)).file,size:bytes.length,bytes}:read(name);};return project;
}
// Errors thrown while a node runs carry that node: innermost node wins, inherited nodes point at the blueprint that owns them.
export async function traceNodeErrors(){
  const [{BlueprintRuntime},{blueprintGraphView,nodeTitle}]=await Promise.all([import('../prototype/blueprint-runtime.js'),import('../prototype/blueprint-model.js')]);
  let last=null,frozen=false;
  const describe=(vm,node,f)=>{const {b,g}=f,inherited=b.root.inheritance?.nodeOrigins?.[node.id],actor=vm.object(b.self);let view='event',title=node.key;try{view=inherited?.view||blueprintGraphView(b.root,g);title=nodeTitle(node,g);}catch{}
    return {blueprint:inherited?.path||actor?.blueprintAsset||b.root.inheritance?.path||b.root.name,view:(b.root.functions||[]).find(d=>d.id===view)?.name||view,node:inherited?.node||node.id,key:node.key,title,object:{id:b.self,name:actor?.name},...(f.stack?.length?{calls:f.stack.slice(-8)}:{})};};
  const mark=(error,vm,node,f)=>{if(error&&typeof error==='object'&&!error.hbNode)try{error.hbNode=describe(vm,node,f);}catch{}throw error;};
  for(const name of ['execute','evaluate']){const original=BlueprintRuntime.prototype[name];BlueprintRuntime.prototype[name]=async function(node,f,...rest){if(!frozen)last=[this,node,f];try{return await original.call(this,node,f,...rest);}catch(error){mark(error,this,node,f);}};}
  const stop=BlueprintRuntime.prototype.stop;BlueprintRuntime.prototype.stop=function(...args){frozen=true;return stop.apply(this,args);};
  const start=BlueprintRuntime.prototype.start;BlueprintRuntime.prototype.start=function(...args){frozen=false;return start.apply(this,args);};
  return {describe,here:()=>last&&describe(...last),of:error=>error?.hbNode||(last?describe(...last):null)};
}
// The test blueprint runs on its own hidden object of the first scene, added to this run only.
async function placeTestBlueprint(record,job){
  const file=job.scene||=record.manifest.startupScene,text=job.overlay?.[file]??await fs.readFile((await record.project.read(file)).file,'utf8'),scene=JSON.parse(text.replace(/^\uFEFF/,'')),{createPlacedObject}=await import('../prototype/placement-catalog.js');
  scene.objects.push({...createPlacedObject('empty',{position:[0,0,0]}),id:'hb-test',name:'Game Test',blueprintAsset:job.test.blueprint});job.overlay={...job.overlay,[file]:JSON.stringify(scene)};
}
const sameBlueprint=(path,wanted)=>path===wanted||path.endsWith('/'+wanted)||path.split('/').pop().replace('.hbblueprint.json','')===wanted;
const brief=value=>{const v=round(value),text=JSON.stringify(v)??'null';return text.length<=160?v??null:text.slice(0,160)+'…';};
const valuesOf=rows=>Object.fromEntries(rows.map(row=>[row.id??row.title,'id' in row?brief(row.value):row.value]));
// Executed nodes in order, with the inputs they read and the outputs they wrote. Rows past the limit are only counted.
const eachNode={mode:'trace',frames:[]};
async function recordTrace(options,describe,frameOf){
  const [{BlueprintRuntime},{inputValues}]=await Promise.all([import('../prototype/blueprint-runtime.js'),import('../prototype/blueprint-debug.js')]),limit=options.limit??120,rows=[],open=new Map();let more=0;
  const wanted=at=>(!options.blueprint||sameBlueprint(at.blueprint||'',options.blueprint))&&(!options.object||[at.object.id,at.object.name].includes(options.object))&&(!options.view||at.view===options.view)&&frameOf()>=(options.from??0)*fps;
  const add=(vm,node,f)=>{const at=describe(vm,node,f);if(!wanted(at))return null;if(rows.length>=limit){more++;return null;}const row={frame:frameOf(),object:at.object.name||at.object.id,...(options.blueprint?{}:{blueprint:at.blueprint}),view:at.view,node:at.node,title:at.title};rows.push(row);return row;};
  // Values are read when the node hands over to the next one, before later nodes can change them.
  const close=(row,node,f,next)=>{const inputs=inputValues(node,f).filter(v=>v.value!==undefined),output=f.outputs.get(node.id);if(inputs.length)row.in=valuesOf(inputs);if(output&&Object.keys(output).length)row.out=Object.fromEntries(Object.entries(output).map(([k,v])=>[k,brief(v)]));if(next)row.next=next;};
  const execute=BlueprintRuntime.prototype.execute,follow=BlueprintRuntime.prototype.follow,key=(node,f)=>{let own=open.get(f);if(!own)open.set(f,own=new Map());return own;};
  BlueprintRuntime.prototype.execute=async function(node,f,...rest){if(node.enabled===false||f.returned)return execute.call(this,node,f,...rest);const row=add(this,node,f),own=key(node,f),before=own.get(node.id);own.set(node.id,row);try{return await execute.call(this,node,f,...rest);}finally{if(row&&!('next' in row)&&!row.in)close(row,node,f);before===undefined?own.delete(node.id):own.set(node.id,before);if(!own.size)open.delete(f);}};
  BlueprintRuntime.prototype.follow=async function(node,pin,f){const known=open.get(f)?.has(node.id),row=known?open.get(f).get(node.id):f.g.edges.some(e=>e.from.node===node.id&&e.from.pin===pin)?add(this,node,f):null;if(row&&!row.next)close(row,node,f,pin);return follow.call(this,node,pin,f);};
  // Native call batches would hide the nodes between the first and the last one, so a traced run executes them one by one.
  const start=BlueprintRuntime.prototype.start;BlueprintRuntime.prototype.start=function(...args){this.stepRemaining??=eachNode;return start.apply(this,args);};
  return {result:()=>({trace:rows,...(more?{moreTrace:more}:{})})};
}
// Marks the wanted nodes in the blueprint text the game reads; files on disk and open documents stay as they are.
async function placeBreakpoints(project,job){
  const {graphContext,graphViewIds}=await import('../prototype/blueprint-model.js');
  for(const row of job.breakpoints){
    const text=job.overlay?.[row.blueprint]??await project.read(row.blueprint).then(async r=>(r.bytes||await fs.readFile(r.file)).toString('utf8').replace(/^\uFEFF/,'')).catch(()=>{throw Error('중단점: 블루프린트를 찾지 못했어요: '+row.blueprint);}),root=JSON.parse(text);
    const found=graphViewIds(root).filter(view=>!row.view||view===row.view||[...(root.functions||[]),...(root.macros||[])].find(d=>d.id===view)?.name===row.view).flatMap(view=>graphContext(root,view).nodes).filter(n=>n.id===row.node);
    if(!found.length)throw Error('중단점: '+row.blueprint+(row.view?' '+row.view:'')+'에 "'+row.node+'" 노드가 없어요. hbengine_blueprint_read로 id를 확인하세요.');
    for(const node of found)node.breakpoint=true;(job.overlay??={})[row.blueprint]=JSON.stringify(root);
  }
}
const round=v=>typeof v==='number'?Math.round(v*1000)/1000:Array.isArray(v)?v.map(round):v;
async function playChild(){
  let text='';for await(const chunk of process.stdin)text+=chunk;const job=JSON.parse(text),began=Date.now();
  console.log=(...values)=>console.error(...values);
  const trace=await traceNodeErrors(),{runProject}=await import('./run-project.mjs'),{readProjectManifest}=await import('./project-manifest.mjs'),{NativeWidgetLayer}=await import('./native-widget-layer.mjs'),{NativeInputQueue}=await import('./native-input-queue.mjs'),{projectBytes}=await import('./project-bytes.mjs');
  const testing=job.test?{checks:0,finished:false,failures:[],check(){this.checks++;},fail(message){if(this.finished||this.failures.length>=50)return;this.failures.push({message,seconds:round(vm?.core.time||0),...trace.here()});},finish(message){if(!this.finished){this.finished=true;this.message=message||undefined;}}}:null;
  if(testing)(await import('../prototype/features/testing-runtime.js')).testSession.current=testing;
  // The real UI layer without a window: clicks, gamepad focus and texts work as in the player. Laid out only when needed.
  const queue=new NativeInputQueue(),packets=new Map(),script=job.steps&&stepPlayer(job.steps,fps),played=[],sounds=[],stored=new Map(Object.entries(job.saved||{}).map(([key,value])=>[key,JSON.stringify(value)]));let layer,laidOut,ui,widgets;
  for(const {frame:at,...packet} of job.inputs)packets.set(at,[...packets.get(at)||[],packet]);
  const layoutUI=async()=>{if(vm?.vr?.active)widgets.place(vm,vm.vr.view(vm).head,vm.vr.view(vm).settings);if(layer?.views.size&&layer.revision!==laidOut){await layer.draw(...layer.vr?.size||[1280,720]);laidOut=layer.revision;}};
  const uiState=()=>[...layer?.views||[]].map(({state,data,navFocus})=>{const nodes=new Map(data.nodes.map(n=>[n.id,n])),shown=n=>!n||n.properties.visible!==false&&shown(nodes.get(n.parent)),texts={};for(const n of data.nodes)if(n.parent&&shown(n)){const p=n.properties;if(['ProgressBar','Slider'].includes(n.type))texts[n.name]=round(p.value);else if(n.type==='CheckBox')texts[n.name]=p.checked;else if(p.text)texts[n.name]=p.text;}
    return {object:state.owner,instance:state.instance,...(layer.navigation.menus.at(-1)?.state===state?{focus:nodes.get(navFocus)?.name||null}:{}),elements:texts};});
  const logs=[],samples=[];let running,world,vm,frame=0,stopped,failure,time=0,logCount=0,initial=new Map();
  const everyFrames=job.sampleEvery?Math.max(1,Math.round(job.sampleEvery*fps)):0;
  const pick=()=>{const objects=vm?.objects||[];if(job.watch)return job.watch.map(ref=>objects.find(o=>o.id===ref)||objects.find(o=>o.name===ref)||{missing:ref});
    return objects.filter(o=>{const before=initial.get(o.id);return !before||before!==JSON.stringify(o.position)||vm.bindings.some(b=>b.self===o.id);}).slice(0,20);};
  const describeObject=o=>o.missing?{missing:o.missing,message:'실행이 끝났을 때 이 오브젝트가 없어요(파괴됐거나 이름이 달라요).'}:{id:o.id,...(o.name!==o.id?{name:o.name}:{}),position:round(o.position),...(o.rotation?.some(Boolean)?{rotation:round(o.rotation)}:{}),...(o.scale?.some(v=>v!==1)?{scale:round(o.scale)}:{}),...(o.visible===false?{visible:false}:{}),...Object.fromEntries(['ragdoll','destruction','softBody'].filter(k=>o.gameplayDebug?.[k]).map(k=>[k,o.gameplayDebug[k]])),...(o.gameplayDebug?.vr?{vr:o.gameplayDebug.vr}:{}),...(o.gameplayDebug?.crowd?{crowd:round(o.gameplayDebug.crowd)}:{}),...(vars=>Object.keys(vars).length?{variables:vars}:{})(Object.fromEntries(vm.bindings.filter(b=>b.self===o.id).flatMap(b=>(b.root.variables||[]).map(v=>[v.name,round(b.variables.get(v.id))]))))};
  const recorder=job.trace&&await recordTrace(job.trace,trace.describe,()=>frame),breaks=[];let hit,stepsLeft=0,moreBreaks=0;
  const {debugSnapshot,inputValues}=job.breakpoints?.length?await import('../prototype/blueprint-debug.js'):{};
  const debugBreakpoint=debugSnapshot&&((state,node,scope)=>{
    state.hooks.keepInputOnBreak=true;const step=state.pending.step,stepped=stepsLeft>0&&step&&(step.mode==='into'||step.frames.includes(scope)),shot=debugSnapshot(state,node,scope),at=trace.describe(state,node,scope);
    const seen={view:at.view,node:shot.node,title:shot.title,...(shot.stack.length?{calls:shot.stack}:{}),in:valuesOf(inputValues(node,scope).filter(v=>v.value!==undefined)),variables:valuesOf(shot.variables)};
    const row=job.breakpoints.find(b=>b.blueprint===shot.file&&b.node===shot.node&&(!b.view||[at.view,shot.view].includes(b.view))&&(!b.object||[b.object].some(o=>o===shot.actor||o===at.object.name)));
    // A marked node reached for another object, or inside a call that is stepped over, does not end the step.
    if(!stepped&&(!row||stepsLeft>0)){state.continue(false);state.stepRemaining=step;return;}
    if(stepped){(hit.steps??=[]).push({object:at.object.name||shot.actor,...seen});stepsLeft--;}
    else if(row){if(breaks.length>=20)moreBreaks++;else{breaks.push(hit={frame,blueprint:shot.file,object:at.object.name||shot.actor,...seen});stepsLeft=row.step?row.count??1:0;hit.mode=row.step;}}
    state.continue(stepsLeft>0?hit.mode:false);if(recorder)state.stepRemaining??=eachNode;
  });
  try{
    await runProject(job.file,{scene:job.scene,frames:job.frames,captureState:false,debugBreakpoint,beforeWorldStop:()=>{ui=uiState();if(running?.partition)world=running.partitionState({status:'loaded'});},
      storage:{getItem:key=>stored.get(key)??null,setItem:(key,value)=>stored.set(key,value),removeItem:key=>stored.delete(key),keys:()=>[...stored.keys()]},
      presentation:async({project})=>{await layer?.dispose();layer=new NativeWidgetLayer({readBytes:name=>projectBytes(project,name)},async()=>({}));laidOut=undefined;widgets=new VRWidgets(layer);return {services:{vrUI:widgets,widgetView:layer.create,legacyWidget:layer.legacy,uiNavigation:layer.navigation,
        visualEvents:{push:event=>{if(event.type==='audio'&&!/stop/i.test(event.operation)&&sounds.length<200)sounds.push({frame,name:event.asset});}}}};},openProject:async file=>{const record=await readProjectManifest(file);if(job.test?.blueprint)await placeTestBlueprint(record,job);if(job.breakpoints?.length)await placeBreakpoints(record.project,job);overlayProject(record.project,job.overlay);return record;},
      onLog:message=>{logCount++;if(logs.length<200)logs.push({frame,message:String(message?.text??message).slice(0,2000)});},
      beforeFrame:async(at,state)=>{if(vm!==state){vm=state;initial=new Map(vm.objects.map(o=>[o.id,JSON.stringify(o.position)]));}frame=at;if(testing?.finished)return {stop:true};if(Date.now()-began>job.deadlineMs){stopped='timeout';return {stop:true};}
        if(script?.done)return {stop:true};const now=[...packets.get(at)||[],...script?.frame(at,state)||[]];if(script)for(const packet of now)played.push({frame:at,...packet});if(now.length||layer?.navigation.menus.length||state.vr)await layoutUI();if(now.length){for(const packet of now)packet.vr?(state.vrInputs??=[]).push({...packet.vr,seconds:packet.seconds}):queue.push({event:'input',packet});await queue.apply(state,layer);}},
      onFrame:(at,state,{services}={})=>{running=services;time=state.core.time;frame=at+1;if(everyFrames&&frame%everyFrames===0&&samples.length<100)samples.push({seconds:round(frame/fps),...Object.fromEntries(pick().filter(o=>!o.missing).map(o=>[o.id,round(o.position)]))});}});
  }catch(error){failure=error;}
  const node=failure&&trace.of(failure),quit=!failure&&!stopped&&!testing?.finished&&frame<job.frames&&!script?.done;
  const result={ok:!failure&&!stopped&&(!script||script.report.length===job.steps.length&&script.report.every(r=>r.ok)),seconds:round(time),frames:frame,...(quit?{stoppedBy:'Quit Game node'}:{}),...(failure?{error:{message:String(failure.message).split('\n')[0],...(node||{}),...(failure.nativeCrash?{cpp:failure.nativeCrash}:{}),...(failure.diagnostics?.length?{compileErrors:failure.diagnostics.filter(row=>row.severity==='error').slice(0,50)}:{})}}:stopped?{error:{message:'제한 시간에 닿아 '+frame+'프레임에서 멈췄어요. timeoutSeconds를 늘리거나 seconds를 줄이세요.'}}:{}),
    ...(script?{steps:script.report,...(script.report.length<job.steps.length&&script.report.every(r=>r.ok)?{stepsLeft:job.steps.length-script.report.length+(failure||stopped?'':' (seconds ran out)')}:{}),played}:{}),...(testing?{test:{checks:testing.checks,finished:testing.finished,...(testing.message?{message:testing.message}:{}),failures:testing.failures}}:{}),logs,...(logCount>logs.length?{moreLogs:logCount-logs.length}:{}),...(job.breakpoints?.length?{breaks:breaks.map(({mode,...row})=>row),...(moreBreaks?{moreBreaks}:{})}:{}),...(recorder?recorder.result():{}),...(vm?{objects:pick().map(describeObject),objectCount:vm.objects.length}:{}),...(world?{world}:{}),...(sounds.length?{sounds}:{}),...(ui?.length?{ui}:{}),...(stored.size?{saved:Object.fromEntries([...stored].map(([key,value])=>[key,JSON.parse(value)]))}:{}),...(samples.length?{samples}:{})};
  await new Promise(done=>process.stdout.write('HB_PLAY\t'+JSON.stringify(result)+'\n',done));process.exit(0);
}
if(process.argv[2]==='--play-child'&&process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await playChild();
