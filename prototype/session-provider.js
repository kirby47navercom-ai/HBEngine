// How a multiplayer session finds other players and moves bytes. The multiplayer code (network-session.js) only talks to
// this interface, so LAN/direct address (tools/lan-sessions.mjs) and a store service such as Steam lobbies are
// interchangeable. No Node or browser API here: providers bring their own.
//
// A provider is an object:
//   id, title                       'lan', 'steam' … (id: letters, digits, '-')
//   available()                     → {ok:true} or {ok:false,reason:'Korean sentence saying what to do'}. Must not throw.
//   async host(info,onConnection)   Publishes a session and accepts players. info = SessionInfo below.
//                                   → HostedSession {id,code?,address?,update(patch),close(reason)}
//                                   onConnection(connection) is called once for each player whose secure channel is ready.
//   async list({timeout=1000,address?})  → [SessionListing …]; an empty array when nothing answers. address: ask one machine.
//   async connect(target,{timeout=8000,signal?})  → Connection. target = {id} from list(), {code}, or {address,key?}.
//   invite?(userId)                 optional, reserved: sends the platform's own invitation to a friend.
//   onInvite?                       optional, reserved: function the provider calls with a target when the player accepts an
//                                   invitation. The engine does not call or set these two yet; until then the platform's
//                                   own invitation event has to run Join Session with the id.
//   user?()                         optional: {id,name} of the signed-in platform user; name becomes the default player name.
//   dispose()                       closes everything.
//
// SessionInfo    {name,players,maxPlayers,joinable,visibility:'public'|'private',state:'lobby'|'playing',game,version,data}
//                game/version identify the build: a listing of another game or version is not joinable.
//                data = small game-defined JSON (map, mode), at most 1 KB. update(patch) sends changes of any field.
// SessionListing SessionInfo + {id,provider,address?,ping?}   ping in milliseconds
//
// Connection (both ends; already authenticated and encrypted — the engine adds no cipher of its own):
//   id, remote                      remote = text for logs (address or user name)
//   userId?                         verified platform user id, when the provider can prove it
//   maxDatagram                     largest unreliable message in bytes (≥ 1000)
//   send(bytes,reliable)            Uint8Array. reliable: arrives once and in order (up to 1 MB). Otherwise it may be lost,
//                                   duplicated or late, and is never retried.
//   onmessage(bytes,reliable)       set by the engine. Messages that arrive before it is set must be kept.
//   onclose(reason)                 set by the engine; called once. reason: 'closed','lost','kicked','hostLeft', …
//   close(reason)                   delivers already sent reliable messages when it can, then closes.
//   stats()                         → {buffered} bytes waiting to be sent, plus anything useful to show
const methods=['available','host','list','connect','dispose'];
const providers=new Map();
export function registerSessionProvider(provider){
  if(!provider||!/^[a-z0-9-]{1,40}$/i.test(provider.id||'')||methods.some(name=>typeof provider[name]!=='function'))throw Error('세션 제공자에는 id와 '+methods.join(', ')+' 함수가 필요해요.');
  providers.set(provider.id,provider);return ()=>{if(providers.get(provider.id)===provider)providers.delete(provider.id);};
}
export const sessionProviders=()=>[...providers.values()].map(p=>({id:p.id,title:p.title||p.id,...p.available()}));
export function sessionProvider(id='lan'){
  const provider=providers.get(id);if(!provider)throw Error('세션 제공자 "'+id+'"이(가) 없어요. 쓸 수 있는 제공자: '+([...providers.keys()].join(', ')||'없음'));
  const state=provider.available();if(!state.ok)throw Error(state.reason||'세션 제공자 "'+id+'"을(를) 지금 쓸 수 없어요.');return provider;
}

const text=(value,limit)=>typeof value==='string'&&value.length<=limit&&!/[\x00-\x1f]/.test(value);
// Everything that comes from another machine is checked before it is shown or used.
export function validSessionInfo(info){return !!info&&typeof info==='object'&&text(info.name,80)&&Number.isInteger(info.players)&&info.players>=0&&Number.isInteger(info.maxPlayers)&&info.maxPlayers>=1&&info.maxPlayers<=1000&&info.players<=info.maxPlayers&&typeof info.joinable==='boolean'&&['public','private'].includes(info.visibility)&&['lobby','playing'].includes(info.state)&&text(info.game,200)&&text(info.version,80)&&(info.data===undefined||JSON.stringify(info.data).length<=1024);}
