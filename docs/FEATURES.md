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
