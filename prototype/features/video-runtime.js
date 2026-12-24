import * as THREE from 'three';
import {probeVideo} from '../media-probe.js';
import {enabledComponent,objectsWith} from '../scene-components.js';
import {videoSurface} from '../video-surface.js';
const skipKeys=['escape',' ','enter','gamepad_facebutton_bottom','gamepad_special_right'];

// Screens stay readable in any light: the picture replaces the material unlit and untinted.
function screenMaterial(id,flip){
  const map=new THREE.DataTexture(new Uint8Array([0,0,0,255]),1,1);map.colorSpace=THREE.SRGBColorSpace;map.minFilter=map.magFilter=THREE.LinearFilter;map.generateMipmaps=false;map.userData.hbVideo=id;map.needsUpdate=true;
  if(flip){map.repeat.y=-1;map.offset.y=1;} // pictures arrive top row first; engine primitives count V from the bottom
  return new THREE.MeshBasicMaterial({map,toneMapped:false,side:THREE.DoubleSide});
}
let serial=0; // never reused: a clip of the last scene may still be closing
export const runtime={id:'video',create(host){
  const {hooks,operation,target}=host,native=hooks.video,players=new Map(),live=()=>[...players.values()];let cutscene=null,layered=false;
  const component=o=>{const p=enabledComponent(o,'VideoPlayer');if(!p)throw Error('Video Player 컴포넌트가 필요해요: '+(o.name||o.id));return p;};
  const voice=p=>hooks.game?.audioRuntime?.audio?.get(p.id);
  const emit=async(vm,p,key,args)=>{for(const b of vm.bindings.filter(b=>b.self===p.owner.id))await vm.emit(b,key,args);};
  const publish=p=>{const s=p.decoder;p.owner.gameplayDebug={...p.owner.gameplayDebug,[p.cutscene?'cutscene':'video']:{status:p.status,clip:p.clip,time:p.time,duration:p.info?.duration||0,width:p.info?.width||0,height:p.info?.height||0,error:p.error||'',codec:p.info?.codec||'',sound:p.info?.audio?voice(p)?'playing':'silent':'none',frameTime:s?.frameTime??null,decoded:s?.decoded||0,displayed:s?.displayed||0,dropped:s?.dropped||0,simulated:!native}};};

  const stopSound=(vm,p)=>{if(!p.sounding)return;p.sounding=false;return operation('audioStop',{handle:p.id},{self:p.owner.id},vm);};
  const unmount=async(vm,p)=>{
    for(const [mesh,material] of p.meshes||[]){const screen=mesh.material;mesh.material=material;for(const m of [screen].flat())if(m?.map?.userData.hbVideo===p.id){m.map.dispose();m.dispose();}}p.meshes=null;p.group=null;
    if(p.poster!==undefined){const texture=p.poster;p.poster=undefined;if(vm?.object(p.owner.id)===p.owner)await operation('uiSetTexture',{target:p.owner.id,instance:p.ui.instance,element:p.ui.element,texture},{self:p.owner.id},vm).catch(()=>{});}
  };
  // Free everything the clip holds. The last status stays readable on the object.
  const release=async(vm,p,status)=>{
    if(p.released)return;p.released=true;p.status=status;if(p.cutscene){cutscene=null;if(p.pausedGame)vm.core.paused=false;}else if(players.get(p.owner.id)===p)players.delete(p.owner.id);
    await stopSound(vm,p);await unmount(vm,p);await native?.close(p.id);publish(p);
  };
  const fail=async(vm,p,error)=>{p.error=error;hooks.log?.('영상 재생 실패: '+error);await release(vm,p,'failed');await emit(vm,p,'onVideoFailed',{clip:p.clip,error});};
  const finish=async(vm,p,skipped)=>{
    // Meshes and UI images keep the last picture; a full-screen clip leaves the screen.
    if(p.cutscene||p.settings.output==='fullscreen')await release(vm,p,'finished');else{p.status='finished';p.time=p.info.duration;await stopSound(vm,p);publish(p);}
    await emit(vm,p,'onVideoFinished',{clip:p.clip,skipped,cutscene:p.cutscene});
  };
  const startSound=async(vm,p)=>{
    if(!native||!p.info.audio||p.sounding)return;const s=p.settings;p.sounding=true;p.waited=0;
    await operation('audioPlay',{asset:p.clip,handle:p.id,volume:1,source:p.owner.id,sourceComponent:false,settings:{videoSound:p.id,streaming:true,virtualize:false,priority:0,volume:s.volume,loop:s.loop,pitch:s.playRate,spatial:s.spatial,...(s.mixer?{mixer:s.mixer,bus:s.bus||'master'}:{})}},{self:p.owner.id},vm);
  };
  const open=(vm,owner,clip,settings,isCutscene=false)=>{
    const p={id:'video-'+(++serial),owner,clip,settings,cutscene:isCutscene,status:'opening',time:0,resume:true,sounding:false};
    p.job=(async()=>{
      const path=await hooks.asset(clip,'media');if(!path||!/\.(mp4|m4v|webm)$/i.test(path))throw Error(path?'영상 파일은 MP4나 WebM이어야 해요: '+clip:'영상 파일을 찾을 수 없어요: '+(clip||'(비어 있음)'));p.clip=path;
      if(native)return native.open(p.id,path);
      // Without the Windows player there is no picture, but game logic still sees the real length and the end event.
      if(!hooks.headless||!vm.hooks.readAssetBytes)throw Error('영상 재생은 Windows 네이티브 게임에서 지원해요.');
      return probeVideo(await vm.hooks.readAssetBytes(path));
    })().then(info=>{p.info=info;if(p.released)void native?.close(p.id).catch(()=>{});},error=>{p.openError=error.message;});
    publish(p);return p;
  };
  // Put the clip on its mesh or UI image, again when the object's visuals were rebuilt.
  const mount=async(vm,p)=>{
    const {output}=p.settings,id=p.owner.id;
    if(output==='mesh'){
      const group=hooks.mesh?.(id);if(!group||group===p.group&&p.meshes.every(([mesh])=>[mesh.material].flat().some(m=>m.map?.userData.hbVideo===p.id)))return;
      const part=p.settings.meshPart,meshes=[],flip=!/\.(gltf|glb)$/i.test(p.owner.components?.find(c=>c.type==='MeshRenderer')?.properties?.mesh||p.owner.asset||'');
      const walk=node=>{if(node!==group&&node.userData.objectId!==undefined&&node.userData.objectId!==id)return;if(node.isMesh)meshes.push(node);for(const child of node.children)walk(child);};walk(group);
      const chosen=[];for(const mesh of meshes){const list=[mesh.material].flat(),hit=list.map(m=>!part||mesh.name===part||m?.name===part);if(!hit.some(Boolean))continue;const original=mesh.material,next=list.map((m,i)=>hit[i]?p.screen??=screenMaterial(p.id,flip):m);mesh.material=Array.isArray(original)?next:next[0];chosen.push([mesh,original]);}
      p.group=group;p.meshes=chosen;p.screen=null;
      if(!chosen.length&&native)throw Error(part?'영상이 표시될 메시나 머티리얼이 없어요: '+part:'영상을 표시할 메시가 없어요. Mesh Renderer를 추가하거나 표시 위치를 바꾸세요.');
    }else if(output==='ui'&&p.poster===undefined){
      const ui={instance:p.settings.uiInstance||'HUD',element:p.settings.uiElement},texture=p.owner.gameplayDebug?.ui?.[ui.instance]?.[ui.element]?.texture;
      if(!ui.element)throw Error('영상을 표시할 UI 이미지 이름을 정하세요.');
      await operation('uiSetTexture',{target:id,...ui,texture:videoSurface+p.id},{self:id},vm);p.ui=ui;p.poster=texture&&!texture.startsWith(videoSurface)?texture:'';
    }
  };
  const seek=(p,time)=>{if(!Number.isFinite(time)||time<0)throw Error('영상 위치는 0초 이상이어야 해요.');if(p.info)time=Math.min(time,p.info.duration);p.time=time;const v=voice(p);if(v)v.currentTime=Math.min(time,v.duration);else p.pendingTime=time;};
  const advance=async(vm,p,delta,rawDelta)=>{
    if(!native)await p.job; // simulated runs give the same frames every time
    if(p.openError)return fail(vm,p,p.openError);
    if(p.status==='opening'){if(!p.info)return;p.status=p.resume?'playing':'paused';p.time=Math.min(p.time,p.info.duration);if(!p.cutscene)await mount(vm,p);if(p.resume)await startSound(vm,p);}
    const s=p.settings,moving=p.status==='playing'&&(delta>0||p.ignorePause),sound=voice(p);
    if(sound){
      p.waited=1;
      if(p.pendingTime!==undefined){sound.currentTime=Math.min(p.pendingTime,sound.duration);p.pendingTime=undefined;}
      if(sound.loop!==s.loop)sound.loop=s.loop;if(sound.playbackRate!==s.playRate)sound.playbackRate=s.playRate;if(sound.hbBaseVolume!==s.volume){sound.hbBaseVolume=s.volume;hooks.game.audioRuntime.routing.volume(sound,s.volume);}
      if(moving&&sound.paused)await sound.play();else if(!moving&&!sound.paused)sound.pause();
      if(moving)p.time=sound.currentTime; // sound leads, the picture follows it
    }else if(moving&&!(p.sounding&&(p.waited+=rawDelta)<1)){ // wait up to a second for the sound to start
      const step=rawDelta*s.playRate;p.time=s.loop?(p.time+step)%p.info.duration:Math.min(p.info.duration,p.time+step);
    }
    if(!p.cutscene)await mount(vm,p);
    p.decoder=native?.show(p.id,p.time)||p.decoder;if(p.decoder?.error)return fail(vm,p,p.decoder.error);
    if(p.status==='playing'&&!s.loop&&p.time>=p.info.duration-.001)return finish(vm,p,false);
    publish(p);
  };
  const player=(args,binding,vm)=>{const owner=target(args,binding,vm);component(owner);return players.get(owner.id);};
  const start=async(vm,owner,clip)=>{const settings=component(owner),old=players.get(owner.id);if(old)await release(vm,old,'stopped');players.set(owner.id,open(vm,owner,clip,settings));};
  const started=new WeakSet();
  return {
    services:{
      async videoPlay(a,{binding,vm}){
        const owner=target(a,binding,vm),settings=component(owner),clip=a.clip||settings.clip,p=players.get(owner.id);started.add(owner);
        if(!p||p.released||p.status==='finished'||a.clip&&a.clip!==p.clip&&a.clip!==p.requested){await start(vm,owner,clip);players.get(owner.id).requested=clip;return;}
        p.resume=true;if(p.status==='paused'){p.status='playing';if(!voice(p)){p.pendingTime=p.time;await startSound(vm,p);}}publish(p);
      },
      videoPause(a,{binding,vm}){const p=player(a,binding,vm);if(!p)return;p.resume=false;if(p.status==='playing'){p.status='paused';voice(p)?.pause();}publish(p);},
      async videoStop(a,{binding,vm}){const p=player(a,binding,vm);started.add(target(a,binding,vm));if(p)await release(vm,p,'stopped');},
      videoSeek(a,{binding,vm}){const p=player(a,binding,vm);if(!p)throw Error('재생 중인 영상이 없어요. Play Video를 먼저 실행하세요.');seek(p,a.time);if(p.status==='finished')p.status='paused';publish(p);},
      videoIsPlaying(a,{binding,vm}){return {return:player(a,binding,vm)?.status==='playing'};},
      videoState(a,{binding,vm}){const owner=target(a,binding,vm);component(owner);const s=owner.gameplayDebug?.video;return {status:s?.status||'stopped',time:s?.time||0,duration:s?.duration||0,width:s?.width||0,height:s?.height||0,error:s?.error||''};},
      async playCutscene(a,{binding,vm}){
        const owner=target({target:null},binding,vm);if(!Number.isFinite(a.volume)||a.volume<0||a.volume>4)throw Error('컷신 음량은 0~4예요.');if(cutscene)await release(vm,cutscene,'stopped');
        const p=cutscene=open(vm,owner,a.clip,{output:'fullscreen',fit:'contain',loop:false,volume:a.volume,playRate:1,spatial:false,above:a.showUI!==true},true);
        p.skippable=a.skippable===true;p.ignorePause=a.pauseGame===true;if(p.ignorePause&&!vm.core.paused){vm.core.paused=true;p.pausedGame=true;}
      },
      async stopCutscene(a,{vm}){if(cutscene)await finish(vm,cutscene,true);},
      cutsceneState(){return {playing:!!cutscene,time:cutscene?.time||0,duration:cutscene?.info?.duration||0};},
    },
    async step(vm,delta,rawDelta){
      for(const o of objectsWith(vm.objects,'VideoPlayer')){const p=enabledComponent(o,'VideoPlayer');if(p&&!started.has(o)&&o.poolActive!==false){started.add(o);if(p.playOnStart&&p.clip)await start(vm,o,p.clip);}}
      for(const p of [...live(),...(cutscene?[cutscene]:[])]){
        if(vm.object(p.owner.id)!==p.owner||p.owner.poolActive===false||!p.cutscene&&!enabledComponent(p.owner,'VideoPlayer')){await release(vm,p,'stopped');if(p.owner.poolActive===false)started.delete(p.owner);continue;}
        if(!p.cutscene)p.settings=enabledComponent(p.owner,'VideoPlayer');
        if(p.cutscene&&p.skippable&&p.status!=='opening'&&skipKeys.some(key=>vm.inputState.pressed.has(key))){await finish(vm,p,true);continue;}
        try{await advance(vm,p,delta,rawDelta);}catch(error){await fail(vm,p,error.message);}
      }
      const rows=[...live(),...(cutscene?[cutscene]:[])].filter(p=>p.info&&['ui','fullscreen'].includes(p.settings.output)).map(p=>({id:p.id,fit:p.settings.fit,above:p.settings.above===true,...(p.settings.output==='ui'?{element:true}:{})})).sort((a,b)=>Number(!!a.element)-Number(!!b.element)); // UI images lie over full-screen clips
      if(native&&(rows.length||layered)){layered=rows.length>0;if(!await native.layers(rows))for(const p of [...live(),...(cutscene?[cutscene]:[])])if(rows.some(row=>row.id===p.id))await fail(vm,p,'전체 화면·UI 영상에는 DirectX 12가 필요해요.');}
    },
    dispose(){for(const p of [...live(),...(cutscene?[cutscene]:[])]){p.released=true;for(const [mesh,material] of p.meshes||[])mesh.material=material;hooks.game?.audioRuntime?.audio?.get(p.id)?.pause();void native?.close(p.id).catch(()=>{});}if(layered)void native.layers([]).catch(()=>{});players.clear();cutscene=null;},
  };
}};
