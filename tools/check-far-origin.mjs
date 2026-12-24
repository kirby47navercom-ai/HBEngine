// 20 km from the origin: tiny camera steps change the picture as they do at the origin, and a stack of boxes rests as still.
// node tools/check-far-origin.mjs [logic]
import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';
import {createProject} from './project-manifest.mjs';import {runProject} from './run-project.mjs';import {place,shot,sunRotation} from './native-shot.mjs';
await fs.mkdir('native/build',{recursive:true});const work=await fs.mkdtemp(path.resolve('native/build/far-origin-')),result={passed:true};process.env.HB_USER_DATA_DIR=path.join(work,'User');
try{
  const rest=async at=>{const record=await createProject('Far'+at,work,'3d'),file=path.join(path.dirname(record.file),record.manifest.startupScene),scene=JSON.parse(await fs.readFile(file,'utf8'));
    scene.objects=[place('cube',{id:'floor',position:[at,-.5,at],scale:[20,1,20]},{BoxCollider:{}}),...[0,1,2,3].map(i=>place('cube',{id:'b'+i,position:[at,.55+i*1.05,at]},{BoxCollider:{},Rigidbody:{}}))];await fs.writeFile(file,JSON.stringify(scene));
    const seen=[];await runProject(record.file,{captureState:false,frames:420,beforeFrame:(f,vm)=>{if(f>=240)seen.push([0,1,2,3].flatMap(i=>vm.object('b'+i).position.map((v,k)=>k===1?v:v-at)));}});
    const height=Math.max(...seen.at(-1).filter((_,k)=>k%3===1).map((v,i)=>Math.abs(v-i-.5))),move=Math.max(...seen[0].map((_,k)=>Math.max(...seen.map(r=>r[k]))-Math.min(...seen.map(r=>r[k]))));return {height:+height.toFixed(4),move:+move.toFixed(4)};};
  result.stack=[await rest(0),await rest(20000)];for(const s of result.stack)assert(s.height<.03&&s.move<.02,JSON.stringify(result.stack));
  if(process.argv[2]!=='logic'){
    const steps=async at=>{const objects=[place('directionalLight',{id:'sun',position:[at,20,0],rotation:sunRotation([-.4,1,.3])},{DirectionalLight:{intensity:2}}),place('plane',{id:'floor',position:[at,0,at],scale:[60,1,60],color:'#667755'})];
      for(let i=0;i<60;i++)objects.push(place(i%2?'cube':'sphere',{id:'o'+i,position:[at+(i%10)*.7-3.3,.3+(i%3)*.4,at-Math.floor(i/10)*.8],rotation:[i*7,i*13,0],scale:[.35,.35,.35],color:['#cc4433','#4466cc','#ddcc44'][i%3]}));
      const out=[];let last;for(const d of [0,.0004,.0008,.0012]){const {pixels:b}=await shot(work,{objects,camera:{position:[at+1.2+d,1.3,at+1.5],target:[at+d,.5,at-2]},frames:24,size:[960,540]});if(last){let sum=0;for(let i=0;i<b.length;i+=4)sum+=Math.abs(last[i]-b[i])+Math.abs(last[i+1]-b[i+1])+Math.abs(last[i+2]-b[i+2]);out.push(+(sum/b.length*4).toFixed(3));}last=b;}return {out,last};};
    // The drawing origin near 20000 m is 20480 m: the picture must be the one at -480 m (shadow map texels fall differently elsewhere).
    const a=await steps(-480),b=await steps(20000);let n=0;for(let i=0;i<a.last.length;i+=4)if(Math.abs(a.last[i]-b.last[i])+Math.abs(a.last[i+1]-b.last[i+1])+Math.abs(a.last[i+2]-b.last[i+2])>30)n++;
    result.steps=[a.out,b.out];result.differentPixels=n;const mid=a.out.reduce((x,y)=>x+y)/3;for(const v of b.out)assert(v>mid*.7&&v<mid*1.3,'camera steps at 20 km: '+JSON.stringify(result.steps));assert(n<960*540*.002,'picture at 20 km, different pixels: '+n);}
  console.log(JSON.stringify(result));
}finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
process.exit(0);
