// Thousands of walking members in flat arrays: paths, avoidance, simple states, animation phases. No objects per member,
// no three and no DOM. A tick is always 1/60 s: even ticks move everyone by 1/30 s, odd ones separate and place them, so the
// work is even from frame to frame. Every member owns its random numbers: the same seed and calls give the same crowd.
// Reciprocal avoidance: own implementation of van den Berg et al., Reciprocal n-body Collision Avoidance, eq. 5-10.
import {MOVE,WHEN} from './crowd-behavior.js';
export const crowdStep=1/60,crowdLimit=20000,externalLimit=512;
const NEAR=6,EPS=1e-7,TAU=Math.PI*2,flag={teleport:1,waiting:2,arrived:4,hit:8,standing:16};
export const crowdRowFloats=12;
const mix=n=>{n=Math.imul(n^n>>>16,0x45d9f3b);n=Math.imul(n^n>>>16,0x45d9f3b);return (n^n>>>16)>>>0;};
const turnTo=(from,to)=>{let d=(to-from)%TAU;if(d>Math.PI)d-=TAU;else if(d<-Math.PI)d+=TAU;return d;};

export class CrowdWorld {
  // looks: [{clips:[{name,duration,speed,loop,start,rate,frames}],idle,walk,run,scale:[min,max]}] (crowd-bake.js makes them)
  constructor({grid,capacity,seed=1,looks,health=100}){
    if(!Number.isInteger(capacity)||capacity<1||capacity>crowdLimit)throw Error('군중은 1~'+crowdLimit+'명까지예요.');
    const n=capacity,all=capacity+externalLimit;Object.assign(this,{grid,capacity,looks,startHealth:health,seed:seed>>>0,groups:[],paths:[],spots:[],dangers:[],signals:new Map(),externals:[],time:0,tick:0,left:0,high:0,events:[],lastMs:0,meanMs:0,spawned:0});
    for(const k of ['x','y','z','px','py','pz','qx','qy','qz','yaw','pyaw','qyaw','vx','vz','tx','tz','kx','kz','radius','scale','vigor','lane','along','entered','roll','aimX','aimZ','anchorX','anchorZ','stuckFor','health','timeA','timeB','blend','clipFor','detour','speed'])this[k]=new Float32Array(n);
    for(const k of ['alive','state','look','clipA','clipB','flags','team','sign'])this[k]=new Uint8Array(n);
    for(const k of ['group','path','spot','serial','owner'])this[k]=new Int32Array(n);this.target=new Int32Array(n).fill(-1);this.random=new Uint32Array(n);this.free=[];
    // Neighbour cells: members sorted by cell, with their own copies of what a neighbour needs to know.
    this.cell=1.6;this.cellCols=Math.max(1,Math.ceil(grid.cols*grid.cell/this.cell));this.cellRows=Math.max(1,Math.ceil(grid.rows*grid.cell/this.cell));this.cellStart=new Int32Array(this.cellCols*this.cellRows+1);this.cellOf=new Int32Array(all);
    this.order=new Int32Array(all);for(const k of ['sx','sz','svx','svz','sr'])this[k]=new Float32Array(all);this.sorted=0;
    this.nearId=new Int32Array(NEAR);this.nearDistance=new Float64Array(NEAR);this.line=new Float64Array((NEAR+2)*4);this.line3=new Float64Array((NEAR+2)*4);this.pair=[0,0];this.result=[0,0];
  }
  rand(i){let s=this.random[i];s^=s<<13;s^=s>>>17;s^=s<<5;s>>>=0;this.random[i]=s;return s/4294967296;}
  between(i,[a,b]){return a+(b-a)*this.rand(i);}
  addGroup(g){this.groups.push({kind:'walk',radius:.28,scale:[.92,1.08],paths:[],...g,count:0,home:null,field:null});return this.groups.length-1;}
  // Across a path, every quarter metre that is free from two metres before to two metres behind. Lanes spread over these, so
  // people pass a kiosk or a tree on both sides.
  openSlots(x,z,dx,dz,width,radius,out,at=0){const {grid}=this,half=Math.floor(width*2);let n=0;for(let k=-half;k<=half;k++){let free=true;for(let a=-2;a<=2.01&&free;a+=.4){const c=grid.at(x+dx*a-dz*k*.25,z+dz*a+dx*k*.25);free=c<0?Math.abs(a)>.5:grid.walk[c]===1&&grid.clear[c]>=radius*.8;}if(free)out[at+n++]=k*.25;}
    if(!n)for(let k=-half;k<=half;k++){const c=grid.at(x-dz*k*.25,z+dx*k*.25);if(c>=0&&grid.walk[c]&&grid.clear[c]>=radius*.8)out[at+n++]=k*.25;}return n;}
  openLanes(p,i,radius){p.free[i]=this.openSlots(p.x[i],p.z[i],p.dx[i],p.dz[i],p.width,radius,p.slots,i*p.across);}
  // A straight stretch is kept when its outer lanes get past everything that stands on it.
  passable(a,b,width,radius){const length=Math.hypot(b[0]-a[0],b[2]-a[2]);if(length<1e-6||this.grid.open(a[0],a[2],b[0],b[2],radius))return true;const dx=(b[0]-a[0])/length,dz=(b[2]-a[2])/length,out=[],last=[null,null];
    for(let d=0;d<=length;d++){const x=a[0]+dx*d,z=a[2]+dz*d,n=this.openSlots(x,z,dx,dz,width,radius,out);if(!n)return false;for(const [k,f] of [[0,.1],[1,.9]]){const o=out[Math.round(f*(n-1))],q=[x-dz*o,z+dx*o];if(last[k]&&!this.grid.open(...last[k],...q,0))return false;last[k]=q;}}return true;}
  // points are world positions; the way between them bends around walls. width metres, end: turn | loop | respawn.
  addPath({points,width=2,twoWay=true,end='turn',signal=null,stops=[],radius=.35}){
    const {grid}=this,line=[points[0]];for(let i=1;i<points.length;i++){const way=this.passable(points[i-1],points[i],width,radius)?[points[i-1],points[i]]:grid.route(points[i-1],points[i],radius);if(!way)throw Error('군중 경로의 '+i+'번째와 '+(i+1)+'번째 점 사이에 걸어갈 길이 없어요. 점을 바닥 위로 옮기거나 막은 물체를 치우세요.');line.push(...way.slice(1));}
    if(end==='loop')line.push(line[0]);const xs=[],zs=[];let carry=0;
    for(let i=1;i<line.length;i++){const [ax,,az]=line[i-1],[bx,,bz]=line[i],length=Math.hypot(bx-ax,bz-az);if(length<1e-6)continue;let at=carry;for(;at<length;at++){xs.push(ax+(bx-ax)*at/length);zs.push(az+(bz-az)*at/length);}carry=at-length;}
    const last=line.at(-1);if(end!=='loop'){xs.push(last[0]);zs.push(last[2]);}if(xs.length<2)throw Error('군중 경로가 너무 짧아요. 1 m보다 길게 놓으세요.');
    const n=xs.length,p={x:Float32Array.from(xs),z:Float32Array.from(zs),dx:new Float32Array(n),dz:new Float32Array(n),across:Math.floor(width*2)*2+1,slots:new Float32Array(n*(Math.floor(width*2)*2+1)),free:new Uint16Array(n),count:n,width,twoWay,end,signal,stops:stops.map(s=>({...s,at:Math.max(0,Math.min(n-1,s.at))})),links:[[],[]],exits:[],queue:[0,0],queued:[0,0]};
    for(let i=0;i<n;i++){const a=end==='loop'?(i+n-1)%n:Math.max(0,i-1),b=end==='loop'?(i+1)%n:Math.min(n-1,i+1),dx=xs[b]-xs[a],dz=zs[b]-zs[a],l=Math.hypot(dx,dz)||1;p.dx[i]=dx/l;p.dz[i]=dz/l;
      this.openLanes(p,i,radius);}
    this.paths.push(p);return this.paths.length-1;
  }
  // Paths of a group that touch become one network: ends join other paths anywhere along them.
  finishGroup(id){const g=this.groups[id],{grid}=this;
    for(const a of g.paths){const p=this.paths[a];for(const end of p.end==='loop'?[]:[0,1]){const e=end?p.count-1:0;for(const b of g.paths){if(a===b)continue;const q=this.paths[b];let best=-1,far=(q.width/2+p.width/2+.6)**2;for(let i=0;i<q.count;i++){const d=(q.x[i]-p.x[e])**2+(q.z[i]-p.z[e])**2;if(d<far){far=d;best=i;}}if(best<0)continue;
        p.links[end].push({path:b,at:best,sign:best<3&&q.end!=='loop'?1:best>q.count-4&&q.end!=='loop'?-1:0});if(best>=3&&best<=q.count-4||q.end==='loop')q.exits.push({at:best,path:a,sign:end?-1:1,entry:e});}}}
    if(g.paths.length){const cells=[],owners=[];for(const a of g.paths){const p=this.paths[a];for(let i=0;i<p.count;i++){cells.push(grid.at(p.x[i],p.z[i]));owners.push([a,i]);}}g.home=grid.field(cells,{radius:g.radius});g.homeOwner=owners;g.reach=g.paths.reduce((sum,a)=>sum+this.paths[a].count*Math.max(1,this.paths[a].width),0);}
    if(g.goal)this.setGoal(id,g.goal);return this;}
  setGoal(id,goal){const g=this.groups[id],c=this.grid.nearestOpen(goal[0],goal[2],g.radius);if(c<0)throw Error('군중의 목표 근처에 걸어갈 바닥이 없어요.');g.goal=[...goal];g.field=this.grid.field([c],{radius:g.radius});for(let i=0;i<this.high;i++)if(this.group[i]===id)this.flags[i]&=~flag.arrived;}
  // Places one member and returns its number, or -1 when the crowd is full.
  add(id,{position,yaw,look}={}){
    const i=this.free.length?this.free.pop():this.high<this.capacity?this.high++:-1;if(i<0)return -1;const g=this.groups[id];this.random[i]=mix(this.seed+Math.imul(++this.spawned,0x9e3779b1))||1;
    this.alive[i]=1;this.group[i]=id;this.team[i]=g.team||0;this.serial[i]=this.spawned;this.look[i]=look??g.looks[Math.floor(this.rand(i)*g.looks.length)];this.vigor[i]=this.rand(i);this.scale[i]=this.between(i,this.looks[this.look[i]].scale||g.scale);this.radius[i]=g.radius*this.scale[i];this.health[i]=g.health??this.startHealth;
    for(const k of ['vx','vz','tx','tz','kx','kz','stuckFor','detour','timeB','blend','speed','flags'])this[k][i]=0;this.spot[i]=this.target[i]=-1;this.path[i]=-1;this.lane[i]=this.rand(i);this.sign[i]=1;this.timeA[i]=this.rand(i);this.clipA[i]=this.clipB[i]=this.looks[this.look[i]].idle;this.clipFor[i]=1;
    this.setState(i,g.behavior.start);let x,z,turn=this.rand(i)*TAU;
    if(position){[x,,z]=position;const c=this.grid.nearestOpen(x,z,this.radius[i]);if(c>=0&&c!==this.grid.at(x,z)){x=this.grid.centerX(c);z=this.grid.centerZ(c);}if(g.paths.length)this.joinPath(i,x,z);}
    else{const at=this.place(i,g);if(!at){this.alive[i]=0;this.free.push(i);return -1;}[x,z,turn]=at;}
    this.put(i,x,this.grid.heightAt(x,z),z,yaw??turn);this.aimX[i]=x;this.aimZ[i]=z;this.flags[i]=flag.teleport;g.count++;return i;
  }
  put(i,x,y,z,yaw){this.x[i]=this.px[i]=this.qx[i]=x;this.y[i]=this.py[i]=this.qy[i]=y;this.z[i]=this.pz[i]=this.qz[i]=z;this.yaw[i]=this.pyaw[i]=this.qyaw[i]=yaw;this.anchorX[i]=x;this.anchorZ[i]=z;this.stuckFor[i]=0;}
  remove(i){if(!this.alive[i])return;this.alive[i]=0;this.groups[this.group[i]].count--;this.leaveSpot(i);this.free.push(i);}
  taken(x,z){const key=this.used,k=Math.floor((x-this.grid.minX)/.8)+Math.floor((z-this.grid.minZ)/.8)*65536;if(!key)return false;if(key.has(k))return true;key.add(k);return false;}
  place(i,g){const {grid}=this;let x=0,z=0,turn=this.rand(i)*TAU;
    for(let tries=0;tries<24;tries++){
      if(g.paths.length){let pick=this.rand(i)*g.reach;let a=g.paths[0];for(const id of g.paths){a=id;pick-=this.paths[id].count*Math.max(1,this.paths[id].width);if(pick<=0)break;}const p=this.paths[a];if(p.signal&&g.paths.length>1)continue;
        this.path[i]=a;this.along[i]=this.rand(i)*(p.count-1.01);this.sign[i]=p.twoWay&&this.rand(i)<.5?0:1;this.lane[i]=this.rand(i);const s=Math.floor(this.along[i]),off=this.laneOffset(i,p,s);x=p.x[s]-p.dz[s]*off;z=p.z[s]+p.dx[s]*off;turn=Math.atan2(p.dx[s]*(this.sign[i]?1:-1),p.dz[s]*(this.sign[i]?1:-1));
      }else{const [low,high]=g.area;if(g.cluster){let c=g.standing;if(!c||c.left<=0)c=g.standing={x:low[0]+(high[0]-low[0])*this.rand(i),z:low[2]+(high[2]-low[2])*this.rand(i),left:2+Math.floor(this.rand(i)*4),n:0};const around=c.n*TAU/5+.3,ring=.55+g.radius;x=c.x+Math.sin(around)*ring;z=c.z+Math.cos(around)*ring;turn=around+Math.PI;if(grid.clear[Math.max(0,grid.at(x,z))]>g.radius){c.n++;c.left--;}else g.standing=null;}
        else{x=low[0]+(high[0]-low[0])*this.rand(i);z=low[2]+(high[2]-low[2])*this.rand(i);if(g.facing!==undefined)turn=g.facing;}}
      const c=grid.at(x,z);if(g.kind==='drive'&&this.crowded(i,x,z))continue;if(c>=0&&grid.walk[c]&&grid.clear[c]>=g.radius&&(g.paths.length&&tries>18||!this.taken(x,z)))return [x,z,turn];}
    if(g.kind==='drive'&&this.crowded(i,x,z))return null; // the lanes are full
    // A full area grows until everyone has room to stand.
    if(!g.paths.length&&this.used&&(g.grown=(g.grown||0)+1)<4000){g.area=[g.area[0].map((v,k)=>k===1?v:v-.25),g.area[1].map((v,k)=>k===1?v:v+.25)];return this.place(i,g);}
    const c=grid.nearestOpen(x,z,g.radius,60);if(c<0)throw Error('군중을 세울 바닥이 없어요. 영역이나 경로를 바닥이 있는 곳으로 옮기세요.');return [grid.centerX(c),grid.centerZ(c),turn];}
  // Spreads new members apart before the first picture.
  settle(rounds=12){for(let k=0;k<rounds;k++){this.sort();this.separate(1);for(let i=0;i<this.high;i++)if(this.alive[i]===1){this.keepOutOfWalls(i,this.qx[i],this.qz[i]);this.put(i,this.x[i],this.grid.heightAt(this.x[i],this.z[i]),this.z[i],this.yaw[i]);}}}
  setState(i,s){if(this.groups[this.group[i]].behavior.states[s].move===MOVE.down)this.radius[i]=.05;if(this.state[i]!==s||!this.entered[i])this.flags[i]&=~(flag.arrived|flag.waiting);const st=this.groups[this.group[i]].behavior.states[s];if(this.spot[i]>=0&&st.move!==MOVE.path&&st.move!==MOVE.wander)this.leaveSpot(i);this.state[i]=s;this.entered[i]=this.time;this.roll[i]=this.rand(i);this.stuckFor[i]=0;this.target[i]=-1;if(st.move===MOVE.wander){this.aimX[i]=this.x[i];this.aimZ[i]=this.z[i];}if(st.clip)this.playClip(i,st.clip,true);}
  clipIndex(look,name){const list=this.looks[look].clips,want=name.toLowerCase();let at=list.findIndex(c=>c.name.toLowerCase()===want);if(at<0)at=list.findIndex(c=>c.name.toLowerCase().includes(want));return at;}
  playClip(i,name,restart=false){const at=typeof name==='number'?name:this.clipIndex(this.look[i],name);if(at<0||at===this.clipA[i]&&!restart)return at;if(at!==this.clipA[i]){this.clipB[i]=this.clipA[i];this.timeB[i]=this.timeA[i];this.blend[i]=1;}this.clipA[i]=at;this.timeA[i]=this.looks[this.look[i]].clips[at].loop?this.rand(i)*.999:0;this.clipFor[i]=0;return at;}
  leaveSpot(i){const s=this.spot[i];if(s>=0){this.spots[s%1000].users--;this.spot[i]=-1;}}
  addSpot({position,yaw=0,clip='Sit',duration=[8,20],radius=6,capacity=1,chance=.25}){if(this.spots.length>=1000)throw Error('군중 머무름 자리는 1000개까지예요.');this.spots.push({x:position[0],y:position[1],z:position[2],yaw,clip,duration,radius,capacity,chance,users:0});return this.spots.length-1;}
  green(signal){if(!signal)return true;const all=signal.green+signal.red;return ((this.time+(signal.offset||0))%all+all)%all<signal.green;}
  joinPath(i,x,z){const g=this.groups[this.group[i]],c=this.grid.at(x,z),o=c>=0&&g.home?g.home.owner[c]:-1;if(o<0)return false;const [path,at]=g.homeOwner[o];this.path[i]=path;this.along[i]=at;if(!this.paths[path].twoWay)this.sign[i]=1;return true;}
  // Keep right on two-way paths; stay inside the free width at this point.
  laneOffset(i,p,s){const right=p.twoWay?this.lane[i]*.92+.08:this.lane[i]*2-1,side=p.twoWay?(this.sign[i]?-right:right):right,n=p.free[s];if(!n)return 0;const at=(side+1)/2*(n-1),k=Math.min(n-1,Math.floor(at)),a=p.slots[s*p.across+k],b=p.slots[s*p.across+Math.min(n-1,k+1)];return b-a>.3?at-k<.5?a:b:a+(b-a)*(at-k);}

