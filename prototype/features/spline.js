import {action,enabled,event,field,pin,pure} from './define.js';
import {orientModes,validSplinePoints} from '../spline-curve.js';
const target=pin('target','Target','object'),spline=pin('spline','Spline','object'),group='스플라인';
const pose=[pin('position','Location','vec3'),pin('direction','Direction','vec3'),pin('rotation','Rotation','vec3')];
export const feature={id:'spline',title:'Spline',ai:'Curves in the scene: read positions by distance, move actors along them, repeat a mesh along them.',components:{
  Spline:{label:'Spline · 곡선 경로',group:'게임플레이',icon:'curve',ai:'A curve through local-space points [[x,y,z],...] in meters. The object transform moves, rotates and scales it.',validate:p=>validSplinePoints(p.points),properties:{enabled:enabled(),
    points:field('점 (로컬 좌표)','json',[[0,0,0],[0,0,5]]),mode:field('곡선','select','smooth',{choices:[['smooth','부드럽게'],['linear','직선']]}),closed:field('닫힌 고리','checkbox',false),debugDraw:field('실행 중 표시','checkbox',false)}},
  SplineMovement:{label:'Spline Movement · 경로 이동',group:'게임플레이',icon:'move',ai:'Moves its object along a Spline of another object at a constant speed in meters per second. Use a kinematic Rigidbody for platforms.',properties:{enabled:enabled(),
    spline:field('경로 오브젝트','text','',{objectReference:true,objectComponent:'Spline'}),speed:field('속도 (m/s)','number',3,{min:-10000,max:10000}),mode:field('끝에서','select','once',{choices:[['once','멈춤'],['loop','처음부터 반복'],['pingpong','왕복']]}),
    orient:field('회전','select','none',{choices:orientModes}),startDistance:field('시작 거리 (m)','number',0,{min:0,max:1000000}),playOnStart:field('시작 시 이동','checkbox',true)}},
  SplineMesh:{label:'Spline Mesh · 경로에 메시 반복',group:'렌더링',icon:'layers',ai:'Repeats the mesh of the same object along the Spline of the same object (fences, rails) as GPU instances. Spacing is in local meters.',properties:{enabled:enabled(),
    spacing:field('간격 (m)','number',1,{min:.01,max:10000}),fit:field('길이에 맞춰 간격 조정','checkbox',true),startOffset:field('시작 여백 (m)','number',0,{min:0,max:10000}),endOffset:field('끝 여백 (m)','number',0,{min:0,max:10000}),
    align:field('방향','select','yaw',{choices:orientModes}),offset:field('메시 위치 보정','vec3',[0,0,0]),rotation:field('메시 회전 보정','vec3',[0,0,0]),scale:field('메시 크기','vec3',[1,1,1],{min:.001,max:10000}),
    collision:field('상자 충돌','checkbox',false),collisionCenter:field('충돌 중심','vec3',[0,.5,0]),collisionExtent:field('충돌 반 크기','vec3',[.5,.5,.5],{min:.001,max:10000})}}},
nodes:[
  pure('splineLength','Get Spline Length','스플라인 길이',group,[target],[pin('return','Length','float'),pin('points','Point Count','int')],'World length in meters and number of points of the target Spline.'),
  pure('splineAtDistance','Get Transform At Distance Along Spline','스플라인 거리 위치',group,[target,pin('distance','Distance','float')],pose,'World position, unit direction and rotation (degrees, +Z forward) at a distance in meters. Closed splines wrap, open ones clamp.'),
  pure('splineAtProgress','Get Transform At Spline Progress','스플라인 비율 위치',group,[target,pin('progress','Progress (0-1)','float')],pose,'Same as At Distance, but 0 is the start and 1 is the end (by length).'),
  pure('splineNearest','Find Nearest Spline Location','가장 가까운 스플라인 위치',group,[target,pin('point','World Location','vec3')],[pin('distance','Distance Along Spline','float'),...pose,pin('gap','Distance To Spline','float')],'Closest point of the curve to a world position, its distance along the spline, and how far away it is.'),
  pure('splineGetPoint','Get Spline Point','스플라인 점 가져오기',group,[target,pin('index','Index','int')],[pin('position','Location','vec3'),pin('distance','Distance','float')],'World position of point number index (from 0) and its distance along the spline.'),
  action('splineSetPoint','Set Spline Point','스플라인 점 옮기기',group,[target,pin('index','Index','int'),pin('position','Location','vec3')],[],'Moves point number index (from 0) to a world position.'),
  {...action('splineAddPoint','Add Spline Point','스플라인 점 추가',group,[target,pin('position','Location','vec3'),pin('index','Index (-1 = end)','int')],[],'Inserts a point at a world position before index; -1 adds it at the end.'),defaults:{index:-1}},
  action('splineRemovePoint','Remove Spline Point','스플라인 점 삭제',group,[target,pin('index','Index','int')],[],'Removes point number index (from 0). A spline keeps at least 2 points.'),
  action('splineMoveStart','Start Spline Movement','경로 이동 시작',group,[target,spline],[],'Starts or resumes the Spline Movement of target. An optional spline object switches to that path from its start distance.'),
  action('splineMoveStop','Stop Spline Movement','경로 이동 멈추기',group,[target],[],'Stops at the current place; Start Spline Movement resumes.'),
  action('splineMoveSet','Set Spline Movement Distance','경로 이동 거리 설정',group,[target,pin('distance','Distance','float')],[],'Puts the follower at a distance in meters along its spline.'),
  pure('splineMoveState','Get Spline Movement','경로 이동 상태',group,[target],[pin('moving','Is Moving','bool'),pin('distance','Distance','float'),pin('progress','Progress','float'),pin('backward','Moving Backward','bool')],'Whether the follower moves, its distance in meters, progress 0-1 and travel direction.'),
  pure('splineMeshInfo','Get Spline Mesh Instance','스플라인 메시 정보',group,[target,pin('index','Index','int')],[pin('count','Count','int'),pin('position','Location','vec3'),pin('rotation','Rotation','vec3')],'Number of meshes placed by the Spline Mesh component and the owner-space position and rotation of one of them.'),
  event('onSplineEnd','On Spline End','경로 끝 도착',group,[pin('atStart','At Start','bool')],'Fired on the follower each time Spline Movement reaches an end (every lap when looping, every turn when ping-ponging).')
]};
