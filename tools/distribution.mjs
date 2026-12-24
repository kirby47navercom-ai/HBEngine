// The project's distribution settings (prototype/distribution-settings.js): read, create, and the part a package carries.
import fs from 'node:fs/promises';
import {defaultDistribution,distributionError} from '../prototype/distribution-settings.js';
import {projectText} from './project-bytes.mjs';
export async function readDistribution({project,manifest}){
  if(manifest.distributionSettings)return manifest.distributionSettings; // a packaged game
  if(!manifest.distribution)return defaultDistribution('none');
  let data;try{data=JSON.parse((await projectText(project,manifest.distribution)).replace(/^\uFEFF/,''));}catch(error){throw Error('배포 설정을 읽을 수 없어요: '+manifest.distribution+' · '+error.message);}
  const problem=distributionError(data);if(problem)throw Error('배포 설정: '+problem);return data;
}
// Makes the settings asset once and names it in the project file, like the project game settings.
export async function ensureDistribution(record){
  if(record.manifest.distribution)return record.manifest.distribution;
  const file='Assets/Settings/DS_Project.hbdistribution.json';
  if(!await record.project.read(file).then(()=>true,()=>false)){await record.project.mkdir('Assets/Settings');await record.project.write(file,JSON.stringify(defaultDistribution('DS_Project'),null,2));}
  const manifest={...JSON.parse((await fs.readFile(record.file,'utf8')).replace(/^\uFEFF/,'')),distribution:file};
  await fs.writeFile(record.file,JSON.stringify(manifest,null,2)+'\n');record.manifest.distribution=file;return file;
}
