import {parentPort,workerData} from 'node:worker_threads';
import {buildDenseMesh,encodeDenseMesh} from './dense-mesh-core.mjs';
try{
 let last=-1;const mesh=buildDenseMesh(workerData.source,{progress:value=>{const now=Math.floor(value*100);if(now!==last)parentPort.postMessage({progress:last=now});}});
 const bytes=encodeDenseMesh(mesh),own=new Uint8Array(bytes.length);own.set(bytes);parentPort.postMessage({bytes:own},[own.buffer]);
}catch(error){parentPort.postMessage({error:error.message});}
