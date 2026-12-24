// The control rig asset: controls, the node catalogue and every check. No 3D code, so any tool can load it. The solver
// is control-rig.js.
export const controlRigSuffix='.hbcontrolrig.json';
export const controlRigAssetType={label:'컨트롤 릭',prefix:'CR_',group:'애니메이션'};
export const controlTypes={transform:['트랜스폼','Transform'],position:['위치','Position'],rotation:['회전','Rotation'],number:['숫자','Number'],bool:['켜고 끄기','Bool']};
export const controlShapes={circle:['원','Circle'],box:['상자','Box'],sphere:['공','Sphere'],diamond:['마름모','Diamond'],arrows:['네 방향 화살표','Arrows'],square:['사각형','Square'],cross:['십자','Cross']};
export const rigLimits={controls:512,nodes:1024};
const f=(type,ko,value,extra={})=>({type,ko,value,...extra}),weight=f('number','영향',1),option=(ko,value,options)=>f('option',ko,value,{options});
const follow={rotation:option('끝 뼈 회전','goal',{goal:['목표를 따름','Follow goal'],keep:['그대로','Keep in component space'],free:['부모를 따름','Follow parent']})};
// Fields: bone = bone name; transform = {control}|{bone}|{node}; number/vector/any = a constant or the same references
// (get: position, rotation, scale in component space; localPosition, localRotation of a control).
export const rigNodes={
  transform:{group:'drive',ko:'뼈 움직이기',en:'Set Bone Transform',ai:'Bone follows a control, bone or transform and keeps its rest offset. The normal FK node.',fields:{bone:f('bone','뼈',''),from:f('transform','기준',null),weight,position:f('bool','위치',true),rotation:f('bool','회전',true),scale:f('bool','크기',true)}},
  parent:{group:'drive',ko:'여러 부모 따르기',en:'Parent Constraint',ai:'Bone follows the weighted mix of several transforms, each keeping its rest offset.',fields:{bone:f('bone','뼈',''),parents:f('parents','부모',[]),weight,position:f('bool','위치',true),rotation:f('bool','회전',true)}},
  aim:{group:'drive',ko:'바라보기',en:'Aim',ai:'Turns a bone so that its axis (a direction in the rest pose, model axes) points at a target. limit is the largest turn in degrees. up keeps the bone upright when it is not [0,0,0].',fields:{bone:f('bone','뼈',''),target:f('transform','목표',null),axis:f('vector','바라보는 축',[0,0,1]),up:f('vector','위쪽 유지',[0,0,0]),limit:f('number','최대 각도',180),weight}},
  twoBone:{group:'drive',ko:'두 뼈 IK',en:'Two Bone IK',ai:'Arm or leg: the tip bone reaches the goal (keeping its rest offset, so a control resting on the tip is reached exactly), the middle joint bends towards the pole. weight is the usual IK/FK switch.',fields:{tip:f('bone','끝 뼈',''),goal:f('transform','목표',null),pole:f('transform','팔꿈치·무릎 방향',null,{optional:true}),weight,...follow,stretch:f('bool','늘이기',false),maxStretch:f('number','최대 늘이기',1.5)}},
  fabrik:{group:'drive',ko:'FABRIK 체인',en:'FABRIK Chain',ai:'A chain of any length from root to tip reaches the goal, keeping its rest offset.',fields:{root:f('bone','시작 뼈',''),tip:f('bone','끝 뼈',''),goal:f('transform','목표',null),weight,...follow,iterations:f('int','반복 횟수',32,{min:1,max:128}),precision:f('constant','허용 오차 (m)',.0005,{min:1e-6,max:1})}},
  ccd:{group:'drive',ko:'CCD 체인',en:'CCD Chain',ai:'Like fabrik, bending more near the tip; suits tails and tentacles.',fields:{root:f('bone','시작 뼈',''),tip:f('bone','끝 뼈',''),goal:f('transform','목표',null),weight,...follow,iterations:f('int','반복 횟수',64,{min:1,max:128}),precision:f('constant','허용 오차 (m)',.0005,{min:1e-6,max:1})}},
  spline:{group:'drive',ko:'스플라인 체인',en:'Spline Chain',ai:'Bones from root to tip follow a smooth curve through 2 or more transforms; the first and last also twist it. stretch spreads the bones over the whole curve, otherwise bone lengths are kept.',fields:{root:f('bone','시작 뼈',''),tip:f('bone','끝 뼈',''),points:f('points','지나갈 점',[]),weight,stretch:f('bool','늘이기',false)}},
  fullBody:{group:'drive',ko:'전신 IK',en:'Full Body IK',ai:'Several goals pull one skeleton together from a root bone. rootBehavior: pin, fixed, prePull or free lets the root move.',fields:{root:f('bone','시작 뼈',''),goals:f('goals','목표들',[]),weight,iterations:f('int','반복 횟수',32,{min:1,max:128}),precision:f('constant','허용 오차 (m)',.001,{min:1e-6,max:1}),rootBehavior:option('루트 움직임','fixed',{fixed:['위치 고정','Fixed position'],pin:['완전 고정','Pin'],prePull:['먼저 끌기','Pre-pull'],free:['자유','Free']})}},
  rotate:{group:'drive',ko:'회전 더하기',en:'Add Rotation',ai:'Adds a rotation in degrees (model axes at rest) times amount on top of the current pose; one number control can curl all fingers.',fields:{bone:f('bone','뼈',''),rotation:f('vector','회전',[0,0,0]),amount:f('number','배율',1)}},
  copy:{group:'drive',ko:'뼈 자세 복사',en:'Copy Bone',ai:'Copies how far another bone moved from its rest pose, in component space.',fields:{bone:f('bone','뼈',''),source:f('bone','원본 뼈',''),weight,position:f('bool','위치',false),rotation:f('bool','회전',true)}},
  blend:{group:'value',ko:'트랜스폼 섞기',en:'Blend Transforms',out:'transform',ai:'Mixes transforms a and b by t (0 is a).',fields:{a:f('transform','A',null),b:f('transform','B',null),t:f('number','비율',.5)}},
  compose:{group:'value',ko:'트랜스폼 만들기',en:'Make Transform',out:'transform',ai:'Transform from a position (m), a rotation (degrees from the rest pose) and a scale, in component space or relative to in.',fields:{position:f('vector','위치',[0,0,0]),rotation:f('vector','회전',[0,0,0]),scale:f('vector','크기',[1,1,1]),in:f('transform','기준',null,{optional:true})}},
  remap:{group:'value',ko:'범위 바꾸기',en:'Remap',out:'number',ai:'Maps value from [fromMin,fromMax] to [toMin,toMax].',fields:{value:f('number','값',0),fromMin:f('number','입력 최소',0),fromMax:f('number','입력 최대',1),toMin:f('number','출력 최소',0),toMax:f('number','출력 최대',1),clamp:f('bool','범위 안으로',true)}},
  spring:{group:'value',ko:'스프링',en:'Spring',out:'same',ai:'Follows value (number, vector or transform) with inertia. frequency in Hz, damping 1 has no overshoot. space world also reacts when the character moves.',fields:{value:f('spring','값',0),frequency:f('number','빠르기 (Hz)',3),damping:f('number','감쇠',.5),space:option('공간','component',{component:['캐릭터','Component'],world:['월드','World']})}},
  math:{group:'value',ko:'계산',en:'Math',out:'math',ai:'op on numbers or vectors a, b, c. lerp(a,b,c), clamp(a,b,c), select(a>0?b:c), combine(x,y,z), sin and cos in degrees.',fields:{op:option('계산','add',{add:['더하기','Add'],subtract:['빼기','Subtract'],multiply:['곱하기','Multiply'],divide:['나누기','Divide'],min:['작은 값','Min'],max:['큰 값','Max'],lerp:['섞기','Lerp'],clamp:['범위 제한','Clamp'],select:['고르기','Select'],abs:['절댓값','Absolute'],sin:['사인','Sine'],cos:['코사인','Cosine'],length:['길이','Length'],distance:['거리','Distance'],dot:['내적','Dot'],normalize:['방향','Normalize'],x:['X 꺼내기','X'],y:['Y 꺼내기','Y'],z:['Z 꺼내기','Z'],combine:['벡터 만들기','Combine']}),a:f('any','A',0),b:f('any','B',0),c:f('any','C',0)}},
};
export const rigNodeDefaults=type=>Object.fromEntries(Object.entries(rigNodes[type].fields).map(([k,p])=>[k,structuredClone(p.value)]));
export const createControlRig=(name='새 컨트롤 릭')=>({version:1,name,model:'',controls:[{name:'root',type:'transform',shape:'arrows',color:'#f2c14e',size:.5,position:[0,0,0]}],nodes:[]});

