// Updates of a finished game: reads the signed update list from the address the developer built in, downloads the patch
// in the background (continues where it stopped) and leaves it for tools/game-update-boot.mjs at the next start.
// The web server is not trusted: the list and the patch are signed with the key whose public half is in the package.
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import {createHash,verify} from 'node:crypto';
import {gameHttp,publicAddress} from './game-http.mjs';
import {confirmPatch,fileInfo,publicKeyOf} from './content-patch.mjs';
import {compareVersions,validVersion} from '../prototype/distribution-settings.js';
export const updateFeedName='update.json';
const digestOK=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s),sizeLimit=64*1024**3;
// A game that is tested against the developer's own PC says so in its built-in address; nothing downloaded can.
const localHost=url=>{const host=new URL(url).hostname.replace(/^\[|\]$/g,'');return host==='localhost'||net.isIP(host)>0&&!publicAddress(host);};
export function readFeed(text,{publicKey,game}){
  const envelope=JSON.parse(text);if(typeof envelope?.data!=='string'||typeof envelope.signature!=='string'||!verify(null,Buffer.from(envelope.data),publicKey,Buffer.from(envelope.signature,'base64')))throw Error('업데이트 목록의 서명이 이 게임의 키와 맞지 않아요. 아무것도 내려받지 않았어요.');
  const feed=JSON.parse(envelope.data);if(feed.version!==1||feed.game!==game||!validVersion(feed.gameVersion)||!digestOK(feed.build)||typeof feed.notes!=='string'||!Array.isArray(feed.patches)||feed.patches.some(p=>!digestOK(p?.from)||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,150}\.hbpatch$/.test(p.file)||!Number.isSafeInteger(p.bytes)||p.bytes<1||p.bytes>sizeLimit||!digestOK(p.sha256)))throw Error('업데이트 목록 형식을 확인하세요.');return feed;
}
// Continues file until it has exactly bytes; the caller checks the hash.
export async function downloadFile({url,file,bytes,limitKBps=0,allowLocal=false,signal,onProgress=()=>{}}){
  let have=(await fs.stat(file).catch(()=>null))?.size||0;if(have>bytes){await fs.rm(file);have=0;}
  for(let failures=0;have<bytes;){
    signal?.throwIfAborted();const before=have;
    try{await gameHttp({url,signal,timeout:30,headers:have?{range:'bytes='+have+'-'}:{}},{allowLocal,receive:async response=>{
      const status=response.statusCode;if(status!==200&&status!==206)throw Object.assign(Error('업데이트 서버가 파일을 주지 않았어요 ('+status+').'),{final:status>=400&&status<500&&status!==408&&status!==429});
      if(status===206){const m=/^bytes (\d+)-\d+\/(\d+|\*)$/.exec(response.headers['content-range']||'');if(!m||Number(m[1])!==have)throw Error('이어받기 응답이 맞지 않아요.');}else have=0;
      const out=await fs.open(file,have?'r+':'w'),started=Date.now(),first=have;try{
        for await(const chunk of response){if(have+chunk.length>bytes)throw Object.assign(Error('서버가 보낸 파일이 목록보다 커요. 사용하지 않아요.'),{final:true});for(let at=0;at<chunk.length;)at+=(await out.write(chunk,at,chunk.length-at,have+at)).bytesWritten;have+=chunk.length;onProgress(have);
          if(limitKBps){const wait=(have-first)/(limitKBps*1.024)-(Date.now()-started);if(wait>5)await new Promise(r=>setTimeout(r,Math.min(wait,1000)));}signal?.throwIfAborted();}
      }finally{await out.close();}
      if(have<bytes)throw Error('연결이 끊겼어요.');}});}
    catch(error){if(signal?.aborted)throw Error('내려받기를 멈췄어요. 다시 시작하면 이어서 받아요.');have=(await fs.stat(file).catch(()=>null))?.size||0;if(error.final){await fs.rm(file,{force:true});throw error;}
      failures=have>before?1:failures+1;if(failures>=5)throw error;await new Promise(r=>setTimeout(r,200*2**failures));}
  }
}
export function createGameUpdates({root,manifest,stateDirectory,log=()=>{},trial=false}){
  const settings=manifest.distributionSettings?.update||{url:'',publicKey:''},folder=path.join(stateDirectory,'Update'),at=name=>path.join(folder,name),version=manifest.gameVersion||'0.1.0',events=[];
  const state={state:'idle',version:'',notes:'',bytes:0,received:0,reason:'',last:'',lastVersion:'',lastReason:''};let offer=null,stop=null,build='',confirmed=!trial,toldAt=0;
  const read=name=>fs.readFile(at(name),'utf8').then(JSON.parse).catch(()=>null);
  const ready=(async()=>{build=(await fileInfo(path.join(root,'game.hbpack.json'))).hash;const past=await read('state.json');if(past?.last){state.last=String(past.last.result||'');state.lastVersion=String(past.last.version||'');state.lastReason=String(past.last.reason||'');log('업데이트: '+state.last+' '+state.lastVersion+(state.lastReason?' · '+state.lastReason:''));}
    const waiting=await read('ready.json');if(waiting)Object.assign(state,{state:'ready',version:String(waiting.version||'')});return past;})();
  const guard=async(step,work)=>{try{await work();}catch(error){state.state=step==='download'&&offer?'available':'failed';state.reason=error.message;log('업데이트 '+step+' 실패: '+error.message);events.push(['onUpdateFailed',{step,reason:error.message}]);}};
  const check=()=>guard('check',async()=>{
    if(['checking','downloading'].includes(state.state))return;const past=await ready;if(state.state==='ready'){events.push(['onUpdateReady',{version:state.version}]);return;}
    if(!settings.url)throw Error('업데이트 주소가 없어요. 배포 설정에 주소를 적고 다시 빌드해 주세요.');const publicKey=publicKeyOf(settings.publicKey),allowLocal=localHost(settings.url);state.state='checking';state.reason='';
    const answer=await gameHttp({url:new URL(updateFeedName,settings.url).href,timeout:20,headers:{'cache-control':'no-cache'}},{allowLocal});if(answer.status!==200)throw Error('업데이트 목록을 받지 못했어요 ('+answer.status+').');
    const feed=readFeed(answer.body,{publicKey,game:manifest.id});offer=null;
    // Only forward: an old signed list cannot bring an old version back.
    if(feed.build===build||compareVersions(feed.gameVersion,version)<=0||past?.failed?.includes(feed.build)){state.state='none';state.version='';events.push(['onUpdateNone',{version}]);return;}
    const patch=feed.patches.find(p=>p.from===build);if(!patch)throw Error('버전 '+version+'에서 '+feed.gameVersion+'(으)로 가는 업데이트가 없어요. 새 버전을 다시 내려받아 주세요.');
    offer={...patch,version:feed.gameVersion,build:feed.build,url:new URL(patch.file,settings.url).href,allowLocal};Object.assign(state,{state:'available',version:feed.gameVersion,notes:feed.notes.slice(0,20000),bytes:patch.bytes,received:(await fs.stat(at(patch.sha256+'.part')).catch(()=>null))?.size||0});
    events.push(['onUpdateAvailable',{version:feed.gameVersion,notes:state.notes,megabytes:patch.bytes/1048576,contentOnly:patch.contentOnly===true}]);
  });
  const download=(limitKBps=0)=>guard('download',async()=>{
    if(state.state==='downloading')return;if(state.state==='ready'){events.push(['onUpdateReady',{version:state.version}]);return;}if(!offer)throw Error('먼저 업데이트를 확인해 주세요.');
    const mine=offer,part=at(mine.sha256+'.part');stop=new AbortController();state.state='downloading';state.reason='';await fs.mkdir(folder,{recursive:true});
    // Pieces of other versions are of no use any more.
    for(const name of await fs.readdir(folder))if(name.endsWith('.part')&&name!==mine.sha256+'.part')await fs.rm(at(name),{force:true});
    const have=(await fs.stat(part).catch(()=>null))?.size||0,{bavail,bsize}=await fs.statfs(folder);if(mine.bytes-have+16*1024*1024>bavail*bsize)throw Error('디스크 공간이 부족해요. '+Math.ceil((mine.bytes-have)/1048576+16)+'MB가 필요해요.');
    await downloadFile({url:mine.url,file:part,bytes:mine.bytes,limitKBps:limitKBps||settings.limitKBps||0,allowLocal:mine.allowLocal,signal:stop.signal,onProgress:n=>{state.received=n;}});
    const found=await fileInfo(part);if(found.hash!==mine.sha256){await fs.rm(part,{force:true});state.received=0;throw Error('내려받은 파일이 서명한 목록과 달라요. 지웠어요.');}
    await fs.rename(part,at('update.hbpatch'));await fs.writeFile(at('ready.tmp'),JSON.stringify({version:mine.version,build:mine.build,sha256:mine.sha256}));await fs.rename(at('ready.tmp'),at('ready.json'));state.state='ready';log('업데이트 준비됨: '+mine.version);events.push(['onUpdateReady',{version:mine.version}]);
  });
  // The new version draws: keep it.
  const confirm=async()=>{if(confirmed)return;confirmed=true;await confirmPatch(root);await fs.rm(at('rollback.json'),{force:true});log('새 버전 확인됨: '+version);};
  return {check,download,confirm,cancel:()=>stop?.abort(),
    info:()=>({...state,reason:state.reason||state.lastReason,current:version}),
    poll(now=Date.now()){if(state.state==='downloading'&&now-toldAt>500){toldAt=now;events.push(['onUpdateProgress',{received:state.received/1048576,total:state.bytes/1048576,percent:state.bytes?Math.min(100,state.received/state.bytes*100):0}]);}return events.splice(0);},
    close:()=>stop?.abort()};
}
