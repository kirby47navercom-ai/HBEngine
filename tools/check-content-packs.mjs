// Content packs (DLC) with a real packaged Windows game: a pack built apart from the game that adds a level, a blueprint and
// data; mounted by a node and at the start; missing (a save made with it still opens and keeps its part), too new, damaged,
// signed with another key, unsigned mods off and on, and a mod that tries to replace a file. Needs dist/HBEngineNative.
//   --local  only the editor play and the rules of the package reader
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {createProject,readProjectManifest} from './project-manifest.mjs';
import {createAsset} from '../prototype/asset-documents.js';
import {defaultBuildProfile} from '../prototype/build-profile.js';
import {inspectBuild,buildGame} from './build-game.mjs';
import {buildContentPack} from './content-pack-build.mjs';
import {createUpdateKey} from './game-update-build.mjs';
import {writeGameResources} from './game-resource-archive.mjs';
import {runProject} from './run-project.mjs';
import {markPackRows,takePackRows} from '../prototype/pack-saves.js';
const root=path.resolve(import.meta.dirname,'..'),base=path.join(root,'native/build');await fs.mkdir(base,{recursive:true});const work=await fs.mkdtemp(path.join(base,'content-packs-')),sha=b=>createHash('sha256').update(b).digest('hex'),result={};process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
const values=lines=>{const all={};for(const line of lines){const m=/(\w+)=(.*)$/.exec(line);if(m)(all[m[1]]??=[]).push(m[2]);}return all;};
try{
  // Saves: a pack's rows leave without the pack, travel on with the next save, and nothing else changes.
  {const on={mounted:()=>['snow'],packOf:n=>n.startsWith('Assets/Packs/Snow/')?'snow':''},off={mounted:()=>[],packOf:()=>''},hero={id:'hero',asset:'Assets/Hero.glb'},yeti={id:'yeti',blueprintAsset:'Assets/Packs/Snow/BP.hbblueprint.json'},rows=ids=>ids.map(self=>({self,values:{}}));
    const saved=markPackRows({version:1,objects:[hero,yeti],variables:rows(['hero','yeti'])},on,'Assets/Main.hbscene.json');assert.deepEqual(saved.packs,{snow:['yeti']});const data=structuredClone(saved),kept=takePackRows(data,off,id=>id==='hero','Assets/Main.hbscene.json');assert.deepEqual(data.objects,[hero]);assert.deepEqual(data.variables,rows(['hero']));
    assert.deepEqual(markPackRows({version:1,objects:[hero],variables:rows(['hero'])},off,'',kept),saved);const away=markPackRows({version:1,objects:[],variables:[]},on,'Assets/Packs/Snow/Snow.hbscene.json');assert.throws(()=>takePackRows(away,off,()=>true,'Assets/Main.hbscene.json'),/콘텐츠 팩 "snow"/);assert.deepEqual(takePackRows({objects:[],variables:[],packs:{snow:'x'}},off,()=>true),{});}
  const record=await createProject('Dlc',work,'3d'),dir=path.dirname(record.file),{nativeEditorSession}=await import('./native-editor-session.mjs'),session=nativeEditorSession(null);await session('project.open',{file:record.file});
  const settings=path.join(dir,(await session('project.distribution')).path),folder='Assets/Packs/Snow',scene=folder+'/Snow.hbscene.json',yeti=folder+'/BP_Yeti.hbblueprint.json',config=async change=>{const data=JSON.parse(await fs.readFile(settings,'utf8'));await change(data);await fs.writeFile(settings,JSON.stringify(data));};
  // The commands of the editor and of AI clients.
  {await assert.rejects(session('project.distributionWrite',{settings:{pakcs:[]}}),/pakcs/);await session('project.distributionWrite',{settings:{packs:[{id:'snow',folder}]}});await assert.rejects(session('project.distributionWrite',{settings:{packs:[{id:'Bad Id'}]}}),/소문자/);const status=await session('project.publish',{action:'status'});assert.deepEqual(status.packs.map(p=>[p.id,p.built]),[['snow',false]]);const made=await session('project.publish',{action:'key'});assert(made.created);assert.equal((await session('document.open',{path:made.settings})).dirty,false);assert(JSON.parse(await fs.readFile(settings,'utf8')).update.publicKey);
    let job=await session('project.publish',{action:'update'});while(job.status==='running'){await new Promise(r=>setTimeout(r,50));job=await session('project.publishStatus');}assert.match(job.error,/먼저 게임을 빌드/);}
  const row=(id,title,folder,mountOnStart)=>({id,title,version:'1.0.0',folder,minGame:'1.0.0',maxGame:'',steamAppId:0,mountOnStart});
  await config(d=>{d.packs=[row('snow','눈의 땅',folder,false),row('extra','덤','Assets/Packs/Extra',true)];d.allowUnsignedPacks=false;});
  const bp=record.manifest.startupBlueprint,write=async(target,build)=>{const nodes=[],connections=[];let n=0;const add=(key,inputs={},links={})=>{const id='n'+n++;nodes.push({id,key,inputs});for(const [pin,from] of Object.entries(links))connections.push(from+' -> '+id+'.'+pin);return id;},say=(label,from)=>['print',{},{message:add('concat',{a:label+'='},{b:from})+'.return'}],chain=(from,...steps)=>{let last=from+'.then';for(const [key,inputs,links] of steps){const id=add(key,inputs,links);connections.push(last+' -> '+id+'.exec');last=id+(key==='branch'?'.true':'.then');}};build({add,say,chain});await session('ai.graphWrite',{path:target,create:true,nodes,connections});};
  await write(yeti,({add,say,chain})=>{chain('beginPlay',['print',{message:'yeti=roar'}]);});
  await write(folder+'/BP_Level.hbblueprint.json',({say,chain})=>{chain('beginPlay',['print',{message:'level=snow'}],['contentPackUnmount',{pack:'snow'}]);chain('onContentPackFailed',say('busy','onContentPackFailed.reason'),['quitGame',{}]);});
  await write(bp,({add,say,chain})=>{const snow=add('contentPackInfo',{pack:'snow'}),extra=add('contentPackInfo',{pack:'extra'}),mod=add('contentPackInfo',{pack:'mymod'});
    chain('beginPlay',say('extra',extra+'.state'),say('snow',snow+'.state'),say('why',snow+'.reason'),say('mod',mod+'.state'),['contentPackMount',{pack:'mymod'}],['contentPackMount',{pack:'snow'}]);
    chain('onContentPackMounted',say('mounted','onContentPackMounted.title'),['branch',{},{condition:add('stringEqual',{b:'snow'},{a:'onContentPackMounted.pack'})+'.return'}],['spawn',{class:yeti}],['saveGame',{slot:'A'}],['openScene',{scene}]);
    chain('onContentPackFailed',say('failed','onContentPackFailed.reason'),['branch',{},{condition:add('stringEqual',{b:'snow'},{a:'onContentPackFailed.pack'})+'.return'}],['loadGame',{slot:'A'}],['saveGame',{slot:'A'}],['print',{message:'loaded=yes'}],['quitGame',{}]);});
  await session('document.saveAll');const level=JSON.parse(await fs.readFile(path.join(dir,record.manifest.startupScene),'utf8'));await fs.writeFile(path.join(dir,scene),JSON.stringify({...level,objects:[...level.objects.filter(o=>!o.blueprintAsset),{...level.objects[0],id:'level',name:'Level',kind:'empty',blueprint:'BP_Level',blueprintAsset:folder+'/BP_Level.hbblueprint.json',components:[]}]}));
  const sceneFile=path.join(dir,record.manifest.startupScene);if(!level.objects.some(o=>o.blueprintAsset===bp)){level.objects.find(o=>!o.blueprint).blueprintAsset=bp;await fs.writeFile(sceneFile,JSON.stringify(level));}
  await fs.mkdir(path.join(dir,'Assets/Packs/Extra'),{recursive:true});await fs.writeFile(path.join(dir,'Assets/Packs/Extra/Extra.hbdata.json'),JSON.stringify(createAsset('data','Extra')));
  // The editor's play: the pack is a folder of the project.
  {const opened=await readProjectManifest(record.file),logs=[];await runProject(record.file,{frames:200,saveDirectory:path.join(work,'EditorSaves'),onLog:l=>logs.push(String(l?.text??l)),beforeFrame:()=>new Promise(r=>setTimeout(r,8))});const v=values(logs);assert.deepEqual([v.extra,v.snow,v.level],[['mounted'],['installed'],['snow']],logs.join('\n'));assert(v.yeti&&v.mounted.includes('눈의 땅'));assert.match(v.busy[0],/지금 쓰고 있는/);result.editor='mounted';
    const profile={...defaultBuildProfile(opened.manifest),configuration:'release',width:640,height:360,framePacing:'fixed',windowsVersion:'1.0.0'},game=await inspectBuild(opened,profile);assert(![...game.content.keys()].some(n=>n.startsWith('Assets/Packs/')),'the game has no pack asset');
    // A game asset that needs a pack asset cannot be built.
    const good=await fs.readFile(sceneFile,'utf8'),bad=JSON.parse(good);bad.objects[0].blueprintAsset=yeti;bad.objects[0].blueprint='BP_Yeti';await fs.writeFile(sceneFile,JSON.stringify(bad));await assert.rejects(inspectBuild(opened,profile),/콘텐츠 팩 "snow"/);await fs.writeFile(sceneFile,good);
  if(!process.argv.includes('--local')){
    const built=await buildGame(opened,profile),state=path.join(work,'State'),exe=path.join(built.output,built.windowsApplication.executable),dlc=path.join(built.output,'DLC');
    const play=async()=>{const child=spawn(exe,['--hidden','--silent','--frames','2000'],{windowsHide:true,stdio:'ignore',env:{...process.env,HB_NATIVE_TEST_STATE:state}}),timer=setTimeout(()=>child.kill(),60000),[code]=await once(child,'exit');clearTimeout(timer);const lines=(await fs.readFile(path.join(state,'Logs/game.log'),'utf8')).split(/\r?\n/);assert.equal(code,0,lines.join('\n'));return {...values(lines),lines};};
    const snow=await buildContentPack(opened,profile,'snow'),extra=await buildContentPack(opened,profile,'extra');assert.deepEqual(snow.scenes,[scene]);for(const pack of [snow,extra])await fs.cp(pack.folder,built.output,{recursive:true});result.pack={assets:snow.assets,bytes:snow.bytes};
    const slot=async()=>{const store=JSON.parse(await fs.readFile(path.join(state,'storage.json'),'utf8')),text=JSON.stringify(store),find=v=>{if(typeof v==='string'){try{const d=JSON.parse(v);if(d?.objects)return d;}catch{}return null;}if(v&&typeof v==='object')for(const x of Object.values(v)){const d=find(x);if(d)return d;}return null;};return find(store)||assert.fail(text.slice(0,500));};
    {const v=await play();assert.deepEqual([v.extra,v.snow,v.level,v.yeti],[['mounted'],['installed'],['snow'],['roar']],v.lines.join('\n'));assert(v.mounted.includes('눈의 땅'));assert.match(v.busy[0],/지금 쓰고 있는/);result.mounted='level opened';}
    const saved=await slot(),mine=saved.packs.snow;assert(mine.length);
    // Without the pack: the reason is told, the save opens, and what the pack had in it stays for later.
    await fs.rename(path.join(dlc,'snow'),path.join(work,'snow'));{const v=await play();assert.deepEqual([v.snow,v.loaded],[['missing'],['yes']],v.lines.join('\n'));assert.match(v.why[0],/설치되어 있지 않아요/);const after=await slot();assert.deepEqual(after.packs.snow,mine);assert(mine.every(id=>after.objects.some(o=>o.id===id)));result.missing='save opened';}
    const put=async(edit)=>{const target=path.join(dlc,'snow');await fs.rm(target,{recursive:true,force:true});await fs.cp(path.join(work,'snow'),target,{recursive:true});await edit(target);const v=await play();await fs.rm(target,{recursive:true,force:true});assert.equal(v.level,undefined,'nothing of the pack ran');return v;};
    {const old=JSON.parse(await fs.readFile(settings,'utf8'));await config(d=>{d.packs[0].minGame='2.0.0';});const newer=await buildContentPack(await readProjectManifest(record.file),profile,'snow');await fs.writeFile(settings,JSON.stringify(old));const v=await put(async target=>fs.cp(path.join(newer.folder,'DLC/snow'),target,{recursive:true,force:true}));assert.equal(v.snow[0],'incompatible');assert.match(v.why[0],/2\.0\.0 이상/);assert.deepEqual(v.loaded,['yes']);result.incompatible=v.why[0];}
    {const v=await put(async t=>{const f=path.join(t,'pack.hbdata'),b=await fs.readFile(f);b[b.length>>1]^=1;await fs.writeFile(f,b);});assert.equal(v.snow[0],'installed');assert(v.failed.some(f=>/손상/.test(f)));result.damaged='refused';}
    {const v=await put(async t=>{const f=path.join(t,'pack.json'),b=await fs.readFile(f);await fs.writeFile(path.join(t,'pack.sig'),sign(null,b,generateKeyPairSync('ed25519').privateKey).toString('base64'));});assert.equal(v.snow[0],'invalid');assert.match(v.why[0],/서명이 이 게임의 키와/);result.wrongKey='refused';}
    {const v=await put(async t=>fs.rm(path.join(t,'pack.sig')));assert.match(v.why[0],/서명이 없는 팩/);}
    // Mods: off, then allowed by the developer; never by themselves, and never over a file of the game.
    const mod=async(rows)=>{const target=path.join(state,'Mods/mymod');await fs.rm(target,{recursive:true,force:true});await fs.mkdir(target,{recursive:true});const archive=await writeGameResources(target,new Map(Object.entries(rows).map(([k,v])=>[k,Buffer.from(JSON.stringify(v))])));await fs.rename(path.join(target,'game.hbdata'),path.join(target,'pack.hbdata'));await fs.writeFile(path.join(target,'pack.json'),JSON.stringify({type:'hbpack',version:1,game:opened.manifest.id,id:'mymod',title:'My Mod',packVersion:'1.0',minGame:'1.0.0',maxGame:'',folder:'Assets/Mods/mymod',sha256:archive.sha256,bytes:archive.bytes,natives:[],entries:Object.keys(rows).map(p=>({path:p,name:path.basename(p),kind:'data'}))}));};
    await mod({'Assets/Mods/mymod/A.hbdata.json':createAsset('data','A')});{const v=await play();assert.equal(v.mod[0],'missing');assert(v.failed.some(f=>/없는 콘텐츠 팩/.test(f)));result.modsOff='not listed';}
    const file=path.join(built.output,'game.hbpack.json'),pack=JSON.parse(await fs.readFile(file,'utf8'));pack.distributionSettings.allowUnsignedPacks=true;await fs.writeFile(file,JSON.stringify(pack));{const v=await play();assert.equal(v.mod[0],'installed','listed, not mounted by itself');assert(v.mounted.includes('My Mod'),v.lines.join('\n'));result.modsOn='mounted by a node';}
    await mod({[opened.manifest.startupBlueprint]:{evil:true}});{const v=await play();assert(v.failed.some(f=>/이미 있는 에셋을 바꿀 수 없어요/.test(f)),v.lines.join('\n'));result.override='refused';}
  }}
  console.log(JSON.stringify({passed:true,...result}));
}finally{if(!process.env.HB_KEEP)await fs.rm(work,{recursive:true,force:true,maxRetries:5}).catch(()=>{});}
