// Runs a divided level (world-partition.js): cells load and unload around the streaming sources in small steps that fit a
// time budget per frame. What changed in a cell is kept while it is away and restored when it returns.
import {Euler,MathUtils,Quaternion,Vector3} from 'three';
import {cellDistance} from './world-partition.js';
import {objectComponents,enabledComponent} from './scene-components.js';
import {objectRevision,touchComponents,touchTransform} from './object-revision.js';
import {sceneWorldMatrix,sceneWorldPosition} from './scene-runtime.js';
import {initializeSpawn} from './runtime-spawn.js';
import {actorClassNames} from './runtime-actors.js';
import {TiledNavigationMesh,setNavigationMesh} from './navigation-mesh.js';

const SELECT_EVERY=.1,LOOK_AHEAD=1.5,CHUNK=8;
// Rebuilt or debugging data: never part of what a cell remembers.
const transient=new Set(['tileColliders','actorClasses','gameplayDebug','navigationMesh','destroying','navigationControl','nativeBuildAsset']);
const capture=o=>JSON.stringify(o,(key,v)=>transient.has(key)?undefined:v);
const revision=o=>{const r=objectRevision(o);return r?r.components+':'+r.transform:'';};
const parentOf=o=>o.parent||o.parentId;
// Parent trees, in list order; things that stand still first, so nothing falls before its ground is there.
function trees(rows){const byId=new Map(rows.map(o=>[o.id,o])),roots=new Map();for(const o of rows){let r=o,p;while((p=byId.get(parentOf(r))))r=p;if(!roots.has(r.id))roots.set(r.id,[]);roots.get(r.id).push(o);}
  const live=t=>t.some(o=>o.blueprintAsset||objectComponents(o).some(c=>/^(Rigidbody|CharacterMovement|PawnMovement|TopDownMovement)/.test(c.type)));const list=[...roots.values()].map(rows=>({rows,live:live(rows)}));return [...list.filter(t=>!t.live),...list.filter(t=>t.live)];}

