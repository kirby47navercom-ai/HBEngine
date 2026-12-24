// Local split screen through the real runtime: added players get a pawn, controller, camera region and device; keys and sticks
// reach only their player's objects; widgets sit in their player's region with their own focus; layouts, custom regions, removal.
import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';
import {connect,makeNode} from '../prototype/blueprint-model.js';import {createWidgetAsset,createWidgetNode} from '../prototype/ui-assets.js';
import {componentDefaults,enabledComponent} from '../prototype/scene-components.js';import {createAsset} from '../prototype/asset-documents.js';import {createGameCamera,selectGameCamera} from '../prototype/game-camera.js';
import {createProject} from './project-manifest.mjs';import {runProject} from './run-project.mjs';import {splitRegions} from '../prototype/features/split-screen-runtime.js';
import {Group} from 'three';import {NativeWidgetLayer} from './native-widget-layer.mjs';import {NativeInputQueue} from './native-input-queue.mjs';

for(const n of [1,2,3,4])for(const layout of ['auto','columns','rows','grid']){const r=splitRegions(n,layout);assert.equal(r.length,n);assert.ok(r.every(([x,y,w,h])=>w>0&&h>0&&x+w<=1.0001&&y+h<=1.0001));for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){const a=r[i],b=r[j];assert.ok(a[0]+a[2]<=b[0]+1e-9||b[0]+b[2]<=a[0]+1e-9||a[1]+a[3]<=b[1]+1e-9||b[1]+b[3]<=a[1]+1e-9,'regions overlap');}}
const root=path.resolve(import.meta.dirname,'..');await fs.mkdir(path.join(root,'native/build'),{recursive:true});
const work=await fs.mkdtemp(path.join(root,'native/build/split-screen-'));process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
try{
  const record=await createProject('Split',work,'3d'),dir=path.dirname(record.file),write=async(name,data)=>{await fs.mkdir(path.dirname(path.join(dir,name)),{recursive:true});await fs.writeFile(path.join(dir,name),JSON.stringify(data));};
  const widget=createWidgetAsset('Menu');for(const [id,y] of [['one',40],['two',100]]){const n=createWidgetNode('Button',id);n.name=id;n.slot.offset=[40,y,200,48];widget.nodes.push(n);}await write('Assets/UI/Menu.hbwidget.json',widget);
  // Pawn: prints who it is and which player it belongs to when Jump keys arrive; shows its own menu.
  const pawn=createAsset('blueprint','BP_Hero');pawn.nodes=[];pawn.edges=[];pawn.components=[{id:'transform',name:'Transform',type:'Transform'},{id:'camera',name:'Camera',type:'Camera',properties:componentDefaults('Camera')}];
  const builder=graph=>({add(key,values={},options){const n=makeNode(key);n.inputValues={...n.inputValues,...values};if(options)n.options={...n.options,...options};graph.nodes.push(n);return n;},wire(a,ap,b,bp){const r=connect(graph,{node:a.id,pin:ap},{node:b.id,pin:bp});assert.ok(r.ok,a.key+'.'+ap+' -> '+b.key+'.'+bp+' '+r.reason);}});
  {const {add,wire}=builder(pawn),begin=add('beginPlay'),show=add('uiShow',{target:'self',asset:'Assets/UI/Menu.hbwidget.json',instance:'Menu'});wire(begin,'then',show,'exec');
    for(const [key,label] of [['W','W'],['Gamepad_FaceButton_Bottom','A']]){const event=add('input',{},{key}),owner=add('getOwningLocalPlayer',{target:'self'}),text=add('intToString'),print=add('print'),mark=add('print',{message:label});wire(event,'then',mark,'exec');wire(mark,'then',print,'exec');wire(owner,'return',text,'value');wire(text,'return',print,'message');}}
  await write('Assets/Blueprints/BP_Hero.hbblueprint.json',pawn);
  const file=path.join(dir,record.manifest.startupBlueprint),graph=JSON.parse(await fs.readFile(file,'utf8')),{add,wire}=builder(graph);const shared=add('input',{},{key:'Gamepad_FaceButton_Bottom'}),sharedPrint=add('print',{message:'level A'});wire(shared,'then',sharedPrint,'exec');
  add('addLocalPlayer');await fs.writeFile(file,JSON.stringify(graph));
  const sceneFile=path.join(dir,record.manifest.startupScene),scene=JSON.parse(await fs.readFile(sceneFile,'utf8')),owner=scene.objects[0];owner.blueprintAsset=record.manifest.startupBlueprint;await fs.writeFile(sceneFile,JSON.stringify(scene));

  const layer=new NativeWidgetLayer({readBytes:async name=>fs.readFile(path.join(dir,name))},async()=>({})),queue=new NativeInputQueue(),b={self:owner.id,root:{components:[]}};let vm,op,logs=[],meshes,hero,p1,p2;
  const press=(key,value,device,source)=>queue.push({event:'input',packet:{device,key,value,...(source?{source}:{})}}),tap=(key,pad)=>{const device=pad===undefined?'keyboard':'gamepad';press(key,1,device,pad===undefined?undefined:'native:gamepad:'+pad);press(key,0,device,pad===undefined?undefined:'native:gamepad:'+pad);};
  const count=async()=>(await op('getLocalPlayerCount',{},b,vm)).return,info=player=>op('getLocalPlayer',{player},b,vm),views=()=>selectGameCamera(vm.objects,{width:1280,height:720},null,id=>meshes.get(id),{players:vm.localPlayers?.views()})?.userData.gameViews;
  const view=player=>[...layer.views].find(v=>v.player===player),A='gamepad_facebutton_bottom';
  const steps=[
    async()=>{assert.equal(await count(),1);await assert.rejects(op('setSplitScreenLayout',{layout:'rows'},b,vm),/나뉘어/);await assert.rejects(op('addLocalPlayer',{pawn:owner.id,device:'gamepad9'},b,vm),/입력 장치/);
      hero=(await op('sceneSpawn',{blueprintOrPrefab:'Assets/Blueprints/BP_Hero.hbblueprint.json',transform:{position:[0,1,0],rotation:[0,0,0],scale:[1,1,1]}},b,vm)).return;
      p1=await op('addLocalPlayer',{class:'Assets/Blueprints/BP_Hero.hbblueprint.json'},b,vm);await op('setLocalPlayerPawn',{player:0,pawn:hero},b,vm);assert.equal(p1.player,1);assert.equal(await count(),2);},
    async()=>{const one=await info(1);assert.equal(one.device,'gamepad0');assert.equal(one.pawn,p1.pawnActor);assert.equal(vm.object(one.pawn).controller,one.controller,'possessed');assert.equal((await op('getPlayerPawn',{},{self:p1.pawnActor},vm)).return,p1.pawnActor,'own pawn from inside the pawn');
      assert.deepEqual(views().map(v=>[v.id,v.region]),[[hero,[0,0,.5,1]],[p1.pawnActor,[.5,0,.5,1]]]);assert.equal(views()[1].camera.aspect,640/720);logs=[];tap('w');},
    async()=>{assert.deepEqual(logs,['W','0'],'keyboard: player 0 only');logs=[];tap(A,0);},
    async()=>{assert.deepEqual(logs.toSorted(),['1','A','level A'],'gamepad 0: player 1 and the level');logs=[];tap(A,3);},
    async()=>{assert.deepEqual(logs.toSorted(),['0','A','level A'],'a gamepad nobody owns controls player 0');press('gamepad_leftx',.75,'gamepad','native:gamepad:0');},
    async()=>{const axis=async self=>(await op('inputAxisValue',{key:'gamepad_leftx'},{self},vm)).return;assert.equal(await axis(p1.pawnActor),.75);assert.equal(await axis(hero),0,'polled state is per player');assert.equal(await axis(owner.id),.75);
      queue.push({event:'input',packet:{device:'mouse',pointer:{position:[960,360],size:[1280,720]}}});},
    async()=>{assert.equal((await op('mousePosition',{},{self:hero},vm)).return,true);assert.equal((await op('mousePosition',{},{self:p1.pawnActor},vm)).return,false,'the mouse belongs to player 0');
      assert.equal(view(0).region.x,0);assert.equal(view(1).region.x,640,'widget in its region');const right=layer.hits.find(h=>h.view===view(1)&&h.node.id==='one');assert.ok(right.x>=640,'painted on the right '+right.x);
      for(const self of [hero,p1.pawnActor])await op('uiOpenMenu',{target:'self',instance:'Menu'},{self},vm);},
    ()=>tap('gamepad_dpad_down',0),
    async()=>{const at=async player=>(await op('uiFocusedWidget',{player},b,vm)).element;assert.equal(await at(1),'two');assert.equal(await at(0),'one','each player has its own focus');tap('arrowdown');},
    async()=>{assert.equal((await op('uiFocusedWidget',{player:0},b,vm)).element,'two');await op('setLocalPlayerDevice',{player:0,device:'gamepad0'},b,vm);await op('setLocalPlayerDevice',{player:1,device:'keyboard'},b,vm);for(const self of [hero,p1.pawnActor])await op('uiCloseMenu',{target:'self',instance:'Menu'},{self},vm);logs=[];tap('w');},
    async()=>{assert.deepEqual(logs,['W','1'],'devices swapped');p2=await op('addLocalPlayer',{pawn:'',class:''},b,vm);assert.equal(p2.player,2);assert.deepEqual(views().map(v=>v.region),[[0,0,1,.5],[0,.5,.5,.5],[.5,.5,.5,.5]]);await op('addLocalPlayer',{},b,vm);assert.equal(views().length,4);await assert.rejects(op('addLocalPlayer',{},b,vm),/4명까지/);},
    async()=>{await op('setSplitScreenLayout',{layout:'rows'},b,vm);assert.deepEqual(views().map(v=>v.region[3]),[.25,.25,.25,.25]);await op('setLocalPlayerRegion',{player:3,x:.7,y:.7,width:.3,height:.3},b,vm);assert.deepEqual(views()[3].region,[.7,.7,.3,.3]);await assert.rejects(op('setLocalPlayerRegion',{player:3,x:.7,y:0,width:.5,height:1},b,vm),/0–1/);await op('removeLocalPlayer',{player:2},b,vm);assert.equal(vm.object(p2.pawnActor)?.destroying!==false&&!vm.objects.some(o=>o.id===p2.pawnActor),true,'spawned pawn removed');assert.equal(await count(),3);},
    async()=>{await op('removeLocalPlayer',{player:3},b,vm);await op('removeLocalPlayer',{player:1},b,vm);assert.equal(vm.localPlayers,null);assert.equal(await count(),1);const pawns=vm.objects.length;await assert.rejects(op('addLocalPlayer',{pawn:owner.id},b,vm),/카메라가 없어요/);assert.equal(vm.objects.length,pawns,'a failed add leaves nothing');assert.equal(vm.localPlayers,null);logs=[];tap(A,0);},
    ()=>{assert.deepEqual(logs.toSorted(),['0','A','level A'],'one player again: every device '+logs);assert.equal([...layer.views][0].region,null);},
  ];
  await runProject(record.file,{frames:steps.length+1,onLog:l=>logs.push(String(l?.text??l)),presentation:async()=>({buildBase:object=>{const group=new Group(),p=enabledComponent(object,'Camera');if(p){group.userData.gameCamera=createGameCamera(p);group.add(group.userData.gameCamera);}return group;},services:{widgetView:layer.create,uiNavigation:layer.navigation}}),
    beforeFrame:async(frame,runtime,services)=>{vm=runtime;op=services.operation;if(frame)await steps[frame-1]();await queue.apply(vm,layer);},onFrame:async(frame,runtime,context)=>{meshes=context.meshes;layer.placeWorld(vm,null,1280,720);await layer.draw(1280,720);}});
  await layer.dispose();console.log(JSON.stringify({passed:true,steps:steps.length}));
}finally{await fs.rm(work,{recursive:true,force:true});}
