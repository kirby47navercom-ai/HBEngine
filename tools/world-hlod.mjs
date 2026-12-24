// HLOD: far cells of a partitioned level are drawn as one merged, simplified mesh with one vertex-colour material.
// Built from the saved level in a thread, cached by content (Library/WorldHlod), carried by packages.
// Two sizes: one stand-in per cell, and one per block of 4 x 4 cells for the distance.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {deflateRawSync,inflateRawSync} from 'node:zlib';
import {Worker} from 'node:worker_threads';
import * as THREE from 'three';
import {loadImage,createCanvas} from '@napi-rs/canvas';
import {buildDenseMesh,denseCut,denseFallback} from './dense-mesh-core.mjs';
import {divideLevel} from './world-cells.mjs';
import {decodeStandIn,hlodCookDirectory,hlodFolder,hlodIndexName,hlodVersion} from './world-hlod-files.mjs';
import {projectBytes} from './project-bytes.mjs';
import {assetReferences} from './project-service.mjs';
import {readProjectManifest} from './project-manifest.mjs';
import {loadHeadlessModel} from './headless-model.mjs';
import {installNativeAssets} from './native-game-platform.mjs';
import {pruneCookCache} from './cook-cache.mjs';
import {scenePrimitives} from '../prototype/scene-primitives.js';
import {sceneRendering} from '../prototype/scene-rendering.js';
import {defaultSurface} from '../prototype/model.js';
import {enabledComponent,objectComponents} from '../prototype/scene-components.js';
import {evaluateMaterial} from '../prototype/material-runtime.js';
import {sceneMatrixCache,sceneWorldMatrix} from '../prototype/scene-runtime.js';
import {partitionSettings} from '../prototype/partition-settings.js';

export const blockCells=4;
const cellTriangles=6000,blockTriangles=20000,sourceTriangles=200000,budget=2*1024**3,sha=v=>createHash('sha256').update(v).digest('hex');

