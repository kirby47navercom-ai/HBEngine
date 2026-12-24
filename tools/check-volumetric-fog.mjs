// Volumetric fog: numbers of the fog nodes, and pixels of the hidden native player. Each picture test fails if the fog
// ignores the light's shadow (no shafts), differs from the plain height fog without lights, or a local volume leaks.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {connect,makeNode} from '../prototype/blueprint-model.js';
import {localFogVolumes,fogVolumeDepth,volumetricFogPacket} from '../prototype/fog-volumes.js';
import {resolveSceneEnvironment} from '../prototype/scene-environment.js';
import {createProject} from './project-manifest.mjs';
import {runProject} from './run-project.mjs';
import {place,shot,sunRotation} from './native-shot.mjs';

const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/volumetric-fog-'));process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
const near=(a,b,e,text)=>assert.ok(Math.abs(a-b)<=e,text+': '+a+' / '+b);
try{
  // Numbers: a hard-edged box of density .2 and 4 m wide (size 2 x scale 2) keeps e^-0.8 of the light.
  const box=place('localFog',{id:'fog',position:[10,0,0],scale:[2,1,1]},{LocalFogVolume:{size:[2,4,4],density:.2,edgeFade:0}}),[volume]=localFogVolumes([box]);
  near(fogVolumeDepth(volume,[0,0,0],[20,0,0]),.8,1e-6,'box depth');near(fogVolumeDepth(volume,[0,0,0],[10,0,0]),.4,1e-6,'half way');assert.equal(fogVolumeDepth(volume,[0,3,0],[20,3,0]),0,'passes above');
  assert.equal(localFogVolumes([{...box,visible:false}]).length,0,'hidden object');
  assert.equal(volumetricFogPacket({...resolveSceneEnvironment({mode:'actors'},{light:3},[place('heightFog')]),fogVolumes:[]},'epic',null),null,'plain height fog costs nothing');
  // Nodes in a running game.
  {const record=await createProject('FogNodes',work,'3d'),dir=path.dirname(record.file),file=path.join(dir,record.manifest.startupBlueprint),graph=JSON.parse(await fs.readFile(file,'utf8')),sceneFile=path.join(dir,record.manifest.startupScene),scene=JSON.parse(await fs.readFile(sceneFile,'utf8'));
    const add=(key,values={})=>{const n=makeNode(key);n.inputValues={...n.inputValues,...values};graph.nodes.push(n);return n;},wire=(a,ap,b,bp)=>{const r=connect(graph,{node:a.id,pin:ap},{node:b.id,pin:bp});assert.ok(r.ok,r.reason);};
    let last=graph.nodes.find(n=>n.key==='beginPlay');for(const node of [add('fogVisibility',{from:[0,0,0],to:[20,0,0]}),add('fogDensityAt',{position:[10,0,0]}),add('fogDensityAt',{position:[0,0,0]})]){const text=add('toString'),print=add('print');wire(last,'then',print,'exec');wire(node,'return',text,'value');wire(text,'return',print,'message');last=print;}
    await fs.writeFile(file,JSON.stringify(graph));scene.objects[0].blueprintAsset=record.manifest.startupBlueprint;scene.objects.push(box);await fs.writeFile(sceneFile,JSON.stringify(scene));
    const logs=[];await runProject(record.file,{frames:3,onLog:l=>logs.push(Number(l?.text??l))});near(logs[0],Math.exp(-.8),1e-5,'visibility node');near(logs[1],.2,1e-6,'density node');assert.equal(logs[2],0);}
  // Pictures: a sun to the left behind a tall wall with one gap; the black back wall shows only fog.
  const env={HB_D3D12_VALIDATION:'1'},camera={position:[0,3,12],target:[0,3,0]};
  const black=(id,position,scale)=>place('cube',{id,position,scale,materialSurface:{light:3.2,color:'#000000',metalness:0,roughness:1}});
  const stage=(fog,{shadow=true,extra=[]}={})=>[place('directionalLight',{id:'sun',rotation:sunRotation([-1,.8,0])},{DirectionalLight:{intensity:6,color:[1,1,1,1],castShadow:shadow,shadowMapWidth:1024,shadowMapHeight:1024}}),
    black('back',[0,3,-6],[60,30,.5]),black('wallA',[-5,3,-3.5],[.5,30,6]),black('wallB',[-5,3,9.5],[.5,30,14]),black('lid',[-5,12,2],[.5,8,8]),black('sill',[-5,-3,2],[.5,8,8]),...extra,...(fog?[place('heightFog',{id:'fog'},{ExponentialHeightFog:{density:.05,heightFalloff:0,color:[.05,.05,.05,1],maxOpacity:1,...fog}})]:[])];
  const draw=(objects,options={})=>shot(work,{objects,camera,env,...options}),out=process.env.HB_SHOT_DIR,results=[];
  const run=async(name,objects,options)=>{const s=await draw(objects,options);assert.deepEqual(s.renderer.validation,[],name+': Direct3D 12 debug layer');if(out){await fs.mkdir(out,{recursive:true});await s.save(path.join(out,'fog-'+name+'.png'));}results.push([name,s.renderer.gpuTimeMs]);return s;};
  const plain=await run('plain',stage({})),dark=await run('dark',stage({volumetric:true,lightScattering:0})),shaft=await run('shaft',stage({volumetric:true})),open=await run('open',stage({volumetric:true},{shadow:false}));
  assert.equal(plain.renderer.volumetricFog.active,false);assert.equal(shaft.renderer.volumetricFog.active,true,shaft.renderer.volumetricFog.reason);
  let worst=0;for(let y=0;y<plain.height;y+=3)for(let x=0;x<plain.width;x+=3)worst=Math.max(worst,Math.abs(plain.pixels[(y*plain.width+x)*4]-dark.pixels[(y*plain.width+x)*4]));assert.ok(worst<=3,'without light scattering it is the plain height fog: '+worst);
  const columns=s=>Array.from({length:20},(_,i)=>s.bright(i/20,.1,(i+1)/20,.9)),band=s=>s.bright(.42,.78,.48,.88)-s.bright(.42,.12,.48,.22),lit=band(shaft),flat=band(plain);
  assert.ok(lit>20&&Math.abs(flat)<4,'the gap lights a band of the fog: '+lit.toFixed(1)+' / plain fog '+flat.toFixed(1));assert.ok(columns(open).every((v,i)=>v>=columns(shaft)[i]-1),'shadows only remove light');
  // A local volume without height fog: visible inside its outline, nothing outside.
  const none=await run('none',stage(null)),ball=await run('local',stage(null,{extra:[place('localFog',{id:'ball',position:[2,3,2]},{LocalFogVolume:{shape:'sphere',size:[3,3,3],density:1,brightness:1,edgeFade:.2,lightScattering:0,color:[1,.2,.2,1]}})]})),inside=ball.mean(.62,.45,.66,.55),before=none.mean(.62,.45,.66,.55);
  assert.ok(inside[0]>before[0]+60&&inside[0]>inside[1]*1.5,'red fog ball: '+inside);near(ball.bright(.05,.1,.3,.9),none.bright(.05,.1,.3,.9),.5,'outside the ball');
  // Stable: two different moments of the jittered history look the same.
  const later=await run('later',stage({volumetric:true}),{frames:47});let shimmer=0;for(let i=0;i<shaft.pixels.length;i+=4*7)shimmer=Math.max(shimmer,Math.abs(shaft.pixels[i]-later.pixels[i]));assert.ok(shimmer<=6,'shimmer '+shimmer);
  console.log(JSON.stringify({passed:true,plainDifference:worst,shaftContrast:+lit.toFixed(1),plainFog:+flat.toFixed(1),shimmer,fog:shaft.renderer.volumetricFog,adapter:shaft.renderer.adapterVendor,gpuMs:Object.fromEntries(results)}));
}finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
