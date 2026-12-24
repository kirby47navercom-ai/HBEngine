// Opens a level with world partition for play: divides it, and keeps the parts that are not loaded packed in memory.
import {deflateRawSync,inflateRawSync} from 'node:zlib';
import {Euler,Matrix4,Quaternion,Vector3} from 'three';
import {partitionSettings,partitionScene,referencedIds,partitionDirectory,terrainTiles,foliageTiles,terrainBox,meshBox} from '../prototype/world-partition.js';
import {enabledComponent} from '../prototype/scene-components.js';
import {sceneMatrixCache,sceneWorldMatrix} from '../prototype/scene-runtime.js';
import {validNavigationAsset} from '../prototype/navigation-mesh.js';
import {placementLevel,placementOwners} from './placement.mjs';

const pack=v=>deflateRawSync(JSON.stringify(v),{level:1}),unpack=b=>JSON.parse(inflateRawSync(b));
const deg=Math.PI/180,matrixOf=(p,r,s)=>new Matrix4().compose(new Vector3(...p),new Quaternion().setFromEuler(new Euler(...r.map(v=>v*deg))),new Vector3(...s));
const kindOf=path=>/\.hb(mesh|terrain|foliage|lod)\.json$/.exec(path)?.[1]||(/\.(gltf|glb)$/i.test(path)?'gltf':'');

// The box of a glTF model from its accessor limits, without decoding any geometry.
export function gltfBox(bytes){
  let json;if(bytes.readUInt32LE?.(0)===0x46546c67)json=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));else json=JSON.parse(bytes.toString('utf8'));
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity],v=new Vector3(),visit=(i,parent)=>{const n=json.nodes[i],m=n.matrix?new Matrix4().fromArray(n.matrix):new Matrix4().compose(new Vector3(...n.translation||[0,0,0]),new Quaternion(...n.rotation||[0,0,0,1]),new Vector3(...n.scale||[1,1,1]));m.premultiply(parent);
    for(const p of json.meshes?.[n.mesh]?.primitives||[]){const a=json.accessors[p.attributes.POSITION];if(!a?.min)continue;for(let c=0;c<8;c++){v.set(c&1?a.max[0]:a.min[0],c&2?a.max[1]:a.min[1],c&4?a.max[2]:a.min[2]).applyMatrix4(m).toArray().forEach((x,k)=>{min[k]=Math.min(min[k],x);max[k]=Math.max(max[k],x);});}}
    for(const c of n.children||[])visit(c,m);};
  for(const i of json.scenes?.[json.scene||0]?.nodes||[])visit(i,new Matrix4());return Number.isFinite(min[0])?[min,max]:null;
}
// read(path): bounds of a mesh asset, looked up once per path. null: not a mesh, or not readable (the error shows when it is drawn).
export function boundsReader({readAsset,readBytes}){
  const known=new Map(),find=async path=>{const kind=kindOf(path);if(kind==='gltf')return gltfBox(Buffer.from(await readBytes(path)));if(!kind)return null;const d=await readAsset(path);if(kind==='mesh')return d.vertices.length?meshBox(d):null;if(kind==='terrain')return terrainBox(d);
    const parts=kind==='lod'?await Promise.all(d.levels.map(l=>read(l.asset))):[d.mesh?await read(d.mesh):[[-1,0,-1],[1,1,1]]],b=parts.filter(Boolean).reduce((a,b)=>a?[a[0].map((v,i)=>Math.min(v,b[0][i])),a[1].map((v,i)=>Math.max(v,b[1][i]))]:b,null);if(kind==='lod'||!b||!d.instances.length)return b;
    const r=Math.hypot(...b[0].map((v,i)=>Math.max(Math.abs(v),Math.abs(b[1][i])))),out=[[Infinity,Infinity,Infinity],[-Infinity,-Infinity,-Infinity]];for(const i of d.instances){const s=r*Math.max(...i.scale);for(let k=0;k<3;k++){out[0][k]=Math.min(out[0][k],i.position[k]-s);out[1][k]=Math.max(out[1][k],i.position[k]+s);}}return out;};
  const read=path=>{if(!known.has(path))known.set(path,find(path).catch(()=>null));return known.get(path);};return read;
}
const meshOf=o=>enabledComponent(o,'MeshRenderer')?.mesh||o.asset;

