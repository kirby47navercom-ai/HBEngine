// A packaged game (not the editor's Play) must carry and draw the newer graphics features: a VFX graph, water, wind, volumetric fog, ray tracing, the upscaler and a crowd.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createProject} from './project-manifest.mjs';
import {buildGame} from './build-game.mjs';
import {defaultBuildProfile} from '../prototype/build-profile.js';
import {normalizeEffect} from '../prototype/vfx-graph.js';
import {normalizePlacement} from '../prototype/placement-graph.js';
import {effectTemplates} from '../prototype/vfx-templates.js';
import {createCrowdBehavior} from '../prototype/crowd-behavior.js';
import {place,sunRotation} from './native-shot.mjs';
import {encodePng} from './png-encode.mjs';
const root=path.resolve(import.meta.dirname,'..'),base=path.join(root,'native/build');await fs.mkdir(base,{recursive:true});const work=await fs.mkdtemp(path.join(base,'packaged-graphics-'));
try{
  const record=await createProject('Graphics',work,'3d'),dir=path.dirname(record.file),fire='Assets/Effects/Fire.hbvfx.json';
  const {data,errors}=normalizeEffect(effectTemplates.fire.effect);assert.deepEqual(errors,[]);data.name='Fire';await fs.mkdir(path.join(dir,'Assets/Effects'),{recursive:true});await fs.writeFile(path.join(dir,fire),JSON.stringify(data));
  await fs.writeFile(path.join(dir,'Assets/Stroll.hbcrowd.json'),JSON.stringify(createCrowdBehavior('Stroll')));
  const sceneFile=path.join(dir,record.manifest.startupScene),scene=JSON.parse(await fs.readFile(sceneFile,'utf8'));
  scene.objects=[place('camera',{id:'eye',position:[0,2,8],rotation:[-8,0,0]}),place('directionalLight',{id:'sun',position:[0,6,0],rotation:sunRotation([.3,1,.4])}),place('cube',{id:'floor',position:[-6,-.1,0],scale:[12,.2,30],color:'#303030'}),
    place('empty',{id:'fire',position:[-2,.05,1],scale:[2,2,2]},{VisualEffect:{effect:fire}}),place('empty',{id:'lake',position:[8,-.1,0]},{WaterBody:{}}),place('empty',{id:'wind',position:[0,0,0]},{Wind:{}}),place('empty',{id:'fog',position:[0,0,0]},{ExponentialHeightFog:{volumetric:true}}),place('empty',{id:'crowd',position:[-4,0,-4]},{Crowd:{preset:'plaza',count:30,size:[5,6,8],behavior:'Assets/Stroll.hbcrowd.json'}})];
  // A large world in the package: cells, the stand-in of one that is not loaded (the wall, upper right), and a placement graph (cyan cubes).
  const posts='Assets/Posts.hbplacement.json';await fs.writeFile(path.join(dir,posts),JSON.stringify(normalizePlacement({nodes:[{op:'volume',spacing:1.2},{op:'place',items:[{asset:'cube',color:'#00ffff',scale:.6}]}]}).data));
  scene.objects.push(place('cube',{id:'wall',position:[8,5,-26],scale:[9,5,2]}),place('empty',{id:'posts',position:[4,3,-1]},{ProceduralPlacement:{placement:posts,size:[4,1,1]}}));
  scene.environment={...scene.environment,mode:'actors'};scene.runtime={...scene.runtime,worldPartition:true,partitionCellSize:8,partitionRange:16,rayTracedReflections:true,rayTracedShadows:true,rayTracedGI:true,upscaling:'quality'};await fs.writeFile(sceneFile,JSON.stringify(scene));
  const built=await buildGame(record,{...defaultBuildProfile(record.manifest),configuration:'release',width:640,height:360,framePacing:'fixed'}),out=path.join(work,'frame.rgba'),report=path.join(work,'report.json');
  await promisify(execFile)(built.executable,['--hidden','--silent','--frames','120','--report',report],{windowsHide:true,env:{...process.env,HB_NATIVE_TEST_STATE:path.join(work,'State'),HB_CAPTURE_FRAME:'110',HB_CAPTURE_OUT:out,HB_FIXED_DELTA:String(1/60)},timeout:90000}).catch(async e=>{throw Error(e.message+'\n'+await fs.readFile(path.join(work,'State/Logs/game.log'),'utf8').catch(()=>''));});
  const {width,height}=JSON.parse(await fs.readFile(out+'.json','utf8')),p=await fs.readFile(out);if(process.argv[2])await fs.writeFile(process.argv[2],encodePng(width,height,p));
  let wall=0,cubes=0;for(let i=0;i<p.length;i+=4){const x=i/4%width,y=Math.floor(i/4/width);if(x>width*.75&&y<height*.3&&p[i+1]>p[i+2]+18)wall++;if(p[i+1]>p[i]+40&&p[i+2]>p[i]+40)cubes++;}
  let flame=0,water=0;for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=(y*width+x)*4;if(x<width/2&&p[i]>220&&p[i]-p[i+2]>70)flame++;if(x>width*.6&&y>height*.6&&p[i+2]>p[i]+8)water++;}
  assert(built.worldHlod?.cells>0,'stand-ins in the package');assert(wall>3000,'no stand-in of the far wall: '+wall);assert(cubes>300,'no placed cubes: '+cubes);
  const stats=JSON.parse(await fs.readFile(report,'utf8'));assert.ok(flame>40,'no flame in the package: '+flame);assert.ok(water>400,'no water in the package: '+water);assert.equal(stats.renderer.volumetricFog.active,true);
  assert.ok(stats.renderer.crowds?.visible>10,'no crowd in the package: '+JSON.stringify(stats.renderer.crowds));
  const {rayTracing,upscaling}=stats.graphics;assert.equal(rayTracing.active,rayTracing.supported,rayTracing.reason);assert.equal(upscaling.active,'temporal',upscaling.reason);assert.equal(width,640,'the picture has output size');
  console.log(JSON.stringify({passed:true,flame,water,crowd:stats.renderer.crowds.visible,wall,cubes,volumetricFog:stats.renderer.volumetricFog,rayTracing:rayTracing.active,upscaling:upscaling.active}));
}finally{if(!process.env.HB_KEEP)await fs.rm(work,{recursive:true,force:true,maxRetries:5}).catch(()=>{});}
