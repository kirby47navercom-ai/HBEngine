// The generated debugger files really work: a debugger waits, a hidden editor Play starts, and the game's own C++ stops at
// a breakpoint set by project file and line. Uses the NDK's LLDB when it is installed; nothing is downloaded or shown.
import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';import {existsSync} from 'node:fs';import {spawn} from 'node:child_process';
import {createProject} from './project-manifest.mjs';import {createAsset} from '../prototype/asset-documents.js';import {parseNativeHeader} from '../prototype/native-model.js';import {androidSdk} from './mobile-android.mjs';import {playerExecutable} from './mcp-play.mjs';import {retainTestEvidence,pruneTestArtifacts} from './test-artifacts.mjs';
await fs.mkdir('native/build',{recursive:true});const work=await fs.mkdtemp(path.resolve('native/build/cpp-debug-')),profile=path.join(work,'Profile');process.env.HB_USER_DATA_DIR=profile;retainTestEvidence(work);await fs.mkdir(profile);
const {nativeCompiler}=await import('./native-host.mjs'),{nativeEditorSession}=await import('./native-editor-session.mjs'),{runningPlay}=await import('./native-play-link.mjs'),children=[];
const run=(command,args,options={})=>{const child=spawn(command,args,{windowsHide:true,...options}),state={child,text:''};children.push(child);for(const stream of [child.stdout,child.stderr])stream.on('data',d=>state.text+=d);state.done=new Promise(resolve=>child.once('close',code=>resolve(code)));child.once('error',error=>state.text+=error.message);return state;};
const until=async(test,what,ms=90000)=>{for(const end=Date.now()+ms;Date.now()<end;){const value=await test();if(value)return value;await new Promise(r=>setTimeout(r,100));}throw Error('시간 초과: '+what);};
const header='#pragma once\n#include <HBEngine/Game.hpp>\n\nHB_CLASS(Blueprintable)\nclass Door : public hb::Actor {public:\n  HB_PROPERTY() int Opened=0;\n  HB_FUNCTION(BlueprintCallable, Lifecycle="beginPlay") void Start();\n  HB_FUNCTION(BlueprintCallable, Lifecycle="tick") void Update(float delta);\n};\n';
const source='#include "Door.h"\n\nvoid Door::Start(){\n  int local=17;\n  Opened=local+25;\n}\nvoid Door::Update(float){\n  Opened+=1;\n}\n';
const crash=source.replace('  Opened+=1;','  int* missing=nullptr;\n  if(Opened>50)Opened=*missing;\n  Opened+=1;');
try{
  const record=await createProject('디버그 게임',path.join(work,'내 게임'),'3d'),file='Assets/BP_Door.hbblueprint.json',root=createAsset('blueprint','BP_Door');
  await record.project.write('Source/Door.h',header);await record.project.write('Source/Door.cpp',source);root.native={...parseNativeHeader(header),header,source,headerPath:'Source/Door.h',sourcePath:'Source/Door.cpp'};root.settings.parentClass='Door';await record.project.write(file,JSON.stringify(root));
  const sceneFile=path.join(record.root,record.manifest.startupScene),scene=JSON.parse(await fs.readFile(sceneFile,'utf8'));scene.objects.push({id:'door',name:'door',kind:'empty',position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],visible:true,blueprintAsset:file,components:[]});await fs.writeFile(sceneFile,JSON.stringify(scene));
  await fs.mkdir(path.join(record.root,'.vscode'));await fs.writeFile(path.join(record.root,'.vscode/launch.json'),'{"mine":true}');const mine=async()=>(await fs.readdir(record.root,{recursive:true})).sort().join('\n'),before=await mine();

  const dispatch=nativeEditorSession(null);await dispatch('project.open',{file:record.file});
  const files=await dispatch('cpp.debug',{open:false}),workspace=JSON.parse(await fs.readFile(files.workspace,'utf8'));
  assert.equal(await mine(),before);assert.equal(await fs.readFile(path.join(record.root,'.vscode/launch.json'),'utf8'),'{"mine":true}');assert(path.resolve(files.workspace).startsWith(profile));
  const module=files.modules.find(row=>row.headerPath==='Source/Door.h');assert(module);assert.equal(workspace.launch.configurations.length,files.modules.length);for(const dir of [...workspace.settings['C_Cpp.default.includePath'],...workspace.settings['C_Cpp.default.forcedInclude'],workspace.settings['C_Cpp.default.compilerPath'],workspace.folders[0].path])assert(existsSync(dir),dir);
  // IntelliSense settings are what the compiler itself needs: the project file alone compiles with them.
  const syntax=run(nativeCompiler,['-std=c++17','-fsyntax-only',...workspace.settings['C_Cpp.default.includePath'].flatMap(dir=>['-I',dir]),'-include',workspace.settings['C_Cpp.default.forcedInclude'][0],'Source/Door.cpp'],{cwd:record.root,env:{...process.env,PATH:path.dirname(nativeCompiler)+path.delimiter+process.env.PATH}});assert.equal(await syntax.done,0,syntax.text);

  const player=playerExecutable();assert(player,'HBNativePlayer.exe가 필요해요. 먼저 node tools/build-desktop.mjs를 실행하세요.');
  const play=(name,frames)=>run(player,['--hidden','--silent','--uncapped','--frames',String(frames),'--report',path.join(work,name+'.json'),'--package',path.dirname(player),'--editor-project',record.file,'--editor-profile',profile,'--editor-size','640x360'],{env:{...process.env,HB_FIXED_DELTA:String(1/60)}});
  const directory=path.dirname(files.workspace),slug=module.slug,config=workspace.launch.configurations.find(row=>row.name.endsWith(': Door')),task=workspace.tasks.tasks.find(row=>row.label===config.preLaunchTask);
  const bin=path.join(androidSdk(),'ndk/28.2.13676358/toolchains/llvm/prebuilt/windows-x86_64/bin'),lldb=path.join(bin,'lldb.exe');let debuggerProof='LLDB가 이 PC에 없어 생성 파일만 확인했어요';
  if(existsSync(lldb)){
    // Exactly what F5 does: the wait task first, then Play, then the generated attach commands.
    const waiting=run(task.command,task.args);await until(()=>fs.readdir(directory).then(names=>names.some(name=>name.startsWith('wait-')&&name.endsWith('.json'))),'wait task');
    const game=play('debug',90);assert.equal(await Promise.race([waiting.done,game.done.then(async code=>'play ended first: '+code+game.text+await logs())]),0,waiting.text);
    const attach=config.processCreateCommands?.[0]||'command source "'+path.join(directory,'attach-'+slug+'.lldb').replaceAll('\\','/')+'"',python=path.resolve(bin,'../python3');
    const debug=run(lldb,['-b','-o',attach,'-o','breakpoint set --file "'+path.join(record.root,'Source/Door.cpp').replaceAll('\\','/')+'" --line 5','-o','continue','-o','frame variable local','-o','thread backtrace -c 2','-o','breakpoint delete -f','-o','continue'],{env:{...process.env,PATH:[bin,python,process.env.PATH].join(path.delimiter),PYTHONHOME:python}});
    await Promise.race([debug.done,new Promise((_,reject)=>setTimeout(()=>reject(Error('lldb timeout\n'+debug.text)),90000))]);await fs.writeFile(path.join(work,'lldb.txt'),debug.text);
    assert.match(debug.text,/stop reason = breakpoint/,debug.text);assert.match(debug.text,/Door::Start.*Door\.cpp:5/);assert.match(debug.text,/\(int\) local = 17/);
    const code=await until(async()=>game.child.exitCode!==null?{code:game.child.exitCode}:null,'play after the breakpoint');assert.equal(code.code,0,game.text+await logs());
    debuggerProof=debug.text.split(/\r?\n/).filter(line=>/stop reason = breakpoint|local = 17/.test(line)).map(line=>line.trim());
  }
  // A crash in the running game names the C++ line in the play log.
  assert.equal(await runningPlay(directory),null,'the play link is removed after Play');await record.project.write('Source/Door.cpp',crash);const failed=play('crash',240);assert.notEqual(await failed.done,0);
  const log=await logs();assert.match(log,/C\+\+ 크래시: 메모리 접근 위반 0xC0000005 · 0x0 읽기 — Door::Update\(float\) \(Source\/Door\.cpp:9\)/,log.slice(-2500));
  // Hot reload through the real player: fix the crash while the game runs.
  await record.project.write('Source/Door.cpp',source);const live=play('reload',36000);await until(async()=>(await runningPlay(directory))?.workers.length,'play start');
  await record.project.write('Source/Door.h',header.replace('int Opened=0;','int Extra=3;\n  HB_PROPERTY() int Opened=0;'));await record.project.write('Source/Door.cpp',source.replace('Opened+=1','Opened+=Extra'));
  await dispatch('cpp.reload');const reloaded=await until(async()=>{const job=await dispatch('cpp.buildStatus');return job.status==='running'?null:job;},'reload');assert.equal(reloaded.status,'done',JSON.stringify(reloaded));assert.equal(reloaded.applied,true);assert.equal(reloaded.actors,1);
  await record.project.write('Source/Door.cpp',source.replace('Opened+=1','Opened+=oops'));await dispatch('cpp.reload');const refused=await until(async()=>{const job=await dispatch('cpp.buildStatus');return job.status==='running'?null:job;},'broken reload');
  assert.equal(refused.status,'failed');assert.deepEqual(refused.errors.map(row=>row.file+':'+row.line),['Source/Door.cpp:8']);assert(await runningPlay(directory),'the game is still running');live.child.kill();await live.done;
  console.log(JSON.stringify({passed:true,debugger:debuggerProof,crash:/C\+\+ 크래시[^\n]*/.exec(log)[0],reload:{applied:reloaded.applied,seconds:reloaded.seconds,brokenLine:refused.errors[0].file+':'+refused.errors[0].line},installed:files.debugger,message:files.message}));
}finally{for(const child of children)if(child.exitCode===null)child.kill();await pruneTestArtifacts(work).catch(()=>{});}
async function logs(){const dir=path.join(profile,'Sessions');return (await Promise.all((await fs.readdir(dir).catch(()=>[])).filter(name=>name.endsWith('.log')).map(name=>fs.readFile(path.join(dir,name),'utf8')))).join('\n');}
process.exit(0);
