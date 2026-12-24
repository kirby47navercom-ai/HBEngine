// Draws the stand-ins of far cells (tools/world-hlod.mjs builds them): one mesh per cell, one per block of cells further out.
// What takes over is always fully visible before what it replaces fades away, so nothing blinks and nothing is missing.
import {BufferAttribute,BufferGeometry,Mesh,MeshStandardMaterial} from 'three';
import {cellDistance} from './world-partition.js';

const FADE=.6;
export class WorldStandIns{
  // load(file) → {positions,normals,colors,indices,center}. instant: no fading (pictures and repeatable runs).
  constructor(world,{index,load},{range,axes,instant=false,error=()=>{}}){
    Object.assign(this,{world,load,range,axes,instant,error,tiles:[],cells:new Map(),busy:0,disposed:false});this.material=new MeshStandardMaterial({vertexColors:true,roughness:.95,metalness:0});
    const add=(row,extra)=>{const t={...row,...extra,alpha:0,wanted:0,mesh:null,failed:false};this.tiles.push(t);return t;};
    for(const [key,row] of Object.entries(index.cells))this.cells.set(key,add(row,{name:key,block:null}));
    for(const [key,row] of Object.entries(index.blocks)){const block=add(row,{name:'block '+key,parts:row.cells.map(k=>this.cells.get(k)).filter(Boolean)});for(const c of block.parts)c.block=block;}
    this.tiles.sort((a,b)=>(b.parts?1:0)-(a.parts?1:0));// a block covers 16 cells: read those first
    this.reach=range+index.cellSize*.5;// how near a block is replaced by its cells: each cell shown costs draw work
  }
  // The stand-in of a cell is fully there (or does not exist): the real content may go.
  covers(key){const t=this.cells.get(key);return !t||t.failed||t.alpha>=1||!!t.block&&t.block.alpha>=1;}
  update(records,points,delta,layerOn=()=>true){
    if(this.disposed)return;const full=t=>t.failed||t.alpha>=1,near=t=>!points.length||points.some(p=>cellDistance(t,p.position,this.axes)-p.extra<=this.reach);
    for(const t of this.tiles)if(t.parts)t.near=near(t);
    for(const t of this.tiles){
      if(t.parts){// A block stays until every cell of it is there by itself.
        const on=!t.near;t.wanted=on||t.alpha>0&&t.parts.some(c=>!full(c)&&records.get(c.name)?.status!=='loaded')?1:0;continue;}
      const r=records.get(t.name),real=r?.status==='loaded'&&r.wanted!==false,hidden=r&&!layerOn(r.cell.layer);
      const on=!hidden&&!real&&(!t.block||t.block.near);t.wanted=on||!hidden&&!real&&t.alpha>0&&t.block&&!full(t.block)?1:0;}
    // One mesh per frame: handing a big one to the renderer takes a few milliseconds.
    const ready=this.tiles.find(t=>t.data);if(ready)this.make(ready);
    const jobs=[];
    for(const t of this.tiles){
      if(t.wanted&&!t.mesh&&!t.failed){if(!t.reading&&!t.data&&(this.busy<4||this.instant)){this.busy++;t.reading=true;jobs.push(this.fetch(t).finally(()=>{this.busy--;t.reading=false;}));}continue;}
      if(!t.mesh)continue;const alpha=this.instant?t.wanted:Math.max(0,Math.min(1,t.alpha+(t.wanted?1:-1)*delta/FADE));if(alpha!==t.alpha){t.alpha=alpha;this.show(t);}
      if(!t.wanted&&!t.alpha&&!t.parts&&!t.block?.near)this.release(t);}
    if(jobs.length&&this.instant)return Promise.all(jobs).then(()=>this.update(records,points,delta,layerOn));
  }
  async fetch(t){try{const data=await this.load(t.key);if(this.disposed)return;t.data=data;if(this.instant){this.make(t);t.alpha=t.wanted;this.show(t);}}
    catch(error){t.failed=true;this.error('먼 셀 메시를 읽지 못했어요: '+t.name+' · '+error.message);}}
  make(t){const d=t.data;t.data=null;const g=new BufferGeometry();g.setAttribute('position',new BufferAttribute(d.positions,3));g.setAttribute('normal',new BufferAttribute(d.normals,3));g.setAttribute('color',new BufferAttribute(d.colors,3));g.setIndex(new BufferAttribute(d.indices,1));
      const mesh=t.mesh=new Mesh(g,this.material);mesh.name='HLOD '+t.name;mesh.userData.hbStandIn=true;// dense and only roughly in place: never hides other objects
    mesh.position.fromArray(d.center);mesh.updateMatrix();mesh.matrixAutoUpdate=false;mesh.receiveShadow=true;mesh.castShadow=false;mesh.visible=false;this.world.add(mesh);}
  show(t){const {mesh}=t;mesh.visible=t.alpha>0;const own=mesh.material!==this.material;if(t.alpha>0&&t.alpha<1){if(!own){mesh.material=this.material.clone();mesh.material.transparent=true;mesh.material.depthWrite=false;}mesh.material.opacity=t.alpha;}else if(own){mesh.material.dispose();mesh.material=this.material;}}
  release(t){t.mesh.removeFromParent();t.mesh.geometry.dispose();if(t.mesh.material!==this.material)t.mesh.material.dispose();t.mesh=null;t.alpha=0;}
  inspect(){const shown=this.tiles.filter(t=>t.alpha>0);return {cells:shown.filter(t=>!t.parts).length,blocks:shown.filter(t=>t.parts).length,fading:shown.filter(t=>t.alpha<1).length,triangles:shown.reduce((n,t)=>n+t.triangles,0),inMemory:this.tiles.filter(t=>t.mesh).length};}
  dispose(){if(this.disposed)return;this.disposed=true;for(const t of this.tiles)if(t.mesh)this.release(t);this.material.dispose();}
}
