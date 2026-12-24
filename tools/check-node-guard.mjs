// The bundled Node must be guarded against libuv's uninitialised RtlGetVersion size, or already carry a libuv with the fix.
import assert from 'node:assert/strict';import net from 'node:net';
import {connectGuarded} from './node-guard.mjs';
const [major,minor]=process.versions.uv.split('.').map(Number),fixed=major>1||minor>=53;
if(process.platform==='win32')assert(connectGuarded||fixed,'Node '+process.version+' (libuv '+process.versions.uv+') opens connections without the guard; build the desktop first');
const server=net.createServer(socket=>socket.end('ok'));await new Promise(r=>server.listen(0,'127.0.0.1',r));
const text=await new Promise((r,j)=>{let s='';net.connect(server.address().port,'127.0.0.1').on('data',d=>s+=d).on('end',()=>r(s)).on('error',j);});server.close();assert.equal(text,'ok');
console.log(JSON.stringify({passed:true,node:process.version,uv:process.versions.uv,guarded:connectGuarded}));
