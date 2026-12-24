export const runtime={id:'character-movement',create(host){
  const physics=async(vm,method)=>{const system=host.physics(vm);if(!system[method])throw Error('이 노드에는 Rapier 물리가 필요해요.');await system.ready();return system;};
  return {services:{
    async crouch(a,{binding,vm}){(await physics(vm,'crouch')).crouch(host.target(a,binding,vm),true);},
    async unCrouch(a,{binding,vm}){(await physics(vm,'crouch')).crouch(host.target(a,binding,vm),false);},
    isCrouched(a,{binding,vm}){const o=host.target(a,binding,vm);return {return:!!o.crouched,blocked:!!o.standBlocked};},
    async launchCharacter(a,{binding,vm}){(await physics(vm,'launch')).launch(host.target(a,binding,vm),a.velocity,a.overrideHorizontal,a.overrideVertical);},
    isGrounded(a,{binding,vm}){return {return:!!host.target(a,binding,vm).grounded};}},
  // Landings of the previous physics step reach the graphs here, before this frame's physics.
  async step(vm,delta){if(!(delta>0))return;for(const {object,speed,height} of host.physics(vm).takeLandings?.()||[])if(vm.object(object.id)===object)for(const binding of vm.bindings.filter(b=>b.self===object.id))await vm.emit(binding,'onLanded',{speed,height});}
  };
}};
