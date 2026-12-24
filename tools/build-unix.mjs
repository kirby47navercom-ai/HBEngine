// Games for Linux and macOS, built on Windows. There is no Vulkan or Metal renderer, so the game is the web player in its own
// window (tools/game-launcher.mjs) with a bundled Node program, packed with the permissions those systems need. What the web
// player lacks compared with Windows is worked out for the given project and written into the build report.
import fs from 'node:fs/promises';
import {createReadStream,createWriteStream} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createGunzip,createGzip} from 'node:zlib';
import {once} from 'node:events';
import {finished} from 'node:stream/promises';
import {buildReportText} from './build-report-text.mjs';
import {assetKind,assetReferences} from './project-service.mjs';
const root=path.resolve(import.meta.dirname,'..'),json=value=>JSON.stringify(value,null,2)+'\n';
export const unixTargets={'linux-x64':{label:'Linux x64',nodes:['linux-x64']},macos:{label:'macOS',nodes:['darwin-arm64','darwin-x64']}};

// ---- tar.gz with permissions ----
function header(name,{size=0,mode=0o644,type='0',time}){
  const h=Buffer.alloc(512),put=(text,at,length)=>h.write(text,at,length,'utf8'),octal=(value,at,length)=>put(value.toString(8).padStart(length-1,'0'),at,length-1);
  put(name,0,100);octal(mode,100,8);octal(0,108,8);octal(0,116,8);octal(size,124,12);octal(Math.floor(time/1000),136,12);h.fill(32,148,156);put(type,156,1);put('ustar\0'+'00',257,8);let sum=0;for(const b of h)sum+=b;put(sum.toString(8).padStart(6,'0')+'\0 ',148,8);return h;
}
const padding=size=>Buffer.alloc((512-size%512)%512);
// entries: {name, mode, data: Buffer | file: path}. Long or non-ASCII names go into a pax record, which both systems' tar read.
export async function writeTarGz(file,entries,{signal,time=Date.now()}={}){
  const gzip=createGzip({level:6}),out=createWriteStream(file,{flags:'wx'}),closed=finished(gzip.pipe(out));closed.catch(()=>{});
  const write=async data=>{signal?.throwIfAborted();if(!gzip.write(data))await Promise.race([once(gzip,'drain'),closed]);};
  for(const e of entries){
    if(/[\\\x00-\x1f]/.test(e.name)||e.name.startsWith('/')||e.name.split('/').some(p=>!p||p==='.'||p==='..'))throw Error('압축 안 경로 오류: '+e.name);
    const size=e.data?e.data.length:(await fs.stat(e.file)).size;
    if(Buffer.byteLength(e.name)>99||/[^\x20-\x7e]/.test(e.name)||size>=0o77777777777){const rows=[['path',e.name],...(size>=0o77777777777?[['size',String(size)]]:[])].map(([k,v])=>{const body=' '+k+'='+v+'\n';let n=Buffer.byteLength(body)+1;while(String(n).length+Buffer.byteLength(body)!==n)n=String(n).length+Buffer.byteLength(body);return n+body;}).join(''),pax=Buffer.from(rows);await write(header('PaxHeader',{size:pax.length,type:'x',time}));await write(pax);await write(padding(pax.length));}
    await write(header(e.name.replace(/[^\x20-\x7e]/g,'_').slice(-99),{size:Math.min(size,0o77777777777),mode:e.mode||0o644,time}));
    if(e.data)await write(e.data);else{let sent=0;for await(const part of createReadStream(e.file)){sent+=part.length;await write(part);}if(sent!==size)throw Error('묶는 중 파일이 바뀌었어요: '+e.name);}await write(padding(size));
  }
  await write(Buffer.alloc(1024));gzip.end();await closed;
}
// Reads a .tar.gz; calls each(entry) for files, where want(name) is true: {name, mode, data}.
export async function readTarGz(file,want=()=>true){
  const found=[],input=createReadStream(file).pipe(createGunzip());let rest=Buffer.alloc(0),pax={},entry=null,left=0,parts=[];
  for await(const chunk of input){
    rest=rest.length?Buffer.concat([rest,chunk]):chunk;let at=0;
    for(;;){
      if(entry){const take=Math.min(left,rest.length-at);if(take&&entry.keep&&entry.size>parts.taken)parts.push(rest.subarray(at,at+Math.min(take,entry.size-parts.taken)));parts.taken+=take;at+=take;left-=take;if(left)break;
        if(entry.type==='x'){pax={};const data=Buffer.concat(parts);for(let i=0;i<data.length;){const space=data.indexOf(32,i),n=Number(data.toString('utf8',i,space));if(!(n>0))break;const row=data.toString('utf8',space+1,i+n-1),eq=row.indexOf('=');pax[row.slice(0,eq)]=row.slice(eq+1);i+=n;}}
        else{if(entry.keep)found.push({name:entry.name,mode:entry.mode,data:Buffer.concat(parts)});pax={};}entry=null;}
      if(rest.length-at<512)break;const h=rest.subarray(at,at+512);at+=512;if(h.every(b=>!b))continue;
      const text=(from,length)=>{const end=h.indexOf(0,from);return h.toString('utf8',from,end>=0&&end<from+length?end:from+length);},prefix=text(345,155),type=text(156,1)||'0',name=pax.path||(prefix?prefix+'/':'')+text(0,100),size=pax.size?Number(pax.size):parseInt(text(124,12),8)||0;
      entry={name,type,size,mode:parseInt(text(100,8),8)||0,keep:type==='x'||type==='0'&&want(name)};left=Math.ceil(size/512)*512;parts=[];parts.taken=0;
    }
    rest=Buffer.from(rest.subarray(at));
  }
  if(entry&&left)throw Error('압축 파일이 잘렸어요: '+file);return found;
}

