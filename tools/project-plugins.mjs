// Project plugins and their trust. Plugin JavaScript (feature.js, runtime.js, Scripts/) runs with the engine's rights and
// its C++ (Source/) is compiled into the game, so neither is used until the person at this PC approved exactly these bytes:
// - The decision is stored in the user profile (never in the project), per project folder, per plugin, per code hash.
//   A project from somebody else therefore opens with its plugins listed but not running, and any code change asks again.
// - plugin.trust is refused over the AI bridge, headless MCP and editor scripts (`denied` in ai-bridge.mjs).
// - Code is imported from a copy written from the very bytes that were hashed, so a later change on disk cannot slip in.
// Plugin content (blueprints, scenes, pictures) is data like the project's own and needs no approval.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {statSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {readPluginManifests,compatibleVersion} from './plugin-manifest.mjs';
import {engineVersion} from './project-manifest.mjs';
import {setPluginFeatures,pluginOfKey} from '../prototype/features/index.js';
import {setPluginRuntimes} from '../prototype/features/runtime.js';
import {variableTypes} from '../prototype/blueprint-model.js';
import {componentDefaults,validComponentProperties} from '../prototype/scene-components.js';

// Editor scripts of the project (tools/editor-scripts.mjs): approved as one unit under this name.
export const scriptsFolder='EditorScripts';
// Tools started outside the editor use the profile of the editor (development or installed) that approved something last.
export function trustDirectory(){
  if(process.env.HB_TRUST_DIR||process.env.HB_USER_DATA_DIR)return process.env.HB_TRUST_DIR||process.env.HB_USER_DATA_DIR;
  const base=path.join(process.env.LOCALAPPDATA||path.join(os.homedir(),'.local','share'),'HBEngine'),time=dir=>statSync(path.join(dir,'plugin-trust.json'),{throwIfNoEntry:false})?.mtimeMs||0,user=path.join(base,'User');
  return time(user)>time(base)?user:base;
}
const trustFile=()=>path.join(trustDirectory(),'plugin-trust.json');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const rootKey=root=>process.platform==='win32'?root.toLowerCase():root;

async function readTrust(){
  try{const data=JSON.parse(await fs.readFile(trustFile(),'utf8'));return data.version===1&&Array.isArray(data.rows)?data.rows.filter(r=>r&&['root','name','hash'].every(k=>typeof r[k]==='string')):[];}
  catch(error){if(error.code==='ENOENT'||error instanceof SyntaxError)return [];throw error;} // unreadable means nothing is trusted
}
const trustedHash=(rows,root,name)=>rows.find(r=>r.root===rootKey(root)&&r.name===name)?.hash||null;
export async function readTrustedHash(root,name){return trustedHash(await readTrust(),root,name);}
let trustQueue=Promise.resolve();
// hash null removes the approval.
export function writeTrust(root,name,hash){
  const task=trustQueue.then(async()=>{const rows=(await readTrust()).filter(r=>r.root!==rootKey(root)||r.name!==name);if(hash)rows.push({root:rootKey(root),name,hash,at:new Date().toISOString()});
    const file=trustFile(),temp=file+'.'+randomUUID()+'.tmp';await fs.mkdir(path.dirname(file),{recursive:true});try{await fs.writeFile(temp,JSON.stringify({version:1,rows},null,2),{flag:'wx',mode:0o600});await fs.rename(temp,file);}finally{await fs.rm(temp,{force:true});}});
  trustQueue=task.catch(()=>{});return task;
}

