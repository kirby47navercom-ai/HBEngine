// HLSL shared by every compiled effect graph (see vfx-graph.js). The renderer (native/desktop/VisualEffects.hpp) only
// binds buffers: all behaviour is in this text plus the code generated from the graph, compiled through the shader cache.
// Particles are simulated in world space. Slots are a ring indexed by a running particle id, so which particle lives
// where, and every random number, depends on the seed and not on GPU scheduling.

const library=`
struct Particle {float3 position;float age;float3 velocity;float lifetime;float4 base;float4 color;float baseSize;float size;float rotation;float spin;uint seed;uint id;uint flags;uint hits;float fraction;float first;float2 unused;};
cbuffer Values:register(b1){float4 v[VALUES];};
uint mixBits(uint a){a^=a>>16;a*=0x7feb352du;a^=a>>15;a*=0x846ca68bu;a^=a>>16;return a;}
float rnd(uint seed,uint salt){return float(mixBits(seed^(salt*0x9e3779b9u))>>8)*(1.0/16777216.0);}
float3 rnd3(uint seed,uint salt){return float3(rnd(seed,salt),rnd(seed,salt+1),rnd(seed,salt+2));}
float curve(uint at,uint count,float x){float2 a=v[at].xy;if(x<=a.x)return a.y;[loop]for(uint i=1;i<count;i++){float2 b=v[at+i].xy;if(x<=b.x)return lerp(a.y,b.y,(x-a.x)/max(1e-6,b.x-a.x));a=b;}return a.y;}
float4 gradient(uint at,uint count,float x){float a=v[at].x;float4 c=v[at+1];if(x<=a)return c;[loop]for(uint i=1;i<count;i++){float b=v[at+i*2].x;float4 d=v[at+i*2+1];if(x<=b)return lerp(c,d,(x-a)/max(1e-6,b-a));a=b;c=d;}return c;}
float3 hash3(int3 q){uint h=mixBits(uint(q.x)*73856093u^uint(q.y)*19349663u^uint(q.z)*83492791u);return float3(h&1023,(h>>10)&1023,(h>>20)&1023)*(2.0/1023.0)-1;}
float3 noise3(float3 x){float3 c=floor(x),f=x-c;int3 i=int3(c);f=f*f*f*(f*(f*6-15)+10);
  return lerp(lerp(lerp(hash3(i),hash3(i+int3(1,0,0)),f.x),lerp(hash3(i+int3(0,1,0)),hash3(i+int3(1,1,0)),f.x),f.y),lerp(lerp(hash3(i+int3(0,0,1)),hash3(i+int3(1,0,1)),f.x),lerp(hash3(i+int3(0,1,1)),hash3(i+int3(1,1,1)),f.x),f.y),f.z);}
float3 curl(float3 x){const float e=.1;float3 dx=noise3(x+float3(e,0,0))-noise3(x-float3(e,0,0)),dy=noise3(x+float3(0,e,0))-noise3(x-float3(0,e,0)),dz=noise3(x+float3(0,0,e))-noise3(x-float3(0,0,e));
  return float3(dy.z-dz.y,dz.x-dx.z,dx.y-dy.x)*(.5/e);}
float3 unit(float3 a){float d=length(a);return d>1e-6?a/d:float3(0,1,0);}
`;

