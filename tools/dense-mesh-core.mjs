// Dense meshes (the idea behind Unreal's Nanite): one mesh becomes a hierarchy of ~128-triangle clusters.
// Neighbouring clusters form groups; a group is merged, its outer border is locked, its inside is simplified to half and
// split into new clusters. Every cluster keeps the error and sphere of the group that made it and of the group that
// replaced it. At run time a cluster is drawn when its own error is small enough on screen and its parent's is not: all
// clusters of a group read the same numbers, so they switch together and borders never crack.
// Simplification collapses vertices onto existing ones (quadric error over position, normal, UV and colour), so every
// level shares one vertex buffer. Pure and deterministic: same input bytes, same output bytes.
export const denseMeshVersion=1,denseClusterTriangles=128,denseMinimumTriangles=4096,denseMaximumTriangles=8_000_000;
const GROUP=16,GROUP_MAX=24,ROOT=3.4e38,CLUSTER_WORDS=20;

function hashWords(words,at,stride){let h=2166136261;for(let i=0;i<stride;i++){h=Math.imul(h^words[at+i],16777619);h^=h>>>15;}return Math.imul(h,2654435761)>>>0;}
// Same words → same id. Returns {ids per row, first row of each id}.
function weld(words,stride,count){
 let size=16;while(size<count*2)size*=2;const table=new Int32Array(size).fill(-1),ids=new Uint32Array(count),first=new Uint32Array(count);let unique=0;
 rows:for(let i=0;i<count;i++){let slot=hashWords(words,i*stride,stride)&(size-1);
  for(;;slot=(slot+1)&(size-1)){const id=table[slot];if(id<0){table[slot]=unique;first[unique]=i;ids[i]=unique++;continue rows;}
   const a=first[id]*stride,b=i*stride;let same=true;for(let k=0;k<stride;k++)if(words[a+k]!==words[b+k]){same=false;break;}if(same){ids[i]=id;continue rows;}}}
 return {ids,first:first.slice(0,unique),unique};
}
const spread=v=>{v&=1023;v=(v|v<<16)&0x30000ff;v=(v|v<<8)&0x300f00f;v=(v|v<<4)&0x30c30c3;return(v|v<<2)&0x9249249;};
function mortonOrder(centers,count){
 const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];for(let i=0;i<count*3;i++){const k=i%3;if(centers[i]<min[k])min[k]=centers[i];if(centers[i]>max[k])max[k]=centers[i];}
 const scale=1023/Math.max(max[0]-min[0],max[1]-min[1],max[2]-min[2],1e-30),keys=new Float64Array(count);
 for(let i=0;i<count;i++)keys[i]=((spread((centers[i*3]-min[0])*scale)|spread((centers[i*3+1]-min[1])*scale)<<1|spread((centers[i*3+2]-min[2])*scale)<<2)>>>0)*8388608+i;
 keys.sort();const order=new Uint32Array(count);for(let i=0;i<count;i++)order[i]=keys[i]%8388608;return order;
}
// Sphere around spheres (center of their box, radius to the farthest one). Rounded up so float storage still contains them.
function sphereOver(list){
 const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];for(const s of list)for(let k=0;k<3;k++){min[k]=Math.min(min[k],s[k]-s[3]);max[k]=Math.max(max[k],s[k]+s[3]);}
 const c=[0,1,2].map(k=>Math.fround((min[k]+max[k])/2));let r=0;for(const s of list)r=Math.max(r,Math.hypot(s[0]-c[0],s[1]-c[1],s[2]-c[2])+s[3]);return [...c,Math.fround(r*1.000001+1e-30)];
}

