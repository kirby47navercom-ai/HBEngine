// Lobbies of the local platform shared by the games running on this PC: one small file per lobby in the game's save folder.
// Two games that change one lobby in the same millisecond can lose a change; the real services do this on their servers.
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
const stale=10*60*1000,validId=id=>typeof id==='string'&&/^local-[0-9a-f-]{36}$/.test(id);
export function localLobbies(directory){
  const file=id=>{if(!validId(id))throw Error('로비 ID 형식을 확인하세요.');return path.join(directory,id+'.json');};
  const valid=row=>row&&typeof row.owner==='string'&&Array.isArray(row.members)&&row.members.length<=250&&row.members.every(m=>typeof m?.id==='string'&&typeof m.name==='string')&&row.data&&typeof row.data==='object'&&Number.isInteger(row.maxMembers);
  const read=id=>{if(!validId(id))return null;try{const row=JSON.parse(fs.readFileSync(file(id),'utf8'));return valid(row)?row:null;}catch{return null;}};
  return {read,
    // A game that crashed leaves its lobby behind; it disappears when it was not touched for ten minutes.
    list(){try{return fs.readdirSync(directory).filter(n=>n.endsWith('.json')).map(n=>n.slice(0,-5)).filter(validId).filter(id=>{try{if(Date.now()-fs.statSync(file(id)).mtimeMs<stale)return true;fs.unlinkSync(file(id));}catch{}return false;});}catch{return [];}},
    write(id,row){fs.mkdirSync(directory,{recursive:true});const target=file(id),pending=target+'.'+randomUUID()+'.tmp';fs.writeFileSync(pending,JSON.stringify(row));try{fs.renameSync(pending,target);}catch(error){fs.rmSync(pending,{force:true});throw error;}},
    remove(id){fs.rmSync(file(id),{force:true});},
  };
}
