// Builds a control rig from a skeleton: which bones are the body, arms, legs, tail and fingers follows from how the
// skeleton branches and mirrors; names only settle what the shape leaves open. Works for people, four-legged animals and
// other creatures. Every bone gets a control, so any animation can be turned into control keys and back without loss.
import {Matrix4,Quaternion,Vector3} from 'three';
import {animationBindTransform} from './animation-skeleton.js';

// Bones of a model with rest positions in component space, parents first.
export function skeletonRows(group){const rows=[],index=new Map(),matrices=new Map([[group,new Matrix4()]]);group.traverse(o=>{if(o===group)return;const t=animationBindTransform(o),m=new Matrix4().compose(t.position,t.quaternion,t.scale).premultiply(matrices.get(o.parent));matrices.set(o,m);if(!o.isBone)return;let p=o.parent;while(p&&!index.has(p))p=p.parent;index.set(o,rows.length);rows.push({name:o.name,parent:p?index.get(p):-1,p:new Vector3().setFromMatrixPosition(m),children:[]});});rows.forEach((r,i)=>{if(r.parent>=0)rows[r.parent].children.push(i);});return rows;}
const words=name=>' '+name.replace(/^(mixamorig\d*|DEF|ORG|ValveBiped|J_Bip|Bip\d+)[:_\-. ]*/i,'').replace(/([a-z\d])([A-Z])/g,'$1 $2').replace(/([A-Z])([A-Z][a-z])/g,'$1 $2').replace(/[_\-.:|\s]+/g,' ').toLowerCase()+' ';
const sideOf=name=>/ (l|left) /.test(words(name))?'l':/ (r|right) /.test(words(name))?'r':'';
const swap=name=>words(name).replace(/ (left|right|l|r) /,(_,s)=>' '+({left:'right',right:'left',l:'r',r:'l'})[s]+' ');
const round=v=>Math.round(v*1e5)/1e5,at=p=>[round(p.x),round(p.y),round(p.z)];
const colors={l:'#4e8df2',r:'#e8604c',c:'#f2c14e',extra:'#9aa7b5'};

