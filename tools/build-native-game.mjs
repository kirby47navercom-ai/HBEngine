import fs from 'node:fs/promises';
import {writeGameResources} from './game-resource-archive.mjs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {NativeHost} from './native-host.mjs';
import {windowsGameIdentity} from './windows-game-identity.mjs';
import {writeBuildContent} from './build-content.mjs';
import {packagedRuntimeContent} from './packaged-runtime.mjs';
import {moduleClosure,digest} from './build-game.mjs';
import {frameSettings,nativeGraphicsAPI} from '../prototype/build-profile.js';
import {assetKind} from './project-service.mjs';
import {nodeGuardName} from './node-guard.mjs';
import {steamLibraryPath} from '../prototype/distribution-settings.js';
import {portableWindowsRuntime} from './windows-portable-runtime.mjs';
import {windowsSigningSettings,finalizeWindowsPackage} from './windows-package-signing.mjs';
const root=path.resolve(import.meta.dirname,'..'),json=v=>JSON.stringify(v,null,2)+'\n';
const forbidden=new Set(['prototype/player.js','tools/check-player-keyboard-release.mjs','docs/NODE_CATALOG.md']);
export async function nativeRuntimeFiles(){
 const files=new Set(await moduleClosure('tools/native-game-runner.mjs',new Set(),{exclude:forbidden})),packages=new Set();
 files.add(path.join(root,'prototype/audio-capture-worklet.js'));
 files.add(path.join(root,'tools/game-update-boot.mjs')); // started by the player, before the runner
 async function dependency(name){if(packages.has(name))return;packages.add(name);const dir=path.join(root,'node_modules',name),p=JSON.parse(await fs.readFile(path.join(dir,'package.json'),'utf8'));async function walk(at){for(const e of await fs.readdir(at,{withFileTypes:true})){if(e.isSymbolicLink())throw Error('네이티브 의존성 심볼릭 링크');const file=path.join(at,e.name);if(e.isDirectory()){if(!['test','tests','examples','.github','docs'].includes(e.name))await walk(file);}else if(e.name.endsWith('.node')&&!e.name.includes('win32-x64-msvc'))continue;else if(/\.(?:m?js|cjs|json|node|wasm|dat)$/.test(e.name)||/^licen[cs]e/i.test(e.name))files.add(file);}}await walk(dir);for(const dep of Object.keys(p.dependencies||{}))await dependency(dep);}
 for(const dep of ['@napi-rs/canvas','@napi-rs/canvas-win32-x64-msvc','node-web-audio-api','@dimforge/rapier2d-compat','@dimforge/rapier3d-compat'])await dependency(dep);
 for(const file of files){const name=path.relative(root,file).split(path.sep).join('/');if(forbidden.has(name))throw Error('별도 소유 소스는 네이티브 패키지에 포함할 수 없어요: '+name);}
 return files;
}
export function validateNativeContent(content,profile){
 for(const[name,bytes]of content){
  if(!Buffer.isBuffer(bytes))continue;
  const kind=assetKind(name);
  if(!['scene','blueprint','prefab','audioasset'].includes(kind))continue;
  let data;
  try{data=JSON.parse(bytes);}catch{continue;}
  const components=[
   ...(Array.isArray(data?.components)?data.components:[]),
   ...(Array.isArray(data?.objects)?data.objects.flatMap(actor=>Array.isArray(actor?.components)?actor.components:[]):[])
  ];
  const clips=components.filter(c=>c?.type==='AudioSource'&&c.properties?.streaming).map(c=>c.properties.clip);
  if(kind==='audioasset'&&data?.streaming===true)clips.push(data.clip);
  if(clips.some(clip=>clip&&!/\.(?:wav|mp3|ogg|flac|hbaudioasset\.json)$/i.test(clip)))throw Error('네이티브 스트리밍은 WAV·MP3·Ogg Vorbis·FLAC 클립을 사용해요: '+name);
 }
}
export async function buildNativeGame(record,profile,{content,natives,plugins=[],report},{signal,onProgress=()=>{},dryRun=false}={}){
 validateNativeContent(content,profile);if(dryRun)return report;if(process.platform!=='win32'||process.arch!=='x64')throw Error('Windows x64에서 네이티브 게임을 빌드하세요.');const signingSettings=windowsSigningSettings(profile);
 let desktop;
 for(const candidate of [root,path.join(root,'dist/HBEngineNative')]){
  const ready=await Promise.all(['HBNativePlayer.exe','runtime/node.exe','Shaders','licenses'].map(name=>fs.access(path.join(candidate,name)).then(()=>true,()=>false)));
  if(ready.every(Boolean)){desktop=candidate;break;}
 }
 if(!desktop)throw Error('네이티브 플레이어와 런타임이 있는 데스크톱 빌드를 준비하세요.');
 const player=path.join(desktop,'HBNativePlayer.exe');
 const id=new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID().slice(0,8),out=await record.project.resolve('Builds/'+profile.id+'/'+id,true,false);await fs.mkdir(out,{recursive:true});const canonical=await fs.realpath(out),rel=path.relative(record.root,canonical);if(rel.startsWith('..')||path.isAbsolute(rel))throw Error('네이티브 빌드 경로 오류');
 const artifacts=[],copied=new Set(),host=new NativeHost(),write=async(name,bytes)=>{signal?.throwIfAborted();artifacts.push(await writeBuildContent(out,name,bytes,{signal}));copied.add(name);},copy=async(from,to)=>{if(!copied.has(to))await write(to,await packagedRuntimeContent(from,{signal}));};
 try{
  const nativeModules=[];onProgress('C++ 빌드');for(const[signature,item]of natives){const built=await host.build(item.header,item.source,{configuration:profile.configuration,signal,files:item.files,headerPath:item.headerPath,sourcePath:item.sourcePath}),binary='Binaries/'+signature+'.exe';await copy(host.sessions.get(built.token).binary,binary);nativeModules.push({signature,binary,metadata:built.metadata,headerPath:item.headerPath,sourcePath:item.sourcePath});}
  onProgress('네이티브 콘텐츠 구성');const contentArchive=await writeGameResources(out,content,{signal});artifacts.push({path:contentArchive.path,bytes:contentArchive.bytes,sha256:contentArchive.sha256});for(const file of await nativeRuntimeFiles())await copy(file,path.relative(root,file).split(path.sep).join('/'));await write('package.json',Buffer.from('{"type":"module"}\n'));
  // The developer's own copy of Valve's library, when this game uses Steam. Without it the game runs on the local platform.
  if(report.distribution?.platform.provider==='steam'){const library=path.join(record.root,...steamLibraryPath.split('/'));if(await fs.stat(library).then(s=>s.isFile(),()=>false))await copy(library,'steam_api64.dll');else report.warnings.push('Steam을 골랐지만 '+steamLibraryPath+'이 없어요. Steamworks SDK의 redistributable_bin/win64에서 그 자리에 복사해 주세요. 지금 빌드는 로컬 플랫폼으로 실행돼요.');}
  for(const plugin of plugins)for(const [name,bytes] of plugin.files)await write('Plugins/'+plugin.name+'/'+name,Buffer.from(bytes));
  for(const entry of await fs.readdir(path.join(desktop,'Shaders'),{withFileTypes:true}))if(entry.isFile()&&entry.name!=='.hb-shader-cache-lock')await copy(path.join(desktop,'Shaders',entry.name),'Shaders/'+entry.name);
  const windowsApplication=windowsGameIdentity(record.manifest.id),scriptRuntime='runtime/HBScript_'+record.manifest.id.replaceAll('-','')+'.exe';await copy(player,windowsApplication.executable);await copy(path.join(desktop,'runtime/node.exe'),scriptRuntime);await copy(path.join(desktop,nodeGuardName),nodeGuardName);
  // Renaming preserves the vendor signature; editing Node's PE resources removes it.
  const vc=await portableWindowsRuntime(desktop);for(const target of vc.targets)await write(target,vc.bytes);
  // Splash image (shown until the first game frame) and Windows icon / version from the build profile.
  if(profile.splash)await write('splash'+path.extname(profile.splash).toLowerCase(),await fs.readFile((await record.project.read(profile.splash)).file));
  const icon=profile.windowsIcon?(await record.project.read(profile.windowsIcon)).file:'',executables=[windowsApplication.executable,...nativeModules.map(row=>row.binary)];
  // What each program is made of besides its version number: updates leave a program alone when only that number changed.
  const look=digest(Buffer.concat([Buffer.from(profile.productName+'\0'+signingSettings.thumbprint+'\0'),icon?await fs.readFile(icon):Buffer.alloc(0)])),programs=Object.fromEntries(executables.map(name=>[name,digest(artifacts.find(row=>row.path===name).sha256+look)]));
  const signing=await finalizeWindowsPackage({player,out,productName:profile.productName,version:profile.windowsVersion||'0.1.0',icon,executables,artifacts,settings:signingSettings,signal});
  // Retain exact runtime dependency notices, including Skia and Rust audio notices.
  const licenses=async relative=>{for(const entry of await fs.readdir(path.join(desktop,relative),{withFileTypes:true})){if(entry.name.includes('WebView'))continue;if(entry.isSymbolicLink())throw Error('라이선스 심볼릭 링크');if(entry.isDirectory())await licenses(relative+'/'+entry.name);else await copy(path.join(desktop,relative,entry.name),relative+'/'+entry.name);}};await licenses('licenses');
  let redirects={};try{redirects=JSON.parse(await fs.readFile(await record.project.resolve('.hbredirects.json',true,false),'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
  const runtimeDependencies={bundled:vc.targets.map(target=>({path:target,sha256:vc.sha256,signer:vc.signature.signer})),requiresInstalledNode:false,requiresInstalledEngine:false,requiresInstalledVCRuntime:false};
  // Game settings window (size, fullscreen, vsync) from the startup scene's game config; the build profile is the fallback.
  const readJson=async name=>JSON.parse((await fs.readFile((await record.project.read(name)).file,'utf8')).replace(/^\uFEFF/,''));
  const startup=report.startupScene?await readJson(report.startupScene):null,gameWindow=startup?.runtime?.gameConfig?(await readJson(startup.runtime.gameConfig)).window:null;
  const windowSettings=gameWindow?{width:gameWindow.width,height:gameWindow.height,fullscreen:gameWindow.fullscreen===true,...(profile.framePacing===undefined?{framePacing:gameWindow.vsync===false?'fixed':'display'}:{})}:{};
  const manifest={version:1,id:record.manifest.id,name:profile.productName,...(report.distribution?{distributionSettings:report.distribution,programs}:{}),...(profile.splash?{splash:'splash'+path.extname(profile.splash).toLowerCase()}:{}),...(profile.windowsVersion?{gameVersion:profile.windowsVersion}:{}),configuration:profile.configuration,windowsRuntime:'native',nativeGraphicsAPI:nativeGraphicsAPI(profile),kiosk:profile.kiosk||{},windowsApplication,scriptRuntime,signing,runtimeDependencies,width:profile.width,height:profile.height,...frameSettings(profile),...windowSettings,startupScene:report.startupScene,startupBlueprint:record.manifest.startupBlueprint,gameInstance:report.gameInstance||'',distanceFields:report.distanceFields?.manifest||'',entries:[...content.keys()].map(p=>({path:p,name:path.basename(p),kind:assetKind(p)})),nativeModules,...(plugins.some(p=>p.files.length)?{plugins:plugins.filter(p=>p.files.length).map(p=>({name:p.name,version:p.version,directory:'Plugins/'+p.name}))}:{}),redirects,contentArchive,files:artifacts};
  const result={...report,id,output:out,executable:path.join(out,windowsApplication.executable),windowsApplication,signing,runtimeDependencies,totalFiles:artifacts.length,totalBytes:artifacts.reduce((n,f)=>n+f.bytes,0),windowsRuntime:'native',browserProcesses:0};await fs.writeFile(path.join(out,'game.hbpack.json'),json(manifest),{flag:'wx'});await fs.writeFile(path.join(out,'build-report.json'),json(result),{flag:'wx'});onProgress('완료');return result;
 }catch(error){await fs.writeFile(path.join(out,'build-failed.json'),json({error:error.message}));throw error;}finally{host.close();}
}
