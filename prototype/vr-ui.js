// Game UI inside a VR scene. All widgets are drawn into one image as always; here they only get places in that image and a
// flat panel in the world. Screen widgets share one panel in front of the person, world widgets stand at their object.
import {Quaternion,Vector3} from 'three';
import {componentDefaults} from './scene-components.js';
import {sceneWorldMatrix} from './scene-runtime.js';
const hudSize=[1280,720],up=new Vector3(0,1,0);
const same=(a,b)=>a===b||!!a&&!!b&&['x','y','w','h'].every(k=>a[k]===b[k]);
export class VRWidgets {
  constructor(layer){this.layer=layer;this.panels=[];this.hudYaw=null;}
  // head: {p,q} in the world. Returns the panels and sets the image size (layer.vr.size).
  place(vm,head,settings){
    const {layer}=this,panels=[],facing=new Vector3(0,0,-1).applyQuaternion(head.q),yaw=Math.hypot(facing.x,facing.z)>.05?Math.atan2(-facing.x,-facing.z):this.hudYaw||0;
    // The screen panel waits until the person has turned well away from it, then comes along.
    if(this.hudYaw===null)this.hudYaw=yaw;let off=Math.atan2(Math.sin(yaw-this.hudYaw),Math.cos(yaw-this.hudYaw));if(Math.abs(off)>.6||this.following&&Math.abs(off)>.05){this.following=true;this.hudYaw+=off*.12;}else this.following=false;
    let hud=false,x=0,y=0,row=0;const tracked=[];
    for(const view of layer.views){
      const object=vm.object(view.state.owner),p=object?.components?.find(c=>c.type==='UIWidget'&&c.properties?.enabled!==false&&(c.properties?.instance||'HUD')===view.state.instance)?.properties;
      let box=null,region=null;if(p?.space==='tracked')tracked.push({view,object,p:{...componentDefaults('UIWidget'),...p}});else{hud=true;region={x:0,y:0,w:hudSize[0],h:hudSize[1]};this.set(view,box,region);}
    }
    let width=hudSize[0];y=hud?hudSize[1]:0;
    for(const {view,object,p} of tracked){
      const at=new Vector3(...p.worldOffset),matrix=sceneWorldMatrix(object,vm.objects);at.applyMatrix4(matrix);const distance=at.distanceTo(head.p),w=Math.ceil(p.drawWidth),h=Math.ceil(p.drawHeight);
      if(object.poolActive===false||object.visible===false||p.maxDistance>0&&distance>p.maxDistance||w>4096||h>4096){this.set(view,false,null);continue;}
      if(x&&x+w>Math.max(width,2048)){x=0;y+=row;row=0;}const box={x,y,w,h,depth:0};x+=w;row=Math.max(row,h);width=Math.max(width,x);this.set(view,box,null);
      const q=p.facing==='object'?new Quaternion().setFromRotationMatrix(matrix.clone().extractRotation(matrix)):new Quaternion().setFromAxisAngle(up,Math.atan2(head.p.x-at.x,head.p.z-at.z)),right=new Vector3(1,0,0).applyQuaternion(q),down=new Vector3(0,-1,0).applyQuaternion(q),s=p.unitsPerPixel;
      panels.push({view,widget:object.name||object.id,corner:at.addScaledVector(right,-w*s*p.pivotX).addScaledVector(down,-h*s*p.pivotY),right:right.multiplyScalar(w*s),down:down.multiplyScalar(h*s),area:[box.x,box.y,w,h]});
    }
    if(hud){const q=new Quaternion().setFromAxisAngle(up,this.hudYaw),w=settings.hudWidth,h=w*hudSize[1]/hudSize[0],right=new Vector3(1,0,0).applyQuaternion(q),center=new Vector3(0,-.05,-settings.hudDistance).applyQuaternion(q).add(head.p);
      panels.push({widget:'',hud:true,corner:center.addScaledVector(right,-w/2).addScaledVector(up,h/2),right:right.multiplyScalar(w),down:new Vector3(0,-h,0),area:[0,0,...hudSize]});}
    const size=[Math.min(4096,Math.ceil(width/256)*256),Math.min(4096,Math.max(16,Math.ceil((y+row)/16)*16))];if(y+row>4096&&!this.warned){this.warned=true;console.error('VR UI: 화면에 놓인 UI가 너무 커서 일부가 보이지 않아요. 표시 너비와 높이를 줄이세요.');}
    layer.vr={size,panels};this.panels=panels;return panels;
  }
  set(view,box,region){if(same(view.worldBox??null,box)&&same(view.region??null,region))return;view.worldBox=box;view.region=region;view.player=undefined;this.layer.revision++;if(box===false)view.resetControls();}
  // First panel along a ray; the screen panel counts only where it has a control, so it never blocks what is behind it.
  pick(from,direction,length){
    let best=null;for(const p of this.panels){
      const normal=p.right.clone().cross(p.down),along=normal.dot(direction);if(Math.abs(along)<1e-9)continue;const distance=normal.dot(p.corner.clone().sub(from))/along;if(distance<=0||distance>length||best&&distance>=best.distance)continue;
      const point=from.clone().addScaledVector(direction,distance),d=point.clone().sub(p.corner),u=d.dot(p.right)/p.right.lengthSq(),v=d.dot(p.down)/p.down.lengthSq();if(u<0||u>1||v<0||v>1)continue;
      const at=[Math.round(p.area[0]+u*p.area[2]),Math.round(p.area[1]+v*p.area[3])];if(p.hud&&!this.layer.hitAt(at))continue;best={distance,point,at,widget:p.widget};}
    return best;
  }
  input(packet){return this.layer.input({device:'mouse',vr:true,...packet});}
  point(hit){if(hit||this.over)this.input({pointer:{position:hit?hit.at:[-1,-1],size:this.layer.vr?.size||hudSize}});this.over=!!hit;}
  press(down){return !!this.input({key:'leftmousebutton',value:down?1:0});}
  scroll(value){this.input({key:'mousewheelaxis',value:value*.15});}
  leave(){if(!this.layer.vr)return;this.layer.vr=null;this.panels=[];this.hudYaw=null;for(const view of this.layer.views){view.region=null;view.worldBox=null;}this.layer.revision++;}
}
