// An AI client builds a game with MCP tools only (no editor window, --project): finds nodes, gets a helpful answer to a
// mistake, wires a blueprint and a scene in single calls, plays it with a held key and reads the goal message, sees which
// node failed at run time, undoes an edit, cancels a long run, validates and saves. --render also checks the picture.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import {createProject} from './project-manifest.mjs';

const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/mcp-authoring-'));
process.env.HB_USER_DATA_DIR=path.join(work,'UserData');process.env.HB_EDITOR_TRASH_DIR=path.join(work,'Trash');
const record=await createProject('McpGame',work,'3d'),scene=record.manifest.startupScene,bp='Assets/Blueprints/BP_Hero.hbblueprint.json',disk=file=>fs.readFile(path.join(record.root,file),'utf8');
const mcp=spawn(process.execPath,[path.join(root,'tools/hb-mcp.mjs'),'--project',record.file],{stdio:['pipe','pipe','inherit'],windowsHide:true}),waiting=new Map();let id=0;
readline.createInterface({input:mcp.stdout}).on('line',line=>{const m=JSON.parse(line);waiting.get(m.id)?.(m);waiting.delete(m.id);});
mcp.on('exit',code=>{for(const done of waiting.values())done({error:{message:'server exit '+code}});});
const rpc=(method,params={})=>new Promise(done=>{const ask=++id;waiting.set(ask,done);mcp.stdin.write(JSON.stringify({jsonrpc:'2.0',id:ask,method,params})+'\n');});
const raw=async(name,args={})=>{const m=await rpc('tools/call',{name:'hbengine_'+name,arguments:args});assert.ok(m.result,JSON.stringify(m.error));return m.result;};
const call=async(name,args)=>{const r=await raw(name,args);assert.ok(!r.isError,name+': '+r.content[0].text);return JSON.parse(r.content[0].text);};
const fails=async(name,args,pattern)=>{const r=await raw(name,args);assert.equal(r.isError,true,name+' should fail');assert.match(r.content[0].text,pattern);return r.content[0].text;};
try{
  const init=(await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'check',version:'1'}})).result;assert.match(init.instructions,/hbengine_find/);
  assert.match((await rpc('resources/read',{uri:'hbengine://guide'})).result.contents[0].text,/forward is \+Z/);assert.match((await rpc('prompts/get',{name:'build_game',arguments:{idea:'race'}})).result.messages[0].content.text,/Make this game: race/);
  const tools=(await rpc('tools/list')).result.tools;for(const t of tools)assert.ok(t.annotations&&t.description.length>30,t.name);assert.equal(tools.find(t=>t.name==='hbengine_play').annotations.readOnlyHint,true);
  assert.equal((await call('status')).startupScene,scene);

  // Discovery reads the live registries.
  const keys=await call('find',{kind:'node',query:'key down',limit:3});assert.equal(keys.results[0].key,'inputKeyDown');assert.deepEqual(keys.results[0].in,['key:string']);const many=await call('find',{kind:'node',query:'key',limit:3});assert.ok(many.shown===3&&many.matched>3&&many.more);
  assert.ok((await call('find',{kind:'node',query:'move actor offset'})).results.some(n=>n.key==='translate'));
  const light=await call('find',{kind:'component',query:'PointLight'}),intensity=light.results[0].properties.find(p=>p.key==='intensity');assert.equal(light.results.length,1);assert.ok(intensity.max>0&&intensity.type==='number');
  const {features}=await import('../prototype/features/index.js');for(const f of features)for(const n of f.nodes||[])assert.ok((await call('find',{kind:'node',query:n.key,limit:100})).results.some(r=>r.key===n.key&&r.ai),'feature node searchable: '+n.key);

  // A deliberate mistake: nothing is created and the message offers the valid names.
  await fails('blueprint_write',{path:bp,create:true,nodes:[{id:'go',key:'moveActorOffset'}]},/go.*moveActorOffset.*translate/s);
  await fails('blueprint_write',{path:bp,create:true,nodes:[{id:'go',key:'translate'}],connections:['tick.then -> go.run']},/go.run.*exec:exec.*value:vec3/s);
  await fails('blueprint_write',{path:bp,create:true,nodes:[{id:'go',key:'translate',inputs:{value:3}}]},/go.*vec3.*\[0,1,0\]/s);
  await fails('blueprint_read',{path:bp},/create:true/);

  const movement={path:bp,create:true,variables:[{name:'speed',type:'float',value:4}],nodes:[
    {id:'right',key:'inputKeyDown',inputs:{key:'D'}},{id:'if',key:'branch'},{id:'speed',key:'getVariable',inputs:{variable:'speed'}},{id:'step',key:'multiply'},{id:'offset',key:'vec3'},{id:'move',key:'translate',inputs:{target:'self'}},
    {id:'both',key:'sequence'},{id:'here',key:'location',inputs:{target:'self'}},{id:'there',key:'location',inputs:{target:'Goal'}},{id:'far',key:'distance'},{id:'near',key:'less',inputs:{b:.5}},{id:'arrived',key:'branch'},{id:'once',key:'doOnce'},{id:'say',key:'print',inputs:{message:'goal reached'}}],
    connections:['tick -> both','both.first -> if','both.second -> arrived','right.return -> if.condition','if.true -> move.exec','tick.delta -> step.a','speed.value -> step.b','step.return -> offset.x','offset.return -> move.value','here.return -> far.a','there.return -> far.b','far.return -> near.a','near.return -> arrived.condition','arrived.true -> once.exec','once -> say']};
  const made=await call('blueprint_write',movement);assert.equal(made.created,true);assert.equal(made.warnings,undefined,JSON.stringify(made.warnings));
  const graph=await call('blueprint_read',{path:bp});assert.ok(graph.connections.includes('offset.return -> move.value'));assert.equal(graph.nodes.find(n=>n.id==='speed').variable,'speed');
  // Automatic layout: no overlapping nodes.
  const {nodeBounds}=await import('../prototype/blueprint-connections.js'),data=JSON.parse((await call('open',{path:bp})).text),boxes=data.nodes.map(n=>nodeBounds(n,data));
  for(const [i,a] of boxes.entries())for(const b of boxes.slice(i+1))assert.ok(a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y,'nodes overlap');

  const before=await disk(scene);
  await fails('scene_write',{remove:['Player'],add:[{id:'Hero',kind:'cube',components:{PointLight:{brightness:3}}}]},/brightness.*intensity/s);await fails('scene_write',{modify:[{object:'Nobody',position:[0,0,0]}]},/Nobody.*Player/s);
  const built=await call('scene_write',{remove:['Player'],add:[{id:'Hero',kind:'cube',position:[0,.5,0],color:'#3366ff',blueprint:bp},{id:'Goal',kind:'sphere',position:[3,.5,0],components:{PointLight:{intensity:20},SphereCollider:{trigger:true}}}],modify:[{object:'Camera',position:[1.5,5,9],components:{Camera:{followTarget:''}}}]});
  assert.deepEqual(built.removed,['Player']);assert.equal(built.undoSteps,1,'one undoable edit');assert.equal(await disk(scene),before,'not saved yet');

  // Level settings: ray tracing and upscaling are written, read back and refused by name.
  await fails('scene_write',{settings:{rayTracing:true}},/rayTracing.*rayTracedReflections/s);await fails('scene_write',{settings:{upscaling:'ultra'}},/upscaling/);
  await call('scene_write',{settings:{rayTracedShadows:true,upscaling:'balanced'}});assert.deepEqual((await call('scene_objects',{query:'Hero'})).settings,{rayTracedShadows:true,upscaling:'balanced'});await call('scene_write',{settings:{rayTracedShadows:false,upscaling:'off'}});

  // Calls sent without waiting are applied in order, and a play test sees exactly the edits sent before it.
  const [first,second,seen]=await Promise.all([call('add_object',{path:scene,kind:'cube',position:[0,9,0]}),call('scene_write',{add:[{id:'Later',kind:'empty'}]}),call('play',{seconds:.1,watch:['Later']}),call('scene_write',{remove:['Later']})]);
  assert.ok(first.dirty&&second.added.length===1);assert.equal(seen.objects[0].id,'Later');

  // Play: idle run says nothing, holding D reaches the goal. Unsaved documents are part of the run.
  const idle=await call('play',{seconds:.5,watch:['Hero']});assert.equal(idle.ok,true,JSON.stringify(idle.error));assert.deepEqual(idle.logs,[]);assert.equal(idle.objects[0].position[0],0);
  const run=await call('play',{seconds:1.5,inputs:[{key:'D',at:0,until:.75}],watch:['Hero','Missing'],sampleEvery:.5});
  assert.equal(run.ok,true,JSON.stringify(run.error));assert.deepEqual(run.logs.map(l=>l.message),['goal reached']);assert.ok(Math.abs(run.objects[0].position[0]-3)<.1,'moved 4 m/s for 0.75 s: '+run.objects[0].position);assert.equal(run.objects[0].variables.speed,4);assert.equal(run.objects[1].missing,'Missing');assert.equal(run.samples.length,3);

  // A run-time error names the node, the blueprint and the object; undo brings the working graph back.
  const noRun=await call('blueprint_write',{path:bp,nodes:[{id:'start',key:'beginPlay'},{id:'bad',key:'delay',inputs:{duration:-1}}],connections:['start -> bad']});assert.equal(noRun.warnings,undefined);
  const broken=await call('play',{seconds:.2});assert.equal(broken.ok,false);assert.equal(broken.error.node,'bad');assert.equal(broken.error.key,'delay');assert.equal(broken.error.blueprint,bp);assert.equal(broken.error.object.id,'Hero');
  assert.equal((await call('log')).lastPlayTest.error.node,'bad');
  await call('history',{path:bp,action:'undo'});assert.ok(!(await call('blueprint_read',{path:bp})).nodes.some(n=>n.id==='bad'));assert.equal((await call('play',{seconds:.2})).ok,true,'undone');
  assert.match(JSON.stringify((await call('history',{path:bp,action:'list'})).rows),/AI 편집/);

  // Functions and automatic conversion.
  await call('blueprint_write',{path:bp,functions:[{name:'Twice',inputs:['n:float'],outputs:['result:float']}],nodes:[{id:'start',key:'beginPlay'},{id:'call',key:'callFunction',inputs:{function:'Twice',n:21}},{id:'tell',key:'print'}],connections:['start -> call','call -> tell','call.result -> tell.message']});
  await call('blueprint_write',{path:bp,view:'Twice',nodes:[{id:'mul',key:'multiply',inputs:{b:2}}],connections:['entry.n -> mul.a','mul.return -> return.result']});
  assert.deepEqual((await call('play',{seconds:.1})).logs.map(l=>l.message),['42']);

  // Time limit and cancel end the child process.
  const at=Date.now(),long=rpc('tools/call',{name:'hbengine_play',arguments:{seconds:120,timeoutSeconds:120}}),longId=id;await new Promise(r=>setTimeout(r,300));mcp.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/cancelled',params:{requestId:longId}})+'\n');
  assert.ok((await call('status')).project,'answers while a run is cancelled');void long;assert.ok(Date.now()-at<5000);
  const limited=await call('play',{seconds:120,timeoutSeconds:1});assert.equal(limited.ok,false);assert.match(limited.error.message,/제한 시간|안에 끝나지/);

  // A whole small game: drawing, sound, menu, one object calling another, a platform that carries, a saved best score.
  await call('patch',{path:'Assets/Textures/Dot.svg',create:true,text:'<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><circle cx="4" cy="4" r="4"/></svg>'});assert.match(await disk('Assets/Textures/Dot.svg'),/circle/);
  await fails('patch',{path:'Assets/Textures/Dot.svg',create:true,text:'x'},/이미 있는/);await fails('patch',{path:'Assets/Textures/None.svg',text:'x'},/파일이 없어요/);await fails('patch',{path:'Assets/Run.exe',create:true,text:'x'},/svg/);
  assert.ok((await call('sound_write',{path:'Assets/Audio/Ding.wav',sound:{notes:'C5 E5',beat:.1}})).seconds>0);assert.equal((await fs.readFile(path.join(record.root,'Assets/Audio/Ding.wav'))).toString('ascii',0,4),'RIFF');await fails('sound_write',{path:'Assets/Audio/Bad.wav',sound:{notes:'H9'}},/./);
  await call('widget_write',{path:'Assets/UI/W_Menu',create:true,elements:[{name:'Title',type:'Text',text:'메뉴',offset:[0,-80,300,60],anchor:'center'},{name:'Go',type:'Button',text:'시작',offset:[0,0,200,60],anchor:'center',on:{click:'Go'}},{name:'Points',type:'Text',text:'',offset:[0,80,300,60],anchor:'center',bind:{text:'points'}}]});
  assert.deepEqual((await call('widget_read',{path:'Assets/UI/W_Menu.hbwidget.json'})).elements.map(e=>e.name),['Title','Go','Points']);
  await call('blueprint_write',{path:'Assets/Blueprints/BP_Rules',create:true,variables:[{name:'points',type:'string',value:'0'}],
    functions:[{name:'Add',inputs:['n:int'],nodes:[{id:'text',key:'formatText',inputs:{format:'{0}점'}},{id:'set',key:'setVariable',inputs:{variable:'points'}},{id:'ding',key:'audioPlay',inputs:{asset:'Assets/Audio/Ding.wav'}},{id:'keep',key:'statSet',inputs:{name:'Best',value:7}}],connections:['entry -> set -> ding -> keep','entry.n -> text.arg0','text.return -> set.value']}],
    nodes:[{id:'show',key:'uiShow',inputs:{target:'self',asset:'Assets/UI/W_Menu.hbwidget.json',instance:'Menu'}},{id:'menu',key:'uiOpenMenu',inputs:{target:'self',instance:'Menu',element:'Go'}},{id:'hold',key:'gamePaused',inputs:{paused:true}},{id:'Go',key:'customEvent',inputs:{eventName:'Go'}},{id:'close',key:'uiCloseMenu',inputs:{target:'self',instance:'Menu'}},{id:'go',key:'gamePaused',inputs:{paused:false}}],connections:['beginPlay -> show -> menu -> hold','Go -> close -> go']});
  await call('blueprint_write',{path:'Assets/Blueprints/BP_Coin',create:true,interfaces:[{name:'Add',inputs:['n:int']}],nodes:[{id:'player',key:'tagHas',inputs:{tag:'Player'}},{id:'if',key:'branch'},{id:'add',key:'interfaceCall',inputs:{function:'Add',target:'Rules',n:5}},{id:'gone',key:'destroy',inputs:{target:'self'}}],connections:['beginOverlap -> if','beginOverlap.other -> player.target','player.return -> if.condition','if.true -> add -> gone']});
  await fails('blueprint_write',{path:'Assets/Blueprints/BP_Coin.hbblueprint.json',nodes:[{id:'c',key:'componentEnabled',inputs:{target:'Rules',component:'BoxCollider'}}]},/같은 입력/);await fails('scene_objects',{ids:['Hero']},/"ids" 항목은 없어요/);
  const level=await call('scene_write',{path:'Assets/Scenes/Ride',create:true,add:[{id:'Rules',kind:'empty',blueprint:'Assets/Blueprints/BP_Rules.hbblueprint.json'},{id:'Floor',kind:'cube',position:[0,-.5,0],scale:[4,1,4]},{id:'Bush',kind:'sphere',position:[0,0,-1],solid:false},
    {id:'Path',kind:'empty',components:{Spline:{points:[[0,-.25,-3.5],[0,-.25,-9]],mode:'linear'}}},{id:'Lift',kind:'cube',position:[0,-.25,-3.5],scale:[3,.5,3],components:{Rigidbody:{bodyType:'kinematic',useGravity:false},SplineMovement:{spline:'Path',speed:2,mode:'pingpong'}}},
    {id:'Coin',kind:'sphere',position:[0,.6,-10.8],blueprint:'Assets/Blueprints/BP_Coin.hbblueprint.json',components:{SphereCollider:{trigger:true}}},{id:'End',kind:'cube',position:[0,-.5,-12.6],scale:[4,1,4]},
    {id:'Me',kind:'empty',position:[0,.05,1],tags:['Player'],components:{CapsuleCollider:{center:[0,.9,0],friction:0,frictionCombine:'min'},Rigidbody:{freezeRotation:[1,1,1]},CharacterMovement:{autoPossess:true,speed:4}}},{id:'Eye',kind:'camera',position:[0,4,8]}]});
  // The editor's details panel gives a placed object its blueprint (picker field), takes it away again, and undoes both.
  const ride='Assets/Scenes/Ride.hbscene.json',rideDoc=async()=>{const doc=await call('open',{path:ride});return {revision:doc.revision,objects:(doc.data??JSON.parse(doc.text)).objects};},logicOf=async()=>{const o=(await rideDoc()).objects.find(o=>o.id==='Floor');return [o.blueprint,o.blueprintAsset];},index=(await rideDoc()).objects.findIndex(o=>o.id==='Floor'),pick=async value=>({method:'asset.fieldEdit',params:{path:ride,parts:['objects',String(index)],key:'blueprintAsset',value,expectedRevision:(await rideDoc()).revision}});
  const row=(await call('call',{method:'asset.fields',params:{path:ride,parts:['objects',String(index)]}})).find(r=>r.key==='blueprintAsset');assert.deepEqual([row.label,row.asset],['블루프린트','blueprint']);
  await call('call',await pick('Assets/Blueprints/BP_Coin.hbblueprint.json'));assert.deepEqual(await logicOf(),['BP_Coin','Assets/Blueprints/BP_Coin.hbblueprint.json']);await fails('call',await pick('Assets/UI/W_Menu.hbwidget.json'),/블루프린트 에셋/);
  await call('call',await pick(''));assert.deepEqual(await logicOf(),[undefined,undefined]);
  assert.match(level.solidByDefault,/^Floor, Lift, End/);
  const game=await call('play',{scene:'Assets/Scenes/Ride.hbscene.json',watch:['Me'],steps:[{press:'gamepad_facebutton_bottom'},{walk:[0,0,-1.6]},{near:['Lift',[0,-.25,-3.5]],within:.4},{walk:'Lift'},{near:['Lift',[0,-.25,-9]],within:.1},{walk:'Coin'}]});
  assert.ok(game.ok,JSON.stringify(game.error||game.steps));assert.equal(game.ui[0].elements.Points,'5점');assert.deepEqual(game.sounds.map(s=>s.name),['Assets/Audio/Ding.wav']);assert.equal(game.saved['hbengine.progress'].stats.Best,7);
  const stick=await call('play',{scene:'Assets/Scenes/Ride.hbscene.json',watch:['Me'],seconds:1.5,inputs:[{key:'Enter',at:.2,until:.3},{key:'gamepad_lefty',at:.5,until:1,value:1}]});assert.ok(stick.objects[0].position[2]<0,'the stick walks forward: '+stick.objects[0].position);
  const lost=await call('play',{scene:'Assets/Scenes/Ride.hbscene.json',steps:[{press:'Enter'},{walk:[9,0,1],timeout:2}]});assert.equal(lost.ok,false);assert.match(lost.steps[1].message,/막혔거나 떨어졌어요/);await fails('play',{steps:[{press:'gamepad_a'}]},/gamepad_facebutton_bottom/);

  // Validation, denied commands, recycle path, save.
  assert.equal((await call('validate')).errors,0,JSON.stringify((await call('validate')).issues));
  const linux=await call('build',{action:'check',target:'linux-x64'});assert.equal(linux.ok,true,JSON.stringify(linux));assert.equal(linux.testedOnTarget,false);assert.equal(linux.profile,'linux-x64');assert.ok(linux.warnings.length>0);assert.equal((await call('build',{action:'set',profile:'linux-x64',changes:{width:1600}})).profile.width,1600);
  await call('patch',{path:scene,operations:[{op:'add',path:'/objects/0/blueprintAsset',value:'Assets/Blueprints/Gone.hbblueprint.json'}]});const invalid=await call('validate');assert.equal(invalid.ok,false);assert.match(invalid.issues[0].message,/Gone/);await call('history',{path:scene,action:'undo'});
  await fails('call',{method:'project.open',params:{file:record.file}},/편집기에서 직접/);await fails('patch',{path:'../outside.json',text:'x'},/./);
  await call('create_asset',{kind:'material',folder:'Assets/Materials',name:'M_Red'});await call('call',{method:'document.close',params:{path:'Assets/Materials/M_Red.hbmaterial.json'}});await call('call',{method:'content.delete',params:{path:'Assets/Materials/M_Red.hbmaterial.json'}});assert.equal((await fs.readdir(process.env.HB_EDITOR_TRASH_DIR)).length,1);
  await call('scene_write',{path:'Assets/Scenes/Level2',create:true,add:[{kind:'camera',position:[0,1,5]}]});
  // One call makes a ragdoll, a breakable crate or a jelly; mistakes about the mesh are readable; a saved asset is used.
  const {humanoid}=await import('./skeletal-fixture.mjs');await fs.writeFile(path.join(record.root,'Assets/Hero.glb'),humanoid());const fall='Assets/Scenes/Fall.hbscene.json';
  await call('scene_write',{path:fall,create:true,add:[{id:'Eye',kind:'camera',position:[0,2,8]},{id:'Ground',kind:'cube',position:[0,-.5,0],scale:[40,1,40]},{id:'Guard',kind:'empty',position:[0,0,0],components:{MeshRenderer:{mesh:'Assets/Hero.glb'},Health:{}}},{id:'Crate',kind:'cube',position:[3,6,0],components:{Rigidbody:{mass:12}}},{id:'Jelly',kind:'cube',position:[-3,1,0]},{id:'Nothing',kind:'empty',position:[9,0,0]}]});
  const doll=await call('physics',{path:fall,object:'Guard',make:'ragdoll',properties:{startOnPlay:true},save:true});assert.equal(doll.bodies.length,18);assert.match(doll.properties.asset,/Guard_Physics\.hbphysicsasset\.json$/);
  const crate=await call('physics',{path:fall,object:'Crate',make:'destructible',properties:{pieces:12,strength:10}});assert.ok(crate.pieces>=10&&crate.kg===12);assert.ok((await call('physics',{path:fall,object:'Jelly',make:'softBody'})).closedMesh);
  await fails('physics',{path:fall,object:'Nothing',make:'destructible'},/메시가 없어요/);await fails('physics',{path:fall,object:'Crate',make:'ragdoll'},/뼈가 있는 모델/);
  {const data=async()=>{const doc=await call('open',{path:fall});return doc.data??JSON.parse(doc.text);},part=(await data()).objects.find(o=>o.id==='Crate').components.find(c=>c.type==='Destructible');await call('call',{method:'physics.asset',params:{path:fall,id:'Crate',component:part.id}});assert.match((await data()).objects.find(o=>o.id==='Crate').components.find(c=>c.type==='Destructible').properties.asset,/Crate_Fracture\.hbfracture\.json$/);}
  const fell=await call('play',{scene:fall,watch:['Guard','Crate','Jelly'],seconds:4});assert.ok(fell.ok,JSON.stringify(fell.error));const text=JSON.stringify(fell.objects);assert.match(text,/"state":"full"/);assert.match(text,/"state":"broken"/);assert.match(text,/"kind":"jelly"/);
  assert.ok((await call('save')).saved>=3);assert.ok(JSON.parse(await disk(scene)).objects.some(o=>o.id==='Hero'));

  let picture=null;
  if(process.argv.includes('--render')){
    const shot=await raw('screenshot',{camera:{position:[1.5,3,7],target:[1.5,0,0]},width:640,height:360}),png=shot.content.find(c=>c.type==='image');assert.ok(png,shot.content[0].text);
    const {loadImage,createCanvas}=await import('@napi-rs/canvas'),bytes=Buffer.from(png.data,'base64'),img=await loadImage(bytes),ctx=createCanvas(img.width,img.height).getContext('2d');ctx.drawImage(img,0,0);const px=ctx.getImageData(0,0,img.width,img.height).data;let blue=0;for(let i=0;i<px.length;i+=4)if(px[i+2]>px[i]*1.8&&px[i+2]>60&&px[i+2]>px[i+1]*1.3)blue++;
    if(process.env.HB_MCP_SHOT)await fs.writeFile(process.env.HB_MCP_SHOT,bytes);assert.ok(blue>50,'the blue hero is visible: '+blue);
    const played=await raw('play',{seconds:1.5,inputs:[{key:'D',at:0,until:.75}],screenshot:true}),frame=played.content.find(c=>c.type==='image');assert.ok(frame,played.content[0].text);if(process.env.HB_MCP_SHOT)await fs.writeFile(process.env.HB_MCP_SHOT.replace('.png','-played.png'),Buffer.from(frame.data,'base64'));
    picture={width:img.width,height:img.height,blue};
  }
  console.log(JSON.stringify({passed:true,tools:tools.length,goalFrame:run.logs[0].frame,heroX:run.objects[0].position[0],picture}));
}finally{mcp.stdin.end();await new Promise(r=>{if(mcp.exitCode!==null)return r();mcp.once('exit',r);setTimeout(r,4000);});if(mcp.exitCode===null)mcp.kill();await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});}
