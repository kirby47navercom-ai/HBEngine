// Dense mesh files: content-keyed cache, one background build at a time, the load hook and package cooking.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {Worker} from 'node:worker_threads';
import {BufferAttribute,BufferGeometry,Box3,Sphere,Texture,Vector3} from 'three';
import {denseMeshVersion,denseMinimumTriangles,denseMaximumTriangles,readDenseHeader} from './dense-mesh-core.mjs';
import {fileContent} from './build-content.mjs';
import {pruneCookCache} from './cook-cache.mjs';
import {worldBufferGeometry} from '../prototype/world-rendering.js';
import {lightmapGeometryParts} from '../prototype/lightmap-rendering.js';
import {denseMeshSource} from '../prototype/dense-mesh-source.js';

export const denseCookDirectory='__HBGenerated/dense';
const folderName='Library/DenseMeshes',cacheBudget=4*1024**3,plainTriangles=2_000_000,plainVertices=1_200_000,checksum=64,sha=bytes=>createHash('sha256').update(bytes).digest('hex');
let generator;const generatorHash=()=>generator??=fs.readFile(new URL('./dense-mesh-core.mjs',import.meta.url)).then(sha);

// Reason a mesh stays plain, or null.
export function denseMeshRefusal(node){
 const g=node.geometry,p=g?.attributes?.position;if(!p)return '삼각형 메시가 아니에요.';
 if(node.isSkinnedMesh||Object.values(g.morphAttributes||{}).some(a=>a.length))return '뼈대나 모프가 있는 메시는 고밀도 메시로 만들 수 없어요.';
 const count=g.index?.count??p.count;if(count%3||g.drawRange.start!==0||Number.isFinite(g.drawRange.count)&&g.drawRange.count<count)return '삼각형 목록이 아닌 메시예요.';
 if(count/3<denseMinimumTriangles)return '삼각형이 '+denseMinimumTriangles.toLocaleString('en-US')+'개보다 적어 그대로 그려요.';
 if(count/3>denseMaximumTriangles)return '고밀도 메시는 삼각형 '+denseMaximumTriangles.toLocaleString('en-US')+'개까지 만들 수 있어요. 메시를 여러 부분으로 나눠 주세요.';
 return null;
}
// Positions two meshes with the same parent and place both use, e.g. the parts of one glTF mesh with several materials.
// Equal hashes of different positions only pin a vertex too many.
const seams=new WeakMap(),bits=new Float32Array(3),words=new Uint32Array(bits.buffer);
const positionKey=(p,i)=>{for(let k=0;k<3;k++)bits[k]=p.getComponent(i,k)+0;let a=words[0]^0x9e3779b9,b=words[1];a=Math.imul(a^b,0x85ebca6b);a^=a>>>15;a=Math.imul(a^words[2],0xc2b2ae35);b=Math.imul(b^words[2]^a>>>13,0x27d4eb2f);return (a>>>0)*2097152+(b>>>11);};
// Parts of one model often share the whole vertex buffer; only the vertices their triangles use count.
const drawnVertices=g=>{const n=g.attributes.position.count,out=new Uint8Array(n);if(!g.index)return out.fill(1);for(const i of g.index.array)out[i]=1;return out;};
function pinnedVertices(node){
 const parent=node.parent;if(!parent||parent.children.filter(n=>n.isMesh).length<2)return null;
 let shared=seams.get(parent);if(!shared){shared=new Map();seams.set(parent,shared);const rows=parent.children.filter(n=>n.isMesh&&n.geometry.attributes.position);
  for(const [at,n] of rows.entries()){n.updateMatrix();const place=n.matrix.elements.join(),p=n.geometry.attributes.position,used=drawnVertices(n.geometry);if(!shared.has(place))shared.set(place,new Map());const table=shared.get(place);for(let i=0;i<p.count;i++){if(!used[i])continue;const key=positionKey(p,i),known=table.get(key);if(known===undefined)table.set(key,at);else if(known!==at)table.set(key,-1);}}}
 const table=shared.get(node.matrix.elements.join()),p=node.geometry.attributes.position,out=new Uint8Array(p.count);let any=false;for(let i=0;i<p.count;i++)if(table?.get(positionKey(p,i))===-1){out[i]=1;any=true;}return any?out:null;
}
export function denseMeshInput(node){
 const g=node.geometry,read=(a,width,fill=0)=>{if(!a)return null;if(!a.isInterleavedBufferAttribute&&a.itemSize===width&&a.array instanceof Float32Array&&a.array.length===a.count*width)return a.array.slice();const out=new Float32Array(a.count*width);for(let i=0;i<a.count;i++)for(let k=0;k<width;k++)out[i*width+k]=k<a.itemSize?a.getComponent(i,k):fill;return out;},a=g.attributes;
 const indices=g.index?Uint32Array.from(g.index.array):Uint32Array.from({length:a.position.count},(_,i)=>i);
 return {positions:read(a.position,3),normals:read(a.normal,3),uvs:read(a.uv,2),uvs1:read(a.uv1,2),colors:read(a.color,4,1),indices,pinned:pinnedVertices(node),groups:Array.isArray(node.material)?g.groups.map(({start,count,materialIndex=0})=>({start,count,materialIndex})):null};
}
export async function denseMeshKey(input){
 const hash=createHash('sha256').update(JSON.stringify([denseMeshVersion,await generatorHash(),input.groups]));
 for(const name of ['positions','normals','uvs','uvs1','colors','indices','pinned']){const a=input[name];hash.update(name+':'+(a?a.length:'-')+';');if(a)hash.update(new Uint8Array(a.buffer,a.byteOffset,a.byteLength));}return hash.digest('hex');
}
async function cachedFile(project,key){
 let file;try{file=await project.resolve(folderName+'/'+key+'.bin',true,false);const stored=await fs.readFile(file),bytes=stored.subarray(checksum);if(stored.length<checksum||stored.toString('latin1',0,checksum)!==sha(bytes))return null;const header=readDenseHeader(bytes);await fs.utimes(file,new Date(),new Date()).catch(()=>{});return {file,bytes,header};}
 catch(error){if(error.code==='ENOENT'||!error.code)return null;throw error;}
}
async function publish(project,key,bytes){
 const folder=await project.resolve(folderName,true,false);await fs.mkdir(folder,{recursive:true});const file=path.join(folder,key+'.bin'),temp=file+'.'+randomUUID()+'.tmp';
 try{await fs.writeFile(temp,Buffer.concat([Buffer.from(sha(bytes),'latin1'),bytes]),{flag:'wx'});await fs.rename(temp,file);}finally{await fs.unlink(temp).catch(()=>{});}await pruneCookCache(folder,cacheBudget);return file;
}
// Runs one build in its own thread. signal stops it at once; nothing is written then.
export function buildDenseBytes(input,{signal,progress=()=>{}}={}){
 return new Promise((resolve,reject)=>{
  if(signal?.aborted)return reject(signal.reason);const worker=new Worker(new URL('./dense-mesh-thread.mjs',import.meta.url),{workerData:{source:input},execArgv:[],transferList:Object.values(input).filter(ArrayBuffer.isView).map(a=>a.buffer)});
  const stop=()=>{void worker.terminate();reject(signal.reason);};signal?.addEventListener('abort',stop,{once:true});const done=(action,value)=>{signal?.removeEventListener('abort',stop);action(value);void worker.terminate();};
  worker.on('message',m=>{if(m.progress!==undefined)progress(m.progress);else if(m.error)done(reject,Error(m.error));else done(resolve,Buffer.from(m.bytes.buffer));});worker.on('error',error=>done(reject,error));worker.on('exit',()=>done(reject,Error('고밀도 메시 만들기가 중간에 끝났어요. 메모리를 비우고 다시 시도하세요.')));
 });
}
// Shown until the clusters exist when the plain mesh is too big to send: vertices snapped to a grid of 160 cells.
function roughMesh(input){
 const p=input.positions,count=p.length/3,low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity],cells=160;for(let i=0;i<p.length;i++){low[i%3]=Math.min(low[i%3],p[i]);high[i%3]=Math.max(high[i%3],p[i]);}
 const size=Math.max(...high.map((v,k)=>v-low[k]))/(cells-1)||1,first=new Int32Array(cells**3).fill(-1),chosen=new Uint32Array(count);
 for(let v=0;v<count;v++){let cell=0;for(let k=0;k<3;k++)cell=cell*cells+Math.round((p[v*3+k]-low[k])/size);if(first[cell]<0)first[cell]=v;chosen[v]=first[cell];}
 const used=new Map(),indices=[],groups=[];for(const group of input.groups||[{start:0,count:input.indices.length,materialIndex:0}]){const start=indices.length;for(let i=group.start;i<group.start+group.count;i+=3){const t=[0,1,2].map(k=>chosen[input.indices[i+k]]);if(t[0]===t[1]||t[1]===t[2]||t[0]===t[2])continue;for(const v of t){if(!used.has(v))used.set(v,used.size);indices.push(used.get(v));}}groups.push({start,count:indices.length-start,materialIndex:group.materialIndex});}
 const g=new BufferGeometry(),keep=[...used.keys()];for(const [name,key,width] of [['position','positions',3],['normal','normals',3],['uv','uvs',2],['uv1','uvs1',2],['color','colors',4]])if(input[key])g.setAttribute(name,new BufferAttribute(Float32Array.from({length:keep.length*width},(_,i)=>input[key][keep[Math.floor(i/width)]*width+i%width]),width));
 g.setIndex(new BufferAttribute(Uint32Array.from(indices),1));if(input.groups)for(const r of groups)g.addGroup(r.start,r.count,r.materialIndex);g.computeBoundingBox();g.computeBoundingSphere();return g;
}
function standIn(header,dense){
 const {info,read}=header,g=new BufferGeometry(),set=(name,section,width)=>{const a=read(section,Float32Array);if(a)g.setAttribute(name,new BufferAttribute(a,width));};
 set('position','fallbackPositions',3);set('normal','fallbackNormals',3);set('uv','fallbackUVs',2);set('uv1','fallbackUVs1',2);set('color','fallbackColors',4);g.setIndex(new BufferAttribute(read('fallbackIndices',Uint32Array),1));
 for(const r of info.fallback.groups)g.addGroup(r.start,r.count,r.materialIndex);
 // Culling uses the full mesh's bounds, not the stand-in's.
 g.boundingBox=new Box3(new Vector3(...info.min),new Vector3(...info.max));g.boundingSphere=g.boundingBox.getBoundingSphere(new Sphere());
 g.userData.hbDense={...dense,sourceTriangles:info.sourceTriangles,clusters:info.clusterCount,fallbackTriangles:info.fallback.triangles,fallbackError:info.fallback.error};return g;
}
const meshesOf=root=>{const out=[];root.traverse(n=>{if(n.isMesh&&!n.isInstancedMesh)out.push(n);});return out;};

