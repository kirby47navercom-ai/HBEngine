// Visual effects in an editor viewport: the Visual Effect components of the shown objects play on wall time.
import {componentDefaults} from '../prototype/scene-components.js';
import {EffectRendering} from '../prototype/effect-rendering.js';
import {VfxInstance,compiledEffect,colliderRows} from '../prototype/vfx-world.js';
import {effectError} from '../prototype/vfx-graph.js';
export function editorEffects({world,renderer,groups,read,loadTexture,loadModel}){
  let rendering=null;const items=new Map();
  return {
    // Returns true while something still moves. replay loads the files again and starts over.
    tick(objects,delta,replay=false){
      const live=new Set();if(replay)items.clear();
      for(const o of objects)for(const c of o.components||[]){if(c.type!=='VisualEffect')continue;const p={...componentDefaults('VisualEffect'),...c.properties},group=groups.get(o.id);if(p.enabled===false||!p.effect||!group)continue;
        const key=o.id+':'+c.id;live.add(key);let row=items.get(key);
        if(!row){items.set(key,row={instance:null,error:''});Promise.resolve(read(p.effect)).then(data=>{const error=effectError(data);if(error)throw Error(error);const instance=new VfxInstance(key,compiledEffect(data),{seed:p.seed});instance.rendered=true;for(const v of p.parameters||[])instance.setParameter(v?.name,v?.value);instance.play();row.instance=instance;}).catch(error=>{row.error=p.effect+': '+error.message;});}
        row.group=group;row.objectId=o.id;row.order=p.sortingOrder||0;row.shown=p.visible!==false;row.wind=p.wind;}
      for(const key of items.keys())if(!live.has(key))items.delete(key);
      if(!items.size&&!rendering)return false;rendering??=new EffectRendering({world,renderer,groupOf:id=>groups.get(id)||null,loadTexture,loadModel});
      const rows=[];let near=null,moving=false;for(const row of items.values()){if(!row.instance){moving=moving||!row.error;continue;}const i=row.instance;row.group.updateWorldMatrix(true,false);
        // Loops the preview of an effect that is over, after a short pause.
        if(i.finished){row.rest=(row.rest||0)+delta;if(row.rest>.7){row.rest=0;i.restart();}}
        const wind=renderer.hbWindAt?.(row.group.matrixWorld.elements.slice(12,15))||[0,0,0];i.advance(delta,row.group.matrixWorld.clone(),wind.map((v,k)=>v+(row.wind?.[k]||0)));if(i.effect.emitters.some(e=>e.collides.includes('scene')))near??=row.group.matrixWorld;moving=true;rows.push({instance:i,objectId:row.objectId,visible:row.shown&&row.group.visible,order:row.order});}
      const at=near?.elements;rendering.sync(rows,near?colliderRows(objects.filter(o=>groups.has(o.id)),{x:at[12],y:at[13],z:at[14]},{matrixOf:o=>{const g=groups.get(o.id);g.updateWorldMatrix(true,false);return g.matrixWorld;}}):null);return moving;
    },
    state(){return [...items].map(([id,row])=>({id,...(row.instance?row.instance.state():{alive:0,error:row.error})}));},
    dispose(){rendering?.dispose();rendering=null;items.clear();},
  };
}
