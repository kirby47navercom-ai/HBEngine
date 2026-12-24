// Play with several players from the editor: the first window hosts the scene on loopback, the others join it. They find
// each other through a small file, so no fixed port is taken.
import fs from 'node:fs/promises';
import {NetworkSession} from '../prototype/network-session.js';
// spec: "<number from 0>,<players>,<file>" as the editor passes it to every window.
export function editorPlayers(spec,{scene='',log=()=>{},storage}={}){
  const match=/^(\d+),(\d+),(.+)$/.exec(String(spec)),index=Number(match?.[1]),players=Number(match?.[2]),file=match?.[3];if(!match||players<2||players>8||index>=players)throw Error('여러 플레이어 실행 정보를 읽지 못했어요. 편집기에서 다시 플레이해 주세요.');
  let session,everFull=false;
  return {index,players,
    session:async game=>{
      session=new NetworkSession({game:game.id,version:game.version,log,storage});
      if(!index){await session.host({maxPlayers:players,playerName:'Player 1'});session.start(scene);session.travel=null;await fs.writeFile(file+'.tmp',JSON.stringify({address:session.status().address}));await fs.rename(file+'.tmp',file);return session;}
      for(const until=Date.now()+90000;;){const text=await fs.readFile(file,'utf8').catch(()=>null);if(text){await session.join({address:JSON.parse(text).address},{playerName:'Player '+(index+1)});return session;}
        if(Date.now()>until)throw Error('첫 플레이어 창이 게임을 열지 못해 참가하지 못했어요. 첫 창의 로그를 확인해 주세요.');await new Promise(done=>setTimeout(done,100));}
    },
    // The other windows close with the first one.
    get over(){return !!index&&!!session&&!session.active;},
    get full(){everFull||=session?.list().filter(p=>p.connected!==false).length>=players;return everFull;},
    stats:()=>session?{...session.stats(),index,players:session.list().map(p=>p.name)}:null,
    close:async()=>{if(!index)await fs.rm(file,{force:true}).catch(()=>{});}};
}
