import {NativeWidgetRasterWorker} from './native-widget-raster-worker.mjs';
import {NativeWidgetList} from './native-widget-lists.mjs';
import {nativeWidgetVisible,visibleWidgetAssets} from './native-widget-assets.mjs';
import {encodeNativeUIFrame,acknowledgeNativeUIFrame,resetNativeUIFrame,nativeUIFrameMemory} from './native-ui-frame.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createCanvas} from '@napi-rs/canvas';
import {NativeWidgetFonts} from './native-widget-fonts.mjs';
import {widgetScale,widgetDefaults,createWidgetAsset,createWidgetNode,widgetImageSource,widgetContainers} from '../prototype/ui-assets.js';
import {paintWidgetImage,paintWidgetText,widgetFlexBox,clearWidgetPaintCaches,beginWidgetPaint,invalidateWidgetTextState} from './native-widget-paint.mjs';
import {nativeWidgetImage,NativeWebPAnimation,NativeSVGImage} from './native-webp-animation.mjs';
import {stickValue} from '../prototype/virtual-controls.js';
import {videoSurface} from '../prototype/video-surface.js';
import {worldWidgetPlacement} from '../prototype/world-widget.js';
import {bindWidgetRow,widgetRowBindings,writeWidgetRowItem} from '../prototype/widget-row.js';
import {componentDefaults} from '../prototype/scene-components.js';
import {NativeWidgetNavigation} from './native-widget-navigation.mjs';

const interactive=new Set(['Button','TouchButton','Slider','CheckBox','TextInput','Joystick','DPad','TouchPad','ListView','TreeView']);
const textWidgets=new Set(['Text','Button','TouchButton','TextInput','CheckBox']);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const local=(hit,x,y)=>{const m=hit.matrix,d=m.a*m.d-m.b*m.c,dx=x-m.e,dy=y-m.f;return d?[(m.d*dx-m.c*dy)/d,(m.a*dy-m.b*dx)/d]:[Infinity,Infinity];};
const within=(hit,x,y)=>{const [lx,ly]=local(hit,x,y);return lx>=0&&ly>=0&&lx<hit.w&&ly<hit.h;};
const contains=(hit,x,y)=>hit.enabled&&within(hit,x,y)&&(hit.clips||[]).every(clip=>within(clip,x,y));

