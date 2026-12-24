// Save Game with a world that changed: spawned actors, destroyed level objects and blueprint values come back in a new session
// and after more changes in the same session. A damaged save is refused and leaves the world as it was.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createAsset} from '../prototype/asset-documents.js';
import {connect,makeNode} from '../prototype/blueprint-model.js';
import {createPlacedObject} from '../prototype/placement-catalog.js';
import {createProject} from './project-manifest.mjs';
import {runProject} from './run-project.mjs';

const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/save-world-'));process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
try{
  const record=await createProject('SaveWorld',work,'3d'),dir=path.dirname(record.file),enemy='Assets/BP_Enemy.hbblueprint.json';
  // Every session starts with two enemies of its own; an enemy counts its begin plays in a variable.
  const foe=createAsset('blueprint','BP_Enemy');foe.kind??='cube';foe.variables=[{id:'power',name:'power',type:'float',container:'single',value:1}];foe.components=[...(foe.components||[]),{id:'body',name:'Mesh',type:'MeshRenderer',properties:{mesh:'cube'}}];
  const game=createAsset('blueprint','BP_Game');let last=['beginPlay','then'];for(const x of [5,8]){const n=makeNode('sceneSpawn');n.inputValues={...n.inputValues,blueprintOrPrefab:enemy,transform:{position:[x,1,0],rotation:[0,0,0],scale:[1,1,1]}};game.nodes.push(n);assert.ok(connect(game,{node:last[0],pin:last[1]},{node:n.id,pin:'exec'}).ok);last=[n.id,'then'];}
  await record.project.write(enemy,JSON.stringify(foe));await record.project.write('Assets/BP_Game.hbblueprint.json',JSON.stringify(game));
  const file=path.join(dir,record.manifest.startupScene),data=JSON.parse(await fs.readFile(file,'utf8')),cube=(id,position)=>Object.assign(createPlacedObject('cube',{id}),{position});
  data.objects.push(Object.assign(cube('Game',[0,0,0]),{blueprintAsset:'Assets/BP_Game.hbblueprint.json'}),cube('Coin',[1,0,0]),cube('Crate',[2,0,0]),cube('Wall',[3,0,0]));await fs.writeFile(file,JSON.stringify(data));
  const values=new Map(),storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k),keys:()=>[...values.keys()]},key='hbengine.savegame.One';
  const play=async steps=>{const errors=[];await runProject(record.file,{frames:40,storage,beforeFrame:async(f,vm,services)=>{try{await steps[f]?.(vm,(k,a)=>services.operation(k,a,vm.bindings.find(b=>b.self==='Game'),vm));}catch(e){errors.push(e);}}});if(errors[0])throw errors[0];};
  const enemies=vm=>vm.objects.filter(o=>o.spawnAsset===enemy&&o.spawnRoot===o.id),variables=(vm,id)=>vm.bindings.find(b=>b.self===id).variables,near=(a,b)=>a.every((v,i)=>Math.abs(v-b[i])<1e-6);
  let kept;
  await play({5:async(vm,op)=>{const [a,b]=enemies(vm);kept=a.id;a.position=[20,4,6];variables(vm,a.id).set('power',7);await op('sceneDestroy',{target:b.id});await op('sceneDestroy',{target:'Coin'});vm.object('Crate').position=[2,9,0];await op('saveGame',{slot:'One'});}});
  const same=vm=>{const list=enemies(vm);assert.deepEqual(list.map(o=>o.id),[kept],'only the enemy of the save');assert.ok(near(list[0].position,[20,4,6]),'where it was: '+list[0].position);assert.equal(variables(vm,kept).get('power'),7,'its value');assert.equal(vm.object('Coin'),undefined,'the coin stays taken');assert.ok(near(vm.object('Crate').position,[2,9,0]));assert.equal(vm.object('Wall').position[0],3);assert.equal(new Set(vm.objects.map(o=>o.id)).size,vm.objects.length);assert.equal(vm.bindings.filter(b=>b.self===kept).length,1);};
  await play({
    5:async(vm,op)=>{assert.equal(enemies(vm).length,2);assert.ok(vm.object('Coin'));const before=JSON.stringify(vm.objects.map(o=>o.id)),good=values.get(key),broken=JSON.parse(good);broken.objects.find(o=>o.id==='Wall').position[0]='x';values.set(key,JSON.stringify(broken));
      await assert.rejects(op('loadGame',{slot:'One'}),/검증/);assert.equal(JSON.stringify(vm.objects.map(o=>o.id)),before,'a refused save changes nothing');values.set(key,good);await op('loadGame',{slot:'One'});same(vm);},
    // The same session: the enemy and a level object are destroyed and a new enemy appears, then the save is loaded again.
    15:async(vm,op)=>{same(vm);await op('sceneDestroy',{target:kept});await op('sceneDestroy',{target:'Crate'});await op('sceneSpawn',{blueprintOrPrefab:enemy,transform:{position:[0,0,0],rotation:[0,0,0],scale:[1,1,1]}});assert.equal(vm.object('Crate'),undefined);await op('loadGame',{slot:'One'});same(vm);},
    30:async vm=>same(vm)});
  // A save written before this record existed still opens.
  const old=JSON.parse(values.get(key));delete old.removed;values.set(key,JSON.stringify(old));await play({5:async(vm,op)=>{await op('loadGame',{slot:'One'});assert.deepEqual(enemies(vm).map(o=>o.id),[kept]);assert.ok(vm.object('Coin'));}});
  console.log(JSON.stringify({passed:true,sessions:3}));
}finally{await fs.rm(work,{recursive:true,force:true});}
