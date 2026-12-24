// Feature registry (definitions). One file per feature keeps parallel work apart and gives AI tools one place to read:
//   prototype/features/<id>.js          export const feature={id,title,ai,components:{Type:{label,group,icon,ai,properties}},nodes:[...]}
//   prototype/features/<id>-runtime.js  export const runtime={id,create(host){return {services:{nodeKey(args,context){...}},step(vm,delta,rawDelta){},dispose(){}}}}
// `ai` is one plain English sentence: what it does, units, and what it needs. It is shown to AI clients through MCP.
// Add one import and one list entry here and in ./runtime.js; nodes, components, palettes, packaging and MCP follow.
import {feature as video} from './video.js';
import {feature as spline} from './spline.js';
import {feature as characterMovement} from './character-movement.js';
import {feature as crowd} from './crowd.js';
import {feature as uiNavigation} from './ui-navigation.js';
import {feature as splitScreen} from './split-screen.js';
import {feature as rayTracing} from './ray-tracing.js';
import {feature as adaptiveQuality} from './adaptive-quality.js';
import {feature as upscaling} from './upscaling.js';
import {feature as outline} from './outline.js';
import {feature as http} from './http.js';
import {feature as platform} from './platform.js';
import {feature as updates} from './updates.js';
import {feature as packs} from './packs.js';
import {feature as localFog} from './local-fog.js';
import {feature as water} from './water.js';
import {feature as wind} from './wind.js';
import {feature as testing} from './testing.js';
import {feature as vfx} from './vfx.js';
import {feature as ragdoll} from './ragdoll.js';
import {feature as softBody} from './soft-body.js';
import {feature as destruction} from './destruction.js';
import {feature as controlRig} from './control-rig.js';
import {feature as worldPartition} from './world-partition.js';
import {feature as multiplayer} from './multiplayer.js';
import {feature as proceduralPlacement} from './procedural-placement.js';
import {feature as vr} from './vr.js';
export const features=[
  spline,
  characterMovement,
  controlRig,
  crowd,
  http,
  localFog,
  outline,
  platform,
  updates,
  packs,
  destruction,
  ragdoll,
  softBody,
  proceduralPlacement,
  rayTracing,
  splitScreen,
  testing,
  uiNavigation,
  adaptiveQuality,
  upscaling,
  vfx,
  video,
  vr,
  water,
  wind,
  worldPartition,
  multiplayer,
];
export const featureNodes=(list=features)=>list.flatMap(f=>(f.nodes||[]).map(n=>({...n,feature:f.id})));
export const featureComponents=(list=features)=>Object.fromEntries(list.flatMap(f=>Object.entries(f.components||{}).map(([type,c])=>[type,{...c,feature:f.id}])));

// Project plugins (tools/project-plugins.mjs) add features while the editor or a game runs. Their node keys and component
// types are "Plugin.name", so data that uses a plugin which is off, missing or not trusted can be told apart and kept.
// ponytail: one set per process, because one process has one project open.
let pluginFeatures=[];const watchers=[];
// watch(added,removed): both are feature lists; called now for the current plugins and again whenever they change.
export function watchPluginFeatures(watch){watchers.push(watch);if(pluginFeatures.length)watch(pluginFeatures,[]);}
export function setPluginFeatures(list){const removed=pluginFeatures;pluginFeatures=list;for(const watch of watchers)watch(list,removed);}
export const pluginOfKey=key=>/^([A-Za-z][A-Za-z0-9]{1,39})\.[A-Za-z][A-Za-z0-9_]{0,59}$/.exec(key)?.[1]||null;
export const missingPluginMessage=key=>'플러그인 "'+pluginOfKey(key)+'"이(가) 없거나 꺼져 있거나 신뢰하지 않은 상태라 "'+key+'"을(를) 쓸 수 없어요. 플러그인 창에서 확인하세요.';
