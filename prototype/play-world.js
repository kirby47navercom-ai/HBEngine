import {touchComponents,touchTransform} from './object-revision.js';
import {lookupRuntimeObject,primeRuntimeObjectLookup} from './runtime-object-lookup.js';
import {nativeModuleKey} from './native-entry.js';
import {refreshPrefabWorld,remapPrefabInstanceReferences} from './prefab-instances.js';
import {readNativeHeader,canonicalNativeText} from './native-model.js';
import {applyTravelSpawn,parseGameJson,validGameJson} from './runtime-game.js';
import {defaultRuntimeSettings,validScene} from './model.js';
import {assetTitle,loadSceneBindings,validAsset} from './asset-documents.js';
import {prepareGameplay} from './scene-runtime.js';
import {blueprintInstanceDefaults,installBlueprintInstances} from './blueprint-overrides.js';
import {actorClassNames} from './runtime-actors.js';
import {spawnRequested,managedSpawnCatalog,refreshNativeClasses} from './runtime-spawn.js';
import {resetSpawnRequests} from './native-spawn.js';

export async function prepareActorBindings(objects,{readAsset,readText,buildNative,builds=new Map(),nativeBuilds=new Map(),loaded}){
  loaded??=await loadSceneBindings(objects,readAsset,readText);const lookup={objects};if(loaded.bindings.length)primeRuntimeObjectLookup(lookup,loaded.bindings.map(b=>b.self));installBlueprintInstances(objects,loaded.bindings.filter(b=>!b.retained));
  for(const {root,self,path} of loaded.bindings){
    if(root.native?.classes?.length){const header=canonicalNativeText(await readText(root.native.headerPath||'Source/DoorController.h')),source=canonicalNativeText(await readText(root.native.sourcePath||'Source/DoorController.cpp'));Object.assign(root.native,await readNativeHeader(header,{sourcePath:root.native.headerPath||'Source/DoorController.h',readText}),{header,source});}
    const object=lookupRuntimeObject(lookup,self),className=root.settings?.parentClass||'Actor',definition=root.native?.classes.find(item=>item.name===className);
    if(definition){object.nativeClass=className;object.nativeProperties=blueprintInstanceDefaults(root,object).nativeProperties;}else delete object.nativeClass;
    if(root.native?.classes?.length&&!builds.has(path)){const header=await readText(root.native.headerPath||'Source/DoorController.h'),source=await readText(root.native.sourcePath||'Source/DoorController.cpp');const compiledHeader=canonicalNativeText(header),compiledSource=canonicalNativeText(source);const entry={headerPath:root.native.headerPath||'Source/DoorController.h',sourcePath:root.native.sourcePath||'Source/DoorController.cpp'},signature=nativeModuleKey(compiledHeader,compiledSource,entry);if(!nativeBuilds.has(signature))nativeBuilds.set(signature,{...await buildNative(compiledHeader,compiledSource,entry),...entry,header:compiledHeader,source:compiledSource});builds.set(path,nativeBuilds.get(signature));}
  }
  const firstBinding=new Map();for(const binding of loaded.bindings)if(!firstBinding.has(binding.self))firstBinding.set(binding.self,binding);for(const object of objects)object.actorClasses=actorClassNames(object,firstBinding.get(object.id)?.root);
  return {...loaded,objects,builds};
}

