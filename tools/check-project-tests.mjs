// Automatic tests of the user's game: a passing test driven by scripted input, a failing assertion that names its node, a
// time limit, a crash, the editor session job, the CI command line with exit codes and JUnit, and packaging without test nodes.
import assert from 'node:assert/strict';
import {execFile,spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/project-tests-'));process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
const {createProject,readProjectManifest}=await import('./project-manifest.mjs'),{nativeEditorSession}=await import('./native-editor-session.mjs'),{assetSuffix}=await import('../prototype/asset-documents.js');
const cli=(...args)=>new Promise(done=>execFile(process.execPath,[path.join(root,'tools/project-tests.mjs'),...args],{env:process.env,windowsHide:true},(error,stdout,stderr)=>done({code:error?.code??0,stdout,stderr})));
try{
  const record=await createProject('Tested',work,'3d'),scene=record.manifest.startupScene,call=nativeEditorSession(null);await call('project.open',{file:record.file});
  const bp=(name,spec)=>call('ai.graphWrite',{path:'Assets/Tests/'+name+'.hbblueprint.json',create:true,...spec}).then(()=>'Assets/Tests/'+name+'.hbblueprint.json');
  const test=async(name,changes)=>{const made=await call('content.create',{kind:'gametest',folder:'Assets/Tests',name});await call('document.patch',{path:made.path,expectedRevision:made.revision,operations:Object.entries(changes).map(([key,value])=>({op:'replace',path:'/'+key,value}))});return made.path;};
  await call('content.mkdir',{folder:'Assets',name:'Tests'});
  await call('ai.sceneWrite',{add:[{id:'Hero',kind:'cube',position:[0,3,0]}]});
  await call('ai.graphWrite',{path:'Assets/Blueprints/BP_Hero.hbblueprint.json',create:true,nodes:[{id:'d',key:'inputKeyDown',inputs:{key:'D'}},{id:'if',key:'branch'},{id:'move',key:'translate',inputs:{target:'self',value:[1,0,0]}},{id:'sane',key:'assertTrue',inputs:{condition:true}}],connections:['tick -> if','d.return -> if.condition','if.true -> sane.exec','sane.then -> move.exec']});
  await call('ai.sceneWrite',{modify:[{object:'Hero',blueprint:'Assets/Blueprints/BP_Hero.hbblueprint.json'}]});
  // Hero moves one metre a frame while D is held for ten frames; the test blueprint looks at it after half a second.
  const after=(expected,message)=>({nodes:[{id:'wait',key:'delay',inputs:{duration:.5}},{id:'where',key:'location',inputs:{target:'Hero'}},{id:'near',key:'assertNearVector',inputs:{expected,message}},{id:'end',key:'finishTest',inputs:{message:'hero moved'}}],connections:['beginPlay -> wait','wait -> near','where.return -> near.actual','near -> end']});
  const inputs=[{key:'D',at:0,until:10/60}];
  await test('T_Move',{blueprint:await bp('BP_TestMove',after([10,3,0],'hero')),inputs});
  await test('T_Wrong',{blueprint:await bp('BP_TestWrong',after([99,3,0],'hero at the goal')),inputs});
  await test('T_Never',{seconds:.5});await test('T_Smoke',{seconds:.5,passAtEnd:true});
  await test('T_Crash',{blueprint:await bp('BP_TestCrash',{nodes:[{id:'gone',key:'openScene',inputs:{scene:'Assets/Scenes/None.hbscene.json'}}],connections:['beginPlay -> gone']})});

  // The editor job sees unsaved documents and reports each test.
  assert.deepEqual((await call('test.list')).tests.map(t=>t.name),['T_Crash','T_Move','T_Never','T_Smoke','T_Wrong']);
  await call('test.run');let state;for(const until=Date.now()+90000;(state=await call('test.status')).status==='running';){assert.ok(Date.now()<until,'tests finish');await new Promise(r=>setTimeout(r,100));}
  assert.equal(state.status,'done',state.error);assert.deepEqual([state.total,state.passed,state.failed],[5,2,3]);const by=Object.fromEntries(state.results.map(r=>[r.name,r]));
  assert.ok(by.T_Move.ok,JSON.stringify(by.T_Move));assert.equal(by.T_Move.message,'hero moved');assert.ok(by.T_Move.checks>1&&by.T_Move.durationMs>0&&by.T_Move.seconds<1,'stopped at Finish Test');
  assert.match(by.T_Wrong.message,/hero at the goal · 값 \[10, 3, 0\], 기대값 \[99, 3, 0\]/);assert.deepEqual([by.T_Wrong.at.node,by.T_Wrong.at.blueprint,by.T_Wrong.at.object.name],['near','Assets/Tests/BP_TestWrong.hbblueprint.json','Game Test']);
  assert.match(by.T_Never.message,/Finish Test/);assert.ok(by.T_Smoke.ok);assert.match(by.T_Crash.message,/None/);assert.equal(by.T_Crash.at.node,'gone');
  await assert.rejects(call('test.run',{tests:['T_Nope']}).then(async()=>{let s;while((s=await call('test.status')).status==='running')await new Promise(r=>setTimeout(r,20));throw Error(s.error);}),/T_Nope.*T_Move/);
  await call('test.run',{tests:['T_Smoke']});await call('test.cancel');while((state=await call('test.status')).status==='running')await new Promise(r=>setTimeout(r,20));assert.equal(state.status,'canceled');

  // CI: saved project, names or all, exit codes, JUnit.
  await call('document.saveAll');const xml=path.join(work,'result.xml');
  const pass=await cli(record.file,'T_Move','T_Smoke','--junit',xml);assert.equal(pass.code,0,pass.stderr);assert.match(pass.stdout,/2개 통과, 0개 실패/);
  const fail=await cli(record.file,'T_Wrong','--json','--junit',xml);assert.equal(fail.code,1);assert.equal(JSON.parse(fail.stdout).results[0].at.node,'near');assert.match(await fs.readFile(xml,'utf8'),/failures="1"[\s\S]*<failure message="hero at the goal/);
  assert.equal((await cli(record.file,'T_Nope')).code,2);assert.equal((await cli(path.join(work,'none.hbproject'))).code,2);

  // An AI client runs them through hbengine_play.
  const mcp=spawn(process.execPath,[path.join(root,'tools/hb-mcp.mjs'),'--project',record.file],{stdio:['pipe','pipe','inherit'],windowsHide:true});mcp.stdin.write(JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'hbengine_play',arguments:{tests:['T_Wrong']}}})+'\n');
  let reply='';for await(const chunk of mcp.stdout){reply+=chunk;if(reply.includes('\n'))break;}mcp.stdin.end();const viaMcp=JSON.parse(JSON.parse(reply).result.content[0].text);assert.deepEqual([viaMcp.ok,viaMcp.failed,viaMcp.results[0].at.node],[false,1,'near']);

  // Packaging: no test assets, no test-only blueprints, no test nodes; the game logic around them stays connected.
  const {inspectBuild,readBuildProfiles}=await import('./build-game.mjs'),fresh=await readProjectManifest(record.file),built=await inspectBuild(fresh,(await readBuildProfiles(fresh)).profiles[0]),names=[...built.content.keys()];
  assert.ok(!names.some(n=>n.startsWith('Assets/Tests/')||n.endsWith(assetSuffix.gametest)),names.join());
  const hero=JSON.parse(built.content.get('Assets/Blueprints/BP_Hero.hbblueprint.json'));assert.ok(!hero.nodes.some(n=>n.key==='assertTrue'));assert.ok(hero.edges.some(e=>e.from.node==='if'&&e.from.pin==='true'&&e.to.node==='move'&&e.to.pin==='exec'),'exec reconnected');
  assert.ok(JSON.parse(await fs.readFile(path.join(record.root,'Assets/Blueprints/BP_Hero.hbblueprint.json'),'utf8')).nodes.some(n=>n.key==='assertTrue'),'project unchanged');assert.ok((await fs.readdir(record.root)).includes('Assets')&&scene);
  console.log(JSON.stringify({passed:true,tests:5}));
}finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
