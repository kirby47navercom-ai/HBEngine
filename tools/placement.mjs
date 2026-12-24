// Runs procedural placement graphs over a level: gives them the ground, splines and objects of the authored level, and turns
// what they place into ordinary objects. The editor viewport, play (whole level or one cell at a time), HLOD, packages for
// other platforms and AI tools all go through here, so they all get the same result.
import {Box3,Matrix3,Matrix4,Vector3} from 'three';
import {normalizePlacement,placementErrorText,runPlacement,pointTransform,primitiveItems,placementNodes,placementSuffix} from '../prototype/placement-graph.js';
import {enabledComponent,objectComponents,defaultsForObject,installBlueprintComponents,makeSceneComponent} from '../prototype/scene-components.js';
import {blueprintClassDefinition,blueprintClassKind} from '../prototype/blueprint-class-defaults.js';
import {createBlueprintResolver} from '../prototype/blueprint-inheritance.js';
import {resolvePrefab} from '../prototype/prefab-variants.js';
import {createPrefabInstance,unpackPrefabInstance} from '../prototype/prefab-instances.js';
import {sceneMatrixCache,sceneWorldMatrix} from '../prototype/scene-runtime.js';
import {objectBox} from '../prototype/world-partition.js';
import {terrainHeight} from '../prototype/world-assets.js';
import {worldAssetKind,worldCollisionGeometry} from '../prototype/world-rendering.js';
import {scenePrimitives} from '../prototype/scene-primitives.js';
import {defaultSurface} from '../prototype/model.js';
import {splineCurve} from '../prototype/spline-curve.js';
import {loadHeadlessModel} from './headless-model.mjs';

export const placementCell=128,maxCollidersPerObject=64;
const SOUP=4,settingsOf=o=>enabledComponent(o,'ProceduralPlacement'),meshOf=o=>enabledComponent(o,'MeshRenderer')?.mesh||o.asset||'';
export const placementOwners=objects=>objects.filter(o=>{const p=settingsOf(o);return p?.placement&&o.visible!==false;});
const moving=o=>objectComponents(o).some(c=>c.properties?.enabled!==false&&/^(Rigidbody|CharacterMovement|PawnMovement|RaycastVehicle|Cloth|SkinnedMesh)/.test(c.type)&&!(c.type==='Rigidbody'&&c.properties?.bodyType==='static'));
const shapes=new Set(['cube','sphere','cylinder','cone','capsule','torus','plane','model','arch','crystal','ground','path','rocks']);
const matcher=name=>{name=String(name||'').trim();if(!name)return null;if(name.startsWith('tag:')){const tag=name.slice(4);return o=>!!o.tags?.includes(tag);}if(name.endsWith('*')){const start=name.slice(0,-1);return o=>o.name.startsWith(start);}return o=>o.id===name||o.name===name;};

