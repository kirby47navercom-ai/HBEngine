import {writeNativeRenderBinary} from './native-render-binary.mjs';
const cpuProfile={session:null,async start(){const {Session}=await import('node:inspector/promises');this.session=new Session();this.session.connect();await this.session.post('Profiler.enable');await this.session.post('Profiler.start');},async stop(){if(!this.session)return;const {profile}=await this.session.post('Profiler.stop');await fs.writeFile(process.env.HB_CPU_PROFILE,JSON.stringify(profile));this.session.disconnect();this.session=null;}};
// HB_HEAP_PROFILE: V8 sampling heap profile of the live heap at frame 100 (allocation stacks of retained objects).
const heapProfile={session:null,async start(){const {Session}=await import('node:inspector/promises');this.session=new Session();this.session.connect();await this.session.post('HeapProfiler.enable');await this.session.post('HeapProfiler.startSampling',{samplingInterval:32768});},async stop(){if(!this.session)return;const {profile}=await this.session.post('HeapProfiler.getSamplingProfile');await this.session.post('HeapProfiler.stopSampling');await fs.writeFile(process.env.HB_HEAP_PROFILE,JSON.stringify({profile,memory:process.memoryUsage()}));this.session.disconnect();this.session=null;}};
if(process.env.HB_HEAP_PROFILE)await heapProfile.start();
// HB_CPU_PROFILE_FROM=boot: the CPU profile covers startup (scene preparation) too, not only frames from 100.
if(process.env.HB_CPU_PROFILE&&process.env.HB_CPU_PROFILE_FROM==='boot')await cpuProfile.start();
import {closeNativeRuntime} from './native-runtime-close.mjs';
import {NativeRuntimeTelemetry} from './native-runtime-telemetry.mjs';
import {NativeModelInstances} from './native-model-instances.mjs';
import {NativePresentationQueue} from './native-presentation-queue.mjs';
import {openNativeUIPipe} from './native-ui-pipe.mjs';
import {NativeInputQueue} from './native-input-queue.mjs';
import {basePins,blueprintGraphView,fieldsFor,graphContext,nodeTitle} from '../prototype/blueprint-model.js';
import readline from 'node:readline';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
let activeGameLog=null,displayModes=null;
// Set Mouse Cursor Image: the texture scaled to fit 64 px, as RGBA with the hotspot (Windows makes the cursor).
async function cursorPixels({image,hotX=0,hotY=0}){const {loadImage,createCanvas}=await import('@napi-rs/canvas'),source=await loadImage(image),scale=Math.min(1,64/Math.max(source.width,source.height)),w=Math.max(1,Math.round(source.width*scale)),h=Math.max(1,Math.round(source.height*scale)),canvas=createCanvas(w,h),ctx=canvas.getContext('2d');ctx.drawImage(source,0,0,w,h);return {width:w,height:h,hotX:Math.max(0,Math.min(w-1,Math.round(hotX*scale))),hotY:Math.max(0,Math.min(h-1,Math.round(hotY*scale))),pixels:[...ctx.getImageData(0,0,w,h).data]};}
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import * as THREE from 'three';
import {AudioContext} from 'node-web-audio-api';
import {nativeGameStorage} from './native-game-storage.mjs';
import {migrateLegacyGameSaves} from './native-save-migration.mjs';
import {runProject} from './run-project.mjs';
import {openNativePackage,openNativeEditorProject,installNativeAssets,nativeAudioRouting,createNativeAudioContext} from './native-game-platform.mjs';
import {NativeWidgetLayer} from './native-widget-layer.mjs';
import {loadModel} from '../prototype/engine-services.js';
import {loadHeadlessModel,disposeHeadlessModel} from './headless-model.mjs';
import {createNativeSceneRenderer,createNativeProjectileMaterial} from '../prototype/native-scene-renderer.js';
import {createSky,applySceneEnvironment,syncSkyToCamera,disposeSceneEnvironment} from '../prototype/scene-environment.js';
import {scenePrimitives} from '../prototype/scene-primitives.js';
import {OutlineRendering} from '../prototype/outline-rendering.js';
import {sceneRendering,visualComponentSignature} from '../prototype/scene-rendering.js';
import {selectGameCamera} from '../prototype/game-camera.js';
import {platformEvents} from '../prototype/platform-events.js';
import {DebugCamera} from '../prototype/debug-camera.js';
import {ViewBlend} from '../prototype/view-blend.js';
import {encodePng,screenshotFile} from './png-encode.mjs';
import {createNativeVideos} from './native-video.mjs';
import {openPlayLink} from './native-play-link.mjs';