// Quadric edge collapse of one group. tw: wedge of every corner; locked positions never move.
class Simplifier {
 constructor(attributes,K){this.source=attributes;this.K=K;this.S=11+4*K;this.grow(4096);}
 grow(n){this.cap=n;const p=n*3;this.tw=new Int32Array(p);this.gq=new Float64Array(p*11);this.aq=new Float64Array(p*this.S);this.P=new Float64Array(p*3);this.A=new Float64Array(p*this.K);this.wp=new Int32Array(p);this.wm=new Int32Array(p);this.global=new Uint32Array(p);
  this.locked=new Uint8Array(p);this.touched=new Int32Array(p);this.mark=new Int32Array(p);this.count=new Int32Array(p);this.vStart=new Int32Array(p+1);this.vTris=new Int32Array(p);this.wStart=new Int32Array(p+1);this.wList=new Int32Array(p);this.bestV=new Int32Array(p);this.bestC=new Float64Array(p);this.near=new Int32Array(p);}
 evalG(q,o,x,y,z){return q[o]*x*x+q[o+1]*y*y+q[o+2]*z*z+2*(q[o+3]*x*y+q[o+4]*x*z+q[o+5]*y*z)+2*(q[o+6]*x+q[o+7]*y+q[o+8]*z)+q[o+9];}
 evalA(uw,vw,x,y,z){const q=this.aq,K=this.K,A=this.A,o=uw*this.S,w=q[o+10];let e=this.evalG(q,o,x,y,z);for(let k=0,g=o+11,a=vw*K;k<K;k++,g+=4,a++){const v=A[a];e+=v*(w*v-2*(q[g]*x+q[g+1]*y+q[g+2]*z+q[g+3]));}return e>0?e:0;}
 // Cheapest wedge of v that can take uw's corners (same material); -1 when v has none.
 wedge(uw,v){const m=this.wm[uw],x=this.P[v*3],y=this.P[v*3+1],z=this.P[v*3+2];let best=-1,cost=Infinity;for(let i=this.wStart[v];i<this.wStart[v+1];i++){const vw=this.wList[i];if(this.wm[vw]!==m)continue;const c=this.evalA(uw,vw,x,y,z);if(c<cost){cost=c;best=vw;}}this.lastCost=cost;return best;}
 cost(u,v){const x=this.P[v*3],y=this.P[v*3+1],z=this.P[v*3+2],o=u*11;let e=Math.max(0,this.evalG(this.gq,o,x,y,z));for(let i=this.wStart[u];i<this.wStart[u+1];i++){const uw=this.wList[i];if(!(this.aq[uw*this.S+10]>0))continue;if(this.wedge(uw,v)<0)return Infinity;e+=this.lastCost;}return e/Math.max(this.gq[o+10],1e-30);}
 run(corners,materials,n,positions,posOf,isLocked,uvScaleOf,target){
  if(n>this.cap)this.grow(Math.max(n,this.cap*2));const {tw,P,A,K,S,gq,aq,wp,wm,global,locked,touched,mark,count,vStart,vTris,wStart,wList,bestV,bestC,near,source}=this;
  // Local positions and wedges (a wedge = vertex + material, so material borders behave like UV seams).
  const pMap=new Map(),wMap=new Map();let np=0,nw=0,cx=0,cy=0,cz=0;
  for(let i=0;i<n*3;i++){const g=corners[i],m=materials[(i/3)|0],key=m*4294967296+g;let w=wMap.get(key);if(w===undefined){const gp=posOf[g];let p=pMap.get(gp);if(p===undefined){p=np++;pMap.set(gp,p);P[p*3]=positions[gp*3];P[p*3+1]=positions[gp*3+1];P[p*3+2]=positions[gp*3+2];cx+=P[p*3];cy+=P[p*3+1];cz+=P[p*3+2];locked[p]=isLocked(gp)?1:0;}w=nw++;wMap.set(key,w);wp[w]=p;wm[w]=m;global[w]=g;}tw[i]=w;}
  cx/=np;cy/=np;cz/=np;let size=0;for(let p=0;p<np;p++){P[p*3]-=cx;P[p*3+1]-=cy;P[p*3+2]-=cz;size=Math.max(size,Math.abs(P[p*3]),Math.abs(P[p*3+1]),Math.abs(P[p*3+2]));}size=size||1;for(let i=0;i<np*3;i++)P[i]/=size;
  // Attribute weights turn every deviation into a distance: UV slip in (half) surface length, colour changes over half an edge,
  // normal bends over two edges (shading shows them long before the outline does).
  let edge=0,area=0;const uvArea=[0,0];for(let t=0;t<n;t++){const a=tw[t*3],b=tw[t*3+1],c=tw[t*3+2],pa=wp[a]*3,pb=wp[b]*3,pc=wp[c]*3,ux=P[pb]-P[pa],uy=P[pb+1]-P[pa+1],uz=P[pb+2]-P[pa+2],vx=P[pc]-P[pa],vy=P[pc+1]-P[pa+1],vz=P[pc+2]-P[pa+2];edge+=Math.sqrt(ux*ux+uy*uy+uz*uz);area+=Math.hypot(uy*vz-uz*vy,uz*vx-ux*vz,ux*vy-uy*vx);
   for(let s=0;s<2;s++){const o=uvScaleOf[s];if(o<0)continue;const A0=global[a]*K+o,B0=global[b]*K+o,C0=global[c]*K+o;uvArea[s]+=Math.abs((source[B0]-source[A0])*(source[C0+1]-source[A0+1])-(source[C0]-source[A0])*(source[B0+1]-source[A0+1]));}}
  edge/=n;const weight=new Float64Array(K).fill(.5*edge);weight.fill(2*edge,0,3);for(let s=0;s<2;s++)if(uvScaleOf[s]>=0)weight[uvScaleOf[s]]=weight[uvScaleOf[s]+1]=uvArea[s]>1e-20?Math.min(.5*Math.sqrt(area/uvArea[s]),1e6):0;
  for(let w=0;w<nw;w++)for(let k=0;k<K;k++)A[w*K+k]=source[global[w]*K+k]*weight[k];
  // Wedges per position.
  wStart.fill(0,0,np+1);for(let w=0;w<nw;w++)wStart[wp[w]+1]++;for(let p=0;p<np;p++)wStart[p+1]+=wStart[p];{const at=wStart.slice(0,np);for(let w=0;w<nw;w++)wList[at[wp[w]]++]=w;}
  gq.fill(0,0,np*11);aq.fill(0,0,nw*S);
  const plane=(q,o,nx,ny,nz,d,w)=>{q[o]+=w*nx*nx;q[o+1]+=w*ny*ny;q[o+2]+=w*nz*nz;q[o+3]+=w*nx*ny;q[o+4]+=w*nx*nz;q[o+5]+=w*ny*nz;q[o+6]+=w*nx*d;q[o+7]+=w*ny*d;q[o+8]+=w*nz*d;q[o+9]+=w*d*d;};
  const edges=new Map();
  for(let t=0;t<n;t++){const a=tw[t*3],b=tw[t*3+1],c=tw[t*3+2],pa=wp[a],pb=wp[b],pc=wp[c],x0=P[pa*3],y0=P[pa*3+1],z0=P[pa*3+2],ux=P[pb*3]-x0,uy=P[pb*3+1]-y0,uz=P[pb*3+2]-z0,vx=P[pc*3]-x0,vy=P[pc*3+1]-y0,vz=P[pc*3+2]-z0;let nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;const l=Math.sqrt(nx*nx+ny*ny+nz*nz);
   for(const [i,j,k] of [[pa,pb,pc],[pb,pc,pa],[pc,pa,pb]]){const key=i<j?i*1048576+j:j*1048576+i,e=edges.get(key);if(e)e[2]++;else edges.set(key,[i,j,1,k,t]);}
   if(!(l>1e-24))continue;nx/=l;ny/=l;nz/=l;const d=-(nx*x0+ny*y0+nz*z0),w=l;
   for(const p of [pa,pb,pc]){plane(gq,p*11,nx,ny,nz,d,w);gq[p*11+10]+=w;}
   const uu=ux*ux+uy*uy+uz*uz,uv=ux*vx+uy*vy+uz*vz,vv=vx*vx+vy*vy+vz*vz,den=uu*vv-uv*uv;if(!(den>1e-30))continue;
   for(let k=0;k<K;k++){const a0=A[a*K+k],da=A[b*K+k]-a0,db=A[c*K+k]-a0,s=(vv*da-uv*db)/den,r=(uu*db-uv*da)/den,gx=ux*s+vx*r,gy=uy*s+vy*r,gz=uz*s+vz*r,g0=a0-gx*x0-gy*y0-gz*z0;
    for(const q of [a,b,c]){const o=q*S,g=o+11+k*4;plane(aq,o,gx,gy,gz,g0,w);aq[g]+=w*gx;aq[g+1]+=w*gy;aq[g+2]+=w*gz;aq[g+3]+=w*g0;}}
   for(const q of [a,b,c])aq[q*S+10]+=w;}
  // Open borders hold their line: a plane through the edge, perpendicular to its triangle.
  for(const [i,j,uses,,t] of edges.values()){if(uses!==1||locked[i]&&locked[j])continue;const a=wp[tw[t*3]]*3,b=wp[tw[t*3+1]]*3,c=wp[tw[t*3+2]]*3,ux=P[b]-P[a],uy=P[b+1]-P[a+1],uz=P[b+2]-P[a+2],vx=P[c]-P[a],vy=P[c+1]-P[a+1],vz=P[c+2]-P[a+2],fx=uy*vz-uz*vy,fy=uz*vx-ux*vz,fz=ux*vy-uy*vx,ex=P[j*3]-P[i*3],ey=P[j*3+1]-P[i*3+1],ez=P[j*3+2]-P[i*3+2];let nx=ey*fz-ez*fy,ny=ez*fx-ex*fz,nz=ex*fy-ey*fx;const l=Math.sqrt(nx*nx+ny*ny+nz*nz);if(!(l>1e-24))continue;nx/=l;ny/=l;nz/=l;const d=-(nx*P[i*3]+ny*P[i*3+1]+nz*P[i*3+2]),w=(ex*ex+ey*ey+ez*ez)*4;plane(gq,i*11,nx,ny,nz,d,w);plane(gq,j*11,nx,ny,nz,d,w);}
  let live=n,worst=0,stamp=1,relaxed=false;touched.fill(0,0,np);mark.fill(0,0,np);
  const order=[];
  for(let pass=1;pass<64&&live>target;pass++){
   vStart.fill(0,0,np+1);for(let i=0;i<live*3;i++)vStart[wp[tw[i]]+1]++;for(let p=0;p<np;p++)vStart[p+1]+=vStart[p];{const at=vStart.slice(0,np);for(let i=0;i<live*3;i++)vTris[at[wp[tw[i]]]++]=(i/3)|0;}
   order.length=0;
   for(let u=0;u<np;u++){if(locked[u]||vStart[u]===vStart[u+1])continue;let nn=0;stamp++;
    for(let i=vStart[u];i<vStart[u+1];i++){const t=vTris[i]*3;for(let k=0;k<3;k++){const v=wp[tw[t+k]];if(v===u)continue;if(mark[v]!==stamp){mark[v]=stamp;count[v]=0;near[nn++]=v;}count[v]++;}}
    let border=false,odd=false;for(let i=0;i<nn;i++){if(count[near[i]]===1)border=true;else if(count[near[i]]>2)odd=true;}if(odd)continue;
    let best=Infinity,to=-1;for(let i=0;i<nn;i++){const v=near[i];if(border&&count[v]!==1)continue;const c=this.cost(u,v);if(c<best){best=c;to=v;}}
    if(to>=0&&best<Infinity){bestV[u]=to;bestC[u]=best;order.push(u);}}
   if(!order.length)break;order.sort((a,b)=>bestC[a]-bestC[b]||a-b);
   const limit=bestC[order[Math.min(order.length-1,Math.max(0,Math.ceil((live-target)/2)-1))]]*1.5+1e-18;let removed=0;const cap=relaxed?Infinity:limit;
   for(const u of order){if(bestC[u]>cap||live-removed<=target)break;const v=bestV[u];if(touched[u]===pass||touched[v]===pass)continue;
    // Link condition: the two rings may only meet at the triangles that disappear.
    stamp++;let shared=0,common=0;for(let i=vStart[v];i<vStart[v+1];i++){const t=vTris[i]*3;for(let k=0;k<3;k++){const p=wp[tw[t+k]];if(p!==v)mark[p]=stamp;}}
    const seen=++stamp;for(let i=vStart[u];i<vStart[u+1];i++){const t=vTris[i]*3;let has=false;for(let k=0;k<3;k++){const p=wp[tw[t+k]];if(p===v)has=true;}if(has)shared++;for(let k=0;k<3;k++){const p=wp[tw[t+k]];if(p!==u&&p!==v&&mark[p]===seen-1){common++;mark[p]=seen;}}}
    if(common!==shared)continue;
    let flip=false;const vx=P[v*3],vy=P[v*3+1],vz=P[v*3+2];
    for(let i=vStart[u];i<vStart[u+1]&&!flip;i++){const t=vTris[i]*3;let a=wp[tw[t]],b=wp[tw[t+1]],c=wp[tw[t+2]];if(a===v||b===v||c===v)continue;while(a!==u){const s=a;a=b;b=c;c=s;}
     const bx=P[b*3],by=P[b*3+1],bz=P[b*3+2],ex=P[c*3]-bx,ey=P[c*3+1]-by,ez=P[c*3+2]-bz,ox=P[u*3]-bx,oy=P[u*3+1]-by,oz=P[u*3+2]-bz,wx=vx-bx,wy=vy-by,wz=vz-bz;
     const n0x=ey*oz-ez*oy,n0y=ez*ox-ex*oz,n0z=ex*oy-ey*ox,n1x=ey*wz-ez*wy,n1y=ez*wx-ex*wz,n1z=ex*wy-ey*wx,d=n0x*n1x+n0y*n1y+n0z*n1z,l0=n0x*n0x+n0y*n0y+n0z*n0z,l1=n1x*n1x+n1y*n1y+n1z*n1z,ee=ex*ex+ey*ey+ez*ez;
     if(!(l1>1e-6*ee*ee)&&l1<l0||d<=.25*Math.sqrt(l0*l1))flip=true;}
    if(flip)continue;
    for(let i=wStart[u];i<wStart[u+1];i++){const uw=wList[i];if(!(aq[uw*S+10]>0)){near[i-wStart[u]]=-1;continue;}near[i-wStart[u]]=this.wedge(uw,v);}
    for(let i=vStart[u];i<vStart[u+1];i++){const t=vTris[i]*3;for(let k=0;k<3;k++)touched[wp[tw[t+k]]]=pass;}
    for(let i=vStart[u];i<vStart[u+1];i++){const t=vTris[i]*3;for(let k=0;k<3;k++){const w=tw[t+k];if(wp[w]!==u)continue;let to=-1;for(let j=wStart[u];j<wStart[u+1];j++)if(wList[j]===w)to=near[j-wStart[u]];if(to<0)to=this.wedge(w,v);tw[t+k]=to;}}
    for(let i=0;i<11;i++)gq[v*11+i]+=gq[u*11+i];for(let i=wStart[u];i<wStart[u+1];i++){const to=near[i-wStart[u]];if(to>=0){const a=to*S,b=wList[i]*S;for(let k=0;k<S;k++)aq[a+k]+=aq[b+k];}}
    touched[v]=touched[u]=pass;removed+=shared;if(bestC[u]>worst)worst=bestC[u];}
   let out=0;for(let t=0;t<live;t++){const a=tw[t*3],b=tw[t*3+1],c=tw[t*3+2],pa=wp[a],pb=wp[b],pc=wp[c];if(pa===pb||pb===pc||pc===pa)continue;tw[out*3]=a;tw[out*3+1]=b;tw[out*3+2]=c;out++;}
   if(out===live){if(relaxed)break;relaxed=true;}else relaxed=false;live=out;// the cheapest ones may all be blocked: look at the rest once
  }
  let error=Math.sqrt(worst)*size;
  // Loose small parts that cannot get simpler disappear once they are smaller than the error they add.
  if(live>target){
   const parent=near;for(let p=0;p<np;p++)parent[p]=p;const find=p=>{while(parent[p]!==p)p=parent[p]=parent[parent[p]];return p;};for(let t=0;t<live;t++){const a=find(wp[tw[t*3]]);parent[find(wp[tw[t*3+1]])]=a;parent[find(wp[tw[t*3+2]])]=a;}
   const parts=new Map();for(let t=0;t<live;t++){const r=find(wp[tw[t*3]]);let q=parts.get(r);if(!q)parts.set(r,q={root:r,tris:0,min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity],locked:false});q.tris++;for(let k=0;k<3;k++){const p=wp[tw[t*3+k]];if(locked[p])q.locked=true;for(let a=0;a<3;a++){q.min[a]=Math.min(q.min[a],P[p*3+a]);q.max[a]=Math.max(q.max[a],P[p*3+a]);}}}
   if(parts.size>1){const drop=new Set();let left=live;for(const q of [...parts.values()].filter(q=>!q.locked).map(q=>({...q,r:Math.hypot(...q.max.map((v,a)=>v-q.min[a]))/2})).sort((a,b)=>a.r-b.r||a.root-b.root)){if(left<=target||left-q.tris<=0)break;drop.add(q.root);left-=q.tris;error=Math.max(error,q.r*size);}
    if(drop.size){let out=0;for(let t=0;t<live;t++){if(drop.has(find(wp[tw[t*3]])))continue;for(let k=0;k<3;k++)tw[out*3+k]=tw[t*3+k];out++;}live=out;}}
  }
  const result=new Uint32Array(live*3),mats=new Uint16Array(live);for(let i=0;i<live*3;i++)result[i]=global[tw[i]];for(let t=0;t<live;t++)mats[t]=wm[tw[t*3]];
  return {triangles:result,materials:mats,error};
 }
}