// ---- the Node program of the target system ----
const machines={'linux-x64':b=>b.readUInt32BE(0)===0x7f454c46&&b[4]===2&&b.readUInt16LE(18)===62,'darwin-arm64':b=>b.readUInt32LE(0)===0xfeedfacf&&b.readUInt32LE(4)===0x0100000c,'darwin-x64':b=>b.readUInt32LE(0)===0xfeedfacf&&b.readUInt32LE(4)===0x01000007};
export async function findNode(system,folders){
  for(const folder of folders){
    const names=(await fs.readdir(folder).catch(()=>[])).map(name=>({name,version:new RegExp('^node-v(\\d+)\\.(\\d+)\\.(\\d+)-'+system+'\\.tar\\.gz$').exec(name)?.slice(1).map(Number)})).filter(r=>r.version&&r.version[0]>=22).sort((a,b)=>b.version[0]-a.version[0]||b.version[1]-a.version[1]||b.version[2]-a.version[2]);
    for(const {name,version} of names){const file=path.join(folder,name),got=await readTarGz(file,n=>/^[^/]+\/(?:bin\/node|LICENSE)$/.test(n)),program=got.find(e=>e.name.endsWith('/bin/node')),license=got.find(e=>e.name.endsWith('/LICENSE'));if(!program||!license||program.data.length<64||!machines[system](program.data))throw Error('Node 묶음이 '+system+'용이 아니거나 손상됐어요: '+file);return {system,version:version.join('.'),program:program.data,license:license.data};}
  }
  return null;
}
export const runtimeFolders=record=>[process.env.HB_NODE_RUNTIMES,path.join(record.root,'Runtimes')].filter(Boolean);
export const runtimeHelp=(system,record)=>'Node 실행 파일이 없어 게임 PC에 Node 22 이상이 따로 있어야 해요. 함께 넣으려면 nodejs.org에서 node-v24(.x.x)-'+system+'.tar.gz를 받아 '+path.join(record.root,'Runtimes')+' 폴더에 그대로 두고 다시 빌드하세요.';

