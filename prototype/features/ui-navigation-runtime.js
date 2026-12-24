// The layout and focus live in the native UI layer (tools/native-widget-navigation.mjs), given as hooks.uiNavigation.
// Runs without that layer (logic-only runs, the browser player) have no layout: actions do nothing and nothing is focused.
export const runtime={id:'uinavigation',create({hooks}){
  const navigation=hooks.uiNavigation,owner=(a,b)=>!a.target||a.target==='self'?b.self:a.target;
  return {services:{
    uiOpenMenu(a,{binding}){navigation?.open(owner(a,binding),a.instance||'HUD',a.element);},
    uiCloseMenu(a,{binding}){navigation?.close(owner(a,binding),a.instance||'HUD');},
    uiNavigate(a,{vm}){navigation?.setMode(vm.inputMode);navigation?.command(a.command,a.player||0);},
    uiFocusedWidget(a,{vm}){navigation?.setMode(vm.inputMode);return navigation?.focused(a.player||0)||{return:false,owner:'',instance:'',element:'',type:'',text:'',value:0};},
  },async step(vm,delta,rawDelta){
    if(!navigation)return;navigation.setMode(vm.inputMode);
    for(const {key,owner,args} of navigation.step(rawDelta))for(const binding of vm.bindings.filter(b=>b.self===owner))await vm.emit(binding,key,args);
  },dispose(){navigation?.reset();}};
}};
