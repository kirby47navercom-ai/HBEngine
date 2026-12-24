#!/usr/bin/env node
// Does the game hold its frame rate, and if not, what is to blame? Plays the level in the hidden native player along a
// camera path or the inputs of a test, measures every frame (performance-recorder.mjs) and judges it against budgets.
//   node tools/performance-test.mjs <game.hbproject> [--scene path] [--fps 60] [--quality high] [--seconds 10] [--json]
// Other programs only ever make a frame slower, never faster. So a run that stays inside the budgets proves the level can,
// and a run that does not is repeated: every repeat plays the same frames, and the fastest time of each frame counts.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {performanceDefaults,performanceError,qualityLevels} from '../prototype/performance-budgets.js';
import {bounded,inputPackets,overlayProject,playerExecutable,playerPackage} from './mcp-play.mjs';
import {projectText} from './project-bytes.mjs';
import {readProjectManifest} from './project-manifest.mjs';

const round=(v,d=2)=>Number.isFinite(v)?Math.round(v*10**d)/10**d:null,sorted=list=>list.filter(Number.isFinite).sort((a,b)=>a-b);
const at=(list,p)=>list.length?list[Math.min(list.length-1,Math.ceil(list.length*p)-1)]:null,median=list=>at(sorted(list),.5);
const spread=list=>{const s=sorted(list);return s.length?{median:round(at(s,.5)),p95:round(at(s,.95)),p99:round(at(s,.99)),max:round(s.at(-1))}:null;};
const vendors={4318:'NVIDIA',4098:'AMD',32902:'Intel',5140:'소프트웨어 렌더러'};

export async function measure(source,spec,signal){
  const player=playerExecutable();if(!player)throw Error('네이티브 실행 파일(HBNativePlayer.exe)을 찾지 못해 성능을 잴 수 없어요. 엔진을 빌드하세요.');
  const fps=spec.targetFps,[width,height]=spec.resolution,warmup=Math.round(spec.warmup*fps),frames=warmup+Math.round(spec.seconds*fps),size=[width,height];
  const work=await fs.mkdtemp(path.join(os.tmpdir(),'hb-performance-')),out=path.join(work,'frames.json'),job=path.join(work,'playtest.json');
  try{
    // The inputs are written for 60 steps per second; the frames of this run may be shorter or longer.
    const inputs=inputPackets(spec.inputs,Math.round((frames/fps)*60),size).map(p=>({...p,frame:Math.round(p.frame*fps/60)}));
    await fs.mkdir(path.join(work,'Profile'));await fs.writeFile(job,JSON.stringify({overlay:source.overlay,frames,inputs,...(spec.testBlueprint?{test:{blueprint:spec.testBlueprint}}:{}),perf:{out,camera:spec.camera,quality:spec.quality,collect:spec.collect,censusEvery:Math.max(30,Math.round(frames/4))}}));
    const run=await bounded(player,['--hidden','--silent','--uncapped','--frames',String(frames),'--package',playerPackage(player),'--editor-project',source.file,'--editor-profile',path.join(work,'Profile'),'--editor-size',width+'x'+height,...(spec.scene?['--editor-scene',spec.scene]:[])],
      {env:{HB_PLAYTEST:job,HB_FIXED_DELTA:String(1/fps),HB_PARTITION_BUDGET:'1',HB_TRUST_DIR:(await import('./project-plugins.mjs')).trustDirectory(),HB_USER_DATA_DIR:path.join(work,'UserData')},seconds:spec.timeoutSeconds,signal});
    const text=await fs.readFile(out,'utf8').catch(()=>null);
    if(!text){const dir=path.join(work,'Profile','Sessions'),log=await fs.readdir(dir).then(async names=>(await Promise.all(names.filter(n=>n.endsWith('.log')).map(n=>fs.readFile(path.join(dir,n),'utf8')))).join('\n')).catch(()=>'');throw Error((run.timedOut?spec.timeoutSeconds+'초 안에 측정이 끝나지 않았어요. ':'게임이 측정 중에 멈췄어요. ')+(log||run.errors).trim().slice(-2500));}
    const data=JSON.parse(text);data.warmup=warmup;return data;
  }finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});}
}

