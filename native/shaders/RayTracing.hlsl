// Hardware ray tracing kernels (DXR 1.1 inline RayQuery, shader model 6.5). tools/generate-ray-tracing.mjs compiles every
// entry point ahead of time into native/include/HBEngine/RayTracingShaders.hpp; RayTracingD3D12.hpp binds and runs them.
cbuffer Ray:register(b0){
 float4x4 inverseVP,vp,previousVP;
 float4 area;       // viewport in pixels
 float4 surfaceSize;// width, height, shadow bias scale, pixel cone (radians)
 float4 eye;        // w: orthographic
 float4 viewDirection;
 float4 jitter;     // current xy, previous zw (viewport uv)
 float4 ambient;    // w: ray length
 float4 missColor;  // linear clear colour; w: 1 = sky light cube bound
 float4 sky;        // rotation sin, cos, intensity, last mip
 float4 skyExtra;   // diffuse scale
 float4 fog,fogRange,heightFog;
 float4 skyTop,skyHorizon,sunDirection,sunColor;// drawn sky gradient; skyTop.w: 1 = present
 uint4 counts;      // frame number, light count, history valid, 0
 uint4 shadowLights;// light index per mask channel, ~0 = none
 float4 pass;       // kernel specific
};
struct Record{uint vertices,indices,first,flags;float4 color,emissive,surface,uvX,uvY,emissiveX,emissiveY;uint4 maps;uint instances,program,pad0,pad1;float4 loose;};// program: first row in materialRows + 1. loose.w: the drawn surface differs from the ray mesh, <0 by this many units (dense mesh stand-in), >0 by wind (lean at the top, natureRoot in xyz, pad0 = height bits)
struct Light{float4 position,direction,color,cone;};
RaytracingAccelerationStructure scene:register(t0);
StructuredBuffer<Record> records:register(t1);
StructuredBuffer<Light> lights:register(t2);
Texture2D<float> depthMap:register(t3);
Texture2D<float4> normalMap:register(t4),albedoMap:register(t5),motionMap:register(t6);
TextureCube<float4> skyCube:register(t7);
Texture2D<float> previousDepth:register(t8);
Texture2D<float4> previousNormal:register(t9),source:register(t10),history:register(t11);
StructuredBuffer<float4> materialRows:register(t12);
RWTexture2D<float4> target:register(u0);
ByteAddressBuffer buffers[]:register(t0,space1);
Texture2D<float4> textures[]:register(t0,space2);
SamplerState wrapSampler:register(s0),clampSampler:register(s1);

static const float PI=3.14159265;
static const uint VertexColors=1,Blended=2,Unlit=4,BaseMap=8,EmissiveMap=16,RoughMap=32,MetalMap=64,InstanceRows=128,ClampBase=256,Masked=512;

uint hash(uint v){v=v*747796405u+2891336453u;v=((v>>((v>>28)+4))^v)*277803737u;return (v>>22)^v;}
struct Random{uint state;float next(){state=hash(state);return float(state>>8)/16777216.0;}};
Random randomAt(uint2 pixel,uint salt){Random r;r.state=hash(pixel.x+hash(pixel.y+hash(counts.x*7u+salt)));return r;}

float2 viewportUV(float2 pixel){return (pixel+.5-area.xy)/area.zw;}
float3 worldAt(float2 uv,float depth){float4 p=mul(inverseVP,float4(uv.x*2-1,1-uv.y*2,depth,1));return p.xyz/p.w;}
float3 toViewer(float3 at){return eye.w>.5?normalize(viewDirection.xyz):normalize(eye.xyz-at);}
bool validPixel(int2 p){return all(p>=int2(area.xy))&&all(p<int2(area.xy+area.zw));}

