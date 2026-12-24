// Reads the stand-ins of far cells (world-hlod.mjs writes them). Small on purpose: games load this, the builder stays in the editor.
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {inflateRaw} from 'node:zlib';
import {promisify} from 'node:util';

export const hlodVersion=1,hlodFolder='Library/WorldHlod',hlodCookDirectory='__HBGenerated/world-hlod';
export const hlodIndexName=scenePath=>createHash('sha256').update(scenePath).digest('hex')+'.json';
// File: 4 bytes header length, header, arrays; all of it deflated.
const linear=Float32Array.from({length:256},(_,v)=>(v/255)**2.2),table=(from,size,map)=>{const out=new Float32Array(size);for(let i=0;i<size;i++)out[i]=map(from[i]);return out;};
export async function decodeStandIn(bytes){
  const raw=await promisify(inflateRaw)(bytes),length=raw.readUInt32LE(0),h=JSON.parse(raw.toString('utf8',4,4+length));if(h.version!==hlodVersion)throw Error('먼 셀 메시 파일 버전이 달라요.');let at=4+length;const take=n=>{const part=Uint8Array.from(raw.subarray(at,at+n));at+=n;return part.buffer;};
  const positions=new Float32Array(take(h.vertices*12)),indices=h.small?new Uint16Array(take(h.indices*2)):new Uint32Array(take(h.indices*4)),normals=table(new Int8Array(take(h.vertices*3)),h.vertices*3,v=>v/127),colors=table(new Uint8Array(take(h.vertices*3)),h.vertices*3,v=>linear[v]);
  return {positions,indices,normals,colors,center:h.center};
}
// The index and files of a level for play: from the package, or from the project's cache.
export async function openWorldHlod(project,scenePath){
  const bytes=async name=>{const packed=await project.read(hlodCookDirectory+'/'+name).catch(()=>null);if(packed)return Buffer.from(packed.bytes??(packed.readBytes?await packed.readBytes():await fs.readFile(packed.file)));return fs.readFile(await project.resolve(hlodFolder+'/'+name,true,false));};
  let index;try{index=JSON.parse((await bytes(hlodIndexName(scenePath))).toString('utf8'));}catch{return null;}if(index.version!==hlodVersion)return null;
  return {index,load:async key=>decodeStandIn(await bytes(key+'.bin'))};
}
