// The performance target of a level, inside an automatic test asset (.hbgametest.json `performance`) or given to a run.
import {qualityLevels} from './adaptive-quality.js';
export {qualityLevels};
export const budgetNames={frameMs:'프레임 시간(ms)',cpuMs:'CPU(ms)',gpuMs:'GPU(ms)',drawCalls:'그리기 호출',memoryMB:'메모리(MB)',videoMemoryMB:'그래픽 메모리(MB)',loadSeconds:'불러오기(초)'};
// runs: how often a measurement over budget is repeated before it counts. camera: [{at,position,target}], empty = the camera of the game.
export const performanceDefaults={targetFps:60,quality:'',resolution:[1920,1080],seconds:10,warmup:2,runs:3,budgets:{},camera:[],inputs:[],scene:'',timeoutSeconds:120};
const vector=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite),within=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b;
export function performanceError(p){
  if(!p||typeof p!=='object'||Array.isArray(p))return 'performance는 {"targetFps":60,"quality":"high","budgets":{"gpuMs":8}} 모양이에요.';
  const known=Object.keys(performanceDefaults).concat('testBlueprint'),extra=Object.keys(p).find(k=>!known.includes(k));if(extra)return 'performance에 없는 항목이에요: '+extra+'. 있는 항목: '+known.join(', ');
  if(p.targetFps!==undefined&&!within(p.targetFps,15,240))return 'targetFps는 15~240이에요.';
  if(p.quality&&!qualityLevels.includes(p.quality))return 'quality는 '+qualityLevels.join(', ')+' 중 하나이거나 빈 값(장면 설정)이에요.';
  if(p.resolution!==undefined&&!(Array.isArray(p.resolution)&&p.resolution.length===2&&p.resolution.every(Number.isInteger)&&within(p.resolution[0],320,3840)&&within(p.resolution[1],180,2160)))return 'resolution은 [320~3840, 180~2160]이에요.';
  if(p.seconds!==undefined&&!within(p.seconds,1,300))return 'seconds는 1~300초예요.';if(p.warmup!==undefined&&!within(p.warmup,0,60))return 'warmup은 0~60초예요.';
  if(p.runs!==undefined&&!(Number.isInteger(p.runs)&&within(p.runs,1,10)))return 'runs는 1~10회예요.';if(p.timeoutSeconds!==undefined&&!within(p.timeoutSeconds,10,600))return 'timeoutSeconds는 10~600초예요.';
  const budgets=p.budgets??{};if(typeof budgets!=='object'||Array.isArray(budgets))return 'budgets는 {"gpuMs":8,"drawCalls":2000} 모양이에요.';
  for(const [key,v] of Object.entries(budgets)){if(!budgetNames[key])return '없는 예산이에요: '+key+'. 있는 예산: '+Object.keys(budgetNames).join(', ');if(!(Number.isFinite(v)&&v>0))return key+' 예산은 0보다 큰 수예요.';}
  if(p.camera!==undefined&&(!Array.isArray(p.camera)||p.camera.length>500||p.camera.some((r,i)=>!vector(r?.position)||!vector(r?.target)||!within(r?.at,0,600)||i&&r.at<=p.camera[i-1].at)))return 'camera는 시간 순서의 [{"at":0,"position":[x,y,z],"target":[x,y,z]}] 목록이에요.';
  return '';
}
