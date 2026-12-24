// Saved games and content packs: what came from a pack is marked in the save, so the save still opens without the pack
// and the pack's part is carried along until the pack is back.
const assetPaths=/"((?:Assets|Source)\/[^"\\]+)"/g;
// data: a Save Game record. packOf(path) names the mounted pack an asset belongs to.
export function markPackRows(data,packs,scene='',kept=null){
  const marks={};if(packs?.mounted().length)for(const o of data.objects)for(const [,name] of JSON.stringify(o).matchAll(assetPaths)){const id=packs.packOf(name);if(id){(marks[id]??=[]).push(o.id);break;}}
  const place=scene&&packs?.packOf(scene);if(place)data.scenePack={pack:place,scene};
  for(const [id,rows] of Object.entries(kept||{})){const free=rows.objects.filter(o=>!data.objects.some(x=>x.id===o.id));if(!free.length)continue;data.objects=[...data.objects,...free];data.variables=[...data.variables,...rows.variables.filter(v=>free.some(o=>o.id===v.self))];marks[id]=[...new Set([...(marks[id]||[]),...free.map(o=>o.id)])];}
  if(Object.keys(marks).length)data.packs=marks;return data;
}
// Takes the rows out that belong to a pack and have no object in this world; returns {pack:{objects,variables}}.
export function takePackRows(data,packs,exists,scene=''){
  const kept={};if(!data||typeof data!=='object'||!Array.isArray(data.objects)||!Array.isArray(data.variables))return kept;
  const place=data.scenePack;if(typeof place?.pack==='string'&&place.scene!==scene&&!packs?.mounted().includes(place.pack))throw Error('이 저장은 콘텐츠 팩 "'+place.pack+'"의 장면에서 만들었어요. 팩을 연결하고 그 장면을 연 뒤 불러와 주세요. 저장은 그대로 있어요.');
  if(data.packs&&typeof data.packs==='object')for(const [id,ids] of Object.entries(data.packs)){if(!Array.isArray(ids))continue;const gone=new Set(ids.filter(x=>typeof x==='string'&&!exists(x)));if(gone.size)kept[id]={objects:data.objects.filter(o=>gone.has(o?.id)),variables:data.variables.filter(v=>gone.has(v?.self))};data.objects=data.objects.filter(o=>!gone.has(o?.id));data.variables=data.variables.filter(v=>!gone.has(v?.self));
    // The object is here but the look it had came from the missing pack: only its place and state are restored.
    if(!packs?.mounted().includes(id))data.objects=data.objects.map(o=>{if(!ids.includes(o?.id))return o;const {components,asset,spriteAsset,...rest}=o;return rest;});}
  return kept;
}
