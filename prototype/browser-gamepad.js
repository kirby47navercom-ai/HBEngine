// Gamepads of the web player, with the key names the Windows player uses (native/desktop/NativeGameInput.hpp).
const buttons=['gamepad_facebutton_bottom','gamepad_facebutton_right','gamepad_facebutton_left','gamepad_facebutton_top','gamepad_leftshoulder','gamepad_rightshoulder','gamepad_lefttriggeraxis','gamepad_righttriggeraxis','gamepad_special_left','gamepad_special_right','gamepad_leftthumbstick','gamepad_rightthumbstick','gamepad_dpad_up','gamepad_dpad_down','gamepad_dpad_left','gamepad_dpad_right'];
const stick=(x,y,dead)=>{const length=Math.hypot(x,y);if(length<=dead)return [0,0];const scale=Math.min(1,(length-dead)/(1-dead))/length;return [x*scale,-y*scale];};
export function gamepadValues(pad){
  // ponytail: only the "standard" layout; browsers map known controllers to it and unknown ones would give wrong buttons.
  if(!pad?.connected||pad.mapping!=='standard')return {};const out={};buttons.forEach((name,i)=>{const b=pad.buttons[i];out[name]=i===6||i===7?Math.max(0,((b?.value||0)-.118)/.882):b?.pressed?1:0;});
  out.gamepad_lefttrigger=out.gamepad_lefttriggeraxis>0?1:0;out.gamepad_righttrigger=out.gamepad_righttriggeraxis>0?1:0;
  [out.gamepad_leftx,out.gamepad_lefty]=stick(pad.axes[0]||0,pad.axes[1]||0,.24);[out.gamepad_rightx,out.gamepad_righty]=stick(pad.axes[2]||0,pad.axes[3]||0,.265);return out;
}
// Call once per frame; dispatch gets only what changed. active false lets go of everything.
export function gamepadPoller(read=()=>globalThis.navigator?.getGamepads?.()||[]){
  const last=new Map();return (dispatch,active=true)=>{
    const pads=active?[...read()].slice(0,4):[];for(let i=0;i<4;i++){const next=gamepadValues(pads[i]),before=last.get(i)||{};for(const key of new Set([...Object.keys(before),...Object.keys(next)])){const value=next[key]||0;if((before[key]||0)!==value)dispatch({device:'gamepad',source:'native:gamepad:'+i,key,value});}last.set(i,next);}
  };
}
// Window nodes of the blueprints (Quit Game, Set Fullscreen, Launch URL, Gamepad Rumble …) as far as a page can do them.
export function pageHooks({canvas,quit,error=()=>{}}){
  const quiet=promise=>void Promise.resolve(promise).catch(error);
  return {quit,viewportSize:()=>[canvas.clientWidth,canvas.clientHeight],platformName:/Mac/.test(navigator.platform)?'Mac':/Linux/.test(navigator.platform)?'Linux':'Web',
    rumble:({index,low,high,duration})=>quiet(navigator.getGamepads?.()[index]?.vibrationActuator?.playEffect?.('dual-rumble',{duration:duration*1000,strongMagnitude:low,weakMagnitude:high})),
    window:s=>{if(s.fullscreen!==undefined&&s.fullscreen!==!!document.fullscreenElement)quiet(s.fullscreen?document.documentElement.requestFullscreen?.():document.exitFullscreen());if(s.openUrl)window.open(s.openUrl,'_blank','noopener');if(s.clipboard!==undefined)quiet(navigator.clipboard?.writeText(s.clipboard));if(s.cursorVisible!==undefined)canvas.style.cursor=s.cursorVisible?'':'none';}};
}
