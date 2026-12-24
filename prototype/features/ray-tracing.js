import {action,input,pin,pure} from './define.js';
export const feature={id:'rayTracing',title:'Ray Tracing · 레이 트레이싱',
  ai:'Hardware ray traced reflections, shadows and one diffuse light bounce for 3D scenes on DXR 1.1 graphics cards. Level settings runtime.rayTracedReflections, rayTracedShadows and rayTracedGI turn them on; without support the normal shadow maps, probes and screen-space effects are drawn.',
  components:{},
  nodes:[
    action('setRayTracing','Set Ray Tracing','레이 트레이싱 설정','렌더링|레이 트레이싱',[input('reflections','Reflections','bool',true),input('shadows','Shadows','bool',true),input('globalIllumination','Global Illumination','bool',false),input('maxDistance','Max Distance (m)','float',300)],[],'Turns ray traced reflections, shadows and global illumination on or off while the game runs, instead of the level settings. Max distance is how far rays look, 1-100000 meters. Safe on any PC: without support nothing changes.'),
    action('resetRayTracing','Reset Ray Tracing','레이 트레이싱 설정 되돌리기','렌더링|레이 트레이싱',[],[],'Goes back to the ray tracing settings of the level.'),
    pure('getRayTracing','Get Ray Tracing','레이 트레이싱 상태','렌더링|레이 트레이싱',[],[pin('supported','Supported','bool'),pin('active','Active','bool'),pin('reason','Reason','string'),pin('reflections','Reflections','bool'),pin('shadows','Shadows','bool'),pin('globalIllumination','Global Illumination','bool'),pin('milliseconds','GPU Time (ms)','float')],'Says whether this PC supports hardware ray tracing, whether it was used in the last frame, why not, which effects ran, and their GPU time in milliseconds. Always unsupported in runs without rendering.'),
  ]};
