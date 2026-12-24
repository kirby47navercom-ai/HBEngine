// MP3 / Ogg Vorbis / FLAC range streaming for the native player: one pass indexes the compressed frames (a few bytes per
// frame), then each read decodes only the frames around the cursor. Positions are sample exact, so looping and seeking
// behave as they do for WAV. The decoder is the one already inside node-web-audio-api.
import {OfflineAudioContext} from 'node-web-audio-api';

const compressed=/\.(mp3|ogg|flac)$/i,chunkSeconds=.5;
export const isCompressedAudio=name=>compressed.test(name);

// Forward-only byte window over one range stream.
class Scanner{
  constructor(input){this.input=input[Symbol.asyncIterator]();this.source=input;this.start=0;this.bytes=Buffer.alloc(0);this.ended=false;}
  // Up to `length` bytes at `offset` (never before the previous offset); shorter only at the end of the file.
  async at(offset,length){
    while(this.start+this.bytes.length<offset+length&&!this.ended){
      const {value,done}=await this.input.next();
      if(done){this.ended=true;break;}
      const skip=Math.max(0,Math.min(this.bytes.length,offset-this.start));
      this.bytes=skip===this.bytes.length?value:Buffer.concat([this.bytes.subarray(skip),value]);this.start+=skip;
    }
    return this.bytes.subarray(Math.max(0,offset-this.start),Math.max(0,offset-this.start)+length);
  }
}

const mp3Rates=[44100,48000,32000],mp3Bits={1:[32,40,48,56,64,80,96,112,128,160,192,224,256,320],2:[8,16,24,32,40,48,56,64,80,96,112,128,144,160]};
function mp3Frame(h){
  if(h.length<4||h[0]!==0xff||(h[1]&0xe0)!==0xe0)return null;
  const version=(h[1]>>3)&3,layer=(h[1]>>1)&3,bits=h[2]>>4,rate=(h[2]>>2)&3;
  if(version===1||layer!==1||bits===0||bits===15||rate===3)return null;
  const first=version===3,hz=mp3Rates[rate]/(first?1:version===2?2:4),samples=first?1152:576;
  return {rate:hz,samples,channels:h[3]>>6===3?1:2,side:(first?(h[3]>>6===3?17:32):h[3]>>6===3?9:17)+(h[1]&1?0:2),
    size:Math.floor(samples/8*mp3Bits[first?1:2][bits-1]*1000/hz)+((h[2]>>1)&1),key:h[1]&0xfe};
}
async function indexMP3(scan){
  let at=0;const id3=await scan.at(0,10);
  if(id3.toString('latin1',0,3)==='ID3')at=10+((id3[6]&127)<<21|(id3[7]&127)<<14|(id3[8]&127)<<7|(id3[9]&127))+(id3[5]&16?10:0);
  let format,skip=0,trim=0,sample=0;const offsets=[],starts=[];let end=at;
  for(;;){
    const head=await scan.at(at,4);if(head.length<4)break;
    const frame=mp3Frame(head);
    // Bytes that are not a matching frame (tags, damage): move on until the next one.
    if(!frame||format&&(frame.key!==format.key||frame.rate!==format.rate)){at++;if(!offsets.length&&at>4194304)break;continue;}
    if(!format){
      // The first frame only counts when another one follows it.
      const next=mp3Frame(await scan.at(at+frame.size,4).then(b=>Buffer.from(b)));
      if(next?.key!==frame.key){at++;if(scan.ended&&scan.start+scan.bytes.length<at+4)break;continue;}
      format=frame;const tag=Buffer.from(await scan.at(at,frame.size)),x=4+frame.side;
      const name=tag.toString('latin1',x,x+4);
      if(name==='Xing'||name==='Info'||tag.toString('latin1',36,40)==='VBRI'){
        if(name==='Xing'||name==='Info'){const flags=tag.readUInt32BE(x+4),lame=x+8+(flags&1?4:0)+(flags&2?4:0)+(flags&4?100:0)+(flags&8?4:0);
          if(lame+24<=tag.length&&/^(LAME|Lavf|Lavc)/.test(tag.toString('latin1',lame,lame+4))){const delay=tag[lame+21]<<4|tag[lame+22]>>4,padding=(tag[lame+22]&15)<<8|tag[lame+23];skip=delay+529;trim=Math.max(0,padding-529);}}
        at+=frame.size;continue;
      }
    }
    if((await scan.at(at,frame.size)).length<frame.size)break;
    offsets.push(at);starts.push(sample-skip);sample+=frame.samples;at+=frame.size;end=at;
  }
  if(!offsets.length)throw Error('MP3 프레임을 찾지 못했어요.');
  return {rate:format.rate,channels:format.channels,frames:sample-skip-trim,offsets,starts,end,last:sample-skip,preroll:10,header:Buffer.alloc(0)};
}

