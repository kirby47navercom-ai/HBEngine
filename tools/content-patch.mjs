import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {promisify} from 'node:util';
import path from 'node:path';
import {createHash,randomUUID,sign,verify,createPublicKey} from 'node:crypto';
import {brotliCompressSync,brotliDecompressSync,zstdCompress,zstdDecompress} from 'node:zlib';
const hash=b=>createHash('sha256').update(b).digest('hex');
const sorted=object=>Object.fromEntries(Object.entries(object).sort(([a],[b])=>a<b?-1:a>b?1:0));
const digestOK=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const validPath=p=>typeof p==='string'&&p.length>0&&p.length<1000&&!p.includes('\\')&&!p.split('/').some(s=>!s||s==='.'||s==='..'||/[<>:"|?*\x00-\x1f]/.test(s));
const patchPath=p=>validPath(p)&&!p.split('/').some(s=>s.startsWith('.hbpatch-'));
async function fileUnder(root,name,missing=false){if(!validPath(name))throw Error('패치 파일 경로 오류');const file=path.resolve(root,...name.split('/'));if(!file.startsWith(root+path.sep))throw Error('패치 범위 밖 경로');let at=file;while(true){try{const real=await fs.realpath(at);if(real!==root&&!real.startsWith(root+path.sep))throw Error('패치 범위 밖 링크');break;}catch(e){if(!missing||!['ENOENT','ENOTDIR'].includes(e.code))throw e;at=path.dirname(at);}}return file;}
export async function contentManifest(root){root=await fs.realpath(root);const files={};async function visit(dir,base=''){for(const e of await fs.readdir(dir,{withFileTypes:true})){if(e.name.startsWith('.hbpatch-'))continue;const name=base?base+'/'+e.name:e.name;if(e.isSymbolicLink())throw Error('패치에 링크 파일을 넣을 수 없어요.');if(e.isDirectory())await visit(path.join(dir,e.name),name);else if(e.isFile()){if(!validPath(name))throw Error('패치 파일 경로 오류');const bytes=await fs.readFile(path.join(dir,e.name));files[name]={hash:hash(bytes),size:bytes.length};}}}await visit(root);const sorted=Object.fromEntries(Object.entries(files).sort(([a],[b])=>a<b?-1:a>b?1:0));return {version:1,id:hash(JSON.stringify(sorted)),files:sorted};}
const signingData=p=>Buffer.from(JSON.stringify([p.version,p.compression,p.base,p.next,sorted(p.manifest),p.changes.map(r=>[r.path,r.hash,r.size]).sort(([a],[b])=>a<b?-1:a>b?1:0),[...p.removed].sort()]));
export function signContentPatch(patch,privateKey){return {...patch,signature:{algorithm:'Ed25519',value:sign(null,signingData(patch),privateKey).toString('base64')}};}
export function verifyContentPatch(patch,publicKey){try{return patch.signature?.algorithm==='Ed25519'&&verify(null,signingData(patch),publicKey,Buffer.from(patch.signature.value,'base64'));}catch{return false;}}
export async function createContentPatch(before,after,{privateKey}={}){const base=await contentManifest(before),next=await contentManifest(after),changes=[];for(const [name,info] of Object.entries(next.files))if(base.files[name]?.hash!==info.hash){const bytes=await fs.readFile(await fileUnder(await fs.realpath(after),name));changes.push({path:name,...info,data:brotliCompressSync(bytes).toString('base64')});}const removed=Object.keys(base.files).filter(name=>!Object.hasOwn(next.files,name)),patch={version:1,compression:'brotli',base:base.id,next:next.id,manifest:next.files,changes,removed};return privateKey?signContentPatch(patch,privateKey):patch;}
async function durableJSON(file,value){const pending=file+'.tmp',handle=await fs.open(pending,'wx');try{await handle.writeFile(JSON.stringify(value));await handle.sync();}finally{await handle.close();}await fs.rename(pending,file);}
async function info(file){try{if(!(await fs.lstat(file)).isFile())return null;const digest=createHash('sha256');let size=0;for await(const chunk of createReadStream(file)){digest.update(chunk);size+=chunk.length;}return {hash:digest.digest('hex'),size};}catch(e){if(['ENOENT','ENOTDIR'].includes(e.code))return null;throw e;}}
const depth=p=>p.split('/').length;
function validFileTree(files){const names=new Set(Object.keys(files).map(p=>p.toLowerCase()));for(const name of names){const parts=name.split('/');parts.pop();while(parts.length){if(names.has(parts.join('/')))return false;parts.pop();}}return true;}
async function emptyParents(root,file){let at=path.dirname(file);while(at!==root&&at.startsWith(root+path.sep)){try{await fs.rmdir(at);}catch(e){if(!['ENOENT','ENOTEMPTY','ENOTDIR','EEXIST'].includes(e.code))throw e;if(e.code!=='ENOENT')break;}at=path.dirname(at);}}
async function removeEmptyTree(dir){let entries;try{entries=await fs.readdir(dir,{withFileTypes:true});}catch(e){if(['ENOENT','ENOTDIR'].includes(e.code))return;throw e;}for(const entry of entries){if(!entry.isDirectory()||entry.isSymbolicLink())throw Error('패치 폴더에 보존해야 할 파일이 있어요: '+entry.name);await removeEmptyTree(path.join(dir,entry.name));}await fs.rmdir(dir);}
async function originalDirectories(root,names){const found=new Set();async function visit(file){let stat;try{stat=await fs.lstat(file);}catch(e){if(['ENOENT','ENOTDIR'].includes(e.code))return;throw e;}if(stat.isSymbolicLink())throw Error('패치 폴더 링크는 바꿀 수 없어요.');if(!stat.isDirectory())return;found.add(path.relative(root,file).replaceAll('\\','/'));for(const e of await fs.readdir(file,{withFileTypes:true}))if(e.isDirectory()||e.isSymbolicLink())await visit(path.join(file,e.name));}for(const name of names)await visit(await fileUnder(root,name,true));return [...found].sort((a,b)=>depth(a)-depth(b)||a.localeCompare(b));}
async function removeStage(root,stage){if(path.dirname(stage)!==root||!/^\.hbpatch-[a-f0-9-]{36}$/.test(path.basename(stage))||(await fs.lstat(stage)).isSymbolicLink())throw Error('패치 임시 폴더 범위 오류');// The records go last, done.json at the very end: an old program that still runs stops this here, and the next time goes on.
 for(const e of await fs.readdir(stage,{withFileTypes:true}))if(!['held.json','journal.json','done.json'].includes(e.name))await fs.rm(path.join(stage,e.name),{recursive:true,force:true,maxRetries:3});for(const name of ['held.json','journal.json'])await fs.rm(path.join(stage,name),{force:true,maxRetries:3});await fs.rm(stage,{recursive:true,force:true,maxRetries:3});}
async function recoverTreeStage(root,stage,journal){
 if(!Array.isArray(journal.directories)||journal.directories.some(p=>!patchPath(p))||new Set(journal.directories).size!==journal.directories.length)throw Error('패치 폴더 복구 기록 오류');
 const rows=[];
 for(const row of journal.files){const target=await fileUnder(root,row.path,true),backup=path.join(stage,hash(row.path)+'.old'),old=await info(backup),actual=await info(target);if(old&&old.hash!==row.before?.hash)throw Error('패치 복구 백업 손상: '+row.path);if(actual&&actual.hash!==row.before?.hash&&actual.hash!==row.after?.hash)throw Error('패치 복구와 현재 파일이 충돌해요: '+row.path);if(row.before&&!old&&actual?.hash!==row.before.hash)throw Error('패치 복구에 원본이 없어요: '+row.path);rows.push({...row,target,backup,old,actual});}
 // Remove only verified patch outputs before restoring ancestors as files.
 for(const row of rows.filter(r=>r.actual&&r.after&&r.actual.hash===r.after.hash&&r.actual.hash!==r.before?.hash).sort((a,b)=>depth(b.path)-depth(a.path))){await fs.unlink(row.target);await emptyParents(root,row.target);}
 for(const row of rows.filter(r=>r.old).sort((a,b)=>depth(a.path)-depth(b.path))){const stat=await fs.lstat(row.target).catch(e=>{if(['ENOENT','ENOTDIR'].includes(e.code))return null;throw e;});if(stat?.isDirectory())await removeEmptyTree(row.target);else if(stat)await fs.unlink(row.target);await fs.mkdir(path.dirname(row.target),{recursive:true});await fs.rename(row.backup,row.target);}
 for(const name of journal.directories)await fs.mkdir(await fileUnder(root,name,true),{recursive:true});
 const restored=await contentManifest(root);if(restored.id!==journal.base)throw Error('패치 복구 후 기준 검증 실패');await removeStage(root,stage);return {state:'rolledBack',id:restored.id};
}
async function recoverStage(root,stage){
 const journal=JSON.parse(await fs.readFile(path.join(stage,'journal.json'),'utf8'));if(![1,2,3].includes(journal.version)||!digestOK(journal.base)||!digestOK(journal.next)||!Array.isArray(journal.files)||journal.files.some(r=>!patchPath(r?.path)||r.before!==null&&(!digestOK(r.before?.hash)||!Number.isSafeInteger(r.before.size))||r.after!==null&&!digestOK(r.after?.hash))||new Set(journal.files.map(r=>r.path.toLowerCase())).size!==journal.files.length)throw Error('패치 복구 기록 오류');
 if(journal.version===3)return recoverFileStage(root,stage,journal);
 const current=await contentManifest(root);if(current.id===journal.next){await removeStage(root,stage);return {state:'committed',id:current.id};}
 if(journal.version===2)return recoverTreeStage(root,stage,journal);
 // Preflight the whole rollback before touching anything; unrelated user edits are retained.
 const rows=[];for(const row of journal.files){const target=await fileUnder(root,row.path,true),backup=path.join(stage,hash(row.path)+'.old'),old=await info(backup),actual=await info(target);if(old&&old.hash!==row.before?.hash)throw Error('패치 복구 백업 손상: '+row.path);if(actual&&actual.hash!==row.before?.hash&&actual.hash!==row.after?.hash)throw Error('패치 복구와 현재 파일이 충돌해요: '+row.path);if(row.before&&!old&&actual?.hash!==row.before.hash)throw Error('패치 복구에 원본이 없어요: '+row.path);rows.push({...row,target,backup,old,actual});}
 for(const row of rows.reverse()){if(row.old){if(row.actual)await fs.unlink(row.target);await fs.mkdir(path.dirname(row.target),{recursive:true});await fs.rename(row.backup,row.target);}else if(!row.before&&row.actual)await fs.unlink(row.target);}
 const restored=await contentManifest(root);if(restored.id!==journal.base)throw Error('패치 복구 후 기준 검증 실패');await removeStage(root,stage);return {state:'rolledBack',id:restored.id};
}
export async function recoverContentPatches(root){root=await fs.realpath(root);const results=[];for(const item of await fs.readdir(root,{withFileTypes:true})){if(!/^\.hbpatch-[a-f0-9-]{36}$/.test(item.name))continue;if(item.isSymbolicLink()||!item.isDirectory())throw Error('패치 복구 폴더 오류');const stage=path.join(root,item.name);try{await fs.access(path.join(stage,'journal.json'));}catch(error){if(error.code!=='ENOENT')throw error;const entries=await fs.readdir(stage,{withFileTypes:true});if(entries.some(e=>!e.isFile()||!/^([a-f0-9]{64}\.new|journal\.json\.tmp|done\.json(?:\.tmp)?)$/.test(e.name)))throw Error('복구 기록 없는 패치 임시 폴더를 보존했어요: '+stage);await removeStage(root,stage);results.push({state:'discardedPreparation'});continue;}results.push(await recoverStage(root,stage));}return results;}
export async function applyContentPatch(root,patch,{publicKey,requireSignature=!!publicKey}={}){
 root=await fs.realpath(root);if(patch?.version!==1||patch.compression!=='brotli'||!digestOK(patch.base)||!digestOK(patch.next)||!Array.isArray(patch.changes)||!Array.isArray(patch.removed)||!patch.manifest||typeof patch.manifest!=='object'||Array.isArray(patch.manifest))throw Error('콘텐츠 패치 형식 오류');
 if(requireSignature&&(!publicKey||!verifyContentPatch(patch,publicKey)))throw Error('신뢰하는 키로 패치 서명을 검증하지 못했어요.');
 const names=[...patch.changes.map(r=>r?.path),...patch.removed];if(names.some(p=>!patchPath(p))||new Set(names.map(p=>p.toLowerCase())).size!==names.length||new Set(Object.keys(patch.manifest).map(p=>p.toLowerCase())).size!==Object.keys(patch.manifest).length||Object.entries(patch.manifest).some(([p,v])=>!patchPath(p)||!digestOK(v?.hash)||!Number.isSafeInteger(v.size)||v.size<0)||!validFileTree(patch.manifest)||hash(JSON.stringify(sorted(patch.manifest)))!==patch.next)throw Error('중복 경로·패치 명세 오류');
 await recoverContentPatches(root);const current=await contentManifest(root);if(current.id!==patch.base)throw Error('기준 빌드가 달라요. 패치를 적용하지 않았어요.');
 const stage=path.join(root,'.hbpatch-'+randomUUID()),changes=new Map(patch.changes.map(r=>[r.path,r]));await fs.mkdir(stage);let journalWritten=false;
 try{
  for(const row of patch.changes){if(row.size<0||row.size>1024**3||!Number.isSafeInteger(row.size)||patch.manifest[row.path]?.hash!==row.hash||patch.manifest[row.path]?.size!==row.size||typeof row.data!=='string')throw Error('패치 파일 명세 오류');const bytes=brotliDecompressSync(Buffer.from(row.data,'base64'),{maxOutputLength:row.size+1});if(bytes.length!==row.size||hash(bytes)!==row.hash)throw Error('패치 콘텐츠 손상: '+row.path);await fs.writeFile(path.join(stage,hash(row.path)+'.new'),bytes,{flag:'wx'});}
  const directories=await originalDirectories(root,names);for(const name of names){let at=path.dirname(await fileUnder(root,name,true));while(at!==root){const stat=await fs.stat(at).catch(e=>{if(['ENOENT','ENOTDIR'].includes(e.code))return null;throw e;});if(stat?.isDirectory()){const dir=path.relative(root,at).replaceAll('\\','/');if(!directories.includes(dir))directories.push(dir);}at=path.dirname(at);}}directories.sort((a,b)=>depth(a)-depth(b));
  await durableJSON(path.join(stage,'journal.json'),{version:2,base:patch.base,next:patch.next,directories,files:names.map(name=>({path:name,before:current.files[name]||null,after:changes.get(name)?{hash:changes.get(name).hash,size:changes.get(name).size}:null}))});journalWritten=true;
  // The journal reaches disk before the first rename. Back up changed files only.
  for(const name of names)if(current.files[name])await fs.rename(await fileUnder(root,name,true),path.join(stage,hash(name)+'.old'));
  for(const name of [...changes.keys()].sort((a,b)=>depth(a)-depth(b))){const target=await fileUnder(root,name,true);await removeEmptyTree(target);await fs.mkdir(path.dirname(target),{recursive:true});await fs.rename(path.join(stage,hash(name)+'.new'),target);}
  const actual=await contentManifest(root);if(actual.id!==patch.next)throw Error('패치 적용 후 명세 검증 실패');await removeStage(root,stage);return {ok:true,id:actual.id,changed:patch.changes.length,removed:patch.removed.length};
 }catch(error){if(journalWritten){try{await recoverStage(root,stage);}catch(recovery){error.message+=' / 복구 보류: '+recovery.message;}}else await removeStage(root,stage);throw error;}
}

// ---- Patch files for finished games (.hbpatch, tools/game-updates.mjs) -------------------------------------------------
// "HBPATCH2", header length (u32), Ed25519 signature of the header (64 bytes), header JSON, blobs. Files are rebuilt from
// ranges of the installed file ("copy") and new data ("data"), so one changed texture does not carry the whole archive.
// Nothing outside the header is trusted: every size is bounded before it is read, every finished file is hashed.
const patchMagic=Buffer.from('HBPATCH2'),headerLimit=16*1024*1024,blockLimit=8*1024*1024,gameLimit=256*1024**3,compress=promisify(zstdCompress),decompress=promisify(zstdDecompress);
const rawKey=Buffer.from('302a300506032b6570032100','hex'),whole=n=>Number.isSafeInteger(n)&&n>=0,infoOK=v=>v&&digestOK(v.hash)&&whole(v.size);
export const publicKeyOf=text=>{const raw=Buffer.from(String(text||''),'base64');if(raw.length!==32)throw Error('게임에 업데이트 공개 키가 없어요. 배포 설정에서 업데이트 키를 만들고 다시 빌드해 주세요.');return createPublicKey({key:Buffer.concat([rawKey,raw]),format:'der',type:'spki'});};
export const fileInfo=info;
async function readExact(handle,length,position){const bytes=Buffer.allocUnsafe(length);let at=0;while(at<length){const {bytesRead}=await handle.read(bytes,at,length-at,position+at);if(!bytesRead)throw Error('패치 파일이 잘렸어요.');at+=bytesRead;}return bytes;}
async function writeAll(handle,bytes){let at=0;while(at<bytes.length)at+=(await handle.write(bytes,at,bytes.length-at)).bytesWritten;}
// files: [{path,after:{hash,size},before:{hash,size}|null,accept:[hash],parts:[{from,size}|{size}]}] with the new bytes in source.
export async function writePatchFile(output,{game,from,to,files,removed},sourceOf,privateKey){
 const body=output+'.body',out=await fs.open(body,'wx');let handle;const rows=[];
 try{
  for(const row of files){const source=await fs.open(sourceOf(row.path),'r'),parts=[];let at=0;try{
   for(const part of row.parts){if(part.from!==undefined){parts.push(['copy',part.from,part.size]);at+=part.size;continue;}
    for(let left=part.size;left>0;){const size=Math.min(left,blockLimit),bytes=await readExact(source,size,at),packed=await compress(bytes),small=packed.length<bytes.length*.97;await writeAll(out,small?packed:bytes);parts.push([small?'zstd':'raw',size,small?packed.length:size]);at+=size;left-=size;}}
   if(at!==row.after.size)throw Error('패치 구성 오류: '+row.path);}finally{await source.close();}
   rows.push({path:row.path,after:row.after,before:row.before,...(row.accept?.length?{accept:row.accept}:{}),parts});}
  await out.close();
  const header=Buffer.from(JSON.stringify({version:2,game,from,to,files:rows,removed}));if(header.length>headerLimit)throw Error('바뀐 파일이 너무 많아서 패치를 만들 수 없어요.');
  const length=Buffer.alloc(4);length.writeUInt32LE(header.length);handle=await fs.open(output,'wx');await writeAll(handle,Buffer.concat([patchMagic,length,sign(null,header,privateKey),header]));
  for await(const chunk of createReadStream(body))await writeAll(handle,chunk);
 }finally{await out.close().catch(()=>{});await handle?.close();await fs.rm(body,{force:true});}
 return {bytes:(await fs.stat(output)).size,sha256:(await info(output)).hash,rows};
}
async function openPatchFile(file,publicKey){
 const handle=await fs.open(file,'r');try{
  const {size}=await handle.stat(),start=await readExact(handle,76,0),length=start.readUInt32LE(8);if(!start.subarray(0,8).equals(patchMagic)||length<2||length>headerLimit||76+length>size)throw Error('업데이트 파일 형식이 아니에요.');
  const bytes=await readExact(handle,length,76);if(!verify(null,bytes,publicKey,start.subarray(12,76)))throw Error('업데이트 서명이 이 게임의 키와 맞지 않아요. 적용하지 않았어요.');
  const h=JSON.parse(bytes),names=[...(h.files||[]).map(r=>r?.path),...(h.removed||[]).map(r=>r?.path)];
  if(h.version!==2||typeof h.game!=='string'||!digestOK(h.from?.id)||!digestOK(h.to?.id)||typeof h.to.version!=='string'||!names.length||names.length>100000||names.some(p=>!patchPath(p))||new Set(names.map(p=>p.toLowerCase())).size!==names.length||!validFileTree(Object.fromEntries(names.map(n=>[n,1]))))throw Error('업데이트 명세 오류');
  let blob=76+length,total=0;
  for(const row of h.removed)if(!infoOK(row.before)||row.accept!==undefined&&!(Array.isArray(row.accept)&&row.accept.every(digestOK)))throw Error('업데이트 명세 오류: '+row.path);
  for(const row of h.files){if(!infoOK(row.after)||row.before!==null&&!infoOK(row.before)||row.accept!==undefined&&!(Array.isArray(row.accept)&&row.accept.every(digestOK))||!Array.isArray(row.parts))throw Error('업데이트 명세 오류: '+row.path);let made=0;row.blobs=[];
   for(const p of row.parts){if(!Array.isArray(p)||p.length!==3||!whole(p[1])||!whole(p[2]))throw Error('업데이트 조각 오류: '+row.path);if(p[0]==='copy'){if(!row.before||p[1]+p[2]>row.before.size)throw Error('업데이트 조각 범위 오류: '+row.path);made+=p[2];row.blobs.push(0);}else{if(!['raw','zstd'].includes(p[0])||p[1]>blockLimit||p[2]>blockLimit||p[0]==='raw'&&p[1]!==p[2])throw Error('업데이트 조각 크기 오류: '+row.path);made+=p[1];row.blobs.push(blob);blob+=p[2];}}
   if(made!==row.after.size)throw Error('업데이트 파일 크기 오류: '+row.path);total+=made;}
  if(blob!==size||total>gameLimit)throw Error('업데이트 파일 크기가 명세와 달라요.');return {header:h,handle,total};
 }catch(error){await handle.close();throw error;}
}
// Applies a signed patch file to a finished game. The replaced files stay in the stage folder until confirmPatch(), so the
// next start can go back (rollbackPatch) when the new version does not work.
export async function applyPatchFile(root,file,{publicKey,game}){
 root=await fs.realpath(root);const {header:h,handle,total}=await openPatchFile(file,publicKey);let stage='',journal=false;
 try{
  if(h.game!==game)throw Error('다른 게임의 업데이트예요. 적용하지 않았어요.');const current=await info(path.join(root,'game.hbpack.json'));if(current?.hash!==h.from.id)throw Error('이 버전에서 쓸 수 있는 업데이트가 아니에요.');
  const {bavail,bsize}=await fs.statfs(root);if(total+64*1024*1024>bavail*bsize)throw Error('디스크 공간이 부족해요. '+Math.ceil(total/1048576+64)+'MB가 필요해요.');
  const rows=[];for(const row of [...h.files,...h.removed]){const before=await info(await fileUnder(root,row.path,true));if(row.before===null?before!==null:!before||before.hash!==row.before.hash&&!(row.accept||[]).includes(before.hash))throw Error('설치된 파일이 원래 배포한 것과 달라요: '+row.path+'. 게임을 다시 설치해 주세요.');rows.push({path:row.path,before,after:row.after||null});}
  stage=path.join(root,'.hbpatch-'+randomUUID());await fs.mkdir(stage);
  for(const row of h.files){const out=await fs.open(path.join(stage,hash(row.path)+'.new'),'wx'),old=row.parts.some(p=>p[0]==='copy')?await fs.open(await fileUnder(root,row.path),'r'):null,digest=createHash('sha256');
   try{for(const [i,p] of row.parts.entries()){
     if(p[0]==='copy'){for(let at=0;at<p[2];at+=blockLimit){const bytes=await readExact(old,Math.min(blockLimit,p[2]-at),p[1]+at);digest.update(bytes);await writeAll(out,bytes);}continue;}
     let bytes=await readExact(handle,p[2],row.blobs[i]);if(p[0]==='zstd')bytes=await decompress(bytes,{maxOutputLength:p[1]||1});if(bytes.length!==p[1])throw Error('업데이트 데이터가 손상됐어요: '+row.path);digest.update(bytes);await writeAll(out,bytes);}
    await out.sync();}finally{await out.close();await old?.close();}
   if(digest.digest('hex')!==row.after.hash)throw Error('업데이트 데이터가 손상됐어요: '+row.path);}
  // Programs change last, one right after its backup, so a power cut nearly never leaves the game without its starter.
  const late=p=>/\.exe$/i.test(p)?p.startsWith('runtime/')?1:2:0;rows.sort((a,b)=>late(a.path)-late(b.path));
  await durableJSON(path.join(stage,'journal.json'),{version:3,base:h.from.id,next:h.to.id,toVersion:h.to.version,files:rows});journal=true;
  for(const row of rows){const target=await fileUnder(root,row.path,true),name=path.join(stage,hash(row.path));if(row.before)await rename(target,name+'.old');if(row.after){await fs.mkdir(path.dirname(target),{recursive:true});await rename(name+'.new',target);}}
  await durableJSON(path.join(stage,'held.json'),{version:h.to.version});
  const old=name=>{const row=rows.find(r=>r.path===name);return row?.before?path.join(stage,hash(name)+'.old'):path.join(root,...name.split('/'));};
  return {id:h.to.id,version:h.to.version,files:h.files.length,removed:h.removed.length,stage,old};
 }catch(error){if(journal){try{await rollbackPatch(root);}catch(recovery){error.message+=' / 복구 보류: '+recovery.message;}}else if(stage)await removeStage(root,stage);throw error;}finally{await handle.close();}
}
// Virus scanners hold new files for a moment.
async function rename(from,to){for(let i=0;;i++)try{return await fs.rename(from,to);}catch(error){if(i>=20||!['EPERM','EACCES','EBUSY'].includes(error.code))throw error;await new Promise(r=>setTimeout(r,50));}}
const exists=file=>fs.access(file).then(()=>true,()=>false);
async function recoverFileStage(root,stage,journal,back=false){
 if(await exists(path.join(stage,'done.json'))){await removeStage(root,stage);return {state:'committed',id:journal.next};}
 if(!back&&await exists(path.join(stage,'held.json')))return {state:'held',id:journal.next,version:String(journal.toVersion||'')};
 const rows=[];for(const row of journal.files){const target=await fileUnder(root,row.path,true),backup=path.join(stage,hash(row.path)+'.old'),old=await info(backup),actual=await info(target);if(old&&old.hash!==row.before?.hash)throw Error('패치 복구 백업 손상: '+row.path);if(row.before&&!old&&actual?.hash!==row.before.hash)throw Error('패치 복구에 원본이 없어요: '+row.path);rows.push({...row,target,backup,old,actual});}
 // The backup wins over whatever is there: a broken new version may have changed its own files.
 // Moved aside, not deleted: a program that runs right now can only be renamed.
 for(const row of rows.reverse()){if(row.actual&&(row.old||!row.before))await rename(row.target,path.join(stage,randomUUID()+'.bad'));if(row.old){await fs.mkdir(path.dirname(row.target),{recursive:true});await rename(row.backup,row.target);}else if(!row.before)await emptyParents(root,row.target);}
 for(const row of rows)if((await info(row.target))?.hash!==row.before?.hash)throw Error('패치 복구 후 검증 실패: '+row.path);await fs.writeFile(path.join(stage,'done.json'),'{}');await removeStage(root,stage).catch(()=>{});return {state:'rolledBack',id:journal.base,failed:journal.next,version:String(journal.toVersion||'')};
}
async function heldStage(root){for(const e of await fs.readdir(root,{withFileTypes:true}))if(e.isDirectory()&&/^\.hbpatch-[a-f0-9-]{36}$/.test(e.name)){const stage=path.join(root,e.name);let journal;try{journal=JSON.parse(await fs.readFile(path.join(stage,'journal.json'),'utf8'));}catch{continue;}if(journal.version===3&&digestOK(journal.base)&&digestOK(journal.next)&&Array.isArray(journal.files)&&journal.files.every(r=>patchPath(r?.path)&&(r.before===null||infoOK(r.before))))return {stage,journal};}return null;}
export async function rollbackPatch(root){root=await fs.realpath(root);const held=await heldStage(root);return held?recoverFileStage(root,held.stage,held.journal,true):null;}
// The new version works: forget the old files. A program that still runs keeps its old file; the next start finishes.
export async function confirmPatch(root){root=await fs.realpath(root);const held=await heldStage(root);if(!held)return false;const done=path.join(held.stage,'done.json');if(!await exists(done))await durableJSON(done,{});await removeStage(root,held.stage).catch(()=>{});return true;}
