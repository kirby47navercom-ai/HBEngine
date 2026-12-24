// The walking rules of one fixed step, shared by the physics world and the replay of a predicted network character
// (character-replay.js): both must give the same velocity for the same input. Pure: no physics library, no objects.
// direction: wanted movement; anything longer than 1 counts as full speed. axes: the ones the input drives.
// ride: {before,velocity} of what the character stands on. launch: undefined, or fixed steps since a launch.
export function characterVelocity({move,velocity,direction,maxSpeed,axes,step,ride,launch,instant=false,jump=false}){
  const length=Math.hypot(...direction),target=direction.map(v=>v/Math.max(1,length)*maxSpeed),out=[...velocity];
  const blend=(instant?1:Math.min(1,move.acceleration*step))*(launch!==undefined?launch===0||!length?0:move.launchControl??1:1);
  for(const i of axes){const own=out[i]-(ride?.before[i]??0);out[i]=own+(target[i]-own)*blend+(ride?.velocity[i]??0);}
  if(ride?.velocity[1]<0&&launch===undefined)out[1]=Math.min(out[1],ride.velocity[1]);
  if(jump&&move.jumpSpeed!==undefined)out[1]=move.jumpSpeed;
  return out;
}
