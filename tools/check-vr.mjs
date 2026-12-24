// VR without a headset. First the game logic through the MCP play test with scripted hands: grabbing, throwing, teleport, turning,
// walking, UI pointing, events and nodes. Then the real player against a stand-in OpenXR runtime (tools/openxr-test-runtime.cpp)
// that checks the call order, the poses that come back and both pictures. --logic runs the first part only.
import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import {execFile} from 'node:child_process';import {promisify} from 'node:util';
import {connect,makeNode} from '../prototype/blueprint-model.js';import {createWidgetAsset,createWidgetNode} from '../prototype/ui-assets.js';
import {encodePng} from './png-encode.mjs';import {createProject} from './project-manifest.mjs';import {playTest,inputPackets} from './mcp-play.mjs';import {place,shot} from './native-shot.mjs';import {stereoRules} from '../prototype/vr-rendering.js';
const root=path.resolve(import.meta.dirname,'..');await fs.mkdir(path.join(root,'native/build'),{recursive:true});
const work=await fs.mkdtemp(path.join(root,'native/build/vr-'));process.env.HB_USER_DATA_DIR=path.join(work,'UserData');process.env.TEMP=process.env.TMP=work;
const near=(a,b,e,text)=>assert.ok(a.every((v,i)=>Math.abs(v-b[i])<=e),text+': '+a.map(v=>v.toFixed(3))+' instead of '+b);
// The player object prints every VR event; the menu button sets a variable.
function playerGraph(){
  const graph={version:1,name:'BP_VR',components:[],nodes:[],edges:[],variables:[],functions:[],macros:[]};const add=(key,values={},options)=>{const n=makeNode(key);n.inputValues={...n.inputValues,...values};if(options)n.options={...n.options,...options};graph.nodes.push(n);return n;},wire=(a,ap,b,bp)=>{const r=connect(graph,{node:a.id,pin:ap},{node:b.id,pin:bp});assert.ok(r.ok,a.key+'.'+ap+' -> '+b.key+'.'+bp+' '+r.reason);};
  for(const [key,message] of [['onVRGrabbed','grabbed'],['onVRReleased','released'],['onVRTeleported','teleported'],['onVRSession','session'],['onVRFocus','focus']])wire(add(key),'then',add('print',{message}),'exec');
  wire(add('customEvent',{},{eventName:'Pressed'}),'then',add('print',{message:'button'}),'exec');wire(add('input',{},{key:'vr_right_primary'}),'then',add('print',{message:'A'}),'exec');
  // Vibrates the other hand when something is grabbed.
  wire(graph.nodes.find(n=>n.inputValues.message==='grabbed'),'then',add('vrHaptics',{hand:'left',strength:.5,duration:.1}),'exec');wire(add('beginPlay'),'then',add('vrRecenter'),'exec');return graph;
}
const menu=createWidgetAsset('Menu');{const b=createWidgetNode('Button','go');b.name='Go';b.slot.offset=[0,0,320,180];b.events.click='Pressed';menu.nodes.push(b);}
const files={'Assets/Blueprints/BP_VR.hbblueprint.json':playerGraph(),'Assets/UI/W_Menu.hbwidget.json':menu};
const level=(vr={})=>{
  const rig=place('empty',{id:'Rig',position:[0,.9,0]},{CapsuleCollider:{},Rigidbody:{},CharacterMovement:{autoPossess:false,speed:2},VRPlayer:vr,UIWidget:{asset:'Assets/UI/W_Menu.hbwidget.json',instance:'Menu',space:'tracked',worldOffset:[1,.6,-2],unitsPerPixel:.003,pivotY:.5}});rig.blueprintAsset='Assets/Blueprints/BP_VR.hbblueprint.json';
  return [place('camera',{id:'Eye',position:[0,1.6,0]}),place('directionalLight',{id:'Sun',rotation:[-50,20,0]}),place('plane',{id:'Floor',position:[0,-.08,0],scale:[30,1,30],materialSurface:{light:3.2,color:'#6a705f',metalness:0,roughness:1}}),rig,
    place('cube',{id:'Ball',position:[.2,1.3,-.6],scale:[.1,.1,.1],materialSurface:{light:3.2,color:'#ff2010',metalness:0,roughness:1}},{Rigidbody:{useGravity:false},VRGrabbable:{}}),place('cube',{id:'Wall',position:[0,1.5,-6],scale:[4,3,.2],materialSurface:{light:3.2,color:'#2040ff',metalness:0,roughness:1}})];
};
let report='';
try{
  const record=await createProject('VRTest',work,'3d'),dir=path.dirname(record.file);for(const [name,data] of Object.entries(files)){const at=path.join(dir,name);await fs.mkdir(path.dirname(at),{recursive:true});await fs.writeFile(at,JSON.stringify(data));}
  const sceneFile=path.join(dir,record.manifest.startupScene),scene=JSON.parse(await fs.readFile(sceneFile,'utf8')),play=async(options,vr)=>{scene.objects=level(vr);await fs.writeFile(sceneFile,JSON.stringify(scene));const r=await playTest({file:record.file,overlay:{}},{watch:['Rig','Ball','Eye'],timeoutSeconds:60,...options});assert.ok(r.ok,JSON.stringify(r.error||r));return {...r,at:id=>r.objects.find(o=>o.id===id),said:r.logs.map(l=>l.message)};};
  const right=(values,at,until)=>({vr:{hand:'right',...values},at,until}),R=[0,0,0];
  {// Take the ball, carry it, throw it ahead.
    const held=await play({seconds:1.5,inputs:[right({position:[.2,1.3,-.6]},0,.2),right({grip:1},.4),right({position:[-.4,1.7,-.3]},.6,1)]});near(held.at('Ball').position,[-.4,1.7,-.3],.02,'carried ball');assert.equal(held.at('Rig').vr.hands[1].held,'Ball');near(held.at('Eye').position,[0,1.6,0],.05,'camera is the head');assert.ok(held.said.includes('grabbed'));assert.ok(held.at('Rig').vr.hands[0].vibrations>=1,'vibration node');
    const thrown=await play({seconds:1.6,inputs:[right({position:[.2,1.3,-.6]},0,.2),right({grip:1},.4,1),right({position:[.2,1.3,-1.1]},.8,1)]});assert.ok(thrown.at('Ball').position[2]<-2,'thrown '+thrown.at('Ball').position);assert.ok(thrown.said.includes('released'));report+='grab/throw ok (ball at z '+thrown.at('Ball').position[2]+'); ';}
  {// Teleport with the turn stick, snap turn, walk by stick.
    const tele=await play({seconds:1.2,inputs:[right({position:[.2,1.3,-.35],rotation:[-20,0,0]},0),right({stick:[0,1]},.2,.7)]});assert.ok(tele.said.includes('teleported'));assert.ok(tele.at('Rig').position[2]<-1.5&&tele.at('Rig').position[2]>-5.9,'teleported to '+tele.at('Rig').position);
    const turn=await play({seconds:1,inputs:[right({stick:[1,0]},.2,.4),right({stick:[1,0]},.6,.8)]});near([turn.at('Rig').rotation?.[1]||0],[-60],.01,'two snap turns');near(turn.at('Eye').position,[0,1.6,0],.05,'turning keeps the head in place');
    const walk=await play({seconds:1.5,inputs:[{vr:{hand:'left',stick:[0,1]},at:.2,until:1.2}]});assert.ok(walk.at('Rig').position[2]<-1.2,'walked '+walk.at('Rig').position);report+='teleport, turn, walk ok; ';}
  {// Point at the button on the wall panel and press the trigger; the same press is not a game input.
    const aim=(from,to)=>{const d=to.map((v,i)=>v-from[i]);return [Math.atan2(d[1],Math.hypot(d[0],d[2]))*180/Math.PI,Math.atan2(-d[0],-d[2])*180/Math.PI,0];},from=[.2,1.3,-.35],turn=aim(from,[1,1.5,-2]);
    const ui=await play({seconds:1,inputs:[{vr:{hand:'right',position:from,rotation:[0,turn[1],0]},at:0},{vr:{hand:'right',rotation:[turn[0],0,0]},at:0,until:0}].slice(1).concat({vr:{hand:'right',position:from,rotation:turn},at:.1,until:.1},right({trigger:1},.5,.7),right({primary:1},.8,.85))},{});
    assert.deepEqual(ui.said.filter(s=>['button','A'].includes(s)),['button','A'],'UI press and A button: '+ui.said);report+='UI pointing and buttons ok; ';}
  assert.throws(()=>inputPackets([{vr:{hand:'up'}}],10),/left/);
  if(!process.argv.includes('--logic')){
    const keep=process.env.HB_VR_PICTURES,save=async(name,w,h,rgba)=>{if(keep){await fs.mkdir(keep,{recursive:true});await fs.writeFile(path.join(keep,name+'.png'),encodePng(w,h,rgba));}},post=place('empty',{id:'Post'},{PostProcessVolume:{ssrEnabled:true,motionBlurEnabled:true,vignetteEnabled:true,bloomEnabled:true}});
    const run=(vr,options)=>shot(work,{objects:[...level(vr),post],files,...options,env:{HB_D3D12_VALIDATION:'1',...options.env}}),clean=s=>assert.deepEqual(s.renderer.validation,[],'Direct3D errors');
    {// The simulator: both eyes in the window, UI panel, hands, effects switched off with reasons.
      const job=path.join(work,'job.json');await fs.writeFile(job,JSON.stringify({overlay:{},frames:60,hold:50,inputs:inputPackets([right({position:[.15,1.4,-.5],rotation:[4,-24,0]},0),right({stick:[0,0]},.1)],50)}));
      const s=await run({mirror:'both'},{size:[960,540],frames:60,env:{HB_PLAYTEST:job}});clean(s);await save('simulator',s.width,s.height,s.pixels);assert.equal(s.stats.vr?.headset,false);assert.deepEqual(s.stats.vr.off.map(r=>r.effect).sort(),['motionBlurEnabled','ssrEnabled','vignetteEnabled']);assert.ok(s.stats.vr.off.every(r=>r.reason&&r.label));assert.equal(s.stats.vr.panels,1);
      let differ=0;for(let y=0;y<s.height;y+=4)for(let x=0;x<s.width/2;x+=4){const a=(y*s.width+x)*4,b=(y*s.width+x+s.width/2)*4;if(Math.abs(s.pixels[a]-s.pixels[b])+Math.abs(s.pixels[a+1]-s.pixels[b+1])>30)differ++;}assert.ok(differ>40,'two different eyes: '+differ);report+='simulator picture ok; ';}
    // The stand-in runtime.
    const dll=path.join(work,'runtime.dll'),compiler=process.env.CXX||'C:/msys64/ucrt64/bin/g++.exe',env={...process.env,PATH:path.dirname(compiler)+path.delimiter+process.env.PATH};await promisify(execFile)(compiler,['-std=c++17','-O1','-static','-shared','-I','native/include','tools/openxr-test-runtime.cpp','-o',path.relative(root,dll).split(path.sep).join('/'),'-ld3d12'],{cwd:root,env,windowsHide:true,maxBuffer:4194304});
    const manifest=path.join(work,'runtime.json');await fs.writeFile(manifest,JSON.stringify({file_format_version:'1.0.0',runtime:{name:'HB Test Runtime',library_path:'./runtime.dll'}}));const xr={HB_VR:'1',XR_RUNTIME_JSON:manifest,HB_XR_TEST_OUT:work,HB_XR_TEST_RUN:'0'};
    const s=await run({mirror:'left'},{size:[640,360],frames:540,env:xr});clean(s);await save('mirror',s.width,s.height,s.pixels);
    const log=(await fs.readFile(path.join(work,'runtime.log'),'utf8')).trim().split('\n').map(l=>l.trim());assert.deepEqual(log.filter(l=>l.startsWith('BROKEN')),[],'OpenXR rules');
    for(const line of ['begin session 1','state 1 focused at 4','state 1 visible at 110','state 1 lost at 140','session closed 1','instance closed 1','begin session 2','end session 2','session closed 2','instance closed 2'])assert.ok(log.some(l=>l.startsWith(line)),line+' missing in\n'+log.join('\n'));
    assert.ok(log.some(l=>/^vibrate left 0\.50/.test(l))&&log.some(l=>/^vibrate right 0\.40 at 2[6-9]/.test(l)),'vibrations: '+log.filter(l=>l.startsWith('vibrate')));const pictures=Number(log.find(l=>l.startsWith('session closed 1')).split(' ').at(-1));assert.ok(pictures>=130,'pictures '+pictures+'; '+log.filter(l=>l.startsWith('no picture')).slice(0,40).join(', '));
    // Both eyes of frame 70: the red ball in the hand must be where each eye sees it, in colour and in depth.
    const info=JSON.parse(log.find(l=>l.startsWith('picture ')).slice(8)),[w,h]=info.size,rgba=await fs.readFile(path.join(work,'eyes.rgba')),depth=await fs.readFile(path.join(work,'eyes.depth'));await save('eyes',w,h,rgba);const fov=[[-.85,.70,.75,-.80],[-.70,.85,.75,-.80]],seen=[];
    for(const i of [0,1]){
      let n=0,sx=0,sy=0;for(let y=0;y<h;y++)for(let x=w/2*i;x<w/2*(i+1);x++){const at=(y*w+x)*4;if(rgba[at]>90&&rgba[at]>rgba[at+1]*2.2&&rgba[at]>rgba[at+2]*2.2){n++;sx+=x-w/2*i;sy+=y;}}assert.ok(n>200,'ball in eye '+i+': '+n+' pixels');
      const c=Math.cos(info.yaw),t=Math.sin(info.yaw),d=info.hand.map((v,k)=>v-info.eyes[i][k]),x=c*d[0]-t*d[2],z=-(t*d[0]+c*d[2]),[l,r,u,b]=fov[i].map(Math.tan),want=[(x/z-l)/(r-l)*w/2,(u-d[1]/z)/(u-b)*h],got=[sx/n,sy/n];near(got,want,9,'ball in eye '+i);
      const zb=depth.readFloatLE((i*h*w+Math.round(got[1])*w+w/2*i+Math.round(got[0]))*4),far=info.far,close=info.near,metres=far*close/(far-zb*(far-close));near([metres],[z-.05],.04,'depth of the ball in eye '+i);seen.push(got[0]);}
    report+='headset ok ('+pictures+' pictures, ball at x '+seen.map(v=>v.toFixed(0)).join(' / ')+' px, loss and reconnect); ';
    // Reasons a person can read when there is no headset or the wrong card.
    for(const [mode,words] of [['nohmd','연결돼 있지'],['adapter','그래픽 카드']]){const r=await run({},{size:[320,240],frames:20,env:{...xr,HB_XR_TEST_MODE:mode}});assert.ok(r.stats.vr?.reason?.includes(words),mode+': '+JSON.stringify(r.stats.vr));}report+='readable reasons ok; ';
  }
  console.log('PASS vr: '+report);
}finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});}
