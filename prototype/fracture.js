// Breaks a closed mesh into Voronoi pieces: outer skin with its own UVs and materials, inner faces with planar UVs, and the
// bonds (shared inner faces) that hold neighbours together. Same mesh, settings and seed give the same bytes.
// Every inner face is cut once from the ORIGINAL mesh and used by both neighbours, so pieces always fit together.
import {ShapeUtils,Vector2} from 'three';
export const fractureSuffix='.hbfracture.json';
export const fractureAssetType={label:'부서지는 메시',prefix:'FRAC_',group:'물리'};
export const fracturePatterns=['uniform','splinters'];
export const createFractureAsset=(name='Fracture')=>({version:1,name,model:'',pattern:'uniform',seed:1,pieces:16,size:1,parts:[],bonds:[]});
const number=v=>Number.isFinite(v),numbers=(v,n)=>Array.isArray(v)&&(n===undefined||v.length===n)&&v.every(number);
export function settingsError(s){
  if(!Number.isInteger(s.pieces)||s.pieces<2||s.pieces>256)return 'pieces(조각 수)는 2–256이에요.';if(!Number.isInteger(s.seed)||s.seed<0||s.seed>2**31)return 'seed는 0 이상의 정수예요.';if(!fracturePatterns.includes(s.pattern))return 'pattern은 '+fracturePatterns.join(', ')+' 중에서 고르세요.';return '';
}
export function fractureError(data){
  if(!data||data.version!==1||typeof data.name!=='string'||typeof data.model!=='string'||!Array.isArray(data.parts)||!Array.isArray(data.bonds))return '{version:1,name,model,pattern,seed,pieces,size,parts,bonds} 형식이어야 해요.';
  const error=settingsError(data);if(error)return error;if(!data.parts.length)return data.bonds.length?'조각이 없는데 연결이 있어요.':'';if(data.parts.length>1024)return '조각은 1024개까지예요.';if(!(data.size>0))return 'size(가장 긴 변)를 확인하세요.';
  for(const [i,p] of data.parts.entries()){const at='parts['+i+'] ',n=p?.positions?.length/3;if(!p||!numbers(p.positions)||!Number.isInteger(n)||n<3||!numbers(p.normals,n*3)||!numbers(p.uvs,n*2))return at+'positions·normals·uvs 길이를 확인하세요.';if(!numbers(p.center,3)||!(p.volume>0))return at+'center와 volume을 확인하세요.';
    if(!Array.isArray(p.index)||p.index.length%3||p.index.some(v=>!Number.isInteger(v)||v<0||v>=n))return at+'index가 정점 범위를 벗어났어요.';if(!Array.isArray(p.groups)||p.groups.reduce((sum,g)=>sum+(numbers(g,2)?g[1]:NaN),0)!==p.index.length)return at+'groups는 [재질 번호, index 개수] 목록이고 합이 index 길이와 같아야 해요. 재질 -1은 안쪽 면이에요.';}
  for(const [i,b] of data.bonds.entries())if(!numbers(b,6)||![b[0],b[1]].every(v=>Number.isInteger(v)&&v>=0&&v<data.parts.length)||b[0]===b[1]||!(b[2]>0))return 'bonds['+i+']는 [조각, 조각, 넓이, x, y, z]예요.';
  return '';
}
const randomOf=seed=>()=>{seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],length=a=>Math.hypot(a[0],a[1],a[2]);
// Keeps the part of a polygon on the inner side of a plane; vertices are number lists starting with x,y,z.
function clip(polygon,n,d){const out=[];for(let i=0;i<polygon.length;i++){const a=polygon[i],b=polygon[(i+1)%polygon.length],x=dot(n,a)-d,y=dot(n,b)-d;if(x<=0)out.push(a);if(x<=0!==y<=0){const first=x<=0,p=first?a:b,q=first?b:a,s=first?x:y,e=first?y:x,t=s/(s-e);out.push(p.map((v,k)=>v+(q[k]-v)*t));}}return out;}
export class Welder{// points closer than a tolerance share a number
  constructor(tolerance){this.size=tolerance*2;this.cells=new Map();this.points=[];this.tolerance=tolerance;}
  key(x,y,z){return x+','+y+','+z;}
  id(p){const c=[0,1,2].map(k=>Math.floor(p[k]/this.size)),near=[0,1,2].map(k=>p[k]/this.size-c[k]<.5?-1:1);
    for(let m=0;m<8;m++){const list=this.cells.get(this.key(c[0]+(m&1?near[0]:0),c[1]+(m&2?near[1]:0),c[2]+(m&4?near[2]:0)));if(list)for(const i of list)if(length(sub(this.points[i],p))<=this.tolerance)return i;}
    const i=this.points.push([p[0],p[1],p[2]])-1,k=this.key(...c),list=this.cells.get(k);if(list)list.push(i);else this.cells.set(k,[i]);return i;}
}
const unions=count=>{const parent=Array.from({length:count},(_,i)=>i),find=i=>{while(parent[i]!==i)i=parent[i]=parent[parent[i]];return i;};return {find,join(a,b){a=find(a);b=find(b);if(a!==b)parent[Math.max(a,b)]=Math.min(a,b);}};};