const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v),finite=v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=1e6,vector=v=>Array.isArray(v)&&v.length===3&&v.every(finite);
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k),reference=v=>object(v)&&(own(v,'control')||own(v,'bone')||own(v,'node'));
export const isPoseControl=c=>!['number','bool'].includes(c.type);
const gets=['position','rotation','scale','localPosition','localRotation'];
// Every mistake with its place, so a person or an AI can fix all of them in one go. bones: names of the skeleton, when known.
export function controlRigErrors(data,bones){
  const errors=[],bad=(at,message)=>{errors.push({at,message});};if(!object(data)){bad('','컨트롤 릭 데이터가 아니에요.');return errors;}
  if(data.version!==1)bad('version','버전은 1이어야 해요.');if(typeof data.name!=='string'||!data.name.trim())bad('name','이름을 적어 주세요.');if(typeof data.model!=='string')bad('model','모델 경로를 적어 주세요.');
  if(!Array.isArray(data.controls)||!Array.isArray(data.nodes)){bad('','controls와 nodes 목록이 필요해요.');return errors;}
  if(data.controls.length>rigLimits.controls||data.nodes.length>rigLimits.nodes)bad('','컨트롤은 '+rigLimits.controls+'개, 노드는 '+rigLimits.nodes+'개까지 넣을 수 있어요.');
  const names=new Map(),known=bones&&new Set(bones),bone=(at,name)=>{if(typeof name!=='string'||!name)bad(at,'뼈 이름을 골라 주세요.');else if(known&&!known.has(name))bad(at,'모델에 없는 뼈예요: '+name);};
  const range=(at,v,test)=>{if(v!==undefined&&!(Array.isArray(v)&&v.length===2&&v.every(test)))bad(at,'[최소, 최대]로 적어 주세요.');};
  data.controls.forEach((c,i)=>{const at='controls['+i+']'+(c?.name?' '+c.name:'');if(!object(c)){bad(at,'컨트롤 형식이 아니에요.');return;}
    if(typeof c.name!=='string'||!/^[^\s/\\]{1,80}$/.test(c.name))bad(at+'.name','이름은 공백과 / 없이 1~80자로 적어 주세요.');else if(names.has(c.name))bad(at+'.name','같은 이름의 컨트롤이 있어요.');else names.set(c.name,c);
    if(c.type!==undefined&&!own(controlTypes,c.type))bad(at+'.type','종류는 '+Object.keys(controlTypes).join(', ')+' 중에서 고르세요.');if(c.shape!==undefined&&!own(controlShapes,c.shape))bad(at+'.shape','모양은 '+Object.keys(controlShapes).join(', ')+' 중에서 고르세요.');
    if(c.color!==undefined&&!/^#[0-9a-f]{6}$/i.test(c.color))bad(at+'.color','색은 #rrggbb로 적어 주세요.');if(c.size!==undefined&&!(finite(c.size)&&c.size>0))bad(at+'.size','크기는 0보다 커야 해요.');
    if(c.bone)bone(at+'.bone',c.bone);for(const k of ['position','rotation'])if(c[k]!==undefined&&!vector(c[k]))bad(at+'.'+k,'숫자 세 개를 적어 주세요.');
    if(c.value!==undefined&&typeof c.value!==(c.type==='bool'?'boolean':'number'))bad(at+'.value','시작 값을 확인하세요.');for(const k of ['mirror','visible'])if(c[k]!==undefined&&typeof c[k]!=='string')bad(at+'.'+k,'컨트롤 이름을 적어 주세요.');
    if(c.limits!==undefined){if(!object(c.limits))bad(at+'.limits','limits 형식을 확인하세요.');else{for(const k of ['position','rotation','scale'])range(at+'.limits.'+k,c.limits[k],vector);range(at+'.limits.value',c.limits.value,finite);}}});
  for(const [i,c] of data.controls.entries()){if(!object(c))continue;const at='controls['+i+'] '+c.name;for(const k of ['parent','mirror'])if(c[k]&&!names.has(c[k]))bad(at+'.'+k,'없는 컨트롤이에요: '+c[k]);const seen=new Set();let p=c;while(p?.parent){if(seen.has(p)){bad(at+'.parent','부모가 서로 돌고 있어요.');break;}seen.add(p);p=names.get(p.parent);}if(c.parent&&names.has(c.parent)&&!isPoseControl(names.get(c.parent)))bad(at+'.parent','숫자 컨트롤은 부모가 될 수 없어요.');if(c.visible&&!names.has(c.visible.replace(/^!/,'')))bad(at+'.visible','없는 컨트롤이에요: '+c.visible);}
  const outs=new Map();
  const refType=(at,v)=>{const keys=['control','bone','node'].filter(k=>own(v,k));if(keys.length!==1){bad(at,'control, bone, node 중 하나만 적어 주세요.');return null;}if(v.get!==undefined&&!gets.includes(v.get)){bad(at+'.get','get은 '+gets.join(', ')+' 중에서 고르세요.');return null;}
    if(keys[0]==='control'){const c=names.get(v.control);if(!c){bad(at,'없는 컨트롤이에요: '+v.control);return null;}return isPoseControl(c)?v.get?'vector':'transform':'number';}
    if(keys[0]==='bone'){bone(at,v.bone);if(v.get?.startsWith('local'))bad(at+'.get','뼈에서는 position, rotation, scale만 읽을 수 있어요.');return v.get?'vector':'transform';}
    const type=outs.get(v.node);if(!type){bad(at,'앞에 있는 노드 id를 적어 주세요: '+v.node);return null;}if(type!=='transform'&&v.get){bad(at+'.get','트랜스폼 노드에서만 get을 쓸 수 있어요.');return null;}return type==='transform'&&v.get?'vector':type;};
  // Returns 'number', 'vector' or 'transform' of a value; transform references are read as a position where a vector is wanted.
  const valueType=(at,v,want)=>{if(reference(v)){const type=refType(at,v);if(!type)return null;if(want==='transform'&&type!=='transform'){bad(at,'트랜스폼(컨트롤, 뼈, 트랜스폼 노드)을 이어 주세요.');return null;}if(want==='number'&&type!=='number'){bad(at,'숫자를 내는 컨트롤이나 노드를 이어 주세요.');return null;}if(want==='vector'&&type==='number'){bad(at,'벡터가 필요해요.');return null;}return type==='transform'&&want!=='transform'&&want!=='spring'?'vector':type;}
    if(want==='transform'){bad(at,'기준이 될 {"control":"이름"}, {"bone":"이름"}, {"node":"id"}를 적어 주세요.');return null;}const type=finite(v)?'number':vector(v)?'vector':null;if(!type||want==='number'&&type!=='number'||want==='vector'&&type!=='vector'){bad(at,want==='number'?'숫자를 적어 주세요.':want==='vector'?'[x, y, z]를 적어 주세요.':'숫자나 [x, y, z]를 적어 주세요.');return null;}return type;};
  data.nodes.forEach((n,i)=>{const at='nodes['+i+']'+(n?.id?' '+n.id:''),spec=object(n)&&own(rigNodes,n.type)?rigNodes[n.type]:null;if(!spec){bad(at+'.type','노드 종류는 '+Object.keys(rigNodes).join(', ')+' 중에서 고르세요.');return;}
    if(typeof n.id!=='string'||!n.id||outs.has(n.id))bad(at+'.id','겹치지 않는 id가 필요해요.');const types={};
    for(const key of Object.keys(n))if(!['id','type','x','y','enabled'].includes(key)&&!own(spec.fields,key))bad(at+'.'+key,'없는 항목이에요. 쓸 수 있는 항목: '+Object.keys(spec.fields).join(', '));
    for(const [key,p] of Object.entries(spec.fields)){const v=n[key]===undefined?p.value:n[key],where=at+'.'+key;
      if(p.type==='bone')bone(where,v);else if(p.type==='bool'){if(typeof v!=='boolean')bad(where,'true나 false로 적어 주세요.');}else if(p.type==='option'){if(!own(p.options,v))bad(where,Object.keys(p.options).join(', ')+' 중에서 고르세요.');}
      else if(p.type==='int'||p.type==='constant'){if(!finite(v)||v<p.min||v>p.max||p.type==='int'&&!Number.isInteger(v))bad(where,p.min+'~'+p.max+' 사이로 적어 주세요.');}
      else if(p.type==='transform'){if(!(p.optional&&v===null))valueType(where,v,'transform');}
      else if(p.type==='points'){if(!Array.isArray(v)||v.length<2||v.length>32)bad(where,'점은 2~32개가 필요해요.');else v.forEach((x,k)=>valueType(where+'['+k+']',x,'transform'));}
      else if(p.type==='parents'||p.type==='goals'){if(!Array.isArray(v)||!v.length||v.length>32)bad(where,'1~32개가 필요해요.');else v.forEach((x,k)=>{const w=where+'['+k+']';if(!object(x)){bad(w,'형식을 확인하세요.');return;}valueType(w+'.from',x.from,'transform');if(x.weight!==undefined)valueType(w+'.weight',x.weight,'number');if(p.type==='goals'){bone(w+'.bone',x.bone);if(x.rotation!==undefined)valueType(w+'.rotation',x.rotation,'number');}});}
      else types[key]=valueType(where,v,p.type);}
    if(spec.out)outs.set(n.id,spec.out==='same'?types.value||'number':spec.out==='math'?({length:'number',distance:'number',dot:'number',x:'number',y:'number',z:'number',combine:'vector',normalize:'vector'})[n.op]||([types.a,types.b,types.c].includes('vector')?'vector':'number'):spec.out);else if(typeof n.id==='string')outs.set(n.id,undefined);});
  return errors;
}
export const rigErrorText=errors=>errors.slice(0,12).map(e=>(e.at?e.at+': ':'')+e.message).join('\n')+(errors.length>12?'\n... '+(errors.length-12)+'개 더 있어요.':'');
export const controlRigError=data=>rigErrorText(controlRigErrors(data));
