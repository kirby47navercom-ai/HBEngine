// Project plugins: nothing of a received project runs before the person's decision, the decision ends when code changes and
// cannot come from an AI client; approved nodes, components, content and C++ work; broken ones are skipped with a reason.
// --package also builds a Windows game (needs the desktop build) and runs it hidden, with a profile that approved nothing.
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/plugins-'));process.env.HB_USER_DATA_DIR=path.join(work,'UserData');delete process.env.HB_TRUST_DIR;
const {createProject,readProjectManifest}=await import('./project-manifest.mjs'),{nativeEditorSession}=await import('./native-editor-session.mjs'),{playTest}=await import('./mcp-play.mjs');
const {catalog,validBlueprint}=await import('../prototype/blueprint-model.js'),{componentDefinitions}=await import('../prototype/scene-components.js'),{inspectBuild,readBuildProfiles}=await import('./build-game.mjs'),{startAiBridge}=await import('./ai-bridge.mjs');
try{
  const record=await createProject('Plugged',work,'3d'),plugins=path.join(record.root,'Plugins'),ran=path.join(work,'ran.txt');
  const put=async(name,files)=>{for(const [file,data] of Object.entries(files)){const full=path.join(plugins,name,file);await fs.mkdir(path.dirname(full),{recursive:true});await fs.writeFile(full,typeof data==='string'?data:JSON.stringify(data,null,2));}};
  const manifest=(name,rest={})=>({name,version:'1.2.0',engineVersion:'0.1.0',enabled:true,description:name+' test',...rest});
  // Leaves a mark whenever its code runs.
  const feature=`import {appendFileSync} from 'node:fs';import {action,event,pure,input,field,enabled,pin} from 'hbengine/define.js';
appendFileSync(${JSON.stringify(ran)},'x');
export const feature={title:'Spin tools',ai:'Spins objects.',nodes:[action('Spin.turn','Turn','돌리기','회전',[input('degrees','각도','float',30)],[pin('total','합계','float')],'Turns this object by degrees around Y.'),event('Spin.onTurned','On Turned','돌았을 때','회전',[pin('total','합계','float')],'Fires after every Turn.')],
components:{'Spin.Spinner':{label:'Spinner',group:'회전',icon:'physics',ai:'Turns by itself, degrees per second.',properties:{enabled:enabled(),speed:field('초당 각도','number',90)}}}};`;
  const runtime=`import {appendFileSync} from 'node:fs';export const runtime={id:'Spin',create({hooks}){const totals=new Map();return {
services:{async 'Spin.turn'({degrees},{binding,vm}){appendFileSync(${JSON.stringify(ran)},'t');const o=vm.object(binding.self),total=(totals.get(o.id)||0)+degrees;totals.set(o.id,total);o.rotation=[o.rotation[0],o.rotation[1]+degrees,o.rotation[2]];hooks.update?.(o);await vm.emit(binding,'Spin.onTurned',{total});return {total};}},
step(vm,delta){for(const o of vm.objects){const c=o.components?.find(c=>c.type==='Spin.Spinner');if(c&&c.properties?.enabled!==false){o.position=[o.position[0]+(c.properties?.speed??90)*delta,o.position[1],o.position[2]];hooks.update?.(o);}}}};}};`;
  const {createAsset}=await import('../prototype/asset-documents.js'),level=JSON.parse(await fs.readFile(path.join(record.root,record.manifest.startupScene),'utf8'));
  await put('Spin',{'plugin.json':manifest('Spin'),'feature.js':feature,'runtime.js':runtime,'Content/M_Plug.hbmaterial.json':createAsset('material','M_Plug'),'Source/Plug.h':'#pragma once\nstruct Plug{};\n'});
  await put('Needs',{'plugin.json':manifest('Needs',{dependencies:{Spin:'1.0.0'}}),'Content/Room.hbscene.json':level});
  await put('Broken',{'plugin.json':manifest('Broken'),'feature.js':'export const feature={nodes:[{key:"other"}]};'});
  await put('Future',{'plugin.json':manifest('Future',{engineVersion:'9.0.0'})});
  await put('Older',{'plugin.json':manifest('Older',{dependencies:{Spin:'2.0.0'}})});
  await put('Rubbish',{'plugin.json':'{oops'});await put('Quiet',{'plugin.json':manifest('Quiet',{enabled:false}),'feature.js':'throw Error("must not run")'});

  const call=nativeEditorSession(null),marks=()=>fs.readFile(ran,'utf8').then(t=>t.length,()=>0),states=async()=>Object.fromEntries((await call('plugin.list')).plugins.map(p=>[p.name,p]));
  await call('project.open',{file:record.file});let rows=await states();
  assert.deepEqual(Object.fromEntries(Object.values(rows).map(p=>[p.name,p.state])),{Broken:'untrusted',Future:'error',Needs:'error',Older:'error',Quiet:'off',Rubbish:'error',Spin:'untrusted'});
  assert.match(rows.Future.message,/9\.0\.0/);assert.match(rows.Older.message,/Spin/);assert.match(rows.Rubbish.message,/plugin\.json/);
  assert.equal(await marks(),0,'no plugin code ran on open');assert.ok(!catalog.some(n=>n.key==='Spin.turn'));
  const names=async()=>(await call('content.list',{folder:'',recursive:true,query:'Plug'})).entries.map(e=>e.path);
  let seen=await names();assert.ok(seen.includes('Assets/Plugins/Spin/M_Plug.hbmaterial.json'),seen.join());assert.ok(!seen.some(n=>n.startsWith('Source/Plugins')||n.includes('/Content')),'C++ waits for trust: '+seen.join());

  // An AI client can neither approve the code nor get it to run.
  const bridge=await startAiBridge({dispatch:call,file:path.join(work,'bridge.json')}),rpc=async(method,params)=>(await fetch('http://127.0.0.1:'+bridge.port+'/rpc',{method:'POST',headers:{authorization:'Bearer '+bridge.token},body:JSON.stringify({method,params})})).json();
  assert.equal((await rpc('plugin.trust',{name:'Spin',hash:rows.Spin.hash,trusted:true})).ok,false);assert.equal((await rpc('plugin.setEnabled',{name:'Spin',enabled:true})).value.plugins.find(p=>p.name==='Spin').state,'untrusted');await bridge.close();
  await assert.rejects(call('plugin.trust',{name:'Spin',hash:rows.Broken.hash,trusted:true}),/바뀌었어요/);assert.equal(await marks(),0);

  // The person approves: nodes, component, content and C++ appear; dependants start; a bad plugin is only reported.
  await call('plugin.trust',{name:'Broken',hash:rows.Broken.hash,trusted:true});await call('plugin.trust',{name:'Spin',hash:rows.Spin.hash,trusted:true});rows=await states();
  assert.deepEqual([rows.Spin.state,rows.Needs.state,rows.Broken.state],['ready','ready','error']);assert.match(rows.Broken.message,/Broken\.이름/);assert.ok(await marks()>0);
  assert.ok((await call('ai.discover',{kind:'node',query:'Spin.turn'})).results.some(n=>n.key==='Spin.turn'));assert.ok(componentDefinitions['Spin.Spinner']);
  seen=await names();assert.ok(seen.includes('Source/Plugins/Spin/Plug.h'),seen.join());

  // Used in the game: the node with its event, and the component; the material of the plugin edits and saves in place.
  await call('ai.graphWrite',{path:'Assets/Blueprints/BP_Spin.hbblueprint.json',create:true,nodes:[{id:'go',key:'Spin.turn',inputs:{degrees:45}},{id:'done',key:'Spin.onTurned'},{id:'say',key:'print'}],connections:['beginPlay -> go','done -> say','done.total -> say.message']});
  await call('ai.sceneWrite',{add:[{id:'Hero',kind:'cube',position:[0,0,0],blueprint:'Assets/Blueprints/BP_Spin.hbblueprint.json',components:{'Spin.Spinner':{speed:60}},material:'Assets/Plugins/Spin/M_Plug.hbmaterial.json'}]});
  const material=await call('document.open',{path:'Assets/Plugins/Spin/M_Plug.hbmaterial.json'});await call('document.patch',{path:material.path,expectedRevision:material.revision,operations:[{op:'replace',path:'/surface/color',value:'#ff0000'}]});await call('document.saveAll');
  assert.match(await fs.readFile(path.join(plugins,'Spin/Content/M_Plug.hbmaterial.json'),'utf8'),/#ff0000/);assert.equal((await states()).Spin.state,'ready','content edits keep the approval');
  const play=async()=>playTest(await call('ai.playSource'),{seconds:1,watch:['Hero']});let run=await play();
  assert.ok(run.ok,JSON.stringify(run));assert.ok(run.logs.some(l=>/45/.test(l.message)),JSON.stringify(run.logs));assert.deepEqual([Math.round(run.objects[0].position[0]),run.objects[0].rotation[1]],[60,45]);
  assert.ok((await call('ai.validate',{path:'Assets/Blueprints/BP_Spin.hbblueprint.json'})).ok);

  // Packaging: refused while an enabled plugin is not usable; then only enabled plugins go in.
  const profile=async r=>(await readBuildProfiles(r)).profiles[0];let fresh=await readProjectManifest(record.file);await assert.rejects(inspectBuild(fresh,await profile(fresh)),/켜 둔 플러그인/);
  for(const name of ['Broken','Future','Older'])await call('plugin.setEnabled',{name,enabled:false});await fs.rm(path.join(plugins,'Rubbish'),{recursive:true});
  fresh=await readProjectManifest(record.file);const built=await inspectBuild(fresh,await profile(fresh));assert.deepEqual(built.report.plugins.map(p=>p.name),['Needs','Spin']);
  assert.ok(built.content.has('Assets/Plugins/Spin/M_Plug.hbmaterial.json')&&![...built.content.keys()].some(n=>/Quiet|feature\.js/.test(n)));
  // The packaged layout runs in a process that has no profile and no trust store: what was built in is the game itself.
  const pack=path.join(work,'pack');for(const plugin of built.plugins)for(const [file,data] of plugin.files){const full=path.join(pack,'Plugins',plugin.name,file);await fs.mkdir(path.dirname(full),{recursive:true});await fs.writeFile(full,data);}
  const {stdout}=await promisify(execFile)(process.execPath,['--input-type=module','-e',`const {activatePlugins}=await import(${JSON.stringify(new URL('./project-plugins.mjs',import.meta.url).href)});await activatePlugins({root:${JSON.stringify(pack)},project:{},manifest:{plugins:[{name:'Spin',directory:'Plugins/Spin'}]}});const {createFeatureRuntime}=await import(${JSON.stringify(new URL('../prototype/features/runtime.js',import.meta.url).href)});console.log(createFeatureRuntime({hooks:{}}).has('Spin.turn'));`],{env:{...process.env,HB_USER_DATA_DIR:path.join(work,'none')},windowsHide:true});assert.match(stdout,/true/);

  if(process.argv.includes('--package')){
    const {buildGame}=await import('./build-game.mjs'),turns=async()=>(await fs.readFile(ran,'utf8')).split('t').length-1,count=await turns(),{defaultBuildProfile}=await import('../prototype/build-profile.js');
    const game=await buildGame(fresh,{...defaultBuildProfile(fresh.manifest),configuration:'release',width:640,height:360,framePacing:'fixed'}),report=path.join(work,'report.json');
    await promisify(execFile)(game.executable,['--hidden','--silent','--frames','60','--report',report],{windowsHide:true,env:{...process.env,HB_USER_DATA_DIR:path.join(work,'none'),HB_NATIVE_TEST_STATE:path.join(work,'State')},timeout:60000});
    assert.equal(await turns(),count+1,'the packaged game ran the plugin node once');
  }

  // Off, then changed code: data stays valid and unchanged, running says why, and the old approval no longer counts.
  const before=await fs.readFile(path.join(record.root,'Assets/Blueprints/BP_Spin.hbblueprint.json'),'utf8');await call('plugin.setEnabled',{name:'Spin',enabled:false});
  assert.ok(!catalog.some(n=>n.key==='Spin.turn')&&validBlueprint(JSON.parse(before)),'missing plugin keeps the graph valid');const graph=await call('ai.graphRead',{path:'Assets/Blueprints/BP_Spin.hbblueprint.json'});assert.equal(graph.connections.length,4,JSON.stringify(graph));
  run=await play();assert.equal(run.ok,false);assert.match(run.error.message,/플러그인 "Spin"/);assert.equal(run.error.node,'go');assert.equal((await call('ai.validate',{path:'Assets/Blueprints/BP_Spin.hbblueprint.json'})).ok,false);
  fresh=await readProjectManifest(record.file);await call('plugin.setEnabled',{name:'Needs',enabled:false});await assert.rejects(inspectBuild(fresh,await profile(fresh)),/플러그인/);
  const count=await marks();await put('Spin',{'runtime.js':runtime+'\n// changed'});rows=Object.fromEntries((await call('plugin.setEnabled',{name:'Spin',enabled:true})).plugins.map(p=>[p.name,p]));assert.equal(rows.Spin.state,'changed');assert.ok(!catalog.some(n=>n.key==='Spin.turn'));assert.equal(await marks(),count);
  // A copy of the project elsewhere (someone else's project folder) starts without approval.
  await fs.cp(record.root,path.join(work,'Received'),{recursive:true});await call('project.open',{file:path.join(work,'Received','Plugged.hbproject')});assert.equal((await states()).Spin.state,'untrusted');
  console.log(JSON.stringify({passed:true,plugins:7,packagedGame:process.argv.includes('--package')}));
}finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
