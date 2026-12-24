import {action,enabled,field,input,pin,pure} from './define.js';
const group='환경|바람';
export const feature={id:'wind',title:'Wind · 바람',
  ai:'Wind for the whole scene and local wind volumes. It bends foliage assets and objects with Wind Response, pushes particles and cloth, and can be read by nodes, so games can use it (sails, gliders, smells). Heights and gusts depend only on the numbers, the seed and the game time.',
  components:{
    Wind:{label:'Wind · 바람',group:'환경',icon:'layers',ai:'Wind blowing along direction, which turns with the object. shape global: the wind of the whole scene (only the first one counts). box and sphere: extra wind inside size metres around the object, added to the scene wind; radial blows away from the centre (negative strength pulls in). strength is m/s: 2 light, 8 fresh, 20 storm. gusts 0 to 1 is how much the strength swings; the scene gusts travel as waves gustLength metres long that pass in gustTime seconds.',
      properties:{enabled:enabled(),shape:field('범위','select','global',{choices:[['global','장면 전체'],['box','상자'],['sphere','구']]}),size:field('크기 (m)','vec3',[10,5,10],{min:.01,max:10000}),radial:field('가운데에서 바깥으로','checkbox',false),direction:field('방향','vec3',[1,0,0],{min:-1,max:1}),strength:field('세기 (m/s)','number',4,{min:-200,max:200}),gusts:field('돌풍','number',.5,{min:0,max:1}),gustLength:field('돌풍 길이 (m)','number',20,{min:.1,max:10000}),gustTime:field('돌풍 주기 (초)','number',4,{min:.1,max:1000}),edgeFade:field('가장자리 흐림','number',.3,{min:0,max:1}),seed:field('시드','number',1,{step:1,min:0,max:2147483647})}},
    WindResponse:{label:'Wind Response · 바람에 흔들림',group:'환경',icon:'leaf',ai:'Lets the mesh of this object lean and flutter in the wind, rooted at its lowest point: put it on trees, grass and reeds. Foliage assets already do this with flexibility 1; add this to one with flexibility 0 when it holds rocks. The picture only: colliders do not move.',
      properties:{enabled:enabled(),flexibility:field('유연함','number',1,{min:0,max:20}),flutter:field('잎 떨림','number',.4,{min:0,max:10})}},
  },
  nodes:[
    pure('windAt','Get Wind','바람',group,[input('position','Position','vec3',[0,0,0])],[pin('return','Velocity','vec3'),pin('speed','Speed','float')],'Wind velocity in m/s at a world position right now: the scene wind with its gusts plus every local wind around that position.'),
    action('setWind','Set Wind','바람 바꾸기',group,[pin('target','Target','object'),input('strength','Strength','float',4),input('gusts','Gusts (0..1)','float',.5)],[],'Changes strength (m/s) and gusts of the Wind component of an object while the game runs. Call it over time for a rising storm.'),
  ]};