  sort(){
    const {grid,cell,cellCols,cellRows,cellStart,cellOf,order,x,z,vx,vz,radius,alive,sx,sz,svx,svz,sr,externals}=this,high=this.high,inv=1/cell;cellStart.fill(0);const where=(a,b)=>{const i=Math.floor((a-grid.minX)*inv),k=Math.floor((b-grid.minZ)*inv);return (k<0?0:k>=cellRows?cellRows-1:k)*cellCols+(i<0?0:i>=cellCols?cellCols-1:i);};
    let total=0;for(let i=0;i<high;i++)if(alive[i]===1){const c=where(x[i],z[i]);cellOf[i]=c;cellStart[c+1]++;total++;}else cellOf[i]=-1;
    for(let e=0;e<externals.length;e++){const o=externals[e],c=where(o.x,o.z);cellOf[this.capacity+e]=c;cellStart[c+1]++;total++;}
    for(let c=0;c<cellCols*cellRows;c++)cellStart[c+1]+=cellStart[c];const next=this.cellNext?.length===cellStart.length?this.cellNext:(this.cellNext=new Int32Array(cellStart.length));next.set(cellStart);
    for(let i=0;i<high;i++){const c=cellOf[i];if(c<0)continue;const at=next[c]++;order[at]=i;sx[at]=x[i];sz[at]=z[i];svx[at]=vx[i];svz[at]=vz[i];sr[at]=radius[i];}
    for(let e=0;e<externals.length;e++){const o=externals[e],at=next[cellOf[this.capacity+e]]++;order[at]=this.capacity+e;sx[at]=o.x;sz[at]=o.z;svx[at]=o.vx;svz[at]=o.vz;sr[at]=o.radius;}
    this.sorted=total;
  }
  refresh(){const {order,sorted,sx,sz,x,z,capacity}=this;for(let a=0;a<sorted;a++){const i=order[a];if(i<capacity){sx[a]=x[i];sz[a]=z[i];}}}
  // Overlapping neighbours push each other apart; objects from outside the crowd are never pushed.
  separate(strength){
    const {cellCols,cellRows,cellStart,order,sx,sz,sr,x,z,capacity,flags}=this;let deepest=0;
    for(let row=0;row<cellRows;row++)for(let col=0;col<cellCols;col++){const c=row*cellCols+col,a0=cellStart[c],a1=cellStart[c+1];if(a0===a1)continue;
      for(let part=0;part<5;part++){const nc=part===0?c:part===1?(col+1<cellCols?c+1:-1):row+1<cellRows&&(part!==2||col>0)&&(part!==4||col+1<cellCols)?c+cellCols+part-3:-1;if(nc<0)continue;const b1=cellStart[nc+1];
        for(let a=a0;a<a1;a++){const ax=sx[a],az=sz[a],ar=sr[a],i=order[a];for(let b=part?cellStart[nc]:a+1;b<b1;b++){const dx=sx[b]-ax,dz=sz[b]-az,need=ar+sr[b],d2=dx*dx+dz*dz;if(d2>=need*need)continue;const j=order[b];if(i>=capacity&&j>=capacity)continue;
            let d=Math.sqrt(d2),ux,uz;if(d>1e-4){ux=dx/d;uz=dz/d;}else{const t=(i*7+j*13)%16*.3926990817;ux=Math.cos(t);uz=Math.sin(t);d=0;}if(need-d>deepest)deepest=need-d;const push=(need-d)*strength;
            if(i>=capacity){x[j]+=ux*push;z[j]+=uz*push;}else if(j>=capacity){x[i]-=ux*push;z[i]-=uz*push;}
            else{const si=flags[i]&flag.standing?.25:1,sj=flags[j]&flag.standing?.25:1,k=si/(si+sj);x[i]-=ux*push*k;z[i]-=uz*push*k;x[j]+=ux*push*(1-k);z[j]+=uz*push*(1-k);}}}}}
    return deepest;
  }
  // The centre never enters a blocked cell or passes a wall, and stays one radius away from it.
  keepOutOfWalls(i,fromX,fromZ){
    const {grid,x,z}=this,{walk,clear,wx,wz,nx,nz,cols,cell}=grid,r=this.radius[i];let c=grid.at(x[i],z[i]);const from=grid.at(fromX,fromZ);
    if(c!==from&&(c<0||!walk[c]||from>=0&&walk[from]&&!this.crosses(from,c))){const cx=grid.at(x[i],fromZ),cz=grid.at(fromX,z[i]);if(cx===from||cx>=0&&walk[cx]&&this.crosses(from,cx)){z[i]=fromZ;c=cx;}else if(cz===from||cz>=0&&walk[cz]&&this.crosses(from,cz)){x[i]=fromX;c=cz;}else{x[i]=fromX;z[i]=fromZ;c=from;}}
    if(c<0||!(clear[c]<r+cell))return;const fx=Math.floor((x[i]-grid.minX)/cell-.5),fz=Math.floor((z[i]-grid.minZ)/cell-.5);
    for(let k=0;k<4;k++){const ii=fx+(k&1),kk=fz+(k>>1);if(ii<0||kk<0||ii>=cols||kk>=grid.rows)continue;const w=kk*cols+ii;if(!walk[w])continue;const dx=x[i]-wx[w],dz=z[i]-wz[w];let d=dx*nx[w]+dz*nz[w],ux=nx[w],uz=nz[w];const along=Math.abs(dx*nz[w]-dz*nx[w]);if(d>r)continue;if(along>cell*.55){d=Math.hypot(dx,dz);if(d>=r||d<1e-4)continue;ux=dx/d;uz=dz/d;}else if(d<-r)continue;
      const tx=x[i]+ux*(r-d),tz=z[i]+uz*(r-d),t=grid.at(tx,tz);if(t>=0&&walk[t]){x[i]=tx;z[i]=tz;}}
  }
  crosses(a,b){const {grid}=this,dc=Math.abs(b%grid.cols-a%grid.cols),dr=Math.abs(Math.floor(b/grid.cols)-Math.floor(a/grid.cols));return dc<=1&&dr<=1?grid.linked(a,b):grid.open(grid.centerX(a),grid.centerZ(a),grid.centerX(b),grid.centerZ(b),0);}