// Loads a model marked denseMesh only to hand its geometry to `visit`, whatever its format.
export async function loadDenseModel(project,name,visit,readBytes=async file=>{const r=await project.read(file);return r.bytes??fs.readFile(r.file);}){
 if(/\.(gltf|glb)$/i.test(name)){const {loadHeadlessModel,disposeHeadlessModel}=await import('./headless-model.mjs');disposeHeadlessModel((await loadHeadlessModel(project,name,{geometry:true,loadTexture:async()=>new Texture(),dense:visit})).object);return;}
 const [{installNativeAssets},{loadModel}]=await Promise.all([import('./native-game-platform.mjs'),import('../prototype/engine-services.js')]),before=denseMeshSource.apply;
 const assets=installNativeAssets({url:file=>'hbasset:'+encodeURIComponent(file),manifest:{width:1,height:1},readBytes});denseMeshSource.apply=visit;
 try{await loadModel(name);}finally{denseMeshSource.apply=before;assets.restore();}
}

export class DenseMeshes {
 // epoch rises when a build finished: loaded scenes that wait for it load again.
 constructor(){this.jobs=new Map();this.meshes=new Map();this.stopped=new Set();this.failed=new Map();this.epoch=0;this.serial=0;this.running=null;this.drawn=null;}
 // Replaces the geometry of every fitting mesh under root. Missing files start a background build when `build` is set.
 async apply(project,root,name,{build=false}={}){
  const resources=root.userData.headlessResources,seen=new Map(),rows=[];
  for(const node of meshesOf(root)){
   if(node.geometry.userData.hbDense)continue;const old=node.geometry;let next=seen.get(old);
   if(next===undefined){next=null;const triangles=Math.floor((old.index?.count??old.attributes.position?.count??0)/3),refused=denseMeshRefusal(node);
    if(refused)rows.push({mesh:node.name,triangles,state:'plain',reason:refused});
    else{const input=denseMeshInput(node),key=await denseMeshKey(input),found=await this.find(project,key);
     if(found){next=standIn(found.header,{id:key,...found.source});if(old.attributes.uv1)next.userData.hbLightmapParts=await lightmapGeometryParts(old);rows.push({mesh:node.name,triangles,state:'ready',key,clusters:found.header.info.clusterCount,levels:found.header.info.levels,bytes:found.size});}
     else{if(triangles>plainTriangles||input.positions.length/3>plainVertices){next=roughMesh(input);if(old.attributes.uv1)next.userData.hbLightmapParts=await lightmapGeometryParts(old);}if(build)this.start(project,key,input,name,triangles);const job=this.jobs.get(key);rows.push({mesh:node.name,triangles,key,state:job?'building':this.failed.has(key)?'error':this.stopped.has(key)?'canceled':'missing',reason:this.failed.get(key)||(job?undefined:this.stopped.has(key)?'고밀도 메시 만들기를 취소했어요. 설정을 다시 저장하면 새로 만들어요.':'고밀도 메시를 아직 만들지 않아 원본 삼각형을 모두 그려요. 편집기에서 만드세요.')});}}
    seen.set(old,next);}
   if(next){node.geometry=next;resources?.add(next);}
  }
  for(const [old,next] of seen)if(next&&!meshesOf(root).some(n=>n.geometry===old)){resources?.delete(old);old.dispose();}
  this.meshes.set(name,rows);return rows;
 }
 async find(project,key){
  const packed=await project.read(denseCookDirectory+'/'+key+'.bin').catch(()=>null);
  if(packed){const bytes=Buffer.from(packed.bytes??(packed.readBytes?await packed.readBytes():await fs.readFile(packed.file)));return {header:readDenseHeader(bytes.subarray(checksum)),size:bytes.length,source:{bytes,skip:checksum}};}
  const stored=await cachedFile(project,key);return stored&&{header:stored.header,size:stored.bytes.length,source:{file:stored.file,skip:checksum}};
 }
 start(project,key,input,name,triangles){
  if(this.jobs.has(key)||this.stopped.has(key)||this.failed.has(key))return;
  this.jobs.set(key,{key,path:name,triangles,progress:0,control:new AbortController(),project,input});void this.next();
 }
 // One at a time: a build of several million triangles peaked at 0.85 GB (4 M) and 1.4 GB (8 M) in the builder.
 async next(){
  if(this.running)return;const job=[...this.jobs.values()][0];if(!job)return;this.running=job;this.lastError='';const began=performance.now(),input=job.input;job.input=null;
  try{const bytes=await buildDenseBytes(input,{signal:job.control.signal,progress:p=>{job.progress=p;}});job.control.signal.throwIfAborted();await publish(job.project,job.key,bytes);this.fresh=true;this.last={path:job.path,triangles:job.triangles,bytes:bytes.length,milliseconds:Math.round(performance.now()-began)};}
  catch(error){if(job.control.signal.aborted)this.stopped.add(job.key);else{this.failed.set(job.key,error.message);this.lastError=error.message;}}
  finally{this.jobs.delete(job.key);this.running=null;if(!job.control.signal.aborted)this.serial++;if(!this.jobs.size&&this.fresh){this.fresh=false;this.epoch++;}void this.next();}
 }
 cancel(name){let count=0;for(const job of [...this.jobs.values()])if(!name||job.path===name){count++;this.stopped.add(job.key);if(job===this.running)job.control.abort(Error('고밀도 메시 만들기를 취소했어요.'));else this.jobs.delete(job.key);}return count;}
 // Forget earlier cancels and failures so the next load builds again.
 retry(){this.stopped.clear();this.failed.clear();this.epoch++;}
 // Short state for the editor's status bar; serial rises when a build ends.
 summary(){const job=this.running;return {building:job?{name:job.path.split('/').at(-1),progress:job.progress,left:this.jobs.size}:null,serial:this.serial,error:this.lastError||''};}
 // Rows are written when a model loads; a build may have ended since then.
 status(name){const now=r=>r.state!=='building'||this.jobs.has(r.key)?r:this.failed.has(r.key)?{...r,state:'error',reason:this.failed.get(r.key)}:{...r,state:this.stopped.has(r.key)?'canceled':'ready'};const row=j=>({path:j.path,triangles:j.triangles,progress:j.progress,running:j===this.running});return {building:[...this.jobs.values()].map(row),last:this.last||null,drawn:this.drawn||null,meshes:Object.fromEntries([...this.meshes].filter(([key])=>!name||key===name).map(([key,rows])=>[key,rows.map(now)]))};}
}
export const denseMeshes=new DenseMeshes();

