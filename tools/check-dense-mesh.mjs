// Dense meshes: the cluster hierarchy itself, the background build (cache, cancel, limits), the GPU renderer against the
// full mesh (cracks, picture, shadows, occlusion, milliseconds) and a model with two materials, a lightmap and the box
// ticked, drawn by the hidden player from the project and from a finished game package.
// node tools/check-dense-mesh.mjs [--no-gpu] [--no-player]
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import * as THREE from 'three';
import {buildDenseMesh,encodeDenseMesh,denseCut,denseMaximumTriangles} from './dense-mesh-core.mjs';
import {buildDenseBytes,denseMeshInput,denseMeshRefusal,denseMeshKey,denseMeshes,DenseMeshes} from './dense-mesh.mjs';
import {retainTestEvidence} from './test-artifacts.mjs';

const root=path.resolve(import.meta.dirname,'..'),exec=promisify(execFile),results={};
await fs.mkdir(path.join(root,'native/build'),{recursive:true});
const work=await fs.mkdtemp(path.join(root,'native/build/dense-mesh-한글-'));retainTestEvidence(work);process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
const wait=ms=>new Promise(r=>setTimeout(r,ms)),sha=b=>createHash('sha256').update(b).digest('hex');

// A closed bumpy sphere with a texture seam and smooth normals: 2·n·n triangles.
function bumpy(n){
  const P=new Float32Array((n+1)**2*3),U=new Float32Array((n+1)**2*2),I=new Uint32Array(n*n*6),V=(n+1)**2;let k=0;
  for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){const q=j*(n+1)+i,a=(i%n)/n*Math.PI*2,b=j/n*Math.PI,r=1+.06*Math.sin(7*a)*Math.sin(9*b)+.008*Math.sin(41*a+3*b)*Math.sin(37*b)+.0007*Math.sin(151*a)*Math.sin(149*b);
    P.set(j===0?[0,1,0]:j===n?[0,-1,0]:[r*Math.sin(b)*Math.cos(a),r*Math.cos(b),r*Math.sin(b)*Math.sin(a)],q*3);U.set([i/n,j/n],q*2);}
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){const a=j*(n+1)+i,b=a+1,c=a+n+1,d=c+1;I.set([a,b,c,b,d,c],k);k+=6;}
  const N=new Float32Array(V*3),same=i=>{const row=Math.floor(i/(n+1));return row===0?0:row===n?n*(n+1):i%(n+1)===n?i-n:i;};
  for(let i=0;i<I.length;i+=3){const [a,b,c]=[I[i]*3,I[i+1]*3,I[i+2]*3],u=[0,1,2].map(k=>P[b+k]-P[a+k]),v=[0,1,2].map(k=>P[c+k]-P[a+k]),q=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];for(const x of [a,b,c])for(let k=0;k<3;k++)N[same(x/3)*3+k]+=q[k];}
  for(let i=0;i<V;i++)if(same(i)===i){const l=Math.hypot(N[i*3],N[i*3+1],N[i*3+2])||1;for(let k=0;k<3;k++)N[i*3+k]/=l;}for(let i=0;i<V;i++)for(let k=0;k<3;k++)N[i*3+k]=N[same(i)*3+k];
  return {positions:P,normals:N,uvs:U,indices:I};
}
const geometryOf=(source,uv1)=>{const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(source.positions,3));g.setAttribute('normal',new THREE.BufferAttribute(source.normals,3));g.setAttribute('uv',new THREE.BufferAttribute(source.uvs,2));if(uv1)g.setAttribute('uv1',new THREE.BufferAttribute(source.uvs.slice(),2));g.setIndex(new THREE.BufferAttribute(source.indices,1));return g;};

