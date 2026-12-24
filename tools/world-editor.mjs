// World partition in the editor: the cells of a level for the map and for AI clients, and the part of a large level the
// viewport loads. The region is an editor choice of this session; it never changes the level and play ignores it.
import {divideLevel} from './world-cells.mjs';
import {projectBytes} from './project-bytes.mjs';
import {openWorldHlod} from './world-hlod-files.mjs';
import {placementLevel,placementOwners} from './placement.mjs';
import {boundsReader} from './world-cells.mjs';
import {enabledComponent} from '../prototype/scene-components.js';
import {sceneWorldMatrix} from '../prototype/scene-runtime.js';
import {partitionSettings} from '../prototype/partition-settings.js';

// Levels with more objects than this open with only the surroundings of the start point.
export const wholeLevelObjects=4000;
const round=v=>Math.round(v*100)/100;

export function worldEditor({project,documents,text,source,projectFile=()=>null}){
  const splits=new WeakMap(),views=new WeakMap(),regions=new Map(),sizes=new Map();
  const readText=async path=>{const doc=documents().get(path);return doc&&doc.kind!=='text'?JSON.stringify(source(doc)):(await text(path)).replace(/^\uFEFF/,'');};
  const readers={readText,readAsset:async path=>JSON.parse(await readText(path)),readBytes:path=>projectBytes(project(),path)};
  // One division per state of the document; asset edits show after the next level edit or reload of the map.
  const split=(doc,fresh=false)=>{if(fresh)splits.delete(doc.data);let job=splits.get(doc.data);if(!job){job=divideLevel(doc.data,readers);splits.set(doc.data,job);job.catch(()=>splits.delete(doc.data));}return job;};
  // Stand-ins of far cells: built in a thread from the saved level, one level at a time; only cells that changed cost anything.
  const farJobs=new Map(),farFiles=new Map();let farQueue=Promise.resolve(),owner;
  const sameProject=()=>{if(owner===project())return;owner=project();for(const job of farJobs.values())job.abort.abort(Error('다른 프로젝트를 열었어요.'));farJobs.clear();farFiles.clear();regions.clear();};
  const wantsFar=doc=>doc.kind==='scene'&&!!partitionSettings(doc.data.runtime)?.hlod&&doc.data.runtime.dimension!=='2d'&&!!projectFile();
  function buildFar(doc){
    sameProject();if(!wantsFar(doc))return null;const path=doc.path,file=projectFile(),old=farJobs.get(path);if(old?.state==='waiting')return old;
    const job={state:'waiting',progress:0,abort:new AbortController()};old?.abort.abort(Error('레벨을 다시 저장했어요.'));farJobs.set(path,job);
    job.done=farQueue=farQueue.then(async()=>{if(job.abort.signal.aborted)return;job.state='building';try{const {buildWorldHlodThread}=await import('./world-hlod.mjs');const [row]=await buildWorldHlodThread(file,[path],{signal:job.abort.signal,background:true,progress:p=>{job.progress=round(p);}});job.state='ready';job.stats=row.stats;farFiles.delete(path);}catch(error){job.state='failed';job.error=error.message.split('\n')[0];}});return job;
  }
  const farOf=path=>{sameProject();if(!farFiles.has(path))farFiles.set(path,openWorldHlod(project(),path).catch(()=>null));return farFiles.get(path);};
  const farState=async doc=>{if(!wantsFar(doc))return {state:'off'};const job=farJobs.get(doc.path),index=(await farOf(doc.path))?.index;return {state:job&&job.state!=='ready'?job.state:index?'ready':'none',...(job&&['waiting','building'].includes(job.state)?{progress:job.progress}:{}),...(job?.error?{error:job.error}:{}),...(index?{cells:Object.keys(index.cells).length,blocks:Object.keys(index.blocks).length,triangles:Object.values(index.cells).reduce((n,c)=>n+c.triangles,0)}:{})};};
  // Procedural placement: what every placement object makes now. Only what an edit touches is worked out again.
  const placed=new Map(),tokens=new WeakMap();let serial=0,placedOf=new WeakMap();
  const token=path=>{const doc=documents().get(path);if(!doc?.data||typeof doc.data!=='object')return 0;if(!tokens.has(doc.data))tokens.set(doc.data,++serial);return tokens.get(doc.data);};
  async function placements(doc,{region=null,fresh=false,only}={}){
    sameProject();if(doc.kind!=='scene'||doc.data.runtime?.dimension==='2d')return [];const owners=placementOwners(doc.data.objects);if(!owners.length)return [];const files=[...documents().values()].filter(d=>['placement','terrain','mesh','foliage','lod','blueprint','prefab'].includes(d.kind)).map(d=>token(d.path)).join(),where=JSON.stringify(region);
    const last=placedOf.get(doc.data);if(!fresh&&!only&&last?.files===files&&last.where===where)return last.list;if(fresh)placed.clear();
    const level=placementLevel(doc.data.objects,{...readers,bounds:boundsReader(readers),project:project()}),list=[];
    for(const owner of owners){if(only&&owner.id!==only)continue;const key=doc.path+'|'+owner.id+'|'+where;let row;try{const signature=await level.signature(owner,token);row=placed.get(key);if(row?.signature!==signature){const counts=new Map(),at=performance.now(),rows=await level.all(owner,{region,counts});row={signature,id:owner.id,name:owner.name,rows,counts:Object.fromEntries(counts),total:[...counts.values()].reduce((a,b)=>a+b,0),ms:Math.round(performance.now()-at)};placed.set(key,row);if(placed.size>200)placed.delete(placed.keys().next().value);}}
      catch(error){row={id:owner.id,name:owner.name,rows:[],counts:{},total:0,error:error.message};}list.push(row);}
    if(!only)placedOf.set(doc.data,{files,where,list});return list;}
  const covers=(cell,rect,[a,b])=>cell.max[a]>=rect[0]&&cell.min[a]<=rect[2]&&cell.max[b]>=rect[1]&&cell.min[b]<=rect[3];
  const startRect=(data,settings)=>{const start=data.objects.find(o=>o.kind==='playerStart')||data.objects.find(o=>enabledComponent(o,'StreamingSource'))||data.objects.find(o=>enabledComponent(o,'Camera')),at=start?sceneWorldMatrix(start,data.objects).elements.slice(12,15):[0,0,0],[a,b]=settings.axes,r=settings.range;return [at[a]-r,at[b]-r,at[a]+r,at[b]+r];};
  async function setRegion(doc,rect){
    if(rect===null){regions.set(doc.path,{rect:null,hidden:new Set()});return;}
    const s=await split(doc);if(!s)throw Error('이 레벨은 월드 파티션을 쓰지 않아요. 실행 설정에서 "월드 파티션"을 먼저 켜세요.');
    const shown=new Set(s.persistent),of=id=>s.origins.get(id)||id;for(const c of s.cells)if(covers(c,rect,s.settings.axes))for(const id of c.objects)shown.add(id);
    const visible=new Set([...shown].map(of));regions.set(doc.path,{rect,hidden:new Set(doc.data.objects.map(o=>o.id).filter(id=>!visible.has(id)))});
  }
  async function regionOf(doc){
    sameProject();const enabled=doc.data.runtime?.worldPartition===true;if(!enabled){regions.delete(doc.path);return null;}
    if(!regions.has(doc.path)){if(doc.data.objects.length<=wholeLevelObjects)regions.set(doc.path,{rect:null,hidden:new Set()});else await setRegion(doc,startRect(doc.data,(await split(doc)).settings));}
    return regions.get(doc.path);
  }
  return {
    split,readers,
    placements,
    // The rows the viewport draws besides the level itself.
    async generated(doc){const list=await placements(doc,{region:regions.get(doc.path)?.rect||null});return list.length?list:null;},
    // A level was saved.
    saved(doc){buildFar(doc);},
    // The stand-ins the viewport shows for the cells it does not load: {id, tiles, load}.
    async far(doc){const region=doc.kind==='scene'&&regions.get(doc.path);if(!region?.rect||!wantsFar(doc))return null;const files=await farOf(doc.path);if(!files)return null;if(region.far?.files!==files){const s=await split(doc);region.far={files,load:files.load,tiles:Object.entries(files.index.cells).filter(([,t])=>!covers(t,region.rect,s.settings.axes)).map(([name,t])=>({name,key:t.key}))};}return region.far;},
    // The level as the viewport builds it: the same document without the objects outside the region.
    async view(doc){
      if(doc.kind!=='scene')return doc.data;const region=await regionOf(doc);if(!region?.hidden.size)return doc.data;
      let known=views.get(doc.data);if(known?.hidden!==region.hidden)views.set(doc.data,known={hidden:region.hidden,data:{...doc.data,objects:doc.data.objects.filter(o=>!region.hidden.has(o.id))}});return known.data;
    },
    async map(doc,{region,object,refresh=false,cells=true,standIns=false}={}){
      const s=await split(doc,refresh);
      if(!s){if(region!==undefined||object!==undefined)await setRegion(doc,[0,0,0,0]);return {path:doc.path,enabled:false,objects:doc.data.objects.length,message:'월드 파티션이 꺼져 있어요. 실행 설정 worldPartition을 켜면 레벨을 셀로 나눠요.'};}
      const [a,b]=s.settings.axes;
      if(standIns||refresh){const job=buildFar(doc);if(standIns&&job)await job.done;}
      if(object!==undefined){const row=doc.data.objects.find(o=>o.id===object)||doc.data.objects.find(o=>o.name===object);if(!row)throw Error('오브젝트가 없어요: '+object);const at=sceneWorldMatrix(row,doc.data.objects).elements.slice(12,15),r=s.settings.range;await setRegion(doc,[at[a]-r,at[b]-r,at[a]+r,at[b]+r]);}
      else if(region==='all')await setRegion(doc,null);
      else if(region!==undefined){if(!Array.isArray(region)||region.length!==4||!region.every(Number.isFinite))throw Error('region은 "all" 또는 [최소 X, 최소 Z, 최대 X, 최대 Z] 미터예요.');await setRegion(doc,[Math.min(region[0],region[2]),Math.min(region[1],region[3]),Math.max(region[0],region[2]),Math.max(region[1],region[3])]);}
      const {rect,hidden}=await regionOf(doc),reasons={};for(const id of s.persistent){const why=s.reasons.get?.(id)||'기타';reasons[why]=(reasons[why]||0)+1;}
      const rows=s.cells.map(c=>({key:c.key,level:c.level,...(c.layer?{layer:c.layer}:{}),area:[c.min[a],c.min[b],c.max[a],c.max[b]].map(round),objects:c.objects.length,loaded:!rect||covers(c,rect,s.settings.axes)}));
      const box=rows.reduce((m,c)=>[Math.min(m[0],c.area[0]),Math.min(m[1],c.area[1]),Math.max(m[2],c.area[2]),Math.max(m[3],c.area[3])],[Infinity,Infinity,-Infinity,-Infinity]),layers=[...new Set(rows.map(c=>c.layer).filter(Boolean))];
      return {path:doc.path,enabled:true,cellSize:s.settings.cellSize,range:s.settings.range,objects:doc.data.objects.length,inViewport:doc.data.objects.length-hidden.size,region:rect||'all',bounds:rows.length?box:null,cellCount:rows.length,loadedCells:rows.filter(c=>c.loaded).length,
        largest:[...rows].sort((x,y)=>y.objects-x.objects).slice(0,3).map(c=>({key:c.key,objects:c.objects})),alwaysLoaded:{objects:s.persistent.length,reasons},standIns:await farState(doc),...(layers.length?{layers}:{}),...(s.warnings.length?{warnings:s.warnings}:{}),...(cells?{cells:rows}:{})};
    }
  };
}
