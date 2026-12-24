// A packaged game (not the editor's Play) carries and draws a ragdoll that fell, a wall broken with its saved fracture
// asset (inner faces visible) and a soft body.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {BoxGeometry,Mesh} from 'three';
import {createProject} from './project-manifest.mjs';
import {buildGame} from './build-game.mjs';
import {defaultBuildProfile} from '../prototype/build-profile.js';
import {fractureMesh} from '../prototype/fracture.js';
import {meshData} from '../prototype/source-mesh.js';
import {place,sunRotation} from './native-shot.mjs';
import {humanoid} from './skeletal-fixture.mjs';
import {encodePng} from './png-encode.mjs';
const root=path.resolve(import.meta.dirname,'..'),base=path.join(root,'native/build');await fs.mkdir(base,{recursive:true});const work=await fs.mkdtemp(path.join(base,'packaged-physics-'));
try{
  const record=await createProject('Physics',work,'3d'),dir=path.dirname(record.file);await fs.writeFile(path.join(dir,'Assets/Man.glb'),humanoid({color:[.1,.15,1,1]}));await fs.writeFile(path.join(dir,'Assets/Wall.hbfracture.json'),JSON.stringify(fractureMesh(meshData(new Mesh(new BoxGeometry(1,1,1))),{pieces:24,seed:3,name:'Wall'})));
  const sceneFile=path.join(dir,record.manifest.startupScene),scene=JSON.parse(await fs.readFile(sceneFile,'utf8'));
  scene.objects=[place('camera',{id:'eye',position:[0,2.2,8],rotation:[-8,0,0]},{Camera:{main:true}}),place('directionalLight',{id:'sun',position:[0,6,0],rotation:sunRotation([.3,1,.8])}),place('skyLight',{id:'sky'}),place('cube',{id:'floor',position:[0,-.5,0],scale:[40,1,40]}),
    place('empty',{id:'man',position:[-3.2,0,1]},{MeshRenderer:{mesh:'Assets/Man.glb'},Ragdoll:{startOnPlay:true}}),
    place('cube',{id:'wall',position:[0,3.2,0],scale:[1.6,1.6,1.6]},{Rigidbody:{mass:200},Destructible:{asset:'Assets/Wall.hbfracture.json',strength:4,debrisTime:0,innerColor:[1,.02,.02,1]}}),
    place('cube',{id:'jelly',position:[3,.8,0],scale:[1.5,1.5,1.5]},{SoftBody:{stiffness:.05}})];
  scene.environment={...scene.environment,mode:'actors'};await fs.writeFile(sceneFile,JSON.stringify(scene));
  const built=await buildGame(record,{...defaultBuildProfile(record.manifest),configuration:'release',width:640,height:360,framePacing:'fixed'});
  const draw=async frame=>{const out=path.join(work,'frame'+frame+'.rgba');await promisify(execFile)(built.executable,['--hidden','--silent','--frames',String(frame+5),'--report',path.join(work,'report.json')],{windowsHide:true,timeout:90000,env:{...process.env,HB_NATIVE_TEST_STATE:path.join(work,'State'),HB_CAPTURE_FRAME:String(frame),HB_CAPTURE_OUT:out,HB_FIXED_DELTA:String(1/60)}});
    const {width,height}=JSON.parse(await fs.readFile(out+'.json','utf8')),p=await fs.readFile(out);if(process.argv[2])await fs.writeFile(process.argv[2]+frame+'.png',encodePng(width,height,p));let red=0,blue=0,top=height;for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=(y*width+x)*4;if(p[i]>p[i+1]*1.7&&p[i]>50)red++;if(p[i+2]>p[i]*1.6&&p[i+2]>60&&x<width*.45){blue++;top=Math.min(top,y);}}return {red,blue,top:top/height};};
  const start=await draw(3),end=await draw(200);assert.ok(start.blue>150&&start.top<.45,'the man stands: '+JSON.stringify(start));assert.equal(start.red,0,'nothing is broken yet');assert.ok(end.blue>60&&end.top>start.top+.12,'he fell: '+JSON.stringify(end));assert.ok(end.red>150,'inner faces show: '+end.red);
  console.log(JSON.stringify({passed:true,start,end}));
}finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5}).catch(()=>{});}