// Every file that can run or change how code runs, as [name, bytes]. plugin.json counts without "enabled": switching is not a code change.
export async function codeSnapshot(directory,{skip=[]}={}){
  const files=[];let bytes=0;
  const visit=async(folder,prefix)=>{for(const entry of (await fs.readdir(folder,{withFileTypes:true})).sort((a,b)=>a.name<b.name?-1:1)){
    const name=prefix+entry.name;if(!prefix&&skip.includes(entry.name))continue;
    if(entry.isSymbolicLink())throw Error('링크 파일은 쓸 수 없어요: '+name);if(name.toLowerCase()==='node_modules')throw Error('node_modules 폴더는 쓸 수 없어요.');
    if(entry.isDirectory()){await visit(path.join(folder,entry.name),name+'/');continue;}if(!entry.isFile())continue;
    const data=await fs.readFile(path.join(folder,entry.name));bytes+=data.length;if(files.length>=2000||bytes>64*1048576)throw Error('코드 파일이 너무 많아요(2000개·64MB까지). 큰 에셋은 Content 폴더에 두세요.');files.push([name,data]);
  }};
  await visit(directory,'');const hash=createHash('sha256');
  for(const [name,data] of files){let content=data;if(name==='plugin.json')try{const {enabled,...rest}=JSON.parse(data.toString('utf8').replace(/^\uFEFF/,''));content=JSON.stringify(rest);}catch{}hash.update(JSON.stringify([name,sha(content)])+'\n');}
  return {hash:hash.digest('hex'),files};
}
// Plugin code imports its helpers as hbengine/define.js. The same helper file is put next to the plugin in a packaged game.
export const pluginHelpers=async()=>[['package.json','{"type":"module"}\n'],['node_modules/hbengine/package.json','{"name":"hbengine","type":"module"}\n'],['node_modules/hbengine/define.js',await fs.readFile(new URL('../prototype/features/define.js',import.meta.url))]];
export async function stageCode({hash,files}){
  const base=path.join(trustDirectory(),'PluginCache'),target=path.join(base,sha(hash+engineVersion).slice(0,32));
  const same=async([name,data])=>{try{return (await fs.readFile(path.join(target,name))).equals(Buffer.from(data));}catch{return false;}};
  const wanted=[...files.filter(([name])=>name!=='package.json'),...await pluginHelpers()];
  if(!(await Promise.all(wanted.map(same))).every(Boolean)){
    const temp=path.join(base,randomUUID()+'.tmp');
    try{for(const [name,data] of wanted){const file=path.join(temp,name);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,data,{flag:'wx'});}
      await fs.rm(target,{recursive:true,force:true});await fs.rename(temp,target).catch(async error=>{if(!(await Promise.all(wanted.map(same))).every(Boolean))throw error;});}
    finally{await fs.rm(temp,{recursive:true,force:true});}
  }
  return target;
}

const text=v=>typeof v==='string'&&v.length>0&&v.length<=200;
function featureError(name,feature){
  if(!feature||typeof feature!=='object')return 'feature.js는 export const feature={title,ai,nodes,components}를 내보내야 해요.';
  const {nodes=[],components={}}=feature;if(!Array.isArray(nodes)||nodes.length>500||!components||typeof components!=='object'||Array.isArray(components)||Object.keys(components).length>200)return 'feature의 nodes는 목록, components는 객체예요.';
  const pins=list=>Array.isArray(list)&&list.length<=30&&new Set(list.map(p=>p?.id)).size===list.length&&list.every(p=>p&&/^[A-Za-z0-9_-]{1,100}$/.test(p.id)&&text(p.label)&&(['exec','any'].includes(p.type)||Object.hasOwn(variableTypes,p.type))&&typeof p.array==='boolean');
  const keys=new Set();for(const n of nodes){if(!n||pluginOfKey(n.key||'')!==name||keys.has(n.key))return '노드 key는 "'+name+'.이름" 형식이고 겹치지 않아야 해요: '+n?.key;keys.add(n.key);if(!text(n.title)||!text(n.ko)||!pins(n.inputs)||!pins(n.outputs)||n.kind!=='event'&&n.service!==true)return '노드 정의를 확인하세요(hbengine/define.js의 action·pure·event를 쓰세요): '+n.key;}
  for(const [type,c] of Object.entries(components)){if(pluginOfKey(type)!==name)return '컴포넌트 이름은 "'+name+'.이름" 형식이에요: '+type;if(!c||!text(c.label)||!c.properties||typeof c.properties!=='object'||!Object.values(c.properties).every(p=>p&&text(p.label)&&text(p.type)&&p.default!==undefined))return '컴포넌트 정의를 확인하세요(hbengine/define.js의 field·enabled를 쓰세요): '+type;}
  return '';
}
async function importPlugin(name,directory){
  const load=async(file,key)=>{const full=path.join(directory,file);try{await fs.access(full);}catch{return null;}const module=await import(pathToFileURL(full).href);if(!module[key])throw Error(file+'는 '+key+'를 내보내야 해요.');return module[key];};
  const feature=await load('feature.js','feature'),runtime=await load('runtime.js','runtime');
  if(feature){const error=featureError(name,feature);if(error)throw Error(error);}
  if(runtime&&typeof runtime.create!=='function')throw Error('runtime.js는 export const runtime={create(host){return {services,step,dispose}}}를 내보내야 해요.');
  return {...(feature?{feature:{group:name,...feature,id:name,title:text(feature.title)?feature.title:name,ai:feature.ai||''}}:{}),...(runtime?{runtime}:{})};
}
let active='';
function register(loaded){
  const signature=JSON.stringify(loaded.map(p=>[p.name,p.directory]));if(signature===active)return;active=signature;
  setPluginRuntimes(loaded.filter(p=>p.runtime).map(p=>({id:p.name,runtime:p.runtime})));setPluginFeatures(loaded.filter(p=>p.feature).map(p=>p.feature));
}
// Component defaults must pass the same check as saved values, or no scene could hold the component.
const defaultsError=feature=>{for(const type of Object.keys(feature?.components||{}))if(!validComponentProperties(type,componentDefaults(type)))return '컴포넌트 기본값을 확인하세요: '+type;return '';};

