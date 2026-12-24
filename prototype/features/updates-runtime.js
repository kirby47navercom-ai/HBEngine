const off='업데이트는 Windows로 빌드한 게임에서만 동작해요.';
export const runtime={id:'updates',create({hooks}){
  // hooks.updates: tools/game-updates.mjs, one for the whole run of a packaged game.
  const updates=()=>hooks.updates,own=[],refuse=step=>{own.push(['onUpdateFailed',{step,reason:off}]);};
  return {services:{
    updateCheck(){updates()?void updates().check():refuse('check');},
    updateDownload(a){updates()?void updates().download(Number.isInteger(a.limit)&&a.limit>0?a.limit:0):refuse('download');},
    updateCancel(){updates()?.cancel();},
    updateRestart(){hooks.restartGame?hooks.restartGame():refuse('restart');},
    updateInfo(){const i=updates()?.info();return i?{state:i.state,version:i.version,current:i.current,notes:i.notes,megabytes:i.bytes/1048576,percent:i.bytes?Math.min(100,i.received/i.bytes*100):0,last:i.last,reason:i.reason}:{state:'off',version:'',current:'',notes:'',megabytes:0,percent:0,last:'',reason:off};},
  },async step(vm){for(const [name,args] of [...own.splice(0),...(updates()?.poll()||[])])for(const binding of [...vm.bindings])await vm.emit(binding,name,args);}};
}};