// ---- node materials: the shared instruction lists of prototype/ray-materials.js, run per hit ----
// Rows: 3 fields (metal rough / base alpha / emissive) of [default][first row, count], then 3 rows per instruction.
float4 smooth4(float4 a,float4 b,float4 v){const float4 t=saturate((v-a)/max(b-a,1e-6));return t*t*(3-2*t);}
float2 mod2(float2 a,float b){return a-b*floor(a/b);}
float noiseHash(float2 p){return frac(sin(dot(p,float2(127.1,311.7)))*43758.5453);}
float noiseAt(float2 p){const float2 i=floor(p);float2 f=frac(p);f=f*f*(3-2*f);return lerp(lerp(noiseHash(i),noiseHash(i+float2(1,0)),f.x),lerp(noiseHash(i+float2(0,1)),noiseHash(i+float2(1,1)),f.x),f.y);}
struct Point{float2 uv;float3 at,normal,view;float lod;};
float4 textureAt(uint index,float2 uv,float lod){Texture2D<float4> t=textures[NonUniformResourceIndex(index)];uint w,h;t.GetDimensions(w,h);return t.SampleLevel(wrapSampler,uv,max(lod+.5*log2(max(float(w)*h,1)),0));}
float4 materialField(uint program,uint field,Point p){
 const uint base=program-1;float4 result=materialRows[base+field*2];const float2 range=materialRows[base+field*2+1].xy;const uint first=base+uint(range.x),count=uint(range.y);float4 r[24];if(!count)return result;
 for(uint k=0;k<count;k++){const int4 op=int4(materialRows[first+k*3]),refs=int4(materialRows[first+k*3+1]);const float4 value=materialRows[first+k*3+2];
  const float4 a=refs.x<0?0:r[refs.x],b=refs.y<0?0:r[refs.y],c=refs.z<0?0:r[refs.z],d=refs.w<0?0:r[refs.w];float4 v=0;
  switch(op.x){
   case 0:case 2:v=op.x?value.xxxx:value;break;case 1:v=float4(p.uv,0,0);break;case 3:v=float4(p.at,0);break;case 4:v=float4(p.normal,0);break;case 5:v=float4(p.view,0);break;
   case 6:v=a[uint(value.x)].xxxx;break;case 7:v=float4(a.x,b.x,c.x,d.x);break;
   case 8:for(uint i=0;i<uint(value.y);i++)result[uint(value.x)+i]=(value.w<2?a.x:a[i])*value.z;continue;
   case 9:v=textureAt(uint(value.x),a.xy,p.lod);if(value.y>.5)v.rgb=lerp(v.rgb/12.92,pow(max((v.rgb+.055)/1.055,0),2.4),step(.04045,v.rgb));break;
   case 10:v=a+b;break;case 11:v=a-b;break;case 12:v=a*b;break;case 13:v=a/lerp(1e-6,b,step(1e-6,abs(b)));break;case 14:v=pow(max(a,0),b);break;case 15:v=min(a,b);break;case 16:v=max(a,b);break;case 17:v=step(a,b);break;case 18:v=lerp(a,b,c.x);break;case 19:v=clamp(a,b,c);break;case 20:v=saturate(a);break;case 21:v=1-a;break;
   case 22:v=op.w<2?float4(sign(a.xxxx)):a/max(length(a),1e-6);break;case 23:v=sin(a);break;case 24:v=abs(a);break;case 25:v=frac(a);break;case 26:v=dot(a.xyz,b.xyz);break;case 27:v=op.w<2?abs(a.x):length(a);break;
   case 28:{const float3 n=float3((a.xy*2-1)*b.x,a.z*2-1);v=float4(n/max(length(n),1e-6),0);break;}
   case 29:v=cos(a);break;case 30:v=floor(a);break;case 31:v=ceil(a);break;case 32:v=sqrt(max(a,0));break;case 33:v=float4(sign(a));break;case 34:v=exp2(a);break;case 35:v=log2(max(a,1e-6));break;case 36:v=smooth4(a,b,c);break;case 37:v=length(a.xyz-b.xyz);break;case 38:v=float4(cross(a.xyz,b.xyz),0);break;case 39:v=float4(reflect(a.xyz,normalize(b.xyz)),0);break;
   case 40:v=d.x+(1-d.x)*pow(1-saturate(dot(normalize(a.xyz),normalize(b.xyz))),max(c.x,1e-4));break;case 41:v=noiseAt(a.xy*b.x);break;case 42:{const float2 m=mod2(floor(a.xy*b.xy),2);v=mod2((m.x+m.y).xx,2).x;break;}
   case 43:v=saturate(1-length(a.xy-b.xy)/max(c.x,1e-6));break;case 44:v=saturate(dot(a.xy-.5,float2(cos(b.x),sin(b.x)))+.5);break;case 45:v=a*b+c;break;case 46:v=a+b*c.x;break;
   case 47:{const float2 q=a.xy-c.xy;const float sn=sin(b.x),cs=cos(b.x);v=float4(float2(cs*q.x-sn*q.y,sn*q.x+cs*q.y)+c.xy,0,0);break;}
   case 48:v=float4(a.xy-b.xy/max(abs(b.z),.1)*max(c.x,0)*saturate(d.x),0,0);break;default:v=a;}
  if(op.z==1)v=v.xxxx;else if(op.z==2)v.zw=0;else if(op.z==3)v.w=0;r[op.y]=v;}
 return result;
}
// ---- scene hits ----
struct Surface{float3 position,normal,base,emissive;float rough,metal,distance,alpha;bool unlit;};
struct Triangle{float3 p0,p1,p2,n;float2 uv0,uv1,uv2;float4 color;};
float4 sampleMap(uint index,float2 uv,float lod,bool clamped){
 Texture2D<float4> t=textures[NonUniformResourceIndex(index)];uint w,h;t.GetDimensions(w,h);lod+=.5*log2(max(float(w)*h,1));
 return clamped?t.SampleLevel(clampSampler,uv,max(lod,0)):t.SampleLevel(wrapSampler,uv,max(lod,0));
}
Triangle loadTriangle(Record r,uint primitive,float3 b){
 ByteAddressBuffer v=buffers[NonUniformResourceIndex(r.vertices)],n=buffers[NonUniformResourceIndex(r.indices)];
 const uint3 i=n.Load3((r.first+primitive*3)*4)*48;Triangle t;
 t.p0=v.Load<float3>(i.x);t.p1=v.Load<float3>(i.y);t.p2=v.Load<float3>(i.z);
 t.n=v.Load<float3>(i.x+12)*b.x+v.Load<float3>(i.y+12)*b.y+v.Load<float3>(i.z+12)*b.z;
 t.uv0=v.Load<float2>(i.x+24);t.uv1=v.Load<float2>(i.y+24);t.uv2=v.Load<float2>(i.z+24);
 t.color=r.flags&VertexColors?v.Load<float4>(i.x+32)*b.x+v.Load<float4>(i.y+32)*b.y+v.Load<float4>(i.z+32)*b.z:1;return t;
}
float4 baseColor(Record r,uint row,Triangle t,float3 b,float lod,inout Point q){
 float2 uv;
 uv=t.uv0*b.x+t.uv1*b.y+t.uv2*b.z;q.lod=lod;float4 base=r.color*t.color;
 if(r.flags&InstanceRows){ByteAddressBuffer rows=buffers[NonUniformResourceIndex(r.instances)];const uint at=row*176;base*=rows.Load<float4>(at+128);uv=float2(dot(rows.Load<float3>(at+144),float3(uv,1)),dot(rows.Load<float3>(at+160),float3(uv,1)));}
 q.uv=uv;if(r.program)return materialField(r.program,1,q);
 if(r.flags&BaseMap)base*=sampleMap(r.maps.x,float2(dot(r.uvX.xyz,float3(uv,1)),dot(r.uvY.xyz,float3(uv,1))),lod,(r.flags&ClampBase)!=0);
 return base;
}
// Alpha test of a non-opaque candidate; blended surfaces are hit with the probability of their opacity.
bool candidateHit(uint instance,uint row,uint primitive,float2 bary,float3 at,float3 direction,float chance,float travelled,float3 local,float3x4 toWorld){
 const Record r=records[instance];
 // A ray leaving the drawn surface must not hit the ray mesh of the same object right behind or before it.
 if(r.loose.w!=0){
  const float scale=pow(abs(determinant((float3x3)toWorld)),1.0/3);float gap=-r.loose.w*scale;
  if(r.loose.w>0){const float up=max(mul((float3x3)toWorld,local-r.loose.xyz).y,0),part=saturate(up/max(asfloat(r.pad0)*scale,1e-4));gap=up*sin(min(r.loose.w*part,1.5))+.02;}
  if(travelled<gap)return false;if(!(r.flags&Masked))return true;}
 const float3 b=float3(1-bary.x-bary.y,bary);const Triangle t=loadTriangle(r,primitive,b);Point q;q.at=at;q.view=-direction;q.normal=normalize(t.n);const float alpha=baseColor(r,row,t,b,-20,q).a;
 return r.flags&Blended?alpha>chance:alpha>=r.surface.z;
}
#define HB_TRACE(query,ray,chance) while(query.Proceed()){if(query.CandidateType()==CANDIDATE_NON_OPAQUE_TRIANGLE&&candidateHit(query.CandidateInstanceID(),query.CandidateInstanceContributionToHitGroupIndex(),query.CandidatePrimitiveIndex(),query.CandidateTriangleBarycentrics(),ray.Origin+ray.Direction*query.CandidateTriangleRayT(),ray.Direction,chance,query.CandidateTriangleRayT(),query.CandidateObjectRayOrigin()+query.CandidateObjectRayDirection()*query.CandidateTriangleRayT(),query.CandidateObjectToWorld3x4()))query.CommitNonOpaqueTriangleHit();}
bool visible(float3 from,float3 direction,float distance,float chance){
 RayDesc ray;ray.Origin=from;ray.Direction=direction;ray.TMin=0;ray.TMax=distance;
 RayQuery<RAY_FLAG_ACCEPT_FIRST_HIT_AND_END_SEARCH|RAY_FLAG_SKIP_PROCEDURAL_PRIMITIVES> q;q.TraceRayInline(scene,0,2,ray);HB_TRACE(q,ray,chance)
 return q.CommittedStatus()==COMMITTED_NOTHING;
}
bool trace(float3 from,float3 direction,float cone,float chance,out Surface s){
 s=(Surface)0;RayDesc ray;ray.Origin=from;ray.Direction=direction;ray.TMin=0;ray.TMax=ambient.w;
 RayQuery<RAY_FLAG_SKIP_PROCEDURAL_PRIMITIVES> q;q.TraceRayInline(scene,RAY_FLAG_CULL_BACK_FACING_TRIANGLES,1,ray);HB_TRACE(q,ray,chance)
 if(q.CommittedStatus()!=COMMITTED_TRIANGLE_HIT)return false;
 const Record r=records[q.CommittedInstanceID()];const float2 bary=q.CommittedTriangleBarycentrics();const float3 b=float3(1-bary.x-bary.y,bary);const Triangle t=loadTriangle(r,q.CommittedPrimitiveIndex(),b);
 const float3x4 toWorld=q.CommittedObjectToWorld3x4();const float3 e1=mul((float3x3)toWorld,t.p1-t.p0),e2=mul((float3x3)toWorld,t.p2-t.p0),face=cross(e1,e2);
 s.distance=q.CommittedRayT();s.position=from+direction*s.distance;
 s.normal=normalize(mul(t.n,(float3x3)q.CommittedWorldToObject3x4()));if(any(isnan(s.normal)))s.normal=normalize(face);if(dot(s.normal,direction)>0)s.normal=-s.normal;
 // Ray cone: footprint width against the texel density of the hit triangle.
 const float2 a1=t.uv1-t.uv0,a2=t.uv2-t.uv0;const float uvArea=abs(a1.x*a2.y-a1.y*a2.x),lod=log2(max(s.distance*cone,1e-6)*sqrt(max(uvArea,1e-12)/max(length(face),1e-12)));
 Point m;m.at=s.position;m.normal=s.normal;m.view=-direction;const float4 base=baseColor(r,q.CommittedInstanceContributionToHitGroupIndex(),t,b,lod,m);s.base=base.rgb;s.alpha=r.flags&Blended?saturate(base.a):1;s.unlit=(r.flags&Unlit)!=0;const float2 uv=m.uv;
 if(r.program){const float4 k=materialField(r.program,0,m);s.metal=saturate(k.x);s.rough=clamp(k.y,.04,1);s.emissive=max(materialField(r.program,2,m).rgb,0);s.base=max(s.base,0);return true;}
 s.emissive=r.emissive.rgb*r.emissive.a;if(r.flags&EmissiveMap)s.emissive*=sampleMap(r.maps.y,float2(dot(r.emissiveX.xyz,float3(uv,1)),dot(r.emissiveY.xyz,float3(uv,1))),lod,false).rgb;
 s.rough=r.surface.x;if(r.flags&RoughMap)s.rough*=sampleMap(r.maps.z,float2(dot(r.uvX.xyz,float3(uv,1)),dot(r.uvY.xyz,float3(uv,1))),lod,false).g;
 s.metal=r.surface.y;if(r.flags&MetalMap)s.metal*=sampleMap(r.maps.w,float2(dot(r.uvX.xyz,float3(uv,1)),dot(r.uvY.xyz,float3(uv,1))),lod,false).b;s.rough=clamp(s.rough,.04,1);s.metal=saturate(s.metal);return true;
}
float3 skyRadiance(float3 d,float lod){return skyCube.SampleLevel(clampSampler,float3(sky.y*d.x-sky.x*d.z,d.y,sky.x*d.x+sky.y*d.z),lod).rgb*sky.z;}
// What a ray that leaves the scene sees: the sky light, the drawn sky, or the clear colour.
float3 missRadiance(float3 d,float lod){
 if(missColor.w>.5)return skyRadiance(d,lod);if(skyTop.w<.5)return missColor.rgb;
 float3 c=lerp(skyHorizon.rgb,skyTop.rgb,smoothstep(-.12,.85,d.y));return c+sunColor.rgb*pow(max(dot(d,normalize(sunDirection.xyz)),0),sunDirection.w)*.55*saturate(1-lod*.5);
}
// The sky a mirror shows. skyHorizon.w>0: the drawn sky keeps its display colour through tone mapping (1/exposure).
float3 mirroredSky(float3 d,float lod){
 float3 c=missRadiance(d,lod);if(missColor.w>.5||skyTop.w<.5||skyHorizon.w<=0)return c;
 c=saturate(c);const float3 a=2.51-2.43*c,b=.03-.59*c;return (sqrt(b*b+.56*a*c)-b)/(2*a)*skyHorizon.w;
}
float3 environmentBRDF(float3 f0,float rough,float nv){// Karis' analytic fit of the split-sum lookup.
 const float4 r=rough*float4(-1,-.0275,-.572,.022)+float4(1,.0425,1.04,-.04);const float a=min(r.x*r.x,exp2(-9.28*nv))*r.x+r.y;const float2 ab=float2(-1.04,1.04)*a+r.zw;return f0*ab.x+ab.y;
}
bool lightAt(Light light,float3 at,out float3 l,out float attenuation,out float range){
 const float3 delta=light.position.xyz-at;const float distance=length(delta);l=light.position.w<.5?normalize(light.direction.xyz):delta/max(distance,1e-6);attenuation=1;range=light.position.w<.5?ambient.w:distance;
 if(light.position.w>.5){attenuation=1/max(pow(distance,light.cone.z),.01);if(light.direction.w>0)attenuation*=pow(saturate(1-pow(distance/light.direction.w,4)),2);
  if(light.position.w>1.5){const float angle=dot(-l,normalize(light.direction.xyz));attenuation*=light.cone.y>light.cone.x?smoothstep(light.cone.x,light.cone.y,angle):step(light.cone.x,angle);}}
 return attenuation>0;
}
// Same direct lighting terms as the raster scene shader (GGX + Lambert); indirect adds the flat ambient light and sky reflections.
float3 shade(Surface s,float3 direction,bool indirect,float chance){
 if(s.unlit)return s.base+s.emissive;
 const float3 v=-direction,f0=lerp(.04,s.base,s.metal),diffuse=s.base*(1-s.metal)/PI;const float nv=max(dot(s.normal,v),1e-3);float3 color=s.emissive;
 if(indirect){color+=diffuse*ambient.rgb;const float3 f=environmentBRDF(f0,s.rough,nv);
  if(missColor.w>.5){color+=diffuse*skyRadiance(s.normal,max(sky.w-1,0))*PI*skyExtra.x*.5;}color+=f*missRadiance(reflect(direction,s.normal),s.rough*max(sky.w,2));}
 uint shadowRays=0;const float3 from=s.position+s.normal*(.002+s.distance*.0005);
 for(uint j=0;j<counts.y;j++){const Light light=lights[j];
  if(light.position.w>2.5){color+=diffuse*lerp(light.cone.rgb,light.color.rgb,dot(s.normal,normalize(light.direction.xyz))*.5+.5)*light.color.a;continue;}
  float3 l;float attenuation,range;if(!lightAt(light,s.position,l,attenuation,range))continue;const float nl=dot(s.normal,l);if(nl<=0||attenuation*light.color.a<1e-4)continue;
  if(light.cone.w>0&&shadowRays<4){shadowRays++;if(!visible(from,l,range,chance))continue;}
  const float3 h=normalize(l+v);const float nh=saturate(dot(s.normal,h)),vh=saturate(dot(v,h)),a=s.rough*s.rough,a2=a*a,d=a2/max(PI*pow(nh*nh*(a2-1)+1,2),1e-5),k=pow(s.rough+1,2)/8,g=(nv/(nv*(1-k)+k))*(nl/(nl*(1-k)+k));const float3 f=f0+(1-f0)*pow(1-vh,5);
  color+=((1-f)*diffuse+d*g/max(4*nv*nl,1e-3)*f)*light.color.rgb*light.color.a*nl*attenuation;}
 return color;
}
void basis(float3 n,out float3 t,out float3 b){const float s=n.z>=0?1:-1,a=-1/(s+n.z),c=n.x*n.y*a;t=float3(1+s*n.x*n.x*a,s*c,-s*n.x);b=float3(c,s+n.y*n.y*a,-n.y);}
float reflectionWeight(float rough){return 1-smoothstep(.55,.75,rough);}// must match the scene shader's raster share