// readers: {readAsset, readText, readBytes, bounds(path)}; project is needed for glTF ground meshes.
export function placementLevel(objects,{readAsset,readText,bounds,project}){
  const cache=sceneMatrixCache(objects),matrix=o=>sceneWorldMatrix(o,objects,cache),graphs=new Map(),meshes=new Map(),terrains=[],solids=[],byId=new Map(objects.map(o=>[o.id,o]));let ready=null;
  const loadGraph=async(path,stack=[])=>{if(graphs.has(path))return graphs.get(path);if(stack.includes(path)||stack.length>8)throw Error('배치 그래프가 자기 자신을 불러요: '+path);const {data,errors}=normalizePlacement(await readAsset(path));if(errors.length)throw Error('배치 그래프를 확인하세요: '+path+'\n'+placementErrorText(errors.slice(0,5)));for(const n of data.nodes)if(n.op==='graph'&&n.asset)await loadGraph(n.asset,[...stack,path]);graphs.set(path,data);return data;};
  const prepare=()=>ready??=(async()=>{const v=new Vector3();
    for(const o of objects){if(o.visible===false)continue;const path=meshOf(o),kind=path&&worldAssetKind(path);
      if(kind==='terrain'){const d=await readAsset(path),m=matrix(o).clone();terrains.push({id:o.id,o,d,m,inverse:m.clone().invert(),names:d.layers.map(l=>l.name)});continue;}
      if(kind==='foliage'||!path&&!shapes.has(o.kind)&&!objectComponents(o).some(c=>/Collider$/.test(c.type)&&c.properties?.enabled!==false)||settingsOf(o))continue;
      const local=objectBox(o,()=>null);if(path){const b=await bounds(path);if(b){local.makeEmpty();local.min.set(...b[0]);local.max.set(...b[1]);}}
      const m=matrix(o).clone(),world=local.clone().applyMatrix4(m),scale=new Vector3().setFromMatrixScale(m);solids.push({id:o.id,o,m,inverse:m.clone().invert(),local,world,scale,surface:!moving(o)&&(!!path||shapes.has(o.kind))});}
    for(const s of solids)if(!meshOf(s.o)&&shapes.has(s.o.kind)){const t=await triangles(s.o);if(t){s.local.makeEmpty();for(let i=0;i<t.length;i+=3)s.local.expandByPoint(v.set(t[i],t[i+1],t[i+2]));s.world=s.local.clone().applyMatrix4(s.m);}}
  })();
  let primitives;
  // Triangles of an object in its own space.
  async function triangles(o){const path=meshOf(o),key=path||o.kind+(o.pivot||'');if(!meshes.has(key))meshes.set(key,(async()=>{
      const collect=root=>{const out=[],v=new Vector3();root.updateMatrixWorld(true);const back=root.matrixWorld.clone().invert(),m=new Matrix4();root.traverse(x=>{const p=x.isMesh&&!x.isSkinnedMesh&&x.geometry.attributes.position;if(!p)return;m.multiplyMatrices(back,x.matrixWorld);const index=x.geometry.index,n=index?index.count:p.count;for(let i=0;i<n;i++){v.fromBufferAttribute(p,index?index.getX(i):i).applyMatrix4(m);out.push(v.x,v.y,v.z);}});return Float32Array.from(out);};
      if(!path){primitives??=scenePrimitives(defaultSurface);const g=primitives.build({id:'shape',name:'shape',kind:o.kind,pivot:o.pivot,position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],visible:true,components:[]});return collect(g);}
      if(worldAssetKind(path)){const d=await worldCollisionGeometry(path,readAsset);return d&&Float32Array.from(d.indices.flatMap(i=>d.vertices[i]));}
      if(!/\.(gltf|glb)$/i.test(path)||!project)return null;return collect((await loadHeadlessModel(project,path,{geometry:true,dense:null})).object);})().catch(()=>null));return meshes.get(key);}
  // World triangles of object surfaces in a rectangle, in a grid that is quick to look straight down through.
  async function soup(rect,filter){const cells=new Map(),a=new Vector3(),b=new Vector3(),c=new Vector3();
    for(const s of solids){if(!s.surface||filter&&!filter(s.o)||rect&&(s.world.max.x<rect[0]||s.world.min.x>rect[2]||s.world.max.z<rect[1]||s.world.min.z>rect[3]))continue;const t=await triangles(s.o);if(!t)continue;
      for(let i=0;i<t.length;i+=9){a.set(t[i],t[i+1],t[i+2]).applyMatrix4(s.m);b.set(t[i+3],t[i+4],t[i+5]).applyMatrix4(s.m);c.set(t[i+6],t[i+7],t[i+8]).applyMatrix4(s.m);const lo=[Math.min(a.x,b.x,c.x),Math.min(a.z,b.z,c.z)],hi=[Math.max(a.x,b.x,c.x),Math.max(a.z,b.z,c.z)];if(rect){lo[0]=Math.max(lo[0],rect[0]);lo[1]=Math.max(lo[1],rect[1]);hi[0]=Math.min(hi[0],rect[2]);hi[1]=Math.min(hi[1],rect[3]);}if(lo[0]>hi[0]||lo[1]>hi[1])continue;
        const tri=[a.x,a.y,a.z,b.x-a.x,b.y-a.y,b.z-a.z,c.x-a.x,c.y-a.y,c.z-a.z,s.id];for(let x=Math.floor(lo[0]/SOUP);x<=Math.floor(hi[0]/SOUP);x++)for(let z=Math.floor(lo[1]/SOUP);z<=Math.floor(hi[1]/SOUP);z++){const k=x+'_'+z;let row=cells.get(k);if(!row)cells.set(k,row=[]);row.push(tri);}}}
    return cells;}
  const own=new Vector3(),normal=new Vector3(),flat=new Matrix3();
  const onTerrain=(x,z,hi,lo)=>{let best=null;for(const t of terrains){own.set(x,0,z).applyMatrix4(t.inverse);const [w,h]=t.d.resolution,[sx,sz]=t.d.size;if(Math.abs(own.x)>sx/2||Math.abs(own.z)>sz/2)continue;const fx=(own.x/sx+.5)*(w-1),fz=(own.z/sz+.5)*(h-1),i=Math.min(w-2,Math.floor(fx)),j=Math.min(h-2,Math.floor(fz));if(t.d.holes?.[j*(w-1)+i])continue;
      const lx=own.x,lz=own.z,y=own.set(lx,terrainHeight(t.d,lx,lz),lz).applyMatrix4(t.m).y;if(y>hi||y<lo||best&&best.y>=y)continue;const s=t.d.heights,k=j*w+i,dx=sx/(w-1),dz=sz/(h-1),u=fx-i,v=fz-j;normal.set(-((s[k+1]-s[k])*(1-v)+(s[k+w+1]-s[k+w])*v)/dx,1,-((s[k+w]-s[k])*(1-u)+(s[k+w+1]-s[k+1])*u)/dz).applyMatrix3(flat.getNormalMatrix(t.m)).normalize();
      const W=t.d.weights,mix=t.names.map((_,l)=>(W[k][l]*(1-u)+W[k+1][l]*u)*(1-v)+(W[k+w][l]*(1-u)+W[k+w+1][l]*u)*v);best={y,n:normal.toArray(),w:{names:t.names,at:mix},on:t.id};}return best;};
  const onSoup=(cells,x,z,hi,lo)=>{let best=null;for(const t of cells.get(Math.floor(x/SOUP)+'_'+Math.floor(z/SOUP))||[]){const det=t[3]*t[8]-t[5]*t[6];if(Math.abs(det)<1e-12)continue;const px=x-t[0],pz=z-t[2],u=(px*t[8]-pz*t[6])/det,v=(pz*t[3]-px*t[5])/det;if(u<-1e-6||v<-1e-6||u+v>1+1e-6)continue;const y=t[1]+u*t[4]+v*t[7];if(y>hi||y<lo||best&&best.y>=y)continue;
      normal.set(t[4]*t[8]-t[5]*t[7],t[5]*t[6]-t[3]*t[8],t[3]*t[7]-t[4]*t[6]).normalize();if(normal.y<0)normal.negate();best={y,n:normal.toArray(),w:null,on:t[9]};}return best;};
  // What a graph may ask while one part of an area is worked out.
  async function world(owner,rect,data){
    await prepare();const all=[...graphs.values()],nodes=[data,...all].flatMap(g=>g.nodes),filters=new Map(),wide=rect&&[rect[0]-600,rect[1]-600,rect[2]+600,rect[3]+600],needs=nodes.some(n=>n.op==='surface'&&['objects','all'].includes(n.on))||!terrains.length&&nodes.some(n=>n.on==='ground'||n.ground);
    for(const name of new Set(nodes.filter(n=>n.op==='surface').map(n=>n.object).concat('')))filters.set(name,needs?await soup(wide,matcher(name)):new Map());
    const lists=new Map();
    return {
      ray(x,z,hi,lo,on,object){const cells=filters.get(object||'')||filters.get('');if(on==='terrain')return onTerrain(x,z,hi,lo);if(on==='objects')return onSoup(cells,x,z,hi,lo);if(on==='all'){const a=onTerrain(x,z,hi,lo),b=onSoup(cells,x,z,hi,lo);return a&&b?a.y>b.y?a:b:a||b;}return onTerrain(x,z,hi,lo)||(terrains.length?null:onSoup(cells,x,z,hi,lo));},
      curves(name){const key='curve:'+name;if(!lists.has(key)){const match=matcher(name),from=match?objects.filter(o=>match(o)&&enabledComponent(o,'Spline')):[owner].filter(o=>enabledComponent(o,'Spline'));if(!from.length)throw Error(name?'스플라인 오브젝트를 찾지 못했어요: '+name:'이 배치 오브젝트에 Spline 컴포넌트를 추가하거나, 노드의 object에 스플라인 오브젝트 이름을 적어 주세요.');
          lists.set(key,from.map(o=>{const s=enabledComponent(o,'Spline'),m=matrix(o),v=new Vector3();return splineCurve(s.points.map(p=>v.fromArray(p).applyMatrix4(m).toArray()),s);}));}return lists.get(key);},
      solids(name){const key='solid:'+name;if(!lists.has(key)){const match=matcher(name),list=solids.filter(s=>(!match||match(s.o))&&(!wide||s.world.max.x>=wide[0]&&s.world.min.x<=wide[2]&&s.world.max.z>=wide[1]&&s.world.min.z<=wide[3])),cells=new Map(),SIZE=16;
          for(const s of list)for(let x=Math.floor(s.world.min.x/SIZE);x<=Math.floor(s.world.max.x/SIZE);x++)for(let z=Math.floor(s.world.min.z/SIZE);z<=Math.floor(s.world.max.z/SIZE);z++){const k=x+'_'+z;let row=cells.get(k);if(!row)cells.set(k,row=[]);row.push(s);}
          const v=new Vector3(),gap=(s,p)=>{v.fromArray(p).applyMatrix4(s.inverse);const d=(q,lo,hi,k)=>Math.max(lo-q,0,q-hi)*Math.abs(k);return Math.hypot(d(v.x,s.local.min.x,s.local.max.x,s.scale.x),d(v.y,s.local.min.y,s.local.max.y,s.scale.y),d(v.z,s.local.min.z,s.local.max.z,s.scale.z));};
          const distance=(p,limit,skip)=>{let best=Infinity;const seen=new Set();for(let x=Math.floor((p[0]-limit)/SIZE);x<=Math.floor((p[0]+limit)/SIZE);x++)for(let z=Math.floor((p[2]-limit)/SIZE);z<=Math.floor((p[2]+limit)/SIZE);z++)for(const s of cells.get(x+'_'+z)||[]){if(seen.has(s)||s.id===skip)continue;seen.add(s);best=Math.min(best,gap(s,p));}return best;};
          lists.set(key,{distance,within:(p,margin,skip)=>distance(p,margin+.01,skip)<=margin});}return lists.get(key);},
    };
  }
  const blueprint=createBlueprintResolver(readAsset,readText),templates=new Map();
  // Rows of one blueprint or prefab, made once and copied.
  const template=path=>{if(!templates.has(path))templates.set(path,(async()=>{
      if(path.endsWith('.hbprefab.json')){let n=0;const rows=createPrefabInstance(path,await resolvePrefab(path,readAsset),{id:()=>'t'+n++}),root=rows.find(o=>o.prefabLink);return {root:root.id,rows:unpackPrefabInstance(rows,root)};}
      const root=await blueprint(path),parent=root.settings?.parentClass||'Actor';if(!blueprintClassDefinition(parent,root.native)?.placeable)throw Error('이 클래스는 장면에 배치할 수 없어요: '+path);
      const kind=blueprintClassKind(parent,root.components,root.native),object={id:'t0',name:root.name,kind,group:'WORLD',position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],visible:true,blueprint:root.name,blueprintAsset:path,components:[]};installBlueprintComponents([object],[{self:object.id,root}]);return {root:'t0',rows:[object]};})());return templates.get(path);};
  function areaOf(owner){const p=settingsOf(owner);return {matrix:matrix(owner),size:p.size,seed:p.seed};}
  function rectOf(owner){const {matrix:m,size}=areaOf(owner),at=new Vector3().setFromMatrixPosition(m),box=new Box3(new Vector3(-size[0]/2,-size[1]/2,-size[2]/2),new Vector3(...size.map(v=>v/2))),turn=new Matrix4().extractRotation(m).setPosition(at);return box.applyMatrix4(turn);}
  // The objects one owner puts into one rectangle. key names them. counts: Map item → number.
  async function* rowsIn(owner,rect,key,counts){
    const p=settingsOf(owner),data=await loadGraph(p.placement),area=areaOf(owner),sampler=await world(owner,rect,data),run=runPlacement(data,{area,rect,parameters:Object.fromEntries((p.parameters||[]).map(v=>[v?.name,v?.value])),graphs,world:sampler});let made,at=performance.now();
    for(;;){const step=run.next();if(step.done){made=step.value;break;}if(performance.now()-at>1){yield [];at=performance.now();}}
    const box=rectOf(owner),origin=[rect?(rect[0]+rect[2])/2:(box.min.x+box.max.x)/2,(box.min.y+box.max.y)/2,rect?(rect[1]+rect[3])/2:(box.min.z+box.max.z)/2].map(Math.round);let serial=0;
    for(const group of made.placed){const {item,points}=group,label=group.name+' · '+(item.asset.split('/').pop().replace(/\.(hb\w+\.json|gltf|glb|obj|fbx)$/i,''));if(counts)counts.set(label,(counts.get(label)||0)+points.length);
      if(/\.hb(blueprint|prefab)\.json$/.test(item.asset)){const t=await template(item.asset);
        for(const point of points){const id=owner.id+'~'+key+'~'+serial++,place=pointTransform(point,item),copy=structuredClone(t.rows),name=new Map(copy.map(o=>[o.id,o.id===t.root?id:id+'-'+o.id])),text=JSON.stringify(copy).replace(/"(t\d+)"/g,(m,x)=>name.has(x)?JSON.stringify(name.get(x)):m),rows=JSON.parse(text),root=rows.find(o=>o.id===id);root.position=place.position;root.rotation=place.rotation;root.scale=root.scale.map(v=>v*place.scale);root.generated=owner.id;yield rows;}
        continue;}
      const limit=group.collide?maxCollidersPerObject:4096;
      for(let i=0;i<points.length;i+=limit){const transforms=[];for(const point of points.slice(i,i+limit)){const t=pointTransform(point,item);transforms.push(...t.position.map((v,k)=>Math.round((v-origin[k])*1000)/1000),...t.rotation,t.scale,t.scale,t.scale);}
        const primitive=primitiveItems.includes(item.asset),model=!primitive&&!worldAssetKind(item.asset),row={id:owner.id+'~'+key+'~'+serial++,name:label,kind:primitive?item.asset:model?'model':'empty',group:'WORLD',position:[...origin],rotation:[0,0,0],scale:[1,1,1],visible:true,generated:owner.id,castShadow:group.castShadow,...(primitive?{}:{asset:item.asset}),components:[makeSceneComponent('Transform',{},'transform'),makeSceneComponent('MeshRenderer',{castShadow:group.castShadow,...(primitive?{}:{mesh:item.asset}),...(item.material?{material:item.material}:{})},'mesh'),makeSceneComponent('MeshInstances',{transforms,collision:group.collide},'instances')]};
        if(item.material)row.materialAsset=item.material;if(item.color)row.materialSurface={...defaultSurface,color:item.color,metalness:0,roughness:.9};
        if(group.collide){const b=primitive?await triangles({kind:item.asset,components:[]}).then(t=>{const box=new Box3(),v=new Vector3();for(let k=0;k<t.length;k+=3)box.expandByPoint(v.set(t[k],t[k+1],t[k+2]));return [box.min.toArray(),box.max.toArray()];}):await bounds(item.asset);if(b){const c=row.components.at(-1).properties;c.collisionCenter=b[0].map((v,k)=>(v+b[1][k])/2);c.collisionExtent=b[0].map((v,k)=>Math.max(.01,(b[1][k]-v)/2));}}
        yield [row];}}
  }
  const chunksOf=(owner,size=placementCell)=>{const b=rectOf(owner),out=[];for(let x=Math.floor(b.min.x/size);x*size<b.max.x;x++)for(let z=Math.floor(b.min.z/size);z*size<b.max.z;z++)out.push({key:'p'+x+'_'+z,x,z,rect:[x*size,z*size,(x+1)*size,(z+1)*size]});return out;};
  // Changes when something that can change the result of this owner changed. token(path): state of an asset.
  async function signature(owner,token){await prepare();const p=settingsOf(owner);await loadGraph(p.placement);const box=rectOf(owner),near=b=>b.max.x>=box.min.x&&b.min.x<=box.max.x&&b.max.z>=box.min.z&&b.min.z<=box.max.z,texts=[...graphs.values()].flatMap(g=>g.nodes).some(n=>n.op==='distance'&&n.to==='objects');
    return JSON.stringify([p,matrix(owner).elements,[...graphs],enabledComponent(owner,'Spline'),terrains.map(t=>[t.m.elements,token(meshOf(t.o))]),solids.filter(s=>texts||near(s.world)).map(s=>[s.o.name,s.o.tags,s.m.elements,s.local.min,s.local.max,meshOf(s.o),token(meshOf(s.o)),s.o.kind,s.surface]),objects.filter(o=>o!==owner&&enabledComponent(o,'Spline')).map(o=>[o.name,matrix(o).elements,enabledComponent(o,'Spline')])]);}
  return {owners:placementOwners(objects),byId,signature,loadGraph,rectOf,rowsIn,chunksOf,
    // Everything of one owner (or the chunks that touch region [x0,z0,x1,z1]).
    async all(owner,{size,region,counts}={}){const rows=[];for(const c of chunksOf(owner,size))if(!region||c.rect[2]>=region[0]&&c.rect[0]<=region[2]&&c.rect[3]>=region[1]&&c.rect[1]<=region[3])for await(const made of rowsIn(owner,c.rect,c.key,counts))rows.push(...made);return rows;},
    // The blueprints an owner can place, one row each (their classes are prepared before play).
    async classes(owner){const rows=[];for(const g of [await loadGraph(settingsOf(owner).placement),...graphs.values()])for(const n of g.nodes)if(n.op==='place')for(const item of n.items)if(/\.hb(blueprint|prefab)\.json$/.test(item.asset))rows.push(...(await template(item.asset)).rows.filter(o=>o.blueprintAsset));return rows;}};
}
// The level with everything placed, for levels without world partition.
export async function expandPlacements(data,readers,options){const owners=placementOwners(data.objects||[]);if(!owners.length||data.runtime?.dimension==='2d')return data;const level=placementLevel(data.objects,readers),rows=[];for(const o of owners)rows.push(...await level.all(o,options));return {...data,objects:[...data.objects,...rows]};}
// Turns one placement into ordinary objects: one object per place, or groups of instances.
export function bakedRows(rows,{instances=true,group}={}){
  const out=[],id=()=>crypto.randomUUID();for(const row of rows){const {generated,...o}=structuredClone(row),many=!instances&&enabledComponent(o,'MeshInstances');
    if(!many){out.push(o);continue;}for(let i=0;i<many.transforms.length;i+=9){const t=many.transforms.slice(i,i+9),one={...structuredClone(o),id:id(),position:t.slice(0,3).map((v,k)=>Math.round((v+o.position[k])*1000)/1000),rotation:t.slice(3,6),scale:t.slice(6,9),components:o.components.filter(c=>c.type!=='MeshInstances').map(c=>structuredClone(c))};if(many.collision)one.components.push(makeSceneComponent('BoxCollider',{extent:many.collisionExtent,center:many.collisionCenter}));out.push(one);}}
  const name=new Map(out.map(o=>[o.id,id()]));return out.map(o=>{const next=JSON.parse(JSON.stringify(o),(k,v)=>typeof v==='string'&&name.has(v)?name.get(v):v);if(group&&!next.parent)next.folder=group;return next;});
}
export {placementNodes,placementSuffix};
