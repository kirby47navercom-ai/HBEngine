import {componentDefaults} from '../scene-components.js';
import {touchComponents} from '../object-revision.js';
export const runtime={id:'outline',create({hooks,target}){return {services:{
  setOutline(a,{binding,vm}){
    const o=target(a,binding,vm),components=o.components??=[];let c=components.find(c=>c.type==='Outline');
    if(!a.visible){if(c&&c.properties.enabled!==false){c.properties={...c.properties,enabled:false};touchComponents(o);}return;}
    if(!Number.isFinite(a.thickness)||a.thickness<.5||a.thickness>32)throw Error('외곽선 두께는 0.5–32 픽셀로 적어 주세요: '+a.thickness);if(!Array.isArray(a.color)||a.color.length<3||!a.color.slice(0,3).every(v=>Number.isFinite(v)&&v>=0&&v<=1))throw Error('외곽선 색은 0–1 빨강·초록·파랑으로 적어 주세요.');
    if(!c)components.push(c={id:'outline',name:'Outline',type:'Outline',properties:componentDefaults('Outline')});
    c.properties={...c.properties,enabled:true,color:[...a.color.slice(0,3),1],thickness:a.thickness,throughWalls:a.throughWalls===true};touchComponents(o);
  },
  getOutline(a,{binding,vm}){const o=target(a,binding,vm),p={...componentDefaults('Outline'),...o.components?.find(c=>c.type==='Outline')?.properties},on=!!o.components?.some(c=>c.type==='Outline')&&p.enabled!==false;return {return:on,color:[...p.color],thickness:p.thickness,throughWalls:p.throughWalls===true,meshes:on?hooks.outlines?.drawn.get(o.id)||0:0};},
}};}};
