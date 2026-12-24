// Draws a 3D scene made of plain objects with the hidden native player and returns its last picture and renderer report.
// For checks that prove a rendering feature by pixels. Everything lives in the caller's work folder.
import fs from 'node:fs/promises';
import {existsSync} from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {Euler,Quaternion,Vector3} from 'three';
import {createProject} from './project-manifest.mjs';
import {playerExecutable} from './mcp-play.mjs';
import {defaultSurface} from '../prototype/model.js';
import {createPlacedObject} from '../prototype/placement-catalog.js';
import {makeSceneComponent} from '../prototype/scene-components.js';
const root=path.resolve(import.meta.dirname,'..');
// place('cube',{id,position,scale,color}, {ComponentType:{property}})
export function place(key,{id,color,...values}={},components={}){
  const o={...createPlacedObject(key,{position:values.position||[0,0,0]}),...(id?{id,name:id}:{}),...values,...(color?{materialSurface:{...defaultSurface,color}}:{})};
  for(const [type,properties] of Object.entries(components)){const old=o.components.find(c=>c.type===type);if(old)Object.assign(old.properties,properties);else o.components.push(makeSceneComponent(type,properties));}return o;
}
let count=0;
export async function shot(work,{objects,camera,size=[640,360],frames=40,delta=1/60,quality='epic',environment={},runtime={},env={},files={},prepare}){
  const player=playerExecutable();if(!player)throw Error('HBNativePlayer.exe가 없어요. node tools/build-native-player.mjs로 먼저 빌드하세요.');
  const name='Shot'+(++count),home=path.join(work,name);await fs.mkdir(path.join(home,'Profile'),{recursive:true});
  const record=await createProject(name,home,'3d'),file=path.join(path.dirname(record.file),record.manifest.startupScene),scene=JSON.parse(await fs.readFile(file,'utf8'));
  for(const [name,data] of Object.entries(files)){const at=path.join(path.dirname(record.file),name);await fs.mkdir(path.dirname(at),{recursive:true});await fs.writeFile(at,Buffer.isBuffer(data)?data:JSON.stringify(data));}
  scene.objects=objects;scene.environment={...scene.environment,mode:'actors',...environment};scene.runtime={...scene.runtime,quality,...runtime};await fs.writeFile(file,JSON.stringify(scene));await prepare?.(record);
  const beside=path.dirname(player),packageRoot=existsSync(path.join(beside,'tools/native-game-runner.mjs'))?beside:root,report=path.join(home,'report.json');
  const args=['--hidden','--silent','--uncapped','--frames',String(frames),'--report',report,'--graphics-api','d3d12','--package',packageRoot,'--editor-project',record.file,'--editor-profile',path.join(home,'Profile'),'--editor-size',size.join('x'),...(camera?['--editor-simulate',[...camera.position,...camera.target].join(',')]:[])];
  const code=await new Promise((resolve,reject)=>{const child=spawn(player,args,{windowsHide:true,stdio:'ignore',env:{...process.env,HB_FIXED_DELTA:String(delta),HB_USER_DATA_DIR:path.join(home,'UserData'),...env}}),timer=setTimeout(()=>child.kill(),90000);child.once('error',reject);child.once('close',c=>{clearTimeout(timer);resolve(c);});});
  const pixels=await fs.readFile(report+'.rgba').catch(()=>null);
  if(code||!pixels){const logs=path.join(home,'Profile/Sessions'),text=await fs.readdir(logs).then(async names=>(await Promise.all(names.filter(n=>n.endsWith('.log')).map(n=>fs.readFile(path.join(logs,n),'utf8')))).join('\n')).catch(()=>'');throw Error('화면을 그리지 못했어요(코드 '+code+'). '+text.slice(-3000));}
  const stats=JSON.parse(await fs.readFile(report,'utf8')),[width,height]=stats.capture||stats.canvas||size;await fs.rm(home,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  // Mean RGB of a rectangle given in fractions of the picture.
  const mean=(x0,y0,x1,y1)=>{const sum=[0,0,0];let n=0;for(let y=Math.floor(y0*height);y<y1*height;y++)for(let x=Math.floor(x0*width);x<x1*width;x++){const i=(y*width+x)*4;for(let k=0;k<3;k++)sum[k]+=pixels[i+k];n++;}return sum.map(v=>v/n);};
  return {width,height,pixels,stats,renderer:stats.renderer,mean,bright:(...area)=>mean(...area).reduce((a,b)=>a+b)/3,async save(target){const {encodePng}=await import('./png-encode.mjs');await fs.writeFile(target,encodePng(width,height,pixels));}};
}
// Directional light rotation (degrees) for a direction that points to the sun.
export function sunRotation(toSun){return new Euler().setFromQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0,0,1),new Vector3(...toSun).normalize())).toArray().slice(0,3).map(v=>v*180/Math.PI);}
