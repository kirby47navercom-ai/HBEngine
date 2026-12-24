// 3D sample "하늘 등대": collect three light shards on floating islands, then light the lighthouse before the time runs out.
// The list below is exactly what an AI client sends to the MCP tools (hbengine_<name>); the project template and
// tools/check-sample-games.mjs both apply it, so this file is the one source of the game.
import {audio,bp,button,label,panel,ui,A,X,near,wait,walk,winTest} from './shared.js';
const scene='Assets/Scenes/Garden.hbscene.json';
const grass='#8fcf6a',cliff='#a9785a',leaf='#4fa36b',trunk='#7a5238',stone='#cfd3dd',cream='#fff4e0',coral='#ff7a66',gold='#ffd257';

// ---- pieces of scenery ----
const island=(id,[x,y,z],[w,d])=>[
  {id,kind:'cube',position:[x,y-.25,z],scale:[w,.5,d],color:grass},
  {id:id+'_Cliff',kind:'cube',position:[x,y-1,z],scale:[w*.92,1,d*.92],color:cliff,solid:false},
  {id:id+'_Root',kind:'cone',position:[x,y-1.5-Math.min(w,d)*.3,z],rotation:[180,0,0],scale:[w*.7,Math.min(w,d)*.5,d*.7],color:'#8b5f49',solid:false},
  {id:id+'_Checkpoint',kind:'trigger',position:[x,y+1.5,z],components:{BoxCollider:{extent:[w/2,1.5,d/2]}},blueprint:bp('BP_Checkpoint')}];
const tree=(id,[x,y,z],size=1)=>[
  {id,kind:'cylinder',position:[x,y+.5*size,z],scale:[.35*size,.9*size,.35*size],color:trunk},
  {id:id+'_Low',kind:'cone',position:[x,y+1.5*size,z],scale:[1.35*size,1.15*size,1.35*size],color:leaf,solid:false},
  {id:id+'_Top',kind:'cone',position:[x,y+2.3*size,z],scale:[.95*size,.95*size,.95*size],color:'#6bbf7c',solid:false}];
const shard=(id,position)=>[
  {id,kind:'cube',position,rotation:[45,0,35],scale:.55,color:gold,glow:'#c98a1c',blueprint:bp('BP_Shard'),components:{BoxCollider:{trigger:true,extent:[1,1,1]},PointLight:{color:[1,.8,.35,1],intensity:6,radius:5}}}];
const flower=(id,[x,y,z],color)=>({id,kind:'sphere',position:[x,y+.12,z],scale:.22,color,solid:false});
const platform=(id,points,speed)=>[
  {id:id+'_Path',kind:'empty',components:{Spline:{points,mode:'smooth'}}},
  {id,kind:'cube',position:points[0],scale:[3,.4,3],color:'#6fb7e8',components:{Rigidbody:{bodyType:'kinematic',useGravity:false},SplineMovement:{spline:id+'_Path',speed,mode:'pingpong'}}}];

