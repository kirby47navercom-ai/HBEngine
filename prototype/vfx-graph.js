// Visual effect graphs (.hbvfx.json): what an effect may contain, reading and checking one, and compiling it to HLSL.
// An effect has emitters. An emitter has four module lists (spawn, initialize, update, output) that run top to bottom, and
// expression nodes that any module value can read. Data only (no three, no DOM): editor, runtime and AI tools share it.
import {simulationSource,outputSource} from './vfx-shader.js';

export const vfxSuffix='.hbvfx.json';
export const vfxAssetType={label:'비주얼 이펙트',prefix:'VFX_',group:'렌더링'};
export const stages={spawn:['생성','Spawn'],initialize:['시작값','Initialize'],update:['매 프레임','Update'],output:['그리기','Output']};
export const maxParticles=200000,maxEmitters=12,maxLife=120,eventLimit=1024;

// Pins. number/vector/color accept a constant, {random:[a,b]}, {curve:[[t,v],..]} (number), {gradient:[[t,color],..]} (color),
// {param:'Name'} or {node:'id'}. The other kinds are plain settings.
const num=(ko,en,value,min=-1e6,max=1e6)=>({ko,en,type:'number',value,min,max}),vec=(ko,en,value)=>({ko,en,type:'vector',value}),col=(ko,en,value)=>({ko,en,type:'color',value});
const pick=(ko,en,value,options)=>({ko,en,type:'option',value,options}),flag=(ko,en,value)=>({ko,en,type:'flag',value}),file=(ko,en,assetKind)=>({ko,en,type:'asset',value:'',assetKind}),count=(ko,en,value,min,max)=>({ko,en,type:'count',value,min,max});
const module=(ko,en,pins,ai,extra={})=>({ko,en,pins,ai,...extra});
const blends={alpha:['반투명','Alpha'],additive:['빛 더하기','Additive'],premultiplied:['연기와 빛 섞기','Premultiplied']};
export const moduleCatalog={
  spawn:{
    rate:module('초당 생성','Rate',{rate:num('초당 개수','Rate',30,0,1e6)},'Particles per second. A curve runs over the effect duration.'),
    burst:module('한꺼번에 생성','Burst',{count:num('개수','Count',30,0,maxParticles),time:num('시각 (초)','Time',0,0,600),cycles:count('반복 횟수','Cycles',1,1,1000),interval:num('간격 (초)','Interval',.5,.01,600)},'count particles at once at time, repeated cycles times every interval seconds.'),
    distance:module('이동 거리마다 생성','Distance',{perMeter:num('1m마다 개수','Per meter',5,0,1000)},'Particles per metre the effect moved.'),
    event:module('다른 이미터 사건','Event',{from:{ko:'이미터',en:'Emitter',type:'emitter',value:''},on:pick('사건','On','death',{death:['사라질 때','Death'],collision:['부딪힐 때','Collision']}),count:count('사건마다 개수','Count',8,1,256)},'count particles where a particle of another emitter dies or collides. At most '+eventLimit+' events per step.'),
  },
  initialize:{
    lifetime:module('수명','Lifetime',{lifetime:num('수명 (초)','Lifetime',{random:[1,2]},.01,maxLife)},'Seconds a particle lives. Only constants, random, parameters and maths.'),
    shape:module('생성 위치','Shape',{shape:pick('모양','Shape','sphere',{point:['점','Point'],sphere:['구','Sphere'],hemisphere:['반구','Hemisphere'],box:['상자','Box'],cone:['원뿔','Cone'],circle:['원판','Circle'],ring:['고리','Ring'],line:['선','Line']}),radius:num('반지름 (m)','Radius',.5,0),size:vec('크기 (m)','Size',[1,1,1]),angle:num('원뿔 각도','Angle',20,0,90),thickness:num('두께 (0 표면, 1 속까지)','Thickness',1,0,1),offset:vec('위치 이동','Offset',[0,0,0]),speed:num('바깥으로 속도 (m/s)','Speed',0)},'Where particles start (point, sphere, hemisphere, box, cone, circle, ring, line) and the speed away from it. Box and line use size, the others radius; cone, box and line push up (+Y).'),
    meshSurface:module('메시 표면','Mesh surface',{mesh:file('메시 (비우면 이 오브젝트)','Mesh','model'),offset:num('표면에서 거리 (m)','Offset',0),speed:num('바깥으로 속도 (m/s)','Speed',0)},'Starts particles evenly over a mesh surface: a model asset, or when empty the mesh of the object the effect is on, following its bones.',{single:true}),
    velocity:module('속도','Velocity',{velocity:vec('속도 (m/s)','Velocity',[0,1,0])},'Adds a starting velocity in the direction of the effect.'),
    size:module('크기','Size',{size:num('크기 (m)','Size',.1,0,1000)},'Diameter in metres.'),
    color:module('색','Color',{color:col('색','Color',[1,1,1,1])},'Starting colour, linear; above 1 glows.'),
    rotation:module('회전','Rotation',{angle:num('각도','Angle',{random:[0,360]}),spin:num('초당 회전','Spin',0)},'Starting angle and spin per second, in degrees.'),
    inheritVelocity:module('움직임 물려받기','Inherit velocity',{amount:num('비율','Amount',1)},'Adds this share of the velocity of the effect, or of the particle that caused the event.'),
    inheritColor:module('색 물려받기','Inherit color',{amount:num('비율','Amount',1,0,1)},'Multiplies by the colour of the particle that caused the event.'),
  },
  update:{
    gravity:module('중력','Gravity',{scale:num('배율','Scale',1)},'9.81 m/s² down times scale. Negative rises.'),
    force:module('힘','Force',{force:vec('가속도 (m/s²)','Force',[0,1,0])},'Constant or animated acceleration in world directions.'),
    drag:module('저항','Drag',{drag:num('세기','Drag',1,0,1000)},'Loses speed exponentially per second.'),
    curlNoise:module('소용돌이 흐름','Curl noise',{strength:num('세기 (m/s²)','Strength',2),frequency:num('무늬 촘촘함','Frequency',1,0,1000),scroll:num('흐르는 속도','Scroll',.3)},'Swirling divergence-free turbulence.'),
    vortex:module('회오리','Vortex',{strength:num('도는 힘 (m/s²)','Strength',5),pull:num('안으로 당김 (m/s²)','Pull',0),axis:vec('축','Axis',[0,1,0]),center:vec('중심 (이펙트 기준)','Center',[0,0,0])},'Spins particles around an axis through the effect; pull draws them inward.'),
    attractor:module('끌어당김','Attractor',{strength:num('세기 (m/s²)','Strength',10),radius:num('범위 (m)','Radius',5,.001),center:vec('위치 (이펙트 기준)','Center',[0,1,0])},'Pulls towards a point, fading out at radius. Negative pushes away.'),
    wind:module('바람','Wind',{amount:num('따라가는 정도','Amount',1,0,1000)},'Follows the wind of the scene.'),
    limitSpeed:module('최고 속도','Limit speed',{speed:num('최고 속도 (m/s)','Speed',10,0)},'Clamps speed.'),
    collision:module('충돌','Collision',{with:pick('대상','With','scene',{scene:['콜라이더','Scene colliders'],depth:['화면에 보이는 면','Visible depth'],plane:['바닥면','Plane']}),bounce:num('튀는 정도','Bounce',.4,0,1),friction:num('마찰','Friction',.2,0,1),radius:num('크기 배율','Radius scale',1,0,10),height:num('바닥 높이 (이펙트 기준)','Plane height',0),then:pick('부딪히면','Then','bounce',{bounce:['튕기기','Bounce'],stick:['달라붙기','Stick'],kill:['사라지기','Kill']})},'scene: the nearest 64 box, sphere, capsule and plane colliders. depth: whatever the camera drew, including terrain and models. plane: a floor.'),
    killVolume:module('영역에서 없애기','Kill volume',{shape:pick('모양','Shape','box',{box:['상자','Box'],sphere:['구','Sphere']}),size:vec('크기 (m)','Size',[10,10,10]),center:vec('중심 (이펙트 기준)','Center',[0,0,0]),where:pick('없앨 곳','Where','outside',{outside:['바깥','Outside'],inside:['안쪽','Inside']})},'Removes particles outside or inside a box or sphere (x of size is its diameter).'),
    kill:module('조건으로 없애기','Kill when',{when:num('0보다 크면 없앰','When',0)},'Removes the particle when the value is above 0.'),
    colorOverLife:module('색 변화','Color over life',{color:col('곱할 색','Color',{gradient:[[0,[1,1,1,1]],[1,[1,1,1,0]]]})},'Multiplies the starting colour, usually by a gradient over life.'),
    sizeOverLife:module('크기 변화','Size over life',{size:num('곱할 크기','Size',{curve:[[0,1],[1,0]]})},'Multiplies the starting size, usually by a curve over life.'),
  },
  output:{
    sprite:module('스프라이트','Sprite',{texture:file('텍스처 (비우면 모양)','Texture','texture'),shape:pick('모양','Shape','soft',{soft:['부드러운 점','Soft'],disc:['원','Disc'],spark:['불티','Spark'],ring:['고리','Ring'],smoke:['연기','Smoke'],flame:['불꽃','Flame'],star:['별빛','Star'],square:['네모','Square']}),blend:pick('섞기','Blend','alpha',blends),facing:pick('방향','Facing','camera',{camera:['카메라','Camera'],velocity:['움직이는 쪽으로 늘이기','Along velocity'],upright:['세워서','Upright'],flat:['바닥에 눕혀서','Flat']}),columns:count('시트 가로 칸','Columns',1,1,64),rows:count('시트 세로 칸','Rows',1,1,64),cycles:num('수명 동안 재생 횟수','Cycles',1,0,1000),blendFrames:flag('프레임 섞기','Blend frames',true),softness:num('부드러운 가장자리 (m)','Softness',0,0,100),stretch:num('속도만큼 늘이기 (초)','Stretch',.05,0,10),aspect:num('가로 비율','Aspect',1,.001,100),brightness:num('밝기','Brightness',1,0,10000),opacity:num('가리는 정도','Occlusion',1,0,1),lit:flag('빛 받기','Lit',false),sort:flag('먼 것부터 그리기','Sort',true)},'Camera-facing quad with a texture (flipbook of columns x rows) or a built-in shape. facing velocity makes streaks. softness fades where it meets geometry. premultiplied mixes glow (occlusion 0) and smoke (occlusion 1).'),
    ribbon:module('리본','Ribbon',{texture:file('텍스처','Texture','texture'),blend:pick('섞기','Blend','additive',blends),width:num('폭 배율','Width',1,0,1000),tiling:num('텍스처 반복','Tiling',1,-1000,1000),brightness:num('밝기','Brightness',1,0,10000),opacity:num('가리는 정도','Occlusion',1,0,1),softness:num('부드러운 가장자리 (m)','Softness',0,0,100)},'One strip through the particles in birth order. Not for emitters spawned by events.'),
    mesh:module('메시','Mesh',{mesh:file('메시 (비우면 기본 모양)','Mesh','model'),primitive:pick('기본 모양','Primitive','cube',{cube:['상자','Cube'],sphere:['구','Sphere'],shard:['파편','Shard'],leaf:['잎','Leaf']}),texture:file('텍스처','Texture','texture'),scale:vec('크기 배율','Scale',[1,1,1]),orient:pick('방향','Orient','random',{random:['제각각 돌기','Tumble'],velocity:['움직이는 쪽','Along velocity'],spin:['세워서 돌기','Spin upright']}),lit:flag('빛 받기','Lit',true),brightness:num('밝기','Brightness',1,0,10000),blend:pick('섞기','Blend','opaque',{opaque:['불투명','Opaque'],alpha:blends.alpha,additive:blends.additive})},'Draws a model asset or built-in shape per particle, one metre times particle size.'),
    light:module('조명','Light',{intensity:num('밝기','Intensity',5,0,100000),range:num('닿는 거리 (m)','Range',5,.01,1000),max:count('최대 개수','Max lights',4,1,8)},'Real point lights on a few of the particles, coloured by them. A few frames late, so for glow, not for fast bullets.',{single:true}),
  },
};

