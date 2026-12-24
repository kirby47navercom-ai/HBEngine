// Hardware ray tracing and temporal upscaling together with wind and water, in the hidden native player: a swaying plant
// does not shadow itself because rays see it standing still, water does not darken its bed, plants leave far less
// trail than a naive blend, and waves are as close to the full picture as with the spatial upscaler. First argument: folder for pictures.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createWorldAsset} from '../prototype/world-assets.js';
import {place,shot,sunRotation} from './native-shot.mjs';

const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/ray-nature-')),pictures=process.argv[2];process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
const rays={rayTracedShadows:true,rayTracedReflections:true,rayTracedGI:true},size=[1280,720],gpu={};
const draw=async(name,objects,options={})=>{const s=await shot(work,{objects,size,env:{HB_D3D12_VALIDATION:'1'},frames:60,...options});assert.deepEqual(s.renderer.validation,[],name+': Direct3D 12 debug layer');if(pictures)await s.save(path.join(pictures,'nature-'+name+'.png'));gpu[name]=s.renderer.gpuTimeMs;return s;};
const rms=(a,b,test=()=>true)=>{let sum=0,n=0;for(let i=0;i<a.pixels.length;i+=4)if(test(i))for(let k=0;k<3;k++){sum+=(a.pixels[i+k]-b.pixels[i+k])**2;n++;}return Math.sqrt(sum/Math.max(n,1));};
try{
  const flat=(id,position,scale,color)=>place('cube',{id,position,scale,materialSurface:{light:3.2,color,metalness:0,roughness:1}}),sun=place('directionalLight',{id:'sun',rotation:sunRotation([.5,.7,1])},{DirectionalLight:{intensity:2.5,castShadow:true,shadowExtent:14}});
  // Grey broad posts of 4 m, instanced, in a strong wind.
  const post=createWorldAsset('mesh','Post');post.vertices=post.vertices.map(([x,y,z])=>[x*.5,(y+.5)*4,z*.5]);
  const files={'Assets/Post.hbmesh.json':post,'Assets/Posts.hbfoliage.json':{...createWorldAsset('foliage','Posts'),mesh:'Assets/Post.hbmesh.json',instances:[-4,-1.5,1,3.5].map((x,i)=>({id:'p'+i,position:[x,0,0],rotation:[0,i*20,0],scale:[1,1,1]}))}};
  const plants=[sun,flat('ground',[0,-.5,0],[60,.5,60],'#c0c0c0'),place('cube',{id:'field',asset:'Assets/Posts.hbfoliage.json',materialSurface:{light:3.2,color:'#e01008',metalness:0,roughness:1}},{MeshRenderer:{mesh:'Assets/Posts.hbfoliage.json'},WindResponse:{flutter:.4}}),place('wind',{id:'wind'},{Wind:{strength:14,gusts:.8,gustTime:.6,seed:3}})];
  const view={camera:{position:[0,3,11],target:[0,1.6,0]},files},plant=s=>i=>Math.abs(s.pixels[i]-s.pixels[i+2])<20&&s.pixels[i]>90;// grey posts on brown ground, dark sky
  const off=await draw('wind-off',plants,view),on=await draw('wind-rays',plants,{...view,runtime:{rayTracedShadows:true}});
  assert.ok(on.stats.graphics.rayTracing.active,'rays are on');
  // Self shadowing would darken many plant pixels: count those far below the raster picture.
  const lit=plant(off);let pixels=0,dark=0;for(let i=0;i<off.pixels.length;i+=4)if(lit(i)){pixels++;if(on.pixels[i]<off.pixels[i]*.75)dark++;}
  assert.ok(pixels>5000&&dark<pixels*.03,'plants are not blotched by rays: '+dark+' of '+pixels);
  const reference=await draw('wind-reference',plants,{...view,runtime:{renderScale:200}}),up={};
  for(const upscaler of ['temporal','spatial'])up[upscaler]=await draw('wind-'+upscaler,plants,{...view,runtime:{upscaling:'performance',upscaler}});
  // Pixels the plants and their shadows left in the last 4 frames, against a history blend that knows no motion (check-upscaling.mjs).
  const earlier=await draw('wind-earlier',plants,{...view,frames:56,runtime:{renderScale:200}}),moved=i=>Math.abs(earlier.pixels[i]-reference.pixels[i])+Math.abs(earlier.pixels[i+1]-reference.pixels[i+1])+Math.abs(earlier.pixels[i+2]-reference.pixels[i+2])>90,naive=rms(earlier,reference,moved)*.9**4,trail={};
  for(const n of ['temporal','spatial'])trail[n]=rms(up[n],reference,moved);assert.ok(naive>30&&trail.temporal<naive*.5,'swaying plants keep no ghost: '+JSON.stringify({naive,...trail}));
  // A lake over a bright bed.
  const lake=[sun,flat('bed',[0,-2,0],[60,.5,60],'#e8e0c0'),flat('wall',[0,-2,-9],[60,8,.5],'#b0a090'),flat('pole',[2,-2,1],[.4,5,.4],'#e01008'),place('lake',{id:'lake'},{WaterBody:{width:40,length:40,waveHeight:.5,waveLength:5,foam:0}})],over={camera:{position:[0,4,11],target:[0,0,0]}};
  const still=await draw('lake-off',lake,over),traced=await draw('lake-rays',lake,{...over,runtime:rays}),low=[.1,.6,.9,.95],water=[still.bright(...low),traced.bright(...low)],sky=s=>s.bright(.1,.02,.9,.2);assert.ok(Math.abs(sky(still)-sky(traced))<2,'rays keep the background: '+sky(still)+' '+sky(traced));
  assert.ok(water[1]>water[0]*.8&&water[1]<water[0]*1.4,'rays pass through water: '+water);
  lake[0]=place('directionalLight',{id:'sun',rotation:sunRotation([.5,.7,1])},{DirectionalLight:{intensity:2.5,castShadow:false}});
  const full=await draw('lake-reference',lake,{...over,runtime:{renderScale:200}}),lakeUp={};for(const upscaler of ['temporal','spatial'])lakeUp[upscaler]=rms(await draw('lake-'+upscaler,lake,{...over,runtime:{upscaling:'performance',upscaler}}),full);
  assert.ok(lakeUp.temporal<=lakeUp.spatial*1.15,'waves keep no ghost: '+JSON.stringify(lakeUp));
  console.log(JSON.stringify({passed:true,size:size.join('x'),plantPixels:pixels,darkened:dark,windTrail:{naive,...trail},water,lakeError:lakeUp,gpuMs:gpu}));
}finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:300}).catch(()=>{});}
