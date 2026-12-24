// Stand-ins of far cells: only what changed is built again, one picture with them looks like the whole level, and during a
// flight every cell is always covered by the real thing or by a full stand-in. node tools/check-world-hlod.mjs [logic]
import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import {Group} from 'three';
import {createProject} from './project-manifest.mjs';import {largeLevel} from './large-level.mjs';import {place,shot} from './native-shot.mjs';import {buildWorldHlodThread,packWorldHlod} from './world-hlod.mjs';import {openWorldHlod,hlodCookDirectory} from './world-hlod-files.mjs';import {WorldStandIns} from '../prototype/world-stand-ins.js';
await fs.mkdir('native/build',{recursive:true});const work=await fs.mkdtemp(path.resolve('native/build/world-hlod-')),result={passed:true};
try{
  const level=largeLevel({size:1536,props:1500,plants:6000,crates:0});
  const record=await createProject('Hlod',path.join(work,'Hlod'),'3d'),root=path.dirname(record.file),at=record.manifest.startupScene,scene=JSON.parse(await fs.readFile(path.join(root,at),'utf8'));
  for(const [name,data] of Object.entries(level.files))await fs.writeFile(path.join(root,name),JSON.stringify(data));const save=objects=>fs.writeFile(path.join(root,at),JSON.stringify({...scene,objects,runtime:{...scene.runtime,...level.runtime}}));await save(level.objects);
  const build=async()=>(await buildWorldHlodThread(record.file,[at]))[0].stats,first=await build();assert(first.cells>=144&&first.blocks>=9&&first.built===first.cells+first.blocks);assert(first.triangles<first.sourceTriangles*1.6);
  assert.equal((await build()).built,0,'nothing changed, nothing built');
  const moved=structuredClone(level.objects),row=moved.find(o=>o.id==='block10');row.position[1]+=3;await save(moved);const again=await build();assert(again.built>=1&&again.built<=4,'one moved object: its cell and block only, built '+again.built);
  const {index,load}=await openWorldHlod(record.project,at);
  for(const tile of Object.values(index.cells))assert(tile.error<4,'cell error '+tile.error);
  const content=new Map([[at,await fs.readFile(path.join(root,at))]]),packed=await packWorldHlod(record.project,content,[at],{projectFile:record.file});assert(packed.cells===first.cells&&[...content.keys()].filter(k=>k.startsWith(hlodCookDirectory)).length>=packed.cells);
  result.build={...first,rebuilt:again.built,packedKB:Math.round(packed.bytes/1024)};
  // A flight over it with loading that takes time, as the partition does it.
  const world=new Group(),stand=new WorldStandIns(world,{index,load},{range:256,axes:[0,2]}),records=new Map(Object.entries(index.cells).map(([key,t])=>[key,{status:'unloaded',wanted:false,cell:{key,min:t.min,max:t.max,layer:''}}]));let gaps=0,seen=new Set(),started=false;
  for(let f=0;f<1500;f++){const x=-700+Math.max(0,f-120)*1.0,points=[{position:[x,20,Math.sin(f/200)*200],extra:0}];
    for(const r of records.values()){const d=Math.hypot(...[0,2].map(k=>Math.max(r.cell.min[k]-points[0].position[k],0,points[0].position[k]-r.cell.max[k])));r.wanted=d<=256;if(r.wanted&&r.status==='unloaded'){r.status='loading';r.at=f+20;}if(r.status==='loading'&&f>=r.at)r.status='loaded';if(!r.wanted&&r.status==='loaded'&&stand.covers(r.cell.key))r.status='unloaded';}
    const before=new Map(stand.tiles.map(t=>[t,t.alpha]));stand.update(records,points,1/60);await new Promise(done=>setTimeout(done,2));for(const t of stand.tiles)assert(Math.abs(t.alpha-before.get(t))<=1/60/.6+1e-9,'fades, never jumps');
    if(f>=120){started=true;for(const t of stand.cells.values()){const r=records.get(t.name);if(r.status!=='loaded'&&t.alpha<1&&!(t.block?.alpha>=1))gaps++;}}
    const s=stand.inspect();if(s.cells&&s.blocks)seen.add('both');}
  assert(started&&seen.has('both'));assert.equal(gaps,0,'a cell without anything to see');stand.dispose();assert.equal(world.children.length,0);
  if(process.argv[2]!=='logic'){
    const camera={position:[-500,60,-500],target:[300,-20,300]},options={objects:level.objects,files:level.files,camera,size:[960,540],frames:60},prepare=r=>buildWorldHlodThread(r.file,[r.manifest.startupScene]);
    const whole=await shot(work,{...options,runtime:{...level.runtime,worldPartition:false}}),bare=await shot(work,{...options,runtime:{...level.runtime,partitionHlod:false}}),far=await shot(work,{...options,runtime:level.runtime,prepare});
    const difference=(a,b)=>{let n=0;for(let i=0;i<a.pixels.length;i+=4)for(let k=0;k<3;k++)n+=Math.abs(a.pixels[i+k]-b.pixels[i+k]);return n/(a.pixels.length/4)/3;};
    result.picture={withStandIns:+difference(whole,far).toFixed(2),without:+difference(whole,bare).toFixed(2),calls:[whole,far].map(s=>s.renderer.calls??s.renderer.drawCalls)};if(process.env.KEEP)for(const [name,s] of Object.entries({whole,bare,far}))await s.save(path.join(process.env.KEEP,'hlod-'+name+'.png'));
    assert(far.stats.worldPartition.standIns.blocks>0);assert(result.picture.withStandIns<result.picture.without/4,JSON.stringify(result.picture));}
  console.log(JSON.stringify(result));
}finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
process.exit(0);
