// Gamepad / keyboard focus of game UI. Works on the painted hit boxes of NativeWidgetLayer; focus is kept per widget view,
// so closing a menu gives the one below it back its own focus. A packet is used only while a menu is active for its player.
import {nativeWidgetVisible} from './native-widget-assets.mjs';

const focusTypes=new Set(['Button','Slider','CheckBox','TextInput','ListView','TreeView']);
const commands=new Map([['arrowup','up'],['arrowdown','down'],['arrowleft','left'],['arrowright','right'],['gamepad_dpad_up','up'],['gamepad_dpad_down','down'],['gamepad_dpad_left','left'],['gamepad_dpad_right','right'],
  ['enter','confirm'],[' ','confirm'],['gamepad_facebutton_bottom','confirm'],['escape','back'],['gamepad_facebutton_right','back']]);
const sticks={gamepad_leftx:['left','right'],gamepad_lefty:['down','up']};
const vectors={up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]};
const repeatDelay=.4,repeatEvery=.1;
// Screen rectangle of a painted element (rotation and scale included).
const bounds=({w,h,matrix:m})=>{const xs=[0,w,0,w].map((x,i)=>m.a*x+m.c*(i>1?h:0)+m.e),ys=[0,w,0,w].map((x,i)=>m.b*x+m.d*(i>1?h:0)+m.f);return {x0:Math.min(...xs),x1:Math.max(...xs),y0:Math.min(...ys),y1:Math.max(...ys)};};
// Seen from outside its scroll box, an element scrolled out of view counts as being at the nearest edge of the box.
const seenFrom=(current,hit)=>{const clip=hit.clips?.at(-1),r=bounds(hit);if(!clip)return r;const c=bounds(clip),own=current.clips?.at(-1);if(own&&JSON.stringify(bounds(own))===JSON.stringify(c))return r;const x=v=>Math.min(c.x1,Math.max(c.x0,v)),y=v=>Math.min(c.y1,Math.max(c.y0,v));return {x0:x(r.x0),x1:x(r.x1),y0:y(r.y0),y1:y(r.y1)};};
// Nearest rectangle in a direction: distance between facing edges, sideways gaps count double, center offset breaks ties.
export function nearestInDirection(from,candidates,direction){
  const [dx,dy]=vectors[direction],along=dx?'x':'y',across=dx?'y':'x',sign=dx||dy,center=(r,a)=>(r[a+0]+r[a+1])/2;let best=null,bestScore=Infinity;
  for(const {rect,item} of candidates){
    const ahead=(center(rect,along)-center(from,along))*sign;if(ahead<=1)continue;
    const edge=sign>0?rect[along+0]-from[along+1]:from[along+0]-rect[along+1],gap=Math.max(0,rect[across+0]-from[across+1],from[across+0]-rect[across+1]);
    if(gap>0&&edge<-1)continue;
    const score=Math.max(0,edge)+2*gap+.1*Math.abs(center(rect,across)-center(from,across))+.01*ahead;if(score<bestScore){bestScore=score;best=item;}
  }
  return best;
}
export class NativeWidgetNavigation {
  constructor(layer){this.layer=layer;this.mode=undefined;this.players=1;this.playerOf=()=>0;this.reset();}
  reset(){this.menus=[];this.held=new Map();this.events=[];this.visible=false;this.ringKey='';}
  setMode(mode){this.mode=mode;}
  setPlayers(local){this.players=local?4:1;this.playerOf=local?packet=>local.packetPlayer(packet).index:()=>0;}
  view(owner,instance){const view=[...this.layer.views].find(v=>v.state.owner===owner&&v.state.instance===instance);if(!view)throw Error('메뉴로 열 위젯이 화면에 없어요. 먼저 UI 표시 노드로 보여 주세요: '+instance);return view;}
  node(view,name){const node=view.data.nodes.find(n=>n.id===name||n.name===name);if(!node)throw Error('위젯 요소가 없어요. 이름을 확인해 주세요: '+name);return node;}
  open(owner,instance,element){
    const view=this.view(owner,instance);for(const n of view.data.nodes)for(const key of ['navUp','navDown','navLeft','navRight'])if(n.properties[key])this.node(view,n.properties[key]);
    this.menus=[...this.menus.filter(v=>v!==view),view];this.visible=true;if(element){const node=this.node(view,element);if(!this.usable(node))throw Error('포커스할 수 없는 위젯 요소예요. 버튼·슬라이더·체크 상자·입력 상자·목록을 선택해 주세요: '+element);this.focusNode(view,node,view.player??0);}this.settle();
  }
  close(owner,instance){this.menus=this.menus.filter(v=>v.state.owner!==owner||v.state.instance!==instance);this.settle();}
  usable(node){const p=node.properties;return focusTypes.has(node.type)&&p.focusable!==false&&p.enabled!==false&&p.visible!==false;}
  // ponytail: widgets inside list rows are not separate stops; the list row itself is selected and confirmed.
  targets(view){return this.layer.hits.filter(h=>h.view===view&&!h.row&&h.enabled&&h.w>0&&h.h>0&&this.usable(h.node));}
  shown(view,player){if(view.disposed||!this.layer.views.has(view)||view.worldBox===false||(view.player??player)!==player)return false;const root=view.data.nodes.find(n=>!n.parent);return !!root&&nativeWidgetVisible(root,this.layer.touch);}
  active(player){
    if(this.mode==='game')return null;this.menus=this.menus.filter(v=>!v.disposed&&this.layer.views.has(v));
    return this.menus.findLast(v=>this.shown(v,player))||(this.mode==='ui'?[...this.layer.views].findLast(v=>!v.worldBox&&this.shown(v,player)&&this.targets(v).length):null)||null;
  }
  hit(view){return view.navFocus===undefined?null:this.targets(view).find(h=>h.node.id===view.navFocus)||null;}
  first(view){return this.targets(view).map(h=>({h,r:bounds(h)})).sort((a,b)=>Math.abs(a.r.y0-b.r.y0)>4?a.r.y0-b.r.y0:a.r.x0-b.r.x0)[0]?.h||null;}
  focusNode(view,node,player){
    if(view.navFocus===node.id&&(this.layer.focus?.node===node||player!==this.playerOf({device:'keyboard'})))return;
    const old=view.data.nodes.find(n=>n.id===view.navFocus);if(old&&old!==node)this.layer.event({view,node:old},'blur');
    view.navFocus=node.id;const hit=this.targets(view).find(h=>h.node===node)||{view,node,enabled:true,row:undefined};
    if(player===this.playerOf({device:'keyboard'}))this.layer.focus=hit; // typed text follows the keyboard player only
    this.layer.event(hit,'focus');this.layer.revision++;if(hit.matrix)this.reveal(hit);
    this.events.push({key:'onUiFocusChanged',owner:view.state.owner,args:{instance:view.state.instance,element:node.name,player}});
  }
  // Scroll boxes around a focused element follow it.
  reveal(hit){
    const nodes=new Map(hit.view.data.nodes.map(n=>[n.id,n])),box=bounds(hit);
    for(let at=nodes.get(hit.node.parent);at;at=nodes.get(at.parent)){
      const scroll=at.type==='ScrollBox'&&this.layer.scrollHits.find(h=>h.view===hit.view&&h.node===at&&h.max>0);if(!scroll)continue;
      const area=bounds(scroll),scale=scroll.h/Math.max(1,area.y1-area.y0),pad=8,offset=hit.view.scrollOffsets.get(at.id)||0;
      if(box.y0<area.y0+pad)this.layer.scrollTo(scroll,offset-(area.y0+pad-box.y0)*scale);else if(box.y1>area.y1-pad)this.layer.scrollTo(scroll,offset+(box.y1-area.y1+pad)*scale);
    }
  }
  // Every open menu that is active keeps a valid focus once it is painted.
  settle(){for(let player=0;player<this.players;player++){const view=this.active(player);if(view&&this.menus.includes(view)&&!this.hit(view)){const first=this.first(view);if(first)this.focusNode(view,first.node,view.player??player);}}}
  move(view,direction,player){
    const current=this.hit(view);if(!current){const first=this.first(view);if(first)this.focusNode(view,first.node,player);return;}
    const p=current.node.properties,vertical=direction==='up'||direction==='down';
    if(current.list&&view.options.acceptInput()){ // rows first; the list is left past its first or last row
      const list=current.list;list.update();const last=list.layout.rows.length-1,before=list.focus+':'+list.expanded.size;
      if(vertical?direction==='up'?list.focus>0:list.focus<last:list.tree)this.layer.listKey(current,'arrow'+direction);if(list.focus+':'+list.expanded.size!==before)return;
    }
    if(current.node.type==='Slider'&&!vertical){
      const step=Math.max(p.step||.01,Math.round((p.max-p.min)/20/(p.step||.01))*(p.step||.01)),value=Math.min(p.max,Math.max(p.min,Number((p.value+(direction==='right'?step:-step)).toFixed(6))));
      if(value!==p.value&&view.options.acceptInput()){p.value=value;this.layer.event(current,'changed');}return;
    }
    const explicit=p['nav'+direction[0].toUpperCase()+direction.slice(1)],named=explicit&&this.targets(view).find(h=>h.node.id===explicit||h.node.name===explicit);
    const next=named||nearestInDirection(bounds(current),this.targets(view).filter(h=>h!==current).map(item=>({item,rect:seenFrom(current,item)})),direction);if(next)this.focusNode(view,next.node,player);
  }
  press(view,player){
    const hit=this.hit(view);if(!hit||!view.options.acceptInput())return;
    if(hit.node.type==='Button'){const source='nav:'+player;this.layer.releaseTouch(source);this.layer.touches.set(source,hit);this.layer.event(hit,'pressed');}
    else if(hit.node.type==='CheckBox'){hit.node.properties.checked=!hit.node.properties.checked;this.layer.event(hit,'changed');}
    else if(hit.list)this.layer.listKey(hit,'enter');
  }
  release(view,player){const old=this.layer.releaseTouch('nav:'+player);if(old&&!view.disposed&&this.active(player)===view&&this.hit(view)?.node===old.node)this.layer.event(old,'click');}
  back(view,player){this.events.push({key:'onUiBack',owner:view.state.owner,args:{instance:view.state.instance,player}});}
  command(command,player=0){
    if(!['up','down','left','right','confirm','back'].includes(command))throw Error('UI 조작은 up, down, left, right, confirm, back 중 하나로 적어 주세요: '+command);
    const view=this.active(player);if(!view)return false;this.visible=true;this.layer.revision++;
    if(command==='confirm'){this.press(view,player);this.release(view,player);}else if(command==='back')this.back(view,player);else this.move(view,command,player);return true;
  }
  // true: the menu used the packet. Releases always reach the game too, so no key stays held there.
  input(packet){
    if(packet.key===undefined||!['keyboard','gamepad'].includes(packet.device))return false;
    const key=String(packet.key).toLowerCase(),id=(packet.source||packet.device)+'|'+key,player=this.playerOf(packet),stick=sticks[key],held=this.held.get(id);let command=commands.get(key);
    if(stick){const v=packet.value||0,limit=held?.35:.5;command=v>limit?stick[1]:v<-limit?stick[0]:null;}else if(!command)return false;
    if(!packet.value||!command){this.held.delete(id);if(held?.command==='confirm')this.release(held.view,held.player);}
    const view=this.active(player);if(!view)return false;
    const typing=packet.device==='keyboard'&&this.layer.focus?.node.type==='TextInput'&&this.layer.focus.view===view;if(typing&&[' ','enter','arrowleft','arrowright'].includes(key))return false;
    if(stick&&(!command||held?.command!==command))packet.value=0;
    if(!command||!packet.value&&!stick)return false;
    if(held?.command!==command){this.held.set(id,{command,view,player,wait:repeatDelay});this.visible=true;this.layer.revision++;if(command==='confirm')this.press(view,player);else if(command==='back')this.back(view,player);else this.move(view,command,player);return !stick;}
    return true;
  }
  step(delta){
    for(const [id,h] of this.held){if(!vectors[h.command])continue;if(this.active(h.player)!==h.view){h.wait=Infinity;continue;}h.wait-=delta;if(h.wait<=0){h.wait=Math.max(0,h.wait+repeatEvery);this.move(h.view,h.command,h.player);}}
    this.settle();const key=this.rings().map(r=>r.view.state.owner+r.view.state.instance+r.node.id).join();if(key!==this.ringKey){this.ringKey=key;this.layer.revision++;}
    return this.events.splice(0);
  }
  // Focus rings to paint; hidden while the mouse is used.
  rings(){if(!this.visible)return [];const rings=[];for(let player=0;player<this.players;player++){const view=this.active(player),node=view&&view.data.nodes.find(n=>n.id===view.navFocus);if(node&&!rings.some(r=>r.node===node))rings.push({view,node});}return rings;}
  focused(player=0){const view=this.active(player),node=view&&view.data.nodes.find(n=>n.id===view.navFocus);if(!node)return null;const p=node.properties;return {return:true,owner:view.state.owner,instance:view.state.instance,element:node.name,type:node.type,text:p.text||'',value:node.type==='CheckBox'?Number(p.checked):p.value};}
}
