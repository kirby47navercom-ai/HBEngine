import {enabledComponent,objectComponents} from '../scene-components.js';
import {objectsWhere} from '../object-revision.js';
import {healthOf} from '../health-component.js';
import {sceneWorldPosition,setSceneWorldPosition} from '../scene-runtime.js';
import {generateRagdoll} from '../ragdoll-asset.js';
import {Ragdoll} from '../ragdoll.js';
import {withModelGeometry} from '../source-mesh.js';
const vector=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
export const runtime={id:'ragdoll',create(host){
  const {hooks}=host,rows=new Map(),assets=new Map();let budget=24,physics=null,vmNow=null;
  const owners=vm=>objectsWhere(vm.objects,'ragdoll',o=>!!o.components?.some(c=>c.type==='Ragdoll')),name=o=>o.name||o.id;
  const drive=dt=>{for(const row of rows.values())row.ragdoll?.drive(dt);};
  function moved(o,position,yaw=0){setSceneWorldPosition(o,position,vmNow.objects);if(yaw)o.rotation=[o.rotation[0],o.rotation[1]+yaw*180/Math.PI,o.rotation[2]];(hooks.moved||hooks.update)(o);}
  async function space(vm){const system=host.physics(vm);if(!system.space)throw Error('래그돌에는 Rapier 물리가 필요해요.');await system.ready(3);if(physics!==system){physics?.stepForces.delete(drive);physics=system;system.stepForces.add(drive);}return system.space(3);}
  async function assetOf(o,p,group){
    if(p.asset){const file=await hooks.asset(p.asset,'physicsasset');if(!file)throw Error(name(o)+': 물리 에셋을 찾지 못했어요: '+p.asset);const data=await hooks.readAsset(file);if(data.bodies?.length)return data;}
    const model=enabledComponent(o,'MeshRenderer')?.mesh||o.asset||'';let made=assets.get(model);if(!model||!made){made=await withModelGeometry(group,model,hooks,root=>generateRagdoll(root,{name:'Ragdoll',model}));if(model)assets.set(model,made);}return made;}
  async function prepare(vm,o){
    let row=rows.get(o.id);if(row?.object!==o){row?.ragdoll?.dispose();rows.set(o.id,row={object:o,ragdoll:null});}const component=objectComponents(o).find(c=>c.type==='Ragdoll');if(!component||component.properties?.enabled===false)throw Error(name(o)+': Ragdoll 컴포넌트를 추가하세요.');
    const group=hooks.mesh(o.id);if(row.ragdoll&&row.group===group&&row.ragdoll.active)return row.ragdoll;await group?.userData.ready;if(!group)throw Error(name(o)+': 모델이 아직 준비되지 않았어요.');
    const p=enabledComponent(o,'Ragdoll'),key=JSON.stringify([p.asset,enabledComponent(o,'MeshRenderer')?.mesh]);if(row.ragdoll&&row.key===key&&row.group===group){row.ragdoll.settings=p;row.ragdoll.component=component;return row.ragdoll;}
    vmNow=vm;row.ragdoll?.dispose();row.ragdoll=new Ragdoll({object:o,group,asset:await assetOf(o,p,group),space:await space(vm),physics:host.physics(vm),component,settings:p,moved});row.key=key;row.group=group;return row.ragdoll;}
  // Starts a ragdoll from the pose the bones have now, for other systems too (crowds: put the crowd pose on the bones of an
  // object with a Ragdoll component, then call this with now:true and the crowd member's velocity in m/s).
  async function start(vm,o,options={}){const ragdoll=await prepare(vm,o),row=rows.get(o.id);ragdoll.start({strength:enabledComponent(o,'Ragdoll').strength,...options});row.dead=!!healthOf(o)&&!!o.healthState?.dead;row.order=++serial;row.idle=0;if(options.impulse)ragdoll.impulse({bone:options.impulseBone||'',value:options.impulse,position:options.position});return ragdoll;}
  let serial=0;
  const running=(o,hint)=>{const r=rows.get(o.id);if(r?.object!==o||!r.ragdoll?.active)throw Error(name(o)+': 래그돌이 실행 중이 아니에요. '+hint);return r.ragdoll;};
  const share=(v,label)=>{v??=0;if(!Number.isFinite(v)||v<0||v>1)throw Error(label+'은 0–1로 적어 주세요: '+v);return v;};
  const newtons=v=>{if(!vector(v)||v.some(x=>Math.abs(x)>1e6))throw Error('충격(N·s)을 확인하세요.');return v;};
  const publish=(o,value)=>{o.gameplayDebug={...o.gameplayDebug,ragdoll:value};};
  function enforce(){const live=[...rows.values()].filter(r=>r.ragdoll?.full&&!r.ragdoll.frozen&&!r.ragdoll.pending&&!r.ragdoll.balance);if(live.length<=budget)return;
    // A body that just started falling is never stopped in mid-air: it gets two seconds first.
    const over=live.length-budget,ready=live.filter(r=>r.ragdoll.settled||r.ragdoll.age>2);ready.sort((a,b)=>(b.ragdoll.settled-a.ragdoll.settled)||a.order-b.order);for(const r of ready.slice(0,over))r.ragdoll.freeze();}
  // For the network: undefined without a ragdoll, null while standing, settings while it lies or falls.
  const fallen=o=>{const r=rows.get(o.id);return r?.object!==o||!r.ragdoll?null:r.ragdoll.full&&r.ragdoll.active?{strength:r.ragdoll.strength||0,balance:r.ragdoll.balance||0}:null;};
  return {start,fallen:o=>o.components?.some(c=>c.type==='Ragdoll')?fallen(o):undefined,services:{
    async ragdollStart(a,{binding,vm}){const o=host.target(a,binding,vm);await start(vm,o,{bone:a.bone||'',strength:share(a.strength,'힘')||enabledComponent(o,'Ragdoll')?.strength||0,balance:share(a.balance,'균형')});},
    ragdollStop(a,{binding,vm}){const o=host.target(a,binding,vm);if(!Number.isFinite(a.blendTime)||a.blendTime<0||a.blendTime>10)throw Error('전환 시간은 0–10초로 적어 주세요.');rows.get(o.id)?.ragdoll?.stop({getUp:a.getUp!==false,blend:a.blendTime});},
    async ragdollHit(a,{binding,vm}){const o=host.target(a,binding,vm);if(!Number.isFinite(a.duration)||a.duration<=0||a.duration>60)throw Error('피격 반응 시간은 0초보다 길고 60초 이하로 적어 주세요.');const value=newtons(a.impulse),current=rows.get(o.id)?.ragdoll;if(current?.full&&!current.balance){current.impulse({bone:a.bone,value});return;}
      await start(vm,o,{bone:a.bone||'upperBody',strength:share(a.strength,'힘'),duration:a.duration,impulse:value,impulseBone:a.bone||'upperBody'});},
    ragdollImpulse(a,{binding,vm}){const o=host.target(a,binding,vm);running(o,'먼저 Start Ragdoll로 시작하세요.').impulse({bone:a.bone||'',value:newtons(a.impulse),position:a.bone?undefined:a.position});},
    ragdollStrength(a,{binding,vm}){const r=running(host.target(a,binding,vm),'먼저 Start Ragdoll로 시작하세요.');r.strength=share(a.strength,'힘');r.balance=share(a.balance,'균형');if(!r.pending)r.mode();},
    ragdollState(a,{binding,vm}){const o=host.target(a,binding,vm),r=rows.get(o.id)?.ragdoll,s=r?.active?r.snapshot():null;return {active:!!s,state:s?.state||'off',settled:!!s?.settled,faceUp:s?.faceUp??true,position:s?.position||sceneWorldPosition(o,vm.objects),speed:s?.speed||0};},
    async ragdollBoneAt(a,{binding,vm}){if(!vector(a.position))throw Error('위치를 확인하세요.');const r=await prepare(vm,host.target(a,binding,vm)),row=r.nearest(a.position);return {return:row?.data.bone||'',kind:row?.kind||''};},
    ragdollBudget(a){if(!Number.isInteger(a.count)||a.count<0||a.count>1000)throw Error('래그돌 수는 0–1000으로 적어 주세요.');budget=a.count;enforce();},
  },
  async step(vm){
    vmNow=vm;vm.ragdolls=this;
    for(const [id,row] of rows)if(vm.object(id)!==row.object||row.object.poolActive===false||hooks.mesh(id)!==row.group&&row.group){row.ragdoll?.dispose();rows.delete(id);}
    for(const o of owners(vm)){if(o.poolActive===false)continue;let row=rows.get(o.id);
      if(row?.object!==o){rows.set(o.id,row={object:o,ragdoll:null});const p=enabledComponent(o,'Ragdoll');if(!p)continue;
        // Bodies are made ready at the start, so a broken asset or a model without bones is known before the first fall.
        try{const ragdoll=await prepare(vm,o);publish(o,ragdoll.snapshot());if(p.startOnPlay)await start(vm,o,{strength:p.strength});}catch(error){publish(o,{state:'off',error:error.message});console.error('래그돌: '+error.message);}}
      const dead=!!healthOf(o)&&!!o.healthState?.dead;if(dead&&!row.dead&&row.ragdoll&&!row.ragdoll.active&&enabledComponent(o,'Ragdoll')?.startOnDeath)await start(vm,o,{strength:0});if(!dead&&row.dead&&row.ragdoll?.full)row.ragdoll.stop({getUp:true});row.dead=dead;
      row.ragdoll?.restore();}
  },
  async pose(vm,delta){for(const row of rows.values())if(row.ragdoll?.active)row.ragdoll.prepare(delta);enforce();},
  async late(vm,delta){
    for(const row of rows.values()){const r=row.ragdoll;if(!r?.active)continue;const o=row.object;let result;
      try{result=r.write(delta);}catch(error){r.dispose();publish(o,{state:'off',error:error.message});throw error;}publish(o,r.snapshot());
      const tell=(key,args)=>Promise.all(vm.bindings.filter(b=>b.self===o.id).map(b=>vm.emit(b,key,args)));
      if(result==='settled')await tell('onRagdollSettled',{faceUp:r.faceUp()});if(result==='up'||result==='stopped')await tell('onRagdollGotUp',{});
      if(r.settled&&r.active){const wait=r.settings.autoGetUp;row.idle=(row.idle||0)+delta;if(wait>0&&row.idle>=wait&&!row.dead){row.idle=0;r.stop({getUp:true});}}else row.idle=0;}
  },
  dispose(){physics?.stepForces.delete(drive);for(const row of rows.values())row.ragdoll?.dispose();rows.clear();}
  };
}};
