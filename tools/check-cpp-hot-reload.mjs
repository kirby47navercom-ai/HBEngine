// C++ hot reload in the real headless game: fields added, removed, reordered and retyped while it runs.
import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';
import {createProject} from './project-manifest.mjs';import {createAsset} from '../prototype/asset-documents.js';import {makeNode,connect,validBlueprint} from '../prototype/blueprint-model.js';import {parseNativeHeader} from '../prototype/native-model.js';import {retainTestEvidence,pruneTestArtifacts} from './test-artifacts.mjs';
await fs.mkdir('native/build',{recursive:true});const work=await fs.mkdtemp(path.resolve('native/build/cpp-hot-reload-'));process.env.HB_USER_DATA_DIR=path.join(work,'user');retainTestEvidence(work);
const {runProject}=await import('./run-project.mjs');
const v1=`#pragma once
#include <HBEngine/Game.hpp>
HB_ENUM(BlueprintType)
enum class DoorKind:int{Wood=0,Iron=1};
HB_STRUCT(BlueprintType)
struct DoorStats {HB_PROPERTY() int Opened=0;HB_PROPERTY() std::string Name="none";};
HB_CLASS(Blueprintable)
class Door : public hb::Actor {public:
  HB_PROPERTY(EditAnywhere) float Health=10;
  HB_PROPERTY(EditAnywhere) int Speed=3;
  HB_PROPERTY() std::string Label="old";
  HB_PROPERTY() DoorKind Kind=DoorKind::Wood;
  HB_PROPERTY() DoorStats Stats;
  HB_PROPERTY() int Ticks=0;
  HB_PROPERTY() int Beats=0;
  HB_PROPERTY() std::string Clock="";
  HB_PROPERTY() hb::Actor* Friend=nullptr;
  HB_FUNCTION(BlueprintCallable, Lifecycle="beginPlay") void Begin();
  HB_FUNCTION(BlueprintCallable, Lifecycle="tick") void Update(float delta);
  HB_FUNCTION(BlueprintCallable) void Beat();
};
`,s1=`#include "Door.h"
void Door::Begin(){Health=42;Kind=DoorKind::Iron;Stats.Opened=7;Stats.Name="hall";Friend=this;hb::Timers::SetTimer(0.25f,true,"Beat");Clock=hb::Timers::StartStopwatch("run");}
void Door::Update(float){Ticks+=1;}
void Door::Beat(){Beats+=1;}
`;
const v2=`#pragma once
#include <HBEngine/Game.hpp>
namespace Game {
HB_ENUM(BlueprintType)
enum class DoorKind:int{Paper=0,Wood=1,Iron=2};
HB_STRUCT(BlueprintType)
struct DoorStats {HB_PROPERTY() std::string Name="none";HB_PROPERTY() float Weight=2.5f;HB_PROPERTY() float Opened=0;};
HB_CLASS(Blueprintable)
class Door : public hb::Actor {public:
  HB_PROPERTY() hb::Actor* Friend=nullptr;
  HB_PROPERTY() std::string Clock="";
  HB_PROPERTY() int Beats=0;
  HB_PROPERTY() int Ticks=0;
  HB_PROPERTY() DoorStats Stats;
  HB_PROPERTY() DoorKind Kind=DoorKind::Wood;
  HB_PROPERTY(EditAnywhere) int Armor=5;
  HB_PROPERTY(EditAnywhere) float Speed=8;
  HB_PROPERTY(EditAnywhere) float Health=10;
  HB_PROPERTY() float Ran=0;
  HB_FUNCTION(BlueprintCallable) void Beat();
  HB_FUNCTION(BlueprintCallable, Lifecycle="tick") void Update(float delta);
};
}
`,s2=`#include "Door.h"
namespace Game {
void Door::Update(float){Ticks+=1000;Ran=hb::Timers::GetStopwatchElapsed(Clock);}
void Door::Beat(){Beats+=100;}
}
`;
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
try{
  const record=await createProject('Reload',path.join(work,'game'),'3d'),file='Assets/BP_Door.hbblueprint.json',root=createAsset('blueprint','BP_Door');
  await record.project.write('Source/Door.h',v1);await record.project.write('Source/Door.cpp',s1);
  root.native={...parseNativeHeader(v1),header:v1,source:s1,headerPath:'Source/Door.h',sourcePath:'Source/Door.cpp'};root.settings.parentClass='Door';
  const beat=makeNode('customEvent'),call=makeNode('nativeCall'),delay=makeNode('delay'),late=makeNode('print'),begin=root.nodes.find(n=>n.key==='beginPlay');beat.options={eventName:'Beat'};call.nativeId='Door.Beat';delay.inputValues={duration:1};late.inputValues={message:'DELAY_DONE'};root.nodes.push(beat,call,delay,late);root.edges=[];
  for(const [a,ap,b,bp] of [[beat,'then',call,'exec'],[begin,'then',delay,'exec'],[delay,'then',late,'exec']]){const r=connect(root,{node:a.id,pin:ap},{node:b.id,pin:bp});assert(r.ok,ap+': '+r.reason);}
  root.variables.push({id:'count',name:'Count',type:'int',container:'single',value:4});assert(validBlueprint(root));
  await record.project.write(file,JSON.stringify(root));const scene=JSON.parse(await fs.readFile(path.join(record.root,record.manifest.startupScene),'utf8'));
  for(const id of ['doorA','doorB'])scene.objects.push({id,name:id,kind:'empty',position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],visible:true,blueprintAsset:file,components:[]});await record.project.write(record.manifest.startupScene,JSON.stringify(scene));
  // Each step runs one reload while frames keep advancing, then hands its outcome to the assertions.
  const seen={};let step=0,job=null,startFrame=0,identity;
  const write=async(h,s)=>{await record.project.write('Source/Door.h',h);await record.project.write('Source/Door.cpp',s);};
  const steps=[
    {name:'broken',prepare:()=>write(v2,s2.replace('Beats+=100','Beats+=oops'))},
    {name:'good',prepare:()=>write(v2,s2)},
    {name:'same',prepare:()=>{}},
    {name:'missingFunction',prepare:()=>write(v2.replace(/^.*void Beat\(\);$/m,''),s2.replace(/^void Door::Beat.*$/m,''))},
    {name:'renamed',prepare:()=>write(v2.replaceAll('class Door ','class Gate '),s2.replaceAll('Door::','Gate::'))}
  ];
  const result=await runProject(record.file,{interactive:true,delta:1/60,beforeFrame:async(frame,vm,services,{reloadNative})=>{
    const door=vm.object('doorA'),state=()=>structuredClone(door.nativeProperties);
    if(frame===20){vm.bindings.find(b=>b.self==='doorA').variables.set('count',9);identity=door;seen.start=state();}
    if(frame>=20&&!job&&step<steps.length){const row=steps[step];await row.prepare();startFrame=frame;seen[row.name]={before:state()};job=reloadNative();job.then(value=>({value}),error=>({error})).then(outcome=>{Object.assign(seen[row.name],outcome,{frames:frame=>frame-startFrame,done:true});});}
    if(job){await wait(15);const row=steps[step];if(seen[row.name].done){Object.assign(seen[row.name],{after:state(),frame,waited:frame-startFrame});job=null;step++;seen[row.name].settle=frame+30;}}
    if(step===steps.length&&!seen.last)seen.last=frame+90;
    if(seen.last&&frame>seen.last){seen.end=state();seen.count=vm.bindings.find(b=>b.self==='doorA').variables.get('count');seen.sameActor=vm.object('doorA')===identity;return {stop:true};}
    return {};
  }});
  console.log(JSON.stringify(Object.fromEntries(Object.entries(seen).map(([k,v])=>[k,v?.error?{error:v.error.message,waited:v.waited}:v?.value?{value:v.value,before:v.before,after:v.after,waited:v.waited}:v])),null,1).slice(0,5000));
  const {broken,good,same,missingFunction,renamed,end}=seen;
  // A failed compile leaves the old module running: its own tick keeps counting by one.
  assert(broken.error?.diagnostics?.some(row=>row.file==='Source/Door.cpp'&&row.line===4&&/oops/.test(row.message)),broken.error?.stack);assert(broken.waited>5,'frames kept running while compiling');assert(broken.after.Ticks>broken.before.Ticks&&broken.after.Ticks<1000);
  assert(good.value?.applied,good.error?.stack);assert.equal(good.value.actors,2);const a=good.after;
  assert.equal(a.Health,42);assert.equal(a.Armor,5);assert.equal(a.Speed,8,'an untouched value follows the new default');assert.equal(a.Kind,2,'enum follows its entry name');assert.deepEqual(a.Stats,{Name:'hall',Weight:2.5,Opened:7});assert.equal(a.Friend,'doorA');assert(!('Label' in a));assert(good.value.warnings.some(w=>/Label/.test(w)));
  assert(end.Ticks>=1000,'the new code runs');assert(end.Beats>=100,'the C++ timer started in the old module calls the new one');assert(end.Beats%100>=1,'and its earlier count stayed');assert(end.Ran>0.5,'the stopwatch kept its start');
  assert.equal(seen.count,9);assert(seen.sameActor,'the actor is the same object');assert(result.logs.filter(l=>l.message==='DELAY_DONE'||l.message.endsWith('DELAY_DONE')).length>=2,'a waiting blueprint delay finished');
  assert(same.value&&same.value.applied===false);
  assert.match(missingFunction.error?.message||'',/BP_Door.*Door\.Beat.*C\+\+에 되돌리거나/);assert.match(renamed.error?.message||'',/doorA.*Door.*부모 클래스를 새 이름/);assert(end.Ticks>renamed.after.Ticks,'the game goes on after a refused reload');
  console.log(JSON.stringify({passed:true,framesWhileCompiling:good.waited,seconds:good.value.seconds,warnings:good.value.warnings,refused:[missingFunction.error.message,renamed.error.message]}));
}finally{await pruneTestArtifacts(work).catch(()=>{});}
process.exit(0);