export class NativeWidgetLayer {
 constructor(pack,send,{profile=false,rawFrames=false,rasterPackage,rasterPipe,queued}={}){this.profile=profile;this.rawFrames=rawFrames;this.raster=rasterPackage?new NativeWidgetRasterWorker(this,rasterPackage,queued,rasterPipe):null;this.pack=pack;this.send=send;this.views=new Set();this.ownedViews=new Set();this.images=new Map();this.fontStore=new NativeWidgetFonts(pack);this.fonts=this.fontStore.families;this.stamp='';this.hits=[];this.pointer=[0,0];this.focus=null;this.down=null;this.uiFrames=0;this.revision=1;this.scrollHits=[];this.modifiers={};this.touch=false;this.touches=new Map();this.rowImages=new Set();this.rowFonts=new Set();this.videoRects={};this.navigation=new NativeWidgetNavigation(this);}
 legacy=(key,a,b,vm)=>{this.legacyWidgets??=new Map();if(key==='createWidget'){if(!['Text','Button','Panel'].includes(a.class))throw Error('지원 위젯 클래스: Text, Button, Panel');const id=crypto.randomUUID(),data=createWidgetAsset(a.class),node=createWidgetNode(a.class,'value');data.nodes.push(node);const view=this.create(data,{acceptInput:()=>vm.active&&!vm.stopping,event:()=>{},input:()=>{}},{owner:id,instance:id});this.views.delete(view);this.legacyWidgets.set(id,view);vm.objects.push({id,name:a.class,kind:'widget',visible:false,position:[0,0,0],rotation:[0,0,0],scale:[1,1,1]});return {widget:id};}const view=this.legacyWidgets.get(a.widget);if(!view)throw Error('위젯 참조가 없어요.');if(key==='setText'){view.data.nodes[1].properties.text=a.text;vm.object(a.widget).text=a.text;this.raster?.invalidate(view);}else{this.views.add(view);vm.object(a.widget).visible=true;}this.revision++;return {};};
 // Frame stats text (Show Frame Stats node), drawn top-right over the game UI.
 setStats=text=>{if(this.statsText===text)return;this.statsText=text||null;this.revision++;};
 flash=({color})=>{const layer=this,entry={color,alpha:1};this.flashes??=new Set();this.flashes.add(entry);this.revision++;return {style:{set opacity(v){entry.alpha=Number(v);layer.revision++;}},remove(){layer.flashes.delete(entry);layer.revision++;}};};
 create=(data,options,state)=>{const thisLayer=this,view={data,options,state,nativeSnapshotsReady:()=>this.raster?.trustSnapshots(view),elements:new Map(),lists:new Map(),scrollOffsets:new Map(),update:nodes=>{this.revision++;this.raster?.invalidate(view,nodes);if(this.down?.view===view&&(this.down.node.properties.enabled===false||this.down.node.properties.visible===false))this.release();for(const [source,hit] of this.touches)if(hit.view===view&&(!nativeWidgetVisible(hit.node,this.touch)||hit.node.properties.enabled===false))this.releaseTouch(source);},fontsReady:async(assets=visibleWidgetAssets(data,view.assetScale||1,this.touch))=>{if(view.disposed)return;const revision=this.fontStore.revision;await this.fontStore.prepare(assets);this.defaultFont=this.fontStore.defaultsReady;if(this.fontStore.revision!==revision&&this.canvas)clearWidgetPaintCaches(this.canvas.getContext('2d'));if(view.disposed){this.pruneFonts();return;}for(const name of assets.images)if(!this.images.has(name))this.images.set(name,await nativeWidgetImage(this.pack.readBytes?await this.pack.readBytes(name):await fs.readFile(await this.pack.resolve(name))));this.pruneImages();this.pruneFonts();},endFrame:()=>{},resetControls:()=>{if(this.down?.view===view)this.release();for(const [source,hit] of this.touches)if(hit.view===view)this.releaseTouch(source);},dispose:()=>{if(view.disposed)return;view.disposed=true;this.raster?.forget(view);view.resetControls();for(const list of view.lists.values())list.dispose();view.lists.clear();this.views.delete(view);this.ownedViews.delete(view);this.hits=this.hits.filter(hit=>hit.view!==view);this.scrollHits=this.scrollHits.filter(hit=>hit.view!==view);if(this.scrollDrag?.view===view)this.scrollDrag=null;this.pruneImages();this.pruneFonts();this.revision++;if(this.focus?.view===view)this.focus=null;}};for(const node of data.nodes)view.elements.set(node.id,{get scrollTop(){return view.scrollOffsets.get(node.id)||0;},set scrollTop(value){if(!Number.isFinite(value))throw Error('스크롤 위치를 확인하세요.');view.scrollOffsets.set(node.id,Math.max(0,value));thisLayer.revision++;},querySelector:()=>null,focus:()=>{const hit=this.hits.find(h=>h.view===view&&h.node===node);this.event(this.focus,'blur');this.focus=hit;view.navFocus=node.id;this.event(hit,'focus');}});for(const node of data.nodes)if(['ListView','TreeView'].includes(node.type))view.lists.set(node.id,new NativeWidgetList(node,{changed:node=>view.options.event(node,'changed'),invalidate:()=>{this.revision++;this.raster?.invalidate(view,new Set([node]));}}));const prepare=view.fontsReady;let assetStamp,assetPlan,assetPlanKey;
view.visibleAssets=(scale=view.assetScale||1)=>{const planKey=view.nativeAssetRevision===undefined?null:scale+':'+view.nativeAssetRevision+':'+this.touch;if(planKey===null||planKey!==assetPlanKey){assetPlan=visibleWidgetAssets(data,scale,this.touch);assetPlanKey=planKey;}return assetPlan;};
view.fontsReady=async(scale=view.assetScale||1)=>{view.assetScale=scale;if(this.raster?.supports())return;const assets=view.visibleAssets(scale),stamp=Number(assets.text)+':'+[...assets.fonts].sort().join('\0')+':'+[...assets.images].sort().join('\0');if(stamp===assetStamp&&(!assets.text||this.fontStore.defaultsReady)&&[...assets.fonts].every(name=>this.fonts.has(name))&&[...assets.images].every(name=>this.images.has(name)))return;await prepare(assets);assetStamp=stamp;};this.ownedViews.add(view);this.views.add(view);this.revision++;return view;};
 async prepareAssets(assets){
  const revision=this.fontStore.revision;await this.fontStore.prepare(assets);this.defaultFont=this.fontStore.defaultsReady;
  if(this.fontStore.revision!==revision&&this.canvas)clearWidgetPaintCaches(this.canvas.getContext('2d'));
  for(const name of assets.images){this.rowImages.add(name);if(!this.images.has(name))this.images.set(name,await nativeWidgetImage(this.pack.readBytes?await this.pack.readBytes(name):await fs.readFile(await this.pack.resolve(name))));}
  for(const name of assets.fonts)this.rowFonts.add(name);
 }
 pruneFonts(){const used=new Set(this.rowFonts);for(const view of this.views)for(const name of view.visibleAssets().fonts)used.add(name);const before=this.fontStore.revision;this.fontStore.prune(used);if(this.canvas&&before!==this.fontStore.revision)clearWidgetPaintCaches(this.canvas.getContext('2d'));}
 pruneImages(){const used=new Set(this.rowImages);for(const view of this.ownedViews)for(const name of visibleWidgetAssets(view.data,view.assetScale||1,this.touch).images)used.add(name);for(const name of this.images.keys())if(!used.has(name)){this.images.get(name)?.dispose?.();this.images.delete(name);}}
 event(hit,type){
  this.revision++;
  if(!hit)return;
  const row=hit.row;
  if(!row){
   this.raster?.invalidate(hit.view,new Set([hit.node]));
   if(hit.view.options.acceptInput())hit.view.options.event(hit.node,type);
   return;
  }
  if(!hit.view.options.acceptInput())return;
  let item=row.item;
  if(row.node.properties.rowWriteback){
   const next=writeWidgetRowItem(item,row.bindings,hit.node,type);
   if(next!==item&&row.list.editRow(row.index,next)){item=row.item=next;this.raster?.invalidate(hit.view,new Set([row.node]));}
  }
  hit.view.options.event({...hit.node,id:row.node.id,rowIndex:row.index,rowElement:hit.node.name,rowItem:item},type);
 }
 placeWorld(vm,camera,width,height){
  const local=vm.localPlayers,regions=local?.regions(),splits=camera?.userData.gameViews;
  for(const view of this.views){
   // Split screen: a player's widget is laid out in that player's region.
   const player=local?view.playerChoice??local.objectPlayer(view.state.owner)??-1:-1,part=regions?.get(player);view.player=part?player:undefined;
   const next=part?{x:part[0]*width,y:part[1]*height,w:part[2]*width,h:part[3]*height}:null,had=view.region;if(!next!==!had||next&&(next.x!==had.x||next.y!==had.y||next.w!==had.w||next.h!==had.h)){view.region=next;this.revision++;}
   const object=vm.object(view.state.owner),component=object?.components?.find(row=>row.type==='UIWidget'&&row.properties?.enabled!==false&&(row.properties?.instance||'HUD')===view.state.instance);
   const p=component?.properties;
   if(p?.space!=='tracked'&&view.worldBox==null)continue;
   let box=null;
   if(p?.space==='tracked'){
    const settings={...componentDefaults('UIWidget'),...p};
    // ponytail: with several views a tracked widget is shown in one of them (its player's, else the first that sees it).
    let placed={visible:false};for(const v of splits||[{camera,region:[0,0,1,1]}]){if(v.overlay||part&&splits&&(v.region[0]!==part[0]||v.region[1]!==part[1]))continue;placed=worldWidgetPlacement(object,vm.objects,v.camera,v.region[2]*width,v.region[3]*height,settings);if(placed.visible){placed.x+=v.region[0]*width;placed.y+=v.region[1]*height;break;}}
    if(placed.visible){
     const w=settings.drawWidth*placed.scale,h=settings.drawHeight*placed.scale;
     box={x:placed.x-w*settings.pivotX,y:placed.y-h*settings.pivotY,w,h,depth:placed.depth};
    }else box=false;
   }
   const old=view.worldBox;
   if(old!==box&&(!old||!box||old.x!==box.x||old.y!==box.y||old.w!==box.w||old.h!==box.h||old.depth!==box.depth)){
    view.worldBox=box;this.revision++;
    if(box===false)view.resetControls();
   }
  }
 }
 setTouch(enabled){
  if(this.touch===enabled)return;
  this.touch=enabled;this.revision++;
  if(!enabled)for(const source of this.touches.keys())this.releaseTouch(source);
 }
 sameHit(a,b){return !!a&&!!b&&a.view===b.view&&(a.row&&b.row?a.row.node.id===b.row.node.id&&a.row.index===b.row.index&&a.node.id===b.node.id:!a.row&&!b.row&&a.node===b.node);}
 pressed(target){for(const hit of this.touches.values())if(this.sameHit(hit,target))return true;return false;}
 releaseInput(){this.navigation.held.clear();this.modifiers={};this.release();for(const source of this.touches.keys())this.releaseTouch(source);}
 releaseTouch(source){
  if(this.listDrag?.source===source)this.cancelListDrag();
  const hit=this.touches.get(source);
  if(!hit)return null;
  this.touches.delete(source);this.virtual(hit,0,0,false,source);this.event(hit,'released');return hit;
 }
 touchInput(packet){
  if(!packet.source)return false;
  if(packet.cancelled)return !!this.releaseTouch(packet.source);
  if(!packet.pointer)return false;
  const {source,key,value}=packet,point=packet.pointer.position;
  const current=this.touches.get(source);
  if(current&&!key){
   if(this.moveListDrag(source,point))return true;
   if(current.view.disposed||!nativeWidgetVisible(current.node,this.touch)||current.node.properties.enabled===false||!current.view.options.acceptInput()){this.releaseTouch(source);return true;}
   this.virtual(current,...point,true,source);if(current.node.type==='Slider')this.slider(current,point);return true;
  }
  if(key!=='leftmousebutton')return false;
  const hit=this.hits.findLast(row=>contains(row,...point)&&nativeWidgetVisible(row.node,this.touch)&&row.node.properties.enabled!==false&&row.view.options.acceptInput());
  if(value){
   if(!hit)return false;
   if(current)this.releaseTouch(source);
   if(!this.sameHit(this.focus,hit)){this.event(this.focus,'blur');this.focus=hit;this.event(hit,'focus');}
   this.pointerFocus(hit);this.touches.set(source,hit);this.event(hit,'pressed');this.virtual(hit,...point,true,source);
   if(hit.node.type==='Slider')this.slider(hit,point);
   if(hit.list)this.beginListDrag(hit,source,point);
   return true;
  }
  const moved=this.finishListDrag(source,point);
  const old=this.releaseTouch(source);
  if(moved)return true;
  if(!old)return false;
  if(this.sameHit(hit,old)){
   if(hit.list){
    const [x,y]=local(hit,...point),offset=hit.view.scrollOffsets.get(hit.node.id)||0;
    if(old.pressedRow===hit.list.layout.at((y+offset)/hit.scale))hit.list.click(x,y,hit.scale,offset,this.modifiers);
   }else if(hit.node.type==='CheckBox'){hit.node.properties.checked=!hit.node.properties.checked;this.event(hit,'changed');}
   else if(['Button','TouchButton'].includes(hit.node.type))this.event(hit,'click');
  }
  return true;
 }
 release(){this.scrollDrag=null;this.cancelListDrag();const hit=this.down;if(!hit)return;this.down=null;this.virtual(hit,0,0,false);this.event(hit,'released');}
 virtual(hit,x,y,pressed,contact=''){if(!hit)return;const p={...widgetDefaults,...hit.node.properties},type=hit.node.type,source=contact||'native-ui:'+hit.view.state.owner+':'+hit.node.id,write=(key,value)=>hit.view.options.input(key,value,source);if(type==='TouchButton'){write(p.inputKey,pressed?1:0);return;}if(!['Joystick','DPad','TouchPad'].includes(type))return;const point=local(hit,x,y);let [ax,ay]=pressed?stickValue(clamp(point[0]/(hit.w/2)-1,-1,1),clamp(1-point[1]/(hit.h/2),-1,1),p.deadZone):[0,0];if(type==='DPad'){ax=Math.round(ax);ay=Math.round(ay);}if(p.inputMode==='axes'||type==='TouchPad'){write(p.axisX,ax);write(p.axisY,ay);}else{write(p.keyRight,Math.max(0,ax));write(p.keyLeft,Math.max(0,-ax));write(p.keyUp,Math.max(0,ay));write(p.keyDown,Math.max(0,-ay));}}
 cancelListDrag(){
  if(this.listDrag?.active)this.revision++;
  this.listDrag=null;this.listDrop=null;
 }
 beginListDrag(hit,source,point){
  const offset=hit.view.scrollOffsets.get(hit.node.id)||0;
  hit.pressedRow=hit.list.layout.at((local(hit,...point)[1]+offset)/hit.scale);
  if(hit.node.properties.reorderable&&!this.listDrag){
   const selection=hit.list.dragSelection(hit.pressedRow);
   if(selection)this.listDrag={source,hit,point:[...point],selection,active:false};
  }
 }
 listDestination(drag,point){
  const origin=drag.hit;
  origin.list.update();
  if(origin.view.disposed||origin.list.items!==drag.selection.items||!origin.node.properties.reorderable||!origin.view.options.acceptInput())return null;
  const hit=this.hits.findLast(hit=>hit.list&&hit.list.tree===origin.list.tree&&hit.node.properties.reorderable&&hit.view.options.acceptInput()&&contains(hit,...point)&&
   (hit.list===origin.list||origin.node.properties.transferGroup&&hit.node.properties.transferGroup===origin.node.properties.transferGroup));
  if(!hit)return null;
  const offset=hit.view.scrollOffsets.get(hit.node.id)||0;
  return {hit,...hit.list.dropLocation(local(hit,...point)[1],hit.scale,offset)};
 }
 moveListDrag(source,point){
  const drag=this.listDrag;
  if(drag?.source!==source||!drag.active&&Math.hypot(point[0]-drag.point[0],point[1]-drag.point[1])<5)return false;
  drag.active=true;this.listDrop=this.listDestination(drag,point);this.revision++;return true;
 }
 finishListDrag(source,point){
  const drag=this.listDrag;
  if(drag?.source!==source)return false;
  const drop=drag.active?this.listDestination(drag,point):null;
  this.cancelListDrag();
  if(drop){
   const from=drag.hit.list;
   try{from.transferItems(drop.hit.list,from.tree?drag.selection.keys:drag.selection.indices,drop.parent,drop.destination);}
   catch(error){drag.hit.view.options.error?.(error);}
  }
  return drag.active;
 }
 scrollLocal(hit){const m=hit.matrix,d=m.a*m.d-m.b*m.c,dx=this.pointer[0]-m.e,dy=this.pointer[1]-m.f;return [(m.d*dx-m.c*dy)/d,(m.a*dy-m.b*dx)/d];}
 scrollTo(hit,value){const next=clamp(value,0,hit.max);if(next!==hit.view.scrollOffsets.get(hit.node.id)){hit.view.scrollOffsets.set(hit.node.id,next);this.revision++;}return true;}
 pointerFocus(hit){if(hit&&!hit.row)hit.view.navFocus=hit.node.id;if(this.navigation.visible){this.navigation.visible=false;this.revision++;}}
 listKey(hit,key){if(!hit.list.key(key,this.modifiers))return false;const list=hit.list,y=list.offset(list.focus)*hit.scale,bottom=list.offset(list.focus+1)*hit.scale,top=hit.view.scrollOffsets.get(hit.node.id)||0;if(Number.isFinite(y)){if(y<top)this.scrollTo(hit,y);else if(bottom>top+hit.h)this.scrollTo(hit,bottom-hit.h);}return true;}
 hitAt(point){return this.hits.findLast(row=>contains(row,...point)&&row.view.options.acceptInput());}
 input(packet){
  if(this.vr&&packet.device==='mouse'&&!packet.vr)return false; // in VR a hand points at the UI (prototype/vr-ui.js)
  if(packet.device==='touch')return this.touchInput(packet);
  if(packet.device==='keyboard'&&['shift','control','alt'].includes(packet.key))this.modifiers[packet.key==='shift'?'shiftKey':packet.key==='control'?'ctrlKey':'altKey']=Boolean(packet.value);
  if(this.navigation.input(packet))return true;
  if(packet.device==='keyboard'&&packet.value&&this.focus?.list&&this.focus.enabled&&this.focus.node.properties.enabled!==false&&this.focus.node.properties.visible!==false&&this.focus.view.options.acceptInput()){if(this.listKey(this.focus,packet.key))return true;}

  if(packet.device==='mouse'&&String(packet.key).toLowerCase()==='mousewheelaxis'){const hit=this.scrollHits.findLast(h=>h.max>0&&contains(h,...this.pointer)&&h.view.options.acceptInput());return hit?this.scrollTo(hit,(hit.view.scrollOffsets.get(hit.node.id)||0)-packet.value*48):false;}
  if(packet.pointer){this.pointer=packet.pointer.position;if(this.scrollDrag){const hit=this.scrollDrag;if(hit.view.disposed||!hit.view.options.acceptInput()){this.scrollDrag=null;return false;}return this.scrollTo(hit,(this.scrollLocal(hit)[1]-hit.grab)/(hit.h-hit.thumb)*hit.max);}const hover=this.hits.findLast(h=>contains(h,...this.pointer));if((hover||this.hover)&&!this.sameHit(hover,this.hover)){this.hover=hover;this.revision++;}if(this.down){if(this.moveListDrag('mouse',this.pointer))return true;this.virtual(this.down,...this.pointer,true);if(this.down.node.type==='Slider')this.slider(this.down);}if(packet.key===undefined)return;}if(packet.device==='mouse'&&packet.key==='leftmousebutton'){
   if(!packet.value&&this.scrollDrag){this.scrollDrag=null;return true;}
   if(packet.value){const hit=this.scrollHits.findLast(h=>h.max>0&&contains(h,...this.pointer)&&this.scrollLocal(h)[0]>=h.w-12&&h.view.options.acceptInput());if(hit){const y=this.scrollLocal(hit)[1],top=(hit.view.scrollOffsets.get(hit.node.id)||0)/hit.max*(hit.h-hit.thumb);hit.grab=y>=top&&y<=top+hit.thumb?y-top:hit.thumb/2;this.scrollDrag=hit;return this.scrollTo(hit,(y-hit.grab)/(hit.h-hit.thumb)*hit.max);}}
  const hit=this.hits.findLast(h=>contains(h,...this.pointer)&&h.view.options.acceptInput());if(packet.value){this.release();if(!this.sameHit(this.focus,hit)){this.event(this.focus,'blur');this.focus=hit;this.event(hit,'focus');}this.pointerFocus(hit);this.down=hit;if(hit?.list)this.beginListDrag(hit,'mouse',this.pointer);this.event(hit,'pressed');this.virtual(hit,...this.pointer,true);if(hit?.node.type==='Slider')this.slider(hit);}else{const old=this.down,moved=this.finishListDrag('mouse',this.pointer);this.release();if(moved)return true;if(this.sameHit(hit,old)){if(hit.list){const [x,y]=local(hit,...this.pointer),offset=hit.view.scrollOffsets.get(hit.node.id)||0;if(old.pressedRow===hit.list.layout.at((y+offset)/hit.scale))hit.list.click(x,y,hit.scale,offset,this.modifiers);}else if(hit.node.type==='CheckBox'){hit.node.properties.checked=!hit.node.properties.checked;this.event(hit,'changed');}else if(['Button','TouchButton'].includes(hit.node.type))this.event(hit,'click');}}return !!hit;}if(packet.device==='keyboard'&&packet.value&&this.focus?.enabled&&this.focus.node.properties.enabled!==false&&this.focus?.node.type==='TextInput'){const p=this.focus.node.properties;if(packet.key==='backspace'){p.text=Array.from(p.text||'').slice(0,-1).join('');this.event(this.focus,'changed');}else if(packet.key==='enter')this.event(this.focus,'submit');return true;}return false;}
 // IME preview: the focused TextInput shows committed text + composition without firing changed events;
 // a committed result replaces the preview and an IME still composing the next syllable is shown again after it.
 composition(text){const f=this.focus;if(f?.node.type!=='TextInput'||!f.enabled||f.node.properties.enabled===false)return;const p=f.node.properties;if(this.compositionNode!==f.node){this.compositionBase=p.text||'';this.compositionNode=f.node;}this.compositionText=text;p.text=Array.from(this.compositionBase+text).slice(0,p.maxLength??256).join('');if(!text)this.compositionNode=null;}
 text(text){const node=this.compositionNode,pending=node&&this.focus?.node===node?this.compositionText:'';if(node){node.properties.text=this.compositionBase;this.compositionNode=null;}this.commitText(text);if(pending)this.composition(pending);}
 commitText(text){if(this.focus?.node.type!=='TextInput'||!this.focus.enabled||this.focus.node.properties.enabled===false||this.focus.node.properties.visible===false||!this.focus.view.options.acceptInput())return;const p=this.focus.node.properties;p.text=Array.from((p.text||'')+text).slice(0,p.maxLength??256).join('');this.event(this.focus,'changed');}
 slider(hit,point=this.pointer){const p=hit.node.properties,step=p.step||.01,next=clamp(p.min+Math.round(clamp(local(hit,...point)[0]/hit.w,0,1)*(p.max-p.min)/step)*step,p.min,p.max);if(next!==p.value){p.value=next;this.event(hit,'changed');}}
 async draw(width,height,pixelRatio=1){
  if(this.raster?.supports())return this.raster.draw(width,height,pixelRatio);if(this.raster)await this.raster.fallback();
  const start=this.profile?performance.now():0;let assetsMS=0;
  for(const animation of this.activeAnimations||[])if(await animation.advance(performance.now()))this.revision++;
  const stamp=width+':'+height+':'+pixelRatio+':'+this.revision;if(stamp===this.stamp){if(this.profile)this.lastProfile={changed:false,assetsMS:0,paintMS:0,encodeMS:0,submitMS:0,totalMS:performance.now()-start};return;}if(!this.canvas&&!this.views.size&&!this.flashes?.size&&!this.statsText){this.stamp=stamp;return;}
  this.pruneFonts();const canvas=this.canvas??=createCanvas(width,height);if(canvas.width!==width)canvas.width=width;if(canvas.height!==height)canvas.height=height;const ctx=canvas.getContext('2d');ctx.clearRect(0,0,width,height);const rings=this.navRings||this.navigation.rings();this.videoRects={};this.hits=[];this.scrollHits=[];this.activeAnimations=new Set();if(this.layout)this.layout.length=0;
  let rowNodes=0;this.rowImages.clear();this.rowFonts.clear();
  const finishPaint=beginWidgetPaint(ctx);try{const views=[...this.views].filter(view=>view.worldBox!==false);
  if(views.some(view=>view.worldBox))views.sort((a,b)=>(b.worldBox?.depth??-2)-(a.worldBox?.depth??-2));
  for(const view of views){
   const root=view.data.nodes.find(node=>!node.parent);if(root&&!nativeWidgetVisible(root,this.touch))continue;
   const pad=view.data.safeArea?view.data.safeAreaPadding||[0,0,0,0]:[0,0,0,0];
   const area=view.worldBox||view.region||{x:0,y:0,w:width,h:height};
   const box={x:area.x+pad[3]*pixelRatio,y:area.y+pad[0]*pixelRatio,w:area.w-(pad[1]+pad[3])*pixelRatio,h:area.h-(pad[0]+pad[2])*pixelRatio};
   const viewScale=pixelRatio*widgetScale(view.data,(view.data.scaleRule?area.w:box.w)/pixelRatio,(view.data.scaleRule?area.h:box.h)/pixelRatio),children=new Map();const assetStart=this.profile?performance.now():0;await view.fontsReady(viewScale);if(this.profile)assetsMS+=performance.now()-assetStart;
   if(view.nativeTreeRevision!==undefined&&view.nativeTreePlan?.revision===view.nativeTreeRevision){for(const [key,list]of view.nativeTreePlan.children)children.set(key,list);}else{for(const n of view.data.nodes){const list=children.get(n.parent)||[];list.push(n);children.set(n.parent,list);}for(const list of children.values())list.sort((a,b)=>(a.slot.zIndex||0)-(b.slot.zIndex||0));if(view.nativeTreeRevision!==undefined)view.nativeTreePlan={revision:view.nativeTreeRevision,children};}const clips=[];
   const draw=async(node,parentBox,parentType='Canvas',index=0,siblings=[],parentEnabled=true,parentMatrix,tree=children,row)=>{
    if(!nativeWidgetVisible(node,this.touch))return;const p=node.properties,scale=row?.scale??viewScale;
    const reference=p.widgetReferenceSize,fit=reference?Math.min(parentBox.w/(reference[0]*scale),parentBox.h/(reference[1]*scale)):1,r=reference?{x:parentBox.x,y:parentBox.y,w:reference[0]*scale,h:reference[1]*scale}:node.parent?widgetFlexBox(node,parentBox,parentType,index,siblings,scale):parentBox,{x,y,w,h}=r;if(w<=0||h<=0)return;const active=parentEnabled&&p.enabled;
    if(parentMatrix&&node.type==='Text'&&!tree.has(node.id)&&!reference&&!this.layout&&this.focus?.node!==node&&this.down?.node!==node&&p.borderWidth===0&&p.background.length===9&&p.background.endsWith('00')){if(!p.text)return;const m=parentMatrix,alpha=ctx.globalAlpha;ctx.translate(x+w/2,y+h/2);ctx.rotate((p.rotation??widgetDefaults.rotation)*Math.PI/180);ctx.scale(...(p.scale??widgetDefaults.scale));ctx.translate(-w/2,-h/2);ctx.globalAlpha=alpha*p.opacity;paintWidgetText(ctx,node.type,p,w,h,scale,p.font?'"'+this.fonts.get(p.font)+'"':'"HBSystemUI", "HBKorean"');ctx.setTransform(m);ctx.globalAlpha=alpha;return;}

    invalidateWidgetTextState(ctx);ctx.save();ctx.globalAlpha*=p.opacity;if(reference){ctx.translate(x,y);ctx.scale(fit,fit);}else{ctx.translate(x+w/2,y+h/2);ctx.rotate((p.rotation??widgetDefaults.rotation)*Math.PI/180);ctx.scale(...(p.scale??widgetDefaults.scale));ctx.translate(-w/2,-h/2);}
    let matrix;const matrixOf=()=>matrix??=ctx.getTransform(),needsHit=interactive.has(node.type)||node.type==='ScrollBox'||this.layout||this.focus?.node===node||this.down?.node===node,hit=needsHit?{view,node,x,y,w,h,enabled:active,matrix:matrixOf(),scale,clips:[...clips],row}:null;if(this.sameHit(this.focus,hit))this.focus=hit;if(this.sameHit(this.down,hit)){hit.pressedRow=this.down.pressedRow;this.down=hit;}if(interactive.has(node.type))this.hits.push(hit);if(this.touches.size)for(const [source,previous] of this.touches)if(this.sameHit(hit,previous)){hit.pressedRow=previous.pressedRow;this.touches.set(source,hit);}if(this.layout){const xs=[0,w,0,w].map((vx,i)=>matrix.a*vx+matrix.c*([0,0,h,h][i])+matrix.e),ys=[0,w,0,w].map((vx,i)=>matrix.b*vx+matrix.d*([0,0,h,h][i])+matrix.f);this.layout.push({id:node.id,x:Math.min(...xs),y:Math.min(...ys),w:Math.max(...xs)-Math.min(...xs),h:Math.max(...ys)-Math.min(...ys),...(this.preview?{scale}:{})});}
    const border=p.borderWidth*scale;const fillColor=(this.sameHit(this.down,hit)||this.touches.size&&this.pressed(hit))?p.pressed:this.sameHit(this.hover,hit)&&node.type==='Button'?p.hover:p.background;if(fillColor.length!==9||!fillColor.endsWith('00')){ctx.fillStyle=fillColor;ctx.beginPath();ctx.roundRect(0,0,w,h,Math.min(p.radius*scale,w/2,h/2));ctx.fill();}if(border){ctx.strokeStyle=p.borderColor;ctx.lineWidth=border;ctx.beginPath();ctx.roundRect(border/2,border/2,Math.max(0,w-border),Math.max(0,h-border),Math.max(0,p.radius*scale-border/2));ctx.stroke();}
    for(const name of node.type==='ProgressBar'?[p.backgroundTexture,p.fillTexture]:['Image','Button','TouchButton'].includes(node.type)?[widgetImageSource(p,scale)]:[]){const svg=this.images.get(name);if(svg instanceof NativeSVGImage){const m=matrixOf();await svg.prepare(w*Math.hypot(m.a,m.b),h*Math.hypot(m.c,m.d));}}
    const image=name=>{const value=this.images.get(name);if(value instanceof NativeSVGImage)return value.image;if(value instanceof NativeWebPAnimation){this.activeAnimations.add(value);return value.canvas;}return value;};if(node.type==='ProgressBar'&&image(p.backgroundTexture))ctx.drawImage(image(p.backgroundTexture),0,0,w,h);
    if(node.type==='Image'&&p.texture?.startsWith(videoSurface)){const m=matrixOf(),xs=[m.e,m.a*w+m.e,m.c*h+m.e,m.a*w+m.c*h+m.e],ys=[m.f,m.b*w+m.f,m.d*h+m.f,m.b*w+m.d*h+m.f],left=Math.min(...xs),top=Math.min(...ys);this.videoRects[p.texture.slice(videoSurface.length)]=[left/width,top/height,(Math.max(...xs)-left)/width,(Math.max(...ys)-top)/height];ctx.save();ctx.globalAlpha=1;ctx.globalCompositeOperation='destination-out';ctx.fillStyle='#000';ctx.beginPath();ctx.roundRect(0,0,w,h,Math.min(p.radius*scale,w/2,h/2));ctx.fill();ctx.restore();}
    else if(['Image','Button','TouchButton'].includes(node.type))paintWidgetImage(ctx,image(widgetImageSource(p,scale)),w,h,p,scale);
    if(node.type==='ProgressBar'||node.type==='Slider'){
     const t=clamp((p.value-p.min)/(p.max-p.min||1),0,1);ctx.fillStyle=p.accent;
     if(node.type==='Slider'){ctx.fillRect(0,h*.4,w,h*.2);ctx.beginPath();ctx.arc(w*t,h*.5,h*.25,0,Math.PI*2);ctx.fill();}
     else {ctx.save();const reverse=['rightToLeft','bottomToTop'].includes(p.fillDirection),vertical=['topToBottom','bottomToTop'].includes(p.fillDirection);ctx.beginPath();if(p.fillDirection==='radial'){ctx.moveTo(w/2,h/2);ctx.arc(w/2,h/2,Math.hypot(w,h),-Math.PI/2,-Math.PI/2+Math.PI*2*t);ctx.closePath();}else ctx.rect(vertical?0:reverse?w*(1-t):0,vertical&&reverse?h*(1-t):0,vertical?w:w*t,vertical?h*t:h);ctx.clip();if(image(p.fillTexture))ctx.drawImage(image(p.fillTexture),0,0,w,h);else ctx.fillRect(0,0,w,h);ctx.restore();}
    }
    if(node.type==='CheckBox'){const size=20*scale,top=(h-size)/2;ctx.strokeStyle=p.color;ctx.lineWidth=scale;ctx.strokeRect(0,top,size,size);if(p.checked){ctx.fillStyle=p.accent;ctx.fillRect(3*scale,top+3*scale,size-6*scale,size-6*scale);}}
    if(textWidgets.has(node.type))paintWidgetText(ctx,node.type,p,w,h,scale,p.font?'"'+this.fonts.get(p.font)+'"':'"HBSystemUI", "HBKorean"');
    if(!row&&['ListView','TreeView'].includes(node.type)){
     const list=view.lists.get(node.id),template=node.rowTemplate,rows=template?[]:null;
     list.node=node;hit.list=list;
     const metrics=list.paint(ctx,w,h,scale,p.font?'"'+this.fonts.get(p.font)+'"':'"HBSystemUI", "HBKorean"',view.scrollOffsets.get(node.id)||0,this.listDrop?.hit.node===node&&this.listDrop.hit.view===view?this.listDrop:null,rows);
     Object.assign(hit,metrics);view.scrollOffsets.set(node.id,metrics.offset);this.scrollHits.push(hit);
     if(rows){
      const bindings=widgetRowBindings(p.rowBindings||'{}',template),budget=view.options.rowBudget?.maxNodes??8192;
      ctx.save();ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();clips.push(hit);
      for(const entry of rows){
       if(template.nodes.length>budget-rowNodes)break;
       rowNodes+=template.nodes.length;
       const data=bindWidgetRow(structuredClone(template),template,bindings,entry.row.item,entry.index),tree=new Map();
       const owner={node,list,index:entry.index,item:entry.row.item,bindings,scale:widgetScale(data,entry.w/pixelRatio,entry.h/pixelRatio)*pixelRatio};
       for(const child of data.nodes){const group=tree.get(child.parent)||[];group.push(child);tree.set(child.parent,group);}
       for(const group of tree.values())group.sort((a,b)=>(a.slot.zIndex||0)-(b.slot.zIndex||0));
       await this.prepareAssets(visibleWidgetAssets(data,owner.scale,this.touch));
       const area={x:entry.x,y:entry.y,w:entry.w,h:entry.h};
       ctx.save();ctx.beginPath();ctx.rect(area.x,area.y,area.w,area.h);ctx.clip();
       clips.push({w:area.w,h:area.h,matrix:ctx.getTransform().translate(area.x,area.y)});
       for(const root of tree.get('')||[])await draw(root,area,'Canvas',0,[],active,undefined,tree,owner);
       clips.pop();ctx.restore();
      }
      clips.pop();ctx.restore();
     }
     if(hit.max>0){ctx.fillStyle=p.color;ctx.fillRect(w-8,hit.offset/hit.max*(h-hit.thumb),6,hit.thumb);}
    }
    if(!row&&rings.some(r=>r.node===node&&r.view===view)){const line=3*scale,color=p.focusColor??widgetDefaults.focusColor;for(const [style,width,out]of[['#000000'+(color.length===9?color.slice(7):'c0'),line*1.7,line/2],[color,line,line/2]]){ctx.strokeStyle=style;ctx.lineWidth=width;ctx.beginPath();ctx.roundRect(-out,-out,w+2*out,h+2*out,Math.min(p.radius*scale+out,w/2,h/2));ctx.stroke();}}
    const list=tree.get(node.id)||[],absolute=['Canvas','Panel','Widget','NamedSlot'].includes(node.type),padding=absolute?0:widgetContainers.has(node.type)?p.padding*scale:0,childBox={x:x+border+padding,y:y+border+padding,w:w-2*(border+padding),h:h-2*(border+padding),gap:p.gap*scale,columns:p.columns};
    let scroll;
    if(node.type==='ScrollBox'){const bottom=Math.max(h,...list.map((child,i)=>{const r=widgetFlexBox(child,childBox,node.type,i,list,scale);return r.y+r.h-y;})),max=Math.max(0,bottom-h),offset=clamp(view.scrollOffsets.get(node.id)||0,0,max);view.scrollOffsets.set(node.id,offset);scroll={...hit,max,offset,thumb:Math.min(h,Math.max(24,h*h/bottom))};this.scrollHits.push(scroll);ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();ctx.translate(0,-offset);clips.push(hit);}
    ctx.translate(-x,-y);const childMatrix=list.some(node=>node.type==='Text')?ctx.getTransform():undefined;for(let i=0;i<list.length;i++)await draw(list[i],childBox,node.type,i,list,active,childMatrix,tree,row);
    if(scroll)clips.pop();if(scroll?.max>0){ctx.translate(x,y+scroll.offset);ctx.globalAlpha*=.65;ctx.fillStyle=p.color;ctx.fillRect(w-8,scroll.offset/scroll.max*(h-scroll.thumb),6,scroll.thumb);}ctx.restore();invalidateWidgetTextState(ctx);
   };
   for(const root of children.get('')||[])await draw(root,box);
  }
  for(const [source,hit] of this.touches)if(!this.hits.includes(hit))this.releaseTouch(source);
  for(const flash of this.flashes||[]){ctx.fillStyle='rgba('+flash.color.slice(0,3).map(v=>Math.round(v*255)).join(',')+','+flash.color[3]*flash.alpha+')';ctx.fillRect(0,0,width,height);}
  if(this.statsText){ctx.save();ctx.font='bold 14px sans-serif';ctx.textAlign='right';ctx.textBaseline='top';const w=ctx.measureText(this.statsText).width;ctx.fillStyle='rgba(0,0,0,.55)';ctx.fillRect(width-w-20,8,w+12,22);ctx.fillStyle='#7fff7f';ctx.fillText(this.statsText,width-14,12);ctx.restore();}
  }finally{finishPaint();}
  this.pruneImages();this.pruneFonts();
  if(this.preview){this.stamp=stamp;return;}
  const encoding=this.profile?{}:undefined,painted=this.profile?performance.now():0,frame=await encodeNativeUIFrame(canvas,{raw:this.rawFrames,timing:encoding}),encoded=this.profile?performance.now():0;if(!frame){this.stamp=stamp;if(this.profile)this.lastProfile={changed:true,submitted:false,pixelsUnchanged:true,assetsMS,paintMS:painted-start-assetsMS,encodeMS:encoded-painted,submitMS:0,totalMS:encoded-start};return;}let acknowledgment;try{acknowledgment=await this.send('ui',frame);if(frame.encoding)acknowledgeNativeUIFrame(canvas,frame);}catch(error){resetNativeUIFrame(canvas);throw error;}if(this.profile){const end=performance.now();this.lastProfile={changed:true,submitted:true,encoding:frame.encoding||"png",pixelBytes:(frame.rect?frame.rect[2]*frame.rect[3]:width*height)*4,wireBytes:Buffer.isBuffer(frame.pixels)?frame.pixels.length:undefined,encodingSteps:encoding,assetsMS,paintMS:painted-start-assetsMS,encodeMS:encoded-painted,submitMS:end-encoded,nativeDecodeMS:acknowledgment?.nativeUiDecodeMS||0,nativePresentMS:acknowledgment?.nativeUiPresentMS||0,totalMS:end-start};}this.uiFrames++;this.stamp=stamp;
 }

