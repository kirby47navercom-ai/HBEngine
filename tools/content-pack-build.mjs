// Builds one content pack (DLC): what the project has with the pack's folder and the finished game does not have.
import fs from 'node:fs/promises';
import path from 'node:path';
import {sign} from 'node:crypto';
import {inspectBuild} from './build-game.mjs';
import {readDistribution} from './distribution.mjs';
import {updateKey} from './game-update-build.mjs';
import {writeGameResources} from './game-resource-archive.mjs';
import {assetKind} from './project-service.mjs';
import {packOfAsset} from '../prototype/distribution-settings.js';
export async function buildContentPack(record,profile,id,{signal,onProgress=()=>{}}={}){
  const settings=await readDistribution(record),pack=settings.packs.find(p=>p.id===id);if(!pack)throw Error('배포 설정에 없는 콘텐츠 팩이에요: "'+id+'". '+(settings.packs.length?'있는 팩: '+settings.packs.map(p=>p.id).join(', '):'배포 설정에 콘텐츠 팩을 추가해 주세요.'));
  const key=await updateKey(record);onProgress('기본 게임 확인');const base=await inspectBuild(record,profile,{signal});onProgress('콘텐츠 팩 확인');const full=await inspectBuild(record,profile,{signal,pack:id}),rows=new Map(),fields=full.report.distanceFields?.manifest?path.posix.dirname(full.report.distanceFields.manifest)+'/':'\0'; // ponytail: distance fields of pack meshes stay out (the game has one table); add a table per pack when packs need them
  for(const [name,bytes] of full.content)if(!base.content.has(name)&&!name.startsWith(fields))rows.set(name,bytes);if(![...rows.keys()].some(name=>packOfAsset(settings,name)))throw Error('콘텐츠 팩 폴더에 넣을 에셋이 없어요: '+pack.folder);
  const missing=[...full.natives.entries()].filter(([signature])=>!base.natives.has(signature));if(missing.length)throw Error('콘텐츠 팩에는 새 C++ 클래스를 넣을 수 없어요. 기본 게임에서도 쓰는 클래스만 써 주세요: '+missing.map(([,n])=>n.headerPath).join(', '));
  const natives=new Set();for(const [name,bytes] of rows)if(assetKind(name)==='blueprint'){const n=JSON.parse(bytes).native;for(const [signature,item] of full.natives)if(n&&item.headerPath===n.headerPath&&item.sourcePath===n.sourcePath)natives.add(signature);}
  const out=path.join(record.root,'Builds/Packs',id+'-'+pack.version),folder=path.join(out,'DLC',id);await fs.rm(out,{recursive:true,force:true,maxRetries:5});await fs.mkdir(folder,{recursive:true});
  try{
    onProgress('콘텐츠 팩 만들기');const archive=await writeGameResources(folder,rows,{signal});await fs.rename(path.join(folder,'game.hbdata'),path.join(folder,'pack.hbdata'));
    const info=Buffer.from(JSON.stringify({type:'hbpack',version:1,game:record.manifest.id,id,title:pack.title,packVersion:pack.version,minGame:pack.minGame,maxGame:pack.maxGame,mountOnStart:pack.mountOnStart,folder:pack.folder,sha256:archive.sha256,bytes:archive.bytes,natives:[...natives],entries:[...rows.keys()].map(p=>({path:p,name:path.basename(p),kind:assetKind(p)}))}));
    await fs.writeFile(path.join(folder,'pack.json'),info);await fs.writeFile(path.join(folder,'pack.sig'),sign(null,info,key).toString('base64'));
  }catch(error){await fs.rm(out,{recursive:true,force:true,maxRetries:5});throw error;}
  return {id,version:pack.version,folder:out,assets:rows.size,bytes:(await fs.stat(path.join(folder,'pack.hbdata'))).size,scenes:[...rows.keys()].filter(n=>assetKind(n)==='scene'),minGame:pack.minGame,maxGame:pack.maxGame,warnings:full.report.warnings.filter(w=>!base.report.warnings.includes(w)),next:'폴더 안의 DLC 폴더를 게임 폴더에 복사하면 설치돼요.'};
}
