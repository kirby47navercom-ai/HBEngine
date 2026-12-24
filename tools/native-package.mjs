// Opens a built game without any Windows, canvas or audio module, so the dedicated server can use it too.
import path from 'node:path';
import {createHash} from 'node:crypto';
import {closeNativeRuntime} from './native-runtime-close.mjs';
import {openNativeContent} from './native-package-content.mjs';
import {packagedModuleError} from './packaged-module-error.mjs';
import {nativeModuleKey} from '../prototype/native-entry.js';
import {NativeHost} from './native-host.mjs';

// The package is the only file authority. No local HTTP server, DOM or browser.
export async function openNativePackage(directory){
 const content=await openNativeContent(directory),{root,project,manifest,url,resolve,readBytes,stream,locate,modulePath:confined}=content;
 const host=new NativeHost(),aot=new Map();
 for(const row of manifest.nativeModules||[]){try{aot.set(row.signature,host.registerBinary(await confined(row.binary),row.metadata));}catch(error){const failure=packagedModuleError(path.join(root,row.binary),error);await closeNativeRuntime([()=>host.close(),()=>content.close()],failure);throw failure;}}
 host.build=async(header,source,entry={})=>{const key=createHash('sha256').update(nativeModuleKey(header,source,entry)).digest('hex'),built=aot.get(key);if(!built)throw Error('미리 컴파일한 C++ 모듈이 없어요. 게임을 다시 빌드하세요.');return built;};
 let closeJob;return {content,root,project,manifest,host,url,resolve,readBytes,stream,locate,close:()=>closeJob??=closeNativeRuntime([()=>host.close(),()=>content.close()])};
}