// ---- reflections and diffuse bounce: rgb radiance ----
[numthreads(8,8,1)]void Reflections(uint3 id:SV_DispatchThreadID){
 const int2 p=int2(area.xy)+id.xy;if(!validPixel(p))return;const float4 packed=normalMap[p];const float depth=depthMap[p];target[p]=0;const float3 coded=packed.xyz*2-1;
 if(depth>=1||dot(coded,coded)<.25||reflectionWeight(packed.w)<=0)return;
 const float3 n=normalize(coded),at=worldAt(viewportUV(p),depth),v=toViewer(at);Random random=randomAt(p,1);float3 h=n;
 if(packed.w>.06){// GGX visible normals
  const float a=packed.w*packed.w;float3 t,b;basis(n,t,b);const float3 local=float3(dot(v,t),dot(v,b),max(dot(v,n),1e-3)),s=normalize(float3(a*local.xy,local.z)),t1=normalize(abs(s.z)<.9999?cross(float3(0,0,1),s):float3(1,0,0)),t2=cross(s,t1);
  const float r=sqrt(random.next()),phi=2*PI*random.next(),x=r*cos(phi),w=.5*(1+s.z),y=lerp(sqrt(1-x*x),r*sin(phi),w);const float3 m=x*t1+y*t2+sqrt(max(0,1-x*x-y*y))*s;const float3 facet=normalize(float3(a*m.xy,max(m.z,1e-4)));h=t*facet.x+b*facet.y+n*facet.z;}
 float3 d=reflect(-v,h);if(dot(d,n)<=0)d=reflect(d,n);const float distance=length(at-eye.xyz),chance=random.next();
 Surface s;float3 color=0,from=at+n*(.002+distance*surfaceSize.z);float through=1;
 // A clean mirror blends up to four transparent layers; rough ones let the denoiser average single random hits.
 for(int layer=0;layer<4&&through>.02;layer++){const bool mirror=packed.w<=.06&&layer<3;
  if(!trace(from,d,surfaceSize.w+packed.w*packed.w*.5,mirror?.004:chance,s)){color+=through*mirroredSky(d,packed.w*max(sky.w,2)*.5);break;}
  const float alpha=mirror?s.alpha:1;color+=through*alpha*shade(s,d,true,chance);through*=1-alpha;from=s.position+d*(.001+s.distance*.0005);}
 target[p]=float4(min(max(color,0),1000),1);
}
[numthreads(8,8,1)]void Diffuse(uint3 id:SV_DispatchThreadID){
 const int2 p=int2(area.xy)+id.xy;if(!validPixel(p))return;const float4 packed=normalMap[p];const float depth=depthMap[p];target[p]=0;const float3 coded=packed.xyz*2-1;if(depth>=1||dot(coded,coded)<.25)return;
 const float3 n=normalize(coded),at=worldAt(viewportUV(p),depth);Random random=randomAt(p,2);const float u=random.next(),phi=2*PI*random.next(),r=sqrt(u),chance=random.next();float3 t,b;basis(n,t,b);const float3 d=normalize(t*(r*cos(phi))+b*(r*sin(phi))+n*sqrt(max(1-u,1e-4)));
 Surface s;float3 color;if(trace(at+n*(.003+length(at-eye.xyz)*surfaceSize.z),d,.25,chance,s))color=shade(s,d,false,chance);else color=ambient.rgb/PI+(missColor.w>.5?skyRadiance(d,min(2,sky.w))*skyExtra.x:0);
 color=max(color,0);const float peak=max(color.r,max(color.g,color.b));if(peak>pass.z)color*=pass.z/peak;target[p]=float4(color,1);
}