// The file is read in world-hlod-files.mjs.
function encodeStandIn(g,center){
  const n=g.positions.length/3,small=n<65536,index=small?Uint16Array.from(g.indices):Uint32Array.from(g.indices),normals=Int8Array.from(g.normals,v=>Math.round(Math.max(-1,Math.min(1,v))*127)),colors=new Uint8Array(n*3);
  for(let i=0;i<n;i++)for(let k=0;k<3;k++)colors[i*3+k]=Math.round(Math.max(0,Math.min(1,g.colors[i*4+k]))**(1/2.2)*255);
  const parts=[g.positions,index,normals,colors].map(a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength)),head=Buffer.from(JSON.stringify({version:hlodVersion,vertices:n,indices:index.length,small,center})),size=Buffer.alloc(4);size.writeUInt32LE(head.length);return deflateRawSync(Buffer.concat([size,head,...parts]),{level:6});
}
// ---- what stands in a cell ----
// Moving, scripted, animated and hidden objects have no stand-in; neither has anything too small to see from there.
const drawn=o=>o.visible!==false&&!o.blueprintAsset&&!objectComponents(o).some(c=>c.properties?.enabled!==false&&(/^(Rigidbody|Character|RaycastVehicle|Cloth|SkinnedMesh|Animator|WaterBody|ParticleSystem|VisualEffect)/.test(c.type)||c.type==='MeshRenderer'&&c.properties?.visible===false));
async function sceneSource({project,data,split,readAsset}){
  const averages=new WeakMap(),white=[1,1,1,1],linear=v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
  const average=async bytes=>{const image=await loadImage(bytes),size=16,canvas=createCanvas(size,size),g=canvas.getContext('2d');g.drawImage(image,0,0,size,size);const d=g.getImageData(0,0,size,size).data,sum=[0,0,0];let w=0;for(let i=0;i<d.length;i+=4){const a=d[i+3]/255;w+=a;for(let k=0;k<3;k++)sum[k]+=linear(d[i+k]/255)*a;}return w>0?[...sum.map(v=>v/w),1]:white;};
  const texture=async bytes=>{const out=new THREE.DataTexture(new Uint8Array([255,255,255,255]),1,1);averages.set(out.source,await average(bytes).catch(()=>white));return out;};
  const byPath=new Map(),pathAverage=name=>{if(!byPath.has(name))byPath.set(name,projectBytes(project,name).then(average).catch(()=>white));return byPath.get(name);};
  const primitives=scenePrimitives(data.surface||defaultSurface),groups=new Map(),models=new Map();
  // Every use of a model shares one parsed copy; stand-ins only read it.
  const model=name=>{if(!models.has(name))models.set(name,loadHeadlessModel(project,name,{geometry:true,loadTexture:texture,dense:null}));return models.get(name);};
  const visual=sceneRendering({read:readAsset,fileUrl:name=>'hbasset:'+encodeURIComponent(name),loadTexture:async name=>texture(await projectBytes(project,name)),loadModel:async name=>{const m=await model(name);return {object:m.object.clone(true),animations:[]};},current:id=>groups.get(id),all:()=>[...groups.values()],editor:true,error:()=>{}});
  const cache=sceneMatrixCache(split.objects),color=new THREE.Color();
  const paint=async(material,group)=>{
    const node=material?.userData?.hbMaterial&&group.userData.materialData;
    if(node){const known=new Map(),wanted=new Set(),read=(name)=>{wanted.add(name);return known.get(name)||white;};const pathOf=v=>typeof v==='string'?v:v?.texture||v?.path||v?.asset||'';let s;try{evaluateMaterial(node,{uv:[.5,.5],sampleTexture:v=>read(pathOf(v))});for(const name of wanted)if(name)known.set(name,await pathAverage(name));s=evaluateMaterial(node,{uv:[.5,.5],sampleTexture:v=>read(pathOf(v)),linearColors:true});}catch{return [.5,.5,.5];}return Array.isArray(s.color)?s.color.slice(0,3):color.set(s.color).toArray();}
    const base=material?.color?.toArray()||[1,1,1],map=material?.map&&averages.get(material.map.source)||white;return base.map((v,k)=>v*map[k]);};
  return {
    dispose(){for(const g of groups.values())visual.dispose(g);primitives.dispose();},
    // Triangles of the rows in world space, relative to center.
    async merge(rows,center,minimum){
      const pos=[],nor=[],col=[],idx=[],parts=[],v=new THREE.Vector3(),n=new THREE.Vector3(),m=new THREE.Matrix4(),normalMatrix=new THREE.Matrix3(),sphere=new THREE.Sphere(),instance=new THREE.Matrix4(),tint=new THREE.Color();
      for(const o of rows){if(!drawn(o))continue;const mesh=enabledComponent(o,'MeshRenderer');if(!mesh&&!o.asset&&['empty','camera','light','pointLight','directionalLight','spotLight'].includes(o.kind))continue;
        const row={...o,blueprintAsset:undefined,components:o.components?.filter(c=>['Transform','MeshRenderer','MeshInstances','Spline','SplineMesh'].includes(c.type))},group=primitives.build(row);groups.set(o.id,group);group.userData.objectId=o.id;
        try{await visual.build(row,group);await group.userData.ready;group.position.set(0,0,0);group.rotation.set(0,0,0);group.scale.set(1,1,1);group.updateMatrixWorld(true);const world=sceneWorldMatrix(o,split.objects,cache).clone();world.elements[12]-=center[0];world.elements[13]-=center[1];world.elements[14]-=center[2];
          const found=[];group.traverseVisible(x=>{if(x.isMesh&&!x.isSkinnedMesh&&!x.userData.editorHelper&&x.geometry?.attributes.position)found.push(x);});
          for(const x of found){const g=x.geometry,materials=Array.isArray(x.material)?x.material:[x.material],paints=[];for(const material of materials)paints.push(material?.visible===false||material?.transparent&&material.opacity<.5?null:await paint(material,group));
            if(!g.boundingSphere)g.computeBoundingSphere();const count=g.index?g.index.count:g.attributes.position.count,ranges=Array.isArray(x.material)&&g.groups.length?g.groups:[{start:0,count,materialIndex:0}];
            for(let i=0;i<(x.isInstancedMesh?x.count:1);i++){m.multiplyMatrices(world,x.matrixWorld);if(x.isInstancedMesh){x.getMatrixAt(i,instance);m.multiply(instance);if(x.instanceColor)x.getColorAt(i,tint);}
              sphere.copy(g.boundingSphere).applyMatrix4(m);if(sphere.radius<minimum)continue;parts.push({g,m:m.clone(),ranges,paints,tint:x.isInstancedMesh&&x.instanceColor?tint.toArray():null,radius:sphere.radius,triangles:count/3});}}
        }finally{visual.dispose(group);groups.delete(o.id);}
      }
      // Too much for one cell: the biggest things first.
      parts.sort((a,b)=>b.radius-a.radius);let triangles=0;
      for(const p of parts){if(triangles&&triangles+p.triangles>sourceTriangles)break;triangles+=p.triangles;const {g,m,paints,ranges,tint:t}=p,a=g.attributes,mirror=m.determinant()<0;normalMatrix.getNormalMatrix(m);
        for(const r of ranges){const c=paints[r.materialIndex||0]||paints[0];if(!c)continue;const first=new Map(),corner=i=>{let at=first.get(i);if(at===undefined){first.set(i,at=pos.length/3);v.fromBufferAttribute(a.position,i).applyMatrix4(m);pos.push(v.x,v.y,v.z);if(a.normal)n.fromBufferAttribute(a.normal,i).applyNormalMatrix(normalMatrix);else n.set(0,1,0);nor.push(n.x,n.y,n.z);for(let k=0;k<3;k++)col.push(c[k]*(a.color?a.color.getComponent(i,k):1)*(t?t[k]:1));col.push(1);}return at;};
          const end=Math.min(r.start+r.count,g.index?g.index.count:a.position.count);for(let i=r.start;i+2<end;i+=3){const q=[0,1,2].map(k=>corner(g.index?g.index.getX(i+k):i+k));if(mirror)q.reverse();idx.push(...q);}}}
      return idx.length?{positions:Float32Array.from(pos),normals:Float32Array.from(nor),colors:Float32Array.from(col),indices:Uint32Array.from(idx)}:null;
    }
  };
}
// Vertices on the open rim of a merged mesh stay where they are, so neighbouring cells keep meeting without a gap.
function rim(g){const key=i=>g.positions[i*3]+','+g.positions[i*3+1]+','+g.positions[i*3+2],ids=new Map(),of=Array.from({length:g.positions.length/3},(_,i)=>{const k=key(i);if(!ids.has(k))ids.set(k,ids.size);return ids.get(k);}),edges=new Map();
  for(let i=0;i<g.indices.length;i+=3)for(let k=0;k<3;k++){const a=of[g.indices[i+k]],b=of[g.indices[i+(k+1)%3]],e=a<b?a+'_'+b:b+'_'+a;edges.set(e,(edges.get(e)||0)+1);}
  const open=new Set();for(const [e,n] of edges)if(n===1)for(const v of e.split('_'))open.add(+v);return Uint8Array.from(of,v=>open.has(v)?1:0);}
