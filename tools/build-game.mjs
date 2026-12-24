import {nativeModuleKey} from '../prototype/native-entry.js';
import {stripEditorQueryTesters} from '../prototype/editor-query-cook.js';
import {stripTestNodes} from '../prototype/test-assets.js';
import {resolveEffectDefinition} from '../prototype/effect-scaling.js';
import {writeGameResources} from './game-resource-archive.mjs';
import {fileContent,isFileContent,contentChunks,writeBuildContent,buildChunkBytes} from './build-content.mjs';
import {resolvePrefab} from '../prototype/prefab-variants.js';
import {packagedRuntimeBytes,packagedRuntimeContent} from './packaged-runtime.mjs';
import {cookContent} from './cook-cache.mjs';
import {cookDistanceFields} from './distance-field-cook.mjs';
import {cookDenseMeshes} from './dense-mesh.mjs';
import {packWorldHlod} from './world-hlod.mjs';
import {expandPlacements} from './placement.mjs';
import {projectBytes} from './project-bytes.mjs';
import {boundsReader} from './world-cells.mjs';
import {gameInstanceBlueprint} from '../prototype/runtime-game.js';
import {loadSequenceTree} from '../prototype/sequence-sections.js';
import {createNativeTypeImportResolver} from '../prototype/native-type-imports.js';
import {nativeTypeReference} from '../prototype/native-model.js';
import {parseNativeHeader,canonicalNativeText} from '../prototype/native-model.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {windowsGameIdentity} from './windows-game-identity.mjs';
import {windowsSigningSettings,finalizeWindowsPackage} from './windows-package-signing.mjs';
import {readProjectManifest} from './project-manifest.mjs';
import {readDistribution} from './distribution.mjs';
import {runtimeDistribution,packOfAsset} from '../prototype/distribution-settings.js';
import {packagedPlugins,pluginNamesIn} from './project-plugins.mjs';
import {missingPluginMessage} from '../prototype/features/index.js';
import {assetKind,assetReferences} from './project-service.mjs';
import {NativeHost} from './native-host.mjs';
import {readNativeFiles} from './native-project.mjs';
import {validAsset,assetTypes} from '../prototype/asset-documents.js';
import {resolveWidgetComposition} from '../prototype/widget-composition.js';
import {resolveMaterialAsset} from '../prototype/material-runtime.js';
import {validateAbilitySetGraph} from '../prototype/ability-set-resolution.js';
import {defaultBuildProfile,validBuildProfile,profileTarget,buildTargets,frameSettings,windowsRuntime,nativeGraphicsAPI,nativeRendererLabels} from '../prototype/build-profile.js';
const root=path.resolve(import.meta.dirname,'..');
export const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
export const nativeSignature=(header,source,entry={})=>digest(nativeModuleKey(header,source,entry));
const json=data=>JSON.stringify(data,null,2)+'\n';
const failIfCanceled=signal=>signal?.throwIfAborted();
export async function readBuildProfiles(record){
  const file=await record.project.resolve('Settings/BuildProfiles.json',true,false);let text;
  try{text=await fs.readFile(file,'utf8');}catch(e){if(e.code!=='ENOENT')throw e;}
  const data=text?JSON.parse(text):{version:1,profiles:[defaultBuildProfile(record.manifest)]};
  if(data.version!==1||!Array.isArray(data.profiles)||!data.profiles.length||data.profiles.length>32||!data.profiles.every(validBuildProfile)||new Set(data.profiles.map(p=>p.id)).size!==data.profiles.length)throw Error('빌드 프로필 검증 실패');
  return {...data,revision:digest(text||''),file};
}
export async function saveBuildProfiles(record,data,expected,checkOwner=()=>{}){
  if(data?.version!==1||!Array.isArray(data.profiles)||!data.profiles.length||data.profiles.length>32||!data.profiles.every(validBuildProfile)||new Set(data.profiles.map(p=>p.id)).size!==data.profiles.length)throw Error('빌드 프로필 검증 실패');
  const old=await readBuildProfiles(record);checkOwner();if(old.revision!==expected)throw Error('빌드 프로필이 변경됐어요. 다시 읽으세요.');
  await fs.mkdir(path.dirname(old.file),{recursive:true});const temp=old.file+'.'+randomUUID()+'.tmp';
  try{await fs.writeFile(temp,json({version:1,profiles:data.profiles}),{flag:'wx'});checkOwner();await fs.rename(temp,old.file);return await readBuildProfiles(record);}finally{await fs.unlink(temp).catch(e=>{if(e.code!=='ENOENT')throw e;});}
}
// pack: with the assets of this content pack; without it no pack asset goes in (tools/content-pack-build.mjs).
export async function inspectBuild(record,profile,{signal,pack=''}={}){
  if(!validBuildProfile(profile))throw Error('빌드 프로필을 확인하세요.');
  const plugins=await packagedPlugins(record),files=await record.project.files({signal}),enabled=new Set();for(const scene of profile.scenes.filter(s=>s.enabled))enabled.add(record.project.relativeName(await record.project.resolve(scene.path)));
  const settings=await readDistribution(record),foreign=name=>{const p=packOfAsset(settings,name);return p&&p.id!==pack?p:null;};for(const name of [...enabled])if(packOfAsset(settings,name))enabled.delete(name);if(pack)for(const f of files)if(f.kind==='scene'&&packOfAsset(settings,f.path)?.id===pack)enabled.add(f.path);
  if(!enabled.size)throw Error('콘텐츠 팩 밖의 장면이 빌드 설정에 하나는 있어야 해요.');
  for(const name of enabled)if(!files.some(f=>f.path===name&&f.kind==='scene'))throw Error('빌드 장면이 없어요: '+name);
  const content=new Map(),natives=new Map(),warnings=[],nativeFiles=await readNativeFiles(record.project,{files,signal});
  // Include all Assets for dynamic lookups; also follow actual project-file references outside Assets.
  const include=async name=>{
    signal?.throwIfAborted();const info=await record.project.read(name),canonical=record.project.relativeName(info.file);
    if(foreign(canonical))throw Error('콘텐츠 팩 "'+foreign(canonical).id+'"의 에셋을 팩 밖에서 참조해요: '+canonical+'. 에셋을 팩 폴더 밖으로 옮기거나, 팩을 연결한 뒤 노드로 여세요.');
    if(assetTypes[assetKind(canonical)]?.editorOnly)throw Error((assetKind(canonical)==='takepreset'?'편집기 전용 에셋은 시퀀스에 적용한 뒤 빌드하세요: ':'편집기 전용 도구는 게임 런타임에서 참조할 수 없어요: ')+canonical);
    if(content.has(canonical))return canonical;
    if(assetKind(canonical)==='scene'&&!enabled.has(canonical))throw Error('빌드에서 제외한 장면 참조: '+name);
    const bytes=/\.(json|gltf|h|hpp|hh|inl|cpp|cc|cxx|c)$/i.test(canonical)?await fs.readFile(info.file,{signal}):await fileContent(info.file,{root:record.root,signal});content.set(canonical,bytes);if(/\.(gltf|glb|obj|fbx)$/i.test(canonical)){try{await record.project.read(canonical+'.import.json');await include(canonical+'.import.json');}catch(error){if(error.code!=='ENOENT')throw error;}}return canonical;
  };
  let gameInstanceAsset=record.manifest.gameInstance||'';const projectGameConfig=record.manifest.gameConfig||'';if(projectGameConfig)await include(projectGameConfig);
  for(const file of nativeFiles)await include(file.path);
  if(!gameInstanceAsset){const selected=new Set();for(const scene of enabled){const data=JSON.parse(await fs.readFile((await record.project.read(scene)).file,'utf8'));const sceneConfig=data.runtime?.gameConfig||projectGameConfig;if(sceneConfig){const config=JSON.parse(await fs.readFile((await record.project.read(sceneConfig)).file,'utf8'));if(!validAsset('gameconfig',config))throw Error('게임 설정 형식 오류');if(config.gameInstance)selected.add(config.gameInstance);}}if(selected.size>1)throw Error('빌드 장면의 GameInstance 클래스는 하나로 지정하세요.');gameInstanceAsset=[...selected][0]||'';}
  if(gameInstanceAsset.startsWith('Source/')){const {root:gameRoot,asset}=await gameInstanceBlueprint(gameInstanceAsset,{readText:async name=>fs.readFile((await record.project.read(name)).file,'utf8')});gameInstanceAsset=asset;content.set(asset,Buffer.from(json(gameRoot)));await include(gameRoot.native.headerPath);await include(gameRoot.native.sourcePath);}else if(gameInstanceAsset)await include(gameInstanceAsset);
  // Blueprints made only for automatic tests stay out (a game asset that refers to one still brings it in).
  const testOnly=new Set();for(const f of files.filter(f=>f.kind==='gametest'))try{testOnly.add(JSON.parse(await fs.readFile((await record.project.read(f.path)).file,'utf8')).blueprint);}catch{}
  for(const f of files.filter(f=>f.kind!=='folder'&&!testOnly.has(f.path)&&!foreign(f.path)&&!assetTypes[f.kind]?.editorOnly&&f.path.startsWith('Assets/')&&(f.kind!=='scene'||enabled.has(f.path))))await include(f.path);
  for(const [name,bytes] of content){
    let data;const kind=assetKind(name);
    if(/\.hb[^/]+\.json$/i.test(name)){data=JSON.parse(bytes);if(!validAsset(kind,data))throw Error('에셋 검증 실패: '+name);}
    else if(name.endsWith('.json')||name.endsWith('.gltf')){try{data=JSON.parse(bytes);}catch{continue;}}
    else continue;
    const gameData=stripTestNodes(stripEditorQueryTesters(data,kind),kind);if(gameData!==data){data=gameData;content.set(name,Buffer.from(json(data)));}
    if(kind==='blueprint'&&nativeTypeReference(data.native)){const types=await createNativeTypeImportResolver(async name=>content.get(await include(name)).toString('utf8'))(data.native);if(!validAsset('blueprint',{...data,native:types}))throw Error('타입 라이브러리와 빌드 BP가 맞지 않아요: '+name);}
    else if(kind==='blueprint'&&data.native){
      const n=data.native,headerPath=await include(n.headerPath||'Source/DoorController.h'),sourcePath=await include(n.sourcePath||'Source/DoorController.cpp'),header=canonicalNativeText(content.get(headerPath).toString('utf8')),source=canonicalNativeText(content.get(sourcePath).toString('utf8'));
      natives.set(nativeSignature(header,source,{headerPath,sourcePath}),{header,source,headerPath,sourcePath,files:nativeFiles});Object.assign(n,{headerPath,sourcePath},parseNativeHeader(header,{files:nativeFiles,sourcePath:headerPath}));delete n.header;delete n.source;content.set(name,Buffer.from(json(data)));
    }
    // A node of the game may name an asset of a pack (Open Level, Spawn): it runs only while the pack is mounted.
    const later=kind==='blueprint'&&assetReferences(data,name).filter(foreign),fixed=later?.length?new Set(assetReferences({...data,nodes:[],functions:[],macros:[]},name)):null;
    for(const value of assetReferences(data,name))if(fixed&&foreign(value)&&!fixed.has(value))warnings.push(name+'의 노드가 콘텐츠 팩 "'+foreign(value).id+'"의 에셋을 써요: '+value+'. 팩이 연결된 동안에만 실행하세요.');else await include(value);
    if(['blueprint','scene','prefab'].includes(kind)){const lost=[...pluginNamesIn(data)].find(key=>!plugins.some(p=>key.startsWith(p.name+'.')));if(lost)throw Error(name+': '+missingPluginMessage(lost));}
  }
  for(const [name]of content)if(assetKind(name)==='sequenceasset')await loadSequenceTree(name,async dependency=>JSON.parse(content.get(await include(dependency))));
  const effectCurves=Object.create(null);for(const [name,bytes]of content)if(assetKind(name)==='effect')try{await resolveEffectDefinition(JSON.parse(bytes),async dependency=>{signal?.throwIfAborted();return JSON.parse(content.get(await include(dependency)));},{capture:false,curves:effectCurves});}catch(error){throw Error(name+': '+error.message);}
  // Validate reusable shader dependencies before exporting, retaining authored function files.
  for(const [name,bytes] of content)if(['material','materialinstance'].includes(assetKind(name)))try{await resolveMaterialAsset(JSON.parse(bytes),async dependency=>JSON.parse(content.get(await include(dependency))));}catch(error){throw Error(name+': '+error.message);}
  for(const [name,bytes]of content)if(assetKind(name)==='widget')try{await resolveWidgetComposition(JSON.parse(bytes),async dependency=>JSON.parse(content.get(await include(dependency))));}catch(error){throw Error(name+': '+error.message);}
  for(const [name]of content)if(assetKind(name)==='prefab')try{await resolvePrefab(name,async dependency=>JSON.parse(content.get(await include(dependency))),{validate:data=>validAsset('prefab',data)});}catch(error){throw Error(name+': '+error.message);}
  await validateAbilitySetGraph([...content.keys()].filter(name=>assetKind(name)==='abilityset'),async dependency=>{signal?.throwIfAborted();return JSON.parse(content.get(await include(dependency)));});
  const legacyBlueprints=new Map();for(const [name,bytes] of content)if(name.endsWith('.hbblueprint.json')){const bp=JSON.parse(bytes);const candidates=legacyBlueprints.get(bp.name)||[];candidates.push(name);legacyBlueprints.set(bp.name,candidates);}
  for(const [name,bytes] of content)if(name.endsWith('.hbscene.json')){const data=JSON.parse(bytes);let changed=false;for(const object of data.objects)if(object.blueprint&&!object.blueprintAsset){const matches=legacyBlueprints.get(object.blueprint)||[];if(matches.length!==1)throw Error(name+': 블루프린트 이름을 경로로 지정하세요: '+object.blueprint);object.blueprintAsset=matches[0];changed=true;}if(changed)content.set(name,Buffer.from(json(data)));}
  await (await import('./game-update-build.mjs')).refusePrivateKeys(content,isFileContent,contentChunks);
  warnings.push('텍스처·모델·음향은 가져온 형식을 유지해요. 실행 환경의 지원 코덱이 필요해요.');
  const denseMeshes=await cookDenseMeshes(record.project,content,{signal});for(const row of denseMeshes.plain)warnings.push('고밀도 메시를 일반 메시로 넣어요: '+row.path+' · '+row.reason);
  // Windows games run placement graphs themselves; the players of other platforms get the finished objects.
  if(profileTarget(profile)!=='windows-x64')for(const name of enabled){const data=JSON.parse(content.get(name).toString('utf8')),readBytes=async p=>content.get(p)||Buffer.from(await projectBytes(record.project,p)),readText=async p=>(await readBytes(p)).toString('utf8').replace(/^\uFEFF/,''),readAsset=async p=>JSON.parse(await readText(p)),readers={readAsset,readText,readBytes,project:record.project};const whole=await expandPlacements(data,{...readers,bounds:boundsReader(readers)});if(whole!==data)content.set(name,Buffer.from(JSON.stringify(whole)));}
  const worldHlod=profileTarget(profile)!=='windows-x64'?null:await packWorldHlod(record.project,content,[...enabled],{signal,projectFile:record.file});
  const distanceFields=await cookDistanceFields(record.project,content,{signal});
  const cooked=await cookContent(record.project,content,profileTarget(profile),{signal});content.clear();for(const [name,bytes] of cooked.content)content.set(name,bytes);
  const nativeDesktop=profileTarget(profile)==='windows-x64';if(nativeDesktop)(await import('./build-native-game.mjs')).validateNativeContent(content,profile);
  const renderBackend=nativeDesktop?nativeGraphicsAPI(profile):JSON.parse(content.get([...enabled][0])).runtime?.renderBackend||'webgl2',renderer=nativeDesktop?nativeRendererLabels[nativeGraphicsAPI(profile)]:buildTargets[profileTarget(profile)].renderer.replace(/WebGL2$/,renderBackend==='webgpu'?'WebGPU':'WebGL2');
  return {content,natives,plugins,report:{...(record.manifest.distribution?{distribution:runtimeDistribution(await readDistribution(record))}:{}),...(worldHlod?{worldHlod}:{}),...(plugins.length?{plugins:plugins.map(({name,version})=>({name,version}))}:{}),distanceFields,...(denseMeshes.files?{denseMeshes}:{}),cook:cooked.report,target:profileTarget(profile),renderer,renderBackend,profile:structuredClone(profile),startupScene:[...enabled][0],gameInstance:gameInstanceAsset,...(projectGameConfig?{gameConfig:projectGameConfig}:{}),streaming:{chunkBytes:buildChunkBytes,fileBackedFiles:[...content.values()].filter(isFileContent).length,fileBackedBytes:[...content.values()].filter(isFileContent).reduce((n,b)=>n+b.length,0),bufferedBytes:[...content.values()].filter(b=>!isFileContent(b)).reduce((n,b)=>n+b.length,0)},files:content.size,bytes:[...content.values()].reduce((sum,b)=>sum+b.length,0),nativeModules:natives.size,warnings}};
}
export async function moduleClosure(entry,seen=new Set(),options={}){
  const full=path.resolve(root,entry);if(options.exclude?.has(path.relative(root,full).split(path.sep).join('/')))throw Error('별도 소유 소스 제외: '+entry);if(seen.has(full))return seen;seen.add(full);const source=(await packagedRuntimeBytes(full)).toString('utf8');
  for(const match of source.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)['"]([^'"]+)['"]/g)){
    if(match[1]==='ws'){async function collect(dir){for(const e of await fs.readdir(dir,{withFileTypes:true})){const f=path.join(dir,e.name);if(e.isDirectory())await collect(f);else if(/\.(?:js|mjs|json)$/.test(e.name)||e.name==='LICENSE')seen.add(f);}}await collect(path.join(root,'node_modules/ws'));}
    const specifier=match[1],dependency=specifier.startsWith('.')?path.relative(root,path.resolve(path.dirname(full),specifier)):specifier==='three'?'node_modules/three/build/three.module.js':specifier==='three/webgpu'?'node_modules/three/build/three.webgpu.js':specifier==='three/tsl'?'node_modules/three/build/three.tsl.js':specifier.startsWith('three/addons/')?'node_modules/three/examples/jsm/'+specifier.slice(13):null;
    if(specifier==='three'||specifier.startsWith('three/'))seen.add(path.join(root,'node_modules/three/package.json'));
    if(dependency)await moduleClosure(dependency,seen,options);
  }
  // Worklets/workers use module-relative URLs rather than import declarations.
  for(const match of source.matchAll(/\bnew\s+URL\(\s*['"](\.\.?\/[^'"\r\n]+\.(?:m?js))['"]\s*,\s*import\.meta\.url\s*\)/g))await moduleClosure(path.relative(root,path.resolve(path.dirname(full),match[1])),seen,options);
  return seen;
}
export async function buildGame(record,profile,{dryRun=false,signal,onProgress=()=>{}}={}){
  if(profileTarget(profile)==='linux-server')return (await import('./build-unix.mjs')).buildLinuxServer(record,profile,{signal,onProgress,dryRun});
  failIfCanceled(signal);onProgress('검증');const {content,natives,plugins,report}=await inspectBuild(record,profile,{signal});failIfCanceled(signal);
  const scripted=plugins.find(p=>p.files.length);if(scripted&&profileTarget(profile)!=='windows-x64')throw Error('플러그인 "'+scripted.name+'"의 노드·컴포넌트 코드는 지금 Windows 게임에서만 실행돼요. 이 대상에서는 플러그인을 끄고 빌드하세요.');
  if(profileTarget(profile)==='web')return (await import('./build-web.mjs')).buildWeb(record,profile,{content,natives,report},{signal,onProgress,dryRun});if(['linux-x64','macos'].includes(profileTarget(profile)))return (await import('./build-unix.mjs')).buildUnix(record,profile,{content,natives,report},{signal,onProgress,dryRun});if(profileTarget(profile)!=='windows-x64')return (await import('./build-mobile.mjs')).buildMobile(record,profile,{content,natives,report},{signal,onProgress,dryRun});return (await import('./build-native-game.mjs')).buildNativeGame(record,profile,{content,natives,plugins,report},{signal,onProgress,dryRun});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{const [file,id,...options]=process.argv.slice(2),record=await readProjectManifest(path.resolve(file)),settings=await readBuildProfiles(record),profile=settings.profiles.find(p=>p.id===(id||'windows'));console.log(json(await buildGame(record,profile,{dryRun:options.includes('--dry-run'),onProgress:s=>console.error(s)})));}catch(error){console.error(error.message);process.exitCode=1;}}
