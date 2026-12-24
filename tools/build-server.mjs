// Dedicated server build: the game's content and logic without player, renderer, GPU or window code.
//   node tools/build-server.mjs <game.hbproject> [profile] [--out folder]
// The folder starts with start-server.cmd (Windows) or start-server.sh (Linux) and needs only Node 24. On Windows the
// Node of this engine is copied in. A game with C++ logic has its modules compiled for the system the build runs on.
import {nodeGuardName} from './node-guard.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {inspectBuild,moduleClosure,readBuildProfiles} from './build-game.mjs';
import {readProjectManifest} from './project-manifest.mjs';
import {writeGameResources} from './game-resource-archive.mjs';
import {writeBuildContent} from './build-content.mjs';
import {packagedRuntimeContent} from './packaged-runtime.mjs';
import {assetKind} from './project-service.mjs';
import {NativeHost} from './native-host.mjs';
const root=path.resolve(import.meta.dirname,'..');
export async function buildServer(record,profile,{signal,onProgress=()=>{},output}={}){
  onProgress('검증');const {content,natives,plugins,report}=await inspectBuild(record,profile,{signal}),id=new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID().slice(0,8),out=output?path.resolve(output):await record.project.resolve('Builds/server/'+id,true,false);
  if(output&&await fs.readdir(out).then(rows=>rows.length>0,()=>false))throw Error('서버를 만들 폴더가 비어 있지 않아요: '+out);await fs.mkdir(out,{recursive:true});
  const host=new NativeHost(),artifacts=[],written=new Set(),write=async(name,bytes)=>{if(written.has(name))return;written.add(name);signal?.throwIfAborted();artifacts.push(await writeBuildContent(out,name,bytes,{signal}));},relative=file=>path.relative(root,file).split(path.sep).join('/');
  try{
    const nativeModules=[];for(const [signature,item] of natives){onProgress('C++ 빌드');const built=await host.build(item.header,item.source,{configuration:profile.configuration,signal,files:item.files,headerPath:item.headerPath,sourcePath:item.sourcePath}),file=host.sessions.get(built.token).binary,binary='Binaries/'+signature+path.extname(file);await write(binary,await packagedRuntimeContent(file,{signal}));if(process.platform!=='win32')await fs.chmod(path.join(out,binary),0o755);nativeModules.push({signature,binary,metadata:built.metadata,headerPath:item.headerPath,sourcePath:item.sourcePath});}
    onProgress('서버 파일 구성');const contentArchive=await writeGameResources(out,content,{signal});
    for(const file of await moduleClosure('tools/game-server.mjs'))await write(relative(file),await packagedRuntimeContent(file,{signal}));
    for(const name of ['@dimforge/rapier2d-compat','@dimforge/rapier3d-compat']){const folder=path.join(root,'node_modules',name);for(const entry of await fs.readdir(folder,{withFileTypes:true,recursive:true}))if(entry.isFile()&&/\.(?:m?js|json|wasm)$|^LICENSE/i.test(entry.name)){const file=path.join(entry.parentPath,entry.name);await write(relative(file),await packagedRuntimeContent(file,{signal}));}}
    for(const plugin of plugins)for(const [name,bytes] of plugin.files)await write('Plugins/'+plugin.name+'/'+name,Buffer.from(bytes));
    await write('package.json',Buffer.from('{"type":"module"}\n'));
    if(process.platform==='win32'){const node=path.join(root,'dist/HBEngineNative/runtime/node.exe');await write('runtime/node.exe',await packagedRuntimeContent(await fs.access(node).then(()=>node,()=>process.execPath),{signal}));const guard=path.join(root,'dist/HBEngineNative',nodeGuardName);if(await fs.access(guard).then(()=>true,()=>false))await write(nodeGuardName,await packagedRuntimeContent(guard,{signal}));}
    await write('start-server.cmd',Buffer.from('@echo off\r\nsetlocal\r\nset "NODE=%~dp0runtime\\node.exe"\r\nif not exist "%NODE%" set "NODE=node"\r\n"%NODE%" "%~dp0tools\\game-server.mjs" "%~dp0game.hbpack.json" %*\r\n'));
    await write('start-server.sh',Buffer.from('#!/bin/sh\n# Needs Node 24 (node on the PATH, or runtime/node in this folder).\nhere="$(cd "$(dirname "$0")" && pwd)"\nnode="$here/runtime/node"\n[ -x "$node" ] || node=node\nexec "$node" "$here/tools/game-server.mjs" "$here/game.hbpack.json" "$@"\n'));if(process.platform!=='win32')await fs.chmod(path.join(out,'start-server.sh'),0o755);
    let redirects={};try{redirects=JSON.parse(await fs.readFile(await record.project.resolve('.hbredirects.json',true,false),'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
    // windowsRuntime is the name of the package format, shared with the game; nothing in it is tied to Windows.
    const manifest={version:1,id:record.manifest.id,name:profile.productName,server:true,...(profile.windowsVersion?{gameVersion:profile.windowsVersion}:{}),configuration:profile.configuration,windowsRuntime:'native',width:profile.width,height:profile.height,startupScene:report.startupScene,startupBlueprint:record.manifest.startupBlueprint,gameInstance:report.gameInstance||'',...(report.gameConfig?{gameConfig:report.gameConfig}:{}),entries:[...content.keys()].map(p=>({path:p,name:path.basename(p),kind:assetKind(p)})),nativeModules,contentArchive,redirects,...(plugins.some(p=>p.files.length)?{plugins:plugins.filter(p=>p.files.length).map(p=>({name:p.name,version:p.version,directory:'Plugins/'+p.name}))}:{})};
    await fs.writeFile(path.join(out,'game.hbpack.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});onProgress('완료');
    return {id,output:out,files:artifacts.length+2,bytes:artifacts.reduce((n,f)=>n+f.bytes,contentArchive.bytes),nativeModules:nativeModules.length,systems:nativeModules.length?[process.platform+'-'+process.arch]:['win32-x64','linux-x64','linux-arm64'],start:process.platform==='win32'?'start-server.cmd':'start-server.sh'};
  }catch(error){await fs.rm(out,{recursive:true,force:true}).catch(()=>{});throw error;}finally{host.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{const args=process.argv.slice(2),at=args.indexOf('--out'),output=at>=0?args.splice(at,2)[1]:undefined,record=await readProjectManifest(path.resolve(args[0])),{profiles}=await readBuildProfiles(record),profile=args[1]?profiles.find(p=>p.id===args[1]):profiles[0];if(!profile)throw Error('빌드 프로필이 없어요: '+args[1]);console.log(JSON.stringify(await buildServer(record,profile,{output,onProgress:s=>console.error(s)}),null,2));}catch(error){console.error(error.message);process.exitCode=1;}}