// Expression nodes. args: pins every node of this kind has; out: dimensions (0 = widest input). code/run get compiled inputs.
const wide=(ko,en,args,code,run,extra)=>({ko,en,args,out:0,code,run,...extra});
const f=(value=0)=>({type:'any',value});
const each=fn=>(...xs)=>{const n=Math.max(...xs.map(x=>x.length));return Array.from({length:n},(_,i)=>fn(...xs.map(x=>x.length===1?x[0]:x[i]??0)));};
const attribute=(ko,en,code,out=1)=>({ko,en,args:{},out,code:()=>code,gpu:true});
export const nodeCatalog={
  number:{ko:'숫자',en:'Number',args:{value:num('값','Value',1)},out:1,code:a=>a.value,run:a=>a.value},
  vector:{ko:'벡터',en:'Vector',args:{value:vec('값','Value',[0,1,0])},out:3,code:a=>a.value,run:a=>a.value},
  color:{ko:'색',en:'Color',args:{value:col('값','Value',[1,1,1,1])},out:4,code:a=>a.value,run:a=>a.value},
  parameter:{ko:'매개변수',en:'Parameter',args:{name:{ko:'이름',en:'Name',type:'parameter',value:''}},out:1},
  age:attribute('나이 (초)','Age','p.age'),life:attribute('수명 진행 (0-1)','Life','life'),lifetime:attribute('수명 (초)','Lifetime','p.lifetime'),
  position:attribute('위치','Position','p.position',3),velocity:attribute('속도','Velocity','p.velocity',3),speed:attribute('속력','Speed','length(p.velocity)'),size:attribute('크기','Size','p.size'),
  spawnFraction:attribute('생성 순서 (0-1)','Spawn fraction','p.fraction'),
  time:{ko:'이펙트 시간 (초)',en:'Time',args:{},out:1,code:()=>'TIME',run:(_,c)=>[c.time||0]},
  random:{ko:'무작위',en:'Random',args:{min:f(0),max:f(1)},out:0,code:(a,c)=>`lerp(${a.min},${a.max},${c.dim===1?`rnd(p.seed,${c.salt}u)`:c.dim===4?`float4(rnd3(p.seed,${c.salt}u),rnd(p.seed,${c.salt+3}u))`:`rnd3(p.seed,${c.salt}u)`})`,run:(a,c)=>each((x,y,r)=>x+(y-x)*r)(a.min,a.max,Array.from({length:c.dim},(_,i)=>random(c.seed,c.salt+i)))},
  curve:{ko:'곡선',en:'Curve',args:{x:num('입력','X',{node:'life'}),keys:{ko:'점',en:'Keys',type:'keys',value:[[0,0],[1,1]]}},out:1},
  gradient:{ko:'색 띠',en:'Gradient',args:{x:num('입력','X',{node:'life'}),keys:{ko:'색점',en:'Keys',type:'colorKeys',value:[[0,[1,1,1,1]],[1,[1,1,1,0]]]}},out:4},
  noise:{ko:'노이즈 (-1~1)',en:'Noise',args:{at:vec('위치','At',{node:'position'}),frequency:num('촘촘함','Frequency',1)},out:3,code:a=>`noise3(${a.at}*${a.frequency})`,gpu:true},
  add:wide('더하기','Add',{a:f(),b:f()},a=>`(${a.a}+${a.b})`,each((a,b)=>a+b)),subtract:wide('빼기','Subtract',{a:f(),b:f()},a=>`(${a.a}-${a.b})`,each((a,b)=>a-b)),
  multiply:wide('곱하기','Multiply',{a:f(1),b:f(1)},a=>`(${a.a}*${a.b})`,each((a,b)=>a*b)),divide:wide('나누기','Divide',{a:f(1),b:f(1)},a=>`(${a.a}/${a.b})`,each((a,b)=>a/b)),
  minimum:wide('작은 값','Minimum',{a:f(),b:f()},a=>`min(${a.a},${a.b})`,each(Math.min)),maximum:wide('큰 값','Maximum',{a:f(),b:f()},a=>`max(${a.a},${a.b})`,each(Math.max)),
  clamp:wide('범위 제한','Clamp',{x:f(),min:f(0),max:f(1)},a=>`clamp(${a.x},${a.min},${a.max})`,each((x,a,b)=>Math.min(b,Math.max(a,x)))),mix:wide('섞기','Mix',{a:f(0),b:f(1),t:f(.5)},a=>`lerp(${a.a},${a.b},${a.t})`,each((a,b,t)=>a+(b-a)*t)),
  absolute:wide('절댓값','Absolute',{x:f()},a=>`abs(${a.x})`,each(Math.abs)),sine:wide('사인','Sine',{x:f()},a=>`sin(${a.x})`,each(Math.sin)),cosine:wide('코사인','Cosine',{x:f()},a=>`cos(${a.x})`,each(Math.cos)),
  power:wide('거듭제곱','Power',{x:f(1),exponent:f(2)},a=>`pow(max(0,${a.x}),${a.exponent})`,each((x,y)=>Math.max(0,x)**y)),floor:wide('내림','Floor',{x:f()},a=>`floor(${a.x})`,each(Math.floor)),fraction:wide('소수 부분','Fraction',{x:f()},a=>`frac(${a.x})`,each(x=>x-Math.floor(x))),
  smoothstep:wide('부드러운 경계','Smoothstep',{min:f(0),max:f(1),x:f()},a=>`smoothstep(${a.min},${a.max},${a.x})`,each((a,b,x)=>{x=Math.min(1,Math.max(0,(x-a)/(b-a)));return x*x*(3-2*x);})),greater:wide('더 큰지 (1 또는 0)','Greater',{a:f(),b:f()},a=>`step(${a.b}+1e-9,${a.a})`,each((a,b)=>a>b?1:0)),
  opacity:{ko:'투명도 곱하기',en:'Opacity',args:{color:col('색','Color',[1,1,1,1]),amount:num('비율','Amount',1)},out:4,code:a=>`(${a.color}*float4(1,1,1,${a.amount}))`,run:a=>[...a.color.slice(0,3),a.color[3]*a.amount[0]]},
  length:{ko:'길이',en:'Length',args:{vector:vec('벡터','Vector',[0,1,0])},out:1,code:a=>`length(${a.vector})`,run:a=>[Math.hypot(...a.vector)]},normalize:{ko:'단위 벡터',en:'Normalize',args:{vector:vec('벡터','Vector',[0,1,0])},out:3,code:a=>`unit(${a.vector})`,run:a=>{const l=Math.hypot(...a.vector);return l>1e-6?a.vector.map(x=>x/l):[0,1,0];}},
  dot:{ko:'내적',en:'Dot',args:{a:vec('A','A',[0,1,0]),b:vec('B','B',[0,1,0])},out:1,code:a=>`dot(${a.a},${a.b})`,run:a=>[a.a.reduce((s,x,i)=>s+x*a.b[i],0)]},cross:{ko:'외적',en:'Cross',args:{a:vec('A','A',[0,1,0]),b:vec('B','B',[1,0,0])},out:3,code:a=>`cross(${a.a},${a.b})`,run:({a,b})=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]},
  combine:{ko:'벡터 만들기',en:'Combine',args:{x:num('X','X',0),y:num('Y','Y',0),z:num('Z','Z',0)},out:3,code:a=>`float3(${a.x},${a.y},${a.z})`,run:a=>[a.x[0],a.y[0],a.z[0]]},component:{ko:'성분',en:'Component',args:{vector:vec('벡터','Vector',[0,1,0]),axis:pick('축','Axis','y',{x:['X','X'],y:['Y','Y'],z:['Z','Z']})},out:1,code:a=>`${a.vector}.${a.axis}`,run:a=>[a.vector['xyz'.indexOf(a.axis)]]},
};
for(const spec of Object.values(nodeCatalog))for(const [key,pin] of Object.entries(spec.args))if(!pin.ko)Object.assign(pin,{ko:{min:'최소',max:'최대',exponent:'지수',t:'비율',x:'X'}[key]||key.toUpperCase(),en:key.length===1?key.toUpperCase():key[0].toUpperCase()+key.slice(1),min:-1e9,max:1e9});
// Attributes and time are written directly as {node:'life'}: they need no node of their own.
const isAttribute=op=>!!nodeCatalog[op]&&!Object.keys(nodeCatalog[op].args).length;
const own=(object,key)=>Object.prototype.hasOwnProperty.call(object,key);

