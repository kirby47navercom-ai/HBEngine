#pragma once
// English editor UI (보기 > 언어): exact Korean → English lookups for menus, toolbar chips, panel titles, search boxes and
// Details structure. Anything not in the table stays Korean. Applied at the next editor start.
#include <string>
#include <unordered_map>
#include <windows.h>

namespace hb::editor_english {
inline bool& enabled(){static bool on=false;return on;}
inline const std::unordered_map<std::wstring,std::wstring>& table(){
    static const std::unordered_map<std::wstring,std::wstring> words{
        // menu bar
        {L"파일",L"File"},{L"편집",L"Edit"},{L"장면",L"Scene"},{L"보기",L"View"},{L"빌드",L"Build"},{L"도움말",L"Help"},
        {L"군중",L"Crowd"},{L"군중 행동",L"Crowd Behavior"},{L"인원",L"Members"},{L"영역 크기 (m)",L"Area Size (m)"},{L"차량 수 (거리)",L"Cars (Street)"},{L"걸음 빠르기",L"Pace"},{L"몸 반지름 (m)",L"Body Radius (m)"},{L"체력",L"Health"},{L"행동",L"Behavior"},{L"경로 오브젝트",L"Path Objects"},{L"경로 너비 (m)",L"Path Width (m)"},{L"차량 모델",L"Vehicle Models"},{L"재질별 색",L"Colors by Material"},{L"묶음",L"Groups"},{L"최대 인원 (0은 자동)",L"Capacity (0 = Auto)"},{L"보이기",L"Visible"},{L"그림자",L"Shadows"},{L"그림자 거리 (m)",L"Shadow Distance (m)"},{L"보이는 거리 (m)",L"View Distance (m)"},{L"세밀함",L"Detail"},{L"바꿀 블루프린트",L"Promote to Blueprint"},{L"바꿀 거리 (m, 0은 끔)",L"Promote Distance (m, 0 = Off)"},{L"동시에 바꿀 수",L"Promoted at Once"},{L"맞으면 바꾸기",L"Promote on Hit"},{L"쓰러질 때 래그돌",L"Ragdoll When Down"},{L"애니메이션",L"Animation"},{L"최소 시간 (초)",L"Min Time (s)"},{L"최대 시간 (초)",L"Max Time (s)"},{L"찾는 거리 (m)",L"Search Distance (m)"},{L"자리 수",L"Places"},{L"멈출 확률",L"Stop Chance"},{L"길거리",L"Street"},{L"광장",L"Plaza"},{L"전쟁터",L"Battlefield"},{L"차도",L"Traffic"},{L"직접 구성",L"Custom"},{L"애니메이션 따르기",L"Follow Animation"},{L"컨트롤 값",L"Control Values"},
        // world map window
        {L"월드 맵",L"World Map"},{L"배치 결과 굽기",L"Bake Placement"},{L"선택 영역 불러오기",L"Load Selected Area"},{L"전체 불러오기",L"Load All"},{L"월드 파티션 켜기",L"Turn On World Partition"},{L"셀",L"Cells"},{L"오브젝트",L"Objects"},
        // distribution settings and publish window
        {L"배포 도구",L"Publish"},{L"만들기",L"Create"},{L"설정 열기",L"Open Settings"},{L"업적",L"Achievements"},{L"통계",L"Statistics"},{L"순위표",L"Leaderboards"},{L"콘텐츠 팩·DLC",L"Content Packs · DLC"},{L"원격 업데이트",L"Remote Updates"},{L"스토어 플랫폼",L"Store Platform"},{L"플랫폼",L"Platform"},{L"로컬 (스토어 없음)",L"Local (No Store)"},{L"서명 없는 팩(모드) 허용",L"Allow Unsigned Packs (Mods)"},
        {L"Steam 앱 ID",L"Steam App ID"},{L"Steam으로만 실행",L"Run Only From Steam"},{L"업데이트 주소",L"Update Address"},{L"공개 키",L"Public Key"},{L"시작할 때 확인",L"Check On Start"},{L"내려받기 제한(KB/s, 0=없음)",L"Download Limit (KB/s, 0 = None)"},{L"새로워진 점",L"What Is New"},{L"달성 전 숨김",L"Hidden Until Unlocked"},{L"연결할 통계",L"Linked Statistic"},{L"목표 값",L"Goal"},{L"최소 게임 버전",L"Minimum Game Version"},{L"최대 게임 버전",L"Maximum Game Version"},{L"시작할 때 연결",L"Mount On Start"},{L"큰 값이 1등",L"Highest First"},{L"작은 값이 1등",L"Lowest First"},{L"정수",L"Integer"},{L"실수",L"Float"},{L"밀리초",L"Milliseconds"},
        {L"업데이트 키",L"Update Key"},{L"업데이트 파일",L"Update Files"},{L"Steam 폴더",L"Steam Folder"},{L"준비됨",L"Ready"},{L"만들지 않음",L"Not Made"},{L"설정 필요",L"Needs Settings"},
        // project tools window
        {L"처음 시작할 때 품질 고르기",L"Pick Quality on First Start"},{L"자동 품질",L"Adaptive Quality"},{L"자동 품질 최저 단계",L"Lowest Adaptive Quality"},{L"목표 FPS",L"Target FPS"},{L"성능 검사",L"Performance Check"},{L"측정 항목",L"Measured"},{L"측정값",L"Value"},{L"예산",L"Budget"},{L"초과",L"Over"},{L"측정",L"Measure"},{L"플레이한 길로 측정",L"Measure Played Path"},{L"다시 읽기",L"Reload"},{L"프레임 시간",L"Frame Time"},{L"CPU",L"CPU"},{L"그리기 호출",L"Draw Calls"},{L"메모리",L"Memory"},{L"그래픽 메모리",L"Video Memory"},{L"불러오기",L"Load Time"},{L"자동 테스트",L"Tests"},{L"플러그인",L"Plugins"},{L"편집기 스크립트",L"Editor Scripts"},{L"결과",L"Result"},{L"시간",L"Time"},{L"상태",L"State"},{L"버전",L"Version"},{L"통과",L"Passed"},{L"실패",L"Failed"},{L"오류",L"Error"},{L"실행 중",L"Running"},{L"완료",L"Done"},{L"취소함",L"Canceled"},
        {L"사용 중",L"Active"},{L"꺼짐",L"Off"},{L"신뢰 필요",L"Needs Trust"},{L"코드 바뀜",L"Code Changed"},{L"모두 실행",L"Run All"},{L"선택 실행",L"Run Selected"},{L"중지",L"Stop"},{L"켜기",L"On"},{L"신뢰…",L"Trust…"},{L"신뢰 해제",L"Remove Trust"},{L"폴더",L"Folder"},{L"실행",L"Run"},{L"코드 신뢰",L"Trust Code"},
        {L"이 코드는 이 PC에서 편집기와 같은 권한으로 실행돼요. 만든 사람을 믿을 때만 신뢰하세요. 신뢰할까요?",L"This code runs on this PC with the same rights as the editor. Trust it only if you trust its author. Trust this code?"},
        // help
        {L"시작하기",L"Getting Started"},{L"단축키 목록",L"Keyboard Shortcuts"},{L"단축키 지정…",L"Assign Shortcut…"},{L"지정한 단축키 모두 지우기",L"Clear Custom Shortcuts"},{L"HBEngine 정보",L"About HBEngine"},
        // file
        {L"프로젝트 열기",L"Open Project"},{L"새 프로젝트",L"New Project"},{L"최근 프로젝트",L"Recent Projects"},{L"최근 프로젝트 없음",L"No Recent Projects"},{L"시작할 때 마지막 프로젝트 열기",L"Open Last Project on Startup"},
        {L"2D 게임플레이",L"2D Gameplay"},{L"3D 게임플레이",L"3D Gameplay"},{L"2D 슈터",L"2D Shooter"},{L"정원",L"Garden"},{L"3D 예제 게임: 하늘 등대",L"3D Sample Game: Sky Lighthouse"},{L"2D 예제 게임: 별 토끼",L"2D Sample Game: Star Rabbit"},
        {L"새 에셋",L"New Asset"},{L"새 에셋…",L"New Asset…"},{L"새 C++ 클래스",L"New C++ Class"},{L"새 C++ 클래스…",L"New C++ Class…"},{L"C++ 클래스로 블루프린트 생성",L"Create Blueprint from C++ Class"},{L"소스를 외부 편집기에서 열기",L"Open Source in External Editor"},
        {L"새 폴더",L"New Folder"},{L"에셋 가져오기",L"Import Asset"},{L"선택한 에셋 이름 바꾸기",L"Rename Selected Asset"},{L"선택한 에셋 삭제 (휴지통)",L"Delete Selected Asset (Recycle Bin)"},{L"선택한 에셋을 다른 폴더로 이동",L"Move Selected Asset to Folder"},
        {L"문서 저장",L"Save"},{L"다른 이름으로 저장…",L"Save As…"},{L"모두 저장",L"Save All"},{L"문서 닫기",L"Close Document"},{L"닫은 탭 다시 열기",L"Reopen Closed Tab"},{L"저장 충돌 복구",L"Recover Save Conflict"},
        // edit
        {L"되돌리기",L"Undo"},{L"다시 적용",L"Redo"},{L"선택한 종류의 노드 추가",L"Add Node of Selected Kind"},{L"애니메이션 전이 편집",L"Edit Animation Transition"},{L"시퀀스 곡선 설정",L"Sequence Curve Settings"},{L"타일맵 붓 설정",L"Tilemap Brush Settings"},
        {L"스프라이트 애니메이션 프레임",L"Sprite Animation Frames"},{L"위젯 앵커 프리셋",L"Widget Anchor Presets"},{L"모바일 조작 추가",L"Add Mobile Controls"},{L"머테리얼 함수 핀 갱신",L"Refresh Material Function Pins"},
        {L"그래프 책갈피 추가",L"Add Graph Bookmark"},{L"그래프 책갈피로 이동",L"Go to Graph Bookmark"},{L"그래프 책갈피 삭제",L"Delete Graph Bookmark"},{L"그래프 책갈피",L"Graph Bookmarks"},{L"책갈피 이름",L"Bookmark Name"},
        {L"블루프린트 변경 비교",L"Compare Blueprint Changes"},{L"다음 변경으로 이동",L"Go to Next Change"},{L"저장된 파일과 비교",L"Compare with Saved File"},{L"마지막 커밋과 비교",L"Compare with Last Commit"},{L"블루프린트 변경",L"Blueprint Changes"},{L"바뀐 곳이 없어요.",L"No changes."},{L"노드",L"Node"},{L"연결",L"Connection"},{L"추가됨",L"Added"},{L"삭제됨",L"Removed"},{L"변경됨",L"Changed"},{L"이동됨",L"Moved"},
        {L"블루프린트 건너뛰기",L"Step Over"},{L"블루프린트 나가기",L"Step Out"},{L"디버그할 오브젝트 선택",L"Choose Debug Object"},{L"디버그할 오브젝트",L"Debug Object"},{L"블루프린트 중단점 · F5 계속, F10 건너뛰기, F11 들어가기, Shift+F11 나가기",L"Blueprint paused · F5 continue, F10 step over, F11 step into, Shift+F11 step out"},
        {L"함수 로컬 변수 추가",L"Add Function Local Variable"},{L"블루프린트 변수 편집",L"Edit Blueprint Variables"},{L"블루프린트 변수",L"Blueprint Variables"},{L"로컬 변수 이름",L"Local Variable Name"},{L"변수 기본값",L"Variable Default Value"},{L"자료형 변경",L"Change Type"},{L"기본값",L"Default Value"},{L"변수 삭제",L"Delete Variable"},
        {L"블루프린트 변수 추가",L"Add Blueprint Variable"},{L"블루프린트 함수 추가",L"Add Blueprint Function"},{L"선택 노드를 함수로 접기",L"Collapse to Function"},{L"선택 노드를 매크로로 접기",L"Collapse to Macro"},{L"함수로 접기",L"Collapse to Function"},{L"매크로로 접기",L"Collapse to Macro"},{L"왼쪽 맞춤",L"Align Left"},{L"위쪽 맞춤",L"Align Top"},{L"가로 같은 간격",L"Distribute Horizontally"},{L"세로 같은 간격",L"Distribute Vertically"},{L"함수 이름",L"Function Name"},{L"매크로 이름",L"Macro Name"},{L"블루프린트 매크로 추가",L"Add Blueprint Macro"},{L"이벤트 디스패처 추가",L"Add Event Dispatcher"},{L"인터페이스 메시지 추가",L"Add Interface Message"},
        {L"디스패처·인터페이스 핀 편집",L"Edit Dispatcher / Interface Pins"},{L"위젯 요소 추가",L"Add Widget Element"},{L"시퀀스 트랙 추가",L"Add Sequence Track"},{L"녹화 프리셋 상속 편집",L"Edit Recording Preset Inheritance"},
        {L"시퀀스에 녹화 프리셋 적용",L"Apply Recording Preset to Sequence"},{L"시퀀스 녹화 설정을 프리셋으로 저장",L"Save Sequence Recording as Preset"},
        // view
        {L"문서 창 분리 / 합치기",L"Detach / Attach Document Window"},{L"문서를 독립 창에 열기",L"Open Document in New Window"},{L"문서를 오른쪽에 열기",L"Open Document to the Right"},{L"문서를 아래에 열기",L"Open Document Below"},
        {L"시퀀스 곡선 그래프 전환",L"Toggle Sequence Curve Graph"},{L"스프라이트 애니메이션 미리보기 재생 / 중지",L"Play / Stop Sprite Animation Preview"},{L"오디오 파형 표시",L"Show Audio Waveform"},{L"오디오 미리듣기 / 중지",L"Preview / Stop Audio"},
        {L"콘텐츠 브라우저 분리 / 합치기",L"Detach / Attach Content Browser"},{L"출력 로그 표시 / 숨기기",L"Show / Hide Output Log"},{L"편집 화면 / 소스 전환",L"Toggle Editor / Source"},{L"상위 폴더",L"Parent Folder"},{L"속성 패널 너비 변경",L"Resize Details Panel"},
        {L"FPS 표시",L"Show FPS"},{L"뷰포트 최대화",L"Maximize Viewport"},{L"뷰포트 스크린샷",L"Viewport Screenshot"},{L"게임 보기 (편집 표시 숨기기)",L"Game View (Hide Editor Overlays)"},{L"게임 보기",L"Game View"},{L"바닥 격자 표시",L"Show Floor Grid"},
        {L"내비게이션 표시",L"Show Navigation"},{L"레벨 스트리밍 범위 표시",L"Show Level Streaming Bounds"},{L"충돌 표시",L"Show Collision"},{L"4분할 뷰포트",L"Quad Viewport"},
        {L"보기 모드: 조명",L"View Mode: Lit"},{L"보기 모드: 조명 없음",L"View Mode: Unlit"},{L"보기 모드: 와이어프레임",L"View Mode: Wireframe"},{L"조명",L"Lit"},{L"조명 없음",L"Unlit"},{L"와이어프레임",L"Wireframe"},
        {L"레이아웃 저장…",L"Save Layout…"},{L"레이아웃 불러오기…",L"Load Layout…"},{L"실행 취소 기록",L"Undo History"},{L"프로파일러",L"Profiler"},{L"소스 관리",L"Source Control"},{L"기본 배치 복원",L"Reset Layout"},
        {L"Windows 설정 따르기",L"Follow Windows Setting"},{L"편집기 배율",L"Editor Scale"},{L"편집기 배율: Windows 설정 따르기",L"Editor Scale: Follow Windows"},{L"밝은 테마",L"Light Theme"},{L"콘텐츠 정렬·크기",L"Content Sort & Size"},
        {L"언어",L"Language"},{L"한국어",L"한국어 (Korean)"},
        {L"프로젝트 설정…",L"Project Settings…"},{L"에셋 3D 미리보기",L"Asset 3D Preview"},{L"텍스처 밉 / 면 / 슬라이스 선택",L"Texture Mip / Face / Slice"},{L"3D 에셋 미리보기 초점",L"Focus 3D Asset Preview"},{L"명령·에셋 검색…",L"Search Commands & Assets…"},
        {L"충돌 레이어·행렬…",L"Collision Layers & Matrix…"},{L"모델 단위·방향·변환",L"Model Units, Axes & Transform"},{L"모델 하위 에셋 편집",L"Edit Model Sub-assets"},{L"원본 모델 다시 가져오기",L"Reimport Source Model"},
        {L"지형·폴리지 도구 설정",L"Terrain & Foliage Tool Settings"},{L"월드 에셋 편집",L"Edit World Asset"},{L"메시 선택 모드",L"Mesh Selection Mode"},{L"메시 간선·영역·노멀·UV 도구",L"Mesh Edge / Region / Normal / UV Tools"},
        {L"UV 아틀라스 생성",L"Generate UV Atlas"},{L"UV 아틀라스 작업 취소",L"Cancel UV Atlas Job"},{L"고밀도 메시 만들기 취소",L"Cancel Dense Mesh Build"},{L"고밀도 메시",L"Dense Mesh"},{L"고밀도 메시를 만들었어요.",L"Dense mesh is ready."},{L"고밀도 메시 만들기를 취소했어요.",L"Dense mesh build canceled."},{L"메시 UV0·UV1 보기 / 3D 보기",L"Mesh UV0 / UV1 / 3D View"},{L"메시 UV 전체 보기",L"Frame Mesh UVs"},
        // scene
        {L"오브젝트 추가",L"Add Object"},{L"오브젝트 추가…",L"Add Object…"},{L"선택 숨기기 (편집기)",L"Hide Selected (Editor)"},{L"모두 보이기",L"Show All"},{L"선택만 보기",L"Isolate Selected"},{L"빈 부모로 묶기",L"Group Under Empty Parent"},
        {L"전체 보기",L"Frame All"},{L"모두 선택",L"Select All"},{L"선택 해제",L"Deselect"},{L"선택 반전",L"Invert Selection"},{L"트랜스폼 복사",L"Copy Transform"},{L"트랜스폼 붙여넣기",L"Paste Transform"},
        {L"위치 초기화",L"Reset Location"},{L"회전 초기화",L"Reset Rotation"},{L"크기 초기화",L"Reset Scale"},{L"컴포넌트 추가",L"Add Component"},{L"컴포넌트 추가…",L"Add Component…"},
        {L"파티클 미리보기 재생 / 멈춤",L"Play / Pause Particle Preview"},{L"파티클 미리보기 다시 시작",L"Restart Particle Preview"},{L"조명 빌드 (간접광 베이크)",L"Build Lighting (Bake Indirect)"},
        {L"내비 메시 굽기… (내비 메시 문서)",L"Bake Nav Mesh… (Nav Mesh Document)"},{L"LOD 자동 생성… (LOD 문서)",L"Generate LODs… (LOD Document)"},
        {L"선택 오브젝트 삭제",L"Delete Selected"},{L"선택 오브젝트 복제",L"Duplicate Selected"},{L"선택 오브젝트 복사",L"Copy Selected"},{L"오브젝트 붙여넣기",L"Paste Objects"},{L"스냅 켜기",L"Enable Snap"},{L"스냅",L"Snap"},
        {L"변경 사항을 프리팹에 모두 적용",L"Apply All Changes to Prefab"},{L"변경 사항 모두 되돌리기",L"Revert All Changes"},{L"프리팹 원본과 다시 동기화",L"Resync with Prefab"},{L"프리팹 연결 풀기",L"Unpack Prefab"},{L"선택한 프리팹 인스턴스",L"Selected Prefab Instance"},
        {L"선택 오브젝트에 초점",L"Focus Selected"},{L"바닥에 붙이기",L"Snap to Floor"},{L"오브젝트 조종 / 끝내기",L"Pilot / Stop Piloting"},{L"월드 / 로컬 좌표 전환",L"Toggle World / Local"},{L"표면 맞춤 (V: 꼭짓점)",L"Surface Snap (V: Vertex)"},
        {L"이동 도구",L"Move Tool"},{L"회전 도구",L"Rotate Tool"},{L"크기 도구",L"Scale Tool"},
        // build / play
        {L"플레이",L"Play"},{L"여기서 플레이 (편집기 카메라 위치)",L"Play From Here (Editor Camera)"},{L"중단점 위치·변수·관찰값",L"Breakpoints, Variables & Watches"},{L"플레이하고 게임 믹스 WAV 녹음",L"Play and Record Game Mix (WAV)"},
        {L"녹음한 WAV 다시 저장",L"Save Recorded WAV Again"},{L"플레이 중지",L"Stop"},{L"플레이 일시정지 / 계속",L"Pause / Resume"},{L"한 프레임 진행",L"Advance One Frame"},{L"블루프린트 계속 실행",L"Continue Blueprint"},{L"블루프린트 한 단계 실행",L"Step Blueprint"},
        {L"선택 오브젝트 녹화",L"Record Selected"},{L"빌드 검사",L"Check Build"},{L"빌드 프로필 설정",L"Build Profile Settings"},{L"빌드 프로필 복제",L"Duplicate Build Profile"},{L"빌드 프로필 삭제",L"Delete Build Profile"},
        {L"C++ 클래스 컴파일",L"Compile C++ Classes"},{L"실행 중인 게임에 C++ 적용",L"Apply C++ to the Running Game"},{L"C++ 디버깅 (VS Code)",L"Debug C++ (VS Code)"},{L"패키징",L"Package"},{L"마지막 Windows 빌드 실행",L"Run Last Windows Build"},{L"현재 빌드 취소",L"Cancel Current Build"},
        // context menus
        {L"지우기",L"Clear"},{L"모두 복사",L"Copy All"},{L"정보 표시",L"Show Info"},{L"경고 표시",L"Show Warnings"},{L"오류 표시",L"Show Errors"},{L"같은 메시지 묶기",L"Collapse Duplicates"},{L"(비우기)",L"(None)"},
        {L"콘텐츠 브라우저에서 보기",L"Show in Content Browser"},{L"이 종류의 에셋이 없어요",L"No assets of this type"},{L"Git 저장소 만들기",L"Create Git Repository"},{L"스테이징 / 취소",L"Stage / Unstage"},{L"열기",L"Open"},{L"모두 스테이징",L"Stage All"},
        {L"커밋…",L"Commit…"},{L"새로 고침",L"Refresh"},{L"닫기",L"Close"},{L"다른 탭 닫기",L"Close Other Tabs"},{L"오른쪽 탭 닫기",L"Close Tabs to the Right"},{L"모든 탭 닫기",L"Close All Tabs"},{L"이름 바꾸기…",L"Rename…"},{L"이름 바꾸기",L"Rename"},
        {L"이름순",L"By Name"},{L"종류순",L"By Type"},{L"최근 수정순",L"Recently Modified"},{L"큰 파일순",L"Largest First"},{L"썸네일 작게",L"Small Thumbnails"},{L"썸네일 보통",L"Medium Thumbnails"},{L"썸네일 크게",L"Large Thumbnails"},{L"썸네일 아주 크게",L"Huge Thumbnails"},
        {L"붙여넣기",L"Paste"},{L"복사",L"Copy"},{L"복제",L"Duplicate"},{L"삭제",L"Delete"},{L"선택 항목에 초점",L"Focus Selected"},{L"이 오브젝트 조종",L"Pilot This Object"},{L"부모에서 분리",L"Detach from Parent"},
        {L"프리팹에 변경 적용",L"Apply Changes to Prefab"},{L"프리팹 변경 되돌리기",L"Revert Prefab Changes"},{L"새 단축키를 누르세요",L"Press the new shortcut"},{L"다른 폴더로 이동…",L"Move to Folder…"},{L"참조 보기…",L"Reference Viewer…"},
        {L"삭제 (휴지통)",L"Delete (Recycle Bin)"},{L"탐색기에서 보기",L"Show in Explorer"},{L"경로 복사",L"Copy Path"},{L"가져오기…",L"Import…"},
        // toolbars, panel titles, search boxes
        {L"추가",L"Add"},{L"가져오기",L"Import"},{L"설정",L"Settings"},{L"하위 폴더",L"Subfolders"},{L"콘텐츠 브라우저",L"Content Browser"},{L"출력 로그",L"Output Log"},{L"아웃라이너",L"Outliner"},{L"디테일",L"Details"},
        {L"피벗",L"Pivot"},{L"중심",L"Center"},{L"월드",L"World"},{L"로컬",L"Local"},{L"항목 레이블",L"Item Label"},{L"유형",L"Type"},{L"모든 유형",L"All Types"},{L"프로젝트",L"Project"},
        {L"오브젝트 검색",L"Search Objects"},{L"속성 검색",L"Search Details"},{L"에셋 검색",L"Search Assets"},{L"명령 입력 (help)",L"Enter command (help)"},{L"이름 또는 키로 검색",L"Search by name or key"},
        {L"편집기 카메라",L"Editor Camera"},{L"원근",L"Perspective"},{L"조종 끝내기",L"Stop Piloting"},
        // Details structure and common fields
        {L"+ 컴포넌트 추가",L"+ Add Component"},{L"콘텐츠 브라우저에서 에셋 찾기",L"Browse to Asset"},{L"오브젝트 에셋 열기",L"Edit Object Asset"},{L"편집기 전체 화면",L"Editor Fullscreen"},{L"다음 문서 탭",L"Next Document Tab"},{L"이전 문서 탭",L"Previous Document Tab"},{L"선택한 에셋으로 교체",L"Replace with Selected Asset"},{L"선택 거리 재기",L"Measure Selection"},{L"블루프린트에서 찾기…",L"Find in Blueprints…"},{L"블루프린트에서 찾기",L"Find in Blueprints"},{L"플레이 창 크기",L"Play Window Size"},{L"플레이어 수",L"Number of Players"},{L"1명",L"1 Player"},{L"2명",L"2 Players"},{L"3명",L"3 Players"},{L"4명",L"4 Players"},{L"전용 서버 패키징",L"Package Dedicated Server"},{L"다른 플레이어 창을 시작하지 못했어요.",L"Could not start the other player windows."},{L"이름 일괄 바꾸기…",L"Batch Rename…"},{L"이름 일괄 바꾸기 (# = 번호)",L"Batch Rename (# = number)"},{L"즐겨찾기에 추가",L"Add to Favorites"},{L"즐겨찾기에서 빼기",L"Remove from Favorites"},{L"새 폴더",L"New Folder"},{L"폴더로 옮기기…",L"Move to Folder…"},{L"폴더로 옮기기",L"Move to Folder"},{L"폴더에서 빼기",L"Remove from Folder"},{L"같은 종류·에셋 모두 선택",L"Select All With Same Type & Asset"},{L"격자에 맞추기",L"Snap to Grid"},{L"모두 펼치기",L"Expand All"},{L"모두 접기",L"Collapse All"},{L"연결 끊기",L"Break Link"},{L"핀 연결 끊기",L"Break Pin Links"},{L"표면 머테리얼",L"Surface Material"},{L"실행 설정",L"Runtime Settings"},{L"레벨 이름",L"Level Name"},{L"환경",L"Environment"},{L"오브젝트",L"Objects"},{L"열린 문서 목록",L"Open Documents"},{L"시뮬레이트 (자유 카메라, 플레이 중 F8로 전환)",L"Simulate (free camera, F8 toggles during Play)"},{L"편집기 환경 설정",L"Editor Preferences"},{L"창",L"Window"},{L"선택 숨기기\tH",L"Hide Selected\tH"},{L"빈 부모로 묶기\tCtrl+G",L"Group Under Empty Parent\tCtrl+G"},{L"자식까지 모두 선택\tCtrl+Shift+A",L"Select All Children\tCtrl+Shift+A"},{L"문서 저장 (Ctrl+S)",L"Save document (Ctrl+S)"},{L"오브젝트·에셋 추가",L"Add object or asset"},{L"에셋 가져오기",L"Import assets"},{L"플레이 (F5)",L"Play (F5)"},{L"일시정지 / 계속 (F6)",L"Pause / resume (F6)"},{L"플레이 중지 (Shift+F5)",L"Stop play (Shift+F5)"},{L"빌드·패키징",L"Build and package"},{L"프로젝트·편집기 설정",L"Project and editor settings"},{L"도움말 (F1 단축키 목록)",L"Help (F1 shortcut list)"},{L"이동 도구 (W)",L"Move tool (W)"},{L"회전 도구 (E)",L"Rotate tool (E)"},{L"크기 도구 (R)",L"Scale tool (R)"},{L"월드 / 로컬 좌표 (Ctrl+\`)",L"World / local (Ctrl+\`)"},{L"기즈모를 피벗 / 경계 중심에",L"Gizmo at pivot / bounds centre"},{L"스냅 켜기 / 끄기",L"Snap on / off"},{L"회전·크기 스냅 값",L"Rotation and scale snap"},{L"바닥 격자 표시",L"Floor grid"},{L"장면 카메라로 보기",L"View through a scene camera"},{L"보기 모드 (Alt+4/3/2)",L"View mode (Alt+4/3/2)"},{L"4분할 뷰포트",L"Four viewports"},{L"카메라 속도 (+/−, 비행 중 휠)",L"Camera speed (+/-, wheel while flying)"},{L"선택 오브젝트에 초점 (F)",L"Focus selection (F)"},{L"전체 보기 (Home)",L"Frame all (Home)"},{L"오브젝트 조종 (Ctrl+Shift+P)",L"Pilot object (Ctrl+Shift+P)"},{L"표면 스냅",L"Surface snapping"},{L"FPS 표시 (Ctrl+Shift+H)",L"Show FPS (Ctrl+Shift+H)"},{L"콘텐츠 브라우저 (Ctrl+Space)",L"Content Browser (Ctrl+Space)"},{L"경계 상자 표시",L"Show Bounds"},{L"카메라 위치 입력…",L"Camera Position…"},{L"카메라 위치 (x, y, z)",L"Camera position (x, y, z)"},{L"머테리얼 미리보기 도형",L"Material Preview Shape"},{L"구",L"Sphere"},{L"상자",L"Box"},{L"평면",L"Plane"},{L"원기둥",L"Cylinder"},{L"캡슐",L"Capsule"},{L"새 장면…\tCtrl+N",L"New Scene…\tCtrl+N"},{L"자식까지 모두 선택",L"Select All Children"},{L"참조 찾기\tShift+Alt+F",L"Find References\tShift+Alt+F"},{L"아웃라이너",L"Outliner"},{L"디테일",L"Details"},{L"출력 로그",L"Output Log"},{L"실행 취소 기록",L"Undo History"},{L"프로파일러",L"Profiler"},{L"소스 제어",L"Source Control"},{L"기본 배치로 되돌리기",L"Reset Layout"},{L"편집기 문서",L"Editor Documentation"},{L"노드 목록 문서",L"Node Catalog"},{L"블루프린트 사양 문서",L"Blueprint Specification"},{L"끝내기\tAlt+F4",L"Exit\tAlt+F4"},{L"최근 목록 지우기",L"Clear Recent"},{L"선택 오브젝트 잘라내기\tCtrl+X",L"Cut Selected\tCtrl+X"},{L"잘라내기\tCtrl+X",L"Cut\tCtrl+X"},{L"크기 0.1",L"Scale 0.1"},{L"크기 0.25",L"Scale 0.25"},{L"크기 0.5",L"Scale 0.5"},{L"크기 1",L"Scale 1"},{L"자동 저장 간격",L"Autosave Interval"},{L"30초",L"30 seconds"},{L"1분",L"1 minute"},{L"5분",L"5 minutes"},{L"끄기",L"Off"},{L"밝은 테마 (다시 시작하면 적용)",L"Light Theme (after restart)"},{L"트랜스폼",L"Transform"},{L"일반",L"General"},{L"컴포넌트",L"Components"},{L"위치",L"Location"},{L"회전",L"Rotation"},{L"스케일",L"Scale"},{L"이름",L"Name"},{L"보임",L"Visible"},
        {L"초기화",L"Reset"},{L"제거",L"Remove"},{L"활성화",L"Enabled"},{L"밉 자동 상주",L"Auto Mip Residency"},{L"텍스처 우선순위",L"Texture Priority"},{L"메시",L"Mesh"},{L"머테리얼",L"Material"},{L"라이트맵",L"Lightmap"},
        {L"간접광 강도",L"Indirect Intensity"},{L"반사·라이트맵 혼합",L"Reflection / Lightmap Blend"},{L"베이크 기여",L"Contributes to Bake"},{L"표시",L"Visible"},{L"그림자 생성",L"Cast Shadows"},{L"그림자 받기",L"Receive Shadows"},
        {L"부모",L"Parent"},{L"태그",L"Tags"},{L"레이어",L"Layer"},{L"잠금",L"Locked"},{L"블루프린트",L"Blueprint"},{L"색",L"Color"},{L"강도",L"Intensity"},{L"범위",L"Range"},{L"시야각",L"Field of View"},{L"근거리",L"Near Clip"},{L"원거리",L"Far Clip"},
        // ragdoll, destruction, soft bodies
        {L"파괴 에셋",L"Fracture Asset"},{L"조각 수",L"Pieces"},{L"깨지는 모양",L"Pattern"},{L"고른 조각 (돌·유리)",L"Even (stone, glass)"},{L"긴 조각 (나무)",L"Splinters (wood)"},{L"시드",L"Seed"},{L"연결 강도 (J)",L"Bond Strength (J)"},{L"충돌 피해 배율 (0은 안 받음)",L"Impact Damage (0 = None)"},{L"받침",L"Support"},{L"닿은 고정 물체",L"Touching Fixed Objects"},{L"바닥면",L"Bottom"},{L"없음",L"None"},{L"체력이 0이면 부서짐",L"Break at Zero Health"},{L"밀도 (kg/m³)",L"Density (kg/m³)"},{L"파편이 사라지는 시간 (초, 0은 안 사라짐)",L"Debris Time (s, 0 = Keep)"},{L"안쪽 색",L"Inner Color"},{L"안쪽 머티리얼",L"Inner Material"},{L"물리 에셋",L"Physics Asset"},{L"물리 에셋 (래그돌)",L"Physics Asset (Ragdoll)"},{L"부서지는 메시",L"Fractured Mesh"},{L"체력이 0이면 시작",L"Start at Zero Health"},{L"시작할 때 쓰러짐",L"Start on Play"},{L"전체 질량 (kg, 0은 자동)",L"Total Mass (kg, 0 = Auto)"},{L"근육 힘",L"Muscle Strength"},{L"애니메이션 전환 (초)",L"Blend Time (s)"},{L"멈춘 뒤 일어나기 (초, 0은 안 함)",L"Get Up After Rest (s, 0 = Never)"},{L"누워서 일어나기 클립",L"Get Up Clip (Face Up)"},{L"엎드려 일어나기 클립",L"Get Up Clip (Face Down)"},{L"감속",L"Damping"},{L"회전 감속",L"Angular Damping"},{L"중력 배율",L"Gravity Scale"},{L"반발",L"Restitution"},{L"충돌 레이어",L"Collision Layer"},{L"충돌 마스크",L"Collision Mask"},{L"종류",L"Kind"},{L"젤리 (모양과 부피 유지)",L"Jelly (Shape and Volume)"},{L"풍선 (부피만 유지)",L"Balloon (Volume Only)"},{L"천 (자유롭게 휨)",L"Cloth (Bends Freely)"},{L"단단함",L"Stiffness"},{L"흔들림 감소",L"Wobble Damping"},{L"부풀기",L"Pressure"},{L"질량 (kg)",L"Mass (kg)"},{L"정밀도 (점 수)",L"Detail (Points)"},{L"고정하는 쪽",L"Pinned Side"},{L"위",L"Top"},{L"아래",L"Bottom"},{L"왼쪽",L"Left"},{L"오른쪽",L"Right"},{L"고정 폭 (크기 비율)",L"Pinned Width (Share)"},{L"두께 (m)",L"Thickness (m)"},{L"바람 영향",L"Wind Influence"},{L"자기 충돌",L"Self Collision"},{L"에셋 만들기",L"Make Asset"},{L"에셋 다시 만들기",L"Remake Asset"},
        // control rig editor (node field names follow; first entry of a word wins)
        {L"컨트롤 릭",L"Control Rig"},{L"릭",L"Rig"},{L"자동 릭 만들기",L"Create Automatic Rig"},{L"자동 릭 다시 만들기",L"Rebuild Automatic Rig"},{L"컨트롤 자리 편집",L"Edit Control Placement"},{L"컨트롤 추가",L"Add Control"},{L"컨트롤 삭제",L"Delete Control"},{L"노드 그래프",L"Node Graph"},{L"3D 보기",L"3D View"},
        {L"시퀀스",L"Sequence"},{L"시간 (초)",L"Time (s)"},{L"이 시간의 키 삭제",L"Delete Keys at This Time"},{L"자동 키",L"Auto Key"},{L"클립에서 가져오기",L"Import from Clip"},{L"키 넣기",L"Set Key"},{L"모두 키 넣기",L"Key All"},{L"클립으로 굽기",L"Bake to Clip"},
        {L"자세",L"Pose"},{L"좌우 바꾸기",L"Mirror Pose"},{L"반대쪽에 복사",L"Copy to Other Side"},{L"모두 초기화",L"Reset All"},{L"IK·FK 맞추기",L"Match IK and FK"},{L"보기",L"View"},{L"이동 경로",L"Motion Path"},{L"앞뒤 자세 겹쳐 보기",L"Onion Skin"},
        {L"뼈 위치 사용",L"Rest on Bone"},{L"위치 제한",L"Position Limit"},{L"회전 제한",L"Rotation Limit"},{L"값 제한",L"Value Limit"},{L"반대쪽",L"Mirror Control"},
        {L"뼈",L"Bone"},{L"기준",L"From"},{L"영향",L"Weight"},{L"영향을 정할 컨트롤",L"Weight Control"},{L"부모들",L"Parents"},{L"바라보는 축",L"Aim Axis"},{L"위쪽 유지",L"Keep Up"},{L"최대 각도",L"Max Angle"},{L"끝 뼈",L"Tip Bone"},{L"시작 뼈",L"Root Bone"},{L"팔꿈치·무릎 방향",L"Pole"},{L"끝 뼈 회전",L"Tip Rotation"},
        {L"늘이기",L"Stretch"},{L"최대 늘이기",L"Max Stretch"},{L"허용 오차 (m)",L"Precision (m)"},{L"지나갈 점",L"Points"},{L"목표들",L"Goals"},{L"루트 움직임",L"Root Behavior"},{L"원본 뼈",L"Source Bone"},{L"입력 최소",L"From Min"},{L"입력 최대",L"From Max"},{L"출력 최소",L"To Min"},{L"출력 최대",L"To Max"},{L"범위 안으로",L"Clamp"},{L"빠르기 (Hz)",L"Frequency (Hz)"},
        {L"멈춤",L"Stop"},{L"재생",L"Play"},{L"종류",L"Type"},{L"크기",L"Size"},{L"모델",L"Model"},{L"새로 만들기",L"New"},{L"계산",L"Operation"},{L"목표",L"Goal"},{L"감쇠",L"Damping"},{L"없음",L"None"},
        // visual effect graph
        {L"파티클",L"Particles"},{L"견본으로 바꾸기",L"Replace with Template"},{L"고르기",L"Choose"},{L"바꾸기",L"Replace"},{L"길이 (초)",L"Duration (s)"},{L"반복",L"Loop"},{L"미리 돌려 두기 (초)",L"Prewarm (s)"},{L"매개변수",L"Parameter"},
        {L"매개변수 추가",L"Add Parameter"},{L"숫자",L"Number"},{L"벡터",L"Vector"},{L"사용",L"Enabled"},{L"공간",L"Space"},{L"최대 개수 (0 자동)",L"Capacity (0 = Auto)"},{L"무작위 번호",L"Seed"},{L"이미터",L"Emitter"},
        {L"순서",L"Order"},{L"위로",L"Up"},{L"아래로",L"Down"},{L"비우기",L"Clear"},{L"세기",L"Strength"},{L"크기 (m)",L"Size (m)"},{L"초당 개수",L"Rate"},{L"개수",L"Count"},
        {L"시각 (초)",L"Time"},{L"반복 횟수",L"Cycles"},{L"간격 (초)",L"Interval"},{L"1m마다 개수",L"Per meter"},{L"사건",L"On"},{L"사건마다 개수",L"Count"},{L"수명 (초)",L"Lifetime"},{L"모양",L"Shape"},
        {L"반지름 (m)",L"Radius"},{L"원뿔 각도",L"Angle"},{L"두께 (0 표면, 1 속까지)",L"Thickness"},{L"위치 이동",L"Offset"},{L"바깥으로 속도 (m/s)",L"Speed"},{L"메시 (비우면 이 오브젝트)",L"Mesh"},{L"표면에서 거리 (m)",L"Offset"},{L"속도 (m/s)",L"Velocity"},
        {L"각도",L"Angle"},{L"초당 회전",L"Spin"},{L"비율",L"Amount"},{L"배율",L"Scale"},{L"가속도 (m/s²)",L"Force"},{L"세기 (m/s²)",L"Strength"},{L"무늬 촘촘함",L"Frequency"},{L"흐르는 속도",L"Scroll"},
        {L"도는 힘 (m/s²)",L"Strength"},{L"안으로 당김 (m/s²)",L"Pull"},{L"축",L"Axis"},{L"중심 (이펙트 기준)",L"Center"},{L"범위 (m)",L"Radius"},{L"위치 (이펙트 기준)",L"Center"},{L"따라가는 정도",L"Amount"},{L"최고 속도 (m/s)",L"Speed"},
        {L"대상",L"With"},{L"튀는 정도",L"Bounce"},{L"마찰",L"Friction"},{L"크기 배율",L"Radius scale"},{L"바닥 높이 (이펙트 기준)",L"Plane height"},{L"부딪히면",L"Then"},{L"없앨 곳",L"Where"},{L"0보다 크면 없앰",L"When"},
        {L"곱할 색",L"Color"},{L"곱할 크기",L"Size"},{L"텍스처 (비우면 모양)",L"Texture"},{L"섞기",L"Blend"},{L"방향",L"Facing"},{L"시트 가로 칸",L"Columns"},{L"시트 세로 칸",L"Rows"},{L"수명 동안 재생 횟수",L"Cycles"},
        {L"프레임 섞기",L"Blend frames"},{L"부드러운 가장자리 (m)",L"Softness"},{L"속도만큼 늘이기 (초)",L"Stretch"},{L"가로 비율",L"Aspect"},{L"밝기",L"Brightness"},{L"가리는 정도",L"Occlusion"},{L"빛 받기",L"Lit"},{L"먼 것부터 그리기",L"Sort"},
        {L"텍스처",L"Texture"},{L"폭 배율",L"Width"},{L"텍스처 반복",L"Tiling"},{L"메시 (비우면 기본 모양)",L"Mesh"},{L"기본 모양",L"Primitive"},{L"닿는 거리 (m)",L"Range"},{L"최대 개수",L"Max lights"},{L"값",L"Value"},
        {L"실행 방식",L"Run Mode"},{L"앉기·서기",L"Sitting or Standing"},{L"앉은 눈높이 (m)",L"Seated Eye Height (m)"},{L"머리 카메라",L"Head Camera"},{L"이동",L"Movement"},{L"이동 스틱",L"Move Stick"},
        {L"이동 방향",L"Move Direction"},{L"이동 속도 (m/s)",L"Move Speed (m/s)"},{L"순간 이동 거리 (m)",L"Teleport Distance (m)"},{L"회전 각도",L"Turn Angle"},{L"회전 속도 (도/초)",L"Turn Speed (deg/s)"},{L"이동 중 시야 좁히기",L"Tunnel While Moving"},
        {L"잡는 거리 (m)",L"Grab Distance (m)"},{L"원격 잡기 거리 (m, 0은 끔)",L"Pull Distance (m, 0 = off)"},{L"UI 가리키기",L"Point at UI"},{L"가리키는 거리 (m)",L"Pointer Length (m)"},{L"기본 손 표시",L"Show Default Hands"},{L"화면 UI 거리 (m)",L"Screen UI Distance (m)"},
        {L"화면 UI 너비 (m)",L"Screen UI Width (m)"},{L"모니터 화면",L"Desktop Picture"},{L"헤드셋 해상도 배율",L"Headset Resolution Scale"},{L"따라갈 곳",L"Follows"},{L"위치 보정 (m)",L"Position Offset (m)"},{L"회전 보정",L"Rotation Offset"},
        {L"잡는 손",L"Hand"},{L"잡는 자세",L"Grip Pose"},{L"손에서 위치 (m)",L"Position in Hand (m)"},{L"손에서 회전",L"Rotation in Hand"},{L"든 채로 충돌",L"Collide While Held"},{L"던지는 힘 배율",L"Throw Strength"},
        {L"헤드셋, 없으면 시뮬레이터",L"Headset, else Simulator"},{L"헤드셋만",L"Headset Only"},{L"시뮬레이터",L"Simulator"},{L"서서 (바닥 기준)",L"Standing (floor)"},{L"앉아서 (눈높이 고정)",L"Seated (fixed eye height)"},{L"스틱 이동 + 순간 이동",L"Stick and Teleport"},
        {L"스틱 이동",L"Stick"},{L"순간 이동",L"Teleport"},{L"왼손",L"Left Hand"},{L"오른손",L"Right Hand"},{L"보는 방향",L"Where You Look"},{L"손 방향",L"Where the Hand Points"},
        {L"끊어서 회전",L"Snap Turn"},{L"부드러운 회전",L"Smooth Turn"},{L"왼쪽 눈",L"Left Eye"},{L"오른쪽 눈",L"Right Eye"},{L"두 눈",L"Both Eyes"},{L"머리",L"Head"},
        {L"양손 다",L"Either Hand"},{L"잡은 그대로",L"As Grabbed"},{L"정한 자세로",L"Set Pose"},{L"손",L"Hands"},{L"화면",L"Display"},{L"VR에서 향하는 쪽",L"Faces in VR"},
        {L"플레이어",L"Player"},{L"오브젝트 방향",L"Object Direction"},
        {L"빌드 보고서",L"Build Report"},{L"HBEngine - 빌드 보고서",L"HBEngine - Build Report"},{L"웹",L"Web"},{L"Linux 전용 서버",L"Linux Dedicated Server"},{L"대상 플랫폼",L"Target Platform"},{L"HBEngine 도움말 - 시작하기",L"HBEngine Help - Getting Started"},
        {L"HBEngine 도움말 - 단축키 목록",L"HBEngine Help - Keyboard Shortcuts"},
        {L"최소",L"Min"},{L"최대",L"Max"},{L"입력",L"X"},{L"점",L"Keys"},{L"색점",L"Keys"},{L"촘촘함",L"Frequency"},{L"지수",L"Exponent"},
    };
    return words;
}
// Numbered menu items ("카메라 속도 3", "시야각 90°", "이동 격자 0.5", "회전 15°").
inline std::wstring numbered(const std::wstring& text){
    static const std::pair<const wchar_t*,const wchar_t*> prefixes[]={{L"카메라 속도 ",L"Camera Speed "},{L"시야각 ",L"Field of View "},{L"이동 격자 ",L"Move Grid "},{L"회전 ",L"Rotate "}};
    for(const auto& [ko,en]:prefixes){const std::wstring p=ko;if(text.rfind(p,0)==0&&text.size()>p.size()&&iswdigit(text[p.size()]))return en+text.substr(p.size());}
    return {};
}
inline std::wstring translate(const std::wstring& text){
    if(!enabled()||text.empty())return text;
    const auto tab=text.find(L'\t');const std::wstring head=text.substr(0,tab),tail=tab==std::wstring::npos?L"":text.substr(tab);
    if(const auto found=table().find(head);found!=table().end())return found->second+tail;
    if(auto n=numbered(head);!n.empty())return n+tail;
    return text;
}
inline std::string translate(const std::string& text){
    if(!enabled()||text.empty())return text;
    const int n=MultiByteToWideChar(CP_UTF8,0,text.data(),int(text.size()),nullptr,0);std::wstring w(n,L'\0');MultiByteToWideChar(CP_UTF8,0,text.data(),int(text.size()),w.data(),n);
    const auto out=translate(w);if(out==w)return text;
    const int m=WideCharToMultiByte(CP_UTF8,0,out.data(),int(out.size()),nullptr,0,nullptr,nullptr);std::string r(m,'\0');WideCharToMultiByte(CP_UTF8,0,out.data(),int(out.size()),r.data(),m,nullptr,nullptr);return r;
}
// Translate every item of a menu (and its submenus) in place.
inline HMENU translateMenu(HMENU menu){
    if(!enabled()||!menu)return menu;
    for(int i=0,count=GetMenuItemCount(menu);i<count;i++){
        wchar_t buffer[512]{};MENUITEMINFOW info{sizeof(info)};info.fMask=MIIM_STRING|MIIM_SUBMENU|MIIM_FTYPE;info.dwTypeData=buffer;info.cch=511;
        if(!GetMenuItemInfoW(menu,UINT(i),TRUE,&info))continue;
        if(info.hSubMenu)translateMenu(info.hSubMenu);
        if(info.fType&MFT_SEPARATOR||!buffer[0])continue;
        const auto out=translate(std::wstring(buffer));if(out==buffer)continue;
        MENUITEMINFOW set{sizeof(set)};set.fMask=MIIM_STRING;set.dwTypeData=const_cast<wchar_t*>(out.c_str());SetMenuItemInfoW(menu,UINT(i),TRUE,&set);
    }
    return menu;
}
}