const objects=[
  // The player: an empty with a capsule collider; everything visible hangs on PlayerLook, which turns and squashes.
  {id:'Player',kind:'empty',position:[0,.05,2],tags:['Player'],blueprint:bp('BP_Player'),components:{CapsuleCollider:{center:[0,.9,0],radius:.35,height:1.8,friction:0,frictionCombine:'min'},Rigidbody:{freezeRotation:[1,1,1],collisionDetection:'continuous'},CharacterMovement:{autoPossess:true,speed:5.5,acceleration:14,jumpSpeed:7,gravity:14,crouchHeight:1,crouchSpeed:2.6}}},
  {id:'PlayerLook',kind:'empty',parent:'Player',position:[0,0,0]},
  {id:'PlayerBody',kind:'capsule',parent:'PlayerLook',position:[0,.72,0],scale:[1,.9,1],color:coral,solid:false},
  {id:'PlayerHead',kind:'sphere',parent:'PlayerLook',position:[0,1.42,0],scale:.62,color:'#ffe3c9',solid:false},
  {id:'PlayerHat',kind:'cone',parent:'PlayerLook',position:[0,1.92,-.04],rotation:[-8,0,0],scale:[.72,.62,.72],color:'#3e5c9a',solid:false},
  {id:'PlayerEyeL',kind:'sphere',parent:'PlayerLook',position:[-.13,1.45,.33],scale:.09,color:'#2b2b3a',solid:false},
  {id:'PlayerEyeR',kind:'sphere',parent:'PlayerLook',position:[.13,1.45,.33],scale:.09,color:'#2b2b3a',solid:false},
  {id:'PlayerBag',kind:'cube',parent:'PlayerLook',position:[0,.85,-.38],scale:[.42,.5,.26],color:'#c98f4e',solid:false},
  {id:'Game',kind:'empty',blueprint:bp('BP_Game'),components:{UIWidget:{asset:ui('W_SkyHud'),instance:'HUD'}}},

  ...island('Island_Start',[0,0,0],[9,9]),...tree('Tree_A',[-3.4,0,-2.6]),...tree('Tree_B',[3.3,0,-1.2],1.25),...tree('Tree_C',[-3.2,0,2.4],.8),
  flower('Flower_A',[2.2,0,1.6],'#ffffff'),flower('Flower_B',[2.7,0,2],'#ffb3c7'),flower('Flower_C',[-1.9,0,-3.4],'#ffb3c7'),
  ...platform('Platform_A',[[0,-.2,-6.6],[0,-.2,-13.4]],2.5),

  // A low stone passage crosses the second island: too high to jump, open only below 1.3 m.
  ...island('Island_Passage',[0,0,-21],[10,11]),...tree('Tree_D',[-4,0,-17.4],.9),...tree('Tree_E',[4.1,0,-17],1.1),
  ...shard('Shard_A',[-2.8,1,-17]),
  {id:'Wall_Left',kind:'cube',position:[-3.25,2,-21],scale:[3.5,4,2.4],color:stone},{id:'Wall_Right',kind:'cube',position:[3.25,2,-21],scale:[3.5,4,2.4],color:stone},
  {id:'Wall_Top',kind:'cube',position:[0,2.65,-21],scale:[3,2.7,2.4],color:'#bcc2d0'},{id:'Wall_Trim',kind:'cube',position:[0,4.15,-21],scale:[10.2,.3,2.7],color:'#9aa3b8'},
  {id:'Lamp_Passage',kind:'pointLight',position:[0,1.1,-21],components:{PointLight:{intensity:5,radius:5,color:[1,.75,.45,1]}}},
  {id:'Launch_Pad',kind:'cylinder',position:[0,.08,-24.6],scale:[2.6,.14,2.6],color:'#ff9f43',glow:'#a34a08',solid:false,blueprint:bp('BP_LaunchPad'),components:{BoxCollider:{trigger:true,center:[0,1.5,0],extent:[.35,2.5,.35]}}},
  {id:'Launch_Arrow',kind:'cone',position:[0,.45,-24.6],scale:[.6,.5,.6],color:cream,glow:'#6b5a2a',solid:false},

  // The lighthouse island is high up; a second platform circles out to the last shard.
  ...island('Island_Lighthouse',[0,5,-36],[13,12]),...tree('Tree_F',[-5,5,-32.6],1.2),...tree('Tree_G',[-4.6,5,-38.6],.9),
  ...shard('Shard_B',[3.8,6,-32.2]),
  {id:'Tower_Base',kind:'cylinder',position:[0,5.35,-39],scale:[4.4,.6,4.4],color:stone},
  ...[0,1,2,3].map(i=>({id:'Tower_'+(i+1),kind:'cylinder',position:[0,6.5+i*1.6,-39],scale:[3.1-i*.3,1.34,3.1-i*.3],color:i%2?coral:cream})),
  {id:'Tower_Deck',kind:'cylinder',position:[0,12.2,-39],scale:[3.2,.2,3.2],color:'#3e5c9a'},
  {id:'Tower_Lamp',kind:'sphere',position:[0,12.95,-39],scale:1.05,color:'#6d7488',glow:'#000000'},
  {id:'Tower_Roof',kind:'cone',position:[0,14.2,-39],scale:[2,1,2],color:'#3e5c9a'},
  {id:'Tower_Light',kind:'pointLight',position:[0,13,-37],components:{PointLight:{intensity:0,radius:60,color:[1,.85,.5,1]}}},
  {id:'Switch',kind:'cube',position:[0,5.6,-35.2],scale:[1,1.2,.6],color:'#5b6f9e',components:{Outline:{enabled:false,color:[1,.85,.2,1],thickness:4}}},
  {id:'Switch_Gem',kind:'sphere',parent:'Switch',position:[0,.62,0],scale:[.42,.35,.7],color:gold,glow:'#7a5a10',solid:false},
  ...platform('Platform_B',[[7.7,4.8,-35],[10,5.2,-39],[14.4,4.8,-37.5]],2.5),
  ...island('Island_Shard',[18.3,5,-37],[4.6,4.6]),...tree('Tree_H',[19.6,5,-38.3],.7),...shard('Shard_C',[18.6,6,-36.6]),

  {id:'Camera',kind:'camera',position:[0,5,10],rotation:[-24,0,0],components:{Camera:{main:true,fieldOfView:55,followTarget:'Player',followOffset:[0,5.2,9],far:400}}}];