function nativeBreakpointSnapshot(vm,node,frame){
 const {b,g,outputs,stack}=frame,root=b.root,origins=root.inheritance?.nodeOrigins||{};
 const current=origins[node.id],actor=vm.object(b.self);
 const file=current?.path||actor?.blueprintAsset||root.inheritance?.path||'';
 const view=current?.view||blueprintGraphView(root,g);
 const display=value=>{
  if(value===undefined)return '미실행';
  if(typeof value==='string')return value.slice(0,256);
  if(value===null||typeof value!=='object')return String(value);
  if(Array.isArray(value))return '['+value.slice(0,8).map(item=>item!==null&&typeof item==='object'?'…':String(item).slice(0,32)).join(', ')+(value.length>8?', …':'')+']';
  return '{'+Object.keys(value).slice(0,8).map(key=>key.slice(0,24)).join(', ')+'}';
 };
 const watched=[];
 for(const watch of root.watches||[]){
  if(watch.direction!=='out'||watch.view!==view||watched.length>=40)continue;
  const graph=graphContext(root,watch.view),source=graph.nodes.find(row=>row.id===watch.node);
  if(!source)continue;
  const [pin,...members]=watch.pin.split('.');
  const output=basePins(source,'out',graph).find(row=>row.id===pin);
  let type=output?.type,info=output?.structInfo,value=outputs.get(source.id)?.[pin];
  for(const member of members){
   const fields=fieldsFor(type,info,graph.native),index=fields.findIndex(row=>row.id===member);
   value=Array.isArray(value)?value[index]:value?.[member];type=fields[index]?.type;info=fields[index]?.structInfo;
  }
  watched.push({title:nodeTitle(source,graph).slice(0,100)+' · '+watch.pin.slice(0,100),value:display(value)});
 }
 return {file,view,node:current?.node||node.id,actor:b.self,title:nodeTitle(node,g).slice(0,256),
  stack:stack.slice(-16).map(row=>row.slice(0,100)),watched,
  variables:root.variables.slice(0,32).map(row=>({title:row.name.slice(0,100),value:display(b.variables.get(row.id))}))};
}
import {installCrashReports} from './crash-report.mjs';
export async function nativeGameMain(options){
 installCrashReports(options['editor-project']?'play':'game');
 const directUIPipe=Number(options['ui-pipe-protocol'])===2?options['ui-pipe']:null,uiPipe=directUIPipe?null:await openNativeUIPipe(options['ui-pipe']),presentationQueue=new NativePresentationQueue({profile:!!options.report});let onUIQueued;
 const editor=options['editor-project'];
 if(editor&&!options['editor-state'])throw Error('편집기 플레이 저장 경로가 없어요.');
 let recordingOptions,recording,kioskReset=false,pausedVM,playPaused=false,audioHeld=false,pendingSteps=0;
 // Editor profiler: frame time (start to start), logic time (frame start to presentation), GPU time, draw calls and memory.
 const profileState={last:0,simAt:0,frames:0,sum:0,max:0,logic:0,sent:0};
 const profileFrame=(start,vm)=>{const p=profileState;if(p.last){const dt=start-p.last;p.frames++;p.sum+=dt;p.max=Math.max(p.max,dt);p.logic+=Math.max(0,start-p.simAt);}p.last=start;if(start-p.sent<500||!p.frames)return;const d=renderer?.hbDiagnostics?.()||{},m=process.memoryUsage();void write({op:'profile',fps:1000*p.frames/p.sum,frameMs:p.sum/p.frames,maxFrameMs:p.max,logicMs:p.logic/p.frames,gpuMs:d.gpuTimeMs??null,calls:d.calls??null,objects:vm.objects?.length??0,heapMB:m.heapUsed/1048576,rssMB:m.rss/1048576,paused:playPaused}).catch(()=>{});Object.assign(p,{frames:0,sum:0,max:0,logic:0,sent:start});};
 let playLink=null;const editorHost=editor?new (await import('./native-host.mjs')).NativeHost():null;
 let captureAudio=editor&&options['editor-audio-output'],captureRequested=false;
 const pack=editor?await openNativeEditorProject(editor,{scene:options['editor-scene'],spawn:options['editor-spawn']?String(options['editor-spawn']).split(',').map(Number):undefined,...(/^\d+x\d+$/.test(String(options['editor-size']||''))?{width:+String(options['editor-size']).split('x')[0],height:+String(options['editor-size']).split('x')[1]}:{width:1280,height:720}),rate:120}):await openNativePackage(options.package),assets=installNativeAssets(pack),listeners=new Set(),requests=new Map(),ticks=[],waiting=[],inputQueue=new NativeInputQueue();let serial=1,closed=false,resize,renderer,appliedFrameRate=pack.manifest.targetFrameRate||120,maxFps,platformState=null,screenshotPending=false,ejectToggle=false,lastGameCamera=null;const debugCamera=new DebugCamera(),viewBlend=new ViewBlend();let lastRendered=null; // F8 eject / Simulate free camera
 {const pose=String(options['editor-simulate']||'').split(',').map(Number);if(pose.length===6&&pose.every(Number.isFinite))debugCamera.enable(null,{position:pose.slice(0,3),target:pose.slice(3)});} // screenshotPending: Take Screenshot node, saved after the frame // platformState: last focus / gamepad mask from the player tick // Set Max FPS overrides the project frame rate
 // HB_PLAYTEST (AI play tests, tools/mcp-play.mjs): unsaved editor documents and scripted per-frame inputs for this run.
 const playtest=editor&&process.env.HB_PLAYTEST?JSON.parse(await fs.readFile(process.env.HB_PLAYTEST,'utf8')):null;if(playtest)(await import('./mcp-play.mjs')).overlayProject(pack.project,playtest.overlay);
 const uncapped=!!options.uncapped||pack.manifest.framePacing==='uncapped';
 const displaySync=pack.manifest.framePacing==='display'&&!uncapped;
 if(editor&&options['editor-take-output']){
  const target=JSON.parse(options['editor-take-target']),preset=options['editor-take-preset']||'transform';
  let settings={preset,fps:30};
  if(preset.endsWith('.hbtakepreset.json')){
   const {resolveTakePresetTree}=await import('../prototype/take-preset-inheritance.js');
   const {takePresetOptions}=await import('../prototype/take-preset-assets.js');
   const {data}=await resolveTakePresetTree(preset,async name=>({data:JSON.parse((await pack.readBytes(name)).toString('utf8').replace(/^\uFEFF/,''))}));
   settings=takePresetOptions(data);
  }
  if(!settings.sources)settings=Array.isArray(target)?{...settings,targets:target}:{...settings,sources:[{id:'editor-world',type:'world',enabled:true}]};
  recordingOptions={...settings,name:options['editor-take-name']};
 }
 const write=packet=>new Promise((resolve,reject)=>process.stdout.write(JSON.stringify(packet)+'\n',error=>error?reject(error):resolve()));
 const send=(op,data={})=>new Promise((resolve,reject)=>{const id=serial++,timer=setTimeout(()=>{requests.delete(id);reject(Error('네이티브 창 응답 시간 초과: '+op));},30000);requests.set(id,{resolve,reject,timer});(op==='ui'&&data.encoding?.startsWith('pipe-rgba8-premultiplied')&&uiPipe?uiPipe.write(data,id):write({channel:'hb.platform',op,data,id})).catch(error=>{requests.delete(id);clearTimeout(timer);reject(error);});if(op==='ui')onUIQueued?.();});
 const bridge={postSerializedMessage:text=>{void new Promise((resolve,reject)=>process.stdout.write(text+'\n',error=>error?reject(error):resolve())).catch(error=>{throw error;});},addEventListener:(type,fn)=>listeners.add(fn),removeEventListener:(type,fn)=>listeners.delete(fn),postMessage:packet=>{void write(packet).catch(error=>{throw error;});}};
 if(options['render-binary']==='1')bridge.postBinaryMessage=(text,buffers)=>{void writeNativeRenderBinary(process.stdout,text,buffers).catch(error=>{throw error;});};
 const hostFrames=[];
 const lines=readline.createInterface({input:process.stdin,crlfDelay:Infinity});
 lines.on('line',line=>{try{const packet=JSON.parse(line);if(packet.channel==='hb.render'){for(const fn of listeners)fn({data:packet});return;}if(packet.channel==='hb.platform'){const r=requests.get(packet.id);if(r){requests.delete(packet.id);clearTimeout(r.timer);packet.ok?r.resolve(packet.value):r.reject(Error(packet.error));}return;}if(editor&&packet.event==='playPause'){playPaused=packet.paused===true;return;}if(editor&&packet.event==='playStep'){playPaused=true;pendingSteps=Math.min(pendingSteps+1,60);return;}if(packet.event==='debugContinue'&&editor&&pausedVM){const vm=pausedVM;pausedVM=null;vm.continue(packet.step===true);return;}if(packet.event==='stop'){closed=true;if(pausedVM){const vm=pausedVM;pausedVM=null;vm.hooks.ignoreBreakpoints=true;vm.continue();}for(const done of waiting.splice(0))done({stop:true});}if(packet.event==='hostFrame'){if(options.report&&hostFrames.length<4096)hostFrames.push(packet);return;}if(packet.event==='kioskReset'){kioskReset=true;return;}if(packet.event==='eject'){ejectToggle=true;return;}if(packet.event==='touchDevice'){ui.setTouch(packet.enabled===true);return;}if(packet.event==='tick'){if(Array.isArray(packet.displayModes))displayModes=packet.displayModes.filter(m=>Array.isArray(m)&&m.length===2&&m.every(Number.isInteger)).slice(0,256);if(waiting.length)waiting.shift()(packet);else if(!ticks.length)ticks.push(packet);}if(packet.event==='inputBatch'){if(!Array.isArray(packet.events)||packet.events.length>4096)throw Error('네이티브 입력 묶음 오류');for(const event of packet.events)inputQueue.push(event);}if(['input','text','composition','releaseInput'].includes(packet.event))inputQueue.push(packet);if(packet.event==='resize')resize=packet;}catch(error){void write({op:'error',message:error.stack});}});
 lines.on('close',()=>{closed=true;if(pausedVM){const vm=pausedVM;pausedVM=null;vm.continue();}for(const done of waiting.splice(0))done({stop:true});for(const r of requests.values()){clearTimeout(r.timer);r.reject(Error('네이티브 창이 종료됐어요.'));}requests.clear();});
 const canvas={width:pack.manifest.width,height:pack.manifest.height,clientWidth:pack.manifest.width,clientHeight:pack.manifest.height,pixelRatio:1};
 const stateDirectory=editor?options['editor-state']:process.env.HB_NATIVE_TEST_STATE||path.join(process.env.LOCALAPPDATA||process.env.TEMP,'HBEngine/Games',pack.manifest.id);
 // Packaged games keep a run log for players and bug reports: Logs/game.log (the previous run moves to game-previous.log), up to 4 MB.
 const gameLog=activeGameLog=editor?null:(()=>{const dir=path.join(stateDirectory,'Logs'),file=path.join(dir,'game.log');let bytes=0;try{fsSync.mkdirSync(dir,{recursive:true});if(fsSync.existsSync(file))fsSync.renameSync(file,path.join(dir,'game-previous.log'));fsSync.writeFileSync(file,new Date().toISOString()+' 시작 '+pack.manifest.name+'\n');}catch{return null;}return line=>{if(bytes>4194304)return;const text=new Date().toISOString()+' '+String(line).slice(0,2000)+'\n';bytes+=text.length;try{fsSync.appendFileSync(file,text);}catch{}};})();
 const ui=new NativeWidgetLayer(pack,send,{profile:!!options.report,rawFrames:!!uiPipe,rasterPackage:editor?null:options.package,rasterPipe:directUIPipe,queued:()=>onUIQueued?.()}),videos=createNativeVideos({pack,send,rects:()=>ui.videoRects}),stats={frames:0,ms:[],resizes:0,inputs:0,renderer:null,audio:null,ui:null};
 const telemetry=new NativeRuntimeTelemetry({enabled:!!options.report,label:'game'});let runtimeError;
 try{
  if(!editor)stats.legacySaveMigration=await migrateLegacyGameSaves(stateDirectory,pack.manifest.id);
  renderer=await createNativeSceneRenderer(canvas,error=>{throw error;},{bridge,graphicsAPI:options['graphics-api']||pack.manifest.nativeGraphicsAPI||'auto'});
  // Test switches: HB_SPRITE_BATCH=0 turns sprite batching off; HB_STATIC_GROUPS=0 turns static group skipping off; HB_HOST_STATIC=0 turns host static sets off; HB_MATRIX_ONLY=0 sends full draw records for moved draws; HB_FIXED_DELTA=<seconds> replaces every frame delta (deterministic runs); HB_CAPTURE_FRAME/HB_CAPTURE_OUT save that frame's RGBA.
  if(process.env.HB_OCCLUSION==='0')renderer.hbOcclusionCulling=false;if(process.env.HB_SPRITE_BATCH==='0')renderer.hbSpriteBatching=false;if(process.env.HB_HOST_STATIC==='0')renderer.hbHostStatic=false;if(process.env.HB_MATRIX_ONLY==='0')renderer.hbMatrixOnlyUpdates=false;if(process.env.HB_STATIC_GROUPS==='0')(await import('../prototype/static-groups.js')).staticConfig.enabled=false;
  if(editor)console.error('플레이 시작 · '+(pack.manifest.startupScene||''));
  await write({op:'ready',timingReport:!!options.report,compactFrameResponses:!options.report,rate:pack.manifest.targetFrameRate||120,displaySync,uncapped});
  // Debugger attach files and hot reload requests of this Play (<profile>/Play/<session> is the state folder).
  if(editor)playLink=await openPlayLink({profile:path.dirname(path.dirname(path.resolve(options['editor-state']))),projectFile:editor,host:editorHost}).catch(error=>{console.error('C++ 디버깅 연결을 준비하지 못했어요: '+error.message);return null;});
  const result=await runProject(editor||path.join(pack.root,'game.hbpack.json'),{interactive:true,developerRun:!!editor,...(playtest?{frames:playtest.frames,inputs:playtest.inputs}:{}),lazyPhysics:true,viewportSize:()=>[canvas.width,canvas.height],onWindow:async settings=>{if(settings.maxFps!==undefined){maxFps=settings.maxFps;return;}if(settings.cursorImage!==undefined){return send('window',{cursorImage:settings.cursorImage?await cursorPixels(settings.cursorImage):null});}if(settings.screenshot){screenshotPending=true;return;}return send('window',settings);},onRumble:settings=>send('rumble',settings),onLoading:(active,scene)=>send('loading',{active,text:pack.manifest.loadingText||'불러오는 중…'}),onLog:editor?message=>console.error('[print] '+String(message).slice(0,2000)):gameLog?message=>gameLog(message?.text??message):undefined,captureState:!!options.report,profile:!!options.report,storage:nativeGameStorage(stateDirectory),nativeHost:pack.host||editorHost,openProject:async()=>pack,saveDirectory:path.join(stateDirectory,'Saves'),
   debugBreakpoint:editor?((vm,node,scope)=>{
    pausedVM=vm;
    if(closed){pausedVM=null;vm.hooks.ignoreBreakpoints=true;queueMicrotask(()=>vm.continue());return;}
    let snapshot;
    try{snapshot=nativeBreakpointSnapshot(vm,node,scope);}
    catch{snapshot={node:node.id,actor:scope.b.self,title:node.key};}
    void write({op:'debugBreak',...snapshot}).catch(()=>{pausedVM=null;vm.continue();});
   }):undefined,
   presentation:async({world,meshes,objects,readAsset,project,data})=>{
    if(stats.frames)await renderer.hbReleaseScene();const models=new Set(),modelInstances=new NativeModelInstances(name=>/\.(gltf|glb)$/i.test(name)?loadHeadlessModel(project,name,{geometry:true,loadTexture:assets.modelTexture}):loadModel(name),disposeHeadlessModel),primitives=scenePrimitives({color:0x9faa91,roughness:.8,metalness:0});
    const visual=sceneRendering({read:readAsset,fileUrl:pack.url,loadTexture:assets.texture,loadModel:async name=>{const loaded=await modelInstances.acquire(name);loaded.object.traverse(node=>{node.userData.hbNativeModelVisible=node.visible;});models.add(loaded.object);const lease=loaded.object.userData.hbModelInstanceLease;if(lease){const release=lease.dispose;lease.dispose=()=>{models.delete(loaded.object);release();};}return loaded;},current:id=>meshes.get(id),all:()=>{if(meshes.hbVersion===undefined)return [...meshes.values()];if(meshes.hbList?.version!==meshes.hbVersion)meshes.hbList={version:meshes.hbVersion,list:[...meshes.values()]};return meshes.hbList.list;},runtimeWorld:()=>objects,gameRenderer:renderer,error:message=>{throw Error(message);}});
    // Sync all native component changes, including runtime mesh/visibility swaps.
    const signature=object=>visualComponentSignature(object),slowSignature=value=>JSON.stringify(JSON.parse(value).filter(c=>c.type!=='SpriteRenderer').map(c=>c.type==='MeshRenderer'?{...c,properties:{...c.properties,visible:undefined}}:c));
    const disposeVisual=group=>{for(const model of models){let at=model;while(at&&at!==group)at=at.parent;if(at===group){disposeHeadlessModel(model);models.delete(model);}}visual.dispose(group);};
    const updateVisual=async(object,group)=>{
     const before=group.userData.componentSignature;if(before===undefined)return;
     const next=signature(object);if(before===next)return visual.syncSprite(object);
     if(slowSignature(before)===slowSignature(next)){const p=object.components?.find(c=>c.type==='MeshRenderer')?.properties;if(p)group.traverse(child=>{if(child.isMesh&&!child.userData.sprite&&child.userData.objectId===object.id)child.visible=(child.userData.hbModelOverrides?.visible??child.userData.hbNativeModelVisible??true)&&p.visible!==false&&p.enabled!==false;});const result=await visual.syncSprite(object);group.userData.componentSignature=next;return result;}
     if(visual.meshRendererProperties(object))return visual.syncSprite(object);
     const replacement=primitives.build(object);replacement.userData.objectId=object.id;replacement.position.copy(group.position);replacement.rotation.copy(group.rotation);replacement.scale.copy(group.scale);replacement.visible=group.visible;
     const parent=group.parent,children=group.children.filter(c=>meshes.get(c.userData.objectId)===c);meshes.set(object.id,replacement);parent?.add(replacement);
     try{await visual.build(object,replacement);replacement.userData.hbVisualReady=true;}catch(error){meshes.set(object.id,group);replacement.removeFromParent();disposeVisual(replacement);throw error;}
     for(const child of children)replacement.add(child);group.removeFromParent();disposeVisual(group);
    };
    const ambientLight=new THREE.HemisphereLight(0xffffff,0x444444,1),sky=createSky(world,renderer);world.add(ambientLight);const environment=()=>applySceneEnvironment({scene:world,environment:data.environment,surface:data.surface,runtimeSettings:data.runtime,ambientLight,mainRenderer:renderer,...sky,objects});
    const outlines=new OutlineRendering(world);return {visual,sky,environment,modelInstances,outlines,buildBase:primitives.build,prepareVisual:visual.build,update:updateVisual,remove:(_object,group)=>{if(group)disposeVisual(group);},services:{...visual,outlines,mesh:id=>meshes.get(id),camera:()=>null,audioPlayback:true,mouseCapture:async enabled=>{const result=await send('mouseCapture',{enabled});captureRequested=enabled;return result;},renderProjectiles:true,projectileMaterial:createNativeProjectileMaterial,video:videos,widgetView:ui.create,uiNavigation:ui.navigation,legacyWidget:ui.legacy,screenFlash:ui.flash,statsOverlay:ui.setStats,displayModes:()=>displayModes,display:settings=>renderer?.hbSetPlayerSettings?.(settings),audioRouting:hooks=>{const createContext=()=>createNativeAudioContext(AudioContext,{silent:!!options.silent,onFallback:state=>{stats.audioDevice=state;console.error('소리 장치를 열지 못해 무음으로 실행해요: '+state.reason);}});const routing=nativeAudioRouting({...hooks,stream:pack.stream,size:async name=>(await pack.project.read(name)).size,openSound:settings=>videos.sound(settings)},createContext);return routing;}},dispose:()=>{outlines.dispose();ui.dropLegacy();disposeSceneEnvironment(world);sky.skyDome.geometry.dispose();sky.skyDome.material.dispose();sky.cloudGroup.traverse(node=>{node.geometry?.dispose();node.material?.dispose();});for(const group of meshes.values())visual.dispose(group);visual.dispose2D();primitives.dispose();for(const model of models)disposeHeadlessModel(model);models.clear();modelInstances.dispose();}};
   },
   beforeFrame:async(frame,vm,services,{reloadNative})=>{if(!frame)playLink?.setReload(reloadNative);presentationQueue.throwIfFailed();if(closed||options.frames!==undefined&&frame>=options.frames){await presentationQueue.flush();return {stop:true};}const tick=ticks.shift()||await new Promise(resolve=>waiting.push(resolve));if(tick.stop){await presentationQueue.flush();return tick;}if(resize){canvas.pixelRatio=resize.pixelRatio||1;canvas.clientWidth=resize.width;canvas.clientHeight=resize.height;renderer.setSize(resize.width,resize.height,false);resize=null;stats.resizes++;}if(ejectToggle){ejectToggle=false;if(debugCamera.enabled)debugCamera.disable();else debugCamera.enable(lastGameCamera);}if(debugCamera.enabled){debugCamera.consume(inputQueue.events.splice(0));debugCamera.update(tick.delta,canvas.width/canvas.height);}else stats.inputs+=await inputQueue.apply(vm,ui);stats.debugCamera=debugCamera.enabled;platformState=await platformEvents(platformState,tick,vm);if(kioskReset){kioskReset=false;await vm.hooks.operation('gameReset',{},null,vm);await vm.releaseInput();ui.releaseInput();stats.kioskResets=(stats.kioskResets||0)+1;}if(recordingOptions){
    services.beginTake(recordingOptions);recordingOptions=null;recording=true;
   }
   if(captureAudio&&services.audioCaptureState().state==='idle')
    await services.beginAudioCapture({maxSeconds:60,maxBytes:32*1024*1024});
   if(playPaused!==audioHeld){audioHeld=playPaused;void Promise.resolve(services.pauseAudio(audioHeld)).catch(()=>{});}
   profileState.simAt=performance.now();const held=playPaused&&!(pendingSteps>0&&pendingSteps--);return {paused:held,delta:process.env.HB_FIXED_DELTA?Number(process.env.HB_FIXED_DELTA):playPaused?1/(pack.manifest.targetFrameRate||60):Math.max(.000001,Math.min(.25,tick.delta))};},
   beforeWorldStop:async (services,reason)=>{
    if(captureRequested){await send('mouseCapture',{enabled:false});captureRequested=false;}
    if(reason!=='LevelTransition'&&captureAudio&&services.audioCaptureState().state!=='idle'){
     const captured=await services.endAudioCapture();
     if(captured.info.frames){await fs.writeFile(captureAudio,captured.bytes,{flag:'wx'});captureAudio=null;}
     services.acceptAudioCapture();
    }
    if(recording){const take=services.endTake();recording=false;if(take.tracks.length)await fs.writeFile(options['editor-take-output'],JSON.stringify(take),{flag:'wx'});}
   },
   onFrame:async(frame,vm,{world,meshes,services,presentation,fallback,profile:frameProfile})=>{const start=performance.now();stats.openVideos=videos.size;if(frame===0)vm.hooks.game.state.renderCapabilities={...vm.hooks.game.state.renderCapabilities,screenFracture:true};renderer.hbSetScreenFracture(vm.hooks.game.state.screenFracture);if(editor)profileFrame(start,vm);const drawUI=async()=>{await ui.draw(canvas.width,canvas.height,canvas.pixelRatio);if(frameProfile&&options.report)frameProfile.ui={...ui.lastProfile,frame};};const requestedRate=maxFps??vm.hooks.game.state.runtimeSettings?.frameRate;if(requestedRate!==undefined){if(!Number.isInteger(requestedRate)||requestedRate<15||requestedRate>240)throw Error("Native runtime frame rate invalid");if(requestedRate!==appliedFrameRate){await send("frameRate",{rate:requestedRate});appliedFrameRate=requestedRate;}}stats.frameRate=appliedFrameRate;stats.canvas=[canvas.width,canvas.height];stats.framePacing={mode:uncapped?'uncapped':displaySync?'display':'target',targetRate:appliedFrameRate};const {camera,visual}=await presentationQueue.prepare(async()=>{const aspect=canvas.width/canvas.height,split=vm.sequenceCamera?null:vm.localPlayers?.views(),picked=selectGameCamera(vm.objects,{width:canvas.width,height:canvas.height},vm.sequenceCamera||vm.viewTarget?.id,id=>meshes.get(id),{players:split})||fallback,chosen=split?picked:viewBlend.resolve(lastRendered,picked,vm.viewTarget,vm.core.time),camera=debugCamera.enabled&&debugCamera.camera?debugCamera.camera:chosen;lastGameCamera=chosen;lastRendered=chosen;if(camera===fallback){if(camera.isOrthographicCamera){camera.left=-7*aspect;camera.right=7*aspect;}else camera.aspect=aspect;camera.updateProjectionMatrix();}const visual=presentation.visual;presentation.environment();syncSkyToCamera(presentation.sky,camera,vm.core.delta);renderer.hbTime=vm.core.time;visual.updateMaterialTime(vm.core.time);visual.tickParticles(vm.objects,0,true,{all:true});visual.syncDecals();const preparingTextures=presentation.modelInstances.prepareVisible();if(preparingTextures)await preparingTextures;return {camera,visual};},{renderOnly:true});ui.placeWorld(vm,camera,canvas.width,canvas.height);if(frame===0)await drawUI();presentation.outlines.sync(vm.objects,id=>meshes.get(id));const views=camera.userData.gameViews,beforeView=c=>{syncSkyToCamera(presentation.sky,c,0);const region=views?.find(v=>v.camera===c)?.region||[0,0,1,1];presentation.outlines.view(c,region[2]*canvas.width,region[3]*canvas.height);};if(!views)beforeView(camera);visual.prepare2D(renderer,world,camera);visual.renderBloom(renderer,world,camera,vm.objects,beforeView);if(frame===0)await renderer.hbFinishFrame();else await presentationQueue.submitFrame(()=>renderer.hbFinishFrame(),mark=>{onUIQueued=mark;return drawUI().finally(()=>{onUIQueued=null;mark();});});if(frame===0){const deadline=performance.now()+60000;while(renderer.hbDiagnostics().shaderPreparation?.pending){const state=renderer.hbDiagnostics().shaderPreparation;if(state.error)throw Error(state.error);if(performance.now()>deadline)throw Error('DirectX 초기 셰이더 준비 시간 초과');await new Promise(resolve=>setTimeout(resolve,25));visual.renderBloom(renderer,world,camera,vm.objects,beforeView);await renderer.hbFinishFrame();}stats.preparationMS=performance.now()-start;}if(frameProfile){frameProfile.renderAndHUDMs=performance.now()-start;frameProfile.frameWorkMs=frameProfile.runtimeMs+frameProfile.renderAndHUDMs;}if(process.env.HB_CPU_PROFILE&&frame===100&&process.env.HB_CPU_PROFILE_FROM!=='boot')await cpuProfile.start();if(process.env.HB_HEAP_PROFILE&&frame===100)await heapProfile.stop();if(options.report&&frame===0)await fs.writeFile(options.report+'.ready.json',JSON.stringify({pid:process.pid,windowReady:true}));if(vm.sceneRequest)await presentationQueue.flush();stats.frames++;if(screenshotPending){screenshotPending=false;await presentationQueue.flush();const shot=await renderer.hbCaptureRGBA(),file=await screenshotFile(fs,path,path.join(stateDirectory,'Screenshots'));await fs.writeFile(file,encodePng(shot.width,shot.height,shot.rgba));stats.screenshots=[...(stats.screenshots||[]),file];}if(process.env.HB_CAPTURE_FRAME&&frame===Number(process.env.HB_CAPTURE_FRAME)){await presentationQueue.flush();const capture=await renderer.hbCaptureRGBA();await fs.writeFile(process.env.HB_CAPTURE_OUT,Buffer.from(capture.rgba));await fs.writeFile(process.env.HB_CAPTURE_OUT+'.json',JSON.stringify({width:capture.width,height:capture.height}));}if(options.report){if(stats.ms.length<4096)stats.ms.push(performance.now()-start);if(frame%30===0){stats.modelCache=presentation.modelInstances.diagnostics();telemetry.sample(frame);stats.runtimeTelemetry=telemetry.snapshot();stats.liveMemory=process.memoryUsage();stats.peakSampledRSS=Math.max(stats.peakSampledRSS||0,stats.liveMemory.rss);}stats.renderer=renderer.hbDiagnostics();stats.audio=services.audioState();stats.ui=ui.diagnostics();stats.lastInput=vm.inputSnapshot();}await write({op:'frameDone'});}
  });
  await presentationQueue.flush();await cpuProfile.stop();stats.presentationQueue=presentationQueue.diagnostics();if(options.report){await send('timingFlush');stats.renderer=renderer.hbDiagnostics();stats.finalUI=ui.diagnostics();stats.hostFrames=hostFrames;}stats.frameTimingMode='simulation-and-submission';
  stats.inputQueue={applied:inputQueue.applied,coalesced:inputQueue.coalesced,releases:inputQueue.releases};stats.logic=result;stats.memory=process.memoryUsage();stats.runtime='win32-'+(stats.renderer?.backend==='D3D12-11on12'?'d3d12-11on12':stats.renderer?.backend==='D3D12'?'d3d12':'d3d11')+'-v8';stats.webview=false;if(options.report){telemetry.sample(stats.frames);stats.runtimeTelemetry=telemetry.snapshot();await fs.writeFile(options.report,JSON.stringify(stats,null,2));const capture=await send('capture');if(capture?.rgba)await fs.writeFile(options.report+'.rgba',Buffer.from(capture.rgba));}
  return stats;
 }catch(error){runtimeError=error;throw error;}finally{await closeNativeRuntime([()=>playLink?.close(),()=>telemetry.close(),()=>presentationQueue.flush(),()=>uiPipe?.close(),()=>ui.dispose(),()=>renderer?.dispose(),()=>assets.restore(),()=>pack.close?.(),()=>{for(const r of requests.values()){clearTimeout(r.timer);r.reject(Error('게임 실행 종료'));}requests.clear();},()=>lines.close()],runtimeError);}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){console.log=(...values)=>console.error(...values);const args=process.argv.slice(2),options={};for(let i=0;i<args.length;i++){if(args[i]==='--silent')options.silent=true;else options[args[i].slice(2)]=args[++i];}if(options.frames!==undefined){options.frames=Number(options.frames);if(!Number.isInteger(options.frames)||options.frames<0||options.frames>36000)throw Error('검사 프레임은 0–36000 정수여야 해요.');}nativeGameMain(options).then(()=>{process.stdout.write(JSON.stringify({op:'quit'})+'\n');}).catch(error=>{activeGameLog?.('오류 '+String(error?.stack||error));process.stdout.write(JSON.stringify({op:'error',message:error.stack})+'\n');process.exitCode=1;});}