  // Runs whole 1/60 s steps for this much time; the rest waits for the next call. Returns the number of steps.
  advance(delta){this.left=Math.min(this.left+delta,crowdStep*8);let n=0;const began=performance.now();while(this.left>=crowdStep-1e-9){this.step();this.left=Math.max(0,this.left-crowdStep);n++;}if(n){this.lastMs=performance.now()-began;this.meanMs+=(this.lastMs-this.meanMs)*.05;}return n;}
  step(){
    const {alive,high}=this;this.time+=crowdStep;for(let k=this.dangers.length-1;k>=0;k--)if(this.dangers[k].until<this.time)this.dangers.splice(k,1);if(this.signals.size)for(const [name,until] of this.signals)if(until<this.time)this.signals.delete(name);
    this.sort();
    // Big crowds think in 10 parts (every member 6 times a second), small ones in 4.
    const parts=high>4000?10:4,part=this.tick%parts;if(!part)for(const p of this.paths){[p.queue,p.queued]=[p.queued,p.queue];p.queued[0]=p.queued[1]=0;}for(let i=part;i<high;i+=parts)if(alive[i]===1)this.think(i,parts*crowdStep);
    if(this.tick++&1){// Tight places get more rounds, so nobody is squeezed into a neighbour.
      for(let k=0;this.separate(.6)>.1&&k<3;k++)this.refresh();const {x,z,qx,qz,y,grid}=this;for(let i=0;i<high;i++)if(alive[i]===1){this.keepOutOfWalls(i,qx[i],qz[i]);y[i]=grid.heightAt(x[i],z[i]);}}
    else this.move(crowdStep*2);
  }
  think(i,dt){
    const g=this.groups[this.group[i]],b=g.behavior,s=b.states[this.state[i]],x=this.x[i],z=this.z[i];let flags=this.flags[i];
    // What happens next: the first condition that holds.
    const waited=this.time-this.entered[i],roll=this.roll[i];for(let k=0;k<s.next.length;k++){const n=s.next[k],wait=n.after[0]+(n.after[1]-n.after[0])*((roll+k*.618034)%1);if(waited<wait||!this.holds(i,n,g))continue;if(n.chance<1&&this.rand(i)>n.chance){this.entered[i]=this.time;this.roll[i]=this.rand(i);continue;}this.setState(i,n.to);this.tx[i]=this.tz[i]=0;return;}
    let wantX=0,wantZ=0;const pace=(s.speed[0]+(s.speed[1]-s.speed[0])*this.vigor[i])*(g.pace||1);flags&=~(flag.waiting|flag.hit|flag.standing);
    if(this.spot[i]>=0){const at=this.atSpot(i,pace);wantX=at[0];wantZ=at[1];if(at[2]){this.flags[i]=flags|flag.standing;this.tx[i]=this.tz[i]=0;this.stuckFor[i]=0;return;}}
    else switch(s.move){
      case MOVE.path:{const r=this.followPath(i,g,pace,dt);wantX=r[0];wantZ=r[1];if(this.halt)flags|=flag.waiting;break;}
      case MOVE.wander:{const dx=this.aimX[i]-x,dz=this.aimZ[i]-z,d=Math.hypot(dx,dz);if(d<.6||this.stuckFor[i]>2.5)this.pickPlace(i,g);else{wantX=dx/d*pace;wantZ=dz/d*pace;}if(d>=.6&&this.spots.length)this.lookForSpot(i);break;}
      case MOVE.goal:{const w=this.toGoal(i,g,pace);wantX=w[0];wantZ=w[1];if(this.halt)flags|=flag.arrived;break;}
      case MOVE.flee:{const w=this.awayFromDanger(i,pace);wantX=w[0];wantZ=w[1];break;}
      case MOVE.fight:{const w=this.fight(i,g,pace,s,dt);wantX=w[0];wantZ=w[1];break;}
      case MOVE.down:{const c=this.looks[this.look[i]].clips[this.clipA[i]];if(waited>(g.corpseSeconds??8)+(c?.duration||0)){this.events.push({key:'removed',member:i});this.remove(i);return;}flags|=flag.standing;break;}
    }
    const wants=Math.hypot(wantX,wantZ);if(!wants)flags|=flag.standing;
    // Progress: no half metre in this time means something is in the way.
    if(wants>.2&&!(flags&flag.waiting)){if((x-this.anchorX[i])**2+(z-this.anchorZ[i])**2>.25){this.anchorX[i]=x;this.anchorZ[i]=z;this.stuckFor[i]=0;}else this.stuckFor[i]+=dt;}else{this.stuckFor[i]=0;this.anchorX[i]=x;this.anchorZ[i]=z;}
    if(this.detour[i]>0){this.detour[i]-=dt;const dx=this.aimX[i]-x,dz=this.aimZ[i]-z,d=Math.hypot(dx,dz);if(d>.3){wantX=dx/d*pace;wantZ=dz/d*pace;}else this.detour[i]=0;}
    else if(this.stuckFor[i]>3&&g.kind!=='drive'&&s.move!==MOVE.fight&&s.move!==MOVE.wander){this.lane[i]=this.rand(i);const turn=this.rand(i)*TAU,far=1+this.rand(i)*1.5,ax=x+Math.sin(turn)*far,az=z+Math.cos(turn)*far;if(this.grid.open(x,z,ax,az,this.radius[i]*.9)){this.aimX[i]=ax;this.aimZ[i]=az;this.detour[i]=1.5;}}
    if(g.kind==='drive'){this.drive(i,g,wantX,wantZ,pace,dt);if(this.halt){flags|=flag.waiting;this.stuckFor[i]=0;}}else if(wants){const near=this.avoid(i,wantX,wantZ,Math.max(pace*1.25,wants),dt,s.move===MOVE.path||s.move===MOVE.flee);
      // Behind the front of a full square there is nowhere to go yet: that is waiting, not being stuck.
      if(near===NEAR&&this.stuckFor[i]>1.5&&(s.move===MOVE.fight||s.move===MOVE.goal)){flags|=flag.waiting;this.stuckFor[i]=1.5;this.tx[i]*=.3;this.tz[i]*=.3;}}else{this.tx[i]=this.tz[i]=0;}
    this.flags[i]=flags;
  }
  holds(i,n,g){
    switch(n.when){case WHEN.always:return true;case WHEN.danger:return this.danger(i,1)!==null;case WHEN.safe:return this.danger(i,1.3)===null;case WHEN.arrived:return (this.flags[i]&flag.arrived)!==0;case WHEN.blocked:return this.stuckFor[i]>2;case WHEN.hit:return (this.flags[i]&flag.hit)!==0;case WHEN.signal:return this.signals.has(n.signal);
      case WHEN.near:case WHEN.far:{let near=false;for(const o of this.externals)if(o.player&&(o.x-this.x[i])**2+(o.z-this.z[i])**2<n.distance*n.distance){near=true;break;}return near===(n.when===WHEN.near);}
      case WHEN.enemy:case WHEN.clear:{const e=this.enemy(i,n.distance);return e>=0===(n.when===WHEN.enemy);}}return false;}
  danger(i,scale){let best=null,most=0;for(const d of this.dangers){const far=Math.hypot(d.x-this.x[i],d.z-this.z[i]),k=1-far/(d.radius*scale);if(k>most){most=k;best=d;}}return best;}
  // Which teams stand in each 8 m block, so members far from the front do not search at all. Rebuilt once a step.
  othersNear(x,z,distance,mine){const {grid,alive,team,health}=this,B=8,cols=Math.ceil(grid.cols*grid.cell/B)+1,rows=Math.ceil(grid.rows*grid.cell/B)+1,own=~(1<<(mine&31));
    if(this.blocksAt!==this.tick){this.blocksAt=this.tick;const b=this.blocks?.length===cols*rows?this.blocks.fill(0):(this.blocks=new Int32Array(cols*rows));for(let i=0;i<this.high;i++)if(alive[i]===1&&health[i]>0)b[Math.max(0,Math.min(rows-1,Math.floor((this.z[i]-grid.minZ)/B)))*cols+Math.max(0,Math.min(cols-1,Math.floor((this.x[i]-grid.minX)/B)))]|=1<<(team[i]&31);}
    const x0=Math.max(0,Math.floor((x-distance-grid.minX)/B)),x1=Math.min(cols-1,Math.floor((x+distance-grid.minX)/B)),z1=Math.min(rows-1,Math.floor((z+distance-grid.minZ)/B));for(let k=Math.max(0,Math.floor((z-distance-grid.minZ)/B));k<=z1;k++)for(let c=x0;c<=x1;c++)if(this.blocks[k*cols+c]&own)return true;return false;}
  enemy(i,distance){const {cellCols,cellRows,cellStart,order,sx,sz,cell,grid,team,capacity,x,z}=this,reach=Math.ceil(distance/cell),ci=Math.floor((x[i]-grid.minX)/cell),ck=Math.floor((z[i]-grid.minZ)/cell),mine=team[i];let best=-1,far=distance*distance;if(!this.othersNear(x[i],z[i],distance,mine))return -1;
    for(let r=0;r<=reach;r++){if(best>=0&&((r-1)*cell)**2>far)break;for(let k=ck-r;k<=ck+r;k++){if(k<0||k>=cellRows)continue;const edge=k===ck-r||k===ck+r;for(let c=ci-r;c<=ci+r;c+=edge||!r?1:2*r){if(c<0||c>=cellCols)continue;for(let a=cellStart[k*cellCols+c];a<cellStart[k*cellCols+c+1];a++){const j=order[a];if(j>=capacity||team[j]===mine||this.health[j]<=0)continue;const d=(sx[a]-x[i])**2+(sz[a]-z[i])**2;if(d<far){far=d;best=j;}}}}}
    return best;}
  pickPlace(i,g){const [low,high]=g.area,r=this.radius[i];for(let k=0;k<6;k++){const turn=this.rand(i)*TAU,far=3+this.rand(i)*11,ax=this.x[i]+Math.sin(turn)*far,az=this.z[i]+Math.cos(turn)*far;if(ax<low[0]||ax>high[0]||az<low[2]||az>high[2]){if(k<5)continue;this.aimX[i]=(low[0]+high[0])/2;this.aimZ[i]=(low[2]+high[2])/2;return;}if(this.grid.open(this.x[i],this.z[i],ax,az,r)){this.aimX[i]=ax;this.aimZ[i]=az;this.stuckFor[i]=0;return;}}}
  toGoal(i,g,pace){const out=this.pair,dx=g.goal?g.goal[0]-this.x[i]:0,dz=g.goal?g.goal[2]-this.z[i]:0,near=Math.max(1.5,Math.sqrt(g.count*.45/Math.PI)),d=Math.hypot(dx,dz);this.halt=!g.goal||d<near*((this.flags[i]&flag.arrived)?1.4:1);if(this.halt){out[0]=out[1]=0;return out;}
    this.grid.along(g.field,this.x[i],this.z[i],out);out[0]*=pace;out[1]*=pace;return out;}
  awayFromDanger(i,pace){const out=this.pair,d=this.danger(i,1.6),x=this.x[i],z=this.z[i],{grid}=this;let ax=d?x-d.x:0,az=d?z-d.z:0;const l=Math.hypot(ax,az)||1;ax/=l;az/=l;if(!d){out[0]=out[1]=0;return out;}
    // The most open of five ways that lead away.
    let best=-9,bx=0,bz=0;const jitter=(this.vigor[i]-.5)*.5;for(let k=-2;k<=2;k++){const a=k*.75+jitter,c=Math.cos(a),s=Math.sin(a),tx=ax*c-az*s,tz=ax*s+az*c;let free=0;for(let r=1;r<=4;r+=1.5){const cell=grid.at(x+tx*r,z+tz*r);if(cell<0||!grid.walk[cell]||grid.clear[cell]<this.radius[i])break;free=r;}const score=free*.5+c*1.2;if(score>best){best=score;bx=tx;bz=tz;}}
    out[0]=bx*pace;out[1]=bz*pace;return out;}
  fight(i,g,pace,s,dt){const out=this.pair;out[0]=out[1]=0;let t=this.target[i];if(t<0||this.alive[t]!==1||this.health[t]<=0||this.rand(i)<.1)t=this.target[i]=this.enemy(i,12);if(t<0)return out;const dx=this.x[t]-this.x[i],dz=this.z[t]-this.z[i],d=Math.hypot(dx,dz)||1,reach=(g.reach_m||1.1)+this.radius[i]+this.radius[t]-.3;
    if(d>reach){out[0]=dx/d*pace;out[1]=dz/d*pace;return out;}this.detour[i]=0;this.aimX[i]=this.x[t];this.aimZ[i]=this.z[t];this.hurt(t,(g.damage??12)*dt,0,0,i);return out;}
  // Damage to a member; it falls when its health is gone. push: metres per second.
  hurt(i,amount,pushX=0,pushZ=0,by=-1){if(!this.alive[i]||this.health[i]<=0)return false;this.health[i]-=amount;this.flags[i]|=flag.hit;this.kx[i]+=pushX;this.kz[i]+=pushZ;if(this.health[i]>0)return false;this.health[i]=0;if(this.alive[i]===1)this.setState(i,this.groups[this.group[i]].behavior.down);this.events.push({key:'down',member:i,by});return true;}
  followPath(i,g,pace,dt){
    const out=this.pair,x=this.x[i],z=this.z[i];this.halt=false;out[0]=out[1]=0;let p=this.paths[this.path[i]];if(!p){if(!this.joinPath(i,x,z))return out;p=this.paths[this.path[i]];}
    const loop=p.end==='loop',n=p.count,forward=this.sign[i]?1:-1;let s=Math.max(0,Math.min(n-1,Math.floor(this.along[i])));
    // Where on the path am I: move along with the walk, corrected towards the nearest point.
    const before=this.along[i];let along=before+((x-p.x[s])*p.dx[s]+(z-p.z[s])*p.dz[s]-(before-s));along=before+Math.max(-1.2,Math.min(1.2,along-before));if(loop)along=(along%n+n)%n;else along=Math.max(0,Math.min(n-1,along));this.along[i]=along;s=Math.min(n-1,Math.floor(along));
    const side=-(x-p.x[s])*p.dz[s]+(z-p.z[s])*p.dx[s],away=Math.max(Math.abs(side),Math.hypot(x-p.x[s],z-p.z[s])-1.5);
    const own=this.laneOffset(i,p,s);if(away>p.width/2+1.2||away>1&&!this.grid.open(x,z,p.x[s]-p.dz[s]*own,p.z[s]+p.dx[s]*own,0)){const o=this.joinPath(i,x,z);if(o&&g.home.next[this.grid.at(x,z)]<8&&this.grid.along(g.home,x,z,out)){out[0]*=pace;out[1]*=pace;}return out;}
    // Side streets and crossings that start along this path. Nobody joins a kerb that is full of people waiting.
    for(const e of p.exits)if(before!==along&&(e.at-before)*(e.at-along)<=0&&Math.abs(along-before)<2&&this.rand(i)<.3&&this.paths[e.path].queue[e.sign>0?0:1]<this.paths[e.path].width*1.5){this.take(i,e.path,e.entry,e.sign);return this.followPath(i,g,pace,dt);}
    if(!loop&&(forward>0?along>n-1.6:along<.6)){const links=p.links[forward>0?1:0];
      if(links.length){const l=links[Math.floor(this.rand(i)*links.length)],q=this.paths[l.path];
        if(!q.signal||this.mayCross(q)){this.take(i,l.path,l.at,l.sign||(q.twoWay&&this.rand(i)<.5?-1:1));}else this.halt=true;return out;}
      if(p.end==='respawn'||!p.twoWay){this.teleport(i,p,forward);return out;}this.sign[i]^=1;return out;}
    // Red lights: wait at the kerb of a crossing, or in front of a stop line.
    if(p.signal&&(forward>0?along<1:along>n-2)&&!this.mayCross(p)){p.queued[forward>0?0:1]++;this.halt=true;return out;}
    for(const stop of p.stops){const gap=(stop.at-along)*forward;if(gap>-.2&&gap<Math.max(1.5,pace*pace*.12)&&!this.green(stop)){if(gap<1.6||g.kind!=='drive'){this.halt=gap<1.6;if(this.halt)return out;}pace=Math.min(pace,Math.max(.4,(gap-1.2)*.9));}}
    if(this.spots.length)this.lookForSpot(i);
    const ahead=g.kind==='drive'?Math.max(3,pace*.7):1.8;let t=Math.floor(along+ahead*forward);if(loop)t=(t%n+n)%n;else t=Math.max(0,Math.min(n-1,t));const off=this.laneOffset(i,p,t);let dx=p.x[t]-p.dz[t]*off-x,dz=p.z[t]+p.dx[t]*off-z;if(!loop&&(t===0||t===n-1)){dx+=p.dx[t]*forward;dz+=p.dz[t]*forward;}const l=Math.hypot(dx,dz)||1;out[0]=dx/l*pace;out[1]=dz/l*pace;return out;
  }
  mayCross(p){const s=p.signal,all=s.green+s.red,now=((this.time+(s.offset||0))%all+all)%all;return now<Math.max(1,s.green-p.count/1.4);}
  take(i,path,at,sign){this.path[i]=path;this.along[i]=at;this.sign[i]=sign>0||!this.paths[path].twoWay?1:0;this.lane[i]=this.rand(i);}
  teleport(i,p,forward){const s=forward>0?0:p.count-1,off=this.laneOffset(i,p,s);const x=p.x[s]-p.dz[s]*off,z=p.z[s]+p.dx[s]*off;
    // The entrance has to be free, or a queue of new members would grow inside the one that stands there.
    if(this.crowded(i,x,z)){this.halt=true;return;}this.along[i]=s;this.put(i,x,this.grid.heightAt(x,z),z,Math.atan2(p.dx[s]*forward,p.dz[s]*forward));this.flags[i]|=flag.teleport;}
  // Is the place taken? Cars keep a car length from cars, and everyone their own room from the rest.
  crowded(i,x,z){const car=this.groups[this.group[i]].kind==='drive',own=this.radius[i]*2.2,long=this.nose(i);for(let j=0;j<this.high;j++){if(j===i||this.alive[j]!==1)continue;const r=car&&this.groups[this.group[j]].kind==='drive'?long+this.nose(j)+.5:own;if((this.x[j]-x)**2+(this.z[j]-z)**2<r*r)return true;}return false;}
  lookForSpot(i){if(this.rand(i)>.02)return;for(let k=0;k<this.spots.length;k++){const s=this.spots[k];if(s.users>=s.capacity||(s.x-this.x[i])**2+(s.z-this.z[i])**2>s.radius*s.radius||this.rand(i)>s.chance||!this.grid.open(this.x[i],this.z[i],s.x,s.z,0))continue;s.users++;this.spot[i]=k;this.entered[i]=this.time;return;}}
  // Walks to a bench or window, turns to it, plays its animation, and goes on after its time.
  atSpot(i,pace){const out=this.result,s=this.spots[this.spot[i]%1000],sitting=this.spot[i]>=1000,dx=s.x-this.x[i],dz=s.z-this.z[i],d=Math.hypot(dx,dz);out[0]=out[1]=0;out[2]=false;
    if(!sitting){if(d>.35){if(this.time-this.entered[i]>20||this.stuckFor[i]>3){this.leaveSpot(i);return out;}const k=Math.min(pace,d*2);out[0]=dx/d*k;out[1]=dz/d*k;return out;}this.spot[i]+=1000;this.entered[i]=this.time;this.playClip(i,s.clip);out[2]=true;return out;}
    this.kx[i]=dx*3;this.kz[i]=dz*3;this.yaw[i]+=turnTo(this.yaw[i],s.yaw)*.3;const wait=s.duration[0]+(s.duration[1]-s.duration[0])*this.roll[i];if(this.time-this.entered[i]>wait){this.leaveSpot(i);this.entered[i]=this.time;return out;}out[2]=true;return out;}
  // How far a member reaches forward: a car is longer than its circle.
  nose(i){return this.groups[this.group[i]].kind==='drive'?this.looks[this.look[i]].reach*.95*this.scale[i]:this.radius[i];}
  // Cars follow the car ahead and stop for anyone in front; they turn, but never slide sideways.
  drive(i,g,wantX,wantZ,pace,dt){
    this.halt=false;const want=Math.hypot(wantX,wantZ),x=this.x[i],z=this.z[i],now=this.speed[i],hx=Math.sin(this.yaw[i]),hz=Math.cos(this.yaw[i]),{cellCols,cellRows,cellStart,order,sx,sz,svx,svz,sr,cell,grid}=this,look=4+now*1.4,wide=this.radius[i]*.55;let limit=want,front=-1;
    const x0=Math.max(0,Math.floor((Math.min(x,x+hx*look)-3-grid.minX)/cell)),x1=Math.min(cellCols-1,Math.floor((Math.max(x,x+hx*look)+3-grid.minX)/cell)),z0=Math.max(0,Math.floor((Math.min(z,z+hz*look)-3-grid.minZ)/cell)),z1=Math.min(cellRows-1,Math.floor((Math.max(z,z+hz*look)+3-grid.minZ)/cell));
    for(let k=z0;k<=z1;k++)for(let a=cellStart[k*cellCols+x0];a<cellStart[k*cellCols+x1+1];a++){if(order[a]===i)continue;const dx=sx[a]-x,dz=sz[a]-z,ahead=dx*hx+dz*hz,side=Math.abs(dx*hz-dz*hx);if(ahead<=0||side>wide+Math.min(sr[a],1)||ahead>look+3)continue;const j=order[a],theirs=Math.max(0,svx[a]*hx+svz[a]*hz),gap=ahead-this.nose(i)-(j<this.capacity?this.nose(j):sr[a])-.8,safe=Math.max(0,Math.min(theirs+gap*.7,gap*1.1));if(safe<limit){limit=safe;front=j;}}
    // Behind a car that waits for the light this one waits too; behind anything else it counts as held up.
    if(front>=0&&front<this.capacity&&limit<.3&&this.flags[front]&flag.waiting)this.halt=true;this.tx[i]=want>0?wantX/want*limit:0;this.tz[i]=want>0?wantZ/want*limit:0;
  }
  avoid(i,wantX,wantZ,most,dt,pushes){
    const {cellCols,cellRows,cellStart,order,sx,sz,svx,svz,sr,cell,grid,nearId,nearDistance,line,flags,capacity}=this,x=this.x[i],z=this.z[i],vx=this.vx[i],vz=this.vz[i],r=this.radius[i],ci=Math.floor((x-grid.minX)/cell),ck=Math.floor((z-grid.minZ)/cell);let found=0;
    for(let k=ck>0?ck-1:0,ke=ck+1<cellRows?ck+1:cellRows-1;k<=ke;k++){const c0=k*cellCols+(ci>0?ci-1:0),c1=k*cellCols+(ci+1<cellCols?ci+1:cellCols-1);for(let a=cellStart[c0],ae=cellStart[c1+1];a<ae;a++){const dx=sx[a]-x,dz=sz[a]-z,d=dx*dx+dz*dz;if(order[a]===i||found===NEAR&&d>=nearDistance[NEAR-1])continue;
        // Someone who falls behind does not matter to the way ahead.
        if(dx*wantX+dz*wantZ<0&&d>1.2)continue;let at=found<NEAR?found++:NEAR-1;while(at>0&&nearDistance[at-1]>d){nearDistance[at]=nearDistance[at-1];nearId[at]=nearId[at-1];at--;}nearDistance[at]=d;nearId[at]=a;}}
    const horizon=1.6,step=1/dt;
    for(let k=0;k<found;k++){const a=nearId[k],j=order[a],px=sx[a]-x,pz=sz[a]-z,rx=vx-svx[a],rz=vz-svz[a],need=r+sr[a]+.04,d2=nearDistance[k],share=j>=capacity||flags[j]&flag.standing?1:.5;let dx,dz,ux,uz;
      if(d2>need*need){const inv=1/horizon,wx=rx-inv*px,wz=rz-inv*pz,w2=wx*wx+wz*wz,dot=wx*px+wz*pz;
        if(dot<0&&dot*dot>need*need*w2){const w=Math.sqrt(w2),nx=wx/w,nz=wz/w;dx=nz;dz=-nx;const u=need*inv-w;ux=nx*u;uz=nz*u;}
        else{const leg=Math.sqrt(d2-need*need);if(px*wz-pz*wx>0){dx=(px*leg-pz*need)/d2;dz=(px*need+pz*leg)/d2;}else{dx=-(px*leg+pz*need)/d2;dz=-(-px*need+pz*leg)/d2;}const t=rx*dx+rz*dz;ux=t*dx-rx;uz=t*dz-rz;}}
      else{const wx=rx-step*px,wz=rz-step*pz,w=Math.sqrt(wx*wx+wz*wz)||1,nx=wx/w,nz=wz/w;dx=nz;dz=-nx;const u=Math.min(need*step-w,1.5);ux=nx*u;uz=nz*u;}
      const o=k*4;line[o]=vx+share*ux;line[o+1]=vz+share*uz;line[o+2]=dx;line[o+3]=dz;}
    const fail=this.program2(line,found,most,wantX,wantZ,false);if(fail<found)this.program3(found,fail,most);
    // In a jam everyone waits for everyone: whoever stood long enough shoulders on, and separation makes room.
    const press=pushes&&this.stuckFor[i]>1.5?Math.min(.6,(this.stuckFor[i]-1.5)*.3):0;this.tx[i]=this.result[0]+(wantX*.7-this.result[0])*press;this.tz[i]=this.result[1]+(wantZ*.7-this.result[1])*press;return found;
  }
  program1(lines,at,most,wx,wz,direction){const o=at*4,px=lines[o],pz=lines[o+1],dx=lines[o+2],dz=lines[o+3],dot=px*dx+pz*dz,disc=dot*dot+most*most-px*px-pz*pz;if(disc<0)return false;const root=Math.sqrt(disc);let low=-dot-root,high=-dot+root;
    for(let k=0;k<at;k++){const q=k*4,ex=lines[q+2],ez=lines[q+3],den=dx*ez-dz*ex,num=ex*(pz-lines[q+1])-ez*(px-lines[q]);if(Math.abs(den)<=EPS){if(num<0)return false;continue;}const t=num/den;if(den>=0){if(t<high)high=t;}else if(t>low)low=t;if(low>high)return false;}
    let t;if(direction)t=wx*dx+wz*dz>0?high:low;else{t=dx*(wx-px)+dz*(wz-pz);t=t<low?low:t>high?high:t;}this.result[0]=px+t*dx;this.result[1]=pz+t*dz;return true;}
  program2(lines,count,most,wx,wz,direction){const r=this.result;if(direction){r[0]=wx*most;r[1]=wz*most;}else{const l=wx*wx+wz*wz;if(l>most*most){const k=most/Math.sqrt(l);r[0]=wx*k;r[1]=wz*k;}else{r[0]=wx;r[1]=wz;}}
    for(let k=0;k<count;k++){const o=k*4;if(lines[o+2]*(lines[o+1]-r[1])-lines[o+3]*(lines[o]-r[0])>0){const a=r[0],b=r[1];if(!this.program1(lines,k,most,wx,wz,direction)){r[0]=a;r[1]=b;return k;}}}return count;}
  // No velocity satisfies everyone: the one that breaks the promises least.
  program3(count,begin,most){const {line,line3,result}=this;let distance=0;for(let i=begin;i<count;i++){const o=i*4,px=line[o],pz=line[o+1],dx=line[o+2],dz=line[o+3];if(dx*(pz-result[1])-dz*(px-result[0])<=distance)continue;let n=0;
      for(let j=0;j<i;j++){const q=j*4,ex=line[q+2],ez=line[q+3],det=dx*ez-dz*ex,t=n*4;if(Math.abs(det)<=EPS){if(dx*ex+dz*ez>0)continue;line3[t]=(px+line[q])/2;line3[t+1]=(pz+line[q+1])/2;}else{const k=(ex*(pz-line[q+1])-ez*(px-line[q]))/det;line3[t]=px+k*dx;line3[t+1]=pz+k*dz;}const ax=ex-dx,az=ez-dz,l=Math.sqrt(ax*ax+az*az)||1;line3[t+2]=ax/l;line3[t+3]=az/l;n++;}
      const a=result[0],b=result[1];if(this.program2(line3,n,most,-dz,dx,true)<n){result[0]=a;result[1]=b;}distance=dx*(pz-result[1])-dz*(px-result[0]);}}

