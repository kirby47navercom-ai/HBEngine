// One editor script inside its own thread (tools/editor-scripts.mjs starts it). A thread keeps a slow or endless script from
// stopping the editor and lets it be cancelled; it is not a sandbox, which is why scripts need the person's approval.
import {parentPort,workerData} from 'node:worker_threads';
const {url,args}=workerData,waiting=new Map();let serial=0;
parentPort.on('message',({id,ok,value,error,code})=>{const job=waiting.get(id);waiting.delete(id);if(ok)job.resolve(value);else job.reject(Object.assign(Error(error),{code}));});
const call=(method,params={})=>new Promise((resolve,reject)=>{waiting.set(++serial,{resolve,reject});parentPort.postMessage({id:serial,method,params:JSON.parse(JSON.stringify(params))});});
const print=(...values)=>parentPort.postMessage({log:values.map(v=>typeof v==='string'?v:v instanceof Error?v.stack:JSON.stringify(v)).join(' ')});
console.log=console.info=console.warn=console.error=print;
const hb={
  args,call,log:print,
  progress:(done,total,text='')=>parentPort.postMessage({progress:{done,total,text}}),
  // The document as it is now, unsaved edits included: JSON data, or text for C++ and other source files.
  read:async path=>(await call('document.read',{path})).data,
  // change(data) edits the copy it gets, or returns the new content (needed for text). Resolves to true when something changed.
  async edit(path,change){
    for(let turn=0;;turn++){const doc=await call('document.read',{path}),next=structuredClone(doc.data),result=await change(next);
      try{return await call('document.write',{path,revision:doc.revision,data:result===undefined?next:result});}catch(error){if(error.code!=='REVISION_CONFLICT'||turn>=4)throw error;}}
  },
};
try{const module=await import(url);if(typeof module.default!=='function')throw Error('스크립트는 export default async function(hb){…} 형식이어야 해요.');
  const value=await module.default(hb);parentPort.postMessage({done:true,value:value===undefined?null:JSON.parse(JSON.stringify(value))});}
catch(error){parentPort.postMessage({done:true,error:error?.message||String(error),stack:error?.stack||''});}