// b0 of the simulation kernels; VisualEffects.hpp fills the same layout.
const step=`
cbuffer Step:register(b0){float4x4 world;float4x4 move;float4x4 lastView;float4x4 lastInverse;float4 from;float4 to;float4 wind;uint4 spawn;uint4 info;float4 depthSize;uint4 extra;};
struct Event {float3 position;uint seed;float3 velocity;uint kind;float4 color;};
struct Collider {float4 x;float4 y;float4 z;float4 size;};
struct Surface {float4 position;float4 normal;uint4 joints;float4 weights;};
StructuredBuffer<Event> parentEvents:register(t0);StructuredBuffer<Collider> colliders:register(t1);StructuredBuffer<Surface> surface:register(t2);StructuredBuffer<float4x4> bones:register(t3);Texture2D<float> sceneDepth:register(t4);StructuredBuffer<uint> parentCounters:register(t5);
RWStructuredBuffer<Particle> particles:register(u0);RWStructuredBuffer<uint> counters:register(u1);RWStructuredBuffer<uint> alive:register(u2);RWStructuredBuffer<Event> events:register(u3);RWStructuredBuffer<float4> lights:register(u4);
#define DT from.w
#define TIME to.w
#define EVENTS 1024
// counters: 0 next id, 1 alive, 2 deaths, 3 collisions, 4-6 minimum, 7-9 maximum, 10 lights, 12-14 dispatch arguments, 15 first id, 16 events used
// Float order kept as unsigned order, for atomic minimum and maximum.
uint sortable(float x){int i=asint(x);return asuint(i<0?(i^0x7fffffff):i)^0x80000000u;}
`;

const prepare=`
[numthreads(1,1,1)]void Prepare(uint3 g:SV_DispatchThreadID){
  uint used=info.y?min(parentCounters[info.z],EVENTS):0,total=min(spawn.x+spawn.y+used*info.y,spawn.z);
  counters[15]=counters[0];counters[0]+=total;counters[16]=used;counters[12]=(total+63)/64;counters[13]=1;counters[14]=1;
  // One statement each: the shader compiler drops stores from a chained assignment followed by an unrolled loop here.
  counters[1]=0;counters[2]=0;counters[3]=0;counters[10]=0;counters[4]=0xffffffffu;counters[5]=0xffffffffu;counters[6]=0xffffffffu;counters[7]=0;counters[8]=0;counters[9]=0;
}
`;

const collision=`
bool sweepBox(float3 a,float3 b,float3 h,out float3 n,out float3 q){
  n=float3(0,1,0);q=b;float3 s=abs(a)-h;
  if(max(s.x,max(s.y,s.z))>0){float3 d=b-a;float enter=0,leave=1;int axis=-1;[unroll]for(int i=0;i<3;i++){if(abs(d[i])<1e-9){if(s[i]>0)return false;}else{float2 t=float2(-h[i]-a[i],h[i]-a[i])/d[i];float t0=min(t.x,t.y),t1=max(t.x,t.y);if(t0>enter||(s[i]>0&&t0>=enter)){enter=t0;axis=i;}leave=min(leave,t1);}}
    if(enter>leave||axis<0||enter>1)return false;{float3 m=float3(axis==0,axis==1,axis==2);n=m*(d>0?-1:1);q=b*(1-m)+n*h;}return true;}
  float3 e=abs(b)-h;if(max(e.x,max(e.y,e.z))>=0)return false;int k=e.x>e.y?(e.x>e.z?0:2):(e.y>e.z?1:2);{float3 m=float3(k==0,k==1,k==2);n=m*(b<0?-1:1);q=b*(1-m)+n*h;}return true;}
// Colliders the scene owns, as oriented boxes, spheres, capsules and half spaces (x, y, z rows go from world to shape space).
bool hitColliders(float3 a,inout float3 b,float r,out float3 normal){
  normal=float3(0,1,0);bool hit=false;[loop]for(uint i=0;i<info.w;i++){Collider c=colliders[i];float3 p=float3(dot(c.x,float4(a,1)),dot(c.y,float4(a,1)),dot(c.z,float4(a,1))),q=float3(dot(c.x,float4(b,1)),dot(c.y,float4(b,1)),dot(c.z,float4(b,1))),n=0,at=q;bool inside=false;
    if(c.size.w<.5)inside=sweepBox(p,q,c.size.xyz+r,n,at);
    else if(c.size.w<2.5){float3 core=c.size.w<1.5?float3(0,0,0):float3(0,clamp(q.y,-c.size.y,c.size.y),0),d=q-core;float l=length(d);if(l<c.size.x+r){inside=true;n=l>1e-5?d/l:float3(0,1,0);at=core+n*(c.size.x+r);}}
    else if(q.y<r){inside=true;n=float3(0,1,0);at=float3(q.x,r,q.z);}
    if(inside){float3 shift=at-q;b+=c.x.xyz*shift.x+c.y.xyz*shift.y+c.z.xyz*shift.z;normal=unit(c.x.xyz*n.x+c.y.xyz*n.y+c.z.xyz*n.z);hit=true;}}
  return hit;}
float3 depthPoint(int2 at){at=clamp(at,int2(0,0),int2(depthSize.xy)-1);float d=sceneDepth.Load(int3(at,0));float4 w=mul(lastInverse,float4((at.x+.5)/depthSize.x*2-1,1-(at.y+.5)/depthSize.y*2,d,1));return w.xyz/w.w;}
// What the last camera image shows; nothing is known behind it or off screen.
bool hitDepth(inout float3 b,float r,out float3 normal){
  normal=float3(0,1,0);if(depthSize.z<.5)return false;float4 c=mul(lastView,float4(b,1));if(c.w<=0)return false;float2 u=c.xy/c.w;if(any(abs(u)>1))return false;int2 at=int2((u*float2(.5,-.5)+.5)*depthSize.xy);if(sceneDepth.Load(int3(at,0))>=1)return false;
  float3 q=depthPoint(at),dx=depthPoint(at+int2(1,0))-q,dx2=q-depthPoint(at-int2(1,0)),dy=depthPoint(at-int2(0,1))-q,dy2=q-depthPoint(at+int2(0,1));if(dot(dx2,dx2)<dot(dx,dx))dx=dx2;if(dot(dy2,dy2)<dot(dy,dy))dy=dy2;
  float3 n=unit(cross(dx,dy));float side=dot(b-q,n);if(side>r||side<-max(.5,r*4))return false;b+=n*(r-side);normal=n;return true;}
`;