 diagnostics(){if(this.raster?.active)return {...this.raster.stats,frames:this.uiFrames,instances:this.views.size,hitTargets:this.hits.length,rasterWorker:this.raster.diagnostics(),...this.profile?{timing:this.lastProfile}:{}};return {frames:this.uiFrames,instances:this.views.size,hitTargets:this.hits.length,images:this.images.size,fonts:this.fontStore.diagnostics(),sourceImagePixels:[...this.images.values()].reduce((n,image)=>n+(image.width||image.canvas?.width||image.image?.width||0)*(image.height||image.canvas?.height||image.image?.height||0),0),frameMemory:this.canvas?nativeUIFrameMemory(this.canvas):{acknowledgedBytes:0,scratchBytes:0,pendingBytes:0},...this.profile?{timing:this.lastProfile}: {}};}

 dropLegacy(){for(const view of this.legacyWidgets?.values()||[])view.dispose();this.legacyWidgets?.clear();this.flashes?.clear();this.revision++;}
 dispose(){if(this.raster){const raster=this.raster;this.raster=null;return raster.dispose().then(()=>this.dispose());}this.dropLegacy();for(const view of [...this.ownedViews])view.dispose();const fontsDisposed=this.fontStore.dispose();for(const image of this.images.values())image.dispose?.();this.activeAnimations?.clear();this.images.clear();this.fonts.clear();this.hits=[];this.focus=null;if(this.canvas){resetNativeUIFrame(this.canvas);clearWidgetPaintCaches(this.canvas.getContext('2d'));this.canvas.width=1;this.canvas.height=1;this.canvas=null;}return fontsDisposed;}
}
