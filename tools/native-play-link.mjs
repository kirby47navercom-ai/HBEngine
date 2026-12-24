// A running editor Play and the tools beside it (editor session, debugger, MCP) meet in one folder of the user profile:
//   play.json                 the game's process and its C++ module processes
//   attach-<module>.lldb/.gdb debugger commands that attach to that module, rewritten for every Play
//   wait-*.json               a debugger is waiting: modules of the next Play hold their first call until it attaches
//   reload.json / reload-result.json   hot reload request and its outcome
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';

const alive=pid=>{try{process.kill(pid,0);return true;}catch(error){return error.code==='EPERM';}};
const readJson=file=>fs.readFile(file,'utf8').then(JSON.parse).catch(()=>null);
const writeJson=async(file,value)=>{const temporary=file+'.'+randomUUID()+'.tmp';await fs.writeFile(temporary,JSON.stringify(value));await fs.rename(temporary,file);};
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export const playLinkDirectory=(profile,projectFile)=>path.join(profile,'CppDebug',createHash('sha256').update(path.dirname(path.resolve(projectFile)).toLowerCase()).digest('hex').slice(0,16));
export const moduleSlug=headerPath=>path.posix.basename(headerPath).replace(/\.[^.]+$/,'').replace(/[^A-Za-z0-9_-]/g,'_')+'-'+createHash('sha256').update(headerPath.toLowerCase()).digest('hex').slice(0,6);
export async function runningPlay(directory){const play=await readJson(path.join(directory,'play.json'));return play&&alive(play.pid)?play:null;}

// Inside the game process.
export async function openPlayLink({profile,projectFile,host}){
  const directory=playLinkDirectory(profile,projectFile),state={pid:process.pid,workers:[]},written=new Set();await fs.mkdir(directory,{recursive:true});
  for(const name of await fs.readdir(directory)){
    if(/^(?:attach-|reload)/.test(name))await fs.unlink(path.join(directory,name)).catch(()=>{});
    if(/^wait-/.test(name)){const file=path.join(directory,name),wait=await readJson(file);if(wait&&alive(wait.pid))host.debugWait=60;else await fs.unlink(file).catch(()=>{});}
  }
  const unwritten=error=>console.error('디버거 연결 정보를 쓰지 못했어요: '+error.message);
  let queue=writeJson(path.join(directory,'play.json'),state).catch(unwritten),reload=null,closed=false;
  host.onWorker=worker=>{
    if(!worker.pid||!worker.headerPath)return;const slug=moduleSlug(worker.headerPath);
    state.workers=[...state.workers.filter(row=>row.module!==slug),{module:slug,pid:worker.pid,binary:worker.binary,headerPath:worker.headerPath}];
    queue=queue.then(async()=>{if(closed)return;for(const [suffix,text] of [['.lldb','process attach --pid '+worker.pid+'\n'],['.gdb','attach '+worker.pid+'\n']]){const file=path.join(directory,'attach-'+slug+suffix);written.add(file);await fs.writeFile(file,text);}await writeJson(path.join(directory,'play.json'),state);}).catch(unwritten);
  };
  const request=path.join(directory,'reload.json');let last='',busy=false;
  const poll=setInterval(async()=>{
    if(busy||!reload||!fsSync.existsSync(request))return;busy=true;
    try{const job=await readJson(request);if(!job||job.id===last)return;last=job.id;await fs.unlink(request).catch(()=>{});
      const result=await Promise.resolve().then(reload).then(value=>({ok:true,...value}),error=>({ok:false,error:String(error.message).slice(0,30000),diagnostics:error.diagnostics||[]}));
      if(result.ok){console.error(result.applied?'C++ 다시 적용 · 액터 '+result.actors+'개 · '+result.seconds+'초':'C++ 변경이 없어요.');for(const text of result.warnings)console.error('경고: '+text);}else console.error('C++ 다시 적용 오류 · 이전 코드로 계속 실행해요\n'+result.error);
      await writeJson(path.join(directory,'reload-result.json'),{id:job.id,...result});
    }catch(error){console.error(error.message);}finally{busy=false;}
  },200);poll.unref();
  return {directory,setReload:job=>{reload=job;},close:async()=>{closed=true;clearInterval(poll);host.onWorker=null;await queue;for(const file of [path.join(directory,'play.json'),...written])await fs.unlink(file).catch(()=>{});}};
}
// From the editor session: ask the running game to take the changed C++ files.
export async function requestReload(directory,{timeoutMs=900000,signal}={}){
  if(!await runningPlay(directory))throw Error('실행 중인 플레이가 없어요. 플레이를 시작한 뒤 C++ 다시 적용을 누르세요.');
  const id=randomUUID(),result=path.join(directory,'reload-result.json');await writeJson(path.join(directory,'reload.json'),{id});
  for(const until=Date.now()+timeoutMs;Date.now()<until;await sleep(150)){
    signal?.throwIfAborted();const reply=await readJson(result);if(reply?.id===id){await fs.unlink(result).catch(()=>{});return reply;}
    if(!await runningPlay(directory))throw Error('C++을 적용하기 전에 플레이가 끝났어요.');
  }
  throw Error('C++ 다시 적용이 끝나지 않았어요. 플레이 창이 멈춤점에 서 있는지 확인하세요.');
}
// Debugger start task: returns once the module of a running or the next Play can be attached.
export async function waitForModule(directory,slug,{timeoutMs=600000}={}){
  await fs.mkdir(directory,{recursive:true});const file=path.join(directory,'wait-'+process.pid+'.json');await writeJson(file,{pid:process.pid});
  try{for(const until=Date.now()+timeoutMs;Date.now()<until;await sleep(100)){const worker=(await runningPlay(directory))?.workers.find(row=>row.module===slug);if(worker&&alive(worker.pid)&&fsSync.existsSync(path.join(directory,'attach-'+slug+'.lldb')))return worker;}}
  finally{await fs.unlink(file).catch(()=>{});}
  throw Error('편집기에서 플레이를 시작하지 않아 디버깅 연결을 멈췄어요.');
}
if(process.argv[2]==='--wait'&&process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  console.log('HBEngine 편집기에서 플레이를 누르세요. 게임의 C++이 시작되면 연결해요.');
  try{const worker=await waitForModule(process.argv[3],process.argv[4]);console.log('C++ 모듈 '+worker.headerPath+' · 프로세스 '+worker.pid);}catch(error){console.error(error.message);process.exitCode=1;}
}