export const simulationSource=({values,init,update,usesSurface,collides,lights,death,hit})=>'#define VALUES '+Math.max(1,values)+'\n'+library+step+prepare+(collides?collision:'')+`
[numthreads(64,1,1)]void Init(uint3 g:SV_DispatchThreadID){
  uint i=g.x+g.y*(64*65535),direct=spawn.x+spawn.y,total=min(direct+counters[16]*info.y,spawn.z);if(i>=total)return;
  Particle p=(Particle)0;p.id=counters[15]+i;bool born=i>=direct;Event e=(Event)0;
  if(born){uint k=i-direct;e=parentEvents[(info.z==3?EVENTS:0)+k/info.y];p.seed=mixBits(e.seed^info.x^((k%info.y+1)*0x85ebca77u));p.fraction=float(k%info.y)/info.y;p.first=DT*.5;}
  else{p.seed=mixBits(info.x+p.id*0x9e3779b1u);p.fraction=i<spawn.x?(i+.5)/spawn.x:float(i-spawn.x)/spawn.y;p.first=i<spawn.x?DT*(1-p.fraction):0;}
  p.base=1;p.baseSize=.1;p.lifetime=1;p.flags=1;float life=0;float3 dir=unit(rnd3(p.seed,0xfffff0u)*2-1),carried=0;
${init}
  float3 at=born?e.position:lerp(from.xyz,to.xyz,i<spawn.x?p.fraction:1);
  p.position=at+mul((float3x3)world,p.position);p.velocity=mul((float3x3)world,p.velocity)+carried;p.baseSize*=pow(max(1e-12,abs(determinant((float3x3)world))),1.0/3);p.color=p.base;p.size=p.baseSize;
  particles[p.id%spawn.z]=p;
}
groupshared uint low[3];groupshared uint high[3];groupshared uint living;
[numthreads(64,1,1)]void Update(uint3 g:SV_DispatchThreadID,uint3 l:SV_GroupThreadID){
  if(l.x<3){low[l.x]=0xffffffffu;high[l.x]=0;}if(l.x==0)living=0;GroupMemoryBarrierWithGroupSync();
  uint slot=g.x+g.y*(64*65535);if(slot<spawn.z){Particle p=particles[slot];if(p.age<p.lifetime){
    bool fresh=(p.flags&1)!=0,stuck=(p.flags&2)!=0;float dt=fresh?p.first:DT;p.flags&=~1u;
    if(!fresh){p.position=mul(move,float4(p.position,1)).xyz;p.velocity=mul((float3x3)move,p.velocity);}
    if(DT>0){p.age+=dt;float life=saturate(p.age/p.lifetime),damping=0;float3 accel=0,start=p.position,dir=unit(p.velocity);bool kill=false;p.color=p.base;p.size=p.baseSize;
${update}
      if(kill)p.age=max(p.age,p.lifetime);
      ${death?'if(p.age>=p.lifetime){uint n;InterlockedAdd(counters[2],1,n);if(n<EVENTS){Event e;e.position=p.position;e.velocity=p.velocity;e.seed=p.seed;e.kind=1;e.color=p.color;events[n]=e;}}':''}
    }
    if(!all(isfinite(p.position))||!all(isfinite(p.velocity)))p.age=p.lifetime+1;
    if(p.age<p.lifetime){uint n;InterlockedAdd(counters[1],1,n);if(n<spawn.z)alive[n]=slot;InterlockedAdd(living,1);[unroll]for(uint k=0;k<3;k++){uint s=sortable(p.position[k]);InterlockedMin(low[k],s);InterlockedMax(high[k],s);}
      ${lights?'if(p.id%extra.z==0){uint m;InterlockedAdd(counters[10],1,m);if(m<extra.w){'+lights+'}}':''}}
    particles[slot]=p;}}
  GroupMemoryBarrierWithGroupSync();
  if(l.x<3&&living){InterlockedMin(counters[4+l.x],low[l.x]);InterlockedMax(counters[7+l.x],high[l.x]);}
}
`;

