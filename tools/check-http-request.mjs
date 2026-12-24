// HTTP nodes through the real runtime against a throwaway local server: events, statuses, headers, redirects, limits, cancel,
// scene end, the private address rule (also for a packaged run) and the JSON path nodes.
import assert from 'node:assert/strict';import fs from 'node:fs/promises';import http from 'node:http';import path from 'node:path';import {once} from 'node:events';
import {connect,makeNode} from '../prototype/blueprint-model.js';import {createAsset,validAsset} from '../prototype/asset-documents.js';
import {readJson,writeJson} from '../prototype/features/http-runtime.js';import {checkHttpUrl,gameHttp,httpHeaders,publicAddress} from './game-http.mjs';
import {createProject} from './project-manifest.mjs';import {runProject} from './run-project.mjs';

for(const a of ['8.8.8.8','1.1.1.1','2606:4700:4700::1111','::ffff:8.8.8.8'])assert.equal(publicAddress(a),true,a);
for(const a of ['127.0.0.1','127.9.9.9','0.0.0.0','10.1.2.3','172.31.0.1','192.168.0.1','169.254.169.254','100.64.0.1','224.0.0.1','255.255.255.255','::','::1','fe80::1','fc00::1','::ffff:127.0.0.1','::ffff:7f00:1','::127.0.0.1','64:ff9b::a00:1','2002:7f00:1::','name'])assert.equal(publicAddress(a),false,a);
for(const url of ['file:///C:/Windows/win.ini','ftp://example.com/','data:text/plain,x','C:/secret.txt','','//x','http://u:p@example.com/','http://127.0.0.1/','http://0x7f.1/','http://2130706433/','http://[::1]/','http://192.168.0.1:80/'])assert.throws(()=>checkHttpUrl(url),Error,url);
for(const h of [{Host:'x'},{'content-length':'1'},{a:'x\r\nb: y'},{'bad name':'x'},{a:{}},[]])assert.throws(()=>httpHeaders(h));
await assert.rejects(gameHttp({url:'http://localhost:9/'}),/내부 네트워크/,'a name that resolves to this PC');

const scores='{"scores":[{"name":"가나","value":12.5},{"name":"b","ok":true}],"none":null,"a.b":1}';
assert.deepEqual(readJson(scores,'scores[0].name'),{return:true,text:'가나',number:0,bool:false,type:'string',count:0});assert.equal(readJson(scores,'scores.0.value').number,12.5);assert.equal(readJson(scores,'scores').count,2);assert.equal(readJson(scores,'scores[1]').text,'{"name":"b","ok":true}');
assert.deepEqual([readJson(scores,'scores[2]').type,readJson(scores,'scores.length').type,readJson(scores,'none').type,readJson('<html>','a').type,readJson(scores,'toString').type],['missing','missing','null','invalid','missing']);assert.throws(()=>readJson(scores,'a..b'),/JSON 경로/);assert.throws(()=>readJson(scores,'__proto__.x'),/JSON 경로/);
assert.equal(writeJson('{}','list[0].name','x'),'{"list":[{"name":"x"}]}');assert.equal(writeJson('{"a":1}','a','[1,2]',true),'{"a":[1,2]}');assert.throws(()=>writeJson('[]','5','x'),/목록은 끝에/);assert.throws(()=>writeJson('{}','a','oops',true),/JSON이 아니/);
const config=createAsset('gameconfig','C');assert.equal(config.allowLocalHttp,false);assert.ok(validAsset('gameconfig',config));assert.ok(!validAsset('gameconfig',{...config,allowLocalHttp:'yes'}));{const old={...config};delete old.allowLocalHttp;assert.ok(validAsset('gameconfig',old),'older projects stay valid');}

