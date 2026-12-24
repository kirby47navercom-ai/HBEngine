// C++ crashes name the function, file and line of the project's own source; compile errors and warnings are structured.
import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';
import {retainTestEvidence,pruneTestArtifacts} from './test-artifacts.mjs';import {parseNativeDiagnostics,nativeSourceName} from './native-diagnostics.mjs';import {nativeLineDirective} from './native-project.mjs';
// Plugin C++ lives in another folder than its project path: the debugger needs the real one, messages the project one.
assert.equal(nativeLineDirective('C:/G','Source/Plugins/Spin/A.cpp'),'#line 1 "C:/G/Plugins/Spin/Source/A.cpp"\n');assert.deepEqual(nativeSourceName('C:\\G\\Plugins\\Spin\\Source\\A.cpp','C:/G'),{file:'Source/Plugins/Spin/A.cpp',project:true});
await fs.mkdir('native/build',{recursive:true});
const work=await fs.mkdtemp(path.resolve('native/build/cpp-crash-')),project=path.join(work,'내 게임');process.env.HB_USER_DATA_DIR=path.join(work,'user');retainTestEvidence(work);
const {NativeHost}=await import('./native-host.mjs'),host=new NativeHost();
const header=`#include <HBEngine/Game.hpp>
HB_CLASS()
class Crash : public hb::Actor {public:
  HB_FUNCTION() static int Read(int seed);
  HB_FUNCTION() static int Deep(int seed);
  HB_FUNCTION() static int Throw(int seed);
  HB_FUNCTION() static int Assert(int seed);
  HB_FUNCTION() static int Fine(int seed);
};`;
const source=`#include <cassert>
#include <stdexcept>
static int Inner(int* where){
  return *where; // line 4
}
int Crash::Read(int seed){int* bad=reinterpret_cast<int*>(std::intptr_t(seed));return Inner(bad)+1;}
volatile int sink=0;
int Crash::Deep(int seed){volatile char room[4096];room[seed&7]=1;sink=sink+room[0];return Deep(seed+1)+sink;} // line 8
static void Boom() noexcept {throw std::runtime_error("door has no key");} // line 9
int Crash::Throw(int seed){Boom();return seed;}
int Crash::Assert(int seed){assert(seed==1&&"seed must be one");return seed;} // line 11
int Crash::Fine(int seed){int unused;return seed+1;} // line 12
`;
try{
  const built=await host.build(header,source,{headerPath:'Source/Crash.h',sourcePath:'Source/Crash.cpp',sourceRoot:project,files:[{path:'Source/Crash.h',content:header},{path:'Source/Crash.cpp',content:source}]});
  assert(built.warnings.some(w=>w.file==='Source/Crash.cpp'&&w.line===12&&/unused/.test(w.message)),JSON.stringify(built.warnings));
  const call=(name,seed=0)=>host.call(built.token,{key:'nativeCall',nativeId:'Crash.'+name,args:{seed},objects:[]}),crash=name=>call(name).then(()=>assert.fail('no crash: '+name),error=>{console.log(error.message);assert(error.nativeCrash,error.stack);return error.nativeCrash;});
  const read=await crash('Read');assert.match(read.function,/^Inner/);assert.equal(read.file,'Source/Crash.cpp');assert.equal(read.line,4);assert.match(read.reason,/메모리 접근 위반.*읽기/);assert(read.stack.some(f=>f.function==='Crash::Read(int)'&&f.line===6),JSON.stringify(read.stack));
  assert.equal((await call('Fine',41)).outputs.result,42);// the next call starts a new worker
  const deep=await crash('Deep');assert.match(deep.reason,/스택 넘침/);assert.match(deep.function,/Crash::Deep/);assert.equal(deep.line,8);
  const thrown=await crash('Throw');assert.match(thrown.reason,/door has no key/);assert(thrown.stack.some(f=>/Boom/.test(f.function)&&f.line===9),JSON.stringify(thrown.stack));
  const failed=await crash('Assert');assert.match(failed.reason,/abort|assert/);assert(failed.stack.some(f=>/Crash::Assert/.test(f.function)&&f.line===11),JSON.stringify(failed.stack));
  // Every broken file is reported, with project paths and the person's own line numbers.
  const files=[{path:'Source/Crash.h',content:header},{path:'Source/Crash.cpp',content:source.replace('return seed+1;','return sed+1;')},{path:'Source/Other.cpp',content:'int other(){\n  return "text";\n}\n'}];
  const broken=await host.build(header,files[1].content,{headerPath:'Source/Crash.h',sourcePath:'Source/Crash.cpp',sourceRoot:project,files}).then(()=>assert.fail('built'),error=>error.diagnostics);
  const errors=broken.filter(row=>row.severity==='error').map(row=>row.file+':'+row.line).sort();assert.deepEqual(errors,['Source/Crash.cpp:12','Source/Other.cpp:2'],JSON.stringify(broken));
  const unlinked=source.replace(/^int Crash::Fine.*$/m,''),missing=await host.build(header,unlinked,{headerPath:'Source/Crash.h',sourcePath:'Source/Crash.cpp',sourceRoot:project,files:[{path:'Source/Crash.h',content:header},{path:'Source/Crash.cpp',content:unlinked}]}).then(()=>assert.fail('linked'),error=>error.diagnostics||[{message:error.message}]);
  assert(missing.some(row=>/undefined reference to .*Crash::Fine/.test(row.message)),JSON.stringify(missing));
  const template=parseNativeDiagnostics("C:/msys64/ucrt64/include/c++/16/vector:1:2:   required from here\nC:\\game\\Source\\A.cpp:7:3:   required from here\nC:/msys64/include/x.h:9:1: error: static assertion failed\n",{sourceRoot:'C:/game'});assert.equal(template[0].file+':'+template[0].line,'Source/A.cpp:7');
  console.log(JSON.stringify({passed:true,crashes:{read:read.function+' '+read.file+':'+read.line,overflow:deep.line,exception:thrown.reason,assert:failed.line},compileErrors:errors,linkError:missing[0].message.slice(0,80),warnings:built.warnings.length}));
}finally{await host.close();await pruneTestArtifacts(work).catch(()=>{});}
process.exit(0);