// ---- reprojection ----
bool sameDepth(float a,float b){return eye.w>.5?abs(a-b)<.002:abs((1-a)/max(1-b,1e-7)-1)<.04;}
// Previous pixel position of this pixel's surface; false when the object has no history.
bool previousPosition(int2 p,float depth,bool objects,out float2 position,out float oldDepth){
 const float2 uv=viewportUV(p);float2 old;const float4 motion=objects?motionMap[p]:0;
 if(motion.a>1.5&&abs(motion.a-2-depth)<.002){old=uv-jitter.xy+jitter.zw;oldDepth=depth;}
 else if(motion.a!=0&&abs(abs(motion.a)-depth)<.002){if(motion.a<0){position=0;oldDepth=0;return false;}old=motion.xy;oldDepth=motion.z;}
 else{const float4 q=mul(previousVP,float4(worldAt(uv,depth),1));if(q.w<=0){position=0;oldDepth=0;return false;}old=q.xy/q.w*float2(.5,-.5)+.5;oldDepth=q.z/q.w;}
 position=area.xy+old*area.zw-.5;return all(old>=0)&&all(old<=1);
}
bool readHistory(int2 p,float depth,bool objects,bool normals,out float4 value){
 value=0;float2 at;float oldDepth;if(!counts.z||!previousPosition(p,depth,objects,at,oldDepth))return false;
 const int2 corner=int2(floor(at));const float2 f=at-corner;float total=0;const float3 n=normalize(normalMap[p].xyz*2-1);
 for(int i=0;i<4;i++){const int2 o=int2(i&1,i>>1),q=corner+o;if(!validPixel(q)||!sameDepth(oldDepth,previousDepth[q]))continue;if(normals&&dot(n,previousNormal[q].xyz*2-1)<.8)continue;
  const float w=(o.x?f.x:1-f.x)*(o.y?f.y:1-f.y);value+=history[q]*w;total+=w;}
 if(total<.05)return false;value/=total;return true;
}
// pass.x: 0 reflections, 1 diffuse. Alpha of the result counts the accumulated frames.
[numthreads(8,8,1)]void Accumulate(uint3 id:SV_DispatchThreadID){
 const int2 p=int2(area.xy)+id.xy;if(!validPixel(p))return;const float4 now=source[p];const float depth=depthMap[p],rough=normalMap[p].w;target[p]=0;if(now.a<=0)return;
 const float limit=pass.x>.5?32:rough<=.06?1:lerp(6,24,saturate(rough*2));float3 mean=0,square=0;float count=0;
 for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){const int2 q=p+int2(x,y);if(!validPixel(q))continue;const float4 s=source[q];if(s.a<=0||!sameDepth(depthMap[q],depth))continue;mean+=s.rgb;square+=s.rgb*s.rgb;count++;}
 mean/=max(count,1);const float3 spread=sqrt(max(square/max(count,1)-mean*mean,0))*(pass.x>.5?1.5:1)+mean*.05;
 float4 old;if(!readHistory(p,depth,true,true,old)){target[p]=float4(now.rgb,1);return;}
 const float3 kept=clamp(old.rgb,mean-spread,mean+spread);const float frames=min(old.a+1,limit);target[p]=float4(lerp(kept,now.rgb,1/frames),frames);
}
// Edge-aware a-trous blur. pass.x: 0 reflections, 1 diffuse; pass.y: step in pixels.
[numthreads(8,8,1)]void Smooth(uint3 id:SV_DispatchThreadID){
 const int2 p=int2(area.xy)+id.xy;if(!validPixel(p))return;const float4 center=source[p];target[p]=center;const float4 packed=normalMap[p];if(center.a<=0||pass.x<.5&&packed.w<=.06)return;
 const float3 n=normalize(packed.xyz*2-1),at=worldAt(viewportUV(p),depthMap[p]);const float distance=length(at-eye.xyz),plane=(eye.w>.5?1:distance)*surfaceSize.w*pass.y*2+.002,radius=pass.x>.5?1:saturate(packed.w*3),power=pass.x>.5?32:128;
 float3 sum=0;float total=0;static const float kernel[3]={.375,.25,.0625};
 for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){const int2 q=p+int2(x,y)*int(pass.y);if(!validPixel(q))continue;const float4 s=source[q];if(s.a<=0)continue;const float4 o=normalMap[q];
  float w=kernel[abs(x)]*kernel[abs(y)]*pow(saturate(dot(n,normalize(o.xyz*2-1))),power)*exp(-abs(dot(worldAt(viewportUV(q),depthMap[q])-at,n))/plane);if(x||y)w*=radius;
  if(pass.x<.5)w*=exp(-abs(o.w-packed.w)*20);const float k=1/(1+max(s.r,max(s.g,s.b)));sum+=s.rgb*w*k;total+=w*k;}
 if(total>0)target[p]=float4(sum/total,center.a);
}

