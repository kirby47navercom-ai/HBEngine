// hbengine_cpp over the real MCP server: unsaved C++ compiled without running, structured errors and warnings, crash line in hbengine_play.
import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import readline from 'node:readline';
import {createProject} from './project-manifest.mjs';import {createAsset} from '../prototype/asset-documents.js';import {parseNativeHeader} from '../prototype/native-model.js';import {retainTestEvidence,pruneTestArtifacts} from './test-artifacts.mjs';
await fs.mkdir('native/build',{recursive:true});const work=await fs.mkdtemp(path.resolve('native/build/cpp-compile-'));retainTestEvidence(work);
const header='#pragma once\n#include <HBEngine/Game.hpp>\nHB_CLASS(Blueprintable)\nclass Lamp : public hb::Actor {public:\n  HB_PROPERTY() int Count=0;\n  HB_FUNCTION(BlueprintCallable, Lifecycle="tick") void Update(float delta);\n};\n',source='#include "Lamp.h"\n#include "Helper.h"\nvoid Lamp::Update(float){\n  Count=Twice(Count+1);\n}\n';
let server;
try{
  const record=await createProject('Compile',path.join(work,'game'),'3d'),file='Assets/BP_Lamp.hbblueprint.json',root=createAsset('blueprint','BP_Lamp');
  for(const [name,text] of [['Lamp.h',header],['Lamp.cpp',source],['Helper.h','#pragma once\nint Twice(int value);\n'],['Helper.cpp','#include "Helper.h"\nint Twice(int value){return value%7*2;}\n']])await record.project.write('Source/'+name,text);
  root.native={...parseNativeHeader(header),header,source,headerPath:'Source/Lamp.h',sourcePath:'Source/Lamp.cpp'};root.settings.parentClass='Lamp';await record.project.write(file,JSON.stringify(root));
  const sceneFile=path.join(record.root,record.manifest.startupScene),scene=JSON.parse(await fs.readFile(sceneFile,'utf8'));scene.objects.push({id:'lamp',name:'lamp',kind:'empty',position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],visible:true,blueprintAsset:file,components:[]});await fs.writeFile(sceneFile,JSON.stringify(scene));
  server=spawn(process.execPath,['tools/hb-mcp.mjs','--project',record.file],{windowsHide:true,env:{...process.env,HB_USER_DATA_DIR:path.join(work,'user')},stdio:['pipe','pipe','inherit']});
  const waiting=new Map();let id=0;readline.createInterface({input:server.stdout}).on('line',line=>{const m=JSON.parse(line);waiting.get(m.id)?.(m);});
  const tool=async(name,args={})=>{const n=++id,reply=await new Promise(resolve=>{waiting.set(n,resolve);server.stdin.write(JSON.stringify({jsonrpc:'2.0',id:n,method:'tools/call',params:{name,arguments:args}})+'\n');}),text=reply.result.content[0].text;if(reply.result.isError)throw Error(text);return JSON.parse(text);};
  const good=await tool('hbengine_cpp',{action:'compile'});assert.equal(good.ok,true,JSON.stringify(good));assert.deepEqual(good.modules.find(m=>m.headerPath==='Source/Lamp.h')?.classes,['Lamp']);assert.deepEqual([good.errors,good.warnings],[[],[]]);
  // Unsaved edits: an error in each of two files, with the exact place; the files on disk stay as they were.
  await tool('hbengine_patch',{path:'Source/Lamp.cpp',text:source.replace('Count+1','Cuont+1')});await tool('hbengine_patch',{path:'Source/Helper.cpp',text:'#include "Helper.h"\nint Twice(int value){\n  return value*2\n}\n'});
  const bad=await tool('hbengine_cpp',{action:'compile'});assert.equal(bad.ok,false);assert.deepEqual(bad.errors.map(e=>e.file+':'+e.line).sort(),['Source/Helper.cpp:3','Source/Lamp.cpp:4'],JSON.stringify(bad));assert(bad.errors.every(e=>e.column>0&&e.message));assert.equal(await fs.readFile(path.join(record.root,'Source/Lamp.cpp'),'utf8'),source);
  await tool('hbengine_patch',{path:'Source/Helper.cpp',text:'#include "Helper.h"\nint Twice(int value){\n  int spare;\n  return value*2;\n}\n'});await tool('hbengine_patch',{path:'Source/Lamp.cpp',text:source.replace('  Count=','  int* gone=nullptr;if(Count>5)*gone=1;\n  Count=')});
  const warned=await tool('hbengine_cpp',{action:'compile'});assert.equal(warned.ok,true,JSON.stringify(warned));assert(warned.warnings.some(w=>w.file==='Source/Helper.cpp'&&w.line===3&&/unused/.test(w.message)),JSON.stringify(warned));
  const again=await tool('hbengine_cpp',{action:'compile'});assert.deepEqual(again.warnings,warned.warnings,'a cached build repeats its warnings');
  const played=await tool('hbengine_play',{seconds:1});assert.equal(played.ok,false);assert.equal(played.error.cpp.file+':'+played.error.cpp.line,'Source/Lamp.cpp:4',JSON.stringify(played.error));assert.match(played.error.cpp.function,/Lamp::Update/);
  await tool('hbengine_patch',{path:'Source/Lamp.h',text:header.replace('int Count=0','Missing Count')});const reflected=await tool('hbengine_cpp',{action:'compile'});assert.equal(reflected.ok,false);assert.equal(reflected.errors[0].file,'Source/Lamp.h');
  await assert.rejects(tool('hbengine_cpp',{action:'reload'}),/저장한 뒤|플레이가 없어요/);const debug=await tool('hbengine_cpp',{action:'debug'});assert(debug.workspace.endsWith('.code-workspace'));
  console.log(JSON.stringify({passed:true,errors:bad.errors,warnings:warned.warnings,crash:played.error.message,reflection:reflected.errors[0],seconds:good.seconds,cachedSeconds:again.seconds}));
}finally{server?.stdin.end();await new Promise(resolve=>server?server.once('exit',resolve):resolve());await pruneTestArtifacts(work).catch(()=>{});}
process.exit(0);
