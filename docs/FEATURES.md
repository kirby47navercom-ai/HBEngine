# 기능 모듈 (새 기능을 추가하는 방법)

새 엔진 기능은 `prototype/features/`에 자기 파일로 만들어요. 여러 작업을 동시에 해도 부딪히지 않고, 등록하면 편집기·실행기·배포본·AI(MCP)에 함께 나타나요.

- `prototype/features/<id>.js`: 데이터만. `feature={id,title,ai,components,nodes}`. `define.js`의 `pin`, `field`, `enabled`, `pure`, `action`, `event`를 써요.
- `prototype/features/<id>-runtime.js`: `runtime={id,create(host){return {services,step,dispose}}}`. `services[노드키](args,{binding,vm})`, `step(vm,delta,rawDelta)`(`delta`는 일시정지 때 0, 시간 배율 적용).
- `index.js`와 `runtime.js`에 import 한 줄, 목록 한 줄을 더해요.
- 이벤트는 `await vm.emit(binding,'onSomething',{...})`로 보내요. `vm.bindings.filter(b=>b.self===object.id)`가 그 오브젝트의 블루프린트예요.

## AI가 쓰기 쉽게

1. `ai`는 영어 한 문장: 무엇을 하는지, 단위(미터·초·도), 필요한 컴포넌트나 에셋.
2. 오류는 무엇이 잘못됐고 무엇을 하면 되는지 적어요. 조용히 무시하지 않아요.
3. 화면을 봐야만 아는 상태는 읽는 노드나 상태 값으로도 알 수 있게 해요. AI가 실행 결과를 확인할 수 있어야 해요.
4. 기본값만으로 동작해요. 필수 입력은 최소로 두고 범위를 `min`/`max`로 적어요.
5. 결과가 매번 같아야 해요. 무작위가 필요하면 시드를 받아요.

검사: `node tools/check-features.mjs`(등록 틀과 모든 기능의 설명 확인).

## 프로젝트 플러그인

엔진을 고치지 않고 한 프로젝트에만 기능을 더할 때는 프로젝트의 `Plugins/<이름>/`에 넣어요. 형식은 위의 기능 모듈과 같아요.

```
Plugins/Spin/
  plugin.json    {"name":"Spin","version":"1.0.0","engineVersion":"0.1.0","enabled":true,"description":"…",
                  "dependencies":{"Other":"1.0.0"},"commands":[{"id":"fix","title":"정리","script":"Scripts/fix.mjs"}]}
  feature.js     export const feature={title,ai,nodes:[action('Spin.turn',…)],components:{'Spin.Spinner':{…}}}
  runtime.js     export const runtime={create(host){return {services:{'Spin.turn'(args,{binding,vm}){…}},step,dispose}}}
  Content/       프로젝트에 Assets/Plugins/Spin/으로 보여요
  Source/        C++. 프로젝트에 Source/Plugins/Spin/으로 보여요
```

- 노드 key와 컴포넌트 이름은 `플러그인이름.이름`이에요. 도우미는 `import {action,field} from 'hbengine/define.js'`로 가져와요. 플러그인 폴더 밖의 파일은 상대 경로로 가져올 수 없어요.
- 버전은 `1.2.3` 형식이고, 같은 주 버전에서 적은 버전 이상이면 맞아요. 버전·의존성·코드 오류가 있는 플러그인은 이유를 보여주고 건너뛰어요.
- 꺼졌거나 없는 플러그인의 노드·컴포넌트는 값과 연결이 그대로 남고, 실행하면 그 노드에서 이유를 알려줘요. 배포는 켜 둔 플러그인이 하나라도 준비되지 않으면 멈춰요. 노드·컴포넌트 코드는 지금 Windows 게임에서만 실행돼요.

### 신뢰

플러그인 JavaScript는 엔진과 같은 권한으로 실행돼요. 그래서 프로젝트를 열기만 해서는 실행하지 않고, 사람이 편집기에서 플러그인마다 신뢰를 선택해야 해요. 결정은 프로젝트가 아니라 사용자 프로필(`plugin-trust.json`)에 프로젝트 위치·플러그인·코드 해시로 저장돼요. 코드(`Content` 밖의 모든 파일)가 바뀌거나 프로젝트를 다른 곳에서 열면 다시 물어요. AI 연결과 편집기 스크립트는 신뢰를 줄 수 없어요. 프로젝트의 C++(`Source/`)는 지금까지처럼 플레이·빌드를 누를 때만 컴파일하고, 플러그인의 C++는 신뢰한 뒤에만 포함해요.

## 편집기 스크립트

여러 에셋과 장면을 한 번에 고칠 때는 프로젝트의 `EditorScripts/*.mjs`를 써요. 첫 줄 주석이 목록에 보이는 이름이고, 플러그인의 `commands`도 같은 방식으로 실행돼요.

```js
// 모든 머테리얼 색 바꾸기
export default async function(hb){
  const {entries}=await hb.call('content.list',{folder:'Assets/Materials'});
  for(const [i,file] of entries.entries()){
    await hb.edit(file.path,data=>{data.surface.color=hb.args[0]||'#ffffff';});
    hb.progress(i+1,entries.length,file.name);
  }
}
```

- `hb.call(명령,값)`은 편집기·MCP와 같은 명령이에요. `hb.read(경로)`는 저장하지 않은 편집까지 포함한 문서, `hb.edit(경로,함수)`는 문서 편집, `hb.log`와 `hb.progress`는 창에 보이는 기록과 진행이에요.
- 한 번 실행한 편집은 문서마다 실행 취소 한 번으로 돌아가요. 편집기에서는 저장하지 않은 상태로 남고, 취소하거나 실패해도 그때까지의 편집은 실행 취소할 수 있어요.
- 스크립트 폴더도 플러그인처럼 신뢰해야 실행되고, 폴더의 파일이 하나라도 바뀌면 다시 물어요. 프로젝트 열기·만들기와 신뢰 결정은 스크립트에서 할 수 없어요.
- 명령줄: `node tools/run-editor-script.mjs <게임.hbproject> <이름 | 플러그인:명령> [인수 ...] [--json]`. 성공하면 저장하고 0, 스크립트 오류는 1, 시작하지 못하면 2로 끝나요.
