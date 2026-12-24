// Vertical speed of a swimming character for one physics step. s: {level, vertical, verticalSpeed, floats, leap}.
// keys: the player's held keys, or null when something else controls the character. No scene access: physics-world.js calls it.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function swimVelocity(s,current,y,keys,jump,step){
  const held=(...names)=>names.some(k=>keys?.get(k)>0)?1:0,vertical=clamp(s.vertical+held(' ','gamepad_facebutton_bottom')-held('c','control','gamepad_facebutton_right'),-1,1),gap=s.level-y;
  if(jump&&gap<.2&&s.leap>0)return s.leap;
  // Above the floating height only gravity acts, down to the speed that follows the surface.
  if(gap<0&&vertical>=0)return current>gap*4?Math.max(current-9.81*step,gap*4):current+(gap*4-current)*Math.min(1,step*10);
  const wanted=vertical?vertical*s.verticalSpeed:s.floats?s.verticalSpeed:0,target=wanted>0?Math.min(wanted,gap*4):wanted;return current+(target-current)*Math.min(1,step*8);
}
