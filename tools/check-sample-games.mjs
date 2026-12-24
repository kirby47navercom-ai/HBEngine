// The two sample games: each one built from an empty project through the real MCP server must match its project template, and
// the template must be winnable (goal, sounds, saved best score, a result menu that works with a gamepad) and losable.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import {createProject} from './project-manifest.mjs';
import {sampleGames} from './sample-games.mjs';

const root=path.resolve(import.meta.dirname,'..');await fs.mkdir(path.join(root,'native/build'),{recursive:true});const work=await fs.mkdtemp(path.join(root,'native/build/sample-games-'));
process.env.HB_USER_DATA_DIR=path.join(work,'UserData');process.env.HB_EDITOR_TRASH_DIR=path.join(work,'Trash');
async function client(record){
  const mcp=spawn(process.execPath,[path.join(root,'tools/hb-mcp.mjs'),'--project',record.file],{stdio:['pipe','pipe','inherit'],windowsHide:true}),waiting=new Map();let id=0;
  readline.createInterface({input:mcp.stdout}).on('line',line=>{const m=JSON.parse(line);waiting.get(m.id)?.(m);waiting.delete(m.id);});mcp.on('exit',code=>{for(const done of waiting.values())done({error:{message:'server exit '+code}});});
  const rpc=(method,params={})=>new Promise(done=>{const ask=++id;waiting.set(ask,done);mcp.stdin.write(JSON.stringify({jsonrpc:'2.0',id:ask,method,params})+'\n');});
  await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'check',version:'1'}});
  return {call:async(name,args={})=>{const m=await rpc('tools/call',{name:'hbengine_'+name,arguments:args});assert.ok(m.result,JSON.stringify(m.error));assert.ok(!m.result.isError,name+': '+m.result.content[0].text);return JSON.parse(m.result.content[0].text);},close:()=>new Promise(done=>{mcp.once('exit',done);mcp.stdin.end();})};
}
const A='gamepad_facebutton_bottom',X='gamepad_facebutton_left',walk=(to,more={})=>({walk:to,...more}),wait=s=>({wait:s}),near=(a,b,within=2)=>({near:[a,b],within});
const run=x=>walk([x,0,0]),hop=x=>walk([x,0,0],{keys:['Space']}),stomp=id=>[wait(.9),near(id,'Player',2.9),walk(id,{keys:['Space'],gone:true,timeout:4}),wait(.7)];
const plays={
  skylighthouse:{blueprints:['BP_Game','BP_Player','BP_Shard','BP_Checkpoint','BP_LaunchPad'],best:'SkyLighthouseBest',
    win:[{press:A},walk([0,0,-4]),near('Platform_A','Player',3),walk('Platform_A',{within:.3}),near('Platform_A',[0,0,-13.4],.6),walk([0,0,-17]),walk('Shard_A'),walk([0,0,-18.4]),walk([0,0,-23],{keys:['C']}),walk([0,0,-24.6]),wait(2.6),
      walk('Shard_B'),walk([5.6,5,-35]),near('Platform_B','Player',3),walk('Platform_B'),near('Platform_B',[14.4,4.8,-37.5],.8),walk('Shard_C'),walk([16.6,5,-37.2]),near('Platform_B','Player',2.8),walk('Platform_B'),near('Platform_B',[7.7,4.8,-35],.6),walk([1.5,5,-34]),{press:X},wait(2)],
    wonTitle:'등대가 켜졌어요!',sounds:['Pickup','Launch','Win'],
    // The passage is too low to walk through upright.
    blocked:[{press:A},walk([0,0,-4]),near('Platform_A','Player',3),walk('Platform_A',{within:.3}),near('Platform_A',[0,0,-13.4],.6),walk([0,0,-18.4]),walk([0,0,-23],{timeout:3})],
    lose:[{press:A},...[1,2,3].flatMap(()=>[wait(1.8)]).map(s=>({...s,keys:['A']})),wait(2.5)],lostTitle:'다시 도전해요'},
  starrabbit:{blueprints:['BP_Game','BP_Player','BP_Star','BP_Slime','BP_Checkpoint','BP_Goal'],best:'StarRabbitBest',
    win:[{press:A},run(1),hop(3),run(4.4),...stomp('Slime_A'),run(9.5),hop(13.8),hop(16),wait(.8),hop(19.5),...stomp('Slime_B'),run(24.6),hop(29),wait(.3),hop(31.8),wait(.8),run(30),...stomp('Slime_C'),run(37.6),near('Lift',[39.6,-.25,0],.4),walk('Lift'),near('Lift',[43.4,-.25,0],.3),run(45.4),...stomp('Slime_D'),wait(.4),run(49.8),hop(52.2),...stomp('Slime_E'),run(59.4),wait(1.5)],
    wonTitle:'도착했어요!',sounds:['Star','Stomp','Checkpoint','Win'],
    lose:[{press:A},{wait:12,keys:['D']}],lostTitle:'다시 도전해요'}};