// ---- what is different from the Windows game ----
const lost=[
  ['component','Crowd','대규모 군중','군중이 계산만 되고 화면에 보이지 않아요.','Crowds are simulated but not drawn'],
  ['component','VisualEffect','비주얼 이펙트','이펙트가 화면에 보이지 않아요. 파티클 시스템은 보여요.','Visual effects are not drawn (particle systems are)'],
  ['component','VideoPlayer','영상 재생','영상이 재생되지 않아요.','Videos do not play'],
  ['component','Outline','외곽선','외곽선이 보이지 않아요.','Outlines are not drawn'],
  ['component','LocalFogVolume','부분 안개','안개 상자가 보이지 않아요.','Fog volumes are not drawn'],
  ['component','VRPlayer','VR','헤드셋을 쓸 수 없어요.','No headset output'],
  ['runtime','rayTracedReflections','레이 트레이싱 반사','화면 공간 반사와 반사 프로브만 써요.','No ray traced reflections'],
  ['runtime','rayTracedShadows','레이 트레이싱 그림자','그림자 맵을 써요.','No ray traced shadows'],
  ['runtime','rayTracedGI','레이 트레이싱 간접광','화면 공간 간접광과 라이트맵만 써요.','No ray traced global illumination'],
  ['runtime','upscaling','업스케일','화면 크기 그대로 그려서 느릴 수 있어요.','No upscaling, the full resolution is drawn'],
  ['runtime','hdrOutput','HDR 화면 출력','일반 밝기로 나와요.','No HDR display output'],
  ['runtime','worldPartition','월드 파티션','먼 곳을 대신하는 메시가 없고, 셀을 읽을 때 더 끊길 수 있어요.','World partition without far stand-in meshes'],
  ['node','httpRequest','HTTP 요청 노드','요청이 항상 실패해요.','HTTP request nodes always fail'],
];
// Store services, updates and content packs live in the Windows game host; settings: the project's distribution settings, if any.
export function windowsOnly(content,settings){
  const rows=new Map(),add=(row,where)=>{const r=rows.get(row[1])||{feature:row[2],result:row[3],english:row[4],where:[]};if(!r.where.includes(where)&&r.where.length<20)r.where.push(where);rows.set(row[1],r);};
  for(const [name,bytes] of content){
    const kind=assetKind(name);if(!['scene','prefab','blueprint'].includes(kind)||!Buffer.isBuffer(bytes))continue;let data;try{data=JSON.parse(bytes);}catch{continue;}
    for(const row of lost)if(row[0]==='runtime'&&kind==='scene'){const v=data.runtime?.[row[1]];if(v&&v!=='off')add(row,name);}
    const visit=value=>{if(!value||typeof value!=='object')return;if(typeof value.type==='string'&&value.properties&&value.properties.enabled!==false)for(const row of lost)if(row[0]==='component'&&row[1]===value.type)add(row,name);if(typeof value.key==='string'&&value.position)for(const row of lost)if(row[0]==='node'&&value.key.toLowerCase().startsWith(row[1].toLowerCase()))add(row,name);for(const v of Object.values(value))visit(v);};visit(data);
  }
  const where=['배포 설정'],store=settings&&(settings.platform?.provider==='steam'||['achievements','stats','leaderboards'].some(k=>settings[k]?.length));
  if(store)rows.set('store',{feature:'스토어 플랫폼',result:'업적·통계·순위표와 Steam 기능이 동작하지 않아요.',english:'Achievements, statistics, leaderboards and Steam features do not work',where});
  if(settings?.update?.url)rows.set('update',{feature:'원격 업데이트',result:'업데이트를 확인하거나 받지 않아요.',english:'No remote updates',where});
  if(settings?.packs?.length)rows.set('packs',{feature:'콘텐츠 팩(DLC)',result:'콘텐츠 팩을 불러올 수 없어요.',english:'Content packs cannot be loaded',where});
  return [...rows.values()];
}
// Windows ignores the case of file names, Linux does not: a reference must name the file exactly.
export function wrongCase(content){
  const exact=new Set(content.keys()),byLower=new Map([...exact].map(n=>[n.toLowerCase(),n])),out=[];
  for(const [name,bytes] of content){if(!/\.(json|gltf)$/i.test(name)||!Buffer.isBuffer(bytes))continue;let data;try{data=JSON.parse(bytes);}catch{continue;}for(const value of assetReferences(data,name)){const real=byLower.get(value.toLowerCase());if(!exact.has(value)&&real)out.push({in:name,written:value,file:real});}}
  return out;
}
const caseError=cases=>'파일 이름의 대소문자가 달라 Linux에서 열 수 없어요: '+cases.slice(0,10).map(c=>c.in+'의 "'+c.written+'" → '+c.file).join(', ')+(cases.length>10?' 외 '+(cases.length-10)+'개':'');
// Text drawn with a system font: Korean needs one that the player's Linux may not have.
function systemFontText(content){for(const [name,bytes] of content)if(assetKind(name)==='widget'&&/[\u1100-\u11ff\u3040-\u30ff\u3130-\u318f\u4e00-\u9fff\uac00-\ud7af]/.test(bytes.toString('utf8')))return true;return false;}

