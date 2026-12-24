// Physics assets (.hbphysicsasset.json): the bodies and limited joints a skeletal model falls with. generateRagdoll makes
// one from the skeleton and skin weights; the result is plain data to edit by hand, in the editor or through MCP.
// Shapes sit in the space of their bone (its rest rotation, metres of the model at scale 1). size is [width, length, depth]
// with the length along the shape's own Y: capsule [diameter, total length], sphere [diameter].
// A joint frame turns the bone axes into X = twist (along the limb), Y = bend, Z = side; the limits are degrees from the
// rest pose, and lo = hi locks that axis. facing and up are the model's forward and up in the space of the first body.
import {Euler,MathUtils,Matrix4,Quaternion,Vector3} from 'three';
import {animationBindTransform} from './animation-skeleton.js';

export const ragdollSuffix='.hbphysicsasset.json',ragdollAssetType={label:'물리 에셋 (래그돌)',prefix:'PHYS_',group:'물리'};
export const createRagdollAsset=name=>({version:1,name,model:'',mass:0,bodies:[]});
export const ragdollShapes=['capsule','box','sphere'],jointAxes=['twist','bend','side'];
const finite=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(Number.isFinite);
// A readable reason why data cannot be used, or ''. An empty body list is valid: it means "generate from the model".
export function ragdollError(data){
  if(data?.version!==1||typeof data.name!=='string'||!data.name||typeof data.model!=='string'||!Array.isArray(data.bodies))return 'version 1, name, model, bodies가 필요해요.';
  if(!Number.isFinite(data.mass)||data.mass<0||data.mass>100000)return 'mass는 0–100000 kg으로 적어 주세요 (0은 부피로 계산).';
  if(data.bodies.length>64)return '몸은 64개까지 쓸 수 있어요.';
  for(const key of ['facing','up'])if(data[key]!==undefined&&!finite(data[key],3))return key+'는 골반 뼈 기준 방향 [x,y,z]예요.';
  const seen=new Set();let roots=0;
  for(const [i,b] of data.bodies.entries()){
    const at='bodies['+i+']'+(b?.bone?' ('+b.bone+')':'')+': ';
    if(!b||typeof b.bone!=='string'||!b.bone||b.bone.length>160)return at+'뼈 이름(bone)을 적어 주세요.';if(seen.has(b.bone))return at+'같은 뼈가 두 번 나와요.';
    if(b.parent){if(!seen.has(b.parent))return at+'parent는 앞에 나온 몸의 뼈 이름이어야 해요: '+b.parent;}else if(++roots>1)return at+'parent가 없는 몸(골반)은 하나만 두세요.';seen.add(b.bone);
    if(!ragdollShapes.includes(b.shape))return at+'shape는 '+ragdollShapes.join(', ')+' 중 하나예요.';
    if(!finite(b.size,3)||b.size.some(v=>v<=0||v>1000))return at+'size는 0보다 큰 미터 값 3개예요.';if(!finite(b.position,3)||!finite(b.rotation,3))return at+'position(미터)과 rotation(도)을 확인하세요.';
    if(!Number.isFinite(b.mass)||b.mass<=0||b.mass>100000)return at+'mass는 0보다 커야 해요.';
    if(b.parent){const j=b.joint;if(!j||!finite(j.frame,3)||!finite(j.parentFrame,3))return at+'joint의 frame과 parentFrame(도)이 필요해요.';
      for(const axis of jointAxes)if(!finite(j[axis],2)||j[axis][0]>j[axis][1]||j[axis][0]<-180||j[axis][1]>180)return at+'joint.'+axis+'는 [작은 각도, 큰 각도] (-180–180)로 적어 주세요.';}
  }
  return '';
}