// The random numbers of the shader (rnd in vfx-shader.js).
const mixBits=a=>{a=(a^a>>>16)>>>0;a=Math.imul(a,0x7feb352d)>>>0;a=(a^a>>>15)>>>0;a=Math.imul(a,0x846ca68b)>>>0;return (a^a>>>16)>>>0;};
export const random=(seed,salt)=>(mixBits((seed^Math.imul(salt,0x9e3779b9))>>>0)>>>8)/16777216;
export const particleSeed=(emitterSeed,id)=>mixBits((emitterSeed+Math.imul(id,0x9e3779b1))>>>0);
export const hashText=text=>{let h=2166136261;for(let i=0;i<text.length;i++)h=Math.imul(h^text.charCodeAt(i),16777619);return h>>>0;};
const saltOf=(...parts)=>hashText(parts.join('/'))%0xf00000;

const sizeOf={number:1,vector:3,color:4},finite=v=>typeof v==='number'&&Number.isFinite(v),plain=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const linear=c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4,round=v=>Math.round(v*1e5)/1e5;
export const hexColor=text=>{const m=/^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(text);return m?[0,2,4].map(i=>round(linear(parseInt(m[1].slice(i,i+2),16)/255))).concat(m[2]?round(parseInt(m[2],16)/255):1):null;};
const names=object=>Object.keys(object).join(', ');

