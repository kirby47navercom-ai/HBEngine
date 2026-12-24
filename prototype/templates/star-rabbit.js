// 2D sample "별 토끼": a side-scrolling platformer. Collect stars, jump on slimes, reach the flag, beat the best score.
// Like sky-lighthouse.js this is the list of MCP tool calls (hbengine_<name>) that builds the game from the empty 2D project.
import {audio,bp,button,label,panel,ui,A,near,wait,walk,winTest} from './shared.js';
const scene='Assets/Scenes/Garden.hbscene.json',art=name=>'Assets/Textures/'+name+'.svg';

// ---- drawings (original, tiles are 128 units = 1 metre, stored at twice that) ----
const svg=(w,h,body)=>`<svg xmlns="http://www.w3.org/2000/svg" width="${w*2}" height="${h*2}" viewBox="0 0 ${w} ${h}">${body}</svg>\n`;
const pictures={
  Rabbit:svg(128,160,'<path d="M42 62C26 36 26 8 38 6s20 26 20 50zM72 56C72 32 80 6 92 8s10 32-6 54z" fill="#fff6ec" stroke="#5a4a63" stroke-width="5"/><path d="M42 50c-7-14-7-28-3-32 5 3 9 18 10 32zM79 50c2-14 7-28 11-30 3 6 1 20-5 31z" fill="#ffb9c4"/><rect x="24" y="50" width="80" height="100" rx="38" fill="#fff6ec" stroke="#5a4a63" stroke-width="5"/><path d="M27 106h74v8c0 24-14 34-37 34s-37-10-37-34z" fill="#ff8a65"/><path d="M27 106h74" stroke="#5a4a63" stroke-width="5"/><circle cx="60" cy="82" r="6.5" fill="#3b3048"/><circle cx="88" cy="82" r="6.5" fill="#3b3048"/><circle cx="62" cy="80" r="2" fill="#fff"/><circle cx="90" cy="80" r="2" fill="#fff"/><path d="M70 92q5 6 10 0" fill="none" stroke="#5a4a63" stroke-width="4" stroke-linecap="round"/><circle cx="49" cy="93" r="6" fill="#ffb9c4"/><circle cx="96" cy="93" r="5" fill="#ffb9c4"/><circle cx="24" cy="126" r="11" fill="#fff" stroke="#5a4a63" stroke-width="4"/>'),
  Slime:svg(128,104,'<path d="M8 92C4 40 34 10 64 10s60 30 56 82c-1 8-9 8-16 6-9-3-14 2-22 2s-12-4-18-4-10 4-18 4-13-5-22-2c-7 2-15 2-16-6z" fill="#8d7be0" stroke="#4a3f7a" stroke-width="5"/><path d="M28 48c4-14 14-22 24-24" fill="none" stroke="#c9bffa" stroke-width="8" stroke-linecap="round"/><ellipse cx="48" cy="60" rx="8" ry="10" fill="#fff"/><ellipse cx="82" cy="60" rx="8" ry="10" fill="#fff"/><circle cx="50" cy="62" r="4.5" fill="#2d2550"/><circle cx="80" cy="62" r="4.5" fill="#2d2550"/><path d="M36 46l18 7M94 46l-18 7" stroke="#4a3f7a" stroke-width="5" stroke-linecap="round"/><path d="M54 82q11-9 22 0" fill="none" stroke="#4a3f7a" stroke-width="5" stroke-linecap="round"/>'),
  Star:svg(96,96,'<path d="M48 6l12.5 26.5 29 3.800-21.3 20.2 5.4 28.700L48 71.2 22.4 85.200l5.400-28.700L6.5 36.300l29-3.800z" fill="#ffd64f" stroke="#c98a1c" stroke-width="5" stroke-linejoin="round"/><path d="M40 32l8-15 6 13" fill="none" stroke="#fff3b8" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>'),
  Ground:svg(128,128,'<rect width="128" height="128" fill="#b98560"/><path d="M0 34h128v8q-8 12-16 0-8 14-16 0-8 10-16 0-8 16-16 0-8 10-16 0-8 14-16 0-8 12-16 0-8 14-16 0z" fill="#9a6b4a" transform="translate(0 7)"/><ellipse cx="30" cy="86" rx="13" ry="9" fill="#a87650"/><ellipse cx="88" cy="106" rx="17" ry="10" fill="#c7966f"/><rect width="128" height="38" fill="#7cc873"/><path d="M0 34h128v8q-8 12-16 0-8 14-16 0-8 10-16 0-8 16-16 0-8 10-16 0-8 14-16 0-8 12-16 0-8 14-16 0z" fill="#7cc873"/><rect width="128" height="12" fill="#a4e08f"/>'),
  Soil:svg(256,256,'<rect width="256" height="256" fill="#b98560"/><g fill="#a87650"><ellipse cx="50" cy="42" rx="20" ry="12"/><ellipse cx="180" cy="92" rx="26" ry="15"/><ellipse cx="92" cy="168" rx="24" ry="14"/><ellipse cx="214" cy="212" rx="17" ry="11"/></g><g fill="#c7966f"><ellipse cx="124" cy="72" rx="12" ry="8"/><ellipse cx="28" cy="126" rx="15" ry="9"/><ellipse cx="164" cy="152" rx="11" ry="7"/><ellipse cx="60" cy="226" rx="16" ry="9"/><ellipse cx="226" cy="26" rx="14" ry="8"/></g>'),
  Platform:svg(320,72,'<rect x="3" y="14" width="314" height="54" rx="22" fill="#c98f5e" stroke="#7a5238" stroke-width="5"/><path d="M4 32c0-20 10-28 28-28h256c18 0 28 8 28 28-10 12-20 2-32 0-14 14-26 0-38 0-12 12-26 2-38 0-14 14-26 0-38 0-12 12-26 2-38 0-14 14-26 0-38 0-12 12-26 2-38 0-14 12-26 12-34 0z" fill="#8bd47c" stroke="#4c8f56" stroke-width="5"/>'),
  Lift:svg(320,64,'<rect x="3" y="3" width="314" height="58" rx="18" fill="#6fb7e8" stroke="#2f6596" stroke-width="5"/><rect x="16" y="12" width="288" height="12" rx="6" fill="#bfe6ff"/><path d="M130 44l-16-9v18zM190 44l16-9v18z" fill="#fff"/>'),
  Flag:svg(160,384,'<rect x="30" y="16" width="12" height="360" rx="6" fill="#fff6ec" stroke="#5a4a63" stroke-width="5"/><circle cx="36" cy="16" r="12" fill="#ffd64f" stroke="#c98a1c" stroke-width="5"/><path d="M44 36c30-12 50 16 104 0v84c-54 16-74-12-104 0z" fill="#ff7a66" stroke="#a8433a" stroke-width="5"/><path d="M96 56l6 13 14 2-10 10 2 14-12-7-12 7 2-14-10-10 14-2z" fill="#fff3b8"/>'),
  Lantern:svg(96,224,'<path d="M48 220V60" stroke="#7a5238" stroke-width="12" stroke-linecap="round"/><rect x="18" y="14" width="60" height="70" rx="14" fill="#ffe9a8" stroke="#7a5238" stroke-width="6"/><path d="M48 30c12 14 14 20 14 28a14 14 0 0 1-28 0c0-8 6-14 14-28z" fill="#ff9d4d"/><path d="M14 16h68" stroke="#7a5238" stroke-width="9" stroke-linecap="round"/>'),
  Cloud:svg(320,140,'<path d="M60 128a44 44 0 0 1 4-88 62 62 0 0 1 112-14 50 50 0 0 1 72 28 38 38 0 0 1 8 74z" fill="#ffffff"/>'),
  Hill:svg(640,320,'<path d="M0 320C70 120 170 20 300 20s230 110 340 300z" fill="#a9dcb4"/><path d="M300 20c60 20 90 160 60 300h280C530 130 430 20 300 20z" fill="#97d0a6"/>'),
  Bush:svg(200,96,'<path d="M10 92a34 34 0 0 1 28-52 44 44 0 0 1 78-14 36 36 0 0 1 58 26 26 26 0 0 1 14 40z" fill="#5fb56b" stroke="#3f8650" stroke-width="5"/>'),
  Sky:svg(64,512,'<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7fc8f8"/><stop offset=".62" stop-color="#d5f0fb"/><stop offset="1" stop-color="#fff1d8"/></linearGradient></defs><rect width="64" height="512" fill="url(#g)"/>')};

