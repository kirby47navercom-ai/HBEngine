import {qualityLevels} from '../adaptive-quality.js';
export const runtime={id:'adaptive-quality',create({hooks}){
  const fps=v=>{if(!Number.isFinite(v)||v<15||v>240)throw Error('목표 FPS는 15~240으로 적어 주세요: '+v);return v;};
  let started=false;const measure=targetMs=>hooks.adaptiveQuality?.measure(targetMs,quality=>hooks.playerQuality?.set(quality));
  return {services:{
    setAdaptiveQuality(a){if(!qualityLevels.includes(a.minQuality))throw Error('최소 품질은 '+qualityLevels.join(', ')+' 중 하나로 적어 주세요: '+a.minQuality);if(!Number.isFinite(a.minRenderScale)||a.minRenderScale<25||a.minRenderScale>100)throw Error('최소 해상도 비율은 25~100으로 적어 주세요: '+a.minRenderScale);
      const targetMs=1000/fps(a.targetFps);hooks.adaptiveQuality?.set({dynamic:a.enabled!==false,adaptQuality:a.enabled!==false&&a.quality!==false,minQuality:a.minQuality,min:a.minRenderScale/100,targetMs});},
    resetAdaptiveQuality(){hooks.adaptiveQuality?.set(null);},
    measureQuality(a){measure(1000/fps(a.targetFps));},
    getAdaptiveQuality(){const s=hooks.adaptiveQuality?.get();return s?{...s,renderScale:Math.round(s.renderScale*100)}:{active:false,quality:'epic',renderScale:100,gpuMs:0,targetMs:0,atLimit:false,reason:'off',changes:0,measuring:false};},
  },
  // The first start of a game that chooses its quality itself: once, unless the player already has a level.
  step(vm){if(started||!hooks.adaptiveQuality||!(vm.core.time>.5))return;started=true;const s=hooks.game?.state?.runtimeSettings??hooks.runtimeSettings?.();if(s?.autoQuality===true&&!hooks.playerQuality?.get())measure(1000/(s.targetFrameRate||s.adaptiveTargetFps||60));},
  dispose(){hooks.adaptiveQuality?.set(null);}};
}};