export function buildDenseMesh(input,{progress=()=>{}}={}){
 const vertexCount=input.positions.length/3,indices=input.indices,sourceTriangles=indices.length/3;
 if(!Number.isInteger(vertexCount)||!Number.isInteger(sourceTriangles)||!sourceTriangles)throw Error('삼각형으로 된 메시가 필요해요.');
 if(sourceTriangles>denseMaximumTriangles)throw Error('고밀도 메시는 삼각형 '+denseMaximumTriangles.toLocaleString('en-US')+'개까지 만들 수 있어요(이 메시: '+sourceTriangles.toLocaleString('en-US')+'개). 메시를 여러 부분으로 나눠 주세요.');
 // Attributes per vertex: normal 3, uv 2, [uv1 2], [colour 4].
 const hasUV1=!!input.uvs1,hasColor=!!input.colors,K=5+(hasUV1?2:0)+(hasColor?4:0),raw=new Float32Array(vertexCount*(3+K)),stride=3+K;
 let normals=input.normals;
 if(!normals){normals=new Float32Array(vertexCount*3);const p=input.positions;for(let i=0;i<indices.length;i+=3){const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3,ux=p[b]-p[a],uy=p[b+1]-p[a+1],uz=p[b+2]-p[a+2],vx=p[c]-p[a],vy=p[c+1]-p[a+1],vz=p[c+2]-p[a+2],n=[uy*vz-uz*vy,uz*vx-ux*vz,ux*vy-uy*vx];for(const q of [a,b,c])for(let k=0;k<3;k++)normals[q+k]+=n[k];}for(let i=0;i<normals.length;i+=3){const l=Math.hypot(normals[i],normals[i+1],normals[i+2])||1;for(let k=0;k<3;k++)normals[i+k]/=l;}}
 for(let v=0;v<vertexCount;v++){const o=v*stride;for(let k=0;k<3;k++){raw[o+k]=input.positions[v*3+k]+0;raw[o+3+k]=normals[v*3+k]+0;}if(input.uvs){raw[o+6]=input.uvs[v*2]+0;raw[o+7]=input.uvs[v*2+1]+0;}let at=o+8;if(hasUV1){raw[at++]=input.uvs1[v*2]+0;raw[at++]=input.uvs1[v*2+1]+0;}if(hasColor)for(let k=0;k<4;k++)raw[at++]=input.colors[v*4+k]+0;}
 for(let i=0;i<raw.length;i++)if(!Number.isFinite(raw[i]))throw Error('메시에 숫자가 아닌 값이 있어요. 원본을 다시 내보내 주세요.');
 for(let i=0;i<indices.length;i++)if(!(indices[i]>=0&&indices[i]<vertexCount))throw Error('메시의 정점 번호가 범위를 벗어났어요.');
 const welded=weld(new Uint32Array(raw.buffer),stride,vertexCount),V=welded.unique,wedgeSource=welded.first;
 const pos=new Float32Array(V*3),attributes=new Float32Array(V*K);for(let i=0;i<V;i++){const o=wedgeSource[i]*stride;for(let k=0;k<3;k++)pos[i*3+k]=raw[o+k];for(let k=0;k<K;k++)attributes[i*K+k]=raw[o+3+k];}
 const points=weld(new Uint32Array(pos.buffer),3,V),posOf=points.ids,PN=points.unique,positions=new Float32Array(PN*3);for(let i=0;i<PN;i++)for(let k=0;k<3;k++)positions[i*3+k]=pos[points.first[i]*3+k];
 const ranges=(input.groups?.length?input.groups:[{start:0,count:indices.length,materialIndex:0}]).filter(g=>g.count>0);if(ranges.length>65535)throw Error('메시의 재질 구역이 너무 많아요.');
 // All levels append here; a cluster is a range of it.
 let store=new Uint32Array(Math.ceil(indices.length*2.2)+4096),used=0;const clusters=[];
 const reserve=n=>{if(used+n>store.length){const next=new Uint32Array(Math.max(store.length*1.5|0,used+n));next.set(store.subarray(0,used));store=next;}};
 let triangles=new Uint32Array(indices.length),materials=new Uint16Array(sourceTriangles),kept=0;
 for(const [m,g] of ranges.entries())for(let i=g.start;i+2<g.start+g.count&&i+2<indices.length;i+=3){const a=welded.ids[indices[i]],b=welded.ids[indices[i+1]],c=welded.ids[indices[i+2]];if(posOf[a]===posOf[b]||posOf[b]===posOf[c]||posOf[c]===posOf[a]||kept>=sourceTriangles)continue;triangles[kept*3]=a;triangles[kept*3+1]=b;triangles[kept*3+2]=c;materials[kept++]=m;}
 if(!kept)throw Error('메시의 삼각형이 모두 크기가 없어요.');
 const local=new Int32Array(PN).fill(-1);// scratch: global position → local index
 // Greedy cluster growth: add the neighbouring triangle that keeps the cluster round and leaves no orphans.
 function clusterize(tris,mats,n,make){
  const lp=new Int32Array(n*3);let np=0;const list=new Uint32Array(Math.min(PN,n*3));
  for(let i=0;i<n*3;i++){const g=posOf[tris[i]];let p=local[g];if(p<0){p=np++;local[g]=p;list[p]=g;}lp[i]=p;}for(let p=0;p<np;p++)local[list[p]]=-1;
  const start=new Int32Array(np+1);for(let i=0;i<n*3;i++)start[lp[i]+1]++;for(let p=0;p<np;p++)start[p+1]+=start[p];const at=start.slice(0,np),fan=new Int32Array(n*3);for(let i=0;i<n*3;i++)fan[at[lp[i]]++]=(i/3)|0;
  // Neighbour across each edge (first other triangle with both positions).
  const adj=new Int32Array(n*3).fill(-1);for(let t=0;t<n;t++)for(let k=0;k<3;k++){const a=lp[t*3+k],b=lp[t*3+(k+1)%3];for(let i=start[a];i<start[a+1];i++){const o=fan[i];if(o===t)continue;if(lp[o*3]===b||lp[o*3+1]===b||lp[o*3+2]===b){adj[t*3+k]=o;break;}}}
  const center=new Float32Array(n*3);let area=0;const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(let t=0;t<n;t++){const a=posOf[tris[t*3]]*3,b=posOf[tris[t*3+1]]*3,c=posOf[tris[t*3+2]]*3,ux=positions[b]-positions[a],uy=positions[b+1]-positions[a+1],uz=positions[b+2]-positions[a+2],vx=positions[c]-positions[a],vy=positions[c+1]-positions[a+1],vz=positions[c+2]-positions[a+2];area+=Math.hypot(uy*vz-uz*vy,uz*vx-ux*vz,ux*vy-uy*vx)/2;for(let k=0;k<3;k++){const v=(positions[a+k]+positions[b+k]+positions[c+k])/3;center[t*3+k]=v;if(v<min[k])min[k]=v;if(v>max[k])max[k]=v;}}
  const T=denseClusterTriangles,wanted=Math.max(1,Math.ceil(n/T)),inverse=1/Math.max(Math.sqrt(area/n*T/Math.PI),1e-30),jump=Math.hypot(...max.map((v,k)=>v-min[k]))/Math.cbrt(wanted)+1e-30;
  const order=mortonOrder(center,n),done=new Uint8Array(n),inFront=new Int32Array(n).fill(-1),front=[],member=new Int32Array(T);let cursor=0,next=-1,serial=0,left=n;
  const free=t=>{let c=0;for(let k=0;k<3;k++){const o=adj[t*3+k];if(o>=0&&!done[o])c++;}return c;};
  while(left){
   let seed=next;if(seed<0||done[seed]){while(done[order[cursor]])cursor++;seed=order[cursor];}
   const mat=mats[seed],id=serial++;let size=0,cx=0,cy=0,cz=0,at=seed;front.length=0;
   for(;;){member[size++]=at;done[at]=1;left--;cx+=(center[at*3]-cx)/size;cy+=(center[at*3+1]-cy)/size;cz+=(center[at*3+2]-cz)/size;
    for(let k=0;k<3;k++){const o=adj[at*3+k];if(o>=0&&!done[o]&&mats[o]===mat&&inFront[o]!==id){inFront[o]=id;front.push(o);}}
    if(size===T||!left)break;let best=Infinity,pick=-1;
    for(let i=0;i<front.length;i++){const t=front[i];if(done[t]){front[i]=front[front.length-1];front.pop();i--;continue;}const x=center[t*3]-cx,y=center[t*3+1]-cy,z=center[t*3+2]-cz,f=free(t),s=Math.sqrt(x*x+y*y+z*z)*inverse+f*.25-(f===0?1e6:0);if(s<best){best=s;pick=t;}}
    if(pick<0){while(cursor<n&&done[order[cursor]])cursor++;let i=cursor,tries=0;while(i<n&&(done[order[i]]||mats[order[i]]!==mat)&&tries<256){i++;tries++;}if(i<n&&!done[order[i]]&&mats[order[i]]===mat&&Math.hypot(center[order[i]*3]-cx,center[order[i]*3+1]-cy,center[order[i]*3+2]-cz)<jump)pick=order[i];}
    if(pick<0)break;at=pick;}
   // Next seed: the open neighbour with the fewest free neighbours of its own.
   next=-1;let few=9;for(const t of front)if(!done[t]){const f=free(t);if(f<few){few=f;next=t;}}
   make(member,size,mat);
  }
 }
 const makeCluster=(tris,self)=>(member,size,mat)=>{
  reserve(size*3);const first=used,min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];for(let i=0;i<size;i++)for(let k=0;k<3;k++){const w=tris[member[i]*3+k];store[used++]=w;const p=posOf[w]*3;for(let a=0;a<3;a++){const v=positions[p+a];if(v<min[a])min[a]=v;if(v>max[a])max[a]=v;}}
  const c=min.map((v,k)=>(v+max[k])/2);let r=0;for(let i=first;i<used;i++){const p=posOf[store[i]]*3;r=Math.max(r,Math.hypot(positions[p]-c[0],positions[p+1]-c[1],positions[p+2]-c[2]));}
  clusters.push({first,count:size*3,material:mat,min,max,sphere:self?self.sphere:sphereOver([[...c,r]]),error:self?self.error:0,parent:null,parentError:ROOT});return clusters.length-1;
 };
 let pending=[];{const make=makeCluster(triangles,null);clusterize(triangles,materials,kept,(m,s,g)=>pending.push(make(m,s,g)));}
 const leaves=pending.length;progress(.1);triangles=materials=null;
 const owner=new Int32Array(PN).fill(-1),fixed=new Uint8Array(PN),simplifier=new Simplifier(attributes,K),uvScaleOf=[3,hasUV1?5:-1].map((o,i)=>i&&!hasUV1?-1:o);
 // Vertices shared with a neighbouring mesh (one model, several materials) never move, or the two would part.
 if(input.pinned)for(let v=0;v<vertexCount;v++)if(input.pinned[v])fixed[posOf[welded.ids[v]]]=1;