const seen=[],open=new Set();let port,otherPort;
const handler=(request,response)=>{const chunks=[];request.on('data',c=>chunks.push(c));request.on('end',()=>{
  const entry={method:request.method,url:request.url,headers:request.headers,body:Buffer.concat(chunks).toString()};seen.push(entry);const send=(status,body='',headers={})=>{response.writeHead(status,headers);response.end(body);},url=request.url;
  if(url==='/ok')send(200,JSON.stringify({method:entry.method,echo:entry.body}));else if(url==='/missing')send(404,'none here');else if(url==='/moved')send(302,'',{location:'/ok'});else if(url==='/file')send(302,'',{location:'file:///C:/Windows/win.ini'});
  else if(url==='/loop')send(302,'',{location:'/loop'});else if(url==='/other')send(302,'',{location:'http://127.0.0.1:'+otherPort+'/ok'});else if(url==='/big')send(200,Buffer.alloc(4194305,97));else if(url==='/stream'){response.writeHead(200);const pump=()=>{while(!response.destroyed&&response.write(Buffer.alloc(65536,97)));response.once('drain',pump);};pump();}
  else if(url==='/slow'){open.add(entry);response.on('close',()=>open.delete(entry));}
});};
const server=http.createServer(handler).listen(0,'127.0.0.1'),other=http.createServer(handler).listen(0,'127.0.0.1');await Promise.all([once(server,'listening'),once(other,'listening')]);port=server.address().port;otherPort=other.address().port;const base='http://127.0.0.1:'+port;
const root=path.resolve(import.meta.dirname,'..');await fs.mkdir(path.join(root,'native/build'),{recursive:true});const work=await fs.mkdtemp(path.join(root,'native/build/http-request-'));process.env.HB_USER_DATA_DIR=path.join(work,'UserData');
try{
  const record=await createProject('Http',work,'3d'),dir=path.dirname(record.file),write=async(name,data)=>{await fs.mkdir(path.dirname(path.join(dir,name)),{recursive:true});await fs.writeFile(path.join(dir,name),JSON.stringify(data));};
  // The object prints what its events receive: "ok <status> <body>" and "bad <status> <error>".
  const file=path.join(dir,record.manifest.startupBlueprint),graph=JSON.parse(await fs.readFile(file,'utf8')),add=(key,values={})=>{const n=makeNode(key);n.inputValues={...n.inputValues,...values};graph.nodes.push(n);return n;},wire=(a,ap,b,bp)=>{const r=connect(graph,{node:a.id,pin:ap},{node:b.id,pin:bp});assert.ok(r.ok,a.key+'.'+ap+' '+r.reason);};
  for(const [event,label,text] of [['onHttpSuccess','ok','body'],['onHttpFailed','bad','error']]){const e=add(event),a=add('print',{message:label}),b=add('print'),c=add('print'),s=add('intToString');wire(e,'then',a,'exec');wire(a,'then',b,'exec');wire(b,'then',c,'exec');wire(e,'status',s,'value');wire(s,'return',b,'message');wire(e,text,c,'message');}
  await fs.writeFile(file,JSON.stringify(graph));
  const configFile='Assets/Settings/GS_Net.hbgameconfig.json',sceneFile=path.join(dir,record.manifest.startupScene),scene=JSON.parse(await fs.readFile(sceneFile,'utf8')),owner=scene.objects[0];owner.blueprintAsset=record.manifest.startupBlueprint;scene.runtime={...scene.runtime,gameConfig:configFile};await fs.writeFile(sceneFile,JSON.stringify(scene));

  const run=async(allowLocalHttp,options,body)=>{await write(configFile,{...config,autoSpawnPlayer:false,allowLocalHttp});let logs=[],slowest=0,frames=0,finished=false,failure;const b={self:owner.id,root:{components:[]}};
    let vm,op;const send=(url,extra={})=>op('httpRequest',{method:'GET',url:base+url,headers:'{}',body:'',json:true,timeout:5,...extra},b,vm).then(r=>r.requestId),result=id=>op('httpResult',{requestId:id},b,vm);
    const settle=async id=>{for(let i=0;i<2000;i++){const r=await result(id);if(r.state!=='pending'){await wait(2);const l=logs;logs=[];return {...r,logs:l};}await wait(1);}throw Error('request never finished');};let waiting=[];const wait=n=>new Promise(resolve=>waiting.push({at:frames+n,resolve}));
    let last;await runProject(record.file,{frames:4000,...options,interactive:false,onLog:l=>logs.push(String(l?.text??l)),beforeFrame:async(frame,runtime,services)=>{vm=runtime;op=services.operation;frames=frame;if(last&&frame>5)slowest=Math.max(slowest,performance.now()-last);
      if(frame===5){logs=[];void body({send,settle,result,op:(k,a)=>op(k,a,b,vm),wait}).then(()=>finished=true,e=>{failure=e;finished=true;});}for(const w of waiting.filter(w=>w.at<=frame)){waiting.splice(waiting.indexOf(w),1);w.resolve();}await new Promise(r=>setTimeout(r,2));last=performance.now();if(finished)return {stop:true};}}).catch(e=>{if(!failure)throw e;});
    if(failure)throw failure;assert.ok(finished,'steps finished');return slowest;};

  let left;const slowest=await run(true,{},async({send,settle,result,op,wait})=>{
    let r=await settle(await send('/ok'));assert.equal(r.state,'success');assert.equal(r.status,200);assert.deepEqual(r.logs,['ok','200','{"method":"GET","echo":""}']);assert.equal(seen.at(-1).headers['user-agent'],'HBEngine-Game');
    for(const method of ['post','PUT','DELETE']){r=await settle(await send('/ok',{method,body:'{"점수":3}',headers:'{"Authorization":"Bearer k"}'}));assert.equal(r.status,200,r.error);const s=seen.at(-1);assert.deepEqual([s.method,s.body,s.headers['content-type'],s.headers.authorization],[method.toUpperCase(),'{"점수":3}','application/json','Bearer k']);}
    r=await settle(await send('/ok',{method:'POST',body:'plain',json:false}));assert.equal(seen.at(-1).body,'plain');assert.equal(seen.at(-1).headers['content-type'],undefined);
    r=await settle(await send('/missing'));assert.deepEqual([r.state,r.status,r.body],['failed',404,'none here']);assert.deepEqual(r.logs.slice(0,2),['bad','404']);
    r=await settle(await send('/moved',{method:'POST',body:'{}'}));assert.equal(JSON.parse(r.body).method,'GET','303-style redirect');
    r=await settle(await send('/other',{headers:'{"X-Key":"secret"}'}));assert.equal(r.status,200);assert.equal(seen.at(-1).headers['x-key'],undefined,'another server never gets the headers');
    for(const [url,extra,message] of [['/file',{},/http와 https/],['/loop',{},/너무 여러 번/],['/big',{},/4MB/],['/stream',{},/4MB/],['/slow',{timeout:.2},/제한 시간/],['/ok',{timeout:0},/0\.1–120/],['/ok',{method:'PATCH'},/GET, POST/],['/ok',{body:'oops'},/JSON이 아니/],['/ok',{headers:'nope'},/헤더가 JSON/],['/ok',{headers:'{"Host":"x"}'},/바꿀 수 없어요/],['/ok',{method:'POST',body:'a'.repeat(1048577),json:false},/1MB/],['/ok',{url:'file:///C:/Windows/win.ini'},/http와 https/],['/ok',{url:'http://127.0.0.1:1/'},/연결하지 못했/]]){
      r=await settle(await send(url,extra));assert.equal(r.state,'failed',url);assert.match(r.error,message);assert.equal(r.status,0);assert.equal(r.body,'');assert.deepEqual(r.logs,['bad','0',r.error]);}
    const cancelled=await send('/slow');while(!open.size)await wait(1);await op('httpCancel',{requestId:cancelled});r=await settle(cancelled);assert.equal(r.state,'cancelled');assert.deepEqual(r.logs,[],'no event after a cancel');while(open.size)await wait(1);
    await send('/slow',{timeout:60});while(!open.size)await wait(1);await op('reloadScene',{});while(open.size)await wait(1);r=await settle(await send('/ok'));assert.deepEqual(r.logs.slice(-3,-1),['ok','200'],'a scene change cancels the old request; the new scene starts fresh');
    const many=[];for(let i=0;i<17;i++)many.push(await send('/slow',{timeout:60}));assert.match((await result(many[16])).error,/16개/);assert.equal((await result(999)).state,'unknown');while(open.size<16)await wait(1);left=open.size;
  });
  assert.equal(left,16);for(let i=0;open.size&&i<100;i++)await new Promise(r=>setTimeout(r,20));assert.equal(open.size,0,'the end of the run cancels what is open');
  const count=seen.length;
  await run(false,{},async({send,settle})=>{const r=await settle(await send('/ok'));assert.match(r.error,/내부 네트워크/);const name=await settle(await send('/ok',{url:'http://localhost:'+port+'/ok'}));assert.match(name.error,/내부 네트워크/);});
  await run(true,{developerRun:false},async({send,settle})=>{assert.match((await settle(await send('/ok'))).error,/내부 네트워크/,'a packaged game ignores the setting');});
  assert.equal(seen.length,count,'refused requests never reach the server');
  console.log(JSON.stringify({passed:true,requests:count,slowestFrameMs:Math.round(slowest)}));
}finally{server.closeAllConnections();other.closeAllConnections();server.close();other.close();await fs.rm(work,{recursive:true,force:true});}