async function indexOgg(scan){
  const offsets=[],starts=[],headers=[];let at=0,packets=0,serial,sample=0,rate,channels,end=0;
  for(;;){
    const head=Buffer.from(await scan.at(at,27));if(head.length<27)break;
    if(head.toString('latin1',0,4)!=='OggS')throw Error('Ogg 페이지가 손상됐어요.');
    const table=Buffer.from(await scan.at(at+27,head[26])),size=27+table.length+table.reduce((n,v)=>n+v,0),id=head.readUInt32LE(14);
    if(serial===undefined){
      serial=id;const packet=(await scan.at(at,size)).subarray(27+table.length);
      if(packet.toString('latin1',0,8)==='OpusHead')throw Object.assign(Error('Ogg Opus는 재생할 수 없어요. Ogg Vorbis나 MP3로 바꿔 넣으세요.'),{unsupported:true});
      if(packet.toString('latin1',1,7)!=='vorbis')throw Object.assign(Error('Ogg 파일은 Vorbis 오디오여야 해요. Ogg Vorbis나 MP3로 바꿔 넣으세요.'),{unsupported:true});
      channels=packet[11];rate=packet.readUInt32LE(12);
    }
    if(id!==serial)throw Error('Ogg 스트림이 여러 개예요.');
    const page=await scan.at(at,size);if(page.length<size)break;
    if(packets<3){headers.push(Buffer.from(page));packets+=table.filter(v=>v<255).length;}
    else{const position=Number(head.readBigInt64LE(6));offsets.push(at);starts.push(sample);if(position>sample)sample=position;}
    at+=size;end=at;
  }
  if(!offsets.length||!sample)throw Error('Ogg Vorbis 오디오 데이터가 없어요.');
  return {rate,channels,frames:sample,offsets,starts,end,last:sample,preroll:1,header:Buffer.concat(headers)};
}