const deg=q=>new Euler().setFromQuaternion(q).toArray().slice(0,3).map(v=>+(v*MathUtils.RAD2DEG).toFixed(3)),round=v=>v.map(x=>+x.toFixed(5));
export const eulerQuaternion=v=>new Quaternion().setFromEuler(new Euler(...v.map(MathUtils.degToRad)));
const clean=name=>name.toLowerCase().replace(/^.*[:|]/,'').replace(/mixamorig|bip\d*|armature/g,'').replace(/[\s_.\-]+/g,'_').replace(/^_|_$/g,'');
// What a bone is called in the rigs people import (Mixamo, Unreal, Blender, Biped, animals). '' when the name says nothing.
export function boneKind(name){
  const s=clean(name),flat=s.replace(/_/g,'');
  if(/(^|_)ik|ik(_|$)|twist|roll|helper|socket|pole|ctrl|target|end$|nub/.test(s))return 'skip';
  if(/thumb|index|middle|ring|pinky|pinkie|finger|toe|digit|metacarpal|eye|jaw|lip|brow|cheek|tongue|teeth|lid/.test(flat))return 'detail';
  if(/hips?$|hips|pelvis/.test(flat))return 'hips';if(/spine|chest|torso|abdomen|waist|belly/.test(flat))return 'spine';if(/neck/.test(flat))return 'neck';if(/head|skull/.test(flat))return 'head';
  if(/shoulder|clavicle|collar|scapula/.test(flat))return 'clavicle';
  if(/forearm|lowerarm|lowarm|elbow|armlower|frontlowerleg/.test(flat))return 'forearm';if(/upperarm|uparm|armupper|humerus|frontupperleg/.test(flat)||/^(left|right|l|r)?arm(left|right|l|r)?(_?\d*)$/.test(flat))return 'upperarm';
  if(/hand|wrist/.test(flat))return 'hand';
  if(/thigh|upleg|upperleg|legupper|femur/.test(flat))return 'thigh';if(/calf|shin|lowerleg|lowleg|leglower|knee|tibia/.test(flat)||/^(left|right|l|r)?leg(left|right|l|r)?(_?\d*)$/.test(flat))return 'calf';
  if(/foot|ankle|hoof|paw/.test(flat))return 'foot';if(/tail/.test(flat))return 'tail';return '';
}
export const boneSide=name=>{const s=clean(name);return /left|(^|_)l(_|$)|(?<=arm|leg|hand|foot|thigh|calf|shin)l$/.test(s)?1:/right|(^|_)r(_|$)|(?<=arm|leg|hand|foot|thigh|calf|shin)r$/.test(s)?-1:0;};
const limits={spine:[[-15,15],[-25,25],[-15,15]],neck:[[-35,35],[-35,35],[-25,25]],head:[[-45,45],[-40,40],[-30,30]],clavicle:[[-5,5],[-15,15],[-15,15]],upperarm:[[-45,45],[-90,90],[-90,90]],forearm:[[-25,25],[-3,140],[0,0]],hand:[[-10,10],[-50,50],[-20,20]],
  thigh:[[-25,25],[-110,30],[-40,40]],calf:[[-4,4],[-3,140],[0,0]],foot:[[-10,10],[-35,35],[-12,12]],tail:[[-20,20],[-35,35],[-35,35]],'':[[-25,25],[-45,45],[-45,45]]};