export class RuntimePartition{
  // source: tools/world-cells.mjs. hooks: the same ones as RuntimeLevels, plus camera(vm) → world position of the view.
  // deterministic: a fixed amount of work per tick instead of a time budget, so a test run gives the same result each
  // time; 'all' finishes everything at once (pictures).
  constructor(source,hooks,{deterministic=false}={}){
    Object.assign(this,{source,hooks,deterministic,settings:source.settings,records:new Map(),watchers:new Set(),saved:new Map(),gone:new Set(),moved:new Map(),layers:new Map(),navigation:new Map(),elapsed:0,job:null,disposed:false});
    this.stats={loads:0,unloads:0,blocked:0,steps:0,slowestStepMs:0,slowestFrameMs:0};
    for(const cell of source.cells)this.records.set(cell.key,{cell,status:'unloaded',objects:new Set(),distance:Infinity});
    for(const [name,loaded] of source.layers)this.layers.set(name,loaded);
  }
  // watch(({type:'loaded'|'unloading'|'unloaded',cell,objects})=>{}): for engine code that owns things per cell.
  watch(fn){this.watchers.add(fn);return()=>this.watchers.delete(fn);}
  async announce(type,record,objects){const {key,layer,min,max,level}=record.cell,cell={key,layer,min,max,level};for(const fn of this.watchers)await fn({type,cell,objects});
    const name={loaded:'onCellLoaded',unloaded:'onCellUnloaded'}[type];if(name&&this.vm.active&&this.vm.bindings.some(b=>b.root.nodes.some(n=>n.key===name)))for(const b of [...this.vm.bindings])if(b.root.nodes.some(n=>n.key===name))await this.vm.emit(b,name,{cell:key,center:min.map((v,i)=>(v+max[i])/2),size:min.map((v,i)=>max[i]-v)});}
  sources(vm){const list=[],add=(position,extra=0,id='')=>{if(position?.every(Number.isFinite))list.push({position:[...position],extra,id});};
    for(const o of vm.objects){const p=enabledComponent(o,'StreamingSource');if(p)add(sceneWorldPosition(o,vm.objects),p.radius>0?p.radius-this.settings.range:0,o.id);}
    for(const id of this.hooks.pawns?.(vm)||[this.hooks.pawn?.()]){const o=id&&vm.object(id);if(o&&!list.some(s=>s.id===o.id))add(sceneWorldPosition(o,vm.objects),0,o.id);}
    add(this.hooks.camera?.(vm),0,'camera');if(this.area)list.push(this.area);return list;}
  layerLoaded(name){return !name||this.layers.get(name)!==false;}
  select(vm,step){
    const {axes,range,cellSize}=this.settings,previous=this.last,sources=this.sources(vm),points=[];
    for(const s of sources){points.push(s);const before=previous?.find(p=>p.id===s.id);if(before&&step>0){const ahead=s.position.map((v,i)=>v+(v-before.position[i])/step*LOOK_AHEAD);if(Math.hypot(...ahead.map((v,i)=>v-s.position[i]))<range*2)points.push({...s,position:ahead,ahead:true});}}
    this.last=sources;
    // The level always has something loaded: without any source the origin counts as one.
    if(!points.length)points.push({position:[0,0,0],extra:0,id:''});
    for(const r of this.records.values()){let near=Infinity,inside=false;for(const p of points){const d=cellDistance(r.cell,p.position,axes);if(d===0&&!p.ahead)inside=true;near=Math.min(near,d-p.extra);}
      r.distance=near;r.inside=inside;const on=this.layerLoaded(r.cell.layer);r.wanted=on&&(near<=range||r.status==='loaded'&&near<=range+cellSize*.25);}
  }
  next(){let load=null,unload=null;for(const r of this.records.values()){if(r.wanted&&r.status==='unloaded'&&(!load||r.distance<load.distance))load=r;else if(!r.wanted&&r.status==='loaded'&&(!unload||r.distance>unload.distance)&&(!this.standIns||this.standIns.covers(r.cell.key)))unload=r;}
    // Every third piece of work may be an unload, so memory goes down while the player keeps moving.
    if(unload&&(!load||this.stats.unloads*2<this.stats.loads&&!load.inside))return this.unload(unload);return load&&this.load(load);}
  async work(job){const at=performance.now();this.working=true;let result;try{result=await job.next();}finally{this.working=false;}this.stats.steps++;this.stats.slowestStepMs=Math.max(this.stats.slowestStepMs,performance.now()-at);return result;}
  async drain(done=()=>false){while(!done()){this.job??=this.next();if(!this.job)return;if(this.waiting){await this.waiting.promise;this.waiting=null;}const {done:ended,value}=await this.work(this.job);if(ended)this.job=null;else if(value)await value.wait;}}
  current(vm){return !this.disposed&&vm.active&&!vm.stopping;}
  async tick(delta,vm){
    if(this.disposed||!this.vm)return;this.elapsed+=delta;if(this.area&&(this.area.time-=delta)<0)this.area=null;
    if(!this.settled){this.settled=true;for(const r of this.records.values())if(r.keep)for(const id of r.objects){const o=vm.object(id);if(o)this.remember(r,o,vm.bindings);}}const at=performance.now();
    // Far cells drawn as one mesh each (world-stand-ins.js), when the platform draws.
    const standing=this.standIns?.update(this.records,this.last||[],delta,name=>this.layerLoaded(name));if(this.deterministic)await standing;
    if(this.elapsed>=SELECT_EVERY){this.select(vm,this.elapsed);this.elapsed=0;
      // Ground under a source is never missing: when loading was not fast enough, this frame waits for it.
      const missing=()=>[...this.records.values()].some(r=>(r.inside||this.deterministic==='all')&&r.wanted&&r.status!=='loaded');
      if(missing()){this.stats.blocked++;await this.drain(()=>!missing());}}
    let steps=0;const budget=this.settings.budgetMs;
    while(this.current(vm)&&(this.deterministic?steps<16:performance.now()-at<budget)){this.job??=this.next();if(!this.job)break;
      if(this.waiting){if(this.waiting.error)throw this.waiting.error;if(!this.waiting.ready)break;this.waiting=null;}
      const {done,value}=await this.work(this.job);steps++;if(done)this.job=null;else if(value){if(this.deterministic)await value.wait;else{const wait=this.waiting={ready:false,promise:value.wait};value.wait.then(()=>{wait.ready=true;},error=>{wait.error=error;});}}}
    this.stats.slowestFrameMs=Math.max(this.stats.slowestFrameMs,performance.now()-at);
  }
  // Before the first frame: everything in range is there when the level begins. beginPlay follows with all other objects.
  async open(vm){this.vm=vm;this.opening=true;for(const [id,data] of this.source.navigation){const o=vm.object(id),mesh=new TiledNavigationMesh(data);this.navigation.set(id,mesh);if(o)setNavigationMesh(o,mesh);}this.readLayers(vm);this.select(vm,0);try{await this.drain();}finally{this.opening=false;}}
  readLayers(vm){for(const o of vm.objects){const p=enabledComponent(o,'DataLayer');if(p?.layer&&!this.layers.has(p.layer))this.layers.set(p.layer,p.loaded);}}

