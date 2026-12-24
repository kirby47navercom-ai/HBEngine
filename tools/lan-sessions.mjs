// Session provider for the local network and direct addresses (interface: prototype/session-provider.js). Node only, no
// platform calls, so it also runs in the headless server on Linux.
//
// Security uses only Node's own cryptography: a TLS 1.2 connection with an ephemeral X25519 exchange and a pre-shared key
// (ECDHE-PSK, RFC 7905) carries reliable messages and proves that both sides know the session key. Unreliable messages go
// over UDP on the same port number, sealed with ChaCha20-Poly1305 under keys that TLS exports for exactly this purpose
// (RFC 5705), one key per direction, a counter as nonce and a replay window. Where UDP is blocked they use TLS instead.
// ponytail: the key is shared by everyone who may join, so a player who knows it could pose as the server to another
// player on the same network path. Certificates (per-server identity) would close that; Node cannot create them itself.
import './node-guard.mjs';
import tls from 'node:tls';
import net from 'node:net';
import dgram from 'node:dgram';
import os from 'node:os';
import {createCipheriv,createDecipheriv,randomBytes,randomInt,scryptSync} from 'node:crypto';
import {validSessionInfo} from '../prototype/session-provider.js';

export const LAN_PORT=47800,LAN_PORTS=16;
const QUERY=0x51,REPLY=0x52,DATA=0x44,HEADER=11,TAG=16,MAX_DATAGRAM=1150,MAX_FRAME=1048576+64,ALIVE_MS=1000,DEAD_MS=10000,UDP_DEAD_MS=5000;
const suite={ciphers:'ECDHE-PSK-CHACHA20-POLY1305',minVersion:'TLSv1.2',maxVersion:'TLSv1.2',ecdhCurve:'X25519'};
const letters='ABCDEFGHJKMNPQRSTVWXYZ23456789';
export const randomCode=length=>Array.from({length},()=>letters[randomInt(letters.length)]).join('');
// Join code = 4 public letters that find the session + 8 secret letters (about 39 bits, stretched with scrypt; the
// ephemeral exchange means a listener cannot test guesses, only someone who can answer connections in its place).
export const splitCode=code=>{const plain=String(code||'').toUpperCase().replace(/[^A-Z0-9]/g,'');return plain.length===12?{locator:plain.slice(0,4),key:plain.slice(4)}:null;};
const showCode=(locator,key)=>[locator,key.slice(0,4),key.slice(4)].join('-');
const derive=(key,session)=>scryptSync(key.normalize('NFC'),'hbengine-session:'+session,32,{N:16384,r:8,p:1});
const loopback=address=>address==='::1'||address.startsWith('127.');

