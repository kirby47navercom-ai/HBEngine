// Who used the game thread's time in a frame. A performance run (tools/performance-test.mjs) sets frameCost.active before
// the world starts; everything else pays one null check. Time is exclusive: a section never contains what it called.
// Names: a system ('physics', 'navigation', 'feature:crowd', ...), or blueprintKey(...) for one node of one object.
export const frameCost={active:null};
export const blueprintKey=(asset,object,node)=>'bp\t'+asset+'\t'+object+'\t'+node;
export class FrameCost{
  constructor(now=()=>performance.now()){this.now=now;this.rows=null;this.stack=[];this.at=0;}
  begin(name='engine'){this.rows=new Map();this.stack=[name];this.at=this.now();}
  cut(){const now=this.now(),name=this.stack.at(-1);if(name!==undefined)this.rows?.set(name,(this.rows.get(name)||0)+now-this.at);this.at=now;}
  // The next part of the current section.
  stage(name){if(!this.rows)return;this.cut();this.stack[this.stack.length-1]=name;}
  // A section inside the current one. leave() takes what enter() returned, so an error or a canceled node cannot unbalance it.
  enter(name){if(!this.rows)return 0;this.cut();return this.stack.push(name);}
  leave(depth){if(!this.rows||!depth||this.stack.length<depth)return;this.cut();this.stack.length=depth-1;}
  end(){if(!this.rows)return new Map();this.cut();const rows=this.rows;this.rows=null;this.stack=[];return rows;}
}
export async function costOf(name,work){const cost=frameCost.active;if(!cost)return work();const depth=cost.enter(name);try{return await work();}finally{cost.leave(depth);}}
