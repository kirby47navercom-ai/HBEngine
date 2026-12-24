// Content packs (DLC) of a packaged game: DLC/<id>/ next to the game or in its save folder, with pack.json (signed),
// pack.sig and pack.hbdata. A pack adds assets under its own names; it never replaces a file of the game and carries no
// programs. Mods are the same folders without a signature under Mods/<id>/: they are only listed when the developer
// allowed them in the distribution settings, and are never connected by themselves, only by a node.
import fs from 'node:fs/promises';
import path from 'node:path';
import {verify} from 'node:crypto';
import {fileInfo,publicKeyOf} from './content-patch.mjs';
import {compareVersions,validPackId,validVersion} from '../prototype/distribution-settings.js';
const digestOK=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s),text=(v,max)=>typeof v==='string'&&v.length<=max;
function packProblem(p,id){return p?.type!=='hbpack'||p.version!==1||p.id!==id||typeof p.game!=='string'||!text(p.title,400)||!validVersion(p.packVersion)||!validVersion(p.minGame)||p.maxGame!==''&&!validVersion(p.maxGame)||!digestOK(p.sha256)||!Number.isSafeInteger(p.bytes)||p.bytes<1||!text(p.folder,400)||!Array.isArray(p.natives)||!p.natives.every(digestOK)||!Array.isArray(p.entries)||!p.entries.length||p.entries.length>200000||p.entries.some(e=>!text(e?.path,2000)||!text(e.name,400)||!text(e.kind,60))?'팩 정보 형식이 올바르지 않아요.':'';}
export async function openContentPacks({root,manifest,content,stateDirectory='',owned=()=>({owned:true,reason:''}),log=()=>{}}){
  const settings=manifest.distributionSettings,version=manifest.gameVersion||'0.1.0',natives=new Set((manifest.nativeModules||[]).map(n=>n.signature)),packs=new Map(),changed=new Set();
  const small=async(file,limit)=>{const stat=await fs.lstat(file);if(!stat.isFile()||stat.size>limit)throw Error('팩 파일 크기를 확인하세요: '+path.basename(file));return fs.readFile(file);};
  const read=async(folder,id,mod)=>{const row={id,title:id,version:'',state:'invalid',reason:'',mod,folder,info:null};try{
    if((await fs.lstat(folder)).isSymbolicLink())throw Error('링크 폴더는 콘텐츠 팩으로 쓰지 않아요.');
    const raw=await small(path.join(folder,'pack.json'),64*1024*1024),signature=await small(path.join(folder,'pack.sig'),4096).catch(()=>null);
    if(!mod){if(!signature)throw Error('서명이 없는 팩이에요. 개발자가 만든 팩만 연결할 수 있어요.');if(!verify(null,raw,publicKeyOf(settings.update.publicKey),Buffer.from(signature.toString('latin1').trim(),'base64')))throw Error('팩의 서명이 이 게임의 키와 맞지 않아요.');}
    const info=JSON.parse(raw),problem=packProblem(info,id);if(problem)throw Error(problem);Object.assign(row,{info,title:info.title||id,version:info.packVersion});
    if(info.game!==manifest.id)throw Error('다른 게임의 콘텐츠 팩이에요.');row.state='incompatible';
    if(compareVersions(version,info.minGame)<0)throw Error('게임 버전 '+info.minGame+' 이상이 필요해요. 지금은 '+version+'이에요. 게임을 업데이트해 주세요.');if(info.maxGame&&compareVersions(version,info.maxGame)>0)throw Error('이 팩은 게임 버전 '+info.maxGame+'까지만 지원해요. 지금은 '+version+'이에요. 팩을 업데이트해 주세요.');
    if(info.natives.some(n=>!natives.has(n)))throw Error('이 팩이 쓰는 C++ 클래스가 이 게임 버전에 없어요. 게임을 업데이트해 주세요.');row.state='installed';
  }catch(error){row.reason=error.message;log('콘텐츠 팩 '+id+': '+error.message);}return row;};
  const scan=async()=>{
    const next=new Map([...packs].filter(([,row])=>row.state==='mounted'));
    if(settings)for(const [folder,mod] of [[path.join(root,'DLC'),false],...(stateDirectory?[[path.join(stateDirectory,'DLC'),false]]:[]),...(settings.allowUnsignedPacks?[[path.join(root,'Mods'),true],...(stateDirectory?[[path.join(stateDirectory,'Mods'),true]]:[])]:[])])for(const e of await fs.readdir(folder,{withFileTypes:true}).catch(()=>[]))if(e.isDirectory()&&validPackId(e.name)&&!next.has(e.name))next.set(e.name,await read(path.join(folder,e.name),e.name,mod));
    // Packs the game knows by name stay in the list when they are not here.
    for(const p of settings?.packs||[])if(!next.has(p.id))next.set(p.id,{id:p.id,title:p.title||p.id,version:'',state:'missing',reason:'설치되어 있지 않아요.',mod:false,info:null});
    packs.clear();for(const [id,row] of next)packs.set(id,row);
  };
  let queue=Promise.resolve();const inOrder=run=>{const result=queue.then(run);queue=result.catch(()=>{});return result;}; // one change of the pack list at a time
  const api={
    ids:()=>[...packs.keys()],info(id){const p=packs.get(id);return p?{title:p.title,version:p.version,state:p.state,reason:p.reason,mod:p.mod}:{title:'',version:'',state:'missing',reason:'없는 콘텐츠 팩이에요: '+id,mod:false};},
    installed:id=>['installed','mounted'].includes(packs.get(id)?.state),
    mount:id=>inOrder(async()=>{let p=packs.get(id);if(p?.state==='mounted')return false;await scan();p=packs.get(id);if(!p)throw Error('없는 콘텐츠 팩이에요: '+id);if(p.state!=='installed')throw Error(p.reason);
      const right=owned(id);if(!right.owned&&!p.mod)throw Error(right.reason||'가지고 있지 않은 DLC예요.');
      // ponytail: the whole file is hashed at every mount (about a second per GB); remember size and time if packs get huge.
      const file=path.join(p.folder,'pack.hbdata'),found=await fileInfo(file);try{if(!found)throw Error('팩의 데이터 파일이 없어요. 팩을 다시 설치해 주세요.');if(found.hash!==p.info.sha256||found.size!==p.info.bytes)throw Error('팩의 데이터 파일이 바뀌었거나 손상됐어요. 팩을 다시 설치해 주세요.');await content.mount(id,file,p.info.entries);}catch(error){p.state='invalid';p.reason=error.message;throw error;}
      p.state='mounted';p.reason='';log('콘텐츠 팩 연결: '+id+' '+p.version+(p.mod?' (서명 없음)':''));for(const fn of changed)await fn(id,true);return true;}),
    unmount:id=>inOrder(async()=>{const p=packs.get(id);if(p?.state!=='mounted')throw Error('연결된 콘텐츠 팩이 아니에요: '+id);await content.unmount(id);p.state='installed';for(const fn of changed)await fn(id,false);}),
    assets:(id,kind='')=>packs.get(id)?.state==='mounted'?packs.get(id).info.entries.filter(e=>!kind||e.kind===kind).map(e=>e.path):[],
    packOf:name=>{for(const [id,p] of packs)if(p.state==='mounted'&&name.startsWith(p.info.folder+'/'))return id;return '';},
    mounted:()=>[...packs.values()].filter(p=>p.state==='mounted').map(p=>p.id),onChange:fn=>{changed.add(fn);return()=>changed.delete(fn);},
    async start(){for(const p of [...packs.values()])if(p.state==='installed'&&!p.mod&&p.info.mountOnStart!==false)try{await api.mount(p.id);}catch(error){log('콘텐츠 팩 '+p.id+' 연결 실패: '+error.message);}},
  };
  await scan();return api;
}
// The same packs while the game is made: their files are project files, only the state is played.
export function projectPacks(settings,project){
  const state=new Map(settings.packs.map(p=>[p.id,p.mountOnStart])),row=id=>settings.packs.find(p=>p.id===id),need=id=>row(id)||(()=>{throw Error('없는 콘텐츠 팩이에요: '+id);})();let files=[];
  return {ids:()=>[...state.keys()],info:id=>row(id)?{title:row(id).title||id,version:row(id).version,state:state.get(id)?'mounted':'installed',reason:'',mod:false}:{title:'',version:'',state:'missing',reason:'없는 콘텐츠 팩이에요: '+id,mod:false},installed:id=>!!row(id),async mount(id){need(id);if(state.get(id))return false;state.set(id,true);files=await project.files();return true;},async unmount(id){need(id);if(!state.get(id))throw Error('연결된 콘텐츠 팩이 아니에요: '+id);state.set(id,false);},
    assets:(id,kind='')=>state.get(id)?files.filter(f=>f.kind!=='folder'&&f.path.startsWith(row(id).folder+'/')&&(!kind||f.kind===kind)).map(f=>f.path):[],packOf:name=>settings.packs.find(p=>state.get(p.id)&&name.startsWith(p.folder+'/'))?.id||'',mounted:()=>[...state].filter(([,on])=>on).map(([id])=>id),onChange:()=>()=>{},async start(){files=await project.files();}};
}