  rows(record){const rows=[...this.source.rows(record.cell.key).filter(o=>!this.exiled?.has(o.id)),...(this.moved.get(record.cell.key)||[]).map(text=>JSON.parse(text))].filter(o=>!this.gone.has(o.id)&&!this.vm.object(o.id));
    for(const o of rows){const state=this.saved.get(o.id);if(state)this.apply(o,state);}return rows;}
  apply(o,state){const next=JSON.parse(state.object);for(const key of Object.keys(o))if(!(key in next)&&!transient.has(key))delete o[key];Object.assign(o,next);touchTransform(o);touchComponents(o);}
  async *load(record){
    const {vm,hooks}=this;record.status='loading';const rows=this.rows(record);record.objects.clear();record.keep=new Map();yield;
    // Procedural content belongs to its cell and is the same each time.
    if(this.source.generate)for await(const made of this.source.generate(record.cell)){rows.push(...made.filter(o=>!this.gone.has(o.id)&&!this.exiled?.has(o.id)&&!vm.object(o.id)));yield;}
    const started=[];let chunk=[],size=0;const list=trees(rows);
    const place=async function*(part){
      const objects=part.flatMap(t=>t.rows);
      for(const o of objects){const group=await hooks.build(o),ready=group?.userData.ready;if(ready)yield {wait:ready};}
      for(const o of objects){const group=hooks.mesh(o.id),parent=parentOf(o)&&hooks.mesh(parentOf(o));if(group&&parent)parent.add(group);}
      const actors=objects.some(o=>o.blueprintAsset),loaded=actors||objects.some(o=>o.prefabLink)?await hooks.prepare(objects):null;if(!loaded)for(const o of objects)o.actorClasses=actorClassNames(o);yield;
      vm.objects.push(...objects);for(const o of objects)record.objects.add(o.id);const bindings=loaded?vm.addBindings(loaded.bindings,loaded.inputAssets):[];
      await hooks.preparePhysics(objects,vm);this.restoreVariables(bindings);
      await initializeSpawn(vm,bindings,{startActor:this.opening?()=>{}:hooks.startActor,startSystems:this.opening?()=>{}:hooks.startSystems},objects,{beginPlay:!this.opening});
      // Values that beginPlay sets again are put back to what they were.
      if(!this.opening)for(const o of objects){const state=this.saved.get(o.id);if(state&&vm.object(o.id)===o){this.apply(o,state);await hooks.update?.(o);}}
      this.restoreVariables(bindings);for(const o of objects)this.remember(record,o,bindings);started.push(...objects);yield;
    }.bind(this);
    for(let i=0;i<list.length;i++){chunk.push(list[i]);size+=list[i].rows.length;if(size>=CHUNK||i===list.length-1||list[i].live){yield* place(chunk);chunk=[];size=0;}}
    for(const [id,tile] of this.source.navigationTiles(record.cell.key)){this.navigation.get(id)?.addTile(record.cell.key,tile);yield;}
    record.status='loaded';this.stats.loads++;this.readLayers(vm);hooks.changed?.();await this.announce('loaded',record,started);
  }
  restoreVariables(bindings){for(const b of bindings){const state=this.saved.get(b.self);if(state?.variables)for(const [key,value] of Object.entries(JSON.parse(state.variables)))b.variables.set(key,value);}}
  // What an object looked like when it came in; compared when it leaves. Plain scenery costs one string.
  remember(record,o,bindings){const own=bindings.find(b=>b.self===o.id),live=!!own||!!o.velocity||objectComponents(o).some(c=>c.type.startsWith('Rigidbody'));record.keep.set(o.id,live?{object:capture(o),variables:own?JSON.stringify(Object.fromEntries(own.variables)):''}:{revision:revision(o)});}
  store(record,o){const before=record.keep.get(o.id),b=this.vm.bindings.find(b=>b.self===o.id);if(before?.revision!==undefined&&before.revision===revision(o))return;const object=capture(o),variables=b?JSON.stringify(Object.fromEntries(b.variables)):'';if(before&&before.object===object&&before.variables===variables)return;this.saved.set(o.id,{object,variables});}
  async *unload(record){
    const {vm,hooks}=this,{axes,cellSize}=this.settings;record.status='unloading';
    const objects=[...record.objects].map(id=>vm.object(id)),alive=objects.filter(Boolean);for(const id of record.objects)if(!vm.object(id))this.gone.add(id);
    await this.announce('unloading',record,alive);yield;
    let ids=new Set(),chunk=[];
    const remove=async()=>{const leaving=chunk;chunk=[];ids=new Set(leaving.map(o=>o.id));
      for(const o of leaving)this.store(record,o);
      for(const o of [...leaving].reverse()){o.destroying=true;for(const b of vm.bindings.filter(b=>b.self===o.id))await vm.emit(b,'endPlay',{reason:'CellUnloaded'});await hooks.release(o,vm);}
      vm.bindings=vm.bindings.filter(b=>!ids.has(b.self));for(let i=vm.objects.length-1;i>=0;i--)if(ids.has(vm.objects[i].id))vm.objects.splice(i,1);
      for(const o of leaving){record.objects.delete(o.id);hooks.remove(o);}await hooks.synchronize?.();};
    for(const {rows} of trees(alive)){
      const root=rows[0].id,top=rows.find(o=>!rows.some(p=>p.id===parentOf(o)))||rows[0];
      // Carried by something that stays (or by an object of another cell): it stays too.
      if(parentOf(top)&&vm.object(parentOf(top))){this.adopt(record,rows,null);continue;}
      // It wandered into another cell: that cell owns it from now on.
      if(!record.cell.always&&root){const at=sceneWorldPosition(top,vm.objects),home=record.cell;if(axes.some(a=>at[a]<home.min[a]-.01||at[a]>home.max[a]+.01)){const target=this.cellAt(at);if(target!==record){this.adopt(record,rows,target);if(target.status==='loaded'||target.status==='loading')continue;for(const o of rows)target.objects.delete(o.id);}}}
      chunk.push(...rows);if(chunk.length>=CHUNK){await remove();yield;}
    }
    if(chunk.length)await remove();for(const [id] of this.source.navigationTiles(record.cell.key))this.navigation.get(id)?.removeTile(record.cell.key);
    record.objects.clear();record.keep=null;record.status='unloaded';this.stats.unloads++;vm.refreshActorReferences();hooks.changed?.();await this.announce('unloaded',record,[]);
  }
  cellAt(at){const {axes,cellSize}=this.settings,grid=axes.map(a=>Math.floor(at[a]/cellSize)),key='L0_'+grid.join('_');let r=this.records.get(key);if(!r){const min=at.map(v=>v-1),max=at.map(v=>v+1);this.records.set(key,r={cell:{key,level:0,layer:'',x:grid[0],z:grid[1],min,max,objects:[]},status:'unloaded',objects:new Set(),distance:Infinity});}return r;}
  // Moves a tree of objects to another cell, or out of all cells when there is no target.
  adopt(record,rows,target){for(const [key,list] of this.moved)this.moved.set(key,list.filter(text=>!rows.some(o=>o.id===JSON.parse(text).id)));
    for(const o of rows){record.objects.delete(o.id);this.store(record,o);if(!target){this.gone.add(o.id);this.saved.delete(o.id);continue;}
      this.exiled??=new Set();this.exiled.add(o.id);if(!this.moved.has(target.cell.key))this.moved.set(target.cell.key,[]);this.moved.get(target.cell.key).push(capture(o));if(target.status==='loaded'||target.status==='loading'){target.objects.add(o.id);(target.keep??=new Map()).set(o.id,record.keep.get(o.id));}}}
  async setLayer(name,loaded){if(typeof name!=='string'||!name.trim())throw Error('데이터 레이어 이름을 적으세요.');if(![...this.records.values()].some(r=>r.cell.layer===name)&&!this.layers.has(name))throw Error('데이터 레이어가 없어요: '+name+'. 있는 레이어: '+(this.layerNames().join(', ')||'없음'));this.layers.set(name,loaded);this.elapsed=SELECT_EVERY;}
  layerNames(){return [...new Set([...this.layers.keys(),...[...this.records.values()].map(r=>r.cell.layer).filter(Boolean)])].sort();}
  loadedAt(position){const {axes}=this.settings;return ![...this.records.values()].some(r=>r.status!=='loaded'&&this.layerLoaded(r.cell.layer)&&cellDistance(r.cell,position,axes)===0);}
  // For a teleport: loads an area now and waits for it, before anything is moved there.
  async loadAround(position,radius){if(!Array.isArray(position)||!position.every(Number.isFinite)||!Number.isFinite(radius)||radius<0)throw Error('불러올 위치와 반경을 확인하세요.');const {range}=this.settings;this.area={position:[...position],extra:Math.min(radius,range)-range,id:'area',time:3};
    const near=()=>[...this.records.values()].filter(r=>this.layerLoaded(r.cell.layer)&&cellDistance(r.cell,position,this.settings.axes)<=Math.min(radius,range));
    this.last=null;if(!this.working)await this.drain(()=>!this.job);
    for(const r of near().sort((a,b)=>a.distance-b.distance))if(r.status==='unloaded')await this.finish(this.load(r));}
  async finish(job){for await(const value of job)if(value)await value.wait;}
  // Everything that differs from the level file, as plain data for a save game.
  save(){for(const r of this.records.values())if(r.status==='loaded')for(const id of r.objects){const o=this.vm.object(id);if(o)this.store(r,o);else this.gone.add(id);}
    return {version:1,saved:[...this.saved].map(([id,s])=>[id,s.object,s.variables]),gone:[...this.gone],exiled:[...this.exiled||[]],moved:[...this.moved].filter(([,l])=>l.length),layers:[...this.layers]};}
  streamed(){const ids=new Set();for(const r of this.records.values())for(const id of r.objects)ids.add(id);return ids;}
  static validSave(d){return d?.version===1&&Array.isArray(d.saved)&&d.saved.every(r=>Array.isArray(r)&&typeof r[0]==='string'&&typeof r[1]==='string'&&typeof r[2]==='string')&&['gone','exiled'].every(k=>Array.isArray(d[k])&&d[k].every(v=>typeof v==='string'))&&Array.isArray(d.moved)&&d.moved.every(r=>typeof r?.[0]==='string'&&Array.isArray(r[1])&&r[1].every(v=>typeof v==='string'))&&Array.isArray(d.layers)&&d.layers.every(r=>typeof r?.[0]==='string'&&typeof r[1]==='boolean');}
  // The cells leave without being remembered, then the saved state is what the level continues from.
  async restore(data){if(!RuntimePartition.validSave(data))throw Error('저장 슬롯의 월드 셀 데이터가 올바르지 않아요.');if(this.working)throw Error('월드 셀이 시작되는 동안에는 저장을 불러올 수 없어요.');await this.drain(()=>!this.job);for(const r of [...this.records.values()])if(r.status==='loaded')await this.finish(this.unload(r));
    this.saved=new Map(data.saved.map(([id,object,variables])=>[id,{object,variables}]));this.gone=new Set(data.gone);this.exiled=new Set(data.exiled);this.moved=new Map(data.moved);this.layers=new Map(data.layers);
    for(const [key,list] of this.moved)if(list.length&&!this.records.has(key))this.cellAt(JSON.parse(list[0]).position);this.last=null;}
  async restart(){this.select(this.vm,0);await this.drain();}
  inspect({offset=0,limit=64,status='',near}={}){
    if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>4096)throw Error('셀 조회 페이지를 확인하세요. limit은 1~4096이에요.');
    const {axes}=this.settings,all=[...this.records.values()],count=s=>all.filter(r=>r.status===s).length,rows=all.filter(r=>(!status||r.status===status)&&(!near||cellDistance(r.cell,near,axes)===0)).sort((a,b)=>a.distance-b.distance||(a.cell.key<b.cell.key?-1:1));
    return {enabled:true,cellSize:this.settings.cellSize,range:this.settings.range,budgetMs:this.settings.budgetMs,cells:all.length,loaded:count('loaded'),loading:count('loading'),unloading:count('unloading'),objects:{total:this.source.total,alwaysLoaded:this.source.persistentCount,inLoadedCells:all.reduce((n,r)=>n+r.objects.size,0),world:this.vm?.objects.length||0},changedObjects:this.saved.size,destroyedObjects:this.gone.size,
      ...(this.standIns?{standIns:this.standIns.inspect()}:{}),sources:(this.last||[]).map(s=>({object:s.id,position:s.position.map(v=>Math.round(v*100)/100)})),dataLayers:this.layerNames().map(name=>({name,loaded:this.layerLoaded(name)})),stats:{...this.stats,slowestStepMs:Math.round(this.stats.slowestStepMs*100)/100,slowestFrameMs:Math.round(this.stats.slowestFrameMs*100)/100},
      offset,total:rows.length,nextOffset:offset+limit<rows.length?offset+limit:null,items:rows.slice(offset,offset+limit).map(r=>({cell:r.cell.key,status:r.status,distance:Number.isFinite(r.distance)?Math.round(Math.max(0,r.distance)*10)/10:null,objects:r.status==='loaded'?r.objects.size:r.cell.objects.length,min:r.cell.min,max:r.cell.max,...(r.cell.layer?{layer:r.cell.layer}:{})}))};
  }
  toJSON(){return this.inspect({limit:4096});}
  dispose(){this.standIns?.dispose();this.disposed=true;this.job=null;this.watchers.clear();}
}
