# HBEngine 기본 노드 전체 목록

기본 노드 **1241개**, 실제 공통 C++ API **810개**. 변수·사용자 함수/매크로·C++ 공개 선언·통신 시그니처에서 생성되는 추가 노드는 별도다. 이 문서는 tools/generate-catalog.mjs가 실제 등록 테이블에서 생성한다.

모든 노드에 실행 경로가 있다. 서비스가 필요한 노드는 아래 범위와 [BP 구현 상태](BLUEPRINT_SPEC.md)를 따른다. 실행 경로가 존재한다는 뜻을 모든 시스템의 native 구현 완료로 해석하지 않는다. 새 공통 221개 함수는 실제 C++/JS 결과 비교를 수행한다.

[공식 흐름 제어](https://dev.epicgames.com/documentation/unreal-engine/flow-control-in-unreal-engine?lang=en-US), [공식 String 라이브러리](https://dev.epicgames.com/documentation/unreal-engine/API/Runtime/Engine/UKismetStringLibrary), [Epic 4.27 배열 노드](https://dev.epicgames.com/documentation/en-us/unreal-engine/array-nodes?application_version=4.27)를 제작 흐름 참고 자료로 사용했다. 아래 함수 구현은 HB 자체 코드다.

## 분야별 수

| 분야 | 노드 | 공통 C++ |
| --- | ---: | ---: |
| 이벤트 | 23 | 0 |
| 클래스 | 2 | 0 |
| 흐름 제어 | 17 | 0 |
| 디버그 | 7 | 0 |
| 게임 창 | 11 | 0 |
| 입력 | 16 | 12 |
| 변환 | 28 | 27 |
| 벡터 | 38 | 34 |
| 수학 | 56 | 50 |
| 배열 | 104 | 88 |
| 물리 | 16 | 14 |
| 오브젝트 | 20 | 8 |
| C++ 공개 함수 | 1 | 0 |
| 오디오 | 25 | 19 |
| 사용자 정의 | 2 | 0 |
| 시간 | 18 | 15 |
| 비교 | 8 | 4 |
| 논리 | 8 | 3 |
| 컴포넌트 | 15 | 12 |
| 문자열 | 26 | 19 |
| 애니메이션 | 2 | 0 |
| 머테리얼 | 8 | 8 |
| 렌더링 | 17 | 14 |
| 장면 | 4 | 2 |
| 설정 | 4 | 0 |
| 카메라 | 9 | 4 |
| UI | 25 | 20 |
| 업적 | 9 | 0 |
| 레벨 | 2 | 0 |
| 체력 | 4 | 0 |
| 게임플레이 | 11 | 9 |
| 피해 | 2 | 0 |
| 흐름 | 1 | 0 |
| 맵 | 7 | 0 |
| 충돌 | 2 | 0 |
| 저장 | 8 | 3 |
| 스플라인 | 14 | 0 |
| 캐릭터 이동 | 6 | 0 |
| 컨트롤 릭 | 8 | 0 |
| 군중 | 19 | 0 |
| 온라인|HTTP | 5 | 0 |
| 온라인|JSON | 2 | 0 |
| 환경|안개 | 2 | 0 |
| 렌더링|외곽선 | 2 | 0 |
| 온라인|플랫폼 | 7 | 0 |
| 온라인|순위표 | 5 | 0 |
| 온라인|클라우드 저장 | 6 | 0 |
| 온라인|로비 | 14 | 0 |
| 온라인|업데이트 | 10 | 0 |
| 온라인|콘텐츠 팩 | 8 | 0 |
| 물리|파괴 | 7 | 0 |
| 물리|래그돌 | 10 | 0 |
| 물리|부드러운 물체 | 5 | 0 |
| 렌더링|레이 트레이싱 | 3 | 0 |
| 게임플레이|로컬 플레이어 | 10 | 0 |
| UI|메뉴 | 7 | 0 |
| 테스트 | 6 | 0 |
| 렌더링|품질 | 4 | 0 |
| 렌더링|업스케일 | 3 | 0 |
| 이펙트 | 9 | 0 |
| 영상 | 11 | 0 |
| VR | 13 | 0 |
| 환경|물 | 8 | 0 |
| 환경|바람 | 2 | 0 |
| 월드|파티션 | 6 | 0 |
| 온라인|세션 | 18 | 0 |
| 온라인|멀티플레이 | 7 | 0 |
| 정수 | 14 | 14 |
| 벡터2 | 20 | 20 |
| 회전 | 9 | 9 |
| 색상 | 10 | 10 |
| 게임 | 6 | 6 |
| 데이터 | 2 | 2 |
| 네트워크 | 6 | 6 |
| 2D 이동 | 1 | 1 |
| 투사체 | 4 | 4 |
| 화면 설정 | 1 | 1 |
| UI|위젯 | 1 | 1 |
| UI|목록 | 6 | 6 |
| UI|지역화 | 3 | 3 |
| 오브젝트 풀 | 3 | 3 |
| 입력 액션 | 8 | 8 |
| 2D 스프라이트 | 25 | 25 |
| 2D 조명 | 38 | 38 |
| 2D 그림자 | 13 | 13 |
| 2D 타일맵 | 13 | 13 |
| 물리 천 | 7 | 7 |
| 물리 2D 로프 | 7 | 7 |
| 물리 관절 | 6 | 6 |
| 물리 차량 | 8 | 8 |
| 물리 질의 | 7 | 7 |
| AI | 23 | 23 |
| 상태 머신 | 11 | 11 |
| 메시 모프 | 3 | 3 |
| 3D 골격 조회 | 6 | 6 |
| 3D 소켓 조회 | 7 | 7 |
| 애니메이션 그래프 | 41 | 41 |
| 애니메이션 상태 | 8 | 8 |
| 애니메이션 동기화 | 3 | 3 |
| 2D 뼈 변형 | 7 | 7 |
| 2D IK | 14 | 14 |
| 몽타주 | 13 | 13 |
| 애니메이션 최적화 | 4 | 4 |
| 시퀀스 | 26 | 26 |
| AI 내비게이션 | 7 | 7 |
| AI 감지 | 3 | 3 |
| 파티클 | 10 | 10 |
| 능력|속성 | 3 | 3 |
| 능력|세트 | 1 | 1 |
| 능력 | 6 | 6 |
| 능력|효과 | 9 | 9 |
| AI|EQS | 5 | 5 |
| 게임플레이 태그 | 7 | 7 |
| 월드 스트리밍 | 6 | 6 |
| 오브젝트|Tick | 4 | 4 |
| 구조체 | 3 | 0 |

## 범위와 사용 규칙

- C++ 칸이 있는 함수는 Game.hpp를 include해 같은 이름으로 직접 호출한다. VM 제어 노드는 C++ 함수와 다른 실행 구조이며, 브라우저 게임 서비스의 native API는 별도 구현 대상이다.
- 자료형별 배열의 Reverse/Append/Slice/Unique는 사본 반환이다. Set/Add/Remove는 배열 변수를 수정하는 실행 노드다. 저장과 공통 배열 계산은 128원소다.
- 32비트 int, 0~1 RGBA Color, XYZ Euler degree, +Z Forward/+Y Up을 사용한다. 새 Text 연산은 Unicode scalar 기준이고 대소문자 변환은 ASCII다.
- Sequence/MultiGate/Switch는 실행 출력 핀을 추가·삭제할 수 있다. Switch 기본 출력을 끌 수 있고 기존 핀 ID와 연결은 유지한다. 이벤트 실행량 10000 제한을 공유한다.
- openScene은 실행 서비스를 아직 구현하지 않아 명시적으로 실패한다. Audio는 브라우저 코덱, Animation은 가져온 모델의 포함 클립을 사용한다. 충돌은 AABB 접촉, Trace는 Three mesh 검사, Impulse는 속도 적용이다.
- Construction은 별도 그래프의 진입점이고 Timeline 트랙 핀은 편집한 트랙에 따라 추가된다. 사용자 이벤트·피해/위젯 이벤트에는 외부 emit 호출이 필요하다.

## 이벤트

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| construction | Construction Script / 생성 시 구성 | — | then: exec | — | VM 이벤트 진입점 |
| beginPlay | Begin Play / 게임 시작 | — | then: exec | — | VM 이벤트 진입점 |
| tick | Event Tick / 매 프레임 | — | then: exec, delta: float | — | VM 이벤트 진입점 |
| fixedTick | Fixed Update / 고정 물리 업데이트 | — | then: exec, delta: float | — | VM 이벤트 진입점 |
| beginOverlap | Begin Overlap / 겹침 시작 | — | then: exec, other: object | — | VM 이벤트 진입점 |
| overlapStay | Overlap Stay / 겹침 유지 | — | then: exec, other: object, delta: float | — | VM 이벤트 진입점 |
| endOverlap | End Overlap / 겹침 종료 | — | then: exec, other: object | — | VM 이벤트 진입점 |
| input | Input Event / 키·마우스 이벤트 | — | then: exec, released: exec | — | VM 이벤트 진입점 |
| customEvent | Custom Event / 사용자 이벤트 | — | then: exec | — | VM 이벤트 진입점 |
| windowFocusChanged | On Window Focus Changed / 게임 창 포커스 변경 | — | then: exec, focused: bool | — | VM 이벤트 진입점 |
| gamepadConnectionChanged | On Gamepad Connection Changed / 게임패드 연결 변경 | — | then: exec, connected: bool, index: int | — | VM 이벤트 진입점 |
| onClicked | On Clicked / 클릭했을 때 | — | then: exec, button: string | — | VM 이벤트 진입점 |
| beginCursorOver | Begin Cursor Over / 커서가 올라갔을 때 | — | then: exec | — | VM 이벤트 진입점 |
| endCursorOver | End Cursor Over / 커서가 벗어났을 때 | — | then: exec | — | VM 이벤트 진입점 |
| onDeath | On Death / 체력이 0이 됐을 때 | — | then: exec, instigator: object | — | VM 이벤트 진입점 |
| onAchievementUnlocked | On Achievement Unlocked / 업적 달성했을 때 | — | then: exec, id: string | — | VM 이벤트 진입점 |
| endPlay | End Play / 게임 종료 | — | then: exec, reason: string | — | VM 이벤트 진입점 |
| hitEvent | Event Hit / 충돌 이벤트 | — | then: exec, other: object, hit: hit | — | AABB 접촉; 강체 solver 없음 |
| hitStay | Collision Stay / 충돌 유지 | — | then: exec, other: object, hit: hit, delta: float | — | VM 이벤트 진입점 |
| endHit | Collision Exit / 충돌 종료 | — | then: exec, other: object, hit: hit | — | VM 이벤트 진입점 |
| inputAction | Input Action / 입력 액션 이벤트 | — | started: exec, triggered: exec, completed: exec, ongoing: exec, canceled: exec, value: bool, elapsed: float | — | VM 이벤트 진입점 |
| inputAxis | Input Axis / 축 입력 | — | then: exec, value: float | — | VM 이벤트 진입점 |
| anyDamage | Any Damage / 피해 이벤트 | — | then: exec, damage: float, instigator: object | — | VM 이벤트 진입점 |

## 클래스

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| callParent | Call Parent / 부모 호출 | exec: exec | then: exec | — | VM / 브라우저 서비스 |
| parentEntry | Parent Event / 부모 이벤트 | — | — | — | VM / 브라우저 서비스 |

## 흐름 제어

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| branch | Branch / 조건 분기 | exec: exec, condition: bool | true: exec, false: exec | — | VM / 브라우저 서비스 |
| delay | Delay / 기다리기 | exec: exec, duration: float | then: exec | — | VM / 브라우저 서비스 |
| sequence | Sequence / 순서대로 실행 | exec: exec | first: exec, second: exec | — | VM / 브라우저 서비스 |
| forLoop | For Loop / 반복 실행 | exec: exec, first: int, last: int | body: exec, index: int, completed: exec | — | VM / 브라우저 서비스 |
| forEach | For Each Loop / 배열 반복 | exec: exec, array: float[] | body: exec, item: float, index: int, completed: exec | — | VM / 브라우저 서비스 |
| doOnce | Do Once / 한 번 실행 | exec: exec, reset: exec | then: exec | — | VM / 브라우저 서비스 |
| flipFlop | Flip Flop / 번갈아 실행 | exec: exec | a: exec, b: exec, isA: bool | — | VM / 브라우저 서비스 |
| gate | Gate / 실행 게이트 | exec: exec, open: exec, close: exec, toggle: exec, startClosed: bool | then: exec | — | VM / 브라우저 서비스 |
| doN | Do N / 정해진 횟수 실행 | exec: exec, reset: exec, count: int | then: exec, counter: int | — | VM / 브라우저 서비스 |
| multiGate | Multi Gate / 여러 경로 순차 실행 | exec: exec, reset: exec, loop: bool, random: bool, startIndex: int | out0: exec, out1: exec, out2: exec, index: int | — | VM / 브라우저 서비스 |
| whileLoop | While Loop / 조건 반복 | exec: exec, condition: bool | body: exec, completed: exec | — | VM / 브라우저 서비스 |
| forLoopBreak | For Loop With Break / 중단 가능한 반복 | exec: exec, break: exec, first: int, last: int | body: exec, index: int, completed: exec | — | VM / 브라우저 서비스 |
| forEachBreak | For Each With Break / 중단 가능한 배열 반복 | exec: exec, break: exec, array: float[] | body: exec, item: float, index: int, completed: exec | — | VM / 브라우저 서비스 |
| retriggerDelay | Retriggerable Delay / 다시 시작하는 지연 | exec: exec, duration: float | then: exec | — | VM / 브라우저 서비스 |
| switchInt | Switch Integer / 정수 분기 | exec: exec, selection: int, case0: int, case1: int, case2: int | out0: exec, out1: exec, out2: exec, default: exec | — | VM / 브라우저 서비스 |
| switchString | Switch String / 문자열 분기 | exec: exec, selection: string, case0: string, case1: string, case2: string | out0: exec, out1: exec, out2: exec, default: exec | — | VM / 브라우저 서비스 |
| switchName | Switch on Name / 이름 분기 | exec: exec, selection: string | default: exec | — | VM / 브라우저 서비스 |

## 디버그

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| print | Print String / 문자열 출력 | exec: exec, message: string | then: exec | — | VM / 브라우저 서비스 |
| drawDebugLine | Draw Debug Line / 디버그 선 그리기 | exec: exec, start: vec3, end: vec3, color: vec3, duration: float | then: exec | — | VM / 브라우저 서비스 |
| drawDebugSphere | Draw Debug Sphere / 디버그 구 그리기 | exec: exec, center: vec3, radius: float, color: vec3, duration: float | then: exec | — | VM / 브라우저 서비스 |
| drawDebugBox | Draw Debug Box / 디버그 상자 그리기 | exec: exec, center: vec3, extent: vec3, color: vec3, duration: float | then: exec | — | VM / 브라우저 서비스 |
| drawDebugString | Draw Debug String / 디버그 글자 그리기 | exec: exec, position: vec3, text: string, color: color, duration: float | then: exec | — | VM / 브라우저 서비스 |
| setStatsVisible | Show Frame Stats / FPS 표시 | exec: exec, visible: bool | then: exec | — | VM / 브라우저 서비스 |
| drawDebugArrow | Draw Debug Arrow / 디버그 화살표 그리기 | exec: exec, start: vec3, end: vec3, color: vec3, duration: float | then: exec | — | VM / 브라우저 서비스 |

## 게임 창

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| quitGame | Quit Game / 게임 종료 | exec: exec | — | — | VM / 브라우저 서비스 |
| setFullscreen | Set Fullscreen / 전체 화면 설정 | exec: exec, fullscreen: bool | then: exec | — | VM / 브라우저 서비스 |
| setResolution | Set Window Resolution / 창 해상도 설정 | exec: exec, width: int, height: int | then: exec | — | VM / 브라우저 서비스 |
| setVSync | Set VSync / 수직 동기화 설정 | exec: exec, enabled: bool | then: exec | — | VM / 브라우저 서비스 |
| getViewportSize | Get Viewport Size / 게임 화면 크기 | — | width: int, height: int | — | VM / 브라우저 서비스 |
| launchURL | Launch URL / 웹 주소 열기 | exec: exec, url: string | then: exec | — | VM / 브라우저 서비스 |
| copyToClipboard | Copy to Clipboard / 클립보드에 복사 | exec: exec, text: string | then: exec | — | VM / 브라우저 서비스 |
| takeScreenshot | Take Screenshot / 게임 화면 저장 | exec: exec | then: exec | — | VM / 브라우저 서비스 |
| getPlatformName | Get Platform Name / 플랫폼 이름 | — | return: string | — | VM / 브라우저 서비스 |
| setMaxFps | Set Max FPS / 최대 FPS 설정 | exec: exec, fps: int | then: exec | — | VM / 브라우저 서비스 |
| setMouseCursorVisible | Set Show Mouse Cursor / 마우스 커서 표시 설정 | exec: exec, visible: bool | then: exec | — | VM / 브라우저 서비스 |

## 입력

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| gamepadRumble | Play Gamepad Rumble / 게임패드 진동 | exec: exec, player: int, low: float, high: float, duration: float | then: exec | — | VM / 브라우저 서비스 |
| getActionKeys | Get Action Keys / 액션에 지정된 키 | action: string | return: string[] | — | VM / 브라우저 서비스 |
| setMouseCursorImage | Set Mouse Cursor Image / 마우스 커서 이미지 | exec: exec, texture: string, hotspotX: float, hotspotY: float | then: exec | — | VM / 브라우저 서비스 |
| setInputMode | Set Input Mode / 입력 모드 설정 | exec: exec, mode: string | then: exec | — | VM / 브라우저 서비스 |
| inputLastDevice | Get Last Device / 최근 입력 장치 | — | return: string | hb::Input::GetLastDevice | 공통 C++ + VM |
| inputAnyPressed | Any Key Pressed / 아무 입력 눌림 | — | return: bool | hb::Input::AnyKeyPressed | 공통 C++ + VM |
| inputJustPressed | Was Pressed This Frame / 이번 프레임 눌림 | key: string | return: bool | hb::Input::WasPressedThisFrame | 공통 C++ + VM |
| inputJustReleased | Was Released This Frame / 이번 프레임 해제 | key: string | return: bool | hb::Input::WasReleasedThisFrame | 공통 C++ + VM |
| inputKeyDown | Is Key Down / 키·마우스 버튼 눌림 | key: string | return: bool | hb::Input::IsKeyDown | 공통 C++ + VM |
| inputAxisValue | Get Axis / 입력 축 값 가져오기 | key: string | return: float | hb::Input::GetAxis | 공통 C++ + VM |
| mousePosition | Get Mouse Position / 마우스 위치 가져오기 | — | return: bool, position: vec2 | hb::Input::GetMousePosition | 공통 C++ + VM |
| mouseSetCapture | Set Mouse Capture / 마우스 잠금 설정 | exec: exec, enabled: bool | then: exec | hb::Input::SetMouseCapture | 공통 C++ + VM |
| mouseIsCaptured | Is Mouse Captured / 마우스 잠금 확인 | — | return: bool | hb::Input::IsMouseCaptured | 공통 C++ + VM |
| mouseDelta | Get Mouse Delta / 마우스 이동량 가져오기 | — | return: vec2 | hb::Input::GetMouseDelta | 공통 C++ + VM |
| mouseRay | Deproject Mouse Position To World / 마우스 월드 방향 가져오기 | — | return: bool, origin: vec3, direction: vec3 | hb::Input::DeprojectMousePositionToWorld | 공통 C++ + VM |
| mouseWorldPlane | Get Mouse World Position / 마우스 조준 평면 위치 | normal: vec3, point: vec3 | return: bool, position: vec3 | hb::Input::GetMouseWorldPosition | 공통 C++ + VM |

## 변환

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| location | Get Position / 위치 가져오기 | target: object | return: vec3 | hb::Scene::GetPosition | 공통 C++ + VM |
| setPosition | Set Position / 위치 설정 | exec: exec, target: object, position: vec3 | then: exec | hb::Scene::SetPosition | 공통 C++ + VM |
| makeTransform | Make Transform / 트랜스폼 만들기 | position: vec3, rotation: vec3, scale: vec3 | return: transform | — | VM / 브라우저 서비스 |
| getTransform | Get Transform / 트랜스폼 가져오기 | target: object | return: transform | hb::Scene::GetTransform | 공통 C++ + VM |
| setTransform | Set Transform / 트랜스폼 설정 | exec: exec, target: object, value: transform | then: exec | hb::Scene::SetTransform | 공통 C++ + VM |
| getRotation | Get Rotation / 회전 가져오기 | target: object | return: vec3 | hb::Scene::GetRotation | 공통 C++ + VM |
| getScale | Get Scale / 크기 가져오기 | target: object | return: vec3 | hb::Scene::GetScale | 공통 C++ + VM |
| setRotation | Set Rotation / 회전 설정 | exec: exec, target: object, value: vec3 | then: exec | hb::Scene::SetRotation | 공통 C++ + VM |
| setScale | Set Scale / 크기 설정 | exec: exec, target: object, value: vec3 | then: exec | hb::Scene::SetScale | 공통 C++ + VM |
| translate | Add Offset / 벡터로 위치 이동 오프셋 | exec: exec, target: object, value: vec3 | then: exec | hb::Scene::AddOffset | 공통 C++ + VM |
| rotate | Add Rotation / 회전 더하기 | exec: exec, target: object, value: vec3 | then: exec | hb::Scene::AddRotation | 공통 C++ + VM |
| moveActorTowards | Move Actor Towards / 오브젝트 목표로 이동 | exec: exec, target: object, destination: vec3, speed: float, delta: float | then: exec, return: bool | hb::Scene::MoveActorTowards | 공통 C++ + VM |
| transformPosition | Transform Position / 로컬 위치를 월드로 | transform: transform, value: vec3 | return: vec3 | hb::Extended::TransformPosition | 공통 C++ + VM |
| inverseTransformPosition | Inverse Transform Position / 월드 위치를 로컬로 | transform: transform, value: vec3 | return: vec3 | hb::Extended::InverseTransformPosition | 공통 C++ + VM |
| transformDirection | Transform Direction / 로컬 방향을 월드로 | transform: transform, value: vec3 | return: vec3 | hb::Extended::TransformDirection | 공통 C++ + VM |
| inverseTransformDirection | Inverse Transform Direction / 월드 방향을 로컬로 | transform: transform, value: vec3 | return: vec3 | hb::Extended::InverseTransformDirection | 공통 C++ + VM |
| intToString | Int To String / 정수를 문자열로 | value: int | return: string | hb::Extended::IntToString | 공통 C++ + VM |
| boolToString | Bool To String / 불리언을 문자열로 | value: bool | return: string | hb::Extended::BoolToString | 공통 C++ + VM |
| intToFloat | Int To Float / 정수를 실수로 | value: int | return: float | hb::Extended::IntToFloat | 공통 C++ + VM |
| floatToInt | Float To Int / 실수를 정수로 버림 | value: float | return: int | hb::Extended::FloatToInt | 공통 C++ + VM |
| boolToInt | Bool To Int / 불리언을 정수로 | value: bool | return: int | hb::Extended::BoolToInt | 공통 C++ + VM |
| intToBool | Int To Bool / 정수를 불리언으로 | value: int | return: bool | hb::Extended::IntToBool | 공통 C++ + VM |
| vector2ToVector3 | Vector2 To Vector3 / 벡터2를 벡터3로 | value: vec2, z: float | return: vec3 | hb::Extended::Vector2ToVector3 | 공통 C++ + VM |
| vector3ToVector2 | Vector3 To Vector2 / 벡터3의 XY | value: vec3 | return: vec2 | hb::Extended::Vector3ToVector2 | 공통 C++ + VM |
| getWorldPosition | Get World Position / 월드 위치 가져오기 | target: object | return: vec3 | hb::Scene::GetWorldPosition | 공통 C++ + VM |
| setWorldPosition | Set World Position / 월드 위치 설정 | exec: exec, target: object, position: vec3 | then: exec | hb::Scene::SetWorldPosition | 공통 C++ + VM |
| getLocalPosition | Get Local Position / 로컬 위치 가져오기 | target: object | return: vec3 | hb::Scene::GetLocalPosition | 공통 C++ + VM |
| setLocalPosition | Set Local Position / 로컬 위치 설정 | exec: exec, target: object, position: vec3 | then: exec | hb::Scene::SetLocalPosition | 공통 C++ + VM |

## 벡터

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| vec3 | Make Vector3 / 벡터3 만들기 | x: float, y: float, z: float | return: vec3 | hb::VectorMath::MakeVector3 | 공통 C++ + VM |
| vec2 | Make Vector2 / 벡터2 만들기 | x: float, y: float | return: vec2 | hb::VectorMath::MakeVector2 | 공통 C++ + VM |
| vectorAdd | Add Vector / 벡터 더하기 | a: vec3, b: vec3 | return: vec3 | hb::VectorMath::AddVector | 공통 C++ + VM |
| vectorSubtract | Subtract Vector / 벡터 빼기 | a: vec3, b: vec3 | return: vec3 | hb::VectorMath::SubtractVector | 공통 C++ + VM |
| vectorScale | Scale Vector / 벡터 배율 | value: vec3, scale: float | return: vec3 | hb::VectorMath::ScaleVector | 공통 C++ + VM |
| vectorLength | Vector Length / 벡터 길이 | value: vec3 | return: float | hb::VectorMath::VectorLength | 공통 C++ + VM |
| normalize | Normalize Vector / 벡터 정규화 노멀벡터 단위벡터 | value: vec3 | return: vec3 | hb::VectorMath::NormalizeVector | 공통 C++ + VM |
| distance | Distance / 벡터 거리 | a: vec3, b: vec3 | return: float | hb::VectorMath::Distance | 공통 C++ + VM |
| dot | Dot Product / 벡터 내적 | a: vec3, b: vec3 | return: float | hb::VectorMath::DotProduct | 공통 C++ + VM |
| cross | Cross Product / 벡터 외적 | a: vec3, b: vec3 | return: vec3 | hb::VectorMath::CrossProduct | 공통 C++ + VM |
| vectorLerp | Lerp Vector / 벡터 보간 | a: vec3, b: vec3, alpha: float | return: vec3 | hb::VectorMath::LerpVector | 공통 C++ + VM |
| rinterpTo | RInterp To / 회전 보간 | current: vec3, target: vec3, deltaTime: float, speed: float | return: vec3 | — | VM / 브라우저 서비스 |
| rinterpToConstant | RInterp To Constant / 회전 등속 보간 | current: vec3, target: vec3, deltaTime: float, speed: float | return: vec3 | — | VM / 브라우저 서비스 |
| randomUnitVector | Random Unit Vector / 무작위 방향 | — | return: vec3 | — | VM / 브라우저 서비스 |
| randomPointInRadius | Random Point in Radius / 반경 안 무작위 위치 | center: vec3, radius: float | return: vec3 | — | VM / 브라우저 서비스 |
| vectorLengthSquared | Vector Length Squared / 벡터 길이 제곱 | value: vec3 | return: float | hb::VectorMath::VectorLengthSquared | 공통 C++ + VM |
| distanceSquared | Distance Squared / 벡터 거리 제곱 | a: vec3, b: vec3 | return: float | hb::VectorMath::DistanceSquared | 공통 C++ + VM |
| vectorInterp | VInterp To / 벡터 따라가기 보간 이동 | current: vec3, target: vec3, delta: float, speed: float | return: vec3 | hb::VectorMath::VInterpTo | 공통 C++ + VM |
| vectorMoveTowards | Move Towards / 목표로 벡터 이동 일정속도 | current: vec3, target: vec3, distance: float | return: vec3 | hb::VectorMath::MoveTowards | 공통 C++ + VM |
| vectorReflect | Reflect Vector / 노멀벡터 반사 | value: vec3, normal: vec3 | return: vec3 | hb::VectorMath::ReflectVector | 공통 C++ + VM |
| vectorProject | Project Vector / 벡터 투영 | value: vec3, onto: vec3 | return: vec3 | hb::VectorMath::ProjectVector | 공통 C++ + VM |
| vectorClampLength | Clamp Vector Length / 벡터 길이 제한 | value: vec3, maxLength: float | return: vec3 | hb::VectorMath::ClampVectorLength | 공통 C++ + VM |
| vector2Length | Vector2 Length / 벡터2 길이 | value: vec2 | return: float | hb::VectorMath::Vector2Length | 공통 C++ + VM |
| vector2Normalize | Normalize Vector2 / 벡터2 정규화 | value: vec2 | return: vec2 | hb::VectorMath::NormalizeVector2 | 공통 C++ + VM |
| vector3Multiply | Vector3 Multiply / 벡터3 성분 곱하기 | a: vec3, b: vec3 | return: vec3 | hb::Extended::Vector3Multiply | 공통 C++ + VM |
| vector3Divide | Vector3 Divide / 벡터3 성분 나누기 | a: vec3, b: vec3 | return: vec3 | hb::Extended::Vector3Divide | 공통 C++ + VM |
| vector3Min | Vector3 Min / 벡터3 성분 최솟값 | a: vec3, b: vec3 | return: vec3 | hb::Extended::Vector3Min | 공통 C++ + VM |
| vector3Max | Vector3 Max / 벡터3 성분 최댓값 | a: vec3, b: vec3 | return: vec3 | hb::Extended::Vector3Max | 공통 C++ + VM |
| vector3Abs | Vector3 Abs / 벡터3 절댓값 | value: vec3 | return: vec3 | hb::Extended::Vector3Abs | 공통 C++ + VM |
| vector3Negate | Vector3 Negate / 벡터3 반전 | value: vec3 | return: vec3 | hb::Extended::Vector3Negate | 공통 C++ + VM |
| vector3Floor | Vector3 Floor / 벡터3 내림 | value: vec3 | return: vec3 | hb::Extended::Vector3Floor | 공통 C++ + VM |
| vector3Ceil | Vector3 Ceil / 벡터3 올림 | value: vec3 | return: vec3 | hb::Extended::Vector3Ceil | 공통 C++ + VM |
| vector3NearlyEqual | Vector3 Nearly Equal / 벡터3 거의 같다 | a: vec3, b: vec3, tolerance: float | return: bool | hb::Extended::Vector3NearlyEqual | 공통 C++ + VM |
| vector3IsZero | Vector3 Is Zero / 벡터3 거의 0 | value: vec3, tolerance: float | return: bool | hb::Extended::Vector3IsZero | 공통 C++ + VM |
| vector3Clamp | Vector3 Clamp / 벡터3 성분 제한 | value: vec3, min: float, max: float | return: vec3 | hb::Extended::Vector3Clamp | 공통 C++ + VM |
| vector3GetX | Vector3 Get X / 벡터3 X 성분 읽기 | value: vec3 | return: float | hb::Extended::Vector3GetX | 공통 C++ + VM |
| vector3GetY | Vector3 Get Y / 벡터3 Y 성분 읽기 | value: vec3 | return: float | hb::Extended::Vector3GetY | 공통 C++ + VM |
| vector3GetZ | Vector3 Get Z / 벡터3 Z 성분 읽기 | value: vec3 | return: float | hb::Extended::Vector3GetZ | 공통 C++ + VM |

## 수학

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| add | Add Float / 실수 더하기 | a: float, b: float | return: float | hb::Math::AddFloat | 공통 C++ + VM |
| multiply | Multiply / 곱하기 | a: float, b: float | return: float | hb::Math::Multiply | 공통 C++ + VM |
| subtract | Subtract / 빼기 | a: float, b: float | return: float | hb::Math::Subtract | 공통 C++ + VM |
| divide | Divide / 나누기 | a: float, b: float | return: float | hb::Math::Divide | 공통 C++ + VM |
| min | Min / 최솟값 | a: float, b: float | return: float | hb::Math::Min | 공통 C++ + VM |
| max | Max / 최댓값 | a: float, b: float | return: float | hb::Math::Max | 공통 C++ + VM |
| power | Power / 거듭제곱 | a: float, b: float | return: float | hb::Math::Power | 공통 C++ + VM |
| abs | Abs / 절댓값 | value: float | return: float | hb::Math::Abs | 공통 C++ + VM |
| sqrt | Sqrt / 제곱근 | value: float | return: float | hb::Math::Sqrt | 공통 C++ + VM |
| sin | Sin / 사인 | value: float | return: float | hb::Math::Sin | 공통 C++ + VM |
| cos | Cos / 코사인 | value: float | return: float | hb::Math::Cos | 공통 C++ + VM |
| floor | Floor / 내림 | value: float | return: float | hb::Math::Floor | 공통 C++ + VM |
| ceil | Ceil / 올림 | value: float | return: float | hb::Math::Ceil | 공통 C++ + VM |
| round | Round / 반올림 | value: float | return: float | hb::Math::Round | 공통 C++ + VM |
| clamp | Clamp / 범위 제한 | value: float, min: float, max: float | return: float | hb::Math::Clamp | 공통 C++ + VM |
| lerp | Lerp / 선형 보간 | a: float, b: float, alpha: float | return: float | hb::Math::Lerp | 공통 C++ + VM |
| random | Random Float in Range / 범위 안 무작위 | min: float, max: float | return: float | — | VM / 브라우저 서비스 |
| randomInt | Random Integer in Range / 범위 안 무작위 정수 | min: int, max: int | return: int | — | VM / 브라우저 서비스 |
| randomBool | Random Bool / 무작위 참거짓 | — | return: bool | — | VM / 브라우저 서비스 |
| seededRandom | Random Float From Seed / 시드 난수 | seed: int, index: int | return: float | — | VM / 브라우저 서비스 |
| seededRandomInRange | Random Integer In Range From Seed / 시드 정수 난수 | seed: int, index: int, min: int, max: int | return: int | — | VM / 브라우저 서비스 |
| makeColor | Make Color / 색상 만들기 | r: float, g: float, b: float, a: float | return: color | — | VM / 브라우저 서비스 |
| nearlyEqual | Nearly Equal / 거의 같은 실수 | a: float, b: float, tolerance: float | return: bool | hb::Math::NearlyEqual | 공통 C++ + VM |
| mapRange | Map Range / 범위 변환 | value: float, inMin: float, inMax: float, outMin: float, outMax: float | return: float | hb::Math::MapRange | 공통 C++ + VM |
| smoothStep | Smooth Step / 부드러운 보간 | min: float, max: float, value: float | return: float | hb::Math::SmoothStep | 공통 C++ + VM |
| degreesToRadians | Degrees To Radians / 도를 라디안으로 | value: float | return: float | hb::Math::DegreesToRadians | 공통 C++ + VM |
| radiansToDegrees | Radians To Degrees / 라디안을 도로 | value: float | return: float | hb::Math::RadiansToDegrees | 공통 C++ + VM |
| floatInterp | FInterp To / 실수 따라가기 보간 | current: float, target: float, delta: float, speed: float | return: float | hb::Math::FInterpTo | 공통 C++ + VM |
| tan | Tan / 탄젠트 | value: float | return: float | hb::Extended::Tan | 공통 C++ + VM |
| asin | Asin / 역사인 | value: float | return: float | hb::Extended::Asin | 공통 C++ + VM |
| acos | Acos / 역코사인 | value: float | return: float | hb::Extended::Acos | 공통 C++ + VM |
| atan | Atan / 역탄젠트 | value: float | return: float | hb::Extended::Atan | 공통 C++ + VM |
| exp | Exp / 지수 | value: float | return: float | hb::Extended::Exp | 공통 C++ + VM |
| log | Log / 자연 로그 | value: float | return: float | hb::Extended::Log | 공통 C++ + VM |
| log2 | Log2 / 밑 2 로그 | value: float | return: float | hb::Extended::Log2 | 공통 C++ + VM |
| log10 | Log10 / 밑 10 로그 | value: float | return: float | hb::Extended::Log10 | 공통 C++ + VM |
| truncate | Truncate / 버림 | value: float | return: float | hb::Extended::Truncate | 공통 C++ + VM |
| fraction | Fraction / 소수 부분 | value: float | return: float | hb::Extended::Fraction | 공통 C++ + VM |
| sign | Sign / 부호 | value: float | return: float | hb::Extended::Sign | 공통 C++ + VM |
| square | Square / 제곱 | value: float | return: float | hb::Extended::Square | 공통 C++ + VM |
| cube | Cube / 세제곱 | value: float | return: float | hb::Extended::Cube | 공통 C++ + VM |
| oneMinus | One Minus / 1에서 빼기 | value: float | return: float | hb::Extended::OneMinus | 공통 C++ + VM |
| saturate | Saturate / 0~1 제한 | value: float | return: float | hb::Extended::Saturate | 공통 C++ + VM |
| sinh | Sinh / 쌍곡 사인 | value: float | return: float | hb::Extended::Sinh | 공통 C++ + VM |
| cosh | Cosh / 쌍곡 코사인 | value: float | return: float | hb::Extended::Cosh | 공통 C++ + VM |
| tanh | Tanh / 쌍곡 탄젠트 | value: float | return: float | hb::Extended::Tanh | 공통 C++ + VM |
| atan2 | Atan2 / 방향의 역탄젠트 | y: float, x: float | return: float | hb::Extended::Atan2 | 공통 C++ + VM |
| modulo | Modulo / 실수 나머지 | a: float, b: float | return: float | hb::Extended::Modulo | 공통 C++ + VM |
| wrap | Wrap / 반복 범위 | value: float, min: float, max: float | return: float | hb::Extended::Wrap | 공통 C++ + VM |
| inverseLerp | Inverse Lerp / 보간 비율 구하기 | a: float, b: float, value: float | return: float | hb::Extended::InverseLerp | 공통 C++ + VM |
| mapRangeClamped | Map Range Clamped / 제한된 범위 변환 | value: float, inMin: float, inMax: float, outMin: float, outMax: float | return: float | hb::Extended::MapRangeClamped | 공통 C++ + VM |
| easeIn | Ease In / 가속 보간 | alpha: float, exponent: float | return: float | hb::Extended::EaseIn | 공통 C++ + VM |
| easeOut | Ease Out / 감속 보간 | alpha: float, exponent: float | return: float | hb::Extended::EaseOut | 공통 C++ + VM |
| easeInOut | Ease In Out / 가속 감속 보간 | alpha: float, exponent: float | return: float | hb::Extended::EaseInOut | 공통 C++ + VM |
| floatMoveTowards | Float Move Towards / 일정 속도 실수 이동 | current: float, target: float, distance: float | return: float | hb::Extended::FloatMoveTowards | 공통 C++ + VM |
| snapFloat | Snap Float / 격자에 실수 맞추기 | value: float, grid: float | return: float | hb::Extended::SnapFloat | 공통 C++ + VM |

## 배열

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| arrayLength | Array Length / 배열 길이 | array: any[] | return: int | — | VM / 브라우저 서비스 |
| arrayGet | Array Get / 배열 원소 읽기 | array: float[], index: int | return: float | — | VM / 브라우저 서비스 |
| arraySet | Array Set / 배열 원소 설정 | exec: exec, array: float[], index: int, item: float | then: exec | — | VM / 브라우저 서비스 |
| arrayAdd | Array Add / 배열 원소 추가 | exec: exec, array: float[], item: float | then: exec, index: int | — | VM / 브라우저 서비스 |
| arrayRemove | Array Remove Index / 배열 원소 삭제 | exec: exec, array: float[], index: int | then: exec | — | VM / 브라우저 서비스 |
| arrayFind | Array Find / 배열 원소 찾기 | array: float[], item: float | return: int | — | VM / 브라우저 서비스 |
| arrayContains | Array Contains / 배열 원소 포함 | array: float[], item: float | return: bool | — | VM / 브라우저 서비스 |
| arrayUnion | Set Union / 합집합 | a: any[], b: any[] | return: any[] | — | VM / 브라우저 서비스 |
| arrayIntersection | Set Intersection / 교집합 | a: any[], b: any[] | return: any[] | — | VM / 브라우저 서비스 |
| arrayDifference | Set Difference / 차집합 | a: any[], b: any[] | return: any[] | — | VM / 브라우저 서비스 |
| arraySort | Array Sort / 정렬한 사본 | array: any[], descending: bool | return: any[] | — | VM / 브라우저 서비스 |
| arrayMax | Max Of Array / 배열 최댓값 | array: any[] | return: float, index: int | — | VM / 브라우저 서비스 |
| arrayMin | Min Of Array / 배열 최솟값 | array: any[] | return: float, index: int | — | VM / 브라우저 서비스 |
| arrayInsert | Array Insert / 배열에 끼워 넣기 | exec: exec, array: any[], item: any, index: int | then: exec | — | VM / 브라우저 서비스 |
| arrayClear | Array Clear / 배열 비우기 | exec: exec, array: any[] | then: exec | — | VM / 브라우저 서비스 |
| arrayShuffle | Array Shuffle / 배열 섞은 사본 | array: any[] | return: any[] | — | VM / 브라우저 서비스 |
| arrayBoolLength | Array Bool Length / 배열 길이 · Bool | array: bool[] | return: int | hb::Extended::ArrayBoolLength | 공통 C++ + VM |
| arrayBoolLastIndex | Array Bool Last Index / 마지막 배열 인덱스 · Bool | array: bool[] | return: int | hb::Extended::ArrayBoolLastIndex | 공통 C++ + VM |
| arrayBoolIsEmpty | Array Bool Is Empty / 빈 배열 · Bool | array: bool[] | return: bool | hb::Extended::ArrayBoolIsEmpty | 공통 C++ + VM |
| arrayBoolIsValidIndex | Array Bool Is Valid Index / 유효한 배열 인덱스 · Bool | array: bool[], index: int | return: bool | hb::Extended::ArrayBoolIsValidIndex | 공통 C++ + VM |
| arrayBoolGet | Array Bool Get / 배열 원소 읽기 · Bool | array: bool[], index: int | return: bool | hb::Extended::ArrayBoolGet | 공통 C++ + VM |
| arrayBoolFind | Array Bool Find / 배열 원소 찾기 · Bool | array: bool[], item: bool | return: int | hb::Extended::ArrayBoolFind | 공통 C++ + VM |
| arrayBoolContains | Array Bool Contains / 배열 원소 포함 · Bool | array: bool[], item: bool | return: bool | hb::Extended::ArrayBoolContains | 공통 C++ + VM |
| arrayBoolReverse | Array Bool Reverse / 배열 역순 사본 · Bool | array: bool[] | return: bool[] | hb::Extended::ArrayBoolReverse | 공통 C++ + VM |
| arrayBoolAppend | Array Bool Append / 배열 합친 사본 · Bool | array: bool[], other: bool[] | return: bool[] | hb::Extended::ArrayBoolAppend | 공통 C++ + VM |
| arrayBoolSlice | Array Bool Slice / 배열 구간 사본 · Bool | array: bool[], start: int, count: int | return: bool[] | hb::Extended::ArrayBoolSlice | 공통 C++ + VM |
| arrayBoolUnique | Array Bool Unique / 중복 없는 배열 사본 · Bool | array: bool[] | return: bool[] | hb::Extended::ArrayBoolUnique | 공통 C++ + VM |
| arrayIntLength | Array Int Length / 배열 길이 · Int | array: int[] | return: int | hb::Extended::ArrayIntLength | 공통 C++ + VM |
| arrayIntLastIndex | Array Int Last Index / 마지막 배열 인덱스 · Int | array: int[] | return: int | hb::Extended::ArrayIntLastIndex | 공통 C++ + VM |
| arrayIntIsEmpty | Array Int Is Empty / 빈 배열 · Int | array: int[] | return: bool | hb::Extended::ArrayIntIsEmpty | 공통 C++ + VM |
| arrayIntIsValidIndex | Array Int Is Valid Index / 유효한 배열 인덱스 · Int | array: int[], index: int | return: bool | hb::Extended::ArrayIntIsValidIndex | 공통 C++ + VM |
| arrayIntGet | Array Int Get / 배열 원소 읽기 · Int | array: int[], index: int | return: int | hb::Extended::ArrayIntGet | 공통 C++ + VM |
| arrayIntFind | Array Int Find / 배열 원소 찾기 · Int | array: int[], item: int | return: int | hb::Extended::ArrayIntFind | 공통 C++ + VM |
| arrayIntContains | Array Int Contains / 배열 원소 포함 · Int | array: int[], item: int | return: bool | hb::Extended::ArrayIntContains | 공통 C++ + VM |
| arrayIntReverse | Array Int Reverse / 배열 역순 사본 · Int | array: int[] | return: int[] | hb::Extended::ArrayIntReverse | 공통 C++ + VM |
| arrayIntAppend | Array Int Append / 배열 합친 사본 · Int | array: int[], other: int[] | return: int[] | hb::Extended::ArrayIntAppend | 공통 C++ + VM |
| arrayIntSlice | Array Int Slice / 배열 구간 사본 · Int | array: int[], start: int, count: int | return: int[] | hb::Extended::ArrayIntSlice | 공통 C++ + VM |
| arrayIntUnique | Array Int Unique / 중복 없는 배열 사본 · Int | array: int[] | return: int[] | hb::Extended::ArrayIntUnique | 공통 C++ + VM |
| arrayFloatLength | Array Float Length / 배열 길이 · Float | array: float[] | return: int | hb::Extended::ArrayFloatLength | 공통 C++ + VM |
| arrayFloatLastIndex | Array Float Last Index / 마지막 배열 인덱스 · Float | array: float[] | return: int | hb::Extended::ArrayFloatLastIndex | 공통 C++ + VM |
| arrayFloatIsEmpty | Array Float Is Empty / 빈 배열 · Float | array: float[] | return: bool | hb::Extended::ArrayFloatIsEmpty | 공통 C++ + VM |
| arrayFloatIsValidIndex | Array Float Is Valid Index / 유효한 배열 인덱스 · Float | array: float[], index: int | return: bool | hb::Extended::ArrayFloatIsValidIndex | 공통 C++ + VM |
| arrayFloatGet | Array Float Get / 배열 원소 읽기 · Float | array: float[], index: int | return: float | hb::Extended::ArrayFloatGet | 공통 C++ + VM |
| arrayFloatFind | Array Float Find / 배열 원소 찾기 · Float | array: float[], item: float | return: int | hb::Extended::ArrayFloatFind | 공통 C++ + VM |
| arrayFloatContains | Array Float Contains / 배열 원소 포함 · Float | array: float[], item: float | return: bool | hb::Extended::ArrayFloatContains | 공통 C++ + VM |
| arrayFloatReverse | Array Float Reverse / 배열 역순 사본 · Float | array: float[] | return: float[] | hb::Extended::ArrayFloatReverse | 공통 C++ + VM |
| arrayFloatAppend | Array Float Append / 배열 합친 사본 · Float | array: float[], other: float[] | return: float[] | hb::Extended::ArrayFloatAppend | 공통 C++ + VM |
| arrayFloatSlice | Array Float Slice / 배열 구간 사본 · Float | array: float[], start: int, count: int | return: float[] | hb::Extended::ArrayFloatSlice | 공통 C++ + VM |
| arrayFloatUnique | Array Float Unique / 중복 없는 배열 사본 · Float | array: float[] | return: float[] | hb::Extended::ArrayFloatUnique | 공통 C++ + VM |
| arrayStringLength | Array String Length / 배열 길이 · String | array: string[] | return: int | hb::Extended::ArrayStringLength | 공통 C++ + VM |
| arrayStringLastIndex | Array String Last Index / 마지막 배열 인덱스 · String | array: string[] | return: int | hb::Extended::ArrayStringLastIndex | 공통 C++ + VM |
| arrayStringIsEmpty | Array String Is Empty / 빈 배열 · String | array: string[] | return: bool | hb::Extended::ArrayStringIsEmpty | 공통 C++ + VM |
| arrayStringIsValidIndex | Array String Is Valid Index / 유효한 배열 인덱스 · String | array: string[], index: int | return: bool | hb::Extended::ArrayStringIsValidIndex | 공통 C++ + VM |
| arrayStringGet | Array String Get / 배열 원소 읽기 · String | array: string[], index: int | return: string | hb::Extended::ArrayStringGet | 공통 C++ + VM |
| arrayStringFind | Array String Find / 배열 원소 찾기 · String | array: string[], item: string | return: int | hb::Extended::ArrayStringFind | 공통 C++ + VM |
| arrayStringContains | Array String Contains / 배열 원소 포함 · String | array: string[], item: string | return: bool | hb::Extended::ArrayStringContains | 공통 C++ + VM |
| arrayStringReverse | Array String Reverse / 배열 역순 사본 · String | array: string[] | return: string[] | hb::Extended::ArrayStringReverse | 공통 C++ + VM |
| arrayStringAppend | Array String Append / 배열 합친 사본 · String | array: string[], other: string[] | return: string[] | hb::Extended::ArrayStringAppend | 공통 C++ + VM |
| arrayStringSlice | Array String Slice / 배열 구간 사본 · String | array: string[], start: int, count: int | return: string[] | hb::Extended::ArrayStringSlice | 공통 C++ + VM |
| arrayStringUnique | Array String Unique / 중복 없는 배열 사본 · String | array: string[] | return: string[] | hb::Extended::ArrayStringUnique | 공통 C++ + VM |
| arrayVec2Length | Array Vec2 Length / 배열 길이 · Vec2 | array: vec2[] | return: int | hb::Extended::ArrayVec2Length | 공통 C++ + VM |
| arrayVec2LastIndex | Array Vec2 Last Index / 마지막 배열 인덱스 · Vec2 | array: vec2[] | return: int | hb::Extended::ArrayVec2LastIndex | 공통 C++ + VM |
| arrayVec2IsEmpty | Array Vec2 Is Empty / 빈 배열 · Vec2 | array: vec2[] | return: bool | hb::Extended::ArrayVec2IsEmpty | 공통 C++ + VM |
| arrayVec2IsValidIndex | Array Vec2 Is Valid Index / 유효한 배열 인덱스 · Vec2 | array: vec2[], index: int | return: bool | hb::Extended::ArrayVec2IsValidIndex | 공통 C++ + VM |
| arrayVec2Get | Array Vec2 Get / 배열 원소 읽기 · Vec2 | array: vec2[], index: int | return: vec2 | hb::Extended::ArrayVec2Get | 공통 C++ + VM |
| arrayVec2Find | Array Vec2 Find / 배열 원소 찾기 · Vec2 | array: vec2[], item: vec2 | return: int | hb::Extended::ArrayVec2Find | 공통 C++ + VM |
| arrayVec2Contains | Array Vec2 Contains / 배열 원소 포함 · Vec2 | array: vec2[], item: vec2 | return: bool | hb::Extended::ArrayVec2Contains | 공통 C++ + VM |
| arrayVec2Reverse | Array Vec2 Reverse / 배열 역순 사본 · Vec2 | array: vec2[] | return: vec2[] | hb::Extended::ArrayVec2Reverse | 공통 C++ + VM |
| arrayVec2Append | Array Vec2 Append / 배열 합친 사본 · Vec2 | array: vec2[], other: vec2[] | return: vec2[] | hb::Extended::ArrayVec2Append | 공통 C++ + VM |
| arrayVec2Slice | Array Vec2 Slice / 배열 구간 사본 · Vec2 | array: vec2[], start: int, count: int | return: vec2[] | hb::Extended::ArrayVec2Slice | 공통 C++ + VM |
| arrayVec2Unique | Array Vec2 Unique / 중복 없는 배열 사본 · Vec2 | array: vec2[] | return: vec2[] | hb::Extended::ArrayVec2Unique | 공통 C++ + VM |
| arrayVec3Length | Array Vec3 Length / 배열 길이 · Vec3 | array: vec3[] | return: int | hb::Extended::ArrayVec3Length | 공통 C++ + VM |
| arrayVec3LastIndex | Array Vec3 Last Index / 마지막 배열 인덱스 · Vec3 | array: vec3[] | return: int | hb::Extended::ArrayVec3LastIndex | 공통 C++ + VM |
| arrayVec3IsEmpty | Array Vec3 Is Empty / 빈 배열 · Vec3 | array: vec3[] | return: bool | hb::Extended::ArrayVec3IsEmpty | 공통 C++ + VM |
| arrayVec3IsValidIndex | Array Vec3 Is Valid Index / 유효한 배열 인덱스 · Vec3 | array: vec3[], index: int | return: bool | hb::Extended::ArrayVec3IsValidIndex | 공통 C++ + VM |
| arrayVec3Get | Array Vec3 Get / 배열 원소 읽기 · Vec3 | array: vec3[], index: int | return: vec3 | hb::Extended::ArrayVec3Get | 공통 C++ + VM |
| arrayVec3Find | Array Vec3 Find / 배열 원소 찾기 · Vec3 | array: vec3[], item: vec3 | return: int | hb::Extended::ArrayVec3Find | 공통 C++ + VM |
| arrayVec3Contains | Array Vec3 Contains / 배열 원소 포함 · Vec3 | array: vec3[], item: vec3 | return: bool | hb::Extended::ArrayVec3Contains | 공통 C++ + VM |
| arrayVec3Reverse | Array Vec3 Reverse / 배열 역순 사본 · Vec3 | array: vec3[] | return: vec3[] | hb::Extended::ArrayVec3Reverse | 공통 C++ + VM |
| arrayVec3Append | Array Vec3 Append / 배열 합친 사본 · Vec3 | array: vec3[], other: vec3[] | return: vec3[] | hb::Extended::ArrayVec3Append | 공통 C++ + VM |
| arrayVec3Slice | Array Vec3 Slice / 배열 구간 사본 · Vec3 | array: vec3[], start: int, count: int | return: vec3[] | hb::Extended::ArrayVec3Slice | 공통 C++ + VM |
| arrayVec3Unique | Array Vec3 Unique / 중복 없는 배열 사본 · Vec3 | array: vec3[] | return: vec3[] | hb::Extended::ArrayVec3Unique | 공통 C++ + VM |
| arrayColorLength | Array Color Length / 배열 길이 · Color | array: color[] | return: int | hb::Extended::ArrayColorLength | 공통 C++ + VM |
| arrayColorLastIndex | Array Color Last Index / 마지막 배열 인덱스 · Color | array: color[] | return: int | hb::Extended::ArrayColorLastIndex | 공통 C++ + VM |
| arrayColorIsEmpty | Array Color Is Empty / 빈 배열 · Color | array: color[] | return: bool | hb::Extended::ArrayColorIsEmpty | 공통 C++ + VM |
| arrayColorIsValidIndex | Array Color Is Valid Index / 유효한 배열 인덱스 · Color | array: color[], index: int | return: bool | hb::Extended::ArrayColorIsValidIndex | 공통 C++ + VM |
| arrayColorGet | Array Color Get / 배열 원소 읽기 · Color | array: color[], index: int | return: color | hb::Extended::ArrayColorGet | 공통 C++ + VM |
| arrayColorFind | Array Color Find / 배열 원소 찾기 · Color | array: color[], item: color | return: int | hb::Extended::ArrayColorFind | 공통 C++ + VM |
| arrayColorContains | Array Color Contains / 배열 원소 포함 · Color | array: color[], item: color | return: bool | hb::Extended::ArrayColorContains | 공통 C++ + VM |
| arrayColorReverse | Array Color Reverse / 배열 역순 사본 · Color | array: color[] | return: color[] | hb::Extended::ArrayColorReverse | 공통 C++ + VM |
| arrayColorAppend | Array Color Append / 배열 합친 사본 · Color | array: color[], other: color[] | return: color[] | hb::Extended::ArrayColorAppend | 공통 C++ + VM |
| arrayColorSlice | Array Color Slice / 배열 구간 사본 · Color | array: color[], start: int, count: int | return: color[] | hb::Extended::ArrayColorSlice | 공통 C++ + VM |
| arrayColorUnique | Array Color Unique / 중복 없는 배열 사본 · Color | array: color[] | return: color[] | hb::Extended::ArrayColorUnique | 공통 C++ + VM |
| arrayTransformLength | Array Transform Length / 배열 길이 · Transform | array: transform[] | return: int | hb::Extended::ArrayTransformLength | 공통 C++ + VM |
| arrayTransformLastIndex | Array Transform Last Index / 마지막 배열 인덱스 · Transform | array: transform[] | return: int | hb::Extended::ArrayTransformLastIndex | 공통 C++ + VM |
| arrayTransformIsEmpty | Array Transform Is Empty / 빈 배열 · Transform | array: transform[] | return: bool | hb::Extended::ArrayTransformIsEmpty | 공통 C++ + VM |
| arrayTransformIsValidIndex | Array Transform Is Valid Index / 유효한 배열 인덱스 · Transform | array: transform[], index: int | return: bool | hb::Extended::ArrayTransformIsValidIndex | 공통 C++ + VM |
| arrayTransformGet | Array Transform Get / 배열 원소 읽기 · Transform | array: transform[], index: int | return: transform | hb::Extended::ArrayTransformGet | 공통 C++ + VM |
| arrayTransformFind | Array Transform Find / 배열 원소 찾기 · Transform | array: transform[], item: transform | return: int | hb::Extended::ArrayTransformFind | 공통 C++ + VM |
| arrayTransformContains | Array Transform Contains / 배열 원소 포함 · Transform | array: transform[], item: transform | return: bool | hb::Extended::ArrayTransformContains | 공통 C++ + VM |
| arrayTransformReverse | Array Transform Reverse / 배열 역순 사본 · Transform | array: transform[] | return: transform[] | hb::Extended::ArrayTransformReverse | 공통 C++ + VM |
| arrayTransformAppend | Array Transform Append / 배열 합친 사본 · Transform | array: transform[], other: transform[] | return: transform[] | hb::Extended::ArrayTransformAppend | 공통 C++ + VM |
| arrayTransformSlice | Array Transform Slice / 배열 구간 사본 · Transform | array: transform[], start: int, count: int | return: transform[] | hb::Extended::ArrayTransformSlice | 공통 C++ + VM |
| arrayTransformUnique | Array Transform Unique / 중복 없는 배열 사본 · Transform | array: transform[] | return: transform[] | hb::Extended::ArrayTransformUnique | 공통 C++ + VM |

## 물리

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| trace | Raycast / 레이캐스트 | exec: exec, start: vec3, end: vec3 | then: exec, return: hit | — | VM / 브라우저 서비스 |
| lineTrace | Line Trace / 선 충돌 검사 | exec: exec, start: vec3, end: vec3, channel: string, ignoreSelf: bool, ignore: object[] | then: exec, hit: hit | — | VM / 브라우저 서비스 |
| impulse | Add Impulse / 충격량 더하기 | exec: exec, target: object, impulse: vec3 | then: exec | hb::Physics::AddImpulse | 공통 C++ + VM |
| collisionEnabled | Set Collision Enabled / 충돌 활성화 | exec: exec, target: object, enabled: bool | then: exec | hb::Physics::SetCollisionEnabled | 공통 C++ + VM |
| getVelocity | Get Velocity / 속도 가져오기 | target: object | return: vec3 | hb::Physics::GetVelocity | 공통 C++ + VM |
| setVelocity | Set Velocity / 속도 설정 | exec: exec, target: object, velocity: vec3 | then: exec | hb::Physics::SetVelocity | 공통 C++ + VM |
| addForce | Add Force / 힘 더하기 | exec: exec, target: object, force: vec3 | then: exec | hb::Physics::AddForce | 공통 C++ + VM |
| getAngularVelocity | Get Angular Velocity / 각속도 가져오기 | target: object | return: vec3 | hb::Physics::GetAngularVelocity | 공통 C++ + VM |
| setAngularVelocity | Set Angular Velocity / 각속도 설정 | exec: exec, target: object, velocity: vec3 | then: exec | hb::Physics::SetAngularVelocity | 공통 C++ + VM |
| physicsMass | Get Mass / 실제 질량 가져오기 | target: object | return: float | hb::Physics::GetMass | 공통 C++ + VM |
| physicsSleeping | Is Sleeping / 수면 상태 가져오기 | target: object | return: bool | hb::Physics::IsSleeping | 공통 C++ + VM |
| physicsSleep | Set Sleeping / 강체 수면 설정 | exec: exec, target: object, sleeping: bool | then: exec | hb::Physics::SetSleeping | 공통 C++ + VM |
| physicsForce | Apply Force / 모드로 힘 적용 | exec: exec, target: object, force: vec3, mode: string | then: exec | hb::Physics::ApplyForce | 공통 C++ + VM |
| physicsForceAt | Apply Force At Position / 위치에 힘 적용 | exec: exec, target: object, force: vec3, position: vec3, mode: string | then: exec | hb::Physics::ApplyForceAtPosition | 공통 C++ + VM |
| physicsTorque | Add Torque / 토크 적용 | exec: exec, target: object, torque: vec3 | then: exec | hb::Physics::AddTorque | 공통 C++ + VM |
| physicsAngularImpulse | Add Angular Impulse / 각 충격량 적용 | exec: exec, target: object, impulse: vec3 | then: exec | hb::Physics::AddAngularImpulse | 공통 C++ + VM |

## 오브젝트

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| members | Get Object Members / 공개 멤버 읽기 | target: object | name: string, position: vec3, visible: bool | — | VM / 브라우저 서비스 |
| isValid | Is Valid / 객체 유효성 | target: object | return: bool | — | VM / 브라우저 서비스 |
| cast | Cast To Class / 클래스 변환 | exec: exec, target: object, class: string | then: exec, object: object, failed: exec | — | 기본 객체 클래스 검사 |
| self | Self / 자기 자신 | — | return: object | — | VM / 브라우저 서비스 |
| spawn | Spawn Actor / 액터 생성 | exec: exec, class: string, transform: transform | then: exec, actor: object | — | VM / 브라우저 서비스 |
| destroy | Destroy Actor / 액터 제거 | exec: exec, target: object | then: exec | — | VM / 브라우저 서비스 |
| setLifeSpan | Set Life Span / 수명 설정 | exec: exec, target: object, lifeSpan: float | then: exec | — | VM / 브라우저 서비스 |
| visibility | Set Visibility / 표시 설정 | exec: exec, target: object, visible: bool | then: exec | — | VM / 브라우저 서비스 |
| attach | Attach To / 부모에 연결 | exec: exec, target: object, parent: object | then: exec | — | VM / 브라우저 서비스 |
| getDisplayName | Get Display Name / 오브젝트 이름 | target: object | return: string | — | VM / 브라우저 서비스 |
| getActorBounds | Get Actor Bounds / 오브젝트 경계 | target: object | origin: vec3, extent: vec3 | — | VM / 브라우저 서비스 |
| getDistanceTo | Get Distance To / 오브젝트 사이 거리 | target: object, other: object | return: float | — | VM / 브라우저 서비스 |
| sceneSpawn | Spawn / 에셋/클래스 생성 | exec: exec, blueprintOrPrefab: string, transform: transform, actorId: string | then: exec, return: object | hb::Scene::Spawn | 공통 C++ + VM |
| sceneDestroy | Destroy / 생성 액터 제거/풀 반환 | exec: exec, target: object | then: exec | hb::Scene::Destroy | 공통 C++ + VM |
| sceneFindClass | Get All Actors Of Class / 클래스로 액터 찾기 | className: string, includeInactive: bool | return: object[] | hb::Scene::GetAllActorsOfClass | 공통 C++ + VM |
| sceneFindTag | Get Actors With Tag / 태그로 액터 찾기 | tag: string, includeInactive: bool | return: object[] | hb::Scene::GetActorsWithTag | 공통 C++ + VM |
| sceneFindId | Find Actor By Id / ID로 액터 찾기 | id: string, includeInactive: bool | return: object | hb::Scene::FindActorById | 공통 C++ + VM |
| sceneInstanceActor | Get Instance Actor / 인스턴스 로컬 ID로 액터 찾기 | instance: object, localId: string, includeInactive: bool | return: object | hb::Scene::GetInstanceActor | 공통 C++ + VM |
| sceneInstanceActors | Get Instance Actors / 인스턴스 액터 목록 | instance: object, includeInactive: bool | return: object[] | hb::Scene::GetInstanceActors | 공통 C++ + VM |
| sceneInstanceLocalId | Get Instance Local Id / 인스턴스 로컬 ID | instance: object | return: string | hb::Scene::GetInstanceLocalId | 공통 C++ + VM |

## C++ 공개 함수

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| door | Open Door / 문 열기 | exec: exec | then: exec | — | VM / 브라우저 서비스 |

## 오디오

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| sound | Play Sound / 효과음 재생 | exec: exec, name: string | then: exec | — | VM / 브라우저 서비스 |
| playSoundAt | Play Sound At Location / 위치에서 소리 재생 | exec: exec, sound: string, position: vec3, volume: float | then: exec | — | 오디오 재생; 위치 음향 없음 |
| stopSound | Stop Sound / 소리 정지 | exec: exec, sound: string | then: exec | — | VM / 브라우저 서비스 |
| playSoundRandom | Play Random Sound / 무작위 소리 재생 | exec: exec, sounds: string[], position: vec3, volume: float, pitchMin: float, pitchMax: float | then: exec | — | VM / 브라우저 서비스 |
| getMasterVolume | Get Master Volume / 전체 볼륨 | — | return: float | — | VM / 브라우저 서비스 |
| setMasterVolume | Set Master Volume / 전체 볼륨 설정 | exec: exec, volume: float | then: exec | — | VM / 브라우저 서비스 |
| audioVoiceBudget | Set Voice Budget / 음성 예산 설정 | exec: exec, target: object, real: int, tracked: int | then: exec | hb::Audio::SetVoiceBudget | 공통 C++ + VM |
| audioVoicePriority | Set Priority / 음성 우선순위 지정 | exec: exec, handle: string, priority: int | then: exec | hb::Audio::SetPriority | 공통 C++ + VM |
| audioRealVoices | Get Real Voice Count / 실제 재생 음성 수 | target: object | return: int | hb::Audio::GetRealVoiceCount | 공통 C++ + VM |
| audioVirtualVoices | Get Virtual Voice Count / 가상 재생 음성 수 | target: object | return: int | hb::Audio::GetVirtualVoiceCount | 공통 C++ + VM |
| audioPlay | Play / 소리 재생 | exec: exec, asset: string, volume: float, pitch: float, bus: string | then: exec, return: string | hb::Audio::Play | 공통 C++ + VM |
| audioStop | Stop / 소리 핸들 정지 | exec: exec, handle: string | then: exec | hb::Audio::Stop | 공통 C++ + VM |
| audioMusic | Play Music / 배경음 전환 | exec: exec, asset: string, fadeSeconds: float | then: exec | hb::Audio::PlayMusic | 공통 C++ + VM |
| audioStopMusic | Stop Music / 배경음 정지 | exec: exec, fadeSeconds: float | then: exec | hb::Audio::StopMusic | 공통 C++ + VM |
| audioPlayAt | Play At / 위치 소리 재생 | exec: exec, asset: string, position: vec3, volume: float, pitch: float, bus: string | then: exec, return: string | hb::Audio::PlayAt | 공통 C++ + VM |
| mixerDuckingSet | Set Ducking / 믹서 사이드체인 지정 | exec: exec, target: object, asset: string, bus: string, source: string, threshold: float, ratio: float, attack: float, release: float | then: exec | hb::AudioMixer::SetDucking | 공통 C++ + VM |
| mixerDuckingClear | Clear Ducking / 믹서 사이드체인 해제 | exec: exec, target: object, asset: string, bus: string | then: exec | hb::AudioMixer::ClearDucking | 공통 C++ + VM |
| mixerDuckingGain | Get Ducking Gain / 믹서 사이드체인 게인 | target: object, asset: string, bus: string | return: float | hb::AudioMixer::GetDuckingGain | 공통 C++ + VM |
| mixerSet | Set Float / 믹서 파라미터 지정 | exec: exec, target: object, asset: string, parameter: string, value: float | then: exec | hb::AudioMixer::SetFloat | 공통 C++ + VM |
| mixerGet | Get Float / 믹서 파라미터 가져오기 | target: object, asset: string, parameter: string | return: float | hb::AudioMixer::GetFloat | 공통 C++ + VM |
| mixerClear | Clear Float / 믹서 파라미터 재정의 해제 | exec: exec, target: object, asset: string, parameter: string | then: exec | hb::AudioMixer::ClearFloat | 공통 C++ + VM |
| mixerSnapshot | Transition To / 믹서 스냅샷 전환 | exec: exec, target: object, asset: string, snapshot: string, duration: float, curve: string | then: exec | hb::AudioMixer::TransitionTo | 공통 C++ + VM |
| mixerSnapshots | Transition To Snapshots / 믹서 스냅샷 가중 혼합 전환 | exec: exec, target: object, asset: string, snapshots: string[], weights: float[], duration: float, curve: string | then: exec | hb::AudioMixer::TransitionToSnapshots | 공통 C++ + VM |
| mixerSetTransition | Set Snapshot Transition / 스냅샷 파라미터 전환 지정 | exec: exec, target: object, asset: string, snapshot: string, bus: string, parameter: string, curve: string | then: exec | hb::AudioMixer::SetSnapshotTransition | 공통 C++ + VM |
| mixerClearTransition | Clear Snapshot Transition / 스냅샷 파라미터 전환 해제 | exec: exec, target: object, asset: string, snapshot: string, bus: string, parameter: string | then: exec | hb::AudioMixer::ClearSnapshotTransition | 공통 C++ + VM |

## 사용자 정의

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| customFunction | Custom Function / 사용자 함수 | exec: exec | then: exec | — | VM / 브라우저 서비스 |
| reroute | Reroute / 연결 정리 | value: float | value: float | — | VM / 브라우저 서비스 |

## 시간

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| timeline | Timeline / 타임라인 | play: exec, start: exec, stop: exec, reverse: exec, reverseEnd: exec, setTime: exec, time: float | update: exec, finished: exec, direction: string | — | VM / 브라우저 서비스 |
| timer | Set Timer / 타이머 설정 | exec: exec, duration: float, loop: bool, event: string | then: exec, handle: string | hb::Timers::SetTimer | 공통 C++ + VM |
| clearTimer | Clear Timer / 타이머 해제 | exec: exec, handle: string | then: exec | hb::Timers::ClearTimer | 공통 C++ + VM |
| time | Get Game Time / 게임 시간 초 시간측정 | — | return: float | hb::Clock::GetGameTime | 공통 C++ + VM |
| isGamePaused | Is Game Paused / 게임 일시정지 여부 | — | return: bool | — | VM / 브라우저 서비스 |
| now | Now / 현재 날짜와 시각 | — | year: int, month: int, day: int, hour: int, minute: int, second: int, text: string | — | VM / 브라우저 서비스 |
| deltaSeconds | Get World Delta Seconds / 프레임 델타 시간 | — | return: float | hb::Clock::GetWorldDeltaSeconds | 공통 C++ + VM |
| realTime | Get Real Time / 실제 경과 시간 초 | — | return: float | hb::Clock::GetRealTime | 공통 C++ + VM |
| timeScale | Set Time Scale / 게임 시간 배율 | exec: exec, scale: float | then: exec | hb::Clock::SetTimeScale | 공통 C++ + VM |
| gamePaused | Set Paused / 게임 시간 일시정지 | exec: exec, paused: bool | then: exec | hb::Clock::SetPaused | 공통 C++ + VM |
| pauseTimer | Pause Timer / 타이머 일시정지 | exec: exec, handle: string | then: exec | hb::Timers::PauseTimer | 공통 C++ + VM |
| resumeTimer | Resume Timer / 타이머 재개 | exec: exec, handle: string | then: exec | hb::Timers::ResumeTimer | 공통 C++ + VM |
| timerElapsed | Get Timer Elapsed / 타이머 경과 시간 | handle: string | return: float | hb::Timers::GetTimerElapsed | 공통 C++ + VM |
| timerRemaining | Get Timer Remaining / 타이머 남은 시간 | handle: string | return: float | hb::Timers::GetTimerRemaining | 공통 C++ + VM |
| timerActive | Is Timer Active / 타이머 활성 여부 | handle: string | return: bool | hb::Timers::IsTimerActive | 공통 C++ + VM |
| startStopwatch | Start Stopwatch / 시간측정 시작 스톱워치 | exec: exec, name: string | then: exec, handle: string | hb::Timers::StartStopwatch | 공통 C++ + VM |
| stopwatchElapsed | Get Stopwatch Elapsed / 시간측정 경과 스톱워치 | handle: string | return: float | hb::Timers::GetStopwatchElapsed | 공통 C++ + VM |
| stopStopwatch | Stop Stopwatch / 시간측정 종료 스톱워치 | exec: exec, handle: string | then: exec, return: float | hb::Timers::StopStopwatch | 공통 C++ + VM |

## 비교

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| greater | Greater / 크다 | a: float, b: float | return: bool | — | VM / 브라우저 서비스 |
| less | Less / 작다 | a: float, b: float | return: bool | — | VM / 브라우저 서비스 |
| equal | Equal / 같다 | a: float, b: float | return: bool | — | VM / 브라우저 서비스 |
| notEqual | Not Equal / 다르다 | a: float, b: float | return: bool | — | VM / 브라우저 서비스 |
| greaterEqual | Greater Equal / 크거나 같다 | a: float, b: float | return: bool | hb::Extended::GreaterEqual | 공통 C++ + VM |
| lessEqual | Less Equal / 작거나 같다 | a: float, b: float | return: bool | hb::Extended::LessEqual | 공통 C++ + VM |
| inRange | In Range / 범위 안에 있는 실수 | value: float, min: float, max: float | return: bool | hb::Extended::InRange | 공통 C++ + VM |
| nearlyZero | Nearly Zero / 거의 0 | value: float, tolerance: float | return: bool | hb::Extended::NearlyZero | 공통 C++ + VM |

## 논리

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| and | AND / 그리고 | a: bool, b: bool | return: bool | — | VM / 브라우저 서비스 |
| or | OR / 또는 | a: bool, b: bool | return: bool | — | VM / 브라우저 서비스 |
| not | NOT / 반전 | value: bool | return: bool | — | VM / 브라우저 서비스 |
| select | Select Float / 조건 값 선택 | condition: bool, a: float, b: float | return: float | — | VM / 브라우저 서비스 |
| boolXor | Bool Xor / 불리언 배타적 OR | a: bool, b: bool | return: bool | hb::Extended::BoolXor | 공통 C++ + VM |
| boolNand | Bool Nand / 불리언 NAND | a: bool, b: bool | return: bool | hb::Extended::BoolNand | 공통 C++ + VM |
| boolNor | Bool Nor / 불리언 NOR | a: bool, b: bool | return: bool | hb::Extended::BoolNor | 공통 C++ + VM |
| selectValue | Select Value / 자료형별 값 선택 | condition: bool, a: float, b: float | return: float | — | VM / 브라우저 서비스 |

## 컴포넌트

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| getComponent | Get Component / 컴포넌트 찾기 | target: object, class: string | return: object | — | VM / 브라우저 서비스 |
| addComponent | Add Component / 컴포넌트 추가 | exec: exec, target: object, class: string | then: exec, return: object | — | VM / 브라우저 서비스 |
| componentEnabled | Set Component Enabled / 컴포넌트 활성화 | exec: exec, target: object, enabled: bool | then: exec | — | VM / 브라우저 서비스 |
| componentGetFloat | Get Float / 컴포넌트 수치 읽기 | target: object, component: string, property: string | return: float | hb::Components::GetFloat | 공통 C++ + VM |
| componentSetFloat | Set Float / 컴포넌트 수치 지정 | exec: exec, target: object, component: string, property: string, value: float | then: exec | hb::Components::SetFloat | 공통 C++ + VM |
| componentGetBool | Get Bool / 컴포넌트 논리값 읽기 | target: object, component: string, property: string | return: bool | hb::Components::GetBool | 공통 C++ + VM |
| componentSetBool | Set Bool / 컴포넌트 논리값 지정 | exec: exec, target: object, component: string, property: string, value: bool | then: exec | hb::Components::SetBool | 공통 C++ + VM |
| componentGetString | Get String / 컴포넌트 문자열 읽기 | target: object, component: string, property: string | return: string | hb::Components::GetString | 공통 C++ + VM |
| componentSetString | Set String / 컴포넌트 문자열 지정 | exec: exec, target: object, component: string, property: string, value: string | then: exec | hb::Components::SetString | 공통 C++ + VM |
| componentGetVector | Get Vector / 컴포넌트 벡터 읽기 | target: object, component: string, property: string | return: vec3 | hb::Components::GetVector | 공통 C++ + VM |
| componentSetVector | Set Vector / 컴포넌트 벡터 지정 | exec: exec, target: object, component: string, property: string, value: vec3 | then: exec | hb::Components::SetVector | 공통 C++ + VM |
| componentGetColor | Get Color / 컴포넌트 색상 읽기 | target: object, component: string, property: string | return: color | hb::Components::GetColor | 공통 C++ + VM |
| componentSetColor | Set Color / 컴포넌트 색상 지정 | exec: exec, target: object, component: string, property: string, value: color | then: exec | hb::Components::SetColor | 공통 C++ + VM |
| componentGetJson | Get Text / 컴포넌트 JSON 읽기 | target: object, component: string, property: string | return: string | hb::Components::GetText | 공통 C++ + VM |
| componentSetJson | Set Text / 컴포넌트 JSON 지정 | exec: exec, target: object, component: string, property: string, json: string | then: exec | hb::Components::SetText | 공통 C++ + VM |

## 문자열

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| concat | Append String / 문자열 합치기 | a: string, b: string | return: string | — | VM / 브라우저 서비스 |
| stringLength | String Length / 문자열 길이 | value: string | return: int | — | VM / 브라우저 서비스 |
| contains | Contains / 문자열 포함 | value: string, search: string | return: bool | — | VM / 브라우저 서비스 |
| toString | Float To String / 실수를 문자열로 | value: float | return: string | — | function toString() { [native code] } |
| stringToFloat | String To Float / 문자열을 실수로 | value: string | return: float, valid: bool | — | VM / 브라우저 서비스 |
| stringToInt | String To Int / 문자열을 정수로 | value: string | return: int, valid: bool | — | VM / 브라우저 서비스 |
| formatText | Format Text / 문장 만들기 | format: string, arg0: string, arg1: string, arg2: string, arg3: string | return: string | — | VM / 브라우저 서비스 |
| stringEqual | String Equal / 문자열 같다 | a: string, b: string | return: bool | hb::Extended::StringEqual | 공통 C++ + VM |
| stringNotEqual | String Not Equal / 문자열 다르다 | a: string, b: string | return: bool | hb::Extended::StringNotEqual | 공통 C++ + VM |
| startsWith | Starts With / 문자열로 시작하는지 | value: string, search: string | return: bool | hb::Extended::StartsWith | 공통 C++ + VM |
| endsWith | Ends With / 문자열로 끝나는지 | value: string, search: string | return: bool | hb::Extended::EndsWith | 공통 C++ + VM |
| stringIsEmpty | String Is Empty / 빈 문자열 | value: string | return: bool | hb::Extended::StringIsEmpty | 공통 C++ + VM |
| unicodeLength | Unicode Length / 한글 포함 문자 수 | value: string | return: int | hb::Extended::UnicodeLength | 공통 C++ + VM |
| reverseString | Reverse String / 문자열 뒤집기 | value: string | return: string | hb::Extended::ReverseString | 공통 C++ + VM |
| leftString | Left String / 앞에서 문자열 자르기 | value: string, count: int | return: string | hb::Extended::LeftString | 공통 C++ + VM |
| rightString | Right String / 뒤에서 문자열 자르기 | value: string, count: int | return: string | hb::Extended::RightString | 공통 C++ + VM |
| leftChop | Left Chop / 뒤쪽 문자 제거 | value: string, count: int | return: string | hb::Extended::LeftChop | 공통 C++ + VM |
| rightChop | Right Chop / 앞쪽 문자 제거 | value: string, count: int | return: string | hb::Extended::RightChop | 공통 C++ + VM |
| substring | Substring / 문자열 구간 | value: string, start: int, count: int | return: string | hb::Extended::Substring | 공통 C++ + VM |
| findString | Find String / 문자열 위치 찾기 | value: string, search: string | return: int | hb::Extended::FindString | 공통 C++ + VM |
| replaceString | Replace String / 문자열 모두 바꾸기 | value: string, search: string, replacement: string | return: string | hb::Extended::ReplaceString | 공통 C++ + VM |
| splitString | Split String / 문자열 분리 배열 | value: string, separator: string | return: string[] | hb::Extended::SplitString | 공통 C++ + VM |
| joinStrings | Join Strings / 문자열 배열 합치기 | values: string[], separator: string | return: string | hb::Extended::JoinStrings | 공통 C++ + VM |
| trimString | Trim String / 공백 문자 제거 | value: string | return: string | hb::Extended::TrimString | 공통 C++ + VM |
| lowerString | Lower String / 영문 소문자로 | value: string | return: string | hb::Extended::LowerString | 공통 C++ + VM |
| upperString | Upper String / 영문 대문자로 | value: string | return: string | hb::Extended::UpperString | 공통 C++ + VM |

## 애니메이션

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| playAnimation | Play Animation / 애니메이션 재생 | exec: exec, target: object, clip: string, loop: bool | then: exec | — | VM / 브라우저 서비스 |
| stopAnimation | Stop Animation / 애니메이션 정지 | exec: exec, target: object | then: exec | — | VM / 브라우저 서비스 |

## 머테리얼

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| setMaterial | Set / 머테리얼 지정 | exec: exec, target: object, material: string, slot: int | then: exec | hb::Materials::Set | 공통 C++ + VM |
| materialTexture | Set Texture / 머테리얼 텍스처 설정 | exec: exec, target: object, parameter: string, texture: string | then: exec | hb::Materials::SetTexture | 공통 C++ + VM |
| materialVector | Set Vector / 머테리얼 벡터 설정 | exec: exec, target: object, parameter: string, value: vec3 | then: exec | hb::Materials::SetVector | 공통 C++ + VM |
| materialColor | Set Color / 머테리얼 색상 설정 | exec: exec, target: object, parameter: string, value: color | then: exec | hb::Materials::SetColor | 공통 C++ + VM |
| materialFloat | Set Float / 머테리얼 실수 설정 | exec: exec, target: object, parameter: string, value: float | then: exec | hb::Materials::SetFloat | 공통 C++ + VM |
| materialLayerParameter | Layer Parameter Key / 레이어 파라미터 이름 | id: string, name: string, blend: bool | return: string | hb::Materials::LayerParameterKey | 공통 C++ + VM |
| materialResidentMip | Set Resident Mip / 텍스처 상주 시작 밉 설정 | exec: exec, target: object, parameter: string, level: int | then: exec | hb::Materials::SetResidentMip | 공통 C++ + VM |
| materialTextureRegion | Set Texture Region / 텍스처 밉 영역 픽셀 지정 | exec: exec, target: object, parameter: string, level: int, origin: vec3, size: vec3, pixels: color[] | then: exec | hb::Materials::SetTextureRegion | 공통 C++ + VM |

## 렌더링

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| lightIntensity | Set Light Intensity / 광원 밝기 설정 | exec: exec, target: object, value: float | then: exec | — | VM / 브라우저 서비스 |
| wasRecentlyRendered | Was Recently Rendered / 화면에 보이는지 | target: object | return: bool | — | VM / 브라우저 서비스 |
| textRenderSetText | Set Text Render Text / 월드 글자 바꾸기 | exec: exec, target: object, text: string | then: exec | — | VM / 브라우저 서비스 |
| reflectionProbeAdvancedBlend | Set Advanced Blend / 반사 고급 경계 혼합 | exec: exec, target: object, value: bool, component: string | then: exec | hb::ReflectionProbes::SetAdvancedBlend | 공통 C++ + VM |
| reflectionProbeBlendFaces | Set Blend Faces / 반사 면별 혼합 거리 | exec: exec, target: object, positive: vec3, negative: vec3, component: string | then: exec | hb::ReflectionProbes::SetBlendFaces | 공통 C++ + VM |
| reflectionProbeFaceFade | Set Face Fade / 반사 방향별 가중치 | exec: exec, target: object, positive: vec3, negative: vec3, component: string | then: exec | hb::ReflectionProbes::SetFaceFade | 공통 C++ + VM |
| reflectionProbeNormalBlend | Set Normal Blend Distance / 반사 바깥 노멀 억제 거리 | exec: exec, target: object, value: float, component: string | then: exec | hb::ReflectionProbes::SetNormalBlendDistance | 공통 C++ + VM |
| reflectionProbeNormalFaces | Set Normal Blend Faces / 반사 면별 노멀 억제 거리 | exec: exec, target: object, positive: vec3, negative: vec3, component: string | then: exec | hb::ReflectionProbes::SetNormalBlendFaces | 공통 C++ + VM |
| reflectionProbeProxy | Set Proxy Volume / 반사 투영 프록시 지정 | exec: exec, target: object, proxy: object, component: string, proxyComponent: string | then: exec | hb::ReflectionProbes::SetProxyVolume | 공통 C++ + VM |
| reflectionProbeInfluenceProxy | Set Use Influence Volume / 반사 영향 영역 투영 사용 | exec: exec, target: object, value: bool, component: string | then: exec | hb::ReflectionProbes::SetUseInfluenceVolume | 공통 C++ + VM |
| reflectionProbePriorityBlend | Set Priority Blend / 반사 우선 캡처 덮어쓰기 | exec: exec, target: object, value: bool, component: string | then: exec | hb::ReflectionProbes::SetPriorityBlend | 공통 C++ + VM |
| reflectionProbeSphere | Set Sphere / 반사 구형 영역 지정 | exec: exec, target: object, value: float, component: string | then: exec | hb::ReflectionProbes::SetSphere | 공통 C++ + VM |
| reflectionProbeShape | Set Shape / 반사 영역 모양 지정 | exec: exec, target: object, value: string, component: string | then: exec | hb::ReflectionProbes::SetShape | 공통 C++ + VM |
| reflectionProbeRadius | Set Radius / 반사 영역 반경 지정 | exec: exec, target: object, value: float, component: string | then: exec | hb::ReflectionProbes::SetRadius | 공통 C++ + VM |
| reflectionProbeRefresh | Refresh / 반사 프로브 갱신 | exec: exec, target: object, component: string | then: exec | hb::ReflectionProbes::Refresh | 공통 C++ + VM |
| reflectionProbeIntensity | Set Intensity / 반사 강도 지정 | exec: exec, target: object, value: float, component: string | then: exec | hb::ReflectionProbes::SetIntensity | 공통 C++ + VM |
| reflectionProbeDiffuse | Set Diffuse Intensity / 간접광 강도 지정 | exec: exec, target: object, value: float, component: string | then: exec | hb::ReflectionProbes::SetDiffuseIntensity | 공통 C++ + VM |

## 장면

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| openScene | Open / 장면 열기 | exec: exec, scene: string | then: exec | hb::Scene::Open | 공통 C++ + VM |
| reloadScene | Reload Scene / 장면 다시 불러오기 | exec: exec | then: exec | — | VM / 브라우저 서비스 |
| getCurrentScene | Get Current Scene / 현재 장면 가져오기 | — | return: string | — | VM / 브라우저 서비스 |
| openSceneArgs | Open With Arguments / 장면 열기와 인자 | exec: exec, scene: string, json: string | then: exec | hb::Scene::OpenWithArguments | 공통 C++ + VM |

## 설정

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| getSupportedResolutions | Get Supported Resolutions / 지원 해상도 목록 | — | return: vec2[] | — | VM / 브라우저 서비스 |
| setUiTextScale | Set UI Text Scale / UI 글자 크기 배율 | exec: exec, scale: float | then: exec | — | VM / 브라우저 서비스 |
| setColorblindMode | Set Colorblind Mode / 색맹 보정 | exec: exec, mode: int | then: exec | — | VM / 브라우저 서비스 |
| resetPlayerSettings | Reset Player Settings / 플레이어 설정 초기화 | exec: exec | then: exec | — | VM / 브라우저 서비스 |

## 카메라

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| startCameraFade | Start Camera Fade / 화면 페이드 | exec: exec, fromAlpha: float, toAlpha: float, duration: float, color: color, holdWhenFinished: bool | then: exec | — | VM / 브라우저 서비스 |
| stopCameraFade | Stop Camera Fade / 화면 페이드 끄기 | exec: exec | then: exec | — | VM / 브라우저 서비스 |
| setViewTarget | Set View Target with Blend / 카메라 전환 | exec: exec, target: object, blendTime: float | then: exec | — | VM / 브라우저 서비스 |
| setFieldOfView | Set Field of View / 시야각 설정 | exec: exec, target: object, fov: float | then: exec | — | VM / 브라우저 서비스 |
| projectWorldToScreen | Project World to Screen / 월드 위치를 화면 좌표로 | world: vec3 | return: bool, screen: vec2 | — | VM / 브라우저 서비스 |
| cameraOrthoSize | Set Ortho Size / 카메라 직교 크기 | exec: exec, target: object, size: float | then: exec | hb::Camera::SetOrthoSize | 공통 C++ + VM |
| cameraFollow | Follow / 카메라 따라가기 | exec: exec, target: object, subject: object | then: exec | hb::Camera::Follow | 공통 C++ + VM |
| cameraShake | Shake / 카메라 흔들기 | exec: exec, target: object, intensity: float, duration: float | then: exec | hb::Camera::Shake | 공통 C++ + VM |
| screenFlash | Flash / 화면 번쩍임 | exec: exec, color: color, duration: float | then: exec | hb::Camera::Flash | 공통 C++ + VM |

## UI

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| showSubtitle | Show Subtitle / 자막 표시 | exec: exec, text: string, duration: float | then: exec | — | VM / 브라우저 서비스 |
| clearSubtitle | Clear Subtitle / 자막 지우기 | exec: exec | then: exec | — | VM / 브라우저 서비스 |
| createWidget | Create Widget / 위젯 생성 | exec: exec, class: string | then: exec, widget: object | — | VM / 브라우저 서비스 |
| addViewport | Add To Viewport / 뷰포트에 위젯 추가 | exec: exec, widget: object | then: exec | — | VM / 브라우저 서비스 |
| setText | Set Text / 텍스트 설정 | exec: exec, widget: object, text: string | then: exec | — | VM / 브라우저 서비스 |
| uiShow | Show / 위젯 UI 표시 | exec: exec, target: object, asset: string, instance: string | then: exec | hb::UI::Show | 공통 C++ + VM |
| uiRemove | Remove / 위젯 UI 제거 | exec: exec, target: object, instance: string | then: exec | hb::UI::Remove | 공통 C++ + VM |
| uiSetText | Set Text / 위젯 텍스트 지정 | exec: exec, target: object, instance: string, element: string, text: string | then: exec | hb::UI::SetText | 공통 C++ + VM |
| uiGetText | Get Text / 위젯 텍스트 가져오기 | target: object, instance: string, element: string | return: string | hb::UI::GetText | 공통 C++ + VM |
| uiSetValue | Set Value / 위젯 값 지정 | exec: exec, target: object, instance: string, element: string, value: float | then: exec | hb::UI::SetValue | 공통 C++ + VM |
| uiGetValue | Get Value / 위젯 값 가져오기 | target: object, instance: string, element: string | return: float | hb::UI::GetValue | 공통 C++ + VM |
| uiSetVisible | Set Visible / 위젯 표시 상태 | exec: exec, target: object, instance: string, element: string, visible: bool | then: exec | hb::UI::SetVisible | 공통 C++ + VM |
| uiSetEnabled | Set Enabled / 위젯 활성 상태 | exec: exec, target: object, instance: string, element: string, enabled: bool | then: exec | hb::UI::SetEnabled | 공통 C++ + VM |
| uiFocus | Focus / 위젯 입력 포커스 | exec: exec, target: object, instance: string, element: string | then: exec | hb::UI::Focus | 공통 C++ + VM |
| uiSetTexture | Set Texture / 위젯 그림 지정 | exec: exec, target: object, instance: string, element: string, texture: string | then: exec | hb::UI::SetTexture | 공통 C++ + VM |
| uiSetPosition | Set Position / 위젯 위치 지정 | exec: exec, target: object, instance: string, element: string, position: vec2 | then: exec | hb::UI::SetPosition | 공통 C++ + VM |
| uiSetSize | Set Size / 위젯 크기 지정 | exec: exec, target: object, instance: string, element: string, size: vec2 | then: exec | hb::UI::SetSize | 공통 C++ + VM |
| uiSetRotation | Set Rotation / 위젯 회전 지정 | exec: exec, target: object, instance: string, element: string, rotation: float | then: exec | hb::UI::SetRotation | 공통 C++ + VM |
| uiSetScale | Set Scale / 위젯 배율 지정 | exec: exec, target: object, instance: string, element: string, scale: vec2 | then: exec | hb::UI::SetScale | 공통 C++ + VM |
| uiSetColor | Set Color / 위젯 색상 지정 | exec: exec, target: object, instance: string, element: string, color: color | then: exec | hb::UI::SetColor | 공통 C++ + VM |
| uiSetOpacity | Set Opacity / 위젯 불투명도 지정 | exec: exec, target: object, instance: string, element: string, opacity: float | then: exec | hb::UI::SetOpacity | 공통 C++ + VM |
| uiSetFont | Set Font / 위젯 글꼴 지정 | exec: exec, target: object, instance: string, element: string, font: string | then: exec | hb::UI::SetFont | 공통 C++ + VM |
| uiSetFontSize | Set Font Size / 위젯 글자 크기 | exec: exec, target: object, instance: string, element: string, fontSize: float | then: exec | hb::UI::SetFontSize | 공통 C++ + VM |
| uiSetFillDirection | Set Fill Direction / 위젯 채우기 방향 | exec: exec, target: object, instance: string, element: string, direction: string | then: exec | hb::UI::SetFillDirection | 공통 C++ + VM |
| uiAnimate | Animate / 위젯 간단 애니메이션 | exec: exec, target: object, instance: string, element: string, property: string, to: float, duration: float | then: exec | hb::UI::Animate | 공통 C++ + VM |

## 업적

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| statAdd | Add To Stat / 통계 더하기 | exec: exec, name: string, amount: float | then: exec | — | VM / 브라우저 서비스 |
| statSet | Set Stat / 통계 설정 | exec: exec, name: string, value: float | then: exec | — | VM / 브라우저 서비스 |
| statGet | Get Stat / 통계 값 | name: string | return: float | — | VM / 브라우저 서비스 |
| achievementUnlock | Unlock Achievement / 업적 달성 | exec: exec, id: string | then: exec, return: bool | — | VM / 브라우저 서비스 |
| achievementUnlocked | Is Achievement Unlocked / 업적 달성 여부 | id: string | return: bool | — | VM / 브라우저 서비스 |
| achievementList | Get Unlocked Achievements / 달성한 업적 목록 | — | return: string[] | — | VM / 브라우저 서비스 |
| achievementReset | Reset Achievements And Stats / 업적·통계 초기화 | exec: exec | then: exec | — | VM / 브라우저 서비스 |
| achievementInfo | Get Achievement Info / 업적 정보 | id: string | return: bool, unlocked: bool, title: string, description: string, hidden: bool, progress: float, goal: float | — | VM / 브라우저 서비스 |
| achievementDefined | Get All Achievements / 전체 업적 목록 | — | return: string[] | — | VM / 브라우저 서비스 |

## 레벨

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| preloadAssets | Preload Assets / 에셋 미리 불러오기 | exec: exec, assets: string[] | then: exec | — | VM / 브라우저 서비스 |
| preloadProgress | Get Preload Progress / 미리 불러오기 진행률 | — | return: float | — | VM / 브라우저 서비스 |

## 체력

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| getHealth | Get Health / 체력 | target: object | return: float, max: float | — | VM / 브라우저 서비스 |
| isDead | Is Dead / 죽었는지 | target: object | return: bool | — | VM / 브라우저 서비스 |
| setHealth | Set Health / 체력 설정 | exec: exec, target: object, health: float | then: exec | — | VM / 브라우저 서비스 |
| heal | Heal / 체력 회복 | exec: exec, target: object, amount: float | then: exec | — | VM / 브라우저 서비스 |

## 게임플레이

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| setCheckpoint | Set Checkpoint / 체크포인트 설정 | exec: exec, location: vec3 | then: exec | — | VM / 브라우저 서비스 |
| respawnActor | Respawn / 다시 생성 | exec: exec, target: object | then: exec | — | VM / 브라우저 서비스 |
| getGameMode | Get Game Mode / 게임 모드 가져오기 | — | return: object | hb::Gameplay::GetGameMode | 공통 C++ + VM |
| getGameState | Get Game State / 게임 상태 가져오기 | — | return: object | hb::Gameplay::GetGameState | 공통 C++ + VM |
| getPlayerController | Get Player Controller / 플레이어 컨트롤러 가져오기 | — | return: object | hb::Gameplay::GetPlayerController | 공통 C++ + VM |
| getPlayerState | Get Player State / 플레이어 상태 가져오기 | — | return: object | hb::Gameplay::GetPlayerState | 공통 C++ + VM |
| getPlayerPawn | Get Player Pawn / 플레이어 폰 가져오기 | — | return: object | hb::Gameplay::GetPlayerPawn | 공통 C++ + VM |
| possess | Possess / 폰 제어권 연결 | exec: exec, controller: object, pawn: object | then: exec | hb::Gameplay::Possess | 공통 C++ + VM |
| unPossess | Un Possess / 폰 제어권 해제 | exec: exec, controller: object | then: exec | hb::Gameplay::UnPossess | 공통 C++ + VM |
| addMovementInput | Add Movement Input / 이동 입력 더하기 | exec: exec, target: object, direction: vec3, scale: float | then: exec | hb::Gameplay::AddMovementInput | 공통 C++ + VM |
| jump | Jump / 캐릭터 점프 | exec: exec, target: object | then: exec | hb::Gameplay::Jump | 공통 C++ + VM |

## 피해

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| applyDamage | Apply Damage / 피해 주기 | exec: exec, target: object, damage: float | then: exec | — | VM / 브라우저 서비스 |
| applyRadialDamage | Apply Radial Damage / 범위 피해 주기 | exec: exec, origin: vec3, radius: float, damage: float, falloff: bool | then: exec, count: int | — | VM / 브라우저 서비스 |

## 흐름

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| delayNextTick | Delay Until Next Tick / 다음 프레임까지 지연 | exec: exec | then: exec | — | VM / 브라우저 서비스 |

## 맵

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| mapAdd | Map Add / 맵에 추가한 사본 | map: record, key: string, value: any | return: record | — | VM / 브라우저 서비스 |
| mapRemove | Map Remove / 맵에서 뺀 사본 | map: record, key: string | return: record | — | VM / 브라우저 서비스 |
| mapFind | Map Find / 맵에서 찾기 | map: record, key: string | return: any, found: bool | — | VM / 브라우저 서비스 |
| mapContains | Map Contains / 맵에 키가 있는지 | map: record, key: string | return: bool | — | VM / 브라우저 서비스 |
| mapKeys | Map Keys / 맵 키 목록 | map: record | return: string[] | — | VM / 브라우저 서비스 |
| mapValues | Map Values / 맵 값 목록 | map: record | return: any[] | — | VM / 브라우저 서비스 |
| mapLength | Map Length / 맵 크기 | map: record | return: int | — | VM / 브라우저 서비스 |

## 충돌

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| getOverlappingActors | Get Overlapping Actors / 겹친 오브젝트 목록 | target: object | return: object[] | — | VM / 브라우저 서비스 |
| isOverlappingActor | Is Overlapping Actor / 겹쳐 있는지 | target: object, other: object | return: bool | — | VM / 브라우저 서비스 |

## 저장

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| saveGame | Save Game / 게임 저장 | exec: exec, slot: string | then: exec, success: bool | — | VM / 브라우저 서비스 |
| doesSaveGameExist | Does Save Game Exist / 저장 데이터 있는지 확인 | slot: string | return: bool | — | VM / 브라우저 서비스 |
| getSaveSlotNames | Get Save Slot Names / 저장 슬롯 목록 | — | return: string[] | — | VM / 브라우저 서비스 |
| deleteSaveGame | Delete Save Game / 저장 데이터 삭제 | exec: exec, slot: string | then: exec, success: bool | — | VM / 브라우저 서비스 |
| loadGame | Load Game / 게임 불러오기 | exec: exec, slot: string | then: exec, data: object | — | VM / 브라우저 서비스 |
| saveJsonWrite | Write Text / JSON 저장 | exec: exec, slot: string, json: string | then: exec | hb::Save::WriteText | 공통 C++ + VM |
| saveJsonRead | Read Text / JSON 저장 읽기 | slot: string | return: string | hb::Save::ReadText | 공통 C++ + VM |
| saveJsonDelete | Delete / JSON 저장 삭제 | exec: exec, slot: string | then: exec | hb::Save::Delete | 공통 C++ + VM |

## 스플라인

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| splineLength | Get Spline Length / 스플라인 길이 | target: object | return: float, points: int | — | VM / 브라우저 서비스 |
| splineAtDistance | Get Transform At Distance Along Spline / 스플라인 거리 위치 | target: object, distance: float | position: vec3, direction: vec3, rotation: vec3 | — | VM / 브라우저 서비스 |
| splineAtProgress | Get Transform At Spline Progress / 스플라인 비율 위치 | target: object, progress: float | position: vec3, direction: vec3, rotation: vec3 | — | VM / 브라우저 서비스 |
| splineNearest | Find Nearest Spline Location / 가장 가까운 스플라인 위치 | target: object, point: vec3 | distance: float, position: vec3, direction: vec3, rotation: vec3, gap: float | — | VM / 브라우저 서비스 |
| splineGetPoint | Get Spline Point / 스플라인 점 가져오기 | target: object, index: int | position: vec3, distance: float | — | VM / 브라우저 서비스 |
| splineSetPoint | Set Spline Point / 스플라인 점 옮기기 | exec: exec, target: object, index: int, position: vec3 | then: exec | — | VM / 브라우저 서비스 |
| splineAddPoint | Add Spline Point / 스플라인 점 추가 | exec: exec, target: object, position: vec3, index: int | then: exec | — | VM / 브라우저 서비스 |
| splineRemovePoint | Remove Spline Point / 스플라인 점 삭제 | exec: exec, target: object, index: int | then: exec | — | VM / 브라우저 서비스 |
| splineMoveStart | Start Spline Movement / 경로 이동 시작 | exec: exec, target: object, spline: object | then: exec | — | VM / 브라우저 서비스 |
| splineMoveStop | Stop Spline Movement / 경로 이동 멈추기 | exec: exec, target: object | then: exec | — | VM / 브라우저 서비스 |
| splineMoveSet | Set Spline Movement Distance / 경로 이동 거리 설정 | exec: exec, target: object, distance: float | then: exec | — | VM / 브라우저 서비스 |
| splineMoveState | Get Spline Movement / 경로 이동 상태 | target: object | moving: bool, distance: float, progress: float, backward: bool | — | VM / 브라우저 서비스 |
| splineMeshInfo | Get Spline Mesh Instance / 스플라인 메시 정보 | target: object, index: int | count: int, position: vec3, rotation: vec3 | — | VM / 브라우저 서비스 |
| onSplineEnd | On Spline End / 경로 끝 도착 | — | then: exec, atStart: bool | — | VM 이벤트 진입점 |

## 캐릭터 이동

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| crouch | Crouch / 웅크리기 | exec: exec, target: object | then: exec | — | VM / 브라우저 서비스 |
| unCrouch | Uncrouch / 일어서기 | exec: exec, target: object | then: exec | — | VM / 브라우저 서비스 |
| isCrouched | Is Crouched / 웅크린 상태 | target: object | return: bool, blocked: bool | — | VM / 브라우저 서비스 |
| launchCharacter | Launch Character / 캐릭터 발사 | exec: exec, target: object, velocity: vec3, overrideHorizontal: bool, overrideVertical: bool | then: exec | — | VM / 브라우저 서비스 |
| isGrounded | Is On Ground / 땅에 닿음 | target: object | return: bool | — | VM / 브라우저 서비스 |
| onLanded | On Landed / 착지 | — | then: exec, speed: float, height: float | — | VM 이벤트 진입점 |

## 컨트롤 릭

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| rigSetPosition | Set Control Position / 컨트롤 위치 설정 | exec: exec, target: object, control: string, position: vec3, space: string | then: exec | — | VM / 브라우저 서비스 |
| rigSetRotation | Set Control Rotation / 컨트롤 회전 설정 | exec: exec, target: object, control: string, rotation: vec3, space: string | then: exec | — | VM / 브라우저 서비스 |
| rigSetNumber | Set Control Number / 컨트롤 숫자 설정 | exec: exec, target: object, control: string, value: float | then: exec | — | VM / 브라우저 서비스 |
| rigReach | Reach Object / 오브젝트로 뻗기 | exec: exec, target: object, control: string, object: object, offset: vec3, rotate: bool, seconds: float | then: exec | — | VM / 브라우저 서비스 |
| rigLookAt | Look At / 바라보기 | exec: exec, target: object, position: vec3, weight: float, seconds: float | then: exec | — | VM / 브라우저 서비스 |
| rigClear | Clear Control / 컨트롤 해제 | exec: exec, target: object, control: string, seconds: float | then: exec | — | VM / 브라우저 서비스 |
| rigGetControl | Get Control / 컨트롤 읽기 | target: object, control: string, space: string | position: vec3, rotation: vec3, value: float | — | VM / 브라우저 서비스 |
| rigState | Get Rig State / 릭 상태 | target: object | running: bool, error: float, ms: float | — | VM / 브라우저 서비스 |

## 군중

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| crowdSpawn | Spawn Crowd Members / 군중 더하기 | exec: exec, target: object, count: int, group: string, position: vec3, radius: float | then: exec, added: int | — | VM / 브라우저 서비스 |
| crowdClear | Clear Crowd / 군중 비우기 | exec: exec, target: object | then: exec | — | VM / 브라우저 서비스 |
| crowdGoal | Set Crowd Goal / 군중 목표 설정 | exec: exec, target: object, group: string, position: vec3 | then: exec | — | VM / 브라우저 서비스 |
| crowdDanger | Add Crowd Danger / 군중 위험 추가 | exec: exec, target: object, position: vec3, radius: float, seconds: float | then: exec | — | VM / 브라우저 서비스 |
| crowdSignal | Send Crowd Signal / 군중 신호 보내기 | exec: exec, target: object, name: string, seconds: float | then: exec | — | VM / 브라우저 서비스 |
| crowdDamage | Damage Crowd in Radius / 군중 범위 피해 | exec: exec, target: object, position: vec3, radius: float, damage: float, push: float | then: exec, hit: int, downed: int | — | VM / 브라우저 서비스 |
| crowdDamageMember | Damage Crowd Member / 군중 한 명 피해 | exec: exec, target: object, member: int, damage: float, push: vec3 | then: exec, downed: bool | — | VM / 브라우저 서비스 |
| crowdPromote | Promote Crowd Member / 군중을 오브젝트로 바꾸기 | exec: exec, target: object, member: int, class: string | then: exec, actor: object | — | VM / 브라우저 서비스 |
| crowdDemote | Return Actor to Crowd / 오브젝트를 군중으로 되돌리기 | exec: exec, target: object, actor: object | then: exec, member: int | — | VM / 브라우저 서비스 |
| crowdRebuild | Rebuild Crowd / 군중 다시 만들기 | exec: exec, target: object | then: exec | — | VM / 브라우저 서비스 |
| crowdNearest | Nearest Crowd Member / 가장 가까운 군중 | target: object, position: vec3, distance: float | found: bool, member: int, at: vec3, gap: float | — | VM / 브라우저 서비스 |
| crowdWithin | Crowd Members in Radius / 반경 안의 군중 | target: object, position: vec3, radius: float | members: int[], count: int | — | VM / 브라우저 서비스 |
| crowdRaycast | Crowd Raycast / 군중 광선 검사 | target: object, start: vec3, end: vec3 | hit: bool, member: int, at: vec3, normal: vec3 | — | VM / 브라우저 서비스 |
| crowdMember | Get Crowd Member / 군중 한 명 정보 | target: object, member: int | exists: bool, position: vec3, yaw: float, speed: float, state: string, group: string, health: float, actor: object | — | VM / 브라우저 서비스 |
| crowdState | Get Crowd State / 군중 상태 | target: object | members: int, moving: int, waiting: int, stuck: int, down: int, promoted: int, averageSpeed: float, stepMs: float, error: string | — | VM / 브라우저 서비스 |
| onCrowdPromoted | On Crowd Member Promoted / 군중이 오브젝트가 됐을 때 | — | then: exec, member: int, actor: object | — | VM 이벤트 진입점 |
| onCrowdDemoted | On Actor Returned to Crowd / 오브젝트가 군중이 됐을 때 | — | then: exec, member: int | — | VM 이벤트 진입점 |
| onCrowdDown | On Crowd Member Down / 군중이 쓰러졌을 때 | — | then: exec, member: int, position: vec3 | — | VM 이벤트 진입점 |
| onCrowdArrived | On Crowd Arrived / 군중이 도착했을 때 | — | then: exec, group: string | — | VM 이벤트 진입점 |

## 온라인|HTTP

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| httpRequest | HTTP Request / HTTP 요청 보내기 | exec: exec, method: string, url: string, headers: string, body: string, json: bool, timeout: float | then: exec, requestId: int | — | VM / 브라우저 서비스 |
| httpCancel | Cancel HTTP Request / HTTP 요청 취소 | exec: exec, requestId: int | then: exec | — | VM / 브라우저 서비스 |
| httpResult | Get HTTP Result / HTTP 결과 가져오기 | requestId: int | state: string, status: int, body: string, error: string | — | VM / 브라우저 서비스 |
| onHttpSuccess | On HTTP Success / HTTP 요청 성공 | — | then: exec, requestId: int, status: int, body: string | — | VM 이벤트 진입점 |
| onHttpFailed | On HTTP Failed / HTTP 요청 실패 | — | then: exec, requestId: int, status: int, body: string, error: string | — | VM 이벤트 진입점 |

## 온라인|JSON

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| jsonValue | Get JSON Value / JSON 값 읽기 | json: string, path: string | return: bool, text: string, number: float, bool: bool, type: string, count: int | — | VM / 브라우저 서비스 |
| jsonSetValue | Set JSON Value / JSON 값 넣기 | json: string, path: string, value: string, isJson: bool | return: string | — | VM / 브라우저 서비스 |

## 환경|안개

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| fogVisibility | Get Fog Visibility / 안개 속 보이는 정도 | from: vec3, to: vec3 | return: float | — | VM / 브라우저 서비스 |
| fogDensityAt | Get Fog Density / 안개 밀도 | position: vec3 | return: float, volumes: int | — | VM / 브라우저 서비스 |

## 렌더링|외곽선

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| setOutline | Set Outline / 외곽선 켜기·끄기 | exec: exec, target: object, visible: bool, color: color, thickness: float, throughWalls: bool | then: exec | — | VM / 브라우저 서비스 |
| getOutline | Get Outline / 외곽선 상태 | target: object | return: bool, color: color, thickness: float, throughWalls: bool, meshes: int | — | VM / 브라우저 서비스 |

## 온라인|플랫폼

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| platformInfo | Get Platform Info / 플랫폼 정보 | — | provider: string, connected: bool, reason: string, userId: string, userName: string, language: string, overlayActive: bool | — | VM / 브라우저 서비스 |
| richPresenceSet | Set Rich Presence / 상태 문구 설정 | exec: exec, key: string, value: string | then: exec | — | VM / 브라우저 서비스 |
| richPresenceClear | Clear Rich Presence / 상태 문구 지우기 | exec: exec | then: exec | — | VM / 브라우저 서비스 |
| platformOverlayOpen | Open Platform Overlay / 플랫폼 오버레이 열기 | exec: exec, page: string | then: exec | — | VM / 브라우저 서비스 |
| onPlatformOverlay | On Platform Overlay / 플랫폼 오버레이 열림·닫힘 | — | then: exec, active: bool | — | VM 이벤트 진입점 |
| onPlatformFailed | On Platform Failed / 플랫폼 요청 실패 | — | then: exec, operation: string, reason: string | — | VM 이벤트 진입점 |
| dlcOwned | Is DLC Owned / DLC 보유 여부 | pack: string | return: bool, reason: string | — | VM / 브라우저 서비스 |

## 온라인|순위표

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| leaderboardSubmit | Submit Score / 순위표 점수 올리기 | exec: exec, board: string, score: int, keepBest: bool | then: exec | — | VM / 브라우저 서비스 |
| onLeaderboardSubmitted | On Score Submitted / 점수 올리기 완료 | — | then: exec, board: string, rank: int, changed: bool | — | VM 이벤트 진입점 |
| leaderboardLoad | Load Leaderboard / 순위표 불러오기 | exec: exec, board: string, range: string, start: int, count: int | then: exec | — | VM / 브라우저 서비스 |
| onLeaderboardLoaded | On Leaderboard Loaded / 순위표 불러옴 | — | then: exec, board: string, count: int | — | VM 이벤트 진입점 |
| leaderboardRow | Get Leaderboard Row / 순위표 줄 읽기 | board: string, index: int | return: bool, rank: int, userName: string, score: int, isUser: bool | — | VM / 브라우저 서비스 |

## 온라인|클라우드 저장

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| cloudSaveUpload | Upload Save To Cloud / 저장을 클라우드에 올리기 | exec: exec, slot: string | then: exec | — | VM / 브라우저 서비스 |
| cloudSaveDownload | Download Save From Cloud / 클라우드 저장 내려받기 | exec: exec, slot: string | then: exec | — | VM / 브라우저 서비스 |
| cloudSaveDelete | Delete Cloud Save / 클라우드 저장 지우기 | exec: exec, slot: string | then: exec | — | VM / 브라우저 서비스 |
| onCloudSaveDone | On Cloud Save Done / 클라우드 저장 완료 | — | then: exec, slot: string, operation: string, found: bool | — | VM 이벤트 진입점 |
| cloudSaveList | List Cloud Saves / 클라우드 저장 목록 요청 | exec: exec | then: exec | — | VM / 브라우저 서비스 |
| onCloudSaveList | On Cloud Save List / 클라우드 저장 목록 받음 | — | then: exec, slots: string[] | — | VM 이벤트 진입점 |

## 온라인|로비

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| lobbyCreate | Create Lobby / 로비 만들기 | exec: exec, access: string, maxMembers: int | then: exec | — | VM / 브라우저 서비스 |
| lobbyFind | Find Lobbies / 로비 찾기 | exec: exec, key: string, value: string | then: exec | — | VM / 브라우저 서비스 |
| onLobbiesFound | On Lobbies Found / 로비 찾음 | — | then: exec, lobbies: string[] | — | VM 이벤트 진입점 |
| lobbyJoin | Join Lobby / 로비 들어가기 | exec: exec, lobbyId: string | then: exec | — | VM / 브라우저 서비스 |
| lobbyLeave | Leave Lobby / 로비 나가기 | exec: exec | then: exec | — | VM / 브라우저 서비스 |
| lobbyInvite | Invite To Lobby / 로비에 초대 | exec: exec | then: exec | — | VM / 브라우저 서비스 |
| lobbySetData | Set Lobby Data / 로비 데이터 설정 | exec: exec, key: string, value: string | then: exec | — | VM / 브라우저 서비스 |
| lobbyData | Get Lobby Data / 로비 데이터 읽기 | lobbyId: string, key: string | return: string | — | VM / 브라우저 서비스 |
| lobbyInfo | Get Lobby Info / 로비 정보 | — | return: bool, lobbyId: string, isOwner: bool, ownerId: string, members: string[], memberIds: string[], maxMembers: int | — | VM / 브라우저 서비스 |
| onLobbyJoined | On Lobby Joined / 로비에 들어감 | — | then: exec, lobbyId: string | — | VM 이벤트 진입점 |
| onLobbyLeft | On Lobby Left / 로비에서 나감 | — | then: exec, lobbyId: string | — | VM 이벤트 진입점 |
| onLobbyMember | On Lobby Member / 로비 인원 바뀜 | — | then: exec, userId: string, userName: string, joined: bool | — | VM 이벤트 진입점 |
| onLobbyData | On Lobby Data / 로비 데이터 바뀜 | — | then: exec, lobbyId: string | — | VM 이벤트 진입점 |
| onLobbyInvite | On Lobby Invite Accepted / 로비 초대 수락 | — | then: exec, lobbyId: string | — | VM 이벤트 진입점 |

## 온라인|업데이트

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| updateCheck | Check For Update / 업데이트 확인 | exec: exec | then: exec | — | VM / 브라우저 서비스 |
| updateDownload | Download Update / 업데이트 내려받기 | exec: exec, limit: int | then: exec | — | VM / 브라우저 서비스 |
| updateCancel | Pause Update Download / 업데이트 내려받기 멈춤 | exec: exec | then: exec | — | VM / 브라우저 서비스 |
| updateRestart | Restart To Update / 다시 시작해서 업데이트 | exec: exec | then: exec | — | VM / 브라우저 서비스 |
| updateInfo | Get Update Info / 업데이트 정보 | — | state: string, version: string, current: string, notes: string, megabytes: float, percent: float, last: string, reason: string | — | VM / 브라우저 서비스 |
| onUpdateAvailable | On Update Available / 새 업데이트 있음 | — | then: exec, version: string, notes: string, megabytes: float, contentOnly: bool | — | VM 이벤트 진입점 |
| onUpdateNone | On No Update / 업데이트 없음 | — | then: exec, version: string | — | VM 이벤트 진입점 |
| onUpdateProgress | On Update Progress / 업데이트 진행 | — | then: exec, received: float, total: float, percent: float | — | VM 이벤트 진입점 |
| onUpdateReady | On Update Ready / 업데이트 준비됨 | — | then: exec, version: string | — | VM 이벤트 진입점 |
| onUpdateFailed | On Update Failed / 업데이트 실패 | — | then: exec, step: string, reason: string | — | VM 이벤트 진입점 |

## 온라인|콘텐츠 팩

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| contentPackList | Get Content Packs / 콘텐츠 팩 목록 | — | return: string[] | — | VM / 브라우저 서비스 |
| contentPackInfo | Get Content Pack Info / 콘텐츠 팩 정보 | pack: string | mounted: bool, state: string, title: string, version: string, reason: string, unsigned: bool | — | VM / 브라우저 서비스 |
| contentPackAssets | Get Content Pack Assets / 콘텐츠 팩 에셋 목록 | pack: string, kind: string | return: string[] | — | VM / 브라우저 서비스 |
| contentPackMount | Mount Content Pack / 콘텐츠 팩 연결 | exec: exec, pack: string | then: exec | — | VM / 브라우저 서비스 |
| contentPackUnmount | Unmount Content Pack / 콘텐츠 팩 분리 | exec: exec, pack: string | then: exec | — | VM / 브라우저 서비스 |
| onContentPackMounted | On Content Pack Mounted / 콘텐츠 팩 연결됨 | — | then: exec, pack: string, title: string | — | VM 이벤트 진입점 |
| onContentPackUnmounted | On Content Pack Unmounted / 콘텐츠 팩 분리됨 | — | then: exec, pack: string | — | VM 이벤트 진입점 |
| onContentPackFailed | On Content Pack Failed / 콘텐츠 팩 실패 | — | then: exec, pack: string, reason: string | — | VM 이벤트 진입점 |

## 물리|파괴

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| fractureDamage | Fracture Damage / 부수기 피해 | exec: exec, target: object, position: vec3, radius: float, damage: float, impulse: vec3 | then: exec, pieces: int | — | VM / 브라우저 서비스 |
| fractureBreak | Break Apart / 모두 부수기 | exec: exec, target: object, position: vec3, speed: float | then: exec | — | VM / 브라우저 서비스 |
| explosion | Explosion / 폭발 | exec: exec, position: vec3, radius: float, damage: float, speed: float | then: exec, count: int | — | VM / 브라우저 서비스 |
| fractureReset | Repair Destructible / 파괴 되돌리기 | exec: exec, target: object | then: exec | — | VM / 브라우저 서비스 |
| fractureState | Get Destruction State / 파괴 상태 | target: object | isBroken: bool, broken: float, standing: int, loose: int | — | VM / 브라우저 서비스 |
| debrisBudget | Set Debris Budget / 파편 예산 | exec: exec, count: int | then: exec | — | VM / 브라우저 서비스 |
| onFractured | On Fractured / 부서졌을 때 | — | then: exec, first: bool, pieces: int, broken: float, position: vec3, by: object | — | VM 이벤트 진입점 |

## 물리|래그돌

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| ragdollStart | Start Ragdoll / 래그돌 시작 | exec: exec, target: object, bone: string, strength: float, balance: float | then: exec | — | VM / 브라우저 서비스 |
| ragdollStop | Stop Ragdoll / 래그돌 끝내기 | exec: exec, target: object, getUp: bool, blendTime: float | then: exec | — | VM / 브라우저 서비스 |
| ragdollHit | Ragdoll Hit Reaction / 래그돌 피격 반응 | exec: exec, target: object, bone: string, impulse: vec3, strength: float, duration: float | then: exec | — | VM / 브라우저 서비스 |
| ragdollImpulse | Ragdoll Impulse / 래그돌 충격 | exec: exec, target: object, bone: string, impulse: vec3, position: vec3 | then: exec | — | VM / 브라우저 서비스 |
| ragdollStrength | Set Ragdoll Strength / 래그돌 힘 바꾸기 | exec: exec, target: object, strength: float, balance: float | then: exec | — | VM / 브라우저 서비스 |
| ragdollState | Get Ragdoll State / 래그돌 상태 | target: object | active: bool, state: string, settled: bool, faceUp: bool, position: vec3, speed: float | — | VM / 브라우저 서비스 |
| ragdollBoneAt | Get Bone At Position / 위치의 뼈 | target: object, position: vec3 | return: string, kind: string | — | VM / 브라우저 서비스 |
| ragdollBudget | Set Ragdoll Budget / 래그돌 예산 | exec: exec, count: int | then: exec | — | VM / 브라우저 서비스 |
| onRagdollSettled | On Ragdoll Settled / 래그돌이 멈췄을 때 | — | then: exec, faceUp: bool | — | VM 이벤트 진입점 |
| onRagdollGotUp | On Ragdoll Got Up / 래그돌에서 일어났을 때 | — | then: exec | — | VM 이벤트 진입점 |

## 물리|부드러운 물체

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| softBodyPush | Push Soft Body / 부드러운 물체 밀기 | exec: exec, target: object, position: vec3, impulse: vec3, radius: float | then: exec | — | VM / 브라우저 서비스 |
| softBodySet | Set Soft Body / 부드러운 물체 바꾸기 | exec: exec, target: object, stiffness: float, pressure: float | then: exec | — | VM / 브라우저 서비스 |
| softBodyReset | Reset Soft Body / 부드러운 물체 되돌리기 | exec: exec, target: object | then: exec | — | VM / 브라우저 서비스 |
| softBodyState | Get Soft Body State / 부드러운 물체 상태 | target: object | volume: float, size: vec3, center: vec3, sleeping: bool | — | VM / 브라우저 서비스 |
| softBodyBudget | Set Soft Body Budget / 부드러운 물체 예산 | exec: exec, points: int | then: exec | — | VM / 브라우저 서비스 |

## 렌더링|레이 트레이싱

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| setRayTracing | Set Ray Tracing / 레이 트레이싱 설정 | exec: exec, reflections: bool, shadows: bool, globalIllumination: bool, maxDistance: float | then: exec | — | VM / 브라우저 서비스 |
| resetRayTracing | Reset Ray Tracing / 레이 트레이싱 설정 되돌리기 | exec: exec | then: exec | — | VM / 브라우저 서비스 |
| getRayTracing | Get Ray Tracing / 레이 트레이싱 상태 | — | supported: bool, active: bool, reason: string, reflections: bool, shadows: bool, globalIllumination: bool, milliseconds: float | — | VM / 브라우저 서비스 |

## 게임플레이|로컬 플레이어

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| addLocalPlayer | Add Local Player / 로컬 플레이어 추가 | exec: exec, class: string, pawn: object, camera: object, device: string | then: exec, player: int, pawnActor: object, controller: object | — | VM / 브라우저 서비스 |
| removeLocalPlayer | Remove Local Player / 로컬 플레이어 제거 | exec: exec, player: int | then: exec | — | VM / 브라우저 서비스 |
| setSplitScreenLayout | Set Split Screen Layout / 화면 분할 배치 설정 | exec: exec, layout: string | then: exec | — | VM / 브라우저 서비스 |
| setLocalPlayerRegion | Set Local Player Region / 로컬 플레이어 화면 영역 설정 | exec: exec, player: int, x: float, y: float, width: float, height: float | then: exec | — | VM / 브라우저 서비스 |
| setLocalPlayerCamera | Set Local Player Camera / 로컬 플레이어 카메라 설정 | exec: exec, player: int, camera: object | then: exec | — | VM / 브라우저 서비스 |
| setLocalPlayerPawn | Set Local Player Pawn / 로컬 플레이어 폰 설정 | exec: exec, player: int, pawn: object | then: exec | — | VM / 브라우저 서비스 |
| setLocalPlayerDevice | Set Local Player Device / 로컬 플레이어 입력 장치 설정 | exec: exec, player: int, device: string | then: exec | — | VM / 브라우저 서비스 |
| getLocalPlayer | Get Local Player / 로컬 플레이어 가져오기 | player: int | return: bool, pawn: object, controller: object, camera: object, device: string, x: float, y: float, width: float, height: float | — | VM / 브라우저 서비스 |
| getLocalPlayerCount | Get Local Player Count / 로컬 플레이어 수 | — | return: int | — | VM / 브라우저 서비스 |
| getOwningLocalPlayer | Get Owning Local Player / 오브젝트의 로컬 플레이어 | target: object | return: int | — | VM / 브라우저 서비스 |

## UI|메뉴

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| uiSetPlayer | Set Widget Player / 위젯을 플레이어 화면에 배치 | exec: exec, target: object, instance: string, player: int | then: exec | — | VM / 브라우저 서비스 |
| uiOpenMenu | Open Menu / 메뉴 열기 (포커스 가두기) | exec: exec, target: object, instance: string, element: string | then: exec | — | VM / 브라우저 서비스 |
| uiCloseMenu | Close Menu / 메뉴 닫기 (포커스 돌려주기) | exec: exec, target: object, instance: string | then: exec | — | VM / 브라우저 서비스 |
| uiNavigate | Navigate UI / UI 포커스 조작 | exec: exec, command: string, player: int | then: exec | — | VM / 브라우저 서비스 |
| uiFocusedWidget | Get Focused Widget / 포커스된 위젯 가져오기 | player: int | return: bool, owner: object, instance: string, element: string, type: string, text: string, value: float | — | VM / 브라우저 서비스 |
| onUiBack | On UI Back / UI 뒤로 가기 | — | then: exec, instance: string, player: int | — | VM 이벤트 진입점 |
| onUiFocusChanged | On UI Focus Changed / UI 포커스 바뀜 | — | then: exec, instance: string, element: string, player: int | — | VM 이벤트 진입점 |

## 테스트

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| assertTrue | Assert True / 참인지 검사 | exec: exec, condition: bool, message: string | then: exec | — | VM / 브라우저 서비스 |
| assertEqual | Assert Equal / 같은지 검사 | exec: exec, actual: any, expected: any, message: string | then: exec | — | VM / 브라우저 서비스 |
| assertNear | Assert Near / 가까운 수인지 검사 | exec: exec, actual: float, expected: float, tolerance: float, message: string | then: exec | — | VM / 브라우저 서비스 |
| assertNearVector | Assert Near (Vector) / 가까운 위치인지 검사 | exec: exec, actual: vec3, expected: vec3, tolerance: float, message: string | then: exec | — | VM / 브라우저 서비스 |
| finishTest | Finish Test / 테스트 끝내기 | exec: exec, message: string | then: exec | — | VM / 브라우저 서비스 |
| failTest | Fail Test / 테스트 실패 | exec: exec, message: string | then: exec | — | VM / 브라우저 서비스 |

## 렌더링|품질

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| setAdaptiveQuality | Set Adaptive Quality / 자동 품질 설정 | exec: exec, enabled: bool, targetFps: int, quality: bool, minQuality: string, minRenderScale: int | then: exec | — | VM / 브라우저 서비스 |
| resetAdaptiveQuality | Reset Adaptive Quality / 자동 품질 되돌리기 | exec: exec | then: exec | — | VM / 브라우저 서비스 |
| measureQuality | Measure Best Quality / 알맞은 품질 재기 | exec: exec, targetFps: int | then: exec | — | VM / 브라우저 서비스 |
| getAdaptiveQuality | Get Adaptive Quality / 자동 품질 상태 | — | active: bool, quality: string, renderScale: int, gpuMs: float, targetMs: float, atLimit: bool, reason: string, changes: int, measuring: bool | — | VM / 브라우저 서비스 |

## 렌더링|업스케일

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| setUpscaling | Set Upscaling / 업스케일 설정 | exec: exec, mode: string, temporal: bool | then: exec | — | VM / 브라우저 서비스 |
| resetUpscaling | Reset Upscaling / 업스케일 설정 되돌리기 | exec: exec | then: exec | — | VM / 브라우저 서비스 |
| getUpscaling | Get Upscaling / 업스케일 상태 | — | mode: string, active: string, reason: string, renderWidth: int, renderHeight: int, outputWidth: int, outputHeight: int, milliseconds: float | — | VM / 브라우저 서비스 |

## 이펙트

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| vfxPlay | Play Effect / 이펙트 재생 | exec: exec, target: object | then: exec | — | VM / 브라우저 서비스 |
| vfxStop | Stop Effect / 이펙트 정지 | exec: exec, target: object, clear: bool | then: exec | — | VM / 브라우저 서비스 |
| vfxBurst | Burst Effect / 이펙트 터뜨리기 | exec: exec, target: object, count: int, emitter: string | then: exec | — | VM / 브라우저 서비스 |
| vfxSetNumber | Set Effect Number / 이펙트 숫자 설정 | exec: exec, target: object, name: string, value: float | then: exec | — | VM / 브라우저 서비스 |
| vfxSetVector | Set Effect Vector / 이펙트 벡터 설정 | exec: exec, target: object, name: string, value: vec3 | then: exec | — | VM / 브라우저 서비스 |
| vfxSetColor | Set Effect Color / 이펙트 색 설정 | exec: exec, target: object, name: string, value: color | then: exec | — | VM / 브라우저 서비스 |
| vfxSpawn | Spawn Effect / 이펙트 생성 | exec: exec, effect: asset, position: vec3, rotation: vec3, scale: float | then: exec | — | VM / 브라우저 서비스 |
| vfxState | Get Effect State / 이펙트 상태 | target: object | playing: bool, finished: bool, alive: int, boundsMin: vec3, boundsMax: vec3, gpuMs: float, error: string | — | VM / 브라우저 서비스 |
| onVfxFinished | On Effect Finished / 이펙트가 끝났을 때 | — | then: exec | — | VM 이벤트 진입점 |

## 영상

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| videoPlay | Play Video / 영상 재생 | exec: exec, target: object, clip: string | then: exec | — | VM / 브라우저 서비스 |
| videoPause | Pause Video / 영상 일시정지 | exec: exec, target: object | then: exec | — | VM / 브라우저 서비스 |
| videoStop | Stop Video / 영상 정지 | exec: exec, target: object | then: exec | — | VM / 브라우저 서비스 |
| videoSeek | Seek Video / 영상 위치 이동 | exec: exec, target: object, time: float | then: exec | — | VM / 브라우저 서비스 |
| videoIsPlaying | Is Video Playing / 영상 재생 중 | target: object | return: bool | — | VM / 브라우저 서비스 |
| videoState | Get Video State / 영상 상태 | target: object | status: string, time: float, duration: float, width: int, height: int, error: string | — | VM / 브라우저 서비스 |
| playCutscene | Play Cutscene / 컷신 재생 | exec: exec, clip: string, skippable: bool, pauseGame: bool, showUI: bool, volume: float | then: exec | — | VM / 브라우저 서비스 |
| stopCutscene | Stop Cutscene / 컷신 정지 | exec: exec | then: exec | — | VM / 브라우저 서비스 |
| cutsceneState | Get Cutscene State / 컷신 상태 | — | playing: bool, time: float, duration: float | — | VM / 브라우저 서비스 |
| onVideoFinished | On Video Finished / 영상이 끝났을 때 | — | then: exec, clip: string, skipped: bool, cutscene: bool | — | VM 이벤트 진입점 |
| onVideoFailed | On Video Failed / 영상 재생 실패 | — | then: exec, clip: string, error: string | — | VM 이벤트 진입점 |

## VR

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| vrState | Get VR State / VR 상태 | — | active: bool, headset: bool, focused: bool, device: string, reason: string | — | VM / 브라우저 서비스 |
| vrHead | Get VR Head / VR 머리 | — | position: vec3, rotation: vec3, forward: vec3 | — | VM / 브라우저 서비스 |
| vrHand | Get VR Hand / VR 손 | hand: string | tracked: bool, position: vec3, rotation: vec3, forward: vec3, velocity: vec3, trigger: float, grip: float, held: object | — | VM / 브라우저 서비스 |
| vrHaptics | VR Vibrate / VR 진동 | exec: exec, hand: string, strength: float, duration: float, frequency: float | then: exec | — | VM / 브라우저 서비스 |
| vrRecenter | VR Recenter / VR 위치 다시 맞추기 | exec: exec | then: exec | — | VM / 브라우저 서비스 |
| vrTeleport | VR Teleport / VR 순간 이동 | exec: exec, position: vec3, yaw: float, turn: bool | then: exec | — | VM / 브라우저 서비스 |
| vrGrab | VR Grab / VR 잡기 | exec: exec, target: object, hand: string | then: exec | — | VM / 브라우저 서비스 |
| vrRelease | VR Release / VR 놓기 | exec: exec, hand: string | then: exec | — | VM / 브라우저 서비스 |
| onVRGrabbed | On VR Grabbed / VR에서 잡혔을 때 | — | then: exec, hand: string, object: object | — | VM 이벤트 진입점 |
| onVRReleased | On VR Released / VR에서 놓았을 때 | — | then: exec, hand: string, object: object, velocity: vec3 | — | VM 이벤트 진입점 |
| onVRTeleported | On VR Teleported / VR 순간 이동했을 때 | — | then: exec, from: vec3, to: vec3 | — | VM 이벤트 진입점 |
| onVRFocus | On VR Focus Changed / VR 초점이 바뀌었을 때 | — | then: exec, focused: bool | — | VM 이벤트 진입점 |
| onVRSession | On VR Session Changed / VR 연결이 바뀌었을 때 | — | then: exec, headset: bool, reason: string | — | VM 이벤트 진입점 |

## 환경|물

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| waterHeight | Get Water Height / 물 높이 | position: vec3 | return: float, found: bool, depth: float, normal: vec3, flow: vec3, water: object | — | VM / 브라우저 서비스 |
| isUnderWater | Is Under Water / 물속인지 | position: vec3 | return: bool, depth: float | — | VM / 브라우저 서비스 |
| swimState | Get Swimming State / 수영 상태 | target: object | return: bool, atSurface: bool, depth: float, water: object | — | VM / 브라우저 서비스 |
| swimVertical | Swim Up / Down / 위아래로 헤엄치기 | exec: exec, target: object, value: float | then: exec | — | VM / 브라우저 서비스 |
| onWaterEnter | On Water Enter / 물에 들어감 | — | then: exec, water: object, speed: float | — | VM 이벤트 진입점 |
| onWaterExit | On Water Exit / 물에서 나옴 | — | then: exec, water: object | — | VM 이벤트 진입점 |
| onSwimStart | On Swim Start / 수영 시작 | — | then: exec, water: object | — | VM 이벤트 진입점 |
| onSwimEnd | On Swim End / 수영 끝 | — | then: exec, water: object | — | VM 이벤트 진입점 |

## 환경|바람

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| windAt | Get Wind / 바람 | position: vec3 | return: vec3, speed: float | — | VM / 브라우저 서비스 |
| setWind | Set Wind / 바람 바꾸기 | exec: exec, target: object, strength: float, gusts: float | then: exec | — | VM / 브라우저 서비스 |

## 월드|파티션

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| onCellLoaded | On Cell Loaded / 셀을 불러왔을 때 | — | then: exec, cell: string, center: vec3, size: vec3 | — | VM 이벤트 진입점 |
| onCellUnloaded | On Cell Unloaded / 셀을 내렸을 때 | — | then: exec, cell: string, center: vec3, size: vec3 | — | VM 이벤트 진입점 |
| dataLayerSet | Set Data Layer / 데이터 레이어 켜기/끄기 | exec: exec, layer: string, loaded: bool | then: exec | — | VM / 브라우저 서비스 |
| dataLayerLoaded | Data Layer Loaded / 데이터 레이어 상태 | layer: string | return: bool | — | VM / 브라우저 서비스 |
| worldLoadedAt | World Loaded At / 이 위치를 불러왔는지 | position: vec3 | return: bool | — | VM / 브라우저 서비스 |
| worldLoadAround | Load World Around / 이 위치 미리 불러오기 | exec: exec, position: vec3, radius: float | then: exec | — | VM / 브라우저 서비스 |

## 온라인|세션

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| sessionHost | Host Session / 세션 열기 | exec: exec, name: string, maxPlayers: int, public: bool, playerName: string, lateJoin: bool, reconnectTime: float, provider: string | then: exec | — | VM / 브라우저 서비스 |
| sessionFind | Find Sessions / 세션 찾기 | exec: exec, address: string, timeout: float, provider: string | then: exec | — | VM / 브라우저 서비스 |
| sessionJoin | Join Session / 세션 참가 | exec: exec, session: string, key: string, name: string, provider: string | then: exec | — | VM / 브라우저 서비스 |
| sessionLeave | Leave Session / 세션 나가기 | exec: exec | then: exec | — | VM / 브라우저 서비스 |
| sessionReady | Set Ready / 준비 상태 바꾸기 | exec: exec, ready: bool | then: exec | — | VM / 브라우저 서비스 |
| sessionStart | Start Session / 게임 시작 | exec: exec, scene: string, force: bool | then: exec | — | VM / 브라우저 서비스 |
| sessionKick | Kick Player / 플레이어 내보내기 | exec: exec, player: string, reason: string | then: exec | — | VM / 브라우저 서비스 |
| sessionSetData | Set Session Data / 세션 자료 바꾸기 | exec: exec, json: string | then: exec | — | VM / 브라우저 서비스 |
| sessionInfo | Get Session Info / 세션 정보 | — | state: string, isHost: bool, code: string, address: string, playerId: string, count: int, maxPlayers: int, allReady: bool, json: string | — | VM / 브라우저 서비스 |
| sessionPlayer | Get Session Player / 세션 플레이어 정보 | player: string | return: bool, name: string, ready: bool, connected: bool, ping: int, pawn: object | — | VM / 브라우저 서비스 |
| onSessionChanged | On Session Changed / 세션 상태가 바뀔 때 | — | then: exec, state: string, reason: string | — | VM 이벤트 진입점 |
| onSessionFailed | On Session Failed / 세션 열기·참가 실패 | — | then: exec, message: string | — | VM 이벤트 진입점 |
| onSessionsFound | On Sessions Found / 세션을 찾았을 때 | — | then: exec, count: int, json: string | — | VM 이벤트 진입점 |
| onSessionEnded | On Session Ended / 세션이 끝났을 때 | — | then: exec, reason: string, message: string | — | VM 이벤트 진입점 |
| onPlayerJoined | On Player Joined / 플레이어가 들어왔을 때 | — | then: exec, player: string, name: string, pawn: object | — | VM 이벤트 진입점 |
| onPlayerLeft | On Player Left / 플레이어가 나갔을 때 | — | then: exec, player: string, name: string, pawn: object | — | VM 이벤트 진입점 |
| onPlayerDisconnected | On Player Disconnected / 플레이어 연결이 끊겼을 때 | — | then: exec, player: string, name: string | — | VM 이벤트 진입점 |
| onPlayerReconnected | On Player Reconnected / 플레이어가 돌아왔을 때 | — | then: exec, player: string, name: string | — | VM 이벤트 진입점 |

## 온라인|멀티플레이

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| isLocallyControlled | Is Locally Controlled / 내가 조종하는지 | target: object | return: bool | — | VM / 브라우저 서비스 |
| getOwnerPlayer | Get Owner Player / 소유 플레이어 | target: object | player: string | — | VM / 브라우저 서비스 |
| setPlayerPawn | Set Player Pawn / 플레이어 폰 바꾸기 | exec: exec, player: string, pawn: object | then: exec | — | VM / 브라우저 서비스 |
| lagCompensatedTrace | Lag Compensated Trace / 지연 보정 광선 검사 | exec: exec, start: vec3, end: vec3, instigator: object | then: exec, return: bool, position: vec3, normal: vec3, actor: object, rewound: float | — | VM / 브라우저 서비스 |
| onReplicated | On Replicated / 복제 값이 바뀔 때 | — | then: exec, name: string, json: string | — | VM 이벤트 진입점 |
| networkSimulate | Simulate Bad Network / 나쁜 네트워크 흉내 | exec: exec, delay: float, jitter: float, loss: float, duplicate: float, reorder: float | then: exec | — | VM / 브라우저 서비스 |
| networkStats | Get Network Stats / 네트워크 통계 | — | ping: float, sent: float, received: float, corrections: int, largest: float, json: string | — | VM / 브라우저 서비스 |

## 정수

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| intAdd | Int Add / 정수 더하기 | a: int, b: int | return: int | hb::Extended::IntAdd | 공통 C++ + VM |
| intSubtract | Int Subtract / 정수 빼기 | a: int, b: int | return: int | hb::Extended::IntSubtract | 공통 C++ + VM |
| intMultiply | Int Multiply / 정수 곱하기 | a: int, b: int | return: int | hb::Extended::IntMultiply | 공통 C++ + VM |
| intDivide | Int Divide / 정수 나누기 | a: int, b: int | return: int | hb::Extended::IntDivide | 공통 C++ + VM |
| intModulo | Int Modulo / 정수 나머지 | a: int, b: int | return: int | hb::Extended::IntModulo | 공통 C++ + VM |
| bitAnd | Bit And / 비트 AND | a: int, b: int | return: int | hb::Extended::BitAnd | 공통 C++ + VM |
| bitOr | Bit Or / 비트 OR | a: int, b: int | return: int | hb::Extended::BitOr | 공통 C++ + VM |
| bitXor | Bit Xor / 비트 XOR | a: int, b: int | return: int | hb::Extended::BitXor | 공통 C++ + VM |
| intMin | Int Min / 정수 최솟값 | a: int, b: int | return: int | hb::Extended::IntMin | 공통 C++ + VM |
| intMax | Int Max / 정수 최댓값 | a: int, b: int | return: int | hb::Extended::IntMax | 공통 C++ + VM |
| intEqual | Int Equal / 정수 같다 | a: int, b: int | return: bool | hb::Extended::IntEqual | 공통 C++ + VM |
| intNotEqual | Int Not Equal / 정수 다르다 | a: int, b: int | return: bool | hb::Extended::IntNotEqual | 공통 C++ + VM |
| intGreater | Int Greater / 정수 크다 | a: int, b: int | return: bool | hb::Extended::IntGreater | 공통 C++ + VM |
| intLess | Int Less / 정수 작다 | a: int, b: int | return: bool | hb::Extended::IntLess | 공통 C++ + VM |

## 벡터2

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| vector2Multiply | Vector2 Multiply / 벡터2 성분 곱하기 | a: vec2, b: vec2 | return: vec2 | hb::Extended::Vector2Multiply | 공통 C++ + VM |
| vector2Divide | Vector2 Divide / 벡터2 성분 나누기 | a: vec2, b: vec2 | return: vec2 | hb::Extended::Vector2Divide | 공통 C++ + VM |
| vector2Min | Vector2 Min / 벡터2 성분 최솟값 | a: vec2, b: vec2 | return: vec2 | hb::Extended::Vector2Min | 공통 C++ + VM |
| vector2Max | Vector2 Max / 벡터2 성분 최댓값 | a: vec2, b: vec2 | return: vec2 | hb::Extended::Vector2Max | 공통 C++ + VM |
| vector2Abs | Vector2 Abs / 벡터2 절댓값 | value: vec2 | return: vec2 | hb::Extended::Vector2Abs | 공통 C++ + VM |
| vector2Negate | Vector2 Negate / 벡터2 반전 | value: vec2 | return: vec2 | hb::Extended::Vector2Negate | 공통 C++ + VM |
| vector2Floor | Vector2 Floor / 벡터2 내림 | value: vec2 | return: vec2 | hb::Extended::Vector2Floor | 공통 C++ + VM |
| vector2Ceil | Vector2 Ceil / 벡터2 올림 | value: vec2 | return: vec2 | hb::Extended::Vector2Ceil | 공통 C++ + VM |
| vector2NearlyEqual | Vector2 Nearly Equal / 벡터2 거의 같다 | a: vec2, b: vec2, tolerance: float | return: bool | hb::Extended::Vector2NearlyEqual | 공통 C++ + VM |
| vector2IsZero | Vector2 Is Zero / 벡터2 거의 0 | value: vec2, tolerance: float | return: bool | hb::Extended::Vector2IsZero | 공통 C++ + VM |
| vector2Clamp | Vector2 Clamp / 벡터2 성분 제한 | value: vec2, min: float, max: float | return: vec2 | hb::Extended::Vector2Clamp | 공통 C++ + VM |
| vector2GetX | Vector2 Get X / 벡터2 X 성분 읽기 | value: vec2 | return: float | hb::Extended::Vector2GetX | 공통 C++ + VM |
| vector2GetY | Vector2 Get Y / 벡터2 Y 성분 읽기 | value: vec2 | return: float | hb::Extended::Vector2GetY | 공통 C++ + VM |
| vector2Add | Vector2 Add / 벡터2 더하기 | a: vec2, b: vec2 | return: vec2 | hb::Extended::Vector2Add | 공통 C++ + VM |
| vector2Subtract | Vector2 Subtract / 벡터2 빼기 | a: vec2, b: vec2 | return: vec2 | hb::Extended::Vector2Subtract | 공통 C++ + VM |
| vector2Dot | Vector2 Dot / 벡터2 내적 | a: vec2, b: vec2 | return: float | hb::Extended::Vector2Dot | 공통 C++ + VM |
| vector2Cross | Vector2 Cross / 벡터2 외적 | a: vec2, b: vec2 | return: float | hb::Extended::Vector2Cross | 공통 C++ + VM |
| vector2Distance | Vector2 Distance / 벡터2 거리 | a: vec2, b: vec2 | return: float | hb::Extended::Vector2Distance | 공통 C++ + VM |
| vector2Lerp | Vector2 Lerp / 벡터2 보간 | a: vec2, b: vec2, alpha: float | return: vec2 | hb::Extended::Vector2Lerp | 공통 C++ + VM |
| vector2Rotate | Vector2 Rotate / 벡터2 회전 | value: vec2, degrees: float | return: vec2 | hb::Extended::Vector2Rotate | 공통 C++ + VM |

## 회전

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| rotateVector | Rotate Vector / 벡터 회전 | value: vec3, rotation: vec3 | return: vec3 | hb::Extended::RotateVector | 공통 C++ + VM |
| unrotateVector | Unrotate Vector / 벡터 역회전 | value: vec3, rotation: vec3 | return: vec3 | hb::Extended::UnrotateVector | 공통 C++ + VM |
| forwardVector | Forward Vector / 회전의 전방 벡터 | rotation: vec3 | return: vec3 | hb::Extended::ForwardVector | 공통 C++ + VM |
| rightVector | Right Vector / 회전의 오른쪽 벡터 | rotation: vec3 | return: vec3 | hb::Extended::RightVector | 공통 C++ + VM |
| upVector | Up Vector / 회전의 위쪽 벡터 | rotation: vec3 | return: vec3 | hb::Extended::UpVector | 공통 C++ + VM |
| normalizeAngle | Normalize Angle / 각도 -180~180 정규화 | degrees: float | return: float | hb::Extended::NormalizeAngle | 공통 C++ + VM |
| deltaAngle | Delta Angle / 최단 각도 차이 | a: float, b: float | return: float | hb::Extended::DeltaAngle | 공통 C++ + VM |
| lerpAngle | Lerp Angle / 최단 각도 보간 | a: float, b: float, alpha: float | return: float | hb::Extended::LerpAngle | 공통 C++ + VM |
| lookAtRotation | Look At Rotation / 목표 방향 회전 | start: vec3, target: vec3 | return: vec3 | hb::Extended::LookAtRotation | 공통 C++ + VM |

## 색상

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| colorRed | Color Red / 색상 빨강 | value: color | return: float | hb::Extended::ColorRed | 공통 C++ + VM |
| colorGreen | Color Green / 색상 초록 | value: color | return: float | hb::Extended::ColorGreen | 공통 C++ + VM |
| colorBlue | Color Blue / 색상 파랑 | value: color | return: float | hb::Extended::ColorBlue | 공통 C++ + VM |
| colorAlpha | Color Alpha / 색상 알파 | value: color | return: float | hb::Extended::ColorAlpha | 공통 C++ + VM |
| colorLerp | Color Lerp / 색상 보간 | a: color, b: color, alpha: float | return: color | hb::Extended::ColorLerp | 공통 C++ + VM |
| colorMultiply | Color Multiply / 색상 곱하기 | a: color, b: color | return: color | hb::Extended::ColorMultiply | 공통 C++ + VM |
| colorLuminance | Color Luminance / 색상 휘도 | value: color | return: float | hb::Extended::ColorLuminance | 공통 C++ + VM |
| colorInvert | Color Invert / 색상 반전 | value: color | return: color | hb::Extended::ColorInvert | 공통 C++ + VM |
| sRGBToLinear | SRGBTo Linear / sRGB를 선형 색상으로 | value: color | return: color | hb::Extended::SRGBToLinear | 공통 C++ + VM |
| linearToSRGB | Linear To SRGB / 선형 색상을 sRGB로 | value: color | return: color | hb::Extended::LinearToSRGB | 공통 C++ + VM |

## 게임

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| getGameInstance | Get Instance / 게임 인스턴스 | — | return: object | hb::Game::GetInstance | 공통 C++ + VM |
| gameSessionId | Get Session Id / 게임 세션 ID | — | return: string | hb::Game::GetSessionId | 공통 C++ + VM |
| gameStateRead | Get State Text / 게임 상태 JSON 읽기 | — | return: string | hb::Game::GetStateText | 공통 C++ + VM |
| gameArgsRead | Get Arguments Text / 장면 인자 JSON 읽기 | — | return: string | hb::Game::GetArgumentsText | 공통 C++ + VM |
| gameStateWrite | Set State Text / 게임 상태 JSON 지정 | exec: exec, json: string | then: exec | hb::Game::SetStateText | 공통 C++ + VM |
| gameReset | Reset / 게임 새로 시작 | exec: exec | then: exec | hb::Game::Reset | 공통 C++ + VM |

## 데이터

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| dataJsonRead | Get Text / 데이터 에셋 JSON | path: string | return: string | hb::Data::GetText | 공통 C++ + VM |
| dataTableRead | Get Table Text / 데이터 표 행 | path: string, rowId: string | return: string | hb::Data::GetTableText | 공통 C++ + VM |

## 네트워크

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| netConnect | Connect / 네트워크 연결 | exec: exec, target: object, endpoint: string, accessKey: string, authority: bool | then: exec | hb::Network::Connect | 공통 C++ + VM |
| netDisconnect | Disconnect / 네트워크 연결 종료 | exec: exec, target: object | then: exec | hb::Network::Disconnect | 공통 C++ + VM |
| netRPC | Send RPC / 네트워크 RPC 전송 | exec: exec, target: object, event: string, json: string, multicast: bool | then: exec | hb::Network::SendRPC | 공통 C++ + VM |
| netSetOwner | Set Owner / 네트워크 소유권 지정 | exec: exec, target: object, peer: string | then: exec | hb::Network::SetOwner | 공통 C++ + VM |
| netInfo | Get State Text / 네트워크 상태 JSON | target: object | return: string | hb::Network::GetStateText | 공통 C++ + VM |
| netAuthority | Has Authority / 네트워크 권한 확인 | target: object | return: bool | hb::Network::HasAuthority | 공통 C++ + VM |

## 2D 이동

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| movement2dSpeed | Set Speed / 2D 이동 속도 지정 | exec: exec, target: object, speed: float | then: exec | hb::Movement2D::SetSpeed | 공통 C++ + VM |

## 투사체

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| projectileFire | Fire Text / 투사체 패턴 발사 | exec: exec, json: string | then: exec, return: string | hb::Projectiles::FireText | 공통 C++ + VM |
| projectileHits | Take Hits Text / 투사체 충돌 묶음 | exec: exec | then: exec, return: string | hb::Projectiles::TakeHitsText | 공통 C++ + VM |
| projectileClear | Clear / 소유 투사체 정리 | exec: exec | then: exec | hb::Projectiles::Clear | 공통 C++ + VM |
| projectileOnHit | On Hit / 투사체 충돌 이벤트 등록 | exec: exec, eventName: string | then: exec | hb::Projectiles::OnHit | 공통 C++ + VM |

## 화면 설정

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| displaySetSettings | Set Display Settings / 화면 설정 적용 | exec: exec, quality: string, screenPercentage: int, gamma: float, brightness: float, hdr: bool | then: exec | hb::Camera::SetDisplaySettings | 공통 C++ + VM |

## UI|위젯

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| uiSetSlotContent | Set Slot Content / 명명 슬롯 내용 교체 | exec: exec, target: object, instance: string, element: string, asset: string | then: exec | hb::UI::SetSlotContent | 공통 C++ + VM |

## UI|목록

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| uiGetListItems | Get List Items / 목록 데이터 가져오기 | target: object, instance: string, element: string | return: string | hb::UI::GetListItems | 공통 C++ + VM |
| uiMoveListItems | Move List Items / 목록 항목 이동 | exec: exec, target: object, instance: string, element: string, indices: int[], destination: int | then: exec | hb::UI::MoveListItems | 공통 C++ + VM |
| uiReparentTreeItems | Reparent Tree Items / 트리 항목 부모 변경 | exec: exec, target: object, instance: string, element: string, ids: string[], parent: string, destination: int | then: exec | hb::UI::ReparentTreeItems | 공통 C++ + VM |
| uiTransferListItems | Transfer List Items / 다른 목록으로 항목 이동 | exec: exec, target: object, instance: string, element: string, indices: int[], destinationInstance: string, destinationElement: string, destination: int | then: exec | hb::UI::TransferListItems | 공통 C++ + VM |
| uiTransferTreeItems | Transfer Tree Items / 다른 트리로 항목 이동 | exec: exec, target: object, instance: string, element: string, ids: string[], destinationInstance: string, destinationElement: string, parent: string, destination: int | then: exec | hb::UI::TransferTreeItems | 공통 C++ + VM |
| uiSetListItems | Set List Items / 가상 목록 데이터 지정 | exec: exec, target: object, instance: string, element: string, json: string | then: exec | hb::UI::SetListItems | 공통 C++ + VM |

## UI|지역화

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| uiSetLocalizedText | Set Localized Text / 지역화 텍스트 지정 | exec: exec, target: object, instance: string, element: string, table: string, key: string, json: string | then: exec | hb::UI::SetLocalizedText | 공통 C++ + VM |
| localeSet | Set Culture / 문화권 변경 | exec: exec, culture: string | then: exec | hb::Localization::SetCulture | 공통 C++ + VM |
| localeGet | Culture / 현재 문화권 | — | return: string | hb::Localization::Culture | 공통 C++ + VM |

## 오브젝트 풀

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| poolAcquire | Acquire / 재사용 오브젝트 꺼내기 | exec: exec, pool: object[], transform: transform | then: exec, return: object | hb::ActorPool::Acquire | 공통 C++ + VM |
| poolRelease | Release / 재사용 오브젝트 반환 | exec: exec, target: object | then: exec | hb::ActorPool::Release | 공통 C++ + VM |
| poolActive | Is Active / 재사용 오브젝트 활성 상태 | target: object | return: bool | hb::ActorPool::IsActive | 공통 C++ + VM |

## 입력 액션

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| actionValue | Get Action Value / 입력 액션 값 | target: object, action: string | return: vec3 | hb::Input::GetActionValue | 공통 C++ + VM |
| actionState | Get Action State / 입력 액션 상태 | target: object, action: string | return: string | hb::Input::GetActionState | 공통 C++ + VM |
| actionEvent | Has Action Event / 입력 액션 이벤트 여부 | target: object, action: string, event: string | return: bool | hb::Input::HasActionEvent | 공통 C++ + VM |
| actionElapsed | Get Action Elapsed / 입력 액션 유지 시간 | target: object, action: string | return: float | hb::Input::GetActionElapsed | 공통 C++ + VM |
| inputAddContext | Add Mapping Context / 입력 컨텍스트 추가 | exec: exec, target: object, context: string, priority: int | then: exec | hb::Input::AddMappingContext | 공통 C++ + VM |
| inputRemoveContext | Remove Mapping Context / 입력 컨텍스트 제거 | exec: exec, target: object, context: string | then: exec | hb::Input::RemoveMappingContext | 공통 C++ + VM |
| inputRebindKey | Rebind Key / 입력 키 다시 지정 | exec: exec, action: string, oldKey: string, newKey: string | then: exec | hb::Input::RebindKey | 공통 C++ + VM |
| inputResetBindings | Reset Key Bindings / 입력 키 기본값 복원 | exec: exec | then: exec | hb::Input::ResetKeyBindings | 공통 C++ + VM |

## 2D 스프라이트

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| spriteFlash | Flash / 스프라이트 피격 번쩍임 | exec: exec, target: object, duration: float, strength: float | then: exec | hb::Sprites::Flash | 공통 C++ + VM |
| spritePlayAnimation | Play Animation / 스프라이트 애니메이션 재생 | exec: exec, target: object, asset: string, loop: bool | then: exec | hb::Sprites::PlayAnimation | 공통 C++ + VM |
| spriteFlip | Set Flip / 스프라이트 좌우·상하 반전 | exec: exec, target: object, flipX: bool, flipY: bool | then: exec | hb::Sprites::SetFlip | 공통 C++ + VM |
| spriteGetFlip | Get Flip / 스프라이트 반전 가져오기 | target: object | flipX: bool, flipY: bool | hb::Sprites::GetFlip | 공통 C++ + VM |
| spriteSet | Set Sprite / 스프라이트 지정 | exec: exec, target: object, sprite: string | then: exec | hb::Sprites::SetSprite | 공통 C++ + VM |
| spriteGet | Get Sprite / 스프라이트 가져오기 | target: object | return: string | hb::Sprites::GetSprite | 공통 C++ + VM |
| spriteSetColor | Set Color / 스프라이트 색상 지정 | exec: exec, target: object, color: color | then: exec | hb::Sprites::SetColor | 공통 C++ + VM |
| spriteGetColor | Get Color / 스프라이트 색상 가져오기 | target: object | return: color | hb::Sprites::GetColor | 공통 C++ + VM |
| spriteSetSize | Set Size / 스프라이트 크기 지정 | exec: exec, target: object, size: vec2 | then: exec | hb::Sprites::SetSize | 공통 C++ + VM |
| spriteGetSize | Get Size / 스프라이트 설정 크기 가져오기 | target: object | return: vec2 | hb::Sprites::GetSize | 공통 C++ + VM |
| spriteSetSorting | Set Sorting / 스프라이트 정렬 지정 | exec: exec, target: object, layer: string, order: int | then: exec | hb::Sprites::SetSorting | 공통 C++ + VM |
| spriteGetSorting | Get Sorting / 스프라이트 정렬 가져오기 | target: object | layer: string, order: int | hb::Sprites::GetSorting | 공통 C++ + VM |
| spriteSetMask | Set Mask Interaction / 스프라이트 마스크 지정 | exec: exec, target: object, mode: string | then: exec | hb::Sprites::SetMaskInteraction | 공통 C++ + VM |
| spriteGetMask | Get Mask Interaction / 스프라이트 마스크 가져오기 | target: object | return: string | hb::Sprites::GetMaskInteraction | 공통 C++ + VM |
| spriteSetLit | Set Lit / 스프라이트 광원 적용 | exec: exec, target: object, lit: bool | then: exec | hb::Sprites::SetLit | 공통 C++ + VM |
| spriteIsLit | Is Lit / 스프라이트 광원 적용 여부 | target: object | return: bool | hb::Sprites::IsLit | 공통 C++ + VM |
| spriteSetBlend | Set Blend Mode / 스프라이트 표면 혼합 지정 | exec: exec, target: object, mode: string, alphaCutoff: float | then: exec | hb::Sprites::SetBlendMode | 공통 C++ + VM |
| spriteGetBlend | Get Blend Mode / 스프라이트 표면 혼합 가져오기 | target: object | return: string | hb::Sprites::GetBlendMode | 공통 C++ + VM |
| spriteGetAlphaCutoff | Get Alpha Cutoff / 스프라이트 알파 기준 가져오기 | target: object | return: float | hb::Sprites::GetAlphaCutoff | 공통 C++ + VM |
| spriteSetNormal | Set Normal Map / 스프라이트 노멀맵 지정 | exec: exec, target: object, texture: string, strength: float, flipY: bool | then: exec | hb::Sprites::SetNormalMap | 공통 C++ + VM |
| spriteGetNormal | Get Normal Map / 스프라이트 노멀맵 설정 가져오기 | target: object | texture: string, strength: float, flipY: bool | hb::Sprites::GetNormalMap | 공통 C++ + VM |
| spriteSetLightMask | Set Light Mask Texture / 스프라이트 2D 조명 마스크 지정 | exec: exec, target: object, texture: string | then: exec | hb::Sprites::SetLightMaskTexture | 공통 C++ + VM |
| spriteGetLightMask | Get Light Mask Texture / 스프라이트 2D 조명 마스크 조회 | target: object | return: string | hb::Sprites::GetLightMaskTexture | 공통 C++ + VM |
| spriteSetShadows | Set Shadows / 스프라이트 그림자 지정 | exec: exec, target: object, cast: bool, receive: bool | then: exec | hb::Sprites::SetShadows | 공통 C++ + VM |
| spriteGetShadows | Get Shadows / 스프라이트 그림자 설정 가져오기 | target: object | cast: bool, receive: bool | hb::Sprites::GetShadows | 공통 C++ + VM |

## 2D 조명

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| spriteSetLighting | Set Lighting Mode / 스프라이트 2D·3D 광원 모드 | exec: exec, target: object, mode: string | then: exec | hb::Sprites::SetLightingMode | 공통 C++ + VM |
| spriteGetLighting | Get Lighting Mode / 스프라이트 광원 모드 조회 | target: object | return: string | hb::Sprites::GetLightingMode | 공통 C++ + VM |
| light2dSetCookieSprite | Set Cookie Sprite / 2D 광원 스프라이트 지정 | exec: exec, target: object, sprite: string | then: exec | hb::Light2D::SetCookieSprite | 공통 C++ + VM |
| light2dGetCookieSprite | Get Cookie Sprite / 2D 광원 스프라이트 조회 | target: object | return: string | hb::Light2D::GetCookieSprite | 공통 C++ + VM |
| light2dSetCookieTexture | Set Cookie Texture / 2D 광원 텍스처 지정 | exec: exec, target: object, texture: string, width: float, height: float | then: exec | hb::Light2D::SetCookieTexture | 공통 C++ + VM |
| light2dGetCookieTexture | Get Cookie Texture / 2D 광원 텍스처 조회 | target: object | return: string | hb::Light2D::GetCookieTexture | 공통 C++ + VM |
| light2dGetCookieSize | Get Cookie Size / 2D 광원 텍스처 크기 조회 | target: object | width: float, height: float | hb::Light2D::GetCookieSize | 공통 C++ + VM |
| light2dSetVolume | Set Volumetric / 2D 볼륨 빛 지정 | exec: exec, target: object, enabled: bool, intensity: float, shadowStrength: float | then: exec | hb::Light2D::SetVolumetric | 공통 C++ + VM |
| light2dGetVolume | Get Volumetric / 2D 볼륨 빛 조회 | target: object | enabled: bool, intensity: float, shadowStrength: float | hb::Light2D::GetVolumetric | 공통 C++ + VM |
| light2dSetOrder | Set Light Order / 2D 광원 순서 지정 | exec: exec, target: object, order: int | then: exec | hb::Light2D::SetLightOrder | 공통 C++ + VM |
| light2dGetOrder | Get Light Order / 2D 광원 순서 조회 | target: object | return: int | hb::Light2D::GetLightOrder | 공통 C++ + VM |
| light2dSetOverlap | Set Overlap Operation / 2D 광원 겹침 처리 지정 | exec: exec, target: object, mode: string | then: exec | hb::Light2D::SetOverlapOperation | 공통 C++ + VM |
| light2dGetOverlap | Get Overlap Operation / 2D 광원 겹침 처리 조회 | target: object | return: string | hb::Light2D::GetOverlapOperation | 공통 C++ + VM |
| light2dSetBlendStyle | Set Blend Style / 2D 광원 블렌드 스타일 지정 | exec: exec, target: object, index: int | then: exec | hb::Light2D::SetBlendStyle | 공통 C++ + VM |
| light2dGetBlendStyle | Get Blend Style / 2D 광원 블렌드 스타일 조회 | target: object | return: int | hb::Light2D::GetBlendStyle | 공통 C++ + VM |
| light2dRendererSetStyle | Set Renderer Blend Style / 2D 렌더러 블렌드 스타일 설정 | exec: exec, target: object, index: int, mode: string, mask: string | then: exec | hb::Light2D::SetRendererBlendStyle | 공통 C++ + VM |
| light2dRendererGetStyle | Get Renderer Blend Style / 2D 렌더러 블렌드 스타일 조회 | target: object, index: int | mode: string, mask: string | hb::Light2D::GetRendererBlendStyle | 공통 C++ + VM |
| light2dSetShadows | Set Shadows / 2D 광원 그림자 설정 | exec: exec, target: object, enabled: bool, strength: float, softness: float, resolution: int | then: exec | hb::Light2D::SetShadows | 공통 C++ + VM |
| light2dGetShadows | Get Shadows / 2D 광원 그림자 조회 | target: object | enabled: bool, strength: float, softness: float, resolution: int | hb::Light2D::GetShadows | 공통 C++ + VM |
| light2dSetShape | Set Shape Path / 2D 광원 모양·감쇠 거리 지정 | exec: exec, target: object, path: vec2[], falloffDistance: float | then: exec | hb::Light2D::SetShapePath | 공통 C++ + VM |
| light2dGetShape | Get Shape Path / 2D 광원 모양 조회 | target: object | return: vec2[] | hb::Light2D::GetShapePath | 공통 C++ + VM |
| light2dGetShapeFalloff | Get Shape Falloff / 2D 광원 모양 감쇠 거리 조회 | target: object | return: float | hb::Light2D::GetShapeFalloff | 공통 C++ + VM |
| light2dSetEnabled | Set Enabled / 2D 광원 활성화 | exec: exec, target: object, enabled: bool | then: exec | hb::Light2D::SetEnabled | 공통 C++ + VM |
| light2dGetEnabled | Is Enabled / 2D 광원 활성 여부 | target: object | return: bool | hb::Light2D::IsEnabled | 공통 C++ + VM |
| light2dSetType | Set Type / 2D 광원 종류 지정 | exec: exec, target: object, type: string | then: exec | hb::Light2D::SetType | 공통 C++ + VM |
| light2dGetType | Get Type / 2D 광원 종류 조회 | target: object | return: string | hb::Light2D::GetType | 공통 C++ + VM |
| light2dSetColor | Set Color / 2D 광원 색상 지정 | exec: exec, target: object, color: color | then: exec | hb::Light2D::SetColor | 공통 C++ + VM |
| light2dGetColor | Get Color / 2D 광원 색상 조회 | target: object | return: color | hb::Light2D::GetColor | 공통 C++ + VM |
| light2dSetIntensity | Set Intensity / 2D 광원 밝기 지정 | exec: exec, target: object, value: float | then: exec | hb::Light2D::SetIntensity | 공통 C++ + VM |
| light2dGetIntensity | Get Intensity / 2D 광원 밝기 조회 | target: object | return: float | hb::Light2D::GetIntensity | 공통 C++ + VM |
| light2dSetRange | Set Range / 2D 광원 반경·감쇠 지정 | exec: exec, target: object, innerRadius: float, outerRadius: float, falloff: float | then: exec | hb::Light2D::SetRange | 공통 C++ + VM |
| light2dGetRange | Get Range / 2D 광원 반경·감쇠 조회 | target: object | innerRadius: float, outerRadius: float, falloff: float | hb::Light2D::GetRange | 공통 C++ + VM |
| light2dSetAngles | Set Angles / 2D 광원 안쪽·바깥 각도 지정 | exec: exec, target: object, innerAngle: float, outerAngle: float | then: exec | hb::Light2D::SetAngles | 공통 C++ + VM |
| light2dGetAngles | Get Angles / 2D 광원 안쪽·바깥 각도 조회 | target: object | innerAngle: float, outerAngle: float | hb::Light2D::GetAngles | 공통 C++ + VM |
| light2dSetNormal | Set Normal / 2D 광원 노멀 품질·높이 지정 | exec: exec, target: object, mode: string, distance: float | then: exec | hb::Light2D::SetNormal | 공통 C++ + VM |
| light2dGetNormal | Get Normal / 2D 광원 노멀 품질·높이 조회 | target: object | mode: string, distance: float | hb::Light2D::GetNormal | 공통 C++ + VM |
| light2dSetLayers | Set Target Sorting Layers / 2D 광원 대상 레이어 지정 | exec: exec, target: object, layers: string[] | then: exec | hb::Light2D::SetTargetSortingLayers | 공통 C++ + VM |
| light2dGetLayers | Get Target Sorting Layers / 2D 광원 대상 레이어 조회 | target: object | return: string[] | hb::Light2D::GetTargetSortingLayers | 공통 C++ + VM |

## 2D 그림자

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| shadow2dSetEnabled | Set Enabled / 2D 그림자 활성화 | exec: exec, target: object, enabled: bool | then: exec | hb::ShadowCaster2D::SetEnabled | 공통 C++ + VM |
| shadow2dGetEnabled | Is Enabled / 2D 그림자 활성 여부 | target: object | return: bool | hb::ShadowCaster2D::IsEnabled | 공통 C++ + VM |
| shadow2dSetSource | Set Source / 2D 그림자 모양 출처 지정 | exec: exec, target: object, source: string | then: exec | hb::ShadowCaster2D::SetSource | 공통 C++ + VM |
| shadow2dGetSource | Get Source / 2D 그림자 모양 출처 조회 | target: object | return: string | hb::ShadowCaster2D::GetSource | 공통 C++ + VM |
| shadow2dSetCasting | Set Casting / 2D 그림자 생성 방식 지정 | exec: exec, target: object, mode: string | then: exec | hb::ShadowCaster2D::SetCasting | 공통 C++ + VM |
| shadow2dGetCasting | Get Casting / 2D 그림자 생성 방식 조회 | target: object | return: string | hb::ShadowCaster2D::GetCasting | 공통 C++ + VM |
| shadow2dSetShape | Set Shape Path / 2D 그림자 모양 지정 | exec: exec, target: object, path: vec2[] | then: exec | hb::ShadowCaster2D::SetShapePath | 공통 C++ + VM |
| shadow2dGetShape | Get Shape Path / 2D 그림자 모양 조회 | target: object | return: vec2[] | hb::ShadowCaster2D::GetShapePath | 공통 C++ + VM |
| shadow2dSetLayers | Set Target Sorting Layers / 2D 그림자 대상 레이어 지정 | exec: exec, target: object, layers: string[], allLayers: bool | then: exec | hb::ShadowCaster2D::SetTargetSortingLayers | 공통 C++ + VM |
| shadow2dGetLayers | Get Target Sorting Layers / 2D 그림자 대상 레이어 조회 | target: object | return: string[] | hb::ShadowCaster2D::GetTargetSortingLayers | 공통 C++ + VM |
| shadow2dGetAllLayers | Uses All Sorting Layers / 2D 그림자 모든 레이어 여부 | target: object | return: bool | hb::ShadowCaster2D::UsesAllSortingLayers | 공통 C++ + VM |
| shadow2dSetImageShape | Set Image Shape Options / 2D 그림자 알파·경계 수축 설정 | exec: exec, target: object, alphaCutoff: float, trimEdge: float | then: exec | hb::ShadowCaster2D::SetImageShapeOptions | 공통 C++ + VM |
| shadow2dGetImageShape | Get Image Shape Options / 2D 그림자 알파·경계 수축 조회 | target: object | alphaCutoff: float, trimEdge: float | hb::ShadowCaster2D::GetImageShapeOptions | 공통 C++ + VM |

## 2D 타일맵

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| tileGet | Get Tile / 타일 가져오기 | target: object, layer: string, cell: vec2 | return: int | hb::Tilemaps::GetTile | 공통 C++ + VM |
| tileHas | Has Tile / 타일 존재 여부 | target: object, layer: string, cell: vec2 | return: bool | hb::Tilemaps::HasTile | 공통 C++ + VM |
| tileSet | Set Tile / 타일 지정·삭제 | exec: exec, target: object, layer: string, cell: vec2, index: int | then: exec | hb::Tilemaps::SetTile | 공통 C++ + VM |
| tileSetMany | Set Tiles / 여러 타일 지정·삭제 | exec: exec, target: object, layer: string, cells: vec2[], indices: int[] | then: exec | hb::Tilemaps::SetTiles | 공통 C++ + VM |
| tileBoxFill | Box Fill / 타일 영역 채우기 | exec: exec, target: object, layer: string, cell: vec2, end: vec2, index: int | then: exec | hb::Tilemaps::BoxFill | 공통 C++ + VM |
| tileFloodFill | Flood Fill / 같은 타일 채우기 | exec: exec, target: object, layer: string, cell: vec2, index: int | then: exec | hb::Tilemaps::FloodFill | 공통 C++ + VM |
| tileClear | Clear Tiles / 타일 레이어 비우기 | exec: exec, target: object, layer: string | then: exec | hb::Tilemaps::ClearTiles | 공통 C++ + VM |
| tileWorldToCell | World To Cell / 월드 좌표를 타일 셀로 | target: object, position: vec3 | return: vec2 | hb::Tilemaps::WorldToCell | 공통 C++ + VM |
| tileCellToWorld | Get Cell Center World / 타일 중심 월드 좌표 | target: object, cell: vec2 | return: vec3 | hb::Tilemaps::GetCellCenterWorld | 공통 C++ + VM |
| tileRefresh | Refresh Tile / 타일 새로고침 | exec: exec, target: object, layer: string, cell: vec2 | then: exec | hb::Tilemaps::RefreshTile | 공통 C++ + VM |
| tileProcessChanges | Process Tilemap Changes / 타일 화면·충돌 즉시 갱신 | exec: exec, target: object | then: exec | hb::Tilemaps::ProcessTilemapChanges | 공통 C++ + VM |
| tileHasChanges | Has Tilemap Changes / 타일 변경 대기 여부 | target: object | return: bool | hb::Tilemaps::HasTilemapChanges | 공통 C++ + VM |
| tileLayerVisible | Set Layer Visible / 타일 레이어 표시 | exec: exec, target: object, layer: string, visible: bool | then: exec | hb::Tilemaps::SetLayerVisible | 공통 C++ + VM |

## 물리 천

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| physicsClothParticle | Get Cloth Particle / 천 입자 상태 | target: object, index: int | position: vec3, velocity: vec3, pinned: bool | hb::Physics::GetClothParticle | 공통 C++ + VM |
| physicsClothPin | Pin Cloth Particle / 천 입자 고정 | exec: exec, target: object, index: int, pinned: bool | then: exec | hb::Physics::PinClothParticle | 공통 C++ + VM |
| physicsClothImpulse | Add Cloth Impulse / 천 충격량 | exec: exec, target: object, impulse: vec3, index: int | then: exec | hb::Physics::AddClothImpulse | 공통 C++ + VM |
| physicsClothAttach | Attach Cloth Particle / 천 입자 강체 연결 | exec: exec, target: object, index: int, body: object | then: exec | hb::Physics::AttachClothParticle | 공통 C++ + VM |
| physicsClothReset | Reset Cloth / 천 초기화 | exec: exec, target: object | then: exec | hb::Physics::ResetCloth | 공통 C++ + VM |
| physicsClothResetPlasticity | Reset Cloth Plasticity / 천 영구 변형 복원 | exec: exec, target: object | then: exec | hb::Physics::ResetClothPlasticity | 공통 C++ + VM |
| physicsClothCount | Get Cloth Particle Count / 천 입자 수 | target: object | return: int | hb::Physics::GetClothParticleCount | 공통 C++ + VM |

## 물리 2D 로프

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| physicsRopeParticle | Get Rope Particle / 2D 로프 입자 상태 | target: object, index: int | position: vec2, velocity: vec2, pinned: bool | hb::Physics::GetRopeParticle | 공통 C++ + VM |
| physicsRopePin | Pin Rope Particle / 2D 로프 입자 고정 | exec: exec, target: object, index: int, pinned: bool | then: exec | hb::Physics::PinRopeParticle | 공통 C++ + VM |
| physicsRopeImpulse | Add Rope Impulse / 2D 로프 충격량 | exec: exec, target: object, impulse: vec2, index: int | then: exec | hb::Physics::AddRopeImpulse | 공통 C++ + VM |
| physicsRopeAttach | Attach Rope Particle / 2D 로프 강체 연결 | exec: exec, target: object, index: int, body: object | then: exec | hb::Physics::AttachRopeParticle | 공통 C++ + VM |
| physicsRopeReset | Reset Rope / 2D 로프 초기화 | exec: exec, target: object | then: exec | hb::Physics::ResetRope | 공통 C++ + VM |
| physicsRopeResetPlasticity | Reset Rope Plasticity / 2D 로프 영구 변형 복원 | exec: exec, target: object | then: exec | hb::Physics::ResetRopePlasticity | 공통 C++ + VM |
| physicsRopeCount | Get Rope Particle Count / 2D 로프 입자 수 | target: object | return: int | hb::Physics::GetRopeParticleCount | 공통 C++ + VM |

## 물리 관절

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| physicsJointAxis | Set Joint Axis / 관절 축 운동 지정 | exec: exec, target: object, component: string, axis: int, mode: string, lower: float, upper: float | then: exec | hb::Physics::SetJointAxis | 공통 C++ + VM |
| physicsJointAxisMotor | Set Joint Axis Motor / 관절 축 모터 지정 | exec: exec, target: object, component: string, axis: int, enabled: bool, position: float, velocity: float, stiffness: float, damping: float, maxForce: float | then: exec | hb::Physics::SetJointAxisMotor | 공통 C++ + VM |
| physicsJointFrames | Set Joint Frames / 관절 양쪽 프레임 설정 | exec: exec, target: object, component: string, ownerRotation: vec3, connectedRotation: vec3, autoConnected: bool, referenceAngle: float | then: exec | hb::Physics::SetJointFrames | 공통 C++ + VM |
| physicsJointMotor | Set Joint Motor / 관절 모터 설정 | exec: exec, target: object, component: string, enabled: bool, position: float, velocity: float, stiffness: float, damping: float, maxForce: float | then: exec | hb::Physics::SetJointMotor | 공통 C++ + VM |
| physicsJointLimits | Set Joint Limits / 관절 한계 설정 | exec: exec, target: object, component: string, enabled: bool, lower: float, upper: float | then: exec | hb::Physics::SetJointLimits | 공통 C++ + VM |
| physicsJointBreak | Set Joint Broken / 관절 해제·재연결 | exec: exec, target: object, component: string, broken: bool | then: exec | hb::Physics::SetJointBroken | 공통 C++ + VM |

## 물리 차량

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| physicsVehicleInput | Set Vehicle Input / 차량 조종 입력 | exec: exec, target: object, throttle: float, steering: float, brake: float, handbrake: float | then: exec | hb::Physics::SetVehicleInput | 공통 C++ + VM |
| physicsVehicleGear | Set Vehicle Gear / 차량 기어 지정 | exec: exec, target: object, gear: int | then: exec | hb::Physics::SetVehicleGear | 공통 C++ + VM |
| physicsVehicleRPM | Get Vehicle RPM / 차량 엔진 RPM | target: object | return: float | hb::Physics::GetVehicleRPM | 공통 C++ + VM |
| physicsVehicleCurrentGear | Get Vehicle Gear / 차량 현재 기어 | target: object | return: int | hb::Physics::GetVehicleGear | 공통 C++ + VM |
| physicsVehicleWheelRPM | Get Vehicle Wheel RPM / 차량 휠 RPM | target: object, index: int | return: float | hb::Physics::GetVehicleWheelRPM | 공통 C++ + VM |
| physicsVehicleWheelSlip | Get Vehicle Wheel Slip / 차량 휠 슬립 | target: object, index: int | return: float | hb::Physics::GetVehicleWheelSlip | 공통 C++ + VM |
| physicsVehicleWheelABS | Is Vehicle Wheel ABSActive / 차량 휠 ABS 상태 | target: object, index: int | return: bool | hb::Physics::IsVehicleWheelABSActive | 공통 C++ + VM |
| physicsVehicleSpeed | Get Vehicle Speed / 차량 속도 가져오기 | target: object | return: float | hb::Physics::GetVehicleSpeed | 공통 C++ + VM |

## 물리 질의

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| physicsRaycast | Raycast / 충돌체 레이캐스트 | start: vec3, end: vec3, dimension: int, mask: int, includeTriggers: bool, ignore: object | return: hit | hb::Physics::Raycast | 공통 C++ + VM |
| physicsRaycastAll | Raycast All / 모든 충돌체 레이캐스트 | start: vec3, end: vec3, dimension: int, mask: int, includeTriggers: bool, ignore: object | return: hit[] | hb::Physics::RaycastAll | 공통 C++ + VM |
| physicsSphereCast | Sphere Cast / 구체 이동 충돌 검사 | start: vec3, end: vec3, radius: float, dimension: int, mask: int, includeTriggers: bool, ignore: object | return: hit | hb::Physics::SphereCast | 공통 C++ + VM |
| physicsBoxCast | Box Cast / 상자 이동 충돌 검사 | start: vec3, end: vec3, extent: vec3, rotation: vec3, dimension: int, mask: int, includeTriggers: bool, ignore: object | return: hit | hb::Physics::BoxCast | 공통 C++ + VM |
| physicsOverlapSphere | Overlap Sphere / 구체 겹침 검사 | center: vec3, radius: float, dimension: int, mask: int, includeTriggers: bool, ignore: object | return: object[] | hb::Physics::OverlapSphere | 공통 C++ + VM |
| physicsOverlapBox | Overlap Box / 상자 겹침 검사 | center: vec3, extent: vec3, rotation: vec3, dimension: int, mask: int, includeTriggers: bool, ignore: object | return: object[] | hb::Physics::OverlapBox | 공통 C++ + VM |
| physicsClosestPoint | Closest Point / 가장 가까운 충돌체 점 | point: vec3, dimension: int, mask: int, includeTriggers: bool, ignore: object | return: hit | hb::Physics::ClosestPoint | 공통 C++ + VM |

## AI

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| runBehaviorTree | Run Behavior Tree / 행동트리 실행 | exec: exec, target: object, asset: string | then: exec | hb::AI::RunBehaviorTree | 공통 C++ + VM |
| stopBehaviorTree | Stop Behavior Tree / 행동트리 정지 | exec: exec, target: object | then: exec | hb::AI::StopBehaviorTree | 공통 C++ + VM |
| behaviorTaskHandle | Get Task Handle / 실행 중 태스크 핸들 | target: object, node: string | return: string | hb::AI::GetTaskHandle | 공통 C++ + VM |
| behaviorTaskMemoryGet | Get Task Memory / 태스크 메모리 읽기 | target: object, task: string | return: string | hb::AI::GetTaskMemory | 공통 C++ + VM |
| behaviorTaskMemorySet | Set Task Memory / 태스크 메모리 지정 | exec: exec, target: object, task: string, json: string | then: exec | hb::AI::SetTaskMemory | 공통 C++ + VM |
| behaviorTaskMemoryClear | Clear Task Memory / 태스크 메모리 지우기 | exec: exec, target: object, task: string | then: exec | hb::AI::ClearTaskMemory | 공통 C++ + VM |
| behaviorTaskFinish | Finish Task / 태스크 완료 | exec: exec, target: object, task: string, success: bool | then: exec | hb::AI::FinishTask | 공통 C++ + VM |
| behaviorTaskAbortFinish | Finish Abort / 태스크 중단 완료 | exec: exec, target: object, task: string | then: exec | hb::AI::FinishAbort | 공통 C++ + VM |
| behaviorTaskIsAborting | Is Task Aborting / 태스크 중단 중 | target: object, task: string | return: bool | hb::AI::IsTaskAborting | 공통 C++ + VM |
| behaviorTaskIsExecuting | Is Task Executing / 태스크 실행 중 | target: object, task: string | return: bool | hb::AI::IsTaskExecuting | 공통 C++ + VM |
| blackboardSetBool | Set Bool / 블랙보드 불리언 지정 | exec: exec, target: object, key: string, value: bool | then: exec | hb::Blackboard::SetBool | 공통 C++ + VM |
| blackboardGetBool | Get Bool / 블랙보드 불리언 가져오기 | target: object, key: string | return: bool | hb::Blackboard::GetBool | 공통 C++ + VM |
| blackboardSetFloat | Set Float / 블랙보드 실수 지정 | exec: exec, target: object, key: string, value: float | then: exec | hb::Blackboard::SetFloat | 공통 C++ + VM |
| blackboardGetFloat | Get Float / 블랙보드 실수 가져오기 | target: object, key: string | return: float | hb::Blackboard::GetFloat | 공통 C++ + VM |
| blackboardSetInt | Set Int / 블랙보드 정수 지정 | exec: exec, target: object, key: string, value: int | then: exec | hb::Blackboard::SetInt | 공통 C++ + VM |
| blackboardGetInt | Get Int / 블랙보드 정수 가져오기 | target: object, key: string | return: int | hb::Blackboard::GetInt | 공통 C++ + VM |
| blackboardSetString | Set String / 블랙보드 문자열 지정 | exec: exec, target: object, key: string, value: string | then: exec | hb::Blackboard::SetString | 공통 C++ + VM |
| blackboardGetString | Get String / 블랙보드 문자열 가져오기 | target: object, key: string | return: string | hb::Blackboard::GetString | 공통 C++ + VM |
| blackboardSetVector | Set Vector / 블랙보드 벡터 지정 | exec: exec, target: object, key: string, value: vec3 | then: exec | hb::Blackboard::SetVector | 공통 C++ + VM |
| blackboardGetVector | Get Vector / 블랙보드 벡터 가져오기 | target: object, key: string | return: vec3 | hb::Blackboard::GetVector | 공통 C++ + VM |
| blackboardSetObject | Set Object / 블랙보드 오브젝트 지정 | exec: exec, target: object, key: string, value: object | then: exec | hb::Blackboard::SetObject | 공통 C++ + VM |
| blackboardGetObject | Get Object / 블랙보드 오브젝트 가져오기 | target: object, key: string | return: object | hb::Blackboard::GetObject | 공통 C++ + VM |
| blackboardClear | Clear / 블랙보드 키 비우기 | exec: exec, target: object, key: string | then: exec | hb::Blackboard::Clear | 공통 C++ + VM |

## 상태 머신

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| startStateMachine | Start / 상태 머신 실행 | exec: exec, target: object, asset: string | then: exec | hb::States::Start | 공통 C++ + VM |
| stateGet | Get State / 현재 상태 가져오기 | target: object | return: string | hb::States::GetState | 공통 C++ + VM |
| stateEvent | Send Event / 상태 이벤트 보내기 | exec: exec, target: object, event: string | then: exec | hb::States::SendEvent | 공통 C++ + VM |
| stateJump | Jump / 상태 변경 | exec: exec, target: object, state: string | then: exec | hb::States::Jump | 공통 C++ + VM |
| stateStop | Stop / 상태 머신 정지 | exec: exec, target: object | then: exec | hb::States::Stop | 공통 C++ + VM |
| stateSetFloat | Set Float / 상태 파라미터 실수 지정 | exec: exec, target: object, key: string, value: float | then: exec | hb::States::SetFloat | 공통 C++ + VM |
| stateIsActive | Is In State / 계층 상태 활성 확인 | target: object, state: string | return: bool | hb::States::IsInState | 공통 C++ + VM |
| stateGetPath | Get Path / 활성 상태 경로 | target: object | return: string[] | hb::States::GetPath | 공통 C++ + VM |
| stateElapsed | Get Elapsed / 상태 경과 시간 | target: object | return: float | hb::States::GetElapsed | 공통 C++ + VM |
| stateSetBool | Set Bool / 상태 파라미터 불리언 지정 | exec: exec, target: object, key: string, value: bool | then: exec | hb::States::SetBool | 공통 C++ + VM |
| stateSetString | Set String / 상태 파라미터 문자열 지정 | exec: exec, target: object, key: string, value: string | then: exec | hb::States::SetString | 공통 C++ + VM |

## 메시 모프

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| morphNames | Get Names / 모프 이름 목록 | target: object, mesh: string | return: string[] | hb::Morphs::GetNames | 공통 C++ + VM |
| morphWeight | Get Weight / 모프 가중치 가져오기 | target: object, name: string, mesh: string | return: float | hb::Morphs::GetWeight | 공통 C++ + VM |
| morphSetWeight | Set Weight / 모프 가중치 지정 | exec: exec, target: object, name: string, value: float, mesh: string | then: exec | hb::Morphs::SetWeight | 공통 C++ + VM |

## 3D 골격 조회

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| skeletonCount | Get Bone Count / 골격 뼈 개수 | target: object | return: int | hb::Skeleton::GetBoneCount | 공통 C++ + VM |
| skeletonNames | Get Bone Names / 골격 뼈 이름 페이지 | target: object, offset: int, limit: int | return: string[] | hb::Skeleton::GetBoneNames | 공통 C++ + VM |
| skeletonHasBone | Has Bone / 골격 뼈 존재 확인 | target: object, bone: string | return: bool | hb::Skeleton::HasBone | 공통 C++ + VM |
| skeletonPosition | Get Bone Position / 골격 뼈 위치 조회 | target: object, bone: string, world: bool | return: vec3 | hb::Skeleton::GetBonePosition | 공통 C++ + VM |
| skeletonRotation | Get Bone Rotation / 골격 뼈 회전 조회 | target: object, bone: string, world: bool | return: vec3 | hb::Skeleton::GetBoneRotation | 공통 C++ + VM |
| skeletonScale | Get Bone Scale / 골격 뼈 크기 조회 | target: object, bone: string, world: bool | return: vec3 | hb::Skeleton::GetBoneScale | 공통 C++ + VM |

## 3D 소켓 조회

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| socketCount | Get Socket Count / 골격 소켓 개수 | target: object | return: int | hb::Skeleton::GetSocketCount | 공통 C++ + VM |
| socketNames | Get Socket Names / 골격 소켓 이름 페이지 | target: object, offset: int, limit: int | return: string[] | hb::Skeleton::GetSocketNames | 공통 C++ + VM |
| socketHas | Has Socket / 골격 소켓 존재 확인 | target: object, socket: string | return: bool | hb::Skeleton::HasSocket | 공통 C++ + VM |
| socketPosition | Get Socket Position / 골격 소켓 위치 조회 | target: object, socket: string, world: bool | return: vec3 | hb::Skeleton::GetSocketPosition | 공통 C++ + VM |
| socketRotation | Get Socket Rotation / 골격 소켓 회전 조회 | target: object, socket: string, world: bool | return: vec3 | hb::Skeleton::GetSocketRotation | 공통 C++ + VM |
| socketScale | Get Socket Scale / 골격 소켓 크기 조회 | target: object, socket: string, world: bool | return: vec3 | hb::Skeleton::GetSocketScale | 공통 C++ + VM |
| socketTransform | Get Socket Transform / 골격 소켓 변환 조회 | target: object, socket: string, world: bool | return: transform | hb::Skeleton::GetSocketTransform | 공통 C++ + VM |

## 애니메이션 그래프

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| animGraphGetCurve | Get Curve / 애니메이션 커브 값 | target: object, key: string | return: float | hb::AnimationGraph::GetCurve | 공통 C++ + VM |
| animGraphRetargetSource | Set Retarget Source / 리타게팅 원본 골격 지정 | exec: exec, target: object, node: string, source: object | then: exec | hb::AnimationGraph::SetRetargetSource | 공통 C++ + VM |
| animGraphRetargetSetProfile | Set Retarget Profile / 리타게팅 프로필 지정 | exec: exec, target: object, node: string, value: string | then: exec | hb::AnimationGraph::SetRetargetProfile | 공통 C++ + VM |
| animGraphRetargetWeight | Set Retarget Weight / 리타게팅 가중치 지정 | exec: exec, target: object, node: string, value: float | then: exec | hb::AnimationGraph::SetRetargetWeight | 공통 C++ + VM |
| animGraphRetargetScale | Get Retarget Scale / 리타게팅 실제 배율 | target: object, node: string | return: float | hb::AnimationGraph::GetRetargetScale | 공통 C++ + VM |
| animGraphRetargetProfile | Get Retarget Profile / 리타게팅 활성 프로필 | target: object, node: string | return: string | hb::AnimationGraph::GetRetargetProfile | 공통 C++ + VM |
| animGraphIKRotationLimit | Set IKRotation Limit / CCD 관절 회전 제한 | exec: exec, target: object, node: string, bone: string, value: float | then: exec | hb::AnimationGraph::SetIKRotationLimit | 공통 C++ + VM |
| animGraphIKJointLimit | Set IKJoint Limit / IK 기준 포즈 XYZ 회전 제한 | exec: exec, target: object, node: string, bone: string, minimum: vec3, maximum: vec3 | then: exec | hb::AnimationGraph::SetIKJointLimit | 공통 C++ + VM |
| animGraphIKClearJointLimit | Clear IKJoint Limit / IK 기준 포즈 XYZ 회전 제한 해제 | exec: exec, target: object, node: string, bone: string | then: exec | hb::AnimationGraph::ClearIKJointLimit | 공통 C++ + VM |
| animGraphIKTarget | Set IKTarget / IK 목표 위치 지정 | exec: exec, target: object, node: string, value: vec3 | then: exec | hb::AnimationGraph::SetIKTarget | 공통 C++ + VM |
| animGraphIKHint | Set IKHint / IK 관절 힌트 지정 | exec: exec, target: object, node: string, value: vec3 | then: exec | hb::AnimationGraph::SetIKHint | 공통 C++ + VM |
| animGraphIKRotation | Set IKRotation / IK 목표 회전 지정 | exec: exec, target: object, node: string, value: vec3 | then: exec | hb::AnimationGraph::SetIKRotation | 공통 C++ + VM |
| animGraphIKWeight | Set IKWeight / IK 가중치 지정 | exec: exec, target: object, node: string, value: float | then: exec | hb::AnimationGraph::SetIKWeight | 공통 C++ + VM |
| animGraphIKTargetActor | Set IKTarget Actor / IK 목표 오브젝트 지정 | exec: exec, target: object, node: string, effector: object | then: exec | hb::AnimationGraph::SetIKTargetActor | 공통 C++ + VM |
| animGraphIKHintActor | Set IKHint Actor / IK 힌트 오브젝트 지정 | exec: exec, target: object, node: string, effector: object | then: exec | hb::AnimationGraph::SetIKHintActor | 공통 C++ + VM |
| animGraphIKEffectorTarget | Set IKEffector Target / 다중 IK 목표 위치 지정 | exec: exec, target: object, node: string, goal: string, value: vec3 | then: exec | hb::AnimationGraph::SetIKEffectorTarget | 공통 C++ + VM |
| animGraphIKEffectorActor | Set IKEffector Actor / 다중 IK 목표 오브젝트 지정 | exec: exec, target: object, node: string, goal: string, effector: object | then: exec | hb::AnimationGraph::SetIKEffectorActor | 공통 C++ + VM |
| animGraphIKEffectorWeight | Set IKEffector Weight / 다중 IK 목표 가중치 지정 | exec: exec, target: object, node: string, goal: string, value: float | then: exec | hb::AnimationGraph::SetIKEffectorWeight | 공통 C++ + VM |
| animGraphIKEffectorRotation | Set IKEffector Rotation / 다중 IK 목표 회전 지정 | exec: exec, target: object, node: string, goal: string, value: vec3 | then: exec | hb::AnimationGraph::SetIKEffectorRotation | 공통 C++ + VM |
| animGraphIKEffectorRotationWeight | Set IKEffector Rotation Weight / 다중 IK 회전 가중치 지정 | exec: exec, target: object, node: string, goal: string, value: float | then: exec | hb::AnimationGraph::SetIKEffectorRotationWeight | 공통 C++ + VM |
| animGraphIKRootSettings | Set IKRoot Settings / 다중 IK 루트 설정 | exec: exec, target: object, node: string, mode: string, pull: float, maxDistance: float | then: exec | hb::AnimationGraph::SetIKRootSettings | 공통 C++ + VM |
| animGraphIKStretchSettings | Set IKStretch Settings / 다중 IK 늘이기 설정 | exec: exec, target: object, node: string, enabled: bool, maximum: float | then: exec | hb::AnimationGraph::SetIKStretchSettings | 공통 C++ + VM |
| animGraphIKEffectorError | Get IKEffector Error / 다중 IK 목표 오차 | target: object, node: string, goal: string | return: float | hb::AnimationGraph::GetIKEffectorError | 공통 C++ + VM |
| animGraphIKTip | Get IKTip Position / IK 끝 뼈 위치 | target: object, node: string | return: vec3 | hb::AnimationGraph::GetIKTipPosition | 공통 C++ + VM |
| animGraphIKError | Get IKError / IK 목표 거리 | target: object, node: string | return: float | hb::AnimationGraph::GetIKError | 공통 C++ + VM |
| animGraphRootMode | Set Root Motion Mode / 루트 모션 모드 지정 | exec: exec, target: object, mode: string | then: exec | hb::AnimationGraph::SetRootMotionMode | 공통 C++ + VM |
| animGraphRootPosition | Get Root Motion Position / 루트 모션 이동량 | target: object | return: vec3 | hb::AnimationGraph::GetRootMotionPosition | 공통 C++ + VM |
| animGraphRootRotation | Get Root Motion Rotation / 루트 모션 회전량 | target: object | return: vec3 | hb::AnimationGraph::GetRootMotionRotation | 공통 C++ + VM |
| animGraphPlay | Play / 애니메이션 그래프 재생 | exec: exec, target: object, asset: string | then: exec | hb::AnimationGraph::Play | 공통 C++ + VM |
| animGraphStop | Stop / 애니메이션 그래프 정지 | exec: exec, target: object | then: exec | hb::AnimationGraph::Stop | 공통 C++ + VM |
| animGraphPause | Pause / 애니메이션 그래프 일시 정지 | exec: exec, target: object, paused: bool | then: exec | hb::AnimationGraph::Pause | 공통 C++ + VM |
| animGraphSetFloat | Set Float / 애니메이션 실수 파라미터 지정 | exec: exec, target: object, key: string, value: float | then: exec | hb::AnimationGraph::SetFloat | 공통 C++ + VM |
| animGraphSetBool | Set Bool / 애니메이션 불리언 파라미터 지정 | exec: exec, target: object, key: string, value: bool | then: exec | hb::AnimationGraph::SetBool | 공통 C++ + VM |
| animGraphGetFloat | Get Float / 애니메이션 실수 파라미터 조회 | target: object, key: string | return: float | hb::AnimationGraph::GetFloat | 공통 C++ + VM |
| animGraphGetBool | Get Bool / 애니메이션 불리언 파라미터 조회 | target: object, key: string | return: bool | hb::AnimationGraph::GetBool | 공통 C++ + VM |
| animGraphSetInt | Set Integer / 애니메이션 정수 파라미터 지정 | exec: exec, target: object, key: string, value: int | then: exec | hb::AnimationGraph::SetInteger | 공통 C++ + VM |
| animGraphGetInt | Get Integer / 애니메이션 정수 파라미터 조회 | target: object, key: string | return: int | hb::AnimationGraph::GetInteger | 공통 C++ + VM |
| animGraphSetEnum | Set Enum / 애니메이션 열거형 파라미터 지정 | exec: exec, target: object, key: string, value: int | then: exec | hb::AnimationGraph::SetEnum | 공통 C++ + VM |
| animGraphGetEnum | Get Enum / 애니메이션 열거형 파라미터 조회 | target: object, key: string | return: int | hb::AnimationGraph::GetEnum | 공통 C++ + VM |
| animGraphSetTrigger | Set Trigger / 애니메이션 트리거 지정 | exec: exec, target: object, key: string | then: exec | hb::AnimationGraph::SetTrigger | 공통 C++ + VM |
| animGraphResetTrigger | Reset Trigger / 애니메이션 트리거 해제 | exec: exec, target: object, key: string | then: exec | hb::AnimationGraph::ResetTrigger | 공통 C++ + VM |

## 애니메이션 상태

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| animGraphCrossFade | Cross Fade / 포즈 상태 전환 | exec: exec, target: object, machine: string, state: string, duration: float, offset: float | then: exec | hb::AnimationGraph::CrossFade | 공통 C++ + VM |
| animGraphState | Get State / 현재 포즈 상태 | target: object, machine: string | return: string | hb::AnimationGraph::GetState | 공통 C++ + VM |
| animGraphNextState | Get Next State / 다음 포즈 상태 | target: object, machine: string | return: string | hb::AnimationGraph::GetNextState | 공통 C++ + VM |
| animGraphStateTime | Get State Time / 포즈 상태 경과 시간 | target: object, machine: string | return: float | hb::AnimationGraph::GetStateTime | 공통 C++ + VM |
| animGraphNormalizedTime | Get Normalized Time / 포즈 상태 정규화 시간 | target: object, machine: string | return: float | hb::AnimationGraph::GetNormalizedTime | 공통 C++ + VM |
| animGraphStateWeight | Get State Weight / 포즈 상태 혼합 가중치 | target: object, machine: string, state: string | return: float | hb::AnimationGraph::GetStateWeight | 공통 C++ + VM |
| animGraphTransitioning | Is Transitioning / 포즈 전환 중인지 | target: object, machine: string | return: bool | hb::AnimationGraph::IsTransitioning | 공통 C++ + VM |
| animGraphTransitionProgress | Get Transition Progress / 포즈 전환 진행률 | target: object, machine: string | return: float | hb::AnimationGraph::GetTransitionProgress | 공통 C++ + VM |

## 애니메이션 동기화

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| animGraphSyncLeader | Get Sync Leader / 동기화 리더 클립 | target: object, group: string | return: string | hb::AnimationGraph::GetSyncLeader | 공통 C++ + VM |
| animGraphSyncPhase | Get Sync Phase / 동기화 재생 비율 | target: object, group: string | return: float | hb::AnimationGraph::GetSyncPhase | 공통 C++ + VM |
| animGraphSyncMode | Get Sync Mode / 동기화 길이·마커 방식 | target: object, group: string | return: string | hb::AnimationGraph::GetSyncMode | 공통 C++ + VM |

## 2D 뼈 변형

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| skinSetPosition | Set Bone Position / 2D 뼈 위치 지정 | exec: exec, target: object, bone: string, value: vec2 | then: exec | hb::SpriteSkin::SetBonePosition | 공통 C++ + VM |
| skinGetPosition | Get Bone Position / 2D 뼈 위치 조회 | target: object, bone: string | return: vec2 | hb::SpriteSkin::GetBonePosition | 공통 C++ + VM |
| skinSetRotation | Set Bone Rotation / 2D 뼈 회전 지정 | exec: exec, target: object, bone: string, value: float | then: exec | hb::SpriteSkin::SetBoneRotation | 공통 C++ + VM |
| skinGetRotation | Get Bone Rotation / 2D 뼈 회전 조회 | target: object, bone: string | return: float | hb::SpriteSkin::GetBoneRotation | 공통 C++ + VM |
| skinSetScale | Set Bone Scale / 2D 뼈 크기 지정 | exec: exec, target: object, bone: string, value: vec2 | then: exec | hb::SpriteSkin::SetBoneScale | 공통 C++ + VM |
| skinGetScale | Get Bone Scale / 2D 뼈 크기 조회 | target: object, bone: string | return: vec2 | hb::SpriteSkin::GetBoneScale | 공통 C++ + VM |
| skinReset | Reset Bind Pose / 2D 바인드 포즈 복원 | exec: exec, target: object | then: exec | hb::SpriteSkin::ResetBindPose | 공통 C++ + VM |

## 2D IK

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| ik2dSetTarget | Set Target / 2D IK 목표 위치 지정 | exec: exec, target: object, solver: string, value: vec2 | then: exec | hb::IK2D::SetTarget | 공통 C++ + VM |
| ik2dGetTarget | Get Target / 2D IK 목표 위치 조회 | target: object, solver: string | return: vec2 | hb::IK2D::GetTarget | 공통 C++ + VM |
| ik2dSetRotation | Set Target Rotation / 2D IK 목표 회전 지정 | exec: exec, target: object, solver: string, value: float | then: exec | hb::IK2D::SetTargetRotation | 공통 C++ + VM |
| ik2dGetRotation | Get Target Rotation / 2D IK 목표 회전 조회 | target: object, solver: string | return: float | hb::IK2D::GetTargetRotation | 공통 C++ + VM |
| ik2dBindTarget | Set Target Actor / 2D IK 목표 오브젝트 지정 | exec: exec, target: object, solver: string, actor: object, offset: vec2 | then: exec | hb::IK2D::SetTargetActor | 공통 C++ + VM |
| ik2dClearTarget | Clear Target Actor / 2D IK 목표 오브젝트 해제 | exec: exec, target: object, solver: string | then: exec | hb::IK2D::ClearTargetActor | 공통 C++ + VM |
| ik2dSetWeight | Set Weight / 2D IK 솔버 가중치 지정 | exec: exec, target: object, solver: string, value: float | then: exec | hb::IK2D::SetWeight | 공통 C++ + VM |
| ik2dGetWeight | Get Weight / 2D IK 솔버 가중치 조회 | target: object, solver: string | return: float | hb::IK2D::GetWeight | 공통 C++ + VM |
| ik2dSetEnabled | Set Enabled / 2D IK 솔버 활성화 | exec: exec, target: object, solver: string, value: bool | then: exec | hb::IK2D::SetEnabled | 공통 C++ + VM |
| ik2dIsEnabled | Is Enabled / 2D IK 솔버 활성화 조회 | target: object, solver: string | return: bool | hb::IK2D::IsEnabled | 공통 C++ + VM |
| ik2dSetMasterWeight | Set Master Weight / 2D IK 전체 가중치 지정 | exec: exec, target: object, value: float | then: exec | hb::IK2D::SetMasterWeight | 공통 C++ + VM |
| ik2dGetMasterWeight | Get Master Weight / 2D IK 전체 가중치 조회 | target: object | return: float | hb::IK2D::GetMasterWeight | 공통 C++ + VM |
| ik2dSetRotationLimit | Set Rotation Limit / 2D IK 관절 회전 제한 지정 | exec: exec, target: object, solver: string, bone: string, minimum: float, maximum: float | then: exec | hb::IK2D::SetRotationLimit | 공통 C++ + VM |
| ik2dClearRotationLimit | Clear Rotation Limit / 2D IK 관절 회전 제한 해제 | exec: exec, target: object, solver: string, bone: string | then: exec | hb::IK2D::ClearRotationLimit | 공통 C++ + VM |

## 몽타주

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| playMontage | Play / 몽타주 재생 | exec: exec, target: object, asset: string, section: string | then: exec | hb::Montage::Play | 공통 C++ + VM |
| montageStop | Stop / 몽타주 정지 | exec: exec, target: object, blendTime: float | then: exec | hb::Montage::Stop | 공통 C++ + VM |
| montagePause | Pause / 몽타주 일시 정지 | exec: exec, target: object, paused: bool | then: exec | hb::Montage::Pause | 공통 C++ + VM |
| montageJump | Jump To Section / 몽타주 섹션 이동 | exec: exec, target: object, section: string | then: exec | hb::Montage::JumpToSection | 공통 C++ + VM |
| montageNext | Set Next Section / 다음 몽타주 섹션 지정 | exec: exec, target: object, section: string, next: string | then: exec | hb::Montage::SetNextSection | 공통 C++ + VM |
| montagePosition | Get Position / 몽타주 재생 위치 | target: object | return: float | hb::Montage::GetPosition | 공통 C++ + VM |
| montageSeek | Seek / 몽타주 재생 위치 지정 | exec: exec, target: object, time: float | then: exec | hb::Montage::Seek | 공통 C++ + VM |
| montageStopGroup | Stop Group / 몽타주 그룹 정지 | exec: exec, target: object, group: string, blendTime: float | then: exec | hb::Montage::StopGroup | 공통 C++ + VM |
| montagePauseGroup | Pause Group / 몽타주 그룹 일시 정지 | exec: exec, target: object, group: string, paused: bool | then: exec | hb::Montage::PauseGroup | 공통 C++ + VM |
| montageSeekGroup | Seek Group / 몽타주 그룹 위치 지정 | exec: exec, target: object, group: string, time: float | then: exec | hb::Montage::SeekGroup | 공통 C++ + VM |
| montagePositionGroup | Get Group Position / 몽타주 그룹 재생 위치 | target: object, group: string | return: float | hb::Montage::GetGroupPosition | 공통 C++ + VM |
| montageWeightGroup | Get Group Weight / 몽타주 그룹 가중치 | target: object, group: string | return: float | hb::Montage::GetGroupWeight | 공통 C++ + VM |
| montagePlayingGroup | Is Group Playing / 몽타주 그룹 재생 중 | target: object, group: string | return: bool | hb::Montage::IsGroupPlaying | 공통 C++ + VM |

## 애니메이션 최적화

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| animationBudgetSet | Set Budget / 애니메이션 포즈 예산 지정 | exec: exec, target: object, budgetMS: float | then: exec | hb::AnimationBudget::SetBudget | 공통 C++ + VM |
| animationBudgetEnable | Set Enabled / 애니메이션 포즈 예산 사용 | exec: exec, target: object, enabled: bool | then: exec | hb::AnimationBudget::SetEnabled | 공통 C++ + VM |
| animationBudgetObserved | Get Observed MS / 관측 애니메이션 갱신 시간 | target: object | return: float | hb::AnimationBudget::GetObservedMS | 공통 C++ + VM |
| animationBudgetThrottled | Get Throttled Count / 생략한 시각 포즈 수 | target: object | return: int | hb::AnimationBudget::GetThrottledCount | 공통 C++ + VM |

## 시퀀스

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| sequenceSetWeight | Set Weight / 시퀀스 가중치 설정 | exec: exec, target: object, weight: float | then: exec | hb::LevelSequence::SetWeight | 공통 C++ + VM |
| sequenceWeight | Get Weight / 시퀀스 가중치 | target: object | return: float | hb::LevelSequence::GetWeight | 공통 C++ + VM |
| sequenceSetBlendMode | Set Blend Mode / 시퀀스 혼합 방식 설정 | exec: exec, target: object, mode: string | then: exec | hb::LevelSequence::SetBlendMode | 공통 C++ + VM |
| sequenceBlendMode | Get Blend Mode / 시퀀스 혼합 방식 | target: object | return: string | hb::LevelSequence::GetBlendMode | 공통 C++ + VM |
| sequenceSetPriority | Set Priority / 시퀀스 우선순위 설정 | exec: exec, target: object, priority: int | then: exec | hb::LevelSequence::SetPriority | 공통 C++ + VM |
| sequencePriority | Get Priority / 시퀀스 우선순위 | target: object | return: int | hb::LevelSequence::GetPriority | 공통 C++ + VM |
| playSequence | Play / 레벨 시퀀스 재생 | exec: exec, target: object, asset: string | then: exec | hb::LevelSequence::Play | 공통 C++ + VM |
| sequenceStop | Stop / 레벨 시퀀스 정지 | exec: exec, target: object | then: exec | hb::LevelSequence::Stop | 공통 C++ + VM |
| sequencePause | Pause / 레벨 시퀀스 일시 정지 | exec: exec, target: object, paused: bool | then: exec | hb::LevelSequence::Pause | 공통 C++ + VM |
| sequenceSeek | Seek / 레벨 시퀀스 시간 이동 | exec: exec, target: object, time: float | then: exec | hb::LevelSequence::Seek | 공통 C++ + VM |
| sequencePosition | Get Position / 레벨 시퀀스 재생 위치 | target: object | return: float | hb::LevelSequence::GetPosition | 공통 C++ + VM |
| sequenceSetClockSource | Set Clock Source / 시퀀스 시간 기준 설정 | exec: exec, target: object, source: string | then: exec | hb::LevelSequence::SetClockSource | 공통 C++ + VM |
| sequenceClockSource | Get Clock Source / 시퀀스 시간 기준 | target: object | return: string | hb::LevelSequence::GetClockSource | 공통 C++ + VM |
| sequenceAdvance | Advance / 시퀀스 수동 진행 | exec: exec, target: object, delta: float | then: exec | hb::LevelSequence::Advance | 공통 C++ + VM |
| sequenceEvaluate | Evaluate / 시퀀스 현재 시간 평가 | exec: exec, target: object | then: exec | hb::LevelSequence::Evaluate | 공통 C++ + VM |
| sequenceSetSecondsPerFrame | Set Seconds Per Frame / 시퀀스 프레임 유지 시간 설정 | exec: exec, target: object, seconds: float | then: exec | hb::LevelSequence::SetSecondsPerFrame | 공통 C++ + VM |
| sequenceSecondsPerFrame | Get Seconds Per Frame / 시퀀스 프레임 유지 시간 | target: object | return: float | hb::LevelSequence::GetSecondsPerFrame | 공통 C++ + VM |
| sequenceSetExternalTime | Set External Time / 시퀀스 외부 시간 공급 | exec: exec, target: object, seconds: float | then: exec | hb::LevelSequence::SetExternalTime | 공통 C++ + VM |
| sequenceSetExternalFrame | Set External Frame / 시퀀스 외부 프레임 공급 | exec: exec, target: object, frame: int, numerator: int, denominator: int | then: exec | hb::LevelSequence::SetExternalFrame | 공통 C++ + VM |
| sequenceResetExternalTime | Reset External Time / 시퀀스 외부 시간 초기화 | exec: exec, target: object | then: exec | hb::LevelSequence::ResetExternalTime | 공통 C++ + VM |
| sequenceExternalTime | Get External Time / 시퀀스 외부 시간 | target: object | return: float | hb::LevelSequence::GetExternalTime | 공통 C++ + VM |
| sequenceHasExternalTime | Has External Time / 시퀀스 외부 시간 동기화 | target: object | return: bool | hb::LevelSequence::HasExternalTime | 공통 C++ + VM |
| sequenceSeekFrame | Seek Frame / 시퀀스 프레임 이동 | exec: exec, target: object, frame: int | then: exec | hb::LevelSequence::SeekFrame | 공통 C++ + VM |
| sequenceFrame | Get Frame / 시퀀스 현재 프레임 | target: object | return: int | hb::LevelSequence::GetFrame | 공통 C++ + VM |
| sequenceFrameRateNumerator | Get Frame Rate Numerator / 시퀀스 프레임률 분자 | target: object | return: int | hb::LevelSequence::GetFrameRateNumerator | 공통 C++ + VM |
| sequenceFrameRateDenominator | Get Frame Rate Denominator / 시퀀스 프레임률 분모 | target: object | return: int | hb::LevelSequence::GetFrameRateDenominator | 공통 C++ + VM |

## AI 내비게이션

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| navigationMove | Move To / 경로를 따라 이동 | exec: exec, target: object, destination: vec3 | then: exec | hb::Navigation::MoveTo | 공통 C++ + VM |
| navigationStop | Stop / 경로 이동 정지 | exec: exec, target: object | then: exec | hb::Navigation::Stop | 공통 C++ + VM |
| navigationStatus | Get Status / 경로 이동 상태 | target: object | return: string | hb::Navigation::GetStatus | 공통 C++ + VM |
| navigationPath | Get Path / 이동 경로 가져오기 | target: object | return: vec3[] | hb::Navigation::GetPath | 공통 C++ + VM |
| navigationAvoidance | Configure Avoidance / 군중 회피 설정 | exec: exec, target: object, mode: string, horizon: float, neighborDistance: float, maxNeighbors: int, priority: int | then: exec | hb::Navigation::ConfigureAvoidance | 공통 C++ + VM |
| navigationVelocity | Get Steering Velocity / 회피 이동 속도 | target: object | return: vec3 | hb::Navigation::GetSteeringVelocity | 공통 C++ + VM |
| navigationPreferred | Get Preferred Velocity / 희망 이동 속도 | target: object | return: vec3 | hb::Navigation::GetPreferredVelocity | 공통 C++ + VM |

## AI 감지

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| perceptionTargets | Get Targets / 감지한 오브젝트 | target: object | return: object[] | hb::Perception::GetTargets | 공통 C++ + VM |
| perceptionForget | Forget / 감지 기억 비우기 | exec: exec, target: object | then: exec | hb::Perception::Forget | 공통 C++ + VM |
| reportNoise | Report Noise / 소리 자극 알림 | exec: exec, target: object, position: vec3, loudness: float, radius: float, tag: string | then: exec | hb::Perception::ReportNoise | 공통 C++ + VM |

## 파티클

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| particlePlay | Play / 파티클 재생 | exec: exec, target: object | then: exec | hb::Particles::Play | 공통 C++ + VM |
| particleStop | Stop / 파티클 정지 | exec: exec, target: object, clear: bool | then: exec | hb::Particles::Stop | 공통 C++ + VM |
| particlePause | Pause / 파티클 일시정지 | exec: exec, target: object, paused: bool | then: exec | hb::Particles::Pause | 공통 C++ + VM |
| particleEmit | Emit / 파티클 방출 | exec: exec, target: object, count: int | then: exec | hb::Particles::Emit | 공통 C++ + VM |
| particleCount | Get Count / 파티클 개수 | target: object | return: int | hb::Particles::GetCount | 공통 C++ + VM |
| particleComponentPlay | Play Component / 컴포넌트 파티클 재생 | exec: exec, target: object, component: string | then: exec | hb::Particles::PlayComponent | 공통 C++ + VM |
| particleComponentStop | Stop Component / 컴포넌트 파티클 정지 | exec: exec, target: object, component: string, clear: bool | then: exec | hb::Particles::StopComponent | 공통 C++ + VM |
| particleComponentPause | Pause Component / 컴포넌트 파티클 일시정지 | exec: exec, target: object, component: string, paused: bool | then: exec | hb::Particles::PauseComponent | 공통 C++ + VM |
| particleComponentEmit | Emit Component / 컴포넌트 파티클 방출 | exec: exec, target: object, component: string, count: int | then: exec | hb::Particles::EmitComponent | 공통 C++ + VM |
| particleComponentCount | Get Component Count / 컴포넌트 파티클 개수 | target: object, component: string | return: int | hb::Particles::GetComponentCount | 공통 C++ + VM |

## 능력|속성

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| attributeDefine | Define Attribute / 속성 등록 | exec: exec, target: object, attribute: string, value: float, min: float, max: float | then: exec | hb::Abilities::DefineAttribute | 공통 C++ + VM |
| attributeSet | Set Attribute / 속성 기본값 지정 | exec: exec, target: object, attribute: string, value: float | then: exec | hb::Abilities::SetAttribute | 공통 C++ + VM |
| attributeGet | Get Attribute / 속성 현재값 | target: object, attribute: string | return: float | hb::Abilities::GetAttribute | 공통 C++ + VM |

## 능력|세트

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| abilitySetApply | Apply Set / 능력 세트 재적용 | exec: exec, target: object, asset: string, preserveBase: bool, retainEffects: bool | then: exec | hb::Abilities::ApplySet | 공통 C++ + VM |

## 능력

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| abilityGrant | Grant / 능력 부여 | exec: exec, target: object, asset: string | then: exec | hb::Abilities::Grant | 공통 C++ + VM |
| abilityActivate | Activate / 능력 활성화 | exec: exec, target: object, asset: string | then: exec | hb::Abilities::Activate | 공통 C++ + VM |
| abilityCancel | Cancel / 능력 취소 | exec: exec, target: object, asset: string | then: exec | hb::Abilities::Cancel | 공통 C++ + VM |
| abilityRemove | Remove / 능력 제거 | exec: exec, target: object, asset: string | then: exec | hb::Abilities::Remove | 공통 C++ + VM |
| abilityCooldown | Cooldown / 능력 쿨다운 | target: object, asset: string | return: float | hb::Abilities::Cooldown | 공통 C++ + VM |
| abilityActive | Is Active / 능력 활성 상태 | target: object, asset: string | return: bool | hb::Abilities::IsActive | 공통 C++ + VM |

## 능력|효과

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| effectApply | Apply Effect / 게임플레이 효과 적용 | exec: exec, target: object, asset: string | then: exec | hb::Abilities::ApplyEffect | 공통 C++ + VM |
| effectApplyLevel | Apply Effect At Level / 레벨로 효과 적용 | exec: exec, target: object, asset: string, level: float | then: exec | hb::Abilities::ApplyEffectAtLevel | 공통 C++ + VM |
| effectApplySpec | Apply Effect Spec / 출처와 인자로 효과 적용 | exec: exec, target: object, asset: string, source: object, level: float, parameters: string, instigator: object, causer: object | then: exec | hb::Abilities::ApplyEffectSpec | 공통 C++ + VM |
| effectSetParameter | Set Effect Parameter / 활성 효과 호출 인자 지정 | exec: exec, target: object, handle: string, name: string, value: float | then: exec | hb::Abilities::SetEffectParameter | 공통 C++ + VM |
| effectSetLevel | Set Effect Level / 활성 효과 레벨 지정 | exec: exec, target: object, handle: string, level: float | then: exec | hb::Abilities::SetEffectLevel | 공통 C++ + VM |
| effectGetLevel | Get Effect Level / 활성 효과 레벨 | target: object, handle: string | return: float | hb::Abilities::GetEffectLevel | 공통 C++ + VM |
| effectFind | Find Effect Handle / 효과 핸들 찾기 | target: object, asset: string, index: int | return: string | hb::Abilities::FindEffectHandle | 공통 C++ + VM |
| effectRemove | Remove Effect / 게임플레이 효과 제거 | exec: exec, target: object, handle: string | then: exec | hb::Abilities::RemoveEffect | 공통 C++ + VM |
| effectList | Effects / 효과 핸들 목록 | target: object | return: string | hb::Abilities::Effects | 공통 C++ + VM |

## AI|EQS

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| eqsRun | Run / 환경 질의 실행 | exec: exec, target: object, asset: string, context: object | then: exec | hb::EnvironmentQuery::Run | 공통 C++ + VM |
| eqsResults | Results / 환경 질의 결과 | target: object | return: string | hb::EnvironmentQuery::Results | 공통 C++ + VM |
| eqsRunBatch | Run Batch / 환경 질의 묶음 실행 | exec: exec, target: object, assets: string[], context: object, debug: bool | then: exec | hb::EnvironmentQuery::RunBatch | 공통 C++ + VM |
| eqsBatchResults | Batch Results / 환경 질의 묶음 결과 | target: object | return: string | hb::EnvironmentQuery::BatchResults | 공통 C++ + VM |
| eqsCancelBatch | Cancel Batch / 환경 질의 묶음 취소 | exec: exec, target: object | then: exec | hb::EnvironmentQuery::CancelBatch | 공통 C++ + VM |

## 게임플레이 태그

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| tagAdd | Add / 게임플레이 태그 추가 | exec: exec, target: object, tag: string | then: exec | hb::Tags::Add | 공통 C++ + VM |
| tagRemove | Remove / 게임플레이 태그 제거 | exec: exec, target: object, tag: string | then: exec | hb::Tags::Remove | 공통 C++ + VM |
| tagGet | Get / 게임플레이 태그 목록 | target: object | return: string[] | hb::Tags::Get | 공통 C++ + VM |
| tagHas | Has / 게임플레이 태그 확인 | target: object, tag: string, exact: bool | return: bool | hb::Tags::Has | 공통 C++ + VM |
| tagAny | Has Any / 하나 이상의 태그 확인 | target: object, tags: string[], exact: bool | return: bool | hb::Tags::HasAny | 공통 C++ + VM |
| tagAll | Has All / 모든 태그 확인 | target: object, tags: string[], exact: bool | return: bool | hb::Tags::HasAll | 공통 C++ + VM |
| tagQuery | Matches Query / 태그 조건 쿼리 | target: object, query: string | return: bool | hb::Tags::MatchesQuery | 공통 C++ + VM |

## 월드 스트리밍

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| levelLoad | Load / 추가 레벨 불러오기 | exec: exec, scene: string, instance: string, transform: transform | then: exec | hb::Levels::Load | 공통 C++ + VM |
| levelUnload | Unload / 추가 레벨 내리기 | exec: exec, instance: string | then: exec | hb::Levels::Unload | 공통 C++ + VM |
| levelLoaded | Is Loaded / 추가 레벨 로드됨 | instance: string | return: bool | hb::Levels::IsLoaded | 공통 C++ + VM |
| levelActor | Get Actor / 추가 레벨 액터 | instance: string, localId: string | return: object | hb::Levels::GetActor | 공통 C++ + VM |
| levelInstances | Get Instances / 불러온 레벨 목록 | — | return: string[] | hb::Levels::GetInstances | 공통 C++ + VM |
| levelVisible | Set Visible / 추가 레벨 표시 | exec: exec, instance: string, visible: bool | then: exec | hb::Levels::SetVisible | 공통 C++ + VM |

## 오브젝트|Tick

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| sceneSetTickEnabled | Set Tick Enabled / 액터 Tick 활성화 설정 | exec: exec, target: object, enabled: bool | then: exec | hb::Scene::SetTickEnabled | 공통 C++ + VM |
| sceneTickEnabled | Is Tick Enabled / 액터 Tick 활성화 | target: object | return: bool | hb::Scene::IsTickEnabled | 공통 C++ + VM |
| sceneSetTickInterval | Set Tick Interval / 액터 Tick 간격 설정 | exec: exec, target: object, seconds: float | then: exec | hb::Scene::SetTickInterval | 공통 C++ + VM |
| sceneTickInterval | Get Tick Interval / 액터 Tick 간격 | target: object | return: float | hb::Scene::GetTickInterval | 공통 C++ + VM |

## 구조체

| ID | 영어 / 한글 | 입력 핀 | 출력 핀 | C++ | 실행 범위 |
| --- | --- | --- | --- | --- | --- |
| makeStruct | Make Struct / 구조체 만들기 | position: vec3, rotation: vec3, scale: vec3 | return: transform | — | VM / 브라우저 서비스 |
| breakStruct | Break Struct / 구조체 풀기 | value: transform | position: vec3, rotation: vec3, scale: vec3 | — | VM / 브라우저 서비스 |
| setMembers | Set Members in Struct / 구조체 멤버 설정 | exec: exec, value: transform | then: exec, value: transform | — | VM / 브라우저 서비스 |