// Editor Play and the scenario runner prepare exactly the same game objects.
export async function preparePlayWorld(objects,settings,{readAsset,readText,buildNative,listAssets,game,gameInstance='',travelArguments={}}){
  await refreshPrefabWorld(objects,readAsset,{validate:d=>validAsset('prefab',d)});settings={...defaultRuntimeSettings,...settings};const reads=new Map(),read=path=>{if(!reads.has(path))reads.set(path,Promise.resolve().then(()=>readAsset(path)).catch(error=>{reads.delete(path);/* a content pack can bring it later */throw error;}));return reads.get(path);};const config=settings.gameConfig?await read(settings.gameConfig):null;
  if(config&&!validAsset('gameconfig',config))throw Error('게임 설정 에셋 검증 실패');
  const gameRows=game?await game.attach(objects,gameInstance||config?.gameInstance||game.path||'',read,readText):[];if(game)game.setArguments(travelArguments);const initial=await loadSceneBindings(objects,read,readText);installBlueprintInstances(objects,initial.bindings.filter(b=>b.self!==game?.instance?.id||!game.initialized));const gameplay=await prepareGameplay(objects,{gameConfig:{...settings,...config,dimension:settings.dimension,...(settings.spawnOverride?{spawnOverride:settings.spawnOverride}:{})},readAsset:read}),loaded=await loadSceneBindings(objects,read,readText),builds=new Map(),nativeBuilds=game?.nativeBuilds||new Map();
  // First binding per actor, as find() returned; a Map keeps large scenes linear.
  const firstBinding=()=>{const map=new Map();for(const b of loaded.bindings)if(!map.has(b.self))map.set(b.self,b);return map;};
  {const bySelf=firstBinding();for(const binding of [...gameplay.bindings,...gameRows]){const existing=bySelf.get(binding.self);if(existing)Object.assign(existing,binding);else{loaded.bindings.push(binding);bySelf.set(binding.self,binding);}}}
  installBlueprintInstances(objects,loaded.bindings.filter(b=>!b.retained));
  applyTravelSpawn(objects,gameplay.gameplay,travelArguments);
  await prepareActorBindings(objects,{readAsset:read,readText,buildNative,builds,nativeBuilds,loaded});
  const bindingBySelf=firstBinding();
  for(const object of objects){object.actorClasses=actorClassNames(object,bindingBySelf.get(object.id)?.root);const pool=object.components?.find(c=>c.type==='PooledActor'&&c.properties?.enabled!==false);if(pool){object.poolActive=pool.properties?.initiallyActive===true;touchComponents(object);object.poolVisible=object.visible;object.poolCollision=object.collisionEnabled!==false;if(!object.poolActive){object.visible=false;object.collisionEnabled=false;object.velocity=[0,0,0];object.angularVelocity=[0,0,0];}}}
  remapPrefabInstanceReferences(objects,loaded.bindings);
  const fullSpawn=spawnRequested(loaded.bindings,objects),spawnCatalog=await managedSpawnCatalog(fullSpawn&&listAssets?await listAssets():[],{readAsset:read,readText,buildNative,builds,nativeBuilds},{full:fullSpawn});
  const result={...loaded,objects,builds,spawnCatalog,gameplay:gameplay.gameplay,physicsOptions:gameplay.physicsOptions};
  result.reapplyNativeBuild=(previous,next)=>{for(const [key,build] of builds)if(build.token===previous.token)builds.set(key,next);for(const [signature,build] of nativeBuilds)if(build.token===previous.token)nativeBuilds.delete(signature);const {headerPath=previous.headerPath,sourcePath=previous.sourcePath}=next;nativeBuilds.set(nativeModuleKey(canonicalNativeText(next.header),canonicalNativeText(next.source),{headerPath,sourcePath}),next);
    refreshNativeClasses(spawnCatalog);for(const template of new Set(spawnCatalog.templates.values()))for(const object of template.objects)if(template.references&&builds.get(object.blueprintAsset||object.nativeBuildAsset)===next)template.references[object.id]=next.metadata.classes.find(c=>c.name===object.nativeClass)?.properties.filter(p=>p.type==='object').map(p=>p.name)||[];resetSpawnRequests(spawnCatalog);};
  // Everything of the running game that one C++ module owns: actors, spawn templates and blueprints.
  result.nativeReloadTargets=(build,vm)=>{const mine=object=>!!object&&builds.get(object.blueprintAsset||object.nativeBuildAsset)?.token===build.token,templates=[...new Set(spawnCatalog.templates.values())].flatMap(t=>t.key.startsWith('Assets/')?t.objects:[]).filter(mine),bindings=vm.bindings.filter(b=>mine(vm.object(b.self))),catalogRoots=[...new Set([...spawnCatalog.bindings.values()].flat().filter(b=>builds.get(b.path)?.token===build.token).map(b=>b.root))];
    return {objects:vm.objects.filter(mine),templates,bindings,catalogRoots,roots:[...bindings.map(b=>({root:b.root,path:vm.object(b.self).blueprintAsset})),...catalogRoots.map(root=>({root}))]};};
  result.prepareLevel=async rows=>{await refreshPrefabWorld(rows,read,{validate:d=>validAsset('prefab',d)});const level=await prepareActorBindings(rows,{readAsset:read,readText,buildNative,builds,nativeBuilds});remapPrefabInstanceReferences(rows,level.bindings);if(spawnRequested(level.bindings,rows)&&!spawnCatalog.fullPrepared)await spawnCatalog.includeFiles(listAssets?await listAssets():[]);return {...level,spawnCatalog};};return result;
}

export async function requestSceneTravel(vm,name,{readAsset,asset,arguments:args={}}){
  if(!vm.active||vm.stopping)throw Error('활성 게임 월드에서만 장면을 열 수 있어요.');
  if(typeof name!=='string'||!name.trim()||name.length>1000)throw Error('장면 경로를 확인하세요.');
  if(vm.sceneRequest)throw Error('이미 장면 전환이 요청됐어요.');
  const generation=vm.generation,path=await asset(name,'scene');if(!path)throw Error('장면 에셋이 없어요: '+name);
  const data=await readAsset(path);if(!validScene(data))throw Error('장면 에셋 검증 실패: '+path);
  if(!vm.active||vm.stopping||vm.generation!==generation)throw Error('장면을 읽는 동안 실행이 종료됐어요.');
  if(vm.sceneRequest)throw Error('이미 장면 전환이 요청됐어요.');
  const argumentsValue=typeof args==='string'?parseGameJson(args):structuredClone(args);if(!validGameJson(argumentsValue))throw Error('장면 인자 JSON 범위를 확인하세요.');if(argumentsValue.spawn&&!data.objects.some(o=>o.kind==='playerStart'&&(o.name===argumentsValue.spawn||o.id===argumentsValue.spawn||o.tags?.includes(argumentsValue.spawn))))throw Error('도착 PlayerStart가 없어요: '+argumentsValue.spawn);vm.sceneRequest={path,data:structuredClone(data),arguments:argumentsValue};return {};
}

export function resolvePlayAsset(files,name,kind){
  const exact=files.find(file=>file.kind===kind&&file.path===name);if(exact)return exact.path;
  const matches=files.filter(file=>file.kind===kind&&(file.name===name||assetTitle(file.path)===name));
  if(matches.length>1)throw Error('같은 이름의 에셋이 여러 개예요. 전체 경로를 사용하세요: '+name);
  return matches[0]?.path;
}
