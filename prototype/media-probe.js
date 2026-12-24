// Length and size of an MP4 or WebM file from its headers, without decoding. Runs with no decoder (headless checks, AI tools).
const text=(view,at,n)=>String.fromCharCode(...new Uint8Array(view.buffer,view.byteOffset+at,n));
function probeMP4(view){
  const out={duration:0,width:0,height:0,audio:false};
  const walk=(from,to)=>{
    for(let at=from;at+8<=to;){
      let size=view.getUint32(at),head=8;const type=text(view,at+4,4);
      if(size===1){size=Number(view.getBigUint64(at+8));head=16;}else if(size===0)size=to-at;
      if(size<head||at+size>to)break;const body=at+head,long=view.getUint8(body)===1;
      if(['moov','trak','mdia'].includes(type))walk(body,at+size);
      else if(type==='mvhd')out.duration=long?Number(view.getBigUint64(body+24))/view.getUint32(body+20):view.getUint32(body+16)/view.getUint32(body+12);
      else if(type==='tkhd'){const end=at+size,w=view.getUint32(end-8)/65536,h=view.getUint32(end-4)/65536;if(w&&h&&!out.width)Object.assign(out,{width:Math.round(w),height:Math.round(h)});}
      else if(type==='hdlr'&&text(view,body+8,4)==='soun')out.audio=true;
      at+=size;
    }
  };
  walk(0,view.byteLength);return out;
}
function probeWebM(view){
  const out={duration:0,width:0,height:0,audio:false};let scale=1000000,ticks=0;
  const vint=(at,mask)=>{const first=view.getUint8(at);let n=1;while(n<=8&&!(first&(0x80>>(n-1))))n++;let value=mask?first&((0x80>>(n-1))-1):first,unknown=mask&&value===(0x80>>(n-1))-1;for(let i=1;i<n;i++){const byte=view.getUint8(at+i);value=value*256+byte;unknown&&=byte===255;}return {value,n,unknown};};
  const uint=(at,n)=>{let v=0;for(let i=0;i<n;i++)v=v*256+view.getUint8(at+i);return v;};
  const walk=(from,to)=>{
    for(let at=from;at+2<=to;){
      const id=vint(at,false),length=vint(at+id.n,true),body=at+id.n+length.n,end=length.unknown?to:body+length.value;
      if(id.value===0x1f43b675||end>to)return; // first cluster: headers are over
      if([0x18538067,0x1549a966,0x1654ae6b,0xae,0xe0].includes(id.value))walk(body,end);
      else if(id.value===0x2ad7b1)scale=uint(body,length.value);
      else if(id.value===0x4489)ticks=length.value===4?view.getFloat32(body):view.getFloat64(body);
      else if(id.value===0xb0)out.width=uint(body,length.value);else if(id.value===0xba)out.height=uint(body,length.value);
      else if(id.value===0x83&&uint(body,length.value)===2)out.audio=true;
      at=end;
    }
  };
  walk(0,view.byteLength);out.duration=ticks*scale/1e9;return out;
}
export function probeVideo(bytes){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let info;
  try{info=view.byteLength<12?null:view.getUint32(0)===0x1a45dfa3?probeWebM(view):text(view,4,4)==='ftyp'?probeMP4(view):null;}catch{info=null;}
  if(!info||!(info.duration>0)||!info.width||!info.height)throw Error('영상 정보를 읽지 못했어요. H.264 영상과 AAC 소리의 MP4 파일인지 확인하세요.');
  return info;
}