  move(dt){
    const {alive,x,y,z,px,py,pz,qx,qy,qz,qyaw,yaw,pyaw,vx,vz,tx,tz,kx,kz,speed,timeA,timeB,blend,clipA,clipB,clipFor,look,scale,flags,looks,group,groups,state,spot,aimX,aimZ,target}=this,high=this.high,fade=Math.exp(-6*dt);
    for(let i=0;i<high;i++){if(alive[i]!==1)continue;px[i]=qx[i];py[i]=qy[i];pz[i]=qz[i];pyaw[i]=qyaw[i];const l=looks[look[i]],g=groups[group[i]],st=g.behavior.states[state[i]];let s;
      // What walls and neighbours took away since the last move is not speed any more.
      const v0=vx[i]*vx[i]+vz[i]*vz[i];if(v0>1e-4){const lost=((x[i]-px[i])*vx[i]+(z[i]-pz[i])*vz[i])/(dt*v0);if(lost<0){const k=Math.max(0,1+lost);vx[i]*=k;vz[i]*=k;if(g.kind==='drive')speed[i]*=k;}}
      if(g.kind==='drive'){const want=Math.sqrt(tx[i]*tx[i]+tz[i]*tz[i]);let v=speed[i];v+=Math.max(-7*dt,Math.min(2.5*dt,want-v));if(want>.05)yaw[i]+=Math.max(-1.2*dt,Math.min(1.2*dt,turnTo(yaw[i],Math.atan2(tx[i],tz[i]))))*Math.min(1,v/2);speed[i]=s=v;vx[i]=Math.sin(yaw[i])*v;vz[i]=Math.cos(yaw[i])*v;}
      else{const ax=tx[i]-vx[i],az=tz[i]-vz[i],a=Math.sqrt(ax*ax+az*az),most=9*dt,k=a>most?most/a:1;vx[i]+=ax*k;vz[i]+=az*k;s=Math.sqrt(vx[i]*vx[i]+vz[i]*vz[i]);speed[i]+=(s-speed[i])*.25;
        if(st.move===MOVE.fight&&s<.3&&target[i]>=0)yaw[i]+=turnTo(yaw[i],Math.atan2(aimX[i]-x[i],aimZ[i]-z[i]))*Math.min(1,8*dt);else if(s>.25)yaw[i]+=turnTo(yaw[i],Math.atan2(vx[i],vz[i]))*Math.min(1,7*dt);s=speed[i];}
      x[i]+=(vx[i]+kx[i])*dt;z[i]+=(vz[i]+kz[i])*dt;kx[i]*=fade;kz[i]*=fade;if(yaw[i]>TAU){yaw[i]-=TAU;pyaw[i]-=TAU;}else if(yaw[i]<-TAU){yaw[i]+=TAU;pyaw[i]+=TAU;}qx[i]=x[i];qy[i]=y[i];qz[i]=z[i];qyaw[i]=yaw[i];
      // Animation: the state's own clip, or standing, walking and running by speed with the feet keeping pace.
      clipFor[i]+=dt;let c=clipA[i];const own=spot[i]>=1000||st.clip&&(st.move!==MOVE.fight||s<.6);
      if(!own&&clipFor[i]>.3){const walk=l.clips[l.walk],run=l.clips[l.run],size=scale[i],next=s<.18?l.idle:l.run!==l.walk&&s>(walk.speed+run.speed)*.5*size*(c===l.run?.88:1.05)?l.run:l.walk;if(next!==c){this.playClip(i,next);c=clipA[i];}}
      else if(own&&st.clip&&st.move===MOVE.fight&&clipFor[i]>.3)this.playClip(i,st.clip);
      const clip=l.clips[c=clipA[i]],rate=clip.speed>0?Math.max(.4,Math.min(2.2,s/(clip.speed*scale[i]))):1;let t=timeA[i]+dt*rate/clip.duration;if(t>=1)t=clip.loop?t%1:1;timeA[i]=t;
      if(blend[i]>0){const old=l.clips[clipB[i]];t=timeB[i]+dt*(old.speed>0?Math.max(.4,Math.min(2.2,s/(old.speed*scale[i]))):1)/old.duration;timeB[i]=t>=1?old.loop?t%1:1:t;blend[i]=Math.max(0,blend[i]-dt/.22);}
    }
  }