export function createEffect(name='새 이펙트'){return normalizeEffect({name,emitters:[{name:'Sparks',spawn:[{type:'rate',rate:40}],initialize:[{type:'lifetime',lifetime:{random:[.8,1.6]}},{type:'shape',shape:'cone',radius:.1,angle:18,speed:{random:[2,3.5]}},{type:'size',size:{random:[.05,.1]}},{type:'color',color:[4,1.6,.4,1]}],update:[{type:'gravity',scale:.4},{type:'colorOverLife'},{type:'sizeOverLife'}],output:[{type:'sprite',blend:'additive'}]}]}).data;}

// Reads a hand-written or AI-written effect: fills in ids, turns nested {op:..} expressions into nodes and colours into linear
// values, and lists everything that is wrong as {at,message}. data is usable only when there are no errors.
export function normalizeEffect(source){
  const errors=[],fail=(at,message)=>{if(errors.length<40)errors.push({at,message});},out={version:1,name:'',duration:2,loop:true,prewarm:0,parameters:[],emitters:[]};
  if(!plain(source)){fail('','이펙트는 {name, emitters:[...]} 모양의 객체로 적어 주세요.');return {data:out,errors};}
  for(const key of Object.keys(source))if(!own(out,key))fail(key,'이펙트에 없는 항목이에요. 쓸 수 있는 항목: '+names(out));
  if(source.version!==undefined&&source.version!==1)fail('version','이 엔진이 읽을 수 있는 이펙트 버전은 1이에요.');
  out.name=typeof source.name==='string'?source.name.slice(0,120):'';
  const scalar=(from,key,at,fallback,min,max)=>{const v=from[key]===undefined?fallback:from[key];if(!finite(v)||v<min||v>max){fail(at,`${min}–${max} 사이 숫자로 적어 주세요.`);return fallback;}return v;};
  out.duration=scalar(source,'duration','duration',2,.05,600);out.prewarm=scalar(source,'prewarm','prewarm',0,0,60);out.loop=source.loop===undefined?true:source.loop===true;if(source.loop!==undefined&&typeof source.loop!=='boolean')fail('loop','true 또는 false로 적어 주세요.');
  const literal=(type,value,at,min=-1e9,max=1e9)=>{
    if(type==='color'&&typeof value==='string'){const c=hexColor(value);if(!c)fail(at,'색은 "#ff8800" 또는 [빨강,초록,파랑,불투명도]로 적어 주세요.');return c||[1,1,1,1];}
    if(type==='number'){if(!finite(value)||value<min||value>max){fail(at,`${min}–${max} 사이 숫자나 {random}, {curve}, {param}, {node}로 적어 주세요.`);return 0;}return value;}
    if(type==='color'&&Array.isArray(value)&&value.length===3)value=[...value,1];
    const n=sizeOf[type];if(!Array.isArray(value)||value.length!==n||!value.every(v=>finite(v)&&Math.abs(v)<=1e6)){fail(at,type==='color'?'색은 "#ff8800" 또는 0 이상 숫자 [빨강,초록,파랑,불투명도]로 적어 주세요.':'숫자 세 개 [x,y,z]로 적어 주세요.');return type==='color'?[1,1,1,1]:[0,0,0];}return [...value];};
  const keyList=(type,value,at,min,max)=>{if(!Array.isArray(value)||!value.length||value.length>32||!value.every(k=>Array.isArray(k)&&k.length===2&&finite(k[0]))){fail(at,'[[위치, 값], ...] 1–32개로 적어 주세요. 위치는 0–1이에요.');return type==='color'?[[0,[1,1,1,1]]]:[[0,1]];}
    return value.map((k,i)=>[k[0],literal(type,k[1],at+'['+i+']',min,max)]).sort((a,b)=>a[0]-b[0]);};
  if(source.parameters!==undefined&&!Array.isArray(source.parameters))fail('parameters','[{name, type, value}] 목록으로 적어 주세요.');
  for(const [i,p] of (Array.isArray(source.parameters)?source.parameters:[]).entries()){const at='parameters['+i+']';
    if(!plain(p)||typeof p.name!=='string'||!p.name.trim()||p.name.length>60){fail(at,'매개변수 이름을 적어 주세요.');continue;}if(out.parameters.some(x=>x.name===p.name)){fail(at,'같은 이름의 매개변수가 있어요: '+p.name);continue;}
    const type=p.type??(Array.isArray(p.value)?p.value.length===3?'vector':'color':typeof p.value==='string'?'color':'number');if(!own(sizeOf,type)){fail(at+'.type','number, vector, color 중에서 골라 주세요.');continue;}
    out.parameters.push({name:p.name,type,value:literal(type,p.value??(type==='number'?1:type==='vector'?[0,0,0]:[1,1,1,1]),at+'.value')});}
  const parameters=new Map(out.parameters.map(p=>[p.name,p]));
  if(!Array.isArray(source.emitters)||!source.emitters.length||source.emitters.length>maxEmitters)fail('emitters',`이미터를 1–${maxEmitters}개 적어 주세요.`);
  const emitters=(Array.isArray(source.emitters)?source.emitters:[]).slice(0,maxEmitters),keys={id:'',name:'',enabled:true,space:'world',capacity:0,seed:0,spawn:[],initialize:[],update:[],output:[],nodes:[]};
  for(const [index,from] of emitters.entries()){
    const at='emitters['+index+']';if(!plain(from)){fail(at,'이미터는 객체로 적어 주세요.');continue;}
    for(const key of Object.keys(from))if(!own(keys,key))fail(at+'.'+key,'이미터에 없는 항목이에요. 쓸 수 있는 항목: '+names(keys));
    const used=new Set(),free=prefix=>{let n=1;while(used.has(prefix+n))n++;used.add(prefix+n);return prefix+n;};
    const e={...structuredClone(keys),name:typeof from.name==='string'&&from.name.trim()?from.name.slice(0,60):'Emitter '+(index+1)};e.id=typeof from.id==='string'&&/^[\w-]{1,40}$/.test(from.id)?from.id:'e'+(index+1);if(out.emitters.some(x=>x.id===e.id)){let n=index+1;while(out.emitters.some(x=>x.id==='e'+n)||emitters.some(x=>x?.id==='e'+n))n++;e.id='e'+n;}
    if(out.emitters.some(x=>x.name===e.name))fail(at+'.name','같은 이름의 이미터가 있어요: '+e.name);
    e.enabled=from.enabled!==false;e.capacity=Math.floor(scalar(from,'capacity',at+'.capacity',0,0,maxParticles));e.seed=Math.floor(scalar(from,'seed',at+'.seed',0,0,4294967295));if(from.space!==undefined&&!['world','local'].includes(from.space))fail(at+'.space','world 또는 local로 적어 주세요.');else e.space=from.space||'world';
    out.emitters.push(e);
    const place=(item,target)=>{if(finite(item.x)&&finite(item.y)){target.x=item.x;target.y=item.y;}return target;};
    const given=Array.isArray(from.nodes)?from.nodes:[];if(from.nodes!==undefined&&!Array.isArray(from.nodes))fail(at+'.nodes','노드 목록으로 적어 주세요.');
    for(const n of given)if(plain(n)&&typeof n.id==='string')used.add(n.id);for(const s of Object.keys(stages))for(const m of Array.isArray(from[s])?from[s]:[])if(typeof m?.id==='string')used.add(m.id);
    const value=(pin,v,where)=>{
      const guess=v=>pin.type!=='any'?pin.type:Array.isArray(v)?v.length===3?'vector':'color':typeof v==='string'?'color':'number';if(!plain(v))return literal(guess(v),v,where,pin.min,pin.max);
      const type=v.gradient!==undefined&&pin.type==='any'?'color':guess(Array.isArray(v.random)?v.random[0]:0),only=Object.keys(v);
      if(own(v,'op')){const id=free('n');e.nodes.push(null);const slot=e.nodes.length-1;e.nodes[slot]=readNode({id,...v},where);return {node:id};}
      if(only.length!==1||!['random','curve','gradient','param','node'].includes(only[0])){fail(where,'값은 상수, {random:[a,b]}, {curve:[[0,1],[1,0]]}, {gradient:[[0,"#fff000"],[1,"#ff000000"]]}, {param:"이름"}, {node:"id"}, {op:"multiply",a:..,b:..} 중 하나로 적어 주세요.');return structuredClone(plain(pin.value)?1:pin.value);}
      if(v.random!==undefined){if(!Array.isArray(v.random)||v.random.length!==2){fail(where,'{random:[최소, 최대]}로 적어 주세요.');return {random:[literalDefault(type),literalDefault(type)]};}return {random:v.random.map((x,i)=>literal(type,x,where+'.random['+i+']',pin.min,pin.max))};}
      if(v.curve!==undefined){if(type!=='number')fail(where,'{curve}는 숫자 값에만 써요. 색은 {gradient}를 써 주세요.');return {curve:keyList('number',v.curve,where+'.curve',pin.min,pin.max)};}
      if(v.gradient!==undefined){if(type!=='color')fail(where,'{gradient}는 색 값에만 써요.');return {gradient:keyList('color',v.gradient,where+'.gradient')};}
      if(v.param!==undefined){if(!parameters.has(v.param))fail(where,`매개변수 "${v.param}"이(가) 없어요. 있는 매개변수: ${[...parameters.keys()].join(', ')||'없음'}`);return {param:v.param};}
      if(typeof v.node!=='string'||!isAttribute(v.node)&&!given.some(n=>n?.id===v.node))fail(where,`노드 "${v.node}"이(가) 없어요. nodes의 id나 ${Object.keys(nodeCatalog).filter(isAttribute).join(', ')} 중 하나를 적어 주세요.`);return {node:v.node};};
    const literalDefault=type=>type==='number'?0:type==='vector'?[0,0,0]:[1,1,1,1];
    const setting=(pin,v,where)=>{
      if(own(sizeOf,pin.type)||pin.type==='any')return value(pin,v,where);
      if(pin.type==='option'){if(!own(pin.options,v)){fail(where,`"${v}"은(는) 고를 수 없어요. 고를 수 있는 값: ${names(pin.options)}`);return pin.value;}return v;}
      if(pin.type==='flag'){if(typeof v!=='boolean')fail(where,'true 또는 false로 적어 주세요.');return v===true;}
      if(pin.type==='count'){if(!Number.isInteger(v)||v<pin.min||v>pin.max){fail(where,`${pin.min}–${pin.max} 정수로 적어 주세요.`);return pin.value;}return v;}
      if(pin.type==='asset'){if(typeof v!=='string'||v&&(!v.startsWith('Assets/')||v.includes('..'))){fail(where,'"Assets/..." 경로로 적어 주세요.');return '';}return v;}
      if(pin.type==='keys')return keyList('number',v,where);if(pin.type==='colorKeys')return keyList('color',v,where);
      if(pin.type==='parameter'){if(!parameters.has(v))fail(where,`매개변수 "${v}"이(가) 없어요. 있는 매개변수: ${[...parameters.keys()].join(', ')||'없음'}`);return String(v);}
      return typeof v==='string'?v:'';};
    const readNode=(n,where)=>{const spec=own(nodeCatalog,n.op)&&nodeCatalog[n.op];const node={id:n.id,op:n.op};if(!spec){fail(where,`"${n.op}" 노드는 없어요. 쓸 수 있는 노드: ${names(nodeCatalog)}`);return node;}
      for(const key of Object.keys(n))if(!['id','op','x','y','inputs'].includes(key)&&!own(spec.args,key))fail(where+'.'+key,`${n.op} 노드에 없는 입력이에요. 입력: ${names(spec.args)||'없음'}`);
      const inputs=plain(n.inputs)?n.inputs:n;node.inputs={};for(const [key,pin] of Object.entries(spec.args))node.inputs[key]=own(inputs,key)&&inputs[key]!==undefined?setting(pin,inputs[key],where+'.'+key):structuredClone(pin.value);
      if(plain(n.inputs)){place(n,node);for(const key of Object.keys(n.inputs))if(!own(spec.args,key))fail(where+'.inputs.'+key,`${n.op} 노드에 없는 입력이에요. 입력: ${names(spec.args)||'없음'}`);}return node;};
    for(const [i,n] of given.entries()){const where=at+'.nodes['+i+']';if(!plain(n)||typeof n.id!=='string'||!/^[\w-]{1,40}$/.test(n.id)){fail(where,'노드에는 id와 op가 필요해요.');continue;}if(e.nodes.some(x=>x?.id===n.id)||isAttribute(n.id)){fail(where,'이미 쓰는 노드 id예요: '+n.id);continue;}const slot=e.nodes.length;e.nodes.push(null);e.nodes[slot]=readNode(n,where);}
    for(const [stage,catalog] of Object.entries(moduleCatalog)){
      if(from[stage]===undefined)continue;if(!Array.isArray(from[stage])||from[stage].length>32){fail(at+'.'+stage,'모듈 목록(최대 32개)으로 적어 주세요.');continue;}
      for(const [i,m] of from[stage].entries()){const where=at+'.'+stage+'['+i+']';if(!plain(m)||!own(catalog,m.type)){const home=Object.keys(moduleCatalog).find(s=>own(moduleCatalog[s],m?.type));fail(where,home?`"${m.type}" 모듈은 ${home} 단계에 넣어 주세요.`:`"${m?.type}" 모듈은 없어요. ${stage} 단계의 모듈: ${names(catalog)}`);continue;}
        const spec=catalog[m.type],o={id:'',type:m.type};o.id=typeof m.id==='string'&&/^[\w-]{1,40}$/.test(m.id)&&!e[stage].concat(...Object.keys(stages).map(s=>e[s])).some(x=>x.id===m.id)?m.id:free('m');if(m.enabled===false)o.enabled=false;place(m,o);
        for(const key of Object.keys(m))if(!['id','type','enabled','x','y'].includes(key)&&!own(spec.pins,key))fail(where+'.'+key,`${m.type} 모듈에 없는 항목이에요. 항목: ${names(spec.pins)}`);
        for(const [key,pin] of Object.entries(spec.pins))o[key]=own(m,key)&&m[key]!==undefined?setting(pin,m[key],where+'.'+key):structuredClone(pin.value);
        if(spec.single&&e[stage].some(x=>x.type===m.type))fail(where,`${m.type} 모듈은 이미터에 하나만 넣어 주세요.`);e[stage].push(o);}
    }
    e.nodes=e.nodes.filter(Boolean);
  }
  for(const [i,e] of out.emitters.entries())for(const [k,m] of e.spawn.entries())if(m.type==='event'){const parent=out.emitters.find(x=>x.id===m.from||x.name===m.from),where=`emitters[${i}].spawn[${k}].from`;if(!parent||parent===e)fail(where,`사건을 낼 다른 이미터 이름을 적어 주세요: ${out.emitters.filter(x=>x!==e).map(x=>x.name).join(', ')||'없음'}`);else m.from=parent.id;}
  if(!errors.length)for(const [i,e] of out.emitters.entries()){
    const at='emitters['+i+']';if(e.spawn.filter(m=>m.type==='event'&&m.enabled!==false).length>1)fail(at+'.spawn','다른 이미터의 사건은 하나만 받을 수 있어요. 사건마다 이미터를 나눠 주세요.');
    if(e.output.some(m=>m.type==='ribbon'&&m.enabled!==false)&&e.spawn.some(m=>m.type==='event'&&m.enabled!==false))fail(at+'.output','리본은 다른 이미터의 사건으로 생기는 이미터에 쓸 수 없어요. 스프라이트를 써 주세요.');
    const seen=new Set([e.id]);let up=e;while((up=out.emitters.find(x=>x.id===up.spawn.find(m=>m.type==='event')?.from)))if(seen.has(up.id)){fail(at+'.spawn','이미터끼리 서로를 만들고 있어요. 한쪽 사건을 빼 주세요.');break;}else seen.add(up.id);
  }
  if(!errors.length)try{compileEffect(out,true);}catch(error){if(!error.at)throw error;fail(error.at,error.message);}
  return {data:out,errors};
}
export const effectErrorText=errors=>errors.map(e=>(e.at?e.at+': ':'')+e.message).join('\n');
export const effectError=data=>{const {errors}=normalizeEffect(data);return errors.length?effectErrorText(errors):'';};

