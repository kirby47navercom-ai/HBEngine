// Editor scripts: batch edits over many documents with one undo step each, progress, cancel of an endless script, the same
// approval as plugins, plugin commands, the command line with exit codes, and the MCP tool.
import assert from 'node:assert/strict';
import {execFile,spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/editor-scripts-'));process.env.HB_USER_DATA_DIR=path.join(work,'UserData');delete process.env.HB_TRUST_DIR;
const {createProject}=await import('./project-manifest.mjs'),{nativeEditorSession}=await import('./native-editor-session.mjs');
const cli=(...args)=>new Promise(done=>execFile(process.execPath,[path.join(root,'tools/run-editor-script.mjs'),...args],{env:process.env,windowsHide:true},(error,stdout,stderr)=>done({code:error?.code??0,stdout,stderr})));
try{
  const record=await createProject('Scripted',work,'3d'),call=nativeEditorSession(null);await call('project.open',{file:record.file});
  const put=async(name,text)=>{const file=path.join(record.root,name);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,text);};
  await call('content.mkdir',{folder:'Assets',name:'Paint'});const materials=[];for(const name of ['M_A','M_B','M_C'])materials.push((await call('content.create',{kind:'material',folder:'Assets/Paint',name})).path);
  await put('EditorScripts/paint.mjs',`// Paint all materials
import {twice} from './lib/steps.mjs';
export default async function(hb){
  const {entries}=await hb.call('content.list',{folder:'Assets/Paint'});let done=0;
  for(const file of entries){await twice(step=>hb.edit(file.path,data=>{data.surface.color=step?hb.args[0]:'#123456';}));hb.progress(++done,entries.length,file.name);console.log('painted',file.name);}
  return {painted:done};
}`);
  await put('EditorScripts/lib/steps.mjs','export const twice=async run=>{for(let i=0;i<2;i++)await run(i);};');
  await put('EditorScripts/loop.mjs','export default async function(hb){await hb.edit("Assets/Paint/M_A.hbmaterial.json",d=>{d.surface.color="#00ff00";});hb.progress(1,2,"endless");for(;;);}');
  await put('EditorScripts/bad.mjs','export default async function(hb){await hb.call("plugin.trust",{name:"EditorScripts",trusted:true});}');
  await put('EditorScripts/broken.mjs','export default function(){ return missing.value; }');
  await put('Plugins/Tidy/plugin.json',JSON.stringify({name:'Tidy',version:'1.0.0',engineVersion:'0.1.0',enabled:true,commands:[{id:'count',title:'에셋 세기',script:'Scripts/count.mjs'}]}));
  await put('Plugins/Tidy/Scripts/count.mjs','export default async hb=>(await hb.call("content.list",{folder:"Assets/Paint"})).entries.length;');
  const run=async(script,args)=>{let state=await call('script.start',{script,args});for(const until=Date.now()+30000;state.status==='running';){assert.ok(Date.now()<until);await new Promise(done=>setTimeout(done,20));state=await call('script.status');}return state;};

  // Not approved: listed, never started; the command line refuses too.
  let list=await call('script.list');assert.equal(list.state,'untrusted');assert.deepEqual(list.scripts.map(s=>[s.id,s.title]),[['bad','bad'],['broken','broken'],['loop','loop'],['paint','Paint all materials']]);
  await assert.rejects(call('script.start',{script:'paint'}),/신뢰/);assert.equal((await cli(record.file,'paint','#ffffff')).code,2);
  await call('plugin.trust',{name:'EditorScripts',hash:list.hash,trusted:true});const tidy=(await call('plugin.list')).plugins[0];await call('plugin.trust',{name:'Tidy',hash:tidy.hash,trusted:true});

  // Batch edit: two edits per document become one undo step, nothing is saved yet.
  const saved=await fs.readFile(path.join(record.root,materials[0]),'utf8');let state=await run('paint',['#ff8800']);
  assert.equal(state.status,'done',state.error);assert.deepEqual(state.value,{painted:3});assert.deepEqual(state.progress,{done:3,total:3,text:state.progress.text});assert.equal(state.logs.filter(l=>/^painted/.test(l)).length,3);assert.deepEqual(state.changed.toSorted(),materials);
  let doc=await call('document.open',{path:materials[0]});assert.equal(JSON.parse(doc.text).surface.color,'#ff8800');assert.equal(await fs.readFile(path.join(record.root,materials[0]),'utf8'),saved);
  const history=await call('editor.history',{path:materials[0]});assert.match(JSON.stringify(history),/스크립트: Paint all materials/);
  await call('editor.undo',{path:materials[0],expectedRevision:doc.revision});doc=await call('document.open',{path:materials[0]});assert.deepEqual(JSON.parse(doc.text),JSON.parse(saved),'one undo restores the document');

  // Cancel an endless loop; the editor keeps answering meanwhile and the project cannot be switched under the script.
  await call('script.start',{script:'loop'});for(const until=Date.now()+20000;(state=await call('script.status')).progress?.text!=='endless';){assert.ok(Date.now()<until,JSON.stringify(state));await new Promise(done=>setTimeout(done,20));}
  await assert.rejects(call('script.start',{script:'paint'}),/실행 중/);await assert.rejects(call('project.open',{file:record.file}),/스크립트/);state=await call('script.cancel');assert.equal(state.status,'canceled');assert.deepEqual(state.changed,[materials[0]]);
  assert.match((await run('bad')).error,/편집기에서 직접/);state=await run('broken');assert.equal(state.status,'failed');assert.match(state.error,/missing/);assert.match(state.logs.join('\n'),/broken\.mjs:1/);
  assert.equal((await run('Tidy:count')).value,3);

  // Command line: runs, saves, exit codes. MCP: the same through hbengine_extensions.
  await call('document.saveAll');const good=await cli(record.file,'paint','#0000ff');assert.equal(good.code,0,good.stderr);assert.match(good.stdout,/3\/3/);assert.match(await fs.readFile(path.join(record.root,materials[2]),'utf8'),/#0000ff/);
  assert.equal((await cli(record.file,'broken')).code,1);assert.equal((await cli(record.file,'nope')).code,2);assert.match((await cli(record.file,'--list')).stdout,/Tidy:count/);
  const mcp=spawn(process.execPath,[path.join(root,'tools/hb-mcp.mjs'),'--project',record.file],{stdio:['pipe','pipe','inherit'],windowsHide:true});mcp.stdin.write(JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'hbengine_extensions',arguments:{action:'run',name:'paint',args:['#aa00aa']}}})+'\n');
  let reply='';for await(const chunk of mcp.stdout){reply+=chunk;if(reply.includes('\n'))break;}mcp.stdin.end();const result=JSON.parse(reply).result;assert.equal(JSON.parse(result.content[0].text).status,'done',reply);

  // Any change to the folder, helpers included, ends the approval.
  await put('EditorScripts/lib/steps.mjs','export const twice=async run=>{await run(1);};');assert.equal((await call('script.list')).state,'changed');await assert.rejects(call('script.start',{script:'paint'}),/다시 신뢰/);
  console.log(JSON.stringify({passed:true,scripts:5}));
}finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
