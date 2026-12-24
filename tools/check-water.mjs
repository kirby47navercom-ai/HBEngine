// Water: the wave function, floating bodies, swimming and its events in a running game, and pixels of the hidden native
// player. Fails if a height differs from the drawn wave, floating depends on the frame rate, or the shader ignores depth.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {connect,makeNode} from '../prototype/blueprint-model.js';
import {sceneWorldPosition} from '../prototype/scene-runtime.js';
import {nearestWaters,waterAt,waterBodies,waterSurface} from '../prototype/water.js';
import {createProject} from './project-manifest.mjs';
import {runProject} from './run-project.mjs';
import {place,shot,sunRotation} from './native-shot.mjs';

const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/water-'));process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
const near=(a,b,e,text)=>assert.ok(Math.abs(a-b)<=e,text+': '+a+' / '+b),pictures=process.argv[2]!=='nodes';let games=0;
try{
  // Numbers: a drawn vertex (rest point pushed by the waves) lies exactly on the surface that is asked for at its x, z.
  {const lake=place('lake',{id:'lake',position:[2,3,4],rotation:[0,35,0]},{WaterBody:{waveHeight:1.2,waveLength:7,choppiness:1,seed:5}}),[b]=waterBodies([lake]);let worst=0,low=9,high=-9;
    for(let i=0;i<400;i++){const x=i%20-8,z=Math.floor(i/20)-8,time=i*.37;let px=x,py=3,pz=z;for(const w of b.waves){const a=w.k*(w.x*x+w.z*z)-w.speed*time+w.phase;px+=w.x*w.push*Math.cos(a);pz+=w.z*w.push*Math.cos(a);py+=w.amplitude*Math.sin(a);}worst=Math.max(worst,Math.abs(waterSurface(b,px,pz,time).height-py));low=Math.min(low,py-3);high=Math.max(high,py-3);}
    assert.ok(worst<1e-3,'height at a displaced point: '+worst);assert.ok(low>=-.6&&high<=.6&&high-low>.4,'wave range '+low+' '+high);assert.equal(waterSurface(b,40,4,0),null,'outside the rotated lake');
    assert.equal(waterSurface(waterBodies([structuredClone(lake)])[0],1,2,9).height,waterSurface(b,1,2,9).height,'same seed, same water');
    const river=place('river',{id:'river',position:[0,10,0]},{Spline:{points:[[0,0,0],[0,-2,20]],mode:'linear'},WaterBody:{width:6,waveHeight:0,flowSpeed:2,depth:1}}),bodies=waterBodies([river]),s=waterAt(bodies,[1,8.5,10],0);near(s.height,9,1e-9,'half way down the river');near(s.flow[2],2*20/Math.hypot(2,20),1e-9,'current follows the curve');assert.equal(waterAt(bodies,[3.1,9,10],0),null,'beyond the bank');assert.equal(waterAt(bodies,[0,7,10],0),null,'below the river bed');
    assert.equal(nearestWaters(Array.from({length:20},(_,i)=>waterBodies([place('lake',{id:'n'+i,position:[i*100,0,0]})])[0]),[0,0,0]).length,16);}
  // A game: crates of three densities, a wave rider, a drifting raft and a swimmer who walks into the lake from a ramp.
  const crate=(id,x,density,extra={})=>place('cube',{id,position:[x,.6,0],scale:[1.6,.6,1.6]},{Rigidbody:{},BoxCollider:{},Buoyancy:{density},...extra});
  const play=async(objects,options,graphs={})=>{const record=await createProject('Water'+(++games),work,'3d'),dir=path.dirname(record.file),file=path.join(dir,record.manifest.startupBlueprint),template=await fs.readFile(file,'utf8'),sceneFile=path.join(dir,record.manifest.startupScene),scene=JSON.parse(await fs.readFile(sceneFile,'utf8'));
    for(const [id,build] of Object.entries(graphs)){const graph=JSON.parse(template);build(graph);const name=record.manifest.startupBlueprint.replace(/[^/]+$/,id+'.hbblueprint.json');await fs.writeFile(path.join(dir,name),JSON.stringify(graph));objects.find(o=>o.id===id).blueprintAsset=name;}
    scene.objects=objects;await fs.writeFile(sceneFile,JSON.stringify(scene));const logs=[];let vm;await runProject(record.file,{frames:300,...options,onLog:l=>logs.push(String(l?.text??l)),beforeFrame:async(f,state,s)=>{vm=state;await options?.each?.(f,state,s);}});return {vm,logs,at:id=>sceneWorldPosition(vm.object(id),vm.objects)};};
  const calm=place('lake',{id:'lake'},{WaterBody:{waveHeight:0,depth:6}}),floor=place('cube',{id:'floor',position:[0,-6.5,0],scale:[60,1,60]},{BoxCollider:{}});
  {const g=await play([calm,floor,crate('light',-4,.25),crate('half',0,.5),crate('stone',4,2)],{frames:420});if(process.env.HB_WATER_DEBUG)console.log(g.vm.objects.filter(o=>o.components.some(c=>c.type==='Buoyancy')).map(o=>[o.id,o.position,o.rotation,JSON.stringify(o.gameplayDebug)]));near(g.at('light')[1],.15,.02,'a quarter under water');near(g.at('half')[1],0,.03,'half under water');near(g.at('stone')[1],-5.7,.05,'sinks to the floor');
    near(g.vm.object('half').gameplayDebug.water.submerged,.5,.03,'readable state');}
  const wavy=place('lake',{id:'lake'},{WaterBody:{waveHeight:1.5,waveLength:9,flowSpeed:1,waveDirection:0,seed:3}});
  {const run=(frames,delta)=>play([structuredClone(wavy),crate('ride',0,.5)],{frames,delta}),a=await run(360,1/60),b=await run(180,1/30),p=a.at('ride');assert.deepEqual(b.at('ride').map(v=>+v.toFixed(5)),p.map(v=>+v.toFixed(5)),'same path at 30 and 60 frames per second');
    assert.ok(p[0]>2.5,'the current carries it: '+p[0]);const s=waterSurface(waterBodies([wavy])[0],p[0],p[2],a.vm.core.time);near(p[1],s.height,.35,'rides the wave');}
  {const print=(graph,event)=>{const e=makeNode(event),line=makeNode('print');line.inputValues={...line.inputValues,message:event};graph.nodes.push(e,line);const r=connect(graph,{node:e.id,pin:'then'},{node:line.id,pin:'exec'});assert.ok(r.ok,r.reason);};
    const ramp=place('cube',{id:'ramp',position:[-14,-1.5,0],scale:[16,1,8],rotation:[0,0,-20]},{BoxCollider:{}}),hero=place('character',{id:'hero',position:[-18.5,3,0]},{Swimming:{floatDepth:.4},CharacterMovement:{autoPossess:true}}),seen={};
    const g=await play([calm,floor,ramp,hero],{frames:1250,each:async(f,vm,s)=>{const o=vm.object('hero'),y=sceneWorldPosition(o,vm.objects)[1];if(process.env.HB_WATER_DEBUG&&f%60===0)console.log(f,o.position.map(v=>+v.toFixed(2)),!!o.swimming,o.grounded,JSON.stringify(o.gameplayDebug?.water));if(f===60)seen.dry=[!!o.swimming,y];if(f===61)s.input('d',1);if(f===420){s.input('d',0);seen.x=o.position[0];}if(f===520){seen.float=y;seen.swims=!!o.swimming;s.input('c',1);}if(f===600){seen.dive=y;s.input('c',0);}if(f===700){seen.rise=y;s.input(' ',1);s.input(' ',0);}if(f===712)seen.leap=y;if(f===760)s.input('a',1);if(f===1249)seen.end=[!!o.swimming,y];}},{hero:graph=>{graph.nodes=graph.nodes.filter(n=>n.key==='beginPlay');graph.edges=[];for(const e of ['onWaterEnter','onWaterExit','onSwimStart','onSwimEnd'])print(graph,e);}});
    assert.equal(seen.dry[0],false,'walks on land');assert.ok(seen.swims,'swims');near(seen.float,-1.3,.05,'floats at floatDepth');assert.ok(seen.dive<-2.8,'dives with C: '+seen.dive);near(seen.rise,-1.3,.1,'rises again');assert.ok(seen.leap>-1,'leaps out: '+seen.leap);assert.equal(seen.end[0],false,'walks out: '+seen.end);
    const events=g.logs.filter(l=>/^on/.test(l));assert.deepEqual(events.slice(0,2),['onWaterEnter','onSwimStart'],events.join());assert.deepEqual(events.slice(-2).sort(),['onSwimEnd','onWaterExit'],events.join());}
  if(!pictures){console.log('물 노드·부력·수영 검사 통과');process.exitCode=0;}else{
  const env={HB_D3D12_VALIDATION:'1'},out=process.env.HB_SHOT_DIR,gpu={},draw=async(name,objects,camera,options={})=>{const s=await shot(work,{objects,camera,env,...options});assert.deepEqual(s.renderer.validation,[],name+': Direct3D 12 debug layer');if(out){await fs.mkdir(out,{recursive:true});await s.save(path.join(out,'water-'+name+'.png'));}gpu[name]=s.renderer.gpuTimeMs;return s;};
  const lamp=[place('directionalLight',{id:'sun',rotation:sunRotation([-.4,1,.3])},{DirectionalLight:{intensity:2,castShadow:false}})],flat=(id,position,scale,color)=>place('cube',{id,position,scale,materialSurface:{light:3.2,color,metalness:0,roughness:1}});
  // The drawn surface is where the gameplay function says: a narrow strip of water in front of a white wall.
  {const strip=seed=>place('lake',{id:'strip'},{WaterBody:{width:60,length:1.5,waveHeight:3,waveLength:12,waveSpeed:.2,waveDirection:0,ripples:0,foam:0,refraction:0,clarity:.01,deepColor:[0,0,0,1],seed}}),s=await draw('strip',[...lamp,flat('wall',[0,0,-12],[90,60,.5],'#ffffff'),strip(7)],{position:[0,4,20],target:[0,4,0]},{size:[1280,720]}),tall=2*20*Math.tan(Math.PI/6),[right]=waterBodies([strip(7)]),[wrong]=waterBodies([strip(8)]),errors=[[],[]];
    for(let column=140;column<1140;column+=40){let sum=0,n=0;for(let row=0;row<720;row++){const i=(row*1280+column)*4;if(s.pixels[i]<50){sum+=row;n++;}}if(!n)continue;const x=(column+.5-640)/720*tall,y=4+(360-sum/n)/720*tall;[right,wrong].forEach((b,i)=>errors[i].push(Math.abs(waterSurface(b,x,0,40/60).height-y)));}
    const mean=e=>e.reduce((a,b)=>a+b,0)/e.length;assert.ok(errors[0].length>20,'the strip is visible');assert.ok(mean(errors[0])<.12,'drawn height is the asked height: '+mean(errors[0]));assert.ok(mean(errors[1])>.4,'another seed is another water: '+mean(errors[1]));var heightError=mean(errors[0]);}
  // A white floor that gets deeper to the right, a post standing in the water, seen from above and from below.
  const bed=(tone='#ffffff')=>[...lamp,...[-1,-2,-4,-8].map((y,i)=>flat('step'+i,[i*4-6,y-10,0],[4,20,40],tone)),flat('post',[-6,1,0],[1,6,1],'#ffffff')],lake=(p={})=>place('lake',{id:'lake'},{WaterBody:{width:200,length:200,waveHeight:.05,foam:0,ripples:.3,...p}}),above={position:[0,14,.1],target:[0,0,0]};
  const dry=await draw('dry',bed(),above),wet=await draw('wet',[...bed(),lake()],above),rocks='#202020',plain=await draw('plain',[...bed(rocks),lake()],above),foam=await draw('foam',[...bed(rocks),lake({foam:1,foamWidth:1.5})],above),step=(s,i)=>s.mean([.27,.42,.53,.63][i],.02,[.33,.47,.58,.66][i],.3);
  const reds=[0,1,2,3].map(i=>step(wet,i)[0]);assert.ok(reds[0]<step(dry,0)[0]-15&&reds.every((v,i)=>!i||v<reds[i-1]-8),'deeper water is darker: '+reds.map(v=>v.toFixed(0)));assert.ok(step(wet,2)[1]>step(wet,2)[0]+20,'and greener');
  assert.ok(step(foam,0)[0]>step(plain,0)[0]+25&&Math.abs(step(foam,3)[0]-step(plain,3)[0])<4,'foam only where it is shallow');
  const below={position:[0,-.9,10],target:[0,-1.2,-10]},air=await draw('air',bed(),below),under=await draw('under',[...bed(),lake({clarity:2})],below);assert.ok(under.bright(.75,.4,.95,.6)<60&&under.bright(.75,.4,.95,.6)!==air.bright(.75,.4,.95,.6)&&under.mean(.4,.55,.6,.9)[1]>under.mean(.4,.55,.6,.9)[0]+8,'under water everything fades into the water colour');
  assert.equal(dry.renderer.calls+1,wet.renderer.calls,'one draw for the water');
  console.log(JSON.stringify({passed:true,heightErrorMetres:+heightError.toFixed(3),red:reds.map(Math.round),gpuMs:gpu}));}
}finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
