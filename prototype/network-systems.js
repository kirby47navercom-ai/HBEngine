// How the state of other engine systems travels with a replicated object. read runs on the server and gives JSON per
// field; apply runs on a client and starts the same thing there. holds: that system moves the object itself right now, so
// the replicated position waits. Ragdolls and debris are only looks: each machine simulates its own from the same start.
import {objectComponents} from './scene-components.js';
import {touchComponents} from './object-revision.js';
const round=v=>Math.round(v*1000)/1000,attachKeys=['enabled','anchor','anchorName','position','rotation','scale'];
export function networkSystems(host){
  const attachment=o=>objectComponents(o).find(c=>c.type==='SkeletalAttachment');
  return {
    read({vm},o){
      const out={},attached=o.components?.length?attachment(o):null;if(attached)out.attachment=Object.fromEntries(attachKeys.filter(k=>attached.properties?.[k]!==undefined).map(k=>[k,attached.properties[k]]));
      const fall=vm.ragdolls?.fallen?.(o);if(fall!==undefined)out.ragdoll=fall;const broken=vm.destruction?.broken?.(o);if(broken!==undefined)out.destruction=broken;
      const graph=host.animationPlayer?.(o.id);if(graph?.parameters?.size){const values={};for(const p of graph.data.parameters)values[p.name]=p.type==='trigger'?graph.fired?.[p.name]||0:p.type==='float'?round(graph.parameters.get(p.name)):graph.parameters.get(p.name);out.animation=values;}
      return out;
    },
    async apply({vm},o,entry,key,value,own){
      const run=(name,args)=>host.operation(name,{target:o.id,...args},{self:o.id,root:{components:[]}},vm);
      if(key==='attachment'){const c=attachment(o);if(!c)return false;c.properties={...c.properties,...Object.fromEntries(attachKeys.filter(k=>Object.hasOwn(value||{},k)).map(k=>[k,value[k]]))};touchComponents(o);return true;}
      if(key==='ragdoll'){const now=vm.ragdolls?.fallen?.(o);if(now===undefined||!!now===!!value)return false;if(value)await run('ragdollStart',{bone:'',strength:value.strength||0,balance:value.balance||0});else await run('ragdollStop',{getUp:true,blendTime:.3});return true;}
      if(key==='destruction')return !!await vm.destruction?.follow?.(vm,o,value);
      if(key==='animation'){
        // The owner drives its own animation at once from its own input; everybody else sees what the server has.
        if(own)return false;const graph=host.animationPlayer?.(o.id);if(!graph){entry.pending.add(key);return false;}
        for(const p of graph.data.parameters){const next=value?.[p.name];if(next===undefined)continue;if(p.type!=='trigger')graph.setParameter(p.name,next,p.type);else{const seen=entry.triggers?.[p.name];(entry.triggers??={})[p.name]=next;if(seen!==undefined&&next>seen)graph.setParameter(p.name,true,'trigger');}}return false;
      }
      return false;
    },
    holds({vm},o,entry){return !!vm.ragdolls?.fallen?.(o)||!!vm.destruction?.broken?.(o)?.bonds||!!entry.value.parent&&(o.parentId||o.parent)===entry.value.parent&&attachment(o)?.properties?.enabled===true;},
  };
}
