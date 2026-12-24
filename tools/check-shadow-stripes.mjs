// A sunlit flat floor must be even with default light settings (no shadow stripes), and a box on it must still cast a shadow that starts at its foot.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {place,shot} from './native-shot.mjs';
const root=path.resolve(import.meta.dirname,'..'),base=path.join(root,'native/build');await fs.mkdir(base,{recursive:true});const work=await fs.mkdtemp(path.join(base,'shadow-stripes-'));
const save=process.argv[2];
try{
 const rough=[];let foot;
 for(const [name,rotation] of [['high',[-50,30,0]],['low',[-20,40,0]]]){
  const floor=place('cube',{id:'floor',position:[0,-.1,0],scale:[40,.2,40],color:'#808080'}),sun=place('directionalLight',{id:'sun',position:[0,6,0],rotation}),box=place('cube',{id:'box',position:[0,.5,0]});
  const s=await shot(work,{size:[640,360],camera:{position:[0,3,7],target:[0,0,0]},objects:[floor,sun,box]});if(save)await s.save(path.join(save,'shadow-'+name+'.png'));
  // Largest step between horizontal neighbours on the open floor left and right in front of the box.
  let worst=0;for(let y=290;y<350;y++)for(let x=1;x<120;x++){const i=(y*s.width+x)*4;worst=Math.max(worst,Math.abs(s.pixels[i+1]-s.pixels[i-3]));}rough.push(worst);
  const green=(x,y)=>s.pixels[(y*s.width+x)*4+1];if(name==='high'){const lit=green(60,320);let dark=0;for(let y=120;y<300;y++)for(let x=180;x<460;x++)if(green(x,y)<lit*.75)dark++;foot=dark;}
 }
 assert.ok(rough.every(v=>v<=4),'stripes on a flat floor: '+rough);assert.ok(foot>300,'the box lost its shadow: '+foot);
 console.log(JSON.stringify({passed:true,largestStep:rough,shadowPixels:foot}));
}finally{await fs.rm(work,{recursive:true,force:true,maxRetries:5}).catch(()=>{});}
