import {resolveSceneEnvironment,heightFogAmount} from '../scene-environment.js';
import {fogVolumeDensity,fogVolumeDepth,localFogVolumes} from '../fog-volumes.js';
const point=(v,name)=>{if(!Array.isArray(v)||v.length!==3||!v.every(Number.isFinite))throw Error(name+' 위치를 확인하세요.');return v;};
export const runtime={id:'local-fog',create(){
  const heightFog=vm=>{const fog=resolveSceneEnvironment({mode:'actors'},undefined,vm.objects).fog;return fog&&!fog.legacy?fog:null;};
  return {services:{
    fogVisibility(a,{vm}){const from=point(a.from,'From'),to=point(a.to,'To'),fog=heightFog(vm),distance=Math.hypot(to[0]-from[0],to[1]-from[1],to[2]-from[2]);
      return {return:(fog?1-heightFogAmount(fog,from[1],to[1],distance):1)*Math.exp(-localFogVolumes(vm.objects).reduce((sum,v)=>sum+fogVolumeDepth(v,from,to),0))};},
    fogDensityAt(a,{vm}){const at=point(a.position,'Position'),fog=heightFog(vm),inside=localFogVolumes(vm.objects).map(v=>fogVolumeDensity(v,at)).filter(v=>v>0);
      return {return:(fog?fog.density*Math.exp(Math.max(-40,Math.min(40,-fog.heightFalloff*(at[1]-fog.height)))):0)+inside.reduce((a,b)=>a+b,0),volumes:inside.length};},
  }};
}};
