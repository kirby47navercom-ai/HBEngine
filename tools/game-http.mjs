// HTTP for game scripts. Games are shared with other people, so a request may only reach public web addresses: http and https,
// every address checked at connect time (a name that resolves to this PC or the home network is refused, also after a redirect).
import './node-guard.mjs';import http from 'node:http';import https from 'node:https';import dns from 'node:dns';import net from 'node:net';
const blocked=new net.BlockList();
for(const [address,prefix] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4]])blocked.addSubnet(address,prefix,'ipv4');
// Only global unicast IPv6 (2000::/3) is public; tunnels that can carry an IPv4 address are refused as a whole.
for(const [address,prefix] of [['2001::',23],['2001:db8::',32],['2002::',16],['3fff::',20]])blocked.addSubnet(address,prefix,'ipv6');
const globalV6=new net.BlockList();globalV6.addSubnet('2000::',3,'ipv6');
export function publicAddress(address){
  const family=net.isIP(address);if(family===4)return !blocked.check(address,'ipv4');if(family!==6||address.includes('%'))return false;
  // IPv4-mapped and NAT64 addresses are judged by the IPv4 address inside.
  const url=new URL('http://['+address+']').hostname.slice(1,-1),inner=/^(?:::ffff:|64:ff9b::)([\da-f]{1,4}):([\da-f]{1,4})$/.exec(url);if(inner){const n=parseInt(inner[1],16)*65536+parseInt(inner[2],16);return publicAddress([24,16,8,0].map(s=>n>>>s&255).join('.'));}
  return globalV6.check(address,'ipv6')&&!blocked.check(address,'ipv6');
}
export const httpLimits={methods:['GET','POST','PUT','DELETE'],requestBytes:1048576,responseBytes:4194304,redirects:5,timeout:[.1,120]};
const ownedHeaders=new Set(['host','connection','content-length','transfer-encoding','upgrade','te','trailer','expect','keep-alive','proxy-authorization','proxy-connection','accept-encoding']);
const privateError=host=>Error('이 PC나 내부 네트워크 주소로는 요청할 수 없어요: '+host+'. 개발 중에 필요하면 프로젝트 설정의 allowLocalHttp를 켜 주세요. 배포한 게임에서는 항상 막혀요.');
export function checkHttpUrl(text,allowLocal=false,base){
  let url;try{url=new URL(text,base);}catch{throw Error('웹 주소를 확인해 주세요. http:// 또는 https:// 로 시작해야 해요.');}
  if(!['http:','https:'].includes(url.protocol))throw Error('http와 https 주소만 요청할 수 있어요: '+url.protocol);if(url.username||url.password)throw Error('주소에 아이디나 비밀번호를 넣을 수 없어요. Authorization 헤더를 사용해 주세요.');
  const host=url.hostname.replace(/^\[|\]$/g,'');if(!allowLocal&&net.isIP(host)&&!publicAddress(host))throw privateError(host);return url;
}
export function httpHeaders(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length>64)throw Error('헤더는 {"이름":"값"} 모양의 JSON으로 64개까지 적어 주세요.');const out={};
  for(const [name,text] of Object.entries(value)){if(ownedHeaders.has(name.toLowerCase()))throw Error('엔진이 정하는 헤더라서 바꿀 수 없어요: '+name);if(!['string','number','boolean'].includes(typeof text))throw Error('헤더 값은 글자나 숫자로 적어 주세요: '+name);try{http.validateHeaderName(name);http.validateHeaderValue(name,String(text));}catch{throw Error('헤더 이름이나 값에 쓸 수 없는 글자가 있어요: '+name);}out[name]=String(text);}
  return out;
}
// receive(response): takes a body of any size piece by piece instead (updates); timeout then means silence, not the whole time.
// Resolves with {status,body,headers} for any HTTP answer; rejects when there is none (address refused, timeout, too large, cancelled).
export async function gameHttp({method='GET',url:text,headers={},body='',timeout=10,signal},{allowLocal=false,receive}={}){
  if(!httpLimits.methods.includes(method))throw Error('요청 방식은 '+httpLimits.methods.join(', ')+' 중 하나로 적어 주세요: '+method);if(!Number.isFinite(timeout)||timeout<httpLimits.timeout[0]||timeout>httpLimits.timeout[1])throw Error('제한 시간은 0.1–120초로 적어 주세요.');
  let url=checkHttpUrl(text,allowLocal),sent=httpHeaders(headers),payload=Buffer.from(String(body),'utf8');if(payload.length>httpLimits.requestBytes)throw Error('보낼 내용이 너무 커요. 1MB까지 보낼 수 있어요.');
  const stop=receive?signal:AbortSignal.any([AbortSignal.timeout(timeout*1000),...(signal?[signal]:[])]);
  const lookup=(host,options,done)=>dns.lookup(host,{...options,all:true},(error,list)=>{
    if(error)return done(Error('서버 주소를 찾지 못했어요: '+host));const usable=allowLocal?list:list.filter(row=>publicAddress(row.address));if(!usable.length)return done(privateError(host));
    if(options.all)done(null,usable);else done(null,usable[0].address,usable[0].family);});
  try{for(let hop=0;;hop++){
    const answer=await new Promise((resolve,reject)=>{
      const request=(url.protocol==='https:'?https:http).request(url,{method,agent:false,lookup,signal:stop,maxHeaderSize:65536,headers:{'user-agent':'HBEngine-Game','accept-encoding':'identity',...sent,...(payload.length||method==='POST'||method==='PUT'?{'content-length':payload.length}:{})}},response=>{
        const status=response.statusCode;if([301,302,303,307,308].includes(status)&&response.headers.location){response.resume();response.destroy();return resolve({status,location:response.headers.location});}
        if(receive){response.on('aborted',()=>response.destroy(Error('서버가 응답 중에 연결을 끊었어요.')));receive(response).then(()=>resolve({status,headers:response.headers}),error=>{request.destroy();reject(error);});return;}
        const chunks=[];let bytes=0;if(Number(response.headers['content-length'])>httpLimits.responseBytes){request.destroy(Error('응답이 너무 커요. 4MB까지 받을 수 있어요.'));return;}
        response.on('data',chunk=>{bytes+=chunk.length;if(bytes>httpLimits.responseBytes)request.destroy(Error('응답이 너무 커요. 4MB까지 받을 수 있어요.'));else chunks.push(chunk);});
        response.on('end',()=>resolve({status,body:Buffer.concat(chunks).toString('utf8'),headers:response.headers}));response.on('error',reject);response.on('aborted',()=>reject(Error('서버가 응답 중에 연결을 끊었어요.')));
      });if(receive)request.setTimeout(timeout*1000,()=>request.destroy(Error('제한 시간 '+timeout+'초 안에 응답이 없었어요.')));request.on('error',reject);request.end(payload);
    });
    if(answer.location===undefined)return answer;if(hop>=httpLimits.redirects)throw Error('주소가 너무 여러 번 바뀌어서 멈췄어요.');
    const next=checkHttpUrl(answer.location,allowLocal,url);if(url.protocol==='https:'&&next.protocol!=='https:')throw Error('보안 연결(https)에서 http 주소로 넘어가는 응답은 받지 않아요.');
    // Another server never gets the headers (keys, tokens) or body meant for the first one.
    if(next.origin!==url.origin){sent={};if([307,308].includes(answer.status)&&payload.length)throw Error('다른 서버로 내용을 다시 보내라는 응답은 따르지 않아요: '+next.origin);}
    if(answer.status===303||[301,302].includes(answer.status)&&method==='POST'){method='GET';payload=Buffer.alloc(0);sent=Object.fromEntries(Object.entries(sent).filter(([k])=>k.toLowerCase()!=='content-type'));}url=next;
  }}catch(error){
    if(signal?.aborted)throw Error('요청을 취소했어요.');if(!receive&&stop.aborted)throw Error('제한 시간 '+timeout+'초 안에 응답이 없었어요.');
    throw error.code?Error('서버에 연결하지 못했어요 ('+error.code+'): '+url.host):error;
  }
}
