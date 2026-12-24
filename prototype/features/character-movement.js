import {action,event,pin,pure} from './define.js';
const target=pin('target','Target','object'),group='캐릭터 이동';
export const feature={id:'character-movement',title:'Character Movement',ai:'Crouching, launching and landing for objects with CharacterMovement or CharacterMovement2D.',nodes:[
  action('crouch','Crouch','웅크리기',group,[target],[],'Lowers the first solid Capsule or Box collider of a character to crouchHeight (feet stay in place) and limits its speed to crouchSpeed. A crouching character cannot jump.'),
  action('unCrouch','Uncrouch','일어서기',group,[target],[],'Stands up as soon as there is room; under a low ceiling the character stays crouched until then.'),
  pure('isCrouched','Is Crouched','웅크린 상태',group,[target],[pin('return','Is Crouched','bool'),pin('blocked','Blocked By Ceiling','bool')],'Whether the character is crouched now, and whether it wants to stand but has no room.'),
  action('launchCharacter','Launch Character','캐릭터 발사',group,[target,pin('velocity','Velocity','vec3'),pin('overrideHorizontal','Override Horizontal','bool'),pin('overrideVertical','Override Vertical','bool')],[],'Adds a velocity in meters per second (jump pads, knockback); the override pins replace the current horizontal or vertical velocity instead. Until landing the horizontal speed is kept, and movement input changes it only by launchControl (0-1). Needs a dynamic body. Height is about v*v/(2*gravity).'),
  pure('isGrounded','Is On Ground','땅에 닿음',group,[target],[pin('return','Is On Ground','bool')],'Whether something solid supports the object after the last physics step.'),
  event('onLanded','On Landed','착지',group,[pin('speed','Impact Speed','float'),pin('height','Fall Height','float')],'Fired on a walking character when it touches the ground after being in the air: downward speed in m/s and height fallen in meters from the highest point.')
]};
