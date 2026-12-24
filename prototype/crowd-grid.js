// Ground map of a crowd area: which half-metre cells a member can stand in, how high they are and where the nearest wall
// is. Built once by walking outwards from the places members use, so stairs, ramps, tunnels and roofs come out right
// without marking them. Pure data (no three, no physics): build() asks the caller to cast rays.
const DX=[1,-1,0,0],DZ=[0,0,1,-1],MOVE_X=[1,-1,0,0,1,1,-1,-1],MOVE_Z=[0,0,1,-1,1,-1,1,-1];
export const crowdGridLimit=1<<20;
export class CrowdGrid {
  constructor({minX,minZ,cols,rows,cell}){
    if(!(cols>0&&rows>0&&cell>0)||cols*rows>crowdGridLimit)throw Error('군중 영역이 너무 넓어요. 영역을 줄이거나 지면 칸 크기를 키우세요.');
    const n=cols*rows;Object.assign(this,{minX,minZ,cols,rows,cell,size:n,walkable:0});
    this.walk=new Uint8Array(n);this.edges=new Uint8Array(n);this.height=new Float32Array(n);this.clear=new Float32Array(n).fill(1e6);
    this.level=new Uint8Array(n);this.wx=new Float32Array(n).fill(NaN);this.wz=new Float32Array(n);this.nx=new Float32Array(n);this.nz=new Float32Array(n);
  }
  centerX(c){return this.minX+(c%this.cols+.5)*this.cell;}
  centerZ(c){return this.minZ+(Math.floor(c/this.cols)+.5)*this.cell;}
  at(x,z){const i=Math.floor((x-this.minX)/this.cell),k=Math.floor((z-this.minZ)/this.cell);return i<0||k<0||i>=this.cols||k>=this.rows?-1:k*this.cols+i;}
  neighbour(c,d){const i=c%this.cols+MOVE_X[d];return i<0||i>=this.cols||(d===2||d>=4&&MOVE_Z[d]>0)&&c+this.cols>=this.size||(d===3||d>=4&&MOVE_Z[d]<0)&&c<this.cols?-1:c+MOVE_X[d]+MOVE_Z[d]*this.cols;}
  // cast(x,y,z,dx,dy,dz,length) returns {t,x,y,z} (distance and surface normal) or null. seeds: [[x,y,z],...].
  static build({min,max,cell=.5,seeds,cast,step=.45,headroom=1.7}){
    const cols=Math.max(1,Math.ceil((max[0]-min[0])/cell)),rows=Math.max(1,Math.ceil((max[2]-min[2])/cell)),grid=new CrowdGrid({minX:min[0],minZ:min[2],cols,rows,cell}),{walk,height,edges}=grid;
    const wall=(c,x,z,nx,nz)=>{const d=Math.hypot(x-grid.centerX(c),z-grid.centerZ(c));if(d<grid.clear[c]){grid.clear[c]=d;grid.wx[c]=x;grid.wz[c]=z;grid.nx[c]=nx;grid.nz[c]=nz;}};
    if(!cast){walk.fill(1);height.fill(seeds[0]?.[1]??0);grid.walkable=grid.size;grid.level.fill(1);for(let c=0;c<grid.size;c++)for(let d=0;d<4;d++)if(grid.neighbour(c,d)<0)wall(c,grid.centerX(c)+DX[d]*cell/2,grid.centerZ(c)+DZ[d]*cell/2,-DX[d],-DZ[d]);grid.spreadWalls();return grid;}
    const queue=new Int32Array(grid.size);let head=0,tail=0;
    for(const [x,y,z] of seeds){const c=grid.at(x,z);if(c<0||walk[c])continue;const cx=grid.centerX(c),cz=grid.centerZ(c),down=cast(cx,y+headroom,cz,0,-1,0,headroom+3);if(!down||down.t<1e-4||down.y<.5)continue;walk[c]=1;height[c]=y+headroom-down.t;queue[tail++]=c;}
    while(head<tail){const c=queue[head++],h=height[c],x=grid.centerX(c),z=grid.centerZ(c);
      for(let d=0;d<4;d++){const n=grid.neighbour(c,d);if(n<0){edges[c]|=1<<d;wall(c,x+DX[d]*cell/2,z+DZ[d]*cell/2,-DX[d],-DZ[d]);continue;}
        // Knee and head height, so low walls and hanging beams both stop a member.
        let side=null;for(const y of [h+step+.05,h+headroom-.1]){const hit=cast(x,y,z,DX[d],0,DZ[d],cell);if(hit&&hit.y<.7&&(!side||hit.t<side.t))side=hit;}
        if(side){edges[c]|=1<<d;const flat=Math.hypot(side.x,side.z)||1;wall(c,x+DX[d]*side.t,z+DZ[d]*side.t,side.t<1e-4?-DX[d]:side.x/flat,side.t<1e-4?-DZ[d]:side.z/flat);continue;}
        if(!walk[n]){const down=cast(x+DX[d]*cell,h+headroom,z+DZ[d]*cell,0,-1,0,headroom+step+.1),y=down?h+headroom-down.t:-Infinity;
          if(!down||down.t<1e-4||down.y<.6||Math.abs(y-h)>step){edges[c]|=1<<d;wall(c,x+DX[d]*cell/2,z+DZ[d]*cell/2,-DX[d],-DZ[d]);continue;}walk[n]=1;height[n]=y;queue[tail++]=n;}
        else if(Math.abs(height[n]-h)>step){edges[c]|=1<<d;wall(c,x+DX[d]*cell/2,z+DZ[d]*cell/2,-DX[d],-DZ[d]);}}}
    grid.walkable=tail;grid.spreadWalls();
    // Cells whose neighbours are all as high need no blending later.
    for(let c=0;c<grid.size;c++){let same=1;for(let d=0;d<8;d++){const n=grid.neighbour(c,d);if(n>=0&&walk[n]&&Math.abs(height[n]-height[c])>1e-4){same=0;break;}}grid.level[c]=same;}return grid;
  }
  // Every cell learns its nearest wall point (two sweeps over the 8 neighbours, distances measured to the real points).
  spreadWalls(){
    const {cols,rows,cell,wx,wz,nx,nz,clear}=this,near=(c,n,x,z)=>{const px=wx[n];if(px!==px)return;const d=Math.hypot(px-x,wz[n]-z);if(d<clear[c]){clear[c]=d;wx[c]=px;wz[c]=wz[n];nx[c]=nx[n];nz[c]=nz[n];}};
    for(let pass=0;pass<2;pass++){
      for(let k=0;k<rows;k++){const z=this.minZ+(k+.5)*cell;for(let i=0;i<cols;i++){const c=k*cols+i,x=this.minX+(i+.5)*cell;if(i)near(c,c-1,x,z);if(k){near(c,c-cols,x,z);if(i)near(c,c-cols-1,x,z);if(i<cols-1)near(c,c-cols+1,x,z);}}}
      for(let k=rows-1;k>=0;k--){const z=this.minZ+(k+.5)*cell;for(let i=cols-1;i>=0;i--){const c=k*cols+i,x=this.minX+(i+.5)*cell;if(i<cols-1)near(c,c+1,x,z);if(k<rows-1){near(c,c+cols,x,z);if(i)near(c,c+cols-1,x,z);if(i<cols-1)near(c,c+cols+1,x,z);}}}}
  }
  // Ground height between cell centres; cells nobody can reach do not pull it down.
  heightAt(x,z){
    const {minX,minZ,cell,cols,rows,walk,height}=this,fx=(x-minX)/cell-.5,fz=(z-minZ)/cell-.5,i=Math.floor(fx),k=Math.floor(fz),u=fx-i,v=fz-k,own=this.at(x,z);if(own<0)return 0;const base=height[own];if(this.level[own])return base;let sum=0,weight=0;
    for(let b=0;b<2;b++)for(let a=0;a<2;a++){const ii=i+a,kk=k+b;if(ii<0||kk<0||ii>=cols||kk>=rows)continue;const c=kk*cols+ii;if(!walk[c]||Math.abs(height[c]-base)>.6)continue;const w=(a?u:1-u)*(b?v:1-v);sum+=height[c]*w;weight+=w;}
    return weight>1e-6?sum/weight:base;
  }
  // Can a member of this radius go straight from a to b?
  open(ax,az,bx,bz,radius){const length=Math.hypot(bx-ax,bz-az),steps=Math.max(1,Math.ceil(length/(this.cell*.45)));let last=this.at(ax,az);if(last<0||!this.walk[last])return false;
    for(let s=1;s<=steps;s++){const t=s/steps,c=this.at(ax+(bx-ax)*t,az+(bz-az)*t);if(c<0||!this.walk[c]||this.clear[c]<radius)return false;if(c!==last&&!this.linked(last,c))return false;last=c;}return true;}
  // Neighbouring cells without a wall between them (diagonals need one free corner).
  linked(a,b){const dc=b%this.cols-a%this.cols,dr=Math.floor(b/this.cols)-Math.floor(a/this.cols);if(Math.abs(dc)>1||Math.abs(dr)>1)return false;const {edges,walk}=this,h=dc>0?0:1,v=dr>0?2:3;
    if(!dr)return !dc||!(edges[a]&1<<h);if(!dc)return !(edges[a]&1<<v);const s=a+dc,t=a+dr*this.cols;return !(edges[a]&1<<h)&&walk[s]===1&&!(edges[s]&1<<v)||!(edges[a]&1<<v)&&walk[t]===1&&!(edges[t]&1<<h);}
  nearestOpen(x,z,radius=0,limit=20){const own=this.at(x,z);if(own>=0&&this.walk[own]&&this.clear[own]>=radius)return own;let best=-1,far=limit*limit;const reach=Math.ceil(limit/this.cell),ci=Math.floor((x-this.minX)/this.cell),ck=Math.floor((z-this.minZ)/this.cell);
    for(let r=1;r<=reach&&(best<0||r*this.cell<=Math.sqrt(far)+this.cell);r++)for(let k=ck-r;k<=ck+r;k++){if(k<0||k>=this.rows)continue;const edge=k===ck-r||k===ck+r;for(let i=ci-r;i<=ci+r;i+=edge?1:2*r){if(i<0||i>=this.cols)continue;const c=k*this.cols+i;if(!this.walk[c]||this.clear[c]<radius)continue;const d=(this.centerX(c)-x)**2+(this.centerZ(c)-z)**2;if(d<far){far=d;best=c;}}}
    return best;}
  // Way to the nearest source cell from everywhere: next[c] is a direction 0..7, 8 at a source, 255 where there is no way.
  // owner[c] is the index of the source it leads to. Cells close to walls cost more, so members do not scrape along them.
  field(sources,{radius=.3}={}){
    const {size,walk,clear}=this,next=new Uint8Array(size).fill(255),cost=new Int32Array(size).fill(0x7fffffff),owner=new Int32Array(size).fill(-1),ring=Array.from({length:64},()=>[]);let left=0;
    sources.forEach((c,i)=>{if(c>=0&&walk[c]&&cost[c]){cost[c]=0;next[c]=8;owner[c]=i;ring[0].push(c);left++;}});
    const back=[1,0,3,2,7,6,5,4];
    for(let now=0;left>0;now++){const bucket=ring[now&63];for(let q=0;q<bucket.length;q++){const c=bucket[q];left--;if(cost[c]!==now)continue;
        for(let d=0;d<8;d++){const n=this.neighbour(c,d);if(n<0||!walk[n]||!this.linked(n,c)||d>3&&clear[n]<radius)continue;const room=clear[n],price=now+(d<4?10:14)+(room<radius?30:room<radius+.4?8:room<radius+.9?3:0);if(price<cost[n]){cost[n]=price;next[n]=back[d];owner[n]=owner[c];ring[price&63].push(n);left++;}}}
      bucket.length=0;}
    return {next,cost,owner,unit:this.cell/10};
  }
  // Direction (unit vector) of a field at a position, smoothed over the four cells around it. Writes out[0], out[1].
  along(field,x,z,out){const {cols,rows,cell}=this,fx=(x-this.minX)/cell-.5,fz=(z-this.minZ)/cell-.5,i=Math.floor(fx),k=Math.floor(fz),u=fx-i,v=fz-k;let sx=0,sz=0;const own=this.at(x,z);if(own<0){out[0]=out[1]=0;return false;}const mine=field.next[own];if(mine===255){out[0]=out[1]=0;return false;}
    for(let b=0;b<2;b++)for(let a=0;a<2;a++){const ii=i+a,kk=k+b;if(ii<0||kk<0||ii>=cols||kk>=rows)continue;const c=kk*cols+ii,d=field.next[c];if(d>7||c!==own&&!this.linked(own,c))continue;const w=(a?u:1-u)*(b?v:1-v)*(d>3?Math.SQRT1_2:1);sx+=MOVE_X[d]*w;sz+=MOVE_Z[d]*w;}
    let length=Math.hypot(sx,sz);if(length<.05&&mine<8){sx=MOVE_X[mine];sz=MOVE_Z[mine];length=Math.hypot(sx,sz);}out[0]=length>0?sx/length:0;out[1]=length>0?sz/length:0;return length>0;}
  // Corner points of the way from a to b around walls, without the straight parts between them.
  route(a,b,radius){
    const start=this.nearestOpen(a[0],a[2],radius),end=this.nearestOpen(b[0],b[2],radius);if(start<0||end<0)return null;if(this.open(a[0],a[2],b[0],b[2],radius))return [a,b];
    const field=this.field([end],{radius});if(field.next[start]===255)return null;const cells=[];for(let c=start,guard=0;guard++<this.size;){cells.push(c);const d=field.next[c];if(d===8)break;c=this.neighbour(c,d);}
    const at=c=>[this.centerX(c),this.height[c],this.centerZ(c)],out=[at(start)];let from=0;while(from<cells.length-1){let to=cells.length-1;const [x,,z]=at(cells[from]);while(to>from+1&&!this.open(x,z,this.centerX(cells[to]),this.centerZ(cells[to]),radius))to=from+Math.max(1,Math.floor((to-from)*.7));out.push(at(cells[to]));from=to;}
    return out;
  }
}
