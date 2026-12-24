#!/usr/bin/env node
// Automatic tests of the user's game: every .hbgametest.json runs in its own bounded, windowless process (mcp-play.mjs).
//   node tools/project-tests.mjs <game.hbproject> [test name or path ...] [--list] [--json] [--junit result.xml]
// Exit code for CI: 0 every test passed, 1 a test failed, 2 the tests could not run (bad project, no such test, no tests).
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {assetTitle} from '../prototype/asset-documents.js';
import {testAssetError} from '../prototype/test-assets.js';
import {overlayProject,playTest} from './mcp-play.mjs';
import {projectText} from './project-bytes.mjs';
import {readProjectManifest} from './project-manifest.mjs';
import {performanceTest,performanceText,performanceTable} from './performance-test.mjs';

async function openSource(source){const record=await readProjectManifest(source.file);overlayProject(record.project,source.overlay);return record;}
export async function listTests(project){
  const rows=[];for(const file of (await project.files({metadata:false})).filter(f=>f.kind==='gametest')){
    let data,error;try{data=JSON.parse((await projectText(project,file.path)).replace(/^\uFEFF/,''));error=testAssetError(data);}catch(e){error=e.message;}
    rows.push({path:file.path,name:assetTitle(file.path),...(error?{error}:{scene:data.scene||undefined,seconds:data.seconds,...(data.performance?{performance:true}:{})}),data});}
  return rows.sort((a,b)=>a.path.localeCompare(b.path));
}
async function runOne(source,row,signal){
  const began=performance.now(),done=result=>({test:row.path,name:row.name,...result,durationMs:Math.round(performance.now()-began)});
  if(row.error)return done({ok:false,message:'테스트 에셋을 읽지 못했어요: '+row.error});
  const {scene,blueprint,seconds,inputs,steps,timeoutSeconds,passAtEnd}=row.data;let run;
  if(row.data.performance)try{const {performance:goal}=row.data,result=await performanceTest(source,{scene,seconds,inputs,timeoutSeconds:Math.max(30,timeoutSeconds),...goal},signal);return done({ok:result.ok,message:result.message,performance:result,table:performanceTable(result),details:performanceText(result).slice(1)});}catch(error){if(signal?.aborted)throw error;return done({ok:false,message:error.message});}
  try{run=await playTest(source,{seconds,inputs,steps,scene:scene||undefined,timeoutSeconds,test:{blueprint},watch:[]},signal);}catch(error){if(signal?.aborted)throw error;return done({ok:false,message:error.message});}
  const {checks=0,finished=false,failures=[],message}=run.test||{},base={seconds:run.seconds,checks,...(run.logs?.length?{logs:run.logs.slice(-50)}:{})};
  if(run.error){const {message:text,...where}=run.error;return done({ok:false,message:'실행 오류: '+text,...(where.node?{at:where}:{}),failures,...base,...(run.engineOutput?{engineOutput:run.engineOutput}:{})});}
  if(failures.length){const {message:text,seconds:at,...where}=failures[0];return done({ok:false,message:text+(failures.length>1?' (외 '+(failures.length-1)+'건)':''),...(where.node?{at:where}:{}),failures,...base});}
  const stuck=run.steps?.find(step=>!step.ok);if(stuck&&!finished)return done({ok:false,message:(stuck.step+1)+'번째 단계에서 멈췄어요. '+(stuck.message||''),...base});
  if(!finished&&!passAtEnd)return done({ok:false,message:(run.stoppedBy?'게임이 먼저 끝나':steps&&!run.stepsLeft?'단계를 모두 마쳤지만':seconds+'초 안에')+' Finish Test 노드에 닿지 않았어요. 시간을 늘리거나, 오류 없이 끝까지 도는지만 볼 때는 passAtEnd를 켜세요.',...base});
  return done({ok:true,...(message?{message}:{}),...base});
}
// tests: names or paths; all when left out. onProgress({index,total,test}) before each, onResult(row) after each.
export async function runTests(source,{tests,onProgress,onResult}={},signal){
  const record=await openSource(source),all=await listTests(record.project);let rows=all;
  if(tests!==undefined){if(!Array.isArray(tests)||!tests.length)throw Error('tests는 테스트 이름이나 경로 목록이에요.');
    rows=[...new Set(tests.flatMap(name=>{const found=all.filter(r=>r.path===name||r.name===name);if(!found.length)throw Error('테스트가 없어요: '+name+'. 있는 테스트: '+(all.map(r=>r.name).join(', ')||'없음'));return found;}))];}
  if(!rows.length)throw Error('자동 테스트 에셋이 없어요. 콘텐츠에서 "자동 테스트"(gametest)를 만드세요.');
  const results=[],began=performance.now();
  for(const [index,row] of rows.entries()){onProgress?.({index,total:rows.length,test:row.name});const result=await runOne(source,row,signal);results.push(result);onResult?.(result);}
  const failed=results.filter(r=>!r.ok).length;return {ok:!failed,total:results.length,passed:results.length-failed,failed,durationMs:Math.round(performance.now()-began),results};
}
export function junit(run,suite){
  const x=v=>String(v??'').replace(/[^\t\n\r\x20-\ud7ff\ue000-\ufffd]/g,'').replace(/[<>&"]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;'})[c]),s=ms=>(ms/1000).toFixed(3);
  return '<?xml version="1.0" encoding="UTF-8"?>\n<testsuite name="'+x(suite)+'" tests="'+run.total+'" failures="'+run.failed+'" time="'+s(run.durationMs)+'">\n'+run.results.map(r=>'  <testcase classname="'+x(path.posix.dirname(r.test))+'" name="'+x(r.name)+'" time="'+s(r.durationMs)+'">'+(r.ok?'':'<failure message="'+x(r.message)+'">'+x([where(r.at),...(r.details||[]),...(r.failures||[]).map(f=>f.message+' · '+where(f))].filter(Boolean).join('\n'))+'</failure>')+'</testcase>\n').join('')+'</testsuite>\n';
}
const where=at=>at?.node?at.blueprint+' · '+at.view+' · '+at.title+' ('+at.node+')'+(at.object?' · '+(at.object.name||at.object.id):''):'';

const recordedPath=async project=>{try{return JSON.parse(await fs.readFile(path.join(project.root,'Library/CameraPath.json'),'utf8'));}catch{throw Error('녹화한 카메라 경로가 없어요. 편집기에서 게임을 한 번 플레이하면 그때 카메라가 간 길이 저장돼요.');}};
// Editor session commands: the Test window polls test.status while the tests run beside the editor's own work.
export function testMethods({project,source}){
  let job=null,perf=null;
  return {
    // The performance window and hbengine_play: one run, by default the project's first performance test or 60 fps in the startup level.
    'performance.run':(params={})=>{
      if(perf?.status==='running')throw Error('성능을 이미 재고 있어요.');
      const controller=new AbortController(),mine=perf={status:'running',run:0,runs:0,controller},src=source();
      (async()=>{const {test,...over}=params;let spec={};if(!over.scene){const rows=(await listTests((await openSource(src)).project)).filter(r=>r.data?.performance&&!r.error&&(!test||r.name===test||r.path===test));if(test&&!rows.length)throw Error('성능 테스트가 없어요: '+test);if(rows.length){const {scene,seconds,inputs,performance:goal}=rows[0].data;spec={scene,seconds,inputs,...goal};mine.test=rows[0].name;}}
        if(over.camera==='recorded')over.camera=(await recordedPath(project())).camera;return performanceTest(src,{...spec,...over},controller.signal,p=>Object.assign(mine,p));})()
        .then(result=>Object.assign(mine,{status:'done',result,table:performanceTable(result),details:performanceText(result)}),error=>Object.assign(mine,{status:controller.signal.aborted?'canceled':'failed',error:error.message}));
      return {status:'running'};
    },
    'performance.status':()=>{if(!perf)return {status:'idle'};const {controller,...state}=perf;return state;},
    'performance.cancel':()=>{perf?.controller.abort();return {canceled:perf?.status==='running'};},
    // The camera path of the last play from the editor, for performance.camera of a test.
    'performance.recordedPath':()=>recordedPath(project()),
    'test.list':async()=>({tests:(await listTests((await openSource(source())).project)).map(({data,...row})=>row)}),
    'test.run':({tests}={})=>{
      if(job?.status==='running')throw Error('테스트가 이미 실행 중이에요.');
      const controller=new AbortController(),mine=job={status:'running',index:0,total:0,test:'',results:[],controller};
      runTests(source(),{tests,onProgress:p=>Object.assign(mine,p),onResult:row=>mine.results.push(row)},controller.signal).then(run=>Object.assign(mine,run,{status:'done'}),error=>Object.assign(mine,{status:controller.signal.aborted?'canceled':'failed',error:error.message}));
      return {status:'running'};
    },
    'test.status':()=>{if(!job)return {status:'idle',results:[]};const {controller,...state}=job;return state;},
    'test.cancel':()=>{job?.controller.abort();return {canceled:job?.status==='running'};},
  };
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const args=process.argv.slice(2),flag=name=>{const i=args.indexOf(name);return i>=0&&!!args.splice(i,1);},junitAt=args.indexOf('--junit'),xml=junitAt>=0?args.splice(junitAt,2)[1]:null,list=flag('--list'),json=flag('--json');
  const print=console.log;console.log=(...values)=>console.error(...values); // engine messages stay out of the report
  try{
    const [file,...tests]=args;if(!file||junitAt>=0&&!xml||args.some(a=>a.startsWith('--')))throw Error('node tools/project-tests.mjs <project.hbproject> [테스트 이름 ...] [--list] [--json] [--junit 결과.xml]');
    const source={file:path.resolve(file)};
    if(list){const rows=(await listTests((await openSource(source)).project)).map(({data,...row})=>row);print(json?JSON.stringify(rows,null,2):rows.map(r=>r.name+'\t'+r.path).join('\n'));}
    else{
      const run=await runTests(source,{tests:tests.length?tests:undefined,onResult:json?undefined:r=>print((r.ok?'통과 ':'실패 ')+r.name+' ('+(r.durationMs/1000).toFixed(1)+'초, 검사 '+(r.checks||0)+'개)'+(r.message?' · '+r.message:'')+(r.ok||!r.at?'':'\n     '+where(r.at)))});
      if(xml)await fs.writeFile(path.resolve(xml),junit(run,path.basename(file,'.hbproject')));
      print(json?JSON.stringify(run,null,2):'테스트 '+run.total+'개 중 '+run.passed+'개 통과, '+run.failed+'개 실패');process.exitCode=run.ok?0:1;
    }
  }catch(error){console.error(error.message);process.exitCode=2;}
}
