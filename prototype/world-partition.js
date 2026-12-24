// World partition: one level is divided into cells that load and unload around streaming sources (world-partition-runtime.js).
// Pure and deterministic: the editor map, Play, packages and the HLOD/navigation cook divide a level in exactly the same way.
//  - parent trees stay together; objects that refer to each other through component or variable references do too
//  - a group larger than a cell goes to a coarser grid (cell size × 2, × 4 …), so every object belongs to one cell
//  - an object that a blueprint graph or an always loaded object names stays loaded
import {Box3,Matrix4,Vector3} from 'three';
import {componentDefinitions,componentDefaultValues,enabledComponent,objectComponents} from './scene-components.js';
import {sceneMatrixCache,sceneWorldMatrix} from './scene-runtime.js';

export {partitionFields,partitionSettings} from './partition-settings.js';
export const partitionDirectory='__HBGenerated/world/';

const alwaysKinds=new Set(['camera','playerStart','controller','gameMode','gameState','playerState','directionalLight','light','skyAtmosphere','skyLight','volumetricCloud','heightFog','navigation']);
const alwaysTypes=new Set(['Camera','DirectionalLight','SkyAtmosphere','SkyLight','VolumetricCloud','ExponentialHeightFog','PlayerController','AIController','GameMode','GameState','PlayerState','StreamingSource','DataLayer','WorldStreamingBudget','LevelStreaming','NetworkSession','NetworkReplica','SequencePlayer','NavigationGrid','NavigationMesh','Renderer2D','UIBudget','AnimationBudget','AudioListener','EnvironmentQueryTester','ProceduralPlacement']);
const placeTypes=new Set(['MeshRenderer','SpriteRenderer','TilemapRenderer','PointLight','SpotLight','Light2D','Decal','ParticleSystem','VisualEffect','WaterBody','LocalFogVolume','ReflectionProbe','SplineMesh','ProceduralPlacement','AudioSource','Rigidbody','Rigidbody2D','CharacterMovement','CharacterMovement2D','PawnMovement','TopDownMovement2D','Cloth','Rope2D','NavigationArea','TextRender']);
const isPlace=type=>placeTypes.has(type)||/Collider(2D)?$/.test(type);
const shapeKinds=new Set(['cube','sphere','cylinder','cone','capsule','torus','plane','model','sprite','tilemap','character','character2d','decal','particles','arch','crystal','ground','path','grass','rocks','water','pointLight','spotLight','light2d','audio']);

// Why this object is always loaded, or null when its position decides.
function alwaysReason(o){
  if(alwaysKinds.has(o.kind))return 'kind';
  for(const c of objectComponents(o)){if(c.properties?.enabled===false)continue;if(alwaysTypes.has(c.type))return c.type;
    const p=c.properties||{};if((c.type==='PostProcessVolume'&&p.unbound!==false)||(c.type==='Wind'&&(p.shape??'global')==='global')||(c.type==='UIWidget'&&(p.space??'screen')==='screen')||(c.type==='AudioSource'&&p.spatial===false)||p.autoPossess===true)return c.type;}
  if(o.frameworkRole)return 'gameplay';
  // Managers: a blueprint on an object that is nowhere to be seen or touched.
  if(!shapeKinds.has(o.kind)&&!o.asset&&!objectComponents(o).some(c=>isPlace(c.type)))return o.blueprintAsset?'manager':o.kind==='empty'||o.kind==='group'?null:'kind';
  return null;
}

