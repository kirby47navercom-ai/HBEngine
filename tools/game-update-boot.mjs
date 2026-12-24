// Runs before a packaged game starts (native/desktop/HBNativePlayer.cpp) when an update was downloaded or a patch folder
// is left: repairs an interrupted change, applies the downloaded patch, or puts the previous version back.
//   --package <game folder> --state <save folder> [--rollback]
// Exit code 20: the new version is in place and on trial. 21: the previous version is back, but this program is the new
// one: start it again. Everything else: start the game that is there.
import fs from 'node:fs/promises';
import path from 'node:path';
import {applyPatchFile,fileInfo,publicKeyOf,recoverContentPatches,rollbackPatch} from './content-patch.mjs';
const option=name=>process.argv[process.argv.indexOf(name)+1],root=option('--package'),updates=path.join(option('--state'),'Update'),file=name=>path.join(updates,name);
const read=async name=>JSON.parse(await fs.readFile(file(name),'utf8').catch(()=>'null')),write=async(name,data)=>{await fs.mkdir(updates,{recursive:true});await fs.writeFile(file(name+'.tmp'),JSON.stringify(data));await fs.rename(file(name+'.tmp'),file(name));};
// What happened last and the builds that did not work: read by tools/game-updates.mjs.
const report=async(result,version,reason='',failed='')=>{const old=await read('state.json').catch(()=>null)||{};await write('state.json',{...old,last:{result,version,reason},failed:[...(old.failed||[]),...(failed?[failed]:[])].slice(-20)});},line=text=>fs.appendFile(file('update.log'),new Date().toISOString()+' '+text+'\n').catch(()=>{});
const undo=async why=>{const back=await rollbackPatch(root);await fs.rm(file('rollback.json'),{force:true});if(back?.state==='rolledBack'){await report('rolledBack',back.version,why,back.failed);await line('이전 버전으로 되돌렸어요 · '+back.version+' · '+why);}};
await fs.mkdir(updates,{recursive:true});
try{
  if(process.argv.includes('--rollback'))await undo('새 버전이 시작하지 못했어요.');
  else{
    const found=await recoverContentPatches(root),held=found.some(r=>r.state==='held');for(const r of found)if(r.state!=='held')await line('중단된 업데이트 정리 · '+r.state);
    if(held){const trial=await read('rollback.json').catch(()=>null);if(!trial||trial.attempts>=2){await undo('새 버전이 두 번 시작했지만 화면까지 가지 못했어요.');process.exitCode=21;}else{await write('rollback.json',{...trial,attempts:trial.attempts+1});process.exitCode=20;}}
    else{
      await fs.rm(file('rollback.json'),{force:true});const ready=await read('ready.json').catch(()=>null);
      if(ready){
        const patch=file('update.hbpatch');try{
          const manifest=JSON.parse(await fs.readFile(path.join(root,'game.hbpack.json'),'utf8'));if((await fileInfo(patch))?.hash!==ready.sha256)throw Error('내려받은 업데이트 파일이 바뀌었어요. 다시 내려받아 주세요.');
          const done=await applyPatchFile(root,patch,{publicKey:publicKeyOf(manifest.distributionSettings?.update.publicKey),game:manifest.id});
          // The way back must not depend on the new version: the old script engine and a copy of these two scripts.
          const boot=file('boot');await fs.mkdir(boot,{recursive:true});for(const name of ['game-update-boot.mjs','content-patch.mjs'])await fs.copyFile(done.old('tools/'+name),path.join(boot,name));await fs.writeFile(path.join(boot,'package.json'),'{"type":"module"}');
          await write('rollback.json',{attempts:1,version:done.version,node:done.old(manifest.scriptRuntime),script:path.join(boot,'game-update-boot.mjs')});
          await report('applied',done.version);await line('업데이트 적용 · '+done.version+' · 파일 '+done.files+'개');process.exitCode=20;
        }catch(error){await report('failed',String(ready.version||''),error.message);await line('업데이트 실패 · '+error.message);
          if((await recoverContentPatches(root).catch(()=>[])).some(r=>r.state==='held'))await undo(error.message);}
        await fs.rm(file('ready.json'),{force:true});await fs.rm(patch,{force:true});
      }
    }
  }
}catch(error){await line('업데이트 준비 실패 · '+error.message);console.error(error.message);process.exitCode=1;}
