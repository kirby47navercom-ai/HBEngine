// Starts a packaged game on Linux and macOS (tools/build-unix.mjs puts it beside the game). The game is the web player; this
// program serves its files to one window on this computer only, keeps the saves in the user's folder and ends with the window.
// The same code runs on Windows, which is how tools/check-unix-packages.mjs tests it.
import fs from 'node:fs/promises';
import {existsSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {startWebServer} from './web-server.mjs';

// Linux: XDG data folder; macOS: Application Support. HB_SAVE_DIR moves it.
export function saveFolder(name,{platform=process.platform,env=process.env,home=os.homedir()}={}){
  if(env.HB_SAVE_DIR)return env.HB_SAVE_DIR;const join=platform==='win32'?path.join:path.posix.join;
  if(platform==='darwin')return join(home,'Library/Application Support',name);
  if(platform==='win32')return join(env.LOCALAPPDATA||join(home,'AppData/Local'),name);
  return join(env.XDG_DATA_HOME?.startsWith('/')?env.XDG_DATA_HOME:join(home,'.local/share'),name);
}
export class SaveFile {
  constructor(folder){this.folder=folder;this.file=path.join(folder,'saves.json');this.queue=Promise.resolve();}
  async load(file=this.file){const value=JSON.parse(await fs.readFile(file,'utf8'));if(value?.version!==1||!value.items||typeof value.items!=='object'||Array.isArray(value.items)||Object.values(value.items).some(v=>typeof v!=='string'))throw Error('format');return value;}
  // A file damaged by a power cut falls back to the one before it.
  async read(){try{return await this.load();}catch(error){if(error.code!=='ENOENT')console.error('저장 파일이 손상돼 이전 저장을 읽어요: '+this.file);try{return await this.load(this.file+'.bak');}catch{return {version:1,items:{}};}}}
  write(items){
    if(!items||typeof items!=='object'||Array.isArray(items)||Object.values(items).some(v=>v!==null&&typeof v!=='string'))throw Error('저장 데이터 형식 오류');
    const job=this.queue.then(async()=>{const value=await this.read();for(const [k,v] of Object.entries(items))if(v===null)delete value.items[k];else value.items[k]=v;
      await fs.mkdir(this.folder,{recursive:true});const next=this.file+'.new',handle=await fs.open(next,'w',0o600);try{await handle.writeFile(JSON.stringify(value));await handle.sync();}finally{await handle.close();}
      if(await this.load().then(()=>true,()=>false))await fs.rename(this.file,this.file+'.bak');await fs.rename(next,this.file);return value;});
    this.queue=job.catch(()=>{});return job;
  }
}
// Browsers that can show one page as a plain window; they also bring gamepads, WebGL and WebGPU.
export function findBrowser({platform=process.platform,env=process.env,exists=existsSync}={}){
  if(env.HB_BROWSER)return env.HB_BROWSER;
  if(platform==='darwin'){const names=['Google Chrome','Microsoft Edge','Chromium','Brave Browser'];for(const base of ['/Applications',path.posix.join(env.HOME||'/','Applications')])for(const n of names){const file=base+'/'+n+'.app/Contents/MacOS/'+n;if(exists(file))return file;}return null;}
  if(platform==='win32')return [env['ProgramFiles(x86)'],env.ProgramFiles].filter(Boolean).map(p=>path.join(p,'Microsoft/Edge/Application/msedge.exe')).find(exists)||null;
  for(const n of ['google-chrome','google-chrome-stable','chromium','chromium-browser','microsoft-edge','microsoft-edge-stable','brave-browser'])for(const p of (env.PATH||'').split(':').filter(Boolean))if(exists(p+'/'+n))return p+'/'+n;return null;
}
export async function launch(folder,{window=true,browser=findBrowser(),env=process.env,log=console.log}={}){
  const manifest=JSON.parse(await fs.readFile(path.join(folder,'game.hbpack.json'),'utf8')),home=saveFolder(manifest.saveFolder,{env}),saves=new SaveFile(home),pages=new Set();let finish,seen=false,timer;const done=new Promise(resolve=>finish=resolve);
  const body=async req=>{const parts=[];let size=0;for await(const part of req){size+=part.length;if(size>16777216)throw Error('저장 데이터가 너무 커요.');parts.push(part);}return JSON.parse(Buffer.concat(parts).toString('utf8'));};
  const json=(res,value)=>{res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
  // The address holds a random word, so other pages and programs of this computer cannot read or change the saves by guessing.
  const server=await startWebServer(folder,{prefix:'/'+randomBytes(16).toString('hex')+'/',handle:async(req,res,name)=>{
    if(name==='hb/save'){if(req.method==='GET')json(res,await saves.read());else if(req.method==='PUT')json(res,await saves.write(await body(req)));else res.writeHead(405).end();return true;}
    if(name==='hb/alive'&&req.method==='GET'){seen=true;clearTimeout(timer);pages.add(res);res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'});res.write(': ok\n\n');res.on('close',()=>{pages.delete(res);if(!pages.size)timer=setTimeout(finish,3000);});return true;}
    if(name==='hb/quit'&&req.method==='POST'){res.writeHead(204).end();setTimeout(finish,200);return true;}
    if(name==='hb/error'&&req.method==='POST'){const text=String((await body(req)).error||'').slice(0,4000);console.error(text);await fs.mkdir(home,{recursive:true});await fs.writeFile(path.join(home,'last-error.txt'),new Date().toISOString()+'\n'+text+'\n');res.writeHead(204).end();return true;}
    return false;}});
  let child;const stop=()=>finish();for(const event of ['SIGINT','SIGTERM'])process.once(event,stop);
  if(window){
    const extra=(env.HB_BROWSER_ARGS||'').split(' ').filter(Boolean),profile=path.join(home,'Window');
    if(browser){child=spawn(browser,['--app='+server.url,'--user-data-dir='+profile,'--window-size='+(manifest.width||1280)+','+(manifest.height||720),'--no-first-run','--no-default-browser-check','--autoplay-policy=no-user-gesture-required',...(manifest.renderBackend==='webgpu'?['--enable-unsafe-webgpu']:[]),...extra],{stdio:'ignore'});
      child.once('error',error=>{console.error('게임 창을 열지 못했어요: '+error.message);finish();});child.once('exit',()=>{if(!pages.size)finish();});}
    else{const [command,...args]=process.platform==='darwin'?['open',server.url]:process.platform==='win32'?['explorer.exe',server.url]:['xdg-open',server.url];spawn(command,args,{stdio:'ignore',detached:true}).once('error',()=>log('브라우저에서 이 주소를 열어 주세요: '+server.url)).unref();}
  }else log(server.url);
  return {url:server.url,home,done:done.then(async()=>{clearTimeout(timer);for(const event of ['SIGINT','SIGTERM'])process.off(event,stop);await saves.queue;if(child&&child.exitCode===null&&child.signalCode===null)child.kill();await server.close();return {seen};}),stop};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(await fs.realpath(process.argv[1])).href){
  try{const game=await launch(path.resolve(import.meta.dirname,process.env.HB_GAME_FOLDER||'../game'),{window:!process.argv.includes('--no-window')});await game.done;process.exit(0);}
  catch(error){console.error('게임을 시작하지 못했어요: '+error.message);process.exit(1);}
}