// The rest pose, one entry per bone in hierarchy order: {bone,parent,matrix (model space),points (bone space, metres)}.
function restSkeleton(root){
  const inverse=new Map(),skins=[];root.updateMatrixWorld?.(true);
  root.traverse(n=>{if(n.isSkinnedMesh&&n.skeleton){skins.push(n);n.skeleton.bones.forEach((b,i)=>{if(b&&!inverse.has(b))inverse.set(b,n.skeleton.boneInverses[i].clone().multiply(n.bindMatrix));});}});
  const matrices=new Map(),rows=[],byBone=new Map(),local=new Matrix4();let bind=null;
  // Node transforms remembered at load, except that skinned bones use the exact bind pose of the skin.
  (function walk(node,parentMatrix,parentRow){
    const t=node===root?null:animationBindTransform(node);let matrix=t?parentMatrix.clone().multiply(local.compose(t.position,t.quaternion,t.scale)):new Matrix4();const inv=inverse.get(node);
    if(inv){bind??=matrix.clone().multiply(inv);matrix=bind.clone().multiply(inv.clone().invert());}
    matrices.set(node,matrix);let row=parentRow;if(node.isBone||inv){row={bone:node,name:node.name,parent:parentRow,matrix,position:new Vector3(),rotation:new Quaternion(),scale:new Vector3(),points:[],children:[]};matrix.decompose(row.position,row.rotation,row.scale);rows.push(row);byBone.set(node,row);parentRow?.children.push(row);}
    for(const child of node.children)walk(child,matrix,row);
  })(root,new Matrix4(),null);
  const total=skins.reduce((n,m)=>n+(m.geometry.attributes.position?.count||0),0),stride=Math.max(1,Math.ceil(total/60000)),p=new Vector3();
  for(const mesh of skins){const {position,skinIndex,skinWeight}=mesh.geometry.attributes;if(!position||!skinIndex||!skinWeight)continue;const own=mesh.skeleton.bones.map((b,i)=>b&&mesh.skeleton.boneInverses[i].clone().multiply(mesh.bindMatrix));
    for(let i=0;i<position.count;i+=stride){let best=0;for(let k=1;k<4;k++)if(skinWeight.getComponent(i,k)>skinWeight.getComponent(i,best))best=k;const bone=skinIndex.getComponent(i,best),row=byBone.get(mesh.skeleton.bones[bone]);if(row)row.points.push(p.fromBufferAttribute(position,i).applyMatrix4(own[bone]).multiply(row.scale).toArray());}}
  return rows;
}
const percentile=(values,at)=>{const v=[...values].sort((a,b)=>a-b),k=(v.length-1)*at,i=Math.floor(k);return v.length?v[i]+(v[Math.min(v.length-1,i+1)]-v[i])*(k-i):0;};
const volumeOf=b=>{const [x,y,z]=b.size;return b.shape==='box'?x*y*z:b.shape==='sphere'?Math.PI/6*x**3:Math.PI/4*x*x*Math.max(0,y-x)+Math.PI/6*x**3;};

