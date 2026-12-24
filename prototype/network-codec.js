// Compact binary form of what multiplayer sends every few milliseconds: replicated fields and player commands.
// Positions are millimetres, velocities centimetres per second, angles 1/65536 of a turn, all as short as the value allows.
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
export class ByteWriter{
  constructor(size=256){this.bytes=new Uint8Array(size);this.view=new DataView(this.bytes.buffer);this.length=0;}
  room(n){if(this.length+n<=this.bytes.length)return;const next=new Uint8Array(Math.max(this.bytes.length*2,this.length+n));next.set(this.bytes);this.bytes=next;this.view=new DataView(next.buffer);}
  u8(v){this.room(1);this.bytes[this.length++]=v;return this;}
  u16(v){this.room(2);this.view.setUint16(this.length,v,true);this.length+=2;return this;}
  f32(v){this.room(4);this.view.setFloat32(this.length,v,true);this.length+=4;return this;}
  // Whole numbers from 0 to 2^53: small ones take one byte. Arithmetic, not bit operations, so nothing wraps at 32 bits.
  uint(v){if(!Number.isSafeInteger(v)||v<0)throw Error('네트워크 정수 범위를 벗어났어요.');this.room(8);while(v>=128){this.bytes[this.length++]=v%128+128;v=Math.floor(v/128);}this.bytes[this.length++]=v;return this;}
  int(v){return this.uint(v<0?-2*v-1:2*v);}
  text(v){return this.blob(encoder.encode(v));}
  blob(v){this.uint(v.length);return this.raw(v);}
  raw(v){this.room(v.length);this.bytes.set(v,this.length);this.length+=v.length;return this;}
  done(){return this.bytes.slice(0,this.length);}
}
export class ByteReader{
  constructor(bytes){this.bytes=bytes;this.view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);this.at=0;}
  need(n){if(this.at+n>this.bytes.length)throw Error('네트워크 메시지가 잘렸어요.');const at=this.at;this.at+=n;return at;}
  get left(){return this.bytes.length-this.at;}
  u8(){return this.bytes[this.need(1)];}
  u16(){return this.view.getUint16(this.need(2),true);}
  f32(){const v=this.view.getFloat32(this.need(4),true);if(!Number.isFinite(v))throw Error('네트워크 숫자 오류');return v;}
  uint(){let v=0,scale=1;for(let i=0;i<8;i++){const b=this.u8();v+=(b&127)*scale;if(b<128){if(!Number.isSafeInteger(v))break;return v;}scale*=128;}throw Error('네트워크 정수 오류');}
  int(){const v=this.uint();return v%2?-(v+1)/2:v/2;}
  blob(limit=65536){const n=this.uint();if(n>limit)throw Error('네트워크 자료가 너무 커요.');const at=this.need(n);return this.bytes.subarray(at,at+n);}
  text(limit=65536){return decoder.decode(this.blob(limit));}
}
const limit=(v,max)=>Math.max(-max,Math.min(max,Number.isFinite(v)?v:0));
export const turn=degrees=>Math.round((degrees%360+360)%360/360*65536)%65536,degrees=value=>{const d=value/65536*360;return d>180?d-360:d;};
const vec=(write,read)=>({write:(w,v)=>{for(let i=0;i<3;i++)write(w,v[i]);},read:r=>[read(r),read(r),read(r)]});
const json={write:(w,v)=>w.text(JSON.stringify(v)),read:r=>JSON.parse(r.text(262144))};
// Order is the wire format: the index is the bit in a record's field mask. Add new fields at the end.
export const replicaFields=[
  {key:'position',...vec((w,v)=>w.int(Math.round(limit(v,1e6)*1000)),r=>limit(r.int()/1000,1e6))},
  {key:'rotation',...vec((w,v)=>w.u16(turn(v)),r=>degrees(r.u16()))},
  {key:'scale',...vec((w,v)=>w.f32(v),r=>limit(r.f32(),1e4))},
  {key:'velocity',...vec((w,v)=>w.int(Math.round(limit(v,1e4)*100)),r=>limit(r.int()/100,1e4))},
  {key:'flags',write:(w,v)=>w.u8(v),read:r=>r.u8()},          // 1 visible, 2 crouched, 4 grounded, 8 collision on, 16 dead
  {key:'owner',write:(w,v)=>w.text(v),read:r=>r.text(160)},
  {key:'parent',write:(w,v)=>w.text(v),read:r=>r.text(400)},
  {key:'health',write:(w,v)=>w.f32(v),read:r=>r.f32()},
  {key:'attachment',...json},{key:'ragdoll',...json},{key:'destruction',...json},{key:'animation',...json},{key:'properties',...json},{key:'variables',...json},
];
export const encodeField=(field,value)=>{const w=new ByteWriter(16);field.write(w,value);return w.done();};
export const sameBytes=(a,b)=>{if(a===b)return true;if(!a||!b||a.length!==b.length)return false;for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;return true;};

// One player command per fixed step. Move is -1..1 per axis; look is the rotation of the pawn. A command that equals the
// one before it takes a single byte, so many old commands can be repeated in every packet against loss.
export const quantizeCommand=c=>({direction:c.direction.map(v=>Math.round(limit(v,1)*127)/127),look:c.look.map(v=>degrees(turn(v))),jump:!!c.jump,crouch:!!c.crouch});
export function writeCommands(w,from,commands){w.uint(from).u8(commands.length);let last=null;for(const c of commands){const move=c.direction.map(v=>Math.round(v*127)),look=c.look.map(turn),still=last&&move.every((v,i)=>v===last.move[i]),same=last&&look.every((v,i)=>v===last.look[i]);w.u8((c.jump?1:0)|(c.crouch?2:0)|(still?0:4)|(same?0:8));if(!still)for(const v of move)w.u8(v+127);if(!same)for(const v of look)w.u16(v);last={move,look};}return w;}
export function readCommands(r,max=64){const from=r.uint(),count=r.u8(),out=[];if(count>max)throw Error('입력 명령이 너무 많아요.');let direction,look;for(let i=0;i<count;i++){const bits=r.u8();if(bits&4)direction=[r.u8(),r.u8(),r.u8()].map(v=>{if(v>254)throw Error('입력 명령 오류');return (v-127)/127;});if(bits&8)look=[r.u16(),r.u16(),r.u16()].map(degrees);if(!direction||!look)throw Error('입력 명령 오류');out.push({direction,look,jump:!!(bits&1),crouch:!!(bits&2)});}return {from,commands:out};}
