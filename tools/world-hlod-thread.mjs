import {parentPort,workerData} from 'node:worker_threads';
import {hlodThreadMain} from './world-hlod.mjs';
console.log=(...values)=>console.error(...values);
try{await hlodThreadMain(workerData,message=>parentPort.postMessage(message));}catch(error){parentPort.postMessage({error:error.stack||error.message});}