// As few triangles as the allowed error (metres) gives, never more than limit.
function simplify(g,limit,error,keepRim){if(g.indices.length/3<=256)return {...g,error:0};const pinned=keepRim?rim(g):null,mesh=buildDenseMesh({...g,pinned}),enough=denseCut(mesh,error).reduce((n,c)=>n+c.count/3,0);return denseFallback(mesh,Math.min(limit,Math.max(enough,1)));}

// Builds what is missing and writes the index. Same level and assets: every file is found again.
export async function buildWorldHlod(project,scenePath,data,{readText,readBytes=name=>projectBytes(project,name),progress=()=>{},signal}={}){
  const settings=partitionSettings(data.runtime);if(!settings?.hlod||data.runtime.dimension==='2d')return null;
  readText??=async name=>Buffer.from(await projectBytes(project,name)).toString('utf8').replace(/^\uFEFF/,'');const readAsset=async name=>JSON.parse(await readText(name));
  const split=await divideLevel(data,{readText,readAsset,readBytes,project}),byId=new Map(split.objects.map(o=>[o.id,o])),virtual=async name=>split.assets.has(name)?JSON.parse(inflateRawSync(split.assets.get(name))):readAsset(name);
  const folder=await project.resolve(hlodFolder,true,false);await fs.mkdir(folder,{recursive:true});const generator=sha(await fs.readFile(new URL(import.meta.url))),hashes=new Map();
  // The content of an asset and of everything it uses.
  const contentHash=(name,stack=[])=>{if(split.assets.has(name))return Promise.all([sha(split.assets.get(name)),...assetReferences(JSON.parse(inflateRawSync(split.assets.get(name))),name)].map((v,i)=>i?contentHash(v,[name]):v)).then(v=>v.join());if(stack.includes(name))return Promise.resolve('');
    if(!hashes.has(name))hashes.set(name,(async()=>{const bytes=Buffer.from(await readBytes(name)),own=sha(bytes);if(!name.endsWith('.json'))return own+(await readBytes(name+'.import.json').then(sha,()=>''));const deep=[];for(const ref of assetReferences(JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,'')),name))deep.push(await contentHash(ref,[...stack,name]));return sha(own+deep.join());})().catch(()=>'missing'));return hashes.get(name);};
  const keyOf=async(rows,extra)=>{const refs=new Set(rows.flatMap(o=>[...assetReferences(o,scenePath)])),list=[];for(const ref of [...refs].sort())list.push(await contentHash(ref));return sha(JSON.stringify([hlodVersion,generator,settings.range,data.surface||null,extra,rows.map(({id,name,...o})=>[o,o.parent?sceneWorldMatrix(byId.get(id)||{id,name,...o},split.objects).elements:0]),list]));};
  const generated=async cell=>{const rows=[];if(split.generate)for await(const made of split.generate(cell))rows.push(...made);return rows;};
  let source;const stats={cells:0,blocks:0,built:0,triangles:0,sourceTriangles:0},index={version:hlodVersion,scene:scenePath,cellSize:settings.cellSize,blockCells,cells:{},blocks:{}};
  const store=async(key,make)=>{const file=path.join(folder,key+'.bin'),meta=path.join(folder,key+'.json');try{const known=JSON.parse(await fs.readFile(meta,'utf8'));if(known.empty)return null;await fs.access(file);await Promise.all([file,meta].map(f=>fs.utimes(f,new Date(),new Date()).catch(()=>{})));return {key,...known};}catch{}
    signal?.throwIfAborted();const made=await make(),write=async(to,bytes)=>{const temp=to+'.'+randomUUID()+'.tmp';await fs.writeFile(temp,bytes);await fs.rename(temp,to);};stats.built++;if(!made){await write(meta,JSON.stringify({empty:true}));return null;}
    const info={center:made.center,min:made.min,max:made.max,triangles:made.mesh.indices.length/3,error:made.mesh.error||0};await write(file,encodeStandIn(made.mesh,made.center));await write(meta,JSON.stringify(info));return {key,...info};};
  const boundsOf=(mesh,center)=>{const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];for(let i=0;i<mesh.positions.length;i++){const k=i%3,v=mesh.positions[i]+center[k];min[k]=Math.min(min[k],v);max[k]=Math.max(max[k],v);}return {min,max};};
  const finish=(g,center,limit,error,keepRim)=>{const mesh=simplify(g,limit,error,keepRim);return {mesh,center,...boundsOf(mesh,center)};};
  const minimum=settings.range/400,blocks=new Map(),total=split.cells.length;let done=0;
  try{
    for(const cell of split.cells){signal?.throwIfAborted();progress(done++/total);if(cell.always)continue;const rows=[...cell.objects.map(id=>byId.get(id)),...await generated(cell)].filter(drawn);if(!rows.length)continue;
      const center=cell.min.map((v,i)=>Math.round((v+cell.max[i])/2)),row=await store(await keyOf(rows,center),async()=>{source??=await sceneSource({project,data,split,readAsset:virtual});const g=await source.merge(rows,center,minimum);if(!g)return null;stats.sourceTriangles+=g.indices.length/3;return finish(g,center,cellTriangles*(cell.level?2:1),settings.range/500,true);});
      if(!row)continue;stats.cells++;stats.triangles+=row.triangles;index.cells[cell.key]=row;
      if(cell.level===0&&!cell.layer&&cell.x!==undefined){const at=Math.floor(cell.x/blockCells)+'_'+Math.floor(cell.z/blockCells);if(!blocks.has(at))blocks.set(at,[]);blocks.get(at).push(cell.key);}}
    for(const [at,keys] of blocks){if(keys.length<2)continue;signal?.throwIfAborted();keys.sort();const parts=keys.map(k=>index.cells[k]);
      const row=await store(sha(JSON.stringify(['block',hlodVersion,generator,parts.map(p=>p.key)])),async()=>{const center=parts[0].center.map((_,i)=>Math.round(parts.reduce((n,p)=>n+p.center[i],0)/parts.length)),pos=[],nor=[],col=[],idx=[];
        for(const p of parts){const g=await decodeStandIn(await fs.readFile(path.join(folder,p.key+'.bin'))),base=pos.length/3;for(let i=0;i<g.positions.length;i++){pos.push(g.positions[i]+p.center[i%3]-center[i%3]);nor.push(g.normals[i]);}for(let i=0;i<g.colors.length;i+=3)col.push(g.colors[i],g.colors[i+1],g.colors[i+2],1);for(const i of g.indices)idx.push(base+i);}
        return finish({positions:Float32Array.from(pos),normals:Float32Array.from(nor),colors:Float32Array.from(col),indices:Uint32Array.from(idx)},center,blockTriangles,(settings.range+settings.cellSize*1.5)/300,false);});
      if(row){stats.blocks++;index.blocks[at]={...row,cells:keys};}}
  }finally{source?.dispose();}
  const text=JSON.stringify(index),target=path.join(folder,hlodIndexName(scenePath)),temp=target+'.'+randomUUID()+'.tmp';await fs.writeFile(temp,text);await fs.rename(temp,target);await pruneCookCache(folder,budget).catch(()=>{});progress(1);
  return {index,stats};
}
// In its own thread: reading models and merging a large level takes seconds.
export function buildWorldHlodThread(projectFile,scenes,{signal,background=false,progress=()=>{}}={}){
  return new Promise((resolve,reject)=>{if(signal?.aborted)return reject(signal.reason);const worker=new Worker(new URL('./world-hlod-thread.mjs',import.meta.url),{workerData:{projectFile,scenes},execArgv:[]});if(background)worker.unref();
    const end=(action,value)=>{signal?.removeEventListener('abort',stop);action(value);void worker.terminate();},stop=()=>end(reject,signal.reason);signal?.addEventListener('abort',stop,{once:true});
    worker.on('message',m=>{if(m.progress!==undefined)progress(m.progress,m.scene);else if(m.error)end(reject,Error(m.error));else end(resolve,m.result);});worker.on('error',error=>end(reject,error));worker.on('exit',code=>end(reject,Error('먼 셀 메시 만들기가 중간에 끝났어요(코드 '+code+').')));});
}
// The files one level needs in a package.
export async function packWorldHlod(project,content,scenes,{signal,projectFile}={}){
  const wanted=scenes.filter(name=>{const r=JSON.parse(content.get(name).toString('utf8')).runtime;return partitionSettings(r)?.hlod&&r.dimension!=='2d';});if(!wanted.length)return null;
  const results=await buildWorldHlodThread(projectFile,wanted,{signal}),folder=await project.resolve(hlodFolder,true,false),report={levels:0,cells:0,blocks:0,triangles:0,bytes:0};
  for(const {scene,stats} of results){if(!stats)continue;const index=hlodIndexName(scene),text=await fs.readFile(path.join(folder,index));content.set(hlodCookDirectory+'/'+index,text);report.levels++;report.cells+=stats.cells;report.blocks+=stats.blocks;report.triangles+=stats.triangles;
    const data=JSON.parse(text);for(const row of [...Object.values(data.cells),...Object.values(data.blocks)]){const bytes=await fs.readFile(path.join(folder,row.key+'.bin'));content.set(hlodCookDirectory+'/'+row.key+'.bin',bytes);report.bytes+=bytes.length;}}
  return report;
}
export async function hlodThreadMain({projectFile,scenes},send){
  const record=await readProjectManifest(projectFile),assets=installNativeAssets({url:name=>'hbasset:'+encodeURIComponent(name),manifest:{width:64,height:64},readBytes:name=>projectBytes(record.project,name)}),result=[];
  try{for(const scene of scenes){const data=JSON.parse(Buffer.from(await projectBytes(record.project,scene)).toString('utf8').replace(/^\uFEFF/,'')),made=await buildWorldHlod(record.project,scene,data,{progress:p=>send({progress:p,scene})});result.push({scene,stats:made?.stats||null});}}finally{assets.restore();}
  send({result});
}
