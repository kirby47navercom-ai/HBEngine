import {objectsWhere} from '../object-revision.js';
import {componentDefaults} from '../scene-components.js';
import {controlRigError} from '../control-rig-assets.js';
import {RigInstance,controlSpaces,setRigChannel,followRigObject,weighRigControl,clearRigControls,switchOf,rigStateOf,peekRigState} from '../control-rig-state.js';
const componentOf=o=>o.components?.find(c=>c.type==='ControlRig');
export const runtime={id:'control-rig',create({hooks,target}){
  const live=new Map(),files=new Map(),failed=new WeakMap();
  const load=path=>{let entry=files.get(path);if(!entry)files.set(path,entry=(async()=>{const file=await hooks.asset(path,'controlrig');if(!file)throw Error('컨트롤 릭 에셋을 찾지 못했어요: '+path);const data=await hooks.readAsset(file),error=controlRigError(data);if(error)throw Error('컨트롤 릭을 고쳐 주세요 ('+file+'): '+error);return data;})());return entry;};
  const instanceOf=o=>{const instance=peekRigState(o)?.instance;if(!instance)throw Error('컨트롤 릭이 실행 중이 아니에요. Control Rig 컴포넌트나 애니메이션 그래프의 컨트롤 릭 노드를 넣어 주세요: '+(o.name||o.id));return instance;};
  // The first frame of a game may ask before the rig has loaded.
  const ready=async(a,{binding,vm})=>{const o=target(a,binding,vm),c=componentOf(o);if(!peekRigState(o)?.instance&&c&&c.properties?.enabled!==false)await start(o,c,vm);return {o,instance:instanceOf(o)};};
  const named=async(a,context)=>{const r=await ready(a,context);r.instance.rig.control(a.control);if(a.space!==undefined&&!controlSpaces.includes(a.space))throw Error('공간은 '+controlSpaces.join(', ')+' 중에서 고르세요.');return r;};
  const attached=(instance,group)=>{let k=instance.rig.bones[0].object;while(k&&k!==group)k=k.parent;return k===group;};
  async function start(o,c,vm){const p={...componentDefaults('ControlRig'),...c.properties};if(!p.rig)return null;const data=await load(p.rig),group=hooks.mesh(o.id);let hasBones=false;group?.traverse(k=>{hasBones||=k.isBone===true;});if(!hasBones)return null;const instance=new RigInstance(data,group,o,()=>vm.objects);instance.debug.rig=p.rig;live.get(o)?.instance.dispose();rigStateOf(o).instance=instance;live.set(o,{instance,path:p.rig,group});return instance;}
  const stop=o=>{live.get(o)?.instance.dispose();live.delete(o);if(o.gameplayDebug?.controlRig)delete o.gameplayDebug.controlRig;};
  const services={
    async rigSetPosition(a,x){const {o}=await named(a,x);setRigChannel(o,a.control,'position',[...a.position],a.space);},
    async rigSetRotation(a,x){const {o}=await named(a,x);setRigChannel(o,a.control,'rotation',[...a.rotation],a.space);},
    async rigSetNumber(a,x){const {o}=await named(a,x);setRigChannel(o,a.control,'value',a.value);},
    async rigReach(a,x){const {o,instance}=await named(a,x);if(!a.object||!x.vm.object(a.object))throw Error('뻗을 오브젝트를 골라 주세요.');const fresh=!rigStateOf(o).rows.has(a.control),name=switchOf(instance.data,a.control);followRigObject(o,a.control,a.object,{position:[...a.offset],rotate:a.rotate===true});weighRigControl(o,a.control,1,a.seconds,fresh?0:undefined);if(name){setRigChannel(o,name,'value',1);weighRigControl(o,name,1,a.seconds,fresh?0:undefined);}},
    async rigLookAt(a,x){const {o}=await named({...a,control:'look'},x),fresh=!rigStateOf(o).rows.has('look_weight');setRigChannel(o,'look','position',[...a.position],'world');setRigChannel(o,'look_weight','value',a.weight);if(fresh)weighRigControl(o,'look_weight',1,a.seconds,0);},
    async rigClear(a,x){const {o,instance}=await ready(a,x);if(!a.control){clearRigControls(o,'',a.seconds);return;}instance.rig.control(a.control);clearRigControls(o,a.control,a.seconds);const other=a.control==='look'?'look_weight':switchOf(instance.data,a.control);if(other&&rigStateOf(o).rows.has(other))clearRigControls(o,other,a.seconds);},
    async rigGetControl(a,x){const {instance}=await named(a,x);return instance.read(a.control,a.space);},
    async rigState(a,{binding,vm}){const instance=peekRigState(target(a,binding,vm))?.instance;return {running:!!instance,error:instance?.debug.error||0,ms:instance?.debug.ms||0};},
  };
  return {services,
    // After animation, montages and sequences have posed the bones.
    async late(vm,delta){
      const objects=objectsWhere(vm.objects,'controlRigs',o=>!!componentOf(o));if(!objects.length&&!live.size)return;const seen=new Set();
      for(const o of objects){const c=componentOf(o),p={...componentDefaults('ControlRig'),...c.properties};if(p.enabled===false||o.poolActive===false||!p.rig)continue;const row=live.get(o),group=hooks.mesh(o.id);if(!group)continue;seen.add(o);
        let instance=row?.instance;if(!row||row.path!==p.rig||row.group!==group||!attached(instance,group)){if(failed.get(o)===p.rig)continue;try{instance=await start(o,c,vm);}catch(error){failed.set(o,p.rig);console.error(error.message);o.gameplayDebug={...o.gameplayDebug,controlRig:{rig:p.rig,error:error.message}};}}if(!instance)continue;
        instance.post(delta,{weight:p.weight,follow:p.follow!==false,controls:p.controls});o.gameplayDebug={...o.gameplayDebug,controlRig:instance.debug};}
      for(const o of [...live.keys()])if(!seen.has(o)||vm.object(o.id)!==o){const {instance}=live.get(o);if(instance.held){for(let k=0;k<instance.rig.pose.length;k++)instance.rig.pose[k].set(instance.input[k]);instance.rig.writeBones();}stop(o);}
    },
    dispose(){for(const o of [...live.keys()])stop(o);files.clear();}};
}};
