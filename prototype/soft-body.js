// Soft bodies made from any mesh: a jelly keeps its shape and volume, a balloon only its volume (pressure), cloth neither.
// The surface itself is simulated and touches the world, so nothing hovers. Coarse meshes are subdivided so that they can
// bend; meshes finer than the wanted detail follow a simpler cage.
import {BufferAttribute,BufferGeometry,Group,Matrix4,Mesh,Quaternion,Vector3} from 'three';
import {Welder} from './fracture.js';
export const softKinds=['jelly','balloon','cloth'],softPins=['none','top','bottom','left','right'];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],length=a=>Math.hypot(a[0],a[1],a[2]);
// mesh: meshData(), scale: size of the object. Everything returned is in metres in the space of the object.
export function prepareSoftMesh(mesh,scale,detail){
  if(!mesh.triangles.length)throw Error('부드럽게 만들 메시가 없어요. 도형이나 모델이 있는 오브젝트에 쓰세요.');if(mesh.triangles.length>150000)throw Error('부드러운 물체의 메시는 삼각형 5만 개까지예요: '+mesh.triangles.length/3);
  const flip=scale[0]*scale[1]*scale[2]<0,rows=[];for(let i=0;i<mesh.positions.length/3;i++)rows.push([0,1,2].map(k=>mesh.positions[i*3+k]*scale[k]).concat([0,1,2].map(k=>mesh.normals[i*3+k]/scale[k]),mesh.uvs.slice(i*2,i*2+2)));
  let faces=[];for(let f=0;f<mesh.triangles.length/3;f++){const v=mesh.triangles.slice(f*3,f*3+3);if(flip)v.reverse();faces.push({v,material:mesh.faceMaterials[f]});}
  const low=[0,1,2].map(k=>rows.reduce((m,r)=>Math.min(m,r[k]),Infinity)),high=[0,1,2].map(k=>rows.reduce((m,r)=>Math.max(m,r[k]),-Infinity)),size=Math.max(...sub(high,low)),area=faces.reduce((s,{v})=>s+length(cross(sub(rows[v[1]],rows[v[0]]),sub(rows[v[2]],rows[v[0]])))/2,0),step=Math.sqrt(1.15*area/detail);if(!(step>0))throw Error('메시 크기가 0이에요.');
  let welder,ids;const weld=()=>{welder=new Welder(size*2e-5);ids=rows.map(r=>welder.id(r));};weld();
  // Long edges are halved together on both sides, so no cracks appear.
  for(let pass=0;pass<7&&welder.points.length<detail;pass++){const middle=new Map(),long=(a,b)=>length(sub(rows[a],rows[b]))>step*1.5,cut=(a,b)=>{const key=a<b?a+'_'+b:b+'_'+a;if(!middle.has(key))middle.set(key,rows.push(rows[a].map((v,k)=>(v+rows[b][k])/2))-1);return middle.get(key);},next=[];
    for(const face of faces){const [a,b,c]=face.v,x=long(a,b)?cut(a,b):-1,y=long(b,c)?cut(b,c):-1,z=long(c,a)?cut(c,a):-1,add=(...v)=>next.push({v,material:face.material}),n=(x>=0)+(y>=0)+(z>=0);
      if(!n)next.push(face);else if(n===3){add(a,x,z);add(x,b,y);add(z,y,c);add(x,y,z);}
      else for(const [p,q,r,pq,qr,rp] of [[a,b,c,x,y,z],[b,c,a,y,z,x],[c,a,b,z,x,y]]){if(n===1&&pq>=0){add(p,pq,r);add(pq,q,r);break;}if(n===2&&rp<0){add(pq,q,qr);add(p,pq,qr);add(p,qr,r);break;}}}
    if(next.length===faces.length)break;faces=next;weld();}
  const edges=new Map(),surface=[];for(const {v} of faces){const w=v.map(i=>ids[i]);if(w[0]===w[1]||w[1]===w[2]||w[0]===w[2])continue;surface.push(w);for(let k=0;k<3;k++){const a=w[k],b=w[(k+1)%3],key=a<b?a+'_'+b:b+'_'+a;edges.set(key,(edges.get(key)||0)+(a<b?1:-1));}}
  const closed=[...edges.values()].every(n=>!n);
  let particles=welder.points,triangles=surface,bind=null;
  if(particles.length>detail*1.6){
    // The cage: points of one grid box become one particle.
    let result;for(let cell=step*.9,tries=0;tries<12;tries++,cell*=1.18){const boxes=new Map(),of=welder.points.map(p=>{const key=p.map((v,k)=>Math.floor((v-low[k])/cell+.5)).join();let b=boxes.get(key);if(!b)boxes.set(key,b={id:boxes.size,sum:[0,0,0],n:0});for(let k=0;k<3;k++)b.sum[k]+=p[k];b.n++;return b.id;}),seen=new Set(),list=[];
      for(const w of surface){const t=w.map(i=>of[i]);if(t[0]===t[1]||t[1]===t[2]||t[0]===t[2])continue;const m=t.indexOf(Math.min(...t)),turned=[t[m],t[(m+1)%3],t[(m+2)%3]],key=turned.join(),back=[turned[0],turned[2],turned[1]].join();if(seen.has(back)){seen.delete(back);continue;}seen.add(key);}
      for(const key of seen)list.push(key.split(',').map(Number));result={particles:[...boxes.values()].map(b=>b.sum.map(v=>v/b.n)),triangles:list};if(result.particles.length<=detail*1.3&&list.length)break;}
    // Boxes that no triangle uses would be loose points.
    const used=[...new Set(result.triangles.flat())].sort((a,b)=>a-b),rename=new Map(used.map((v,i)=>[v,i]));particles=used.map(i=>result.particles[i]);triangles=result.triangles.map(t=>t.map(i=>rename.get(i)));if(triangles.length<4)throw Error('메시를 단순하게 만들지 못했어요. 정밀도를 높여 보세요.');
    bind=welder.points.map(p=>nearest(p,particles,triangles));
  }
  // Render vertices at one place with the same authored normal stay smooth together; other normals keep their hard edge.
  const smooth=new Map(),group=rows.map((r,i)=>{const l=Math.hypot(r[3],r[4],r[5])||1,key=ids[i]+':'+[3,4,5].map(k=>Math.round(r[k]/l*8)).join();if(!smooth.has(key))smooth.set(key,smooth.size);return smooth.get(key);}),index=[],groups=[];
  for(const material of [...new Set(faces.map(f=>f.material))]){const start=index.length;for(const f of faces)if(f.material===material)index.push(...f.v);groups.push([material,start,index.length-start]);}
  return {particles,triangles,closed,bind,size,low,high,points:Uint32Array.from(ids),pointCount:welder.points.length,uvs:Float32Array.from(rows.flatMap(r=>[r[6],r[7]])),index:Uint32Array.from(index),groups,smooth:Uint32Array.from(group),smoothCount:smooth.size,start:rows.map(r=>r.slice(0,3))};
}
// Nearest cage triangle of a point: corner weights and the distance along the normal.
function nearest(p,particles,triangles){let best=null,distance=Infinity;for(const t of triangles){const [a,b,c]=t.map(i=>particles[i]),ab=sub(b,a),ac=sub(c,a),n=cross(ab,ac),nn=dot(n,n);if(!nn)continue;const ap=sub(p,a),v=dot(cross(ap,ac),n)/nn,w=dot(cross(ab,ap),n)/nn;let m=[Math.max(0,1-v-w),Math.max(0,v),Math.max(0,w)];const s=m[0]+m[1]+m[2];m=m.map(x=>x/s);const q=[0,1,2].map(k=>a[k]*m[0]+b[k]*m[1]+c[k]*m[2]),d=length(sub(p,q));if(d<distance){distance=d;best=[...t,1-v-w,v,w,dot(ap,n)/Math.sqrt(nn)];}}
  return best;}

