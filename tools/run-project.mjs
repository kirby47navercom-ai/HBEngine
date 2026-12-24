import {frameCost} from '../prototype/frame-cost.js';
import {watchStaticGroup} from '../prototype/static-groups.js';
import {touchComponents,touchTransform} from '../prototype/object-revision.js';
import {projectText,projectBytes} from './project-bytes.mjs';
import {worldAssetKind,loadWorldVisual,prepareWorldColliders} from '../prototype/world-rendering.js';
import {RuntimeGame} from '../prototype/runtime-game.js';
import {gameHttp} from './game-http.mjs';
import {registerSessionProvider} from '../prototype/session-provider.js';
import {createLanSessions} from './lan-sessions.mjs';
import {createPersistentQueries} from '../prototype/runtime-storage.js';
import {readDistribution} from './distribution.mjs';
import {openPlatform} from './steam-platform.mjs';
import {localLobbies} from './local-lobbies.mjs';
import {projectPacks} from './content-packs.mjs';
import {nativeSpawnRequest} from '../prototype/native-spawn.js';
import {nativeBindings,mergeNativeReply} from '../prototype/native-module-query.js';
import {resolveSprite} from '../prototype/sprite-import.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import * as THREE from 'three';
import {DebugDraw} from '../prototype/debug-draw.js';
import {readProjectManifest} from './project-manifest.mjs';
import {activatePlugins} from './project-plugins.mjs';
import {NativeHost} from './native-host.mjs';
import {openWorldCells,boundsReader} from './world-cells.mjs';
import {expandPlacements} from './placement.mjs';
import {readNativeFiles} from './native-project.mjs';
import {nativeDiagnosticText} from './native-diagnostics.mjs';
import {loadHeadlessModel,disposeHeadlessModel} from './headless-model.mjs';
import {SpriteRigPose} from '../prototype/sprite-rig-runtime.js';
import {validScene} from '../prototype/model.js';
import {validAsset} from '../prototype/asset-documents.js';
import {preparePlayWorld,resolvePlayAsset} from '../prototype/play-world.js';
import {componentDefaults,enabledComponent} from '../prototype/scene-components.js';
import {tileCollisionBoxes} from '../prototype/two-d-assets.js';
import {validInputPacket} from '../prototype/runtime-input.js';
import {createGameCamera,selectGameCamera,fallbackGameCamera} from '../prototype/game-camera.js';
import {BlueprintRuntime} from '../prototype/blueprint-runtime.js';
import {engineOperations} from '../prototype/engine-services.js';
import {nativeRequestWorld} from '../prototype/native-model.js';
import {nativeWorldClient,advanceNativeFrames} from '../prototype/native-transport.js';
import {validValue} from '../prototype/blueprint-model.js';
import {nativeReloadPlan,applyNativeReload} from '../prototype/native-reload.js';
import {canonicalNativeText} from '../prototype/native-model.js';
// Native Vec3 components are float32; .01f rounds just below JS .01.
export function validNativeTransform(state){return validValue('transform',state)&&state.scale.every(v=>v>=Math.fround(.01))&&['position','rotation','scale'].every(key=>state[key].every(v=>Math.abs(v)<=(key==='position'?1000000:10000)));}