class LanConnection{
  constructor(socket,{server,udp,id,remote,release}){
    Object.assign(this,{socket,server,udp,id:String(id),number:id,remote,release,maxDatagram:MAX_DATAGRAM,peer:null,sent:0,highest:-1,seen:new Set(),chunks:[],size:0,queue:[],closed:false,handler:null,closeHandler:null,udpHeard:0,heard:Date.now(),traffic:{udpOut:0,udpIn:0,tcpOut:0,tcpIn:0,refused:0}});
    const material=socket.exportKeyingMaterial(88,'EXPORTER-hbengine-datagram',Buffer.alloc(0)),part=(a,b)=>material.subarray(a,b),client={key:part(0,32),iv:part(64,76)},host={key:part(32,64),iv:part(76,88)};
    this.out=server?host:client;this.in=server?client:host;
    socket.setNoDelay(true);socket.on('data',data=>this.receive(data));socket.on('error',()=>{});socket.on('close',()=>this.finish(this.reason||'lost'));
    this.timer=setInterval(()=>this.alive(),ALIVE_MS);this.timer.unref?.();
  }
  get onmessage(){return this.handler;}set onmessage(fn){this.handler=fn;if(fn)for(const [bytes,reliable] of this.queue.splice(0))fn(bytes,reliable);}
  get onclose(){return this.closeHandler;}set onclose(fn){this.closeHandler=fn;if(fn&&this.closed&&!this.told){this.told=true;fn(this.reason);}}
  deliver(bytes,reliable){if(this.closed)return;if(this.handler)this.handler(bytes,reliable);else if(this.queue.length<4096)this.queue.push([bytes,reliable]);}
  alive(){const now=Date.now();if(now-this.heard>DEAD_MS){this.reason='lost';this.socket.destroy();return;}this.frame(3,Buffer.alloc(0));if(this.peer||!this.server)this.seal(Buffer.alloc(0));}
  frame(kind,bytes){if(this.closed||this.socket.destroyed)return;if(this.socket.writableLength>8388608){this.reason='slow';this.socket.destroy();return;}const head=Buffer.alloc(5);head.writeUInt32LE(bytes.length+1,0);head[4]=kind;this.socket.write(Buffer.concat([head,bytes]));this.traffic.tcpOut+=bytes.length+5;}
  receive(data){
    if(this.closed)return;
    this.heard=Date.now();this.traffic.tcpIn+=data.length;this.chunks.push(data);this.size+=data.length;
    while(this.size>=5){
      let all=this.chunks.length>1?Buffer.concat(this.chunks):this.chunks[0];const length=all.readUInt32LE(0);if(length<1||length>MAX_FRAME){this.reason='protocol';this.socket.destroy();return;}
      if(all.length<length+4){this.chunks=[all];return;}
      const kind=all[4],body=all.subarray(5,length+4);all=all.subarray(length+4);this.chunks=all.length?[all]:[];this.size=all.length;
      if(kind===0||kind===1)this.deliver(new Uint8Array(body),kind===0);else if(kind===2){this.reason=body.toString('utf8').slice(0,80)||'closed';}else if(kind===4&&!this.server){this.number=body.readUInt32LE(0);this.startUdp?.();}
      if(this.closed)return;
    }
  }
  nonce(side,counter){const iv=Buffer.from(side.iv);for(let i=0;i<6;i++)iv[11-i]^=Math.floor(counter/2**(8*i))&255;return iv;}
  seal(bytes){
    if(this.closed)return;const head=Buffer.alloc(HEADER),counter=this.sent++;head[0]=DATA;head.writeUInt32LE(this.number,1);head.writeUIntLE(counter,5,6);
    const cipher=createCipheriv('chacha20-poly1305',this.out.key,this.nonce(this.out,counter),{authTagLength:TAG});cipher.setAAD(head,{plaintextLength:bytes.length});
    const packet=Buffer.concat([head,cipher.update(bytes),cipher.final(),cipher.getAuthTag()]);this.traffic.udpOut+=packet.length;
    if(this.server)this.udp.send(packet,this.peer.port,this.peer.address,()=>{});else this.udp?.send(packet,()=>{});
  }
  open(packet,from){
    if(this.closed||packet.length<HEADER+TAG)return;const counter=packet.readUIntLE(5,6);
    if(counter<=this.highest-1024||this.seen.has(counter)){this.traffic.refused++;return;}
    let bytes;try{const head=packet.subarray(0,HEADER),body=packet.subarray(HEADER,packet.length-TAG),decipher=createDecipheriv('chacha20-poly1305',this.in.key,this.nonce(this.in,counter),{authTagLength:TAG});decipher.setAAD(head,{plaintextLength:body.length});decipher.setAuthTag(packet.subarray(packet.length-TAG));bytes=Buffer.concat([decipher.update(body),decipher.final()]);}catch{this.traffic.refused++;return;}
    this.seen.add(counter);if(counter>this.highest){this.highest=counter;if(this.server)this.peer={address:from.address,port:from.port};if(this.seen.size>2048)for(const old of this.seen)if(old<=counter-1024)this.seen.delete(old);}
    const first=!this.udpHeard;this.heard=this.udpHeard=Date.now();this.traffic.udpIn+=packet.length;if(first)this.seal(Buffer.alloc(0));if(bytes.length)this.deliver(new Uint8Array(bytes),false);
  }
  send(bytes,reliable){
    if(this.closed)return;const body=Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength);if(body.length>1048576)throw Error('보낼 메시지가 1 MB를 넘었어요. 나눠서 보내세요.');
    if(reliable)return this.frame(0,body);if(body.length>MAX_DATAGRAM)throw Error('유실 가능 메시지는 '+MAX_DATAGRAM+'바이트까지예요.');
    if(this.udpHeard&&Date.now()-this.udpHeard<UDP_DEAD_MS&&(this.udp||this.peer))this.seal(body);else this.frame(1,body);
  }
  close(reason='closed'){if(this.closed)return;this.reason=reason;this.frame(2,Buffer.from(reason));this.socket.end();setTimeout(()=>this.socket.destroy(),500).unref?.();this.finish(reason);}
  finish(reason){if(this.closed)return;this.closed=true;this.reason=reason;clearInterval(this.timer);this.release?.(this);if(this.closeHandler){this.told=true;this.closeHandler(reason);}}
  stats(){return {buffered:this.socket.writableLength||0,transport:this.udpHeard&&Date.now()-this.udpHeard<UDP_DEAD_MS?'udp':'tls',cipher:suite.ciphers,...this.traffic};}
}

