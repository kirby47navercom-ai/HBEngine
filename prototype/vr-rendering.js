// Both eyes of a VR player as two camera views side by side, the hands, teleport curve and pointer beam, and the rules for
// screen effects that do not work with two eyes. Used by the native game runner for headset and simulator alike.
import * as THREE from 'three';
export const eyeViews=['hb-vr-left','hb-vr-right'];
// Effects that look different in each eye, or move the picture against the head. Everything else is done per eye with its own
// history (temporal anti-aliasing, ambient occlusion, ray tracing, fog). reason: Korean, then English.
export const stereoRules=[
  ['temporalUpscale',false,'업스케일','두 눈의 이전 화면을 따로 맞추지 못해 헤드셋 해상도로 직접 그려요.','Temporal upscaling: the headset resolution is drawn directly.'],
  ['ssrEnabled',false,'화면 공간 반사','화면에 보이는 것만 비춰서 두 눈의 반사가 서로 달라져요. 레이 트레이싱 반사는 써도 돼요.','Screen-space reflections differ between the eyes; ray traced reflections work.'],
  ['ssgiEnabled',false,'화면 공간 간접광','화면 가장자리 빛이 두 눈에서 다르게 보여요.','Screen-space global illumination differs between the eyes.'],
  ['motionBlurEnabled',false,'모션 블러','머리를 돌릴 때 흐려져 멀미가 나요.','Motion blur causes sickness when the head turns.'],
  ['dofEnabled',false,'피사계 심도','눈이 스스로 초점을 맞추므로 흐린 부분을 볼 수 없게 돼요.','Depth of field fights the focus of the eyes.'],
  ['chromaticAberrationEnabled',false,'색수차','헤드셋 렌즈 보정과 겹쳐요.','Chromatic aberration adds to the lens correction of the headset.'],
  ['vignetteEnabled',false,'비네트','눈마다 화면 중심이 달라 어긋나 보여요.','The vignette centre differs between the eyes.'],
  ['grainEnabled',false,'필름 그레인','두 눈의 무늬가 달라 어른거려요.','Film grain differs between the eyes.'],
  ['autoExposureEnabled',false,'자동 노출','두 눈의 밝기가 따로 변해요.','Automatic exposure would change each eye on its own.'],
  ['pathTracingEnabled',false,'경로 추적','헤드셋 속도로 그릴 수 없어요.','Path tracing is too slow for a headset.'],
];
export function applyStereoRules(volume){const off=[];for(const [key,value,label,reason] of stereoRules)if(volume[key]){volume[key]=value;off.push({effect:key,label,reason});}return off;}

