// Local split screen. vm.localPlayers exists only while there are 2-4 players, so one-player games keep the plain input path.
import {RuntimeInput} from '../runtime-input.js';
import {cameraCandidates} from '../game-camera.js';
import {componentDefaults,enabledComponent} from '../scene-components.js';
import {touchComponents} from '../object-revision.js';

const devices=['keyboard','gamepad0','gamepad1','gamepad2','gamepad3'],layouts=['auto','columns','rows','grid'];
export function splitRegions(count,layout='auto'){
  if(count<2)return [[0,0,1,1]];if(layout==='auto'&&count===3)return [[0,0,1,.5],[0,.5,.5,.5],[.5,.5,.5,.5]];
  const columns=layout==='rows'?1:layout==='columns'?count:Math.ceil(Math.sqrt(count)),rows=Math.ceil(count/columns);
  return Array.from({length:count},(_,i)=>[i%columns/columns,Math.floor(i/columns)/rows,1/columns,1/rows]);
}
const packetDevice=packet=>packet.device==='gamepad'||/gamepad/i.test(packet.key||'')?'gamepad'+(/gamepad:(\d)/.exec(packet.source||'')?.[1]||0):'keyboard';

export class LocalPlayers {
  constructor(vm){this.vm=vm;this.list=[];this.layout='auto';}
  get(index){return this.list.find(p=>p.index===index);}
  create(index,device){const player={index,device,pawn:'',controller:'',camera:'',region:null,spawned:[],input:new RuntimeInput()};this.list.push(player);this.list.sort((a,b)=>a.index-b.index);return player;}
  // Player of an object: marked itself, or under a marked parent or spawn root; null when nobody owns it.
  objectPlayer(id){let o=this.vm.object(id);for(let depth=0;o&&depth<32;depth++){if(o.localPlayer!==undefined)return o.localPlayer;o=this.vm.object(o.parent||o.parentId||(o.spawnRoot!==o.id?o.spawnRoot:''));}return null;}
  packetPlayer(packet){const widget=/^native-ui:(.+):[^:]+$/.exec(packet.source||'');if(widget)return this.get(this.objectPlayer(widget[1]))||this.list[0];const device=packetDevice(packet);return this.list.find(p=>p.device===device)||this.list[0];}
  inputFor(self){return this.get(self?this.objectPlayer(self):null)?.input||null;}
  // A captured mouse aims through the middle of its player's region.
  pointer(sample,packet){const player=this.packetPlayer(packet);if(sample.locked){const [x,y,w,h]=this.regions().get(player.index);sample={...sample,position:[(x+w/2)*sample.size[0],(y+h/2)*sample.size[1]]};}player.input.pointerSample(sample);}
  endFrame(){for(const p of this.list)p.input.endFrame();}
  clearInput(){for(const p of this.list)p.input.clear();}
  dropInput(player){player.input.clear();for(const b of this.vm.bindings)if(this.objectPlayer(b.self)===player.index)b.input.clear();}
  regions(){const automatic=splitRegions(this.list.length,this.layout);return new Map(this.list.map((p,i)=>[p.index,p.region||automatic[i]]));}
  cameraOf(player){
    const usable=id=>{const o=id&&this.vm.object(id);return o&&o.poolActive!==false&&enabledComponent(o,'Camera')?o.id:'';},chosen=usable(player.camera)||player.index===0&&usable(this.vm.viewTarget?.id);if(chosen)return chosen;
    const cameras=[...cameraCandidates(this.vm.objects)].filter(o=>usable(o.id)&&o.visible!==false),own=cameras.find(o=>this.objectPlayer(o.id)===player.index);if(own)return own.id;
    if(player.index)return '';let best=null;for(const o of cameras){const p=enabledComponent(o,'Camera');if(p.main&&this.objectPlayer(o.id)===null&&(!best||p.priority>best.priority))best={id:o.id,priority:p.priority};}return best?.id||'';
  }
  views(){const regions=this.regions();return this.list.map(p=>({id:this.cameraOf(p),player:p.index,region:regions.get(p.index)}));}
  snapshot(){const regions=this.regions();return this.list.map(p=>({player:p.index,pawn:p.pawn,controller:p.controller,camera:this.cameraOf(p),device:p.device,region:regions.get(p.index)}));}
}

