// Feature registry (definitions). One file per feature keeps parallel work apart and gives AI tools one place to read:
//   prototype/features/<id>.js          export const feature={id,title,ai,components:{Type:{label,group,icon,ai,properties}},nodes:[...]}
//   prototype/features/<id>-runtime.js  export const runtime={id,create(host){return {services:{nodeKey(args,context){...}},step(vm,delta,rawDelta){},dispose(){}}}}
// `ai` is one plain English sentence: what it does, units, and what it needs. It is shown to AI clients through MCP.
// Add one import and one list entry here and in ./runtime.js; nodes, components, palettes, packaging and MCP follow.
import {feature as video} from './video.js';
import {feature as spline} from './spline.js';
import {feature as characterMovement} from './character-movement.js';
import {feature as uiNavigation} from './ui-navigation.js';
import {feature as splitScreen} from './split-screen.js';
import {feature as outline} from './outline.js';
import {feature as http} from './http.js';
import {feature as testing} from './testing.js';
export const features=[
  spline,
  characterMovement,
  http,
  outline,
  splitScreen,
  testing,
  uiNavigation,
  video,
];
export const featureNodes=()=>features.flatMap(f=>(f.nodes||[]).map(n=>({...n,feature:f.id})));
export const featureComponents=()=>Object.fromEntries(features.flatMap(f=>Object.entries(f.components||{}).map(([type,c])=>[type,{...c,feature:f.id}])));
