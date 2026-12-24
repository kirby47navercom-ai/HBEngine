import {action,input,pin,pure} from './define.js';
export const feature={id:'upscaling',title:'Upscaling · 업스케일',
  ai:'Renders the 3D scene at a lower resolution and rebuilds the full output size, with the UI at full resolution. Level settings runtime.upscaling (off, quality 67%, balanced 58%, performance 50%) and runtime.upscaler (temporal, spatial). Temporal uses camera, object and skinned motion; it falls back to spatial for 2D levels, split screen and without Direct3D 12.',
  components:{},
  nodes:[
    action('setUpscaling','Set Upscaling','업스케일 설정','렌더링|업스케일',[input('mode','Mode','string','quality'),input('temporal','Temporal','bool',true)],[],'Sets the upscaling mode while the game runs, instead of the level settings. Mode is off, quality (67% of the output size), balanced (58%) or performance (50%). Temporal off uses the simple spatial filter.'),
    action('resetUpscaling','Reset Upscaling','업스케일 설정 되돌리기','렌더링|업스케일',[],[],'Goes back to the upscaling settings of the level.'),
    pure('getUpscaling','Get Upscaling','업스케일 상태','렌더링|업스케일',[],[pin('mode','Mode','string'),pin('active','Active Method','string'),pin('reason','Reason','string'),pin('renderWidth','Render Width','int'),pin('renderHeight','Render Height','int'),pin('outputWidth','Output Width','int'),pin('outputHeight','Output Height','int'),pin('milliseconds','GPU Time (ms)','float')],'Upscaling mode, the method of the last frame (temporal, spatial or off), why temporal was not used, and the render and output size in pixels. Always off in runs without rendering.'),
  ]};