// ---- shadow mask: one light per channel ----
float3 faceNormal(int2 p,float depth,float3 at){
 // The nearer neighbour of each axis lies on the same surface.
 const float l=depthMap[p-int2(1,0)],r=depthMap[p+int2(1,0)],u=depthMap[p-int2(0,1)],d=depthMap[p+int2(0,1)];
 const float3 x=abs(l-depth)<abs(r-depth)?at-worldAt(viewportUV(p-int2(1,0)),l):worldAt(viewportUV(p+int2(1,0)),r)-at,y=abs(u-depth)<abs(d-depth)?at-worldAt(viewportUV(p-int2(0,1)),u):worldAt(viewportUV(p+int2(0,1)),d)-at;
 float3 n=normalize(cross(x,y));return dot(n,toViewer(at))<0?-n:n;
}
[numthreads(8,8,1)]void Shadows(uint3 id:SV_DispatchThreadID){
 const int2 p=int2(area.xy)+id.xy;if(!validPixel(p))return;const float depth=depthMap[p];target[p]=1;if(depth>=1)return;
 const float3 at=worldAt(viewportUV(p),depth),n=faceNormal(p,depth,at);const float bias=.002+length(at-eye.xyz)*surfaceSize.z;Random random=randomAt(p,3);float4 result=1;
 for(uint c=0;c<4;c++){const float r=sqrt(random.next()),phi=2*PI*random.next(),chance=random.next();if(shadowLights[c]==~0u)continue;const Light light=lights[shadowLights[c]];float3 l;float attenuation,range;if(!lightAt(light,at,l,attenuation,range))continue;
  // Sun: 0.53 degree disc; point and spot lights: a sphere of pass.x metres.
  float3 t,b;basis(l,t,b);const float spread=light.position.w<.5?.0046:min(pass.x/max(range,1e-3),.3);const float3 d=normalize(l+(t*cos(phi)+b*sin(phi))*r*spread);
  result[c]=visible(at+n*bias+l*bias*.5,d,max(range-pass.x-bias*2,0),chance)?1:0;}
 target[p]=result;
}
[numthreads(8,8,1)]void ShadowAccumulate(uint3 id:SV_DispatchThreadID){
 const int2 p=int2(area.xy)+id.xy;if(!validPixel(p))return;const float4 now=source[p];const float depth=depthMap[p];target[p]=now;if(depth>=1)return;float4 mean=0,square=0;float count=0;
 for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){const int2 q=p+int2(x,y);if(!validPixel(q)||!sameDepth(depthMap[q],depth))continue;const float4 s=source[q];mean+=s;square+=s*s;count++;}
 mean/=max(count,1);const float4 spread=sqrt(max(square/max(count,1)-mean*mean,0))*.75;float4 old;if(!readHistory(p,depth,false,false,old))return;
 target[p]=lerp(clamp(old,mean-spread,mean+spread),now,.1);
}
[numthreads(8,8,1)]void ShadowSmooth(uint3 id:SV_DispatchThreadID){
 const int2 p=int2(area.xy)+id.xy;if(!validPixel(p))return;const float depth=depthMap[p];target[p]=source[p];if(depth>=1)return;const float3 at=worldAt(viewportUV(p),depth),n=faceNormal(p,depth,at);const float plane=length(at-eye.xyz)*surfaceSize.w+.002;float4 sum=0;float total=0;
 for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){const int2 q=p+int2(x,y);if(!validPixel(q))continue;const float w=(x?.5:1)*(y?.5:1)*exp(-abs(dot(worldAt(viewportUV(q),depthMap[q])-at,n))/plane);sum+=source[q]*w;total+=w;}
 target[p]=sum/total;
}