// Divides the objects of a level: large terrains and foliage first become pieces of cell size.
// Used by play, packages, the editor map, HLOD building and MCP, so all of them see the same cells.
export async function divideLevel(data,{readAsset,readText,readBytes,project,bounds=boundsReader({readAsset,readBytes})}){
  const settings=partitionSettings(data.runtime);if(!settings)return null;
  const {cellSize,axes}=settings,texts=new Map();for(const path of new Set(data.objects.map(o=>o.blueprintAsset).filter(Boolean)))texts.set(path,await readText(path).catch(()=>''));const graphText=path=>texts.get(path)||'';
  const named=referencedIds(data.objects,graphText),cache=sceneMatrixCache(data.objects),assets=new Map(),boxes=new Map(),objects=[],origins=new Map(),whole=[];
  for(const o of data.objects){const path=meshOf(o),kind=path&&kindOf(path),choice=enabledComponent(o,'WorldStreaming');
    if(!['terrain','foliage'].includes(kind)||choice?.placement==='always'||o.blueprintAsset){objects.push(o);continue;}
    const d=await readAsset(path),matrix=sceneWorldMatrix(o,data.objects,cache),tiles=kind==='terrain'?terrainTiles(d,cellSize,matrix,axes):foliageTiles(d,cellSize,matrix,axes);
    if(!tiles){objects.push(o);continue;}
    if(named.has(o.id)){objects.push(o);whole.push(o.name);continue;}
    // Its simple colliders belong to the object, not to every piece.
    const solid=c=>/Collider(2D)?$/.test(c.type);if(o.components?.some(solid)){const rest=structuredClone(o);delete rest.asset;rest.kind='empty';rest.components=rest.components.filter(c=>c.type==='Transform'||c.type==='WorldStreaming'||solid(c));objects.push(rest);}
    for(const t of tiles){const name=partitionDirectory+encodeURIComponent(o.id)+'/'+t.x+'_'+t.y+'.hb'+kind+'.json',row=structuredClone(o);row.id=o.id+'~'+t.x+'_'+t.y;if(row.components)row.components=row.components.filter(c=>!solid(c));const mesh=row.components?.find(c=>c.type==='MeshRenderer'&&c.properties?.enabled!==false);if(mesh?.properties?.mesh)mesh.properties.mesh=name;else row.asset=name;
      if(t.offset)row.position=new Vector3(...t.offset).applyMatrix4(matrixOf(o.position,o.rotation,o.scale)).toArray();assets.set(name,pack(t.data));boxes.set(name,kind==='terrain'?terrainBox(t.data):await boundsReader({readBytes,readAsset:p=>p===name?t.data:readAsset(p)})(name));origins.set(row.id,o.id);objects.push(row);}
  }
  for(const path of new Set(objects.map(meshOf).filter(p=>p&&!boxes.has(p))))boxes.set(path,await bounds(path));
  const split=partitionScene(objects,settings,{assetBounds:p=>boxes.get(p)||null,graphText});
  if(whole.length)split.warnings.push('블루프린트나 다른 오브젝트가 가리켜서 셀로 나누지 않고 통째로 둔 지형·폴리지: '+whole.join(', '));
  // Procedural placement: its area is divided into the same cells, and every cell makes its own part when it loads.
  let generate=null,placementClasses=[];const owners=settings.axes[1]===2?placementOwners(data.objects):[];
  if(owners.length){const level=placementLevel(data.objects,{readAsset,readText,bounds,project}),cells=new Map(split.cells.map(c=>[c.key,c])),areas=owners.map(o=>[o,level.rectOf(o)]);
    for(const [o,box] of areas){placementClasses.push(...await level.classes(o));for(const c of level.chunksOf(o,cellSize)){const key='L0_'+c.x+'_'+c.z,min=box.min.toArray(),max=box.max.toArray();for(const [k,i] of [[0,0],[2,1]]){min[k]=Math.max(min[k],c.rect[i]);max[k]=Math.min(max[k],c.rect[i+2]);}
      let cell=cells.get(key);if(!cell){cells.set(key,cell={key,level:0,layer:'',x:c.x,z:c.z,min,max,objects:[]});split.cells.push(cell);}else for(const k of [0,2]){cell.min[k]=Math.min(cell.min[k],min[k]);cell.max[k]=Math.max(cell.max[k],max[k]);}(cell.placements??=[]).push(o.id);}}
    generate=async function*(cell){for(const id of cell.placements||[])yield* level.rowsIn(level.byId.get(id),[cell.x*cellSize,cell.z*cellSize,(cell.x+1)*cellSize,(cell.z+1)*cellSize],'p'+cell.x+'_'+cell.z);};}
  return {...split,objects,assets,origins,graphText,generate,placementClasses};
}
// Navigation meshes that cover more than one cell come and go with the cells as well.
async function divideNavigation(split,objects,readAsset){
  const meshes=[],tiles=new Map(),cells=new Map(split.cells.map(c=>[c.key,c])),{cellSize,axes}=split.settings;
  for(const o of objects){const path=enabledComponent(o,'NavigationMesh')?.asset;if(!path)continue;const d=structuredClone(await readAsset(path));if(!validNavigationAsset('navmesh',d))throw Error('내비게이션 메시 에셋 오류: '+path);
    const matrix=sceneWorldMatrix(o,objects),v=new Vector3(),place=p=>v.fromArray(p).applyMatrix4(matrix).toArray();d.vertices=d.vertices.map(place);for(const l of d.links){l.start=place(l.start);l.end=place(l.end);}
    const parts=new Map();for(let i=0;i<d.indices.length;i+=3){const ids=d.indices.slice(i,i+3),key='L0_'+axes.map(a=>Math.floor((d.vertices[ids[0]][a]+d.vertices[ids[1]][a]+d.vertices[ids[2]][a])/3/cellSize)).join('_');let t=parts.get(key);if(!t)parts.set(key,t={vertices:[],indices:[],costs:[],...(d.areas?{areas:[]}:{}),map:new Map()});
      for(const id of ids){if(!t.map.has(id)){t.map.set(id,t.vertices.length);t.vertices.push(d.vertices[id]);}t.indices.push(t.map.get(id));}t.costs.push(d.costs[i/3]);t.areas?.push(d.areas[i/3]);}
    if(parts.size<2)continue;meshes.push([o.id,{...d,vertices:[],indices:[],costs:[]}]);
    for(const [key,{map,...t}] of parts){const [min,max]=meshBox(t);let cell=cells.get(key);if(!cell){const [x,z]=key.slice(3).split('_').map(Number);cells.set(key,cell={key,level:0,layer:'',x,z,min,max,objects:[]});split.cells.push(cell);}else{cell.min=cell.min.map((v,i)=>Math.min(v,min[i]));cell.max=cell.max.map((v,i)=>Math.max(v,max[i]));}if(!tiles.has(key))tiles.set(key,[]);tiles.get(key).push([o.id,pack(t)]);}
  }return {meshes,tiles};
}
export async function openWorldCells(data,readers){
  const split=await divideLevel(data,readers);if(!split)return null;
  const byId=new Map(split.objects.map(o=>[o.id,o])),persistent=split.persistent.map(id=>byId.get(id)),navigation=await divideNavigation(split,persistent,readers.readAsset),packed=new Map(split.cells.map(c=>[c.key,pack(c.objects.map(id=>byId.get(id)))]));
  // One object per blueprint class of the cells: their classes and C++ modules are prepared before play begins.
  const classes=[...new Map([...split.objects.filter(o=>o.blueprintAsset&&split.place.has(o.id)),...split.placementClasses].map(o=>[o.blueprintAsset,{...o,parent:undefined,parentId:undefined,prefabLink:undefined}])).values()];
  const layers=split.objects.map(o=>enabledComponent(o,'DataLayer')).filter(p=>p?.layer).map(p=>[p.layer,p.loaded]);
  return {settings:split.settings,cells:split.cells,generate:split.generate,persistent,classes,layers,warnings:split.warnings,navigation:navigation.meshes,total:split.objects.length,persistentCount:persistent.length,
    rows:key=>packed.has(key)?unpack(packed.get(key)):[],navigationTiles:key=>(navigation.tiles.get(key)||[]).map(([id,bytes])=>[id,unpack(bytes)]),
    asset:path=>split.assets.has(path)?unpack(split.assets.get(path)):null,packedBytes:[...packed.values(),...split.assets.values()].reduce((n,b)=>n+b.length,0)};
}