// ---- the level: x runs to the right, the grass top is y = 0 ----
const sprite=(texture,width,height,order=0,more={})=>({SpriteRenderer:{texture:art(texture),width,height,sortingOrder:order,toneMapping:'display',...more}});
const ground=(id,from,to)=>[
  {id,kind:'sprite',position:[(from+to)/2,-.5,0],components:{...sprite('Ground',to-from,1,0,{drawMode:'tiled',useCustomSize:true,pixelsPerUnit:256}),BoxCollider2D:{extent:[(to-from)/2,.5,.5],friction:0}}},
  {id:id+'_Soil',kind:'sprite',position:[(from+to)/2,-3.5,0],solid:false,components:sprite('Soil',to-from,5,0,{drawMode:'tiled',useCustomSize:true,pixelsPerUnit:256})}];
const platform=(id,x,y)=>({id,kind:'sprite',position:[x,y-.28,0],components:{...sprite('Platform',2.5,.56,1),BoxCollider2D:{extent:[1.22,.24,.5],friction:0}}});
const star=(id,x,y)=>({id,kind:'sprite',position:[x,y,0],blueprint:bp('BP_Star'),components:{...sprite('Star',.62,.62,3),BoxCollider2D:{trigger:true,extent:[.45,.45,.5]}}});
const slime=(id,x)=>({id,kind:'sprite',position:[x,.4,0],blueprint:bp('BP_Slime'),components:{...sprite('Slime',1,.81,4),BoxCollider2D:{trigger:true,extent:[.4,.36,.5]},Rigidbody2D:{bodyType:'kinematic',useGravity:false}}});
const scenery=(id,texture,x,y,z,width,height,order)=>({id,kind:'sprite',position:[x,y,z],solid:false,components:sprite(texture,width,height,order)});
const stars=[[-1,.8],[.8,.8],[3,2.9],[11.5,2.3],[13.8,.8],[16,2.9],[19.5,5],[26.7,2.3],[31.8,.8],[31.8,2.9],[41.5,1.4],[46,.8],[51.5,2.9],[53,2.9],[58,.8]];