// ---- compute skinning: the vertex stage's morph and skin math written as SceneVertex rows for BLAS builds and hit shading ----
ByteAddressBuffer restVertices:register(t3);
struct Skin{uint4 joints;float4 weights;};StructuredBuffer<Skin> skinVertices:register(t4);
struct Morph{float4 position,normal,color;};StructuredBuffer<Morph> morphVertices:register(t5);
StructuredBuffer<float4> pose:register(t6);RWByteAddressBuffer deformed:register(u0);
cbuffer Deform:register(b0,space1){uint4 deformation;};// vertices, morphs, bones
[numthreads(64,1,1)]void Deform(uint3 id:SV_DispatchThreadID){
 const uint i=id.x;if(i>=deformation.x)return;float3 position=restVertices.Load<float3>(i*48),normal=restVertices.Load<float3>(i*48+12);float4 color=restVertices.Load<float4>(i*48+32);
 for(uint t=0;t<deformation.y;t++){const float w=pose[deformation.z*4+t/4][t%4];if(w!=0){const Morph m=morphVertices[t*deformation.x+i];position+=m.position.xyz*w;normal+=m.normal.xyz*w;color+=m.color*w;}}
 if(deformation.z){const Skin s=skinVertices[i];float4x4 skin=0;for(uint j=0;j<4;j++){const uint b=s.joints[j]*4;skin+=transpose(float4x4(pose[b],pose[b+1],pose[b+2],pose[b+3]))*s.weights[j];}
  position=mul(skin,float4(position,1)).xyz+pose[deformation.z*4+(deformation.y+3)/4].xyz*(1-dot(s.weights,1));normal=mul((float3x3)skin,normal);}
 deformed.Store<float3>(i*48,position);deformed.Store<float3>(i*48+12,normal);deformed.Store<float2>(i*48+24,restVertices.Load<float2>(i*48+24));deformed.Store<float4>(i*48+32,color);
}