// One value of the graph as shader code and, where it needs no GPU, as a function of (particle seed, parameters, time).
class Scope {
  constructor(emitter,effect,values,at){this.emitter=emitter;this.effect=effect;this.values=values;this.at=at;this.lines=[];this.done=new Map();this.stack=[];}
  fail(message){throw Object.assign(Error(message),{at:this.at});}
  slot(data){const key=JSON.stringify(data),found=this.values.keys.get(key);if(found!==undefined)return found;const at=this.values.list.length;for(const row of Array.isArray(data)?data:[data])this.values.list.push(row);this.values.keys.set(key,at);return at;}
  constant(value){const v=Array.isArray(value)?value:[value],at=this.slot([[...v,0,0,0].slice(0,4)]);return {dim:v.length,code:`v[${at}]`+['','.x','.xy','.xyz',''][v.length],run:()=>v};}
  parameter(name){const p=this.effect.parameters.find(p=>p.name===name),dim=sizeOf[p.type],at=this.slot({param:name});return {dim,code:`v[${at}]`+['','.x','','.xyz',''][dim],run:c=>{const v=c.parameters?.[name]??p.value;return Array.isArray(v)?v:[v];}};}
  cast(a,dim){if(dim===0||a.dim===dim)return a;const code=dim===1?`(${a.code}).x`:a.dim===1?`((float${dim})${a.code})`:dim===3?`(${a.code}).xyz`:`float4(${a.code},1)`;
    return {dim,code,run:a.run&&(c=>{const v=a.run(c);return dim===1?[v[0]]:v.length===1?Array(dim).fill(v[0]):dim===3?v.slice(0,3):[...v,1];})};}
  curve(keys,x){const at=this.slot(keys.map(k=>[k[0],k[1],0,0]));return {dim:1,code:`curve(${at}u,${keys.length}u,${x.code})`,run:x.run&&(c=>[sampleCurve(keys,x.run(c)[0])])};}
  gradient(keys,x){const at=this.slot(keys.flatMap(k=>[[k[0],0,0,0],k[1]]));return {dim:4,code:`gradient(${at}u,${keys.length}u,${x.code})`,run:x.run&&(c=>sampleGradient(keys,x.run(c)[0]))};}
  // pin type 'any' keeps the width of the value.
  value(v,type,salt){
    const dim=type==='any'?0:sizeOf[type];if(!plain(v))return this.cast(this.constant(v),dim);
    if(v.random){const [a,b]=v.random.map(x=>this.constant(x)),n=a.dim,mix=n===3?`rnd3(p.seed,${salt}u)`:`rnd(p.seed,${salt}u)`;return this.cast({dim:n,code:`lerp(${a.code},${b.code},${mix})`,run:c=>{const x=a.run(),y=b.run();return x.map((q,i)=>q+(y[i]-q)*random(c.seed,salt+(n===3?i:0)));},random:v.random},dim);}
    if(v.curve)return this.cast(this.curve(v.curve,this.attribute('life')),dim);if(v.gradient)return this.cast(this.gradient(v.gradient,this.attribute('life')),dim);
    if(v.param!==undefined)return this.cast(this.parameter(v.param),dim);
    return this.cast(isAttribute(v.node)?this.attribute(v.node):this.node(v.node),dim);}
  attribute(op){const spec=nodeCatalog[op];return {dim:spec.out,code:spec.code(),run:op==='life'?c=>{if(c.life===undefined)this.fail('여기에는 수명에 따라 바뀌는 값을 쓸 수 없어요. 상수나 {random}으로 적어 주세요.');return [c.life];}:spec.run&&(c=>spec.run({},c))};}
  node(id){
    if(this.done.has(id))return this.done.get(id);const node=this.emitter.nodes.find(n=>n.id===id);if(!node)this.fail('노드가 없어요: '+id);if(this.stack.includes(id))this.fail('노드가 돌고 돌아 자기 자신에게 이어졌어요: '+[...this.stack,id].join(' → '));this.stack.push(id);
    if(isAttribute(node.op)){this.stack.pop();return this.attribute(node.op);}const spec=nodeCatalog[node.op],salt=saltOf(this.emitter.id,id),args={},code={};let out;
    for(const [key,pin] of Object.entries(spec.args)){const v=node.inputs[key];if(own(sizeOf,pin.type)||pin.type==='any'){args[key]=this.value(v,pin.type,saltOf(this.emitter.id,id,key));}else args[key]=v;}
    if(node.op==='parameter')out=this.parameter(node.inputs.name);else if(node.op==='curve')out=this.curve(node.inputs.keys,args.x);else if(node.op==='gradient')out=this.gradient(node.inputs.keys,args.x);
    else{const values=Object.values(args).filter(a=>a?.code),dim=spec.out||Math.max(1,...values.map(a=>a.dim));if(!spec.out)for(const key of Object.keys(args))args[key]=this.cast(args[key],dim);for(const [key,a] of Object.entries(args))code[key]=a?.code??a;
      const pure=spec.run&&values.every(a=>a.run);out={dim,code:spec.code(code,{dim,salt}),run:pure&&(c=>{const input=Object.fromEntries(Object.entries(args).map(([key,a])=>[key,a?.run?a.run(c):a]));return node.op==='random'||spec.out?spec.run(input,{...c,dim,salt}):spec.run(...Object.values(input));})};}
    const name='n_'+id.replace(/\W/g,'_')+'_'+this.lines.length;this.lines.push(`float${out.dim>1?out.dim:''} ${name}=${out.code};`);out={...out,code:name};this.stack.pop();this.done.set(id,out);return out;}
}
export function sampleCurve(keys,x){let a=keys[0];if(x<=a[0])return a[1];for(const b of keys.slice(1)){if(x<=b[0])return a[1]+(b[1]-a[1])*(x-a[0])/Math.max(1e-6,b[0]-a[0]);a=b;}return a[1];}
export function sampleGradient(keys,x){let a=keys[0];if(x<=a[0])return a[1];for(const b of keys.slice(1)){if(x<=b[0]){const t=(x-a[0])/Math.max(1e-6,b[0]-a[0]);return a[1].map((v,i)=>v+(b[1][i]-v)*t);}a=b;}return a[1];}

