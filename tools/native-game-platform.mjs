import {registerDeferredTexture} from '../prototype/deferred-texture-source.js';
import {closeNativeRuntime} from './native-runtime-close.mjs';
import {openNativeContent} from './native-package-content.mjs';
import {packagedModuleError} from './packaged-module-error.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {createCanvas,loadImage,ImageData,GlobalFonts} from '@napi-rs/canvas';
import * as THREE from 'three';
import {nativeModuleKey} from '../prototype/native-entry.js';
import {NativeHost} from './native-host.mjs';
import {AudioRouting} from '../prototype/audio-mixer.js';
import {openNativeWavStream,openNativeAudioStream} from './native-wav-stream.mjs';
import {isCompressedAudio,openCompressedFormat} from './native-compressed-stream.mjs';
import {createReadStream} from 'node:fs';
import {AudioWorkletNode} from 'node-web-audio-api';
import {readProjectManifest} from './project-manifest.mjs';
import {projectBytes} from './project-bytes.mjs';

// The package is the only file authority. No local HTTP server, DOM or browser.
export async function openNativePackage(directory){
 const content=await openNativeContent(directory),{root,project,manifest,url,resolve,readBytes,stream,locate,modulePath:confined}=content;
 const host=new NativeHost(),aot=new Map();
 for(const row of manifest.nativeModules||[]){try{aot.set(row.signature,host.registerBinary(await confined(row.binary),row.metadata));}catch(error){const failure=packagedModuleError(path.join(root,row.binary),error);await closeNativeRuntime([()=>host.close(),()=>content.close()],failure);throw failure;}}
 host.build=async(header,source,entry={})=>{const key=createHash('sha256').update(nativeModuleKey(header,source,entry)).digest('hex'),built=aot.get(key);if(!built)throw Error('미리 컴파일한 C++ 모듈이 없어요. 게임을 다시 빌드하세요.');return built;};
 let closeJob;return {content,root,project,manifest,host,url,resolve,readBytes,stream,locate,close:()=>closeJob??=closeNativeRuntime([()=>host.close(),()=>content.close()])};
}

export async function openNativeEditorProject(file,{scene,width,height,rate,spawn}){
 const record=await readProjectManifest(file),{project}=record;
 if(scene&&(!scene.startsWith('Assets/')||!scene.endsWith('.hbscene.json')))throw Error('실행할 장면을 선택하세요.');
 if(scene)await project.read(scene);
 return {...record,manifest:{...record.manifest,width,height,targetFrameRate:rate,nativeGraphicsAPI:'d3d12',startupScene:scene||record.manifest.startupScene,...(Array.isArray(spawn)&&spawn.length===3&&spawn.every(Number.isFinite)?{spawnOverride:spawn}:{})},
  url:name=>'hbasset:'+encodeURIComponent(name),readBytes:(name,options)=>projectBytes(project,name,options),resolve:name=>project.resolve(name),stream:async(name,start,end)=>createReadStream((await project.read(name)).file,{start,end,highWaterMark:65536}),locate:async name=>{const {file,size}=await project.read(name);return {file,offset:0,length:size};}};
}