// ---- composite: added to the HDR colour of opaque surfaces. pass.x reflections, pass.y diffuse ----
float4 FullScreen(uint id:SV_VertexID):SV_Position{const float2 p=float2((id<<1)&2,id&2);return float4(p*float2(2,-2)+float2(-1,1),0,1);}
float fogAmount(float3 at){
 if(fogRange.y<=0)return 0;const float distance=length(eye.xyz-at);if(heightFog.x<=0)return saturate(fog.w>0?1-exp(-fog.w*fog.w*distance*distance):smoothstep(fogRange.x,fogRange.y,distance));
 if(distance<=fogRange.x||distance>=fogRange.y||fog.w<=0)return 0;const float start=eye.y+(at.y-eye.y)*fogRange.x/max(distance,.0001),span=heightFog.y*(at.y-start),integral=abs(span)<.001?1:(1-exp(-clamp(span,-40,40)))/span;
 return saturate(min(heightFog.w,1-exp(-max(fog.w*exp(clamp(-heightFog.y*(start-heightFog.z),-40,40))*(distance-fogRange.x)*integral,0))));
}
float4 Composite(float4 position:SV_Position):SV_Target{
 const int2 p=int2(position.xy);const float4 packed=normalMap[p];const float3 coded=packed.xyz*2-1;const float depth=depthMap[p];if(depth>=1||dot(coded,coded)<.25)discard;
 const float4 surface=albedoMap[p];const float3 n=normalize(coded),at=worldAt(viewportUV(p),depth);const float nv=saturate(dot(n,toViewer(at)));float3 color=0;
 if(pass.x>0)color+=source[p].rgb*environmentBRDF(lerp(.04,surface.rgb,surface.a),packed.w,nv)*reflectionWeight(packed.w);
 if(pass.y>0)color+=history[p].rgb*surface.rgb*(1-surface.a);
 return float4(color*(1-fogAmount(at)),0);
}