const shapeCode={
  point:()=>'dir=unit(h*2-1);',
  sphere:a=>`{float z=h.x*2-1,t=h.y*6.2831853;dir=float3(sqrt(saturate(1-z*z))*float2(cos(t),sin(t)),z).xzy;at=dir*${a.radius}*pow(lerp(pow(1-saturate(${a.thickness}),3),1,h.z),1.0/3);}`,
  hemisphere:a=>`{float z=h.x,t=h.y*6.2831853;dir=float3(sqrt(saturate(1-z*z))*float2(cos(t),sin(t)),z).xzy;at=dir*${a.radius}*pow(lerp(pow(1-saturate(${a.thickness}),3),1,h.z),1.0/3);}`,
  box:a=>`dir=float3(0,1,0);at=(h-.5)*${a.size};`,
  cone:a=>`{float r=sqrt(lerp(pow(1-saturate(${a.thickness}),2),1,h.x)),t=h.y*6.2831853,s=radians(${a.angle})*r;float2 q=float2(cos(t),sin(t));at=float3(q.x*r,0,q.y*r)*${a.radius};dir=float3(q.x*sin(s),cos(s),q.y*sin(s));}`,
  circle:a=>`{float r=sqrt(lerp(pow(1-saturate(${a.thickness}),2),1,h.x)),t=h.y*6.2831853;dir=float3(cos(t),0,sin(t));at=dir*r*${a.radius};}`,
  ring:a=>`{float t=h.y*6.2831853;dir=float3(cos(t),0,sin(t));at=dir*${a.radius};}`,
  line:a=>`dir=float3(0,1,0);at=(h.x-.5)*${a.size};`,
};
const moduleCode={
  lifetime:a=>`p.lifetime=clamp(${a.lifetime},.001,${maxLife});`,
  shape:(a,m,c)=>`{float3 h=rnd3(p.seed,${c.salt}u),at=0;${shapeCode[m.shape](a)}p.position+=at+${a.offset};p.velocity+=dir*${a.speed};}`,
  meshSurface:a=>`if(extra.x>0){Surface s=surface[min(uint(rnd(p.seed,0xfffff7u)*extra.x),extra.x-1)];float4x4 bone=bones[s.joints.x]*s.weights.x+bones[s.joints.y]*s.weights.y+bones[s.joints.z]*s.weights.z+bones[s.joints.w]*s.weights.w;dir=unit(mul((float3x3)bone,s.normal.xyz));p.position+=mul(bone,float4(s.position.xyz,1)).xyz+dir*${a.offset};p.velocity+=dir*${a.speed};}`,
  velocity:a=>`p.velocity+=${a.velocity};`,size:a=>`p.baseSize=max(0,${a.size});p.size=p.baseSize;`,color:a=>`p.base*=${a.color};`,rotation:a=>`p.rotation=radians(${a.angle});p.spin=radians(${a.spin});`,
  inheritVelocity:a=>`carried+=(born?e.velocity:DT>0?(to.xyz-from.xyz)/DT:(float3)0)*${a.amount};`,inheritColor:a=>`if(born)p.base*=lerp((float4)1,e.color,${a.amount});`,
  gravity:a=>`accel.y-=9.81*${a.scale};`,force:a=>`accel+=${a.force};`,drag:a=>`damping+=max(0,${a.drag});`,
  curlNoise:a=>`accel+=curl(p.position*${a.frequency}+float3(0,-TIME*${a.scroll},0))*${a.strength};`,
  vortex:a=>`{float3 axis=unit(${a.axis}),q=p.position-to.xyz-${a.center};q-=axis*dot(q,axis);float d=length(q);if(d>1e-4){q/=d;accel+=(cross(axis,q)*${a.strength}-q*${a.pull})*saturate(d*4);}}`,
  attractor:a=>`{float3 q=to.xyz+${a.center}-p.position;float d=length(q);if(d>1e-4)accel+=q/d*${a.strength}*saturate(1-d/${a.radius})*saturate(d*4);}`,
  wind:a=>`accel+=(wind.xyz-p.velocity)*${a.amount};`,
  limitSpeed:a=>`{float s=length(p.velocity),top=max(0,${a.speed});if(s>top)p.velocity*=top/s;}`,
  collision:(a,m,c)=>`if(!stuck){float r=p.baseSize*.5*${a.radius};float3 n;bool hit=false;${m.with==='scene'?'hit=hitColliders(start,p.position,r,n);':m.with==='depth'?'hit=hitDepth(p.position,r,n);':`n=float3(0,1,0);{float ground=to.y+${a.height}+r;if(p.position.y<ground){p.position.y=ground;hit=true;}}`}
        if(hit){float into=dot(p.velocity,n);if(into<0){${c.collisionEvents?`if(into<-.3){uint k;InterlockedAdd(counters[3],1,k);if(k<EVENTS){Event e;e.position=p.position;e.velocity=p.velocity-n*into*(1+${a.bounce});e.seed=mixBits(p.seed^(++p.hits*0x9e3779b9u));e.kind=2;e.color=p.color;events[EVENTS+k]=e;}}`:''}p.velocity=(p.velocity-n*into)*(1-${a.friction})-n*(into<-.25?into*${a.bounce}:0);p.spin*=1-${a.friction};}${m.then==='stick'?'p.flags|=2u;p.velocity=0;p.spin=0;':m.then==='kill'?'kill=true;':''}}}`,
  killVolume:(a,m)=>`{float3 q=p.position-to.xyz-${a.center};bool inside=${m.shape==='box'?`all(abs(q)<=${a.size}*.5)`:`length(q)<=${a.size}.x*.5`};if(${m.where==='outside'?'!':''}inside)kill=true;}`,
  kill:a=>`if(${a.when}>0)kill=true;`,colorOverLife:a=>`p.color*=${a.color};`,sizeOverLife:a=>`p.size*=max(0,${a.size});`,
};
const phase={gravity:0,force:0,drag:0,curlNoise:0,vortex:0,attractor:0,wind:0,limitSpeed:1,collision:1,killVolume:1,kill:1,colorOverLife:2,sizeOverLife:2};
const integrate='if(!stuck){p.position+=p.velocity*dt+accel*(.5*dt*dt);p.velocity=(p.velocity+accel*dt)*exp(-damping*dt);}p.rotation+=p.spin*dt;';

