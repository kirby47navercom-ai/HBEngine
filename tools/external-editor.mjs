import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {blueprintClasses,derivesFrom} from '../prototype/class-types.js';
const exec=promisify(execFile),exists=async p=>!!p&&await fs.access(p).then(()=>true,()=>false);
export async function findEditor(prefer){
  if(process.platform==='win32'){
    const code=async()=>{for(const base of [process.env.LOCALAPPDATA,process.env.ProgramFiles]){if(!base)continue;for(const suffix of ['Programs/Microsoft VS Code/Code.exe','Microsoft VS Code/Code.exe']){const file=path.join(base,suffix);if(await exists(file))return {name:'Visual Studio Code',file,kind:'vscode'};}}return null;};
    if(prefer==='vscode'){const found=await code();if(found)return found;}
    const vswhere=path.join(process.env['ProgramFiles(x86)']||'C:/Program Files (x86)','Microsoft Visual Studio/Installer/vswhere.exe');
    if(await exists(vswhere)){try{const {stdout}=await exec(vswhere,['-latest','-products','*','-find','Common7/IDE/devenv.exe'],{windowsHide:true});const file=stdout.trim().split(/\r?\n/)[0];if(await exists(file))return {name:'Visual Studio',file,kind:'visualstudio'};}catch{}}
    return code();
  }
  return null;
}
export async function openExternal(project,relative){
  if(!/\.(h|hpp|cpp|c|hlsl|glsl)$/i.test(relative))throw Error('외부 편집기는 소스 파일만 열 수 있어요.');
  const {file}=await project.read(relative),editor=await findEditor();if(!editor)throw Error('Visual Studio 또는 Visual Studio Code를 설치한 뒤 다시 여세요.');
  const args=editor.kind==='visualstudio'?['/Edit',file]:['--reuse-window',project.root,'--goto',file];
  // Explicit user action opens an interactive IDE. Never run shell text from an asset path.
  await new Promise((resolve,reject)=>{const child=spawn(editor.file,args,{shell:false,detached:true,stdio:'ignore',windowsHide:false});child.once('error',reject);child.once('spawn',()=>{child.unref();resolve();});});return {editor:editor.name,path:relative};
}
// Opens the engine's debugger workspace (tools/cpp-project.mjs). Visual Studio cannot read the modules' debug information.
export async function openDebugWorkspace(project,workspace,relative){
  const editor=await findEditor('vscode');if(editor?.kind!=='vscode')throw Error('C++ 디버깅에는 Visual Studio Code가 필요해요. 설치한 뒤 다시 여세요. 만든 작업 영역: '+workspace);
  const args=[workspace,...(relative?['--goto',(await project.read(relative)).file]:[])];
  await new Promise((resolve,reject)=>{const child=spawn(editor.file,args,{shell:false,detached:true,stdio:'ignore',windowsHide:false});child.once('error',reject);child.once('spawn',()=>{child.unref();resolve();});});return {editor:editor.name};
}
export async function createCppClass(project,folder,name,parent='Actor',{tick=false}={}){project.assertWritable?.();
  if(!/^[A-Za-z_][A-Za-z0-9_]{0,79}$/.test(name)||!blueprintClasses[parent])throw Error('C++ 클래스 이름 또는 부모 클래스 오류');
  if(typeof tick!=='boolean'||tick&&!derivesFrom(parent,'Actor'))throw Error('자동 Tick은 액터 파생 클래스에 사용하세요.');
  const header=(folder?folder+'/':'')+name+'.h',source=(folder?folder+'/':'')+name+'.cpp';
  const h=await project.resolve(header,true),cpp=await project.resolve(source,true);
  if(await exists(h)||await exists(cpp))throw Error('같은 이름의 C++ 파일이 이미 있어요.');
  const autoStart=derivesFrom(parent,'Actor'),code=`#pragma once\n#include <HBEngine/Game.hpp>\n\nHB_CLASS(Blueprintable)\nclass ${name} : public hb::${parent} {\npublic:\n    HB_PROPERTY(EditAnywhere, BlueprintReadWrite)\n    float Speed = 5.0f;\n\n    HB_FUNCTION(BlueprintCallable, Category="Gameplay"${autoStart?', Lifecycle="beginPlay"':''})\n    void Start();\n${tick?'\n    HB_FUNCTION(BlueprintCallable, Category="Gameplay", Lifecycle="tick")\n    void Tick(float delta);\n':''}};\n`;
  await fs.mkdir(path.dirname(h),{recursive:true});await fs.writeFile(h,code,{flag:'wx'});
  try{await fs.writeFile(cpp,`#include "${name}.h"\n\nvoid ${name}::Start() {\n}\n${tick?'\nvoid '+name+'::Tick(float delta) {\n    (void)delta;\n}\n':''}`,{flag:'wx'});}catch(error){await fs.unlink(h);throw error;}
  await project.list();return {path:header,source,name:name+'.h',kind:'code'};
}
