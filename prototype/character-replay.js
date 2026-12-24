// Repeats the last commands of a predicted character after the server corrected it. The character runs alone in a small
// physics world next to copies of the solid things around it, so nothing else in the game moves twice.
// ponytail: other moving bodies stand still during a replay (at most a few hundred milliseconds); a wrong guess about one
// is corrected by the next server state.
import {characterVelocity} from './character-velocity.js';
const xyz=v=>({x:v[0],y:v[1],z:v[2]??0}),array=v=>[v.x,v.y,v.z??0];
export class CharacterReplay{
  constructor(){this.world=null;this.copies=new Map();this.pawn=null;this.last=null;}
  open(space,dim,gravity,step){
    if(this.world&&this.R===space.R&&this.dim===dim)return;this.dispose();this.R=space.R;this.dim=dim;this.world=new this.R.World(dim===2?{x:gravity[0],y:gravity[1]}:xyz(gravity));this.world.timestep=step;this.world.numSolverIterations=space.world.numSolverIterations;
  }
  copy(collider,body){
    const R=this.R,desc=new R.ColliderDesc(collider.shape);desc.setFriction(collider.friction()).setRestitution(collider.restitution()).setFrictionCombineRule(collider.frictionCombineRule()).setRestitutionCombineRule(collider.restitutionCombineRule());return this.world.createCollider(desc,body);
  }
  body(kind,source){const R=this.R,desc=kind==='fixed'?R.RigidBodyDesc.fixed():R.RigidBodyDesc.dynamic();const p=source.translation();if(this.dim===2)desc.setTranslation(p.x,p.y);else desc.setTranslation(p.x,p.y,p.z);desc.setRotation(source.rotation());return this.world.createRigidBody(desc);}
  // Solid colliders the character could reach, copied once and moved to where they are now.
  surround(space,record,center,reach,collides){
    const keep=new Set(),own=[...record.colliders.values()].filter(c=>!c.collider.isSensor()),shape=this.dim===2?new this.R.Cuboid(reach,reach):new this.R.Cuboid(reach,reach,reach),rotation=this.dim===2?0:{x:0,y:0,z:0,w:1};
    for(const c of space.colliders.values()){
      if(c.softBody||c.collider.isSensor()||c.object===record.object||c.p.collisionMode==='query'||!own.some(o=>collides(this.dim,o.collider.handle,c.collider.handle))||!c.collider.intersectsShape(shape,xyz(center),rotation))continue;
      let row=this.copies.get(c.collider);if(!row){const body=this.body('fixed',c.collider);row={body,collider:this.copy(c.collider,body)};this.copies.set(c.collider,row);}
      row.body.setTranslation(c.collider.translation(),false);row.body.setRotation(c.collider.rotation(),false);row.body.setEnabled(true);keep.add(c.collider);
    }
    for(const [source,row] of this.copies)if(!keep.has(source)){if(source.isValid?.()===false||this.copies.size>512){this.world.removeRigidBody(row.body);this.copies.delete(source);}else row.body.setEnabled(false);}
  }
  // state: characterState of the server. commands: [{direction,jump,crouch}] after it. Returns the states after each one.
  run(physics,object,state,commands){
    const info=physics.characterMove(object);if(!info)return null;const {move,record,axes,gravity,step}=info,results=[];
    if(!record){let {position,velocity}=state;for(const c of commands){velocity=characterVelocity({move,velocity,direction:c.direction,maxSpeed:info.maxSpeed,axes,step});position=position.map((v,i)=>v+velocity[i]*step);results.push({...state,position,velocity});}return results;}
    const space=physics.space(record.dim),dim=record.dim;this.open(space,dim,gravity,step);
    const speed=Math.max(Math.hypot(...state.velocity),info.maxSpeed||0),reach=Math.min(100,2+(speed+3)*step*(commands.length+1));this.surround(space,record,state.position,reach,(d,a,b)=>physics.collides(d,a,b));
    if(this.pawn)this.world.removeRigidBody(this.pawn);const main=record.body,body=this.pawn=this.body('dynamic',main),own=[];
    for(const c of record.colliders.values())if(!c.collider.isSensor()){const copy=this.copy(c.collider,body),center=c.p.center.map((v,i)=>v*object.scale[i]);copy.setTranslationWrtParent(dim===2?{x:center[0],y:center[1]}:xyz(center));copy.setDensity(c.collider.density());own.push(copy);}
    if(!own.length)body.setAdditionalMass(main.mass(),true);body.setGravityScale(main.gravityScale(),true);body.setLinearDamping(main.linearDamping());
    if(dim===2)body.lockRotations(true,true);else body.lockRotations(true,true);
    body.setTranslation(dim===2?{x:state.position[0],y:state.position[1]}:xyz(state.position),true);body.setLinvel(dim===2?{x:state.velocity[0],y:state.velocity[1]}:xyz(state.velocity),true);
    let grounded=state.grounded,launched=state.launched>=0?state.launched:undefined;
    for(const c of commands){
      const velocity=characterVelocity({move,velocity:array(body.linvel()),direction:c.direction,maxSpeed:object.crouched&&move.crouchSpeed!==undefined?move.crouchSpeed:info.maxSpeed,axes,step,launch:launched,jump:c.jump&&grounded&&!object.crouched});
      body.setLinvel(dim===2?{x:velocity[0],y:velocity[1]}:xyz(velocity),true);this.world.step();
      grounded=false;for(const a of own)this.world.contactPairsWith(a,b=>{this.world.contactPair(a,b,(manifold,flipped)=>{const n=manifold.normal();if(manifold.numContacts()&&(flipped?n.y:-n.y)>.5)grounded=true;});});
      if(launched!==undefined)launched=launched>=2&&grounded?undefined:launched+1;
      results.push({position:array(body.translation()),velocity:array(body.linvel()),grounded,crouched:!!object.crouched,launched:launched??-1,ground:state.ground});
    }
    return results;
  }
  dispose(){this.world?.free();this.world=null;this.copies.clear();this.pawn=null;}
}
