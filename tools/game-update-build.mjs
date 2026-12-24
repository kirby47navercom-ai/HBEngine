// The developer's side of game updates: the signing key and the folder of files to upload. Nothing is uploaded here.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFile} from 'node:child_process';
import {createPrivateKey,createPublicKey,generateKeyPairSync,randomUUID,sign} from 'node:crypto';
import {promisify} from 'node:util';
import {ensureDistribution,readDistribution} from './distribution.mjs';
import {fileInfo,writePatchFile} from './content-patch.mjs';
import {openGameResources} from './game-resource-archive.mjs';
import {latestBuild} from './store-output.mjs';
import {updateFeedName} from './game-updates.mjs';
import {compareVersions} from '../prototype/distribution-settings.js';

const exec=promisify(execFile),inside=(folder,file)=>{const r=path.relative(folder,file);return !r.startsWith('..')&&!path.isAbsolute(r);};
const publicText=key=>createPublicKey(key).export({format:'der',type:'spki'}).subarray(-32).toString('base64');
// One place per PC: the editor, an installed editor, hb.mjs and the MCP server have their own profiles below the same folder.
// A profile elsewhere (tests) keeps its keys to itself.
// Not in AppData: a key made there by a sandboxed app belongs to that app and goes away with it.
const keyFolder=()=>{const base=path.join(process.env.LOCALAPPDATA||path.join(os.homedir(),'AppData/Local'),'HBEngine'),own=process.env.HB_USER_DATA_DIR;return path.join(own&&!inside(base,path.resolve(own))?own:path.join(os.homedir(),'HBEngine'),'Keys');};
export const updateKeyFile=record=>path.join(keyFolder(),record.manifest.id+'.pem');
// A private key never lies in the project, nor where Git would pick it up.
async function safeKeyPlace(record,file){
  if(inside(record.root,file))throw Error('비밀 키는 프로젝트 폴더 안에 둘 수 없어요: '+file);
  await fs.mkdir(path.dirname(file),{recursive:true});const git=args=>exec('git',['-C',path.dirname(file),...args],{windowsHide:true}).then(r=>r.stdout.trim(),()=>null);
  if(await git(['rev-parse','--show-toplevel'])&&await git(['check-ignore',file])===null)throw Error('비밀 키를 Git 저장소 안에 둘 수 없어요: '+file);
}
// Makes the key once and writes only its public half into the project.
export async function createUpdateKey(record){
  const file=updateKeyFile(record);await safeKeyPlace(record,file);let text=await fs.readFile(file,'utf8').catch(()=>''),created=false;
  if(!text){text=generateKeyPairSync('ed25519').privateKey.export({format:'pem',type:'pkcs8'});await fs.writeFile(file,text,{flag:'wx',mode:0o600});created=true;}
  const publicKey=publicText(createPrivateKey(text)),settingsPath=await ensureDistribution(record),settings=await readDistribution(record);
  if(settings.update.publicKey!==publicKey){if(settings.update.publicKey&&!created)throw Error('배포 설정의 공개 키가 이 PC의 비밀 키와 달라요. 원래 비밀 키 파일을 '+file+'에 두세요.');if(settings.update.publicKey)throw await fs.rm(file).then(()=>Error('이 게임은 이미 다른 키로 배포돼요. 원래 비밀 키 파일을 '+file+'에 두세요. 새 키를 쓰면 이미 설치한 게임이 업데이트를 받지 못해요.'));settings.update.publicKey=publicKey;const {file:target}=await record.project.read(settingsPath);await fs.writeFile(target,JSON.stringify(settings,null,2));}
  return {publicKey,created,keyFile:file,settings:settingsPath,note:'비밀 키 파일을 따로 백업해 두세요. 잃어버리면 이미 나간 게임을 업데이트할 수 없어요.'};
}
export async function updateKey(record){
  const {update}=await readDistribution(record),file=updateKeyFile(record);let key;try{key=createPrivateKey(await fs.readFile(file,'utf8'));}catch{throw Error('업데이트 비밀 키가 이 PC에 없어요. 배포 설정에서 업데이트 키를 만들거나, 만든 PC의 키 파일을 '+file+'에 두세요.');}
  if(publicText(key)!==update.publicKey)throw Error('배포 설정의 공개 키가 이 PC의 비밀 키와 달라요.');return key;
}
const contentFiles=/^(?:game\.hbdata|game\.hbpack\.json|splash\.[a-z]+)$/;
// What an installed file and the new one share: archive entries are kept in one piece, so unchanged assets are copied.
async function sharedParts(name,before,after,size){
  if(name!=='game.hbdata'||!before)return [{size}];
  const old=await openGameResources(before),next=await openGameResources(after),parts=[],add=part=>{const last=parts.at(-1);if(last&&(last.from===undefined)===(part.from===undefined)&&(part.from===undefined||last.from+last.size===part.from))last.size+=part.size;else parts.push(part);};
  try{const known=new Map([...old.entries.values()].map(r=>[r.sha256+r.encoding+r.storedBytes,r]));let at=0;
    for(const row of next.entries.values()){if(row.offset>at)add({size:row.offset-at});const same=row.storedBytes&&known.get(row.sha256+row.encoding+row.storedBytes);add(same?{from:same.offset,size:row.storedBytes}:{size:row.storedBytes});at=row.offset+row.storedBytes;}
    if(size>at)add({size:size-at});return parts.filter(p=>p.size);
  }finally{await old.close();await next.close();}
}
async function buildsOf(record){
  const base=path.join(record.root,'Builds'),found=[];for(const profile of await fs.readdir(base,{withFileTypes:true}).catch(()=>[]))if(profile.isDirectory()&&!['Store','Updates','Packs'].includes(profile.name))for(const row of await fs.readdir(path.join(base,profile.name),{withFileTypes:true}))if(row.isDirectory()){
    const folder=path.join(base,profile.name,row.name),file=path.join(folder,'game.hbpack.json'),text=await fs.readFile(file,'utf8').catch(()=>'');if(!text)continue;const manifest=JSON.parse(text);if(manifest.id===record.manifest.id&&manifest.windowsRuntime==='native')found.push({folder,manifest,id:(await fileInfo(file)).hash,time:(await fs.stat(file)).mtimeMs});}
  return found.sort((a,b)=>b.time-a.time);
}
// Patches from the older builds to the newest one (or build), plus the signed list the game reads.
export async function createGameUpdate(record,{build='',from=[],notes='',contentOnly=false,signal,onProgress=()=>{}}={}){
  const settings=await readDistribution(record);notes||=settings.update.notes||'';if(typeof notes!=='string'||notes.length>20000)throw Error('업데이트 설명은 20000자까지예요.');const key=await updateKey(record),{folder}=await latestBuild(record,build),builds=await buildsOf(record),next=builds.find(b=>b.folder===folder);
  if(!next)throw Error('이 프로젝트의 Windows 빌드가 아니에요.');const version=next.manifest.gameVersion||'0.1.0';if(next.manifest.distributionSettings?.update.publicKey!==settings.update.publicKey)throw Error('이 빌드에는 지금 업데이트 키가 들어 있지 않아요. 게임을 다시 빌드해 주세요.');
  const wanted=from.map(name=>path.resolve(record.root,'Builds',name)),older=builds.filter(b=>wanted.length?wanted.includes(b.folder):b!==next&&b.id!==next.id&&b.manifest.distributionSettings?.update.publicKey&&compareVersions(b.manifest.gameVersion||'0.1.0',version)<0).slice(0,wanted.length||8);
  if(!older.length)throw Error('업데이트할 이전 빌드가 없어요. 빌드 설정에서 게임 버전을 '+version+'보다 올리고 다시 빌드해 주세요. 이전에 배포한 빌드 폴더는 Builds에 남겨 두세요.');
  if(older.some(b=>compareVersions(b.manifest.gameVersion||'0.1.0',version)>=0))throw Error('새 빌드의 게임 버전('+version+')이 이전 빌드보다 높아야 해요. 빌드 설정에서 게임 버전을 올려 주세요.');
  const out=path.join(record.root,'Builds/Updates',version),table=b=>new Map([...b.manifest.files.map(f=>[f.path,{hash:f.sha256,size:f.bytes}])]),programs=b=>b.manifest.programs||{},patches=[];await fs.rm(out,{recursive:true,force:true,maxRetries:5});await fs.mkdir(out,{recursive:true});
  try{
  const info=await fileInfo(path.join(next.folder,'game.hbpack.json')),after=table(next).set('game.hbpack.json',info);
  for(const old of older){
    signal?.throwIfAborted();onProgress((old.manifest.gameVersion||'0.1.0')+' → '+version);const before=table(old).set('game.hbpack.json',await fileInfo(path.join(old.folder,'game.hbpack.json'))),files=[],removed=[],code=[];
    // The same program with only another version number in its properties stays as it is; its look in Explorer can lag behind.
    const same=name=>programs(old)[name]&&programs(old)[name]===programs(next)[name],accept=name=>programs(old)[name]?builds.filter(b=>programs(b)[name]===programs(old)[name]).map(b=>table(b).get(name)?.hash).filter(Boolean):[];
    for(const [name,row] of after){const was=before.get(name)||null;if(was?.hash===row.hash||same(name))continue;files.push({path:name,after:row,before:was,accept:accept(name),parts:await sharedParts(name,was&&path.join(old.folder,name),path.join(next.folder,name),row.size)});if(!contentFiles.test(name))code.push(name);}
    for(const [name,row] of before)if(!after.has(name)){removed.push({path:name,before:row,accept:accept(name)});if(!contentFiles.test(name))code.push(name);}
    if(contentOnly&&code.length)throw Error('콘텐츠만 바뀐 업데이트가 아니에요. '+(old.manifest.gameVersion||'0.1.0')+' 이후 바뀐 프로그램 파일: '+code.slice(0,5).join(', ')+(code.length>5?' 외 '+(code.length-5)+'개':''));
    const temp=path.join(out,randomUUID()),made=await writePatchFile(temp,{game:record.manifest.id,from:{id:old.id,version:old.manifest.gameVersion||'0.1.0'},to:{id:next.id,version},files,removed},name=>path.join(next.folder,name),key),file=version+'-from-'+(old.manifest.gameVersion||'0.1.0')+'-'+old.id.slice(0,8)+'-'+made.sha256.slice(0,8)+'.hbpatch';
    await fs.rename(temp,path.join(out,file));patches.push({from:old.id,fromVersion:old.manifest.gameVersion||'0.1.0',file,bytes:made.bytes,sha256:made.sha256,contentOnly:!code.length,files:files.length,codeFiles:code});}
  const data=JSON.stringify({version:1,game:record.manifest.id,gameVersion:version,build:next.id,published:new Date().toISOString(),notes,patches:patches.map(({from,fromVersion,file,bytes,sha256,contentOnly})=>({from,fromVersion,file,bytes,sha256,contentOnly}))});
  await fs.writeFile(path.join(out,updateFeedName),JSON.stringify({data,signature:sign(null,Buffer.from(data),key).toString('base64')}));
  }catch(error){await fs.rm(out,{recursive:true,force:true,maxRetries:5});throw error;}
  return {folder:out,version,upload:[...patches.map(p=>p.file),updateFeedName],patches,url:settings.update.url,next:'폴더의 파일을 '+(settings.update.url||'업데이트 주소로 쓸 웹 폴더')+'에 올리세요. '+updateFeedName+'은 마지막에 올리세요.'};
}
// A private key that slipped into the project must not reach players.
const keyText=/-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/;
export async function refusePrivateKeys(content,isFile,chunks){
  for(const [name,value] of content){if(/\.(?:pem|key|p12|pfx|p8|ppk)$/i.test(name))throw Error('비밀 키로 보이는 파일은 게임에 넣을 수 없어요: '+name);
    if(Buffer.isBuffer(value)?value.includes('PRIVATE KEY-----')&&keyText.test(value.toString('latin1')):false)throw Error('파일 안에 비밀 키가 있어서 빌드를 멈췄어요: '+name);
    if(isFile(value)&&value.length<65536){let text='';for await(const chunk of chunks(value))text+=Buffer.from(chunk).toString('latin1');if(keyText.test(text))throw Error('파일 안에 비밀 키가 있어서 빌드를 멈췄어요: '+name);}}
}