// ---- packing ----
const quote=text=>text.replace(/[^A-Za-z0-9 ._()\-\uac00-\ud7af]/g,'').replace(/\s+/g,' ').replace(/^[ .]+|[ .]+$/g,'').slice(0,60)||'Game';
const xml=text=>String(text).replace(/[<>&"']/g,c=>'&#'+c.charCodeAt(0)+';');
// Uses the packed Node, else one that the player installed; says what is missing in a window where that is possible.
export function startScript({up='.',command,mac}){
  return `#!/bin/sh
# HBEngine game
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd) || exit 1
cd "$here/${up}" || exit 1
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) system=linux-x64;; Darwin-arm64) system=darwin-arm64;; Darwin-x86_64) system=darwin-x64;; *) system=none;;
esac
node="runtime/$system/node"
if [ ! -x "$node" ]; then
  node=$(command -v node)
  if [ -z "$node" ] || [ "$("$node" -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
    text="This game needs Node 22 or newer (nodejs.org). 이 게임에는 Node 22 이상이 필요해요 (nodejs.org)."
    echo "$text" >&2
    ${mac?`osascript -e "display alert \\"$text\\"" >/dev/null 2>&1`:`command -v zenity >/dev/null 2>&1 && zenity --error --text="$text" >/dev/null 2>&1`}
    exit 1
  fi
fi
exec "$node" ${command} "$@"
`;
}
// Files under one folder on disk as archive entries.
export async function folderEntries(folder,prefix,skip=()=>false){const out=[];for(const e of await fs.readdir(folder,{withFileTypes:true,recursive:true}))if(e.isFile()){const file=path.join(e.parentPath,e.name),name=path.relative(folder,file).split(path.sep).join('/');if(!skip(name))out.push({name:prefix+name,file});}return out.sort((a,b)=>a.name<b.name?-1:1);}
async function nodes(target,record,warnings){const out=[],found=[];for(const system of unixTargets[target].nodes){const node=await findNode(system,runtimeFolders(record));if(!node){warnings.push(runtimeHelp(system,record));continue;}found.push({system,version:node.version});out.push({name:'runtime/'+system+'/node',mode:0o755,data:node.program},{name:'runtime/'+system+'/LICENSE',data:node.license});}return {entries:out,found};}

export async function buildUnix(record,profile,inputs,{dryRun=false,signal,onProgress=()=>{}}={}){
  const target=profile.target,{content,report}=inputs,mac=target==='macos',name=quote(profile.productName),warnings=[...report.warnings],cases=wrongCase(content);
  if(cases.length&&!mac)throw Error(caseError(cases));for(const c of cases)warnings.push('파일 이름의 대소문자가 달라요: '+c.in+'의 "'+c.written+'" → '+c.file);
  const missing=windowsOnly(content,report.distribution);warnings.push(unixTargets[target].label+' 실제 시스템에서 시험하지 않은 빌드예요. 출시 전에 그 컴퓨터에서 직접 실행해 보세요.','게임 PC에 Chrome·Edge·Chromium이 없으면 기본 브라우저 탭에서 열려요.');
  if(!mac&&systemFontText(content))warnings.push('화면 글자를 시스템 글꼴로 그려요. 한글 글꼴이 없는 Linux에서는 글자가 네모로 보여요(예: fonts-noto-cjk 설치 필요).');
  if(mac)warnings.push('Apple 개발자 서명과 공증이 없어 처음 실행할 때 macOS가 막아요. 시스템 설정의 개인정보 보호 및 보안에서 허용하거나, Mac에서 codesign과 notarytool로 서명하세요.');
  const facts={...report,target,renderer:(mac?'macOS':'Linux')+' 브라우저 창 · '+(report.renderBackend==='webgpu'?'WebGPU':'WebGL2'),testedOnTarget:false,windowsOnly:missing,warnings};
  if(dryRun){const {found}=await nodes(target,record,warnings);return {...facts,bundledNode:found,capability:{ready:true}};}
  const saveFolder=name+'-'+record.manifest.id.replace(/[^A-Za-z0-9]/g,'').slice(0,8),web=await (await import('./build-web.mjs')).buildWeb(record,profile,{...inputs,report:facts},{signal,onProgress,saveFolder}),out=web.output;
  try{
    onProgress('실행 파일');const runtime=await nodes(target,record,warnings),base=mac?name+'.app/Contents/Resources/':name+'/',entries=[];
    entries.push(...await folderEntries(out,base+'game/',n=>['build-report.json','.nojekyll'].includes(n)));
    for(const file of ['game-launcher.mjs','web-server.mjs','http-file.mjs'])entries.push({name:base+'launcher/'+file,data:await fs.readFile(path.join(root,'tools',file))});
    entries.push(...runtime.entries.map(e=>({...e,name:base+e.name})));
    if(mac){const m=profile.mobile?.applicationId||'com.hbengine.game'+record.manifest.id.replace(/[^A-Za-z0-9]/g,'').slice(0,12),version=profile.windowsVersion||'1.0';
      entries.push({name:name+'.app/Contents/Info.plist',data:Buffer.from('<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>'+Object.entries({CFBundleName:profile.productName,CFBundleDisplayName:profile.productName,CFBundleIdentifier:m,CFBundleExecutable:'start',CFBundlePackageType:'APPL',CFBundleInfoDictionaryVersion:'6.0',CFBundleVersion:version,CFBundleShortVersionString:version,LSMinimumSystemVersion:'13.5'}).map(([k,v])=>'<key>'+k+'</key><string>'+xml(v)+'</string>').join('')+'<key>NSHighResolutionCapable</key><true/></dict></plist>\n')},{name:name+'.app/Contents/MacOS/start',mode:0o755,data:Buffer.from(startScript({up:'../Resources',command:'launcher/game-launcher.mjs',mac:true}))});
    }else entries.push({name:base+'start.sh',mode:0o755,data:Buffer.from(startScript({command:'launcher/game-launcher.mjs'}))});
    const lower=new Set();for(const e of entries){if(lower.has(e.name.toLowerCase()))throw Error('이름이 겹치는 파일: '+e.name);lower.add(e.name.toLowerCase());}
    onProgress('압축');const archive=path.join(out,name.replaceAll(' ','-')+'-'+target+'.tar.gz');await writeTarGz(archive,entries,{signal});
    // The archive is the deliverable: Windows cannot keep the permission to run, so an unpacked copy here would not start there.
    for(const e of await fs.readdir(out))if(path.join(out,e)!==archive)await fs.rm(path.join(out,e),{recursive:true,force:true});
    const result={...facts,warnings,id:web.id,output:out,artifact:archive,artifactType:'unix-game',bundledNode:runtime.found,saveFolder:mac?'~/Library/Application Support/'+saveFolder:'~/.local/share/'+saveFolder,start:mac?name+'.app':name+'/start.sh',totalFiles:entries.length,totalBytes:(await fs.stat(archive)).size};
    await fs.writeFile(path.join(out,'build-report.json'),json(result),{flag:'wx'});await fs.writeFile(path.join(out,'build-report.txt'),'\ufeff'+buildReportText(result));onProgress('완료');return result;
  }catch(error){await fs.writeFile(path.join(out,'build-failed.json'),json({error:error.message,canceled:signal?.aborted===true}));throw error;}
}
// The dedicated server folder of tools/build-server.mjs, packed for Linux: permissions kept, Node added.
export async function buildLinuxServer(record,profile,{dryRun=false,signal,onProgress=()=>{}}={}){
  const serverBuild=path.join(root,'tools/build-server.mjs');if(!await fs.access(serverBuild).then(()=>true,()=>false))throw Error('이 엔진에는 전용 서버 빌드가 없어요. 엔진을 업데이트한 뒤 다시 시도하세요.');
  // The server has no renderer, so its content is checked with the rules of the full (Windows) game.
  const plain={...profile,target:'windows-x64'},{inspectBuild}=await import('./build-game.mjs'),{content,natives,report}=await inspectBuild(record,plain,{signal}),warnings=[...report.warnings],cases=wrongCase(content);
  if([...natives].length)throw Error('C++ 로직이 있는 게임의 Linux 서버는 Linux에서 만들어야 해요. Linux에서 node tools/build-server.mjs를 실행하세요.');
  if(cases.length)throw Error(caseError(cases));warnings.push('Linux 실제 시스템에서 시험하지 않은 빌드예요. 출시 전에 그 컴퓨터에서 직접 실행해 보세요.');
  const node=await findNode('linux-x64',runtimeFolders(record));if(!node)warnings.push(runtimeHelp('linux-x64',record).replace('게임 PC','서버').replace('Node 22','Node 24'));
  const facts={...report,profile,target:'linux-server',renderer:'화면 없음',testedOnTarget:false,windowsOnly:[],warnings,bundledNode:node?[{system:'linux-x64',version:node.version}]:[]};if(dryRun)return {...facts,capability:{ready:true}};
  const name=(quote(profile.productName)+'-server').replaceAll(' ','-'),{buildServer}=await import(pathToFileURL(serverBuild)),id=new Date().toISOString().replace(/[:.]/g,'-')+'-server',out=await record.project.resolve('Builds/'+profile.id+'/'+id,true,false),built=path.join(out,'server');
  try{
    await buildServer(record,plain,{signal,onProgress,output:built});onProgress('압축');
    const entries=(await folderEntries(built,name+'/',n=>n==='runtime/node.exe'||n==='runtime/HBNodeGuard.node'||n==='start-server.cmd')).map(e=>e.name===name+'/start-server.sh'?{...e,mode:0o755}:e);if(node)entries.push({name:name+'/runtime/node',mode:0o755,data:node.program},{name:name+'/runtime/LICENSE',data:node.license});
    const archive=path.join(out,name+'-linux-x64.tar.gz');await writeTarGz(archive,entries,{signal});
    const result={...facts,id,output:out,artifact:archive,artifactType:'unix-game',start:name+'/start-server.sh',totalFiles:entries.length,totalBytes:(await fs.stat(archive)).size};
    await fs.writeFile(path.join(out,'build-report.json'),json(result));await fs.writeFile(path.join(out,'build-report.txt'),'\ufeff'+buildReportText(result));onProgress('완료');return result;
  }finally{await fs.rm(built,{recursive:true,force:true});}
}