// Reads every plugin of an open project, checks versions, dependencies and trust, mounts C++ and registers nodes/components.
// Never throws because of a plugin: each row says what happened. state: off | error | untrusted | changed | ready
export async function loadPlugins(record){
  const {root,project}=record,trust=await readTrust(),rows=[];
  for(const {name,directory,manifest,error} of await readPluginManifests(root)){
    const row={name,state:'off',title:manifest?.title||name,version:manifest?.version||'',engineVersion:manifest?.engineVersion||'',enabled:manifest?.enabled===true,description:manifest?.description||'',dependencies:manifest?.dependencies||{},commands:manifest?.commands||[],code:false,hash:''};rows.push(row);
    if(error){row.state='error';row.message=error;continue;}
    try{const snapshot=await codeSnapshot(directory,{skip:['Content']});row.hash=snapshot.hash;row.files=snapshot.files.map(([file])=>file).filter(file=>file!=='plugin.json');row.code=row.files.some(f=>/\.(m?js|cjs|h|hpp|hh|inl|cpp|cc|cxx|c)$/i.test(f));Object.defineProperty(row,'snapshot',{value:snapshot});}
    catch(e){row.state='error';row.message=e.message;continue;}
    const approved=trustedHash(trust,root,name);row.trusted=!row.code||approved===row.hash;
    if(!row.enabled)continue;
    if(!compatibleVersion(engineVersion,row.engineVersion)){row.state='error';row.message='엔진 '+row.engineVersion+'용이에요. 지금 엔진은 '+engineVersion+'이에요.';}
    else if(!row.trusted){row.state=approved?'changed':'untrusted';row.message=approved?'신뢰한 뒤 코드가 바뀌었어요. 내용을 확인하고 다시 신뢰하세요.':'코드가 들어 있어요. 만든 사람을 믿을 때만 신뢰하세요. 신뢰하기 전에는 코드를 실행하지 않아요.';}
    else row.state='waiting';
  }
  // Dependencies first; a plugin starts only after everything it needs is ready.
  const byName=new Map(rows.map(r=>[r.name,r])),order=[];
  const visit=(row,path=[])=>{if(row.state!=='waiting'||order.includes(row))return;
    if(path.includes(row.name)){row.state='error';row.message='서로를 필요로 해요: '+[...path.slice(path.indexOf(row.name)),row.name].join(' → ');return;}
    for(const [need,version] of Object.entries(row.dependencies)){const other=byName.get(need);if(other)visit(other,[...path,row.name]);if(row.state!=='waiting')return;
      const problem=!other?'이(가) 없어요':!other.enabled?'이(가) 꺼져 있어요':!compatibleVersion(other.version,version)?' '+version+' 이상(같은 주 버전)이 필요한데 '+(other.version||'알 수 없는 버전')+'이에요':other.state!=='waiting'?'이(가) 준비되지 않았어요':'';
      if(problem){row.state='error';row.message='필요한 플러그인 "'+need+'"'+problem+'.';return;}}
    order.push(row);};
  for(const row of rows)visit(row);
  const loaded=[];
  for(const row of order){
    const failed=Object.keys(row.dependencies).find(need=>byName.get(need).state!=='ready');if(failed){row.state='error';row.message='필요한 플러그인 "'+failed+'"이(가) 시작하지 못했어요.';continue;}
    try{const entry={name:row.name,directory:row.code?await stageCode(row.snapshot):null};if(entry.directory)Object.assign(entry,await importPlugin(row.name,entry.directory));
      loaded.push(entry);register(loaded);const error=defaultsError(entry.feature);if(error){loaded.pop();throw Error(error);}
      Object.defineProperty(row,'directory',{value:entry.directory});row.state='ready';row.nodes=(entry.feature?.nodes||[]).map(n=>n.key);row.components=Object.keys(entry.feature?.components||{});
    }catch(error){row.state='error';row.message='플러그인을 시작하지 못했어요: '+error.message;}
  }
  register(loaded);await project.mountPlugins(rows.filter(r=>r.state==='ready').map(r=>r.name));
  return rows;
}
// For a run: an editor project uses its approved plugins, a packaged game the ones it was built with.
export async function activatePlugins({root,project,manifest},log=()=>{}){
  if(project.mountPlugins){for(const row of await loadPlugins({root,project}))if(row.enabled&&row.state!=='ready')log('플러그인 "'+row.name+'" 건너뜀: '+row.message);return;}
  const loaded=[];for(const {name,directory} of manifest.plugins||[])loaded.push({name,directory,...await importPlugin(name,path.join(root,directory))});register(loaded);
}
// Plugins of a packaged game: every enabled plugin must work, otherwise the game would silently miss part of itself.
export async function packagedPlugins(record){
  const rows=(await loadPlugins(record)).filter(r=>r.enabled),bad=rows.find(r=>r.state!=='ready');
  if(bad)throw Error('켜 둔 플러그인 "'+bad.name+'"을(를) 넣을 수 없어 빌드를 멈췄어요. '+bad.message+' 고치거나 플러그인을 끄세요.');
  return Promise.all(rows.map(async row=>({name:row.name,version:row.version,files:row.directory&&(row.files.includes('feature.js')||row.files.includes('runtime.js'))?[...row.snapshot.files.filter(([f])=>!/^(Source|Scripts)\//.test(f)&&!['plugin.json','package.json'].includes(f)),...await pluginHelpers()]:[]})));
}
// Plugin nodes and component types used anywhere in a document.
export function pluginNamesIn(data,found=new Set()){
  if(!data||typeof data!=='object')return found;
  if(!Array.isArray(data))for(const name of [data.position&&data.key,typeof data.id==='string'&&data.type])if(typeof name==='string'&&pluginOfKey(name))found.add(name);
  for(const value of Object.values(data))pluginNamesIn(value,found);return found;
}

// Editor session commands. The hash in plugin.trust is the one the person was shown, so exactly that code gets approved.
export function pluginMethods({record}){
  const list=async()=>({plugins:await loadPlugins(record())}),find=async name=>{const row=(await readPluginManifests(record().root)).find(r=>r.name===name);if(!row)throw Error('플러그인이 없어요: '+name);return row;};
  return {
    'plugin.list':list,
    'plugin.setEnabled':async({name,enabled})=>{
      const {directory,manifest,error}=await find(name);if(error)throw Error(error);if(typeof enabled!=='boolean')throw Error('enabled는 true 또는 false예요.');
      const file=path.join(directory,'plugin.json'),temp=file+'.'+randomUUID()+'.tmp';try{await fs.writeFile(temp,JSON.stringify({...manifest,enabled},null,2)+'\n',{flag:'wx'});await fs.rename(temp,file);}finally{await fs.rm(temp,{force:true});}
      return list();
    },
    'plugin.trust':async({name,hash,trusted})=>{
      const {root}=record(),scripts=name===scriptsFolder,directory=scripts?path.join(root,scriptsFolder):(await find(name)).directory;if(trusted!==true){await writeTrust(root,name,null);return list();}
      if((await codeSnapshot(directory,{skip:scripts?[]:['Content']})).hash!==hash)throw Error('확인하는 동안 코드가 바뀌었어요. 목록을 다시 보고 결정하세요.');
      await writeTrust(root,name,hash);return list();
    },
  };
}