export function generateRagdoll(root,{name='Ragdoll',model='',mass=0,maxBodies=24}={}){
  const rows=restSkeleton(root);if(!rows.length)throw Error('뼈가 있는 모델이 아니라서 래그돌을 만들 수 없어요'+(model?': '+model:'')+'. 뼈대와 스킨이 든 glTF/GLB/FBX 모델을 지정하세요.');
  const world=(row,p)=>new Vector3(...p).applyQuaternion(row.rotation).add(row.position),min=new Vector3(Infinity,Infinity,Infinity),max=min.clone().negate();let skinned=false;
  for(const row of rows){row.kind=boneKind(row.name);row.side=boneSide(row.name);min.min(row.position);max.max(row.position);for(const p of row.points){skinned=true;const w=world(row,p);min.min(w);max.max(w);}}
  const size=Math.max(...max.clone().sub(min).toArray());if(!(size>1e-6))throw Error('모델의 뼈가 한 점에 모여 있어서 래그돌을 만들 수 없어요: '+(model||name));
  // Without skin weights the bones themselves give the length.
  if(!skinned)for(const row of rows)for(const child of row.children){const d=child.position.clone().sub(row.position),r=d.length()*.12;if(r>1e-6)for(const s of [-1,1])for(const axis of [[1,0,0],[0,1,0],[0,0,1]])for(const t of [.05,.95])row.points.push(d.clone().multiplyScalar(t).add(new Vector3(...axis).multiplyScalar(s*r)).applyQuaternion(row.rotation.clone().invert()).toArray());}
  // One body per bone that carries a visible part of the mesh; fingers, face and helper bones join the bone above them.
  const extent=row=>{const a=[Infinity,Infinity,Infinity],b=[-Infinity,-Infinity,-Infinity];for(const p of row.points)for(let i=0;i<3;i++){a[i]=Math.min(a[i],p[i]);b[i]=Math.max(b[i],p[i]);}return row.points.length?Math.max(...b.map((v,i)=>v-a[i])):0;};
  const hips=rows.find(r=>r.kind==='hips'),under=(row,top)=>{for(let r=row;r;r=r.parent)if(r===top)return true;return false;};
  for(const row of rows){row.extent=extent(row);const need=row.kind==='skip'||row.kind==='detail'?Infinity:row.kind==='hips'?0:row.kind==='clavicle'?Infinity:['spine','neck'].includes(row.kind)?.05:row.kind?.015:.06;row.kept=row.points.length>=4&&row.extent>=size*need;}
  let top=hips;if(!top){const kept=rows.filter(r=>r.kept);if(!kept.length)throw Error('스킨이 붙은 뼈를 찾지 못해서 래그돌을 만들 수 없어요: '+(model||name));top=kept[0];while(top.parent&&!kept.every(r=>under(r,top)))top=top.parent;}
  for(const row of rows)if(!under(row,top))row.kept=false;top.kept=true;
  const above=row=>{let r=row.parent;while(r&&!r.kept)r=r.parent;return r||top;};
  const merge=row=>{const into=under(row,top)?above(row):top,back=into.rotation.clone().invert();for(const p of row.points)into.points.push(world(row,p).sub(into.position).applyQuaternion(back).toArray());row.points=[];};
  for(const row of [...rows].reverse())if(!row.kept)merge(row);
  for(;;){const kept=rows.filter(r=>r.kept);if(kept.length<=maxBodies)break;const leaf=kept.filter(r=>r!==top&&!kept.some(k=>k!==r&&above(k)===r)).sort((a,b)=>extent(a)-extent(b))[0];leaf.kept=false;merge(leaf);}
  const kept=rows.filter(r=>r.kept);
  // Which way the model faces: from its left and right limbs, else its feet or head, else +Z.
  const up=new Vector3(0,1,0),flat=v=>v.setY(0),sided=kind=>[1,-1].map(side=>rows.find(r=>r.kind===kind&&r.side===side));let forward=null;
  for(const kind of ['thigh','upperarm','calf','foot']){const [l,r]=sided(kind);if(l&&r){const left=flat(l.position.clone().sub(r.position));if(left.length()>size*.01){forward=left.normalize().cross(up);break;}}}
  if(!forward){const head=rows.find(r=>r.kind==='head'),v=head&&flat(head.position.clone().sub(top.position));forward=v&&v.length()>size*.2?v.normalize():new Vector3(0,0,1);}
  const lateral=up.clone().cross(forward),bodies=[];
  for(const row of kept){
    const children=kept.filter(k=>k!==row&&above(k)===row),back=row.rotation.clone().invert(),mean=row.points.reduce((s,p)=>s.add(new Vector3(...p)),new Vector3()).divideScalar(row.points.length||1);
    // The long axis: to the next joint, else to the middle of the skin it carries.
    const next=children.filter(c=>row.kind!=='hips'||c.kind==='spine'||!c.kind).sort((a,b)=>b.position.distanceTo(row.position)-a.position.distanceTo(row.position))[0];
    let direction=next?next.position.clone().sub(row.position):mean.clone().applyQuaternion(row.rotation);if(row.kind==='foot')direction=forward.clone();if(direction.length()<size*.005)direction=up.clone();direction.normalize();
    row.direction=direction;const box=['hips','spine','foot','hand'].includes(row.kind),sphere=row.kind==='head';
    let side=lateral.clone().addScaledVector(direction,-lateral.dot(direction));if(side.length()<.2)side=forward.clone().addScaledVector(direction,-forward.dot(direction));side.normalize();
    const frame=new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(side,direction,side.clone().cross(direction))),local=back.clone().multiply(frame),inverse=local.clone().invert(),points=row.points.map(p=>new Vector3(...p).applyQuaternion(inverse).toArray());
    const least=size*.012,span=i=>{const v=points.map(p=>p[i]);if(!v.length)return [-size*.03,size*.03];const lo=percentile(v,.03),hi=percentile(v,.97);return hi-lo<least?[(lo+hi-least)/2,(lo+hi+least)/2]:[lo,hi];};
    const [x,y,z]=[span(0),span(1),span(2)],center=[x,y,z].map(v=>(v[0]+v[1])/2);let dims,shape;
    if(sphere){shape='sphere';const d=Math.cbrt((x[1]-x[0])*(y[1]-y[0])*(z[1]-z[0]));dims=[d,d,d];}
    else if(box){shape='box';dims=[x[1]-x[0],y[1]-y[0],z[1]-z[0]];}
    else{shape='capsule';const radial=points.map(p=>Math.hypot(p[0]-center[0],p[2]-center[2])),r=Math.min(Math.max(least/2,percentile(radial,.7)),(y[1]-y[0])*.5);dims=[r*2,Math.max(y[1]-y[0],r*2),r*2];}
    const body={bone:row.name,parent:row===top?'':above(row).name,shape,size:round(dims),position:round(new Vector3(...center).applyQuaternion(local).toArray()),rotation:deg(local),mass:0};
    if(row!==top){
      const parent=above(row),from=row.position.clone().sub(parent.position).normalize(),[twist,bend,sideways]=(limits[row.kind]||limits['']).map(v=>[...v]);let axis;
      // Knees fold the shin back, elbows the forearm forward, whatever the bind pose is; unnamed joints keep folding the
      // way they are already bent.
      if(row.kind==='forearm'||row.kind==='upperarm'||row.kind==='hand')axis=direction.clone().cross(forward);else if(row.kind==='calf'||row.kind==='thigh'||row.kind==='foot')axis=forward.clone().cross(direction);else axis=from.clone().cross(direction);
      if(axis.length()<(row.kind?.1:.2))axis=lateral.clone().addScaledVector(direction,-lateral.dot(direction));if(axis.length()<.1)axis=forward.clone().addScaledVector(direction,-forward.dot(direction));axis.normalize();
      const joint=new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(direction,axis,direction.clone().cross(axis)));
      body.joint={frame:deg(back.clone().multiply(joint)),parentFrame:deg(parent.rotation.clone().invert().multiply(joint)),twist,bend,side:sideways};
    }
    bodies.push(body);
  }
  const names=new Set(bodies.map(b=>b.bone));if(names.size!==bodies.length)throw Error('이름이 같은 뼈가 있어서 래그돌을 만들 수 없어요. 모델의 뼈 이름을 서로 다르게 바꾸세요.');
  // Water density; very light parts get a share of their neighbour's mass so that the joints stay stiff.
  const volume=bodies.map(volumeOf),sum=volume.reduce((a,b)=>a+b,0),weight=(mass||sum*1000)/sum;bodies.forEach((b,i)=>b.mass=weight*volume[i]);
  for(const b of bodies){const parent=bodies.find(p=>p.bone===b.parent);if(parent)b.mass=Math.max(b.mass,parent.mass*.08);}const scale=(mass||sum*1000)/bodies.reduce((s,b)=>s+b.mass,0);for(const b of bodies)b.mass=+Math.max(1e-4,b.mass*scale).toFixed(4);
  return {version:1,name,model,mass,facing:round(forward.clone().applyQuaternion(top.rotation.clone().invert()).toArray()),up:round(up.clone().applyQuaternion(top.rotation.clone().invert()).toArray()),bodies};
}
