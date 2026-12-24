// Native MP3 / Ogg Vorbis / FLAC streaming: sample positions match the whole-file decoder, the tone is the right pitch
// before and after a seek and across a loop, long clips stay out of memory, and packaged range reads work.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createReadStream} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {OfflineAudioContext,AudioContext} from 'node-web-audio-api';
import {createAudioMixer} from '../prototype/audio-mixer.js';
import {nativeAudioRouting} from './native-game-platform.mjs';
import {openCompressedFormat} from './native-compressed-stream.mjs';
import {writeGameResources,openGameResources} from './game-resource-archive.mjs';

const root=path.resolve(import.meta.dirname,'..');await fs.mkdir(path.join(root,'native/build'),{recursive:true});
const dir=await fs.mkdtemp(path.join(root,'native/build/compressed-audio-'));process.env.HB_USER_DATA_DIR=path.join(dir,'UserData');
const ffmpeg=(...args)=>execFileSync('ffmpeg',['-loglevel','error','-y',...args]);
// Strongest frequency of a block (Goertzel on a 10 Hz grid).
function pitch(samples,rate){let best=0,at=0;for(let f=100;f<=1500;f+=10){const w=2*Math.cos(2*Math.PI*f/rate);let a=0,b=0;for(const v of samples){const c=v+w*a-b;b=a;a=c;}const power=a*a+b*b-w*a*b;if(power>best){best=power;at=f;}}return at;}
let hasEncoder=true;try{execFileSync('ffmpeg',['-version'],{stdio:'ignore'});}catch{hasEncoder=false;}
try{
  const results={};
  if(hasEncoder){
    // 440 Hz for two minutes, then 880 Hz for two minutes.
    ffmpeg('-f','lavfi','-i','sine=frequency=440:duration=120:sample_rate=44100','-f','lavfi','-i','sine=frequency=880:duration=120:sample_rate=44100','-filter_complex','[0][1]concat=n=2:v=0:a=1,aformat=channel_layouts=stereo',path.join(dir,'long.wav'));
    // Every sample of a sweep is distinguishable, so a shifted chunk cannot pass.
    ffmpeg('-f','lavfi','-i','aevalsrc=0.4*sin(2*PI*(200*t+60*t*t))|0.4*sin(2*PI*(300*t+50*t*t)):d=6:s=44100',path.join(dir,'sweep.wav'));
    for(const [name,codec] of [['cbr.mp3',['-c:a','libmp3lame','-b:a','128k']],['vbr.mp3',['-c:a','libmp3lame','-q:a','5']],['tone.ogg',['-c:a','libvorbis']],['tone.flac',['-c:a','flac']]]){
      const sweep=path.join(dir,'sweep-'+name),long=path.join(dir,'long-'+name);
      ffmpeg('-i',path.join(dir,'sweep.wav'),...codec,sweep);ffmpeg('-i',path.join(dir,'long.wav'),...codec,long);
      const whole=await new OfflineAudioContext(2,1,44100).decodeAudioData(new Uint8Array(await fs.readFile(sweep)).buffer);
      const format=await openCompressedFormat((start,end)=>createReadStream(sweep,{start,end}),sweep,(await fs.stat(sweep)).size);
      assert.equal(format.channels,2);assert.ok(Math.abs(format.frames-whole.length)<=1,name+' length '+format.frames+' / '+whole.length);
      let worst=0;
      const compare=async cursor=>{let data;const count=await format.read(cursor,size=>data=[new Float32Array(size),new Float32Array(size)]);assert.ok(count>0);for(let channel=0;channel<2;channel++){const expected=whole.getChannelData(channel);for(let i=0;i<count&&cursor+i<whole.length;i++)worst=Math.max(worst,Math.abs(expected[cursor+i]-data[channel][i]));}return count;};
      for(let cursor=0;cursor<format.frames;)cursor+=await compare(cursor);
      for(const cursor of [1,777,44100,100003,200000,format.frames-5])await compare(cursor);
      assert.ok(worst<2e-3,name+' differs from the whole decode by '+worst);

      // The real voice through the mixer, from a packed game archive, on an offline clock.
      const pack=path.join(dir,'pack-'+name);await fs.mkdir(pack);const asset='Assets/'+name,reads=[];
      await writeGameResources(pack,new Map([[asset,await fs.readFile(long)]]));const archive=await openGameResources(path.join(pack,'game.hbdata'));
      const rate=48000,context=new AudioContext({sampleRate:rate,sinkId:{type:'none'}}),size=archive.entries.get(asset).bytes;
      const routing=nativeAudioRouting({readAsset:async()=>createAudioMixer('Native'),size:async()=>size,stream:async(file,start,end)=>{reads.push(end-start+1);return archive.stream(file,start,end);}},()=>context);
      const before=process.memoryUsage(),voice=await routing.player('hbasset:'+encodeURIComponent(asset),{streaming:true,mixer:'Assets/M.hbmixer.json',bus:'music'});
      assert.ok(Math.abs(voice.duration-240)<.05,'duration '+voice.duration);assert.equal(routing.bufferBytes,0,'no whole-clip PCM');
      await routing.connect(voice,{mixer:'Assets/M.hbmixer.json',bus:'music',volume:1});await voice.play();
      const listen=async()=>{await new Promise(done=>setTimeout(done,350));for(let i=0;i<8;i++){routing.rebalance();await new Promise(done=>setTimeout(done,40));}const row=routing.voices.get(voice),data=new Float32Array(row.meter.fftSize);row.meter.getFloatTimeDomainData(data);return pitch(data,context.sampleRate);};
      const near=(value,expected,label)=>assert.ok(Math.abs(value-expected)<=20,name+' '+label+' '+value+' Hz');
      near(await listen(),440,'start');voice.currentTime=150;near(await listen(),880,'seek');assert.ok(voice.currentTime>150&&voice.currentTime<152);
      voice.playbackRate=.5;near(await listen(),440,'half speed');voice.playbackRate=1;
      voice.currentTime=239.7;voice.loop=true;near(await listen(),440,'after the loop');assert.ok(voice.currentTime<2);
      voice.loop=false;voice.pause();const held=voice.currentTime;await new Promise(done=>setTimeout(done,60));assert.equal(voice.currentTime,held);
      let ended=false;voice.addEventListener('ended',()=>ended=true);voice.currentTime=239.9;await voice.play();for(let i=0;i<60&&!ended;i++){routing.rebalance();await new Promise(done=>setTimeout(done,20));}assert.ok(ended,name+' ends');
      const after=process.memoryUsage(),grown=(after.arrayBuffers+after.external-before.arrayBuffers-before.external)/1048576;
      assert.ok(Math.max(...reads.slice(1))<size/20,'reads stay small');assert.ok(grown<40,name+' buffers '+grown.toFixed(1)+' MB (whole clip is 81 MB)');
      results[name]={worst:+worst.toFixed(6),seconds:voice.duration,largestRead:Math.max(...reads.slice(1)),bufferMB:+grown.toFixed(1)};
      routing.dispose();await context.close?.().catch(()=>{});await archive.close();
    }
    const opus=path.join(dir,'opus.ogg');ffmpeg('-t','1','-i',path.join(dir,'long.wav'),'-c:a','libopus',opus);
    await assert.rejects(openCompressedFormat((start,end)=>createReadStream(opus,{start,end}),opus,(await fs.stat(opus)).size),/Opus/);
  }
  const routing=nativeAudioRouting({readAsset:async()=>createAudioMixer('Native'),stream:async()=>new Uint8Array()},()=>new OfflineAudioContext(1,4800,48000));
  await assert.rejects(routing.player('hbasset:Assets/Clip.aiff',{streaming:true}),/WAV·MP3·Ogg·FLAC/);routing.dispose();
  console.log(JSON.stringify({passed:true,results:hasEncoder?results:'skipped (no ffmpeg to make clips)'}));
}finally{await fs.rm(dir,{recursive:true,force:true});}