class EyeCamera extends THREE.PerspectiveCamera {
  // The projection comes from the headset; three.js must not rebuild it from fov and aspect.
  updateProjectionMatrix(){if(!this.angles)return super.updateProjectionMatrix();const [l,r,u,d]=this.angles.map(Math.tan);this.projectionMatrix.makePerspective(l*this.near,r*this.near,u*this.near,d*this.near,this.near,this.far);this.projectionMatrixInverse.copy(this.projectionMatrix).invert();}
}
const corner=new THREE.Vector4();
export class VRRendering {
  constructor(world,renderer){
    this.world=world;this.renderer=renderer;this.off=new Map();this.head=new THREE.PerspectiveCamera();this.eyes=eyeViews.map(()=>new EyeCamera());this.group=new THREE.Group();this.group.name='HBVR';
    const material=(color,glow=0)=>new THREE.MeshStandardMaterial({color,emissive:color,emissiveIntensity:glow,roughness:.7,metalness:0});this.materials={hand:material(0x30343c),tip:material(0x4aa3ff,1.5),bad:material(0xff5a4a,1.5)};
    const mesh=(geometry,m)=>{const out=new THREE.Mesh(geometry,m);out.visible=false;out.userData.hbVR=true;this.group.add(out);return out;};
    this.hands=[0,1].map(()=>{const g=mesh(new THREE.BoxGeometry(.045,.035,.13),this.materials.hand),tip=new THREE.Mesh(new THREE.BoxGeometry(.02,.012,.03),this.materials.tip);tip.position.set(0,.01,-.075);g.add(tip);return g;});
    const rod=new THREE.BoxGeometry(1,1,1);rod.translate(0,0,-.5);this.beam=mesh(rod,this.materials.tip);this.dot=mesh(new THREE.SphereGeometry(.012,12,8),this.materials.tip);this.arc=Array.from({length:24},()=>mesh(rod,this.materials.tip));this.ring=mesh(new THREE.TorusGeometry(.35,.025,8,32),this.materials.tip);this.ring.rotation.x=-Math.PI/2;
    world.add(this.group);
  }
  rod(mesh,from,to,thickness){mesh.visible=true;mesh.position.copy(from);mesh.lookAt(from.clone().multiplyScalar(2).sub(to));mesh.scale.set(thickness,thickness,Math.max(1e-4,from.distanceTo(to)));}
  // camera: the game camera with its settings. Returns the head camera carrying the two eye views.
  camera(view,camera,output){
    const p=camera.userData.cameraProperties||{},near=Math.max(.02,p.near??.1),far=p.far??1000,size=view.headset&&view.eyeSize||output,eyes=view.headset&&view.eyes||[-1,1].map(side=>{const u=35*Math.PI/180,r=Math.atan(Math.tan(u)*size[0]/size[1]);return {p:new THREE.Vector3(side*.032,0,0).applyQuaternion(view.head.q).add(view.head.p),q:view.head.q,fov:[-r,r,u,-u]};});
    this.renderer.hbSetStereoSize([size[0]*2,size[1]]);
    const up=Math.max(...eyes.map(e=>Math.max(e.fov[2],-e.fov[3]))),side=Math.max(...eyes.map(e=>Math.max(-e.fov[0],e.fov[1])));Object.assign(this.head,{near,far,fov:up*360/Math.PI,aspect:Math.tan(side)/Math.tan(up)});this.head.position.copy(view.head.p);this.head.quaternion.copy(view.head.q);this.head.updateProjectionMatrix();this.head.updateMatrixWorld(true);
    this.head.userData={...camera.userData,gameViews:undefined};
    const views=eyes.map((e,i)=>{const eye=this.eyes[i];Object.assign(eye,{near,far,fov:(e.fov[2]-e.fov[3])*180/Math.PI,aspect:size[0]/size[1],angles:e.fov});eye.position.copy(e.p);eye.quaternion.copy(e.q);eye.updateProjectionMatrix();eye.updateMatrixWorld(true);
      // One set of shadow maps for both eyes, so shadow edges agree.
      eye.userData={cameraProperties:{...p,pixelPerfect:false},hbShadowCamera:this.head,hbVolumeRule:volume=>{for(const row of applyStereoRules(volume))this.off.set(row.effect,row);}};return {id:eyeViews[i],camera:eye,region:[i/2,0,.5,1],polygon:null,overlay:false};});
    Object.defineProperty(this.head.userData,'gameViews',{value:views,configurable:true,writable:true});this.guides(view);return this.head;
  }
  guides(view){
    view.hands.forEach((h,i)=>{const mesh=this.hands[i];mesh.visible=h.tracked&&h.shown;mesh.position.copy(h.p);mesh.quaternion.copy(h.q);});
    this.beam.visible=this.dot.visible=this.ring.visible=false;for(const m of this.arc)m.visible=false;
    if(view.beam){this.rod(this.beam,view.beam.from,view.beam.to,.004);this.dot.visible=true;this.dot.position.copy(view.beam.to);this.dot.scale.setScalar(view.beam.pressed?.7:1);}
    const arc=view.arc;if(arc){const m=arc.valid?this.materials.tip:this.materials.bad,points=arc.points,step=Math.max(1,Math.ceil((points.length-1)/this.arc.length));let n=0;
      for(let i=0;i<points.length-1&&n<this.arc.length;i+=step){const rod=this.arc[n++];rod.material=m;this.rod(rod,new THREE.Vector3(...points[i]),new THREE.Vector3(...points[Math.min(points.length-1,i+step)]),.012);}
      if(arc.target){this.ring.visible=true;this.ring.material=m;this.ring.position.set(arc.target[0],arc.target[1]+.03,arc.target[2]);}}
    this.group.updateMatrixWorld(true);
  }
  // What the player host adds to the eyes: UI panels as clip-space corners, the comfort tunnel, the depth range.
  frame(view,panels,imageSize){
    const matrices=this.eyes.map(e=>new THREE.Matrix4().multiplyMatrices(e.projectionMatrix,e.matrixWorldInverse));
    const place=p=>matrices.map(m=>[0,1,2,3].flatMap(i=>{corner.set(p.corner.x+p.right.x*(i&1)+p.down.x*(i>>1),p.corner.y+p.right.y*(i&1)+p.down.y*(i>>1),p.corner.z+p.right.z*(i&1)+p.down.z*(i>>1),1).applyMatrix4(m);return [corner.x,corner.y,p.hud?0:(corner.z+corner.w)/2,corner.w];}));
    return {op:'vrFrame',near:this.head.near,far:this.head.far,tunnel:view.tunnel,mirror:view.settings.mirror,centers:this.eyes.map(e=>[e.projectionMatrix.elements[8]*-1,e.projectionMatrix.elements[9]*-1]),panels:panels.map(p=>({corners:place(p),area:[p.area[0]/imageSize[0],p.area[1]/imageSize[1],p.area[2]/imageSize[0],p.area[3]/imageSize[1]]}))};
  }
  end(){this.renderer.hbSetStereoSize(null);this.group.visible=false;}
  dispose(){this.end();this.group.removeFromParent();this.group.traverse(o=>o.geometry?.dispose());for(const m of Object.values(this.materials))m.dispose();}
}
