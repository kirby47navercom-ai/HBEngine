import {closeNativeSession} from './native-session-close.mjs';
import {compileNativeUnits,nativeStepTimeoutMs} from './native-compile-units.mjs';
import {NativeObjectCache,compilerIdentity,projectHeaderDigest} from './native-object-cache.mjs';
import {nativeCrashError,parseNativeDiagnostics} from './native-diagnostics.mjs';
import {nativeWorkerResource} from './native-worker-resources.mjs';
import {packagedModuleError} from './packaged-module-error.mjs';
import {nativeComponentDefaultJson} from '../prototype/native-component-defaults.js';
import {nativeLiveQueryKeys} from '../prototype/native-live-query.js';
import {persistentQueryKeys} from '../prototype/runtime-storage.js';
import {NativeProtocol,canonicalWorld,nativeParticleQuery} from '../prototype/native-protocol.js';
import {nativeSources} from './native-source.mjs';
import {writeNativeProject} from './native-project.mjs';
import {worldPatch,applyWorldPatch} from './native-world-patch.mjs';
import {commitNativeWorld} from '../prototype/native-transport.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import {existsSync} from 'node:fs';
import {spawn,execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import readline from 'node:readline';
import {prepareNative,jsonInclude} from './prepare-native.mjs';
import {NativePhysicsQueries,NativePhysicsQueryPool} from './native-physics-query.mjs';
import {nativeModuleRequest,mergeNativeReply} from '../prototype/native-module-query.js';
import {spawnQueryRequest,spawnQueryCursor} from '../prototype/native-spawn.js';
import {pruneTestArtifacts} from './test-artifacts.mjs';
import {nativeSDKFingerprint} from './native-sdk-fingerprint.mjs';
import {nativeSDKPlan,nativeSourceOptimization} from './native-sdk-plan.mjs';
import {nativeMutablePaths} from './native-mutable-paths.mjs';
import {NativeModuleCache} from './native-module-cache.mjs';
import {buildRetainedNative} from './native-retained-build.mjs';
import {publishNativeBinary,removeNativeAttempt} from './native-cache-lock.mjs';
const root=path.resolve(import.meta.dirname,'..'),mutablePaths=nativeMutablePaths(root);
const compiler=process.env.CXX||(process.platform==='win32'&&existsSync('C:/msys64/ucrt64/bin/g++.exe')?'C:/msys64/ucrt64/bin/g++.exe':'g++');
export const nativeCompiler=compiler;
const env={...process.env,PATH:path.dirname(compiler)+path.delimiter+process.env.PATH};
function compileNativeStep(args,{signal,deadline,cwd=root}){
  signal.throwIfAborted();if(performance.now()>=deadline)throw Error('C++ 빌드 시간 제한 초과');
  return new Promise((resolve,reject)=>{
    const child=spawn(compiler,args,{env:{...env,LC_ALL:'C'},cwd,windowsHide:true});let diagnostics='',failure,stopping;
    const append=b=>{diagnostics=(diagnostics+b).slice(-30000);};child.stderr.on('data',append);child.stdout.on('data',append);
    const stop=error=>{if(stopping)return;failure=error;if(child.pid&&child.exitCode===null&&process.platform==='win32')stopping=new Promise(done=>execFile('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,timeout:10000},()=>done()));else{child.kill();stopping=Promise.resolve();}};
    const abort=()=>stop(signal.reason||Error('C++ 빌드 취소'));signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
    const timeout=setTimeout(()=>stop(Error('C++ 빌드 시간 제한 초과')),Math.max(0,deadline-performance.now()));
    child.once('error',error=>{failure=error;});child.once('close',async code=>{clearTimeout(timeout);signal.removeEventListener('abort',abort);await stopping;failure?reject(failure):code===0?resolve(diagnostics):reject(Object.assign(Error(diagnostics||'C++ 빌드 실패'),{compiler:true}));});
  });
}
const spawnDigests=new WeakMap();
function retainedSpawnContext(context,contexts){
  const wire=JSON.stringify(context),digest=createHash('sha256').update(wire).digest('hex');
  for(const candidate of contexts.values())if(spawnDigests.get(candidate)===digest&&JSON.stringify(candidate)===wire)return candidate;
  const snapshot=JSON.parse(wire),pending=[snapshot];
  while(pending.length){const node=pending.pop();Object.freeze(node);for(const child of Object.values(node))if(child&&typeof child==='object')pending.push(child);}
  spawnDigests.set(snapshot,digest);return snapshot;
}

export class NativeHost extends NativeProtocol {
  constructor(){super();this.sessions=new Map();this.physicsQueryPool=new NativePhysicsQueryPool();this.buildControllers=new Set();this.versionModuleCache=mutablePaths.installed?new NativeModuleCache(mutablePaths):null;this.managedModuleCache=mutablePaths.installed&&path.basename(path.dirname(root)).toLowerCase()==='versions'?new NativeModuleCache({...mutablePaths,moduleOwnerRoot:path.dirname(path.dirname(root))}):null;this.moduleCache=this.managedModuleCache||this.versionModuleCache;}
  inspectResources(){
    const modules=[];
    for(const session of this.sessions.values()){
      let templates=0,objects=0;
      for(const context of session.spawnContexts?.values()||[])for(const template of Object.values(context.templates)){templates++;objects+=template.objects.length;}
      modules.push({module:modules.length,workerPid:session.process?.pid||null,busy:!!session.busy,requestObjects:session.requestWorld?.length||0,transportObjects:session.transportWorld?.length||0,sharedWorld:!!session.requestWorld&&session.requestWorld===session.transportWorld,spawnContexts:session.spawnContexts?.size||0,uniqueSpawnContexts:new Set(session.spawnContexts?.values()).size,spawnTemplates:templates,spawnObjects:objects});
    }
    // On-demand only: process.memoryUsage may walk pages. Counts are references,
    // not byte ownership; arrayBuffers is already included in external.
    return {pid:process.pid,node:process.version,memory:process.memoryUsage(),modules,physicsQueries:this.physicsQueryPool.inspect(),nativeCache:this.moduleCache?.inspect()||{root:mutablePaths.modules,installed:false},managedNativeCache:this.managedModuleCache?.inspect()||null,legacyNativeCache:this.versionModuleCache?.inspect()||null};
  }
  registerBinary(binary,metadata){const token=randomUUID();this.sessions.set(token,{token,binary,metadata,packaged:true,queue:Promise.resolve(),lastUsed:Date.now()});return {token,metadata,diagnostics:'사전 빌드 로드'};}
  async build(header,source,{configuration='editor',signal,files=[],headerPath,sourcePath,sourceRoot}={}){
    const controller=new AbortController();this.buildControllers.add(controller);signal=signal?AbortSignal.any([signal,controller.signal]):controller.signal;let releaseCache,session;
    try{
    signal?.throwIfAborted();
    if(!['editor','development','release'].includes(configuration))throw Error('C++ 빌드 구성 오류');
    const generated=nativeSources(header,source,{files,headerPath,sourcePath,sourceRoot:sourceRoot===undefined||configuration!=='release'?sourceRoot:''}),{metadata,header:compiledHeader,source:compiledSource,worker}=generated;await prepareNative();
    const snapshot=await nativeSDKFingerprint(path.join(root,'native/include'),{dependencies:[{name:'nlohmann/json.hpp',file:path.join(jsonInclude,'nlohmann/json.hpp')}],signal,inventory:true}),{entries,...sdk}=snapshot;
    const sourceKey=createHash('sha256').update('project-source-v6-pe-resources-used-sdk-worker-o2'+configuration+compiledHeader+compiledSource+worker+JSON.stringify([generated.files,generated.sourceFiles,generated.includeDirectories,nativeSourceOptimization(configuration)])).digest('hex'),compile=(args,options={})=>compileNativeStep(args,{signal,deadline:performance.now()+nativeStepTimeoutMs,...options}),objectCache=new NativeObjectCache(path.join(mutablePaths.cache,'NativeObjects'));
    let sdkUsed,hash,binary,cacheHit,cacheScope='version';
    const retained=this.managedModuleCache&&await buildRetainedNative({root,directory:path.join(mutablePaths.cache,'NativeSDKPlans'),snapshot,sourceKey,generated,compiler,env,configuration,compile,signal,cache:this.managedModuleCache,objectCache});
    if(retained){({sdkUsed,hash,binary,cacheHit,cacheScope,releaseCache}=retained);}else{
      sdkUsed=await nativeSDKPlan({root,directory:path.join(mutablePaths.cache,'NativeSDKPlans'),snapshot,sourceKey,generated,compiler,env,configuration,compile,signal});const conservative=!!this.managedModuleCache||sdkUsed.mode==='full';hash=createHash('sha256').update(sourceKey+sdkUsed.identity+sdkUsed.fingerprint+(conservative?randomUUID():'')).digest('hex').slice(0,20);const dir=path.join(this.versionModuleCache?.directory||mutablePaths.modules,hash);binary=path.join(dir,process.platform==='win32'?'worker.exe':'worker');if(this.versionModuleCache)releaseCache=await this.versionModuleCache.retain(hash);else await fs.mkdir(dir,{recursive:true});signal.throwIfAborted();
    cacheHit=existsSync(binary);if(!cacheHit){
      const attempt=randomUUID(),compileDir=path.join(dir,'compile-'+attempt),temporary=path.join(dir,'worker-'+attempt+(process.platform==='win32'?'.tmp.exe':'.tmp'));await fs.mkdir(compileDir);
      const objects=[];let published=false,resource;
      try{
        const layout=await writeNativeProject(compileDir,generated);resource=await nativeWorkerResource(compileDir,compiler,{signal});
        // GCC's assembler cannot reopen an intermediate file in a Unicode TEMP
        // on Windows. Pipe translation units directly; keep the game's TEMP intact.
        const common=['-std=c++17','-pipe','-I','native/include','-I',path.relative(root,jsonInclude),...layout.includeDirectories.flatMap(dir=>['-I',path.relative(root,path.join(compileDir,dir))])],file=name=>path.relative(root,path.join(compileDir,name));
        // Optimize the JSON/engine translation unit while preserving user-code debugging. Units come from the
        // object cache when nothing that shapes them changed (incremental build); each step has its own time limit.
        const identity=[compilerIdentity(compiler),snapshot.fingerprint,configuration,await projectHeaderDigest(compileDir)],relativeDir=path.relative(root,compileDir),stable=args=>args.map(arg=>arg.split(relativeDir).join('<project>'));
        const workerArgs=[...common,'-O2','-c',file('worker.cpp'),'-o',file('worker.o')];
        await objectCache.compile(['hb-object-1','worker',...identity,stable(workerArgs),await fs.readFile(path.join(compileDir,'worker.cpp'),'utf8')],path.join(compileDir,'worker.o'),()=>compile(workerArgs));
        for(const [i] of layout.sources.entries())objects.push(path.join(compileDir,'source-'+i+'.o'));await compileNativeUnits(layout.sources,async(source,i,unitSignal)=>{const args=[...common,...nativeSourceOptimization(configuration),'-Wall','-c',file(source),'-o',path.relative(root,objects[i])],sourceFile=path.join(compileDir,source);
          await objectCache.compile(['hb-object-1','unit',...identity,stable(args).map(arg=>arg.replace(/source-\d+\.o$/,'unit.o')),source,await fs.readFile(sourceFile,'utf8')],objects[i],()=>compile(args,{signal:unitSignal}),{debugSource:configuration==='release'?null:sourceFile});},{signal,keepGoing:true});
        await compile([file('worker.o'),...(resource?[path.relative(root,resource)]:[]),...objects.map(file=>path.relative(root,file)),...(configuration==='editor'?[]:['-static']),...(configuration==='release'?['-s']:[]),'-o',path.relative(root,temporary)]);
        signal?.throwIfAborted();
        // Only a complete executable enters the shared cache. Other attempts may
        // commit the same hash while this compiler runs; keep their complete file.
        await fs.writeFile(path.join(dir,'diagnostics.txt'),objectCache.diagnostics.join('\n'));published=await publishNativeBinary(temporary,binary);
      }finally{await Promise.all([temporary,path.join(compileDir,'worker.o'),...(resource?[resource]:[]),...objects].map(file=>fs.unlink(file).catch(error=>{if(error.code!=='ENOENT')throw error;})));if(!published)await removeNativeAttempt(dir,compileDir);}
    }
    }
    signal?.throwIfAborted();
    const warnings=parseNativeDiagnostics(cacheHit?await fs.readFile(path.join(path.dirname(binary),'diagnostics.txt'),'utf8').catch(()=>''):objectCache.diagnostics.join('\n'),{sourceRoot}).filter(row=>row.severity==='warning'&&/^Source\//.test(row.file)).slice(0,200);
    const token=randomUUID();session={token,binary,metadata,sourceRoot,headerPath:headerPath||generated.entry?.headerPath,queue:Promise.resolve(),lastUsed:Date.now(),releaseCache};this.sessions.set(token,session);releaseCache=null;for(const [key,value] of this.sessions)if(key!==token&&Date.now()-value.lastUsed>3600000&&!value.busy){this.sessions.delete(key);await closeNativeSession(value);}
    const now=new Date();await fs.utimes(binary,now,now);await (this.moduleCache?this.moduleCache.prune():pruneTestArtifacts(null,{nativeCacheOnly:true,protectedBinaries:[...this.sessions.values()].map(s=>s.binary)})).catch(error=>console.error('C++ 캐시 정리 실패:',error.message));
    signal.throwIfAborted();
    await objectCache.prune().catch(()=>{});
    return {token,metadata,cacheKey:hash,cacheHit,cacheScope,sdk,sdkUsed,compiler:path.basename(compiler),objectCache:{reused:objectCache.hits,compiled:objectCache.misses},warnings,diagnostics:'빌드 성공'};
    }catch(error){if(error.compiler)error.diagnostics=parseNativeDiagnostics(error.message,{sourceRoot});if(session){this.sessions.delete(session.token);try{await closeNativeSession(session);}catch(cleanup){throw new AggregateError([error,cleanup],'C++ 빌드 실패 후 실행 자원 해제도 실패했어요.');}}throw error;}finally{this.buildControllers.delete(controller);await releaseCache?.();}
  }
  async call(token,request,from,rendererQuery){
    const session=this.sessions.get(token);if(!session||session.retiring||session.closing)throw Error('C++ 실행 수명이 종료됐어요.');session.lastUsed=Date.now();
    if(from&&session.busy)throw Error('실행 중인 C++ 모듈로 순환 호출할 수 없어요.');
    if(from&&from.nativeDepth>=7)throw Error('C++ 모듈 호출 깊이 제한 초과');
    const job=session.queue.then(async()=>{try{if(session.closing||this.sessions.get(token)!==session)throw Error('C++ 실행 수명이 종료됐어요.');
      session.busy=true;session.rendererQuery=rendererQuery;session.nativeDepth=from?from.nativeDepth+1:0;session.nativeBudget=from?.nativeBudget||{count:0};
      const started=performance.now();let decoded=this.decodeRequest(session,request);const decodedAt=performance.now();this.validate(session,decoded);if(decoded.gameSession&&this.gameSessionId!==decoded.gameSession.id){this.gameSessionId=decoded.gameSession.id;this.persistentQueries?.clear();}if(decoded.spawnTemplates){session.spawnContexts??=new Map();decoded={...decoded,spawnTemplates:retainedSpawnContext(decoded.spawnTemplates,session.spawnContexts)};session.spawnContexts.set(decoded.spawnPrefix,decoded.spawnTemplates);if(session.spawnContexts.size>8)session.spawnContexts.delete(session.spawnContexts.keys().next().value);}const validatedAt=performance.now(),frames=decoded.moduleFrames===undefined?[]:this.frameModules(token,decoded.moduleFrames),receipts=[];for(const frame of frames){if(++session.nativeBudget.count>128)throw Error("C++ 모듈 질의 개수 오류");receipts.push({token:frame.token,result:await this.call(frame.token,{...frame.request,scopes:decoded.scopes,activeActors:decoded.activeActors},session,rendererQuery)});}const {moduleFrames,...packet}=decoded,reply=await this.rpc(session,frames.length?packet:decoded),replyAt=performance.now();if(decoded.moduleFrames!==undefined)reply.moduleFrames=receipts;const result=this.validateReply(session,decoded,reply);Object.assign(result.transport,{decodeMs:decodedAt-started,validateMs:validatedAt-decodedAt,replyValidationMs:performance.now()-replyAt});
      const committed=request.worldTransport===1?commitNativeWorld(decoded.objects,result):undefined;
      if(session.transportWorld)session.transportWorld=session.transportWorld===decoded.objects&&committed?committed:commitNativeWorld(session.transportWorld,result);
      // Nested module calls change the worker world, not the client's acknowledged
      // snapshot history. Its next delta still refers to that earlier client world.
      if(request.worldTransport===1){session.requestWorld=committed;session.requestWorldId=request.worldId;session.requestSequence=request.worldSequence;result.worldSequence=request.worldSequence;result.transport.upstreamMode=request.baseSequence?'patch':'full';result.transport.upstreamBytes=Buffer.byteLength(JSON.stringify(request));}
      else if(request.command==='reset'){session.requestWorld=null;session.requestSequence=0;}if(result.nativeError){if(request.worldTransport===1){session.requestWorld=null;session.requestSequence=0;}session.transportWorld=null;}return result;
    }catch(error){if(request.worldTransport===1||request.command==='reset'){session.requestWorld=null;session.requestSequence=0;}session.transportWorld=null;throw error;}finally{session.busy=false;session.nativeBudget=null;session.rendererQuery=null;}});
    // Queue only completion, not the potentially large reply owned by its caller.
    session.queue=job.then(()=>{},()=>{});return job;
  }
  rpc(session,request){
    if(session.closing)throw Error('C++ 실행 수명이 종료됐어요.');
    if(request.spawnPrefix&&session.spawnContexts?.has(request.spawnPrefix)&&(!session.process||session.workerSpawnPrefix!==request.spawnPrefix))request={...request,spawnTemplates:session.spawnContexts.get(request.spawnPrefix)};
    if(!session.process){session.transportWorld=null;session.process=spawn(process.platform==='win32'?path.toNamespacedPath(session.binary):session.binary,[],{env:{...(session.packaged?process.env:{...env,...process.env,PATH:env.PATH}),...(this.debugWait?{HB_CPP_DEBUG_WAIT:String(this.debugWait)}:{})},windowsHide:true,stdio:['pipe','pipe','pipe']});session.lines=readline.createInterface({input:session.process.stdout});session.crash=null;session.errorOutput='';session.process.stderr.on('data',data=>{session.errorOutput=(session.errorOutput+data).slice(-4000);});this.onWorker?.({pid:session.process.pid,binary:session.binary,headerPath:session.headerPath||null,sourceRoot:session.sourceRoot});session.process.on('error',()=>{});session.process.once('exit',()=>{session.process=null;session.workerSpawnPrefix=null;});}
    return new Promise((resolve,reject)=>{const prepareStart=performance.now();const clockOnly=session.metadata.workerProtocol>=2&&["frame","frames","reset"].includes(request.command);if(request.command==="reset"){session.transportWorld=null;this.physicsQueryPool.invalidate(request.gameSession?.id);}const current=clockOnly?null:request[canonicalWorld]?request.objects:JSON.parse(JSON.stringify(request.objects)),patch=!clockOnly&&session.metadata.workerProtocol>=2&&session.transportWorld?(request[canonicalWorld]?.patch&&session.transportWorld===request[canonicalWorld].base?request[canonicalWorld].patch:worldPatch(session.transportWorld,current)):null,packet=clockOnly?{...request,objects:[]}:patch?{...request,objects:undefined,objectPatch:patch}:request;if(!clockOnly)session.transportWorld=current;const payload=JSON.stringify(packet),rpcStart=performance.now();const child=session.process,lines=session.lines,queries=new NativePhysicsQueries(request.objects,{liveQuery:(query,snapshot)=>nativeParticleQuery(query,snapshot,session.rendererQuery),lease:request.command==='reset'?null:this.physicsQueryPool.acquire(request.gameSession?.id),authorizeWorld:query=>spawnQueryRequest(request,query,session.metadata,request.spawnTemplates||session.spawnContexts?.get(request.spawnPrefix))});let finished=false;
      const cleanup=()=>{finished=true;clearTimeout(timeout);queries.close();lines.off('line',onLine);child.off('close',onExit);child.off('error',onError);};const onError=error=>{if(finished)return;cleanup();session.transportWorld=null;reject(session.packaged&&!error.nativeCrash?packagedModuleError(session.binary,error):error);},onExit=code=>{if(timedOut)return onError(Error('C++ 함수 실행 시간 제한 초과'+(request.nativeId?': '+request.nativeId:'')));const crash=session.crash;session.crash=null;void nativeCrashError({binary:session.binary,exitCode:code??0,crash,output:session.errorOutput,compiler:session.packaged?'':compiler,env,sourceRoot:session.sourceRoot}).then(onError,()=>onError(Error('C++ 실행 프로세스가 종료됐어요: '+code)));};let timedOut=false,timeout;
      // No limit while a debugger holds the module: a breakpoint may stop it for minutes.
      const limit=()=>{clearTimeout(timeout);timeout=setTimeout(()=>{timedOut=true;child.kill();onError(Error('C++ 함수 실행 시간 제한 초과'+(request.nativeId?': '+request.nativeId:'')));},5000);};limit();
      const onLine=async line=>{if(finished)return;
        if(line.startsWith('HB_DEBUGGER\t')){if(line.endsWith('done'))limit();else clearTimeout(timeout);return;}
        if(line.startsWith('HB_CRASH\t')){try{session.crash=JSON.parse(line.slice(9));}catch{}return;}
        if(line.startsWith('HB_QUERY\t')){let reply;try{if(Buffer.byteLength(line,'utf8')>4000000)throw Error('C++ 질의 크기 제한 초과');const query=JSON.parse(line.slice(9));let value;if(query.key==='componentDefaultJson')value=nativeComponentDefaultJson(query.args);else if(persistentQueryKeys.has(query.key)){if(!this.persistentQueries)throw Error('게임 저장·데이터 서비스가 준비되지 않았어요.');value=await this.persistentQueries(query.key,query.args);}else if(nativeLiveQueryKeys.has(query.key)){if(++session.nativeBudget.count>128)throw Error('GPU 파티클 질의 개수 오류');value=await nativeParticleQuery(query,request.objects.length?request.objects:session.transportWorld||[],session.rendererQuery);}else if(query.key==='nativeModule'){
          if(++session.nativeBudget.count>128)throw Error('C++ 모듈 질의 개수 오류');const authorized=spawnQueryRequest(request,query,session.metadata,request.spawnTemplates||session.spawnContexts?.get(request.spawnPrefix));this.validate(session,{command:'reset',objects:query.objects});const route=nativeModuleRequest(authorized,query,token=>this.module(token)),result=await this.call(route.token,route.request,session,session.rendererQuery);
          request.nativeBindings=authorized.nativeBindings;request[spawnQueryCursor]=query.operations?.length||0;for(const state of mergeNativeReply(result,route.call.self).objects){const binding=request.nativeBindings.find(b=>b.id===state.id);if(binding&&state.nativeProperties)binding.properties=state.nativeProperties;}value={token:route.token,call:route.call,result};
        }else value=await queries.query(query);reply={ok:true,value};}catch(error){reply={ok:false,error:error.message};}if(!finished)child.stdin.write(JSON.stringify(reply)+'\n',error=>{if(error)onError(error);});return;}
        const start=line.indexOf('HB_RESULT\t');if(start<0)return;try{const result=JSON.parse(line.slice(start+10));cleanup();if(result.ok){if(request.spawnTemplates)session.workerSpawnPrefix=request.spawnPrefix;result.transport={...result.transport,mode:clockOnly?"clock":packet.objectPatch?"patch":"full",bytes:Buffer.byteLength(payload),patchOperations:packet.objectPatch?.length||0,prepareMs:rpcStart-prepareStart,replyBytes:Buffer.byteLength(line),returnedObjects:result.objects?.length||0,rpcMs:performance.now()-rpcStart,physicsQueryMs:queries.queryMs,physicsQueryCount:queries.count,physicsCacheReused:!!queries.lease?.reused};resolve(result);}else{session.transportWorld=null;reject(Error(result.error));}}catch(error){onError(error);}};lines.on('line',onLine);child.once('close',onExit);child.once('error',onError);child.stdin.write(payload+'\n',error=>{if(error)onError(error);});});
  }
  async trimWorlds(keepTokens){
    const keep=new Set(keepTokens),retired=[];
    for(const [token,session]of this.sessions){
      if(keep.has(token)||session.retiring||session.closing)continue;
      const objects=Math.max(session.requestWorld?.length||0,session.transportWorld?.length||0),contexts=session.spawnContexts?.size||0;
      if(!objects&&!contexts)continue;
      // Reset the retired world, not its compiled module or C++ static storage.
      if(session.process)await this.call(token,{command:'reset',objects:[]});
      if(this.sessions.get(token)!==session||session.closing)continue;
      session.requestWorld=session.transportWorld=null;session.requestSequence=0;session.requestWorldId=null;session.spawnContexts?.clear();session.workerSpawnPrefix=null;
      retired.push({objects,spawnContexts:contexts,workerRetained:!!session.process});
    }
    return {worlds:retired.length,retired};
  }
  async release(token){const session=this.sessions.get(token);if(!session)return false;session.retiring=true;await session.queue?.catch(()=>{});if(session.busy)throw Error('C++ 요청이 진행 중이에요.');if(this.sessions.get(token)!==session)return false;this.sessions.delete(token);await closeNativeSession(session);if(!this.sessions.size)this.physicsQueryPool.clear();return true;}
  close(){if(this.closeJob)return this.closeJob;for(const controller of this.buildControllers)controller.abort(Error('C++ 실행기가 닫혔어요.'));const sessions=[...this.sessions.values()];for(const session of sessions)session.closing=true;this.sessions.clear();const completion=Promise.all(sessions.map(closeNativeSession)).then(()=>{this.physicsQueryPool.dispose();this.physicsQueryPool=new NativePhysicsQueryPool();});this.closeJob=completion;completion.finally(()=>{if(this.closeJob===completion)this.closeJob=null;}).catch(error=>console.error('C++ 실행 자원 해제 실패:',error.message));return completion;}
}
