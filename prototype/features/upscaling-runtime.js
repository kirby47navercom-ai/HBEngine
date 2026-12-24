const modes=['off','quality','balanced','performance'];
export const runtime={id:'upscaling',create({hooks}){return {services:{
  setUpscaling(a){if(!modes.includes(a.mode))throw Error('업스케일 모드는 '+modes.join(', ')+' 중 하나로 적어 주세요: '+a.mode);hooks.upscaling?.set({mode:a.mode,upscaler:a.temporal===false?'spatial':'temporal'});},
  resetUpscaling(){hooks.upscaling?.set(null);},
  getUpscaling(){const s=hooks.upscaling?.get();return s?{...s}:{mode:'off',active:'off',reason:'화면을 그리지 않는 실행이라 업스케일을 쓸 수 없어요.',renderWidth:0,renderHeight:0,outputWidth:0,outputHeight:0,milliseconds:0};},
},dispose(){hooks.upscaling?.set(null);}};}};