// The fastest measurement of every frame over all runs, each value with the run it came from.
function combine(runs){
  const frames=[];for(let i=runs[0].warmup;i<Math.min(...runs.map(r=>r.frames.length));i++){const rows=runs.map(r=>r.frames[i]).filter(r=>!r.skip&&r.ms>0);if(!rows.length)continue;
    const least=key=>rows.reduce((a,b)=>b[key]!==null&&(a[key]===null||b[key]<a[key])?b:a),frame=least('ms');frames.push({frame:frame.frame,at:frame.at,scene:frame.scene,ms:frame.ms,cpu:least('cpu').cpu,draw:least('draw').draw,gpu:least('gpu').gpu,calls:Math.max(...rows.map(r=>r.calls)),scale:Math.min(...rows.map(r=>r.scale??1)),costs:least('cpu').costs,stages:least('gpu').stages||{},gc:Math.min(...rows.map(r=>r.gc||0))});}
  return frames;
}
const average=(frames,key)=>{const sum=new Map();for(const f of frames)for(const [name,ms] of Object.entries(f[key]))sum.set(name,(sum.get(name)||0)+ms);return [...sum].map(([name,ms])=>[name,ms/frames.length]).sort((a,b)=>b[1]-a[1]);};

// What a GPU stage works on, by name: [Korean title, function of the census that lists who is behind it].
const triangles=c=>c.meshes.filter(m=>!m.transparent).slice(0,4).map(m=>({asset:m.asset,object:m.name,triangles:m.triangles,count:m.objects})),clear=c=>c.meshes.filter(m=>m.transparent).slice(0,4).map(m=>({asset:m.asset,object:m.name,triangles:m.triangles,count:m.objects}));
const gpuStages={
  shadowMaps:['그림자 맵',c=>[...c.lights.map(l=>({object:l.name,light:l.type,shadowSize:l.shadowSize,views:l.views})).sort((a,b)=>b.views*b.shadowSize-a.views*a.shadowSize).slice(0,4),...triangles(c).slice(0,2)],'그림자를 만드는 조명 수나 해상도, 멀리 있는 물체의 castShadow를 줄이세요.'],
  probes:['반사 캡처',()=>[],'항상 다시 캡처하는 반사 프로브를 정적으로 바꾸세요.'],
  rayStructures:['레이트레이싱 장면 구성',triangles,'움직이거나 변형되는 물체 수를 줄이거나 레이트레이싱을 끄세요.'],
  rayDepth:['레이트레이싱 깊이',triangles,'화면에 보이는 삼각형을 줄이세요(LOD, 정밀 메시).'],
  rayShadows:['레이트레이싱 그림자',c=>c.lights.map(l=>({object:l.name,light:l.type})).slice(0,4),'레이트레이싱 그림자를 끄거나 해상도를 낮추세요.'],
  rayLighting:['레이트레이싱 반사·간접광',()=>[],'레이트레이싱 반사나 GI를 끄거나 해상도를 낮추세요.'],
  opaque:['불투명 물체',triangles,'삼각형이 많은 에셋에 LOD나 정밀 메시를 쓰고, 화면을 많이 덮는 노드 머테리얼을 단순하게 하세요.'],
  transparent:['반투명 물체·이펙트',clear,'겹쳐 그려지는 반투명 물체와 파티클을 줄이세요.'],
  post:['후처리',c=>c.post.map(name=>({effect:name})),'포스트 프로세스 효과를 줄이거나 화면 비율을 낮추세요.'],
  display:['화면 출력',()=>[],''],setup:['프레임 준비',()=>[],''],
};
const systems={physics:['물리','움직이는 강체·소프트 바디·충돌체 수를 줄이세요.'],animation:['애니메이션·동기화','뼈대가 있는 캐릭터 수를 줄이거나 군중을 쓰세요.'],ai:['AI·감지','행동 트리와 감지 컴포넌트의 갱신 간격을 늘리세요.'],navigation:['길찾기','길찾기 요청을 줄이세요.'],movement:['캐릭터 이동',''],particles:['파티클','파티클 수를 줄이세요.'],projectiles:['투사체',''],abilities:['어빌리티·네트워크',''],ui:['UI 위젯','매 프레임 바뀌는 위젯을 줄이세요.'],audio:['오디오',''],'level streaming':['레벨 불러오기','셀이나 서브레벨을 더 잘게 나누거나 partitionBudgetMs를 낮추세요.'],render:['그리기 준비(게임 스레드)','따로 움직이는 메시 오브젝트 수를 줄이세요. 움직이지 않는 물체는 자동으로 묶여요.'],engine:['엔진','']};
// 'bp <asset> <object> <node>' and system names → rows a person and an AI can act on. node(asset,id) gives the title of a node.
function named(rows,names){
  const out=[],scripts=new Map();for(const [key,ms] of rows){const bp=key.split('\t');if(bp[0]==='bp'){const [,asset,object,node]=bp;let s=scripts.get(asset);if(!s){scripts.set(asset,s={kind:'blueprint',name:asset,ms:0,objects:new Map(),nodes:new Map()});out.push(s);}s.ms+=ms;s.objects.set(object,(s.objects.get(object)||0)+ms);s.nodes.set(node,(s.nodes.get(node)||0)+ms);continue;}
    const feature=key.startsWith('feature:')?key.slice(8):'',[title,advice]=systems[key]||[feature?names.feature(feature):key,''];out.push({kind:'system',name:title,key,ms,...(advice?{advice}:{})});}
  const top=map=>[...map].sort((a,b)=>b[1]-a[1]);
  return out.sort((a,b)=>b.ms-a.ms).map(({objects,nodes,...row})=>({...row,ms:round(row.ms),...(objects?{objectCount:objects.size,objects:top(objects).slice(0,3).map(([id,ms])=>({id,name:names.object(id),ms:round(ms)})),nodes:top(nodes).slice(0,3).map(([id,ms])=>({id,title:names.node(row.name,id),ms:round(ms)}))}:{})}));
}
export function judge(runs,spec,names={feature:v=>v,object:v=>v,node:(a,v)=>v}){
  const frames=combine(runs);if(!frames.length)throw Error('잰 프레임이 없어요. seconds를 늘리세요.');
  const census=runs.map(r=>r.census.at(-1)).find(Boolean)||{meshes:[],lights:[],post:[]},heaviest=runs.flatMap(r=>r.census).sort((a,b)=>b.meshes.reduce((n,m)=>n+m.triangles,0)-a.meshes.reduce((n,m)=>n+m.triangles,0))[0]||census;
  const values=key=>frames.map(f=>f[key]),budgets={frameMs:1000/spec.targetFps,...spec.budgets},least=pick=>Math.min(...runs.map(pick).filter(Number.isFinite));
  const cpu=frames.map(f=>Math.max(f.cpu,f.draw||0)),peak=(rows,key)=>Math.max(0,...rows.map(r=>r[key]||0));
  const metric=(key,title,unit,stats,value,ranges)=>({key,title,unit,value:round(value),...(stats||{}),budget:round(budgets[key])??undefined,...(ranges?{runs:ranges.map(v=>round(v))}:{})});
  const per=(key,fn=f=>f[key])=>runs.map(r=>at(sorted(r.frames.slice(r.warmup).filter(f=>!f.skip&&f.ms>0).map(fn)),.95));
  const metrics=[metric('frameMs','프레임 시간','ms',spread(values('ms')),at(sorted(values('ms')),.95),per('ms')),metric('cpuMs','CPU','ms',spread(cpu),at(sorted(cpu),.95),per('cpu',f=>Math.max(f.cpu,f.draw||0))),
    metric('gpuMs','GPU','ms',spread(values('gpu')),at(sorted(values('gpu')),.95),per('gpu')),metric('drawCalls','그리기 호출','',{median:median(values('calls')),max:Math.max(...values('calls'))},Math.max(...values('calls'))),
    metric('memoryMB','메모리','MB',null,least(r=>peak(r.memory,'scriptMB')+peak(r.host,'memoryMB'))),metric('videoMemoryMB','그래픽 메모리','MB',null,least(r=>peak(r.memory,'videoMB'))),
    metric('loadSeconds','불러오기','초',null,least(r=>Math.max(r.startMs/1000,...r.loads.map(l=>l.seconds))))].map(m=>({...m,...(m.budget!==undefined&&m.value!==null?{ok:m.value<=m.budget}:{})}));
  const ok=metrics.every(m=>m.ok!==false),over=metrics.filter(m=>m.ok===false);
  // The longest of the three parts that work side by side sets the pace.
  const parts={cpu:at(sorted(values('cpu')),.95),draw:at(sorted(values('draw')),.95)||0,gpu:at(sorted(values('gpu')),.95)||0},limit=Object.entries(parts).sort((a,b)=>b[1]-a[1])[0][0];
  const costs=average(frames,'costs').filter(([k])=>k!=='wait'),stages=average(frames,'stages');
  const cpuBlame=named(costs,names).slice(0,8),gpuBlame=stages.filter(([,ms])=>ms>=.05).slice(0,8).map(([key,ms])=>{const [title,who,advice]=gpuStages[key]||[key,()=>[],''];return {kind:'stage',name:title,key,ms:round(ms),by:who(heaviest),...(advice?{advice}:{})};});
  const drawBlame=[{kind:'system',name:'그리기 명령 만들기',ms:round(parts.draw),by:[...heaviest.meshes].sort((a,b)=>b.objects-a.objects).slice(0,4).map(m=>({asset:m.asset,object:m.name,count:m.objects})),advice:'서로 다른 메시와 머테리얼 조합의 수를 줄이세요. 같은 조합은 한 번에 그려져요.'}];
  // Worst frames: what took longer than it usually does. Frames right behind each other count as one event.
  const usual=new Map(),typical=(kind,key)=>{const id=kind+key;if(!usual.has(id))usual.set(id,median(frames.map(f=>f[kind][key]||0))||0);return usual.get(id);},middle=median(values('ms')),worst=[];
  for(const f of [...frames].sort((a,b)=>b.ms-a.ms)){if(worst.length>=5||f.ms<Math.max(middle*1.5,budgets.frameMs*(worst.length?1:.5)))break;if(worst.some(w=>Math.abs(w.frame-f.frame)<5))continue;
    const causes=[...Object.entries(f.costs).filter(([k])=>k!=='wait').map(([k,ms])=>['costs',k,ms-typical('costs',k)]),...Object.entries(f.stages).map(([k,ms])=>['stages',k,ms-typical('stages',k)]),...(f.gc>1?[['gc','gc',f.gc]]:[])].sort((a,b)=>b[2]-a[2])[0];
    const extra=f.ms-middle,cause=!causes||causes[2]<extra*.25?{kind:'unknown',name:'엔진 밖(다른 프로그램이나 드라이버)'}:causes[0]==='gc'?{kind:'system',name:'메모리 정리(GC)',ms:round(causes[2]),advice:'매 프레임 새 배열이나 구조체를 만드는 블루프린트를 줄이세요.'}:causes[0]==='stages'?{kind:'stage',name:gpuStages[causes[1]]?.[0]||causes[1],ms:round(causes[2])}:named([[causes[1],causes[2]]],names)[0];
    worst.push({frame:f.frame,seconds:round(f.at),ms:round(f.ms),cause});}
  const blame=limit==='gpu'?gpuBlame:limit==='draw'?drawBlame:cpuBlame,value=metrics[0].value,label=b=>b?b.name+' '+b.ms+'ms'+(b.nodes?.length?' ('+b.nodes[0].title+' 노드, '+b.objects[0].name+')':b.by?.length?' ('+b.by.slice(0,2).map(r=>r.asset||r.object||r.effect).filter(Boolean).join(', ')+')':''):'';
  const limitTitle={cpu:'CPU(게임 스레드)',draw:'CPU(그리기 명령)',gpu:'GPU'}[limit],holds=metrics[0].ok;
  const message=(holds?spec.targetFps+'fps를 지켜요':spec.targetFps+'fps를 지키지 못해요')+': 프레임 95%가 '+value+'ms 안(예산 '+metrics[0].budget+'ms). '+(over.some(m=>m.key!=='frameMs')?'예산 초과: '+over.filter(m=>m.key!=='frameMs').map(m=>m.title+' '+m.value+m.unit+' > '+m.budget+m.unit).join(', ')+'. ':'')+'가장 오래 걸린 쪽은 '+limitTitle+': '+blame.slice(0,2).map(label).filter(Boolean).join(', ')+'.'+(!holds&&blame[0]?.advice?' '+blame[0].advice:'');
  const scale=Math.min(...values('scale'));
  return {ok,message,holdsTarget:holds,targetFps:spec.targetFps,quality:runs[0].quality||spec.quality,resolution:spec.resolution,runs:runs.length,frames:frames.length,metrics,limitedBy:limit,blame,cpu:cpuBlame,gpu:gpuBlame,worstFrames:worst,...(scale<1?{lowestRenderScale:scale}:{}),device:{gpu:vendors[runs[0].adapter]||String(runs[0].adapter)},...(runs.some(r=>r.loads.length)?{loads:runs[0].loads}:{}),census:{triangles:heaviest.meshes.reduce((n,m)=>n+m.triangles,0),shadowLights:heaviest.lights.length,...(heaviest.crowds?{crowdMembers:heaviest.crowds.visible}:{})}};
}
async function namesFor(project,scenes){
  const [{features},{nodeTitle,allGraphContexts}]=await Promise.all([import('../prototype/features/index.js'),import('../prototype/blueprint-model.js')]),objects=new Map(),files=new Map();
  for(const file of scenes)try{for(const o of JSON.parse(await projectText(project,file)).objects||[])objects.set(o.id,o.name||o.id);}catch{/* a generated level */}
  return {objects,files,async load(keys){for(const asset of new Set(keys.map(k=>k.split('\t')).filter(k=>k[0]==='bp').map(k=>k[1])))if(asset.endsWith('.hbblueprint.json')&&!files.has(asset))try{const root=JSON.parse(await projectText(project,asset)),titles=new Map();for(const {graph} of graphsOf(root))for(const n of graph.nodes||[])try{titles.set(n.id,nodeTitle(n,graph));}catch{titles.set(n.id,n.key);}files.set(asset,titles);}catch{files.set(asset,new Map());}},
    feature:id=>features.find(f=>f.id===id)?.title||id,object:id=>objects.get(id)||id,node:(asset,id)=>files.get(asset)?.get(id)||id};
}
const graphsOf=root=>[root,root.construction,...[...root.functions||[],...root.macros||[]].map(d=>d.graph)].filter(Boolean).map(graph=>({graph}));
// onProgress({run,runs}) before each run.
export async function performanceTest(source,options={},signal,onProgress){
  const spec={...performanceDefaults,...options,budgets:{...options.budgets}},problem=performanceError(spec);if(problem)throw Error(problem);
  const record=await readProjectManifest(source.file);overlayProject(record.project,source.overlay);
  const names=await namesFor(record.project,[spec.scene||source.startupScene||record.manifest.startupScene]),runs=[];let result;
  while(runs.length<spec.runs){onProgress?.({run:runs.length+1,runs:spec.runs});const run=await measure(source,spec,signal);runs.push(run);await names.load(run.frames.flatMap(f=>Object.keys(f.costs)));result=judge(runs,spec,names);if(result.ok)break;}
  return result;
}
// The same rows for the editor window, the command line and CI.
export const performanceTable=r=>r.metrics.map(m=>({name:m.title,value:m.value===null?'-':m.value+m.unit,budget:m.budget===undefined?'':m.budget+m.unit,ok:m.ok}));
export const performanceText=r=>[r.message,...r.blame.slice(0,5).map(b=>'- '+b.name+' '+b.ms+'ms'+(b.nodes?' · '+b.nodes.map(n=>n.title+' '+n.ms+'ms').join(', ')+' · '+b.objects.map(o=>o.name).join(', ')+(b.objectCount>3?' 외 '+(b.objectCount-3)+'개':''):'')+(b.by?.length?' · '+b.by.map(x=>(x.asset||x.object||x.effect)+(x.triangles?' 삼각형 '+x.triangles.toLocaleString('ko'):'')+(x.count>1?' ×'+x.count:'')).join(', '):'')),...r.worstFrames.map(w=>'- '+w.seconds+'초 '+w.ms+'ms: '+w.cause.name+(w.cause.ms?' +'+w.cause.ms+'ms':'')+(w.cause.nodes?' · '+w.cause.nodes[0].title:''))];

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const args=process.argv.slice(2),json=args.includes('--json'),value=name=>{const i=args.indexOf(name);return i<0?undefined:args[i+1];};console.log=(print=>(...v)=>json?console.error(...v):print(...v))(console.log);
  try{if(!args[0]||args[0].startsWith('--'))throw Error('node tools/performance-test.mjs <project.hbproject> [--scene 경로] [--fps 60] [--quality '+qualityLevels.join('|')+'] [--seconds 10] [--json]');
    const result=await performanceTest({file:path.resolve(args[0])},{...(value('--scene')?{scene:value('--scene')}:{}),...(value('--fps')?{targetFps:Number(value('--fps'))}:{}),...(value('--quality')?{quality:value('--quality')}:{}),...(value('--seconds')?{seconds:Number(value('--seconds'))}:{})});
    if(json)process.stdout.write(JSON.stringify(result,null,2)+'\n');else{for(const row of performanceTable(result))console.log((row.ok===false?'초과 ':row.ok?'통과 ':'     ')+row.name+'\t'+row.value+(row.budget?' / '+row.budget:''));for(const line of performanceText(result))console.log(line);}
    process.exitCode=result.ok?0:1;
  }catch(error){console.error(error.message);process.exitCode=2;}
}
