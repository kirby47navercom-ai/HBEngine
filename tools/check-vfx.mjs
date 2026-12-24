// Visual effects: the graph as text and as nodes, headless playing through runProject, and the real Direct3D 12 simulation
// in the hidden player - particle positions and counts read back, pictures checked by pixel, no debug-layer error.
import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import {createCanvas} from '@napi-rs/canvas';
import {normalizeEffect,compileEffect,particleSeed,hashText} from '../prototype/vfx-graph.js';
import {effectTemplates} from '../prototype/vfx-templates.js';
import {describeEffect,editVfxGraph,vfxGraphInputs,vfxGraphModel} from '../prototype/vfx-editing.js';
import {windAt,windSources} from '../prototype/wind.js';import {connect,makeNode} from '../prototype/blueprint-model.js';
import {createProject} from './project-manifest.mjs';import {runProject} from './run-project.mjs';import {encodePng} from './png-encode.mjs';import {playEffects} from './vfx-native.mjs';
import {retainTestEvidence} from './test-artifacts.mjs';
const root=path.resolve(import.meta.dirname,'..'),started=performance.now(),proof={};await fs.mkdir(path.join(root,'native/build'),{recursive:true});
const work=await fs.mkdtemp(path.join(root,'native/build/vfx-check-'));process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
const near=(a,b,tolerance,what)=>assert(Math.abs(a-b)<=tolerance,`${what}: ${a}, expected ${b}`);
try{
  // The text form: templates are sound, survive being described, and mistakes are named by position.
  for(const [name,t] of Object.entries(effectTemplates)){const {data,errors}=normalizeEffect(t.effect);assert.deepEqual(errors,[],name);const again=normalizeEffect(describeEffect(data));assert.deepEqual(again.errors,[],name);
    compileEffect(data).emitters.forEach((e,i)=>assert.equal(compileEffect(again.data).emitters[i].source,e.source,name));
    for(const e of data.emitters){const g=vfxGraphModel(data,e.id),nodes=new Map(g.nodes.map(n=>[n.id,n]));assert.equal(nodes.size,g.nodes.length);for(const w of g.edges)assert(nodes.get(w.from.node)?.outputs.some(p=>p.id===w.from.pin)&&nodes.get(w.to.node)?.inputs.some(p=>p.id===w.to.pin),name);for(const n of g.nodes)vfxGraphInputs(data,e.id,n.id);}}
  const wrong=normalizeEffect({emitters:[{name:'A',spawn:[{type:'rat'}],update:[{type:'gravity',scale:'x',size:1}],output:[{type:'sprite',blend:'add'}]}]}).errors;assert.deepEqual(wrong.map(e=>e.at),['emitters[0].spawn[0]','emitters[0].update[0].size','emitters[0].update[0].scale','emitters[0].output[0].blend']);
  // The node form: add, wire, type, reorder, delete.
  {let d=normalizeEffect(effectTemplates.fire.effect).data;const v=d.emitters[0].id,run=c=>d=editVfxGraph(structuredClone(d),v,c);run({action:'add',key:'update/gravity',x:5,y:6});const id=d.emitters[0].update.at(-1).id;run({action:'add',key:'node/multiply',x:1,y:1});const n=d.emitters[0].nodes.at(-1).id;
    run({action:'connect',from:{node:n,pin:'out'},to:{node:id,pin:'scale'}});assert.deepEqual(d.emitters[0].update.at(-1).scale,{node:n});run({action:'connect',from:{node:'stage:update',pin:'next'},to:{node:id,pin:'exec'}});assert.equal(d.emitters[0].update[0].id,id);run({action:'delete',id:n});run({action:'input',id,pin:'scale',value:'1 ~ 2'});assert.deepEqual(d.emitters[0].update[0].scale,{random:[1,2]});
    assert.throws(()=>run({action:'input',id,pin:'scale',value:'abc'}),/읽지 못했어요/);assert.throws(()=>run({action:'delete',id:'stage:update'}),/지울/);}
  proof.graph='8 templates, text and node form';

  // Headless game: component, nodes, readable state and the finished event.
  const {file,manifest}=await createProject('VfxCheck',work,'3d'),dir=path.dirname(file),write=async(name,data)=>{await fs.mkdir(path.dirname(path.join(dir,name)),{recursive:true});await fs.writeFile(path.join(dir,name),JSON.stringify(data));};
  await write('Assets/Burst.hbvfx.json',normalizeEffect({duration:.5,loop:false,parameters:[{name:'Count',value:20}],emitters:[{name:'E',spawn:[{type:'burst',count:{param:'Count'}}],initialize:[{type:'lifetime',lifetime:.5}],output:[{type:'sprite'}]}]}).data);
  {const bpFile=manifest.startupBlueprint,bp=JSON.parse(await fs.readFile(path.join(dir,bpFile),'utf8')),add=(key,inputs={})=>{const n=makeNode(key);n.inputValues={...n.inputValues,...inputs};bp.nodes.push(n);return n;},flow=(...list)=>{for(let i=1;i<list.length;i++){const r=connect(bp,{node:list[i-1].id,pin:'then'},{node:list[i].id,pin:'exec'});assert(r.ok,r.reason);}};
    flow(bp.nodes.find(n=>n.key==='beginPlay'),add('vfxSetNumber',{name:'Count',value:35}),add('vfxPlay'));flow(add('onVfxFinished'),add('print',{message:'EFFECT OVER'}));await write(bpFile,bp);
    const scenePath=path.join(dir,manifest.startupScene),scene=JSON.parse(await fs.readFile(scenePath,'utf8'));for(const o of scene.objects)delete o.blueprintAsset;scene.objects.push({id:'Fx',name:'Fx',kind:'empty',visible:true,position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],blueprintAsset:bpFile,components:[{id:'fx',name:'fx',type:'VisualEffect',properties:{effect:'Assets/Burst.hbvfx.json',playOnStart:false}}]},{id:'Breeze',name:'Breeze',kind:'empty',visible:true,position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],components:[{id:'w',name:'w',type:'Wind',properties:{strength:4}}]});await fs.writeFile(scenePath,JSON.stringify(scene));
    const states=[],lines=[],winds=[];await runProject(file,{frames:90,onLog:line=>lines.push(String(line?.text??line)),beforeFrame:async(f,vm)=>{states.push(structuredClone(vm.object('Fx')?.gameplayDebug?.vfx));if(f===5){const i=vm.visualEffects.rows()[0].instance,advance=i.advance.bind(i);i.advance=(d,m,w)=>{winds.push([w,windAt(windSources(vm.objects),[0,0,0],vm.core.time)]);return advance(d,m,w);};}}});
    assert.equal(Math.max(...states.map(s=>s?.alive||0)),35);assert.equal(states.at(-1).finished,true);assert.equal(states.at(-1).alive,0);assert(lines.some(l=>l.includes('EFFECT OVER')),lines.slice(-5).join('\n'));assert(winds.length>50&&Math.hypot(...winds[0][0])>.5);for(const [given,scene] of winds)assert.deepEqual(given,scene);proof.headless='35 alive, finished event';}

  // A flipbook sheet: column 0 is red over blue, column 1 green over yellow.
  {const c=createCanvas(64,32),g=c.getContext('2d');for(const [color,x,y] of [['#f00',0,0],['#00f',0,16],['#0f0',32,0],['#ff0',32,16]]){g.fillStyle=color;g.fillRect(x,y,32,16);}await fs.mkdir(path.join(work,'Assets'),{recursive:true});await fs.writeFile(path.join(work,'Assets/Sheet.png'),c.toBuffer('image/png'));}
  const still={type:'velocity',velocity:[0,0,0]},life=lifetime=>({type:'lifetime',lifetime}),pointShape=(offset=[0,0,0])=>({type:'shape',shape:'point',offset}),one={type:'burst',count:1},plain={floor:false,background:'#000000',sky:0,sun:0,post:false},steady=(name,rest)=>({name,seconds:.2,capture:[.2],...rest});
  const cloud={emitters:[{name:'Cloud',spawn:[{type:'rate',rate:900}],initialize:[life({random:[.4,1.3]}),{type:'shape',shape:'sphere',radius:1,offset:[0,2,0]},still,{type:'size',size:.05}],output:[{type:'sprite'}]}]};
  const bounce=(then,more=[])=>({duration:10,emitters:[{name:'Balls',spawn:[{type:'burst',count:300}],initialize:[life(4),{type:'shape',shape:'box',size:[1.6,.2,1.6],offset:[0,3,0]},still,{type:'size',size:.1}],update:[{type:'gravity'},{type:'collision',with:'scene',then,radius:0,bounce:.5},{type:'collision',with:'plane',then,radius:0,bounce:.5}],output:[{type:'sprite'}]},...more]});
  const quad=(output,extra={})=>({duration:10,emitters:[{name:'Q',spawn:[one],initialize:[life(5),pointShape([0,1,0]),still,{type:'size',size:2},{type:'rotation',angle:0},...extra.initialize||[]],update:extra.update||[],output:[output]}]});
  const cases=[
    ...[1,1,2].map((seed,i)=>({name:'cloud'+i,seed,effect:cloud,seconds:1.5,capture:[1.5],read:true,...plain})),
    {name:'fall',effect:{emitters:[{name:'P',spawn:[{type:'burst',count:64}],initialize:[life(3),pointShape([0,5,0]),{type:'velocity',velocity:{random:[[-1,2,-1],[1,4,1]]}},{type:'size',size:.1}],update:[{type:'gravity'}],output:[{type:'sprite'}]}]},seconds:.5,capture:[1/60,.5],read:true,...plain},
    {name:'blow',effect:{emitters:[{name:'P',spawn:[{type:'burst',count:16}],initialize:[life(3),pointShape([0,2,0]),still],update:[{type:'wind',amount:2}],output:[{type:'sprite'}]}]},seconds:.5,capture:[.5],read:true,wind:[3,0,1],...plain},
    {name:'bounce',effect:bounce('bounce'),seconds:3,capture:[3],read:true,boxes:[[[0,.5,0],[1,1,1]]]},
    {name:'rain',effect:bounce('kill',[{name:'Hits',spawn:[{type:'event',from:'Balls',on:'collision',count:2}],initialize:[life(9),still],output:[{type:'sprite'}]},{name:'Deaths',spawn:[{type:'event',from:'Balls',on:'death',count:1}],initialize:[life(9),still],output:[{type:'sprite'}]}]),seconds:2,capture:[2],read:true,boxes:[[[0,.5,0],[1,1,1]]]},
    {name:'finish',effect:{duration:.5,loop:false,emitters:[{name:'E',spawn:[{type:'rate',rate:60}],initialize:[life(.5)],output:[{type:'sprite'}]}]},seconds:1.5,capture:[.4,1.5],...plain},
    {name:'tint',effect:{parameters:[{name:'Tint',type:'color',value:[1,0,0,1]}],...quad({type:'sprite',shape:'square',blend:'premultiplied'},{initialize:[{type:'color',color:[1,1,1,1]}],update:[{type:'colorOverLife',color:{param:'Tint'}}]})},seconds:.4,capture:[.2,.4],changes:[{frame:13,parameter:'Tint',value:[0,1,0,1]}],camera:{position:[0,1,5],target:[0,1,0]},...plain},
    steady('sheet',{effect:quad({type:'sprite',texture:'Assets/Sheet.png',columns:2,rows:1,cycles:0}),camera:{position:[0,1,5],target:[0,1,0]},...plain}),
    ...[0,1].map(softness=>steady('soft'+softness,{effect:quad({type:'sprite',shape:'square',softness}),sun:0,sky:0,background:'#000000',floorColor:'#000000',post:false,camera:{position:[0,1.2,5],target:[0,.5,0]}})),
    steady('ribbon',{effect:{emitters:[{name:'R',spawn:[{type:'rate',rate:60}],initialize:[life(2),pointShape(),still,{type:'size',size:.3},{type:'color',color:[0,1,0,1]}],output:[{type:'ribbon',blend:'alpha'}]}]},seconds:1,capture:[1],path:'line',camera:{position:[1.5,1,6],target:[1.5,1,0]},...plain}),
    steady('mesh',{effect:quad({type:'mesh',primitive:'cube',orient:'spin'}),...plain,sun:3,sky:.2,camera:{position:[0,3,4],target:[0,1,0]}}),
    ...[0,8].map(intensity=>steady('light'+intensity,{effect:quad({type:'light',intensity,range:6}),seconds:.5,capture:[.5],sun:0,sky:.02,background:'#000000',post:false})),
    {name:'skin',effect:{emitters:[{name:'S',spawn:[{type:'rate',rate:600}],initialize:[life(.1),{type:'meshSurface'},still,{type:'size',size:.05}],output:[{type:'sprite'}]}]},owner:'skinned',seconds:.8,capture:[.8],read:true,...plain},
    {name:'template',effect:effectTemplates.explosion.effect,seconds:.3,capture:[.3]},
  ];
  const {cases:done,validation,device}=await playEffects(work,{width:320,height:200,validation:1,cases}),get=name=>done.find(c=>c.name===name),at=(f,x,y)=>{const i=(Math.floor(y*f.height)*f.width+Math.floor(x*f.width))*4;return [...f.rgba.subarray(i,i+3)];},parts=(name,emitter,k=0)=>get(name).frames[k].emitters[emitter],sum=f=>f.rgba.reduce((n,v,i)=>i%4<3?n+v:n,0);
  for(const c of done)for(const f of c.frames)await fs.writeFile(path.join(work,c.name+'-'+f.frame+'.png'),encodePng(f.width,f.height,f.rgba));
  assert.deepEqual(validation,[]);
  // Counts, seeds, lifetimes and shape: the GPU agrees with the engine's own arithmetic, one by one.
  {const f=get('cloud0').frames[0],a=parts('cloud0','Cloud'),b=parts('cloud1','Cloud'),c=parts('cloud2','Cloud'),compiled=compileEffect(normalizeEffect(cloud).data).emitters[0],seed=hashText('1/'+compiled.id+'/'+compiled.seed);
    assert(a.length>600);assert.equal(a.length,f.expected[0]);assert.equal(f.state.alive,a.length);assert.equal(f.state.source,'gpu');assert.deepEqual(a,b);assert.notDeepEqual(a.map(p=>p.position),c.map(p=>p.position));
    for(const p of a){assert.equal(p.seed,particleSeed(seed,p.id));near(p.lifetime,compiled.lifeOf(p.seed,{}),1e-4,'lifetime');assert(Math.hypot(p.position[0],p.position[1]-2,p.position[2])<=1.0001);}assert(a.some(p=>Math.hypot(p.position[0],p.position[1]-2,p.position[2])>.8));
    for(let k=0;k<3;k++){near(f.state.bounds.min[k],Math.min(...a.map(p=>p.position[k])),1e-4,'bounds');near(f.state.bounds.max[k],Math.max(...a.map(p=>p.position[k])),1e-4,'bounds');}proof.count=a.length;}
  {const [a,b]=[parts('fall','P',0),parts('fall','P',1)],t=29/60;assert.equal(b.length,64);b.forEach((p,i)=>{for(let k=0;k<3;k++)near(p.position[k],a[i].position[k]+a[i].velocity[k]*t+(k===1?-.5*9.81*t*t:0),.004,'fall '+'xyz'[k]);});proof.fall='64 within 4 mm of v t + g t^2/2';}
  for(const p of parts('blow','P'))for(const k of [0,1,2])near(p.velocity[k],[3,0,1][k]*(1-(1-2/60)**29),.002,'wind');
  {const b=parts('bounce','Balls');assert.equal(b.length,300);const onBox=b.filter(p=>p.position[1]>.9),floor=b.filter(p=>p.position[1]<.9);assert(onBox.length>40&&floor.length>40,onBox.length+' / '+floor.length);for(const p of b){assert(p.position[1]>=-.002,'through the floor '+p.position);assert(!(Math.abs(p.position[0])<.495&&Math.abs(p.position[2])<.495&&p.position[1]<.99),'inside the box '+p.position);}proof.bounce={onBox:onBox.length,floor:floor.length};}
  {const hits=parts('rain','Hits'),deaths=parts('rain','Deaths');assert.equal(parts('rain','Balls').length,0);assert.equal(hits.length,600);assert.equal(deaths.length,300);const top=deaths.filter(p=>Math.abs(p.position[1]-1)<.02).length,ground=deaths.filter(p=>Math.abs(p.position[1])<.02).length;assert.equal(top+ground,300);assert(top>40&&ground>40);proof.events={onBox:top,onFloor:ground};}
  {const c=get('finish');near(c.finished,1,.05,'finished at');assert.equal(c.frames[0].state.playing,true);assert.deepEqual([c.frames[1].state.finished,c.frames[1].state.alive],[true,0]);}
  {const [a,b]=get('tint').frames.map(f=>at(f,.5,.5));assert(a[0]>200&&a[1]<30,a);assert(b[1]>200&&b[0]<30,b);}
  {const f=get('sheet').frames[0],[up,down]=[at(f,.5,.35),at(f,.5,.65)];assert(up[0]>200&&up[2]<40,'sheet top '+up);assert(down[2]>200&&down[0]<40,'sheet bottom '+down);}
  {const [hard,soft]=['soft0','soft1'].map(n=>get(n).frames[0]),row=f=>{for(let y=199;y>0;y--)if(at(f,.5,y/200)[0]>6)return at(f,.5,(y-3)/200)[0];return 0;};assert(row(hard)>200,'hard edge '+row(hard));assert(row(soft)<row(hard)/2,'soft edge '+row(soft));assert(at(soft,.5,.2)[0]>150,'soft top '+at(soft,.5,.2));}
  {const f=get('ribbon').frames[0];let lit=0;for(let x=.36;x<.64;x+=.02)if(at(f,x,.5)[1]>80)lit++;assert(lit>=13,'ribbon '+lit);assert(at(f,.5,.2)[1]<10);}
  {const f=get('mesh').frames[0],colors=new Set();for(let y=0;y<200;y+=4)for(let x=0;x<320;x+=4){const c=at(f,x/320,y/200);if(c[0]>20)colors.add(c[0]>>4);}assert(colors.size>=2,'mesh faces '+[...colors]);}
  assert(sum(get('light8').frames[0])>sum(get('light0').frames[0])*1.5,'particle light');
  {const s=parts('skin','S'),bend=Math.sin(.8*2);assert(s.length>30);for(const p of s){const weight=Math.min(1,Math.max(0,p.position[1]/2)),r=Math.hypot(p.position[0]-bend*weight,p.position[2]);assert(r<=.31,'off the skinned surface '+r+' '+p.position);}assert(s.some(p=>p.position[0]>.8));proof.skin=s.length;}
  proof.device=device;proof.templateAlive=get('template').frames[0].state.alive;
  console.log(JSON.stringify({passed:true,seconds:Math.round((performance.now()-started)/100)/10,validationErrors:validation.length,...proof}));
  await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}catch(error){retainTestEvidence(work);console.error('evidence: '+work);throw error;}