// Local-space box of one object without its children. assetBounds(path) returns [min,max] of a mesh asset, or null.
const boxOf=(min,max)=>new Box3(new Vector3(...min),new Vector3(...max));
export function objectBox(o,assetBounds=()=>null){
  const out=new Box3(),ball=(r,c=[0,0,0])=>out.union(boxOf(c.map(v=>v-r),c.map(v=>v+r))),slab=(e,c=[0,0,0])=>out.union(boxOf(c.map((v,i)=>v-Math.abs(e[i])),c.map((v,i)=>v+Math.abs(e[i]))));
  const mesh=enabledComponent(o,'MeshRenderer')?.mesh||o.asset,known=mesh&&assetBounds(mesh),spline=enabledComponent(o,'Spline');
  if(known){if(o.components?.some(c=>c.type==='MeshInstances'&&c.properties?.enabled!==false)){const p=enabledComponent(o,'MeshInstances'),r=Math.hypot(...known[0].map((v,i)=>Math.max(Math.abs(v),Math.abs(known[1][i]))));for(let i=0;i+8<p.transforms.length;i+=9)ball(r*Math.max(Math.abs(p.transforms[i+6]),Math.abs(p.transforms[i+7]),Math.abs(p.transforms[i+8])),p.transforms.slice(i,i+3));}else out.union(boxOf(...known));}
  else if(mesh||shapeKinds.has(o.kind)&&!['pointLight','spotLight','light2d','audio'].includes(o.kind))ball(mesh?1:.75);
  if(spline)for(const p of spline.points)ball(1,p);
  for(const c of objectComponents(o)){if(c.properties?.enabled===false)continue;const p={...componentDefaultValues(c.type),...c.properties};
    if(p.extent&&isPlace(c.type))slab([...p.extent,0].slice(0,3),p.center);else if(c.type==='CapsuleCollider')slab([p.radius,p.height/2,p.radius],p.center);else if(p.radius&&['SphereCollider','PointLight','SpotLight'].includes(c.type))ball(p.radius,p.center);
    else if(c.type==='WaterBody')slab([p.width/2,p.depth,p.length/2]);else if(['LocalFogVolume','ReflectionProbe'].includes(c.type))slab(p.size.map(v=>v/2),p.offset);else if(c.type==='ProceduralPlacement')slab(p.size.map(v=>v/2));else if(c.type==='PostProcessVolume')slab(p.volumeSize.map(v=>v/2),p.volumeOffset);
    else if(c.type==='AudioSource'&&p.playOnStart)ball(p.maxDistance);}
  if(out.isEmpty())ball(.01);return out;
}

// Ids an object holds a reference to: component object references, instance variables and C++ properties.
function* referencesOf(o){
  for(const c of objectComponents(o))for(const [key,field] of Object.entries(componentDefinitions[c.type]?.properties||{}))if(field.objectReference&&c.properties?.[key])yield* [c.properties[key]].flat();
  const walk=function*(v){if(typeof v==='string')yield v;else if(Array.isArray(v))for(const x of v)yield* walk(x);else if(v&&typeof v==='object')for(const x of Object.values(v))yield* walk(x);};
  yield* walk(o.overrides);yield* walk(o.nativeProperties);
}