export class SoftObject{
  constructor({object,group,mesh,space,physics,component,settings,moved}){
    Object.assign(this,{object,group,mesh,space,physics,component,settings,moved});if(settings.kind==='balloon'&&!mesh.closed)throw Error('풍선은 구멍이 없는 메시가 필요해요. 종류를 천으로 바꾸거나 닫힌 모델을 쓰세요.');
    const {R,world}=space,p=settings,matrix=this.matrix=this.pose(),v=new Vector3(),points=new Float32Array(mesh.particles.length*3);mesh.particles.forEach((q,i)=>v.set(...q).applyMatrix4(matrix).toArray(points,i*3));
    const material=this.material(),desc=R.SoftBodyDesc.trimesh(points,Uint32Array.from(mesh.triangles.flat()));if(!desc)throw Error('이 메시로 부드러운 물체를 만들지 못했어요. 겹친 면이나 두께 0인 부분을 고쳐 주세요.');
    const k=mesh.particles,range=[0,1,2].map(a=>mesh.high[a]-mesh.low[a]),edge={top:[1,1],bottom:[1,0],left:[0,0],right:[0,1]}[p.pins];this.pins=new Map();if(edge)k.forEach((q,i)=>{const t=(q[edge[0]]-mesh.low[edge[0]])/(range[edge[0]]||1);if(edge[1]?t>=1-p.pinShare:t<=p.pinShare)this.pins.set(i,new Vector3(...q));});
    desc.setMaterial(material).setMass(p.mass).setParticleRadius(p.thickness).setSelfContacts(p.selfCollision).setLinearDamping(p.drag).setGravityScale(p.gravityScale).setPinnedParticles([...this.pins.keys()]).setShapeMatching(p.kind==='jelly').setSoftCcdPrediction?.(.2);
    if(p.kind!=='cloth'&&mesh.closed)desc.setVolumePreservation(true).setVolumeFactor(p.pressure);
    desc.setSurfaceCollider(R.ColliderDesc.ball(p.thickness).setFriction(p.friction).setRestitution(p.restitution).setActiveHooks(R.ActiveHooks.FILTER_CONTACT_PAIRS|R.ActiveHooks.FILTER_INTERSECTION_PAIRS).setActiveCollisionTypes(R.ActiveCollisionTypes.ALL));
    const body=this.body=world.createSoftBody(desc);this.handles=[];for(let i=0;i<body.numMeshes();i++){const collider=body.meshCollider(i);if(!collider)continue;this.handles.push(collider.handle);physics.addPart(space,{object,component,collider,softBody:true,p:{layer:p.layer,mask:p.mask}});}
    // Impulses and speeds meant for the object reach every particle.
    const mean=()=>{const a=body.particleVelocities(),n=body.numParticles(),s={x:0,y:0,z:0};for(let i=0;i<n;i++){s.x+=a[i*3]/n;s.y+=a[i*3+1]/n;s.z+=a[i*3+2]/n;}return s;},none=()=>{};
    this.record={object,p:{},dim:3,colliders:new Map(),body:{isDynamic:()=>true,isFixed:()=>false,isKinematic:()=>false,isCcdEnabled:()=>false,isSleeping:()=>body.isSleeping(),wakeUp:()=>body.wakeUp(),mass:()=>body.mass(),translation:()=>body.centerOfMass(),worldCom:()=>body.centerOfMass(),rotation:()=>({x:0,y:0,z:0,w:1}),linvel:mean,angvel:()=>({x:0,y:0,z:0}),setAngvel:none,applyTorqueImpulse:none,addTorque:none,resetTorques:none,
      setLinvel:v=>{for(let i=0;i<body.numParticles();i++)if(!this.pins.has(i))body.setParticleVelocity(i,v);body.wakeUp();},applyImpulse:(v,wake=true)=>body.applyImpulse(per(v,body.mass()),wake),applyImpulseAtPoint:(v,at)=>this.push(v,at,mesh.size/2),addForce:(v,wake=true)=>body.addForce(per(v,body.numParticles()),wake),resetForces:(wake=true)=>body.resetForces(wake)}};
    physics.ownBodies(object,this.record);this.offset=body.centerOfMass();this.offset=[object.position[0]-this.offset.x,object.position[1]-this.offset.y,object.position[2]-this.offset.z];this.placed=[...object.position];this.volume0=mesh.closed?body.volume():0;this.show();this.write();
  }
  // A total impulse shared by the points within radius, fading to its edge. (Rapier 0.21 gives the full value to every point
  // in applyImpulseAtPoint and addForce, and applyImpulse is a change of speed.)
  push(value,at,radius){const a=this.body.particlePositions(),near=[];let sum=0,closest=0,least=Infinity;for(let i=0;i<a.length/3;i++){const d=Math.hypot(a[i*3]-at.x,a[i*3+1]-at.y,a[i*3+2]-at.z);if(d<least){least=d;closest=i;}if(d<radius){near.push([i,1-d/radius]);sum+=1-d/radius;}}if(!(sum>0)){if(least>radius)return;near.push([closest,1]);sum=1;}for(const [i,w] of near)this.body.applyParticleImpulse(i,per(value,sum/w),true);}
  pose(){this.group.updateWorldMatrix(true,false);const p=new Vector3(),q=new Quaternion();this.group.matrixWorld.decompose(p,q,new Vector3());return new Matrix4().compose(p,q,new Vector3(1,1,1));}
  material(){const {R}=this.space,p=this.settings,hz=p.kind==='cloth'?6*20**p.stiffness:40**p.stiffness,m=R.SoftBodyMaterial.uniform(hz,p.damping),spring=(naturalFrequency,dampingRatio)=>({naturalFrequency,dampingRatio});if(p.kind==='cloth')m.bendSoftness=spring(.5*40**p.stiffness,p.damping);if(p.kind==='balloon')m.bendSoftness=spring(1,p.damping);m.shapeMatchingSoftness=spring(hz,p.damping);m.volumeSoftness=spring(30,1);return m;}
  // Holding every point costs a sixth and still carries what lies on it; a disabled body would let things fall through.
  freeze(on){if(!!this.frozen===on)return;this.frozen=on;for(let i=0;i<this.body.numParticles();i++)if(!this.pins.has(i)){this.body.setParticlePinned(i,on);this.body.setParticleVelocity(i,{x:0,y:0,z:0});}this.body.wakeUp();}
  set(settings){this.settings=settings;this.body.setMaterial(this.material());if(settings.kind!=='cloth'&&this.mesh.closed)this.body.setVolumeFactor(settings.pressure);this.body.wakeUp();}
  // Pins follow the object; an object without pins follows its body, and moving it moves the whole body.
  before(delta){
    const o=this.object;if(this.pins.size){const next=this.pose();if(!next.equals(this.matrix)){this.matrix=next;const v=new Vector3();for(const [i,local] of this.pins)this.body.setParticleKinematicTarget(i,xyz(v.copy(local).applyMatrix4(next)));this.body.wakeUp();}}
    else{const d=o.position.map((v,k)=>v-this.placed[k]);if(d.some(v=>Math.abs(v)>1e-5)){const a=this.body.particlePositions();for(let i=0;i<a.length/3;i++)this.body.setParticlePosition(i,{x:a[i*3]+d[0],y:a[i*3+1]+d[1],z:a[i*3+2]+d[2]});this.placed=[...o.position];this.body.wakeUp();}}
    if(o.windForce&&this.settings.kind==='cloth'){this.body.resetForces(false);this.body.addForce(per({x:o.windForce[0],y:o.windForce[1],z:o.windForce[2]},this.body.numParticles()),true);this.blown=true;}else if(this.blown){this.body.resetForces(true);this.blown=false;}
  }
  show(){const model=this.group.getObjectByProperty('isMesh',true);if(!this.mesh.materials?.length)return;
    const m=this.mesh,g=new BufferGeometry(),count=m.points.length;this.geometry=g;g.setAttribute('position',new BufferAttribute(new Float32Array(count*3),3));g.setAttribute('normal',new BufferAttribute(new Float32Array(count*3),3));g.setAttribute('uv',new BufferAttribute(m.uvs,2));g.setIndex(new BufferAttribute(m.index,1));m.groups.forEach(([,start,n],i)=>g.addGroup(start,n,i));
    const mesh=new Mesh(g,m.groups.length>1?m.groups.map(([i])=>m.materials[i]):m.materials[m.groups[0][0]]);mesh.castShadow=model?.castShadow??true;mesh.receiveShadow=model?.receiveShadow??true;mesh.frustumCulled=false;mesh.userData.objectId=this.object.id;
    this.hidden=this.group.children.filter(c=>c.visible&&(!c.userData.objectId||c.userData.objectId===this.object.id));for(const c of this.hidden)c.visible=false;this.holder=new Group();this.holder.name='HB Soft Body';this.holder.matrixAutoUpdate=false;this.holder.add(mesh);this.group.add(this.holder);}
  write(){
    const body=this.body;if(!this.pins.size){const c=body.centerOfMass(),to=[c.x+this.offset[0],c.y+this.offset[1],c.z+this.offset[2]];if(to.some((v,k)=>Math.abs(v-this.object.position[k])>1e-5)){this.moved(this.object,to);this.placed=[...this.object.position];}}
    if(!this.holder)return;this.group.updateWorldMatrix(true,false);this.holder.matrix.copy(this.group.matrixWorld).invert();this.holder.matrixWorldNeedsUpdate=true;if(this.drawn&&body.isSleeping())return;this.drawn=true;
    const m=this.mesh,a=body.particlePositions(),out=this.geometry.attributes.position,normal=this.geometry.attributes.normal,p=out.array,n=normal.array;let at=a;
    if(m.bind){at=this.skin??=new Float32Array(m.pointCount*3);for(let i=0;i<m.bind.length;i++){const b=m.bind[i],x=b[0]*3,y=b[1]*3,z=b[2]*3,ux=a[y]-a[x],uy=a[y+1]-a[x+1],uz=a[y+2]-a[x+2],vx=a[z]-a[x],vy=a[z+1]-a[x+1],vz=a[z+2]-a[x+2],nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx,l=b[6]/(Math.hypot(nx,ny,nz)||1);at[i*3]=a[x]*b[3]+a[y]*b[4]+a[z]*b[5]+nx*l;at[i*3+1]=a[x+1]*b[3]+a[y+1]*b[4]+a[z+1]*b[5]+ny*l;at[i*3+2]=a[x+2]*b[3]+a[y+2]*b[4]+a[z+2]*b[5]+nz*l;}}
    for(let i=0;i<m.points.length;i++){const s=m.points[i]*3;p[i*3]=at[s];p[i*3+1]=at[s+1];p[i*3+2]=at[s+2];}
    const sum=this.sums??=new Float32Array(m.smoothCount*3);sum.fill(0);const ix=m.index;for(let f=0;f<ix.length;f+=3){const x=ix[f]*3,y=ix[f+1]*3,z=ix[f+2]*3,ux=p[y]-p[x],uy=p[y+1]-p[x+1],uz=p[y+2]-p[x+2],vx=p[z]-p[x],vy=p[z+1]-p[x+1],vz=p[z+2]-p[x+2],nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;for(let k=0;k<3;k++){const s=m.smooth[ix[f+k]]*3;sum[s]+=nx;sum[s+1]+=ny;sum[s+2]+=nz;}}
    for(let i=0;i<m.points.length;i++){const s=m.smooth[i]*3,l=Math.hypot(sum[s],sum[s+1],sum[s+2])||1;n[i*3]=sum[s]/l;n[i*3+1]=sum[s+1]/l;n[i*3+2]=sum[s+2]/l;}out.needsUpdate=normal.needsUpdate=true;
  }
  dispose(){for(const h of this.handles)this.physics.removePart(this.space,h);this.space.world.removeSoftBody(this.body);this.physics.ownBodies(this.object,null);if(this.holder){this.holder.removeFromParent();this.geometry.dispose();for(const c of this.hidden)c.visible=true;this.holder=null;}}
  snapshot(){const a=this.body.particlePositions();let low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity];for(let i=0;i<a.length;i++){const k=i%3;low[k]=Math.min(low[k],a[i]);high[k]=Math.max(high[k],a[i]);}const v=this.record.body.linvel(),t=x=>+x.toFixed(4);
    return {kind:this.settings.kind,particles:a.length/3,closed:this.mesh.closed,volume:this.volume0?t(this.body.volume()/this.volume0):null,sleeping:this.body.isSleeping(),frozen:!!this.frozen,pinned:this.pins.size,min:low.map(t),max:high.map(t),speed:t(Math.hypot(v.x,v.y,v.z))};}
}
const xyz=v=>({x:v.x,y:v.y,z:v.z}),per=(v,n)=>({x:v.x/n,y:v.y/n,z:v.z/n});
