// Editor automation scripts of a project: EditorScripts/*.mjs and the commands of plugins, run with the same session
// commands the editor and AI clients use (command line: run-editor-script.mjs).
//   // Paint every material red            <- first line comment: the title in the menu
//   export default async function(hb){ const {assets}=await hb.call('content.assetsOfKind',{kind:'material'}); … await hb.edit(path,data=>{…}); hb.progress(1,10,path); }
// Scripts have the engine's rights: the folder follows the approval rule of plugins (project-plugins.mjs).
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {Worker} from 'node:worker_threads';
import {pathToFileURL} from 'node:url';
import {denied,deniedMessage} from './ai-bridge.mjs';
import {codeSnapshot,loadPlugins,readTrustedHash,scriptsFolder,stageCode} from './project-plugins.mjs';

export async function listScripts(record){
  const directory=path.join(record.root,scriptsFolder),row={state:'none',hash:'',files:[]};let scripts=[],snapshot=null;
  const stat=await fs.lstat(directory).catch(()=>null);
  if(stat?.isDirectory()&&!stat.isSymbolicLink())try{
    snapshot=await codeSnapshot(directory);const approved=await readTrustedHash(record.root,scriptsFolder);
    Object.assign(row,{state:!snapshot.files.length?'none':approved===snapshot.hash?'ready':approved?'changed':'untrusted',hash:snapshot.hash,files:snapshot.files.map(([name])=>name)});
    scripts=snapshot.files.filter(([name])=>/^[^/]+\.mjs$/.test(name)).map(([name,data])=>({id:name.slice(0,-4),title:/^(?:\uFEFF)?\/\/\s*(.{1,100})/.exec(data.toString('utf8'))?.[1].trim()||name.slice(0,-4),file:name}));
  }catch(error){row.state='error';row.message=error.message;}
  if(row.state==='untrusted'||row.state==='changed')row.message=row.state==='changed'?'신뢰한 뒤 스크립트가 바뀌었어요. 내용을 확인하고 다시 신뢰하세요.':'편집기 스크립트는 엔진과 같은 권한으로 실행돼요. 만든 사람을 믿을 때만 신뢰하세요.';
  const plugins=(await loadPlugins(record)).filter(p=>p.state==='ready'&&p.directory);
  return {...row,scripts:[...scripts,...plugins.flatMap(p=>p.commands.map(c=>({id:p.name+':'+c.id,title:c.title,plugin:p.name,file:c.script})))],
    async locate(id){const script=this.scripts.find(s=>s.id===id);if(!script)throw Error('스크립트가 없어요: '+id+'. 있는 스크립트: '+(this.scripts.map(s=>s.id).join(', ')||'없음'));
      if(!script.plugin&&row.state!=='ready')throw Error(row.message+' 편집기의 스크립트 창에서 할 수 있어요.');
      return {script,file:path.join(script.plugin?plugins.find(p=>p.name===script.plugin).directory:await stageCode(snapshot),script.file)};}};
}
// asScript(run,job): runs one session command in the editor's request order; its edits share run's undo step per document.
export function scriptMethods({record,documents,dispatch,asScript}){
  let job=null;
  const commands={
    'document.read':async({path:file})=>{const had=documents().has(file),doc=await dispatch('document.load',{path:file});if(!had&&!doc.dirty)await dispatch('document.close',{path:doc.path});return {data:doc.kind==='text'?doc.text:JSON.parse(doc.text),revision:doc.revision};},
    'document.write':async({path:file,revision,data})=>{const had=documents().has(file),doc=await dispatch('document.load',{path:file});
      if(doc.revision!==revision)throw Object.assign(Error('문서가 그동안 바뀌었어요: '+file),{code:'REVISION_CONFLICT'});
      const next=await dispatch('document.replace',{path:doc.path,text:doc.kind==='text'?String(data):JSON.stringify(data),expectedRevision:doc.revision}),changed=next.revision!==doc.revision;
      if(!changed&&!had)await dispatch('document.close',{path:doc.path});return changed;},
  };
  const state=()=>{if(!job)return {status:'idle',logs:[]};const {worker,...rest}=job;return {...rest,changed:[...documents().values()].filter(d=>d.mergeKey===job.key).map(d=>d.path)};};
  return {
    'script.list':async()=>({...await listScripts(record()),running:job?.status==='running'?job.script:null}),
    'script.start':async({script:id,args=[]})=>{
      if(job?.status==='running')throw Error('다른 스크립트가 실행 중이에요: '+job.script);
      const {script,file}=await (await listScripts(record())).locate(id),folder=pathToFileURL(path.dirname(file)).href,clean=text=>String(text).replaceAll(folder+'/','').slice(0,4000);
      const mine=job={status:'running',script:id,title:script.title,key:'script:'+randomUUID(),progress:null,logs:[],started:Date.now()},log=text=>{if(mine.logs.length<1000)mine.logs.push(clean(text));};
      const finish=(status,rest={})=>{if(mine.status!=='running')return;Object.assign(mine,{status,durationMs:Date.now()-mine.started},rest);void worker.terminate();};
      // Output is captured: this process answers the editor on stdout.
      const worker=new Worker(new URL('./editor-script-worker.mjs',import.meta.url),{workerData:{url:pathToFileURL(file).href,args},stdout:true,stderr:true});worker.unref();Object.defineProperty(mine,'worker',{value:worker});Object.defineProperty(mine,'finish',{value:finish});
      for(const stream of [worker.stdout,worker.stderr])stream.on('data',text=>log(String(text).trimEnd()));
      worker.on('message',async message=>{
        if(message.log!==undefined)return log(message.log);
        if(message.progress){const {done,total,text}=message.progress;mine.progress={done:Number(done)||0,total:Number(total)||0,text:String(text).slice(0,300)};return;}
        if(message.done){if(message.stack)log(message.stack);return message.error!==undefined?finish('failed',{error:clean(message.error)}):finish('done',{value:message.value});}
        const {id:call,method,params}=message;let reply;
        try{if(denied.has(method)||String(method).startsWith('script.'))throw Error(deniedMessage(method));
          const value=await asScript({key:mine.key,label:'스크립트: '+script.title},method,()=>{if(mine.status!=='running')throw Error('취소했어요.');return commands[method]?commands[method](params):dispatch(method,params);});reply={id:call,ok:true,value:value===undefined?null:JSON.parse(JSON.stringify(value))};}
        catch(error){reply={id:call,ok:false,error:error.message,code:error.code};}
        if(mine.status==='running')worker.postMessage(reply);
      });
      worker.on('error',error=>finish('failed',{error:clean(error.message)}));worker.on('exit',()=>finish('failed',{error:'스크립트가 끝나기 전에 종료됐어요.'}));
      return state();
    },
    'script.status':()=>state(),
    // Edits made so far stay in their documents, unsaved, one undo step each.
    'script.cancel':()=>{if(job?.status==='running')job.finish('canceled');return state();},
  };
}
