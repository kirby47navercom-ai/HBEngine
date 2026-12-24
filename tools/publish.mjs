// Everything between a finished build and the players, in one place for the editor, hb.mjs and the MCP server. Every action
// only writes files on this PC; uploading and signing in stay with the developer.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createPrivateKey} from 'node:crypto';
import {ensureDistribution,readDistribution} from './distribution.mjs';
import {createGameUpdate,createUpdateKey,updateKeyFile} from './game-update-build.mjs';
import {buildContentPack} from './content-pack-build.mjs';
import {createStoreOutput,latestBuild} from './store-output.mjs';
import {readBuildProfiles} from './build-game.mjs';
import {profileTarget} from '../prototype/build-profile.js';
import {steamLibraryPath} from '../prototype/distribution-settings.js';
export const publishActions={status:'settings and what is still missing',key:'make the update key once',update:'files for the update address',pack:'one content pack (DLC)',store:'folder and upload script for Steam'};
const there=file=>fs.stat(file).then(()=>true,()=>false);
export async function publishStatus(record){
  const file=await ensureDistribution(record),settings=await readDistribution(record),missing=[],steam=settings.platform.provider==='steam',library=await there(path.join(record.root,...steamLibraryPath.split('/')));
  if(steam&&!settings.platform.steamAppId)missing.push('Steam 앱 ID를 적어 주세요.');if(steam&&!library)missing.push(steamLibraryPath+'에 Steamworks SDK의 steam_api64.dll을 넣어 주세요.');
  const key=await fs.readFile(updateKeyFile(record),'utf8').then(t=>!!createPrivateKey(t),()=>false);if(settings.update.url&&!key)missing.push('이 PC에 업데이트 비밀 키가 없어요.');
  const build=await latestBuild(record).then(b=>({folder:b.folder,version:b.manifest.gameVersion||'0.1.0'}),()=>null);
  const packs=[];for(const p of settings.packs)packs.push({id:p.id,title:p.title,version:p.version,folder:p.folder,built:await there(path.join(record.root,'Builds/Packs',p.id+'-'+p.version,'DLC',p.id,'pack.sig'))});
  // Lines of the publish window (native/desktop/ProjectToolsWindow.hpp).
  const update=settings.update,rows=[{id:'key',action:'key',title:'업데이트 키',state:key&&update.publicKey?'준비됨':'만들지 않음',version:'',ready:!key||!update.publicKey,folder:'Builds',message:key?'비밀 키: '+updateKeyFile(record):'업데이트와 콘텐츠 팩에 서명할 키예요. 한 번만 만들어요.'},
    {id:'update',action:'update',title:'업데이트 파일',state:key&&build?await there(path.join(record.root,'Builds/Updates',build.version))?'준비됨':'만들지 않음':'설정 필요',version:build?.version||'',ready:key&&!!build,folder:'Builds/Updates',message:update.url||'업데이트 주소를 적어 주세요.'},
    ...packs.map(p=>({id:'pack:'+p.id,action:'pack',pack:p.id,title:p.title||p.id,state:!key?'설정 필요':p.built?'준비됨':'만들지 않음',version:p.version,ready:key,folder:'Builds/Packs',message:p.folder})),
    {id:'store',action:'store',title:'Steam 폴더',state:steam&&settings.platform.steamAppId&&build?await there(path.join(record.root,'Builds/Store/Steam-'+path.basename(build.folder)))?'준비됨':'만들지 않음':'설정 필요',version:build?.version||'',ready:!!settings.platform.steamAppId&&!!build,folder:'Builds/Store',message:missing.join('\n')}];
  return {rows,settings:file,platform:settings.platform,steamLibrary:library,achievements:settings.achievements.length,stats:settings.stats.length,leaderboards:settings.leaderboards.length,update:{...settings.update,key},packs,latestBuild:build,missing};
}
export async function publish(record,{action='status',pack='',notes='',contentOnly=false,build='',from=[],depotId=0,description=''}={},options={}){
  if(!Object.hasOwn(publishActions,action))throw Error('action은 '+Object.keys(publishActions).join(', ')+' 중에서 고르세요.');
  if(action==='status')return publishStatus(record);if(action==='key')return createUpdateKey(record);if(action==='store')return createStoreOutput(record,{build,depotId,description});
  if(action==='update')return createGameUpdate(record,{build,from,notes,contentOnly,...options});
  const {profiles}=await readBuildProfiles(record),profile=profiles.find(p=>profileTarget(p)==='windows-x64');if(!profile)throw Error('Windows 빌드 프로필이 필요해요.');return buildContentPack(record,profile,pack,options);
}
