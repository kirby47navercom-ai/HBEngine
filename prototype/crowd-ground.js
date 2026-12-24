// Turns the 3D colliders of a level into the walking grid of a crowd, and moving bodies into circles to walk around.
import {CrowdGrid} from './crowd-grid.js';
const TILE=2,moves=/Movement|Vehicle|Projectile/;
// World rotation rows of a collider; q is a Rapier quaternion.
const turn=q=>{const {x,y,z,w}=q;return [1-2*(y*y+z*z),2*(x*y-w*z),2*(x*z+w*y),2*(x*y+w*z),1-2*(x*x+z*z),2*(y*z-w*x),2*(x*z-w*y),2*(y*z+w*x),1-2*(x*x+y*y)];};
export function colliderBounds(collider){
  const s=collider.shape,t=collider.translation(),m=turn(collider.rotation()),at=[t.x,t.y,t.z],round=s.borderRadius||0;
  if(s.vertices&&!s.nrows){const v=s.vertices,min=[1e9,1e9,1e9],max=[-1e9,-1e9,-1e9];for(let i=0;i<v.length;i+=3)for(let k=0;k<3;k++){const p=at[k]+m[k*3]*v[i]+m[k*3+1]*v[i+1]+m[k*3+2]*v[i+2];if(p<min[k])min[k]=p;if(p>max[k])max[k]=p;}return {min:min.map(x=>x-round),max:max.map(x=>x+round)};}
  let half;if(s.halfExtents)half=[s.halfExtents.x,s.halfExtents.y,s.halfExtents.z];else if(s.heights){const top=Math.max(...[...s.heights].map(Math.abs))*s.scale.y;half=[s.scale.x/2,top,s.scale.z/2];}else if(s.radius!==undefined)half=[s.radius,(s.halfHeight||0)+(s.type===2?s.radius:0),s.radius];else return null;
  const e=[0,1,2].map(k=>Math.abs(m[k*3])*half[0]+Math.abs(m[k*3+1])*half[1]+Math.abs(m[k*3+2])*half[2]+round);return {min:at.map((v,k)=>v-e[k]),max:at.map((v,k)=>v+e[k])};
}
const blocks=s=>s.object.collisionEnabled!==false&&s.object.poolActive!==false&&!s.p.trigger&&!['none','query'].includes(s.p.collisionMode);
export const crowdMover=s=>!s.collider.parent()?.isFixed()||s.object.kind==='character'||!!s.object.components?.some(c=>moves.test(c.type));
// solids: physics.solids(). Everything that stands still becomes ground, wall or a post; the rest is returned by crowdObstacles.
export function crowdGround(solids,{min,max,cell=.5,seeds},R){
  const fixed=solids.filter(s=>blocks(s)&&!crowdMover(s)).map(s=>({...s,bounds:colliderBounds(s.collider)})).filter(s=>s.bounds&&[0,1,2].every(k=>s.bounds.max[k]>=min[k]&&s.bounds.min[k]<=max[k]));if(!fixed.length)return {grid:CrowdGrid.build({min,max,cell,seeds}),posts:[],flat:true};
  const posts=[],cols=Math.ceil((max[0]-min[0])/TILE)+1,rows=Math.ceil((max[2]-min[2])/TILE)+1,tiles=new Array(cols*rows),from=new R.Vector3(0,0,0),to=new R.Vector3(0,0,0),ray=new R.Ray(from,to);
  for(const s of fixed){const b=s.bounds,t=s.collider.translation(),h=s.collider.shape.halfExtents;if(h)s.box=[t.x,t.y,t.z,...turn(s.collider.rotation()),h.x,h.y,h.z];
    // Thinner than a cell: a ray between two cell centres could miss it, so it is a circle to walk around instead.
    if(b.max[0]-b.min[0]<cell*1.1&&b.max[2]-b.min[2]<cell*1.1){posts.push({x:(b.min[0]+b.max[0])/2,z:(b.min[2]+b.max[2])/2,vx:0,vz:0,radius:Math.max(b.max[0]-b.min[0],b.max[2]-b.min[2])/2,low:b.min[1],high:b.max[1],id:s.object.id});continue;}
    for(let k=Math.max(0,Math.floor((b.min[2]-min[2]-.01)/TILE));k<=Math.min(rows-1,Math.floor((b.max[2]-min[2]+.01)/TILE));k++)for(let i=Math.max(0,Math.floor((b.min[0]-min[0]-.01)/TILE));i<=Math.min(cols-1,Math.floor((b.max[0]-min[0]+.01)/TILE));i++)(tiles[k*cols+i]||=[]).push(s);}
  const hit={t:0,x:0,y:0,z:0};
  // Boxes are met here directly; other shapes ask the physics library.
  const box=(b,x,y,z,dx,dy,dz,limit)=>{const px=x-b[0],py=y-b[1],pz=z-b[2];let t0=0,t1=limit,axis=-1,sign=0;for(let k=0;k<3;k++){const o=b[3+k]*px+b[6+k]*py+b[9+k]*pz,d=b[3+k]*dx+b[6+k]*dy+b[9+k]*dz,h=b[12+k];if(Math.abs(d)<1e-9){if(Math.abs(o)>h)return -1;continue;}let a=(-h-o)/d,c=(h-o)/d,s=-1;if(a>c){const q=a;a=c;c=q;s=1;}if(a>t0){t0=a;axis=k;sign=s;}if(c<t1)t1=c;if(t0>t1)return -1;}if(axis<0){hit.x=hit.y=hit.z=0;return 0;}hit.x=b[3+axis]*sign;hit.y=b[6+axis]*sign;hit.z=b[9+axis]*sign;return t0;};
  const cast=(x,y,z,dx,dy,dz,length)=>{let best=null;const tile=(px,pz)=>{const i=Math.floor((px-min[0])/TILE),k=Math.floor((pz-min[2])/TILE);return i<0||k<0||i>=cols||k>=rows?-1:k*cols+i;},a=tile(x,z),b=tile(x+dx*length,z+dz*length);
    for(let part=0;part<(a===b?1:2);part++)for(const s of tiles[part?b:a]||[]){const limit=best?best.t:length;if(s.box){const t=box(s.box,x,y,z,dx,dy,dz,limit);if(t>=0&&(!best||t<best.t))best={t,x:hit.x,y:hit.y,z:hit.z};}
      else{from.x=x;from.y=y;from.z=z;to.x=dx;to.y=dy;to.z=dz;const h=s.collider.castRayAndGetNormal(ray,limit,true);if(h&&(!best||h.timeOfImpact<best.t))best={t:h.timeOfImpact,x:h.normal.x,y:h.normal.y,z:h.normal.z};}}
    return best;};
  return {grid:CrowdGrid.build({min,max,cell,seeds,cast}),posts,flat:false};
}
// Players, vehicles and other moving bodies as circles; long ones get several. before keeps last frame's places for their speed.
export function crowdObstacles(solids,{before,dt,ignore,players}){
  const out=[];for(const s of solids){if(ignore?.has(s.object.id)||!blocks(s)||!crowdMover(s))continue;const b=colliderBounds(s.collider);if(!b)continue;const x=(b.min[0]+b.max[0])/2,z=(b.min[2]+b.max[2])/2,key=s.collider.handle,last=before.get(key),dx=b.max[0]-b.min[0],dz=b.max[2]-b.min[2];let vx=0,vz=0;if(last&&dt>0){vx=(x-last[0])/dt;vz=(z-last[1])/dt;if(vx*vx+vz*vz>2500)vx=vz=0;}before.set(key,[x,z]);
    const h=s.collider.shape.halfExtents,player=players?.has(s.object.id);if(!h||Math.max(h.x,h.z)<Math.min(h.x,h.z)*1.4){out.push({x,z,vx,vz,radius:h?Math.hypot(h.x,h.z)*.85:Math.max(dx,dz)/2,low:b.min[1],high:b.max[1],player,id:s.object.id});continue;}
    const m=turn(s.collider.rotation()),long=h.x>h.z,ax=long?m[0]:m[2],az=long?m[6]:m[8],length=Math.max(h.x,h.z),wide=Math.min(h.x,h.z)*1.1,n=Math.min(12,Math.ceil(length/wide));for(let k=0;k<n;k++){const at=n>1?(k/(n-1)*2-1)*(length-wide*.8):0;out.push({x:x+ax*at,z:z+az*at,vx,vz,radius:wide,low:b.min[1],high:b.max[1],player,id:s.object.id});}}
  return out;
}
