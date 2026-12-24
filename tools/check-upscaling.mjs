// Upscaling in the hidden native player. Against a supersampled reference: temporal upscaling is closer than the spatial
// filter in every mode, a moving object and a bending skinned bar leave less trail than a naive history blend, the UI has
// the same pixels as at native resolution, and the spatial fallback works with a reason. Pictures go to the folder given
// as the first argument. GPU times are printed for each mode.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createWidgetAsset,createWidgetNode} from '../prototype/ui-assets.js';
import {playerPicture,pictureProject,skinnedBar} from './hidden-player.mjs';

const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/upscaling-')),pictures=process.argv[2],width=1280,height=720;
process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
try{
  const matte=(color,extra)=>({color,roughness:.8,metalness:0,...extra}),fence=[];
  for(let i=0;i<14;i++)fence.push({id:'Rail'+i,kind:'cube',scale:[.05,2.2,.05],position:[-4.4+i*.32,0,-1],rotation:[0,0,i*1.7],material:matte(i%2?'#f0f0f0':'#202428')});
  const project=await pictureProject('Upscale',work,{camera:{position:[0,2,6],rotation:[-8,0,0]},objects:[
    {id:'Ground',kind:'plane',scale:[24,1,24],position:[0,0,0],material:matte('#8a8a80')},...fence,
    {id:'Rail',kind:'empty',position:[-3,1.1,1.5],components:[{type:'Spline',properties:{points:[[0,0,0],[40,0,0]],mode:'linear'}}]},
    {id:'Runner',kind:'sphere',scale:[.8,.8,.8],position:[-3,1.1,1.5],material:matte('#ff2a10'),components:[{type:'SplineMovement',properties:{spline:'Rail',speed:3.2}}]},
    {id:'Bar',kind:'model',position:[2.6,0,0],asset:'Assets/Models/Bar.gltf',components:[{type:'Animator',properties:{clip:'Bend'}}]},
    {id:'Hud',kind:'empty',position:[0,0,0],components:[{type:'UIWidget',properties:{asset:'Assets/UI/Hud.hbwidget.json'}}]},
    {id:'Sun',kind:'directionalLight',position:[4,8,5],rotation:[-45,25,0],components:[{type:'DirectionalLight',properties:{castShadow:true,shadowMapWidth:2048,shadowMapHeight:2048,shadowExtent:12,color:[1,1,1,1],intensity:2}}]}]});
  const widget=createWidgetAsset('Hud'),panel=createWidgetNode('Text','label');panel.slot.offset=[40,30,420,90];Object.assign(panel.properties,{text:'Upscale 0123 가나다',fontSize:28,background:'#102030ff'});widget.nodes.push(panel);
  for(const [file,text] of [['Assets/Models/Bar.gltf',skinnedBar()],['Assets/UI/Hud.hbwidget.json',JSON.stringify(widget)]]){await fs.mkdir(path.dirname(path.join(project.dir,file)),{recursive:true});await fs.writeFile(path.join(project.dir,file),text);}
  const shots={},shoot=async(name,runtime,{frames=68,env={}}={})=>{await project.setRuntime({quality:'epic',renderScale:100,upscaling:'off',upscaler:'temporal',...runtime});const s=shots[name]=await playerPicture(project.file,work,{width,height,frames,env,...(pictures?{png:path.join(pictures,'up-'+name+'.png')}:{})});assert.deepEqual([s.width,s.height],[width,height],name+' picture is output size');return s;};
  await shoot('reference',{renderScale:200});await shoot('earlier',{renderScale:200},{frames:64});await shoot('native',{});
  for(const mode of ['quality','balanced','performance'])await shoot(mode,{upscaling:mode},{env:mode==='quality'?{HB_D3D12_VALIDATION:'1'}:{}});
  await shoot('spatial',{upscaling:'performance',upscaler:'spatial'});await shoot('fallback',{upscaling:'performance'},{env:{HB_TEMPORAL_UPSCALING:'0'}});
  const reference=shots.reference.rgba,error=(a,b,test=()=>true)=>{let sum=0,n=0;for(let i=0;i<a.length;i+=4)if(test(i)){for(let k=0;k<3;k++)sum+=(a[i+k]-b[i+k])**2;n+=3;}return {rms:Math.sqrt(sum/n),pixels:n/3};};
  const psnr=name=>Math.round(20*Math.log10(255/error(shots[name].rgba,reference).rms)*100)/100,quality=Object.fromEntries(['native','quality','balanced','performance','spatial','fallback'].map(n=>[n,psnr(n)]));
  const state=Object.fromEntries(['quality','balanced','performance','spatial','fallback'].map(n=>[n,shots[n].stats.graphics.upscaling]));
  for(const [mode,scale] of [['quality',.67],['balanced',.58],['performance',.5]]){assert.equal(state[mode].active,'temporal',mode+': '+state[mode].reason);assert.ok(Math.abs(state[mode].renderWidth/width-scale)<.01,mode+' render width '+state[mode].renderWidth);assert.deepEqual([state[mode].outputWidth,state[mode].outputHeight],[width,height]);}
  assert.equal(state.spatial.active,'spatial');assert.equal(state.fallback.active,'spatial');assert.match(state.fallback.reason,/HB_TEMPORAL_UPSCALING/);assert.deepEqual(shots.quality.renderer.validation,[],'Direct3D 12 debug layer errors');
  assert.ok(quality.performance>quality.spatial+.5,'temporal beats spatial at the same resolution '+JSON.stringify(quality));assert.ok(quality.quality>=quality.performance&&quality.quality>quality.native-1.5,'close to native '+JSON.stringify(quality));
  // Trail: pixels the moving things left during the last 4 frames. A naive 10 % blend keeps at least .9^4 of the old image there.
  const earlier=shots.earlier.rgba,moved=i=>Math.abs(earlier[i]-reference[i])+Math.abs(earlier[i+1]-reference[i+1])+Math.abs(earlier[i+2]-reference[i+2])>90,naive=new Uint8Array(reference.length);for(let i=0;i<naive.length;i++)naive[i]=reference[i]+(earlier[i]-reference[i])*.9**4;
  const trail={naive:error(naive,reference,moved),...Object.fromEntries(['quality','performance','spatial'].map(n=>[n,error(shots[n].rgba,reference,moved)]))};assert.ok(trail.naive.pixels>400,'something moved');for(const n of ['quality','performance'])assert.ok(trail[n].rms<trail.naive.rms*.5,n+' trail '+JSON.stringify(trail));
  // The panel of the interface: identical pixels in every mode, so it was drawn at output size.
  const inPanel=i=>{const x=(i/4)%width,y=Math.floor(i/4/width);return x>=44&&x<456&&y>=34&&y<116;};let text=0;for(let i=0;i<reference.length;i+=4)if(inPanel(i)&&shots.native.rgba[i]>200)text++;assert.ok(text>100,'the panel has text');
  for(const n of ['quality','performance','spatial'])assert.ok(error(shots[n].rgba,shots.native.rgba,inPanel).rms<.6,n+': UI at full resolution '+error(shots[n].rgba,shots.native.rgba,inPanel).rms);
  console.log(JSON.stringify({passed:true,size:width+'x'+height,psnr:quality,trail:Object.fromEntries(Object.entries(trail).map(([k,v])=>[k,Math.round(v.rms*10)/10])),milliseconds:Object.fromEntries(['native','quality','balanced','performance','spatial'].map(n=>[n,{frame:shots[n].renderer.gpuTimeMs,upscale:shots[n].stats.graphics.upscaling.milliseconds}])),debugErrors:0}));
}finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:300}).catch(()=>{});}
