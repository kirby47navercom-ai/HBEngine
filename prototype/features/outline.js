import {action,enabled,field,input,pin,pure} from './define.js';
const target=pin('target','Target','object');
export const feature={id:'outline',title:'Object Outline · 오브젝트 외곽선',
  ai:'Colored outline around a 3D object in the running native game, for interactable or selected objects. Thickness is in screen pixels. Static, skinned and morphing meshes; sprites and instanced meshes are not outlined.',
  components:{Outline:{label:'Outline · 외곽선',group:'렌더링',icon:'cube',ai:'Draws a colored line around the silhouette of this object and its children while enabled. Needs a mesh on the object or a child.',
    properties:{enabled:enabled(),color:field('색','color',[1,.8,.1,1]),thickness:field('두께 (픽셀)','number',3,{min:.5,max:32}),throughWalls:field('벽 너머로 보이기','checkbox',false),includeChildren:field('자식 포함','checkbox',true)}}},
  nodes:[
    action('setOutline','Set Outline','외곽선 켜기·끄기','렌더링|외곽선',[target,input('visible','Visible','bool',true),input('color','Color','color',[1,.8,.1,1]),input('thickness','Thickness (px)','float',3),pin('throughWalls','Through Walls','bool')],[],'Turns the outline of an object on or off. Adds an Outline component when there is none. Color is red, green, blue 0-1 (alpha is not used); thickness is 0.5-32 pixels.'),
    pure('getOutline','Get Outline','외곽선 상태','렌더링|외곽선',[target],[pin('return','Visible','bool'),pin('color','Color','color'),pin('thickness','Thickness (px)','float'),pin('throughWalls','Through Walls','bool'),pin('meshes','Outlined Meshes','int')],'Outline settings of an object. meshes is how many meshes were outlined in the last frame: 0 while visible is true means there is nothing to outline (no mesh, or hidden). Always 0 in runs without rendering.'),
  ]};