// Everything the runtime and the renderer need. Emitters come parents first. Constants, curves, colours and parameters live in
// `values`, so changing them never compiles a shader again.
export function compileEffect(effect,check=false){
  const on=list=>list.filter(m=>m.enabled!==false),active=effect.emitters.filter(e=>e.enabled!==false),order=[],visit=e=>{if(!e||order.includes(e))return;visit(active.find(x=>x.id===on(e.spawn).find(m=>m.type==='event')?.from));order.push(e);};active.forEach(visit);
  const listeners=(e,kind)=>active.some(x=>on(x.spawn).some(m=>m.type==='event'&&m.from===e.id&&m.on===kind));
  return {name:effect.name,duration:effect.duration,loop:effect.loop,prewarm:effect.prewarm,parameters:effect.parameters,emitters:order.map(e=>{
    const values={list:[],keys:new Map()},path='emitters['+effect.emitters.indexOf(e)+']';
    const compile=(m,stage,extra={})=>{const spec=moduleCatalog[stage][m.type],at=path+'.'+stage+'['+e[stage].indexOf(m)+']',scope=new Scope(e,effect,values,at),args={},runs={};
      for(const [key,pin] of Object.entries(spec.pins))if(own(sizeOf,pin.type)){scope.at=at+'.'+key;const v=scope.value(m[key],pin.type,saltOf(e.id,m.id,key));args[key]=v.code;runs[key]=v;}
      return {args,runs,lines:scope.lines,code:moduleCode[m.type]?'{'+scope.lines.join('')+moduleCode[m.type](args,m,{salt:saltOf(e.id,m.id,'shape'),...extra})+'}':'',at};};
    const exact=(item,key,why)=>{const v=item.runs[key];if(!v.run)throw Object.assign(Error(why),{at:item.at+'.'+key});return v.run;};
    const update=on(e.update).map(m=>[phase[m.type],compile(m,'update',{collisionEvents:listeners(e,'collision')}).code]),collides=on(e.update).filter(m=>m.type==='collision').map(m=>m.with);
    const initialize=on(e.initialize).map(m=>[m,compile(m,'initialize')]),lifetime=initialize.filter(([m])=>m.type==='lifetime').at(-1)?.[1];
    const life=lifetime?exact(lifetime,'lifetime','수명에는 상수, {random}, 매개변수와 그 계산만 쓸 수 있어요. 도중에 없애려면 update 단계의 kill을 써 주세요.'):()=>[1];
    if(lifetime)try{life({seed:1,parameters:{},time:0});}catch(error){throw Object.assign(error,{at:lifetime.at+'.lifetime'});}
    const spawn=on(e.spawn).map(m=>{const item=compile(m,'spawn'),out={type:m.type,cycles:m.cycles};for(const key of Object.keys(item.runs)){const run=exact(item,key,'생성 수에는 상수, {random}, {curve}, 매개변수와 그 계산만 쓸 수 있어요.');out[key]=(c)=>Math.max(0,run(c)[0])||0;}if(m.type==='event')Object.assign(out,{from:m.from,on:m.on,count:m.count});return out;});
    const event=spawn.find(s=>s.type==='event'),lifeOf=(seed,parameters)=>Math.min(maxLife,Math.max(.001,Math.fround(life({seed,parameters,time:0})[0])));
    // Longest life: exact for constants and plain random ranges, sampled for maths.
    const longest=parameters=>{let top=0;const r=lifetime?.runs.lifetime.random;if(r)return Math.min(maxLife,Math.max(...r));for(let i=0;i<256;i++)top=Math.max(top,lifeOf(particleSeed(77,i),parameters));return top;};
    const light=on(e.output).find(m=>m.type==='light'),lamp=light&&compile(light,'output');
    const init=initialize.map(([,i])=>'  '+i.code).join('\n'),steps=[0,1,2].map(k=>update.filter(u=>u[0]===k).map(u=>'      '+u[1]).join('\n')+(k===0?'\n      '+integrate:'')).join('\n');
    const outputs=on(e.output).filter(m=>m.type!=='light').map(m=>{const item=compile(m,'output'),pins=moduleCatalog.output[m.type].pins,o={...Object.fromEntries(Object.keys(pins).filter(k=>!own(sizeOf,pins[k].type)).map(k=>[k,m[k]])),type:m.type,id:m.id,code:item.lines.join(''),values:item.args};
      for(const key of ['softness','opacity'])if(item.args[key]&&own(sizeOf,pins[key].type)&&(/\bn_|\bp\.|\blife\b/.test(item.args[key])))throw Object.assign(Error('이 항목에는 상수나 매개변수만 쓸 수 있어요.'),{at:item.at+'.'+key});
      if(m.type==='sprite'&&m.softness===0||m.type==='ribbon'&&m.softness===0)o.values.softness='0';return o;});
    if(values.list.length>4000)throw Object.assign(Error('이미터 하나에 값이 너무 많아요. 이미터를 나눠 주세요.'),{at:path});
    const result={id:e.id,name:e.name,space:e.space,seed:e.seed,parent:event?order.findIndex(x=>x.id===event.from):-1,event:event&&{on:event.on,count:event.count},spawn:spawn.filter(s=>s.type!=='event'),lifeOf,longest,surface:initialize.find(([m])=>m.type==='meshSurface')?.[0].mesh,collides:[...new Set(collides)],kills:on(e.update).some(m=>['kill','killVolume'].includes(m.type)||m.type==='collision'&&m.then==='kill'),lights:light?light.max:0,values:values.list};
    if(event&&result.parent<0)throw Object.assign(Error('사건을 낼 이미터가 꺼져 있어요.'),{at:path+'.spawn'});
    result.capacity=e.capacity||0;
    if(!check){result.source=simulationSource({values:values.list.length,init,update:steps,collides:collides.length>0,death:listeners(e,'death'),lights:lamp?lamp.lines.join('')+`lights[m*2]=float4(p.position,${lamp.args.range});lights[m*2+1]=float4(p.color.rgb*saturate(p.color.a)*${lamp.args.intensity},1);`:''});
      result.outputs=outputs.map(o=>({type:o.type,id:o.id,blend:o.blend,sort:o.type==='sprite'&&o.sort&&o.blend!=='additive',texture:o.texture||'',mesh:o.mesh||'',primitive:o.primitive,soft:o.values.softness!==undefined&&o.values.softness!=='0',source:outputSource(o,values.list.length)}));}
    return result;})};
}
// Values of a compiled emitter as the shader reads them.
export function packValues(emitter,effect,parameters={}){const out=new Float32Array(Math.max(1,emitter.values.length)*4);emitter.values.forEach((row,i)=>{if(!Array.isArray(row)){const v=parameters[row.param]??effect.parameters.find(p=>p.name===row.param).value;row=Array.isArray(v)?v:[v];}out.set(row,i*4);});return out;}

