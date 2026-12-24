// Spline math shared by the game runtime, the editor viewport, mesh placement and collision (no three, no DOM).
// Smooth curves are uniform Catmull-Rom through every point (affine invariant: transforming the points transforms the
// curve). Each segment is flattened to straight steps and every query walks those steps, so equal distances are equal
// world lengths and a follower's speed is exact.
const STEPS=32,sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],lerp=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
export const splineLimits={points:1000,placements:4096};
export const validSplinePoints=points=>Array.isArray(points)&&points.length>=2&&points.length<=splineLimits.points&&points.every(p=>Array.isArray(p)&&p.length===3&&p.every(v=>Number.isFinite(v)&&Math.abs(v)<=1000000));

export function splineCurve(points,{closed=false,mode='smooth'}={}){
  if(!validSplinePoints(points))throw Error('스플라인에는 [x, y, z] 점이 2~'+splineLimits.points+'개 필요해요.');
  const n=points.length,segments=closed&&n>2?n:n-1,loop=segments===n,steps=mode==='linear'?1:STEPS;
  // Open ends continue the first/last segment in a straight line.
  const at=i=>loop?points[(i+n)%n]:i<0?lerp(points[1],points[0],2):i>=n?lerp(points[n-2],points[n-1],2):points[i];
  const vertices=[[...points[0]]],distances=[0];
  for(let s=0;s<segments;s++){const a=at(s-1),b=at(s),c=at(s+1),d=at(s+2);
    for(let k=1;k<=steps;k++){const t=k/steps,p=k===steps?[...c]:[0,1,2].map(i=>.5*(2*b[i]+(c[i]-a[i])*t+(2*a[i]-5*b[i]+4*c[i]-d[i])*t*t+(3*b[i]-a[i]-3*c[i]+d[i])*t*t*t));
      distances.push(distances.at(-1)+Math.hypot(...sub(p,vertices.at(-1))));vertices.push(p);}}
  const length=distances.at(-1),wrap=d=>loop&&length>0?(d%length+length)%length:Math.min(length,Math.max(0,d));
  // Direction of the step at index i; repeated points have none, so the nearest real step is used.
  const heading=i=>{for(let r=0;r<vertices.length;r++)for(const j of [i+r,i-r])if(j>=0&&j<vertices.length-1&&distances[j+1]>distances[j])return sub(vertices[j+1],vertices[j]).map(v=>v/(distances[j+1]-distances[j]));return [0,0,1];};
  // Smooth curves turn between step middles, so orientation does not jump from step to step.
  const direction=(i,t)=>{if(steps===1)return heading(i);const last=vertices.length-2,other=t<.5?i-1:i+1,j=loop?(other+last+1)%(last+1):Math.min(last,Math.max(0,other)),k=t<.5?.5-t:t-.5,v=lerp(heading(i),heading(j),k),size=Math.hypot(...v);return size>1e-9?v.map(x=>x/size):heading(i);};
  const sample=distance=>{const d=wrap(Number.isFinite(distance)?distance:0);let low=0,high=vertices.length-2;while(low<high){const m=(low+high+1)>>1;if(distances[m]<=d)low=m;else high=m-1;}
    const span=distances[low+1]-distances[low],t=span>0?Math.min(1,(d-distances[low])/span):0;return {distance:d,position:lerp(vertices[low],vertices[low+1],t),direction:direction(low,t)};};
  return {length,closed:loop,vertices,sample,pointDistance:i=>distances[i*steps],
    nearest(point){let best=null;for(let i=0;i<vertices.length-1;i++){const a=vertices[i],e=sub(vertices[i+1],a),l=e[0]*e[0]+e[1]*e[1]+e[2]*e[2],w=sub(point,a),t=l>0?Math.min(1,Math.max(0,(w[0]*e[0]+w[1]*e[1]+w[2]*e[2])/l)):0,gap=Math.hypot(...sub(point,lerp(a,vertices[i+1],t)));if(!best||gap<best.gap)best={gap,distance:distances[i]+(distances[i+1]-distances[i])*t};}
      return {...sample(best.distance),distance:best.distance,gap:best.gap};}};
}
// Euler degrees of a direction, the same convention as Look At Rotation (+Z forward); 2D turns +X toward it in XY.
export const orientModes=[['none','회전 안 함'],['path','경로 방향 (3D, +Z 앞)'],['yaw','경로 방향 · 좌우만 (세워 둠)'],['path2d','경로 방향 (2D, +X 앞)']];
export function directionRotation(d,mode='path'){const deg=180/Math.PI;if(mode==='none')return [0,0,0];if(mode==='path2d')return [0,0,Math.atan2(d[1],d[0])*deg];const flat=Math.hypot(d[0],d[2]);return [mode==='yaw'?0:-Math.atan2(d[1],flat)*deg,flat>1e-9?Math.atan2(d[0],d[2])*deg:0,0];}

// Where a SplineMesh component puts its copies, in the owner's local space: [{position,rotation}] (rotation = path only).
export function splinePlacements(spline,mesh){
  const curve=splineCurve(spline.points,spline),from=Math.max(0,mesh.startOffset??0),span=curve.length-from-Math.max(0,mesh.endOffset??0);if(span<0||!(mesh.spacing>0))return [];
  // A closed loop without margins would put the last copy on the first one.
  const ring=curve.closed&&!from&&!(mesh.endOffset>0),parts=mesh.fit===false?Math.floor(span/mesh.spacing+1e-9):Math.max(span>0?1:0,Math.round(span/mesh.spacing)),step=mesh.fit===false?mesh.spacing:parts?span/parts:0;
  const count=ring?mesh.fit===false&&parts*step<span-1e-6?parts+1:Math.max(1,parts):parts+1;if(count>splineLimits.placements)throw Error('스플라인 메시는 '+splineLimits.placements+'개까지 놓을 수 있어요. 간격을 늘리세요.');
  return Array.from({length:count},(_,i)=>{const s=curve.sample(ring?i*step:Math.min(curve.length-1e-9,from+i*step));return {position:s.position,rotation:directionRotation(s.direction,mesh.align||'yaw')};});
}
