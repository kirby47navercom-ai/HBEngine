#!/usr/bin/env node
// Runs an editor script of a project without the editor window (editor-scripts.mjs) and saves the changed documents.
//   node tools/run-editor-script.mjs <game.hbproject> <script name | Plugin:command> [arguments ...] [--json]
//   node tools/run-editor-script.mjs <game.hbproject> --list
// Exit code: 0 finished, 1 the script failed (nothing saved), 2 it could not start (no such script, not approved in the editor).
import os from 'node:os';
import path from 'node:path';
import {nativeEditorSession} from './native-editor-session.mjs';
import {trustDirectory} from './project-plugins.mjs';
const args=process.argv.slice(2),flag=name=>{const i=args.indexOf(name);return i>=0&&!!args.splice(i,1);},list=flag('--list'),json=flag('--json'),print=console.log;console.log=(...values)=>console.error(...values);
try{
  const [file,script,...rest]=args;if(!file||!list&&!script)throw Error('node tools/run-editor-script.mjs <project.hbproject> <스크립트 이름> [인수 ...] [--json] | --list');
  process.env.HB_TRUST_DIR??=trustDirectory();process.env.HB_USER_DATA_DIR??=path.join(process.env.LOCALAPPDATA||os.homedir(),'HBEngine','Mcp'); // like headless MCP: the editor's own profile is only read
  const call=nativeEditorSession(null);await call('project.open',{file:path.resolve(file)});
  if(list){const {scripts,state,message}=await call('script.list');print(json?JSON.stringify({state,scripts},null,2):scripts.map(s=>s.id+'\t'+s.title).join('\n')+(message?'\n'+message:''));}
  else{
    let state=await call('script.start',{script,args:rest}),logs=0,shown='';
    for(;;){state=await call('script.status');if(!json){for(;logs<state.logs.length;logs++)print(state.logs[logs]);const p=state.progress,line=p?'['+p.done+(p.total?'/'+p.total:'')+'] '+p.text:'';if(line!==shown)print(shown=line);}if(state.status!=='running')break;await new Promise(done=>setTimeout(done,50));}
    const ok=state.status==='done';if(ok)await call('document.saveAll');
    print(json?JSON.stringify({...state,saved:ok},null,2):ok?'완료: 문서 '+state.changed.length+'개를 바꾸고 저장했어요.':'실패(저장하지 않았어요): '+state.error);process.exitCode=ok?0:1;
  }
}catch(error){console.error(error.message);process.exitCode=2;}
