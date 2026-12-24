// GCC output -> rows an editor or AI can use, and worker crash addresses -> C++ function, file and line.
import fs from 'node:fs/promises';
import path from 'node:path';
import {existsSync} from 'node:fs';
import {execFile} from 'node:child_process';

const slash=text=>text.replaceAll('\\','/').replace(/\/{2,}/g,'/');
// Project files come back as "Source/Door.cpp"; engine headers and generated code keep a short outside name.
export function nativeSourceName(file,sourceRoot=''){
  const name=slash(file),root=sourceRoot&&slash(sourceRoot).replace(/\/$/,'')+'/';
  if(root&&name.toLowerCase().startsWith(root.toLowerCase()))return {file:name.slice(root.length).replace(/^Plugins\/([^/]+)\/Source\//,'Source/Plugins/$1/'),project:true};
  const copied=/(?:^|\/)(?:compile-[^/]+|scan-[^/]+)\/(Source\/.*)$/.exec(name);if(copied)return {file:copied[1],project:true};
  if(/^Source\//.test(name))return {file:name,project:true};
  return {file:name.replace(/^.*\/(HBEngine\/[^/]+)$/,'$1').replace(/^.*\/(compile-[^/]+)\//,''),project:false};
}
export function parseNativeDiagnostics(text,{sourceRoot=''}={}){
  const rows=[],seen=new Set(),add=(severity,file,line,column,message)=>{
    const where=file?nativeSourceName(file,sourceRoot):{file:'',project:false},key=[severity,where.file,line,message].join('\0');if(seen.has(key))return rows.at(-1);seen.add(key);
    const row={severity,file:where.file,line:Number(line)||0,...(column?{column:Number(column)}:{}),message:message.trim(),project:where.project};rows.push(row);return row;};
  let from=null; // "C:/game/Source/Door.cpp:12:5:   required from here" precedes an error reported inside a library header
  for(const raw of String(text||'').split(/\r?\n/)){
    let m=/^(.+?):(\d+)(?::(\d+))?:\s+(fatal error|error|warning):\s*(.+)$/.exec(raw);
    if(m){const row=add(m[4]==='warning'?'warning':'error',m[1],m[2],m[3],m[5]);if(!row.project&&from){Object.assign(row,{inside:row.file,...from,project:true});}from=null;continue;}
    m=/^(.+?):(\d+)(?::(\d+))?:\s+(?:required from here|\s*required from|\s*recursively required)/.exec(raw);
    if(m){const where=nativeSourceName(m[1],sourceRoot);if(where.project)from={file:where.file,line:Number(m[2]),...(m[3]?{column:Number(m[3])}:{})};continue;}
    m=/^(.+?):(\d+)(?::(\d+))?:\s+note:\s*(.+)$/.exec(raw);
    if(m&&rows.length){const where=nativeSourceName(m[1],sourceRoot),row=rows.at(-1);if(where.project){if(!row.project)Object.assign(row,{inside:row.file,file:where.file,line:Number(m[2]),project:true});else if((row.notes??=[]).length<5)row.notes.push(where.file+':'+m[2]+': '+m[4].trim());}continue;}
    m=/^(?:.*?\.exe:\s*)?(?:.*?\.o:)?(.*?):?(?:\((?:\.text|\.rdata|\.data)[^)]*\)|:(\d+)):\s*((?:undefined reference|multiple definition).+)$/.exec(raw);
    if(m){add('error',m[1].trim(),m[2]||0,null,m[3]);continue;}
  }
  return rows.map(({project,...row})=>row);
}
export const nativeDiagnosticText=row=>(row.file?row.file+(row.line?':'+row.line:'')+': ':'')+(row.severity==='warning'?'경고: ':'')+row.message;

const codes={0xC0000005:'메모리 접근 위반',0xC00000FD:'스택 넘침(끝나지 않는 재귀)',0xC0000094:'정수를 0으로 나눔',0xC0000096:'허용되지 않는 명령',0xC000001D:'잘못된 명령',0xC0000374:'힙 손상',0xC0000409:'스택 버퍼 넘침',0x80000003:'중단점(__debugbreak)'};
export function nativeCrashReason(crash,exitCode){
  if(crash?.kind==='terminate')return '처리하지 않은 C++ 예외'+(crash.message?': '+crash.message:'');
  if(crash?.kind==='abort')return 'abort 또는 assert 실패';
  const code=(crash?.code??exitCode)>>>0,name=codes[code]||'예외';
  const access=crash?.access?' · '+crash.address+' '+({read:'읽기',write:'쓰기',execute:'실행'}[crash.access]||''):'';
  return name+' 0x'+code.toString(16).toUpperCase().padStart(8,'0')+access;
}
async function imageBase(binary){const file=await fs.open(binary);try{const head=Buffer.alloc(1024);await file.read(head,0,1024,0);const pe=head.readUInt32LE(0x3c);return head.readBigUInt64LE(pe+24+24);}finally{await file.close();}}
// Offsets from the module's image base, innermost call first. addr2line ships next to the compiler that built the module.
export async function nativeStack(binary,offsets,{compiler,env,sourceRoot=''}={}){
  const tool=path.join(path.dirname(compiler||''),'addr2line'+(process.platform==='win32'?'.exe':''));
  if(!offsets?.length||!compiler||!existsSync(tool))return [];
  const base=await imageBase(binary),args=['-a','-f','-C','-i','-e',path.basename(binary),...offsets.map(offset=>'0x'+(base+BigInt(offset)).toString(16))];
  const text=await new Promise(resolve=>execFile(tool,args,{cwd:path.dirname(binary),env,windowsHide:true,timeout:20000,maxBuffer:4194304,encoding:'utf8'},(error,out)=>resolve(error?'':out)));
  const lines=text.split(/\r?\n/),stack=[];
  for(let i=0;i<lines.length;i++){
    if(!lines[i]||/^0x[0-9a-f]+$/i.test(lines[i]))continue;const name=lines[i],at=/^(.*):(\d+|\?)(?: \(discriminator \d+\))?$/.exec(lines[++i]||'');
    if(!at||name==='??')continue;const where=at[1]==='??'?{file:'',project:false}:nativeSourceName(at[1],sourceRoot);
    // Generated wrappers and the worker loop say nothing about the game's own code.
    if(/^\(anonymous namespace\)::HB_|^main$|^__tmainCRTStartup$|^mainCRTStartup$|worker_host::/.test(name)||/worker\.cpp$/.test(at[1]))continue;
    stack.push({function:name.replaceAll('(anonymous namespace)::',''),...(where.file?{file:where.file,line:Number(at[2])||0}:{}),...(where.project?{game:true}:{})});
  }
  return stack;
}
export async function nativeCrashError({binary,exitCode,crash,output='',compiler,env,sourceRoot}){
  const stack=crash?await nativeStack(binary,crash.frames,{compiler,env,sourceRoot}).catch(()=>[]):[],own=stack.find(frame=>frame.game)||stack[0];
  // assert() prints "file:line: function: Assertion …" or "Assertion failed: …, file X, line N" before it aborts.
  const said=output.trim().split(/\r?\n/).slice(-3).join(' ').replace(/, file .+, line \d+$/,'').slice(0,500);
  const reason=nativeCrashReason(crash,exitCode)+(crash?.kind==='abort'&&said?' · '+said:''),where=own?own.function+(own.file?' ('+own.file+':'+own.line+')':''):'';
  const error=Error('C++ 크래시: '+reason+(where?' — '+where:'. 함수와 줄은 디버그 정보가 있는 빌드(편집기 플레이)에서 확인하세요.'));
  error.nativeCrash={reason,exitCode,...(own?{function:own.function,...(own.file?{file:own.file,line:own.line}:{})}:{}),stack:stack.map(({game,...frame})=>frame)};
  // The play log prints the C++ calls instead of engine JavaScript.
  if(stack.length)error.stack='Error: '+error.message+stack.slice(0,24).map(frame=>'\n    at '+frame.function+(frame.file?' ('+frame.file+':'+frame.line+')':'')).join('');
  return error;
}