const view=`
cbuffer View:register(b0){float4x4 viewProjection;float4x4 inverseView;float4 eye;float4 right;float4 up;float4 forward;float4 target;float4 ambient;float4 lightDirection[2];float4 lightColor[2];uint4 counts;float4 clock;float4 fog;float4 fogRange;};
StructuredBuffer<Particle> particles:register(t0);StructuredBuffer<uint> alive:register(t1);StructuredBuffer<uint> counters:register(t2);ByteAddressBuffer meshVertices:register(t3);ByteAddressBuffer meshIndices:register(t4);Texture2D sprite:register(t5);Texture2D<float> sceneDepth:register(t6);SamplerState linearSampler:register(s0);
#define TIME clock.x
struct Vertex {float4 position:SV_Position;float4 uv:TEXCOORD0;float4 tint:COLOR0;float4 data:TEXCOORD1;float3 world:TEXCOORD2;float3 normal:TEXCOORD3;};
float3 viewTo(float3 p){return forward.w>.5?-forward.xyz:unit(eye.xyz-p);}
float viewDepth(float3 p){return dot(p-eye.xyz,forward.xyz);}
Vertex hidden(){Vertex o=(Vertex)0;o.position=float4(2,2,2,1);return o;}
float3 ACES(float3 c){return saturate((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14));}
float3 SRGB(float3 c){return lerp(1.055*pow(max(c,0),1/2.4)-.055,c*12.92,step(c,.0031308));}
float4 finish(float4 c,bool premultiplied){if(target.z>0)c.rgb=clamp(c.rgb,0,65472);else c.rgb=SRGB(ACES(c.rgb*target.w));return c;}
float3 lit(float3 n,float wrap){float3 sum=ambient.rgb;[unroll]for(uint i=0;i<2;i++)sum+=lightColor[i].rgb*saturate((dot(n,lightDirection[i].xyz)+wrap)/(1+wrap));return sum;}
float fogged(float3 p){if(fog.a<=0)return 1;float d=max(0,length(p-eye.xyz)-fogRange.x);return exp(-min(d,fogRange.y)*fog.a);}
// Zero where the particle touches the scene, one when softness metres away from it.
float softly(float4 position,float3 p,float softness){if(softness<=0)return 1;float2 u=position.xy/target.xy;float d=sceneDepth.Load(int3(int2(position.xy),0));float4 w=mul(inverseView,float4(u.x*2-1,1-u.y*2,d,1));return saturate((viewDepth(w.xyz/w.w)-viewDepth(p))/softness);}
`;

