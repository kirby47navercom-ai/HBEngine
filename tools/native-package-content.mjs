import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import path from 'node:path';
import {openGameResources} from './game-resource-archive.mjs';
import {resolveBuildPath} from '../prototype/build-profile.js';

// Read-only assets share the same confinement in the game and UI worker.
export async function openNativeContent(directory){
 const root=await fs.realpath(directory),manifest=JSON.parse(await fs.readFile(path.join(root,'game.hbpack.json'),'utf8'));
 if(manifest.version!==1||manifest.windowsRuntime!=='native'||!Array.isArray(manifest.entries))throw Error('네이티브 게임 패키지 형식을 확인하세요.');
 const entries=new Map(manifest.entries.map(row=>[row.path,row]));
 const confined=async(relative,base=root)=>{const file=await fs.realpath(path.resolve(base,relative)),rel=path.relative(base,file);if(!rel||rel.startsWith('..')||path.isAbsolute(rel))throw Error('패키지 밖의 파일은 읽을 수 없어요.');return file;};
 const archive=manifest.contentArchive?await openGameResources(await confined(manifest.contentArchive.path)):null;
 const contentRoot=archive?null:await confined('Content');
 // Content packs (tools/content-packs.mjs): more archives with new names only; nothing of the game can be replaced.
 const mounted=new Map(),packOf=new Map(),baseNames=new Set([...entries.keys()].map(name=>name.toLowerCase()));
 const mount=async(id,file,rows)=>{if(mounted.has(id))return;const extra=await openGameResources(file),names=[];try{
  for(const row of rows){const own=extra.entries.get(row.path),key=row.path.toLowerCase();if(!own)throw Error('팩 데이터에 없는 에셋이 목록에 있어요: '+row.path);if(baseNames.has(key)||[...packOf.keys()].length&&packOf.has(row.path)){const have=(packOf.get(row.path)||archive)?.entries.get(row.path);if(have?.sha256===own.sha256)continue;throw Error('팩은 이미 있는 에셋을 바꿀 수 없어요: '+row.path);}names.push(row);}
  if(rows.length!==extra.entries.size)throw Error('팩 데이터에 목록에 없는 에셋이 있어요.');
 }catch(error){await extra.close();throw error;}for(const row of names){entries.set(row.path,{path:row.path,name:row.name,kind:row.kind});packOf.set(row.path,extra);}mounted.set(id,{file,rows,names,archive:extra});};
 const unmount=async id=>{const pack=mounted.get(id);if(!pack)return;mounted.delete(id);for(const row of pack.names){entries.delete(row.path);packOf.delete(row.path);}
  for(const other of mounted.values())for(const row of other.rows)if(!entries.has(row.path)){entries.set(row.path,{path:row.path,name:row.name,kind:row.kind});packOf.set(row.path,other.archive);other.names.push(row);}// both had it
  await pack.archive.close();};
 const mounts=()=>[...mounted].map(([id,{file,rows}])=>({id,file,rows})),syncMounts=async list=>{for(const id of [...mounted.keys()])if(!list.some(m=>m.id===id))await unmount(id);for(const m of list)await mount(m.id,m.file,m.rows);};
 const checkedName=name=>{name=resolveBuildPath(name,manifest.redirects);if(!entries.has(name)||archive&&!packOf.has(name)&&!archive.entries.has(name))throw Object.assign(Error('패키지 에셋이 없어요: '+name),{code:'ENOENT'});return name;};
 const readBytes=async(name,options)=>{name=checkedName(name);const from=packOf.get(name)||archive;return from?from.read(name,options):fs.readFile(await confined(name,contentRoot),options);};
 const resolve=async name=>{name=checkedName(name);if(archive||packOf.has(name))throw Error('묶음 에셋은 readBytes로 읽으세요.');return confined(name,contentRoot);};
 const stream=async(name,start,end)=>{
  name=checkedName(name);
  const from=packOf.get(name)||archive;return from?from.stream(name,start,end):createReadStream(await confined(name,contentRoot),{start,end,highWaterMark:65536});
 };
 // Where the untouched bytes of an entry are on disk, for native code that reads the file itself (video).
 const locate=async name=>{
  name=checkedName(name);const from=packOf.get(name)||archive;if(!from){const file=await confined(name,contentRoot);return {file,offset:0,length:(await fs.stat(file)).size};}
  const row=from.entries.get(name);if(row.encoding!=='raw')throw Error('압축된 에셋은 직접 읽을 수 없어요: '+name);return {file:packOf.has(name)?[...mounted.values()].find(m=>m.archive===from).file:await confined(manifest.contentArchive.path),offset:row.offset,length:row.bytes};
 };
 const project={resolve,redirect:name=>resolveBuildPath(name,manifest.redirects),read:async name=>{name=checkedName(name);const from=packOf.get(name)||archive;if(from)return {size:from.entries.get(name).bytes,readBytes:options=>from.read(name,options)};const file=await resolve(name),stat=await fs.stat(file);if(!stat.isFile())throw Error('게임 에셋은 일반 파일이어야 해요.');return {file,size:stat.size};},files:async()=>[...entries.values()]};
 return {root,project,manifest,url:name=>'hbasset:'+encodeURIComponent(name),resolve,readBytes,stream,locate,mount,unmount,mounts,syncMounts,modulePath:confined,close:async()=>{for(const id of [...mounted.keys()])await unmount(id);await archive?.close();}};
}
