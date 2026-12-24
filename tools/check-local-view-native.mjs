// Real packaged native player (hidden window, D3D12): two local players side by side, their own widgets and focus rings, and
// object outlines - exact pixel width, hidden or visible behind a wall, and following a posed skinned mesh. Reads real pixels.
import assert from 'node:assert/strict';import {execFile} from 'node:child_process';import fs from 'node:fs/promises';import path from 'node:path';import {promisify} from 'node:util';
import {connect,makeNode} from '../prototype/blueprint-model.js';import {defaultBuildProfile} from '../prototype/build-profile.js';import {componentDefaults} from '../prototype/scene-components.js';
import {createWidgetAsset,createWidgetNode} from '../prototype/ui-assets.js';import {createAsset} from '../prototype/asset-documents.js';
import {buildGame} from './build-game.mjs';import {createProject} from './project-manifest.mjs';import {encodePng} from './png-encode.mjs';
const root=path.resolve(import.meta.dirname,'..');await fs.mkdir(path.join(root,'native/build'),{recursive:true});
const work=await fs.mkdtemp(path.join(root,'native/build/local-view-')),keep=process.env.HB_KEEP;process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
// A 0.4 x 2 x 0.4 bar with two joints; the upper joint is turned 90 degrees, so the drawn shape is an L the bind pose is not.
function skinnedBar(){
  const p=[],n=[],j=[],w=[],index=[];for(const [y0,y1,joint] of [[0,1,0],[1,2,1]]){const base=p.length/3;for(const [x,z] of [[-.2,-.2],[.2,-.2],[.2,.2],[-.2,.2]])for(const y of [y0,y1]){p.push(x,y,z);n.push(...[x,0,z].map(v=>v/Math.hypot(x,z)));j.push(joint,0,0,0);w.push(1,0,0,0);}
    for(let i=0;i<4;i++){const a=base+i*2,b=base+(i+1)%4*2;index.push(a,a+1,b, b,a+1,b+1);}index.push(base,base+2,base+4,base,base+4,base+6,base+1,base+5,base+3,base+1,base+7,base+5);}
  const identity=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],down=[...identity];down[13]=-1;
  const parts=[new Float32Array(p),new Float32Array(n),new Uint8Array(j),new Float32Array(w),new Uint16Array(index),new Float32Array([...identity,...down])].map(a=>Buffer.from(a.buffer)),views=[];let at=0;for(const b of parts){views.push({buffer:0,byteOffset:at,byteLength:b.length});at+=b.length;}
  const count=p.length/3,q=Math.SQRT1_2;
  return JSON.stringify({asset:{version:'2.0'},scene:0,scenes:[{nodes:[0,1]}],nodes:[{mesh:0,skin:0},{name:'lower',children:[2]},{name:'upper',translation:[0,1,0],rotation:[0,0,q,q]}],skins:[{joints:[1,2],inverseBindMatrices:5}],materials:[{pbrMetallicRoughness:{baseColorFactor:[.1,.1,.6,1]}}],
    meshes:[{primitives:[{attributes:{POSITION:0,NORMAL:1,JOINTS_0:2,WEIGHTS_0:3},indices:4,material:0}]}],buffers:[{byteLength:at,uri:'data:application/octet-stream;base64,'+Buffer.concat(parts).toString('base64')}],bufferViews:views,
    accessors:[{bufferView:0,componentType:5126,count,type:'VEC3',min:[-.2,0,-.2],max:[.2,2,.2]},{bufferView:1,componentType:5126,count,type:'VEC3'},{bufferView:2,componentType:5121,count,type:'VEC4'},{bufferView:3,componentType:5126,count,type:'VEC4'},{bufferView:4,componentType:5123,count:index.length,type:'SCALAR'},{bufferView:5,componentType:5126,count:2,type:'MAT4'}]});
}
try{
  const record=await createProject('LocalView',work,'3d'),dir=path.dirname(record.file),write=async(name,text)=>{await fs.mkdir(path.dirname(path.join(dir,name)),{recursive:true});await fs.writeFile(path.join(dir,name),typeof text==='string'?text:JSON.stringify(text));};
  const widget=createWidgetAsset('Menu');{const n=createWidgetNode('Button','one');n.slot.offset=[40,300,120,40];n.properties.focusColor='#ff00ff';n.properties.radius=0;widget.nodes.push(n);}await write('Assets/UI/Menu.hbwidget.json',widget);await write('Assets/Models/Bar.gltf',skinnedBar());
  const graph=name=>{const data=createAsset('blueprint',name);data.nodes=[];data.edges=[];const add=(key,values={})=>{const n=makeNode(key);n.inputValues={...n.inputValues,...values};data.nodes.push(n);return n;},chain=list=>{for(let i=1;i<list.length;i++){const r=connect(data,{node:list[i-1].id,pin:'then'},{node:list[i].id,pin:'exec'});assert.ok(r.ok,r.reason);}};return {data,add,chain};};
  const hero=graph('BP_Hero');hero.chain([hero.add('beginPlay'),hero.add('uiShow',{target:'self',asset:'Assets/UI/Menu.hbwidget.json',instance:'Menu'}),hero.add('delay',{duration:.1}),hero.add('uiOpenMenu',{target:'self',instance:'Menu'})]);await write('Assets/Blueprints/BP_Hero.hbblueprint.json',hero.data);
  const level=graph('BP_Level'),line=(target,color,thickness,throughWalls=false)=>level.add('setOutline',{target,visible:true,color:[...color,1],thickness,throughWalls});
  level.chain([level.add('beginPlay'),level.add('addLocalPlayer',{pawn:'heroB'}),level.add('setLocalPlayerPawn',{player:0,pawn:'heroA'}),line('cube',[1,0,0],4),line('hidden',[1,0,0],4),line('seen',[0,1,0],4,true),line('bar',[1,1,0],6)]);await write(record.manifest.startupBlueprint,level.data);
  const object=(id,kind,position,scale=[1,1,1],components=[],more={})=>({id,name:id,kind,group:'WORLD',visible:true,position,rotation:[0,0,0],scale,components:[{id:'transform',name:'Transform',type:'Transform',properties:componentDefaults('Transform')},...components.map(([type,properties])=>({id:type,name:type,type,properties:{...componentDefaults(type),...properties}}))],...more});
  const camera=[['Camera',{projection:'orthographic',orthographicSize:3,near:.1,far:100}]],sceneFile=path.join(dir,record.manifest.startupScene),scene=JSON.parse(await fs.readFile(sceneFile,'utf8'));
  // Player 0 sees x 0, player 1 sees x 50. Orthographic, 6 units over 360 pixels: 60 pixels per unit. Cubes stand on their position.
  scene.objects=[object('level','empty',[0,0,0],undefined,[],{blueprintAsset:record.manifest.startupBlueprint}),object('heroA','empty',[0,0,10],undefined,camera,{blueprintAsset:'Assets/Blueprints/BP_Hero.hbblueprint.json'}),object('heroB','empty',[50,0,10],undefined,camera,{blueprintAsset:'Assets/Blueprints/BP_Hero.hbblueprint.json'}),
    object('cube','cube',[0,1,0],undefined,[['MeshRenderer',{}]]),object('hidden','cube',[-1.2,-.75,-2],[.5,.5,.5],[['MeshRenderer',{}]]),object('seen','cube',[1.2,-.75,-2],[.5,.5,.5],[['MeshRenderer',{}]]),object('wall','cube',[0,-1.1,0],[5,1.2,.2],[['MeshRenderer',{}]]),
    object('bar','model',[50,0,0],undefined,[['MeshRenderer',{mesh:'Assets/Models/Bar.gltf'}]],{asset:'Assets/Models/Bar.gltf'})];
  await fs.writeFile(sceneFile,JSON.stringify(scene));
  const built=await buildGame(record,{...defaultBuildProfile(record.manifest),configuration:'release',width:640,height:360,framePacing:'fixed'}),out=path.join(work,'frame.rgba');
  await promisify(execFile)(built.executable,['--hidden','--silent','--frames','60','--report',path.join(work,'report.json')],{windowsHide:true,env:{...process.env,HB_NATIVE_TEST_STATE:path.join(work,'State'),HB_CAPTURE_FRAME:'50',HB_CAPTURE_OUT:out},timeout:90000}).catch(async e=>{throw Error(e.message+'\n'+await fs.readFile(path.join(work,'State/Logs/game.log'),'utf8').catch(()=>''));});
  const {width,height}=JSON.parse(await fs.readFile(out+'.json','utf8')),rgba=await fs.readFile(out);if(keep)await fs.writeFile(keep,encodePng(width,height,rgba));
  const at=(x,y)=>[...rgba.subarray((Math.round(y)*width+Math.round(x))*4,(Math.round(y)*width+Math.round(x))*4+3)],like=(c,[r,g,b])=>(r?c[0]>200:c[0]<90)&&(g?c[1]>200:c[1]<90)&&(b?c[2]>200:c[2]<90),red=[1,0,0],green=[0,1,0],yellow=[1,1,0],magenta=[1,0,1];
  const run=(x,y,dx,dy,color,n=40)=>{let count=0;for(let i=0;i<n;i++)if(like(at(x+dx*i,y+dy*i),color))count++;return count;},any=(x0,y0,x1,y1,color)=>{let count=0;for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)if(like(at(x,y),color))count++;return count;};
  assert.deepEqual([width,height],[640,360]);const px=x=>160+x*60,py=y=>180-y*60;
  const left=run(px(-.5)-20,py(1.5),1,0,red),right=run(px(.5)-10,py(1.5),1,0,red),top=run(px(0),py(2)-20,0,1,red),corner=run(px(.5)-6,py(2)-2,1,0,red,20);
  for(const [name,value] of Object.entries({left,right,top}))assert.ok(value>=3&&value<=5,'cube outline is 4 pixels wide on the '+name+': '+value);assert.ok(corner>=7,'corner is closed');assert.equal(any(px(-.5)+2,py(2)+2,px(.5)-2,py(1)-2,red),0,'the object itself stays clean');
  assert.equal(any(px(-1.7),py(0),px(-.7),py(-1),red),0,'outline behind a wall is hidden');assert.ok(any(px(.7),py(0),px(1.7),py(-1),green)>300,'through-walls outline shows');assert.equal(any(px(.95)+2,py(-.25)+2,px(1.45)-2,py(-.75)-2,green),0,'only the silhouette line');
  // The bar: lower half upright at x 50, upper half bent to the left (x 49-50, y 1). Bind pose would reach y 2.
  const bx=x=>480+(x-50)*60;assert.ok(run(bx(49)-20,py(1),1,0,yellow)>=5,'outline follows the bent part');assert.equal(any(bx(49.7),py(2.3),bx(50.3),py(1.5),yellow),0,'not the bind pose');assert.ok(run(bx(50.2)-4,py(.4),1,0,yellow,20)>=5,'lower part');
  assert.ok(any(30,290,170,350,magenta)>200,'player 0 focus ring');assert.ok(any(350,290,490,350,magenta)>200,'player 1 focus ring in its own half');assert.equal(any(0,0,320,360,yellow)+any(320,0,640,360,red),0,'views do not mix');
  console.log(JSON.stringify({passed:true,width,height,outline:{left,right,top,corner}}));
}finally{if(!keep)await fs.rm(work,{recursive:true,force:true});}
