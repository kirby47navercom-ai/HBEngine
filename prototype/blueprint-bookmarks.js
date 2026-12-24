// Named view positions of blueprint graphs: x, y is the graph point in the middle of the panel.
import {allGraphContexts,graphViewIds} from './blueprint-model.js';

const inRange=(value,low,high)=>Number.isFinite(value)&&value>=low&&value<=high;
export const validBookmarks=(root,safeId)=>root.bookmarks===undefined||Array.isArray(root.bookmarks)&&root.bookmarks.length<=100&&root.bookmarks.every(b=>b&&safeId(b.id)&&safeId(b.view)&&typeof b.name==='string'&&b.name.trim()&&b.name.length<=80&&inRange(b.x,-20000,20000)&&inRange(b.y,-20000,20000)&&inRange(b.zoom,.1,4))&&new Set(root.bookmarks.map(b=>b.id)).size===root.bookmarks.length;
// Bookmarks of graphs that still exist, with the graph's name.
export const listBookmarks=root=>(root.bookmarks||[]).filter(b=>graphViewIds(root).includes(b.view)).map(b=>({...b,graph:[...(root.functions||[]),...(root.macros||[])].find(d=>d.id===b.view)?.name||(b.view==='construction'?'Construction Script':'이벤트 그래프')}));
// Adds a bookmark (the same name in the same graph moves it) at x, y or at a node, or removes one by id or name.
export function editBookmark(root,{view='event',id,name,x,y,zoom=1,node,remove=false}){
  const rows=root.bookmarks??=[],text=typeof name==='string'?name.trim():'',known=rows.findIndex(b=>id?b.id===id:b.view===view&&b.name===text);
  if(remove){if(known<0)throw Error('책갈피를 찾을 수 없어요: '+(text||id||''));return rows.splice(known,1)[0];}
  if(!text||text.length>80)throw Error('책갈피 이름을 1~80자로 적으세요.');if(!graphViewIds(root).includes(view))throw Error('책갈피를 둘 그래프가 없어요.');
  if(node!==undefined){const at=allGraphContexts(root)[graphViewIds(root).indexOf(view)].nodes.find(n=>n.id===node);if(!at)throw Error('책갈피를 둘 노드가 없어요: '+node);({x,y}=at.position);}
  if(!inRange(x,-20000,20000)||!inRange(y,-20000,20000)||!inRange(zoom,.1,4))throw Error('책갈피 위치(x, y) 또는 node를 확인하세요.');
  if(known<0&&rows.length>=100)throw Error('책갈피는 100개까지 둘 수 있어요.');
  const row={id:known<0?'mark_'+crypto.randomUUID().replaceAll('-',''):rows[known].id,name:text,view,x,y,zoom};if(known<0)rows.push(row);else rows[known]=row;return row;
}