export const runtime={id:'splitscreen',create({hooks,operation}){
  const need=(vm,index)=>{const player=vm.localPlayers?.get(index);if(!player)throw Error('로컬 플레이어 '+index+'가 없어요. 먼저 로컬 플레이어 추가 노드로 만들어 주세요.');return player;};
  const existing=(vm,id,b)=>{if(!id)return null;const o=vm.object(id==='self'?b.self:id);if(!o)throw Error('로컬 플레이어에 연결한 오브젝트가 없어요: '+id);return o;};
  const camera=o=>{if(o&&!enabledComponent(o,'Camera'))throw Error('Camera 컴포넌트가 있는 오브젝트를 연결해 주세요: '+(o.name||o.id));return o?.id||'';};
  const checkDevice=device=>{if(!devices.includes(device))throw Error('입력 장치는 '+devices.join(', ')+' 중 하나로 적어 주세요: '+device);};
  const setDevice=(local,player,device)=>{checkDevice(device);for(const p of local.list)if(p!==player&&p.device===device){p.device='';local.dropInput(p);}if(player.device!==device){player.device=device;local.dropInput(player);}};
  const givePawn=(local,player,pawn)=>{const old=player.pawn&&local.vm.object(player.pawn);if(old&&old!==pawn)delete old.localPlayer;for(const p of local.list)if(p!==player&&p.pawn===pawn.id)p.pawn='';pawn.localPlayer=player.index;player.pawn=pawn.id;};
  const open=vm=>{
    if(vm.localPlayers)return vm.localPlayers;const local=new LocalPlayers(vm),first=local.create(0,'keyboard'),pawn=vm.object(hooks.gameplay?.pawn),controller=vm.object(hooks.gameplay?.controller);
    if(controller){controller.localPlayer=0;first.controller=controller.id;}if(pawn)givePawn(local,first,pawn);return vm.localPlayers=local;
  };
  const spawn=async(vm,b,asset,transform,index)=>{if(/^Assets\//.test(asset))await hooks.spawnCatalog?.ensure?.(asset);const id=(await operation('sceneSpawn',{blueprintOrPrefab:asset,transform,localPlayer:index},b,vm)).return;if(!id)throw Error('로컬 플레이어의 오브젝트를 만들지 못했어요: '+asset);return vm.object(id);};
  const remove=async(vm,b,index)=>{
    const local=vm.localPlayers,player=need(vm,index);local.dropInput(player);for(const id of [player.pawn,player.controller]){const o=vm.object(id);if(o)delete o.localPlayer;}
    local.list=local.list.filter(p=>p!==player);for(const id of player.spawned)if(vm.object(id))await operation('sceneDestroy',{target:id},b,vm);
    if(local.list.length<2){local.dropInput(local.list[0]);for(const o of vm.objects)delete o.localPlayer;vm.localPlayers=null;}
  };
  return {services:{
    async addLocalPlayer(a,{binding:b,vm}){
      const pawnObject=existing(vm,a.pawn,b),cameraId=camera(existing(vm,a.camera,b));if(a.device)checkDevice(a.device);
      const local=open(vm),index=[1,2,3].find(i=>!local.get(i));if(!index)throw Error('로컬 플레이어는 4명까지예요. 먼저 로컬 플레이어 제거 노드로 자리를 비워 주세요.');
      const player=local.create(index,''),main=vm.object(local.list[0].pawn),asset=a.class||main?.spawnAsset||main?.blueprintAsset||'';
      try{
        if(!pawnObject&&!asset)throw Error('로컬 플레이어의 폰을 정해 주세요. Pawn Asset에 프리팹·블루프린트 경로를 적거나 Existing Pawn에 오브젝트를 연결해 주세요.');
        setDevice(local,player,a.device||'gamepad'+(index-1));player.camera=cameraId;
        const starts=vm.objects.filter(o=>o.kind==='playerStart'),start=starts[index]||starts[0]||main,position=start?[...start.position]:[0,0,0];if(!starts[index])position[0]+=2*index;
        const transform={position,rotation:start?[...start.rotation]:[0,0,0],scale:[1,1,1]},control=vm.object(local.list[0].controller);
        const controller=await spawn(vm,b,control?.spawnAsset||control?.blueprintAsset||'Actor',{position:[0,0,0],rotation:[0,0,0],scale:[1,1,1]},index);player.controller=controller.id;player.spawned.push(controller.id);
        if(!enabledComponent(controller,'PlayerController')){(controller.components??=[]).push({id:'playerController',name:'Player Controller',type:'PlayerController',properties:componentDefaults('PlayerController')});controller.name='LocalPlayerController'+index;touchComponents(controller);}
        const pawn=pawnObject||await spawn(vm,b,asset,transform,index);if(!pawnObject)player.spawned.unshift(pawn.id);givePawn(local,player,pawn);
        await operation('possess',{controller:controller.id,pawn:pawn.id},b,vm);
        if(!local.cameraOf(player))throw Error('로컬 플레이어의 폰에 카메라가 없어요. 폰이나 자식에 Camera 컴포넌트를 넣거나 Camera에 카메라 오브젝트를 연결해 주세요.');
        return {player:index,pawnActor:pawn.id,controller:controller.id};
      }catch(error){if(vm.localPlayers===local&&local.get(index))await remove(vm,b,index);throw error;}
    },
    async removeLocalPlayer(a,{binding,vm}){if(!a.player)throw Error('플레이어 0은 제거할 수 없어요. 1–3을 골라 주세요.');await remove(vm,binding,a.player);},
    setSplitScreenLayout(a,{vm}){if(!layouts.includes(a.layout))throw Error('화면 분할 배치는 '+layouts.join(', ')+' 중 하나로 적어 주세요: '+a.layout);const local=vm.localPlayers;if(!local)throw Error('화면이 나뉘어 있지 않아요. 먼저 로컬 플레이어를 추가해 주세요.');local.layout=a.layout;for(const p of local.list)p.region=null;},
    setLocalPlayerRegion(a,{vm}){const player=need(vm,a.player),r=[a.x,a.y,a.width,a.height];if(!r.every(v=>Number.isFinite(v)&&v>=0&&v<=1)||!(r[2]>0&&r[3]>0)||r[0]+r[2]>1.0001||r[1]+r[3]>1.0001)throw Error('화면 영역은 창 안의 0–1 비율로 적고 너비와 높이는 0보다 커야 해요.');player.region=r;},
    setLocalPlayerCamera(a,{binding,vm}){need(vm,a.player).camera=camera(existing(vm,a.camera,binding));},
    async setLocalPlayerPawn(a,{binding,vm}){const pawn=existing(vm,a.pawn,binding);if(!pawn)throw Error('플레이어에게 줄 폰을 연결해 주세요.');const player=need(vm,a.player);givePawn(vm.localPlayers,player,pawn);if(vm.object(player.controller))await operation('possess',{controller:player.controller,pawn:pawn.id},binding,vm);},
    setLocalPlayerDevice(a,{vm}){setDevice(vm.localPlayers,need(vm,a.player),a.device);},
    getLocalPlayer(a,{vm}){
      const p=vm.localPlayers?.snapshot().find(p=>p.player===(a.player||0));if(p)return {return:true,pawn:p.pawn,controller:p.controller,camera:p.camera,device:p.device,x:p.region[0],y:p.region[1],width:p.region[2],height:p.region[3]};
      const only=!vm.localPlayers&&!a.player;return {return:only,pawn:only&&hooks.gameplay?.pawn||'',controller:only&&hooks.gameplay?.controller||'',camera:'',device:only?'keyboard':'',x:0,y:0,width:only?1:0,height:only?1:0};
    },
    getLocalPlayerCount(a,{vm}){return {return:vm.localPlayers?.list.length||1};},
    getOwningLocalPlayer(a,{binding,vm}){return {return:vm.localPlayers?vm.localPlayers.objectPlayer(!a.target||a.target==='self'?binding.self:a.target)??-1:0};},
    uiSetPlayer(a,{binding,vm}){if(!Number.isInteger(a.player)||a.player<-1||a.player>3)throw Error('플레이어 번호는 0–3, 화면 전체는 -1로 적어 주세요.');if(a.player>0)need(vm,a.player);const view=hooks.uiNavigation?.view(!a.target||a.target==='self'?binding.self:a.target,a.instance||'HUD');if(view)view.playerChoice=a.player;},
  },step(vm){hooks.uiNavigation?.setPlayers(vm.localPlayers);}};
}};
