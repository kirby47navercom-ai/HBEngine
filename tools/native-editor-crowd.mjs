// Crowds in an editor viewport: the Crowd components of the shown objects walk on wall time, over the real colliders of the level.
import {componentDefaults} from '../prototype/scene-components.js';
import {CrowdRendering} from '../prototype/crowd-rendering.js';
import {buildCrowd} from '../prototype/crowd-setup.js';
import {createRigidPhysics} from '../prototype/physics-world.js';
import {Euler,Vector3} from 'three';
export function editorCrowds({world,renderer,groups,read,loadModel}){
  let rendering=null,closed=false,seen='',quiet=0;const items=new Map(),place=(id,v=[0,0,0])=>{const g=groups.get(id);g.updateWorldMatrix(true,false);return new Vector3(...v).applyMatrix4(g.matrixWorld).toArray();};
  async function build(row,objects,key){
    row.key=key;row.building=true;let physics;try{
      physics=createRigidPhysics(structuredClone(objects),{});await physics.ready?.(3);const solid=physics.solids(),yaw=new Euler().setFromRotationMatrix(groups.get(row.id).matrixWorld,'YXZ').y;
      const built=await buildCrowd({object:row.object,properties:row.p,objects,position:place(row.id),yaw,solids:solid.list,library:solid.R,loadModel,readBehavior:read,worldOf:o=>groups.has(o.id)?place(o.id):o.position||[0,0,0],worldPoint:(o,v)=>place(o.id,v)});
      if(!closed&&row.key===key){row.world=built.world;row.looks=built.looks;row.notes=built.notes;row.error='';}
    }catch(error){row.world=null;row.error=error.message;}finally{physics?.dispose?.();row.building=false;}
  }
  return {
    // Returns true while members move or a crowd is being made. A changed level is read again after half a second of quiet.
    tick(objects,delta,replay=false){
      const live=new Set(),rows=[];for(const o of objects){const c=(o.components||[]).find(c=>c.type==='Crowd');if(!c||!groups.has(o.id))continue;const p={...componentDefaults('Crowd'),...c.properties};if(p.enabled===false)continue;live.add(o.id);let row=items.get(o.id);if(!row)items.set(o.id,row={id:o.id,world:null,error:'',notes:[]});row.object=o;row.p=p;rows.push(row);}
      for(const id of items.keys())if(!live.has(id))items.delete(id);if(!items.size&&!rendering)return false;
      const state=rows.length?JSON.stringify(objects.map(o=>[o.id,o.parent,o.position,o.rotation,o.scale,(o.components||[]).filter(c=>/Collider|Rigidbody|WorldCollision|Crowd|Spline|Terrain/.test(c.type)).map(c=>c.properties)])):'';if(state!==seen){seen=state;quiet=performance.now();}
      let moving=false;for(const row of rows){if((row.key!==seen||replay)&&!row.building&&(performance.now()-quiet>500||!row.key))build(row,objects,seen);moving=moving||row.building||row.key!==seen;if(row.world){if(delta>0){row.world.advance(delta);row.world.events.length=0;}moving=true;}}
      rendering??=new CrowdRendering({world,renderer});rendering.sync(rows.filter(r=>r.world&&r.p.visible!==false&&groups.get(r.id).visible).map(r=>({id:r.id,world:r.world,looks:r.looks,shadow:r.p.shadows!==false,settings:{detail:r.p.detail,shadowDistance:r.p.shadowDistance,viewDistance:r.p.viewDistance}})));return moving;
    },
    state(){return [...items.values()].map(r=>{const s=r.world?.stats();return {id:r.id,members:s?.members||0,averageSpeed:s?.averageSpeed||0,stuck:s?.stuck||0,stepMs:s?.stepMs||0,notes:r.notes,error:r.error||rendering?.error||''};});},
    dispose(){closed=true;rendering?.dispose();rendering=null;items.clear();},
  };
}
