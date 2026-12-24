// Project plugins: Plugins/<Name>/plugin.json. Reading manifests never runs plugin code, so opening any project is safe.
//   {"name","version":"1.0.0","engineVersion":"0.1.0","enabled":true,"description","dependencies":{"Other":"1.0.0"},
//    "commands":[{"id","title","script":"Scripts/x.mjs"}]}   (title optional)
// Content/ appears in the project as Assets/Plugins/<Name>/ and Source/ (C++) as Source/Plugins/<Name>/ while enabled.
import fs from 'node:fs/promises';
import path from 'node:path';
import {validProjectPath} from '../prototype/project-path.js';

// EditorScripts is the approval name of the project's own editor scripts.
export const pluginName=name=>typeof name==='string'&&/^[A-Za-z][A-Za-z0-9]{1,39}$/.test(name)&&name!=='EditorScripts';
const semver=v=>typeof v==='string'&&/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(v)?v.split('.').map(Number):null;
// have satisfies need: same major version and not older.
export function compatibleVersion(have,need){const a=semver(have),b=semver(need);return !!a&&!!b&&a[0]===b[0]&&(a[1]-b[1]||a[2]-b[2])>=0;}
const text=(v,max)=>typeof v==='string'&&v.length<=max;
export function pluginManifestError(data,name){
  if(!data||typeof data!=='object'||Array.isArray(data))return 'plugin.json은 JSON 객체여야 해요.';
  if(!pluginName(data.name)||data.name!==name)return 'plugin.json의 name은 폴더 이름과 같아야 해요(영문으로 시작하는 영문·숫자 2~40자): '+name;
  if(!semver(data.version))return 'version은 "1.0.0" 형식이에요.';
  if(!semver(data.engineVersion))return 'engineVersion은 필요한 엔진 버전이에요. 예: "0.1.0"';
  if(typeof data.enabled!=='boolean')return 'enabled는 true 또는 false예요.';
  if(!text(data.description??'',2000)||!text(data.title??'',80))return 'description과 title은 글자여야 해요.';
  const needs=data.dependencies??{};if(!needs||typeof needs!=='object'||Array.isArray(needs)||Object.keys(needs).length>50||!Object.entries(needs).every(([k,v])=>pluginName(k)&&k!==name&&semver(v)))return 'dependencies는 {"플러그인 이름":"1.0.0"} 형식이에요.';
  const commands=data.commands??[];if(!Array.isArray(commands)||commands.length>50||new Set(commands.map(c=>c?.id)).size!==commands.length||!commands.every(c=>c&&/^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(c.id)&&text(c.title,80)&&c.title&&validProjectPath(c.script)&&c.script.endsWith('.mjs')))return 'commands는 [{"id","title","script":"Scripts/이름.mjs"}] 형식이에요.';
  return '';
}
// [{name,directory,manifest}|{name,directory,error}] in name order.
export async function readPluginManifests(root){
  const base=path.join(root,'Plugins'),rows=[];let entries;
  try{if((await fs.lstat(base)).isSymbolicLink())return [];entries=await fs.readdir(base,{withFileTypes:true});}catch(error){if(error.code==='ENOENT'||error.code==='ENOTDIR')return [];throw error;}
  for(const entry of entries){
    if(!entry.isDirectory()||entry.isSymbolicLink()||entry.name.startsWith('.'))continue;const directory=path.join(base,entry.name),row={name:entry.name,directory};rows.push(row);
    try{const file=path.join(directory,'plugin.json'),stat=await fs.lstat(file);if(!stat.isFile()||stat.size>65536)throw Error('plugin.json 파일을 확인하세요.');
      const manifest=JSON.parse((await fs.readFile(file,'utf8')).replace(/^\uFEFF/,'')),error=pluginManifestError(manifest,entry.name);if(error)row.error=error;else row.manifest=manifest;
    }catch(error){row.error=error.code==='ENOENT'?'plugin.json이 없어요.':error instanceof SyntaxError?'plugin.json을 읽지 못했어요: '+error.message:error.message;}
  }
  return rows.sort((a,b)=>a.name.localeCompare(b.name));
}