const shapes=`
float grain(float2 x){return noise3(float3(x,3.7)).x*.5+.5;}
float fbm(float2 x){return grain(x)*.5+grain(x*2.03+7.1)*.27+grain(x*4.1+3.3)*.15+grain(x*8.2+1.7)*.08;}
// q is -1..1 across the sprite. Returns coverage; relief is a normal for lit sprites.
float cover(float2 q,float2 offset,float life,out float3 relief){
  float r=length(q);relief=float3(q,sqrt(saturate(1-r*r)));
#if SHAPE==0
  return pow(saturate(1-r),2);
#elif SHAPE==1
  return 1-smoothstep(.9,1,r);
#elif SHAPE==2
  float a=saturate(1-abs(q.x)),b=saturate(1-abs(q.y));return pow(a,3)*pow(b,1.5);
#elif SHAPE==3
  return smoothstep(.62,.9,r)*(1-smoothstep(.9,1,r));
#elif SHAPE==4
  float n=fbm(q*1.7+offset+float2(0,-life*.55)),m=fbm(q*3.4+offset*1.7+n*.8);float d=saturate((1-r)*1.55-(1-(n*.55+m*.45))*(1.05+life*.55)+.28);
  relief=normalize(float3(q*.8+float2(n-.5,m-.5)*2.2,.55+sqrt(saturate(1-r*r))));return smoothstep(0,.75,d);
#elif SHAPE==5
  float bend=(grain(float2(q.y*1.3-life*2.2+offset.x,offset.y))-.5)*.9*(q.y*.5+.5);float2 s=float2((q.x+bend)/max(.06,(1-saturate(q.y*.5+.5))*.95),q.y);float e=fbm(float2(q.x*1.9+offset.x,q.y*1.5-life*3+offset.y));
  return smoothstep(0,.6,saturate(1-abs(s.x)-.15)*saturate(1.05-abs(q.y))*1.7-(1-e)*.75*(.4+q.y*.5+.5));
#elif SHAPE==6
  float glow=pow(saturate(1-r),3),ray=saturate(1-abs(q.x)*14)*pow(saturate(1-abs(q.y)),2)+saturate(1-abs(q.y)*14)*pow(saturate(1-abs(q.x)),2);return saturate(glow+ray);
#else
  return max(abs(q.x),abs(q.y))<1?1:0;
#endif
}
`;