// Packages carry finished cluster files, so a game never builds them.
export async function cookDenseMeshes(project,content,{signal}={}){
 const report={files:0,built:0,bytes:0,plain:[]},done=new Set();
 async function node(mesh,name){
  const refused=denseMeshRefusal(mesh);if(refused){report.plain.push({path:name,mesh:mesh.name,reason:refused});return;}
  const input=denseMeshInput(mesh),key=await denseMeshKey(input);if(done.has(key))return;done.add(key);let file=(await cachedFile(project,key))?.file;
  if(!file){file=await publish(project,key,await buildDenseBytes(input,{signal}));report.built++;}
  const bytes=await fileContent(file,{signal});content.set(denseCookDirectory+'/'+key+'.bin',bytes);report.files++;report.bytes+=bytes.length;
 }
 for(const [name,bytes] of [...content]){
  signal?.throwIfAborted();
  if(name.endsWith('.hbmesh.json')){if(!bytes.includes('"denseMesh"'))continue;const data=JSON.parse(bytes.toString('utf8'));if(data.denseMesh){const g=worldBufferGeometry(data);await node({geometry:g,material:null,name:data.name||name},name);g.dispose();}continue;}
  if(!name.endsWith('.import.json')||!bytes.includes('"denseMesh"'))continue;const metadata=JSON.parse(bytes.toString('utf8'));if(!metadata.settings?.denseMesh||!content.has(metadata.source))continue;const source=metadata.source;
  await loadDenseModel(project,source,async root=>{for(const m of meshesOf(root))await node(m,source);});
 }
 return report;
}