const result={passed:true};
try{
  for(const [template,{base,calls}] of Object.entries(sampleGames)){
    const plan=plays[template],made=await createProject('Template_'+template,work,template),empty=await createProject('Mcp_'+template,work,base),shipped=await client(made),mine=await client(empty);
    try{
      // Same calls through the server: same scene and same graphs.
      for(const [tool,args] of calls)await mine.call(tool,args);
      // Automatic conversion nodes have generated ids.
      const picture=async c=>JSON.stringify({scene:await c.call('scene_objects'),graphs:await Promise.all(plan.blueprints.map(name=>c.call('blueprint_read',{path:'Assets/Blueprints/'+name+'.hbblueprint.json'})))}).replace(/node_[0-9a-f]{32}/g,'node');
      assert.ok(await picture(mine)===await picture(shipped),template+': template and MCP build differ');
      const issues=await shipped.call('validate');assert.ok(issues.ok&&!issues.warnings,JSON.stringify(issues));

      const won=await shipped.call('play',{steps:plan.win,watch:['Player','Game']}),screen=won.ui?.find(u=>u.instance==='Result');
      assert.ok(won.ok,template+' win: '+JSON.stringify(won.error||won.steps.at(-1)));assert.equal(screen?.elements.Title,plan.wonTitle);assert.equal(screen.focus,'Retry');
      for(const name of plan.sounds)assert.ok(won.sounds.some(s=>s.name.endsWith('/'+name+'.wav')),template+': no sound '+name);
      const best=won.saved['hbengine.progress'].stats[plan.best];assert.ok(best>0);
      // The next start shows the saved best score, and only the start menu holds the game.
      const again=await shipped.call('play',{seconds:1,saved:won.saved});assert.match(again.ui.find(u=>u.instance==='Start').elements.Best,/최고/);
      // Again from the result screen with the gamepad only: a fresh round without the start menu.
      const retry=await shipped.call('play',{steps:[...plan.win,{press:A},wait(1)],watch:['Game']});assert.ok(retry.ok&&!retry.ui.some(u=>u.instance!=='HUD'),JSON.stringify(retry.ui));assert.equal(retry.objects[0].variables.over,false);assert.equal(retry.objects[0].variables.hearts,3);

      const lost=await shipped.call('play',{steps:plan.lose,watch:['Game']});assert.equal(lost.error,undefined);assert.equal(lost.objects[0].variables.hearts,0);assert.equal(lost.ui.find(u=>u.instance==='Result')?.elements.Title,plan.lostTitle);
      if(plan.blocked){const stuck=await shipped.call('play',{steps:plan.blocked,watch:['Player']});assert.equal(stuck.steps.at(-1).ok,false);assert.ok(stuck.objects[0].position[2]>-20.6&&stuck.objects[0].position[2]<-18,'walked through the low passage: '+stuck.objects[0].position);}
      result[template]={winSeconds:won.seconds,best,loseSeconds:lost.seconds};
    }finally{await shipped.close();await mine.close();}
  }
  console.log(JSON.stringify(result));
}finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