const objects=[
  {id:'Player',kind:'empty',position:[-4,.65,0],tags:['Player'],blueprint:bp('BP_Player'),components:{CapsuleCollider2D:{radius:.36,height:1.24,friction:0,frictionCombine:'min'},Rigidbody2D:{freezeRotation:[1,1,1],collisionDetection:'continuous'},CharacterMovement2D:{autoPossess:true,speed:5.5,acceleration:12,jumpSpeed:10.5,gravity:23}}},
  {id:'PlayerLook',kind:'sprite',parent:'Player',position:[0,.1,0],solid:false,components:sprite('Rabbit',1.12,1.4,5)},
  {id:'Game',kind:'empty',blueprint:bp('BP_Game'),components:{UIWidget:{asset:ui('W_RabbitHud'),instance:'HUD'}}},

  ...ground('Ground_A',-12,10),...ground('Ground_B',13,25),...ground('Ground_C',28.5,38),...ground('Ground_D',45,72),
  platform('Platform_A',3,2.1),platform('Platform_B',16,2.1),platform('Platform_C',19.5,4.2),platform('Platform_D',31.8,2.1),platform('Platform_E',52.2,2.1),
  {id:'Lift_Path',kind:'empty',components:{Spline:{points:[[39.6,-.25,0],[43.4,-.25,0]],mode:'linear'}}},
  {id:'Lift',kind:'sprite',position:[39.6,-.25,0],components:{...sprite('Lift',2.5,.5,1),BoxCollider2D:{extent:[1.25,.25,.5],friction:0},Rigidbody2D:{bodyType:'kinematic',useGravity:false},SplineMovement:{spline:'Lift_Path',speed:1.8,mode:'pingpong'}}},
  ...stars.map(([x,y],i)=>star('Star_'+(i+1),x,y)),
  slime('Slime_A',7.3),slime('Slime_B',22.2),slime('Slime_C',35.2),slime('Slime_D',48.2),slime('Slime_E',56),
  {id:'Lantern',kind:'sprite',position:[29.6,.875,0],blueprint:bp('BP_Checkpoint'),components:{...sprite('Lantern',.75,1.75,1),BoxCollider2D:{trigger:true,extent:[.5,2,.5]}}},
  {id:'Goal',kind:'sprite',position:[60,1.5,0],blueprint:bp('BP_Goal'),components:{...sprite('Flag',1.25,3,1),BoxCollider2D:{trigger:true,extent:[.5,3,.5]}}},

  ...[[-6,1.1],[2.8,.8],[9,1],[15.2,.9],[24,1.1],[36.5,1],[46,.9],[57.5,1.2]].map(([x,s],i)=>scenery('Bush_'+(i+1),'Bush',x,.36*s,-.5,1.5*s,.72*s,-1)),
  ...[[-6,0],[4,-.6],[15,-.2],[26,-.7],[37,-.1],[48,-.5],[58,0]].map(([x,y],i)=>scenery('Hill_'+(i+1),'Hill',x,y,-3,13,6.5,-20)),
  ...[[-7,6.4,1],[1,7.4,.7],[9,6,1.1],[19,7.2,.8],[28,6.3,1],[38,7.3,.8],[47,6.2,1.1],[57,7.1,.8]].map(([x,y,s],i)=>scenery('Cloud_'+(i+1),'Cloud',x,y,-4,3.2*s,1.4*s,-30)),
  {id:'Camera',kind:'camera',position:[0,3,12],components:{Camera:{main:true,projection:'orthographic',orthographicSize:5,followTarget:'Player',followOffset:[1.5,2,12]}}},
  // The backdrop hangs on the player, whom the camera follows.
  {id:'Sky',kind:'sprite',parent:'Player',position:[1.5,2,-40],solid:false,components:sprite('Sky',26,20,-100)}];

