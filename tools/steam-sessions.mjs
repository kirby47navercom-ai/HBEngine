// Multiplayer sessions over Steam (prototype/session-provider.js): a lobby is the published session, and Steam's networking
// messages carry the bytes. Steam relays, encrypts and proves who sent each message, so no port is opened and no address is
// shown. Only members of the lobby are listened to.
// A message is [kind, connection number (4 bytes, chosen by the guest), payload].
import {randomInt} from 'node:crypto';
import {validSessionInfo} from '../prototype/session-provider.js';
const LOSSY=0,PART=1,LAST=2,HELLO=3,WELCOME=4,CLOSE=5,ALIVE=6,HEAD=5,MAX_DATAGRAM=1150,MAX_PART=256*1024,MAX_MESSAGE=1048576,ALIVE_MS=1000,DEAD_MS=10000;
const infoKey='hbsession',mark='hbopen',idText=/^\d{1,20}$/;

class SteamConnection{
  constructor(net,user,number){Object.assign(this,{net,user,number,id:user+':'+number,remote:user,userId:user,maxDatagram:MAX_DATAGRAM,closed:false,heard:Date.now(),spoke:0,parts:[],size:0,waiting:[],traffic:{in:0,out:0,refused:0}});
    this.timer=setInterval(()=>{const now=Date.now();if(now-this.heard>DEAD_MS)this.finish('lost');else if(now-this.spoke>=ALIVE_MS)this.write(ALIVE);},ALIVE_MS/2);this.timer.unref?.();}
  set onmessage(handler){this.messageHandler=handler;if(handler)for(const row of this.waiting.splice(0))handler(...row);}
  get onmessage(){return this.messageHandler;}
  set onclose(handler){this.closeHandler=handler;if(this.closed&&handler&&!this.told){this.told=true;handler(this.reason);}}
  get onclose(){return this.closeHandler;}
  write(kind,body=new Uint8Array(0)){this.spoke=Date.now();this.traffic.out+=body.length+HEAD;this.net.write(this.user,this.number,kind,body);}
  send(bytes,reliable){
    if(this.closed)return;if(bytes.length>MAX_MESSAGE)throw Error('보낼 메시지가 1 MB를 넘었어요. 나눠서 보내세요.');
    if(!reliable){if(bytes.length>MAX_DATAGRAM)throw Error('유실 가능 메시지는 '+MAX_DATAGRAM+'바이트까지예요.');this.write(LOSSY,bytes);return;}
    let at=0;while(bytes.length-at>MAX_PART){this.write(PART,bytes.subarray(at,at+MAX_PART));at+=MAX_PART;}this.write(LAST,bytes.subarray(at));
  }
  receive(kind,body){
    if(this.closed)return;this.heard=Date.now();this.traffic.in+=body.length+HEAD;
    if(kind===LOSSY)this.deliver(new Uint8Array(body),false);
    else if(kind===PART||kind===LAST){this.size+=body.length;if(this.size>MAX_MESSAGE)return this.close('protocol');this.parts.push(body);if(kind===LAST){const whole=this.parts.length===1?body:Buffer.concat(this.parts);this.parts=[];this.size=0;this.deliver(new Uint8Array(whole),true);}}
    else if(kind===CLOSE)this.finish(body.toString('utf8').replace(/[^\w-]/g,'').slice(0,40)||'closed');
  }
  deliver(bytes,reliable){if(this.messageHandler)this.messageHandler(bytes,reliable);else if(this.waiting.length<256)this.waiting.push([bytes,reliable]);else this.close('protocol');}
  close(reason='closed'){if(this.closed)return;this.write(CLOSE,Buffer.from(reason));this.finish(reason);}
  finish(reason){if(this.closed)return;this.closed=true;this.reason=reason;clearInterval(this.timer);this.release?.(this);if(this.closeHandler){this.told=true;this.closeHandler(reason);}}
  stats(){return {buffered:0,transport:'steam',...this.traffic};}
}