export function installNativeAssets(pack){
 const originalFetch=globalThis.fetch,originalLoad=THREE.TextureLoader.prototype.load;
 const globals=new Map(['fetch','hbMobileFileUrl','window','createImageBitmap','OffscreenCanvas','ImageData','hbNativeCanvas','hbNativeLoadImage','hbNativeImagePixels'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));let restored=false;
 globalThis.hbMobileFileUrl=pack.url;globalThis.window={URL,performance:globalThis.performance,crypto:globalThis.crypto,innerWidth:pack.manifest.width,innerHeight:pack.manifest.height};
 globalThis.fetch=async(resource,options={})=>{const url=typeof resource==='string'?resource:resource?.url||String(resource);if(url.startsWith('blob:')||url.startsWith('data:'))return originalFetch(resource,options);if(!url.startsWith('hbasset:'))throw Error('네이티브 패키지의 에셋 주소가 아니에요: '+url);options.signal?.throwIfAborted();let bytes;try{bytes=await pack.readBytes(decodeURIComponent(url.slice(8)),{signal:options.signal});}catch(error){if(error.code==='ENOENT')return new Response(JSON.stringify({error:error.message}),{status:404});throw error;}return new Response(bytes,{status:200,headers:{'Content-Length':String(bytes.length)}});};
 const pixels=async(source)=>{const bytes=typeof source==='string'?/^(blob:|data:)/.test(source)?Buffer.from(await(await originalFetch(source)).arrayBuffer()):await pack.readBytes(source):Buffer.from(source),image=await loadImage(bytes);if(image.width<1||image.height<1||image.width>16384||image.height>16384)throw Error('이미지 크기 한도16384를 확인하세요.');const surface=createCanvas(image.width,image.height),context=surface.getContext('2d');context.drawImage(image,0,0);const rgba=context.getImageData(0,0,image.width,image.height).data;return {data:new Uint8Array(rgba.buffer,rgba.byteOffset,rgba.byteLength),width:image.width,height:image.height};};
 const texture=async source=>{const p=await pixels(source),out=new THREE.DataTexture(p.data,p.width,p.height);out.flipY=true;out.generateMipmaps=true;out.needsUpdate=true;return out;};
 THREE.TextureLoader.prototype.load=function(url,onLoad,onProgress,onError){const output=new THREE.Texture();this.manager.itemStart(url);pixels(url.startsWith('hbasset:')?decodeURIComponent(url.slice(8)):url).then(image=>{output.image=image;output.needsUpdate=true;onLoad?.(output);this.manager.itemEnd(url);},error=>{onError?.(error);this.manager.itemError(url);this.manager.itemEnd(url);});return output;};
 globalThis.hbNativeCanvas=()=>createCanvas(1,1);globalThis.ImageData=ImageData;globalThis.OffscreenCanvas=class {constructor(w,h){return createCanvas(w,h);}};
 globalThis.createImageBitmap=async blob=>loadImage(Buffer.from(await blob.arrayBuffer()));
 globalThis.hbNativeLoadImage=async(url,signal)=>{signal?.throwIfAborted();return loadImage(await pack.readBytes(decodeURIComponent(url.slice(8)),{signal}));};
 // TextureLoader above stores raw {data,width,height} pixels in texture.image; reuse them instead of drawImage (which only takes images).
 globalThis.hbNativeImagePixels=(image,flip)=>{if(image?.data&&Number.isInteger(image.width)&&Number.isInteger(image.height)&&image.data.length===image.width*image.height*4){const {width,height}=image,source=image.data,row=width*4;if(!flip)return {width,height,data:new Uint8ClampedArray(source.buffer,source.byteOffset,source.byteLength)};const data=new Uint8ClampedArray(source.length);for(let y=0;y<height;y++)data.set(source.subarray((height-1-y)*row,(height-y)*row),y*row);return {width,height,data};}const surface=createCanvas(image.width,image.height),context=surface.getContext('2d');if(flip){context.translate(0,image.height);context.scale(1,-1);}context.drawImage(image,0,0);return {width:image.width,height:image.height,data:context.getImageData(0,0,image.width,image.height).data};};
 const modelTexture=async source=>{const out=new THREE.DataTexture(null,1,1);out.flipY=true;out.generateMipmaps=true;return registerDeferredTexture(out,()=>pixels(source));};
 return {pixels,texture,modelTexture,restore(){if(restored)return;restored=true;THREE.TextureLoader.prototype.load=originalLoad;for(const [key,descriptor]of globals)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}};
}

export function createNativeAudioContext(Context,{silent=false,onFallback=()=>{}}={}){
 const settings={sampleRate:48000,latencyHint:'interactive'};if(silent)return new Context({...settings,sinkId:{type:'none'}});
 try{return new Context(settings);}catch(deviceError){let context;try{context=new Context({...settings,sinkId:{type:'none'}});}catch(silentError){throw new AggregateError([deviceError,silentError],'네이티브 오디오 장치와 무음 실행을 모두 시작하지 못했어요.');}onFallback({audible:false,reason:deviceError.message});return context;}
}

// Compressed clips above this size stream even when the clip is not marked for streaming (a 1 MB MP3 is ~25 MB decoded).
const streamAbove=1048576;
// openSound(settings): sound of another source (a video's audio track) as {rate,channels,frames,read}, or null.
export function nativeAudioRouting({readAsset,stream,size,openSound},createContext){
 const routing=new AudioRouting({readAsset});
 routing.capturePlatform={WorkletNode:AudioWorkletNode,loadModule:async context=>{
  const source=await fs.readFile(new URL('../prototype/audio-capture-worklet.js',import.meta.url));
  const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
  try{await context.audioWorklet.addModule(url);}finally{URL.revokeObjectURL(url);}
 }};
 routing.ensure=async()=>{if(routing.disposed)throw Error('오디오 실행이 종료됐어요.');if(!routing.context){routing.context=createContext();routing.destination=routing.context.destination;}return routing.context;};
 const player=routing.player.bind(routing);
 routing.player=async(url,settings={})=>{
  const name=url.startsWith('hbasset:')?decodeURIComponent(url.slice('hbasset:'.length)):'',whole=()=>player(url,{...settings,streaming:false,sequencePCM:true}),compressed=isCompressedAudio(name);
  const sound=openSound?.(settings),bytes=!sound&&compressed&&stream&&size&&!settings.sequencePCM?await size(name):0;
  if(!sound&&(settings.streaming!==true&&bytes<=streamAbove||settings.sequencePCM))return whole();
  if(!sound&&(!stream||!compressed&&!/\.wav$/i.test(name)))throw Error('네이티브 스트리밍은 WAV·MP3·Ogg·FLAC 클립을 사용해요.');
  const range=(start,end)=>stream(name,start,end),context=await routing.ensure();let voice;
  if(sound)voice=openNativeAudioStream(context,await sound);
  else if(!compressed)voice=await openNativeWavStream(context,range,settings.signal);
  else{
   let format;
   try{if(!bytes)throw Error('파일 크기를 알 수 없어요.');format=await openCompressedFormat(range,name,bytes,settings.signal);}
   catch(error){if(settings.signal?.aborted||error.unsupported)throw error;return whole();} // unusual file: the whole-file decoder may still read it
   voice=openNativeAudioStream(context,format);
  }
  if(routing.disposed||settings.signal?.aborted){voice.dispose();settings.signal?.throwIfAborted();throw Error('오디오 실행이 종료됐어요.');}
  return voice;
 };
 return routing;
}
export {createCanvas,loadImage,GlobalFonts};