  // Rows for drawing: x y z yaw | scale frameA frameB blend | look+flags seed 0 0. The picture runs one move (1/30 s) behind and glides between the last two.
  pack(rows){
    const t=Math.min(1,((this.tick&1?0:1)+this.left/crowdStep)/2),{alive,px,py,pz,qx:x,qy:y,qz:z,pyaw,qyaw:yaw,scale,looks,look,clipA,clipB,timeA,timeB,blend,flags,serial}=this,ints=new Uint32Array(rows.buffer,rows.byteOffset,rows.length);
    for(let i=0,o=0;i<this.high;i++,o+=crowdRowFloats){if(alive[i]!==1){ints[o+8]=0xffffffff;continue;}const l=looks[look[i]],a=l.clips[clipA[i]],b=l.clips[clipB[i]];rows[o]=px[i]+(x[i]-px[i])*t;rows[o+1]=py[i]+(y[i]-py[i])*t;rows[o+2]=pz[i]+(z[i]-pz[i])*t;rows[o+3]=pyaw[i]+(yaw[i]-pyaw[i])*t;
      rows[o+4]=scale[i];rows[o+5]=a.start+timeA[i]*a.frames;rows[o+6]=b.start+timeB[i]*b.frames;rows[o+7]=blend[i];ints[o+8]=look[i]|(flags[i]&flag.teleport?256:0);ints[o+9]=mix(serial[i]);rows[o+10]=rows[o+11]=0;flags[i]&=~flag.teleport;}
    return this.high;
  }
  member(i){if(!Number.isInteger(i)||i<0||i>=this.high||!this.alive[i])return null;const g=this.groups[this.group[i]],l=this.looks[this.look[i]];return {member:i,position:[this.x[i],this.y[i],this.z[i]],yaw:this.yaw[i]*180/Math.PI,speed:this.speed[i],state:g.behavior.states[this.state[i]].name,group:g.name,look:this.look[i],scale:this.scale[i],health:this.health[i],promoted:this.alive[i]===2,clip:l.clips[this.clipA[i]].name,clipTime:this.timeA[i]*l.clips[this.clipA[i]].duration,serial:this.serial[i],seed:mix(this.serial[i])};}
  nearest(x,z,limit=Infinity,skip=()=>false){let best=-1,far=limit*limit;for(let i=0;i<this.high;i++)if(this.alive[i]===1&&this.health[i]>0){const d=(this.x[i]-x)**2+(this.z[i]-z)**2;if(d<far&&!skip(i)){far=d;best=i;}}return best;}
  within(x,y,z,radius){const out=[];for(let i=0;i<this.high;i++)if(this.alive[i]===1&&this.health[i]>0){const d=(this.x[i]-x)**2+(this.z[i]-z)**2;if(d<=radius*radius&&Math.abs(this.y[i]+.9-y)<=radius+1)out.push([d,i]);}return out.sort((a,b)=>a[0]-b[0]||a[1]-b[1]).map(r=>r[1]);}
  // First member an upright capsule of its size stops the segment at: {member,t,position,normal}.
  raycast(a,b){const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2],flat=dx*dx+dz*dz;let best=null;for(let i=0;i<this.high;i++){if(this.alive[i]!==1||this.health[i]<=0)continue;const r=this.radius[i],fx=a[0]-this.x[i],fz=a[2]-this.z[i],top=this.y[i]+(this.looks[this.look[i]].height||1.8)*this.scale[i];let t0=0,t1=1;
      if(flat<1e-9){if(fx*fx+fz*fz>r*r)continue;}else{const p=(fx*dx+fz*dz)/flat,q=(fx*fx+fz*fz-r*r)/flat,k=p*p-q;if(k<0)continue;const root=Math.sqrt(k);t0=Math.max(0,-p-root);t1=Math.min(1,-p+root);if(t0>t1)continue;}
      if(Math.abs(dy)>1e-9){const u=(this.y[i]-a[1])/dy,v=(top-a[1])/dy;t0=Math.max(t0,Math.min(u,v));t1=Math.min(t1,Math.max(u,v));if(t0>t1)continue;}else if(a[1]<this.y[i]||a[1]>top)continue;
      if(!best||t0<best.t)best={member:i,t:t0};}
    if(best){const i=best.member;best.position=[a[0]+dx*best.t,a[1]+dy*best.t,a[2]+dz*best.t];const nx=best.position[0]-this.x[i],nz=best.position[2]-this.z[i],l=Math.hypot(nx,nz);best.normal=l>1e-6?[nx/l,0,nz/l]:[0,1,0];}return best;}
  addDanger(x,z,radius,seconds){this.dangers.push({x,z,radius,until:this.time+seconds});}
  // Drawn by a full object now; the member keeps its place in the crowd and follows it.
  promote(i){this.leaveSpot(i);this.alive[i]=2;}
  follow(i,[x,y,z],yaw){this.put(i,x,y,z,yaw);}
  demote(i){const c=this.grid.nearestOpen(this.x[i],this.z[i],this.radius[i]);if(c>=0&&c!==this.grid.at(this.x[i],this.z[i])){this.x[i]=this.grid.centerX(c);this.z[i]=this.grid.centerZ(c);}this.alive[i]=1;for(const k of ['vx','vz','tx','tz','kx','kz','stuckFor','detour','blend','speed'])this[k][i]=0;this.put(i,this.x[i],this.grid.heightAt(this.x[i],this.z[i]),this.z[i],this.yaw[i]);this.flags[i]=flag.teleport;if(this.groups[this.group[i]].paths.length)this.joinPath(i,this.x[i],this.z[i]);this.setState(i,this.health[i]>0?this.groups[this.group[i]].behavior.start:this.groups[this.group[i]].behavior.down);}
  // Every count in one readable record.
  stats(){const byState={},byGroup={};let alive=0,promoted=0,moving=0,waiting=0,stuck=0,down=0,speed=0,resting=0;for(let i=0;i<this.high;i++){if(!this.alive[i])continue;const g=this.groups[this.group[i]],s=g.behavior.states[this.state[i]].name;byGroup[g.name]=(byGroup[g.name]||0)+1;if(this.alive[i]===2){promoted++;continue;}alive++;byState[s]=(byState[s]||0)+1;if(this.health[i]<=0){down++;continue;}if(this.speed[i]>.15){moving++;speed+=this.speed[i];}else if(this.flags[i]&flag.waiting)waiting++;else if(this.flags[i]&flag.standing)resting++;if(this.stuckFor[i]>10)stuck++;}
    return {members:alive+promoted,alive,promoted,moving,waiting,standing:resting,stuck,down,averageSpeed:moving?speed/moving:0,byState,byGroup,time:this.time,stepMs:this.meanMs,cells:this.grid.walkable};}
  // The checks behind "nobody stands in a wall or in someone else", over every member.
  audit(){const {grid}=this;let deepest=0,overlapping=0,inWall=0,wallDepth=0;this.sort();const {cellCols,cellRows,cellStart,order,sx,sz,sr,capacity}=this;
    for(let c=0;c<cellCols*cellRows;c++)for(let a=cellStart[c];a<cellStart[c+1];a++)for(let row=0;row<=1;row++)for(let col=-1;col<=1;col++){const cc=c%cellCols+col,rr=Math.floor(c/cellCols)+row;if(cc<0||cc>=cellCols||rr>=cellRows||row===0&&col<0)continue;const n=rr*cellCols+cc;for(let b=n===c?a+1:cellStart[n];b<cellStart[n+1];b++){if(order[a]>=capacity&&order[b]>=capacity)continue;const d=sr[a]+sr[b]-Math.hypot(sx[a]-sx[b],sz[a]-sz[b]);if(d>.05)overlapping++;if(d>deepest)deepest=d;}}
    for(let i=0;i<this.high;i++)if(this.alive[i]===1){const c=grid.at(this.x[i],this.z[i]);if(c<0||!grid.walk[c])inWall++;}
    return {overlapping,deepest,inWall};}
  hash(){let h=0;const bits=new Uint32Array(this.x.buffer,0,this.high),bz=new Uint32Array(this.z.buffer,0,this.high);for(let i=0;i<this.high;i++)h=mix(h^bits[i]^Math.imul(bz[i],31)^this.state[i]+this.alive[i]*64);return h;}
}
