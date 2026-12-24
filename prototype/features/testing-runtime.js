// The test runner sets testSession.current={check(),fail(message),finish(message)} for one run; without it a failed check is a log line.
export const testSession={current:null};
const show=v=>{const s=typeof v==='string'?JSON.stringify(v):Array.isArray(v)&&v.every(Number.isFinite)?'['+v.map(n=>+n.toFixed(4)).join(', ')+']':typeof v==='number'?String(+v.toFixed(6)):JSON.stringify(v);return s?.length>200?s.slice(0,200)+'…':s;};
const equal=(a,b)=>Object.is(a,b)||a===b||!!a&&!!b&&typeof a==='object'&&typeof b==='object'&&Array.isArray(a)===Array.isArray(b)&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k]));
export const runtime={id:'testing',create(){
  const fail=(message,{binding,vm})=>{if(testSession.current)testSession.current.fail(message);else vm.hooks.log?.('테스트 검사 실패('+binding.root.name+'): '+message,vm);};
  const check=(ok,detail,a,context)=>{testSession.current?.check();if(!ok)fail((a.message?a.message+' · ':'')+detail,context);return {};};
  return {services:{
    assertTrue:(a,c)=>check(a.condition===true,'조건이 거짓이에요',a,c),
    assertEqual:(a,c)=>check(equal(a.actual,a.expected),'값 '+show(a.actual)+', 기대값 '+show(a.expected),a,c),
    assertNear:(a,c)=>check(Math.abs(a.actual-a.expected)<=a.tolerance,'값 '+show(a.actual)+', 기대값 '+show(a.expected)+' ± '+show(a.tolerance),a,c),
    assertNearVector:(a,c)=>check(Math.hypot(...a.actual.map((v,i)=>v-a.expected[i]))<=a.tolerance,'값 '+show(a.actual)+', 기대값 '+show(a.expected)+' ± '+show(a.tolerance),a,c),
    finishTest(a){testSession.current?.finish(a.message);return {};},
    failTest(a,c){fail(a.message||'Fail Test 노드에 닿았어요',c);testSession.current?.finish();return {};},
  }};
}};
