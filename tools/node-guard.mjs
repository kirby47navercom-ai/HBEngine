// Node on Windows can die (0xC0000409) while opening a TCP connection; native/desktop/NodeGuard.cpp says why and prevents it.
// Every module that opens connections in a game imports this first. Without the module (other systems, no build yet) nothing changes.
import fs from 'node:fs';import {fileURLToPath} from 'node:url';
export const nodeGuardName='runtime/HBNodeGuard.node';
let guarded=false;
if(process.platform==='win32')for(const base of ['../','../dist/HBEngineNative/']){
  const file=fileURLToPath(new URL(base+nodeGuardName,import.meta.url));if(!fs.existsSync(file))continue;
  try{const module={exports:{}};process.dlopen(module,file);guarded=module.exports.guarded===1;}catch(error){console.warn('Node 보호 모듈을 싣지 못했어요: '+error.message);}break;
}
export const connectGuarded=guarded;
