# 여러 카메라 출력과 편집기 미리보기

Camera 컴포넌트의 **화면에 함께 표시**를 켜고 **화면 영역**을 지정해요. 두 카메라를 왼쪽/오른쪽 절반으로 지정하면 분할 화면이에요. 주 카메라를 전체, 보조 카메라를 오른쪽 아래 보조 화면으로 지정하면 작은 보조 화면이에요. 큰 **겹침 순서**가 나중에 표시돼요. 같은 순서에서는 주 카메라를 먼저 표시해요.

직접 지정은 왼쪽/위쪽/너비/높이를 0–1 비율로 저장해요. 경계 밖 부분은 화면 안으로 자르고, 실제 출력 픽셀 경계에서 반올림해요. 화면을 늘려도 비율을 유지해요. 투영/렌즈/추적/직교 픽셀 맞춤은 각 카메라 속성을 사용해요. 클릭과 조준 광선은 가장 위에 표시된 카메라 영역을 따라가고, 픽셀 맞춤의 검은 여백에는 광선이 생기지 않아요. HUD는 게임 화면 전체에 한 번 표시해요.

함께 표시를 사용하지 않으면 기존 게임 카메라의 main/priority 선택을 유지해요. 시퀀스 카메라 지정은 주 시점을 바꾸고 다른 출력 카메라는 유지해요. 카메라 수를 2개/3개로 고정하지 않아요. 카메라가 늘면 장면을 각 시점으로 그리는 비용과 켠 후처리의 이력이 추가돼요.

## 편집기

각 뷰포트의 **미리보기 카메라** 목록에서 볼 카메라를 고르세요. 자유 시점으로 돌아오려면 같은 목록의 **자유 시점**을 고르세요. 카메라를 선택하고 뷰포트 메뉴의 **선택 카메라 미리보기 열기**를 누르면 해당 카메라를 보는 추가 뷰포트가 열려요. 추가 뷰포트는 기존 도킹/분리 창 흐름을 사용해요. 두 뷰포트에서 서로 다른 카메라를 동시에 볼 수 있어요.

미리보기는 카메라의 월드 위치와 렌즈를 따라가며 게임의 화면 분할 설정을 다시 펼치지 않아요. 자유 시점 이동은 카메라 미리보기 동안 적용하지 않아요. 렌즈는 선택한 Camera 컴포넌트의 속성에서 편집해요. 주 뷰포트의 카메라 선택은 기존 뷰포트 환경설정과 함께 보존돼요.

## 공용 제작 계약

Camera properties: screenOutput(bool), screenRegion(full/left/right/top/bottom/topRight/bottomRight/custom), screenOrder(number), screenX/screenY/screenWidth/screenHeight(number). 기존 main/priority와 별도예요. 블루프린트 컴포넌트 속성과 일반 컴포넌트 설정 노드, C++ 공용 Components API가 같은 검증을 거쳐요.

C++ 예시(카메라 Actor 포인터가 camera, 컴포넌트 ID가 CameraComponent인 경우):

    hb::Components::SetBool(camera, "CameraComponent", "screenOutput", true);
    hb::Components::SetString(camera, "CameraComponent", "screenRegion", "right");
    hb::Components::SetFloat(camera, "CameraComponent", "screenOrder", 1);

## 렌더 레이어·겹쳐 그리기·다각형 영역 (2026-11-24)

유니티의 레이어·카메라 Culling Mask·Overlay 카메라 스택과 같은 흐름이에요.

- **렌더 레이어**: Transform 컴포넌트의 renderLayer(0–31, 기본 0). 이름은 프로젝트 설정의 충돌 레이어 이름을 같이 보여 줘요. 그 오브젝트의 메시·스프라이트·선·점·파티클에만 적용되고 자식 오브젝트는 자기 값을 써요.
- **그릴 레이어**: Camera의 cullingMask(32비트 마스크, 기본 4294967295 = 전부). 레이어 n은 비트 1<<n이에요. 예: 레이어 5만 = 32, 레이어 5만 빼기 = 4294967263. 화면 출력이 아닌 단일 게임 카메라에도 적용돼요. 조명·그림자 계산 대상은 그대로예요.
- **겹쳐 그리기**: Camera의 overlay(bool, 화면에 함께 표시일 때). 앞 카메라들이 그린 화면을 지우지 않고 그 위에 그려요. 겹쳐 그리기 카메라는 일반 카메라 뒤(같은 종류끼리는 겹침 순서)로 정렬되고 후처리를 적용하지 않아요. HUD 레이어만 그리는 카메라를 맨 위에 두는 용도예요.
- **다각형 영역**: screenRegion = polygon, screenPolygon = [[x,y],...] 3–8점(0–1, 왼쪽 위 원점, 볼록, 시계·반시계 모두). 카메라는 다각형을 감싸는 사각형 비율로 투영하고 다각형 안만 보여요. 비어 있거나 잘못된 다각형은 저장 검증에서 막고, 비어 있으면 전체 화면이에요.
- **후처리**: 화면 출력 카메라마다 자기 위치 기준의 후처리 볼륨(색 보정·블룸·TAA 등)과 이력을 따로 써요(겹쳐 그리기 카메라 제외).

C++:

    hb::Components::Set(hud, "Camera", "cullingMask", hb::Json(1u<<5));
    hb::Components::SetBool(hud, "Camera", "overlay", true);
    hb::Components::SetString(view, "Camera", "screenRegion", "polygon");
    hb::Components::Set(view, "Camera", "screenPolygon", hb::Json::array({{0,0},{.592,0},{.195,1},{0,1}}));
    hb::Components::Set(sprite, "Transform", "renderLayer", hb::Json(5));

cullingMask는 2^24보다 클 수 있어 SetFloat 대신 Set(Json)을 써요. DirectX(D3D12·D3D11)는 다각형 안만 합성 텍스처에 옮기고, 레이어 밖 그리기는 기록을 지우지 않아 다른 카메라가 그대로 다시 써요. 브라우저(WebGL/WebGPU) 미리보기는 레이어만 따르고 겹쳐 그리기를 따르고, 다각형은 감싸는 사각형으로 그려요.

## 소유자와 검증

선택/정규화/입력: game-camera.js, runtime-input.js. 공용 출력: camera-view-rendering.js, scene-rendering.js. 네이티브 명령 묶음/후처리 이력: native-scene-renderer.js. GPU 합성/한 번 Present: SceneRender.hpp, SceneRenderBridge.hpp. 편집기: app.js, viewport-presentation.js. 단일 카메라에서는 추가 합성 텍스처를 만들지 않아요. 다중 출력은 한 DirectX 장치와 장면 자원을 공유하고, 합성은 GPU 복사로 처리해요. 카메라 삭제/출력 해제/크기 변경 시 관련 상태와 합성 자원을 정리해요.

ENGINE_WORK_3438.json에 DirectX 실제 픽셀/혼합 투영/여백/5카메라/크기 변경/TAA 이력/Present/해제, WebGL 1.5배 출력/후처리·독립 미리보기·툴바, WebGPU 실제 출력 근거가 있어요. 전체 편집기 셸은 보호된 player.js 실행 금지 때문에 로드하지 않았고, 편집기 공용 함수와 실제 툴바를 격리 페이지에서 검사했어요. 장치별 성능이나 모든 고급 후처리 조합의 품질 인증을 뜻하지 않아요.
