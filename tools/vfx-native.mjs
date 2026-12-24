// Plays effects in the hidden native player and returns pictures, particles and GPU times (used by check-vfx.mjs).
import fs from 'node:fs/promises';import path from 'node:path';import {spawn} from 'node:child_process';
const engine=path.resolve(import.meta.dirname,'..');
export async function playEffects(work,job,{player=process.env.HB_NATIVE_PLAYER||path.join(engine,'dist/HBEngineNative/HBNativePlayer.exe'),seconds=120}={}){
  const dir=path.join(work,'package'),report=path.join(work,'report.json'),file=path.join(work,'job.json'),state=path.join(work,'state');await fs.mkdir(path.join(dir,'tools'),{recursive:true});await fs.mkdir(path.join(dir,'runtime'),{recursive:true});
  await fs.copyFile(path.join(engine,'tools/vfx-native-probe.mjs'),path.join(dir,'tools/native-game-runner.mjs'));await fs.copyFile(process.execPath,path.join(dir,'runtime/node.exe'));await fs.writeFile(path.join(dir,'package.json'),'{"type":"module"}');
  await fs.writeFile(path.join(dir,'game.hbpack.json'),JSON.stringify({version:1,id:'5f0f2c8e-7d0b-4a4e-9d5c-1f3f6f5d9a10',name:'VFX check',width:job.width,height:job.height,windowsApplication:{id:'HBEngine.Game.5f0f2c8e7d0b4a4e9d5c1f3f6f5d9a10'},scriptRuntime:'runtime/node.exe'}));await fs.writeFile(file,JSON.stringify({out:work,assets:work,...job}));await fs.rm(report,{force:true});
  const child=spawn(player,['--package',dir,'--hidden','--silent','--uncapped'],{windowsHide:true,env:{...process.env,HB_NATIVE_TEST_STATE:state,HB_VFX_SOURCE:engine,HB_VFX_JOB:file,HB_VFX_REPORT:report,...(job.validation?{HB_D3D12_VALIDATION:String(+job.validation||1)}:{}),NODE_OPTIONS:''},stdio:['ignore','pipe','pipe']});let log='';for(const s of [child.stdout,child.stderr])s.on('data',b=>{log=(log+b).slice(-60000);});
  const timer=setTimeout(()=>child.kill(),seconds*1000),code=await new Promise((resolve,reject)=>{child.once('exit',resolve);child.once('error',reject);});clearTimeout(timer);
  const result=await fs.readFile(report,'utf8').then(JSON.parse,async()=>{throw Error('이펙트 검사 실행이 끝나지 않았어요 ('+code+'): '+log+await fs.readFile(path.join(state,'native-runtime.log'),'utf8').catch(()=>''));});if(!result.passed)throw Error(result.error+'\n'+log.split('\n').filter(l=>l.includes('validation')).slice(0,12).join('\n'));
  for(const c of result.cases)for(const f of c.frames)f.rgba=await fs.readFile(path.join(work,f.file));return result;
}