// What an AI needs to write an effect: every module and node with its values and defaults.
export function effectCatalog(){
  const describe=pin=>pin.type==='option'?names(pin.options).split(', ').join('|')+' ='+pin.value:pin.type+' ='+JSON.stringify(pin.value);
  return {
    format:'{name,duration,loop,prewarm,parameters:[{name,type:number|vector|color,value}],emitters:[{name,space:world|local,capacity:0=automatic,spawn:[],initialize:[],update:[],output:[]}]}. A module is {type,...values}.',
    values:'constant | {random:[a,b]} | {curve:[[life,number],..]} | {gradient:[[life,"#rrggbbaa" or [r,g,b,a]],..]} | {param:"Name"} | {node:"life|age|speed|position|velocity|size|time|.."} | {op:"multiply",a:..,b:..} (nested freely). Hex colours are what you see; arrays are linear and may exceed 1 to glow.',
    modules:Object.fromEntries(Object.entries(moduleCatalog).map(([stage,list])=>[stage,Object.fromEntries(Object.entries(list).map(([type,m])=>[type,{does:m.ai,values:Object.fromEntries(Object.entries(m.pins).map(([k,p])=>[k,describe(p)]))}]))])),
    operations:Object.fromEntries(Object.entries(nodeCatalog).filter(([op])=>!isAttribute(op)).map(([op,n])=>[op,Object.keys(n.args).join(', ')])),attributes:Object.keys(nodeCatalog).filter(isAttribute),
    limits:{particlesPerEmitter:maxParticles,emitters:maxEmitters,lifetime:maxLife,eventsPerStep:eventLimit},
  };
}
