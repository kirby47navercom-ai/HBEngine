// A folder ready for the store: the files of a finished Windows build and the SteamPipe script that uploads them. The
// developer runs the upload with their own Steamworks SDK and account; the engine never signs in or uploads anything.
import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {validProjectPath} from '../prototype/project-path.js';
import {readDistribution} from './distribution.mjs';
const quote=value=>'"'+String(value).replace(/["\r\n]/g,' ')+'"';
export async function latestBuild(record,build=''){
  const base=path.join(record.root,'Builds');let folder=build&&path.resolve(base,build);
  if(folder){if(!folder.startsWith(base+path.sep))throw Error('Builds 안의 빌드 폴더를 고르세요: '+build);}
  else{const found=[];for(const profile of await fs.readdir(base,{withFileTypes:true}).catch(()=>[]))if(profile.isDirectory())for(const row of await fs.readdir(path.join(base,profile.name),{withFileTypes:true}))if(row.isDirectory()){const at=path.join(base,profile.name,row.name),stat=await fs.stat(path.join(at,'game.hbpack.json')).catch(()=>null);if(stat)found.push([stat.mtimeMs,at]);}folder=found.sort((a,b)=>b[0]-a[0])[0]?.[1];}
  const text=folder&&await fs.readFile(path.join(folder,'game.hbpack.json'),'utf8').catch(()=>'');if(!text)throw Error('완성된 Windows 빌드가 없어요. 먼저 게임을 빌드해 주세요.');return {folder,manifest:JSON.parse(text)};
}
// Finished content packs whose store product has an app id go along, each in the depot of that product.
export async function createStoreOutput(record,{build='',depotId=0,description=''}={}){
  const settings=await readDistribution(record),appId=settings.platform.steamAppId;if(!appId)throw Error('Steam 앱 ID가 없어요. 배포 설정의 Steam 앱 ID를 채워 주세요.');if(!Number.isInteger(depotId)||depotId<0)throw Error('디포 ID는 Steamworks에 적힌 숫자예요.');
  const {folder,manifest}=await latestBuild(record,build),out=path.join(record.root,'Builds/Store/Steam-'+path.basename(folder)),content=path.join(out,'content'),depot=depotId||appId+1;
  if(manifest.id!==record.manifest.id)throw Error('이 프로젝트의 빌드가 아니에요.');
  await fs.rm(out,{recursive:true,force:true,maxRetries:5});await fs.mkdir(content,{recursive:true});
  // Only files the build lists: no reports, logs or developer paths.
  let bytes=0;for(const row of manifest.files){if(!validProjectPath(row.path))throw Error('빌드 파일 경로 오류: '+row.path);const to=path.join(content,row.path);await fs.mkdir(path.dirname(to),{recursive:true});await fs.copyFile(path.join(folder,row.path),to,constants.COPYFILE_FICLONE);bytes+=row.bytes;}
  // Steam updates the game itself; a second updater would fight with it.
  if(manifest.distributionSettings)manifest.distributionSettings.update={url:'',publicKey:manifest.distributionSettings.update.publicKey,checkOnStart:false,limitKBps:0};
  await fs.writeFile(path.join(content,'game.hbpack.json'),JSON.stringify(manifest,null,2)+'\n');
  const dlc=[],warnings=[];for(const p of settings.packs){const from=path.join(record.root,'Builds/Packs',p.id+'-'+p.version,'DLC',p.id);if(!await fs.stat(path.join(from,'pack.sig')).catch(()=>null)){warnings.push('콘텐츠 팩을 아직 만들지 않았어요: '+p.id+' '+p.version);continue;}if(!p.steamAppId){warnings.push('콘텐츠 팩에 Steam 앱 ID가 없어서 넣지 않았어요: '+p.id);continue;}await fs.cp(from,path.join(content,'DLC',p.id),{recursive:true});dlc.push(p);}
  const depots=[depot,...dlc.map(p=>p.steamAppId)];if(new Set(depots).size!==depots.length)throw Error('Steam 디포 번호가 겹쳐요: '+depots.join(', ')+'. 콘텐츠 팩의 Steam 앱 ID나 depotId를 바꿔 주세요.');
  const files=(at,skip=[])=>`\t\t{
\t\t\t"FileMapping"
\t\t\t{
\t\t\t\t"LocalPath" ${quote(at)}
\t\t\t\t"DepotPath" "."
\t\t\t\t"Recursive" "1"
\t\t\t}
${skip.map(s=>'\t\t\t"FileExclusion" '+quote(s)+'\n').join('')}\t\t}
`;
  const script=path.join(out,'app_build_'+appId+'.vdf');
  await fs.writeFile(script,`"AppBuild"
{
	"AppID" ${quote(appId)}
	"Desc" ${quote(description||manifest.name+' '+(manifest.gameVersion||''))}
	"ContentRoot" "content"
	"BuildOutput" "output"
	"Depots"
	{
		${quote(depot)}
${files('*',dlc.length?['DLC\\*']:[])}${dlc.map(p=>'\t\t'+quote(p.steamAppId)+'\n'+files('DLC\\'+p.id+'\\*').replace('"DepotPath" "."','"DepotPath" '+quote('DLC\\'+p.id+'\\'))).join('')}	}
}
`);
  const steamLibrary=await fs.stat(path.join(content,'steam_api64.dll')).then(()=>true,()=>false);
  return {folder:out,script,appId,depots,files:manifest.files.length+1,bytes,steamLibrary,executable:manifest.windowsApplication.executable,warnings:[...warnings,...steamLibrary?[]:['이 빌드에는 steam_api64.dll이 없어서 Steam 기능이 로컬로 동작해요.']],
    next:'Steamworks SDK의 steamcmd에서 본인 계정으로 run_app_build "'+script+'"를 실행하세요. 디포 번호가 다르면 depotId로 알려 주세요.'};
}