let spent=0,levels=1;
 for(let level=0;pending.length>1&&level<40;level++){
  // Shared positions between clusters → neighbour weights.
  const n=pending.length,centers=new Float32Array(n*3);pending.forEach((c,i)=>{const q=clusters[c];for(let k=0;k<3;k++)centers[i*3+k]=(q.min[k]+q.max[k])/2;});
  const links=Array.from({length:n},()=>new Map()),lastSeen=new Int32Array(PN).fill(-1),heads=new Int32Array(PN).fill(-1);let nodes=0;let size=0;for(const c of pending)size+=clusters[c].count;const nodeCluster=new Int32Array(size),nodeNext=new Int32Array(size);
  for(let i=0;i<n;i++){const c=clusters[pending[i]];for(let j=c.first;j<c.first+c.count;j++){const p=posOf[store[j]];if(lastSeen[p]===i)continue;lastSeen[p]=i;for(let e=heads[p];e>=0;e=nodeNext[e]){const o=nodeCluster[e];links[i].set(o,(links[i].get(o)||0)+1);links[o].set(i,(links[o].get(i)||0)+1);}nodeCluster[nodes]=i;nodeNext[nodes]=heads[p];heads[p]=nodes++;}}
  const order=mortonOrder(centers,n),groupOf=new Int32Array(n).fill(-1),groups=[];let cursor=0,left=n,next=-1;
  while(left){let seed=next;if(seed<0||groupOf[seed]>=0){while(groupOf[order[cursor]]>=0)cursor++;seed=order[cursor];}const g=groups.length,members=[],weight=new Map();groups.push(members);let at=seed;
   for(;;){members.push(at);groupOf[at]=g;left--;weight.delete(at);for(const [o,w] of links[at])if(groupOf[o]<0)weight.set(o,(weight.get(o)||0)+w);if(members.length>=GROUP||!left)break;let best=-1,pick=-1;for(const [o,w] of weight){let total=0;for(const x of links[o].values())total+=x;const s=w/Math.max(total,1)+w*1e-3;if(s>best||s===best&&o<pick){best=s;pick=o;}}
    if(pick<0){while(cursor<n&&groupOf[order[cursor]]>=0)cursor++;if(cursor>=n)break;pick=order[cursor];}at=pick;}
   next=-1;let best=-1;for(const [o,w] of weight)if(w>best||w===best&&o<next){best=w;next=o;}}
  // Small leftovers join the neighbour they share most with.
  for(let g=0;g<groups.length;g++){if(!groups[g].length||groups[g].length>=GROUP/2)continue;const weight=new Map();for(const m of groups[g])for(const [o,w] of links[m])if(groupOf[o]!==g)weight.set(groupOf[o],(weight.get(groupOf[o])||0)+w);let best=-1,to=-1;for(const [o,w] of weight)if(groups[o].length+groups[g].length<=GROUP_MAX&&(w>best||w===best&&o<to)){best=w;to=o;}if(to>=0){for(const m of groups[g]){groupOf[m]=to;groups[to].push(m);}groups[g]=[];}}
  // A position used by two groups is a border and stays.
  owner.fill(-1);for(let i=0;i<n;i++){const c=clusters[pending[i]],g=groupOf[i];for(let j=c.first;j<c.first+c.count;j++){const p=posOf[store[j]];if(owner[p]===-1)owner[p]=g;else if(owner[p]!==g)owner[p]=-2;}}
  const following=[];let simplified=0;
  for(const members of groups){if(!members.length)continue;members.sort((a,b)=>a-b);const own=members.map(i=>clusters[pending[i]]),count=own.reduce((s,c)=>s+c.count,0),tris=new Uint32Array(count),mats=new Uint16Array(count/3);let at=0;for(const c of own){tris.set(store.subarray(c.first,c.first+c.count),at);mats.fill(c.material,at/3,(at+c.count)/3);at+=c.count;}
   const n=count/3,result=simplifier.run(tris,mats,n,positions,posOf,p=>owner[p]===-2||fixed[p],uvScaleOf,Math.max(1,n>>1));spent+=n;
   const total=result.materials.length;if(total>n*.85||!total){for(const i of members)following.push(pending[i]);continue;}
   simplified++;const sphere=sphereOver(own.map(c=>c.sphere)),error=Math.fround(Math.max(result.error,...own.map(c=>c.error))*1.000001+1e-20);for(const c of own){c.parent=sphere;c.parentError=error;}
   const make=makeCluster(result.triangles,{sphere,error});clusterize(result.triangles,result.materials,total,(m,s,g)=>following.push(make(m,s,g)));
   progress(Math.min(.98,.1+.88*spent/(kept*2.1)));
  }
  if(!simplified)break;pending=following;levels++;
 }
 // Order: material range, then the largest parent error first — a far view needs only the front of each range.
 clusters.forEach((c,i)=>{c.id=i;});const sorted=[...clusters].sort((a,b)=>a.material-b.material||b.parentError-a.parentError||a.id-b.id);
 const remap=new Int32Array(V).fill(-1);let vertices=0;const vertexOrder=new Uint32Array(V);let total=0;for(const c of sorted)total+=c.count;const out=new Uint32Array(total);let at=0;
 // Vertex numbers follow the finest clusters so neighbouring triangles read neighbouring memory.
 for(const c of clusters)if(c.error===0||c.id<leaves)for(let i=c.first;i<c.first+c.count;i++){const w=store[i];if(remap[w]<0){remap[w]=vertices;vertexOrder[vertices++]=w;}}
 const table=new ArrayBuffer(sorted.length*CLUSTER_WORDS*4),F=new Float32Array(table),U=new Uint32Array(table),rangeRows=ranges.map(g=>({start:g.start,count:g.count,materialIndex:g.materialIndex||0,first:0,clusters:0}));
 sorted.forEach((c,i)=>{const o=i*CLUSTER_WORDS;for(let k=0;k<3;k++){F[o+k]=(c.min[k]+c.max[k])/2;F[o+3+k]=(c.max[k]-c.min[k])/2*1.00001+1e-12;}F.set(c.sphere,o+6);F[o+10]=c.error;F.set(c.parent||c.sphere,o+11);F[o+15]=c.parentError;U[o+16]=at;U[o+17]=c.count;U[o+18]=c.material;U[o+19]=0;for(let j=c.first;j<c.first+c.count;j++)out[at++]=remap[store[j]];const r=rangeRows[c.material];if(!r.clusters++)r.first=i;});
 const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];for(let i=0;i<PN*3;i++){const k=i%3;if(positions[i]<min[k])min[k]=positions[i];if(positions[i]>max[k])max[k]=positions[i];}
 const bounds=sphereOver(sorted.map(c=>c.parent||c.sphere)),pick=(offset,width)=>{const a=new Float32Array(vertices*width);for(let i=0;i<vertices;i++)for(let k=0;k<width;k++)a[i*width+k]=attributes[vertexOrder[i]*K+offset+k];return a;};
 const finalPositions=new Float32Array(vertices*3);for(let i=0;i<vertices;i++)for(let k=0;k<3;k++)finalPositions[i*3+k]=pos[vertexOrder[i]*3+k];
 progress(1);
 return {sourceTriangles,vertices,levels,leafClusters:leaves,clusterCount:sorted.length,min,max,bounds,ranges:rangeRows,clusters:table,indices:out,positions:finalPositions,normals:pick(0,3),uvs:pick(3,2),uvs1:hasUV1?pick(5,2):null,colors:hasColor?pick(5+(hasUV1?2:0),4):null};
}

