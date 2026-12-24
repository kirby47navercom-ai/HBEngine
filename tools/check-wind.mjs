// Wind: the wind function and its local volumes, nodes and cloth in a running game, and pixels of the hidden native player.
// Fails if a drawn plant leans differently from what the wind function says, its shadow or motion stays behind, instancing
// is lost, or cloth and particles ignore the wind. `node tools/check-wind.mjs nodes` runs only the part without pictures.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {connect,makeNode} from '../prototype/blueprint-model.js';
import {createWorldAsset} from '../prototype/world-assets.js';
import {windAt,windPacket,windSources} from '../prototype/wind.js';
import {createProject} from './project-manifest.mjs';
import {runProject} from './run-project.mjs';
import {place,shot,sunRotation} from './native-shot.mjs';

const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/wind-'));process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
const near=(a,b,e,text)=>assert.ok(Math.abs(a-b)<=e,text+': '+a+' / '+b),wind=(p={},o={})=>place('wind',{id:'wind',...o},{Wind:p}),at=(objects,position,time=0)=>windAt(windSources(objects),position,time);let games=0;
try{
  // Numbers.
  near(at([wind({gusts:0,strength:5},{rotation:[0,90,0]})],[3,1,2])[2],-5,1e-6,'the direction turns with the object');
  {const storm=wind({strength:10,gusts:1,seed:4}),values=Array.from({length:4000},(_,i)=>at([storm],[i%17,0,i%23],i*.137)[0]),mean=values.reduce((a,b)=>a+b)/4000;near(mean,10,.6,'gusts keep the mean');assert.ok(Math.min(...values)>=0&&Math.min(...values)<3&&Math.max(...values)>16&&Math.max(...values)<=20,'gust range');
    assert.deepEqual(at([structuredClone(storm)],[1,2,3],7),at([storm],[1,2,3],7),'same seed, same wind');assert.notDeepEqual(at([wind({strength:10,gusts:1,seed:5})],[1,2,3],7),at([storm],[1,2,3],7));assert.equal(windPacket(windSources([storm]),0,[0,0,0],1,1).length,176);}
  {const box=wind({shape:'box',size:[4,4,4],strength:6,gusts:0,edgeFade:.25},{position:[10,0,0]}),ball=wind({shape:'sphere',size:[4,4,4],strength:-6,gusts:0,edgeFade:0,radial:true},{position:[0,0,0]});near(at([box],[10,0,0])[0],6,1e-9,'inside');near(at([box],[11.75,0,0])[0],3,1e-6,'half way through the fading edge');assert.deepEqual(at([box],[12.1,0,0]),[0,0,0],'outside');near(at([ball],[1,0,0])[0],-6,1e-9,'pulls to the centre');near(at([ball,wind({gusts:0,strength:2})],[1,0,0])[0],-4,1e-9,'volumes add to the scene wind');}
  assert.equal(windSources([wind({},{visible:false})]),null,'hidden wind does not blow');
  // A game: nodes and cloth.
  const play=async(objects,options,build)=>{const record=await createProject('Wind'+(++games),work,'3d'),dir=path.dirname(record.file),file=path.join(dir,record.manifest.startupBlueprint),sceneFile=path.join(dir,record.manifest.startupScene),scene=JSON.parse(await fs.readFile(sceneFile,'utf8'));
    if(build){const graph=JSON.parse(await fs.readFile(file,'utf8'));build(graph);await fs.writeFile(file,JSON.stringify(graph));objects[0].blueprintAsset=record.manifest.startupBlueprint;}
    scene.objects=objects;await fs.writeFile(sceneFile,JSON.stringify(scene));const logs=[];let vm;await runProject(record.file,{...options,onLog:l=>logs.push(String(l?.text??l)),beforeFrame:async(f,state,services)=>{vm=state;await options.each?.(f,state,services);}});return {vm,logs};};
  {const g=await play([wind({strength:4,gusts:0}),wind({shape:'box',strength:3,gusts:0},{id:'fan',position:[50,0,0]})],{frames:5},graph=>{graph.nodes=graph.nodes.filter(n=>n.key==='beginPlay');graph.edges=[];let from=graph.nodes[0].id;const link=(a,ap,b,bp)=>{const r=connect(graph,{node:a,pin:ap},{node:b,pin:bp});assert.ok(r.ok,r.reason);},then=n=>{graph.nodes.push(n);link(from,'then',n.id,'exec');from=n.id;return n;};
      const speed=position=>{const ask=makeNode('windAt'),text=makeNode('toString'),line=makeNode('print');ask.inputValues={...ask.inputValues,position};graph.nodes.push(ask,text);then(line);link(ask.id,'speed',text.id,'value');link(text.id,'return',line.id,'message');};
      speed([0,0,0]);speed([50,0,0]);const set=then(makeNode('setWind')),self=makeNode('self');set.inputValues={...set.inputValues,strength:9,gusts:0};graph.nodes.push(self);link(self.id,'return',set.id,'target');speed([0,0,0]);});
    assert.deepEqual(g.logs.filter(l=>/^\d/.test(l)).map(Number),[4,7,9],'wind nodes: '+g.logs.join(' | '));}
  {const cloth=(id,x,p={})=>place('cube',{id,position:[x,5,0]},{Cloth:{columns:6,rows:6,...p}}),sheet=async(frames,delta)=>{const objects=[wind({strength:6,gusts:.5,direction:[0,0,1]}),cloth('flag',0),cloth('heavy',6,{windInfluence:0})],low={},g=await play(objects,{frames,delta,each:async(f,vm,s)=>{if(f===frames-1)for(const o of objects.slice(1))low[o.id]=(await s.operation('physicsClothParticle',{target:o.id,index:35},{},vm)).position[2];}});return g.vm.objects.filter(o=>o.id==='flag'||o.id==='heavy').map(o=>({force:o.windForce,low:low[o.id]}));},[flag,still]=await sheet(120,1/60);
    assert.ok(flag.force?.[2]>0,'cloth gets the wind as a force');assert.equal(still.force,undefined,'windInfluence 0 turns it off');assert.ok(flag.low>.3&&Math.abs(still.low)<.05,'the cloth hangs in the wind: '+flag.low+' '+still.low);
    const [slow]=await sheet(60,1/30);assert.deepEqual(slow.force.map(v=>+v.toFixed(6)),flag.force.map(v=>+v.toFixed(6)),'same wind at 30 and 60 frames per second');}
  if(process.argv[2]==='nodes')console.log('바람 노드·천 검사 통과');else{
  const env={HB_D3D12_VALIDATION:'1'},out=process.env.HB_SHOT_DIR,gpu={},draw=async(name,objects,options={})=>{const s=await shot(work,{objects,env,size:[1280,720],...options});assert.deepEqual(s.renderer.validation,[],name+': Direct3D 12 debug layer');if(out){await fs.mkdir(out,{recursive:true});await s.save(path.join(out,'wind-'+name+'.png'));}gpu[name]=s.renderer.gpuTimeMs;return s;};
  // Three instanced posts, 4 m tall and 0.2 m wide, black before a white wall. Screen x to metres on the plane z=0.
  const post=createWorldAsset('mesh','Post');post.vertices=post.vertices.map(([x,y,z])=>[x*.2,(y+.5)*4,z*.2]);
  const files={'Assets/Post.hbmesh.json':post,'Assets/Posts.hbfoliage.json':{...createWorldAsset('foliage','Posts'),mesh:'Assets/Post.hbmesh.json',instances:[-6,0,6].map((x,i)=>({id:'p'+i,position:[x,0,0],rotation:[0,i*50,0],scale:[1,1,1]}))}};
  const cube=(id,position,scale,color)=>place('cube',{id,position,scale,materialSurface:{light:3.2,color,metalness:0,roughness:1}}),sun=shadow=>place('directionalLight',{id:'sun',rotation:sunRotation(shadow?[0,1,.7]:[0,.3,1])},{DirectionalLight:{intensity:3,castShadow:shadow}});
  const field=(p={})=>place('cube',{id:'field',asset:'Assets/Posts.hbfoliage.json',materialSurface:{light:3.2,color:'#000000',metalness:0,roughness:1}},{MeshRenderer:{mesh:'Assets/Posts.hbfoliage.json'},...p}),wall=cube('wall',[0,0,-6],[90,60,.5],'#ffffff'),front={position:[0,2,16],target:[0,2,0]},tall=2*16*Math.tan(Math.PI/6),rowOf=y=>Math.round(360-(y-2)/tall*720);
  // Middle of the dark run around a post at a height (metres).
  const middle=(s,x,y)=>{const row=rowOf(y),from=Math.round(640+(x-1)/tall*720),to=Math.round(640+(x+4.2)/tall*720);let sum=0,n=0;for(let c=from;c<to;c++)if(s.pixels[(row*s.width+c)*4]<200){sum+=c+.5;n++;}return n?(sum/n-640)/720*tall:NaN;};
  const calm=await draw('calm',[sun(false),wall,field()],{camera:front,files}),blowing=wind({strength:9,gusts:.6,seed:2}),lean=await draw('lean',[sun(false),wall,field({WindResponse:{flutter:0}}),blowing],{camera:front,files});
  const time=40/60,beat=time*7,errors=[];for(const x of [-6,0,6]){near(middle(calm,x,3.5),x,.06,'upright without wind');near(middle(lean,x,.05),x,.08,'rooted');
    const speed=Math.hypot(...at([blowing],[x,0,0],time)),angle=1.2*(1-Math.exp(-speed*.05))*(1+.12*Math.sin(beat+x*1.7)),y=3.9*Math.cos(angle)-.1,found=middle(lean,x,y)-x,expected=y*Math.tan(angle);assert.ok(expected>.5,'it leans');errors.push(Math.abs(found-expected));}
  assert.ok(Math.max(...errors)<.15,'the picture leans as the wind function says: '+errors.map(v=>v.toFixed(2)));assert.equal(lean.renderer.calls,calm.renderer.calls,'instancing is kept');
  const local=await draw('local',[sun(false),wall,field({WindResponse:{flutter:0}}),wind({shape:'box',size:[4,10,4],strength:15,gusts:0,edgeFade:.1},{position:[6,0,0]})],{camera:front,files});near(middle(local,0,3.5),0,.06,'calm outside the volume');assert.ok(!(Math.abs(middle(local,6,3)-6)<.4),'leans inside the volume');
  const off=await draw('off',[sun(false),wall,field({WindResponse:{flexibility:0}}),blowing],{camera:front,files});near(middle(off,0,3.5),0,.06,'flexibility 0 stands still');
  // Shadow on the ground seen from above: it moves with the lean.
  {const ground=cube('ground',[0,-.25,0],[60,.5,60],'#ffffff'),above={position:[0,30,-3],target:[0,0,-3.01]},dark=s=>{let n=0,sum=0;for(let y=360;y<414;y++)for(let x=200;x<1080;x++){const i=(y*s.width+x)*4;if(s.pixels[i]<130){sum+=x;n++;}}return [n,sum/n];},a=dark(await draw('shadow-calm',[sun(true),ground,field()],{camera:above,files})),b=dark(await draw('shadow-wind',[sun(true),ground,field(),wind({strength:15,gusts:0})],{camera:above,files}));assert.ok(a[0]>100&&b[0]>100,'shadows '+a+' '+b);assert.ok(b[1]-a[1]>8,'the shadow leans too: '+a+' '+b);}
  // Motion vectors: with a still camera only what the wind moves is smeared by motion blur.
  {const gusty=wind({strength:30,gusts:1,gustTime:.4,seed:3}),post=blur=>place('postProcess',{id:'post'},{PostProcessVolume:{unbound:true,motionBlurEnabled:blur,motionBlurStrength:1,motionBlurClamp:.2,motionBlurSamples:16}}),scene=blur=>[sun(false),wall,cube('still',[-10,2,0],[.2,4,.2],'#000000'),field(),gusty,post(blur)],sharp=await draw('sharp',scene(false),{camera:front,files}),blurred=await draw('blurred',scene(true),{camera:front,files});
    const change=(x0,x1)=>{let most=0;for(let y=rowOf(3.8);y<rowOf(.3);y++)for(let x=Math.round(640+x0/tall*720);x<640+x1/tall*720;x++){const i=(y*1280+x)*4;most=Math.max(most,Math.abs(sharp.pixels[i]-blurred.pixels[i]));}return most;};var smear=[change(-1,5),change(-11,-9.2)];assert.ok(smear[0]>40&&smear[0]>3*smear[1],'moving posts leave motion, the still one does not: '+smear);}
  // Particles drift with it.
  {const smoke=influence=>[sun(false),cube('dark',[0,0,-6],[90,60,.5],'#000000'),place('particles',{id:'smoke',position:[0,1,0]},{ParticleSystem:{windInfluence:influence}}),wind({strength:20,gusts:0})],centre=s=>{let far=0;for(let y=0;y<720;y++)for(let x=0;x<1280;x++)if(s.pixels[(y*1280+x)*4]>90)far=Math.max(far,x);return far;},a=centre(await draw('smoke-calm',smoke(0),{camera:front,frames:90})),b=centre(await draw('smoke-wind',smoke(1),{camera:front,frames:90}));assert.ok(a>600&&b-a>100,'particles drift: '+a+' '+b);}
  console.log(JSON.stringify({passed:true,leanErrorMetres:errors.map(v=>+v.toFixed(3)),smear,gpuMs:gpu}));}
}finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
