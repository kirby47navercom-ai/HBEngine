// Multiplayer sessions over Steam lobbies, against a stand-in for Steam's lobby and message services: publish, find, join,
// large messages, strangers kept out, loss and return, the host leaving. Real Steam is not part of this check;
// check-platform-services sends the same messages through the player and a stand-in DLL.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {createSteamSessions} from './steam-sessions.mjs';
import {registerSessionProvider} from '../prototype/session-provider.js';
import {NetworkSession} from '../prototype/network-session.js';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),until=async(test,what,ms=6000)=>{const end=Date.now()+ms;while(!test()){if(Date.now()>end)throw Error('waited for: '+what);await wait(10);}};
const lobbies=new Map(),players=new Map(),accepted=new Set(),held=[];let serial=0,line=true;
// Steam holds a message back until its receiver has written to the sender.
const deliver=(from,to,data)=>{if(!line)return;if(!accepted.has(to+'>'+from)){held.push([from,to,data]);return;}setTimeout(()=>players.get(to)?.receive({type:'netData',from,data}),5);};
function player(id){
  let mine=null;const view=l=>({id:l.id,members:l.members.map(m=>({id:m,name:'N'+m})),ownerId:l.owner,isOwner:l.owner===id,data:{...l.data}});
  const send=async(call,values)=>{await wait(1);if(call==='lobbyState')return view(lobbies.get(values.id));
    if(call==='netSend')for(const m of values.messages){accepted.add(id+'>'+m.id);for(const row of held.splice(0))deliver(...row);deliver(id,m.id,m.data);}if(call==='netClose')accepted.delete(id+'>'+values.id);return {};};
  const lobby={state:()=>mine&&view(lobbies.get(mine)),async create({maxMembers}){mine=String(1000+ ++serial);lobbies.set(mine,{id:mine,owner:id,members:[id],max:maxMembers,data:{}});return mine;},
    async join(to){const l=lobbies.get(to);if(!l)throw Error('로비에 들어가지 못했어요.');if(!l.members.includes(id))l.members.push(id);mine=to;return to;},leave(){const l=lobbies.get(mine);mine=null;if(l)l.members=l.members.filter(m=>m!==id);},
    setData(key,value){lobbies.get(mine).data[key]=value;},async find({key,value}){return [...lobbies.values()].filter(l=>l.members.length&&l.data[key]===value).map(view);},invite(){}};
  const sessions=createSteamSessions({send,lobby,info:()=>({userId:id,userName:'이름'+id})});players.set(id,sessions);registerSessionProvider({...sessions,id:'steam-'+id});return {sessions,lobby,session:new NetworkSession({game:'G',version:'1'}),provider:'steam-'+id,send};
}
const a=player('1'),b=player('2'),stranger=player('3');
try{
  // The byte layer: order, sizes and a stranger who knows the numbers.
  const got=[];let onHost;const hosted=await a.sessions.host({name:'방',players:1,maxPlayers:4,joinable:true,visibility:'public',state:'lobby',game:'G',version:'1',data:{map:'m'}},c=>{onHost=c;c.onmessage=(bytes,reliable)=>got.push([Buffer.from(bytes),reliable]);});
  const [row]=await b.sessions.list();assert.deepEqual([row.name,row.id,row.provider,row.data.map],['방',hosted.id,'steam','m']);
  const link=await b.sessions.connect({id:row.id});assert.equal(onHost.userId,'2');const big=randomBytes(700000);link.send(Buffer.from('one'),true);link.send(big,true);link.send(Buffer.from('two'),true);link.send(Buffer.from('maybe'),false);await until(()=>got.length===4,'four messages');
  assert.deepEqual(got.map(([bytes,reliable])=>[bytes.length,reliable]),[[3,true],[700000,true],[3,true],[5,false]]);assert(got[1][0].equals(big));assert.throws(()=>link.send(Buffer.alloc(2000),false),/1150/);
  let answer='';link.onmessage=bytes=>{answer=Buffer.from(bytes).toString();};onHost.send(Buffer.from('back'),true);await until(()=>answer==='back','the answer');
  for(const kind of [0,2,3])a.sessions.receive({from:'3',data:Buffer.concat([Buffer.from([kind]),Buffer.from(new Uint32Array([link.number]).buffer),Buffer.from('evil')]).toString('base64')});for(const data of ['','AAAA','!!'])a.sessions.receive({from:'2',data});await wait(50);assert.equal(got.length,4,'a stranger is not heard');
  await assert.rejects(stranger.sessions.connect({id:'x'}),/고르세요/);await assert.rejects(stranger.sessions.connect({id:'999'}),/들어가지/);
  let ended='';link.onclose=reason=>{ended=reason;};await hosted.close('hostLeft');await until(()=>ended,'the guest hears it');assert.equal(ended,'hostLeft');assert.equal(b.lobby.state(),null,'the guest left the lobby too');assert.equal((await b.sessions.list()).length,0);
  // The same through the engine's sessions: names, start, a private code, a dropped line and coming back.
  await a.session.host({name:'비공개',visibility:'private',provider:a.provider,reconnectTime:30});const code=a.session.hosted.code;assert.equal((await b.sessions.list()).length,0,'private sessions are not listed');
  await b.session.join({code},{provider:b.provider});await until(()=>a.session.players.size===2&&b.session.state==='lobby','the guest is in the lobby');const guest=[...a.session.players.values()][1];assert.deepEqual([guest.name,guest.userId],['이름2','2']);
  a.session.state=b.session.state='playing';// coming back is for a running game
  line=false;guest.connection.inner.finish('lost');await until(()=>!guest.connected,'the host notices');line=true;b.session.connection.close?.('lost');await until(()=>guest.connected&&b.session.connection,'the guest is back',12000);assert.equal(a.session.players.size,2);
  await a.session.leave();await until(()=>b.session.state==='none','the session ends for the guest');
  console.log(JSON.stringify({passed:true,realSteam:'not tested',bytes:big.length}));process.exit(0);
}catch(error){console.error(error);process.exit(1);}
