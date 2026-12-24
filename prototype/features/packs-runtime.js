export const runtime={id:'packs',create({hooks}){
  // hooks.packs: tools/content-packs.mjs, one for the whole run.
  const packs=()=>hooks.packs,done=[];let live=true;
  const work=(id,job,event)=>{void Promise.resolve().then(()=>{if(!packs())throw Error('콘텐츠 팩은 Windows 게임과 편집기 플레이에서 쓸 수 있어요.');return job();}).then(()=>{if(live)done.push(event());},error=>{if(live)done.push(['onContentPackFailed',{pack:id,reason:error.message}]);});};
  return {services:{
    contentPackList(){return {return:packs()?.ids()||[]};},
    contentPackInfo(a){const i=packs()?.info(String(a.pack??''));return i?{mounted:i.state==='mounted',state:i.state,title:i.title,version:i.version,reason:i.reason,unsigned:i.mod}:{mounted:false,state:'missing',title:'',version:'',reason:'',unsigned:false};},
    contentPackAssets(a){return {return:packs()?.assets(String(a.pack??''),String(a.kind||''))||[]};},
    contentPackMount(a){const id=String(a.pack??'');work(id,()=>packs().mount(id),()=>['onContentPackMounted',{pack:id,title:packs().info(id).title}]);},
    contentPackUnmount(a,{vm}){const id=String(a.pack??'');work(id,()=>{const used=text=>{for(const [,name] of text.matchAll(/"((?:Assets|Source)\/[^"\\]+)"/g))if(packs().packOf(name)===id)return name;return '';},at=used(JSON.stringify(vm.hooks.scenePath||''))||vm.objects.map(o=>used(JSON.stringify(o))).find(Boolean);if(at)throw Error('지금 쓰고 있는 콘텐츠 팩이에요: '+at+'. 기본 게임의 장면을 연 뒤 분리해 주세요.');return packs().unmount(id);},()=>['onContentPackUnmounted',{pack:id}]);},
  },async step(vm){for(const [name,args] of done.splice(0))for(const binding of [...vm.bindings])await vm.emit(binding,name,args);},dispose(){live=false;}};
}};
