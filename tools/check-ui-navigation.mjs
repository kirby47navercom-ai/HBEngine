// Gamepad / keyboard UI focus through the real runtime and the real UI layer: position based moves, explicit neighbours,
// confirm, back event, slider, list, scroll box follow, menu trap and focus return, input modes, nothing stolen from the game.
import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';
import {connect,makeNode} from '../prototype/blueprint-model.js';import {createWidgetAsset,createWidgetNode} from '../prototype/ui-assets.js';
import {createProject} from './project-manifest.mjs';import {runProject} from './run-project.mjs';
import {NativeWidgetLayer} from './native-widget-layer.mjs';import {NativeInputQueue} from './native-input-queue.mjs';

const root=path.resolve(import.meta.dirname,'..');await fs.mkdir(path.join(root,'native/build'),{recursive:true});
const work=await fs.mkdtemp(path.join(root,'native/build/ui-navigation-'));process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
try{
  const record=await createProject('UiNavigation',work,'3d'),dir=path.dirname(record.file),file=path.join(dir,record.manifest.startupBlueprint),graph=JSON.parse(await fs.readFile(file,'utf8'));
  const widget=(name,rows)=>{const data=createWidgetAsset(name);for(const [type,id,offset,properties={},parent='root'] of rows){const n=createWidgetNode(type,id,parent);n.name=id;n.slot.offset=offset;Object.assign(n.properties,properties);if(type==='Button')n.events.click='Click_'+id;data.nodes.push(n);}return data;};
  await fs.mkdir(path.join(dir,'Assets/UI'),{recursive:true});
  await fs.writeFile(path.join(dir,'Assets/UI/Main.hbwidget.json'),JSON.stringify(widget('Main',[
    ['Button','start',[100,40,200,48],{text:'시작'}],['Slider','volume',[100,110,200,48],{value:.5}],['CheckBox','full',[100,180,200,48]],['Button','quit',[400,110,120,48],{navRight:'start'}],
    ['ListView','items',[100,250,200,120],{listItems:'["a","b","c"]'}],
    ['ScrollBox','scroll',[400,250,200,100]],['Button','far',[0,300,180,48],{},'scroll'],['Button','off',[700,40,100,48],{enabled:false}]])));
  await fs.writeFile(path.join(dir,'Assets/UI/Pause.hbwidget.json'),JSON.stringify(widget('Pause',[['Button','resume',[300,300,200,48]],['Button','exit',[300,360,200,48]]])));
  const add=(key,values={},options)=>{const n=makeNode(key);n.inputValues={...n.inputValues,...values};if(options)n.options={...n.options,...options};graph.nodes.push(n);return n;},wire=(a,ap,b,bp)=>{const r=connect(graph,{node:a.id,pin:ap},{node:b.id,pin:bp});assert.ok(r.ok,a.key+'.'+ap+' -> '+b.key+'.'+bp+' '+r.reason);};
  const show=add('uiShow',{target:'self',asset:'Assets/UI/Main.hbwidget.json',instance:'Main'}),begin=graph.nodes.find(n=>n.key==='beginPlay'),say=(from,text)=>{const p=add('print',{message:text});wire(from,'then',p,'exec');return p;};
  graph.edges=graph.edges.filter(e=>e.from.node!==begin.id);wire(begin,'then',show,'exec');
  say(add('input',{},{key:'ArrowDown'}),'game down');
  const back=add('onUiBack'),backPrint=add('print');wire(back,'then',backPrint,'exec');wire(back,'instance',backPrint,'message');
  const moved=add('onUiFocusChanged'),movedPrint=add('print');wire(moved,'then',movedPrint,'exec');wire(moved,'element',movedPrint,'message');
  for(const id of ['start','quit','far','resume','exit']){const e=add('customEvent');e.options={...e.options,eventName:'Click_'+id};say(e,'click '+id);}
  await fs.writeFile(file,JSON.stringify(graph));const sceneFile=path.join(dir,record.manifest.startupScene),scene=JSON.parse(await fs.readFile(sceneFile,'utf8')),owner=scene.objects[0];owner.blueprintAsset=record.manifest.startupBlueprint;await fs.writeFile(sceneFile,JSON.stringify(scene));

  const layer=new NativeWidgetLayer({readBytes:async name=>fs.readFile(path.join(dir,name))},async()=>({})),queue=new NativeInputQueue(),logs=[],pad='gamepad',b={self:owner.id};
  const press=(key,value=1,device=pad)=>queue.push({event:'input',packet:{device,key,value,source:'native:'+device+':0'}}),tap=(key,device)=>{press(key,1,device);press(key,0,device);};
  let vm,op;const focus=async(player=0)=>(await op('uiFocusedWidget',{player},b,vm)).element,data=(instance,id)=>[...layer.views].find(v=>v.state.instance===instance).data.nodes.find(n=>n.id===id).properties;
  const pixel=(x,y)=>[...layer.canvas.getContext('2d').getImageData(x,y,1,1).data];
  const steps=[
    ()=>tap('arrowdown','keyboard'),async()=>{assert.ok(logs.includes('game down'),'no menu: the game gets the arrow key '+logs);assert.equal(await focus(),'');await op('uiOpenMenu',{target:'self',instance:'Main'},b,vm);},
    async()=>{assert.equal(await focus(),'start','top-left element first');logs.length=0;tap('arrowdown','keyboard');},
    async()=>{assert.equal(await focus(),'volume');assert.ok(!logs.includes('game down'),'the menu keeps the key');assert.ok(logs.includes('volume'),'focus event');assert.deepEqual(pixel(200,109).slice(0,3),[255,213,74],'focus ring is painted: '+pixel(200,109));tap('gamepad_dpad_right');},
    async()=>{assert.equal(await focus(),'volume','slider keeps left/right');assert.ok(Math.abs(data('Main','volume').value-.55)<1e-6,'slider step '+data('Main','volume').value);press('gamepad_lefty',-.9);press('gamepad_lefty',-.95);press('gamepad_lefty',0);},
    async()=>{assert.equal(await focus(),'full','one stick push is one step');tap('gamepad_facebutton_bottom');},
    async()=>{assert.equal(data('Main','full').checked,true);tap('gamepad_dpad_up');tap('gamepad_dpad_up');tap('gamepad_facebutton_bottom');},
    async()=>{assert.equal(await focus(),'start');assert.ok(logs.includes('click start'));tap('arrowright','keyboard');},
    async()=>{assert.equal(await focus(),'quit','nearest to the right skips the disabled button');tap('arrowright','keyboard');},
    async()=>{assert.equal(await focus(),'start','explicit neighbour');tap('gamepad_dpad_down');tap('gamepad_dpad_down');tap('gamepad_dpad_down');tap('gamepad_dpad_down');tap('gamepad_dpad_down');},
    async()=>{assert.equal(await focus(),'items');assert.equal(data('Main','items').selectedIndex,1,'list rows follow');tap('gamepad_dpad_right');},
    async()=>{assert.equal(await focus(),'far');const view=[...layer.views].find(v=>v.state.instance==='Main');assert.ok(view.scrollOffsets.get('scroll')>100,'scroll box follows focus');await op('uiShow',{target:'self',asset:'Assets/UI/Pause.hbwidget.json',instance:'Pause'},b,vm);await op('uiOpenMenu',{target:'self',instance:'Pause',element:'exit'},b,vm);},
    async()=>{assert.equal(await focus(),'exit');tap('gamepad_dpad_up');tap('gamepad_dpad_up');tap('gamepad_dpad_up');},
    async()=>{assert.equal(await focus(),'resume','trapped in the top menu');logs.length=0;tap('gamepad_facebutton_right');},
    async()=>{assert.ok(logs.includes('Pause'),'back event names the menu: '+logs);await op('uiRemove',{target:'self',instance:'Pause'},b,vm);},
    async()=>{assert.equal(await focus(),'far','focus returns to the menu below');press('arrowup',1,'keyboard');},...Array(40).fill(()=>{}),
    async()=>{assert.notEqual(await focus(),'far','a held direction moves');press('arrowup',0,'keyboard');vm.inputMode='game';logs.length=0;tap('arrowdown','keyboard');},
    async()=>{assert.ok(logs.includes('game down'),'game mode: no navigation');assert.equal(await focus(),'');vm.inputMode='ui';await op('uiCloseMenu',{target:'self',instance:'Main'},b,vm);await op('uiFocus',{target:'self',instance:'Main',element:'start'},b,vm);await op('uiNavigate',{command:'down'},b,vm);},
    async()=>{assert.equal(await focus(),'volume','ui mode navigates the front widget without Open Menu');vm.inputMode='gameAndUi';logs.length=0;tap('arrowdown','keyboard');},
    ()=>{assert.ok(logs.includes('game down'),'closed menu gives the keys back');},
  ];
  await assert.rejects(async()=>layer.navigation.open('x','none'),/UI 표시/);
  await runProject(record.file,{frames:steps.length+1,onLog:l=>logs.push(String(l?.text??l)),presentation:async()=>({services:{widgetView:layer.create,uiNavigation:layer.navigation}}),
    beforeFrame:async(frame,runtime,services)=>{vm=runtime;op=services.operation;if(frame)await steps[frame-1]();await queue.apply(vm,layer);},onFrame:()=>layer.draw(1280,720)});
  await layer.dispose();console.log(JSON.stringify({passed:true,steps:steps.length}));
}finally{await fs.rm(work,{recursive:true,force:true});}
