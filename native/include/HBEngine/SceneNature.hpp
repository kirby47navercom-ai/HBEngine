#pragma once
// Water of the scene shader: one constant buffer (b4) filled once a frame by prototype/water.js, a vertex function that
// moves the surface and a pixel function that turns the pixel into water before the ordinary lighting runs, so
// sun shadows, point lights, probes and screen reflections work on it like on every other surface.
#include <cstddef>
namespace hb::gpu {
inline constexpr std::uint32_t natureWindFlag=524288u,natureWaterFlag=1048576u;
inline constexpr std::size_t natureBytes=(44+16*22)*16;
inline constexpr const char* sceneNatureDeclarations=R"HLSL(
struct HBWater{float4 center,frame,grid,deep,absorb,flow,wave[8],motion[8];};
cbuffer Nature:register(b4){float4 hbNatureInfo,hbWind[3],hbWindVolumes[40];HBWater hbWaters[16];};
// Same as windAt() in prototype/wind.js. phase: 0 now, 1 the previous frame.
float3 hbWindAt(float3 p,uint phase){
 float3 d=hbWind[0].xyz,f=phase?hbWind[2].xyz:hbWind[1].xyz;float along=dot(d,p)*hbWind[1].w,across=(p.z*d.x-p.x*d.z)*hbWind[1].w;
 float gust=.5*sin(along+across*.35+f.x)+.3*sin(along*2.3-across*.9+f.y)+.2*sin(along*4.7+across*1.6+f.z);float3 w=d*hbWind[0].w*max(0,1+hbWind[2].w*gust);
 [loop]for(uint i=0;i<(uint)hbNatureInfo.y;i++){float4 q=float4(p,1),v=hbWindVolumes[i*5+3],o=hbWindVolumes[i*5+4];float3 at=float3(dot(hbWindVolumes[i*5],q),dot(hbWindVolumes[i*5+1],q),dot(hbWindVolumes[i*5+2],q)),a=abs(at);float edge=1-(o.y>.5?length(at):max(a.x,max(a.y,a.z)));if(edge<=0)continue;
  float3 r=p-v.xyz;w+=(v.w!=0?r/max(length(r),1e-3)*v.w:v.xyz)*smoothstep(0,1,edge/o.x)*(phase?o.w:o.z);}
 return w;}
// World offset of a point of a plant: it leans over like a rod fixed at the ground, so nothing gets longer, and leaves shiver.
// ponytail: normals keep their upright direction; turn them too if strong wind ever looks wrongly lit.
float3 hbSway(float3 at,float3 root,float tall,float flexibility,float flutter,uint phase){
 float up=at.y-root.y,part=saturate(up/max(tall,1e-4));if(up<=0)return 0;float3 w=hbWindAt(root,phase);w.y=0;float speed=length(w);if(speed<1e-4)return 0;w/=speed;
 float beat=phase?hbNatureInfo.w:hbNatureInfo.z,power=1-exp(-speed*flexibility*.05),lean=1.2*power*part*(1+.12*sin(beat+dot(root.xz,float2(1.7,2.3))));
 float3 leaf=float3(sin(beat*2+dot(at,float3(9.1,5.3,3.7)/max(tall,.1))),.6*sin(beat*3+dot(at,float3(4.3,8.9,7.1)/max(tall,.1))),cos(beat*2+dot(at,float3(6.7,2.9,8.3)/max(tall,.1))));
 return w*up*sin(lean)-float3(0,up*(1-cos(lean)),0)+leaf*flutter*tall*.04*part*power;}
// Same sum as displaced() in prototype/water.js. phase: 0 now, 1 the previous frame. Waves shorter than two cells fade out.
float3 hbWaterWave(HBWater w,float2 p,uint phase,float cell,out float3 slope){float3 o=0;slope=float3(0,1,0);[unroll]for(uint i=0;i<8;i++){float4 a=w.wave[i],b=w.motion[i];float fade=saturate(3.14159265/(a.z*max(cell,1e-4))-1),s,c;sincos(a.z*dot(a.xy,p)+b[phase],s,c);o+=float3(a.x*b.z*c,a.w*s,a.y*b.z*c)*fade;slope-=float3(a.x*a.w*c,b.z*s,a.y*a.w*c)*a.z*fade;}return o;}
float hbWaterHash(float2 p){float3 q=frac(p.xyx*float3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return frac((q.x+q.y)*q.z);}
// Value noise and its slope.
float3 hbWaterNoise(float2 p){float2 i=floor(p),f=p-i,u=f*f*(3-2*f),d=6*f*(1-f);float a=hbWaterHash(i),b=hbWaterHash(i+float2(1,0)),c=hbWaterHash(i+float2(0,1)),e=hbWaterHash(i+1);return float3(a+(b-a)*u.x+(c-a)*u.y+(a-b-c+e)*u.x*u.y,d*(float2(b-a,c-a)+(a-b-c+e)*u.yx));}
// World position of a water vertex. A lake or sea is one grid whose cells are small near the camera and grow with the distance.
float3 hbWaterVertex(HBWater w,float2 uv,float3 at,uint phase,out float2 rest){
 float cell=w.flow.z;rest=at.xz;float level=at.y;
 if(w.center.w<.5){float2 away=eye.xz-w.center.xz,c=clamp(float2(away.x*w.frame.x-away.y*w.frame.y,away.x*w.frame.y+away.y*w.frame.x)/w.frame.zw,-1,1),g=uv*2-1,s=abs(g),room=float2(g.x<0?1+c.x:1-c.x,g.y<0?1+c.y:1-c.y),local=(c+sign(g)*room*lerp(s*s*s*s,s,w.grid.xy))*w.frame.zw,size=room*lerp(4*s*s*s,1,w.grid.xy)*w.frame.zw/96;
  rest=w.center.xz+float2(local.x*w.frame.x+local.y*w.frame.y,local.y*w.frame.x-local.x*w.frame.y);level=w.center.y;cell=max(size.x,size.y);}
 float3 slope;return float3(rest.x,level,rest.y)+hbWaterWave(w,rest,phase,cell,slope);
}
)HLSL";
// Placed before PS: needs vp, eye, the captured scene behind the water (t44, t45) and hbRasterView.
inline constexpr const char* sceneNatureFunctions=R"HLSL(
// How far the view ray travels behind this point until the drawn scene (metres), from the captured depth.
float hbWaterBehind(float4 a,float4 b,float2 pixel){float depth=transmissionSceneDepth.Load(int3(clamp(int2(pixel),0,int2(volume.zw)-1),0)),down=b.z-depth*b.w;return depth>=1||abs(down)<1e-9?100000:(depth*a.w-a.z)/down;}
void hbWaterPixel(HBWater w,float3 at,float2 rest,float2 local,float2 flowDirection,float2 pixel,bool front,bool background,inout float3 n,inout float4 base,inout float rough,out float3 through){
 float2 dx=ddx(rest),dy=ddy(rest);float cell=max(length(dx),length(dy));float3 slope;hbWaterWave(w,rest,0,cell,slope);float crest=slope.y;
 float time=normalScale.w;float2 p=w.center.w>.5?float2(local.x,local.y-w.flow.x*time):rest-flowDirection*w.flow.x*time;
 float fine=saturate(1.5-cell*1.5);float3 r1=hbWaterNoise(p*1.7+float2(.31,.17)*time),r2=hbWaterNoise(p.yx*4.1-float2(.23,.41)*time);float2 ripple=(r1.yz*1.7+r2.zy*4.1*.35)*fine*w.flow.y*.06;
 if(w.center.w>.5){float2 side=float2(-flowDirection.y,flowDirection.x);ripple=side*ripple.x+flowDirection*ripple.y;}
 n=normalize(float3(slope.x-ripple.x,max(slope.y,.05),slope.z-ripple.y));if(!front)n=-n;
 rough=clamp(w.absorb.w+w.flow.y*(1-fine)*.12,.04,1);
 float3 v=hbRasterView(at);if(dot(n,v)<.02)n=normalize(n+v*(.02-dot(n,v)));
 float thick=100000,shore=100000;float3 behind=0;
 if(background){float4 a=mul(vp,float4(at,1)),b=mul(vp,float4(-v,0));float straight=max(hbWaterBehind(a,b,pixel),0);thick=straight;shore=straight*max(v.y,.02);
  float2 bend=mul((float3x3)vp,float3(n.x,0,n.z)*(front?1:-1)).xy*float2(.5,-.5)*transmissionArea.zw*w.deep.w*saturate(straight)/max(a.w,.05);
  float2 moved=clamp(pixel+bend,transmissionArea.xy+.5,transmissionArea.xy+transmissionArea.zw-.5);float bent=hbWaterBehind(a,b,moved);if(bent>.02)thick=bent;else moved=pixel;
  behind=transmissionScene.SampleLevel(linear2d,moved/volume.zw,0).rgb;}
 float3 keep=front?exp(-w.absorb.rgb*thick):1;float foam=0;
 if(front&&w.grid.w>0){float edge=w.grid.z>0?1-saturate(shore/w.grid.z):0,noise=hbWaterNoise(p*2.3+r1.x*.8).x*.6+hbWaterNoise(p*7.1).x*.4;foam=saturate(w.grid.w)*saturate(smoothstep(1-edge,1.15-edge*.75,noise+.12)*step(.001,edge)+smoothstep(.45,.15,crest)*noise);}
 // From below only a cone above the camera shows the sky; outside it the surface mirrors the water.
 if(!front){float seen=smoothstep(.62,.72,saturate(dot(n,v)));base=float4(w.deep.rgb*(1-seen),1);through=behind*seen;}
 else{base=float4(lerp(w.deep.rgb*(1-keep),.85,foam),1);through=behind*keep*(1-foam);rough=lerp(rough,.9,saturate(foam*4));}
}
)HLSL";
}
