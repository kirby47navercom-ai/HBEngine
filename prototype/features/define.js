// Helpers for feature modules (data only: no three, no DOM, so the editor, the runtime and AI tools can all load them).
// value: what an unconnected input starts with (else the type's zero value).
export const pin=(id,label,type='exec',array=false,value)=>({id,label,type,array,...(value===undefined?{}:{default:value})});
export const input=(id,label,type,value)=>pin(id,label,type,false,value);
export const field=(label,type,value,options={})=>({label,type,default:value,...options});
export const enabled=()=>field('활성화','checkbox',true);
export const assetField=(label,assetKind)=>field(label,'asset','',{assetKind});
const node=(key,title,ko,group,inputs,outputs,ai)=>({key,title,ko,group,inputs,outputs,ai,service:true,keywords:title+' '+ko+' '+ai});
// pure: evaluated when read. action: runs on exec. event: fired with vm.emit(binding,key,args).
export const pure=(key,title,ko,group,inputs,outputs,ai)=>node(key,title,ko,group,inputs,outputs,ai);
export const action=(key,title,ko,group,inputs=[],outputs=[],ai='')=>node(key,title,ko,group,[pin('exec','실행'),...inputs],[pin('then','다음'),...outputs],ai);
export const event=(key,title,ko,group,outputs=[],ai='')=>({key,title,ko,group,kind:'event',inputs:[],outputs:[pin('then','실행'),...outputs],ai,keywords:title+' '+ko+' '+ai});