// Triangles of the uniform cut at one object-space error (the same rule the GPU applies per pixel).
export function denseCut(mesh,error){const F=new Float32Array(mesh.clusters),U=new Uint32Array(mesh.clusters),out=[];for(let i=0;i<mesh.clusterCount;i++){const o=i*CLUSTER_WORDS;if(F[o+10]<=error&&F[o+15]>error)out.push({first:U[o+16],count:U[o+17],material:U[o+18]});}return out;}
// Light stand-in for everything that is not the dense renderer: picking, outlines, ray tracing, distance fields, older GPUs.
export function denseFallback(mesh,limit=12000){
 const errors=[...new Set(Array.from({length:mesh.clusterCount},(_,i)=>new Float32Array(mesh.clusters,i*CLUSTER_WORDS*4,16)[10]))].sort((a,b)=>a-b),triangles=e=>denseCut(mesh,e).reduce((n,c)=>n+c.count/3,0);
 let lo=0,hi=errors.length-1;while(lo<hi){const mid=(lo+hi)>>1;if(triangles(errors[mid])<=limit)hi=mid;else lo=mid+1;}
 const chosen=denseCut(mesh,errors[lo]),present=new Set(chosen.map(c=>c.material)),table=new Uint32Array(mesh.clusters);
 // A small material can be gone at this distance; its coarsest cluster keeps the slot (and its draw) alive.
 for(const [material,r] of mesh.ranges.entries())if(r.clusters&&!present.has(material))chosen.push({first:table[r.first*CLUSTER_WORDS+16],count:table[r.first*CLUSTER_WORDS+17],material});
 const cut=chosen.sort((a,b)=>a.material-b.material||a.first-b.first),remap=new Map(),indices=[],groups=mesh.ranges.map(r=>({start:0,count:0,materialIndex:r.materialIndex}));
 for(const c of cut){const g=groups[c.material];if(!g.count)g.start=indices.length;for(let i=c.first;i<c.first+c.count;i++){const v=mesh.indices[i];let n=remap.get(v);if(n===undefined)remap.set(v,n=remap.size);indices.push(n);}g.count+=c.count;}
 const take=(a,w)=>{if(!a)return null;const out=new Float32Array(remap.size*w);for(const [v,n] of remap)for(let k=0;k<w;k++)out[n*w+k]=a[v*w+k];return out;};
 return {error:errors[lo],groups,indices:Uint32Array.from(indices),positions:take(mesh.positions,3),normals:take(mesh.normals,3),uvs:take(mesh.uvs,2),uvs1:take(mesh.uvs1,2),colors:take(mesh.colors,4)};
}

