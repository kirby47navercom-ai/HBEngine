// The sample games are lists of MCP tool calls (prototype/templates). A new project replays them through the same methods the
// MCP server uses, so the template and a game built by an AI client cannot drift apart.
import fs from 'node:fs/promises';
import {authoringMethods} from './mcp-authoring.mjs';
import {assetKind} from './project-service.mjs';
import {assetSuffix,createAsset} from '../prototype/asset-documents.js';
import {skyLighthouse} from '../prototype/templates/sky-lighthouse.js';
import {starRabbit} from '../prototype/templates/star-rabbit.js';
export const sampleGames={skylighthouse:{base:'3d',calls:skyLighthouse},starrabbit:{base:'2d',calls:starRabbit}};
const methodOf={scene_write:'ai.sceneWrite',blueprint_write:'ai.graphWrite',widget_write:'ai.widgetWrite',sound_write:'ai.soundWrite',patch:'ai.fileCreate'};
export async function buildSampleGame(project,calls){
  const documents=new Map(),text=async file=>fs.readFile((await project.read(file)).file,'utf8');
  const load=async file=>{if(!documents.has(file))documents.set(file,{path:file,kind:assetKind(file),data:JSON.parse(await text(file)),history:[]});return documents.get(file);};
  const change=(doc,next)=>{doc.history.push(doc.data);doc.data=next;};
  const methods=authoringMethods({project:()=>project,record:()=>({manifest:{startupScene:'Assets/Scenes/Garden.hbscene.json'}}),documents:()=>documents,load,change,text,
    editGraph:async(doc,edit,{apply=true}={})=>{const next=structuredClone(doc.data),result=edit(next);if(apply)change(doc,next);return result;},placeAsset:()=>{throw Error('예제 게임은 기본 도형과 스프라이트만 써요.');},source:doc=>doc.data});
  for(const [tool,{create,...args}] of calls)if(tool==='create_asset')await project.write(args.folder+'/'+args.name+assetSuffix[args.kind],JSON.stringify(createAsset(args.kind,args.name),null,2));
    else if(args.operations){const doc=await load(args.path),next=structuredClone(doc.data);for(const {path:key,value} of args.operations)next[key.slice(1)]=value;change(doc,next);}
    else await methods[methodOf[tool]](tool==='patch'?args:{...args,...(create?{create}:{})});
  for(const doc of documents.values())await project.write(doc.path,JSON.stringify(doc.data,null,2));
}
