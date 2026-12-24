// Requests run outside the frame; answers wait here and become events in the next step.
const limit=16,remembered=64,forbidden=new Set(['__proto__','constructor','prototype']);
const parsed=new Map();
function parse(text){text=String(text??'');if(parsed.has(text))return parsed.get(text);let entry;try{entry={value:JSON.parse(text)};}catch{entry=null;}if(parsed.size>=8)parsed.delete(parsed.keys().next().value);parsed.set(text,entry);return entry;}
export function jsonPath(path){
  const text=String(path??'').trim();if(!text)return [];const keys=text.replace(/\[\s*(\d+)\s*\]/g,'.$1').replace(/^\./,'').split('.');
  if(keys.some(k=>!k||forbidden.has(k)))throw Error('JSON 경로를 확인해 주세요. 예: scores[0].name — 받은 값: '+text);return keys;
}
export function readJson(text,path){
  const keys=jsonPath(path),root=parse(text),none=type=>({return:false,text:'',number:0,bool:false,type,count:0});if(!root)return none('invalid');let v=root.value;
  for(const k of keys){if(v===null||typeof v!=='object'||!Object.hasOwn(v,k)||Array.isArray(v)&&!/^\d+$/.test(k))return none('missing');v=v[k];}
  const type=v===null?'null':Array.isArray(v)?'array':typeof v==='boolean'?'bool':typeof v,number=type==='number'?v:type==='bool'?Number(v):type==='string'&&v.trim()&&Number.isFinite(Number(v))?Number(v):0;
  return {return:true,text:type==='string'?v:type==='null'?'':JSON.stringify(v),number,bool:type==='bool'?v:type==='number'?v!==0:v==='true',type,count:type==='array'?v.length:type==='object'?Object.keys(v).length:0};
}
export function writeJson(text,path,value,isJson){
  const keys=jsonPath(path),root=parse(text||'{}');if(!root)throw Error('JSON이 아닌 글자에는 값을 넣을 수 없어요. {} 에서 시작해 주세요.');let next=String(value??'');if(isJson){const entry=parse(next);if(!entry)throw Error('넣을 값이 JSON이 아니에요: '+next.slice(0,80));next=structuredClone(entry.value);}
  if(!keys.length)return JSON.stringify(next);const data=structuredClone(root.value);let at=data;
  keys.forEach((k,i)=>{if(at===null||typeof at!=='object'||Array.isArray(at)&&(!/^\d+$/.test(k)||Number(k)>at.length))throw Error('JSON 경로에 값을 넣을 수 없어요. 목록은 끝에 하나씩 이어서 넣어 주세요: '+path);
    if(i===keys.length-1)at[k]=next;else{if(!Object.hasOwn(at,k)||at[k]===null)at[k]=/^\d+$/.test(keys[i+1])?[]:{};at=at[k];}});
  return JSON.stringify(data);
}
export const runtime={id:'http',create({hooks}){
  let serial=0;const requests=new Map(),done=[],stopAll=()=>{for(const r of requests.values())if(r.state==='pending'){r.state='cancelled';r.abort.abort();}done.length=0;};
  const finish=(r,result)=>{if(r.state!=='pending')return;Object.assign(r,result);done.push(r);};
  return {services:{
    httpRequest(a,{binding}){
      const r={id:++serial,owner:binding.self,state:'pending',status:0,body:'',error:'',abort:new AbortController()};requests.set(r.id,r);
      if(requests.size>remembered)for(const [key,old] of requests)if(old.state!=='pending'){requests.delete(key);break;}
      try{
        if(!hooks.httpRequest)throw Error('이 실행 환경에서는 HTTP 요청을 보낼 수 없어요. Windows 네이티브 실행기에서 사용해 주세요.');
        if([...requests.values()].filter(x=>x.state==='pending').length>limit)throw Error('한 번에 보낼 수 있는 요청은 '+limit+'개예요. 앞 요청이 끝난 뒤에 보내 주세요.');
        const parsedHeaders=parse(a.headers||'{}');if(!parsedHeaders)throw Error('헤더가 JSON이 아니에요. {"이름":"값"} 모양으로 적어 주세요.');let headers=parsedHeaders.value;const body=String(a.body??'');
        if(body&&a.json!==false){if(!parse(body))throw Error('보낼 내용이 JSON이 아니에요. 글자를 그대로 보내려면 Body Is JSON을 꺼 주세요.');if(headers&&typeof headers==='object'&&!Object.keys(headers).some(k=>k.toLowerCase()==='content-type'))headers={'content-type':'application/json',...headers};}
        void Promise.resolve(hooks.httpRequest({method:String(a.method||'GET').toUpperCase(),url:String(a.url??''),headers,body,timeout:a.timeout,signal:r.abort.signal})).then(answer=>{const ok=answer.status>=200&&answer.status<300;finish(r,{state:ok?'success':'failed',status:answer.status,body:answer.body,error:ok?'':'서버가 '+answer.status+' 로 답했어요.'});},error=>finish(r,{state:'failed',error:error.message}));
      }catch(error){finish(r,{state:'failed',error:error.message});}
      return {requestId:r.id};
    },
    httpCancel(a){const r=requests.get(a.requestId);if(r?.state==='pending'){r.state='cancelled';r.abort.abort();}const waiting=done.indexOf(r);if(waiting>=0){done.splice(waiting,1);r.state='cancelled';}},
    httpResult(a){const r=requests.get(a.requestId);return r?{state:r.state,status:r.status,body:r.body,error:r.error}:{state:'unknown',status:0,body:'',error:''};},
    jsonValue(a){return readJson(a.json,a.path);},
    jsonSetValue(a){return {return:writeJson(a.json,a.path,a.value,a.isJson===true)};},
  },async step(vm){for(const r of done.splice(0))for(const binding of vm.bindings.filter(b=>b.self===r.owner))await vm.emit(binding,r.state==='success'?'onHttpSuccess':'onHttpFailed',{requestId:r.id,status:r.status,body:r.body,...(r.state==='failed'?{error:r.error}:{})});},dispose:stopAll};
}};