// File: 'HBDENSE1', u32 json bytes, json (counts, section table), sections. Indices are zigzag deltas in 7-bit bytes.
export function encodeDenseMesh(mesh,meta={}){
 const fallback=denseFallback(mesh),sections=[],table={};let offset=0;const add=(name,bytes)=>{const b=Buffer.from(bytes.buffer||bytes,bytes.byteOffset||0,bytes.byteLength);table[name]=[offset,b.length];sections.push(b);const pad=-b.length&3;if(pad)sections.push(Buffer.alloc(pad));offset+=b.length+pad;};
 const packed=Buffer.allocUnsafe(mesh.indices.length*5);let n=0,last=0;for(let i=0;i<mesh.indices.length;i++){const d=mesh.indices[i]-last;last=mesh.indices[i];let z=d>=0?d*2:-d*2-1;while(z>=128){packed[n++]=z%128|128;z=Math.floor(z/128);}packed[n++]=z;}
 for(const [name,a] of [['fallbackPositions',fallback.positions],['fallbackNormals',fallback.normals],['fallbackUVs',fallback.uvs],['fallbackUVs1',fallback.uvs1],['fallbackColors',fallback.colors],['fallbackIndices',fallback.indices],['clusters',new Uint8Array(mesh.clusters)],['positions',mesh.positions],['normals',mesh.normals],['uvs',mesh.uvs],['uvs1',mesh.uvs1],['colors',mesh.colors],['indices',packed.subarray(0,n)]])if(a)add(name,a);
 const {sourceTriangles,vertices,levels,leafClusters,clusterCount,min,max,bounds,ranges}=mesh,info={version:denseMeshVersion,...meta,sourceTriangles,vertices,indexCount:mesh.indices.length,levels,leafClusters,clusterCount,min,max,bounds,ranges,fallback:{error:fallback.error,groups:fallback.groups,triangles:fallback.indices.length/3},sections:table};
 let json=Buffer.from(JSON.stringify(info));json=Buffer.concat([json,Buffer.alloc(-(json.length+12)&3,32)]);const head=Buffer.alloc(12);head.write('HBDENSE1','latin1');head.writeUInt32LE(json.length,8);return Buffer.concat([head,json,...sections]);
}
// Header and the light stand-in; the cluster data itself is decoded by the renderer.
export function readDenseHeader(bytes){
 if(bytes.length<12||bytes.toString('latin1',0,8)!=='HBDENSE1')throw Error('고밀도 메시 파일이 아니에요.');const size=bytes.readUInt32LE(8);if(12+size>bytes.length)throw Error('고밀도 메시 파일이 잘렸어요.');
 const info=JSON.parse(bytes.toString('utf8',12,12+size));if(info.version!==denseMeshVersion)throw Error('다른 버전의 고밀도 메시예요. 다시 만드세요.');const base=12+size;
 for(const [at,length] of Object.values(info.sections))if(base+at+length>bytes.length)throw Error('고밀도 메시 파일이 잘렸어요.');
 const read=(name,Type)=>{const s=info.sections[name];if(!s)return null;const copy=bytes.subarray(base+s[0],base+s[0]+s[1]);return new Type(copy.buffer.slice(copy.byteOffset,copy.byteOffset+copy.byteLength));};
 return {info,base,read};
}