export const skyWin=[{press:A},walk([0,0,-4]),near('Platform_A','Player',3),walk('Platform_A',{within:.3}),near('Platform_A',[0,0,-13.4],.6),walk([0,0,-17]),walk('Shard_A'),walk([0,0,-18.4]),walk([0,0,-23],{keys:['C']}),walk([0,0,-24.6]),wait(2.6),
      walk('Shard_B'),walk([5.6,5,-35]),near('Platform_B','Player',3),walk('Platform_B'),near('Platform_B',[14.4,4.8,-37.5],.8),walk('Shard_C'),walk([16.6,5,-37.2]),near('Platform_B','Player',2.8),walk('Platform_B'),near('Platform_B',[7.7,4.8,-35],.6),walk([1.5,5,-34]),{press:X},wait(2)];
export const skyLighthouse=[
  ['sound_write',{path:audio('Pickup'),sound:{layers:[{wave:'triangle',notes:'E5 G5 B5 E6:2',beat:.07,volume:.6},{wave:'sine',notes:'E6 G6 B6 E7:2',beat:.07,volume:.2}]}}],
  ['sound_write',{path:audio('Jump'),sound:{notes:'G4',beat:.16,slide:9,volume:.35,wave:'triangle'}}],
  ['sound_write',{path:audio('Launch'),sound:{layers:[{wave:'saw',notes:'C4',beat:.5,slide:19,volume:.25},{wave:'noise',notes:'C6',beat:.4,volume:.18}]}}],
  ['sound_write',{path:audio('Fall'),sound:{notes:'E4 C4 A3:2',beat:.12,slide:-3,volume:.4,wave:'triangle'}}],
  ['sound_write',{path:audio('Win'),sound:{layers:[{wave:'triangle',notes:'C5 E5 G5 C6:3 G5 C6:5',beat:.14,volume:.5},{wave:'sine',notes:'C4:3 E4:4 C4:5',beat:.14,volume:.4,decay:.8}]}}],
  ['sound_write',{path:audio('Lose'),sound:{notes:'G4 F4 D#4 C4:4',beat:.2,volume:.45,wave:'triangle'}}],
  ['sound_write',{path:audio('SkyMusic'),sound:{layers:[{wave:'sine',notes:'C5 E5 G5 E5 A4 C5 E5 C5 F4 A4 C5 A4 G4 B4 D5 B4 C5 G5 E5 G5 A4 E5 C5 E5 F4 C5 A4 C5 G4 D5 B4:2',beat:.3,volume:.16,decay:.5},{wave:'triangle',notes:'C3:4 A2:4 F2:4 G2:4 C3:4 A2:4 F2:4 G2:4',beat:.3,volume:.2,decay:1.1}]}}],

  ['widget_write',{path:ui('W_SkyHud'),create:true,elements:[
    {name:'Bar',type:'Panel',anchor:'topLeft',offset:[24,20,430,60],background:'#1d2740b8',radius:18},
    {name:'Shards',type:'Text',anchor:'topLeft',offset:[44,28,170,44],fontSize:24,color:'#ffd257',bind:{text:'shardText'}},
    {name:'Hearts',type:'Text',anchor:'topLeft',offset:[214,28,110,44],fontSize:24,color:'#ff8d9b',bind:{text:'heartText'}},
    {name:'Time',type:'Text',anchor:'topLeft',offset:[334,28,110,44],fontSize:24,color:'#ffffff',bind:{text:'timeText'}},
    {name:'Hint',type:'Text',anchor:'center',offset:[0,270,820,48],fontSize:24,align:'center',color:'#ffffff',outlineColor:'#1d2740',outlineWidth:3,bind:{text:'hint'}}]}],
  ['widget_write',{path:ui('W_SkyStart'),create:true,elements:[
    panel('Box',[0,0,720,470]),label('Title','하늘 등대',[0,-160,640,80],{fontSize:58,color:'#ffd257'}),
    label('Goal','빛 조각 3개를 모아 등대를 켜세요',[0,-90,640,44],{fontSize:26}),
    label('Keys','이동 WASD · 점프 Space · 웅크리기 C · 켜기 E',[0,-20,660,40],{fontSize:22,color:'#b9c8ea'}),
    label('Pad','게임패드  왼쪽 스틱 · A 점프 · B 웅크리기 · X 켜기',[0,20,660,40],{fontSize:22,color:'#b9c8ea'}),
    label('Best','',[0,66,640,40],{fontSize:22,color:'#8fe0b0',bind:{text:'bestText'}}),button('Start','시작하기',[0,150,280,68],'StartGame')]}],
  ['widget_write',{path:ui('W_SkyResult'),create:true,elements:[
    panel('Box',[0,0,640,420]),label('Title','',[0,-130,580,76],{fontSize:50,color:'#ffd257',bind:{text:'resultTitle'}}),
    label('Detail','',[0,-56,580,44],{fontSize:26,bind:{text:'resultText'}}),label('Best','',[0,-8,580,40],{fontSize:22,color:'#8fe0b0',bind:{text:'bestText'}}),
    button('Retry','다시 하기',[0,68,280,64],'Retry'),button('Quit','끝내기',[0,144,280,56],'Quit',{fontSize:22,background:'#39435c'})]}],

  ['blueprint_write',{path:bp('BP_Game'),create:true,
    variables:[{name:'shards',type:'int',value:0},{name:'hearts',type:'int',value:3},{name:'timeLeft',type:'float',value:90},{name:'over',type:'bool',value:false},
      {name:'shardText',type:'string',value:'빛 조각 0/3'},{name:'heartText',type:'string',value:'♥♥♥'},{name:'timeText',type:'string',value:''},{name:'hint',type:'string',value:'파란 발판을 타고 건너가세요'},
      {name:'hints',type:'string',array:true,value:['파란 발판을 타고 건너가세요','낮은 통로는 C로 웅크려 지나가세요','파란 발판을 타고 옆 섬으로 가세요','모두 모았어요! 빛나는 장치에서 E를 누르세요']},
      {name:'bestText',type:'string',value:''},{name:'resultTitle',type:'string',value:''},{name:'resultText',type:'string',value:''}],
    functions:[
      {name:'ShowBest',nodes:[
    {id:'best',key:'statGet',inputs:{name:'SkyLighthouseBest'}},{id:'has',key:'greater'},{id:'if',key:'branch'},{id:'whole',key:'ceil'},{id:'text',key:'formatText',inputs:{format:'최고 기록 {0}초 남기고 성공'}},{id:'set',key:'setVariable',inputs:{variable:'bestText'}}],
    connections:['entry -> if','best.return -> has.a','has.return -> if.condition','if.true -> set.exec','best.return -> whole.value','whole.return -> text.arg0','text.return -> set.value']},
      {name:'Hint',inputs:['text:string'],nodes:[{id:'set',key:'setVariable',inputs:{variable:'hint'}}],connections:['entry -> set','entry.text -> set.value']},
      {name:'AddShard',nodes:[
    {id:'n',key:'getVariable',inputs:{variable:'shards'}},{id:'plus',key:'intAdd',inputs:{b:1}},{id:'set',key:'setVariable',inputs:{variable:'shards'}},{id:'now',key:'getVariable',inputs:{variable:'shards'}},
    {id:'text',key:'formatText',inputs:{format:'빛 조각 {0}/3'}},{id:'show',key:'setVariable',inputs:{variable:'shardText'}},{id:'ding',key:'audioPlay',inputs:{asset:audio('Pickup')}},
    {id:'all',key:'intEqual',inputs:{b:3}},{id:'if',key:'branch'},{id:'glow',key:'setOutline',inputs:{target:'Switch',visible:true,color:[1,.85,.2,1],thickness:4}},{id:'hints',key:'getVariable',inputs:{variable:'hints'}},{id:'pick',key:'arrayGet',inputs:{valueType:'string'}},{id:'tell',key:'callFunction',inputs:{function:'Hint'}}],
    connections:['entry -> set -> show -> ding -> tell -> if','hints.value -> pick.array','now.value -> pick.index','pick.return -> tell.text','n.value -> plus.a','plus.return -> set.value','now.value -> text.arg0','text.return -> show.value','now.value -> all.a','all.return -> if.condition','if.true -> glow.exec']},
      {name:'LoseHeart',nodes:[
    {id:'n',key:'getVariable',inputs:{variable:'hearts'}},{id:'minus',key:'intSubtract',inputs:{b:1}},{id:'set',key:'setVariable',inputs:{variable:'hearts'}},{id:'now',key:'getVariable',inputs:{variable:'hearts'}},
    {id:'text',key:'leftString',inputs:{value:'♥♥♥'}},{id:'show',key:'setVariable',inputs:{variable:'heartText'}},{id:'fall',key:'audioPlay',inputs:{asset:audio('Fall')}},
    {id:'none',key:'intEqual',inputs:{b:0}},{id:'if',key:'branch'},{id:'lose',key:'callFunction',inputs:{function:'Finish',won:false,title:'다시 도전해요',text:'하늘 아래로 세 번 떨어졌어요'}}],
    connections:['entry -> set -> show -> fall -> if','n.value -> minus.a','minus.return -> set.value','now.value -> text.count','text.return -> show.value','now.value -> none.a','none.return -> if.condition','if.true -> lose.exec']},
      {name:'Switch',nodes:[
    {id:'n',key:'getVariable',inputs:{variable:'shards'}},{id:'all',key:'intEqual',inputs:{b:3}},{id:'if',key:'branch'},{id:'need',key:'callFunction',inputs:{function:'Hint',text:'빛 조각 3개가 있어야 켤 수 있어요'}},
    {id:'on',key:'lightIntensity',inputs:{target:'Tower_Light',value:400}},{id:'beam',key:'particlePlay',inputs:{target:'Tower_Spark'}},{id:'time',key:'getVariable',inputs:{variable:'timeLeft'}},
    {id:'old',key:'statGet',inputs:{name:'SkyLighthouseBest'}},{id:'better',key:'max'},{id:'save',key:'statSet',inputs:{name:'SkyLighthouseBest'}},{id:'whole',key:'ceil'},{id:'text',key:'formatText',inputs:{format:'{0}초를 남기고 불을 밝혔어요'}},
    {id:'win',key:'callFunction',inputs:{function:'Finish',won:true,title:'등대가 켜졌어요!'}}],
    connections:['entry -> if','n.value -> all.a','all.return -> if.condition','if.false -> need.exec','if.true -> on.exec','on -> beam -> save -> win','time.value -> better.a','old.return -> better.b','better.return -> save.value','time.value -> whole.value','whole.return -> text.arg0','text.return -> win.text']},
      {name:'Finish',inputs:['won:bool','title:string','text:string'],nodes:[
    {id:'over',key:'getVariable',inputs:{variable:'over'}},{id:'already',key:'branch'},{id:'done',key:'setVariable',inputs:{variable:'over',value:true}},{id:'title',key:'setVariable',inputs:{variable:'resultTitle'}},{id:'text',key:'setVariable',inputs:{variable:'resultText'}},{id:'best',key:'callFunction',inputs:{function:'ShowBest'}},
    {id:'quiet',key:'audioStopMusic',inputs:{fadeSeconds:.5}},{id:'if',key:'branch'},{id:'win',key:'audioPlay',inputs:{asset:audio('Win')}},{id:'lose',key:'audioPlay',inputs:{asset:audio('Lose')}},{id:'later',key:'timer',inputs:{duration:1,loop:false,event:'ShowResult'}},
    {id:'legs',key:'getComponent',inputs:{target:'Player',class:'CharacterMovement'}},{id:'stop',key:'componentEnabled',inputs:{enabled:false}},{id:'still',key:'setVelocity',inputs:{target:'Player',velocity:[0,0,0]}}],
    connections:['entry -> already','over.value -> already.condition','already.false -> done.exec','done -> title -> text -> best -> quiet -> stop -> still -> later -> if','legs.return -> stop.target','entry.title -> title.value','entry.text -> text.value','entry.won -> if.condition','if.true -> win.exec','if.false -> lose.exec']}],
    nodes:[
    // Start screen; "다시 하기" writes a note into the game state so the next round starts at once.
    {id:'music',key:'audioMusic',inputs:{asset:audio('SkyMusic'),fadeSeconds:1}},{id:'best',key:'callFunction',inputs:{function:'ShowBest'}},{id:'state',key:'gameStateRead'},{id:'again',key:'contains',inputs:{search:'retry'}},{id:'skip',key:'branch'},
    {id:'show',key:'uiShow',inputs:{target:'self',asset:ui('W_SkyStart'),instance:'Start'}},{id:'menu',key:'uiOpenMenu',inputs:{target:'self',instance:'Start',element:'Start'}},{id:'hold',key:'gamePaused',inputs:{paused:true}},{id:'clear',key:'gameStateWrite',inputs:{json:'{}'}},
    {id:'StartGame',key:'customEvent',inputs:{eventName:'StartGame'}},{id:'hide',key:'uiRemove',inputs:{target:'self',instance:'Start'}},{id:'go',key:'gamePaused',inputs:{paused:false}},
    // Clock
    {id:'over',key:'getVariable',inputs:{variable:'over'}},{id:'running',key:'branch'},{id:'left',key:'getVariable',inputs:{variable:'timeLeft'}},{id:'minus',key:'subtract'},{id:'floor',key:'max',inputs:{b:0}},{id:'setTime',key:'setVariable',inputs:{variable:'timeLeft'}},
    {id:'now',key:'getVariable',inputs:{variable:'timeLeft'}},{id:'whole',key:'ceil'},{id:'text',key:'formatText',inputs:{format:'{0}초 남음'}},{id:'showTime',key:'setVariable',inputs:{variable:'timeText'}},{id:'zero',key:'lessEqual',inputs:{b:0}},{id:'late',key:'branch'},
    {id:'lose',key:'callFunction',inputs:{function:'Finish',won:false,title:'해가 져 버렸어요',text:'시간 안에 등대를 켜지 못했어요'}},
    // Result screen
    {id:'ShowResult',key:'customEvent',inputs:{eventName:'ShowResult'}},{id:'result',key:'uiShow',inputs:{target:'self',asset:ui('W_SkyResult'),instance:'Result'}},{id:'resultMenu',key:'uiOpenMenu',inputs:{target:'self',instance:'Result',element:'Retry'}},{id:'freeze',key:'gamePaused',inputs:{paused:true}},
    {id:'Retry',key:'customEvent',inputs:{eventName:'Retry'}},{id:'note',key:'gameStateWrite',inputs:{json:'{"retry":true}'}},{id:'unfreeze',key:'gamePaused',inputs:{paused:false}},{id:'reload',key:'reloadScene'},
    {id:'Quit',key:'customEvent',inputs:{eventName:'Quit'}},{id:'leave',key:'quitGame'}],
    connections:['beginPlay -> music -> best -> skip','state.return -> again.value','again.return -> skip.condition','skip.true -> clear.exec','skip.false -> show.exec','show -> menu -> hold','StartGame -> hide -> go',
      'tick -> running','over.value -> running.condition','running.false -> setTime.exec','left.value -> minus.a','tick.delta -> minus.b','minus.return -> floor.a','floor.return -> setTime.value','setTime -> showTime -> late','now.value -> whole.value','whole.return -> text.arg0','text.return -> showTime.value','now.value -> zero.a','zero.return -> late.condition','late.true -> lose.exec',
      'ShowResult -> result -> resultMenu -> freeze','Retry -> note -> unfreeze -> reload','Quit -> leave']}],

  ['blueprint_write',{path:bp('BP_Shard'),create:true,interfaces:[{name:'AddShard'}],nodes:[
    {id:'spin',key:'rotate',inputs:{target:'self'}},{id:'angle',key:'multiply',inputs:{b:120}},{id:'turn',key:'vec3'},{id:'player',key:'tagHas',inputs:{tag:'Player'}},{id:'if',key:'branch'},{id:'add',key:'interfaceCall',inputs:{function:'AddShard',target:'Game'}},{id:'gone',key:'destroy',inputs:{target:'self'}}],
    connections:['tick -> spin','tick.delta -> angle.a','angle.return -> turn.y','turn.return -> spin.value','beginOverlap -> if','beginOverlap.other -> player.target','player.return -> if.condition','if.true -> add.exec','add -> gone']}],
  ['blueprint_write',{path:bp('BP_Checkpoint'),create:true,nodes:[
    {id:'player',key:'tagHas',inputs:{tag:'Player'}},{id:'if',key:'branch'},{id:'here',key:'location',inputs:{target:'self'}},{id:'up',key:'vectorAdd',inputs:{b:[0,-1.3,0]}},{id:'set',key:'setCheckpoint'}],
    connections:['beginOverlap -> if','beginOverlap.other -> player.target','player.return -> if.condition','if.true -> set.exec','here.return -> up.a','up.return -> set.location']}],
  ['blueprint_write',{path:bp('BP_LaunchPad'),create:true,variables:[{name:'launch',type:'vec3',value:[0,15,-6]}],nodes:[
    {id:'player',key:'tagHas',inputs:{tag:'Player'}},{id:'if',key:'branch'},{id:'power',key:'getVariable',inputs:{variable:'launch'}},{id:'go',key:'launchCharacter',inputs:{overrideHorizontal:true,overrideVertical:true}},{id:'whoosh',key:'audioPlay',inputs:{asset:audio('Launch')}}],
    connections:['beginOverlap -> if','beginOverlap.other -> player.target','player.return -> if.condition','if.true -> go.exec','beginOverlap.other -> go.target','power.value -> go.velocity','go -> whoosh']}],
  ['blueprint_write',{path:bp('BP_Player'),create:true,interfaces:[{name:'LoseHeart'},{name:'Switch'}],nodes:[
    {id:'each',key:'sequence',inputs:{outputs:3}},
    // Face the way it walks
    {id:'v',key:'getVelocity',inputs:{target:'self'}},{id:'flat',key:'vec3'},{id:'fast',key:'vectorLength'},{id:'moving',key:'greater',inputs:{b:.6}},{id:'ifMoving',key:'branch'},{id:'yaw',key:'atan2'},{id:'deg',key:'radiansToDegrees'},{id:'rot',key:'vec3'},{id:'face',key:'setRotation',inputs:{target:'PlayerLook'}},
    // Squash while crouched
    {id:'low',key:'isCrouched',inputs:{target:'self'}},{id:'tall',key:'selectValue',inputs:{a:.55,b:1}},{id:'size',key:'vec3',inputs:{x:1,z:1}},{id:'squash',key:'setScale',inputs:{target:'PlayerLook'}},
    // Fell off
    {id:'here',key:'location',inputs:{target:'self'}},{id:'below',key:'less',inputs:{b:-9}},{id:'fell',key:'branch'},{id:'back',key:'respawnActor',inputs:{target:'self'}},{id:'hurt',key:'interfaceCall',inputs:{function:'LoseHeart',target:'Game'}},
    // Keys
    {id:'keyC',key:'input',inputs:{key:'C'}},{id:'padB',key:'input',inputs:{key:'gamepad_facebutton_right'}},{id:'duck',key:'crouch',inputs:{target:'self'}},{id:'stand',key:'unCrouch',inputs:{target:'self'}},
    {id:'keyE',key:'input',inputs:{key:'E'}},{id:'padX',key:'input',inputs:{key:'gamepad_facebutton_left'}},{id:'gap',key:'getDistanceTo',inputs:{target:'self',other:'Switch'}},{id:'near',key:'less',inputs:{b:2.6}},{id:'ifNear',key:'branch'},{id:'use',key:'interfaceCall',inputs:{function:'Switch',target:'Game'}},
    {id:'space',key:'input',inputs:{key:'Space'}},{id:'padA',key:'input',inputs:{key:'gamepad_facebutton_bottom'}},{id:'ground',key:'isGrounded',inputs:{target:'self'}},{id:'ifGround',key:'branch'},{id:'hop',key:'audioPlay',inputs:{asset:audio('Jump')}}],
    connections:['tick -> each','each.first -> ifMoving','each.second -> squash','each.then2 -> fell','v.return.x -> flat.x','v.return.z -> flat.z','flat.return -> fast.value','fast.return -> moving.a','moving.return -> ifMoving.condition','ifMoving.true -> face.exec','v.return.x -> yaw.y','v.return.z -> yaw.x','yaw.return -> deg.value','deg.return -> rot.y','rot.return -> face.value',
      'low.return -> tall.condition','tall.return -> size.y','size.return -> squash.value','here.return.y -> below.a','below.return -> fell.condition','fell.true -> back.exec','back -> hurt',
      'keyC -> duck','padB -> duck','keyC.released -> stand.exec','padB.released -> stand.exec','keyE -> ifNear','padX -> ifNear','gap.return -> near.a','near.return -> ifNear.condition','ifNear.true -> use.exec','space -> ifGround','padA -> ifGround','ground.return -> ifGround.condition','ifGround.true -> hop.exec']}],

  ['scene_write',{path:scene,remove:['Ground','Player','Camera','Sun'],add:[...objects,
    {id:'Sun',kind:'directionalLight',position:[12,22,14],rotation:[-52,38,0],components:{DirectionalLight:{color:[1,.93,.8,1],intensity:2.6,castShadow:true,shadowBias:-.0006,shadowNormalBias:.05,shadowExtent:26,shadowMapWidth:2048,shadowMapHeight:2048,atmosphereSunLight:true}}},
    {id:'Sky',kind:'skyAtmosphere',position:[0,0,0],components:{SkyAtmosphere:{topColor:[.07,.3,.75,1],horizonColor:[.55,.8,.95,1],groundColor:[.45,.7,.9,1],exposure:1}}},
    {id:'Sky_Fill',kind:'skyLight',position:[0,0,0],components:{SkyLight:{color:[.75,.88,1,1],groundColor:[.55,.5,.42,1],intensity:.9}}},
    {id:'Clouds',kind:'volumetricCloud',position:[0,0,0],components:{VolumetricCloud:{color:[1,1,1,1],coverage:.45,opacity:.8,layerBottomHeight:28,layerHeight:5}}},
    {id:'Tower_Spark',kind:'particles',position:[0,13,-38],components:{ParticleSystem:{playOnStart:false,shape:'sphere',radius:1.2,speed:3,lifetime:1.5,lifetimeMax:2.5,size:.25,rate:60,color:[1,.85,.4,1],endColor:[1,.5,.1,0]}}}]}],
  ...winTest('SkyLighthouseBest',10,skyWin),
];
