// Pictures and statistics from the hidden native player, for checks that look at pixels. No window is shown and the user
// profile is not touched: every run gets its own folders inside `work`.
import fs from 'node:fs/promises';
import {existsSync} from 'node:fs';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {componentDefaults} from '../prototype/scene-components.js';
import {createAsset} from '../prototype/asset-documents.js';
import {createProject} from './project-manifest.mjs';
import {encodePng} from './png-encode.mjs';
import {playerExecutable} from './mcp-play.mjs';

let serial=0;
export async function playerPicture(project,work,{frames=60,width=640,height=360,env={},png}={}){
  const player=playerExecutable();if(!player)throw Error('HBNativePlayer.exe가 없어요. node tools/build-desktop.mjs로 먼저 빌드하세요.');
  // The profile is shared by the runs of one check: it keeps the compiled shaders.
  const dir=path.join(work,'run-'+(++serial)),profile=path.join(work,'Profile'),report=path.join(dir,'report.json'),job=path.join(dir,'job.json');await fs.mkdir(dir,{recursive:true});await fs.mkdir(profile,{recursive:true});await fs.writeFile(job,JSON.stringify({overlay:{},frames,hold:frames,inputs:[]}));
  let failure;await promisify(execFile)(player,['--hidden','--silent','--uncapped','--frames',String(frames),'--report',report,'--package',path.dirname(player),'--editor-project',project,'--editor-profile',profile,'--editor-size',width+'x'+height],
    {windowsHide:true,timeout:120000,maxBuffer:1<<26,env:{...process.env,HB_PLAYTEST:job,HB_FIXED_DELTA:String(1/60),HB_USER_DATA_DIR:path.join(dir,'UserData'),HB_TRUST_DIR:path.join(dir,'Trust'),...env}}).catch(error=>{failure=error;});
  if(!existsSync(report+'.rgba')){const logs=path.join(profile,'Sessions'),text=await fs.readdir(logs).then(async names=>(await Promise.all(names.filter(n=>n.endsWith('.log')).map(n=>fs.readFile(path.join(logs,n),'utf8')))).join('\n')).catch(()=>'');throw Error('플레이어가 화면을 남기지 못했어요: '+(failure?.message||'')+'\n'+text.slice(-3000));}
  const stats=JSON.parse(await fs.readFile(report,'utf8')),rgba=await fs.readFile(report+'.rgba'),size=stats.capture||stats.canvas||[width,height];
  if(png)await fs.writeFile(png,encodePng(size[0],size[1],rgba));
  return {width:size[0],height:size[1],rgba,stats,renderer:stats.renderer,logs:stats.logic?.logs||[],
    // average colour of a small square, positions as fractions of the picture
    at(x,y,r=2){const c=[0,0,0];let n=0;for(let j=-r;j<=r;j++)for(let i=-r;i<=r;i++){const px=Math.round(x*size[0])+i,py=Math.round(y*size[1])+j;if(px<0||py<0||px>=size[0]||py>=size[1])continue;for(let k=0;k<3;k++)c[k]+=rgba[(py*size[0]+px)*4+k];n++;}return c.map(v=>v/n);}};
}
// A small project whose scene is written by the check: objects:[{id,kind,position,rotation,scale,material:{color,roughness,metalness,...},components}].
export async function pictureProject(name,work,{objects,runtime={},environment,camera,graph}){
  const record=await createProject(name,work,'3d'),dir=path.dirname(record.file),sceneFile=path.join(dir,record.manifest.startupScene),scene=JSON.parse(await fs.readFile(sceneFile,'utf8')),template=scene.objects.find(o=>o.kind==='plane'),cam=scene.objects.find(o=>o.kind==='camera');
  await fs.mkdir(path.join(dir,'Assets/Materials'),{recursive:true});const list=[];
  for(const {material,components=[],...o} of objects){
    const object={...structuredClone(template),name:o.id,rotation:[0,0,0],scale:[1,1,1],...o,components:[structuredClone(template.components[0])]};
    if(!components.some(c=>c.type.endsWith('Light')||c.type==='PostProcessVolume'))object.components.push(structuredClone(template.components[1]));
    components.forEach((c,i)=>object.components.push({id:'c'+i,name:c.type,type:c.type,properties:{...componentDefaults(c.type),...c.properties}}));
    if(material){const file='Assets/Materials/M_'+o.id+'.hbmaterial.json',data=createAsset('material','M_'+o.id);Object.assign(data.surface,material);if(!graph)delete data.graph;await fs.writeFile(path.join(dir,file),JSON.stringify(data));object.materialAsset=file;}
    list.push(object);
  }
  Object.assign(cam,{position:camera.position,rotation:camera.rotation||[0,0,0]});Object.assign(cam.components.find(c=>c.type==='Camera').properties,{followTarget:'',...camera.properties});
  scene.objects=[...list,cam];if(environment)scene.environment={...scene.environment,...environment};
  const write=async next=>{scene.runtime={...scene.runtime,...next};await fs.writeFile(sceneFile,JSON.stringify(scene));};await write(runtime);
  return {file:record.file,dir,scene,setRuntime:write,manifest:record.manifest};
}
// glTF of an L-shaped magenta bar whose upper half bends to the side in 0.5 seconds (clip "Bend"), like one arm.
export function skinnedBar(){
  const positions=[],normals=[],joints=[],weights=[],indices=[];
  const box=(x0,x1,y0,y1,z0,z1,joint)=>{const base=positions.length/3;for(const z of [z0,z1])for(const [x,y] of [[x0,y0],[x1,y0],[x1,y1],[x0,y1]]){positions.push(x,y,z);normals.push(0,0,z>0?1:-1);joints.push(joint,0,0,0);weights.push(1,0,0,0);}
    for(const [a,b,c,d] of [[4,5,6,7],[1,0,3,2],[5,1,2,6],[0,4,7,3],[7,6,2,3],[0,1,5,4]])indices.push(base+a,base+b,base+c,base+a,base+c,base+d);};
  box(-.2,.2,0,1,-.2,.2,0);box(-.2,.2,1,2.4,-.2,.2,1);
  const parts=[[new Float32Array(positions),34962],[new Float32Array(normals),34962],[new Uint16Array(joints),34962],[new Float32Array(weights),34962],[new Uint16Array(indices),34963],
    [new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1, 1,0,0,0,0,1,0,0,0,0,1,0,0,-1,0,1])],[new Float32Array([0,.25,.5])],[new Float32Array([0,0,0,1, 0,0,-Math.SQRT1_2,Math.SQRT1_2, 0,0,-Math.SQRT1_2,Math.SQRT1_2])]];
  const views=[],chunks=[];let offset=0;for(const [data,target] of parts){const bytes=Buffer.from(data.buffer);views.push({buffer:0,byteOffset:offset,byteLength:bytes.length,...(target?{target}:{})});chunks.push(bytes);offset+=bytes.length;if(offset%4){const pad=4-offset%4;chunks.push(Buffer.alloc(pad));offset+=pad;}}
  const n=positions.length/3;
  return JSON.stringify({asset:{version:'2.0'},scene:0,scenes:[{nodes:[0,1]}],nodes:[{mesh:0,skin:0,name:'Body'},{name:'Lower',children:[2]},{name:'Upper',translation:[0,1,0]}],
    skins:[{joints:[1,2],inverseBindMatrices:5}],materials:[{pbrMetallicRoughness:{baseColorFactor:[1,0,1,1],metallicFactor:0,roughnessFactor:.8}}],
    meshes:[{primitives:[{attributes:{POSITION:0,NORMAL:1,JOINTS_0:2,WEIGHTS_0:3},indices:4,material:0}]}],
    animations:[{name:'Bend',samplers:[{input:6,output:7,interpolation:'LINEAR'}],channels:[{sampler:0,target:{node:2,path:'rotation'}}]}],
    accessors:[{bufferView:0,componentType:5126,count:n,type:'VEC3',min:[-.2,0,-.2],max:[.2,2.4,.2]},{bufferView:1,componentType:5126,count:n,type:'VEC3'},{bufferView:2,componentType:5123,count:n,type:'VEC4'},{bufferView:3,componentType:5126,count:n,type:'VEC4'},{bufferView:4,componentType:5123,count:indices.length,type:'SCALAR'},{bufferView:5,componentType:5126,count:2,type:'MAT4'},{bufferView:6,componentType:5126,count:3,type:'SCALAR',min:[0],max:[.5]},{bufferView:7,componentType:5126,count:3,type:'VEC4'}],
    bufferViews:views,buffers:[{byteLength:offset,uri:'data:application/octet-stream;base64,'+Buffer.concat(chunks).toString('base64')}]});
}