export const spriteShapes=['soft','disc','spark','ring','smoke','flame','star','square'];
// Camera-facing, velocity-stretched, upright or flat quads.
const spriteSource=o=>`
#define SHAPE ${Math.max(0,spriteShapes.indexOf(o.shape))}
${shapes}
Vertex VS(uint corner:SV_VertexID,uint instance:SV_InstanceID){
  const float2 corners[6]={float2(-1,-1),float2(-1,1),float2(1,1),float2(-1,-1),float2(1,1),float2(1,-1)};
  Particle p=particles[alive[instance]];float life=saturate(p.age/p.lifetime);${o.code}
  float2 q=corners[corner];float halfSize=p.size*.5,depth=max(.001,viewDepth(p.position)),pixel=(forward.w>.5?1:depth)*clock.y;float fade=1;if(halfSize<pixel){fade=halfSize/pixel;halfSize=pixel;fade*=fade;}
  float3 toEye=viewTo(p.position),x=right.xyz,y=up.xyz;float2 size=float2(halfSize*${o.values.aspect},halfSize);
  ${o.facing==='velocity'?`{float speed=length(p.velocity);y=speed>1e-4?p.velocity/speed:up.xyz;x=cross(y,toEye);x=dot(x,x)>1e-6?normalize(x):right.xyz;size.y+=speed*${o.values.stretch}*.5;}`
    :o.facing==='upright'?'{y=float3(0,1,0);x=cross(y,toEye);x=dot(x,x)>1e-6?normalize(x):right.xyz;}'
    :o.facing==='flat'?'{x=float3(1,0,0);y=float3(0,0,1);}':''}
  ${o.facing==='velocity'?'':'float sn,cs;sincos(p.rotation,sn,cs);{float3 a=x*cs+y*sn,b=y*cs-x*sn;x=a;y=b;}'}
  Vertex o;o.world=p.position+x*q.x*size.x+y*q.y*size.y;o.position=mul(viewProjection,float4(o.world,1));o.uv=float4(q,q);o.normal=toEye;o.data=float4(rnd(p.seed,0xfffff4u)*40,rnd(p.seed,0xfffff5u)*40,life,0);
  o.tint=p.color;o.tint.rgb*=${o.values.brightness};o.tint.a*=fade;
  ${o.texture?`{float frames=${o.columns*o.rows},f=life*frames*${o.values.cycles};o.data.w=frac(f);float a=fmod(floor(f),frames),b=${o.blendFrames?'fmod(a+1,frames)':'a'};float2 uv=float2(q.x*.5+.5,.5-q.y*.5),grid=float2(${o.columns},${o.rows});o.uv=float4((uv+float2(fmod(a,grid.x),floor(a/grid.x)))/grid,(uv+float2(fmod(b,grid.x),floor(b/grid.x)))/grid);o.uv.yw=1-o.uv.yw;}`:''}
  return o;}
float4 PS(Vertex i):SV_Target{
  float4 c=i.tint;float3 relief;${o.texture?`relief=float3(0,0,1);float4 t=sprite.Sample(linearSampler,i.uv.xy);${o.blendFrames?'t=lerp(t,sprite.Sample(linearSampler,i.uv.zw),i.data.w);':''}c*=t;`:'c.a*=cover(i.uv.xy,i.data.xy,i.data.z,relief);'}
  ${o.lit?'float3 side=normalize(cross(up.xyz,i.normal));c.rgb*=lit(normalize(side*relief.x+cross(i.normal,side)*relief.y+i.normal*relief.z),.6);':''}
  c.a*=softly(i.position,i.world,${o.values.softness});float haze=fogged(i.world);${o.blend==='additive'?'c.a*=haze;':'c.rgb=lerp(fog.rgb,c.rgb,haze);'}clip(c.a-.0015);c.a=saturate(c.a);${o.blend==='premultiplied'?`c.rgb*=c.a;c.a*=${o.values.opacity};`:''}return finish(c,${o.blend==='premultiplied'});}
`;

// One strip through the particles in the order they were born.
const ribbonSource=o=>`
bool living(uint id,out Particle p){p=particles[id%counts.x];return p.id==id&&p.age<p.lifetime;}
Vertex VS(uint corner:SV_VertexID,uint instance:SV_InstanceID){
  uint next=counters[0];if(next<2||instance+1>=min(next,counts.x))return hidden();uint id=next-2-instance;Particle a,b,c;if(!living(id,a)||!living(id+1,b))return hidden();
  const uint ends[6]={0,1,1,0,1,0};const float sides[6]={-1,-1,1,-1,1,1};bool second=ends[corner]==1;Particle p=a;if(second)p=b;float3 along=b.position-a.position;
  if(second){if(living(id+2,c))along=c.position-a.position;}else if(id>0&&living(id-1,c))along=b.position-c.position;
  float life=saturate(p.age/p.lifetime);${o.code}
  float3 side=cross(unit(along),viewTo(p.position));side=dot(side,side)>1e-8?normalize(side):right.xyz;
  Vertex o;o.world=p.position+side*sides[corner]*p.size*.5*${o.values.width};o.position=mul(viewProjection,float4(o.world,1));o.uv=float4(life*${o.values.tiling},sides[corner],0,0);o.tint=p.color;o.tint.rgb*=${o.values.brightness};o.data=float4(life,0,0,0);o.normal=side;return o;}
float4 PS(Vertex i):SV_Target{float4 c=i.tint;${o.texture?'c*=sprite.Sample(linearSampler,float2(i.uv.x,i.uv.y*.5+.5));':'float e=saturate(1-abs(i.uv.y));c.a*=e*e*(3-2*e);'}c.a*=softly(i.position,i.world,${o.values.softness});float haze=fogged(i.world);${o.blend==='additive'?'c.a*=haze;':'c.rgb=lerp(fog.rgb,c.rgb,haze);'}clip(c.a-.0015);c.a=saturate(c.a);${o.blend==='premultiplied'?`c.rgb*=c.a;c.a*=${o.values.opacity};`:''}return finish(c,false);}
`;

