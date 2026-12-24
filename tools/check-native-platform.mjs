import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createCanvas,loadImage} from '@napi-rs/canvas';
import {OfflineAudioContext,AudioContext} from 'node-web-audio-api';
import * as THREE from 'three';
import {installNativeAssets,nativeAudioRouting} from './native-game-platform.mjs';
import {buildContract} from '../prototype/build-profile.js';
import {validateNativeContent} from './build-native-game.mjs';
import {nativeGameStorage} from './native-game-storage.mjs';
import {NativeWidgetLayer} from './native-widget-layer.mjs';
import {WidgetSystem} from '../prototype/ui-runtime.js';
import {BlueprintRuntime} from '../prototype/blueprint-runtime.js';
import {createAsset} from '../prototype/asset-documents.js';
import {createWidgetNode} from '../prototype/ui-assets.js';
import {make2DScene} from '../prototype/scene-templates.js';
import {createRigidPhysics} from '../prototype/physics-world.js';
import {packedTexture} from '../prototype/native-scene-renderer.js';
import {createAudioMixer} from '../prototype/audio-mixer.js';
import {retainTestEvidence} from './test-artifacts.mjs';
import {nativeImaFixture} from './native-ima-fixture.mjs';
import {openNativeWavStream} from './native-wav-stream.mjs';
import {Readable} from 'node:stream';
const root=path.resolve(import.meta.dirname,'..'),work=await fs.mkdtemp(path.join(root,'native/build/native-platform-'));retainTestEvidence(work);const report={passed:false,cases:[]},record=name=>report.cases.push(name);
assert.equal(buildContract.windowsRuntime.default,'native');
assert.equal(buildContract.renderer,'Win32/DirectX 12 (DirectX 11 대체)');
const content=(name,data)=>new Map([[name,Buffer.from(JSON.stringify(data))]]);
assert.doesNotThrow(()=>validateNativeContent(new Map(),{kiosk:{enabled:true}}));
assert.doesNotThrow(()=>validateNativeContent(content('Assets/list.hbwidget.json',{nodes:[{type:'ListView',properties:{rowWidget:'Assets/row.hbwidget.json'}}]}),{}));
assert.throws(()=>validateNativeContent(content('Assets/a.hbblueprint.json',{components:[{type:'AudioSource',properties:{streaming:true,clip:'Assets/clip.aiff'}}]}),{}),/WAV/);
assert.doesNotThrow(()=>validateNativeContent(content('Assets/a.hbblueprint.json',{components:[{type:'AudioSource',properties:{streaming:true,clip:'Assets/clip.ogg'}}]}),{}));
assert.doesNotThrow(()=>validateNativeContent(content('Assets/b.hbblueprint.json',{components:[{type:'UIWidget',properties:{space:'tracked'}}]}),{framePacing:'display'}));
record('AI default runtime contract, tracked widgets, display sync and unsupported native content validation');
{
  const {bytes,frames,rate,stride,blockFrames}=nativeImaFixture({blocks:200});
  const ranges=[],sources=[];
  const clock={
    currentTime:0,createGain:()=>({disconnect(){}}),
    createBuffer:(channels,length)=>{const pcm=Array.from({length:channels},()=>new Float32Array(length));return {length,getChannelData:channel=>pcm[channel]};},
    createBufferSource:()=>({playbackRate:{},connect(){},start(){sources.push(this);},stop(){},disconnect(){}}),
  };
  const stream=(start,end)=>{ranges.push([start,end]);return Readable.from([bytes.subarray(start,end+1)]);};
  const voice=await openNativeWavStream(clock,stream);
  assert.equal(voice.duration,frames/rate);
  const waveform=await voice.waveform();
  assert.equal(waveform.bins.length,256);
  assert.ok(waveform.bins.every(([min,max])=>min<-.30&&max>.24));
  assert.ok(ranges.every(([start,end])=>end-start+1<bytes.length/2));
  ranges.length=0;
  const at=3*blockFrames+2;
  voice.currentTime=at/rate;
  voice.setVirtual(false);
  await voice.play();
  while(voice.loading)await new Promise(resolve=>setImmediate(resolve));
  assert.equal(ranges[0][0],60+3*stride);
  assert.deepEqual(sources[0].buffer.getChannelData(0).slice(0,2),Float32Array.of(8331/32768,8748/32768));
  assert.deepEqual(sources[0].buffer.getChannelData(1).slice(0,2),Float32Array.of(-10331/32768,-10748/32768));
  voice.setVirtual(true);
  assert.equal(voice.decoderResident,false);
  voice.dispose();
  bytes[62]=255;
  const broken=await openNativeWavStream(clock,stream);
  await assert.rejects(broken.waveform(),/블록 헤더/);
  broken.dispose();
  record('IMA ADPCM stereo samples, fact length, block-aligned seek, bounded reads, waveform and corrupt header');
}
const pack={manifest:{width:640,height:360},url:name=>'hbasset:'+encodeURIComponent(name),readBytes:name=>fs.readFile(path.join(work,path.basename(name))),resolve:async name=>{if(name!=='Assets/art.svg')throw Object.assign(Error('missing'),{code:'ENOENT'});return path.join(work,'art.svg');}};
await fs.writeFile(path.join(work,'art.svg'),'<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect width="16" height="32" fill="#ff0000"/><rect x="16" width="16" height="32" fill="#0000ff"/></svg>');
const assets=installNativeAssets(pack);try{const map=await assets.texture('Assets/art.svg'),packed=packedTexture(map);assert.equal(packed.width,32);assert.equal(packed.height,32);assert.deepEqual([...Buffer.from(packed.rgbaBase64,'base64').subarray(0,4)],[255,0,0,255]);map.dispose();const physics=createRigidPhysics(make2DScene());await physics.ready();physics.step(.05);physics.dispose();await assert.rejects(fetch('https://example.com'),/패키지/);record('SVG→native pixels and Rapier with platform globals; external fetch rejected');}finally{assets.restore();}
const a=nativeGameStorage(path.join(work,'A')),b=nativeGameStorage(path.join(work,'B'));a.setItem('slot','한글');b.setItem('slot','other');assert.equal(nativeGameStorage(path.join(work,'A')).getItem('slot'),'한글');assert.equal(b.getItem('slot'),'other');a.removeItem('slot');assert.equal(nativeGameStorage(path.join(work,'A')).getItem('slot'),null);record('per-game durable atomic storage');
const widget=createAsset('widget','UI');widget.scaleMode='scale';widget.referenceSize=[640,360];const text=createWidgetNode('Text','text'),button=createWidgetNode('Button','button'),entry=createWidgetNode('TextInput','entry');text.properties.text='한글 체력 100';text.slot.offset=[20,20,200,50];button.slot.offset=[20,90,200,50];entry.slot.offset=[20,160,200,50];button.events.click='Click';widget.nodes.push(text,button,entry);let png,uploads=0;const layer=new NativeWidgetLayer(pack,async(op,data)=>{assert.equal(op,'ui');png=layer.canvas.toBuffer('image/png');uploads++;}),owner={id:'owner',name:'Owner',kind:'empty',position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],visible:true},bp=createAsset('blueprint','BP_UI'),vm=new BlueprintRuntime([owner],[{self:'owner',root:bp}]),ui=new WidgetSystem({readAsset:async()=>widget,createView:layer.create});await vm.start();await ui.operation('uiShow',{asset:'Assets/UI.hbwidget.json',instance:'HUD'},{self:'owner'},vm);await layer.draw(640,360);const image=await loadImage(png),surface=createCanvas(640,360),ctx=surface.getContext('2d');ctx.drawImage(image,0,0);assert.ok(ctx.getImageData(35,35,180,35).data.some((v,i)=>i%4===3&&v>0));await fs.writeFile(path.join(work,'native-ui.png'),png);await layer.draw(640,360);assert.equal(uploads,1,'unchanged widgets do not serialize/raster/upload per frame');const hit=layer.hits.find(h=>h.node.id==='button');layer.input({device:'mouse',pointer:{position:[hit.x+10,hit.y+10]}});layer.input({device:'mouse',key:'leftmousebutton',value:1});layer.input({device:'mouse',key:'leftmousebutton',value:0});assert.equal(ui.events.at(-1).event,'Click');await ui.operation('uiFocus',{instance:'HUD',element:'TextInput'},{self:'owner'},vm);layer.text('한글입력');assert.equal(ui.state('owner','HUD').data.nodes.find(n=>n.id==='entry').properties.text,'한글입력');await layer.draw(960,540);assert.equal(uploads,2);await vm.stop();ui.dispose();layer.dispose();record('native Korean UI, mouse click, programmatic focus, text input, 1.5x resize and idle upload reuse');
const context=new OfflineAudioContext(2,4800,48000),mixer=createAudioMixer('Native'),routing=nativeAudioRouting({readAsset:async()=>mixer},()=>context),graph=await routing.graph('Assets/Native.hbaudiomixer.json'),source=context.createBufferSource(),buffer=context.createBuffer(1,4800,48000),pcm=new Float32Array(4800);for(let i=0;i<pcm.length;i++)pcm[i]=Math.sin(i*2*Math.PI*440/48000)*.2;buffer.copyToChannel(pcm,0);source.buffer=buffer;source.connect(graph.input('sfx'));source.start();const rendered=await context.startRendering(),samples=new Float32Array(rendered.length);rendered.copyFromChannel(samples,0);assert.ok(samples.some(v=>Math.abs(v)>.01));routing.dispose();record('native Offline PCM through common mixer DSP');
const live=new AudioContext({sampleRate:48000,latencyHint:'interactive'}),mute=live.createGain(),tone=live.createOscillator();mute.gain.value=0;tone.connect(mute);mute.connect(live.destination);tone.start();await new Promise(resolve=>setTimeout(resolve,120));assert.equal(live.state,'running');assert.ok(live.currentTime>0);tone.stop();await live.close();record('actual Windows default audio sink opened and advanced, muted to avoid disturbing the user');
report.passed=true;report.uiHash=createHash('sha256').update(png).digest('hex');await fs.writeFile(path.join(work,'acceptance.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({work,...report}));