// mesh: result of meshData(). Returns a fracture asset.
export function fractureMesh(mesh,{pieces=16,seed=1,pattern='uniform',name='Fracture',model=''}={}){
  const wrong=settingsError({pieces,seed,pattern});if(wrong)throw Error(wrong);if(!mesh.triangles.length)throw Error('부술 메시가 없어요. 도형이나 모델이 있는 오브젝트에 쓰세요.');if(mesh.triangles.length>300000)throw Error('부술 메시는 삼각형 10만 개까지예요: '+mesh.triangles.length/3);
  const low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity];for(let i=0;i<mesh.positions.length;i++){const k=i%3;low[k]=Math.min(low[k],mesh.positions[i]);high[k]=Math.max(high[k],mesh.positions[i]);}
  const extent=sub(high,low),size=Math.max(...extent),long=extent.indexOf(size);if(!(size>0))throw Error('메시 크기가 0이에요.');
  // Splinters are Voronoi cells of a mesh squeezed along its longest side.
  const squeeze=[1,1,1];if(pattern==='splinters')squeeze[long]=.2;
  const welder=new Welder(size*2e-5),vertices=[],faces=[];
  for(let i=0;i<mesh.positions.length/3;i++)vertices.push([0,1,2].map(k=>(mesh.positions[i*3+k])*squeeze[k]).concat(mesh.normals.slice(i*3,i*3+3),mesh.uvs.slice(i*2,i*2+2)));
  const ids=vertices.map(v=>welder.id(v)),edges=new Map();
  for(let f=0;f<mesh.triangles.length/3;f++){const t=mesh.triangles.slice(f*3,f*3+3),w=t.map(i=>ids[i]);if(w[0]===w[1]||w[1]===w[2]||w[0]===w[2])continue;faces.push({v:t.map(i=>vertices[i]),w,material:mesh.faceMaterials[f]});for(let k=0;k<3;k++){const a=w[k],b=w[(k+1)%3],key=a<b?a+'_'+b:b+'_'+a;edges.set(key,(edges.get(key)||0)+(a<b?1:-1));}}
  const open=[...edges.values()].filter(Boolean).length;if(open)throw Error('메시가 닫혀 있지 않아 부술 수 없어요. 열린 모서리 '+open+'개를 메운 모델을 쓰세요.');
  const points=welder.points,random=randomOf(seed),inside=p=>{let crossings=0;for(const {w} of faces){const [a,b,c]=w.map(i=>points[i]);const y=p[1]+size*1.37e-6,z=p[2]+size*2.11e-6,d=(b[1]-a[1])*(c[2]-a[2])-(b[2]-a[2])*(c[1]-a[1]);if(!d)continue;const s=((y-a[1])*(c[2]-a[2])-(z-a[2])*(c[1]-a[1]))/d,t=((b[1]-a[1])*(z-a[2])-(b[2]-a[2])*(y-a[1]))/d;if(s<0||t<0||s+t>1)continue;if(a[0]+s*(b[0]-a[0])+t*(c[0]-a[0])>p[0])crossings++;}return crossings%2===1;};
  // Seeds inside the mesh, each the farthest of a few candidates, so pieces get similar sizes.
  const sites=[];for(let i=0;i<pieces;i++){let best=null,distance=-1;for(let candidate=0,tries=0;candidate<4&&tries<200;tries++){const p=[0,1,2].map(k=>(low[k]+extent[k]*random())*squeeze[k]);if(!inside(p))continue;candidate++;const d=sites.length?Math.min(...sites.map(s=>length(sub(s,p)))):1;if(d>distance){distance=d;best=p;}}if(best)sites.push(best);}
  if(sites.length<2)throw Error('메시 안쪽이 너무 얇아서 나누지 못했어요. 두께가 있는 모델을 쓰세요.');
  const pad=size*.01,box=()=>{const a=low.map((v,k)=>v*squeeze[k]-pad),b=high.map((v,k)=>v*squeeze[k]+pad),at=(x,y,z)=>[x?b[0]:a[0],y?b[1]:a[1],z?b[2]:a[2]];return [[[0,0,0],[0,1,0],[0,1,1],[0,0,1]],[[1,0,0],[1,1,0],[1,1,1],[1,0,1]],[[0,0,0],[1,0,0],[1,0,1],[0,0,1]],[[0,1,0],[1,1,0],[1,1,1],[0,1,1]],[[0,0,0],[1,0,0],[1,1,0],[0,1,0]],[[0,0,1],[1,0,1],[1,1,1],[0,1,1]]].map(f=>({neighbour:-1,polygon:f.map(c=>at(...c))}));};
  const cells=sites.map((site,i)=>{let cell=box();
    for(const {j,distance} of sites.map((s,j)=>({j,distance:length(sub(s,site))})).filter(o=>o.j!==i).sort((a,b)=>a.distance-b.distance||a.j-b.j)){const reach=Math.max(...cell.flatMap(f=>f.polygon.map(p=>length(sub(p,site)))));if(distance/2>reach)break;
      // The plane between two sites is computed in one order only, so both cells use exactly the same numbers.
      const a=sites[Math.min(i,j)],b=sites[Math.max(i,j)],n0=sub(b,a),l=length(n0),m=n0.map(v=>v/l),d0=dot(m,a.map((v,k)=>(v+b[k])/2)),n=i<j?m:m.map(v=>-v),d=i<j?d0:-d0,cut=[],next=[];
      for(const face of cell){const polygon=clip(face.polygon,n,d);if(polygon.length>=3)next.push({...face,polygon});for(const p of polygon)if(Math.abs(dot(n,p)-d)<size*1e-9)cut.push(p);}
      if(cut.length<3||next.length===cell.length&&next.every((f,k)=>f.polygon.length===cell[k].polygon.length&&f.polygon.every((p,q)=>p===cell[k].polygon[q])))continue;
      const c=[0,1,2].map(k=>cut.reduce((s,p)=>s+p[k],0)/cut.length),u=cross(n,Math.abs(n[0])<.7?[1,0,0]:[0,1,0]),v=cross(n,u);cut.sort((p,q)=>{const e=sub(p,c),f=sub(q,c);return Math.atan2(dot(e,v),dot(e,u))-Math.atan2(dot(f,v),dot(f,u));});next.push({neighbour:j,n,d,polygon:cut});cell=next;}
    const walls=cell.filter(f=>f.neighbour>=0);return {walls,reach:Math.max(...cell.flatMap(f=>f.polygon.map(p=>length(sub(p,site)))))};});
  // Inner faces: the cross-section of the whole mesh with the plane between two cells, limited to their shared wall.
  const section=(n,d)=>{const above=points.map(p=>dot(n,p)>d),next=new Map(),at=new Map();
    for(const {w} of faces){let enter,leave;for(let k=0;k<3;k++){const a=w[k],b=w[(k+1)%3];if(above[a]===above[b])continue;const p=Math.min(a,b),q=Math.max(a,b),key=p+'_'+q;if(!at.has(key)){const x=dot(n,points[p])-d,y=dot(n,points[q])-d,t=x/(x-y);at.set(key,points[p].map((v,i)=>v+(points[q][i]-v)*t));}if(above[b])enter=key;else leave=key;}if(enter)(next.get(enter)||next.set(enter,[]).get(enter)).push(leave);}
    const axis=n.map(Math.abs),u0=cross(n,axis[0]<=axis[1]&&axis[0]<=axis[2]?[1,0,0]:axis[1]<=axis[2]?[0,1,0]:[0,0,1]),ul=length(u0),u=u0.map(x=>x/ul),v=cross(n,u),loops=[];
    for(const start of next.keys())while(next.get(start).length){const loop=[];let key=start;do{const p=at.get(key),flat=new Vector2(dot(p,u),dot(p,v));flat.source=p;if(!loop.length||loop.at(-1).distanceTo(flat)>size*1e-6)loop.push(flat);const list=next.get(key);if(!list?.length){loop.length=0;break;}key=list.pop();}while(key!==start);while(loop.length>1&&loop[0].distanceTo(loop.at(-1))<=size*1e-6)loop.pop();if(loop.length>=3)loops.push({loop,area:ShapeUtils.area(loop)});}
    const contains=(loop,p)=>{let c=false;for(let i=0,j=loop.length-1;i<loop.length;j=i++)if(loop[i].y>p.y!==loop[j].y>p.y&&p.x<(loop[j].x-loop[i].x)*(p.y-loop[i].y)/(loop[j].y-loop[i].y)+loop[i].x)c=!c;return c;};
    const shapes=loops.filter(l=>l.area<0).map(l=>({...l,holes:[]}));for(const hole of loops.filter(l=>l.area>0)){const owner=shapes.filter(s=>-s.area>hole.area&&contains(s.loop,hole.loop[0])).sort((a,b)=>b.area-a.area)[0];owner?.holes.push(hole.loop);}
    const result=[];for(const s of shapes){const all=[...s.loop,...s.holes.flat()];for(const t of ShapeUtils.triangulateShape(s.loop,s.holes)){const [a,b,c]=t.map(i=>all[i]);if((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)<0)t.reverse();result.push(t.map(i=>all[i].source));}}return {triangles:result,u,v};};
  const polygons=cells.map(()=>[]),shared=[];
  for(const [i,cell] of cells.entries())for(const face of faces){const s=sites[i];if(face.v.every((p,k)=>length(sub(p,s))>cell.reach)){let far=true;for(const w of cell.walls)if(face.v.every(p=>dot(w.n,p)>w.d)){far=false;break;}if(!far)continue;}let polygon=face.v;for(const w of cell.walls){polygon=clip(polygon,w.n,w.d);if(polygon.length<3)break;}if(polygon.length>=3)polygons[i].push({polygon,material:face.material});}
  for(const [i,cell] of cells.entries())for(const wall of cell.walls){if(wall.neighbour<i)continue;const j=wall.neighbour,cut=section(wall.n,wall.d);
    for(const triangle of cut.triangles){let polygon=triangle;for(const w of cell.walls)if(w!==wall){polygon=clip(polygon,w.n,w.d);if(polygon.length<3)break;}if(polygon.length<3)continue;
      const real=polygon.map(p=>p.map((v,k)=>v/squeeze[k])),n=wall.n.map((v,k)=>v*squeeze[k]),l=length(n),normal=n.map(v=>v/l),full=real.map((p,k)=>[...polygon[k],...normal,dot(p,cut.u),dot(p,cut.v)]);let area=0;for(let k=2;k<real.length;k++)area+=length(cross(sub(real[k-1],real[0]),sub(real[k],real[0])))/2;if(area<size*size*1e-10)continue;
      const mine={polygon:full,material:-1},other={polygon:full.map(p=>[...p.slice(0,3),...normal.map(v=>-v),...p.slice(6)]).reverse(),material:-1},centre=[0,1,2].map(k=>real.reduce((s,p)=>s+p[k],0)/real.length);polygons[i].push(mine);polygons[j].push(other);shared.push({i,j,mine,other,area,centre});}}
  // One cell can hold several separate parts of the mesh (two legs of a table): split by shared corners.
  let parts=[];const partOf=new Map();
  for(const list of polygons){const weld=new Welder(size*4e-5),corner=list.map(o=>o.polygon.map(p=>weld.id(p))),set=unions(weld.points.length);for(const c of corner)for(const id of c)set.join(c[0],id);const byRoot=new Map();list.forEach((o,k)=>{const rootId=set.find(corner[k][0]);let part=byRoot.get(rootId);if(!part){byRoot.set(rootId,part={polygons:[]});parts.push(part);}part.polygons.push(o);partOf.set(o,part);});}
  const measure=part=>{let volume=0;const centre=[0,0,0];for(const {polygon} of part.polygons){const p=polygon.map(v=>[0,1,2].map(k=>v[k]/squeeze[k]));for(let k=2;k<p.length;k++){const v=dot(p[0],cross(p[k-1],p[k]))/6;volume+=v;for(let q=0;q<3;q++)centre[q]+=v*(p[0][q]+p[k-1][q]+p[k][q])/4;}}part.volume=volume;part.center=centre.map(v=>v/volume);};
  parts.forEach(measure);const bonds=new Map(),bondKey=(a,b)=>{const x=parts.indexOf(a),y=parts.indexOf(b);return x<y?x+'_'+y:y+'_'+x;};
  const collect=()=>{bonds.clear();for(const s of shared){const a=partOf.get(s.mine),b=partOf.get(s.other);if(a===b)continue;const key=bondKey(a,b),row=bonds.get(key)||{a:parts.indexOf(a),b:parts.indexOf(b),area:0,at:[0,0,0]};row.area+=s.area;for(let k=0;k<3;k++)row.at[k]+=s.centre[k]*s.area;bonds.set(key,row);}};collect();
  // Chips too small to matter become part of the neighbour they touch most; loose specks are dropped.
  const mean=parts.reduce((s,p)=>s+p.volume,0)/parts.length;let small;
  while((small=parts.filter(p=>!(p.volume>mean*.03)&&!p.kept).sort((a,b)=>a.volume-b.volume)[0])){const at=parts.indexOf(small),best=[...bonds.values()].filter(b=>b.a===at||b.b===at).sort((a,b)=>b.area-a.area)[0];if(!best){if(small.volume>size**3*1e-7){small.kept=true;continue;}parts=parts.filter(p=>p!==small);collect();continue;}
    const host=parts[best.a===at?best.b:best.a],gone=new Set(shared.filter(s=>{const a=partOf.get(s.mine),b=partOf.get(s.other);return a===small&&b===host||a===host&&b===small;}).flatMap(s=>[s.mine,s.other]));for(const o of small.polygons)partOf.set(o,host);host.polygons=[...host.polygons,...small.polygons].filter(o=>!gone.has(o));for(const s of shared)if(gone.has(s.mine))partOf.set(s.other,partOf.get(s.mine));parts=parts.filter(p=>p!==small);measure(host);collect();}
  const digits=10**Math.max(0,5-Math.ceil(Math.log10(size))),round=v=>Math.round(v*digits)/digits+0,unit=v=>Math.round(v*1e4)/1e4+0;
  const result=parts.map(part=>{const positions=[],normals=[],uvs=[],index=[],groups=[],known=new Map();
    for(const material of [...new Set(part.polygons.map(o=>o.material))].sort((a,b)=>(a<0)-(b<0)||a-b)){const before=index.length;for(const {polygon} of part.polygons.filter(o=>o.material===material)){const row=polygon.map(p=>{const position=[0,1,2].map(k=>round(p[k]/squeeze[k])),normal=p.slice(3,6).map(unit),uv=p.slice(6,8).map(v=>Math.round(v*1e5)/1e5+0),key=[...position,...normal,...uv].join();let id=known.get(key);if(id===undefined){known.set(key,id=known.size);positions.push(...position);normals.push(...normal);uvs.push(...uv);}return id;});for(let k=2;k<row.length;k++)if(row[0]!==row[k-1]&&row[k-1]!==row[k]&&row[0]!==row[k])index.push(row[0],row[k-1],row[k]);}if(index.length>before)groups.push([material,index.length-before]);}
    return {center:part.center.map(round),volume:+part.volume.toPrecision(8),positions,normals,uvs,index,groups};});
  return {version:1,name,model,pattern,seed,pieces,size:round(size),parts:result,bonds:[...bonds.values()].sort((a,b)=>Math.min(a.a,a.b)-Math.min(b.a,b.b)||Math.max(a.a,a.b)-Math.max(b.a,b.b)).map(b=>[Math.min(b.a,b.b),Math.max(b.a,b.b),+b.area.toPrecision(6),...b.at.map(v=>round(v/b.area))])};
}