// send(call,values): one command to the player process. lobby and info: of the Steam platform (tools/steam-platform.mjs).
export function createSteamSessions({send,lobby,info,log=()=>{}}){
  let started=null,hosted=null,entering=null,guest=null,queue=null,entered='';// entered: the lobby that joining a session opened
  const depart=id=>{if(entered===id){entered='';if(lobby.state()?.id===id)lobby.leave();}};
  const start=()=>started??=send('netStart').catch(error=>{started=null;throw error;});
  // Messages of one moment travel together, in order.
  const net={write(user,number,kind,body){
    const bytes=Buffer.alloc(HEAD+body.length);bytes[0]=kind;bytes.writeUInt32LE(number,1);bytes.set(body,HEAD);const row={id:user,data:bytes.toString('base64'),reliable:kind!==LOSSY&&kind!==ALIVE};
    if(queue){queue.push(row);return;}queue=[row];queueMicrotask(()=>{const messages=queue;queue=null;send('netSend',{messages}).catch(error=>log('Steam 전송: '+error.message));});}};
  const members=async id=>(await send('lobbyState',{id})).members.map(m=>m.id);
  const nothing=()=>{throw Error('들어갈 Steam 세션을 고르세요. 세션 찾기 결과, 초대받은 로비 ID, 참가 코드 중 하나가 필요해요.');};
  const provider={
    id:'steam',title:'Steam',available:()=>({ok:true}),user:()=>{const row=info();return {id:row.userId,name:row.userName};},
    // One message that the player process received; from is the sender's Steam ID as Steam vouches for it.
    receive({from,data}){
      const bytes=Buffer.from(data,'base64');if(bytes.length<HEAD||!idText.test(from))return;const kind=bytes[0],number=bytes.readUInt32LE(1),body=bytes.subarray(HEAD);
      if(hosted){
        const known=hosted.connections.get(from);if(known?.number===number&&number){if(kind!==HELLO)known.receive(kind,body);else known.write(WELCOME);return;}
        if(kind===HELLO&&number)void hosted.meet(from,number);return;}
      if(entering&&from===entering.owner&&number===entering.number){if(kind===WELCOME)entering.welcome();else if(kind===CLOSE)entering.refuse();return;}
      if(guest&&from===guest.user&&number===guest.number&&kind!==WELCOME)guest.receive(kind,body);
    },
    async host(first,onConnection){
      if(hosted)throw Error('이미 Steam 세션을 열었어요.');if(!validSessionInfo(first))throw Error('세션 이름·인원·자료를 확인하세요.');if(first.maxPlayers>250)throw Error('Steam 로비는 250명까지예요.');await start();
      // A lobby the game already opened becomes the session and stays when the session ends.
      const own=lobby.state(),kept=!!own?.isOwner,id=kept?own.id:await lobby.create({access:first.visibility==='public'?'public':'private',maxMembers:first.maxPlayers});let current={...first},closed=false;
      const publish=()=>{lobby.setData(infoKey,JSON.stringify(current));};lobby.setData(mark,'1');publish();
      const connections=new Map(),checking=new Set();
      // Steam holds a member's first message back until this side has written to them; a member without a connection is greeted.
      const greet=async()=>{for(const user of await members(id))if(user!==info().userId&&!connections.has(user))net.write(user,0,ALIVE,Buffer.alloc(0));},timer=setInterval(()=>{void greet().catch(()=>{});},ALIVE_MS);timer.unref?.();void greet().catch(()=>{});
      hosted={connections,async meet(user,number){
        if(checking.has(user))return;checking.add(user);try{
          if(!(await members(id)).includes(user)||closed)return;connections.get(user)?.finish('lost');
          const connection=new SteamConnection(net,user,number);connection.release=c=>{if(connections.get(user)===c)connections.delete(user);};connections.set(user,connection);connection.write(WELCOME);onConnection(connection);
        }catch(error){log('Steam 참가 확인: '+error.message);}finally{checking.delete(user);}}};
      return {id,code:id,update(patch){const next={...current,...patch};if(!validSessionInfo(next))throw Error('세션 정보를 확인하세요.');current=next;if(!closed)publish();},
        async close(reason='closed'){if(closed)return;closed=true;clearInterval(timer);const users=[...connections.keys()];for(const connection of [...connections.values()])connection.close(reason);hosted=null;
          if(kept)lobby.setData(mark,'0');else lobby.leave();await new Promise(resolve=>setTimeout(resolve,200));for(const user of users)await send('netClose',{id:user}).catch(()=>{});}};
    },
    async list({timeout=5000}={}){
      const rows=await Promise.race([lobby.find({key:mark,value:'1'}),new Promise(resolve=>setTimeout(resolve,Math.max(timeout,5000),[]))]),out=[];
      for(const row of rows){let found;try{found=JSON.parse(row.data?.[infoKey]);}catch{continue;}if(validSessionInfo(found)&&found.visibility==='public'&&idText.test(row.id))out.push({...found,id:row.id,provider:'steam'});}return out;
    },
    async connect(target,{timeout=8000,signal}={}){
      const id=String(target?.id||target?.code||'').trim();if(!idText.test(id))nothing();if(hosted||entering)throw Error('이미 Steam 세션을 열거나 들어가는 중이에요.');await start();
      if(lobby.state()?.id!==id){await lobby.join(id);entered=id;}const state=lobby.state(),owner=state?.ownerId;if(!owner||owner===info().userId){depart(id);throw Error('이 로비에는 열린 세션이 없어요.');}
      guest?.finish('lost');const number=randomInt(1,2**32);
      try{
        await new Promise((resolve,reject)=>{const again=setInterval(()=>net.write(owner,number,HELLO,Buffer.alloc(0)),500),done=(end,value)=>{clearInterval(again);clearTimeout(timer);signal?.removeEventListener('abort',stop);entering=null;end(value);},stop=()=>done(reject,Error('세션 연결을 취소했어요.')),timer=setTimeout(()=>done(reject,Error('Steam 세션의 호스트가 응답하지 않아요.')),timeout);
          entering={owner,number,welcome:()=>done(resolve),refuse:()=>done(reject,Error('호스트가 연결을 거절했어요.'))};signal?.addEventListener('abort',stop,{once:true});if(signal?.aborted)stop();else net.write(owner,number,HELLO,Buffer.alloc(0));});
      }catch(error){depart(id);throw error;}
      const connection=guest=new SteamConnection(net,owner,number);connection.info={...JSON.parse(state.data?.[infoKey]||'{}'),id,provider:'steam'};
      connection.release=c=>{if(guest!==c)return;guest=null;if(c.reason!=='lost')depart(id);setTimeout(()=>{if(!guest&&!entering)void send('netClose',{id:owner}).catch(()=>{});},200).unref?.();};return connection;
    },
    invite(){lobby.invite();},
    async dispose(){guest?.close('closed');for(const connection of hosted?[...hosted.connections.values()]:[])connection.close('closed');},
  };
  return provider;
}