// Visual group map with a mutation version, so per-frame consumers can reuse one array of its values.
function versionedMap(map){map.hbVersion=0;for(const name of ['set','delete','clear']){const original=Map.prototype[name];Object.defineProperty(map,name,{value(...args){map.hbVersion++;return original.apply(map,args);},enumerable:false,configurable:true,writable:true});}return map;}
let lanReady=false;
export async function runProject(file,{scene:scenePath,frames=180,delta=1/60,inputs=[],onFrame,nativeDefaults={},preserveInputOnTravel=true,saveDirectory,storage:storageAdapter,interactive=false,viewportSize,onLog,onWindow,onRumble,onLoading,beforeFrame,beforeWorldStop,debugBreakpoint,presentation:display,openProject=readProjectManifest,nativeHost,lazyPhysics=true,partitionDeterministic=false,captureState=true,profile=false,developerRun=true,session,platformServices,updates,packs:gamePacks,onRestart}={}){
  if(typeof interactive!=='boolean'||!Number.isInteger(frames)||frames<0||frames>36000||!Number.isFinite(delta)||delta<=0||delta>1||!Array.isArray(inputs)||inputs.length>10000||inputs.some(input=>!Number.isInteger(input.frame)||input.frame<0||input.frame>=frames||!validInputPacket(input)))throw Error('실행 프레임·시간·입력 시나리오를 확인하세요.');
  if(typeof lazyPhysics!=='boolean'||typeof captureState!=='boolean'||typeof profile!=='boolean')throw Error('실행 메모리 옵션을 확인하세요.');
  const opened=await openProject(path.resolve(file)),{project,manifest}=opened,readText=async name=>projectText(project,name);let nativeFiles,cells=null;const readAsset=async name=>cells?.asset(name)||JSON.parse(await readText(name));
  await activatePlugins(opened,message=>onLog?.(message));
  const sourceRoot=developerRun?project.root||path.dirname(path.resolve(file)):undefined;
  // Editor play and logic runs stay on this PC; a packaged game opens its sessions to the network.
  if(!lanReady){lanReady=true;registerSessionProvider(createLanSessions({bind:process.env.HB_NET_BIND||(developerRun?'127.0.0.1':'0.0.0.0')}));}
  const game=new RuntimeGame(),host=nativeHost||new NativeHost(),world=new THREE.Scene(),meshes=versionedMap(new Map()),models=new Map(),logs=[],windowRequests=[],debugDraw=new DebugDraw(),visualEvents=[],savedGames=new Map(),sceneHistory=[];let quitRequested=false,vm,services,objects,prepared,builds,currentScene=scenePath||manifest.startupScene,uniqueBuilds=[],frame=0,fallback,carriedInput,presentation,failure,allowLocalHttp=false;
  const sessionGame={id:manifest.id||manifest.name,version:String(manifest.gameVersion||manifest.version||'1')};if(session)game.session=await session(sessionGame);
  const frameProfiles=[],startupNative=profile?{calls:0,functionCalls:0,rpcCalls:0,wallMs:0}:null;let nativeFrameProfile=startupNative;
  const previousQueries=host.persistentQueries,ownedQueries=createPersistentQueries({readAsset,readSave:async slot=>saveDirectory?fs.readFile(path.join(saveDirectory,encodeURIComponent(slot)+'.json'),'utf8').catch(e=>{if(e.code==='ENOENT')return null;throw e;}):savedGames.get(slot)??null,writeSave:async(slot,text)=>{if(saveDirectory){await fs.mkdir(saveDirectory,{recursive:true});const file=path.join(saveDirectory,encodeURIComponent(slot)+'.json');await fs.writeFile(file+'.tmp',text);await fs.rename(file+'.tmp',file);}if(captureState||!saveDirectory)savedGames.set(slot,text);},deleteSave:async slot=>{savedGames.delete(slot);if(saveDirectory)await fs.unlink(path.join(saveDirectory,encodeURIComponent(slot)+'.json')).catch(e=>{if(e.code!=='ENOENT')throw e;});}});
  host.persistentQueries=ownedQueries;
  const pendingVisuals=new WeakMap();
  const storage=storageAdapter||{getItem:key=>savedGames.get(key)??null,setItem:(key,value)=>savedGames.set(key,value),removeItem:key=>savedGames.delete(key),keys:()=>[...savedGames.keys()]};
  // Store platform, one for the whole run (levels come and go). The game window opens it early, for the Steam overlay.
  const distribution=await readDistribution(opened),platform=platformServices||await openPlatform({settings:distribution,storage,lobbies:saveDirectory?localLobbies(path.join(path.dirname(saveDirectory),'Lobbies')):undefined,session:String(process.pid),log:message=>onLog?.(message)});
  if(platform.sessions)registerSessionProvider(platform.sessions);
  const packs=gamePacks||projectPacks(distribution,project);if(!gamePacks)await packs.start();let packAssets=async()=>{};packs.onChange((id,on)=>packAssets(id,on));
  const releaseModel=id=>{disposeHeadlessModel(models.get(id));models.delete(id);};
  const clearModels=()=>{presentation?.dispose?.();presentation=null;for(const id of models.keys())releaseModel(id);for(const group of meshes.values())group.userData.spriteSkin?.dispose();};
  // Physics moves change only the transform: no component announcement or visual re-sync (update() does both).
  const moved=object=>{touchTransform(object);const mesh=meshes.get(object.id);if(mesh){mesh.position.fromArray(object.position);mesh.rotation.set(...object.rotation.map(THREE.MathUtils.degToRad));mesh.scale.fromArray(object.scale);}};
  const update=(object,syncVisual=true)=>{touchTransform(object);touchComponents(object);const mesh=meshes.get(object.id);if(mesh){mesh.position.fromArray(object.position);mesh.rotation.set(...object.rotation.map(THREE.MathUtils.degToRad));mesh.scale.fromArray(object.scale);mesh.visible=object.visible;if(!syncVisual||object.poolActive===false)return;return !mesh.userData.hbVisualReady?prepareVisual(object).then(()=>{touchComponents(object);return presentation?.update?.(object,mesh);}):presentation?.update?.(object,mesh);}};
  const build=object=>{const group=presentation?.buildBase?.(object)||new THREE.Group();group.userData.objectId=object.id;const p=enabledComponent(object,'Camera');if(p&&!presentation?.buildBase){const camera=createGameCamera(p);group.add(camera);group.userData.gameCamera=camera;}meshes.set(object.id,group);world.add(group);watchStaticGroup(group,object);update(object,false);return group;};
  const buildVisual=async object=>{if(presentation?.prepareVisual)return presentation.prepareVisual(object,meshes.get(object.id));const name=object.components?.find(c=>c.type==='MeshRenderer')?.properties?.mesh||object.asset;if(worldAssetKind(name)){const model=await loadWorldVisual(name,readAsset);meshes.get(object.id).add(model);models.set(object.id,model);}else if(name&&/\.(gltf|glb)$/i.test(name)){const loaded=await loadHeadlessModel(project,name),group=meshes.get(object.id);models.set(object.id,loaded.object);group.add(loaded.object);group.userData.animations=loaded.animations;}else if(name&&enabledComponent(object,'AnimationGraph'))throw Error('화면 없는 모델 애니메이션에는 glTF/GLB를 사용하세요: '+name);const skin=object.components?.find(c=>c.type==='SpriteSkin'&&c.properties?.enabled!==false)?.properties;if(!skin?.rig)return;if(!object.components.some(c=>c.type==='SpriteRenderer'&&c.properties?.enabled!==false))throw Error('Sprite Skin에는 활성 Sprite Renderer가 필요해요.');const data=await readAsset(skin.rig);await resolveSprite(await readAsset(data.sprite),readAsset);const pose=new SpriteRigPose(data,{requireSprite:true}),group=meshes.get(object.id);group.add(pose.group);group.userData.spriteSkin=pose;group.userData.animations=[...group.userData.animations||[],...pose.animations];};
  const prepareVisual=object=>{const group=meshes.get(object.id);if(!group||object.poolActive===false||group.userData.hbVisualReady)return Promise.resolve();let job=pendingVisuals.get(group);if(!job){job=Promise.resolve().then(()=>buildVisual(object)).then(()=>{group.userData.hbVisualReady=true;},error=>{pendingVisuals.delete(group);throw error;});pendingVisuals.set(group,job);}return job;};
  const openWorld=async(data,scenePath,travelArguments={})=>{
    if(!validScene(data))throw Error('장면 데이터 검증 실패: '+scenePath);
    nativeFiles=await readNativeFiles(project); // each level builds from the files as they are now
    // data is read (or cloned) for this request only, so its objects are used without another copy.
    const configPath=data.runtime?.gameConfig||manifest.gameConfig;
    cells=null;const levelReaders={readAsset,readText,readBytes:name=>projectBytes(project,name),project};cells=await openWorldCells(data,levelReaders);if(!cells)data=await expandPlacements(data,{...levelReaders,bounds:boundsReader(levelReaders)});for(const warning of cells?.warnings||[])onLog?.('월드 파티션: '+warning);
    const authored=cells?cells.persistent:data.objects;for(const o of authored){const defaults=nativeDefaults[o.id]||nativeDefaults[o.blueprintAsset];if(defaults)o.overrides={...o.overrides,nativeProperties:{...o.overrides?.nativeProperties,...defaults}};}prepared=await preparePlayWorld(authored,{...data.runtime,gameConfig:configPath||'',...(currentScene===manifest.startupScene&&manifest.spawnOverride?{spawnOverride:manifest.spawnOverride}:{})},{game,gameInstance:manifest.gameInstance||'',travelArguments,readAsset,readText,listAssets:()=>project.files(),buildNative:(header,source,entry={})=>host.build(header,source,{files:nativeFiles,sourceRoot,...entry})});objects=prepared.objects;builds=prepared.builds;fallback=fallbackGameCamera(data.runtime?.dimension||'3d');
    if(cells?.classes.length)await prepared.prepareLevel(cells.classes);
    await host.trimWorlds?.(new Set([...builds.values()].map(build=>build.token)));
    clearModels();world.clear();meshes.clear();currentScene=scenePath;sceneHistory.push({scene:currentScene,frame});allowLocalHttp=developerRun&&!!configPath&&(await readAsset(configPath)).allowLocalHttp===true;presentation=await display?.({world,meshes,objects,prepared,project,manifest,readAsset,readText,data,update});
    objects.forEach(build);for(const object of objects)if(object.parent)meshes.get(object.parent)?.add(meshes.get(object.id));
    await prepareWorldColliders(objects,readAsset);
    for(const object of objects)await prepareVisual(object);
    let files=await project.files();packAssets=async(_id,on)=>{files=await project.files();if(on&&prepared.spawnCatalog.fullPrepared)await prepared.spawnCatalog.includeFiles(files);};
    services=engineOperations({game:game,scenePath,sessionGame,headless:true,visualEvents,persistentQueries:host.persistentQueries,storage,platform,distribution,packs,updates,restartGame:onRestart&&(()=>{onRestart();quitRequested=true;}),storageKey:key=>key,prepareLevel:prepared.prepareLevel,partition:cells,partitionDeterministic:!interactive||partitionDeterministic,spawnCatalog:prepared.spawnCatalog,gameplay:prepared.gameplay,physicsOptions:{...prepared.physicsOptions,lazyDimensions:lazyPhysics,staticCache:true,partialSync:true,profile},readAsset,update,moved,remove:object=>{presentation?.remove?.(object,meshes.get(object.id));releaseModel(object.id);meshes.get(object.id)?.userData.spriteSkin?.dispose();meshes.get(object.id)?.removeFromParent();meshes.delete(object.id);},mesh:id=>meshes.get(id),meshes:()=>[...meshes.values()],scene:()=>world,asset:async(name,kind)=>resolvePlayAsset(files,typeof name==='string'&&project.redirect?project.redirect(name):name,kind),modelGeometry:async name=>{const loaded=await loadHeadlessModel(project,name,{geometry:true});return {object:loaded.object,release:()=>disposeHeadlessModel(loaded.object)};},spriteFrame:async(object,sprite)=>{await resolveSprite(await readAsset(sprite),readAsset);object.currentSprite=sprite;visualEvents.push({type:'spriteFrame',object:object.id,path:sprite});},httpRequest:request=>gameHttp(request,{allowLocal:allowLocalHttp}),crowdModel:name=>loadHeadlessModel(project,name,{geometry:true}),...presentation?.services,build:object=>{const group=build(object);group.userData.ready=prepareVisual(object);return group;}});// build stays last: the presentation has a build(object,group) of its own
    if(display&&services.partition&&cells.settings.hlod){const [{openWorldHlod},{WorldStandIns}]=await Promise.all([import('./world-hlod-files.mjs'),import('../prototype/world-stand-ins.js')]),hlod=await openWorldHlod(project,scenePath);if(hlod)services.partition.standIns=new WorldStandIns(world,hlod,{...cells.settings,instant:services.partition.deterministic==='all',error:message=>onLog?.(message)});}
    const native=async(request,build)=>{const nativeAt=profile?performance.now():0;build??=builds.get((()=>{const o=objects.find(o=>o.id===request.self);return o?.blueprintAsset||o?.nativeBuildAsset;})());if(!build)throw Error('C++ 실행 바인딩이 없어요.');const assetPaths=new Set([...builds].filter(([,item])=>item.token===build.token).map(([name])=>name)),result=mergeNativeReply(await nativeWorldClient(build,vm).call({...request,...nativeSpawnRequest(vm,build,prepared.spawnCatalog),nativeBindings:nativeBindings(objects,builds,vm.bindings,request,build.metadata),scopes:[...vm.scopes],input:vm.inputSnapshot(request.self),objects:nativeRequestWorld(objects,assetPaths,request,build.metadata,services.spriteSkinSnapshot)},build.metadata,packet=>host.call(build.token,packet)),request.self);
      if(profile&&nativeFrameProfile){nativeFrameProfile.calls++;nativeFrameProfile.functionCalls+=request.command?0:1;nativeFrameProfile.rpcCalls+=result.transport?1:0;nativeFrameProfile.wallMs+=performance.now()-nativeAt;for(const[key,value]of Object.entries(result.transport||{}))if(typeof value==='number'&&Number.isFinite(value))nativeFrameProfile[key]=(nativeFrameProfile[key]||0)+value;}
      const states=result.objects||[],stateObjects=states.length>8?new Map(objects.map(o=>[o.id,o])):null;for(const state of states){if(state.position!==undefined&&!validNativeTransform(state))throw Error('C++ 변환 데이터 범위 오류: '+JSON.stringify({id:state.id,position:state.position,rotation:state.rotation,scale:state.scale}));const object=stateObjects?stateObjects.get(state.id):objects.find(o=>o.id===state.id);if(object){Object.assign(object,state);if(state.position!==undefined||state.rotation!==undefined||state.scale!==undefined||state.parentId!==undefined||state.parent!==undefined)touchTransform(object);if(state.components!==undefined)touchComponents(object);if(state.position!==undefined||state.components!==undefined){const pending=update(object,state.components!==undefined);if(pending?.then)await pending;}}}
      if(!request.calls)await vm.applyNativeOperations(result.operations||[],vm.bindings.find(b=>b.self===request.self)||{self:request.self,root:{components:[]}});
      if(result.clock){vm.core.scale=result.clock.scale;vm.core.paused=result.clock.paused;if(!request.command)vm.core.time=result.clock.time;}return result;};
    vm=new BlueprintRuntime(objects,prepared.bindings,{...services,nativeRowReuse:true,ignoreBreakpoints:!debugBreakpoint,breakpoint:(node,scope)=>debugBreakpoint?.(vm,node,scope),game,startupScene:manifest.startupScene,scenePath,inputState:carriedInput,inputAssets:prepared.inputAssets,inputCamera:runtime=>selectGameCamera(objects,runtime.inputState.pointer.size[0]/runtime.inputState.pointer.size[1],runtime.sequenceCamera,id=>meshes.get(id),{players:runtime.sequenceCamera?null:runtime.localPlayers?.views()})||(()=>{const aspect=runtime.inputState.pointer.size[0]/runtime.inputState.pointer.size[1];if(fallback.isOrthographicCamera){fallback.left=-7*aspect;fallback.right=7*aspect;}else fallback.aspect=aspect;fallback.updateProjectionMatrix();return fallback;})(),updateObject:update,native,nativeBuild:self=>builds.get((()=>{const o=objects.find(o=>o.id===self);return o?.blueprintAsset||o?.nativeBuildAsset;})()),log:(message,owner=vm)=>{logs.push({scene:currentScene,time:owner.core.time,message});onLog?.(message);},debugDraw:(shape,owner=vm)=>debugDraw.add(shape,owner.core.time),quit:()=>{quitRequested=true;},rumble:settings=>{void Promise.resolve(onRumble?.(settings)).catch(()=>{});},viewportSize:()=>viewportSize?.()||[1280,720],platformName:'Windows',readAssetBytes:name=>projectBytes(project,name),window:settings=>{windowRequests.push(settings);void Promise.resolve(onWindow?.(settings)).catch(error=>logs.push({scene:currentScene,time:vm?.core.time??0,message:'창 설정 실패: '+error.message}));},operation:async(key,args,binding,runtime)=>{return services.operation(key,args,binding,runtime);}});
    // Blueprint components must be installed before tile collision preparation, just as in Play.
    for(const object of objects){const tilemap=enabledComponent(object,'TilemapRenderer')?.tilemap||object.tilemapAsset;if(tilemap)touchComponents(object),object.tileColliders=[...(object.tileColliders||[]).filter(c=>c.id.startsWith('worldCollider_')),...tileCollisionBoxes(await readAsset(tilemap)).map((box,index)=>({id:'tile_'+index,type:'BoxCollider2D',name:'Tile',properties:{...componentDefaults('BoxCollider2D'),center:box.center,extent:box.size.map(n=>n/2)}}))];}
    uniqueBuilds=[...new Map([...builds.values()].map(build=>[build.token,build])).values()];for(const build of uniqueBuilds)await native({command:'reset'},build);await vm.start();return native;
  };
  // Hot reload: compile while the game runs, then swap modules between two frames. Any failure keeps the old modules.
  let reload=null;
  const reloadNative=()=>{
    if(reload)throw Error('C++ 다시 적용이 이미 진행 중이에요.');
    const current=reload={controller:new AbortController(),at:performance.now(),modules:null},done=new Promise((resolve,reject)=>Object.assign(current,{resolve,reject}));done.catch(()=>{});
    const running=[...new Map([...builds.values()].map(build=>[build.token,build])).values()],modules=[];
    void (async()=>{
      if(!running.length)throw Error('실행 중인 C++ 클래스가 없어요. C++ 클래스를 쓰는 블루프린트를 장면에 놓고 플레이하세요.');
      const files=await readNativeFiles(project,{signal:current.controller.signal});
      for(const old of running){const header=canonicalNativeText(await readText(old.headerPath)),source=canonicalNativeText(await readText(old.sourcePath)),entry={headerPath:old.headerPath,sourcePath:old.sourcePath};modules.push({old,next:{...await host.build(header,source,{files,sourceRoot,...entry,signal:current.controller.signal}),...entry,header,source}});}
      current.modules=modules;
    })().catch(async error=>{for(const {next} of modules)await host.release(next.token).catch(()=>{});if(reload===current)reload=null;current.reject(error);});
    return done;
  };
  const commitReload=async native=>{
    const current=reload,{modules}=current,warnings=[];reload=null;const flushed=[];
    try{
      const live=new Set([...builds.values()].map(build=>build.token));if(modules.some(({old})=>!live.has(old.token)))throw Error('C++을 빌드하는 동안 장면이 바뀌었어요. C++ 다시 적용을 한 번 더 하세요.');
      const changed=modules.filter(({old,next})=>old.cacheKey!==next.cacheKey).map(row=>{const target=prepared.nativeReloadTargets(row.old,vm);return {...row,target,changes:nativeReloadPlan(row.old.metadata,row.next.metadata,[...target.objects,...target.templates],{roots:target.roots,warnings})};});
      for(const {old,next} of changed){
        // Timers, stopwatches and the clock live in the module; a due callback is delivered by the new one.
        const reply=await native({command:'frame',delta:0,saveState:true,clock:{scale:vm.core.scale,paused:vm.core.paused}},old);flushed.push({old,reply});
        await nativeWorldClient(next,vm).call({command:'reset',objects:[],nativeState:reply.nativeState},next.metadata,packet=>host.call(next.token,packet));
      }
      for(const {old,next,target,changes} of changed){
        const {classes,enums,structs,...rest}=next.metadata;applyNativeReload(vm,old.metadata,{...rest,classes,...(enums?{enums}:{}),...(structs?{structs}:{}),header:next.header,source:next.source,headerPath:next.headerPath,sourcePath:next.sourcePath},changes,target.bindings,target.catalogRoots);
        prepared.reapplyNativeBuild(old,next);
      }
      for(const {old,next} of modules)await host.release(changed.some(row=>row.next===next)?old.token:next.token).catch(error=>onLog?.('이전 C++ 모듈 정리 실패: '+error.message));
      current.resolve({applied:changed.length>0,modules:modules.map(({old,next})=>({headerPath:next.headerPath,sourcePath:next.sourcePath,changed:changed.some(row=>row.next===next),classes:next.metadata.classes.map(c=>c.name)})),actors:changed.reduce((sum,row)=>sum+row.target.objects.length,0),warnings:[...warnings,...modules.flatMap(({next})=>(next.warnings||[]).map(nativeDiagnosticText))],seconds:Math.round((performance.now()-current.at)/10)/100,privateStorage:'reset'});
    }catch(error){
      for(const {next} of modules)await host.release(next.token).catch(()=>{});
      for(const {old,reply} of flushed)await vm.nativeTimers(reply,vm.bindings.filter(b=>vm.hooks.nativeBuild(b.self)?.token===old.token));
      current.reject(error);
    }
  };
  try{
    let native=await openWorld(await readAsset(currentScene),currentScene);
    for(frame=0;interactive||frame<frames;frame++){if(quitRequested)break;const control=await beforeFrame?.(frame,vm,services,{reloadNative});if(control?.stop)break;if(reload?.modules&&!vm.pending)await commitReload(native);const frameAt=profile?performance.now():0,physicsAt=profile?services.physicsTimings():null;if(profile)nativeFrameProfile={calls:0,functionCalls:0,rpcCalls:0,wallMs:0};const step=control?.delta??delta;if(!Number.isFinite(step)||step<=0||step>1)throw Error('실행 프레임 시간을 확인하세요.');const cost=frameCost.active;cost?.begin();if(!control?.paused){for(const packet of control?.inputs||[]){if(!validInputPacket(packet))throw Error('네이티브 입력 패킷 오류');await vm.dispatchInput(packet);}for(const input of inputs.filter(input=>input.frame===frame))await vm.dispatchInput(input);await vm.flushInput();await advanceNativeFrames(builds,vm,step,native);await vm.tick(step);}cost?.stage('render');if(world)debugDraw.update(world,vm.core.time);let frameProfile;if(profile){const physicsAfter=services.physicsTimings();frameProfile={frame,scene:currentScene,runtimeMs:performance.now()-frameAt,native:{...nativeFrameProfile},physics:physicsAfter?Object.fromEntries(Object.entries(physicsAfter).map(([k,v])=>[k,v-(physicsAt?.[k]||0)])):null};if(frameProfiles.length<4096)frameProfiles.push(frameProfile);}await onFrame?.(frame,vm,{world,meshes,services,prepared,presentation,readAsset,project,manifest,fallback,profile:frameProfile});if(interactive){if(logs.length>4096)logs.splice(0,logs.length-4096);if(visualEvents.length>4096)visualEvents.splice(0,visualEvents.length-4096);if(sceneHistory.length>4096)sceneHistory.splice(0,sceneHistory.length-4096);}
      if(vm.sceneRequest){const request=vm.sceneRequest;carriedInput=preserveInputOnTravel?vm.inputState:null;if(request.reset){game.reset();carriedInput=undefined;vm.resetInput();}// Loading screen while the next level is built (the platform host shows it; errors never block travel).
        try{await onLoading?.(true,request.path);}catch{}
        try{await beforeWorldStop?.(services,'LevelTransition');await vm.stop('LevelTransition');services.dispose('LevelTransition');native=await openWorld(request.data,request.path,request.arguments);}finally{try{await onLoading?.(false,request.path);}catch{}}}
    }
    await beforeWorldStop?.(services,'Stop');
    const summary={version:1,mode:interactive?'native-interactive':'headless-logic',project:manifest.name,scene:currentScene,sceneHistory,frames:interactive?frame:frames,delta,time:vm.core.time,...(profile?{profile:{frames:frameProfiles,truncated:frame>frameProfiles.length,startupNative}}:{})};summary.platform={...platform.info(),...platform.inspect()};summary.packs=Object.fromEntries(packs.ids().map(id=>[id,packs.info(id)]));if(!captureState){await vm.stop();return summary;}const result={...summary,nativeFrameGroups:structuredClone(vm.nativeFrameGroups||null),objects:structuredClone(objects),animation:services.animationState(),spriteSkin:services.spriteSkinState({vertices:true}),gameplay:structuredClone(prepared.gameplay),game:game.snapshot(),localPlayers:vm.localPlayers?.snapshot()||[],widgets:objects.filter(o=>o.gameplayDebug?.ui).map(o=>({owner:o.id,instances:o.gameplayDebug.ui})),variables:vm.bindings.map(binding=>({self:binding.self,values:Object.fromEntries(binding.variables)})),logs,visualEvents,saves:Object.fromEntries([...savedGames].map(([key,value])=>[key,JSON.parse(value)]))};await vm.stop();return result;
  }catch(error){failure=error;throw error;}finally{if(reload){reload.controller.abort(Error('플레이가 끝나 C++ 다시 적용을 취소했어요.'));reload.reject(Error('플레이가 끝나 C++ 다시 적용을 취소했어요.'));reload=null;}try{try{if(vm?.active)await vm.stop();}finally{try{services?.dispose();await game.session?.close();}finally{try{platform.close();}catch(error){onLog?.('플랫폼 정리 실패: '+error.message);}clearModels();try{await host.close();}finally{if(host.persistentQueries===ownedQueries)host.persistentQueries=previousQueries;}}}}catch(cleanup){if(failure)throw Error(failure.stack+'\n실행 정리 중 추가 오류: '+cleanup.stack,{cause:failure});throw cleanup;}}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{const [file,scenario]=process.argv.slice(2);if(!file)throw Error('node tools/run-project.mjs <project.hbproject> [scenario.json]');const options=scenario?JSON.parse(await fs.readFile(scenario,'utf8')):{};console.log(JSON.stringify(await runProject(file,options),null,2));}catch(error){console.error(JSON.stringify({error:error.message}));process.exitCode=1;}}
