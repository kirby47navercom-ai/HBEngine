// Differences between two versions of a blueprint as flat, readable rows: graphs, members, nodes and connections.
import {assetGraphChanges} from './asset-graph-diff.js';
import {graphContext,nodeTitle} from './blueprint-model.js';

const groups=[['variables','variable'],['components','component'],['dispatchers','dispatcher'],['interfaces','interface']];
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const changedKeys=(a,b)=>[...new Set([...Object.keys(a),...Object.keys(b)])].filter(key=>!same(a[key],b[key])).sort();
export function blueprintDiff(before,after){
 const rows=[];
 const members=(from,to,kind,at={})=>{const old=new Map((from||[]).map(v=>[v.id,v])),now=new Map((to||[]).map(v=>[v.id,v]));
  for(const id of new Set([...old.keys(),...now.keys()])){const a=old.get(id),b=now.get(id);if(a&&b&&same(a,b))continue;rows.push({...at,kind,change:!a?'added':!b?'removed':'changed',id,title:String((b||a).name||(b||a).type||id),...(a&&b?{keys:changedKeys(a,b)}:{})});}};
 for(const [key,kind] of groups)members(before[key],after[key],kind);
 for(const key of ['functions','macros'])for(const d of after[key]||[]){const old=(before[key]||[]).find(row=>row.id===d.id);if(d.localVariables||old?.localVariables)members(old?.localVariables,d.localVariables,'localVariable',{view:d.id,graph:d.name});}
 for(const change of assetGraphChanges(before,after)){
  const view=change.path.length?change.path[0]==='construction'?'construction':change.path[1].replace(/^@(id|name)=/,''):'event',definition=[...(after.functions||[]),...(after.macros||[]),...(before.functions||[]),...(before.macros||[])].find(d=>d.id===view||d.name===view),at={view:definition?.id||view,graph:definition?.name||(view==='construction'?'Construction Script':'이벤트 그래프')};
  if(definition&&!change.before||definition&&!change.after)rows.push({...at,kind:'graph',change:change.after?'added':'removed',id:at.view,title:at.graph});
  const contexts=[before,after].map(root=>{try{return graphContext(root,at.view);}catch{return null;}}),name=id=>{for(const context of [contexts[1],contexts[0]]){const n=context?.nodes?.find(row=>row.id===id);if(n)try{return nodeTitle(n,context);}catch{return n.key;}}return id;},alive=id=>contexts[1]?.nodes?.some(n=>n.id===id)?id:undefined;
  for(const n of change.nodes)rows.push({...at,kind:'node',change:n.state==='changed'&&same(n.keys,['position'])?'moved':n.state,id:n.id,title:name(n.id),...(n.state==='changed'?{keys:n.keys}:{}),...(alive(n.id)?{focus:n.id}:{})});
  for(const e of change.edges){const focus=alive(e.to.node)||alive(e.from.node);rows.push({...at,kind:'connection',change:e.state,id:e.id,title:name(e.from.node)+'.'+e.from.pin+' -> '+name(e.to.node)+'.'+e.to.pin,from:e.from,to:e.to,...(focus?{focus}:{})});}
 }
 const counts={};for(const row of rows){const kind=row.kind==='node'||row.kind==='connection'||row.kind==='graph'?row.kind+'s':'members';(counts[kind]??={added:0,removed:0,changed:0,moved:0})[row.change]++;}
 return {same:!rows.length,counts,rows:rows.slice(0,1000),...(rows.length>1000?{moreRows:rows.length-1000}:{})};
}