const run=x=>walk([x,0,0]),hop=x=>walk([x,0,0],{keys:['Space']}),stomp=id=>[wait(.9),near(id,'Player',2.9),walk(id,{keys:['Space'],gone:true,timeout:4}),wait(.7)];
export const rabbitWin=[{press:A},run(1),hop(3),run(4.4),...stomp('Slime_A'),run(9.5),hop(13.8),hop(16),wait(.8),hop(19.5),...stomp('Slime_B'),run(24.6),hop(29),wait(.3),hop(31.8),wait(.8),run(30),...stomp('Slime_C'),run(37.6),near('Lift',[39.6,-.25,0],.4),walk('Lift'),near('Lift',[43.4,-.25,0],.3),run(45.4),...stomp('Slime_D'),wait(.4),run(49.8),hop(52.2),...stomp('Slime_E'),run(59.4),wait(1.5)];
export const starRabbit=[
  ...Object.entries(pictures).map(([name,text])=>['patch',{path:art(name),create:true,text}]),
  ['sound_write',{path:audio('Star'),sound:{notes:'B5 E6:2',beat:.07,volume:.35,wave:'square'}}],
  ['sound_write',{path:audio('Jump'),sound:{notes:'A4',beat:.15,slide:10,volume:.3,wave:'triangle'}}],
  ['sound_write',{path:audio('Stomp'),sound:{layers:[{wave:'square',notes:'E4',beat:.14,slide:-12,volume:.25},{wave:'noise',notes:'C5',beat:.1,volume:.2}]}}],
  ['sound_write',{path:audio('Hurt'),sound:{notes:'D4 A#3:2',beat:.11,slide:-2,volume:.35,wave:'saw'}}],
  ['sound_write',{path:audio('Checkpoint'),sound:{notes:'G5 C6 E6:2',beat:.09,volume:.4,wave:'triangle'}}],
  ['sound_write',{path:audio('Win'),sound:{layers:[{wave:'square',notes:'G4 C5 E5 G5:2 E5 G5:5',beat:.13,volume:.25},{wave:'triangle',notes:'C3:3 G3:3 C4:5',beat:.13,volume:.5}]}}],
  ['sound_write',{path:audio('Lose'),sound:{notes:'E4 D#4 D4 C#4:4',beat:.2,volume:.4,wave:'triangle'}}],
  ['sound_write',{path:audio('RabbitMusic'),sound:{layers:[{wave:'square',notes:'C5 - E5 G5 A5 G5 E5 - F5 - A5 C6 B5 G5 D5 - C5 - E5 G5 A5 C6 A5 - G5 F5 E5 D5 C5:4',beat:.19,volume:.09,decay:.3},{wave:'triangle',notes:'C3:2 G3:2 C3:2 G3:2 F3:2 C4:2 G3:2 D4:2 C3:2 G3:2 A3:2 E3:2 G3:2 G3:2 C3:4',beat:.19,volume:.3,decay:.4}]}}],

  ['widget_write',{path:ui('W_RabbitHud'),create:true,elements:[
    {name:'Bar',type:'Panel',anchor:'topLeft',offset:[24,20,470,60],background:'#3b3048c8',radius:18},
    {name:'Hearts',type:'Text',anchor:'topLeft',offset:[44,28,110,44],fontSize:24,color:'#ff8d9b',bind:{text:'heartText'}},
    {name:'Stars',type:'Text',anchor:'topLeft',offset:[164,28,130,44],fontSize:24,color:'#ffd64f',bind:{text:'starText'}},
    {name:'Score',type:'Text',anchor:'topLeft',offset:[314,28,170,44],fontSize:24,color:'#ffffff',bind:{text:'scoreText'}}]}],
  ['widget_write',{path:ui('W_RabbitStart'),create:true,elements:[
    panel('Box',[0,0,720,480],'#3b3048e6'),label('Title','별 토끼',[0,-165,640,84],{fontSize:62,color:'#ffd64f'}),
    label('Goal','별을 모으며 깃발까지 달려가세요',[0,-95,640,44],{fontSize:26}),
    label('Keys','이동 A D · 점프 Space · 슬라임은 위에서 밟기',[0,-35,660,40],{fontSize:22,color:'#d9cff0'}),
    label('Pad','게임패드  왼쪽 스틱 · A 점프',[0,5,660,40],{fontSize:22,color:'#d9cff0'}),
    label('Best','',[0,52,640,40],{fontSize:24,color:'#8fe0b0',bind:{text:'bestText'}}),
    button('Start','시작하기',[0,120,280,64],'StartGame'),button('Quit','끝내기',[0,190,280,52],'Quit',{fontSize:22,background:'#5a4a63'})]}],
  ['widget_write',{path:ui('W_RabbitResult'),create:true,elements:[
    panel('Box',[0,0,640,430],'#3b3048e6'),label('Title','',[0,-140,580,76],{fontSize:50,color:'#ffd64f',bind:{text:'resultTitle'}}),
    label('Score','',[0,-66,580,48],{fontSize:32,bind:{text:'scoreText'}}),label('Best','',[0,-14,580,40],{fontSize:22,color:'#8fe0b0',bind:{text:'bestText'}}),
    button('Retry','다시 하기',[0,66,280,64],'Retry'),button('Quit','끝내기',[0,144,280,56],'Quit',{fontSize:22,background:'#5a4a63'})]}],

  ['blueprint_write',{path:bp('BP_Game'),create:true,
    variables:[{name:'score',type:'int',value:0},{name:'stars',type:'int',value:0},{name:'hearts',type:'int',value:3},{name:'over',type:'bool',value:false},
      {name:'scoreText',type:'string',value:'점수 0'},{name:'starText',type:'string',value:'★ 0/'+stars.length},{name:'heartText',type:'string',value:'♥♥♥'},{name:'bestText',type:'string',value:''},{name:'resultTitle',type:'string',value:''}],
    functions:[
      {name:'ShowBest',nodes:[
        {id:'best',key:'statGet',inputs:{name:'StarRabbitBest'}},{id:'has',key:'greater'},{id:'if',key:'branch'},{id:'text',key:'formatText',inputs:{format:'최고 점수 {0}'}},{id:'set',key:'setVariable',inputs:{variable:'bestText'}}],
        connections:['entry -> if','best.return -> has.a','has.return -> if.condition','if.true -> set.exec','best.return -> text.arg0','text.return -> set.value']},
      {name:'AddScore',inputs:['points:int'],nodes:[
        {id:'n',key:'getVariable',inputs:{variable:'score'}},{id:'plus',key:'intAdd'},{id:'set',key:'setVariable',inputs:{variable:'score'}},{id:'now',key:'getVariable',inputs:{variable:'score'}},{id:'text',key:'formatText',inputs:{format:'점수 {0}'}},{id:'show',key:'setVariable',inputs:{variable:'scoreText'}}],
        connections:['entry -> set -> show','n.value -> plus.a','entry.points -> plus.b','plus.return -> set.value','now.value -> text.arg0','text.return -> show.value']},
      {name:'AddStar',nodes:[
        {id:'n',key:'getVariable',inputs:{variable:'stars'}},{id:'plus',key:'intAdd',inputs:{b:1}},{id:'set',key:'setVariable',inputs:{variable:'stars'}},{id:'now',key:'getVariable',inputs:{variable:'stars'}},{id:'text',key:'formatText',inputs:{format:'★ {0}/'+stars.length}},{id:'show',key:'setVariable',inputs:{variable:'starText'}},
        {id:'points',key:'callFunction',inputs:{function:'AddScore',points:10}},{id:'ding',key:'audioPlay',inputs:{asset:audio('Star')}}],
        connections:['entry -> set -> show -> points -> ding','n.value -> plus.a','plus.return -> set.value','now.value -> text.arg0','text.return -> show.value']},
      {name:'LoseHeart',nodes:[
        {id:'n',key:'getVariable',inputs:{variable:'hearts'}},{id:'minus',key:'intSubtract',inputs:{b:1}},{id:'set',key:'setVariable',inputs:{variable:'hearts'}},{id:'now',key:'getVariable',inputs:{variable:'hearts'}},{id:'text',key:'leftString',inputs:{value:'♥♥♥'}},{id:'show',key:'setVariable',inputs:{variable:'heartText'}},
        {id:'ouch',key:'audioPlay',inputs:{asset:audio('Hurt')}},{id:'none',key:'intEqual',inputs:{b:0}},{id:'if',key:'branch'},{id:'lose',key:'callFunction',inputs:{function:'Finish',won:false,title:'다시 도전해요'}}],
        connections:['entry -> set -> show -> ouch -> if','n.value -> minus.a','minus.return -> set.value','now.value -> text.count','text.return -> show.value','now.value -> none.a','none.return -> if.condition','if.true -> lose.exec']},
      {name:'Win',nodes:[
        {id:'over',key:'getVariable',inputs:{variable:'over'}},{id:'if',key:'branch'},{id:'hearts',key:'getVariable',inputs:{variable:'hearts'}},{id:'bonus',key:'intMultiply',inputs:{b:50}},{id:'add',key:'callFunction',inputs:{function:'AddScore'}},{id:'win',key:'callFunction',inputs:{function:'Finish',won:true,title:'도착했어요!'}}],
        connections:['entry -> if','over.value -> if.condition','if.false -> add.exec','hearts.value -> bonus.a','bonus.return -> add.points','add -> win']},
      {name:'Finish',inputs:['won:bool','title:string'],nodes:[
        {id:'over',key:'getVariable',inputs:{variable:'over'}},{id:'already',key:'branch'},{id:'done',key:'setVariable',inputs:{variable:'over',value:true}},{id:'title',key:'setVariable',inputs:{variable:'resultTitle'}},
        {id:'old',key:'statGet',inputs:{name:'StarRabbitBest'}},{id:'score',key:'getVariable',inputs:{variable:'score'}},{id:'better',key:'max'},{id:'save',key:'statSet',inputs:{name:'StarRabbitBest'}},{id:'best',key:'callFunction',inputs:{function:'ShowBest'}},
        {id:'quiet',key:'audioStopMusic',inputs:{fadeSeconds:.4}},{id:'legs',key:'getComponent',inputs:{target:'Player',class:'CharacterMovement2D'}},{id:'stop',key:'componentEnabled',inputs:{enabled:false}},{id:'still',key:'setVelocity',inputs:{target:'Player',velocity:[0,0,0]}},
        {id:'later',key:'timer',inputs:{duration:.8,loop:false,event:'ShowResult'}},{id:'if',key:'branch'},{id:'win',key:'audioPlay',inputs:{asset:audio('Win')}},{id:'lose',key:'audioPlay',inputs:{asset:audio('Lose')}}],
        connections:['entry -> already','over.value -> already.condition','already.false -> done.exec','done -> title -> save -> best -> quiet -> stop -> still -> later -> if','entry.title -> title.value','old.return -> better.a','score.value -> better.b','better.return -> save.value','legs.return -> stop.target','entry.won -> if.condition','if.true -> win.exec','if.false -> lose.exec']}],
    nodes:[
      // Start screen; "다시 하기" writes a note into the game state so the next round starts at once.
      {id:'music',key:'audioMusic',inputs:{asset:audio('RabbitMusic'),fadeSeconds:.5}},{id:'best',key:'callFunction',inputs:{function:'ShowBest'}},{id:'state',key:'gameStateRead'},{id:'again',key:'contains',inputs:{search:'retry'}},{id:'skip',key:'branch'},
      {id:'show',key:'uiShow',inputs:{target:'self',asset:ui('W_RabbitStart'),instance:'Start'}},{id:'menu',key:'uiOpenMenu',inputs:{target:'self',instance:'Start',element:'Start'}},{id:'hold',key:'gamePaused',inputs:{paused:true}},{id:'clear',key:'gameStateWrite',inputs:{json:'{}'}},
      {id:'StartGame',key:'customEvent',inputs:{eventName:'StartGame'}},{id:'hide',key:'uiRemove',inputs:{target:'self',instance:'Start'}},{id:'go',key:'gamePaused',inputs:{paused:false}},
      // Result screen
      {id:'ShowResult',key:'customEvent',inputs:{eventName:'ShowResult'}},{id:'result',key:'uiShow',inputs:{target:'self',asset:ui('W_RabbitResult'),instance:'Result'}},{id:'resultMenu',key:'uiOpenMenu',inputs:{target:'self',instance:'Result',element:'Retry'}},{id:'freeze',key:'gamePaused',inputs:{paused:true}},
      {id:'Retry',key:'customEvent',inputs:{eventName:'Retry'}},{id:'note',key:'gameStateWrite',inputs:{json:'{"retry":true}'}},{id:'unfreeze',key:'gamePaused',inputs:{paused:false}},{id:'reload',key:'reloadScene'},
      {id:'Quit',key:'customEvent',inputs:{eventName:'Quit'}},{id:'leave',key:'quitGame'}],
    connections:['beginPlay -> music -> best -> skip','state.return -> again.value','again.return -> skip.condition','skip.true -> clear.exec','skip.false -> show.exec','show -> menu -> hold','StartGame -> hide -> go',
      'ShowResult -> result -> resultMenu -> freeze','Retry -> note -> unfreeze -> reload','Quit -> leave']}],

  ['blueprint_write',{path:bp('BP_Star'),create:true,interfaces:[{name:'AddStar'}],nodes:[
    {id:'t',key:'time'},{id:'fast',key:'multiply',inputs:{b:4}},{id:'wave',key:'sin'},{id:'small',key:'multiply',inputs:{b:.08}},{id:'size',key:'add',inputs:{b:1}},{id:'v',key:'vec3',inputs:{z:1}},{id:'pulse',key:'setScale',inputs:{target:'self'}},
    {id:'player',key:'tagHas',inputs:{tag:'Player'}},{id:'if',key:'branch'},{id:'add',key:'interfaceCall',inputs:{function:'AddStar',target:'Game'}},{id:'gone',key:'destroy',inputs:{target:'self'}}],
    connections:['tick -> pulse','t.return -> fast.a','fast.return -> wave.value','wave.return -> small.a','small.return -> size.a','size.return -> v.x','size.return -> v.y','v.return -> pulse.value',
      'beginOverlap -> if','beginOverlap.other -> player.target','player.return -> if.condition','if.true -> add.exec','add -> gone']}],
  ['blueprint_write',{path:bp('BP_Checkpoint'),create:true,variables:[{name:'lit',type:'bool',value:false}],nodes:[
    {id:'player',key:'tagHas',inputs:{tag:'Player'}},{id:'if',key:'branch'},{id:'lit',key:'getVariable',inputs:{variable:'lit'}},{id:'first',key:'branch'},{id:'light',key:'setVariable',inputs:{variable:'lit',value:true}},{id:'here',key:'location',inputs:{target:'self'}},{id:'set',key:'setCheckpoint'},{id:'grow',key:'setScale',inputs:{target:'self',value:[1.15,1.15,1]}},{id:'ding',key:'audioPlay',inputs:{asset:audio('Checkpoint')}}],
    connections:['beginOverlap -> if','beginOverlap.other -> player.target','player.return -> if.condition','if.true -> first.exec','lit.value -> first.condition','first.false -> light.exec','light -> set -> grow -> ding','here.return -> set.location']}],
  ['blueprint_write',{path:bp('BP_Goal'),create:true,interfaces:[{name:'Win'}],nodes:[
    {id:'player',key:'tagHas',inputs:{tag:'Player'}},{id:'if',key:'branch'},{id:'win',key:'interfaceCall',inputs:{function:'Win',target:'Game'}}],
    connections:['beginOverlap -> if','beginOverlap.other -> player.target','player.return -> if.condition','if.true -> win.exec']}],
  // Walks to and fro, 2.5 m around its start (distance times speed passes 3.5); a player falling onto it squashes it, any other touch hurts the player.
  ['blueprint_write',{path:bp('BP_Slime'),create:true,interfaces:[{name:'AddScore',inputs:['points:int']},{name:'Hurt',inputs:['fromX:float']}],
    variables:[{name:'home',type:'float',value:0},{name:'speed',type:'float',value:-1.4},{name:'dead',type:'bool',value:false}],nodes:[
    {id:'start',key:'location',inputs:{target:'self'}},{id:'setHome',key:'setVariable',inputs:{variable:'home'}},
    {id:'dead',key:'getVariable',inputs:{variable:'dead'}},{id:'alive',key:'branch'},{id:'speed',key:'getVariable',inputs:{variable:'speed'}},{id:'step',key:'multiply'},{id:'move',key:'vec3'},{id:'walk',key:'translate',inputs:{target:'self'}},
    {id:'at',key:'location',inputs:{target:'self'}},{id:'home',key:'getVariable',inputs:{variable:'home'}},{id:'away',key:'subtract'},{id:'outward',key:'multiply'},{id:'far',key:'greater',inputs:{b:3.5}},{id:'turn',key:'branch'},{id:'back',key:'multiply',inputs:{b:-1}},{id:'setSpeed',key:'setVariable',inputs:{variable:'speed'}},
    {id:'player',key:'tagHas',inputs:{tag:'Player'}},{id:'dead2',key:'getVariable',inputs:{variable:'dead'}},{id:'not',key:'not'},{id:'both',key:'and'},{id:'if',key:'branch'},{id:'pos',key:'location'},{id:'me',key:'location',inputs:{target:'self'}},{id:'high',key:'subtract'},{id:'above',key:'greater',inputs:{b:.5}},{id:'stomp',key:'branch'},
    {id:'die',key:'setVariable',inputs:{variable:'dead',value:true}},{id:'flat',key:'setScale',inputs:{target:'self',value:[1.25,.35,1]}},{id:'low',key:'translate',inputs:{target:'self',value:[0,-.25,0]}},{id:'hop',key:'launchCharacter',inputs:{velocity:[0,8,0],overrideVertical:true}},{id:'points',key:'interfaceCall',inputs:{function:'AddScore',target:'Game',points:20}},{id:'squish',key:'audioPlay',inputs:{asset:audio('Stomp')}},{id:'wait',key:'delay',inputs:{duration:.35}},{id:'gone',key:'destroy',inputs:{target:'self'}},
    {id:'hurt',key:'interfaceCall',inputs:{function:'Hurt'}}],
    connections:['beginPlay -> setHome','start.return.x -> setHome.value','tick -> alive','dead.value -> alive.condition','alive.false -> walk.exec','speed.value -> step.a','tick.delta -> step.b','step.return -> move.x','move.return -> walk.value',
      'walk -> turn','at.return.x -> away.a','home.value -> away.b','away.return -> outward.a','speed.value -> outward.b','outward.return -> far.a','far.return -> turn.condition','turn.true -> setSpeed.exec','speed.value -> back.a','back.return -> setSpeed.value',
      'beginOverlap -> if','beginOverlap.other -> player.target','player.return -> both.a','dead2.value -> not.value','not.return -> both.b','both.return -> if.condition','if.true -> stomp.exec','beginOverlap.other -> pos.target','pos.return.y -> high.a','me.return.y -> high.b','high.return -> above.a','above.return -> stomp.condition',
      'stomp.true -> die.exec','die -> flat -> low -> hop -> points -> squish -> wait -> gone','beginOverlap.other -> hop.target','stomp.false -> hurt.exec','beginOverlap.other -> hurt.target','me.return.x -> hurt.fromX']}],
  ['blueprint_write',{path:bp('BP_Player'),create:true,interfaces:[{name:'LoseHeart'}],variables:[{name:'safe',type:'bool',value:false}],
    functions:[{name:'Hurt',inputs:['fromX:float'],nodes:[
      {id:'safe',key:'getVariable',inputs:{variable:'safe'}},{id:'if',key:'branch'},{id:'guard',key:'setVariable',inputs:{variable:'safe',value:true}},{id:'end',key:'timer',inputs:{duration:1.2,loop:false,event:'Unguard'}},
      {id:'at',key:'location',inputs:{target:'self'}},{id:'left',key:'less'},{id:'push',key:'selectValue',inputs:{a:-6,b:6}},{id:'v',key:'vec3',inputs:{y:6}},{id:'knock',key:'launchCharacter',inputs:{target:'self',overrideHorizontal:true,overrideVertical:true}},{id:'lose',key:'interfaceCall',inputs:{function:'LoseHeart',target:'Game'}}],
      connections:['entry -> if','safe.value -> if.condition','if.false -> guard.exec','guard -> end -> knock -> lose','at.return.x -> left.a','entry.fromX -> left.b','left.return -> push.condition','push.return -> v.x','v.return -> knock.velocity']}],
    nodes:[
      {id:'Unguard',key:'customEvent',inputs:{eventName:'Unguard'}},{id:'open',key:'setVariable',inputs:{variable:'safe',value:false}},
      {id:'each',key:'sequence',inputs:{outputs:3}},
      // Face the way it runs, stretch while jumping
      {id:'v',key:'getVelocity',inputs:{target:'self'}},{id:'speed',key:'abs'},{id:'moving',key:'greater',inputs:{b:.5}},{id:'ifMoving',key:'branch'},{id:'left',key:'less',inputs:{b:0}},{id:'flip',key:'spriteFlip',inputs:{target:'PlayerLook'}},
      {id:'rise',key:'abs'},{id:'tall',key:'mapRange',inputs:{inMin:0,inMax:10,outMin:1,outMax:1.14}},{id:'thin',key:'mapRange',inputs:{inMin:0,inMax:10,outMin:1,outMax:.9}},{id:'size',key:'vec3',inputs:{z:1}},{id:'stretch',key:'setScale',inputs:{target:'PlayerLook'}},
      // Fell into a gap
      {id:'here',key:'location',inputs:{target:'self'}},{id:'below',key:'less',inputs:{b:-6}},{id:'fell',key:'branch'},{id:'back',key:'respawnActor',inputs:{target:'self'}},{id:'hurt',key:'interfaceCall',inputs:{function:'LoseHeart',target:'Game'}},
      {id:'space',key:'input',inputs:{key:'Space'}},{id:'padA',key:'input',inputs:{key:'gamepad_facebutton_bottom'}},{id:'ground',key:'isGrounded',inputs:{target:'self'}},{id:'ifGround',key:'branch'},{id:'hop',key:'audioPlay',inputs:{asset:audio('Jump')}}],
    connections:['Unguard -> open','tick -> each','each.first -> ifMoving','each.second -> stretch','each.then2 -> fell','v.return.x -> speed.value','speed.return -> moving.a','moving.return -> ifMoving.condition','ifMoving.true -> flip.exec','v.return.x -> left.a','left.return -> flip.flipX',
      'v.return.y -> rise.value','rise.return -> tall.value','rise.return -> thin.value','thin.return -> size.x','tall.return -> size.y','size.return -> stretch.value','here.return.y -> below.a','below.return -> fell.condition','fell.true -> back.exec','back -> hurt',
      'space -> ifGround','padA -> ifGround','ground.return -> ifGround.condition','ifGround.true -> hop.exec']}],

  ['scene_write',{path:scene,remove:['Ground','Player','Camera','Platform 1','Platform 2','Platform 3'],add:objects}],
  ...winTest('StarRabbitBest',150,rabbitWin),
];
