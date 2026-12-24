// Makes the objects of the running world the ones of a Save Game record before the saved values are written back: what was
// spawned or still alive when the game was saved is made again, what appeared or was destroyed since is taken out.
import {initializeSpawn} from './runtime-spawn.js';
const parentOf=o=>o.parent||o.parentId||'',levels=new WeakMap();
// Objects of the level file itself. Everything else has a mark: spawned, a game role, part of an added level, a widget.
const authored=o=>!o.spawnRoot&&!o.frameworkRole&&!o.levelInstance&&o.kind!=='widget';
export function rememberLevel(vm){levels.set(vm,vm.objects.filter(authored).map(o=>o.id));}
// Level objects that are gone at the moment of saving; streamed ones are kept by the world partition.
export const removedFromLevel=(vm,streamed=new Set())=>(levels.get(vm)||[]).filter(id=>!vm.object(id)&&!streamed.has(id));
export async function matchWorld(data,vm,{operation,hooks,catalog,binding,valid,streamed=new Set()}){
  if(!Array.isArray(data?.objects)||!Array.isArray(data.variables)||data.objects.some(o=>typeof o?.id!=='string')||data.removed!==undefined&&(!Array.isArray(data.removed)||data.removed.some(id=>typeof id!=='string')))throw Error('저장 슬롯 데이터 검증 실패');
  // Widgets belong to the session that made them.
  const widgets=new Set(data.objects.filter(o=>o.kind==='widget'&&!vm.object(o.id)).map(o=>o.id));if(widgets.size){data.objects=data.objects.filter(o=>!widgets.has(o.id));data.variables=data.variables.filter(v=>!widgets.has(v?.self));}
  const rows=new Map(data.objects.map(o=>[o.id,o])),missing=data.objects.filter(o=>!vm.object(o.id)),made=[],context=binding;
  const destroy=async id=>{if(vm.object(id))await operation('sceneDestroy',{target:id},context,vm);};
  try{
    const other=missing.find(o=>o.levelInstance);if(other)throw Error('저장할 때 열려 있던 추가 레벨을 먼저 불러온 뒤 저장을 불러와 주세요: '+(other.name||other.id));
    for(const o of missing.filter(o=>o.spawnRoot===o.id)){
      if(typeof o.spawnAsset!=='string')throw Error('저장 슬롯 데이터 검증 실패');if(/^Assets\//.test(o.spawnAsset))await catalog?.ensure?.(o.spawnAsset);
      if(vm.object(o.id))continue;const {return:id}=await operation('sceneSpawn',{class:o.spawnAsset,transform:{position:o.position,rotation:o.rotation,scale:o.scale},actorId:o.id},context,vm);if(id)made.push(id);
    }
    const level=missing.filter(o=>authored(o)&&!vm.object(o.id)).map(o=>structuredClone(o));
    if(level.length){
      for(const o of level){delete o.destroying;const group=await hooks.build(o);await group?.userData?.ready;made.push(o.id);}
      const loaded=level.some(o=>o.blueprintAsset||o.prefabLink||o.nativeClass)?await hooks.prepare(level):null;vm.objects.push(...level);
      for(const o of level){const group=hooks.mesh(o.id),parent=parentOf(o)&&hooks.mesh(parentOf(o));if(group&&parent)parent.add(group);}
      const added=loaded?vm.addBindings(loaded.bindings,loaded.inputAssets):[];await hooks.preparePhysics(level,vm);await initializeSpawn(vm,added,{startActor:hooks.startActor,startSystems:hooks.startSystems},level);
    }
    if(!valid(data,vm))throw Error('저장 슬롯 데이터 검증 실패');
  }catch(error){for(const id of made.reverse())await destroy(id);throw error;}
  // Taken out last, so that a refused save leaves the world as it was. The object that asked to load stays to finish its graph.
  const asking=vm.object(binding.self),stays=new Set([binding.self,asking?.spawnRoot]);
  for(const id of data.removed||[])if(!stays.has(id)&&!rows.has(id))await destroy(id);
  for(const o of [...vm.objects])if(o.spawnRoot&&!o.frameworkRole&&!o.levelInstance&&!rows.has(o.id)&&!streamed.has(o.id)&&!stays.has(o.id)&&!stays.has(o.spawnRoot))await destroy(o.id);
}