// ---- hierarchy ----
const source=bumpy(300),mesh=buildDenseMesh(source);
{
  // Every cut of a closed mesh is closed: neighbouring clusters never crack.
  const ids=new Map(),id=v=>{const key=[0,1,2].map(k=>mesh.positions[v*3+k]).join();let i=ids.get(key);if(i===undefined)ids.set(key,i=ids.size);return i;},cuts=[];
  for(const error of [0,1e-4,1e-3,5e-3,.03,.2]){const cut=denseCut(mesh,error),edges=new Map();let triangles=0;for(const c of cut)for(let i=c.first;i<c.first+c.count;i+=3){triangles++;const t=[0,1,2].map(k=>id(mesh.indices[i+k]));for(let k=0;k<3;k++){const a=t[k],b=t[(k+1)%3],key=Math.min(a,b)*1e7+Math.max(a,b);edges.set(key,(edges.get(key)||0)+(a<b?1:-1));}}
    assert.equal([...edges.values()].filter(Boolean).length,0,'open edges at error '+error);cuts.push(triangles);}
  assert.ok(cuts.every((n,i)=>!i||n<=cuts[i-1])&&cuts.at(-1)<cuts[0]/30,'cuts '+cuts);results.cuts=cuts;
}
// ---- background build ----
{
  const node=new THREE.Mesh(geometryOf(source),new THREE.MeshStandardMaterial()),input=()=>denseMeshInput(node),seen=[];
  const first=await buildDenseBytes(input(),{progress:p=>seen.push(p)}),again=await buildDenseBytes(input());assert.equal(sha(first),sha(again),'deterministic');assert.ok(seen.length>10&&seen.every((v,i)=>!i||v>=seen[i-1]),'progress');
  assert.equal(sha(first),sha(encodeDenseMesh(mesh)),'worker and direct build agree');
  const stop=new AbortController(),running=buildDenseBytes(input(),{signal:stop.signal});setTimeout(()=>stop.abort(Error('stopped')),60);await assert.rejects(running,/stopped/);
  const box=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial());assert.match(denseMeshRefusal(box),/4,096/);
  const huge={geometry:{attributes:{position:{count:3}},index:{count:(denseMaximumTriangles+1)*3},morphAttributes:{},drawRange:{start:0,count:Infinity}}};assert.match(denseMeshRefusal(huge),/8,000,000개까지.*나눠/);
  const folder=path.join(work,'cache'),project={resolve:async name=>path.join(folder,name),read:async()=>{throw Error('no');}},jobs=new DenseMeshes(),key=await denseMeshKey(input());
  const group=()=>{const g=new THREE.Group();g.add(new THREE.Mesh(geometryOf(source),node.material));return g;};
  let rows=await jobs.apply(project,group(),'a',{build:true});assert.equal(rows[0].state,'building');assert.equal(jobs.cancel('a'),1);while(jobs.running)await wait(10);
  rows=await jobs.apply(project,group(),'a',{build:true});assert.equal(rows[0].state,'canceled');await assert.rejects(fs.stat(path.join(folder,'Library/DenseMeshes',key+'.bin')));
  jobs.retry();await jobs.apply(project,group(),'a',{build:true});const epoch=jobs.epoch;while(jobs.jobs.size)await wait(10);assert.equal(jobs.epoch,epoch+1,'views load again');
  const ready=group();rows=await jobs.apply(project,ready,'a');assert.equal(rows[0].state,'ready');assert.equal(ready.children[0].geometry.userData.hbDense.sourceTriangles,180000);assert.ok(ready.children[0].geometry.index.count/3<=12000);
  const file=path.join(folder,'Library/DenseMeshes',key+'.bin'),bytes=await fs.readFile(file);bytes[5000]^=1;await fs.writeFile(file,bytes);rows=await jobs.apply(project,group(),'a');assert.equal(rows[0].state,'missing','a damaged file is not used');
  results.build={bytes:first.length,cancel:true,cache:true};
}
// ---- GPU ----
if(!process.argv.includes('--no-gpu')){
  const {prepareNative,jsonInclude}=await import('./prepare-native.mjs');await prepareNative();const compiler=process.env.CXX||'C:/msys64/ucrt64/bin/g++.exe',env={...process.env,PATH:path.dirname(compiler)+path.delimiter+process.env.PATH},binary=path.join(work,'dense-mesh.exe');
  await exec(compiler,['-std=c++17','-O2','-Wall','-Wextra','-Wno-misleading-indentation','-Werror','-I','native/include','-I',path.relative(root,jsonInclude),'native/tests/dense-mesh.cpp','-o',path.relative(root,binary),'-ldxgi','-ld3dcompiler','-lole32','-luuid','-lgdi32'],{cwd:root,env,windowsHide:true,timeout:240000,maxBuffer:4194304});
  const run=async(n,...extra)=>{const s=bumpy(n),V=s.positions.length/3,rows=new Float32Array(V*12).fill(1);for(let i=0;i<V;i++){rows.set(s.positions.subarray(i*3,i*3+3),i*12);rows.set(s.normals.subarray(i*3,i*3+3),i*12+3);rows.set(s.uvs.subarray(i*2,i*2+2),i*12+6);}
    const full=path.join(work,'full.bin'),dense=path.join(work,'dense.bin');await fs.writeFile(full,Buffer.concat([Buffer.from(Uint32Array.of(V,s.indices.length).buffer),Buffer.from(rows.buffer),Buffer.from(s.indices.buffer)]));await fs.writeFile(dense,encodeDenseMesh(buildDenseMesh(s)));
    try{const done=await exec(binary,['dense.bin','full.bin','.',...extra],{cwd:work,env,windowsHide:true,timeout:120000,maxBuffer:1<<24});return JSON.parse(done.stdout.trim().split('\n').pop());}finally{await fs.rm(full);await fs.rm(dense);}};
  const report=await run(700),checked=await run(150,'validation');results.gpu=report;
  assert.equal(checked.validationErrors,0);results.debugLayer=checked.debugLayer;
  for(const r of report.sweep){assert.equal(r.leaks,0,'background seen through the mesh at distance '+r.distance);assert.ok(r.extra<=4&&r.settled<=6,'picture '+JSON.stringify(r));}
  assert.equal(report.popping.leaks,0);assert.ok(report.popping.extraChangeRms<2,JSON.stringify(report.popping));assert.equal(report.flight.leaks,0);assert.equal(report.occlusion.revealLeaks,0);assert.ok(report.shadow.seen<=6,JSON.stringify(report.shadow));
  assert.ok(report.sweep.at(-1).triangles<report.sourceTriangles/30);assert.ok(report.occlusion.trianglesBehindWall<report.sourceTriangles/50);
}
// ---- model, editor session, player and package ----
if(!process.argv.includes('--no-player')){
  const engine=path.join(root,'dist/HBEngineNative'),player=path.join(engine,'HBNativePlayer.exe');await fs.access(player).catch(()=>{throw Error('npm run desktop:build를 먼저 실행하세요.');});
  const {createProject}=await import('./project-manifest.mjs'),{nativeEditorSession}=await import('./native-editor-session.mjs'),{makeSceneComponent}=await import('../prototype/scene-components.js'),{lightmapGeometryRevision}=await import('../prototype/lightmap-rendering.js'),{encodeLightmapPixels,createLightmapAsset,lightmapHalf}=await import('../prototype/lightmap-assets.js');
  const record=await createProject('Dense',path.join(work,'Game'),'3d'),model='Assets/Rock.glb',size=[960,540];
  // Two materials: the parts are separate meshes that share a border around the middle.
  const s=bumpy(500),half=s.indices.length/2,parts=[],views=[],accessors=[];const push=(array,type,componentType,target,extra)=>{const b=Buffer.from(array.buffer,array.byteOffset,array.byteLength),offset=parts.reduce((n,p)=>n+p.length,0);parts.push(b);views.push({buffer:0,byteOffset:offset,byteLength:b.length,target});accessors.push({bufferView:views.length-1,componentType,count:array.length/({SCALAR:1,VEC2:2,VEC3:3})[type],type,...extra});return accessors.length-1;};
  const POSITION=push(s.positions,'VEC3',5126,34962,{min:[-1.1,-1.1,-1.1],max:[1.1,1.1,1.1]}),NORMAL=push(s.normals,'VEC3',5126,34962),TEXCOORD_0=push(s.uvs,'VEC2',5126,34962),TEXCOORD_1=push(s.uvs,'VEC2',5126,34962),attributes={POSITION,NORMAL,TEXCOORD_0,TEXCOORD_1};
  const gltf={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0,name:'Rock'}],meshes:[{name:'Rock',primitives:[0,1].map(i=>({attributes,indices:push(s.indices.subarray(i*half,(i+1)*half),'SCALAR',5125,34963),material:i}))}],materials:[[.85,.5,.3,1],[.3,.5,.85,1]].map((baseColorFactor,i)=>({name:'M'+i,pbrMetallicRoughness:{baseColorFactor,metallicFactor:0,roughnessFactor:.8}})),bufferViews:views,accessors,buffers:[]};
  const binary=Buffer.concat(parts);gltf.buffers.push({byteLength:binary.length});const text=Buffer.from(JSON.stringify(gltf)),json=Buffer.concat([text,Buffer.alloc((4-text.length%4)%4,32)]),head=Buffer.alloc(20),tail=Buffer.alloc(8);head.writeUInt32LE(0x46546c67,0);head.writeUInt32LE(2,4);head.writeUInt32LE(28+json.length+binary.length,8);head.writeUInt32LE(json.length,12);head.writeUInt32LE(0x4e4f534a,16);tail.writeUInt32LE(binary.length,0);tail.writeUInt32LE(0x004e4942,4);
  await fs.writeFile(await record.project.resolve(model,true,false),Buffer.concat([head,json,tail,binary]));
  const session=nativeEditorSession(null);await session('project.open',{file:record.file});
  const scenePath=record.manifest.startupScene,read=async()=>JSON.parse(await fs.readFile(await record.project.resolve(scenePath),'utf8')),scene=await read();
  const camera=scene.objects.find(o=>o.kind==='camera')||(()=>{throw Error('camera');})();
  scene.objects=scene.objects.filter(o=>o===camera||/light|sun/i.test(o.kind)||o.components?.some(c=>/Light/.test(c.type)));scene.objects.push({id:'rock',name:'Rock',kind:'empty',position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],visible:true,components:[makeSceneComponent('MeshRenderer',{mesh:model})]});await fs.writeFile(await record.project.resolve(scenePath),JSON.stringify(scene));
  const env={...process.env,HB_FIXED_DELTA:String(1/60),HB_USER_DATA_DIR:path.join(work,'UserData')};
  const picture=async(name,distance)=>{const report=path.join(work,name+'.json'),profile=path.join(work,'Profile');await fs.mkdir(profile,{recursive:true});
    await exec(player,['--hidden','--silent','--uncapped','--frames','70','--report',report,'--package',engine,'--editor-project',record.file,'--editor-profile',profile,'--editor-size',size.join('x'),'--editor-simulate',[distance*.4,distance*.3,distance*.86,0,0,0].join(',')],{windowsHide:true,timeout:90000,env,maxBuffer:1<<24});
    const stats=JSON.parse(await fs.readFile(report,'utf8'));await save(name,await fs.readFile(report+'.rgba'));return {pixels:await fs.readFile(report+'.rgba'),dense:stats.renderer.dense,gpuMs:stats.renderer.gpuTimeMs};};
  const save=async(name,rgba)=>{const {encodePng}=await import('./png-encode.mjs');await fs.writeFile(path.join(work,name+'.png'),encodePng(size[0],size[1],rgba));};
  // seen: difference of 4x4 averages (what an eye notices), holes: pixels that differ a lot from every neighbour of the plain picture.
  const compare=(a,b)=>{let sum=0,blocks=0,holes=0;const [w,h]=size,at=(p,x,y,k)=>p[(y*w+x)*4+k];for(let y=0;y+4<=h;y+=4)for(let x=0;x+4<=w;x+=4){for(let k=0;k<3;k++){let d=0;for(let j=0;j<4;j++)for(let i=0;i<4;i++)d+=at(a,x+i,y+j,k)-at(b,x+i,y+j,k);sum+=(d/16)**2;}blocks+=3;}
    for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){let best=1e9;for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++)best=Math.min(best,Math.max(...[0,1,2].map(k=>Math.abs(at(a,x,y,k)-at(b,x+i,y+j,k)))));if(best>70)holes++;}return {seen:Math.sqrt(sum/blocks),holes};};
  const distances=[1.7,4,14],plain=[];for(const d of distances)plain.push(await picture('plain-'+d,d));const rays=async on=>{const now=await read();now.runtime={...now.runtime,rayTracedShadows:on,rayTracedReflections:on,rayTracedGI:on};await fs.writeFile(await record.project.resolve(scenePath),JSON.stringify(now));};
  await rays(true);const plainRays=await picture('plain-rays',1.7);await rays(false);assert.equal(plain[0].dense??null,null);
  let state=await session('mesh.dense',{path:model,enabled:true});assert.equal(state.enabled,true);assert.equal(state.building.length+state.meshes[model].filter(r=>r.state==='ready').length,2);
  assert.equal(JSON.parse(await fs.readFile(await record.project.resolve(model+'.import.json'),'utf8')).settings.denseMesh,true,'saved');
  for(let i=0;state.building.length;i++){assert.ok(i<1200);await wait(100);state=await session('mesh.dense',{path:model});}
  assert.ok(state.meshes[model].every(r=>r.state==='ready'),JSON.stringify(state.meshes));
  // The lightmap was baked for the plain mesh; the dense one keeps it.
  const {loadHeadlessModel}=await import('./headless-model.mjs'),full=(await loadHeadlessModel(record.project,model,{geometry:true,loadTexture:async()=>new THREE.Texture(),dense:false})).object;
  results.player=[];for(const [i,d] of distances.entries()){const dense=await picture('dense-'+d,d),c=compare(dense.pixels,plain[i].pixels);assert.ok(dense.dense,'dense stats');assert.equal(dense.dense.sourceTriangles,500000);results.player.push({distance:d,...c,triangles:dense.dense.drawnTriangles,clusters:dense.dense.drawnClusters,gpuMs:dense.gpuMs,plainGpuMs:plain[i].gpuMs});}
  for(const r of results.player){assert.ok(r.seen<=6&&r.holes===0,JSON.stringify(results.player));assert.ok(r.triangles>0&&r.triangles<500000);}assert.ok(results.player[2].triangles<500000/10);
  // Hardware rays hit the light stand-in; the drawn clusters must not shadow or mirror themselves because of it.
  await rays(true);{const dense=await picture('dense-rays',1.7);results.rays=compare(dense.pixels,plainRays.pixels);assert.ok(dense.dense&&results.rays.seen<=8,JSON.stringify(results.rays));}await rays(false);
  // Lightmap: green on the upper half, red on the lower, light added by the map only.
  const lit=structuredClone(await read()),pixels=new Uint16Array(64*64*4);for(let y=0;y<64;y++)for(let x=0;x<64;x++)pixels.set([y<32?0:lightmapHalf(3),y<32?lightmapHalf(3):0,0,lightmapHalf(1)],(y*64+x)*4);
  const {lightmapMeshes}=await import('../prototype/lightmap-rendering.js'),holder=new THREE.Group(),asset=createLightmapAsset('LM_Rock');holder.add(full);holder.updateMatrixWorld(true);asset.maps.push({key:'page_0',width:64,height:64,encoding:'rgba16f-gzip',pixels:await encodeLightmapPixels(pixels)});
  results.keys=lightmapMeshes(holder,'rock').map(r=>r.key);for(const row of lightmapMeshes(holder,'rock'))asset.bindings.push({key:row.key,geometrySHA256:await lightmapGeometryRevision(row.mesh),page:0,scaleOffset:[1,1,0,0]});
  await record.project.mkdir('Assets/Lighting');await record.project.write('Assets/Lighting/LM_Rock.hblightmap.json',JSON.stringify(asset));lit.objects.find(o=>o.id==='rock').components[0].properties.lightmap='Assets/Lighting/LM_Rock.hblightmap.json';await fs.writeFile(await record.project.resolve(scenePath),JSON.stringify(lit));
  const mapped=await picture('lightmap',4),count=k=>{let n=0;for(let i=0;i<mapped.pixels.length;i+=4)if(mapped.pixels[i+k]>plain[1].pixels[i+k]+40&&mapped.pixels[i+1-k]<plain[1].pixels[i+1-k]+40)n++;return n;};results.lightmap={red:count(0),green:count(1),triangles:mapped.dense.drawnTriangles};assert.ok(results.lightmap.red>2000&&results.lightmap.green>2000,JSON.stringify(results.lightmap));
  // Package: the cluster files travel with the game, which draws them without building.
  const {buildGame}=await import('./build-game.mjs'),{defaultBuildProfile}=await import('../prototype/build-profile.js'),{readProjectManifest}=await import('./project-manifest.mjs');const built=await buildGame(await readProjectManifest(record.file),{...defaultBuildProfile(record.manifest),configuration:'development',width:size[0],height:size[1],framePacing:'fixed'});
  const report=path.join(work,'package.json');await exec(built.executable,['--hidden','--silent','--frames','60','--report',report],{windowsHide:true,timeout:90000,env:{...env,HB_NATIVE_TEST_STATE:path.join(work,'State'),TEMP:work,TMP:work}});const game=JSON.parse(await fs.readFile(report,'utf8'));await save('package',await fs.readFile(report+'.rgba'));
  assert.equal(game.renderer.dense?.sourceTriangles,500000,'package draws the clusters');results.package={triangles:game.renderer.dense.drawnTriangles,files:built.report?.denseMeshes?.files??built.denseMeshes?.files};
}
await fs.writeFile(path.join(work,'acceptance.json'),JSON.stringify(results,null,1));console.log(JSON.stringify({passed:true,work,...results}));