const crc8=bytes=>{let crc=0;for(const byte of bytes){crc^=byte;for(let i=0;i<8;i++)crc=crc&128?(crc<<1^7)&255:crc<<1;}return crc;};
function flacFrame(h,info){
  if(h.length<16||h[0]!==0xff||(h[1]&0xfe)!==0xf8||h[3]&1)return null;
  const code=h[2]>>4,rate=h[2]&15;if(!code||rate===15)return null;
  let at=4,number=h[at++];if(number>=0xc0){let more=number>=0xfe?6:number>=0xfc?5:number>=0xf8?4:number>=0xf0?3:number>=0xe0?2:1;number&=(1<<(6-more))-1;while(more--){if((h[at]&0xc0)!==0x80)return null;number=number*64+(h[at++]&63);}}else if(number>=0x80)return null;
  let size=code===1?192:code<6?576<<(code-2):code>7?256<<(code-8):0;if(code===6)size=h[at++]+1;if(code===7){size=h.readUInt16BE(at)+1;at+=2;}
  if(rate===12)at++;else if(rate>12)at+=2;
  if(crc8(h.subarray(0,at))!==h[at])return null;
  return {start:h[1]&1?number:number*info.block,size};
}
async function indexFLAC(scan){
  if((await scan.at(0,4)).toString('latin1')!=='fLaC')throw Error('FLAC 헤더를 확인하세요.');
  let at=4,info,last=false,streamInfo;
  while(!last){const head=Buffer.from(await scan.at(at,4));if(head.length<4)throw Error('FLAC 헤더가 잘렸어요.');last=!!(head[0]&128);const size=head.readUIntBE(1,3);
    if(!(head[0]&127)){streamInfo=Buffer.from(await scan.at(at+4,34));info={block:streamInfo.readUInt16BE(0),rate:streamInfo.readUIntBE(10,3)>>4,channels:(streamInfo[12]>>1&7)+1};}at+=4+size;}
  if(!info)throw Error('FLAC 정보를 확인하세요.');
  const offsets=[],starts=[];let sample=0;
  for(;;){
    const window=await scan.at(at,65536);if(window.length<16)break;
    let found=-1;for(let i=window.indexOf(255);i>=0&&i<=window.length-16;i=window.indexOf(255,i+1)){const frame=flacFrame(window.subarray(i,i+16),info);if(frame&&frame.start===sample){found=i;offsets.push(at+i);starts.push(sample);sample+=frame.size;break;}}
    at+=found<0?window.length-15:found+16;
  }
  if(!offsets.length)throw Error('FLAC 프레임을 찾지 못했어요.');
  // Unknown length and no checksum: the decoder then accepts any run of frames.
  streamInfo[13]&=0xf0;streamInfo.fill(0,14);
  return {rate:info.rate,channels:info.channels,frames:sample,offsets,starts,end:scan.start+scan.bytes.length,last:sample,preroll:0,header:Buffer.concat([Buffer.from('fLaC'),Buffer.from([128,0,0,34]),streamInfo])};
}

export async function openCompressedFormat(stream,name,bytes,signal){
  const source=await stream(0,bytes-1),abort=()=>source.destroy(signal.reason);signal?.addEventListener('abort',abort,{once:true});
  let index;
  try{signal?.throwIfAborted();const scan=new Scanner(source);index=await(/\.mp3$/i.test(name)?indexMP3:/\.ogg$/i.test(name)?indexOgg:indexFLAC)(scan);signal?.throwIfAborted();}
  finally{signal?.removeEventListener('abort',abort);source.destroy();}
  const {rate,channels,frames,offsets,starts,end,last,preroll,header}=index;
  if(!(frames>0)||channels<1||channels>8||rate<8000||rate>192000)throw Error('오디오 형식을 확인하세요.');
  const decoder=new OfflineAudioContext(channels,1,rate); // same rate as the clip: no resampling at chunk edges
  const find=sample=>{let low=0,high=starts.length-1;while(low<high){const middle=(low+high+1)>>1;if(starts[middle]<=sample)low=middle;else high=middle-1;}return low;};
  return {rate,channels,frames,async read(cursor,channelsFor,readSignal){
    const first=find(cursor),final=find(Math.min(frames-1,cursor+Math.ceil(rate*chunkSeconds))),from=Math.max(0,first-preroll);
    const start=offsets[from],stop=final+1<offsets.length?offsets[final+1]:end,input=await stream(start,stop-1),parts=[header];
    const abort=()=>input.destroy(readSignal.reason);readSignal?.addEventListener('abort',abort,{once:true});
    try{for await(const part of input)parts.push(part);}finally{readSignal?.removeEventListener('abort',abort);input.destroy();}
    readSignal?.throwIfAborted();
    const packed=Buffer.concat(parts),decoded=await decoder.decodeAudioData(packed.buffer.slice(packed.byteOffset,packed.byteOffset+packed.length));
    readSignal?.throwIfAborted();
    // The decoder may drop the first block of a run, never the last one, so positions count back from the end.
    const decodedEnd=final+1<starts.length?starts[final+1]:last,finish=Math.min(decodedEnd,frames);
    const count=finish-cursor,begin=decoded.length-(decodedEnd-cursor),outputs=channelsFor(count);
    for(let channel=0;channel<channels;channel++){const data=decoded.getChannelData(Math.min(channel,decoded.numberOfChannels-1)),out=outputs[channel];for(let i=0;i<count;i++)out[i]=data[begin+i]??0;}
    return count;
  }};
}
