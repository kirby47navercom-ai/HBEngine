// Hardware ray tracing in the hidden native player: a mirror shows objects behind the camera (plain, instanced, skinned)
// that screen-space reflections cannot, sun and point light shadow edges lie where the geometry says, a masked material
// lets light through its holes, bounced light carries colour, and "unsupported" gives the raster picture with a reason.
// Pictures stay in the folder given as the first argument. GPU times are printed for each effect.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {Euler,PerspectiveCamera,Vector3} from 'three';
import {playerPicture,pictureProject,skinnedBar} from './hidden-player.mjs';

const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/ray-tracing-')),pictures=process.argv[2];
process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
const width=960,height=540,sunRotation=[-45,25,0],mirrorZ=-2.95;
const eye=new PerspectiveCamera(60,width/height,.1,1000);eye.position.set(0,2.5,6);eye.rotation.set(-8*Math.PI/180,0,0);eye.updateMatrixWorld();
const screen=(x,y,z)=>{const p=new Vector3(x,y,z).project(eye);return [(p.x+1)/2,(1-p.y)/2];},mirrored=(x,y,z)=>screen(x,y,2*mirrorZ-z);
const sun=new Vector3(0,0,-1).applyEuler(new Euler(...sunRotation.map(v=>v*Math.PI/180))),sunShadow=(x,y,z)=>{const t=-y/sun.y;return [x+sun.x*t,z+sun.z*t];};
const luma=c=>c[0]*.2126+c[1]*.7152+c[2]*.0722;
try{
  // Cubes and spheres stand on their position; planes and models have it at their origin.
  const matte=(color,extra)=>({color,roughness:.8,metalness:0,...extra}),lamp=[-3.4,1.6,2.2];
  const project=await pictureProject('Rays',work,{camera:{position:[0,2.5,6],rotation:[-8,0,0]},objects:[
    {id:'Ground',kind:'plane',scale:[16,.01,16],position:[0,0,0],material:matte('#808080')},
    {id:'Mirror',kind:'cube',scale:[8,3.4,.1],position:[0,.5,-3],material:{color:'#ffffff',roughness:.03,metalness:1}},
    {id:'Behind',kind:'sphere',scale:[1.5,1.5,1.5],position:[0,1.25,10],material:matte('#ff1010')},
    {id:'Bar',kind:'model',position:[-3,1.2,9],rotation:[0,180,0],asset:'Assets/Models/Bar.gltf',components:[{type:'Animator',properties:{clip:'Bend',loop:false}}]},
    {id:'Posts',kind:'cube',position:[1.3,.5,9],material:matte('#ffd020'),components:[{type:'Spline',properties:{points:[[0,0,0],[1,0,0]],mode:'linear'}},{type:'SplineMesh',properties:{scale:[.4,2,.4]}}]},
    {id:'Fence',kind:'cube',scale:[2.1,2.1,.05],position:[2.2,.15,0],material:matte('#30c030',{blendMode:'masked',alphaTest:.5,doubleSided:true})},
    {id:'Box',kind:'cube',scale:[1,1,1],position:[-1,0,.6],material:matte('#1040ff')},
    {id:'Post',kind:'cube',scale:[.3,.8,.3],position:[-3.4,0,.9],material:matte('#808080')},
    {id:'Lamp',kind:'pointLight',position:lamp,components:[{type:'PointLight',properties:{castShadow:true,intensity:20,color:[1,.6,.3,1]}}]},
    {id:'Sun',kind:'directionalLight',position:[4,8,5],rotation:sunRotation,components:[{type:'DirectionalLight',properties:{castShadow:true,shadowMapWidth:2048,shadowMapHeight:2048,shadowExtent:12,color:[1,1,1,1],intensity:2}}]}]});
  await fs.mkdir(path.join(project.dir,'Assets/Models'),{recursive:true});await fs.writeFile(path.join(project.dir,'Assets/Models/Bar.gltf'),skinnedBar());
  // The fence: a 7 x 7 checker (odd, so the holes of front and back meet) in the opacity of a masked node material.
  const fence=path.join(project.dir,'Assets/Materials/M_Fence.hbmaterial.json'),material=JSON.parse(await fs.readFile(fence,'utf8'));
  material.graph={nodes:[{id:'c',key:'checker',title:'Checker',x:0,y:0,inputValues:{scale:[7,7]}},{id:'surface',key:'surface',title:'Surface',x:300,y:0}],edges:[{from:{node:'c',pin:'value'},to:{node:'surface',pin:'opacity'}}]};await fs.writeFile(fence,JSON.stringify(material));
  const debug={HB_D3D12_VALIDATION:'1'},shots={},shoot=async(name,runtime,options={})=>{await project.setRuntime({rayTracedReflections:false,rayTracedShadows:false,rayTracedGI:false,...runtime});const shot=shots[name]=await playerPicture(project.file,work,{width,height,...options,...(pictures?{png:path.join(pictures,'rt-'+name+'.png')}:{})});return shot;};
  const {rayTracing}=(await shoot('off',{},{env:debug})).renderer;if(!rayTracing.supported){assert.ok(rayTracing.reason);console.log(JSON.stringify({passed:false,skipped:'ray tracing unsupported here: '+rayTracing.reason}));process.exitCode=1;}
  else{
    const all={rayTracedReflections:true,rayTracedShadows:true,rayTracedGI:true};
    await shoot('reflections',{rayTracedReflections:true});await shoot('shadows',{rayTracedShadows:true});await shoot('gi',{rayTracedGI:true});await shoot('all',all,{env:debug});await shoot('unsupported',all,{env:{HB_RAY_TRACING:'0'}});
    // Screen-space reflections cannot know what is behind the camera.
    project.scene.objects.push({...structuredClone(project.scene.objects.at(-1)),id:'Post Process',name:'Post Process',kind:'empty',components:[{id:'t',name:'Transform',type:'Transform',properties:{}},{id:'v',name:'PostProcessVolume',type:'PostProcessVolume',properties:{...(await import('../prototype/scene-components.js')).componentDefaults('PostProcessVolume'),ssrEnabled:true,bloomEnabled:false}}]});
    await shoot('ssr',{});project.scene.objects.pop();

    for(const name of ['off','all'])assert.deepEqual(shots[name].renderer.validation,[],name+': Direct3D 12 debug layer errors');
    // 1. Reflections: position and colour of what stands behind the camera.
    const red=c=>c[0]>c[1]*2&&c[0]>c[2]*2&&c[0]>60,yellow=c=>c[0]>c[2]*1.6&&c[1]>c[2]*1.5&&c[0]>60,magenta=c=>c[0]>c[1]*1.6&&c[2]>c[1]*1.6&&c[0]>50;
    const seen={sphere:[red,mirrored(0,2,9.4)],posts:[yellow,mirrored(1.3,1.5,8.8)],bar:[magenta,mirrored(-3,1.7,8.8)]};
    for(const [what,[test,at]] of Object.entries(seen)){assert.ok(test(shots.reflections.at(...at)),what+' in the mirror: '+shots.reflections.at(...at));for(const other of ['off','ssr'])assert.ok(!test(shots[other].at(...at)),what+' cannot be in '+other+': '+shots[other].at(...at));}
    // The bent half of the bar lies to one side: only a skinned acceleration structure shows it there and not above.
    const bent=[[-4.2,2.2,9],[-1.8,2.2,9]].map(p=>magenta(shots.reflections.at(...mirrored(...p)))),straight=magenta(shots.reflections.at(...mirrored(-3,3.3,9)));assert.ok(bent.some(Boolean)&&!straight,'skinned pose in the mirror '+JSON.stringify({bent,straight}));
    // 2. Shadow edges from the light geometry: 6 cm on both sides of the edge.
    const ground=(shot,x,z)=>luma(shots[shot].at(...screen(x,0,z),1)),edge=(shot,x,z,dx,dz)=>({dark:ground(shot,x-dx,z-dz),lit:ground(shot,x+dx,z+dz)});
    // Sun: the edge that the front left corner of the box draws towards the shadow of its top.
    const [ax,az]=sunShadow(-1.5,1,1.1),ex=ax+1.5,ez=az-1.1,length=Math.hypot(ex,ez),side=[-ez/length*.06,ex/length*.06].map(v=>v*(ex<0?1:-1));
    const sunEdge=edge('shadows',(ax-1.5)/2,(az+1.1)/2,...side.map(v=>-v));if(!(sunEdge.lit>sunEdge.dark*1.15))assert.fail('sun shadow edge '+JSON.stringify({...sunEdge,ax,az,side}));
    // Lamp: the line from the lamp past the front right corner of the post.
    const z=.2,x=lamp[0]+.15*(lamp[2]-z)/(lamp[2]-1.05),lampEdge=edge('shadows',x,z,.09,0);assert.ok(lampEdge.lit>lampEdge.dark*1.05,'point light shadow edge '+JSON.stringify({...lampEdge,x}));
    // 3. Holes of the masked fence: neighbouring cells of its shadow alternate.
    const cells=[];for(let i=0;i<4;i++){const [x,z]=sunShadow(1.15+.15+(i+1)*.3,.15+.15+.3*4,0);cells.push(ground('shadows',x,z));}
    assert.ok(Math.min(Math.abs(cells[0]-cells[1]),Math.abs(cells[1]-cells[2]),Math.abs(cells[2]-cells[3]))>12&&Math.abs(cells[0]-cells[2])<Math.abs(cells[0]-cells[1])*.5,'masked shadow '+cells.map(Math.round));
    // 4. One bounce: the ground beside the sunlit blue box turns bluer than without global illumination.
    const tint=name=>{const c=shots[name].at(...screen(-1,0,1.22),2);return c[2]/(c[0]+1);},bounce={off:tint('off'),gi:tint('gi')};assert.ok(bounce.gi>bounce.off*1.03,'blue bounce '+JSON.stringify(bounce));
    // The sky keeps its colour when an effect turns the HDR path on, and so does the sky in the mirror.
    for(const at of [[.5,.04],[.1,.2]])for(const name of ['reflections','shadows','gi','all'])assert.ok(shots.off.at(...at).every((v,k)=>Math.abs(v-shots[name].at(...at)[k])<3),name+' sky colour '+shots[name].at(...at)+' / '+shots.off.at(...at));
    // 5. Forced unsupported: raster picture and a reason.
    const forced=shots.unsupported;let largest=0,different=0;for(let i=0;i<forced.rgba.length;i++){const d=Math.abs(forced.rgba[i]-shots.off.rgba[i]);largest=Math.max(largest,d);if(d>2)different++;}
    assert.equal(forced.renderer.rayTracing.supported,false);assert.match(forced.renderer.rayTracing.reason,/HB_RAY_TRACING/);assert.ok(different<forced.rgba.length*.001,'fallback equals raster: '+different+' differ, largest '+largest);
    const ms=Object.fromEntries(Object.entries(shots).filter(([n])=>!['ssr'].includes(n)).map(([n,s])=>[n,{frame:s.renderer.gpuTimeMs,...(s.renderer.rayTracing.milliseconds||{})}]));
    console.log(JSON.stringify({passed:true,size:width+'x'+height,sunEdge,lampEdge,maskedCells:cells.map(Math.round),bounce,fallbackDifferent:different,debugErrors:0,milliseconds:ms}));
  }
}finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:300}).catch(()=>{});}