// Every id that some object or blueprint graph names.
export function referencedIds(objects,graphText=()=>''){const ids=new Set();for(const o of objects){for(const id of referencesOf(o))ids.add(id);const p=o.parentId||o.parent;if(p)ids.add(p);}for(const path of new Set(objects.map(o=>o.blueprintAsset).filter(Boolean)))for(const m of graphText(path).match(/"(?:[^"\\]|\\.)*"/g)||[])ids.add(m.slice(1,-1));return ids;}
// graphText(path): text of a blueprint asset, or ''. A graph that contains an object's id keeps that object loaded.
export function partitionScene(objects,settings,{assetBounds,graphText=()=>''}={}){
  const byId=new Map(objects.map(o=>[o.id,o])),cache=sceneMatrixCache(objects),{cellSize,axes}=settings,parent=new Map(objects.map(o=>[o.id,o.id])),box=new Map(),warnings=[];
  const find=id=>{let r=id;while(parent.get(r)!==r)r=parent.get(r);while(parent.get(id)!==r){const n=parent.get(id);parent.set(id,r);id=n;}return r;};
  for(const o of objects)box.set(o.id,objectBox(o,assetBounds).applyMatrix4(sceneWorldMatrix(o,objects,cache)));
  const join=(a,b)=>{a=find(a);b=find(b);if(a===b)return;parent.set(b,a);box.get(a).union(box.get(b));};
  for(const o of objects){const p=o.parentId||o.parent;if(p&&byId.has(p))join(p,o.id);}
  // One choice per parent tree: the topmost object that states one decides.
  const always=new Map(),layers=new Map(),explicit=new Map(),keep=(id,why)=>{const r=find(id);if(!always.has(r))always.set(r,why);};
  for(const o of objects){const c=enabledComponent(o,'WorldStreaming');if(!c)continue;const r=find(o.id),depth=(()=>{let n=0,p=o;while((p=byId.get(p.parentId||p.parent)))n++;return n;})(),old=explicit.get(r);if(!old||depth<old.depth)explicit.set(r,{depth,placement:c.placement,layer:c.dataLayer.trim()});}
  for(const [r,e] of explicit){if(e.placement==='always')keep(r,'setting');if(e.layer)layers.set(r,e.layer);}
  const free=id=>explicit.get(find(id))?.placement==='spatial';
  for(const o of objects){const why=alwaysReason(o);if(why&&!free(o.id))keep(o.id,why);}
  const texts=new Map();for(const o of objects)if(o.blueprintAsset&&!texts.has(o.blueprintAsset))texts.set(o.blueprintAsset,graphText(o.blueprintAsset));
  for(const [path,text] of texts){if(!text)continue;for(const m of new Set(text.match(/"(?:[^"\\]|\\.)*"/g)||[])){const id=m.slice(1,-1);if(byId.has(id)&&!free(id)&&byId.get(id).blueprintAsset!==path)keep(id,'graph:'+path);}}
  // References: from always loaded objects they pull the other object in, between streamed ones they join the groups.
  const links=[];for(const o of objects)for(const id of referencesOf(o))if(byId.has(id)&&id!==o.id)links.push([o.id,id]);
  const size=b=>Math.max(...axes.map(a=>b.max.getComponent(a)-b.min.getComponent(a)));let loose=0;
  for(const [a,b] of links){const x=find(a),y=find(b);if(x===y||always.has(x)||always.has(y))continue;const joined=box.get(x).clone().union(box.get(y));
    if(size(joined)<=cellSize&&(layers.get(x)||'')===(layers.get(y)||'')){const lx=layers.get(x),ex=explicit.get(x)||explicit.get(y);join(x,y);const r=find(x);if(lx)layers.set(r,lx);if(ex)explicit.set(r,ex);}else loose++;}
  for(let changed=true;changed;){changed=false;for(const [a,b] of links)if(always.has(find(a))&&!always.has(find(b))&&!free(b)){keep(b,'reference:'+a);changed=true;}}
  if(loose)warnings.push(loose+'개 참조는 서로 멀리 떨어진 셀을 가리켜요. 대상이 불러와지기 전에는 빈 값으로 읽혀요.');
  const persistent=[],cells=new Map(),place=new Map(),reasons=new Map();
  for(const o of objects){const r=find(o.id),layer=layers.get(r)||'',why=always.get(r);
    if(why&&!layer){persistent.push(o.id);reasons.set(o.id,why);continue;}
    const b=box.get(r),level=why?0:Math.max(0,Math.ceil(Math.log2(Math.max(size(b),1e-6)/cellSize))),step=cellSize*2**level,at=axes.map(a=>Math.floor((b.min.getComponent(a)+b.max.getComponent(a))/2/step)),key=(why?'always':'L'+level+'_'+at.join('_'))+(layer?'@'+layer:'');
    let cell=cells.get(key);if(!cell)cells.set(key,cell={key,level,layer,...(why?{always:true}:{x:at[0],z:at[1]}),box:new Box3(),objects:[]});cell.objects.push(o.id);place.set(o.id,key);cell.box.union(box.get(o.id));if(why)reasons.set(o.id,why);}
  const round=v=>Math.round(v*1000)/1000,list=[...cells.values()].map(({box,...c})=>({...c,min:box.min.toArray().map(round),max:box.max.toArray().map(round)}));
  return {settings,persistent,cells:list,place,reasons,warnings};
}
// Distance in the grid plane from a point to a cell's contents.
export function cellDistance(cell,point,axes){if(cell.always)return 0;let d=0;for(const a of axes){const v=Math.max(cell.min[a]-point[a],0,point[a]-cell.max[a]);d+=v*v;}return Math.sqrt(d);}

// ---- Pieces of large assets -------------------------------------------------------------------------------------------
// A terrain tile keeps the parent's UV and normals, so neighbouring tiles meet without a seam in shape, texture or light.
export function terrainTiles(d,cellSize,matrix=new Matrix4(),axes=[0,2]){
  const [w,h]=d.resolution,scale=new Vector3().setFromMatrixScale(matrix),quads=(n,size)=>Math.max(1,Math.min(n,Math.round(n*cellSize/Math.max(size,1e-6)))),qx=quads(w-1,d.size[0]*scale.x),qy=quads(h-1,d.size[1]*scale.z);
  if(qx>=w-1&&qy>=h-1)return null;const {normals}=terrainNormals(d),tiles=[];
  for(let y0=0;y0<h-1;y0+=qy)for(let x0=0;x0<w-1;x0+=qx){const x1=Math.min(w-1,x0+qx),y1=Math.min(h-1,y0+qy),nx=x1-x0+1,ny=y1-y0+1,pick=(list,w)=>{const out=[];for(let y=y0;y<y0+ny;y++)for(let x=x0;x<x0+nx;x++)out.push(list[y*w+x]);return out;};
    const holes=d.holes&&Array.from({length:(nx-1)*(ny-1)},(_,i)=>d.holes[(y0+Math.floor(i/(nx-1)))*(w-1)+x0+i%(nx-1)]);if(holes?.every(Boolean))continue;
    const width=d.size[0]*(nx-1)/(w-1),depth=d.size[1]*(ny-1)/(h-1),offset=[((x0+x1)/2/(w-1)-.5)*d.size[0],0,((y0+y1)/2/(h-1)-.5)*d.size[1]];
    tiles.push({x:x0/qx,y:y0/qy,offset,data:{version:1,name:d.name,size:[width,depth],resolution:[nx,ny],heights:pick(d.heights,w),layers:d.layers,weights:pick(d.weights,w),...(holes?{holes}:{}),normals:pick(normals,w),uvRange:[x0/(w-1),y0/(h-1),x1/(w-1),y1/(h-1)]}});}
  return tiles;
}
function terrainNormals(d){const [w,h]=d.resolution,sx=d.size[0]/(w-1),sz=d.size[1]/(h-1),normals=new Array(w*h);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const a=Math.max(0,x-1),b=Math.min(w-1,x+1),c=Math.max(0,y-1),e=Math.min(h-1,y+1),nx=(d.heights[y*w+a]-d.heights[y*w+b])/((b-a)*sx),nz=(d.heights[c*w+x]-d.heights[e*w+x])/((e-c)*sz),l=Math.hypot(nx,1,nz);normals[y*w+x]=[nx/l,1/l,nz/l];}return {normals};}
export function foliageTiles(d,cellSize,matrix=new Matrix4(),axes=[0,2]){
  const tiles=new Map(),v=new Vector3();for(const i of d.instances){v.fromArray(i.position).applyMatrix4(matrix);const at=axes.map(a=>Math.floor(v.getComponent(a)/cellSize)),key=at.join('_');let t=tiles.get(key);if(!t)tiles.set(key,t={x:at[0],y:at[1],offset:i.position.map(Math.round),data:{...d,instances:[]}});t.data.instances.push({...i,position:i.position.map((v,k)=>v-t.offset[k])});}
  return tiles.size>1?[...tiles.values()]:null;
}
export const meshBox=d=>{const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];for(const p of d.vertices)for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],p[k]);hi[k]=Math.max(hi[k],p[k]);}return [lo,hi];};
export function terrainBox(d){let lo=Infinity,hi=-Infinity;for(const v of d.heights){lo=Math.min(lo,v);hi=Math.max(hi,v);}return [[-d.size[0]/2,lo,-d.size[1]/2],[d.size[0]/2,hi,d.size[1]/2]];}