const meshSource=o=>`
float3 turn(float3 a,float3 axis,float angle){float s,c;sincos(angle,s,c);return a*c+cross(axis,a)*s+axis*dot(axis,a)*(1-c);}
Vertex VS(uint corner:SV_VertexID,uint instance:SV_InstanceID){
  Particle p=particles[alive[instance]];float life=saturate(p.age/p.lifetime);${o.code}
  uint at=meshIndices.Load(corner*4)*32;float3 a=asfloat(meshVertices.Load3(at)),n=asfloat(meshVertices.Load3(at+12));float2 uv=asfloat(meshVertices.Load2(at+24));a*=${o.values.scale};
  ${o.orient==='velocity'?'float3 f=unit(p.velocity),x=cross(float3(0,1,0),f);x=dot(x,x)>1e-6?normalize(x):float3(1,0,0);float3 y=cross(f,x);a=turn(a,float3(0,0,1),p.rotation);n=turn(n,float3(0,0,1),p.rotation);a=x*a.x+y*a.y+f*a.z;n=x*n.x+y*n.y+f*n.z;'
    :o.orient==='random'?'float3 axis=unit(rnd3(p.seed,0xfffff6u)*2-1);float turnBy=p.rotation+rnd(p.seed,0xfffff9u)*6.2831853;a=turn(a,axis,turnBy);n=turn(n,axis,turnBy);'
    :'a=turn(a,float3(0,1,0),p.rotation);n=turn(n,float3(0,1,0),p.rotation);'}
  Vertex o;o.world=p.position+a*p.size;o.position=mul(viewProjection,float4(o.world,1));o.uv=float4(uv,0,0);o.normal=n;o.tint=p.color;o.tint.rgb*=${o.values.brightness};o.data=0;return o;}
float4 PS(Vertex i,bool front:SV_IsFrontFace):SV_Target{float4 c=i.tint;${o.texture?'c*=sprite.Sample(linearSampler,i.uv.xy);':''}float3 n=normalize(i.normal);${o.lit?'c.rgb*=lit(n,0);':''}float haze=fogged(i.world);c.rgb=lerp(fog.rgb,c.rgb,haze);${o.blend==='opaque'?'clip(c.a-.02);c.a=1;':'clip(c.a-.0015);c.a=saturate(c.a);'}return finish(c,false);}
`;

export const outputSource=(output,values)=>'#define VALUES '+Math.max(1,values)+'\n'+library+view+({sprite:spriteSource,ribbon:ribbonSource,mesh:meshSource}[output.type])(output);

// Back-to-front order of the living particles (bitonic sort of view depth), only for outputs that blend over each other.
export const sortSource='#define VALUES 1\n'+library+`
cbuffer Sort:register(b0){float4 eye;float4 forward;uint4 sorting;};StructuredBuffer<Particle> particles:register(t0);StructuredBuffer<uint> alive:register(t1);StructuredBuffer<uint> counters:register(t2);RWStructuredBuffer<uint> order:register(u0);RWStructuredBuffer<float> keys:register(u1);
[numthreads(64,1,1)]void SortInitial(uint3 g:SV_DispatchThreadID){uint i=g.x;if(i>=sorting.x)return;bool on=i<counters[1];uint slot=on?alive[i]:0;order[i]=slot;keys[i]=on?-dot(particles[slot].position-eye.xyz,forward.xyz):3.4e38;}
[numthreads(64,1,1)]void SortStep(uint3 g:SV_DispatchThreadID){uint i=g.x,j=i^sorting.w;if(i>=sorting.x||i>=j)return;float a=keys[i],b=keys[j];uint x=order[i],y=order[j];bool more=a>b||(a==b&&x>y);if(((i&sorting.z)==0)?more:!more){keys[i]=b;keys[j]=a;order[i]=y;order[j]=x;}}
`;
