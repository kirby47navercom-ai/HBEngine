// Video: game logic without a decoder, then the real hidden Windows player from a built package. Colours at known times
// on a mesh, a UI image and the full screen; the clip's 440 Hz tone; seek, pause, loop, skip, end and failure events.
// node tools/check-native-video.mjs [--logic]   (--logic: only the part that needs no Windows player)
import assert from 'node:assert/strict';
import {execFile,execFileSync} from 'node:child_process';
import {promisify} from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import {connect,makeNode} from '../prototype/blueprint-model.js';
import {makeSceneComponent} from '../prototype/scene-components.js';
import {createAsset} from '../prototype/asset-documents.js';
import {createWidgetNode} from '../prototype/ui-assets.js';
import {defaultBuildProfile} from '../prototype/build-profile.js';
import {createProject} from './project-manifest.mjs';
import {runProject} from './run-project.mjs';

const root=path.resolve(import.meta.dirname,'..'),exec=promisify(execFile);await fs.mkdir(path.join(root,'native/build'),{recursive:true});
const work=await fs.mkdtemp(path.join(root,'native/build/video-'));process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
const clip='Assets/colors.mp4',results={};
// objects: [{id,components,position,scale,graph(api)}]
async function project(name,objects,files={}){
  const record=await createProject(name,path.join(work,name),'3d'),write=(file,value)=>record.project.write(file,JSON.stringify(value));
  await fs.copyFile(path.join(root,'tools/fixtures/colors.mp4'),await record.project.resolve(clip,true,false));
  await fs.writeFile(await record.project.resolve('Assets/broken.mp4',true,false),Buffer.concat([Buffer.from([0,0,0,16]),Buffer.from('ftypisom'),Buffer.alloc(500,7)]));
  for(const [asset,file] of Object.entries(files))await fs.copyFile(file,await record.project.resolve(asset,true,false));
  const widget=createAsset('widget','UI_Video'),image=createWidgetNode('Image','screen'),label=createWidgetNode('Text','label');
  image.name='screen';image.slot.offset=[440,20,160,120];label.name='label';label.properties.text='UI';label.slot.offset=[440,20,60,30];widget.nodes.push(image,label);await write('Assets/UI_Video.hbwidget.json',widget);
  const scene=JSON.parse(await fs.readFile((await record.project.read(record.manifest.startupScene)).file,'utf8'));
  const scenes={};for(const o of objects)if(o.scene)scenes[o.scene]??=createAsset('scene',o.scene);
  for(const {id,components=[],graph:build,scene:where,...rest} of objects){
    const blueprint=createAsset('blueprint','BP_'+id),graph=blueprint;graph.construction??={nodes:[],edges:[],comments:[]};
    const node=(key,values={},options)=>{const n=makeNode(key);n.inputValues=values;if(options)n.options=options;graph.nodes.push(n);return n;};
    const wire=(a,ap,b,bp)=>{const r=connect(graph,{node:a.id,pin:ap},{node:b.id,pin:bp});assert.ok(r.ok,r.reason+' '+a.key+'.'+ap+' > '+b.key+'.'+bp);};
    let at=graph.nodes.find(n=>n.key==='beginPlay');
    const chain=(key,values)=>{const n=node(key,values);wire(at,'then',n,'exec');at=n;return n;};
    const finished=node('onVideoFinished'),print=node('print',{message:id+' finished'});wire(finished,'then',print,'exec');
    const failed=node('onVideoFailed'),error=node('print');wire(failed,'then',error,'exec');wire(failed,'error',error,'message');
    build?.({chain,node,wire});await write('Assets/BP_'+id+'.hbblueprint.json',blueprint);
    (scenes[where]||scene).objects.push({id,name:id,kind:'empty',position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],visible:true,blueprintAsset:'Assets/BP_'+id+'.hbblueprint.json',components,...rest});
  }
  for(const [name,value] of Object.entries(scenes))await write('Assets/Scenes/'+name+'.hbscene.json',value);
  await write(record.manifest.startupScene,scene);return record;
}
const video=(settings={})=>makeSceneComponent('VideoPlayer',{clip,...settings});
const colour=pixel=>{const [r,g,b]=pixel;return r>150&&g<90&&b<90?'red':g>150&&r<90&&b<90?'green':b>150&&r<90&&g<90?'blue':[...pixel].join(',');};
try{
  {
    const record=await project('Logic',[
      {id:'plain',components:[video()]},
      {id:'loop',components:[video({loop:true})]},
      {id:'steps',components:[video({playOnStart:false})],graph:({chain})=>{chain('videoPlay',{});chain('delay',{duration:.5});chain('videoSeek',{time:2.25});chain('videoPause',{});}},
      {id:'missing',components:[video({clip:'Assets/none.mp4'})]},
      {id:'broken',components:[video({clip:'Assets/broken.mp4'})]},
      {id:'film',graph:({chain})=>{chain('playCutscene',{clip});}}]);
    const logs=[],result=await runProject(record.file,{frames:430,delta:1/60,onLog:l=>logs.push(String(l?.text??l))}),state=id=>result.objects.find(o=>o.id===id).gameplayDebug;
    assert.equal(state('plain').video.status,'finished');assert.equal(state('plain').video.duration,3);assert.equal(state('plain').video.width,160);
    assert.equal(state('loop').video.status,'playing');assert.ok(state('loop').video.time<3);
    assert.equal(state('steps').video.status,'paused');assert.equal(state('steps').video.time,2.25);
    assert.equal(state('missing').video.status,'failed');assert.match(state('missing').video.error,/찾을 수 없어요/);assert.equal(state('broken').video.status,'failed');
    assert.equal(state('film').cutscene.status,'finished');assert.equal(result.logs.filter(l=>l.message==='film finished').length,1);assert.ok(logs.includes('plain finished'));
    // The cutscene froze game time for its three seconds, so the plain video ran after it.
    assert.ok(result.logs.find(l=>l.message==='plain finished').time<3.2);
    const skipped=await runProject(record.file,{frames:60,inputs:[{frame:30,key:'escape',value:1},{frame:32,key:'escape',value:0}]});assert.ok(skipped.logs.some(l=>l.message==='film finished'),'skipped');
    results.logic='ok';
  }
  if(!process.argv.includes('--logic')){
    const {buildGame}=await import('./build-game.mjs');
    const env={SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,PATH:process.env.SystemRoot+'/System32',TEMP:path.join(work,'Temp'),TMP:path.join(work,'Temp'),LOCALAPPDATA:path.join(work,'User'),APPDATA:path.join(work,'User/Roaming')};await fs.mkdir(env.TEMP,{recursive:true});
    const build=async record=>buildGame(record,{...defaultBuildProfile(record.manifest),configuration:'development',width:640,height:360,framePacing:'fixed'});
    const play=async(built,frames,name,extra={})=>{
      const report=path.join(work,name+'.json');await exec(built.executable,['--hidden','--silent','--frames',String(frames),'--report',report],{windowsHide:true,timeout:90000,env:{...env,HB_NATIVE_TEST_STATE:path.join(work,'State-'+name),...extra}}).catch(async error=>{throw Error(error.message+'\n'+await fs.readFile(path.join(work,'State-'+name,'native-runtime.log'),'utf8').catch(()=>''));});
      const result=JSON.parse(await fs.readFile(report,'utf8')),rgba=await fs.readFile(extra.HB_CAPTURE_OUT||report+'.rgba'),log=await fs.readFile(path.join(work,'State-'+name,'native-runtime.log'),'utf8').catch(()=>'');
      return {result,log,state:id=>result.logic.objects.find(o=>o.id===id).gameplayDebug,pixel:(x,y)=>rgba.subarray((y*640+x)*4,(y*640+x)*4+4)};
    };
    const mesh=(position,scale)=>({kind:'cube',position,scale});
    const screens=await build(await project('Screens',[
      // Paused at 1.5 s: green on the mesh. Seek to 2.5 s, paused: blue in the UI image.
      {id:'wall',...mesh([0,1,0],[3,2,3]),components:[makeSceneComponent('MeshRenderer',{}),video({loop:true})],graph:({chain})=>{chain('delay',{duration:.3});chain('videoSeek',{time:1.5});chain('videoPause',{});}},
      {id:'panel',components:[makeSceneComponent('UIWidget',{asset:'Assets/UI_Video.hbwidget.json',instance:'HUD'}),video({output:'ui',uiElement:'screen',fit:'fill'})],graph:({chain})=>{chain('delay',{duration:.3});chain('videoSeek',{time:2.5});chain('videoPause',{});}},
      {id:'ended',components:[video({output:'fullscreen'})],graph:({chain})=>{chain('videoStop',{});}},
      {id:'bad',components:[video({output:'fullscreen',clip:'Assets/broken.mp4'})]}]));
    const shot=await play(screens,150,'screens'),info={wall:shot.state('wall').video,panel:shot.state('panel').video,bad:shot.state('bad').video};
    assert.equal(shot.result.renderer.backend,'D3D12');assert.equal(info.wall.status,'paused',JSON.stringify(info));assert.equal(info.wall.codec,'H264');assert.equal(info.wall.simulated,false);
    assert.deepEqual([info.wall.width,info.wall.height],[160,120]);assert.ok(Math.abs(info.wall.duration-3)<.1);assert.ok(Math.abs(info.wall.frameTime-1.5)<.05,JSON.stringify(info.wall));
    assert.equal(info.bad.status,'failed');assert.match(info.bad.error,/영상/);
    assert.equal(colour(shot.pixel(520,100)),'blue','UI image');assert.equal(colour(shot.pixel(320,180)),'green','mesh');
    const label=[];for(let y=22;y<48;y++)for(let x=442;x<500;x++)label.push(colour(shot.pixel(x,y)));assert.ok(label.some(c=>c!=='blue'),'UI text stays over the video');
    results.screens=info;

    // The editor's play session on the loose project: the recorded game mix is the clip's 440 Hz tone, held by a pause. Clips
    // Windows may or may not decode either play or say why.
    const engine=path.join(root,'dist/HBEngineNative');await fs.access(path.join(engine,'tools/native-game-runner.mjs')).catch(()=>{throw Error('npm run desktop:build를 먼저 실행하세요.');});
    let ffmpeg=true;try{execFileSync('ffmpeg',['-version'],{stdio:'ignore'});}catch{ffmpeg=false;}
    const extras={};if(ffmpeg){const make=(file,...args)=>{execFileSync('ffmpeg',['-loglevel','error','-y','-i',path.join(root,'tools/fixtures/colors.mp4'),...args,path.join(work,file)]);extras['Assets/'+file]=path.join(work,file);};make('vp9.webm','-c:v','libvpx-vp9','-c:a','libopus');make('vp8.webm','-c:v','libvpx','-c:a','libvorbis');make('song.mp3','-vn','-c:a','libmp3lame');make('song.ogg','-vn','-c:a','libvorbis');}
    const songs=['mp3','ogg'].filter(()=>ffmpeg).map(ext=>({id:ext,components:[makeSceneComponent('AudioSource',{clip:'Assets/song.'+ext,playOnStart:true,loop:true,streaming:true,volume:.5})]}));
    const loose=await project('Sound',[
      {id:'tone',components:[video({loop:true,output:'fullscreen'})]},
      {id:'held',components:[video({loop:true,output:'fullscreen',volume:0})],graph:({chain})=>{chain('delay',{duration:1.5});chain('videoPause',{});}},
      ...songs,...['vp9','vp8'].filter(()=>ffmpeg).map(id=>({id,components:[video({clip:'Assets/'+id+'.webm',loop:true,volume:0,output:'fullscreen'})]}))],extras);
    const mix=path.join(work,'mix.wav'),editorReport=path.join(work,'editor.json'),profile=path.join(work,'Profile');await fs.mkdir(profile,{recursive:true});
    // The engine's mix recorder ends early when the script thread stalls over 0.3 s (busy PC at start), so a cut recording is taken again.
    const samples=[];let rate;for(let attempt=0;samples.length<rate/2||!attempt;attempt++){
      assert.ok(attempt<4,'the mix recording was cut short four times');await fs.rm(mix,{force:true});samples.length=0;
      await exec(path.join(engine,'HBNativePlayer.exe'),['--hidden','--silent','--frames','240','--report',editorReport,'--editor-project',loose.file,'--editor-profile',profile,'--editor-size','640x360','--editor-audio-output',mix],{windowsHide:true,timeout:90000,env});
      const wav=await fs.readFile(mix),data=wav.indexOf('data')+8,channels=wav.readUInt16LE(22),bits=wav.readUInt16LE(34),step=channels*bits/8;rate=wav.readUInt32LE(24);
      for(let at=data+rate*step,i=0;i<rate/2&&at+step<=wav.length;i++,at+=step)samples.push(bits===32?wav.readFloatLE(at):wav.readInt16LE(at)/32768);
      results.recordings=attempt+1;
    }
    const edited=JSON.parse(await fs.readFile(editorReport,'utf8')),row=id=>edited.logic.objects.find(o=>o.id===id).gameplayDebug.video;
    let best=0,pitch=0;for(let f=100;f<=1500;f+=10){const w=2*Math.cos(2*Math.PI*f/rate);let a=0,b=0;for(const v of samples){const c=v+w*a-b;b=a;a=c;}const power=a*a+b*b-w*a*b;if(power>best){best=power;pitch=f;}}
    assert.ok(Math.abs(pitch-440)<=10&&best>1,'video sound '+pitch+' Hz');
    const held=edited.audio.voices.find(v=>v.source==='held');assert.equal(row('held').status,'paused');assert.equal(held.playing,false);assert.ok(Math.abs(row('held').time-row('held').frameTime)<.05,JSON.stringify(row('held')));assert.ok(row('held').time>.8&&row('held').time<1.8);
    for(const {id} of songs){const voice=edited.audio.voices.find(v=>v.source===id);assert.ok(voice?.playing&&voice.decoderResident&&voice.peak>.01,JSON.stringify(voice));}
    for(const id of ['vp9','vp8'].filter(()=>ffmpeg)){const s=row(id);assert.ok(s.status==='playing'&&s.decoded>10||s.status==='failed'&&/해독|읽지/.test(s.error),JSON.stringify(s));}
    results.editor={pitch,held:row('held'),webm:ffmpeg?{vp9:[row('vp9').status,row('vp9').codec,row('vp9').error],vp8:[row('vp8').status,row('vp8').codec,row('vp8').error]}:'skipped (no ffmpeg)',songs:songs.map(s=>s.id)};

    // Scene changes free every clip: one still opening, then one on screen with its sound playing.
    const next=name=>({scene:'Assets/Scenes/'+name+'.hbscene.json'});
    const travel=await project('Travel',[
      {id:'early',components:[video({playOnStart:false,output:'fullscreen'})],graph:({chain})=>{chain('videoPlay',{});chain('openScene',next('Two'));}},
      {id:'second',scene:'Two',components:[video({loop:true,output:'fullscreen'})],graph:({chain})=>{chain('delay',{duration:2});chain('openScene',next('Three'));}},
      {id:'third',scene:'Three'}]);
    const travelReport=path.join(work,'travel.json');await exec(path.join(engine,'HBNativePlayer.exe'),['--hidden','--silent','--frames','240','--report',travelReport,'--editor-project',travel.file,'--editor-profile',profile,'--editor-size','640x360'],{windowsHide:true,timeout:90000,env:{...env,HB_FIXED_DELTA:String(1/60),HB_CAPTURE_FRAME:'100',HB_CAPTURE_OUT:path.join(work,'second.rgba')}});
    const moved=JSON.parse(await fs.readFile(travelReport,'utf8')),centre=buffer=>colour(buffer.subarray((180*640+320)*4,(180*640+320)*4+4));
    assert.deepEqual(moved.logic.objects.filter(o=>['early','second','third'].includes(o.id)).map(o=>o.id),['third']);assert.equal(moved.openVideos,0,'open clips after the scene change');
    assert.ok(!moved.audio?.voices?.some(v=>v.playing),JSON.stringify(moved.audio?.voices));
    results.travel={during:centre(await fs.readFile(path.join(work,'second.rgba'))),after:centre(await fs.readFile(travelReport+'.rgba')),openVideos:moved.openVideos};assert.ok(['red','green','blue'].includes(results.travel.during),JSON.stringify(results.travel));assert.ok(!['red','green','blue'].includes(results.travel.after));

    // Real time: the cutscene covers the window, pauses the game, ends once and gives the window back.
    const film=await build(await project('Film',[{id:'film',graph:({chain})=>{chain('playCutscene',{clip});}},{id:'after',components:[video({loop:true,output:'mesh'}),makeSceneComponent('MeshRenderer',{})],...mesh([0,1,0],[1,1,1])}]));
    const frames=[];for(const [name,frame] of [['film-early',60],['film-late',170]]){const run=await play(film,frame+2,name,{HB_CAPTURE_FRAME:String(frame),HB_CAPTURE_OUT:path.join(work,name+'.rgba')});const c=run.state('film').cutscene;frames.push({name,status:c.status,time:c.time,frameTime:c.frameTime,colour:colour(run.pixel(320,180))});const at=t=>['red','green','blue'][Math.min(2,Math.floor(Math.max(0,t)))];assert.ok([at(c.frameTime),at(c.frameTime-.15)].includes(frames.at(-1).colour),JSON.stringify(frames));assert.equal(colour(run.pixel(40,180)),'0,0,0,255','letterbox');}
    // Sync is read in runs without a capture: reading pixels back holds the host for a moment.
    const lags=[];for(const frames of [80,130,180]){const c=(await play(film,frames,'sync-'+frames)).state('film').cutscene;assert.equal(c.status,'playing');lags.push(Number((c.time-c.frameTime).toFixed(3)));}
    assert.ok(lags.every(lag=>Math.abs(lag)<.1),'picture behind sound '+lags);
    assert.ok(frames[1].frameTime>frames[0].frameTime+.5&&frames[1].colour!==frames[0].colour,JSON.stringify(frames));
    const whole=await play(film,600,'film-end'),c=whole.state('film').cutscene;assert.equal(c.status,'finished',JSON.stringify(c));assert.equal(whole.result.logic.logs.filter(l=>l.message==='film finished').length,1);
    assert.equal(whole.state('after').video.status,'playing');assert.ok(whole.result.audio.voices.some(v=>v.clip===clip&&v.playing&&v.peak>.01),JSON.stringify(whole.result.audio));assert.ok(whole.state('after').video.dropped<20,JSON.stringify(whole.state('after').video));
    results.film={lags,frames,end:c,after:whole.state('after').video};
  }
  console.log(JSON.stringify({passed:true,...results}));
}finally{if(!process.env.HB_KEEP)await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:300});}