export function createLanSessions({bind=process.env.HB_NET_BIND||'0.0.0.0',port}={}){
  const open=new Set(),connections=new Set(),local=loopback(bind);
  const targets=()=>{const out=new Set(['127.0.0.1']);if(!local)for(const rows of Object.values(os.networkInterfaces()))for(const row of rows||[])if(row.family==='IPv4'&&!row.internal){const a=row.address.split('.').map(Number),m=row.netmask.split('.').map(Number);out.add(a.map((v,i)=>v&m[i]|~m[i]&255).join('.'));}return [...out];};
  // Asks machines for their sessions; the same question and answer serve the local network and one known address.
  async function ask(rows,timeout,done){
    const nonce=randomBytes(8).toString('hex'),found=new Map(),socket=dgram.createSocket('udp4');let finish;const end=new Promise(resolve=>finish=resolve),started=performance.now();
    socket.on('error',()=>{});socket.on('message',(data,from)=>{try{
      if(data[0]!==REPLY||data.length>4096)return;const reply=JSON.parse(data.subarray(1).toString('utf8'));if(reply.nonce!==nonce||!/^[0-9a-f]{32}$/.test(reply.id)||!/^[A-Z0-9]{4}$/.test(reply.locator)||!validSessionInfo(reply.info)||reply.key!==undefined&&(typeof reply.key!=='string'||reply.key.length>200))return;
      found.set(reply.id,{...reply.info,id:reply.id,provider:'lan',address:from.address+':'+from.port,ping:Math.round(performance.now()-started),locator:reply.locator,key:reply.key});if(done?.([...found.values()]))finish();
    }catch{}});
    await new Promise((resolve,reject)=>{socket.once('error',reject);socket.bind(0,local?'127.0.0.1':'0.0.0.0',resolve);});
    // Questions are as large as answers, so a forged sender address gains an attacker nothing.
    const body=Buffer.alloc(1200,32);body[0]=QUERY;body.write(JSON.stringify({hb:1,nonce}),1);const send=()=>{for(const [address,at] of rows)socket.send(body,at,address,()=>{});};
    try{socket.setBroadcast(true);send();const again=setInterval(send,Math.max(100,timeout/3)),stop=setTimeout(finish,timeout);await end;clearInterval(again);clearTimeout(stop);}finally{socket.close();}
    return [...found.values()];
  }
  const everywhere=()=>targets().flatMap(address=>Array.from({length:LAN_PORTS},(_,i)=>[address,LAN_PORT+i]));
  const parse=address=>{const match=/^\s*(\[[^\]]+\]|[^:\s]+)(?::(\d{1,5}))?\s*$/.exec(String(address||''));const at=match?.[2]?Number(match[2]):undefined;if(!match||at!==undefined&&(at<1||at>65535))throw Error('주소는 "192.168.0.5" 또는 "192.168.0.5:47800"처럼 적어 주세요.');return {host:match[1].replace(/^\[|\]$/g,''),port:at};};
  const lookup=async address=>{const {host,port:at}=parse(address);return at?[[host,at]]:Array.from({length:LAN_PORTS},(_,i)=>[host,LAN_PORT+i]);};
  const strip=({locator,key,...row})=>row;
  const provider={
    id:'lan',title:'LAN · 직접 주소',available:()=>({ok:true}),
    async host(info,onConnection,{key,port:wanted=port}={}){
      const id=randomBytes(16).toString('hex'),locator=randomCode(4),secret=key||randomCode(8),psk=derive(secret,id);let current={...info},numbers=1,closed=false;if(!validSessionInfo(current))throw Error('세션 이름·인원·자료를 확인하세요.');
      const mine=new Map(),server=tls.createServer({...suite,handshakeTimeout:5000,pskCallback:(_socket,identity)=>identity===id?psk:null}),udp=dgram.createSocket('udp4');server.maxConnections=Math.max(64,info.maxPlayers*2);
      server.on('tlsClientError',()=>{});udp.on('error',()=>{});
      server.on('secureConnection',socket=>{
        const number=numbers++,connection=new LanConnection(socket,{server:true,udp,id:number,remote:(socket.remoteAddress||'').replace('::ffff:','')+':'+socket.remotePort,release:c=>{mine.delete(c.number);connections.delete(c);}});
        mine.set(number,connection);connections.add(connection);const hello=Buffer.alloc(4);hello.writeUInt32LE(number);connection.frame(4,hello);onConnection(connection);
      });
      udp.on('message',(data,from)=>{
        if(data[0]===DATA&&data.length>=HEADER+TAG){mine.get(data.readUInt32LE(1))?.open(data,from);return;}
        if(data[0]!==QUERY||data.length<1200)return;let nonce;try{nonce=JSON.parse(data.subarray(1).toString('utf8')).nonce;}catch{return;}if(!/^[0-9a-f]{16}$/.test(nonce||''))return;
        udp.send(Buffer.concat([Buffer.from([REPLY]),Buffer.from(JSON.stringify({nonce,id,locator,info:current,...(current.visibility==='public'?{key:secret}:{})}))]),from.port,from.address,()=>{});
      });
      const listen=at=>new Promise((resolve,reject)=>{const failed=error=>{server.off('listening',ready);reject(error);},ready=()=>{server.off('error',failed);server.on('error',()=>{});const bound=server.address().port,udpFailed=error=>{server.close();reject(error);};udp.once('error',udpFailed);udp.bind(bound,bind,()=>{udp.off('error',udpFailed);resolve(bound);});};server.once('error',failed);server.once('listening',ready);server.listen(at,bind);});
      const used=[];let bound;for(const at of wanted!==undefined?[wanted]:Array.from({length:LAN_PORTS},(_,i)=>LAN_PORT+i))try{bound=await listen(at);break;}catch(error){used.push(at+' '+error.code);if(!['EADDRINUSE','EACCES'].includes(error.code))break;}
      if(!bound)throw Error('세션 포트를 열지 못했어요 ('+used.join(', ')+'). 다른 포트를 정하거나 그 포트를 쓰는 프로그램을 닫아 주세요.');
      const session={id,code:key?undefined:showCode(locator,secret),key:secret,port:bound,address:(local||bind!=='0.0.0.0'?bind:targets().length>1?Object.values(os.networkInterfaces()).flat().find(r=>r.family==='IPv4'&&!r.internal).address:'127.0.0.1')+':'+bound,
        update(patch){const next={...current,...patch};if(!validSessionInfo(next))throw Error('세션 정보를 확인하세요.');current=next;},
        async close(reason='closed'){if(closed)return;closed=true;open.delete(session);for(const connection of [...mine.values()])connection.close(reason);await Promise.all([new Promise(resolve=>{server.close(resolve);setTimeout(resolve,700);}),new Promise(resolve=>{try{udp.close(resolve);}catch{resolve();}})]);}};
      open.add(session);return session;
    },
    async list({timeout=1000,address}={}){return (await ask(address?await lookup(address):everywhere(),timeout)).filter(row=>row.visibility==='public').map(strip);},
    async connect(target,{timeout=8000,signal}={}){
      const code=target?.code&&splitCode(target.code);if(target?.code&&!code)throw Error('참가 코드는 "ABCD-EFGH-JKMN"처럼 12글자예요.');if(!target?.code&&!target?.id&&!target?.address)throw Error('참가할 세션·코드·주소 중 하나를 정해 주세요.');
      const match=row=>code?row.locator===code.locator:target.id?row.id===target.id:true,rows=(await ask(target.address?await lookup(target.address):everywhere(),Math.min(timeout,2500),all=>all.some(match))).filter(match),row=rows[0];
      if(!row)throw Error(code?'이 코드의 세션을 찾지 못했어요. 코드와 같은 네트워크인지 확인해 주세요.':'세션이 응답하지 않아요. 주소와 방화벽을 확인하고 세션이 열려 있는지 봐 주세요.');
      const key=code?.key||target.key||row.key;if(!key)throw Error('비공개 세션이에요. 참가 코드나 키를 적어 주세요.');
      const {host,port:at}=parse(row.address),psk=derive(key,row.id);
      return new Promise((resolve,reject)=>{
        const socket=tls.connect({...suite,host,port:at,checkServerIdentity:()=>undefined,pskCallback:()=>({psk,identity:row.id})}),fail=message=>{clearTimeout(timer);signal?.removeEventListener('abort',aborted);socket.destroy();reject(Error(message));},timer=setTimeout(()=>fail('세션 연결 시간이 지났어요.'),timeout),aborted=()=>fail('세션 연결을 취소했어요.');
        signal?.addEventListener('abort',aborted,{once:true});const refused=error=>fail(/BAD_RECORD_MAC|DECRYPT|HANDSHAKE|ALERT/.test(error.code||'')?'참가 코드나 키가 맞지 않아요.':'세션에 연결하지 못했어요: '+(error.code||error.message));socket.once('error',refused);
        socket.once('secureConnect',()=>{clearTimeout(timer);signal?.removeEventListener('abort',aborted);socket.off('error',refused);
          const udp=dgram.createSocket(net.isIPv6(host)?'udp6':'udp4'),connection=new LanConnection(socket,{server:false,udp:null,id:0,remote:row.address,release:c=>{connections.delete(c);clearInterval(probe);try{udp.close();}catch{}}});let probe;connections.add(connection);connection.info=strip(row);
          connection.startUdp=()=>udp.connect(at,host,error=>{if(error||connection.closed)return;connection.udp=udp;connection.seal(Buffer.alloc(0));probe=setInterval(()=>{if(connection.udpHeard)clearInterval(probe);else connection.seal(Buffer.alloc(0));},200);probe.unref?.();});
          udp.on('error',()=>{});udp.on('message',(data,from)=>{if(data[0]===DATA)connection.open(data,from);});resolve(connection);});
      });
    },
    async dispose(){await Promise.all([...open].map(session=>session.close('closed')));for(const connection of [...connections])connection.close('closed');},
  };
  return provider;
}