export function autoControlRig(group,{name='Control Rig',model='',fingers=true}={}){
  const bones=skeletonRows(group);if(!bones.length)throw Error('뼈가 있는 모델이 필요해요.');if(new Set(bones.map(b=>b.name)).size!==bones.length)throw Error('뼈 이름이 겹쳐서 릭을 만들 수 없어요. 모델의 뼈 이름을 서로 다르게 바꿔 주세요.');
  const box=[1,2].map(s=>['x','y','z'].map(k=>bones.reduce((v,b)=>(s===1?Math.min:Math.max)(v,b.p[k]),s===1?Infinity:-Infinity))),size=Math.max(1e-6,...box[1].map((v,i)=>v-box[0][i])),floor=box[0][1],tall=Math.max(1e-6,box[1][1]-floor),notes=[];
  // The bone on the other side: by name, else the mirrored place under the mirrored parent.
  const byWords=new Map(bones.map((b,i)=>[words(b.name),i])),pair=bones.map((b,i)=>{const side=sideOf(b.name);if(side){const other=byWords.get(swap(b.name));return other===undefined||other===i?-1:other;}if(Math.abs(b.p.x)<size*.01)return -1;const spot=new Vector3(-b.p.x,b.p.y,b.p.z);let best=-1,near=size*.02;bones.forEach((o,k)=>{const d=o.p.distanceTo(spot);if(k!==i&&d<near&&o.children.length===b.children.length){best=k;near=d;}});return best;});
  let spread=0,depth=0;bones.forEach((b,i)=>{if(pair[i]>i){spread+=Math.abs(b.p.x-bones[pair[i]].p.x);depth+=Math.abs(b.p.z-bones[pair[i]].p.z);}});const sideways=depth>spread;if(sideways)notes.push('모델이 X축을 보고 있어 좌우 뒤집기는 만들지 않았어요. 모델 가져오기에서 앞을 Z축으로 돌리면 쓸 수 있어요.');
  const side=i=>pair[i]<0?'':sideOf(bones[i].name)||(bones[i].p.x>0?'l':'r');
  const twist=i=>/twist|roll|helper| ik | pole | socket | weapon | prop /.test(words(bones[i].name)),reach=[];for(let i=bones.length-1;i>=0;i--)reach[i]=bones[i].children.reduce((n,c)=>Math.max(n,reach[c]+bones[c].p.distanceTo(bones[i].p)),0);
  // Follows the longest branch down to a leaf; for a hand that is its longest finger.
  const path=i=>{const list=[i];for(;;){const next=bones[list.at(-1)].children.filter(c=>!twist(c)).sort((a,b)=>reach[b]+bones[b].p.distanceTo(bones[list.at(-1)].p)-reach[a]-bones[a].p.distanceTo(bones[list.at(-1)].p))[0];if(next===undefined)return list;list.push(next);}};
  const named=(list,re)=>list.findIndex(i=>re.test(words(bones[i].name)));
  const limbs=[];bones.forEach((b,i)=>{if(side(i)!=='l'||b.parent>=0&&side(b.parent)==='l'||twist(i))return;const list=path(i);if(list.length<3||reach[i]<size*.12)return;if(/ (hair|ear|wing|eye|skirt|cape|breast|fin|cloth) ?/.test(words(b.name))&&!list.some(k=>/hand|foot|paw/.test(words(bones[k].name))))return;const low=Math.min(...list.map(k=>bones[k].p.y))-floor,leg=low<tall*.12;limbs.push({list,leg,attach:b.parent});});
  const legs=limbs.filter(l=>l.leg),arms=limbs.filter(l=>!l.leg&&!legs.some(g=>g.attach===l.attach));
  // Centre line: hips carry the rearmost legs, the head ends the longest way up or forwards.
  const parents=i=>{const list=[];for(let k=i;k>=0;k=bones[k].parent)list.push(k);return list;};
  const byName=re=>bones.findIndex((b,i)=>pair[i]<0&&re.test(words(b.name))),head=byName(/ head /);
  let hips=byName(/ (hips?|pelvis) /);if(hips<0)hips=legs.length?legs.reduce((a,b)=>parents(b.attach).length<parents(a.attach).length?b:a).attach:bones.findIndex(b=>b.children.length>1);if(hips<0)hips=0;
  const front=new Vector3();for(const l of legs){const k=l.list;front.add(bones[k.at(-1)].p).sub(bones[k[Math.min(2,k.length-1)]].p);}front.y=0;if(legs.length>1){const chest=legs.find(l=>l.attach!==hips);if(chest)front.copy(bones[chest.attach].p).sub(bones[hips].p).setY(0);}if(front.lengthSq()<1e-8)front.set(0,0,1);if(sideways)front.z=0;else front.x=0;if(front.lengthSq()<1e-8)front.set(sideways?1:0,0,sideways?0:1);front.normalize();
  const type=legs.length>=2?'quadruped':legs.length&&arms.length?'humanoid':'creature';
  const controls=[],drives=[],turns=[],late=[],taken=new Set(),controlOf=new Map(),used=new Set(),label=text=>{let base=text.trim().replace(/[\s/\\]+/g,'_')||'bone',k=2,n=base;while(used.has(n))n=base+'_'+k++;used.add(n);return n;};
  const add=(name,c)=>{const n=label(name);controls.push({name:n,...c});return n;};
  const mirrorName=n=>{const m=/^(.*)_([lr])(_[a-z\d]+)*$/.exec(n);return m?n.replace(/_([lr])(?=(_|$))/,(_,s)=>'_'+(s==='l'?'r':'l')):null;};
  const parentControl=i=>{for(let k=bones[i].parent;k>=0;k=bones[k].parent)if(controlOf.has(k))return controlOf.get(k);return 'root';};
  const length=i=>Math.max(size*.02,bones[i].children.length?Math.min(reach[i]||size,...bones[i].children.map(c=>bones[c].p.distanceTo(bones[i].p)).filter(d=>d>size*.005)):bones[i].parent>=0?bones[i].p.distanceTo(bones[bones[i].parent].p)*.5:size*.05);
  const fk=(i,name,{s,shape='circle',type='rotation',color='c',group='body',visible}={})=>{if(taken.has(i))return controlOf.get(i);taken.add(i);const n=add(name,{type,shape,color:colors[color],size:round(s??length(i)*.6),bone:bones[i].name,parent:parentControl(i),group,...(visible?{visible}:{})});controlOf.set(i,n);drives.push({i,node:{type:'transform',bone:bones[i].name,from:{control:n}}});return n;};
  add('root',{type:'transform',shape:'arrows',color:colors.c,size:round(size*.3),position:[0,round(floor),0],group:'body'});
  const chain=parents(hips);if(chain.length>1){const top=chain.at(-1);taken.add(top);controlOf.set(top,'root');drives.push({i:top,node:{type:'transform',bone:bones[top].name,from:{control:'root'}}});}
  // Limb plans first: their switches decide which FK controls show.
  const plans=[];const plan=(l,kind,tag)=>{for(const s of ['l','r']){let list=s==='l'?l.list:l.list.map(i=>pair[i]).filter(i=>i>=0);
      const start=named(list,kind==='arm'?/ (clavicle|shoulder|collar|collarbone|scapula) /:/ (clavicle|scapula|shoulder|hip) /),skip=start===0&&list.length>=(kind==='arm'?4:5)?1:0;let limb=list.slice(skip),end=named(limb,kind==='arm'?/ (hand|wrist|palm) /:/ (foot|ankle|hand|carpal|metatarsal|metacarpal|hock) /);if(end<2)end=kind==='arm'?Math.max(2,limb.findIndex(i=>bones[i].children.length>=3)):2;if(end<2||end>=limb.length)end=Math.min(2,limb.length-1);
      if(end<2)return;plans.push({side:s,kind,tag,first:skip?list[0]:-1,limb,end});}};
  arms.forEach((l,k)=>plan(l,'arm',k?'arm'+(k+1):'arm'));
  const ordered=[...legs].sort((a,b)=>bones[a.attach].p.dot(front)-bones[b.attach].p.dot(front));ordered.forEach((l,k)=>plan(l,'leg',type==='quadruped'?ordered.length===2?k?'front':'back':'leg'+(k+1):'leg'));
  for(const p of plans){p.key=p.tag+'_'+p.side;p.switch=p.key+'_ik';}
  const planOf=new Map();for(const p of plans){if(p.first>=0)planOf.set(p.first,{p,part:'shoulder'});p.limb.forEach((i,k)=>{if(k<=p.end)planOf.set(i,{p,part:k===0?'upper':k===p.end?'end':k===1?'lower':'mid'+k});else if(p.kind==='leg')planOf.set(i,{p,part:'toe',k:k-p.end});});}
  const inPath=new Set(head>=0?parents(head):[]),tail=[];{const start=bones[hips].children.concat(chain.length>1?bones[bones[hips].parent].children:[]).find(c=>c!==hips&&!inPath.has(c)&&pair[c]<0&&/tail/.test(words(bones[c].name)))??(type!=='humanoid'?bones[hips].children.find(c=>pair[c]<0&&!inPath.has(c)&&!limbs.some(l=>parents(l.attach).includes(c))&&bones[c].p.clone().sub(bones[hips].p).dot(front)<0):undefined);if(start!==undefined)tail.push(...path(start));}
  const armNames={upper:'upperarm',lower:'forearm',end:'hand',shoulder:'shoulder',toe:'fingers'},legNames={upper:'thigh',lower:'calf',end:'foot',shoulder:'shoulder',toe:'toe'};
  const digits=new Map();for(const p of plans)if(p.kind==='arm'){const hand=p.limb[p.end],all=[];const walk=i=>{for(const c of bones[i].children){if(twist(c))continue;all.push(c);walk(c);}};walk(hand);for(const i of all)digits.set(i,p);p.fingers=all;p.hand=hand;}
  let spineIndex=1,neckIndex=1;const chestY=arms.length?arms[0].attach:legs.length>1?ordered.at(-1).attach:-1,spineSet=new Set(chestY>=0?parents(chestY):[]);
  bones.forEach((b,i)=>{if(taken.has(i))return;const row=planOf.get(i),quad=type==='quadruped';
    if(i===hips){fk(i,'hips',{type:'transform',shape:'box',s:size*.14});return;}
    if(row){const {p,part,k}=row,front=p.tag==='front',names=front&&quad?{...armNames,end:'wrist',toe:'toes'}:p.kind==='arm'?armNames:legNames,prefix=quad||legs.length>2||arms.length>1&&p.kind==='arm'&&p.tag!=='arm'?p.tag+'_':'',visible=['upper','lower','end'].includes(part)||part.startsWith('mid')?'!'+p.switch:undefined;fk(i,prefix+(names[part]||part)+(part==='toe'&&k>1?k:'')+'_'+p.side+(visible?'_fk':''),{color:p.side,group:p.key,visible});return;}
    if(digits.has(i)){const p=digits.get(i);fk(i,words(b.name).trim().replace(/ (l|left|r|right)(?= |$)/,'').replace(/^(l|left|r|right) /,'')+'_'+p.side,{color:p.side,group:p.key+'_fingers',s:length(i)*.35});return;}
    if(tail.includes(i)){fk(i,'tail_'+(tail.indexOf(i)+1),{group:'tail',visible:tail.length>=3?'!tail_ik':undefined});return;}
    if(i===head){fk(i,'head',{s:Math.max(length(i)*.6,size*.07)});return;}
    if(spineSet.has(i)){fk(i,'spine_'+spineIndex++,{s:size*.13});return;}
    if(inPath.has(i)){fk(i,neckIndex===1?'neck':'neck_'+neckIndex,{s:size*.06});neckIndex++;return;}
    const s=side(i);fk(i,s?words(b.name).trim().replace(/ (l|left|r|right)(?= |$)/,'').replace(/^(l|left|r|right) /,'')+'_'+s:words(b.name).trim(),{color:s||'extra',group:'extra',shape:'diamond',s:length(i)*.3});});
  // One number curls every finger of a hand towards the palm.
  if(fingers)for(const p of plans){if(!p.fingers?.length)continue;const roots=bones[p.hand].children.filter(c=>p.fingers.includes(c)),dir=new Vector3();for(const r of roots)dir.add(bones[path(r).at(-1)].p).sub(bones[r].p);dir.normalize();const long=roots.filter(r=>!/thumb/.test(words(bones[r].name))),across=long.length>1?bones[long.at(-1)].p.clone().sub(bones[long[0]].p):front.clone(),palm=new Vector3().crossVectors(dir,across).normalize();if(palm.lengthSq()<.5)continue;if(palm.dot(new Vector3(-Math.sign(bones[p.hand].p.x)*.5,-1,0))<0)palm.negate();
    const name=add('fist_'+p.side,{type:'number',value:0,limits:{value:[-.25,1]},group:p.key+'_fingers',color:colors[p.side]}),axis=dir.clone().cross(palm).normalize();for(const i of p.fingers){if(!bones[i].children.length&&bones.filter((b,k)=>b.parent===bones[i].parent&&p.fingers.includes(k)).length===1&&/end|tip|nub|4/.test(words(bones[i].name)))continue;const thumb=parents(i).some(k=>/thumb/.test(words(bones[k].name)));turns.push({type:'rotate',bone:bones[i].name,rotation:at(axis.clone().multiplyScalar(thumb?35:80)),amount:{control:name}});}}
  // Look-at: the neck takes a part of the turn.
  if(head>=0){const p=bones[head].p.clone().addScaledVector(front,size*.6);add('look',{type:'position',shape:'sphere',color:colors.c,size:round(size*.04),position:at(p),parent:'root',group:'head'});add('look_weight',{type:'number',value:0,limits:{value:[0,1]},group:'head'});const axis=at(front),neck=bones[head].parent;
    if(neck>=0&&!spineSet.has(neck)){turns.push({type:'math',id:'neck_look',op:'multiply',a:{control:'look_weight'},b:.35});turns.push({type:'aim',bone:bones[neck].name,target:{control:'look'},axis,limit:50,weight:{node:'neck_look'}});}turns.push({type:'aim',bone:bones[head].name,target:{control:'look'},axis,limit:75,weight:{control:'look_weight'}});}
  if(tail.length>=3){add('tail_ik',{type:'number',value:0,limits:{value:[0,1]},group:'tail'});const base=parentControl(tail[0]),points=[0,Math.floor(tail.length/2),tail.length-1].map((k,n)=>({control:add('tail_curve_'+(n+1),{type:'transform',shape:'sphere',color:colors.c,size:round(size*.035),bone:bones[tail[k]].name,parent:base,group:'tail',visible:'tail_ik'})}));late.push({type:'spline',root:bones[tail[0]].name,tip:bones[tail.at(-1)].name,points,weight:{control:'tail_ik'}});}
  for(const p of plans){const color=colors[p.side],[a,b]=[p.limb[0],p.limb[1]].map(i=>bones[i].p),tip=p.limb[p.end],c=bones[tip].p,quad=type==='quadruped',toe=p.limb[p.end+1],leg=p.kind==='leg',paw=quad&&toe!==undefined?bones[toe].p:c;
    const reachLimb=a.distanceTo(b)+b.distanceTo(c),dir=c.clone().sub(a).normalize(),bend=b.clone().sub(a);bend.addScaledVector(dir,-bend.dot(dir));if(bend.length()<reachLimb*.02)bend.copy(front).multiplyScalar(leg&&p.tag!=='front'?1:-1).addScaledVector(dir,-front.dot(dir)*(leg&&p.tag!=='front'?1:-1));if(bend.lengthSq()<1e-9)bend.set(0,1,0);const pole=b.clone().addScaledVector(bend.normalize(),reachLimb*.7);
    const short={arm:'hand',leg:'foot',back:'paw_back',front:'paw_front'}[p.tag]||p.tag,goal=add(short+'_'+p.side,{type:'transform',shape:'box',color,size:round(reachLimb*.16),position:at(paw),parent:'root',group:p.key,visible:p.switch}),knee=add(({arm:'elbow',leg:'knee',back:'knee_back',front:'elbow_front'}[p.tag]||p.tag+'_pole')+'_'+p.side,{type:'position',shape:'diamond',color,size:round(reachLimb*.07),position:at(pole),parent:'root',group:p.key,visible:p.switch});
    add(p.switch,{type:'number',value:leg?1:0,limits:{value:[0,1]},group:p.key});late.push(p.end===2?{type:'twoBone',tip:bones[tip].name,goal:{control:goal},pole:{control:knee},weight:{control:p.switch}}:{type:'fabrik',root:bones[p.limb[0]].name,tip:bones[tip].name,goal:{control:goal},weight:{control:p.switch}});if(p.end!==2)notes.push(p.key+': 뼈가 셋보다 많아 FABRIK 체인으로 만들었고 '+knee+'은(는) 쓰이지 않아요.');}
  if(!sideways)for(const c of controls){const m=mirrorName(c.name);if(m&&used.has(m))c.mirror=m;}
  const nodes=[...drives.sort((a,b)=>a.i-b.i).map(d=>d.node),...turns,...late].map((n,k)=>({id:n.id||n.type+'_'+(k+1),...n}));
  const parts={hips:bones[hips].name,head:head<0?'':bones[head].name,front:at(front),limbs:Object.fromEntries(plans.map(p=>[p.key,{bones:p.limb.slice(0,p.end+1).map(i=>bones[i].name),switch:p.switch}])),tail:tail.map(i=>bones[i].name)};
  return {data:{version:1,name,model,controls,nodes},type,parts,notes};
}
