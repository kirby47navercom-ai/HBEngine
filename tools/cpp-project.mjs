// The C++ of one game project outside of Play: compile with structured errors, and debugger/IntelliSense files.
import fs from 'node:fs/promises';
import path from 'node:path';
import {existsSync} from 'node:fs';
import {readProjectManifest} from './project-manifest.mjs';
import {readNativeFiles,nativeDiskPath} from './native-project.mjs';
import {activatePlugins} from './project-plugins.mjs';
import {projectText} from './project-bytes.mjs';
import {canonicalNativeText} from '../prototype/native-model.js';
import {playLinkDirectory,moduleSlug} from './native-play-link.mjs';

const root=path.resolve(import.meta.dirname,'..'),slash=file=>file.replaceAll('\\','/');
// A module is one header/source pair: those blueprints use, and reflected classes no blueprint uses yet.
export async function cppModules(project,files){
  const found=new Map(),paths=new Map(files.map(file=>[file.path.toLowerCase(),file.path])),add=(headerPath,sourcePath)=>{const h=paths.get(headerPath.toLowerCase()),s=paths.get(sourcePath.toLowerCase());if(h&&s)found.set(h.toLowerCase(),{headerPath:h,sourcePath:s});};
  for(const file of (await project.files()).filter(file=>file.kind==='blueprint')){const native=await projectText(project,file.path).then(JSON.parse).then(data=>data.native,()=>null);if(native?.headerPath&&native.sourcePath)add(native.headerPath,native.sourcePath);}
  for(const file of files)if(/\.(h|hpp|hh)$/i.test(file.path)&&/^\s*HB_CLASS\s*\(/m.test(file.content)&&!found.has(file.path.toLowerCase()))for(const suffix of ['.cpp','.cc','.cxx'])add(file.path,file.path.replace(/\.[^.]+$/,suffix));
  return [...found.values()].sort((a,b)=>a.headerPath.localeCompare(b.headerPath));
}
// Same build and cache as Play, so a following Play starts at once. overlay: unsaved editor documents.
export async function compileProjectCpp({file,overlay},{signal,host}={}){
  const started=performance.now(),opened=await readProjectManifest(path.resolve(file)),{project}=opened;await activatePlugins(opened);if(overlay)(await import('./mcp-play.mjs')).overlayProject(project,overlay);
  const files=await readNativeFiles(project),modules=await cppModules(project,files),errors=[],warnings=[],built=[];
  if(!modules.length)return {ok:true,modules:[],errors,warnings,message:files.length?'HB_CLASS가 있는 .h와 같은 이름의 .cpp가 없어 컴파일할 모듈이 없어요.':'프로젝트에 C++ 파일이 없어요.'};
  const [{NativeHost},{nativeSources}]=await Promise.all([import('./native-host.mjs'),import('./native-source.mjs')]),own=host||new NativeHost(),sourceRoot=project.root,content=name=>canonicalNativeText(files.find(row=>row.path===name).content);
  const add=(list,rows)=>{for(const row of rows)if(!list.some(old=>old.file===row.file&&old.line===row.line&&old.message===row.message))list.push(row);};
  try{
    // Declarations the engine reads come first: their messages are clearer than the compiler's.
    for(const entry of modules)try{nativeSources(content(entry.headerPath),content(entry.sourcePath),{files,...entry});}catch(error){add(errors,[{severity:'error',file:entry.headerPath,line:0,message:error.message}]);}
    // Every module compiles all Source files, so the first failing one already holds every file's errors.
    if(!errors.length)for(const entry of modules){
      try{const result=await own.build(content(entry.headerPath),content(entry.sourcePath),{files,...entry,sourceRoot,signal});add(warnings,result.warnings);built.push({...entry,classes:result.metadata.classes.map(c=>c.name),cached:result.cacheHit});await own.release(result.token);}
      catch(error){signal?.throwIfAborted();const rows=error.diagnostics||[];add(warnings,rows.filter(row=>row.severity==='warning'));const failed=rows.filter(row=>row.severity==='error');add(errors,failed.length?failed:[{severity:'error',file:entry.sourcePath,line:0,message:String(error.message).slice(0,4000)}]);break;}
    }
  }finally{if(!host)await own.close();}
  const limit=list=>list.slice(0,100).map(({severity,...row})=>row);
  return {ok:!errors.length,modules:built,errors:limit(errors),warnings:limit(warnings),seconds:Math.round((performance.now()-started)/100)/10};
}

export async function installedDebuggers(compiler){
  const gdb=path.join(path.dirname(compiler),'gdb.exe'),extensions=await fs.readdir(path.join(process.env.USERPROFILE||'','.vscode','extensions')).catch(()=>[]);
  return {gdb:existsSync(gdb)?gdb:null,codeLLDB:extensions.some(name=>/^vadimcn\.vscode-lldb-/i.test(name)),cppTools:extensions.some(name=>/^ms-vscode\.cpptools-\d/i.test(name))};
}
// Files belong to the engine's profile, never to the project: a person's own .vscode folder stays theirs and VS Code
// still reads it, because the workspace opens the project folder.
export async function writeCppDebugWorkspace({file,profile}){
  const opened=await readProjectManifest(path.resolve(file)),{project,manifest}=opened,{nativeCompiler}=await import('./native-host.mjs'),{jsonInclude,prepareNative}=await import('./prepare-native.mjs');await prepareNative();
  await activatePlugins(opened);const files=await readNativeFiles(project),modules=await cppModules(project,files),directory=playLinkDirectory(profile,file),folder=path.dirname(path.resolve(file)),debuggers=await installedDebuggers(nativeCompiler);
  const includes=[path.join(root,'native/include'),path.resolve(root,jsonInclude),...new Set(['Source',...files.map(row=>path.posix.dirname(nativeDiskPath(row.path)))])].map(dir=>slash(path.isAbsolute(dir)?dir:path.join(folder,dir)));
  const rows=modules.map(entry=>({...entry,slug:moduleSlug(entry.headerPath)})),label=row=>path.posix.basename(row.headerPath).replace(/\.[^.]+$/,''),attach=(row,suffix)=>slash(path.join(directory,'attach-'+row.slug+suffix)),task=row=>'HBEngine: '+label(row)+' 플레이 기다리기',name=row=>'HBEngine C++: '+label(row);
  const node=existsSync(path.join(root,'runtime/node.exe'))?path.join(root,'runtime/node.exe'):process.execPath,gdb=debuggers.gdb&&!debuggers.codeLLDB;
  const configurations=rows.map(row=>gdb
    ?{name:name(row),type:'cppdbg',request:'launch',program:slash(nativeCompiler),cwd:slash(folder),MIMode:'gdb',miDebuggerPath:slash(debuggers.gdb),customLaunchSetupCommands:[{text:'-enable-pretty-printing',ignoreFailures:true},{text:'source '+attach(row,'.gdb')}],launchCompleteCommand:'exec-continue',preLaunchTask:task(row)}
    :{name:name(row),type:'lldb',request:'launch',targetCreateCommands:[],processCreateCommands:['command source "'+attach(row,'.lldb')+'"'],preLaunchTask:task(row)});
  const workspace={
    folders:[{path:slash(folder),name:manifest.name}],
    settings:{'C_Cpp.default.compilerPath':slash(nativeCompiler),'C_Cpp.default.cppStandard':'c++17','C_Cpp.default.intelliSenseMode':'windows-gcc-x64','C_Cpp.default.includePath':includes,'C_Cpp.default.forcedInclude':[slash(path.join(root,'native/include/HBEngine/Native.hpp'))]},
    extensions:{recommendations:['ms-vscode.cpptools',...(gdb?[]:['vadimcn.vscode-lldb'])]},
    tasks:{version:'2.0.0',tasks:rows.map(row=>({label:task(row),type:'process',command:slash(node),args:[slash(path.join(root,'tools/native-play-link.mjs')),'--wait',slash(directory),row.slug],problemMatcher:[],presentation:{reveal:'silent',panel:'shared'}}))},
    launch:{version:'0.2.0',configurations,compounds:rows.length>1?[{name:'HBEngine C++: 모두',configurations:rows.map(name),stopAll:false}]:[]}
  };
  const target=path.join(directory,(manifest.name||'Game').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_')+'.code-workspace');await fs.mkdir(directory,{recursive:true});await fs.writeFile(target,JSON.stringify(workspace,null,2));
  const ready=gdb?debuggers.cppTools:debuggers.codeLLDB;
  return {workspace:target,modules:rows,debugger:{...debuggers,ready},message:!rows.length?'디버깅할 C++ 클래스가 없어요. C++ 클래스를 만든 뒤 다시 여세요.':ready?'VS Code에서 F5를 누른 뒤 편집기에서 플레이하세요.':'VS Code가 권장하는 확장 CodeLLDB(vadimcn.vscode-lldb)를 설치하면 F5로 C++ 멈춤점을 쓸 수 있어요. Visual Studio 디버거는 GCC(DWARF) 디버그 정보를 읽지 못해요.'};
}
