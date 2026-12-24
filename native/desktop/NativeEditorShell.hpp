#pragma once
#include "EditorGraphPanel.hpp"
#include "EditorFormPanel.hpp"
#include "EditorTreePanel.hpp"
#include "EditorListPanel.hpp"
#include "EditorScenePanel.hpp"
#include "EditorAssetCanvas.hpp"
#include "EditorChromePanel.hpp"
#include "ProjectToolsWindow.hpp"
#include "WorldMapWindow.hpp"
#include <commctrl.h>
#include <shobjidl.h>
#include <set>
#include <deque>
#include <sstream>
#include <unordered_map>

class NativeEditorShell {
    using Json=nlohmann::json;
    HWND window=nullptr,detached=nullptr,files=nullptr,tabs=nullptr,source=nullptr,search=nullptr,palette=nullptr,views=nullptr,status=nullptr;
    HWND folderBack=nullptr,folderForward=nullptr,folderPath=nullptr,folderTree=nullptr,assetType=nullptr,assetRecursive=nullptr,assetTiles=nullptr;
    HWND contentWindow=nullptr,helpWindow=nullptr,dockTabs=nullptr;
    // Old .workspace-bar tool buttons, .scene-toolbar transform tools and panel headings.
    HIMAGELIST tileImages=nullptr;
    EditorChromePanel topStrip,viewStrip,outlinerTitle,outlinerHead,outlinerFoot,detailsTitle,statusStrip,contentStrip,bottomTabs;
    // Dock arrangement (saved in the layout file): panel order per area, active tab per area, area sizes in pixels (0 = default).
    std::map<std::string,std::vector<std::string>> dockSlots{{"left",{"outliner"}},{"right",{"details"}},{"bottom",{"content","log","history","profiler","source"}}},dockVisible;
    std::map<std::string,std::string> dockActive{{"left","outliner"},{"right","details"},{"bottom","content"}};std::map<std::string,RECT> dockRects;int dockLeft=0,dockRight=0,dockBottom=0;
    std::map<std::string,HBITMAP> thumbnails;HMENU buildMenuHandle=nullptr;
    // Old web editor palette for Win32 controls (see style.css :root).
    static inline COLORREF bgColor=RGB(0x15,0x15,0x15),panelColor=RGB(0x1a,0x1a,0x1a),fieldColor=RGB(0x0f,0x0f,0x0f),lineColor=RGB(0x3a,0x3a,0x3a),textColor=RGB(0xc8,0xc8,0xc8),mutedColor=RGB(0x8a,0x8a,0x8a),faintColor=RGB(0x8a,0x8a,0x8a),accentColor=RGB(0x00,0x70,0xe0);
    static inline COLORREF tabColor=RGB(0x24,0x24,0x24),cardColor=RGB(0x2a,0x2a,0x2a),hotColor=RGB(0x33,0x33,0x33),pickColor=RGB(0x1f,0x4a,0x7a),thumbColor=RGB(0x1b,0x1b,0x1b),menuHotColor=RGB(0x38,0x38,0x38),strongTextColor=RGB(0xe8,0xe8,0xe8);
    static inline bool lightTheme=false; // 보기 > 밝은 테마: read from the layout at startup (panels are created dark otherwise)
    static inline HBRUSH tabBrush=CreateSolidBrush(RGB(0x24,0x24,0x24));
    static inline HBRUSH bgBrush=CreateSolidBrush(bgColor),fieldBrush=CreateSolidBrush(fieldColor),panelBrush=CreateSolidBrush(panelColor),lineBrush=CreateSolidBrush(lineColor),accentBrush=CreateSolidBrush(accentColor);
    // Editor UI scale in DPI units: system DPI, or the user's 편집기 배율 (0 = follow Windows).
    unsigned uiDpi=96;double userScale=0;HMENU scaleMenu=nullptr,settingsMenu=nullptr;std::string startupScenePath;
    // Scene selection: sceneSelection is the primary (gizmo, inspector); sceneExtra holds the other selected objects.
    std::vector<std::string> sceneExtra,hierarchyOrder;Json sceneClipboard=Json::array();
    Json viewTarget;
    // Viewport FPS readout (stat fps / Ctrl+Shift+H), Unreal camera speed 1-8, console command line under Output Log.
    // Viewport show flags and modes (Unreal): game view (G), floor grid, lit/unlit/wireframe, quad panes, world/local gizmo, surface snapping, pilot.
    bool pivotCenter=false,showNavigation=false,showCollision=false,showStreaming=false,particlePlaying=true,gameView=false,showGrid=true,quadView=false,localSpace=false,surfaceSnap=false,historyShown=false;std::string viewMode="lit",pilotId;Json historyRows=Json::array();
    bool showFps=false;int cameraSpeed=10;double cameraFov=60,cameraNear=.05,cameraFar=100000; // Editor camera lens (View > speed chip, console camera.fov/near/far).
    std::deque<ULONGLONG> fpsTimes;double fpsGpuMs=-1;ULONGLONG fpsShown=0;HWND consoleInput=nullptr;
    static fs::path engineFolder(){std::wstring buffer(32768,L'\0');buffer.resize(GetModuleFileNameW(nullptr,buffer.data(),DWORD(buffer.size())));return fs::path(buffer).parent_path();}
    std::wstring aboutText()const{const auto folder=engineFolder();std::string version="?";try{std::ifstream in(folder/"package.json");if(!in)in.open(folder.parent_path().parent_path()/"package.json");version=Json::parse(in).value("version",std::string("?"));}catch(...){}
        return wide("HBEngine "+version+"\n빌드 "+std::string(__DATE__)+" "+std::string(__TIME__)+"\nWin32 · Direct3D 12\n\n설치 위치: ")+folder.wstring()+L"\n\n문서 폴더를 열까요?";}
    void showAbout(){if(MessageBoxW(window,aboutText().c_str(),L"HBEngine 정보",MB_YESNO|MB_ICONINFORMATION)!=IDYES)return;auto docs=engineFolder()/"docs";if(!fs::exists(docs))docs=engineFolder().parent_path().parent_path()/"docs";ShellExecuteW(window,L"open",docs.c_str(),nullptr,nullptr,SW_SHOWNORMAL);}
    // Editor-wide keys and mouse buttons the accelerator table cannot express: Ctrl+F per panel, mouse back/forward and
    // Backspace in the content browser.
    // Unreal viewport keys (W/E/R/F/G/Space, [ ]) work anywhere in the editor except while typing or while the right button flies a viewport.
    bool letterShortcut(const MSG& message){
        const bool flyingNow=viewportFlying();
            if(message.message==WM_KEYDOWN&&!flyingNow&&sceneOpen()&&!sourceMode&&!(GetKeyState(VK_CONTROL)&0x8000)&&!(GetKeyState(VK_MENU)&0x8000)){
                wchar_t kind[32]{};if(const HWND focus=GetFocus())GetClassNameW(focus,kind,32);
                const bool typing=!lstrcmpiW(kind,L"Edit")||!lstrcmpiW(kind,L"ComboBox")||!lstrcmpiW(kind,L"SysListView32")||!lstrcmpiW(kind,L"SysTreeView32");
                const auto key=message.wParam;const Command shortcut=typing?Command(0):key=='W'?ToolMove:key=='E'?ToolRotate:key=='R'?ToolScale:key=='F'?FocusActor:key=='G'?GameViewToggle:key==VK_SPACE?Command(1):Command(0);
                if(shortcut==Command(1)&&(GetKeyState(VK_SHIFT)&0x8000)){perform(MaximizeViewport);return true;}
                if(!typing&&(key==VK_OEM_4||key==VK_OEM_6)&&GetAncestor(message.hwnd,GA_ROOT)==window){perform(key==VK_OEM_6?GridLarger:GridSmaller);return true;}
                if(shortcut==Command(1)){const auto& tool=viewport.transformTool();perform(tool=="translate"?ToolRotate:tool=="rotate"?ToolScale:ToolMove);return true;}
                if(shortcut!=Command(0)&&GetAncestor(message.hwnd,GA_ROOT)==window){try{perform(shortcut);}catch(const std::exception& error){report(error);}return true;}
            }
        return false;
    }
    bool editorKeys(const MSG& message){
        if(message.message==WM_KEYDOWN&&message.wParam=='F'&&(GetKeyState(VK_CONTROL)&0x8000)&&!(GetKeyState(VK_SHIFT)&0x8000)&&GetAncestor(message.hwnd,GA_ROOT)==window){POINT at{};RECT r{};GetWindowRect(message.hwnd,&r);at={(r.left+r.right)/2,(r.top+r.bottom)/2};ScreenToClient(window,&at);bool docked=false;for(const auto& [slot,rect]:dockRects)docked=docked||PtInRect(&rect,at);if(docked||sceneOpen()){perform(FocusSearch);return true;}}
        if(message.message==WM_XBUTTONUP&&GetAncestor(message.hwnd,GA_ROOT)==window){POINT at{short(LOWORD(message.lParam)),short(HIWORD(message.lParam))};MapWindowPoints(message.hwnd,window,&at,1);const auto& content=dockRects[dockSlotOf("content")];if(PtInRect(&content,at)||message.hwnd==files||message.hwnd==folderTree){perform(GET_XBUTTON_WPARAM(message.wParam)==XBUTTON1?FolderBack:FolderForward);return true;}}
        if(message.message==WM_KEYDOWN&&message.wParam==VK_BACK&&(message.hwnd==files||message.hwnd==folderTree)){perform(Up);return true;}
        return false;
    }
    void setCameraLens(double fov,double nearClip,double farClip){cameraFov=std::clamp(fov,5.0,170.0);cameraNear=std::clamp(nearClip,.001,100.0);cameraFar=std::clamp(farClip,cameraNear*2,1e7);char text[96];std::snprintf(text,sizeof(text),"시야각 %g° · 근평면 %g · 원평면 %g",cameraFov,cameraNear,cameraFar);statusText(wide(text).c_str());saveLayout();queueViewport();}
    static constexpr int speedLevels=20;static double speedScale(int speed){static const double scales[speedLevels]={.03,.05,.08,.12,.18,.25,.35,.5,.7,1,1.4,2,2.8,4,5.6,8,11,16,23,32};return scales[std::clamp(speed,1,speedLevels)-1];}
    std::vector<std::string> closedTabs;int tabMenuIndex=-1; // Recently closed document paths (newest last); tab the tab menu was opened on.
    bool openLast=true; // Open the most recent project when the editor starts without one.
    bool snapOn=false;double snapGrid=.5,snapAngle=15,snapScale=.25;HMENU snapMenu=nullptr;HWND hierarchySearch=nullptr,detailsSearch=nullptr;std::string hierarchyQuery;
    Json selectedIds()const{Json out=Json::array();if(!sceneSelection.empty())out.push_back(sceneSelection);for(const auto& id:sceneExtra)out.push_back(id);return out;}
    static void useLightTheme(){
        lightTheme=true;EditorPanelBase::Theme::active()=EditorPanelBase::Theme::light();
        bgColor=RGB(0xf0,0xf0,0xf0);panelColor=RGB(0xe8,0xe8,0xe8);fieldColor=RGB(0xff,0xff,0xff);lineColor=RGB(0xc4,0xc4,0xc4);textColor=RGB(0x20,0x20,0x20);mutedColor=faintColor=RGB(0x6a,0x6a,0x6a);accentColor=RGB(0x00,0x66,0xd0);
        tabColor=RGB(0xe2,0xe2,0xe2);cardColor=RGB(0xf7,0xf7,0xf7);hotColor=RGB(0xe0,0xe8,0xf2);pickColor=RGB(0xc6,0xdc,0xf6);thumbColor=RGB(0xe6,0xe6,0xe6);menuHotColor=RGB(0xd8,0xe4,0xf2);strongTextColor=RGB(0x10,0x10,0x10);
        for(HBRUSH* b:{&tabBrush,&bgBrush,&fieldBrush,&panelBrush,&lineBrush,&accentBrush})DeleteObject(*b);
        tabBrush=CreateSolidBrush(tabColor);bgBrush=CreateSolidBrush(bgColor);fieldBrush=CreateSolidBrush(fieldColor);panelBrush=CreateSolidBrush(panelColor);lineBrush=CreateSolidBrush(lineColor);accentBrush=CreateSolidBrush(accentColor);
    }
    static float tone(float v){return lightTheme?1.f-v*.4f:v;}
    static const wchar_t* controlTheme(){return lightTheme?L"Explorer":L"DarkMode_Explorer";}
    int S(int value)const{return MulDiv(value,int(uiDpi),96);}
    std::string languageSaved="ko"; // 보기 > 언어: "ko" or "en", applied at the next start
    bool viewportFlying(){if(viewport.flying())return true;for(auto& [owner,item]:documentWindows)if(item.sceneView&&item.sceneView->flying())return true;return false;}
    std::string lastViewportWarning,drawerPrevious;
    bool showBounds=false;Json lastViewStats=Json::object();Json lastCameraPosition=Json::array({0,0,0});
    std::string previewShape="sphere"; // 보기 > 머테리얼 미리보기 도형
    Json lastReferences=Json::array();
    int autosaveSeconds=30; // 편집 > 편집기 환경 설정 > 자동 저장 간격 (0 = off)
    void applyAutosave(){if(!window)return;KillTimer(window,13);if(autosaveSeconds>0)SetTimer(window,13,UINT(autosaveSeconds)*1000,nullptr);if(HMENU m=GetMenu(window))CheckMenuRadioItem(m,Autosave30,AutosaveOff,autosaveSeconds==60?Autosave60:autosaveSeconds==300?Autosave300:autosaveSeconds<=0?AutosaveOff:Autosave30,MF_BYCOMMAND);}
    std::string playSimulate; // Simulate: editor camera pose for the play window's free camera
    bool lightThemeSaved=false; // saved choice; the running editor keeps the theme it started with
    std::string lastScreenshot; // last F9 screenshot path
    std::map<std::string,std::vector<std::string>> favoriteFolders; // project file -> content folders pinned in the folder tree
    Json lastFolderRows=Json::array();
    Json lastFindResults=Json::array();std::string playSize="1280x720";int playPlayers=1;double lastMeasure=-1; // find-in-blueprints results, play window size, last measured distance
    WINDOWPLACEMENT fullscreenPlacement{sizeof(WINDOWPLACEMENT)};bool editorFullscreen=false; // F11 editor fullscreen
    std::size_t outlinerFolders=0; // folder rows in the last outliner refresh
    bool viewportMaximized=false; // Shift+Space: hide the dock panels so the scene fills the window (Unity maximize / Unreal immersive).
    int browserSort=0;double tileScale=1;HMENU browserViewMenu=nullptr; // Content browser order (name, type, modified, size) and thumbnail size.
    int T(int value)const{return S(int(value*tileScale+.5));}
    HIMAGELIST assetIcons=nullptr;
    std::optional<std::string> queuedFolder;
    int64_t contentScanId=0;
    HINSTANCE instance;
    HFONT font=nullptr;
    HANDLE childInput=nullptr,childOutput=nullptr,job=nullptr;
    std::string buffered,folder,view="event",graphSelection;
    std::vector<std::string> folderHistory;
    std::size_t folderPosition=0;
    std::wstring projectTitle;
    fs::path projectRoot;
    Json entries=Json::array(),document=Json::object(),model=Json::object(),fieldPath=Json::array(),fields=Json::array(),recent=Json::array(),graphInputs=Json::array();
    EditorGraphPanel graph;
    EditorFormPanel form;
    EditorTreePanel hierarchy;
    EditorListPanel console,historyList,profilerList,sourceList;bool sourceShown=false;Json sourceStatus;bool profilerShown=false,profileSeen=false;
    EditorScenePanel viewport,previewViewport;
    EditorAssetCanvas assetCanvas;
    Json sceneRows=Json::array(),cameraRows=Json::array(),cameraInput;
    std::set<std::string> folded;
    std::string sceneSelection,cameraId;
    std::string cameraDirection;
    bool cameraOutputs=false;
    Json inspectedBase=Json::array();
    bool viewportPreparing=false;
    bool viewportQueued=false;
    bool previewOpen=false,foliageSelect=false;
    Json worldBrush={{"mode","raise"},{"radius",2.0},{"strength",1.0},{"height",0.0},{"layer",0}};
    Json foliageBrush={{"radius",5.0},{"count",24},{"minDistance",0.5}};
    std::map<int,std::vector<int>> worldFaces;
    std::set<int> worldVertices;
    std::set<std::array<int,2>> worldEdges;
    unsigned meshSelectionMode=0,meshUVChannel=0;
    bool meshUVOpen=false,meshAtlasRunning=false;
    Json meshUVCenter;
    double meshUVZoom=1,meshUVUnit=1;
    std::set<std::string> worldInstances;
    Json previewInput;
    Json widgetPreview;
    std::string widgetSelection,widgetRevision;
    std::string timelineTrack,timelineItem;
    std::string selectedTransition,draggedTab;
    int timelineKey=-1;
    int timelineChannel=-1;
    bool curveView=false;
    std::array<long long,2> tileOrigin{};
    std::string tileLayer,tileTool="brush";
    Json tileAtlasSource;
    int tileIndex=0;
    HWND dockDragControl=nullptr;
    POINT tabDragStart{};
    bool tabDragging=false;
    unsigned imageIndex=0,imageLevel=0;
    ULONGLONG spritePlayStart=0;
    int spriteFrame=-1;
    bool audioPreviewPlaying=false;
    fs::path layoutFile;
    fs::path playLauncher,playRuntimeRoot,editorProfile,projectFile;
    fs::path takeOutput,audioOutput,audioProject;
    std::wstring takeName,audioName;
    std::set<std::string> editorHidden;std::string playSpawn;HANDLE playProcess=nullptr;bool playPaused=false;std::uintmax_t playLogOffset=0;
    unsigned playBreaks=0;
    Json playDebug;
    bool atBreakpoint=false;
    DWORD playPid=0;
    bool stopPlayRequested=false;
    bool closeAfterPlay=false;
    HANDLE playJob=nullptr,peerJob=nullptr;int peerCount=0; // peers: the other windows of a play with several players; they close themselves when the first one ends
    bool building=false,checkingBuild=false;
    Json graphClipboard;
    std::wstring graphSearchProbe;
    std::string draggedAsset,folderTreePath;
    Json browserFolders=Json::array(),assetTypes=Json::array();
    bool browserTiles=false,refreshingFolders=false;
    bool layoutMaximized=false;
    bool consoleVisible=false,contentDetachedOnStart=false;
    Json logItems=Json::array();Json componentClipboard,transformClipboard;int aiRevision=0;int particleRestartSerial=0;
    // Output log (Unity console / Unreal output log): severity 0 info, 1 warning, 2 error.
    struct LogEntry{std::string text,time;int severity=0,count=1;};std::vector<LogEntry> logEntries;bool logShow[3]{true,true,true},logCollapse=false;
    std::uint64_t logRevision=0;
    unsigned browsePercent=24,inspectorPercent=25,splitPercent=43,lowerSplitPercent=43;
    enum class Divider {None,Browser,Inspector,Documents,LowerDocuments,DockLeft,DockRight,DockBottom};
    Divider divider=Divider::None;
    HWND dividerOwner=nullptr;
    int dividerStart=0,dividerSpan=1,inspectorSpan=1,splitSpan=1,lowerSplitSpan=1;
    unsigned dividerInitial=0;
    std::uint64_t formRevision=0;
    bool sourceMode=false,updating=false,sourceChanged=false,acceptance=false,waiting=false;
    enum Command {OpenProject=100,NewProject,Save,CloseDocument,Undo,Redo,Detach,ToggleSource,AddNode,Up,Search,Assets,Tabs,Source,Palette,Views,Status,NewAsset,AddActor,AddComponent,DeleteActor,FocusActor,AddWidget,ResetLayout,WideInspector,WideBrowser,Recovery,AddVariable,AddFunction,AddMacro,ImportAsset,DuplicateActor,CheckBuild,BuildGame,RunBuild,CancelBuild,PreviewAsset,DetachContent,ShowConsole,PlayScene,StopPlay,EditBuildProfile,AddSequenceTrack,PinDocument,NewFolder,CopyBuildProfile,DeleteBuildProfile,PickImageView,RecentBase=200};
    struct DocumentWindow {
        HWND editor=nullptr,save=nullptr,toggle=nullptr,viewPicker=nullptr,palette=nullptr,status=nullptr;
        std::unique_ptr<EditorGraphPanel> graph;
        std::unique_ptr<EditorFormPanel> graphForm,assetForm;
        std::unique_ptr<EditorScenePanel> sceneView;
        Json doc,model,inputs=Json::array(),assetFields=Json::array(),assetPath=Json::array();
        Json sceneInput;
        std::string view="event",selection,surface,cameraId,cameraDirection;
        bool cameraOutputs=false,assetPreview=false;
        bool sceneQueued=false;
        std::uint64_t inputRevision=0;
        bool updating=false,draft=false,source=false;
    };
    std::map<HWND,DocumentWindow> documentWindows;
    std::map<std::string,EditorScenePanel*> sceneSurfaces;
    unsigned nextSceneSurface=1;
    HWND splitDocument=nullptr,lowerSplitDocument=nullptr;
    bool splitBelow=false;
    RECT splitTarget{},belowTarget{},splitDivider{},lowerSplitDivider{},inspectorDivider{};
    std::shared_ptr<EditorD3D12Surface::Graphics> graphics;
    enum DocumentControl {DocSource=1,DocSave=2,DocToggle=3,DocView=4,DocPalette=5,DocAdd=6,DocReload=7,DocDock=8};
    static constexpr Command EditTransition=static_cast<Command>(190);
    static constexpr Command EditSequenceCurve=static_cast<Command>(191);
    static constexpr Command SplitDocument=static_cast<Command>(192);
    static constexpr Command ShowCurve=static_cast<Command>(193);
    static constexpr Command RecordTake=static_cast<Command>(194);
    static constexpr Command EditTileBrush=static_cast<Command>(195);
    static constexpr Command EditSpriteFrames=static_cast<Command>(196);
    static constexpr Command PlaySpriteAnimation=static_cast<Command>(197);
    static constexpr Command ShowAudioWaveform=static_cast<Command>(198);
    static constexpr Command PlayAudioPreview=static_cast<Command>(199);
    static constexpr Command RefreshMaterialFunction=static_cast<Command>(189);
    static constexpr Command SplitDocumentBelow=static_cast<Command>(188);
    static constexpr Command NewCppClass=static_cast<Command>(187);
    static constexpr Command CompileCpp=static_cast<Command>(186);
    static constexpr Command ExternalCpp=static_cast<Command>(185);
    static constexpr Command ReloadCpp=static_cast<Command>(1483),DebugCpp=static_cast<Command>(1484);
    static constexpr Command CppBlueprint=static_cast<Command>(184);
    static constexpr Command FolderBack=static_cast<Command>(183);
    static constexpr Command FolderForward=static_cast<Command>(182);
    static constexpr Command FolderPath=static_cast<Command>(181);
    static constexpr Command RenameAsset=static_cast<Command>(180);
    static constexpr Command WidgetAnchor=static_cast<Command>(179);
    static constexpr Command WidgetMobile=static_cast<Command>(178);
    static constexpr Command TranslateActor=static_cast<Command>(177),RotateActor=static_cast<Command>(176),ScaleActor=static_cast<Command>(175);
    static constexpr Command AddDispatcher=static_cast<Command>(174),AddInterface=static_cast<Command>(173);
    static constexpr Command ContinuePlay=static_cast<Command>(172),StepPlay=static_cast<Command>(171);
    static constexpr Command EditSymbol=static_cast<Command>(170);
    static constexpr Command ContentFolders=static_cast<Command>(169),ContentType=static_cast<Command>(168),ContentRecursive=static_cast<Command>(167),ContentTiles=static_cast<Command>(166);
    static const std::array<std::pair<const char*,const wchar_t*>,8>& viewportDirections(){
        static const std::array<std::pair<const char*,const wchar_t*>,8> values={{{"3d",L"원근"},{"2d",L"2D · XY"},{"top",L"위"},{"bottom",L"아래"},{"front",L"앞"},{"back",L"뒤"},{"left",L"왼쪽"},{"right",L"오른쪽"}}};
        return values;
    }
    static constexpr Command ModelSettings=static_cast<Command>(165),ModelSubassets=static_cast<Command>(164),ModelReimport=static_cast<Command>(163),ModelFocus=static_cast<Command>(162);
    static constexpr Command EditTakeInheritance=static_cast<Command>(161),ApplyTakePreset=static_cast<Command>(160),CreateTakePreset=static_cast<Command>(159);
    static constexpr Command InspectPlay=static_cast<Command>(158),RecordAudio=static_cast<Command>(157),SaveCapturedMix=static_cast<Command>(156);
    static constexpr Command ConfigureWorld=static_cast<Command>(155),EditWorld=static_cast<Command>(154);
    static constexpr Command MeshSelection=static_cast<Command>(153),MeshAdvanced=static_cast<Command>(152);
    static constexpr Command MeshUVView=static_cast<Command>(151),MeshUVFit=static_cast<Command>(150);
    // Help sits outside the 100–199 command block and the recent-project range.
    static constexpr Command ShowHelp=static_cast<Command>(900),ShowShortcuts=static_cast<Command>(901),
        DeleteAsset=static_cast<Command>(902),ScaleAuto=static_cast<Command>(910),Scale100=static_cast<Command>(911),Scale125=static_cast<Command>(912),Scale150=static_cast<Command>(913),Scale175=static_cast<Command>(914),Scale200=static_cast<Command>(915),CopyActor=static_cast<Command>(907),PasteActor=static_cast<Command>(908),MoveAsset=static_cast<Command>(909),SnapToggle=static_cast<Command>(916),SnapGridFirst=static_cast<Command>(917),SnapGridLast=static_cast<Command>(921),SnapAngleFirst=static_cast<Command>(922),SnapAngleLast=static_cast<Command>(925),HierarchySearch=static_cast<Command>(930),DockTabs=static_cast<Command>(931),CreateItem=static_cast<Command>(932),FindAsset=static_cast<Command>(933),ToolMove=static_cast<Command>(934),ToolRotate=static_cast<Command>(935),ToolScale=static_cast<Command>(936),QuickCube=static_cast<Command>(937),QuickSphere=static_cast<Command>(938),QuickLight=static_cast<Command>(939),RenameActor=static_cast<Command>(940),DetachActor=static_cast<Command>(941),OpenAsset=static_cast<Command>(942),RevealAsset=static_cast<Command>(943),CopyAssetPath=static_cast<Command>(944),PrefabApply=static_cast<Command>(903),PrefabRevert=static_cast<Command>(904),PrefabRefresh=static_cast<Command>(905),PrefabUnpack=static_cast<Command>(906);
    static constexpr Command ShowTests=static_cast<Command>(1480),ShowPlugins=static_cast<Command>(1481),ShowEditorScripts=static_cast<Command>(1482),ShowPublish=static_cast<Command>(1479),ShowPerformance=static_cast<Command>(1486);ProjectToolsWindow projectTools;
    static constexpr Command ShowBuildReport=static_cast<Command>(1494);
    static constexpr Command ShowWorldMap=static_cast<Command>(1485),BakePlacement=static_cast<Command>(1496);WorldMapWindow worldMap;
    static constexpr Command PlayPlayers1=static_cast<Command>(1490),PlayPlayers4=static_cast<Command>(1493),BuildServer=static_cast<Command>(1495),ToggleFps=static_cast<Command>(950),CameraSpeedFirst=static_cast<Command>(1110),CameraSpeedLast=static_cast<Command>(1129),ConsoleInput=static_cast<Command>(960),GameViewToggle=static_cast<Command>(961),GridToggle=static_cast<Command>(962),ViewLit=static_cast<Command>(963),ViewUnlit=static_cast<Command>(964),ViewWireframe=static_cast<Command>(965),QuadToggle=static_cast<Command>(966),SpaceToggle=static_cast<Command>(967),SurfaceSnapToggle=static_cast<Command>(968),DropToFloor=static_cast<Command>(969),PilotToggle=static_cast<Command>(970),ShowHistory=static_cast<Command>(971),ShowProfiler=static_cast<Command>(977),ProjectSettings=static_cast<Command>(974),PivotToggle=static_cast<Command>(975),CommandPalette=static_cast<Command>(976),BakeLighting=static_cast<Command>(978),NavigationToggle=static_cast<Command>(979),BakeNavMesh=static_cast<Command>(980),SaveNamedLayout=static_cast<Command>(981),ShowSource=static_cast<Command>(983),RebindShortcut=static_cast<Command>(984),ResetShortcuts=static_cast<Command>(985),CollisionToggle=static_cast<Command>(986),SelectAllActors=static_cast<Command>(991),SaveAllDocuments=static_cast<Command>(994),ResetPosition=static_cast<Command>(996),DetailsSearch=static_cast<Command>(1001),DuplicateAsset=static_cast<Command>(1002),HideSelected=static_cast<Command>(1003),ShowAllHidden=static_cast<Command>(1004),IsolateSelected=static_cast<Command>(1005),BusyCancel=static_cast<Command>(1006),CollisionLayers=static_cast<Command>(1007),PlayFromHere=static_cast<Command>(1008),FrameAll=static_cast<Command>(1009),CopyTransform=static_cast<Command>(1011),PasteTransform=static_cast<Command>(1012),ShowReferences=static_cast<Command>(1013),OpenLastToggle=static_cast<Command>(1014),CloseOtherTabs=static_cast<Command>(1015),CloseTabsRight=static_cast<Command>(1016),CloseAllTabs=static_cast<Command>(1017),ReopenClosedTab=static_cast<Command>(1018),MaximizeViewport=static_cast<Command>(1027),ViewportScreenshot=static_cast<Command>(1028),ShowAbout=static_cast<Command>(1029),LightThemeToggle=static_cast<Command>(1030),LanguageKorean=static_cast<Command>(1031),LanguageEnglish=static_cast<Command>(1032),ShowTabList=static_cast<Command>(1061),CollapseToFunction=static_cast<Command>(1062),SimulateScene=static_cast<Command>(1068),Autosave30=static_cast<Command>(1069),Autosave60=static_cast<Command>(1070),Autosave300=static_cast<Command>(1071),AutosaveOff=static_cast<Command>(1072),SnapScaleFirst=static_cast<Command>(1073),SnapScaleLast=static_cast<Command>(1076),ShowPanelFirst=static_cast<Command>(1077),ShowPanelLast=static_cast<Command>(1083),CutActor=static_cast<Command>(1085),ClearRecent=static_cast<Command>(1086),OpenDocsFirst=static_cast<Command>(1087),OpenDocsLast=static_cast<Command>(1089),ExitEditor=static_cast<Command>(1090),PreviewShapeFirst=static_cast<Command>(1091),PreviewShapeLast=static_cast<Command>(1095),NewScene=static_cast<Command>(1096),SelectChildren=static_cast<Command>(1097),FindReferences=static_cast<Command>(1098),ShowBoundsToggle=static_cast<Command>(1099),ContentDrawer=static_cast<Command>(1101),CameraTransform=static_cast<Command>(1100),CollapseToMacro=static_cast<Command>(1063),AlignNodesLeft=static_cast<Command>(1064),AlignNodesTop=static_cast<Command>(1065),DistributeNodesH=static_cast<Command>(1066),DistributeNodesV=static_cast<Command>(1067),MoveToFolder=static_cast<Command>(1033),RemoveFromFolder=static_cast<Command>(1034),ExpandAllOutliner=static_cast<Command>(1035),CollapseAllOutliner=static_cast<Command>(1036),SelectSimilar=static_cast<Command>(1037),SnapSelectionToGrid=static_cast<Command>(1038),BatchRename=static_cast<Command>(1039),FavoriteToggle=static_cast<Command>(1040),ReplaceWithAsset=static_cast<Command>(1041),FindInBlueprints=static_cast<Command>(1042),PlaySize720=static_cast<Command>(1043),PlaySize1080=static_cast<Command>(1044),PlaySize540=static_cast<Command>(1045),PlaySize360=static_cast<Command>(1046),MeasureSelection=static_cast<Command>(1047),NextTab=static_cast<Command>(1048),PreviousTab=static_cast<Command>(1049),BrowseToAsset=static_cast<Command>(1050),EditActorAsset=static_cast<Command>(1051),EditorFullscreen=static_cast<Command>(1052),FocusSearch=static_cast<Command>(1053),RefreshContent=static_cast<Command>(1054),GridSmaller=static_cast<Command>(1055),GridLarger=static_cast<Command>(1056),ViewPerspective=static_cast<Command>(1057),ViewFront=static_cast<Command>(1058),ViewTop=static_cast<Command>(1059),ViewSide=static_cast<Command>(1060),SortByName=static_cast<Command>(1019),SortByKind=static_cast<Command>(1020),SortByModified=static_cast<Command>(1021),SortBySize=static_cast<Command>(1022),TileSmall=static_cast<Command>(1023),TileMedium=static_cast<Command>(1024),TileLarge=static_cast<Command>(1025),TileHuge=static_cast<Command>(1026),GroupSelection=static_cast<Command>(1010),ResetRotation=static_cast<Command>(997),ResetScale=static_cast<Command>(998),SaveDocumentAs=static_cast<Command>(995),DeselectActors=static_cast<Command>(992),InvertSelection=static_cast<Command>(993),GenerateLods=static_cast<Command>(987),StreamingToggle=static_cast<Command>(988),ParticlePlayToggle=static_cast<Command>(989),ParticleRestart=static_cast<Command>(990),LoadNamedLayout=static_cast<Command>(982),PauseGame=static_cast<Command>(972),StepGameFrame=static_cast<Command>(973);
    HWND busyBar=nullptr,busyCancel=nullptr;Command busyCommand=Command(0);int busyJobs=0;
    // Blueprint authoring and debugging: 1130-1145.
    static constexpr Command AddLocalVariable=static_cast<Command>(1130),EditVariables=static_cast<Command>(1131),StepOverPlay=static_cast<Command>(1132),StepOutPlay=static_cast<Command>(1133),DebugObject=static_cast<Command>(1134),CompareGraph=static_cast<Command>(1135),NextGraphChange=static_cast<Command>(1136),AddBookmark=static_cast<Command>(1137),GoBookmark=static_cast<Command>(1138),DeleteBookmark=static_cast<Command>(1139),DenseCancel=static_cast<Command>(1146);
    bool denseBuilding=false;int denseSerial=0;
    Json diffRows=Json::array(),diffRevision;std::string diffPath;std::size_t diffAt=0;
    static constexpr Command MeshAtlasStart=static_cast<Command>(149),MeshAtlasCancel=static_cast<Command>(148);
    static constexpr UINT redockMessage=WM_APP+41;
    HMENU recentMenu=nullptr;

    static std::wstring controlText(HWND control){
        const int n=GetWindowTextLengthW(control);std::wstring value(n+1,0);
        GetWindowTextW(control,value.data(),n+1);value.resize(n);return value;
    }
    void startWorker(const fs::path& node,const fs::path& script,const fs::path& profile){
        SECURITY_ATTRIBUTES inheritable{sizeof(inheritable),nullptr,TRUE};
        HANDLE readInput=nullptr,writeOutput=nullptr,log=nullptr;
        PROCESS_INFORMATION process{};
        const auto release=[&](){for(auto handle:{readInput,writeOutput,log,process.hThread,process.hProcess})if(handle&&handle!=INVALID_HANDLE_VALUE)CloseHandle(handle);};
        try{
            if(!CreatePipe(&readInput,&childInput,&inheritable,0)||!CreatePipe(&childOutput,&writeOutput,&inheritable,0))throw std::runtime_error("Native editor pipes");
            if(!SetHandleInformation(childInput,HANDLE_FLAG_INHERIT,0)||!SetHandleInformation(childOutput,HANDLE_FLAG_INHERIT,0))throw std::runtime_error("Native editor pipe handles");
            log=CreateFileW((profile/L"Sessions"/(std::to_wstring(GetCurrentProcessId())+L"-native.log")).c_str(),GENERIC_WRITE,FILE_SHARE_READ,&inheritable,CREATE_ALWAYS,FILE_ATTRIBUTE_NORMAL,nullptr);
            if(log==INVALID_HANDLE_VALUE)throw std::runtime_error("Native editor log");
            STARTUPINFOW startup{sizeof(startup)};startup.dwFlags=STARTF_USESTDHANDLES;startup.hStdInput=readInput;startup.hStdOutput=writeOutput;startup.hStdError=log;
            job=CreateJobObjectW(nullptr,nullptr);JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};
            limits.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            if(!job||!SetInformationJobObject(job,JobObjectExtendedLimitInformation,&limits,sizeof(limits)))throw std::runtime_error("Native editor job");
            auto command=quote(node.wstring())+L" "+quote(script.wstring());
            if(!CreateProcessW(node.c_str(),command.data(),nullptr,nullptr,TRUE,CREATE_NO_WINDOW|CREATE_SUSPENDED,nullptr,script.parent_path().c_str(),&startup,&process))throw std::runtime_error("Native editor worker");
            if(!AssignProcessToJobObject(job,process.hProcess)||ResumeThread(process.hThread)==DWORD(-1)){TerminateProcess(process.hProcess,1);throw std::runtime_error("Native editor process ownership");}
        }catch(...){release();throw;}
        release();
    }
    void send(const Json& packet){
        auto message=packet.dump()+"\n";
        for(std::size_t at=0;at<message.size();){
            DWORD bytes=0;
            if(!WriteFile(childInput,message.data()+at,DWORD(std::min<std::size_t>(message.size()-at,65536)),&bytes,nullptr)||!bytes)throw std::runtime_error("편집기 서비스가 종료됐어요.");
            at+=bytes;
        }
    }
    Json request(const char* method,Json params=Json::object()){
        if(waiting)throw std::runtime_error("편집기 작업이 실행 중이에요.");
        waiting=true;
        struct Reset {bool& flag;~Reset(){flag=false;}} reset{waiting};
        send({{"method",method},{"params",std::move(params)}});
        for(;;){
            auto end=buffered.find('\n');
            while(end==std::string::npos){
                char data[32768];DWORD bytes=0;
                if(!ReadFile(childOutput,data,sizeof(data),&bytes,nullptr)||!bytes)throw std::runtime_error("편집기 서비스 응답을 읽지 못했어요.");
                const auto old=buffered.size();buffered.append(data,bytes);end=buffered.find('\n',old);
            }
            const auto reply=Json::parse(buffered.substr(0,end));
            buffered.erase(0,end+1);
            if(reply.value("channel",std::string())=="hb.render"){
                Json result={{"channel","hb.render"},{"id",reply.at("id")},{"surface",reply.at("surface")},{"ok",true}};
                try{
                    const auto surface=reply.at("surface").get<std::string>();
                    if(surface=="native-editor")result["value"]=viewport.render(reply,acceptance);
                    else if(surface=="native-preview")result["value"]=previewViewport.render(reply,acceptance);
                    else if(const auto scene=sceneSurfaces.find(surface);scene!=sceneSurfaces.end())result["value"]=scene->second->render(reply,acceptance);
                    else throw std::runtime_error("Native editor render surface");
                }
                catch(const std::exception& error){result["ok"]=false;result["error"]=error.what();}
                send(result);continue;
            }
            if(!reply.at("ok").get<bool>())throw std::runtime_error(reply.at("error").get<std::string>());
            return reply.at("value");
        }
    }
    HWND control(const wchar_t* type,const wchar_t* title,DWORD style,Command id){
        const auto result=CreateWindowExW(0,type,title,WS_CHILD|WS_VISIBLE|style,0,0,1,1,window,HMENU(INT_PTR(id)),instance,nullptr);
        if(!result)throw std::runtime_error("Native editor control");
        SendMessageW(result,WM_SETFONT,WPARAM(font),TRUE);return result;
    }
    void makeControls(){
        INITCOMMONCONTROLSEX controls{sizeof(controls),ICC_TAB_CLASSES|ICC_LISTVIEW_CLASSES|ICC_TREEVIEW_CLASSES|ICC_HOTKEY_CLASS};InitCommonControlsEx(&controls);
        font=CreateFontW(-13,0,0,0,FW_NORMAL,FALSE,FALSE,FALSE,DEFAULT_CHARSET,0,0,CLEARTYPE_QUALITY,0,L"Segoe UI");
        search=control(L"EDIT",L"",WS_BORDER|ES_AUTOHSCROLL,Search);
        consoleInput=control(L"EDIT",L"",WS_BORDER|ES_AUTOHSCROLL,ConsoleInput);SendMessageW(consoleInput,EM_SETCUEBANNER,TRUE,LPARAM(hb::editor_english::translate(std::wstring(L"명령 입력 (help)")).c_str()));
        busyBar=CreateWindowExW(0,PROGRESS_CLASSW,L"",WS_CHILD|PBS_MARQUEE,0,0,10,10,window,nullptr,instance,nullptr);busyCancel=control(L"BUTTON",L"취소",BS_PUSHBUTTON,BusyCancel);ShowWindow(busyCancel,SW_HIDE);
        detailsSearch=control(L"EDIT",L"",WS_BORDER|ES_AUTOHSCROLL,DetailsSearch);SendMessageW(detailsSearch,EM_SETCUEBANNER,TRUE,LPARAM(hb::editor_english::translate(std::wstring(L"속성 검색")).c_str()));
        hierarchySearch=control(L"EDIT",L"",WS_BORDER|ES_AUTOHSCROLL,HierarchySearch);SendMessageW(hierarchySearch,EM_SETCUEBANNER,TRUE,LPARAM(hb::editor_english::translate(std::wstring(L"오브젝트 검색")).c_str()));SendMessageW(search,EM_SETCUEBANNER,TRUE,LPARAM(hb::editor_english::translate(std::wstring(L"에셋 검색")).c_str()));
        folderBack=control(L"BUTTON",L"←",BS_PUSHBUTTON,FolderBack);
        folderForward=control(L"BUTTON",L"→",BS_PUSHBUTTON,FolderForward);
        folderPath=control(L"BUTTON",L"프로젝트",BS_LEFT,FolderPath);
        EnableWindow(folderBack,FALSE);EnableWindow(folderForward,FALSE);
        folderTree=control(WC_TREEVIEWW,L"",WS_BORDER|TVS_HASLINES|TVS_LINESATROOT|TVS_HASBUTTONS|TVS_SHOWSELALWAYS,ContentFolders);
        SendMessageW(folderTree,CCM_SETUNICODEFORMAT,TRUE,0);
        assetType=control(L"COMBOBOX",L"",CBS_DROPDOWNLIST|WS_VSCROLL,ContentType);
        assetRecursive=control(L"BUTTON",L"하위",BS_AUTOCHECKBOX,ContentRecursive);
        SendMessageW(assetRecursive,BM_SETCHECK,BST_CHECKED,0);
        assetTiles=control(L"BUTTON",L"격자",BS_AUTOCHECKBOX,ContentTiles);
        SendMessageW(assetType,CB_ADDSTRING,0,LPARAM(L"모든 유형"));SendMessageW(assetType,CB_SETCURSEL,0,0);
        files=control(WC_LISTVIEWW,L"",WS_BORDER|LVS_REPORT|LVS_OWNERDATA|LVS_NOCOLUMNHEADER|LVS_SHOWSELALWAYS|LVS_SHAREIMAGELISTS,Assets);
        SendMessageW(files,CCM_SETUNICODEFORMAT,TRUE,0);
        assetIcons=ImageList_Create(GetSystemMetrics(SM_CXSMICON),GetSystemMetrics(SM_CYSMICON),ILC_COLOR32|ILC_MASK,2,0);
        if(!assetIcons)throw std::runtime_error("콘텐츠 아이콘 목록을 만들지 못했어요.");
        for(auto id:{SIID_FOLDER,SIID_DOCNOASSOC}){
            SHSTOCKICONINFO icon{sizeof(icon)};
            if(FAILED(SHGetStockIconInfo(id,SHGSI_ICON|SHGSI_SMALLICON,&icon)))throw std::runtime_error("콘텐츠 아이콘을 읽지 못했어요.");
            const int index=ImageList_AddIcon(assetIcons,icon.hIcon);
            DestroyIcon(icon.hIcon);
            if(index<0)throw std::runtime_error("콘텐츠 아이콘을 등록하지 못했어요.");
        }
        ListView_SetImageList(files,assetIcons,LVSIL_SMALL);
        if(!SetWindowSubclass(files,fileProcedure,1,reinterpret_cast<DWORD_PTR>(this)))throw std::runtime_error("콘텐츠 드래그를 초기화하지 못했어요.");
        LVCOLUMNW column{};column.mask=LVCF_WIDTH;column.cx=240;ListView_InsertColumn(files,0,&column);
        ListView_SetExtendedListViewStyle(files,LVS_EX_DOUBLEBUFFER);setBrowserTiles(true);
        tabs=control(WC_TABCONTROLW,L"",WS_CLIPSIBLINGS,Tabs);
        if(!SetWindowSubclass(tabs,tabProcedure,1,reinterpret_cast<DWORD_PTR>(this)))throw std::runtime_error("문서 탭 입력을 초기화하지 못했어요.");
        dockTabs=control(WC_TABCONTROLW,L"",WS_CLIPSIBLINGS,DockTabs);
        for(const wchar_t* label:{L"콘텐츠 브라우저",L"출력 로그"}){TCITEMW item{};item.mask=TCIF_TEXT;item.pszText=const_cast<wchar_t*>(label);TabCtrl_InsertItem(dockTabs,TabCtrl_GetItemCount(dockTabs),&item);}
        SetWindowSubclass(dockTabs,[](HWND h,UINT m,WPARAM w,LPARAM l,UINT_PTR,DWORD_PTR ref)->LRESULT{if(m==WM_ERASEBKGND)return 1;if(m==WM_PAINT){reinterpret_cast<NativeEditorShell*>(ref)->paintTabs(h);return 0;}return DefSubclassProc(h,m,w,l);},1,reinterpret_cast<DWORD_PTR>(this));
        source=control(L"EDIT",L"",WS_BORDER|WS_VSCROLL|WS_HSCROLL|ES_MULTILINE|ES_WANTRETURN|ES_AUTOVSCROLL|ES_AUTOHSCROLL,Source);
        SendMessageW(source,EM_SETLIMITTEXT,0,0);
        palette=control(L"COMBOBOX",L"",CBS_DROPDOWNLIST|WS_VSCROLL,Palette);
        views=control(L"COMBOBOX",L"",CBS_DROPDOWNLIST|WS_VSCROLL,Views);
        status=control(L"STATIC",L"프로젝트를 열거나 새 프로젝트를 만드세요.",SS_LEFT|SS_CENTERIMAGE,Status);
        // Direct2D chrome: toolbar, scene tool row, outliner/details headings and footer, status strip.
        const auto chromeEvent=[this](const Json& e){try{const auto kind=e.value("event",std::string());const auto id=e.value("id",std::string());
            if(kind=="command")chromeCommand(id,POINT{e.value("x",0),e.value("y",0)});
            else if(kind=="drop"&&id.rfind("dock:",0)==0)dockDrop(id.substr(5),POINT{e.value("x",0),e.value("y",0)});}catch(const std::exception& error){report(error);}};
        for(auto* strip:{&topStrip,&viewStrip,&outlinerTitle,&outlinerHead,&outlinerFoot,&detailsTitle,&statusStrip,&contentStrip,&bottomTabs})strip->attach(window,instance,chromeEvent,"chrome");
        TabCtrl_SetPadding(tabs,S(20),S(4));TabCtrl_SetPadding(dockTabs,S(14),S(4));
        // Dark controls: list/tree colours, dark scrollbars and buttons, push-like toggles instead of light check boxes.
        TreeView_SetBkColor(folderTree,fieldColor);TreeView_SetTextColor(folderTree,textColor);TreeView_SetLineColor(folderTree,lineColor);
        ListView_SetBkColor(files,fieldColor);ListView_SetTextBkColor(files,fieldColor);ListView_SetTextColor(files,textColor);
        for(HWND h:{assetRecursive,assetTiles})SetWindowLongPtrW(h,GWL_STYLE,GetWindowLongPtrW(h,GWL_STYLE)|BS_PUSHLIKE);
        for(HWND h:{folderTree,files,source,folderBack,folderForward,folderPath,assetRecursive,assetTiles,search,hierarchySearch})SetWindowTheme(h,controlTheme(),nullptr);
        for(HWND h:{assetType,palette,views})SetWindowTheme(h,lightTheme?L"CFD":L"DarkMode_CFD",nullptr);
        graph.attach(window,instance,[this](const Json& event){
            try{
                if(event.at("event")=="edit")editGraph(event);
                if(event.at("event")=="nodeMenu")contextMenu({{FindReferences,L"참조 찾기\tShift+Alt+F"},{Command(0),nullptr},{CollapseToFunction,L"함수로 접기"},{CollapseToMacro,L"매크로로 접기"},{Command(0),nullptr},{AlignNodesLeft,L"왼쪽 맞춤\tShift+A"},{AlignNodesTop,L"위쪽 맞춤\tShift+W"},{DistributeNodesH,L"가로 같은 간격"},{DistributeNodesV,L"세로 같은 간격"}},POINT{event.value("x",0),event.value("y",0)});
                if(event.at("event")=="align")alignGraphNodes(event.value("mode",std::string("left")));
                if(event.at("event")=="commentMenu"){static const std::pair<const wchar_t*,const char*> colors[]={{L"초록",u8"#657b59"},{L"파랑",u8"#4a6a9a"},{L"빨강",u8"#9a4a4a"},{L"노랑",u8"#9a8a3a"},{L"보라",u8"#7a5a9a"},{L"회색",u8"#606060"}};HMENU menu=CreatePopupMenu();for(int i=0;i<6;i++)AppendMenuW(menu,MF_STRING,UINT(1+i),(std::wstring(L"주석 색: ")+colors[i].first).c_str());
                    const int choice=popup(menu,POINT{event.value("x",0),event.value("y",0)});DestroyMenu(menu);if(choice>0)editGraph({{"event","edit"},{"action","commentColor"},{"id",event.value("id",std::string())},{"value",colors[choice-1].second}});}
                if(event.at("event")=="activate"&&document.value("kind",std::string())=="blueprint"){const auto id=event.value("id",std::string());std::string target;
                    try{const auto data=Json::parse(document.at("text").get<std::string>());const auto scan=[&](const Json& g){if(g.is_object()&&g.contains("nodes"))for(const auto& n:g.at("nodes"))if(n.value("id",std::string())==id)target=n.value("definitionId",std::string());};scan(data);for(const char* k:{"functions","macros"})for(const auto& d:data.value(k,Json::array()))scan(d);}catch(...){}
                    if(!target.empty())for(const auto& v:model.value("views",Json::array()))if(v.is_array()&&!v.empty()&&v.at(0)==target){view=target;graph.resetView();graphSelection.clear();selectedTransition.clear();refreshGraph();layout();break;}}
                if(event.at("event")=="palette"||event.at("event")=="find")searchGraph(event,graph,model,graphSelection,nullptr);
                if(event.at("event")=="comment"&&document.value("kind",std::string())=="blueprint"){
                    auto input=event;input["action"]="comment";editGraph(input);
                }
                if(event.at("event")=="select"){
                    const auto id=event.at("id").get<std::string>();
                    if(graphSelection!=id&&gameplayGraphOpen())fieldPath=Json::array();
                    selectedTransition.clear();graphSelection=id;refreshGraphInputs();layout();queuePreview();
                }
                if(event.at("event")=="graphicsError")SetWindowTextW(status,wide(event.at("message")).c_str());
                if(event.at("event")=="key"&&event.value("ctrl",false)){
                    const auto key=event.value("key",std::string());
                    if(key=="s")perform(Save);else if(key=="z")perform(Undo);else if(key=="y")perform(Redo);
                    else if(key=="c"||key=="v"||key=="d"||key=="x")graphClipboardAction(key,graph,view,graphSelection,document,nullptr);
                }
            }catch(const std::exception& error){report(error);refreshGraph();}
        });
        form.attach(window,instance,[this](const Json& event){
            try{
                const auto action=event.at("event").get<std::string>();
                if(action=="graphicsError"){SetWindowTextW(status,wide(event.at("message")).c_str());return;}
                if(action=="key"&&event.value("ctrl",false)){
                    const auto key=event.value("key",std::string());
                    if(key=="s")perform(Save);else if(key=="z")perform(Undo);else if(key=="y")perform(Redo);
                    return;
                }
                // Value drags (Details number scrub) send live input events; other input events stay preview-only.
                if(action!="click"&&action!="change"&&!(action=="input"&&event.contains("merge")))return;
                if(event.at("revision")!=formRevision)return;
                const int i=event.at("i");
                if(!selectedTransition.empty()){
                    const auto& field=fields.at(i);
                    Json input={{"view",view},{"id",selectedTransition},{"key",field.at("key")},{"expectedRevision",document.at("revision")}};
                    if(field.contains("index"))input["index"]=field.at("index");
                    if(action=="change")input["value"]=event.contains("checked")?event.at("checked"):event.at("value");
                    auto changed=request("graph.transitionEdit",input);
                    if(field.at("key")=="delete")selectedTransition.clear();
                    showDocument(std::move(changed));return;
                }
                if(rigOpen()){
                    const auto edit=rigEdits.at(i);Json value=event.contains("checked")?event.at("checked"):event.value("value",Json());
                    if(edit.contains("assetKind")){const auto asset=chooseAssetOfKind(edit.at("assetKind"),edit.value("current",std::string()));if(asset.empty())return;value=asset;}
                    editRig(edit,value,event.value("merge",false));return;
                }
                if(document.value("graph",false)&&!gameplayGraphOpen()){
                    const auto edit=graphInputEdit(graphInputs.at(i),graphSelection,event);
                    if(!edit.is_null())editGraph(edit);
                    return;
                }
                if(i==int(fields.size())){if(!fieldPath.empty())fieldPath.erase(fieldPath.end()-1);refreshForm();layout();return;}
                const auto key=fields.at(i).at("key");
                if(fields.at(i).contains("action")){
                    if(action!="click")return;
                    const auto act=fields.at(i).at("action").get<std::string>();const auto component=fields.at(i).value("component",std::string());
                    if(act=="addComponent")perform(AddComponent);
                    else if(act=="copyComponent"){componentClipboard=fields.at(i).at("data");statusText(L"컴포넌트를 복사했어요.");refreshForm();layout();}
                    else if(act=="pasteComponent"){if(componentClipboard.is_object())editScene({{"action","pasteComponent"},{"id",sceneSelection},{"value",componentClipboard}});}
                    else if(act=="pasteComponentValues"){if(componentClipboard.is_object())editScene({{"action","pasteComponentValues"},{"id",sceneSelection},{"key",component},{"value",componentClipboard}});}
                    else if(act.rfind("preset",0)==0){std::string name=act.substr(6);name[0]=char(std::tolower(static_cast<unsigned char>(name[0])));editScene({{"action","particlePreset"},{"id",sceneSelection},{"key",component},{"value",name}});}
                    else if(act=="pickAsset")pickAssetFor(fields.at(i));
                    else if(act=="resetProperty"){Json parts=inspectedBase;for(const auto& p:fieldPath)parts.push_back(p);for(const auto& p:fields.at(i).value("viaParts",Json::array()))parts.push_back(p);showDocument(request("asset.fieldReset",{{"parts",parts},{"key",fields.at(i).at("target")},{"expectedRevision",document.at("revision")}}));}
                    else if(act=="particlePlay")perform(ParticlePlayToggle);else if(act=="particleRestart")perform(ParticleRestart);
                    else if(act=="physicsAsset")showDocument(request("physics.asset",{{"path",document.at("path")},{"id",sceneSelection},{"component",component}}));
                    else if(act=="moveUp"||act=="moveDown")editScene({{"action","moveComponent"},{"id",sceneSelection},{"key",component},{"value",act=="moveUp"?-1:1}});
                    else editScene({{"action",act},{"id",sceneSelection},{"key",component}});
                    return;
                }
                if(action=="click"){for(const auto& p:fields.at(i).value("viaParts",Json::array()))fieldPath.push_back(p);fieldPath.push_back(key);refreshForm();layout();return;}
                Json parts=inspectedBase;
                for(const auto& part:fieldPath)parts.push_back(part);
                if(fields.at(i).contains("via"))parts.push_back(fields.at(i).at("via"));
                for(const auto& p:fields.at(i).value("viaParts",Json::array()))parts.push_back(p);
                Json value=event.contains("checked")?event.at("checked"):event.at("value");
                if(fields.at(i).value("sign",1)<0)value=-(value.is_number()?value.get<double>():std::atof(value.get<std::string>().c_str()));
                showDocument(request("asset.fieldEdit",withOthers({{"parts",parts},{"key",key},{"value",value},{"merge",event.value("merge",false)},{"expectedRevision",document.at("revision")}})));
            }catch(const std::exception& error){report(error);}
        },"asset");
        graphics=std::make_shared<EditorD3D12Surface::Graphics>();
        graph.useD3D12(graphics);form.useD3D12(graphics);
        hierarchy.attach(window,instance,[this](const Json& event){
            try{
                const auto action=event.at("event").get<std::string>();
                if(action=="graphicsError"){SetWindowTextW(status,wide(event.at("message")).c_str());return;}
                if(action=="fold"){
                    const auto id=event.at("id").get<std::string>();
                    if(!folded.erase(id))folded.insert(id);
                    refreshHierarchy();return;
                }
                if(const auto fid=event.value("id",std::string());fid.rfind("folder:",0)==0){
                    if(action=="select"){bool first=!event.value("ctrl",false);for(const auto& row:sceneRows)if(row.value("parent",std::string()).empty()&&"folder:"+row.value("folder",std::string())==fid){selectActor(row.at("id").get<std::string>(),first?0:1);first=false;}queueViewport();}
                    else if(action=="activate"){if(!folded.erase(fid))folded.insert(fid);refreshHierarchy();}
                    else if(action=="contextmenu"){POINT at{};GetCursorPos(&at);contextMenu({{ExpandAllOutliner,L"모두 펼치기"},{CollapseAllOutliner,L"모두 접기"}},at);}
                    return;
                }
                if(action=="reparent"){const auto to=event.value("target",std::string());if(to.rfind("folder:",0)==0){const auto moved=event.value("id",std::string());if(!moved.empty()&&moved.rfind("folder:",0)!=0){for(const auto& row:sceneRows)if(row.at("id")==moved&&!row.value("parent",std::string()).empty())editScene({{"action","reparent"},{"id",moved},{"target",""}});editScene({{"action","folder"},{"id",moved},{"ids",Json::array({moved})},{"value",to.substr(7)}});}return;}}
                if(action=="select"||action=="clear"){
                    selectActor(event.value("id",std::string()),action=="select"?(event.value("ctrl",false)?1:event.value("shift",false)?2:0):0);queueViewport();return;
                }
                if(action=="contextmenu"){
                    const auto id=event.value("id",Json()).is_string()?event.at("id").get<std::string>():std::string();
                    if(!id.empty()&&id!=sceneSelection&&std::find(sceneExtra.begin(),sceneExtra.end(),id)==sceneExtra.end())selectActor(id);else if(id.empty())selectActor("");
                    POINT at{};GetCursorPos(&at);sceneContextMenu(at);return;
                }
                if(action=="activate"){selectActor(event.value("id",std::string()));perform(FocusActor);return;}
                if(action=="visible"&&event.value("ctrl",false)){selectActor(event.value("id",std::string()));perform(IsolateSelected);return;}
                if(action=="visible"&&event.value("shift",false)){const auto root=event.value("id",std::string());std::vector<std::string> ids{root};for(std::size_t k=0;k<ids.size();++k)for(const auto& row:sceneRows)if(row.value("parent",std::string())==ids[k])ids.push_back(row.at("id").get<std::string>());
                    bool target=true;for(const auto& row:sceneRows)if(row.at("id")==root)target=!row.value("visible",true);for(const auto& id:ids)for(const auto& row:sceneRows)if(row.at("id")==id&&row.value("visible",true)!=target){editScene({{"action","visible"},{"id",id}});break;}return;}
                if(action=="visible"||action=="lock"||action=="reparent"){editScene(event);return;}
                if(action=="key"){
                    const auto key=event.value("key",std::string());
                    if(key=="Delete")perform(DeleteActor);
                    if(key=="f")perform(FocusActor);
                    if(key=="F2")perform(RenameActor);
                    if(key=="ArrowUp"||key=="ArrowDown"||key=="Home"||key=="End"||key=="ArrowLeft"||key=="ArrowRight"){outlinerKey(key,event.value("shift",false));return;}
                    if(event.value("ctrl",false)){if(key=="x")perform(CutActor);else if(key=="c")perform(CopyActor);else if(key=="v")perform(PasteActor);else if(key=="d")perform(DuplicateActor);}
                }
            }catch(const std::exception& error){report(error);}
        });
        hierarchy.useD3D12(graphics);
        console.attach(window,instance,[this](const Json& event){const auto action=event.value("event",std::string());if(action=="open")openLogSource(event.value("index",-1));else if(action=="contextmenu"){POINT at{event.value("x",0),event.value("y",0)};ClientToScreen(window,&at);logMenu(at);}},"console");
        // Undo history: clicking a row steps the document back or forward to that edit.
        historyList.attach(window,instance,[this](const Json& event){try{const auto action=event.value("event",std::string());if(action!="select"&&action!="open")return;const int i=event.value("index",-1);if(i<0||i>=int(historyRows.size())||!document.contains("path"))return;const int steps=historyRows.at(i).value("step",0);if(steps)showDocument(request("editor.historyJump",{{"path",document.at("path")},{"steps",steps},{"expectedRevision",document.at("revision")}}));}catch(const std::exception& error){report(error);}},"history");
        console.useD3D12(graphics);
        console.update({{"view","log"}});historyList.update({{"view","log"}});profilerList.attach(window,instance,[](const Json&){},"profiler");profilerList.update({{"view","log"}});
        sourceList.attach(window,instance,[this](const Json& event){try{const auto action=event.value("event",std::string());const int i=event.value("index",-1);if(action=="open")toggleStage(i);else if(action=="contextmenu"){POINT at{event.value("x",0),event.value("y",0)};ClientToScreen(window,&at);sourceMenu(i,at);}}catch(const std::exception& error){report(error);}},"source");sourceList.update({{"view","log"}});
        viewport.attach(window,instance,[this](Json value){queueViewport(std::move(value));});
        previewViewport.attach(window,instance,[this](Json value){mergeCameraInput(previewInput,std::move(value));queuePreview();});
        assetCanvas.attach(window,instance,[this](const Json& event){
            try{
                const auto action=event.at("event").get<std::string>();
                if(action=="graphicsError"){SetWindowTextW(status,wide(event.at("message")).c_str());return;}
                if(meshUVOpen&&action.rfind("uv",0)==0){editMeshUVView(event);return;}
                if(action=="select"&&widgetOpen()){
                    widgetSelection=event.at("id").get<std::string>();fieldPath=Json::array();refreshForm();return;
                }
                if(action=="key"&&widgetOpen()&&event.value("ctrl",false)&&event.at("key")=="d"&&!widgetSelection.empty()){
                    editWidget({{"action","duplicate"},{"id",widgetSelection}});return;
                }
                if(action=="timelineSelect"&&timelineOpen()){
                    timelineTrack=event.at("track");timelineItem=event.at("id");
                    timelineKey=event.at("index");
                    fieldPath=Json::array();refreshForm();return;
                }
                if(action=="curveSelect"&&curveView){
                    timelineKey=event.at("index");timelineChannel=event.at("component");
                    refreshCurveHandles();return;
                }
                if((action=="curveMove"||action=="curveHandleMove")&&curveView){
                    auto input=event;input["expectedRevision"]=document.at("revision");
                    input["channel"]=event.at("component");
                    auto edited=request(action=="curveMove"?"timeline.curveKeyMove":"timeline.curveHandleMove",input);
                    if(edited.contains("keyIndex"))assetCanvas.remapCurveSelection(edited.value("indexMap",Json::object()),timelineKey,edited.at("keyIndex"));
                    timelineKey=edited.value("keyIndex",timelineKey);
                    showDocument(std::move(edited));return;
                }
                if(action=="tilePaint"&&tilemapOpen()){
                    auto input=event;input["expectedRevision"]=document.at("revision");
                    input["layer"]=tileLayer;input["index"]=tileIndex;
                    input["tool"]=event.value("erase",false)?"erase":tileTool;
                    showDocument(request("tilemap.paint",input));return;
                }
                if(action=="tileScroll"&&tilemapOpen()){
                    const auto axis=event.value("horizontal",false)?0u:1u;
                    tileOrigin[axis]=std::max(0LL,tileOrigin[axis]+event.at("amount").get<int>());
                    refreshTilemap();return;
                }
                if(action=="sample"){
                    const auto values=request("timeline.sample",{{"time",event.at("time")}});
                    std::string text;
                    for(const auto& row:values)if(row.contains("value"))text+=row.at("id").get<std::string>()+" "+row.at("value").dump()+"   ";
                    SetWindowTextW(status,wide(text).c_str());return;
                }
                if(action=="edit"){
                    auto input=event;
                    if(widgetOpen()){
                        if(!widgetPreview.is_null())for(const auto& row:widgetPreview.at("rows"))if(row.at("id")==widgetSelection){
                            const double scale=row.value("scale",1.0);
                            if(scale>0&&input.contains("dx")){input["dx"]=input.at("dx").get<double>()/scale;input["dy"]=input.at("dy").get<double>()/scale;}
                            break;
                        }
                        editWidget(input);
                    }else{
                        const auto edit=input.value("action",std::string()),type=input.value("type",std::string());
                        if((edit=="add"&&type=="event")||(edit=="clipAdd"&&(type=="sections"||type=="notifies"||type=="notify-state-add"))){
                            const auto name=inputName(type=="sections"?L"구간 이름":L"이벤트 이름",{},80);
                            if(name.empty())return;
                            input["value"]=utf8(name);
                        }else if(edit=="clipAdd"){
                            const auto asset=chooseTimelineAsset(type);
                            if(asset.empty())return;
                            input["asset"]=asset;
                            if(type=="slot"){
                                const auto slot=inputName(L"몽타주 슬롯 이름",wide(input.at("track")).substr(5),80);
                                if(slot.empty())return;
                                input["slot"]=utf8(slot);
                            }
                        }
                        input["expectedRevision"]=document.at("revision");showDocument(request("timeline.edit",input));
                    }
                    return;
                }
                if(action=="key"&&event.value("ctrl",false)){
                    const auto key=event.value("key",std::string());
                    if(key=="s")perform(Save);else if(key=="z")perform(Undo);else if(key=="y")perform(Redo);
                }
            }catch(const std::exception& error){report(error);}
        });
        assetCanvas.useD3D12(graphics);
        // Dark popup menus (uxtheme ordinals 135 SetPreferredAppMode / 136 FlushMenuThemes; skipped where unavailable).
        if(const HMODULE ux=LoadLibraryExW(L"uxtheme.dll",nullptr,LOAD_LIBRARY_SEARCH_SYSTEM32)){using Mode=int(WINAPI*)(int);using Flush=void(WINAPI*)();if(const auto set=reinterpret_cast<Mode>(reinterpret_cast<void*>(GetProcAddress(ux,MAKEINTRESOURCEA(135)))))set(1);if(const auto flush=reinterpret_cast<Flush>(reinterpret_cast<void*>(GetProcAddress(ux,MAKEINTRESOURCEA(136)))))flush();}
        const HMENU main=CreateMenu(),file=CreatePopupMenu(),edit=CreatePopupMenu(),viewMenu=CreatePopupMenu(),sceneMenu=CreatePopupMenu(),buildMenu=CreatePopupMenu(),helpMenu=CreatePopupMenu();
        AppendMenuW(helpMenu,MF_STRING,ShowHelp,L"시작하기");AppendMenuW(helpMenu,MF_STRING,OpenDocsFirst,L"편집기 문서");AppendMenuW(helpMenu,MF_STRING,OpenDocsFirst+1,L"노드 목록 문서");AppendMenuW(helpMenu,MF_STRING,OpenDocsLast,L"블루프린트 사양 문서");
        AppendMenuW(helpMenu,MF_STRING,ShowShortcuts,L"단축키 목록\tF1");AppendMenuW(helpMenu,MF_STRING,RebindShortcut,L"단축키 지정…");AppendMenuW(helpMenu,MF_STRING,ResetShortcuts,L"지정한 단축키 모두 지우기");AppendMenuW(helpMenu,MF_SEPARATOR,0,nullptr);AppendMenuW(helpMenu,MF_STRING,ShowAbout,L"HBEngine 정보");
        AppendMenuW(file,MF_STRING,OpenProject,L"프로젝트 열기\tCtrl+O");
        AppendMenuW(file,MF_STRING,NewProject,L"새 프로젝트");
        recentMenu=CreatePopupMenu();
        AppendMenuW(file,MF_POPUP,UINT_PTR(recentMenu),L"최근 프로젝트");
        AppendMenuW(file,MF_SEPARATOR,0,nullptr);
        AppendMenuW(file,MF_STRING,NewAsset,L"새 에셋");
        AppendMenuW(file,MF_STRING,NewCppClass,L"새 C++ 클래스");
        AppendMenuW(file,MF_STRING,CppBlueprint,L"C++ 클래스로 블루프린트 생성");
        AppendMenuW(file,MF_STRING,ExternalCpp,L"소스를 외부 편집기에서 열기");
        AppendMenuW(file,MF_STRING,NewFolder,L"새 폴더");
        AppendMenuW(file,MF_STRING,ImportAsset,L"에셋 가져오기");
        AppendMenuW(file,MF_STRING,RenameAsset,L"선택한 에셋 이름 바꾸기\tF2");
        AppendMenuW(file,MF_STRING,DeleteAsset,L"선택한 에셋 삭제 (휴지통)\tDelete");
        AppendMenuW(file,MF_STRING,MoveAsset,L"선택한 에셋을 다른 폴더로 이동");
        AppendMenuW(file,MF_STRING,Save,L"문서 저장\tCtrl+S");AppendMenuW(file,MF_STRING,SaveDocumentAs,L"다른 이름으로 저장…");AppendMenuW(file,MF_STRING,NewScene,L"새 장면…\tCtrl+N");AppendMenuW(file,MF_STRING,SaveAllDocuments,L"모두 저장\tCtrl+Shift+S");AppendMenuW(file,MF_SEPARATOR,0,nullptr);AppendMenuW(file,MF_STRING,ExitEditor,L"끝내기\tAlt+F4");
        AppendMenuW(file,MF_STRING,CloseDocument,L"문서 닫기\tCtrl+W");AppendMenuW(file,MF_STRING,ReopenClosedTab,L"닫은 탭 다시 열기\tCtrl+Shift+T");
        AppendMenuW(file,MF_STRING,Recovery,L"저장 충돌 복구");
        AppendMenuW(edit,MF_STRING,Undo,L"되돌리기\tCtrl+Z");
        AppendMenuW(edit,MF_STRING,Redo,L"다시 적용\tCtrl+Y");
        AppendMenuW(edit,MF_STRING,AddNode,L"선택한 종류의 노드 추가");
        AppendMenuW(edit,MF_STRING,EditTransition,L"애니메이션 전이 편집");
        AppendMenuW(edit,MF_STRING,EditSequenceCurve,L"시퀀스 곡선 설정");
        AppendMenuW(edit,MF_STRING,EditTileBrush,L"타일맵 붓 설정");
        AppendMenuW(edit,MF_STRING,EditSpriteFrames,L"스프라이트 애니메이션 프레임");
        AppendMenuW(edit,MF_STRING,WidgetAnchor,L"위젯 앵커 프리셋");
        AppendMenuW(edit,MF_STRING,WidgetMobile,L"모바일 조작 추가");
        AppendMenuW(edit,MF_STRING,RefreshMaterialFunction,L"머테리얼 함수 핀 갱신");
        AppendMenuW(edit,MF_STRING,AddVariable,L"블루프린트 변수 추가");
        AppendMenuW(edit,MF_STRING,AddLocalVariable,L"함수 로컬 변수 추가");
        AppendMenuW(edit,MF_STRING,EditVariables,L"블루프린트 변수 편집");
        AppendMenuW(edit,MF_STRING,CompareGraph,L"블루프린트 변경 비교");
        AppendMenuW(edit,MF_STRING,NextGraphChange,L"다음 변경으로 이동");
        AppendMenuW(edit,MF_STRING,AddBookmark,L"그래프 책갈피 추가");
        AppendMenuW(edit,MF_STRING,GoBookmark,L"그래프 책갈피로 이동");
        AppendMenuW(edit,MF_STRING,DeleteBookmark,L"그래프 책갈피 삭제");
        {HMENU prefs=CreatePopupMenu(),autosave=CreatePopupMenu();AppendMenuW(autosave,MF_STRING,Autosave30,L"30초");AppendMenuW(autosave,MF_STRING,Autosave60,L"1분");AppendMenuW(autosave,MF_STRING,Autosave300,L"5분");AppendMenuW(autosave,MF_STRING,AutosaveOff,L"끄기");
            AppendMenuW(prefs,MF_POPUP,UINT_PTR(autosave),L"자동 저장 간격");AppendMenuW(prefs,MF_STRING,LightThemeToggle,L"밝은 테마 (다시 시작하면 적용)");AppendMenuW(prefs,MF_STRING,OpenLastToggle,L"시작할 때 마지막 프로젝트 열기");AppendMenuW(prefs,MF_STRING,RebindShortcut,L"단축키 지정…");AppendMenuW(edit,MF_SEPARATOR,0,nullptr);AppendMenuW(edit,MF_POPUP,UINT_PTR(prefs),L"편집기 환경 설정");AppendMenuW(edit,MF_SEPARATOR,0,nullptr);}
        AppendMenuW(edit,MF_STRING,AddFunction,L"블루프린트 함수 추가");AppendMenuW(edit,MF_STRING,CollapseToFunction,L"선택 노드를 함수로 접기");AppendMenuW(edit,MF_STRING,CollapseToMacro,L"선택 노드를 매크로로 접기");
        AppendMenuW(edit,MF_STRING,AddMacro,L"블루프린트 매크로 추가");
        AppendMenuW(edit,MF_STRING,AddDispatcher,L"이벤트 디스패처 추가");
        AppendMenuW(edit,MF_STRING,AddInterface,L"인터페이스 메시지 추가");
        AppendMenuW(edit,MF_STRING,EditSymbol,L"디스패처·인터페이스 핀 편집");
        AppendMenuW(edit,MF_STRING,AddWidget,L"위젯 요소 추가");
        AppendMenuW(edit,MF_STRING,AddSequenceTrack,L"시퀀스 트랙 추가");
        AppendMenuW(edit,MF_STRING,EditTakeInheritance,L"녹화 프리셋 상속 편집");
        AppendMenuW(edit,MF_STRING,ApplyTakePreset,L"시퀀스에 녹화 프리셋 적용");
        AppendMenuW(edit,MF_STRING,CreateTakePreset,L"시퀀스 녹화 설정을 프리셋으로 저장");
        AppendMenuW(viewMenu,MF_STRING,Detach,L"문서 창 분리 / 합치기");
        AppendMenuW(viewMenu,MF_STRING,PinDocument,L"문서를 독립 창에 열기");
        AppendMenuW(viewMenu,MF_STRING,SplitDocument,L"문서를 오른쪽에 열기");
        AppendMenuW(viewMenu,MF_STRING,SplitDocumentBelow,L"문서를 아래에 열기");
        AppendMenuW(viewMenu,MF_STRING,ShowCurve,L"시퀀스 곡선 그래프 전환");
        AppendMenuW(viewMenu,MF_STRING,PlaySpriteAnimation,L"스프라이트 애니메이션 미리보기 재생 / 중지");
        AppendMenuW(viewMenu,MF_STRING,ShowAudioWaveform,L"오디오 파형 표시");
        AppendMenuW(viewMenu,MF_STRING,PlayAudioPreview,L"오디오 미리듣기 / 중지");
        AppendMenuW(viewMenu,MF_STRING,DetachContent,L"콘텐츠 브라우저 분리 / 합치기");
        AppendMenuW(viewMenu,MF_STRING,ShowConsole,L"출력 로그 표시 / 숨기기");
        AppendMenuW(viewMenu,MF_STRING,ToggleSource,L"편집 화면 / 소스 전환");
        AppendMenuW(viewMenu,MF_STRING,Up,L"상위 폴더\tAlt+↑");
                AppendMenuW(viewMenu,MF_STRING,WideInspector,L"속성 패널 너비 변경");
        AppendMenuW(viewMenu,MF_STRING,ToggleFps,L"FPS 표시\tCtrl+Shift+H");
        AppendMenuW(viewMenu,MF_STRING,MaximizeViewport,L"뷰포트 최대화\tShift+Space");AppendMenuW(viewMenu,MF_STRING,EditorFullscreen,L"편집기 전체 화면\tF11");AppendMenuW(viewMenu,MF_STRING,NextTab,L"다음 문서 탭\tCtrl+Tab");AppendMenuW(viewMenu,MF_STRING,PreviousTab,L"이전 문서 탭\tCtrl+Shift+Tab");AppendMenuW(viewMenu,MF_STRING,ShowTabList,L"열린 문서 목록\tCtrl+Alt+T");AppendMenuW(viewMenu,MF_STRING,ViewportScreenshot,L"뷰포트 스크린샷\tF9");AppendMenuW(viewMenu,MF_STRING,GameViewToggle,L"게임 보기 (편집 표시 숨기기)\tG");AppendMenuW(viewMenu,MF_STRING,GridToggle,L"바닥 격자 표시");AppendMenuW(viewMenu,MF_STRING,NavigationToggle,L"내비게이션 표시\tP");AppendMenuW(viewMenu,MF_STRING,StreamingToggle,L"레벨 스트리밍 범위 표시");AppendMenuW(viewMenu,MF_STRING,CollisionToggle,L"충돌 표시\tAlt+C");AppendMenuW(viewMenu,MF_STRING,QuadToggle,L"4분할 뷰포트");
        AppendMenuW(viewMenu,MF_STRING,ViewLit,L"보기 모드: 조명");AppendMenuW(viewMenu,MF_STRING,ViewUnlit,L"보기 모드: 조명 없음");AppendMenuW(viewMenu,MF_STRING,ViewWireframe,L"보기 모드: 와이어프레임");AppendMenuW(viewMenu,MF_STRING,SaveNamedLayout,L"레이아웃 저장…");AppendMenuW(viewMenu,MF_STRING,LoadNamedLayout,L"레이아웃 불러오기…");AppendMenuW(viewMenu,MF_STRING,ShowHistory,L"실행 취소 기록");AppendMenuW(viewMenu,MF_STRING,ShowProfiler,L"프로파일러");AppendMenuW(viewMenu,MF_STRING,ShowSource,L"소스 관리");
        AppendMenuW(viewMenu,MF_STRING,ShowBoundsToggle,L"경계 상자 표시");AppendMenuW(viewMenu,MF_STRING,CameraTransform,L"카메라 위치 입력…");
        AppendMenuW(viewMenu,MF_STRING,ResetLayout,L"기본 배치 복원");
        {HMENU shapes=CreatePopupMenu();static const wchar_t* names[]={L"구",L"상자",L"평면",L"원기둥",L"캡슐"};for(int i=0;i<5;i++)AppendMenuW(shapes,MF_STRING|(i==0?MF_CHECKED:0),PreviewShapeFirst+i,names[i]);AppendMenuW(viewMenu,MF_POPUP,UINT_PTR(shapes),L"머테리얼 미리보기 도형");}
        scaleMenu=CreatePopupMenu();
        AppendMenuW(scaleMenu,MF_STRING,ScaleAuto,L"Windows 설정 따르기");
        for(const auto& [id,text]:std::initializer_list<std::pair<Command,const wchar_t*>>{{Scale100,L"100%"},{Scale125,L"125%"},{Scale150,L"150%"},{Scale175,L"175%"},{Scale200,L"200%"}})AppendMenuW(scaleMenu,MF_STRING,id,text);
        {HMENU sizes=CreatePopupMenu();AppendMenuW(sizes,MF_STRING,PlaySize720,L"1280 × 720");AppendMenuW(sizes,MF_STRING,PlaySize1080,L"1920 × 1080");AppendMenuW(sizes,MF_STRING,PlaySize540,L"960 × 540");AppendMenuW(sizes,MF_STRING,PlaySize360,L"640 × 360");CheckMenuRadioItem(sizes,PlaySize720,PlaySize360,playSize=="1920x1080"?PlaySize1080:playSize=="960x540"?PlaySize540:playSize=="640x360"?PlaySize360:PlaySize720,MF_BYCOMMAND);AppendMenuW(buildMenu,MF_POPUP,UINT_PTR(sizes),L"플레이 창 크기");
         HMENU players=CreatePopupMenu();for(int i=0;i<4;++i)AppendMenuW(players,MF_STRING,PlayPlayers1+i,(std::to_wstring(i+1)+L"명").c_str());CheckMenuRadioItem(players,PlayPlayers1,PlayPlayers4,PlayPlayers1+playPlayers-1,MF_BYCOMMAND);AppendMenuW(buildMenu,MF_POPUP,UINT_PTR(players),L"플레이어 수");}
        AppendMenuW(viewMenu,MF_POPUP,UINT_PTR(scaleMenu),L"편집기 배율");AppendMenuW(viewMenu,MF_STRING|(lightTheme?MF_CHECKED:0),LightThemeToggle,L"밝은 테마");{HMENU languageMenu=CreatePopupMenu();AppendMenuW(languageMenu,MF_STRING,LanguageKorean,L"한국어");AppendMenuW(languageMenu,MF_STRING,LanguageEnglish,L"English");CheckMenuRadioItem(languageMenu,LanguageKorean,LanguageEnglish,languageSaved=="en"?LanguageEnglish:LanguageKorean,MF_BYCOMMAND);AppendMenuW(viewMenu,MF_POPUP,UINT_PTR(languageMenu),L"언어");}
        browserViewMenu=CreatePopupMenu();
        for(const auto& [id,text]:std::initializer_list<std::pair<Command,const wchar_t*>>{{SortByName,L"이름순"},{SortByKind,L"종류순"},{SortByModified,L"최근 수정순"},{SortBySize,L"큰 파일순"}})AppendMenuW(browserViewMenu,MF_STRING,id,text);
        AppendMenuW(browserViewMenu,MF_SEPARATOR,0,nullptr);
        for(const auto& [id,text]:std::initializer_list<std::pair<Command,const wchar_t*>>{{TileSmall,L"썸네일 작게"},{TileMedium,L"썸네일 보통"},{TileLarge,L"썸네일 크게\tCtrl+휠"},{TileHuge,L"썸네일 아주 크게"}})AppendMenuW(browserViewMenu,MF_STRING,id,text);
        AppendMenuW(viewMenu,MF_POPUP,UINT_PTR(browserViewMenu),L"콘텐츠 정렬·크기");updateBrowserViewMenu();
        settingsMenu=CreatePopupMenu();AppendMenuW(settingsMenu,MF_STRING,ProjectSettings,L"프로젝트 설정…");AppendMenuW(settingsMenu,MF_SEPARATOR,0,nullptr);AppendMenuW(settingsMenu,MF_STRING,ScaleAuto,L"편집기 배율: Windows 설정 따르기");
        for(const auto& [id,text]:std::initializer_list<std::pair<Command,const wchar_t*>>{{Scale100,L"편집기 배율: 100%"},{Scale125,L"편집기 배율: 125%"},{Scale150,L"편집기 배율: 150%"},{Scale175,L"편집기 배율: 175%"},{Scale200,L"편집기 배율: 200%"}})AppendMenuW(settingsMenu,MF_STRING,id,text);
        AppendMenuW(viewMenu,MF_STRING,PreviewAsset,L"에셋 3D 미리보기");
        AppendMenuW(viewMenu,MF_STRING,PickImageView,L"텍스처 밉 / 면 / 슬라이스 선택");
        AppendMenuW(viewMenu,MF_STRING,ModelFocus,L"3D 에셋 미리보기 초점");
        AppendMenuW(edit,MF_STRING,CommandPalette,L"명령·에셋 검색…\tCtrl+K");
        AppendMenuW(edit,MF_STRING,ProjectSettings,L"프로젝트 설정…");AppendMenuW(edit,MF_STRING,CollisionLayers,L"충돌 레이어·행렬…");
        AppendMenuW(edit,MF_STRING,ModelSettings,L"모델 단위·방향·변환");
        AppendMenuW(edit,MF_STRING,ModelSubassets,L"모델 하위 에셋 편집");
        AppendMenuW(edit,MF_STRING,ModelReimport,L"원본 모델 다시 가져오기");
        AppendMenuW(edit,MF_STRING,ConfigureWorld,L"지형·폴리지 도구 설정");
        AppendMenuW(edit,MF_STRING,EditWorld,L"월드 에셋 편집");
        AppendMenuW(edit,MF_STRING,MeshSelection,L"메시 선택 모드");
        AppendMenuW(edit,MF_STRING,MeshAdvanced,L"메시 간선·영역·노멀·UV 도구");
        AppendMenuW(edit,MF_STRING,MeshAtlasStart,L"UV 아틀라스 생성");
        AppendMenuW(edit,MF_STRING,MeshAtlasCancel,L"UV 아틀라스 작업 취소");
        AppendMenuW(edit,MF_STRING,DenseCancel,L"고밀도 메시 만들기 취소");
        AppendMenuW(viewMenu,MF_STRING,MeshUVView,L"메시 UV0·UV1 보기 / 3D 보기");
        AppendMenuW(viewMenu,MF_STRING,MeshUVFit,L"메시 UV 전체 보기");
        AppendMenuW(sceneMenu,MF_STRING,AddActor,L"오브젝트 추가");
        AppendMenuW(sceneMenu,MF_STRING,HideSelected,L"선택 숨기기 (편집기)\tH");AppendMenuW(sceneMenu,MF_STRING,ShowAllHidden,L"모두 보이기\tCtrl+H");AppendMenuW(sceneMenu,MF_STRING,IsolateSelected,L"선택만 보기\tShift+H");
        AppendMenuW(sceneMenu,MF_STRING,GroupSelection,L"빈 부모로 묶기\tCtrl+G");AppendMenuW(sceneMenu,MF_STRING,FrameAll,L"전체 보기\tHome");
        AppendMenuW(sceneMenu,MF_STRING,SelectSimilar,L"같은 종류·에셋 모두 선택");AppendMenuW(sceneMenu,MF_STRING,ReplaceWithAsset,L"선택한 에셋으로 교체");AppendMenuW(sceneMenu,MF_STRING,BrowseToAsset,L"콘텐츠 브라우저에서 에셋 찾기\tCtrl+B");AppendMenuW(sceneMenu,MF_STRING,EditActorAsset,L"오브젝트 에셋 열기\tCtrl+E");AppendMenuW(sceneMenu,MF_STRING,MeasureSelection,L"선택 거리 재기");AppendMenuW(file,MF_STRING,FindInBlueprints,L"블루프린트에서 찾기…\tCtrl+Shift+F");AppendMenuW(sceneMenu,MF_STRING,SnapSelectionToGrid,L"격자에 맞추기");AppendMenuW(sceneMenu,MF_STRING,MoveToFolder,L"폴더로 옮기기…");AppendMenuW(sceneMenu,MF_STRING,SelectAllActors,L"모두 선택\tCtrl+A");AppendMenuW(sceneMenu,MF_STRING,DeselectActors,L"선택 해제\tEsc");AppendMenuW(sceneMenu,MF_STRING,InvertSelection,L"선택 반전\tCtrl+I");
        AppendMenuW(sceneMenu,MF_STRING,CopyTransform,L"트랜스폼 복사\tCtrl+Shift+C");AppendMenuW(sceneMenu,MF_STRING,PasteTransform,L"트랜스폼 붙여넣기\tCtrl+Shift+V");
        AppendMenuW(sceneMenu,MF_STRING,ResetPosition,L"위치 초기화");AppendMenuW(sceneMenu,MF_STRING,ResetRotation,L"회전 초기화");AppendMenuW(sceneMenu,MF_STRING,ResetScale,L"크기 초기화");
        AppendMenuW(sceneMenu,MF_STRING,AddComponent,L"컴포넌트 추가");AppendMenuW(sceneMenu,MF_STRING,ParticlePlayToggle,L"파티클 미리보기 재생 / 멈춤\tCtrl+Shift+Space");AppendMenuW(sceneMenu,MF_STRING,ParticleRestart,L"파티클 미리보기 다시 시작\tCtrl+Shift+R");AppendMenuW(sceneMenu,MF_STRING,BakeLighting,L"조명 빌드 (간접광 베이크)");AppendMenuW(sceneMenu,MF_STRING,BakeNavMesh,L"내비 메시 굽기… (내비 메시 문서)");AppendMenuW(sceneMenu,MF_STRING,GenerateLods,L"LOD 자동 생성… (LOD 문서)");
        AppendMenuW(sceneMenu,MF_STRING,DeleteActor,L"선택 오브젝트 삭제\tDelete");
        AppendMenuW(sceneMenu,MF_STRING,DuplicateActor,L"선택 오브젝트 복제\tCtrl+D");
        AppendMenuW(sceneMenu,MF_STRING,CutActor,L"선택 오브젝트 잘라내기\tCtrl+X");AppendMenuW(sceneMenu,MF_STRING,CopyActor,L"선택 오브젝트 복사\tCtrl+C");
        AppendMenuW(sceneMenu,MF_STRING,PasteActor,L"오브젝트 붙여넣기\tCtrl+V");
        snapMenu=CreatePopupMenu();
        AppendMenuW(snapMenu,MF_STRING,SnapToggle,L"스냅 켜기");AppendMenuW(snapMenu,MF_SEPARATOR,0,nullptr);
        for(const auto& [id,text]:std::initializer_list<std::pair<Command,const wchar_t*>>{{SnapGridFirst,L"이동 격자 0.1"},{Command(SnapGridFirst+1),L"이동 격자 0.25"},{Command(SnapGridFirst+2),L"이동 격자 0.5"},{Command(SnapGridFirst+3),L"이동 격자 1"},{SnapGridLast,L"이동 격자 2"}})AppendMenuW(snapMenu,MF_STRING,id,text);
        AppendMenuW(snapMenu,MF_SEPARATOR,0,nullptr);
        for(const auto& [id,text]:std::initializer_list<std::pair<Command,const wchar_t*>>{{SnapAngleFirst,L"회전 5°"},{Command(SnapAngleFirst+1),L"회전 15°"},{Command(SnapAngleFirst+2),L"회전 45°"},{SnapAngleLast,L"회전 90°"}})AppendMenuW(snapMenu,MF_STRING,id,text);
        AppendMenuW(snapMenu,MF_SEPARATOR,0,nullptr);
        for(const auto& [id,text]:std::initializer_list<std::pair<Command,const wchar_t*>>{{SnapScaleFirst,L"크기 0.1"},{Command(SnapScaleFirst+1),L"크기 0.25"},{Command(SnapScaleFirst+2),L"크기 0.5"},{SnapScaleLast,L"크기 1"}})AppendMenuW(snapMenu,MF_STRING,id,text);
        AppendMenuW(sceneMenu,MF_POPUP,UINT_PTR(snapMenu),L"스냅");
        const HMENU prefabMenu=CreatePopupMenu();
        AppendMenuW(prefabMenu,MF_STRING,PrefabApply,L"변경 사항을 프리팹에 모두 적용");
        AppendMenuW(prefabMenu,MF_STRING,PrefabRevert,L"변경 사항 모두 되돌리기");
        AppendMenuW(prefabMenu,MF_STRING,PrefabRefresh,L"프리팹 원본과 다시 동기화");
        AppendMenuW(prefabMenu,MF_STRING,PrefabUnpack,L"프리팹 연결 풀기");
        AppendMenuW(sceneMenu,MF_POPUP,UINT_PTR(prefabMenu),L"선택한 프리팹 인스턴스");
        AppendMenuW(sceneMenu,MF_STRING,FocusActor,L"선택 오브젝트에 초점\tF");
        AppendMenuW(sceneMenu,MF_STRING,DropToFloor,L"바닥에 붙이기\tEnd");AppendMenuW(sceneMenu,MF_STRING,PilotToggle,L"오브젝트 조종 / 끝내기\tCtrl+Shift+P");AppendMenuW(sceneMenu,MF_STRING,SpaceToggle,L"월드 / 로컬 좌표 전환\tCtrl+`");AppendMenuW(sceneMenu,MF_STRING,SurfaceSnapToggle,L"표면 맞춤 (V: 꼭짓점)");
        AppendMenuW(sceneMenu,MF_STRING,TranslateActor,L"이동 도구\tW");
        AppendMenuW(sceneMenu,MF_STRING,RotateActor,L"회전 도구\tE");
        AppendMenuW(sceneMenu,MF_STRING,ScaleActor,L"크기 도구\tR");
        AppendMenuW(sceneMenu,MF_SEPARATOR,0,nullptr);
        AppendMenuW(sceneMenu,MF_STRING,PlayScene,L"플레이\tF5");AppendMenuW(sceneMenu,MF_STRING,PlayFromHere,L"여기서 플레이 (편집기 카메라 위치)\tAlt+P");AppendMenuW(sceneMenu,MF_STRING,SimulateScene,L"시뮬레이트 (자유 카메라, 플레이 중 F8로 전환)\tAlt+S");
        AppendMenuW(sceneMenu,MF_STRING,InspectPlay,L"중단점 위치·변수·관찰값");
        AppendMenuW(sceneMenu,MF_STRING,RecordAudio,L"플레이하고 게임 믹스 WAV 녹음");
        AppendMenuW(sceneMenu,MF_STRING,SaveCapturedMix,L"녹음한 WAV 다시 저장");
        AppendMenuW(sceneMenu,MF_STRING,StopPlay,L"플레이 중지\tShift+F5");AppendMenuW(sceneMenu,MF_STRING,PauseGame,L"플레이 일시정지 / 계속\tF6");AppendMenuW(sceneMenu,MF_STRING,StepGameFrame,L"한 프레임 진행\tF7");
        AppendMenuW(sceneMenu,MF_STRING,ContinuePlay,L"블루프린트 계속 실행");
        AppendMenuW(sceneMenu,MF_STRING,StepOverPlay,L"블루프린트 건너뛰기\tF10");
        AppendMenuW(sceneMenu,MF_STRING,StepPlay,L"블루프린트 한 단계 실행\tF11");
        AppendMenuW(sceneMenu,MF_STRING,StepOutPlay,L"블루프린트 나가기\tShift+F11");
        AppendMenuW(sceneMenu,MF_STRING,DebugObject,L"디버그할 오브젝트 선택");
        AppendMenuW(sceneMenu,MF_STRING,RecordTake,L"선택 오브젝트 녹화");
        buildMenuHandle=buildMenu;
        AppendMenuW(buildMenu,MF_STRING,CheckBuild,L"빌드 검사");
        AppendMenuW(buildMenu,MF_STRING,EditBuildProfile,L"빌드 프로필 설정");AppendMenuW(buildMenu,MF_STRING,ShowPublish,L"배포 도구");
        AppendMenuW(buildMenu,MF_STRING,CopyBuildProfile,L"빌드 프로필 복제");
        AppendMenuW(buildMenu,MF_STRING,DeleteBuildProfile,L"빌드 프로필 삭제");
        AppendMenuW(buildMenu,MF_STRING,CompileCpp,L"C++ 클래스 컴파일");
        AppendMenuW(buildMenu,MF_STRING,ReloadCpp,L"실행 중인 게임에 C++ 적용");
        AppendMenuW(buildMenu,MF_STRING,DebugCpp,L"C++ 디버깅 (VS Code)");
        AppendMenuW(buildMenu,MF_STRING,BuildGame,L"패키징");
        AppendMenuW(buildMenu,MF_STRING,BuildServer,L"전용 서버 패키징");
        AppendMenuW(buildMenu,MF_STRING,RunBuild,L"마지막 Windows 빌드 실행");
        AppendMenuW(buildMenu,MF_STRING,ShowBuildReport,L"빌드 보고서");
        AppendMenuW(buildMenu,MF_STRING,CancelBuild,L"현재 빌드 취소");
        AppendMenuW(main,MF_POPUP,UINT_PTR(file),L"파일");AppendMenuW(main,MF_POPUP,UINT_PTR(edit),L"편집");AppendMenuW(main,MF_POPUP,UINT_PTR(sceneMenu),L"장면");AppendMenuW(main,MF_POPUP,UINT_PTR(viewMenu),L"보기");{HMENU windows=CreatePopupMenu();static const wchar_t* names[]={L"아웃라이너",L"디테일",L"콘텐츠 브라우저",L"출력 로그",L"실행 취소 기록",L"프로파일러",L"소스 제어"};for(int i=0;i<7;i++)AppendMenuW(windows,MF_STRING,ShowPanelFirst+i,names[i]);AppendMenuW(windows,MF_SEPARATOR,0,nullptr);AppendMenuW(windows,MF_STRING,ShowTests,L"자동 테스트");AppendMenuW(windows,MF_STRING,ShowPerformance,L"성능 검사");AppendMenuW(windows,MF_STRING,ShowPlugins,L"플러그인");AppendMenuW(windows,MF_STRING,ShowEditorScripts,L"편집기 스크립트");AppendMenuW(windows,MF_STRING,ShowWorldMap,L"월드 맵");AppendMenuW(windows,MF_SEPARATOR,0,nullptr);AppendMenuW(windows,MF_STRING,ResetLayout,L"기본 배치로 되돌리기");AppendMenuW(main,MF_POPUP,UINT_PTR(windows),L"창");}AppendMenuW(main,MF_POPUP,UINT_PTR(buildMenu),L"빌드");AppendMenuW(main,MF_POPUP,UINT_PTR(helpMenu),L"도움말");hb::editor_english::translateMenu(main);SetMenu(window,main);
    }
    static const wchar_t* helpText(bool start){
        if(!start&&hb::editor_english::enabled())return
            L"Keyboard Shortcuts\r\n" L"\r\n" L"[General]\r\n" L"  Ctrl+O        Open project\r\n" L"  Ctrl+S        Save document\r\n" L"  Ctrl+Shift+S  Save all\r\n" L"  Ctrl+W        Close document\r\n" L"  Ctrl+Shift+T  Reopen closed tab\r\n" L"  Ctrl+Tab       Next document tab (Ctrl+Shift+Tab previous)\r\n" L"  Ctrl+Shift+Z  Redo\r\n" L"  Ctrl+F        Search box of the current panel\r\n" L"  F11           Editor full screen (step into while a blueprint is paused)\r\n" L"  F10           Step over (blueprint paused)\r\n" L"  Shift+F11     Step out (blueprint paused)\r\n" L"  Ctrl+Z        Undo\r\n" L"  Ctrl+Y        Redo\r\n" L"  Alt+Up        Content Browser parent folder\r\n" L"  F5            Play\r\n" L"  Shift+F5      Stop play\r\n" L"  F6            Pause / resume play\r\n" L"  F7            Advance one frame\r\n" L"  Ctrl+K        Command and asset search\r\n" L"  Ctrl+Space    Content drawer (open / close the Content Browser)\r\n" L"  F1            This shortcut list\r\n" L"\r\n" L"[Scene viewport]\r\n" L"  [ / ]         Smaller / larger move grid\r\n" L"  Alt+G/H/J/K   Perspective / front / top / side view\r\n" L"  Ctrl+B        Find the object's asset in the Content Browser\r\n" L"  Ctrl+E        Open the object's asset\r\n" L"  W / E / R     Move / rotate / scale tool\r\n" L"  F             Focus the selection\r\n" L"  LMB drag (empty)  Move forward/back and turn (orthographic: box select)\r\n" L"  Ctrl+Alt+LMB drag  Box select\r\n" L"  G             Game view (hide editor helpers)\r\n" L"  End           Drop to floor\r\n" L"  Ctrl+`        World / local gizmo\r\n" L"  V (while dragging)  Snap to vertex\r\n" L"  Ctrl+1~9 / 1~9  Save / go to camera bookmark\r\n" L"  Ctrl+Shift+P  Pilot the object (Esc ends)\r\n" L"  Ctrl+Shift+H  Show FPS\r\n" L"  Wheel while flying  Camera speed\r\n" L"  `             Command line (help)\r\n" L"  LMB click     Select (drag a handle to transform)\r\n" L"  Shift+handle drag  Camera follows\r\n" L"  Ctrl+LMB/RMB/both drag  Move along X / Z / up\r\n" L"  RMB drag      Look around in place\r\n" L"  Alt+LMB drag  Orbit\r\n" L"  Alt+RMB drag  Dolly\r\n" L"  RMB click     Object menu (rename, copy, delete, focus, detach, prefab)\r\n" L"  F2            Rename object\r\n" L"  RMB+W/A/S/D/Q/E  Fly (Shift faster, Z/C field of view)\r\n" L"  + / -         Camera speed\r\n" L"  MMB drag      Pan (orthographic: measure)\r\n" L"  Wheel         Dolly\r\n" L"  Alt+4 / 3 / 2  Lit / unlit / wireframe\r\n" L"  Esc           Cancel a transform drag\r\n" L"  Esc (camera drag)  Put the camera back\r\n" L"  Arrows / PageUp/Down  Nudge the selection (nothing selected: move the camera)\r\n" L"  Double-click object  Focus it\r\n" L"  Delete        Delete selection\r\n" L"  Ctrl+D        Duplicate selection\r\n" L"  Ctrl+C / Ctrl+V  Copy / paste (also into other scenes)\r\n" L"  Ctrl / Shift+click  Multi-select\r\n" L"\r\n" L"[Content Browser]\r\n" L"  Mouse back/forward  Folder back / forward\r\n" L"  Backspace     Parent folder\r\n" L"  Ctrl+R        Refresh\r\n" L"  Drag an asset to the Outliner  Place in the scene\r\n" L"  Delete        Move selected assets to the Recycle Bin\r\n" L"  F2            Rename\r\n" L"  RMB           Open, rename, move, delete, show in Explorer, copy path / empty space: new folder, new asset\r\n" L"  Drag and drop  Place in the scene\r\n" L"  Drag to the folder tree  Move to another folder\r\n" L"\r\n" L"[Blueprint / node graph]\r\n" L"  Drag on empty space  Box select (Ctrl+click add/remove, Ctrl+A all)\r\n" L"  Alt+pin click    Break links\r\n" L"  Double-click node  Open the function / macro graph\r\n" L"  F / Home      Frame selection / all\r\n" L"  Q             Straighten the selected node's links\r\n" L"  RMB           Node list\r\n" L"  RMB drag / MMB drag  Pan\r\n" L"  Wheel         Zoom\r\n" L"  Space         Node list\r\n" L"  C             Add comment\r\n" L"  Ctrl+F        Find node\r\n" L"  Delete        Delete selected nodes\r\n" L"  F9            Toggle breakpoint\r\n" L"  Esc           Cancel the link being dragged\r\n" L"\r\n" L"[Hierarchy]\r\n" L"  Ctrl+click / Shift+click  Multi / range select\r\n" L"  Search box    Filter by name or type:, tag:\r\n" L"  Double-click  Focus that object\r\n" L"  RMB           Object menu\r\n" L"  Pin RMB       Break links / watch the output value\r\n" L"\r\n" L"[Output Log]\r\n" L"  Ctrl+A        Select all\r\n" L"  Ctrl+C        Copy\r\n";
        if(hb::editor_english::enabled())return
            L"HBEngine Getting Started\r\n" L"\r\n" L"1. Make a project\r\n" L"   Pick a 2D or 3D template in File > New Project. Open it again with File > Open Project (Ctrl+O) or a recent project.\r\n" L"2. Bring in assets\r\n" L"   Drop image, model and sound files on the Content Browser, or use File > Import Asset.\r\n" L"   Move between folders with the tree and the path bar; find assets with the search box and the type list.\r\n" L"3. Build a scene\r\n" L"   Add things with Scene > Add Object and change their position and components in the panel on the right.\r\n" L"   You can also drop assets on the scene view. Move, rotate and scale are W, E and R.\r\n" L"   After changing a prefab instance, apply it to the prefab or revert it with Scene > Selected Prefab Instance.\r\n" L"4. Add logic\r\n" L"   Open a blueprint asset, then right-click an empty place or press Space to find and add nodes. Drag from pins to connect them.\r\n" L"   For C++, use File > New C++ Class and Build > Compile C++ Classes.\r\n" L"5. Play\r\n" L"   F5 plays and Shift+F5 stops. F9 puts a breakpoint on a blueprint node.\r\n" L"6. Save and undo\r\n" L"   Ctrl+S saves; Ctrl+Z and Ctrl+Y undo and redo. If a save conflicts, use File > Recover Save Conflict.\r\n" L"   Unsaved documents are kept separately every 30 seconds. After a crash, the editor offers to restore them when you open the project.\r\n" L"   Deleted assets go to the Windows Recycle Bin. You are told first when another asset still uses them.\r\n" L"7. Make the game\r\n" L"   Set the name, window size and graphics API in Build > Build Profile Settings, then make a Windows game with Build > Package.\r\n" L"\r\n" L"If the layout is in disorder, use View > Reset Layout. If something goes wrong, read the messages in View > Output Log.\r\n";
        return start?
            L"HBEngine 시작하기\r\n" L"\r\n" L"1. 프로젝트 만들기\r\n" L"   파일 > 새 프로젝트에서 2D·3D 템플릿을 골라요. 파일 > 프로젝트 열기(Ctrl+O)나 최근 프로젝트로 다시 열어요.\r\n" L"2. 에셋 넣기\r\n" L"   이미지·모델·소리 파일을 콘텐츠 브라우저로 끌어다 놓거나 파일 > 에셋 가져오기를 써요.\r\n" L"   폴더는 왼쪽 트리와 경로 줄로 이동하고, 검색 칸과 종류 목록으로 찾아요.\r\n" L"3. 장면 꾸미기\r\n" L"   장면 > 오브젝트 추가로 물체를 놓고, 오른쪽 속성 패널에서 위치·컴포넌트를 바꿔요.\r\n" L"   에셋을 장면 화면으로 끌어다 놓아도 배치돼요. 이동·회전·크기는 W·E·R이에요.\r\n" L"   프리팹 인스턴스를 고친 뒤 장면 > 선택한 프리팹 인스턴스에서 프리팹에 적용하거나 되돌려요.\r\n" L"4. 로직 만들기\r\n" L"   블루프린트 에셋을 열고 빈 곳을 우클릭하거나 Space로 노드를 찾아 추가해요. 핀을 끌어 연결해요.\r\n" L"   C++가 필요하면 파일 > 새 C++ 클래스, 빌드 > C++ 클래스 컴파일을 써요.\r\n" L"5. 실행하기\r\n" L"   F5로 플레이하고 Shift+F5로 멈춰요. 블루프린트 노드에 F9로 중단점을 걸 수 있어요.\r\n" L"6. 저장·되돌리기\r\n" L"   Ctrl+S로 저장하고 Ctrl+Z·Ctrl+Y로 되돌리거나 다시 적용해요. 저장이 충돌하면 파일 > 저장 충돌 복구를 써요.\r\n" L"   저장하지 않은 문서는 30초마다 따로 보관돼요. 편집기가 갑자기 꺼지면 다음에 프로젝트를 열 때 복구할지 물어봐요.\r\n" L"   에셋을 지우면 Windows 휴지통으로 가서 되살릴 수 있어요. 다른 에셋이 쓰고 있으면 먼저 알려 줘요.\r\n" L"7. 게임 만들기\r\n" L"   빌드 > 빌드 프로필 설정에서 이름·화면 크기·그래픽 API를 고르고, 빌드 > 패키징으로 Windows 게임을 만들어요.\r\n" L"\r\n" L"창 배치가 흐트러지면 보기 > 기본 배치 복원을 써요. 문제가 생기면 보기 > 출력 로그에서 메시지를 확인해요.\r\n":
            L"단축키 목록\r\n" L"\r\n" L"[전체]\r\n" L"  Ctrl+O        프로젝트 열기\r\n" L"  Ctrl+S        문서 저장\r\n" L"  Ctrl+Shift+S  모두 저장\r\n" L"  Ctrl+W        문서 닫기\r\n" L"  Ctrl+Shift+T  닫은 탭 다시 열기\r\n" L"  Ctrl+Tab       다음 문서 탭 (Ctrl+Shift+Tab 이전)\r\n" L"  Ctrl+Shift+Z  다시 적용\r\n" L"  Ctrl+F        지금 패널의 검색 칸\r\n" L"  F11           편집기 전체 화면 (블루프린트가 멈췄으면 한 단계 실행)\r\n" L"  F10           블루프린트 건너뛰기 (멈췄을 때)\r\n" L"  Shift+F11     블루프린트 나가기 (멈췄을 때)\r\n" L"  Ctrl+Z        되돌리기\r\n" L"  Ctrl+Y        다시 적용\r\n" L"  Alt+↑         콘텐츠 브라우저 상위 폴더\r\n" L"  F5            플레이\r\n" L"  Shift+F5      플레이 중지\r\n" L"  F6            플레이 일시정지 / 계속\r\n" L"  F7            한 프레임 진행\r\n" L"  Ctrl+K        명령·에셋 검색\r\n" L"  Ctrl+Space    콘텐츠 서랍 (콘텐츠 브라우저 열기·닫기)\r\n" L"  F1            이 단축키 목록\r\n" L"\r\n" L"[장면 화면]\r\n" L"  [ / ]         이동 격자 줄이기 / 늘리기\r\n" L"  Alt+G/H/J/K   원근 / 앞 / 위 / 옆 보기\r\n" L"  Ctrl+B        오브젝트 에셋을 콘텐츠 브라우저에서 찾기\r\n" L"  Ctrl+E        오브젝트 에셋 열기\r\n" L"  W / E / R     이동 / 회전 / 크기 도구\r\n" L"  F             선택 오브젝트에 초점\r\n" L"  빈 곳 왼쪽 끌기  앞뒤 이동·좌우 회전 (직교 뷰: 박스 선택)\r\n" L"  Ctrl+Alt+왼쪽 끌기  박스 선택\r\n" L"  G             게임 보기 (편집 표시 숨기기)\r\n" L"  End           바닥에 붙이기\r\n" L"  Ctrl+`        월드 / 로컬 좌표 전환\r\n" L"  V (끄는 중)    꼭짓점에 맞춤\r\n" L"  Ctrl+1~9 / 1~9  카메라 북마크 저장 / 이동\r\n" L"  Ctrl+Shift+P  오브젝트 조종 (Esc로 끝내기)\r\n" L"  Ctrl+Shift+H  FPS 표시\r\n" L"  우클릭 비행 중 휠  카메라 속도\r\n" L"  `             명령 줄 (help)\r\n" L"  왼쪽 클릭     선택 (핸들을 끌면 변환)\r\n" L"  Shift+핸들 끌기  카메라가 함께 이동\r\n" L"  Ctrl+왼쪽/오른쪽/양쪽 끌기  X / Z / 위 축으로 이동\r\n" L"  우클릭 끌기   제자리 둘러보기\r\n" L"  Alt+왼쪽 끌기  궤도 회전\r\n" L"  Alt+우클릭 끌기  앞뒤로 다가가기\r\n" L"  우클릭 (끌지 않음)  오브젝트 메뉴 (이름·복사·삭제·초점·분리·프리팹)\r\n" L"  F2            오브젝트 이름 바꾸기\r\n" L"  우클릭+W·A·S·D·Q·E  비행 이동 (Shift 빠르게, Z/C 시야각)\r\n" L"  + / -         카메라 속도\r\n" L"  휠 버튼 끌기  시점 이동 (직교 뷰: 거리 재기)\r\n" L"  휠           앞뒤로 다가가기\r\n" L"  Alt+4 / 3 / 2  조명 / 조명 없음 / 와이어프레임\r\n" L"  Esc           변환 끌기 취소\r\n" L"  Esc (카메라 끄는 중)  카메라를 끌기 전 자리로\r\n" L"  방향키 / PageUp·Down  선택 오브젝트 옮기기 (선택 없으면 카메라 이동)\r\n" L"  오브젝트 더블클릭  그 오브젝트에 초점\r\n" L"  Delete        선택 오브젝트 삭제\r\n" L"  Ctrl+D        선택 오브젝트 복제\r\n" L"  Ctrl+C / Ctrl+V  복사 / 붙여넣기 (다른 장면에도)\r\n" L"  Ctrl / Shift+클릭  여러 개 선택\r\n" L"\r\n" L"[콘텐츠 브라우저]\r\n" L"  마우스 뒤로/앞으로  폴더 뒤로 / 앞으로\r\n" L"  Backspace     상위 폴더\r\n" L"  Ctrl+R        새로 고침\r\n" L"  에셋을 아웃라이너로 끌기  장면에 배치\r\n" L"  Delete        선택한 에셋을 휴지통으로\r\n" L"  F2            이름 바꾸기\r\n" L"  우클릭        열기·이름·이동·삭제·탐색기에서 보기·경로 복사 / 빈 곳: 새 폴더·새 에셋\r\n" L"  끌어다 놓기   장면에 배치\r\n" L"  폴더 트리로 끌기  다른 폴더로 이동\r\n" L"\r\n" L"[블루프린트·노드 그래프]\r\n" L"  빈 곳 드래그  박스 선택 (Ctrl+클릭 추가/해제, Ctrl+A 전체)\r\n" L"  Alt+핀 클릭    연결 끊기\r\n" L"  노드 더블클릭  함수·매크로 그래프 열기\r\n" L"  F / Home      선택 / 전체 보기\r\n" L"  Q             선택 노드 연결선 곧게\r\n" L"  우클릭        노드 추가 목록\r\n" L"  우클릭 끌기 / 휠 버튼 끌기  화면 이동\r\n" L"  휠           확대 / 축소\r\n" L"  Space         노드 추가 목록\r\n" L"  C             주석 추가\r\n" L"  Ctrl+F        노드 찾기\r\n" L"  Delete        선택 노드 삭제\r\n" L"  F9            중단점 전환\r\n" L"  Esc           연결 중인 선 취소\r\n" L"\r\n" L"[계층]\r\n" L"  Ctrl+클릭 / Shift+클릭  여러 개 / 범위 선택\r\n" L"  검색 칸       이름이나 type:, tag: 로 걸러 보기\r\n" L"  더블클릭      그 오브젝트에 초점\r\n" L"  우클릭        오브젝트 메뉴\r\n" L"  핀 우클릭     연결 끊기 / 출력 값 관찰\r\n" L"\r\n" L"[출력 로그]\r\n" L"  Ctrl+A        모두 선택\r\n" L"  Ctrl+C        복사\r\n";
    }
    // A plain dialog-class frame holding one read-only, selectable EDIT; X or Esc closes it.
    void showHelp(bool start){showText(helpText(start),start?L"HBEngine 도움말 - 시작하기":L"HBEngine 도움말 - 단축키 목록");}
    void showBuildReport(){showText(wide(request("project.buildReport",{{"english",hb::editor_english::enabled()}}).at("text").get<std::string>()).c_str(),L"HBEngine - 빌드 보고서");}
    void showText(const wchar_t* body,const wchar_t* title){
        if(!helpWindow||!IsWindow(helpWindow)){
            RECT owner{};GetWindowRect(window,&owner);
            helpWindow=CreateWindowExW(0,WC_DIALOG,L"",WS_OVERLAPPEDWINDOW,owner.left+S(80),owner.top+S(80),S(640),S(660),window,nullptr,GetModuleHandleW(nullptr),nullptr);
            const HWND text=helpWindow?CreateWindowExW(0,L"EDIT",L"",WS_CHILD|WS_VISIBLE|WS_VSCROLL|ES_MULTILINE|ES_READONLY|ES_AUTOVSCROLL,0,0,1,1,helpWindow,nullptr,GetModuleHandleW(nullptr),nullptr):nullptr;
            if(!text){if(helpWindow)DestroyWindow(helpWindow);helpWindow=nullptr;throw std::runtime_error("도움말 창을 만들 수 없어요.");}
            SendMessageW(text,WM_SETFONT,WPARAM(font),TRUE);SendMessageW(text,EM_SETMARGINS,EC_LEFTMARGIN|EC_RIGHTMARGIN,MAKELPARAM(12,12));
            SetWindowSubclass(helpWindow,[](HWND h,UINT m,WPARAM w,LPARAM l,UINT_PTR,DWORD_PTR)->LRESULT{
                if(m==WM_SIZE){MoveWindow(GetWindow(h,GW_CHILD),0,0,LOWORD(l),HIWORD(l),TRUE);return 0;}
                if(m==WM_CLOSE||(m==WM_COMMAND&&LOWORD(w)==IDCANCEL)){DestroyWindow(h);return 0;}
                if(m==WM_CTLCOLORSTATIC||m==WM_CTLCOLOREDIT){SetTextColor(HDC(w),textColor);SetBkColor(HDC(w),fieldColor);return LRESULT(fieldBrush);}
                return DefSubclassProc(h,m,w,l);},1,0);
            SetWindowSubclass(text,[](HWND h,UINT m,WPARAM w,LPARAM l,UINT_PTR,DWORD_PTR)->LRESULT{if(m==WM_KEYDOWN&&w==VK_ESCAPE){PostMessageW(GetParent(h),WM_CLOSE,0,0);return 0;}return DefSubclassProc(h,m,w,l);},1,0);
            RECT client{};GetClientRect(helpWindow,&client);MoveWindow(text,0,0,client.right,client.bottom,FALSE);
            const BOOL dark=!lightTheme;DwmSetWindowAttribute(helpWindow,20,&dark,sizeof(dark));SetWindowTheme(text,controlTheme(),nullptr);
        }
        const HWND text=GetWindow(helpWindow,GW_CHILD);SetWindowTextW(text,body);SendMessageW(text,EM_SETSEL,0,0);
        SetWindowTextW(helpWindow,uiText(title).c_str());
        ShowWindow(helpWindow,acceptance?SW_HIDE:SW_SHOWNORMAL);if(!acceptance){SetForegroundWindow(helpWindow);SetFocus(text);}
    }
    // Tests, plugins and editor scripts of the open project (ProjectToolsWindow.hpp).
    void showProjectTools(ProjectToolsWindow::Mode mode){
        if(projectFile.empty())throw std::runtime_error("프로젝트를 먼저 여세요.");
        ProjectToolsWindow::Host host;host.request=[this](const char* method,Json params){return request(method,std::move(params));};host.report=[this](const std::exception& error){report(error);};
        host.changed=[this]{if(document.contains("path"))showDocument(request("document.open",{{"path",document.at("path")}}));refreshFiles();};host.open=[this](const std::string& path){captureSource();showDocument(request("document.open",{{"path",path}}));};
        host.root=fs::path(projectFile).parent_path();host.font=font;host.background=bgBrush;host.field=fieldBrush;host.text=textColor;host.backgroundColor=bgColor;host.fieldColor=fieldColor;host.theme=controlTheme();host.dark=!lightTheme;host.hidden=acceptance;host.scale=uiDpi/96.0;
        if(acceptance)host.confirm=[](HWND,const std::wstring& text){return text.find(L"Smoke")!=std::wstring::npos&&text.find(L"feature.js")!=std::wstring::npos;};
        projectTools.show(window,mode,std::move(host));
    }
    // Cells of the open level (WorldMapWindow.hpp).
    void showWorldMap(){
        if(!sceneOpen()||prefabMode())throw std::runtime_error("레벨을 먼저 여세요.");
        WorldMapWindow::Host host;host.map=[this](Json options){if(sceneOpen()&&!prefabMode())options["path"]=document.at("path");return request("world.map",std::move(options));};host.report=[this](const std::exception& error){report(error);};
        host.enable=[this]{captureSource();showDocument(request("scene.runtimeSet",{{"path",document.at("path")},{"key","worldPartition"},{"value",true},{"expectedRevision",document.at("revision")}}));};host.changed=[this]{queueViewport();};
        host.live=[this]{Json p;if(playProcess){const auto file=editorProfile/L"Sessions"/(L"profile-"+std::to_wstring(playPid)+L".json");std::error_code error;if(fs::file_size(file,error)<=64*1024&&!error)try{p=Json::parse(read(file));}catch(const std::exception&){}}return p.is_object()?p.value("world",Json()):Json();};
        host.font=font;host.background=bgBrush;host.text=textColor;host.backgroundColor=bgColor;host.fieldColor=fieldColor;host.theme=controlTheme();host.dark=!lightTheme;host.hidden=acceptance;host.scale=uiDpi/96.0;
        worldMap.show(window,std::move(host));
    }
    // Recompute the UI scale and re-lay everything out; called at start, on DPI change and from 보기 > 편집기 배율.
    void applyScale(){
        double factor=userScale>0?userScale:GetDpiForWindow(window)/96.0;
        if(const char* forced=std::getenv("HB_EDITOR_UI_SCALE"))if(const double value=std::atof(forced);value>=1&&value<=3)factor=value;
        uiDpi=unsigned(std::lround(96*std::clamp(factor,1.0,3.0)));EditorPanelBase::uiScale=float(uiDpi/96.0);
        const HFONT previous=font;font=CreateFontW(-S(13),0,0,0,FW_NORMAL,FALSE,FALSE,FALSE,DEFAULT_CHARSET,0,0,CLEARTYPE_QUALITY,0,L"Segoe UI");
        struct Swap{HFONT from,to;};Swap swap{previous,font};
        EnumThreadWindows(GetCurrentThreadId(),[](HWND top,LPARAM p)->BOOL{const auto& s=*reinterpret_cast<Swap*>(p);if(HFONT(SendMessageW(top,WM_GETFONT,0,0))==s.from)SendMessageW(top,WM_SETFONT,WPARAM(s.to),TRUE);EnumChildWindows(top,[](HWND h,LPARAM q)->BOOL{const auto& t=*reinterpret_cast<Swap*>(q);if(HFONT(SendMessageW(h,WM_GETFONT,0,0))==t.from)SendMessageW(h,WM_SETFONT,WPARAM(t.to),TRUE);return TRUE;},p);return TRUE;},LPARAM(&swap));
        if(previous)DeleteObject(previous);
        if(scaleMenu)CheckMenuRadioItem(scaleMenu,ScaleAuto,Scale200,userScale<=0?ScaleAuto:userScale<1.2?Scale100:userScale<1.4?Scale125:userScale<1.6?Scale150:userScale<1.8?Scale175:Scale200,MF_BYCOMMAND);
        if(files)setBrowserTiles(browserTiles);
        layout();for(auto& [owner,item]:documentWindows)layoutDocumentWindow(owner,item);
        EnumThreadWindows(GetCurrentThreadId(),[](HWND top,LPARAM)->BOOL{RedrawWindow(top,nullptr,nullptr,RDW_INVALIDATE|RDW_ALLCHILDREN|RDW_FRAME);return TRUE;},0);
    }
    // Acceptance evidence: the whole editor window (GDI + D2D panels) as a 32-bit BMP.
    void captureWindow(const fs::path& file){
        // Let pending layout/paint messages run first; PrintWindow on an unpainted window returns a blank frame.
        RedrawWindow(window,nullptr,nullptr,RDW_INVALIDATE|RDW_ALLCHILDREN|RDW_UPDATENOW|RDW_FRAME);
        for(int pass=0;pass<20;++pass){MSG pending;while(PeekMessageW(&pending,nullptr,0,0,PM_REMOVE)){TranslateMessage(&pending);DispatchMessageW(&pending);}Sleep(10);}
        RECT r{};GetWindowRect(window,&r);const int w=r.right-r.left,h=r.bottom-r.top;
        HDC screen=GetDC(nullptr),memory=CreateCompatibleDC(screen);BITMAPINFO info{};info.bmiHeader={sizeof(BITMAPINFOHEADER),w,-h,1,32,BI_RGB};void* bits=nullptr;
        HBITMAP bitmap=CreateDIBSection(screen,&info,DIB_RGB_COLORS,&bits,nullptr,0);const auto old=SelectObject(memory,bitmap);
        PrintWindow(window,memory,PW_RENDERFULLCONTENT);
        BITMAPFILEHEADER head{0x4D42,DWORD(sizeof(BITMAPFILEHEADER)+sizeof(BITMAPINFOHEADER)+w*h*4),0,0,DWORD(sizeof(BITMAPFILEHEADER)+sizeof(BITMAPINFOHEADER))};
        std::ofstream out(file,std::ios::binary);out.write(reinterpret_cast<const char*>(&head),sizeof(head));out.write(reinterpret_cast<const char*>(&info.bmiHeader),sizeof(BITMAPINFOHEADER));out.write(static_cast<const char*>(bits),std::streamsize(w)*h*4);
        SelectObject(memory,old);DeleteObject(bitmap);DeleteDC(memory);ReleaseDC(nullptr,screen);
    }
    // Flat dark tab strip (old .workspace-tab look): active tab gets the page colour and an accent top line.
    void paintTabs(HWND h){
        PAINTSTRUCT paint{};HDC dc=BeginPaint(h,&paint);RECT r{};GetClientRect(h,&r);FillRect(dc,&r,panelBrush);
        const int current=TabCtrl_GetCurSel(h);const auto old=SelectObject(dc,font);SetBkMode(dc,TRANSPARENT);
        for(int i=0;i<TabCtrl_GetItemCount(h);++i){
            RECT item{};TabCtrl_GetItemRect(h,i,&item);wchar_t label[260]{};TCITEMW row{};row.mask=TCIF_TEXT;row.pszText=label;row.cchTextMax=260;TabCtrl_GetItem(h,i,&row);
            if(i==current){const HRGN shape=CreateRoundRectRgn(item.left,item.top+S(2),item.right,item.bottom+S(8),S(8),S(8));FillRgn(dc,shape,tabBrush);DeleteObject(shape);RECT top{item.left+S(3),item.top+S(2),item.right-S(3),item.top+S(4)};FillRect(dc,&top,accentBrush);}
            const bool closable=h==tabs;SetTextColor(dc,i==current?textColor:mutedColor);RECT text=item;text.left+=S(10);text.right-=closable?S(22):S(4);DrawTextW(dc,label,-1,&text,DT_SINGLELINE|DT_VCENTER|DT_LEFT|DT_END_ELLIPSIS|DT_NOPREFIX);
            if(closable){const int cx=item.right-S(13),cy=(item.top+item.bottom)/2+S(1),k=S(4);const HPEN pen=CreatePen(PS_SOLID,std::max(1,S(1)),i==current?textColor:mutedColor);const auto previous=SelectObject(dc,pen);MoveToEx(dc,cx-k,cy-k,nullptr);LineTo(dc,cx+k+1,cy+k+1);MoveToEx(dc,cx+k,cy-k,nullptr);LineTo(dc,cx-k-1,cy+k+1);SelectObject(dc,previous);DeleteObject(pen);}
        }
        SelectObject(dc,old);EndPaint(h,&paint);
    }
    void updateToolButtons(){refreshChrome();}
    // Asset type colour (card underline / row swatch) and label, Unreal content browser style.
    static COLORREF assetColor(const std::string& kind){
        const auto has=[&](const char* part){return kind.find(part)!=std::string::npos;};
        if(kind=="folder")return RGB(0xc9,0xa2,0x4a);if(has("material"))return RGB(0x3f,0xae,0x3f);if(has("texture")||has("image")||has("sprite"))return RGB(0xc8,0x3a,0x3a);
        if(has("blueprint")||has("graph"))return RGB(0x00,0x70,0xe0);if(has("scene")||has("level")||has("world"))return RGB(0xe0,0x7a,0x1f);if(has("model")||has("mesh")||has("lod"))return RGB(0x00,0xa8,0xe8);
        if(has("audio")||has("media")||has("sound"))return RGB(0x8a,0x4a,0xc8);if(has("anim")||has("sequence")||has("timeline")||has("montage"))return RGB(0x3a,0xb5,0xb5);if(has("prefab"))return RGB(0x6a,0x9a,0xd6);
        if(has("widget")||has("ui"))return RGB(0xa0,0xa0,0xf0);if(has("code")||has("source"))return RGB(0x9a,0x9a,0x9a);return RGB(0x6a,0x6a,0x6a);
    }
    static std::wstring assetLabel(const std::string& kind){
        const auto has=[&](const char* part){return kind.find(part)!=std::string::npos;};
        if(kind=="folder")return L"폴더";if(has("materialinstance"))return L"머티리얼 인스턴스";if(has("material"))return L"머티리얼";if(has("texture")||has("image"))return L"텍스처";if(has("sprite"))return L"스프라이트";
        if(has("blueprint"))return L"블루프린트";if(has("scene"))return L"레벨";if(has("model")||has("mesh"))return L"메시";if(has("audio")||has("media"))return L"사운드";if(has("prefab"))return L"프리팹";
        if(has("anim"))return L"애니메이션";if(has("sequence"))return L"시퀀스";if(has("widget")||has("ui"))return L"위젯";if(has("code"))return L"소스";return wide(kind);
    }
    // Windows thumbnail (images, video, anything with a shell thumbnail handler); cached per path, nullptr when none.
    static bool engineThumbnail(const std::string& path){const auto ends=[&](const char* s){const std::string x=s;return path.size()>x.size()&&path.compare(path.size()-x.size(),x.size(),x)==0;};return ends(".hbmesh.json")||ends(".hbmaterial.json");}
    HBITMAP thumbnail(const std::string& path){
        if(path.empty()||projectRoot.empty())return nullptr;
        if(const auto found=thumbnails.find(path);found!=thumbnails.end())return found->second;
        if(thumbnails.size()>512){for(auto& [key,bitmap]:thumbnails)if(bitmap)DeleteObject(bitmap);thumbnails.clear();}
        HBITMAP bitmap=nullptr;IShellItemImageFactory* factory=nullptr;
        const auto file=(projectRoot/fs::path(wide(path))).lexically_normal();
        if(SUCCEEDED(SHCreateItemFromParsingName(file.c_str(),nullptr,IID_PPV_ARGS(&factory)))){factory->GetImage(SIZE{S(96),S(96)},SIIGBF_THUMBNAILONLY|SIIGBF_BIGGERSIZEOK,&bitmap);factory->Release();}
        // Meshes and materials: the session renders a PNG, which the shell then loads like any image.
        if(!bitmap&&engineThumbnail(path))try{const auto png=request("asset.thumbnail",{{"path",path}}).value("file",Json());if(png.is_string()&&SUCCEEDED(SHCreateItemFromParsingName(wide(png.get<std::string>()).c_str(),nullptr,IID_PPV_ARGS(&factory)))){factory->GetImage(SIZE{S(96),S(96)},SIIGBF_BIGGERSIZEOK,&bitmap);factory->Release();}}catch(const std::exception&){}
        thumbnails[path]=bitmap;return bitmap;
    }
    LRESULT drawAssetItem(NMLVCUSTOMDRAW& draw){
        const int i=int(draw.nmcd.dwItemSpec);if(i<0||i>=int(entries.size()))return CDRF_DODEFAULT;
        const HDC dc=draw.nmcd.hdc;RECT r{};ListView_GetItemRect(files,i,&r,LVIR_BOUNDS);
        const auto& row=entries.at(i);const auto kind=row.value("kind",std::string());const bool selected=ListView_GetItemState(files,i,LVIS_SELECTED)!=0,hot=(draw.nmcd.uItemState&CDIS_HOT)!=0;
        const COLORREF tint=assetColor(kind);const auto name=wide(row.value("name",std::string()));const auto type=assetLabel(kind);
        const auto fillRect=[&](RECT box,COLORREF c){const HBRUSH b=CreateSolidBrush(c);FillRect(dc,&box,b);DeleteObject(b);};
        const auto old=SelectObject(dc,font);SetBkMode(dc,TRANSPARENT);
        if(browserTiles){
            RECT card{};ListView_GetItemRect(files,i,&card,LVIR_ICON);InflateRect(&card,-S(3),0);
            fillRect(card,selected?pickColor:hot?hotColor:cardColor);
            RECT thumb{card.left,card.top,card.right,card.top+T(62)};fillRect(thumb,thumbColor);
            const int size=T(38),cx=(thumb.left+thumb.right)/2,cy=(thumb.top+thumb.bottom)/2;
            const HBITMAP picture=kind=="folder"?nullptr:thumbnail(row.value("path",std::string()));
            if(picture){BITMAP info{};GetObjectW(picture,sizeof(info),&info);const int box=T(56);const double fit=std::min(double(box)/std::max<LONG>(1,info.bmWidth),double(box)/std::max<LONG>(1,std::abs(info.bmHeight)));const int pw=std::max(1,int(info.bmWidth*fit)),ph=std::max(1,int(std::abs(info.bmHeight)*fit));
                const HDC memory=CreateCompatibleDC(dc);const auto kept=SelectObject(memory,picture);BLENDFUNCTION blend{AC_SRC_OVER,0,255,AC_SRC_ALPHA};SetStretchBltMode(dc,HALFTONE);AlphaBlend(dc,cx-pw/2,cy-ph/2,pw,ph,memory,0,0,info.bmWidth,std::abs(info.bmHeight),blend);SelectObject(memory,kept);DeleteDC(memory);}
            else if(kind.find("material")!=std::string::npos){
                // Material ball: concentric discs from the tint toward a highlight, offset up-left.
                for(int k=0;k<14;++k){const double t=k/13.0;const int rad=int(size/2*(1-t*.7)),ox=int(-size*.16*t),oy=int(-size*.18*t);const auto shade=[&](BYTE v){return BYTE(std::min(255.0,v*(.35+.65*t)+255*.35*t*t));};const COLORREF c=RGB(shade(GetRValue(tint)),shade(GetGValue(tint)),shade(GetBValue(tint)));
                    const HBRUSH b=CreateSolidBrush(c);const HPEN p=CreatePen(PS_NULL,0,0);const auto ob=SelectObject(dc,b);const auto op=SelectObject(dc,p);Ellipse(dc,cx+ox-rad,cy+oy-rad,cx+ox+rad,cy+oy+rad);SelectObject(dc,ob);SelectObject(dc,op);DeleteObject(b);DeleteObject(p);}
            }
            else if(kind=="folder"){RECT body{cx-size/2,cy-size/3,cx+size/2,cy+size/3};fillRect(body,tint);RECT tab{cx-size/2,cy-size/3-S(5),cx-size/8,cy-size/3};fillRect(tab,tint);}
            else{const HBRUSH b=CreateSolidBrush(tint);const HRGN shape=CreateRoundRectRgn(cx-size/2,cy-size/2,cx+size/2,cy+size/2,S(6),S(6));FillRgn(dc,shape,b);DeleteObject(shape);DeleteObject(b);}
            RECT label{card.left+S(5),thumb.bottom+S(3),card.right-S(4),thumb.bottom+S(20)};SetTextColor(dc,strongTextColor);DrawTextW(dc,name.c_str(),-1,&label,DT_SINGLELINE|DT_END_ELLIPSIS|DT_NOPREFIX);
            RECT typeRect{card.left+S(5),label.bottom,card.right-S(4),card.bottom-S(4)};SetTextColor(dc,mutedColor);DrawTextW(dc,type.c_str(),-1,&typeRect,DT_SINGLELINE|DT_END_ELLIPSIS|DT_NOPREFIX);
            RECT line{card.left,card.bottom-S(3),card.right,card.bottom};fillRect(line,tint);
        }else{
            RECT client{};GetClientRect(files,&client);RECT full{0,r.top,client.right,r.bottom};fillRect(full,selected?pickColor:hot?hotColor:fieldColor);
            RECT swatch{S(8),r.top+(r.bottom-r.top-S(10))/2,S(18),r.top+(r.bottom-r.top-S(10))/2+S(10)};fillRect(swatch,tint);
            RECT text{S(26),r.top,full.right-S(110),r.bottom};SetTextColor(dc,textColor);DrawTextW(dc,name.c_str(),-1,&text,DT_SINGLELINE|DT_VCENTER|DT_END_ELLIPSIS|DT_NOPREFIX);
            RECT typeRect{full.right-S(104),r.top,full.right-S(6),r.bottom};SetTextColor(dc,mutedColor);DrawTextW(dc,type.c_str(),-1,&typeRect,DT_SINGLELINE|DT_VCENTER|DT_RIGHT|DT_END_ELLIPSIS|DT_NOPREFIX);
        }
        SelectObject(dc,old);return CDRF_SKIPDEFAULT;
    }
    // Outliner type column (Unreal-style); object kinds come from the placement catalog.
    static std::string kindLabel(std::string kind,bool camera){
        if(camera)return "카메라";std::transform(kind.begin(),kind.end(),kind.begin(),[](unsigned char c){return char(std::tolower(c));});
        const auto has=[&](const char* part){return kind.find(part)!=std::string::npos;};
        if(has("light")||has("sun"))return "라이트";if(has("character")||has("player")||has("pawn"))return "캐릭터";if(has("camera"))return "카메라";if(has("widget")||has("ui"))return "위젯";if(has("audio")||has("sound"))return "사운드";
        if(has("particle")||has("vfx"))return "파티클";if(has("probe"))return "반사 프로브";if(has("empty")||has("group"))return "빈 오브젝트";if(has("sprite"))return "스프라이트";
        if(has("cube")||has("sphere")||has("plane")||has("cylinder")||has("capsule")||has("mesh")||has("model"))return "스태틱 메시";
        return kind;
    }
    static const char* chipTip(const std::string& id){static const std::map<std::string,const char*> tips{{"save","문서 저장 (Ctrl+S)"},{"add","오브젝트·에셋 추가"},{"import","에셋 가져오기"},{"play","플레이 (F5)"},{"pause","일시정지 / 계속 (F6)"},{"stop","플레이 중지 (Shift+F5)"},{"build","빌드·패키징"},{"settings","프로젝트·편집기 설정"},{"help","도움말 (F1 단축키 목록)"},{"move","이동 도구 (W)"},{"rotate","회전 도구 (E)"},{"scale","크기 도구 (R)"},{"space","월드 / 로컬 좌표 (Ctrl+\`)"},{"pivot","기즈모를 피벗 / 경계 중심에"},{"snap","스냅 켜기 / 끄기"},{"snapsize","회전·크기 스냅 값"},{"grid","바닥 격자 표시"},{"camera","장면 카메라로 보기"},{"viewmode","보기 모드 (Alt+4/3/2)"},{"quad","4분할 뷰포트"},{"speed","카메라 속도 (+/−, 비행 중 휠)"},{"focus","선택 오브젝트에 초점 (F)"},{"frame","전체 보기 (Home)"},{"pilot","오브젝트 조종 (Ctrl+Shift+P)"},{"surface","표면 스냅"},{"fps","FPS 표시 (Ctrl+Shift+H)"},{"drawer","콘텐츠 브라우저 (Ctrl+Space)"},{"log","출력 로그"}};const auto it=tips.find(id);return it==tips.end()?"":it->second;}
    static Json chip(const char* id,const char* glyph,std::string label,const char* kind="button",bool active=false,bool right=false,bool enabled=true){Json item={{"id",id},{"glyph",glyph},{"label",std::move(label)},{"kind",kind},{"active",active},{"right",right},{"enabled",enabled},{"tip",chipTip(id)}};return item;}
    static Json strip(const char* key,float r,float g,float b){return {{"theme",{{"background",{tone(r),tone(g),tone(b)}}}}};}
    // Item lists for every chrome strip; called after layout and whenever tool, snap, play or selection state changes.
    void refreshChrome(){
        if(!window)return;
        const bool playing=playProcess!=nullptr;
        Json top=Json::array({chip("save",u8"\uE74E",""),{{"kind","sep"}},chip("add",u8"\uE710","추가","dropdown"),chip("import",u8"\uE8E5","가져오기"),{{"kind","sep"}},chip("play",u8"\uE768","",  "button",false,false,!playing),chip("pause",playPaused?u8"\uE768":u8"\uE769","","button",playPaused,false,playing),chip("frame",u8"\uE893","","button",false,false,playing),chip("stop",u8"\uE71A","","button",false,false,playing),{{"kind","sep"}},chip("build",u8"\uE90F","빌드","dropdown"),chip("settings",u8"\uE713","설정","dropdown",false,true),chip("help",u8"\uE897","도움말","button",false,true)});
        top[5]["tint"]={.25f,.68f,.25f};
        topStrip.update({{"items",top},{"theme",{{"background",{tone(.082f),tone(.082f),tone(.082f)}}}}});
        const auto& tool=viewport.transformTool();
        const int camera=int(SendMessageW(views,CB_GETCURSEL,0,0));std::wstring cameraName(256,L' ');cameraName.resize(camera>=0?std::max<LRESULT>(0,SendMessageW(views,CB_GETLBTEXT,camera,LPARAM(cameraName.data()))):0);
        const auto number=[](double v){auto t=std::to_string(v);t.erase(t.find_last_not_of('0')+1);if(!t.empty()&&t.back()=='.')t.pop_back();return t;};
        std::string fpsLabel;if(showFps){char text[64];std::snprintf(text,sizeof text,fpsGpuMs>=0?"%d FPS · GPU %.1f ms":"%d FPS",int(fpsTimes.size()),fpsGpuMs);fpsLabel=text;if(lastViewStats.contains("triangles")){char more[96];std::snprintf(more,sizeof more," · %d tris · %d obj",lastViewStats.value("triangles",0),lastViewStats.value("objects",0));fpsLabel+=more;if(lastViewStats.contains("denseDrawn")){std::snprintf(more,sizeof more," · dense %lld/%lld tris · %lld clusters",lastViewStats.value("denseDrawn",0ll),lastViewStats.value("denseSource",0ll),lastViewStats.value("denseClusters",0ll));fpsLabel+=more;}}}
        viewStrip.update({{"items",Json::array({chip("camera",u8"\uE722",utf8(cameraName.empty()?L"편집기 카메라":cameraName),"dropdown"),chip("viewmode",u8"\uE706",viewMode=="unlit"?"조명 없음":viewMode=="wireframe"?"와이어프레임":"조명","dropdown"),chip("pilot",u8"\uE7B7",pilotId.empty()?"":"조종 끝내기",pilotId.empty()?"text":"button"),chip("fps",u8"",fpsLabel,"text"),chip("speed",u8"\uE7C1",std::to_string(cameraSpeed),"dropdown",false,true),chip("pivot",u8"\uE7C9",pivotCenter?"중심":"피벗","button",false,true),chip("space",localSpace?u8"\uE7B8":u8"\uE909",localSpace?"로컬":"월드","button",false,true),chip("surface",u8"\uE81D","","toggle",surfaceSnap,true),chip("grid",u8"\uE80A","","toggle",showGrid,true),chip("quad",u8"\uF0E2","","toggle",quadView,true),
            chip("move",u8"\uE7C2","","toggle",tool=="translate",true),chip("rotate",u8"\uE7AD","","toggle",tool=="rotate",true),chip("scale",u8"\uE740","","toggle",tool=="scale",true),{{"kind","sep"},{"right",true}},
            chip("snap",u8"\uE80A",number(snapGrid),"toggle",snapOn,true),chip("snapsize",u8"","∠ "+number(snapAngle)+"°","dropdown",false,true),{{"kind","sep"},{"right",true}},chip("focus",u8"\uE8A3","","button",false,true)})},{"theme",{{"background",{tone(.118f),tone(.118f),tone(.118f)}}}}});
        static const std::map<std::string,std::string> titles{{"outliner","아웃라이너"},{"details","디테일"},{"content","콘텐츠 브라우저"},{"log","출력 로그"},{"history","실행 취소 기록"},{"profiler","프로파일러"},{"source","소스 관리"}};
        for(const char* slot:{"left","right","bottom"}){Json items=Json::array();for(const auto& panel:dockVisible[slot])items.push_back({{"id","dock:"+panel},{"label",titles.at(panel)},{"kind","tab"},{"active",dockActive[slot]==panel}});dockStrip(slot).update({{"items",items},{"theme",{{"background",{tone(.102f),tone(.102f),tone(.102f)}}}}});}
        outlinerHead.update({{"items",Json::array({chip("","","항목 레이블","text"),chip("","","유형","text",false,true)})},{"theme",{{"background",{tone(.165f),tone(.165f),tone(.165f)}}}}});
        outlinerFoot.update({{"items",Json::array({chip("","",(hb::editor_english::enabled()?std::to_string(sceneRows.size())+" objects ("+std::to_string(selectedIds().size())+" selected)":std::to_string(sceneRows.size())+"개 오브젝트 ("+std::to_string(selectedIds().size())+"개 선택됨)"),"text")})},{"theme",{{"background",{tone(.141f),tone(.141f),tone(.141f)}}}}});
        {
            std::string crumb="콘텐츠";for(std::size_t start=0;!folder.empty()&&start<=folder.size();){const auto slash=folder.find('/',start);crumb+=" \u203A "+folder.substr(start,slash==std::string::npos?std::string::npos:slash-start);if(slash==std::string::npos)break;start=slash+1;}
            const int typeIndex=int(SendMessageW(assetType,CB_GETCURSEL,0,0));std::wstring typeName(128,L' ');typeName.resize(typeIndex>=0?std::max<LRESULT>(0,SendMessageW(assetType,CB_GETLBTEXT,typeIndex,LPARAM(typeName.data()))):0);
            contentStrip.update({{"items",Json::array({chip("c-add",u8"\uE710","추가","dropdown"),chip("c-import",u8"\uE8E5","가져오기"),{{"kind","sep"}},chip("c-back",u8"\uE72B","","button",false,false,folderPosition>0),chip("c-forward",u8"\uE72A","","button",false,false,folderPosition+1<folderHistory.size()),chip("c-path",u8"\uE8B7",crumb),
                chip("c-type",u8"\uE71C",utf8(typeName.empty()?L"모든 유형":typeName),"dropdown",false,true),chip("c-recursive",u8"\uE8B9","하위 폴더","toggle",SendMessageW(assetRecursive,BM_GETCHECK,0,0)==BST_CHECKED,true),chip("c-tiles",browserTiles?u8"\uE80A":u8"\uE8FD","","toggle",false,true)})},{"theme",{{"background",{tone(.165f),tone(.165f),tone(.165f)}}}}});
        }
        statusStrip.update({{"items",Json::array({chip("drawer",u8"\uE8B7","콘텐츠 브라우저","button",!consoleVisible),chip("log",u8"\uE8A5","출력 로그","button",consoleVisible)})},{"theme",{{"background",{tone(.082f),tone(.082f),tone(.082f)}}}}});
    }
    // Right-click menus (Unreal-style): scene objects, assets and folders. Items reuse the normal commands.
    void contextMenu(const std::vector<std::pair<Command,const wchar_t*>>& items,POINT at){
        const HMENU menu=CreatePopupMenu();for(const auto& [id,text]:items){if(!text)AppendMenuW(menu,MF_SEPARATOR,0,nullptr);else AppendMenuW(menu,MF_STRING,id,text);}
        const int choice=popup(menu,at);DestroyMenu(menu);if(choice>0)perform(Command(choice));
    }
    void sceneContextMenu(POINT at){
        if(rigOpen()){
            HMENU menu=CreatePopupMenu();static const std::pair<const char*,const wchar_t*> rows[]={{"key",L"키 넣기"},{"reset",L"초기화"},{"mirror",L"반대쪽에 복사"},{"keyAll",L"모두 키 넣기"},{"resetAll",L"모두 초기화"},{"mirrorAll",L"좌우 바꾸기"},{"match",L"IK·FK 맞추기"},{"graph",L"노드 그래프"}};
            for(int i=0;i<8;++i){if(i==3)AppendMenuW(menu,MF_SEPARATOR,0,nullptr);AppendMenuW(menu,MF_STRING|(i<3&&sceneSelection.empty()?MF_GRAYED:0),UINT_PTR(i+1),rows[i].second);}
            const int choice=popup(menu,at);DestroyMenu(menu);if(choice>0)editRig({{"op",rows[choice-1].first}});return;
        }
        if(sceneSelection.empty()){contextMenu({{AddActor,L"오브젝트 추가…"},{PasteActor,L"붙여넣기\tCtrl+V"},{Command(0),nullptr},{ExpandAllOutliner,L"모두 펼치기"},{CollapseAllOutliner,L"모두 접기"}},at);return;}
        contextMenu({{RenameActor,L"이름 바꾸기\tF2"},{CutActor,L"잘라내기\tCtrl+X"},{CopyActor,L"복사\tCtrl+C"},{PasteActor,L"붙여넣기\tCtrl+V"},{DuplicateActor,L"복제\tCtrl+D"},{DeleteActor,L"삭제\tDelete"},{Command(0),nullptr},
            {FocusActor,L"선택 항목에 초점\tF"},{DropToFloor,L"바닥에 붙이기\tEnd"},{PilotToggle,L"이 오브젝트 조종\tCtrl+Shift+P"},{DetachActor,L"부모에서 분리"},{AddComponent,L"컴포넌트 추가…"},{Command(0),nullptr},
            {ReplaceWithAsset,L"선택한 에셋으로 교체"},{MeasureSelection,L"선택 거리 재기"},{BatchRename,L"이름 일괄 바꾸기…"},{MoveToFolder,L"폴더로 옮기기…"},{BakePlacement,L"배치 결과 굽기"},{RemoveFromFolder,L"폴더에서 빼기"},{HideSelected,L"선택 숨기기\tH"},{GroupSelection,L"빈 부모로 묶기\tCtrl+G"},{SelectSimilar,L"같은 종류·에셋 모두 선택"},{SelectChildren,L"자식까지 모두 선택\tCtrl+Shift+A"},{SnapSelectionToGrid,L"격자에 맞추기"},{ExpandAllOutliner,L"모두 펼치기"},{CollapseAllOutliner,L"모두 접기"},{Command(0),nullptr},
            {PrefabApply,L"프리팹에 변경 적용"},{PrefabRevert,L"프리팹 변경 되돌리기"},{PrefabUnpack,L"프리팹 연결 풀기"}},at);
    }
    // Acceptance runs hidden: a popup would wait forever, so it only records that a menu was offered.
    int popupsOffered=0;
    int popup(HMENU menu,POINT at){if(acceptance){++popupsOffered;return 0;}return menu?int(TrackPopupMenu(hb::editor_english::translateMenu(menu),TPM_RETURNCMD|TPM_NONOTIFY|TPM_LEFTALIGN|TPM_TOPALIGN,at.x,at.y,0,window,nullptr)):0;}
    void chromeCommand(const std::string& id,POINT at){
        if(id=="save")perform(Save);else if(id=="add")perform(CreateItem);else if(id=="import")perform(ImportAsset);
        else if(id=="play")perform(PlayScene);else if(id=="stop")perform(StopPlay);else if(id=="pause")perform(PauseGame);else if(id=="frame")perform(StepGameFrame);else if(id=="help")perform(ShowShortcuts);
        else if(id=="build"){if(const int choice=popup(buildMenuHandle,at))perform(Command(choice));}
        else if(id=="settings"){if(const int choice=popup(settingsMenu,at))perform(Command(choice));}
        else if(id=="move")perform(ToolMove);else if(id=="rotate")perform(ToolRotate);else if(id=="scale")perform(ToolScale);
        else if(id=="snap")perform(SnapToggle);else if(id=="focus")perform(FocusActor);
        else if(id=="snapsize"){if(const int choice=popup(snapMenu,at))perform(Command(choice));}
        else if(id=="viewmode"){HMENU menu=CreatePopupMenu();AppendMenuW(menu,MF_STRING|(viewMode=="lit"?MF_CHECKED:0),ViewLit,L"조명");AppendMenuW(menu,MF_STRING|(viewMode=="unlit"?MF_CHECKED:0),ViewUnlit,L"조명 없음");AppendMenuW(menu,MF_STRING|(viewMode=="wireframe"?MF_CHECKED:0),ViewWireframe,L"와이어프레임");AppendMenuW(menu,MF_SEPARATOR,0,nullptr);AppendMenuW(menu,MF_STRING|(gameView?MF_CHECKED:0),GameViewToggle,L"게임 보기\tG");if(const int choice=popup(menu,at))perform(Command(choice));DestroyMenu(menu);}
        else if(id=="pivot")perform(PivotToggle);else if(id=="space")perform(SpaceToggle);else if(id=="surface")perform(SurfaceSnapToggle);else if(id=="grid")perform(GridToggle);else if(id=="quad")perform(QuadToggle);else if(id=="pilot"){if(!pilotId.empty())perform(PilotToggle);}
        else if(id=="speed"){HMENU menu=CreatePopupMenu();for(int i=1;i<=speedLevels;i++){wchar_t label[64];swprintf(label,64,L"카메라 속도 %d  (×%g)",i,speedScale(i));AppendMenuW(menu,MF_STRING|(i==cameraSpeed?MF_CHECKED:0)|(i==11?MF_MENUBARBREAK:0),CameraSpeedFirst+i-1,label);}AppendMenuW(menu,MF_SEPARATOR,0,nullptr);static const int fovs[]={30,45,60,75,90,110};for(int i=0;i<6;i++)AppendMenuW(menu,MF_STRING|(std::abs(cameraFov-fovs[i])<.01?MF_CHECKED:0),1100+i,(L"시야각 "+std::to_wstring(fovs[i])+L"°").c_str());if(const int choice=popup(menu,at)){if(choice>=1100&&choice<1106)setCameraLens(fovs[choice-1100],cameraNear,cameraFar);else perform(Command(choice));}DestroyMenu(menu);}
        else if(id=="camera"){
            const HMENU menu=CreatePopupMenu();const int count=int(SendMessageW(views,CB_GETCOUNT,0,0)),current=int(SendMessageW(views,CB_GETCURSEL,0,0));
            for(int i=0;i<count;++i){std::wstring name(256,L' ');name.resize(std::max<LRESULT>(0,SendMessageW(views,CB_GETLBTEXT,i,LPARAM(name.data()))));AppendMenuW(menu,MF_STRING|(i==current?MF_CHECKED:0),UINT_PTR(i+1),name.c_str());}
            const int choice=popup(menu,at);DestroyMenu(menu);
            if(choice>0&&sceneOpen()){SendMessageW(views,CB_SETCURSEL,choice-1,0);selectCameraView(cameraRows.at(choice-1),cameraId,cameraDirection,cameraOutputs);queueViewport();}
        }
        else if(id=="c-add")perform(NewAsset);else if(id=="c-import")perform(ImportAsset);else if(id=="c-back")perform(FolderBack);else if(id=="c-forward")perform(FolderForward);else if(id=="c-path")perform(FolderPath);
        else if(id=="c-tiles"){setBrowserTiles(!browserTiles);layout();}
        else if(id=="c-recursive"){SendMessageW(assetRecursive,BM_SETCHECK,SendMessageW(assetRecursive,BM_GETCHECK,0,0)==BST_CHECKED?BST_UNCHECKED:BST_CHECKED,0);refreshFiles();}
        else if(id=="c-type"){
            const HMENU menu=CreatePopupMenu();const int count=int(SendMessageW(assetType,CB_GETCOUNT,0,0)),current=int(SendMessageW(assetType,CB_GETCURSEL,0,0));
            for(int i=0;i<count;++i){std::wstring name(128,L' ');name.resize(std::max<LRESULT>(0,SendMessageW(assetType,CB_GETLBTEXT,i,LPARAM(name.data()))));AppendMenuW(menu,MF_STRING|(i==current?MF_CHECKED:0),UINT_PTR(i+1),name.c_str());}
            const int choice=popup(menu,at);DestroyMenu(menu);if(choice>0){SendMessageW(assetType,CB_SETCURSEL,choice-1,0);refreshFiles();}
        }
        else if(id.rfind("dock:",0)==0){const auto panel=id.substr(5);dockActive[dockSlotOf(panel)]=panel;layout();saveLayout();return;}
        else if(id=="drawer"){if(consoleVisible)perform(ShowConsole);}else if(id=="log"){if(!consoleVisible)perform(ShowConsole);}
        refreshChrome();
    }
    void updateSnapMenu(){
        refreshChrome();
        if(!snapMenu)return;CheckMenuItem(snapMenu,SnapToggle,MF_BYCOMMAND|(snapOn?MF_CHECKED:MF_UNCHECKED));
        static const double grids[]={.1,.25,.5,1,2},angles[]={5,15,45,90};
        for(int i=0;i<5;i++)if(std::abs(grids[i]-snapGrid)<1e-9)CheckMenuRadioItem(snapMenu,SnapGridFirst,SnapGridLast,SnapGridFirst+i,MF_BYCOMMAND);
        for(int i=0;i<4;i++)if(std::abs(angles[i]-snapAngle)<1e-9)CheckMenuRadioItem(snapMenu,SnapAngleFirst,SnapAngleLast,SnapAngleFirst+i,MF_BYCOMMAND);
        {static const double scales[]={.1,.25,.5,1};for(int i=0;i<4;i++)if(std::abs(scales[i]-snapScale)<1e-9)CheckMenuRadioItem(snapMenu,SnapScaleFirst,SnapScaleLast,SnapScaleFirst+i,MF_BYCOMMAND);}
    }
    void copyActors(){
        if(!sceneOpen()||sceneSelection.empty())return;
        sceneClipboard=request("scene.copy",{{"ids",selectedIds()}}).at("objects");
        statusText((L"오브젝트 "+std::to_wstring(selectedIds().size())+L"개를 복사했어요.").c_str());
    }
    void pasteActors(){if(sceneOpen()&&!sceneClipboard.empty())editScene({{"action","paste"},{"clipboard",sceneClipboard}});}
    void moveAsset(const std::string& path,const std::string& target){
        if(target.empty())throw std::runtime_error("Assets·Source·Settings 아래 폴더로 옮겨 주세요.");
        const auto moved=request("content.move",{{"path",path},{"folder",target}});
        refreshFiles();statusText((L"에셋을 옮겼어요: "+wide(moved.at("path"))).c_str());
    }
    // Content browser selection: every selected row (Ctrl/Shift+click, Ctrl+A in the browser).
    std::vector<int> selectedEntries()const{std::vector<int> rows;for(int i=ListView_GetNextItem(files,-1,LVNI_SELECTED);i>=0;i=ListView_GetNextItem(files,i,LVNI_SELECTED))if(i<int(entries.size()))rows.push_back(i);return rows;}
    void moveSelectedAsset(){
        const auto rows=selectedEntries();if(rows.empty())return;
        const auto target=inputName(L"옮길 폴더 (예: Assets/Props)",wide(folder),240);if(target.empty())return;
        std::vector<std::string> paths;for(const int i:rows)paths.push_back(entries.at(i).at("path").get<std::string>());
        for(const auto& path:paths)moveAsset(path,utf8(target));
    }
    void deleteSelectedAsset(){
        const auto rows=selectedEntries();if(rows.empty())return;
        std::vector<std::string> paths;for(const int i:rows)paths.push_back(entries.at(i).at("path").get<std::string>());
        const auto question=paths.size()==1?L"'"+wide(entries.at(rows.front()).at("name"))+L"'을(를) 휴지통으로 옮길까요?":std::to_wstring(paths.size())+L"개 에셋을 휴지통으로 옮길까요?";
        if(!acceptance&&MessageBoxW(window,question.c_str(),L"에셋 삭제",MB_OKCANCEL|MB_ICONQUESTION)!=IDOK)return;
        // Unreferenced assets go first; referenced ones are listed once and moved only after a second OK.
        std::vector<std::string> referenced;std::wstring users;std::size_t moved=0;
        for(const auto& path:paths){const auto result=request("content.delete",{{"path",path}});if(result.at("deleted").get<bool>()){++moved;continue;}referenced.push_back(path);for(const auto& row:result.at("referencers")){if(users.size()>600)break;users+=L"\n· "+wide(row);}}
        if(!referenced.empty()){
            const auto warning=std::to_wstring(referenced.size())+L"개 에셋을 쓰는 곳이 있어요. 지우면 아래 에셋에서 참조가 끊겨요."+users+L"\n\n그래도 휴지통으로 옮길까요?";
            if(acceptance||MessageBoxW(window,warning.c_str(),L"에셋 삭제",MB_OKCANCEL|MB_ICONWARNING)==IDOK)for(const auto& path:referenced){request("content.delete",{{"path",path},{"force",true}});++moved;}
        }
        refreshFiles();statusText((std::to_wstring(moved)+L"개 에셋을 휴지통으로 옮겼어요.").c_str());
    }
    // Unsaved documents are copied every 30 s; after a crash the next open offers them back.
    void autosaveNow(){try{request("editor.autosave");}catch(const std::exception& error){statusText((L"자동 저장 실패: "+wide(error.what())).c_str());}}
    void offerAutosaves(){
        const auto rows=request("editor.autosaves");if(rows.empty())return;
        std::wstring names;for(const auto& row:rows){if(names.size()>600){names+=L"\n…";break;}names+=L"\n· "+wide(row.at("path"));}
        const auto question=L"지난번에 저장하지 못한 작업이 있어요."+names+L"\n\n복구할까요? (아니요를 누르면 버려요)";
        const int choice=acceptance?IDYES:MessageBoxW(window,question.c_str(),L"작업 복구",MB_YESNO|MB_ICONQUESTION);
        Json last;
        for(const auto& row:rows){
            if(choice==IDYES){try{last=request("editor.restoreAutosave",{{"path",row.at("path")}});}catch(const std::exception& error){report(error);}}
            else request("editor.discardAutosave",{{"path",row.at("path")}});
        }
        if(!last.is_null()){showDocument(last);statusText(L"자동 저장본을 복구했어요. 저장해야 파일에 반영돼요.");}
    }
    void refreshRecent(){
        recent=request("project.recent");
        while(GetMenuItemCount(recentMenu)>0)DeleteMenu(recentMenu,0,MF_BYPOSITION);
        if(recent.empty())AppendMenuW(recentMenu,MF_STRING|MF_GRAYED,0,L"최근 프로젝트 없음");
        for(std::size_t i=0;i<recent.size();++i){
            const auto name=wide(recent.at(i).at("name"));
            AppendMenuW(recentMenu,MF_STRING,RecentBase+i,name.c_str());
        }
        AppendMenuW(recentMenu,MF_SEPARATOR,0,nullptr);AppendMenuW(recentMenu,MF_STRING|(recent.empty()?MF_GRAYED:0),ClearRecent,L"최근 목록 지우기");AppendMenuW(recentMenu,MF_STRING|(openLast?MF_CHECKED:0),OpenLastToggle,L"시작할 때 마지막 프로젝트 열기");
    }
    void report(const std::exception& error){
        statusText(wide(error.what()).c_str(),2);
        if(!acceptance)MessageBoxW(window,wide(error.what()).c_str(),L"HBEngine",MB_OK|MB_ICONWARNING);
    }
    void statusText(const wchar_t* text,int severity=-1){
        SetWindowTextW(status,text);UpdateWindow(status);appendLog(utf8(text),severity);
    }
    static std::wstring uiText(const std::wstring& text){return hb::editor_english::enabled()?hb::editor_english::translate(text):text;}
    // Dense mesh builds run in the background: progress in the status bar, and the views load again when one ends.
    void showDense(const Json& state){
        if(!state.is_object()||!state.contains("serial"))return;
        const auto& job=state.at("building");
        if(job.is_object()){denseBuilding=true;SetWindowTextW(status,(uiText(L"고밀도 메시")+L" "+std::to_wstring(job.value("progress",0))+L"% · "+wide(job.value("name",std::string()))).c_str());}
        if(const int serial=state.value("serial",0);serial!=denseSerial){denseSerial=serial;denseBuilding=job.is_object();const auto error=state.value("error",std::string());
            if(!error.empty())statusText(wide(error).c_str(),2);else if(!denseBuilding)statusText(uiText(L"고밀도 메시를 만들었어요.").c_str());queueViewport();queuePreview();}
    }
    // Play log (game script stderr: print nodes, errors) -> Output Log lines "플레이: …".
    void readPlayLog(){
        if(!playPid)return;const auto file=editorProfile/L"Sessions"/(L"play-"+std::to_wstring(playPid)+L".log");std::error_code error;const auto size=fs::file_size(file,error);
        if(error||size<=playLogOffset)return;std::ifstream in(file,std::ios::binary);in.seekg(std::streamoff(playLogOffset));
        std::string chunk(std::size_t(std::min<std::uintmax_t>(size-playLogOffset,256*1024)),'\0');in.read(chunk.data(),std::streamsize(chunk.size()));chunk.resize(std::size_t(in.gcount()));
        const auto end=chunk.rfind('\n');if(end==std::string::npos)return;playLogOffset+=end+1;chunk.resize(end);
        std::size_t start=0;int shown=0;while(start<=chunk.size()&&shown<200){auto stop=chunk.find('\n',start);if(stop==std::string::npos)stop=chunk.size();auto line=chunk.substr(start,stop-start);start=stop+1;if(!line.empty()&&line.back()=='\r')line.pop_back();if(line.empty())continue;
            const bool print=line.rfind("[print] ",0)==0;if(print)line=line.substr(8);const int severity=!print&&(line.find("Error")!=std::string::npos||line.find("오류")!=std::string::npos||line.find("    at ")==0)?2:0;appendLog("플레이: "+line,severity);++shown;}
    }
    void appendLog(const std::string& message,int severity=-1){
        if(message.empty())return;
        if(severity<0)severity=message.find("실패")!=std::string::npos||message.find("오류")!=std::string::npos?2:message.find("경고")!=std::string::npos||message.find("주의")!=std::string::npos?1:0;
        SYSTEMTIME t{};GetLocalTime(&t);char clock[16];std::snprintf(clock,sizeof(clock),"%02u:%02u:%02u",t.wHour,t.wMinute,t.wSecond);
        if(!logEntries.empty()&&logEntries.back().text==message&&logEntries.back().severity==severity){logEntries.back().count++;logEntries.back().time=clock;}
        else{if(logEntries.size()>=1000)logEntries.erase(logEntries.begin());logEntries.push_back({message,clock,severity,1});}
        refreshLog();
    }
    // Rebuilds the visible rows from the filters and the collapse switch.
    void refreshLog(){
        std::vector<LogEntry> rows;std::map<std::pair<std::string,int>,std::size_t> seen;
        for(const auto& entry:logEntries){
            if(!logShow[entry.severity])continue;
            if(logCollapse){const auto key=std::make_pair(entry.text,entry.severity);const auto at=seen.find(key);if(at!=seen.end()){rows[at->second].count+=entry.count;rows[at->second].time=entry.time;continue;}seen[key]=rows.size();}
            rows.push_back(entry);
        }
        static const char* names[3]={"정보","경고","오류"};static const char* icons[3]={"","WARN","ERROR"};
        logItems=Json::array();
        for(const auto& row:rows)logItems.push_back({{"name",row.count>1?row.text+"  (×"+std::to_string(row.count)+")":row.text},{"detail",row.time+" "+names[row.severity]},{"icon",icons[row.severity]},{"text",row.text}});
        if(consoleVisible)console.update({{"items",logItems},{"revision",++logRevision}});
    }
    // Double-clicking a log row opens the first project asset path it mentions.
    void openLogSource(int index){
        if(index<0||index>=int(logItems.size()))return;
        const auto text=logItems.at(index).value("text",std::string());
        static const std::regex pattern(R"((?:Assets|Source)/[^\s'"<>|·,)]+\.(?:json|h|hpp|cpp)(?::(\d{1,6}))?)");
        std::smatch match;if(!std::regex_search(text,match,pattern))return;
        try{
            captureSource();const auto line=match[1].str();showDocument(request("document.open",{{"path",line.empty()?match.str():match.str().substr(0,match.str().size()-line.size()-1)}}));
            if(!line.empty()){const auto at=SendMessageW(source,EM_LINEINDEX,WPARAM(std::stoi(line)-1),0);if(at>=0){SetFocus(source);SendMessageW(source,EM_SETSEL,WPARAM(at),LPARAM(at+SendMessageW(source,EM_LINELENGTH,WPARAM(at),0)));SendMessageW(source,EM_SCROLLCARET,0,0);}}
        }catch(const std::exception& error){report(error);}
    }
    void logMenu(POINT at){
        HMENU menu=CreatePopupMenu();
        AppendMenuW(menu,MF_STRING,1,L"지우기");AppendMenuW(menu,MF_STRING,2,L"모두 복사");AppendMenuW(menu,MF_SEPARATOR,0,nullptr);
        AppendMenuW(menu,MF_STRING|(logShow[0]?MF_CHECKED:0),3,L"정보 표시");AppendMenuW(menu,MF_STRING|(logShow[1]?MF_CHECKED:0),4,L"경고 표시");AppendMenuW(menu,MF_STRING|(logShow[2]?MF_CHECKED:0),5,L"오류 표시");
        AppendMenuW(menu,MF_SEPARATOR,0,nullptr);AppendMenuW(menu,MF_STRING|(logCollapse?MF_CHECKED:0),6,L"같은 메시지 묶기");
        const int choice=popup(menu,at);DestroyMenu(menu);
        if(choice==1)logEntries.clear();else if(choice==2)copyLog();else if(choice>=3&&choice<=5)logShow[choice-3]=!logShow[choice-3];else if(choice==6)logCollapse=!logCollapse;
        if(choice)refreshLog();
    }
    void copyLog(){
        std::wstring all;for(const auto& row:logItems)all+=wide(row.value("detail",std::string()))+L"  "+wide(row.value("name",std::string()))+L"\r\n";
        if(!OpenClipboard(window))return;EmptyClipboard();
        if(HGLOBAL memory=GlobalAlloc(GMEM_MOVEABLE,(all.size()+1)*sizeof(wchar_t))){std::memcpy(GlobalLock(memory),all.c_str(),(all.size()+1)*sizeof(wchar_t));GlobalUnlock(memory);if(!SetClipboardData(CF_UNICODETEXT,memory))GlobalFree(memory);}
        CloseClipboard();
    }
    void layout(){
        if(!source)return;
        RECT rect{};GetClientRect(window,&rect);
        const int width=rect.right,height=rect.bottom,statusHeight=S(26),topBar=S(40);
        topStrip.update({{"rect",{0,0,width,topBar-S(1)}},{"visible",true}});
        statusStrip.update({{"rect",{0,height-statusHeight,S(250),statusHeight}},{"visible",true}});
        {const int busyWidth=busyJobs>0?S(230):0;MoveWindow(status,S(260),height-statusHeight,std::max(1,width-S(270)-busyWidth),statusHeight,TRUE);if(busyBar){MoveWindow(busyBar,width-S(10)-busyWidth+S(4),height-statusHeight+S(4),S(150),std::max(4,statusHeight-S(8)),TRUE);MoveWindow(busyCancel,width-S(10)-S(70),height-statusHeight+S(1),S(66),std::max(4,statusHeight-S(2)),TRUE);}}
        const bool sceneLayout=!detached&&sceneOpen()&&!sourceMode;
        if(contentWindow){RECT browser{};GetClientRect(contentWindow,&browser);placeBrowser(S(4),S(4),int(browser.right)-S(8),int(browser.bottom)-S(8),true);}
        // Unreal-style dock areas (left / right / bottom). Each shows its panels as tabs; a tab dragged onto another area moves the panel.
        const auto shown=[&](const std::string& panel){if(viewportMaximized&&sceneLayout)return false;if(panel=="outliner"||panel=="details")return sceneLayout;if(panel=="content")return !contentWindow&&!detached;return !detached;};
        dockVisible.clear();for(const auto& [slot,list]:dockSlots)for(const auto& panel:list)if(shown(panel))dockVisible[slot].push_back(panel);
        for(auto& [slot,list]:dockVisible)if(!list.empty()&&std::find(list.begin(),list.end(),dockActive[slot])==list.end())dockActive[slot]=list.front();
        consoleVisible=dockActive[dockSlotOf("log")]=="log"&&shown("log");
        const int areaTop=topBar,areaBottom=height-statusHeight;
        const int leftW=dockVisible["left"].empty()?0:std::clamp(dockLeft?dockLeft:S(240),S(160),std::max(S(160),width/3));
        const int rightW=dockVisible["right"].empty()?0:std::clamp(dockRight?dockRight:S(320),S(200),std::max(S(200),width/3));
        const int bottomH=dockVisible["bottom"].empty()?0:std::clamp(dockBottom?dockBottom:S(230),S(120),std::max(S(120),(areaBottom-areaTop)/2));
        dockRects["left"]={0,areaTop,leftW,areaBottom};dockRects["right"]={width-rightW,areaTop,width,areaBottom};dockRects["bottom"]={leftW,areaBottom-bottomH,width-rightW,areaBottom};
        const int left=leftW;
        MoveWindow(tabs,left+S(5),topBar+S(3),std::max(1,width-left-rightW-S(10)),S(29),TRUE);
        const int logHeight=0;
        const HWND owner=detached?detached:window;
        RECT work{};GetClientRect(owner,&work);const int x=detached?S(5):left+S(5),y=detached?S(4):topBar+S(36);
        const int fullWidth=std::max(1,(detached?int(work.right):width-rightW)-x-S(6));
        const int fullHeight=std::max(1,int(work.bottom)-y-(detached?S(6):statusHeight+bottomH+S(4)));
        const bool splitShown=splitDocument&&!detached&&(splitBelow?fullHeight>=S(380):fullWidth>=S(560));
        const int splitWidth=splitShown&&!splitBelow?std::clamp(fullWidth*int(splitPercent)/100,S(250),fullWidth-S(250)):0;
        const bool lowerShown=lowerSplitDocument&&!detached&&fullHeight>=S(380);
        const auto lowerSize=lowerSplitDocument?lowerSplitPercent:splitPercent;
        const int splitHeight=lowerShown||splitShown&&splitBelow?std::clamp(fullHeight*int(lowerSize)/100,S(165),fullHeight-S(165)):0;
        const int w=fullWidth-(splitWidth?splitWidth+5:0),bodyHeight=fullHeight-(splitHeight?splitHeight+5:0);
        splitTarget={width-std::max(S(120),fullWidth/5),S(60),width,height-logHeight-S(24)};
        belowTarget={x,height-logHeight-S(25)-std::max(S(85),fullHeight/5),splitTarget.left,height-logHeight-S(24)};
        splitDivider={};lowerSplitDivider={};splitSpan=splitBelow?fullHeight:fullWidth;lowerSplitSpan=fullHeight;
        if(splitDocument){
            if(splitShown){
                splitDivider=splitBelow?RECT{x,y+bodyHeight,x+w,y+bodyHeight+5}:RECT{x+w,y,x+w+5,y+fullHeight};
                MoveWindow(splitDocument,splitBelow?x:x+w+5,splitBelow?y+bodyHeight+5:y,splitBelow?w:splitWidth,splitBelow?splitHeight:fullHeight,TRUE);
            }
            ShowWindow(splitDocument,splitShown?SW_SHOWNOACTIVATE:SW_HIDE);
        }
        if(lowerSplitDocument){
            if(lowerShown){lowerSplitDivider={x,y+bodyHeight,x+w,y+bodyHeight+5};MoveWindow(lowerSplitDocument,x,y+bodyHeight+5,w,splitHeight,TRUE);}
            ShowWindow(lowerSplitDocument,lowerShown?SW_SHOWNOACTIVATE:SW_HIDE);
        }
        const bool graphShown=document.value("graph",false)&&!sourceMode;
        const bool sceneShown=sceneOpen()&&!sourceMode;
        const bool canvasShown=(timelineOpen()||widgetOpen()||imageOpen()||tilemapOpen()||audioAssetOpen()||meshUVOpen)&&!sourceMode;
        const bool formShown=document.value("form",false)&&!sourceMode&&!sceneShown&&!canvasShown;
        const int top=graphShown||sceneShown?y+S(34):y,h=std::max(1,y+bodyHeight-top);
        MoveWindow(views,x,y,std::min(S(230),w/2),S(220),TRUE);MoveWindow(palette,x+std::min(S(235),w/2),y,std::max(1,w-std::min(S(235),w/2)),S(300),TRUE);
        ShowWindow(views,graphShown&&!model.value("views",Json::array()).empty()?SW_SHOW:SW_HIDE);
        ShowWindow(palette,graphShown?SW_SHOW:SW_HIDE);
        MoveWindow(source,x,top,w,h,TRUE);
        ShowWindow(source,document.contains("path")&&!graphShown&&!formShown&&!sceneShown&&!canvasShown?SW_SHOW:SW_HIDE);
        const int inspectorWidth=graphShown&&w>=S(365)?std::min(S(240),w*42/100):0;
        const bool previewShown=previewOpen&&canPreview()&&!sourceMode&&!meshUVOpen;
        const int previewHeight=previewShown&&graphShown?std::max(1,h/3):0;
        graph.layout(x,top,w-inspectorWidth,h-previewHeight,graphShown);
        const int side=sceneShown&&!sceneLayout?std::min(std::clamp(int(w*inspectorPercent/100),S(190),S(420)),std::max(0,w-S(160))):0;
        const int split=std::max(1,h*40/100);
        hierarchy.reparent(owner);
        if(GetParent(hierarchySearch)!=owner)SetParent(hierarchySearch,owner);
        if(!sceneLayout){
            MoveWindow(hierarchySearch,x+w-side+3,top,std::max(1,side-3),S(26),TRUE);ShowWindow(hierarchySearch,sceneShown&&side>0?SW_SHOW:SW_HIDE);
            hierarchy.update({{"rect",{x+w-side+3,top+S(28),std::max(1,side-3),std::max(1,split-S(28))}},{"visible",sceneShown&&side>0}});
            for(auto* panel:{&outlinerHead,&outlinerFoot})panel->update({{"visible",false}});
        }
        viewport.layout(owner,x,top,std::max(1,w-side-3),h,sceneShown);
        if(sceneShown)queueViewport();
        const int assetSide=canvasShown?std::min(std::clamp(int(w*inspectorPercent/100),S(190),S(420)),std::max(0,w-S(160))):0;
        const int adjustableSide=sceneShown?side:assetSide;
        inspectorSpan=w;inspectorDivider=adjustableSide?RECT{x+w-adjustableSide-3,top,x+w-adjustableSide+3,top+h}:RECT{};
        // Scene tool row (camera, transform tools, snap) above the viewport.
        // Scene tools sit in a row above the scene: a window over the DirectX swap chain flickered while the camera moved.
        viewStrip.update({{"rect",{x,y,std::max(1,w-side-3),S(32)}},{"visible",sceneShown},{"floating",false}});
        if(sceneLayout){}
        else if(sceneShown)form.update({{"rect",{x+w-side+3,top+split,std::max(1,side-3),h-split}},{"visible",side>0}});
        else if(canvasShown)form.update({{"rect",{x+w-assetSide+3,top,std::max(1,assetSide-3),h}},{"visible",assetSide>0}});
        else if(graphShown)form.update({{"rect",{x+w-inspectorWidth,top,inspectorWidth,h}},{"visible",inspectorWidth>0}});
        else if(previewShown)form.update({{"rect",{x+std::max(1,w/2),top,w-w/2,h}},{"visible",true}});
        else form.update({{"rect",{x,top,w,h}},{"visible",formShown}});
        assetCanvas.layout(x,top,std::max(1,w-assetSide-3),h,canvasShown);
        if(widgetOpen()&&canvasShown)SetTimer(window,3,100,nullptr);
        if(tilemapOpen()&&canvasShown)SetTimer(window,7,60,nullptr);
        previewViewport.layout(owner,x,top+(graphShown?h-previewHeight:0),graphShown?std::max(1,w-inspectorWidth):std::max(1,w/2),graphShown?previewHeight:h,previewShown);
        if(previewShown)queuePreview();
        if(meshUVOpen&&!sourceMode)SetTimer(window,11,60,nullptr);
        // Dock areas: tab strip on top, the active panel fills the rest; inactive panels hide.
        for(const char* slot:{"left","right","bottom"}){
            const RECT area=dockRects[slot];const bool any=!dockVisible[slot].empty();
            dockStrip(slot).update({{"rect",{int(area.left)+S(2),int(area.top)+S(2),std::max(1,int(area.right-area.left)-S(4)),S(30)}},{"visible",any}});
            const RECT body{area.left+S(2),area.top+S(34),area.right-S(2),area.bottom-S(2)};
            for(const auto& panel:dockSlots[slot])if(shown(panel)||panel=="log"||panel=="history"||panel=="profiler"||panel=="source"||(panel=="outliner"&&!sceneShown))placeDockPanel(panel,body,shown(panel)&&dockActive[slot]==panel);
        }
        if(detached&&!contentWindow)placeBrowser(S(5),S(5),std::max(1,width-S(10)),std::max(1,height-statusHeight-S(10)),true);
        ShowWindow(dockTabs,SW_HIDE);
        refreshChrome();
    }
    std::string dockSlotOf(const std::string& panel)const{for(const auto& [slot,list]:dockSlots)if(std::find(list.begin(),list.end(),panel)!=list.end())return slot;return "bottom";}
    EditorChromePanel& dockStrip(const std::string& slot){return slot=="left"?outlinerTitle:slot=="right"?detailsTitle:bottomTabs;}
    void placeDockPanel(const std::string& panel,RECT r,bool show){
        const int bx=r.left,by=r.top,bw=std::max(1,int(r.right-r.left)),bh=std::max(1,int(r.bottom-r.top));
        if(panel=="outliner"){
            MoveWindow(hierarchySearch,bx+S(6),by+S(4),std::max(1,bw-S(12)),S(26),TRUE);ShowWindow(hierarchySearch,show?SW_SHOW:SW_HIDE);
            outlinerHead.update({{"rect",{bx,by+S(34),bw,S(24)}},{"visible",show}});
            hierarchy.update({{"rect",{bx,by+S(58),bw,std::max(1,bh-S(58)-S(26))}},{"visible",show}});
            outlinerFoot.update({{"rect",{bx,by+bh-S(24),bw,S(24)}},{"visible",show}});
        }else if(panel=="details"){const bool search=show&&sceneOpen();if(show){MoveWindow(detailsSearch,bx+S(6),by+S(4),std::max(1,bw-S(12)),S(26),TRUE);form.update({{"rect",{bx,search?by+S(34):by,bw,std::max(1,search?bh-S(34):bh)}},{"visible",true}});}ShowWindow(detailsSearch,search?SW_SHOW:SW_HIDE);}
        else if(panel=="content"){if(!contentWindow)placeBrowser(bx,by+S(2),bw,bh-S(2),show);}
        else if(panel=="source"){const bool was=sourceShown;sourceShown=show;if(show&&!was)refreshSource();sourceList.update({{"rect",{bx,by,bw,bh}},{"visible",show}});}
        else if(panel=="profiler"){profilerShown=show;if(show)readProfile();profilerList.update({{"rect",{bx,by,bw,bh}},{"visible",show}});}
        else if(panel=="history"){historyShown=show;if(show)refreshHistory();historyList.update({{"rect",{bx,by,bw,bh}},{"visible",show}});}
        else if(panel=="log"){if(show&&!logItems.empty())console.update({{"items",logItems},{"revision",++logRevision}});console.update({{"rect",{bx,by,bw,std::max(1,bh-S(28))}},{"visible",show}});
            if(GetParent(consoleInput)!=GetParent(hierarchySearch))SetParent(consoleInput,GetParent(hierarchySearch));MoveWindow(consoleInput,bx,by+bh-S(26),bw,S(26),TRUE);ShowWindow(consoleInput,show?SW_SHOW:SW_HIDE);}
    }
    // Drop a dragged panel tab: onto a dock area, or near the documents' left/right/bottom edge for an empty area.
    void moveDockPanel(const std::string& panel,const std::string& target){
        if(target!="left"&&target!="right"&&target!="bottom")return;
        for(auto& [slot,list]:dockSlots)list.erase(std::remove(list.begin(),list.end(),panel),list.end());
        dockSlots[target].push_back(panel);dockActive[target]=panel;if(panel=="log")consoleVisible=true;
        layout();saveLayout();
    }
    void dockDrop(const std::string& panel,POINT screen){
        POINT at=screen;ScreenToClient(window,&at);RECT client{};GetClientRect(window,&client);
        for(const char* slot:{"left","right","bottom"}){const RECT r=dockRects[slot];if(r.right>r.left&&r.bottom>r.top&&PtInRect(&r,at)){moveDockPanel(panel,slot);return;}}
        const RECT l=dockRects["left"],rr=dockRects["right"],b=dockRects["bottom"];const int cl=l.right,cr=rr.right>rr.left?rr.left:client.right,cb=b.bottom>b.top?b.top:client.bottom-S(26);
        if(at.x<cl+(cr-cl)/5)moveDockPanel(panel,"left");else if(at.x>cr-(cr-cl)/5)moveDockPanel(panel,"right");else if(at.y>cb-(cb-S(40))/4)moveDockPanel(panel,"bottom");
    }
    void placeBrowser(int bx,int by,int bw,int bh,bool show){
        // The Win32 navigation controls stay as hidden state holders; the Direct2D bar drives them.
        for(HWND h:{folderBack,folderForward,folderPath,assetType,assetRecursive,assetTiles})ShowWindow(h,SW_HIDE);
        for(HWND h:{search,folderTree,files})ShowWindow(h,show?SW_SHOW:SW_HIDE);
        contentStrip.reparent(GetParent(files));
        if(!show){contentStrip.update({{"visible",false}});return;}
        const int row=S(30),gap=S(4),searchWidth=std::clamp(bw/4,S(140),S(260));
        contentStrip.update({{"rect",{bx,by,std::max(1,bw-searchWidth-gap),row}},{"visible",true}});
        MoveWindow(search,bx+bw-searchWidth,by+S(2),searchWidth,row-S(4),TRUE);
        const int bodyY=by+row+gap,bodyHeight=std::max(1,by+bh-bodyY),treeWidth=std::clamp(bw/4,S(140),S(220));
        MoveWindow(folderTree,bx,bodyY,treeWidth,bodyHeight,TRUE);
        MoveWindow(files,bx+treeWidth+gap,bodyY,std::max(1,bw-treeWidth-gap),bodyHeight,TRUE);
        ListView_SetColumnWidth(files,0,std::max(1,bw-treeWidth-gap-S(26)));
    }
    Divider dividerAt(HWND owner,int x,int y)const{
        RECT rect{};GetClientRect(owner,&rect);
        if(owner==window&&!detached){
            const RECT l=dockRects.count("left")?dockRects.at("left"):RECT{},r=dockRects.count("right")?dockRects.at("right"):RECT{},b=dockRects.count("bottom")?dockRects.at("bottom"):RECT{};
            if(l.right>0&&std::abs(x-int(l.right))<=S(4)&&y>l.top&&y<l.bottom)return Divider::DockLeft;
            if(r.right>r.left&&std::abs(x-int(r.left))<=S(4)&&y>r.top&&y<r.bottom)return Divider::DockRight;
            if(b.bottom>b.top&&std::abs(y-int(b.top))<=S(4)&&x>b.left&&x<b.right)return Divider::DockBottom;
        }
        if(owner==window&&PtInRect(&lowerSplitDivider,{x,y}))return Divider::LowerDocuments;
        if(owner==window&&PtInRect(&splitDivider,{x,y}))return Divider::Documents;
        return owner==(detached?detached:window)&&PtInRect(&inspectorDivider,{x,y})?Divider::Inspector:Divider::None;
    }
    bool moveDivider(HWND owner,UINT message,LPARAM l){
        const int x=short(LOWORD(l)),y=short(HIWORD(l));
        if(message==WM_LBUTTONDOWN){
            divider=dividerAt(owner,x,y);
            if(divider==Divider::None)return false;
            RECT rect{};GetClientRect(owner,&rect);
            const bool vertical=divider==Divider::LowerDocuments||divider==Divider::DockBottom||divider==Divider::Documents&&splitBelow;
            dividerOwner=owner;dividerStart=vertical?y:x;
            if(divider==Divider::DockLeft||divider==Divider::DockRight||divider==Divider::DockBottom){const RECT d=dockRects[divider==Divider::DockLeft?"left":divider==Divider::DockRight?"right":"bottom"];dividerInitial=unsigned(divider==Divider::DockBottom?d.bottom-d.top:d.right-d.left);SetCapture(owner);SetCursor(LoadCursorW(nullptr,vertical?IDC_SIZENS:IDC_SIZEWE));return true;}
            dividerInitial=divider==Divider::Browser?browsePercent:divider==Divider::Documents?splitPercent:divider==Divider::LowerDocuments?lowerSplitPercent:inspectorPercent;
            dividerSpan=std::max(1,divider==Divider::Browser?int(rect.right):divider==Divider::Documents?splitSpan:divider==Divider::LowerDocuments?lowerSplitSpan:inspectorSpan);
            SetCapture(owner);SetCursor(LoadCursorW(nullptr,vertical?IDC_SIZENS:IDC_SIZEWE));return true;
        }
        if(dividerOwner!=owner)return false;
        if(message==WM_CAPTURECHANGED){dividerOwner=nullptr;divider=Divider::None;return true;}
        if(message==WM_LBUTTONUP){ReleaseCapture();return true;}
        if(message!=WM_MOUSEMOVE)return false;
        if(divider==Divider::DockLeft||divider==Divider::DockRight||divider==Divider::DockBottom){
            const int delta=(divider==Divider::DockBottom?y:x)-dividerStart,next=int(dividerInitial)+(divider==Divider::DockLeft?delta:-delta);
            int& size=divider==Divider::DockLeft?dockLeft:divider==Divider::DockRight?dockRight:dockBottom;if(size!=next){size=next;layout();}return true;
        }
        const int direction=divider==Divider::Browser?1:-1;
        const bool documents=divider==Divider::Documents||divider==Divider::LowerDocuments;
        const int position=divider==Divider::LowerDocuments||divider==Divider::Documents&&splitBelow?y:x;
        const int next=int(dividerInitial)+direction*(position-dividerStart)*100/dividerSpan;
        auto& size=divider==Divider::Browser?browsePercent:divider==Divider::Documents?splitPercent:divider==Divider::LowerDocuments?lowerSplitPercent:inspectorPercent;
        const auto clamped=unsigned(std::clamp(next,documents?25:18,divider==Divider::Browser?40:documents?75:42));
        if(size!=clamped){size=clamped;layout();}
        return true;
    }
    // Folders first, then the chosen order (name; type then name; newest first; largest first).
    void sortEntries(){
        if(!entries.is_array())return;
        std::stable_sort(entries.begin(),entries.end(),[this](const Json& a,const Json& b){
            const bool fa=a.value("kind",std::string())=="folder",fb=b.value("kind",std::string())=="folder";if(fa!=fb)return fa;
            const auto na=a.value("name",std::string()),nb=b.value("name",std::string());
            if(browserSort==1){const auto ka=a.value("kind",std::string()),kb=b.value("kind",std::string());if(ka!=kb)return ka<kb;}
            if(browserSort==2){const double ma=a.value("modified",0.0),mb=b.value("modified",0.0);if(ma!=mb)return ma>mb;}
            if(browserSort==3){const double sa=a.value("size",0.0),sb=b.value("size",0.0);if(sa!=sb)return sa>sb;}
            return _wcsicmp(wide(na).c_str(),wide(nb).c_str())<0;});
    }
    void updateBrowserViewMenu(){if(!browserViewMenu)return;CheckMenuRadioItem(browserViewMenu,SortByName,SortBySize,SortByName+browserSort,MF_BYCOMMAND);static const double scales[]={.75,1,1.5,2};for(int i=0;i<4;i++)if(std::abs(scales[i]-tileScale)<1e-6)CheckMenuRadioItem(browserViewMenu,TileSmall,TileHuge,TileSmall+i,MF_BYCOMMAND);}
    void setTileScale(double scale){tileScale=std::clamp(scale,.75,2.0);if(browserTiles&&files){setBrowserTiles(true);InvalidateRect(files,nullptr,TRUE);}updateBrowserViewMenu();}
    void setBrowserTiles(bool enabled){
        const auto mode=enabled?LV_VIEW_ICON:LV_VIEW_DETAILS;
        // Tile cells come from a blank large image list plus icon spacing; the cards themselves are custom drawn.
        if(enabled){if(tileImages)ImageList_Destroy(tileImages);tileImages=ImageList_Create(T(88),T(62)+S(42),ILC_COLOR32,1,0);ListView_SetImageList(files,tileImages,LVSIL_NORMAL);ListView_SetIconSpacing(files,T(88)+S(10),T(62)+S(66));}
        if(SendMessageW(files,LVM_SETVIEW,mode,0)!=1)throw std::runtime_error("콘텐츠 보기 방식을 바꾸지 못했어요.");
        browserTiles=enabled;
        SendMessageW(assetTiles,BM_SETCHECK,enabled?BST_CHECKED:BST_UNCHECKED,0);
    }
    void refreshFiles(){
        for(auto it=thumbnails.begin();it!=thumbnails.end();){if(engineThumbnail(it->first)){if(it->second)DeleteObject(it->second);it=thumbnails.erase(it);}else ++it;}
        if(projectTitle.empty())return;
        if(assetTypes.empty()){
            assetTypes=request("content.types");
            for(const auto& row:assetTypes)SendMessageW(assetType,CB_ADDSTRING,0,LPARAM(wide(row.at("label")).c_str()));
            for(const auto* label:{L"이미지 파일",L"모델 파일",L"미디어 파일",L"C++·셰이더"})SendMessageW(assetType,CB_ADDSTRING,0,LPARAM(label));
            for(const auto* kind:{"texture","model","media","code"})assetTypes.push_back({{"kind",kind}});
        }
        const auto index=SendMessageW(assetType,CB_GETCURSEL,0,0);
        const auto type=index>0?assetTypes.at(index-1).at("kind").get<std::string>():"all";
        const auto query=utf8(controlText(search));
        contentScanId=request("content.listStart",{{"folder",folder},{"query",query},{"type",type},
            {"recursive",!query.empty()&&SendMessageW(assetRecursive,BM_GETCHECK,0,0)==BST_CHECKED}}).at("id");
        if(acceptance){
            const auto deadline=GetTickCount64()+10000;
            while(!pollContentList()){
                if(GetTickCount64()>=deadline)throw std::runtime_error("Native asset scan timed out");
                Sleep(10);
            }
        }else SetTimer(window,10,35,nullptr);
    }
    bool pollContentList(){
        if(!contentScanId)return true;
        auto state=request("content.listStatus",{{"id",contentScanId}});
        const auto status=state.at("status").get<std::string>();
        if(status=="running")return false;
        contentScanId=0;
        if(status=="canceled")return true;
        if(status=="error")throw std::runtime_error(state.at("error").get<std::string>());
        const auto& result=state.at("result");
        const int count=ListView_GetItemCount(files);
        const int selected=ListView_GetNextItem(files,-1,LVNI_SELECTED);
        const auto prior=selected>=0&&selected<count&&selected<int(entries.size())?entries.at(selected).at("path").get<std::string>():"";
        entries=std::move(state.at("result").at("entries"));sortEntries();
        updateFolderTree(result.at("folders"));
        ListView_SetItemCountEx(files,int(entries.size()),LVSICF_NOINVALIDATEALL);
        if(!prior.empty()){
            ListView_SetItemState(files,-1,0,LVIS_SELECTED|LVIS_FOCUSED);
            const auto match=std::find_if(entries.begin(),entries.end(),[&](const Json& row){return row.at("path")==prior;});
            if(match!=entries.end())ListView_SetItemState(files,int(match-entries.begin()),LVIS_SELECTED|LVIS_FOCUSED,LVIS_SELECTED|LVIS_FOCUSED);
        }
        InvalidateRect(files,nullptr,FALSE);
        return true;
    }
    void updateFolderTree(const Json& rows){
        if(browserFolders==rows&&folderTreePath==folder)return;
        refreshingFolders=true;browserFolders=rows;folderTreePath=folder;lastFolderRows=rows;
        SendMessageW(folderTree,WM_SETREDRAW,FALSE,0);TreeView_DeleteAllItems(folderTree);
        std::map<std::string,HTREEITEM> items;
        const auto add=[&](const std::wstring& label,HTREEITEM parent,LPARAM index){
            TVINSERTSTRUCTW row{};row.hParent=parent;row.hInsertAfter=TVI_LAST;row.item.mask=TVIF_TEXT|TVIF_PARAM;row.item.pszText=const_cast<wchar_t*>(label.c_str());row.item.lParam=index;
            return reinterpret_cast<HTREEITEM>(SendMessageW(folderTree,TVM_INSERTITEMW,0,LPARAM(&row)));
        };
        {const auto& pins=favoriteFolders[projectFile.u8string()];for(std::size_t k=0;k<pins.size();++k){const auto slash=pins[k].rfind('/');add(L"★ "+wide(slash==std::string::npos?pins[k]:pins[k].substr(slash+1)),TVI_ROOT,LPARAM(-1-std::intptr_t(k)));}}
        items[""]=add(hb::editor_english::translate(std::wstring(L"프로젝트")).c_str(),TVI_ROOT,0);
        for(std::size_t i=0;i<rows.size();++i){
            const auto& row=rows.at(i);const auto path=row.at("path").get<std::string>();const auto slash=path.rfind('/');
            const auto parent=items.find(slash==std::string::npos?"":path.substr(0,slash));
            if(parent!=items.end())items[path]=add(wide(row.at("name")),parent->second,LPARAM(i+1));
        }
        auto active=items.find(folder);
        if(active!=items.end())TreeView_SelectItem(folderTree,active->second);
        for(auto path=folder;;){
            if(const auto row=items.find(path);row!=items.end())TreeView_Expand(folderTree,row->second,TVE_EXPAND);
            if(path.empty())break;const auto slash=path.rfind('/');path=slash==std::string::npos?"":path.substr(0,slash);
        }
        SendMessageW(folderTree,WM_SETREDRAW,TRUE,0);InvalidateRect(folderTree,nullptr,TRUE);refreshingFolders=false;
    }
    void showFolder(){
        const auto caption=folder.empty()?hb::editor_english::translate(std::wstring(L"프로젝트")):wide(folder);
        SetWindowTextW(folderPath,caption.c_str());
        EnableWindow(folderBack,folderPosition>0);refreshChrome();
        EnableWindow(folderForward,folderPosition+1<folderHistory.size());
        updating=true;SetWindowTextW(search,L"");updating=false;
        KillTimer(window,1);
        entries=Json::array();ListView_SetItemCountEx(files,0,0);
        refreshFiles();
    }
    void navigateFolder(std::string next){
        queuedFolder.reset();
        if(!folderHistory.empty()&&folder==next)return;
        if(!folderHistory.empty())folderHistory.resize(folderPosition+1);
        folderHistory.push_back(next);folderPosition=folderHistory.size()-1;
        folder=std::move(next);showFolder();
    }
    void refreshGraph(const Json& updated=Json()){
        if(!document.value("graph",false))return;
        if(updated.is_null()){
            try{model=request("graph.read",{{"view",view}});}
            catch(const std::exception&){
                if(view=="event")throw;
                view="event";graphSelection.clear();selectedTransition.clear();graph.resetView();model=request("graph.read",{{"view",view}});
            }
        }else model=updated;
        if(const auto kind=model.value("kind",std::string());kind=="vfx"||kind=="controlrig")view=model.at("view").get<std::string>();
        graph.update(model);markChanges();
        const auto previous=SendMessageW(palette,CB_GETCURSEL,0,0);
        SendMessageW(palette,CB_RESETCONTENT,0,0);
        for(const auto& entry:model.at("palette"))SendMessageW(palette,CB_ADDSTRING,0,LPARAM(wide(entry.at("title")).c_str()));
        SendMessageW(palette,CB_SETCURSEL,std::max<LRESULT>(0,previous),0);
        SendMessageW(views,CB_RESETCONTENT,0,0);
        int index=0;
        for(const auto& row:model.at("views")){
            SendMessageW(views,CB_ADDSTRING,0,LPARAM(wide(row.at(1)).c_str()));
            if(row.at(0)==view)SendMessageW(views,CB_SETCURSEL,index,0);
            ++index;
        }
        if(!graphSelection.empty()&&std::none_of(model.at("nodes").begin(),model.at("nodes").end(),[this](const Json& row){return row.at("id")==graphSelection;}))graphSelection.clear();
        refreshGraphInputs();
    }
    void refreshGraphInputs(){
        if(gameplayGraphOpen()){refreshForm();return;}
        if(graphSelection.empty()){
            graphInputs=Json::array();
            form.update({{"rows",Json::array({{{"kind","message"},{"text","노드를 선택하면 입력을 편집할 수 있어요."}}})},{"revision",++formRevision}});
            return;
        }
        graphInputs=request("graph.inputs",{{"view",view},{"id",graphSelection}});
        form.update({{"rows",graphInputRows(graphInputs)},{"revision",++formRevision}});
    }
    // Menu with the project's assets of one kind at the cursor; empty when the person picks none.
    std::string chooseAssetOfKind(const std::string& kind,const std::string& current){
        const auto paths=request("content.assetsOfKind",{{"kind",kind}}).at("paths");HMENU menu=CreatePopupMenu();if(paths.empty())AppendMenuW(menu,MF_STRING|MF_GRAYED,0,L"이 종류의 에셋이 없어요");
        for(std::size_t i=0;i<paths.size()&&i<80;++i)AppendMenuW(menu,MF_STRING|(paths[i]==current?MF_CHECKED:0),UINT(100+i),wide(paths[i].get<std::string>()).c_str());
        POINT at{};GetCursorPos(&at);const int choice=popup(menu,at);DestroyMenu(menu);return choice?paths.at(std::size_t(choice-100)).get<std::string>():std::string();
    }
    static Json graphInputRows(const Json& inputs){
        if(inputs.empty())return Json::array({{{"kind","message"},{"text","노드 입력과 속성을 표시해요."}}});
        Json rows=Json::array({{{"kind","heading"},{"text","노드 입력과 속성"}}});
        for(std::size_t i=0;i<inputs.size();++i){
            const auto& input=inputs.at(i);const auto& value=input.at("value");
            Json control={{"i",i},{"disabled",input.at("linked")}};
            if(input.contains("button")){control["kind"]="button";control["text"]=input.at("button");}
            else if(input.contains("options")){control["kind"]="select";control["value"]=value;control["options"]=input.at("options");}
            else if(value.is_boolean()){control["kind"]="checkbox";control["checked"]=value;}
            else{control["kind"]="text";control["value"]=value.is_string()?value.get<std::string>():value.dump();}
            rows.push_back({{"label",input.at("label")},{"controls",Json::array({std::move(control)})}});
        }
        return rows;
    }
    Json graphInputEdit(const Json& input,const std::string& selection,const Json& event){
        const auto& pin=input.at("id");
        if(pin=="refreshFunction")return {{"action","refreshFunction"},{"id",selection}};
        Json value;
        if(input.contains("assetKind")&&input.at("id").get<std::string>().rfind("layer:",0)!=0){
            const auto asset=chooseAssetOfKind(input.at("assetKind"),input.at("value").is_string()?input.at("value").get<std::string>():std::string());if(asset.empty())return nullptr;
            value=asset;
        }else if(input.contains("assetKind")){
            const bool blend=input.at("assetKind")=="materialblend";
            const auto asset=chooseProjectAsset(blend?L"머테리얼 블렌드":L"머테리얼 레이어",blend?L".hbmaterialblend.json":L".hbmateriallayer.json");
            if(asset.empty())return nullptr;
            value=asset;
        }else if(!input.contains("button")){
            value=event.contains("checked")?event.at("checked"):event.at("value");
            if(value.is_string()&&!input.at("value").is_string())value=Json::parse(value.get<std::string>());
        }
        return {{"action",input.value("property",false)?"property":"input"},{"id",selection},{"pin",pin},{"value",std::move(value)}};
    }
    // Prefab assets open in the scene editor too (Unity prefab mode): same viewport, outliner and details.
    bool sceneOpen()const{const auto kind=document.value("kind",std::string());return kind=="scene"||kind=="prefab"||rigOpen();}
    // A control rig opens there as well: its controls are the objects (the session translates).
    bool rigOpen()const{return document.value("rig",false);}
    bool prefabMode()const{return document.value("kind",std::string())=="prefab"||rigOpen();}
    bool gameplayGraphOpen()const{
        const auto kind=document.value("kind",std::string());return kind=="behaviortree"||kind=="statemachine"||kind=="animgraph";
    }
    bool modelOpen()const{return document.value("kind",std::string())=="modelimport";}
    bool worldOpen()const{
        const auto kind=document.value("kind",std::string());return kind=="terrain"||kind=="foliage"||kind=="mesh"||kind=="lod";
    }
    bool canPreview()const{return !gameplayGraphOpen()&&(document.value("graph",false)||document.value("kind",std::string())=="materialinstance"||modelOpen()||worldOpen());}
    void queuePreview(){if(previewOpen&&canPreview()&&!sourceMode)SetTimer(window,5,35,nullptr);}
    // Living particles and GPU time of the visual effects a view shows, in the status bar.
    void showEffectCost(const Json& result){
        // Members and simulation time of the crowds, when the view has some.
        const auto crowds=result.value("crowds",Json::array());if(!crowds.empty()&&GetTickCount64()-effectCostShown>=250){effectCostShown=GetTickCount64();std::size_t members=0;double cpu=0;std::string problem;for(const auto& c:crowds){members+=c.value("members",std::size_t(0));cpu+=c.value("stepMs",0.0);if(!c.value("error",std::string()).empty())problem=c.at("error").get<std::string>();}
            wchar_t text[96];swprintf(text,96,L"%zu · CPU %.2f ms",members,cpu);SetWindowTextW(status,problem.empty()?(hb::editor_english::translate(std::wstring(L"군중"))+L" "+text).c_str():wide(problem).c_str());return;}
        const auto effects=result.value("effects",Json::array());if(effects.empty()||GetTickCount64()-effectCostShown<250)return;effectCostShown=GetTickCount64();
        std::size_t alive=0;double gpu=0;std::string error;for(const auto& e:effects){alive+=e.value("alive",std::size_t(0));if(e.contains("gpuMs")&&e.at("gpuMs").is_number())gpu+=e.at("gpuMs").get<double>();if(e.contains("error"))error=e.at("error").get<std::string>();}
        wchar_t text[96];swprintf(text,96,L"%zu · GPU %.2f ms",alive,gpu);SetWindowTextW(status,error.empty()?(hb::editor_english::translate(std::wstring(L"파티클"))+L" "+text).c_str():wide(error).c_str());
    }
    std::uint64_t effectCostShown=0;
    Json drawPreview(Json input=Json::object()){
        const auto size=previewViewport.size();
        if(size.cx<=0||size.cy<=0)return Json::object();
        input["width"]=std::min<LONG>(4096,size.cx);input["height"]=std::min<LONG>(4096,size.cy);input["node"]=graphSelection;input["shape"]=previewShape;
        if(worldOpen()){
            input["faces"]=Json::array();for(const auto& [face,vertices]:worldFaces)input["faces"].push_back(face);
            input["instances"]=worldInstances;input["meshVertices"]=worldVertices;input["meshEdges"]=worldEdges;
        }
        const auto result=request("asset.preview",input);
        const auto prep=result.value("shaderPreparation",Json::object());
        if(prep.value("pending",false))SetTimer(window,5,120,nullptr);
        else if(result.value("animating",false))SetTimer(window,5,16,nullptr);
        showEffectCost(result);
        if(!result.at("warnings").empty())SetWindowTextW(status,wide(result.at("warnings").front()).c_str());
        return result;
    }
    void clearWorldMeshSelection(){worldFaces.clear();worldVertices.clear();worldEdges.clear();}
    void editWorld(Json input){
        captureSource();input["expectedRevision"]=document.at("revision");
        showDocument(request("world.edit",input));
    }
    Json applyPreviewInput(Json input){
        const auto cmd=input.value("command",std::string());
        const auto kind=document.value("kind",std::string());
        if(worldOpen()&&cmd=="pick"&&(kind=="mesh"||(kind=="foliage"&&foliageSelect))){
            input["command"]="worldSelect";
            const auto result=drawPreview(input);
            if(!input.value("add",false)){clearWorldMeshSelection();worldInstances.clear();}
            if(result.contains("worldSelection")){
                const auto& hit=result.at("worldSelection");
                if(kind=="mesh"){
                    if(meshSelectionMode==0){
                        const int face=hit.at("face");
                        if(!worldFaces.erase(face))worldFaces.emplace(face,hit.at("vertices").get<std::vector<int>>());
                    }else if(meshSelectionMode==1){
                        auto edge=hit.at("edge").get<std::array<int,2>>();
                        if(edge[1]<edge[0])std::swap(edge[0],edge[1]);
                        if(!worldEdges.erase(edge))worldEdges.insert(edge);
                    }else{
                        const int vertex=hit.at("vertex");
                        if(!worldVertices.erase(vertex))worldVertices.insert(vertex);
                    }
                }else if(hit.contains("instance")){
                    const auto id=hit.at("instance").get<std::string>();
                    if(!worldInstances.erase(id))worldInstances.insert(id);
                }
            }
            queuePreview();
            statusText((L"선택 · "+std::to_wstring(kind=="mesh"?worldFaces.size()+worldEdges.size()+worldVertices.size():worldInstances.size())).c_str());
            return result;
        }
        if(worldOpen()&&cmd=="worldBrush"&&(kind=="terrain"||kind=="foliage")){
            auto settings=kind=="terrain"?worldBrush:foliageBrush;
            input["brushSpacing"]=settings.at("radius").get<double>()*.1;
            const auto result=drawPreview(input);
            if(result.contains("worldBrush")&&!result.at("worldBrush").empty()){
                settings["points"]=result.at("worldBrush");
                editWorld({{"action",kind=="terrain"?"brush":input.value("erase",false)?"erase":"scatter"},{"settings",settings}});
            }
            return result;
        }
        return drawPreview(std::move(input));
    }
    bool widgetOpen()const{return document.value("kind",std::string())=="widget";}
    bool tilemapOpen()const{return document.value("kind",std::string())=="tilemap";}
    bool audioAssetOpen()const{return document.value("kind",std::string())=="audioasset";}
    void stopAudioPreview(){
        if(audioPreviewPlaying){request("asset.audioStop");audioPreviewPlaying=false;}
    }
    void refreshTilemap(){
        KillTimer(window,7);
        const auto [columns,rows]=assetCanvas.tileViewport();
        auto info=request("tilemap.view",{{"x",tileOrigin[0]},{"y",tileOrigin[1]},{"columns",columns},{"rows",rows}});
        const auto atlasSource=info.at("atlasSource");
        if(tileAtlasSource!=atlasSource){
            auto atlas=request("tilemap.atlas");
            auto bytes=atlas.is_null()?std::vector<unsigned char>{}:takePixels(atlas);
            assetCanvas.updateAtlas(std::move(atlas),std::move(bytes));tileAtlasSource=atlasSource;
        }
        const auto& layers=info.at("layers");
        if(std::none_of(layers.begin(),layers.end(),[this](const Json& row){return row.at("id")==tileLayer;}))tileLayer=layers.front().at("id");
        const std::array<long long,2> end={info.at("width").get<long long>()-1,info.at("height").get<long long>()-1};
        if(tileOrigin[0]>end[0]||tileOrigin[1]>end[1]){
            tileOrigin={std::min(tileOrigin[0],end[0]),std::min(tileOrigin[1],end[1])};
            info=request("tilemap.view",{{"x",tileOrigin[0]},{"y",tileOrigin[1]},{"columns",columns},{"rows",rows}});
        }
        if(info.value("layout",std::string())=="isometric"){
            const auto reach=std::max(columns,rows)*2;
            const auto left=std::max(0LL,tileOrigin[0]-reach),top=std::max(0LL,tileOrigin[1]-reach);
            const auto right=std::min(end[0],tileOrigin[0]+reach),bottom=std::min(end[1],tileOrigin[1]+reach);
            info["tiles"]=Json::array();
            for(auto y=top;y<=bottom;y+=64)for(auto x=left;x<=right;x+=64){
                auto page=request("tilemap.view",{{"x",x},{"y",y},{"columns",std::min(64LL,right-x+1)},{"rows",std::min(64LL,bottom-y+1)}});
                auto& target=info.at("tiles").get_ref<Json::array_t&>();
                auto& source=page.at("tiles").get_ref<Json::array_t&>();
                target.insert(target.end(),std::make_move_iterator(source.begin()),std::make_move_iterator(source.end()));
            }
        }
        assetCanvas.updateTilemap(std::move(info),tileOrigin);
    }
    bool imageOpen()const{
        const auto kind=document.value("kind",std::string());
        return kind=="sprite"||kind=="spriteanimation"||kind=="texture2d"||kind=="cubemap"||kind=="texturearray"||kind=="volumetexture";
    }
    bool timelineOpen()const{
        const auto kind=document.value("kind",std::string());return kind=="animation"||kind=="curve"||kind=="sequenceasset"||kind=="montage";
    }
    void refreshWidget(){
        if(!widgetOpen()||sourceMode)return;
        const auto revision=document.at("revision").get<std::string>();
        if(widgetPreview.is_null()||widgetRevision!=revision){
            const auto data=Json::parse(document.at("text").get<std::string>());
            const auto size=data.at("referenceSize").get<std::array<double,2>>();
            const double scale=std::min(1.,960./std::max(size[0],size[1]));
            auto preview=request("widget.preview",{{"width",std::max(1,int(std::lround(size[0]*scale)))},{"height",std::max(1,int(std::lround(size[1]*scale)))}});
            auto bytes=takePixels(preview);widgetPreview=std::move(preview);
            assetCanvas.updateWidget(widgetPreview,std::move(bytes),widgetSelection);
            widgetRevision=revision;
        }
    }
    static std::vector<unsigned char> takePixels(Json& preview){
        const auto count=std::size_t(preview.at("width").get<int>())*preview.at("height").get<int>()*4;
        const auto& encoded=preview.at("pixels").get_ref<const std::string&>();
        static constexpr std::string_view alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        std::vector<unsigned char> bytes;bytes.reserve(count);
        unsigned bits=0,value=0;
        for(char c:encoded){
            if(c=='=')break;
            const auto digit=alphabet.find(c);if(digit==std::string_view::npos)throw std::runtime_error("이미지 픽셀 인코딩을 확인하세요.");
            value=(value<<6)|unsigned(digit);bits+=6;
            if(bits>=8){bits-=8;bytes.push_back(static_cast<unsigned char>(value>>bits));}
        }
        if(bytes.size()!=count)throw std::runtime_error("이미지 픽셀 크기를 확인하세요.");
        preview.erase("pixels");return bytes;
    }
    void refreshImage(){
        assetCanvas.updateImage(nullptr,{});
        auto image=request("asset.imagePreview",{{"index",imageIndex},{"level",imageLevel}});
        if(!image.is_null()){
            auto bytes=takePixels(image);
            assetCanvas.updateImage(std::move(image),std::move(bytes));
        }
    }
    void refreshCurveHandles(){
        auto handles=timelineKey>=0&&timelineChannel>=0
            ?request("timeline.curveHandles",{{"track",timelineTrack},{"index",timelineKey},{"channel",timelineChannel}})
            :Json::array();
        assetCanvas.updateCurveHandles(timelineKey,timelineChannel,std::move(handles));
    }
    void stopSpritePreview(){
        spritePlayStart=0;spriteFrame=-1;KillTimer(window,8);
    }
    void spritePreviewTick(){
        if(!spritePlayStart||sourceMode||document.value("kind",std::string())!="spriteanimation"){stopSpritePreview();return;}
        auto image=request("asset.imagePreview",{{"time",double(GetTickCount64()-spritePlayStart)/1000},{"previousFrame",spriteFrame}});
        if(image.is_null()){stopSpritePreview();return;}
        const auto frame=image.at("frame");
        spriteFrame=frame.at("index");
        if(image.contains("pixels")){
            auto bytes=takePixels(image);assetCanvas.updateImage(std::move(image),std::move(bytes));
        }
        if(frame.value("finished",false))stopSpritePreview();
    }
    void editWidget(Json input){
        input["expectedRevision"]=document.at("revision");
        auto changed=request("widget.edit",input);
        const auto selection=changed.value("selection",std::string());
        if(widgetSelection!=selection)fieldPath=Json::array();
        widgetSelection=selection;showDocument(std::move(changed));
    }
    // Outliner keyboard: Up/Down/Home/End move the selection (Shift extends the range); Left folds or goes to the parent,
    // Right unfolds or goes to the first child.
    // Viewport nudge: arrows move the selection one snap step (0.1 without snap, x10 with Shift). 2D / front / back views
    // move up and down on Y; other views on Z, with Page Up / Page Down for Y.
    void nudgeSelection(const std::string& direction,bool shift){
        if(!sceneOpen()||sceneSelection.empty())return;
        const double step=(snapOn?snapGrid:.1)*(shift?10:1);const bool flat=cameraDirection=="2d"||cameraDirection=="front"||cameraDirection=="back";
        std::array<double,3> delta{0,0,0};
        if(direction=="left")delta[0]=-step;else if(direction=="right")delta[0]=step;
        else if(direction=="up"){if(flat)delta[1]=step;else delta[2]=-step;}else if(direction=="down"){if(flat)delta[1]=-step;else delta[2]=step;}
        else if(direction=="raise")delta[1]=step;else if(direction=="lower")delta[1]=-step;else return;
        editScene({{"action","translate"},{"id",sceneSelection},{"ids",selectedIds()},{"delta",delta}});
    }
    void outlinerKey(const std::string& key,bool shift){
        if(hierarchyOrder.empty())return;
        const auto at=std::find(hierarchyOrder.begin(),hierarchyOrder.end(),sceneSelection);const int index=at==hierarchyOrder.end()?-1:int(at-hierarchyOrder.begin()),last=int(hierarchyOrder.size())-1;
        std::string parent,firstChild;for(const auto& row:sceneRows){const auto id=row.value("id",std::string());if(id==sceneSelection)parent=row.value("parent",std::string());if(firstChild.empty()&&!sceneSelection.empty()&&row.value("parent",std::string())==sceneSelection)firstChild=id;}
        std::string target;
        if(key=="ArrowUp")target=hierarchyOrder.at(std::size_t(index<0?last:std::max(0,index-1)));
        else if(key=="ArrowDown")target=hierarchyOrder.at(std::size_t(index<0?0:std::min(last,index+1)));
        else if(key=="Home")target=hierarchyOrder.front();else if(key=="End")target=hierarchyOrder.back();
        else if(index<0)return;
        else if(key=="ArrowLeft"){if(!firstChild.empty()&&!folded.count(sceneSelection)&&hierarchyQuery.empty()){folded.insert(sceneSelection);refreshHierarchy();return;}target=parent;}
        else{if(firstChild.empty())return;if(folded.erase(sceneSelection)){refreshHierarchy();return;}target=firstChild;}
        if(target.empty()||target==sceneSelection)return;
        selectActor(target,shift&&key!="ArrowLeft"&&key!="ArrowRight"?2:0);queueViewport();
    }
    void refreshHierarchy(){
        Json rows=Json::array();
        std::unordered_map<std::string,std::vector<std::size_t>> children;
        for(std::size_t i=0;i<sceneRows.size();++i)children[sceneRows.at(i).value("parent",std::string())].push_back(i);
        std::vector<std::pair<std::size_t,int>> stack;
        const auto push=[&](const std::vector<std::size_t>& siblings,int depth){for(auto it=siblings.rbegin();it!=siblings.rend();++it)stack.emplace_back(*it,depth);};
        // Root objects with an outliner folder go under a "folder:<name>" row (folders sort first, folded like objects).
        std::map<std::string,std::vector<std::size_t>> folders;std::vector<std::size_t> loose;
        for(const auto i:children[""]){const auto f=sceneRows.at(i).value("folder",std::string());if(f.empty())loose.push_back(i);else folders[f].push_back(i);}
        // A search keeps matching objects and their ancestors, with every branch open.
        std::unordered_set<std::string> keep;const bool filtering=!hierarchyQuery.empty();
        if(filtering){std::unordered_map<std::string,std::string> parents;for(const auto& row:sceneRows)parents[row.at("id").get<std::string>()]=row.value("parent",std::string());
            for(const auto& row:sceneRows)if(row.value("match",false))for(std::string id=row.at("id").get<std::string>();!id.empty()&&keep.insert(id).second;id=parents[id]){}}
        const auto drain=[&]{while(!stack.empty()){
            const auto [i,depth]=stack.back();stack.pop_back();
            const auto& actor=sceneRows.at(i);const auto id=actor.at("id").get<std::string>();
            const auto branch=children.find(id);const bool hasChildren=branch!=children.end(),closed=!filtering&&folded.count(id)>0;
            if(filtering&&!keep.count(id))continue;
            rows.push_back({{"id",id},{"name",actor.at("name")},{"icon",actor.at("kind")},{"prefab",actor.value("prefab",false)},{"type",kindLabel(actor.value("kind",std::string()),actor.value("camera",false))},{"depth",depth},{"children",hasChildren},{"collapsed",closed},
                {"selected",id==sceneSelection||std::find(sceneExtra.begin(),sceneExtra.end(),id)!=sceneExtra.end()},{"visible",actor.value("visible",true)},{"locked",actor.value("locked",false)}});
            if(hasChildren&&!closed)push(branch->second,depth+1);
        }};
        outlinerFolders=0;
        for(const auto& [name,members]:folders){
            if(filtering&&std::none_of(members.begin(),members.end(),[&](std::size_t i){return keep.count(sceneRows.at(i).at("id").get<std::string>())>0;}))continue;
            const auto id="folder:"+name;const bool closed=!filtering&&folded.count(id)>0;++outlinerFolders;
            rows.push_back({{"id",id},{"name",name},{"icon","folder"},{"prefab",false},{"type",hb::editor_english::enabled()?"Folder":"폴더"},{"depth",0},{"children",true},{"collapsed",closed},{"selected",false},{"visible",true},{"locked",false},{"folder",true}});
            if(!closed){push(members,1);drain();}
        }
        push(loose,0);drain();
        hierarchyOrder.clear();for(const auto& row:rows)if(!row.value("folder",false))hierarchyOrder.push_back(row.at("id").get<std::string>());
        hierarchy.update({{"rows",rows},{"reveal",sceneSelection}});
    }
    void refreshScene(){
        if(!sceneOpen())return;
        sceneRows=request("scene.hierarchy",{{"query",hierarchyQuery}});
        cameraRows=Json::array();
        const int active=populateCameraViews(views,cameraRows,cameraId,cameraDirection,cameraOutputs);
        int selected=active;bool found=false;
        for(const auto& actor:sceneRows){
            if(actor.at("id")==sceneSelection)found=true;
            if(!actor.value("camera",false))continue;
            if(!cameraOutputs&&actor.at("id")==cameraId)selected=int(cameraRows.size());
            cameraRows.push_back({{"camera",actor.at("id")}});
            SendMessageW(views,CB_ADDSTRING,0,LPARAM(wide(actor.at("name")).c_str()));
        }
        if(selected==active)cameraId.clear();
        if(!found&&!sceneSelection.empty()){sceneSelection.clear();fieldPath=Json::array();}
        sceneExtra.erase(std::remove_if(sceneExtra.begin(),sceneExtra.end(),[&](const std::string& id){return std::none_of(sceneRows.begin(),sceneRows.end(),[&](const Json& row){return row.at("id")==id;});}),sceneExtra.end());
        if(sceneSelection.empty()&&!sceneExtra.empty()){sceneSelection=sceneExtra.front();sceneExtra.erase(sceneExtra.begin());}
        SendMessageW(views,CB_SETCURSEL,selected,0);refreshHierarchy();
    }
    static int populateCameraViews(HWND combo,Json& rows,const std::string& camera,const std::string& direction,bool outputs){
        SendMessageW(combo,CB_RESETCONTENT,0,0);
        rows.push_back({{"direction",""}});SendMessageW(combo,CB_ADDSTRING,0,LPARAM(L"편집기 카메라"));
        rows.push_back({{"outputs",true}});SendMessageW(combo,CB_ADDSTRING,0,LPARAM(L"게임 카메라 출력"));
        int selected=outputs?1:0;
        for(const auto& [key,label]:viewportDirections()){
            if(!outputs&&camera.empty()&&direction==key)selected=int(rows.size());
            rows.push_back({{"direction",key}});SendMessageW(combo,CB_ADDSTRING,0,LPARAM(label));
        }
        return selected;
    }
    static void selectCameraView(const Json& choice,std::string& camera,std::string& direction,bool& outputs){
        camera=choice.value("camera",std::string());direction=choice.value("direction",std::string());outputs=choice.value("outputs",false);
    }
    // mode 0 replaces the selection, 1 toggles (Ctrl+click), 2 extends over the visible hierarchy rows (Shift+click).
    void selectActor(const std::string& id,int mode=0){
        if(!sceneOpen())return;
        if(mode&&id.empty())return;
        if(mode==1&&!sceneSelection.empty()){
            if(id==sceneSelection){if(sceneExtra.empty())sceneSelection.clear();else{sceneSelection=sceneExtra.front();sceneExtra.erase(sceneExtra.begin());}}
            else if(const auto at=std::find(sceneExtra.begin(),sceneExtra.end(),id);at!=sceneExtra.end())sceneExtra.erase(at);
            else{sceneExtra.push_back(sceneSelection);sceneSelection=id;}
            fieldPath=Json::array();viewport.setHandles(Json::array());refreshHierarchy();refreshForm();return;
        }
        if(mode==2&&!sceneSelection.empty()){
            const auto from=std::find(hierarchyOrder.begin(),hierarchyOrder.end(),sceneSelection),to=std::find(hierarchyOrder.begin(),hierarchyOrder.end(),id);
            if(from!=hierarchyOrder.end()&&to!=hierarchyOrder.end()){
                const auto [first,last]=std::minmax(from,to);sceneExtra.clear();
                for(auto it=first;it<=last;++it)if(*it!=id)sceneExtra.push_back(*it);
                sceneSelection=id;fieldPath=Json::array();viewport.setHandles(Json::array());refreshHierarchy();refreshForm();return;
            }
        }
        sceneExtra.clear();
        if(sceneSelection!=id){fieldPath=Json::array();viewport.setHandles(Json::array());}
        sceneSelection=id;refreshHierarchy();refreshForm();
    }
    void queueViewport(Json input=Json::object()){
        if(!sceneOpen()||sourceMode)return;
        if(input.value("command",std::string())=="transformTool")updateToolButtons();
        if(input.value("command",std::string())=="contextmenu"){
            // Right-click on an object selects it first; on empty space the current selection stays.
            try{const auto keptPrimary=sceneSelection;const auto keptExtra=sceneExtra;drawViewport({{"command","pick"},{"x",input.value("x",0)},{"y",input.value("y",0)},{"add",false}});if(sceneSelection.empty()&&!keptPrimary.empty()){selectActor(keptPrimary);sceneExtra=keptExtra;refreshHierarchy();}else if(std::find(keptExtra.begin(),keptExtra.end(),sceneSelection)!=keptExtra.end()||sceneSelection==keptPrimary){sceneSelection=keptPrimary;sceneExtra=keptExtra;refreshHierarchy();}sceneContextMenu(POINT{input.value("sx",0),input.value("sy",0)});}catch(const std::exception& error){report(error);}
            return;
        }
        if(input.value("command",std::string())=="speedStep"){cameraSpeed=std::clamp(cameraSpeed+(input.value("dy",0.0)>0?1:-1),1,speedLevels);saveLayout();statusText((L"카메라 속도 "+std::to_wstring(cameraSpeed)).c_str());refreshChrome();return;}
        if(input.value("command",std::string())=="shortcut"){
            const auto key=input.value("key",std::string());
            try{if(key=="delete")perform(DeleteActor);else if(key=="duplicate")perform(DuplicateActor);else if(key=="copy")perform(CopyActor);else if(key=="cut")perform(CutActor);else if(key=="paste")perform(PasteActor);else if(key=="snap")perform(SnapToggle);else if(key=="duplicateInPlace"){if(!sceneSelection.empty())editScene({{"action","duplicate"},{"id",sceneSelection},{"ids",selectedIds()},{"value",{0,0,0}}});}else if(key=="nudge"){if(sceneSelection.empty()){const auto d=input.value("direction",std::string());queueViewport({{"command","arrowMove"},{"flight",{{"forward",d=="up"?1:d=="down"?-1:0},{"right",d=="right"?1:d=="left"?-1:0},{"up",d=="raise"?1:d=="lower"?-1:0},{"seconds",.12},{"fast",input.value("shift",false)}}}});}else nudgeSelection(input.value("direction",std::string()),input.value("shift",false));}}catch(const std::exception& error){report(error);}
            return;
        }
        if(!input.empty()){
            if(input.value("command",std::string())=="focus"){input["id"]=sceneSelection;input["smooth"]=true;}
            mergeCameraInput(cameraInput,std::move(input));
        }
        // Draw on the next message turn instead of a 16 ms timer: Windows timers tick at ~15.6 ms, so camera moves ran at an uneven 30-60 fps.
        if(!viewportQueued)viewportQueued=PostMessageW(window,WM_APP+47,0,0)!=0;
    }
    static void mergeCameraInput(Json& queued,Json input){
        if(queued.is_object()){
            const auto action=input.value("command",std::string()),previous=queued.value("command",std::string());
            if(action=="hoverHandle"&&previous!="hover"&&previous!="hoverHandle")return;
            if(action=="flyTick"||(action=="hover"&&previous!="hover"))return; // a frame is already queued (flight is measured and hover redone when it is drawn)
            if(action=="fly"&&previous!="fly"){
                const double before=queued.contains("flight")?queued.at("flight").value("seconds",0.0):0.0;queued["flight"]=std::move(input.at("flight"));queued["flight"]["seconds"]=queued["flight"].value("seconds",0.0)+before;return;
            }
            if(action=="fly"&&previous=="fly")input["flight"]["seconds"]=input.at("flight").value("seconds",0.0)+queued.at("flight").value("seconds",0.0);
            if(action==previous&&(action=="orbit"||action=="pan"||action=="zoom"||action=="look"||action=="walk"||action=="dolly")){
                input["dx"]=input.value("dx",0.0)+queued.value("dx",0.0);if(queued.value("begin",false))input["begin"]=true;
                input["dy"]=input.value("dy",0.0)+queued.value("dy",0.0);
            }
            if(queued.contains("flight")&&!input.contains("flight"))input["flight"]=std::move(queued.at("flight"));
        }
        queued=std::move(input);
    }
    Json drawViewport(Json input=Json::object()){
        const auto size=viewport.size();
        if(size.cx<=0||size.cy<=0)return Json::object();
        input["width"]=size.cx;input["height"]=size.cy;input["selected"]=sceneSelection;input["selectedIds"]=selectedIds();input["hoverAxis"]=viewport.hoveredHandle();input["cameraId"]=cameraId;input["cameraOutputs"]=cameraOutputs;input["direction"]=cameraDirection;
        if(!input.contains("tool"))input["tool"]=viewport.transformTool();
        if(snapOn)input["snap"]={{"grid",snapGrid},{"angle",snapAngle},{"scale",snapScale}};
        if(auto flight=viewport.takeFlight();flight.is_object())input["flight"]=std::move(flight);
        if(input.contains("flight")&&input.at("flight").is_object())input["flight"]["speedScale"]=speedScale(cameraSpeed);
        input["quad"]=quadView;input["viewMode"]=viewMode;input["gameView"]=gameView;input["showGrid"]=showGrid;input["gridSize"]=snapGrid;input["space"]=localSpace?"local":"world";input["pivotMode"]=pivotCenter?"center":"pivot";input["showNavigation"]=showNavigation;input["showBounds"]=showBounds;input["stats"]=showFps;input["showCollision"]=showCollision;input["showStreaming"]=showStreaming;{Json hidden=Json::array();for(const auto& id:editorHidden)hidden.push_back(id);input["editorHidden"]=std::move(hidden);}input["cameraFov"]=cameraFov;input["cameraNear"]=cameraNear;input["cameraFar"]=cameraFar;input["particlePlaying"]=particlePlaying;input["particleRestart"]=particleRestartSerial;input["surfaceSnap"]=surfaceSnap;input["vertexSnap"]=(GetKeyState('V')&0x8000)!=0;if(!pilotId.empty())input["pilot"]=pilotId;
        auto state=request("scene.viewport",input);
        if(state.value("hoverUnchanged",false))return state;
        {// Gizmo drag value next to the cursor (Unreal shows the delta while dragging).
            const auto action=input.value("command",std::string());std::wstring value;
            if(action=="translatePreview"||action=="transformPreview"){char text[96]{};if(state.contains("translation")){const auto& t=state.at("translation");std::snprintf(text,sizeof text,"X %.3f  Y %.3f  Z %.3f",t.at(0).get<double>(),t.at(1).get<double>(),t.at(2).get<double>());}else if(state.contains("sceneTransform")){const auto& s=state.at("sceneTransform");const double v=s.value("value",0.0);if(input.value("tool",std::string())=="rotate")std::snprintf(text,sizeof text,"%.1f°",v*180/3.14159265358979);else std::snprintf(text,sizeof text,"×%.3f",v);}value=wide(text);}
            viewport.showValue(value);
        }
        if(state.contains("target"))viewTarget=state.at("target");
        if(state.contains("drops"))for(const auto& drop:state.at("drops"))editScene({{"action","translate"},{"id",drop.at("id")},{"delta",drop.at("delta")}});
        if(state.contains("boxSelection")){
            if(!input.value("add",false)){sceneSelection.clear();sceneExtra.clear();}
            for(const auto& value:state.at("boxSelection")){const auto id=value.get<std::string>();if(sceneSelection.empty())sceneSelection=id;else if(id!=sceneSelection&&std::find(sceneExtra.begin(),sceneExtra.end(),id)==sceneExtra.end())sceneExtra.push_back(id);}
            fieldPath=Json::array();refreshHierarchy();refreshForm();queueViewport();
        }
        if(state.contains("pilotPose")&&!pilotId.empty()){const auto id=pilotId;pilotId.clear();const auto& pose=state.at("pilotPose");editScene({{"action","setWorldTransform"},{"id",id},{"position",pose.at("position")},{"rotation",pose.at("rotation")}});refreshChrome();}
        if(state.contains("bookmark")){const auto& b=state.at("bookmark");statusText(wide("북마크 "+std::to_string(b.value("index",0))+(b.value("saved",false)?" 저장":b.value("found",false)?"(으)로 이동":" 없음")).c_str());}
        if(showFps){const auto now=GetTickCount64();fpsTimes.push_back(now);while(!fpsTimes.empty()&&now-fpsTimes.front()>1000)fpsTimes.pop_front();fpsGpuMs=state.value("gpuMs",Json()).is_number()?state.at("gpuMs").get<double>():-1;if(now-fpsShown>250){fpsShown=now;refreshChrome();}}
        viewport.setHandles(state.at("segments"));viewport.setProjection(state.value("projection",std::string()));if(state.contains("stats"))lastViewStats=state.at("stats");if(state.contains("cameraPosition"))lastCameraPosition=state.at("cameraPosition");
        if(state.contains("measure")){char text[160];const auto& m=state.at("measure");std::snprintf(text,sizeof text,"%s %.3f",hb::editor_english::enabled()?"Distance":"거리",m.value("distance",0.0));statusText(wide(text).c_str());}
        // Gizmo drag: Details follows the object live instead of waiting for the mouse release.
        if(state.contains("preview")&&state.at("preview").value("id",std::string())==sceneSelection){
            const auto& preview=state.at("preview");
            for(std::size_t i=0;i<fields.size();++i){const auto& f=fields[i];if(!f.contains("component")||!preview.contains(f.value("via",std::string())))continue;
                const auto& values=preview.at(f.at("via").get<std::string>());const int c=f.at("component");if(c<int(values.size()))form.setValue(int(i),shortNumber(f.value("sign",1)*values.at(c).get<double>()));}
        }
        // Focus fly-to: keep drawing frames until the camera arrives.
        showEffectCost(state);
        if(state.value("animating",false)&&!viewportQueued)viewportQueued=PostMessageW(window,WM_APP+47,0,0)!=0;
        const auto action=input.value("command",std::string());
        if(action=="pick")selectActor(state.value("selection",std::string()),input.value("add",false)||(GetKeyState(VK_CONTROL)&0x8000)?1:0);
        else if((action=="translate"||action=="transform")&&state.contains("translation"))editScene({{"action","translate"},{"id",sceneSelection},{"ids",selectedIds()},{"delta",state.at("translation")}});
        else if(action=="transform"&&state.contains("sceneTransform")){
            auto edit=state.at("sceneTransform");edit["action"]=input.at("tool");edit["id"]=sceneSelection;edit["ids"]=selectedIds();editScene(std::move(edit));
        }
        const auto prep=state.value("shaderPreparation",Json::object());
        const auto issue=prep.value("error",std::string());
        const bool preparing=prep.value("pending",false);
        if(preparing){viewportPreparing=true;viewportQueued=SetTimer(window,2,120,nullptr)!=0;SetWindowTextW(status,L"Direct3D 12 장면 준비 중");}
        else{
            if(!issue.empty())statusText(wide(issue).c_str());
            else if(!state.at("warnings").empty()){const auto warning=state.at("warnings").front().get<std::string>();if(warning!=lastViewportWarning){lastViewportWarning=warning;statusText(wide(warning).c_str());}}
            else if(viewportPreparing)SetWindowTextW(status,wide(document.value("path",std::string())).c_str());
            viewportPreparing=false;
        }
        return state;
    }
    // Control rig details: every row control carries its edit (tools/native-editor-rig.mjs).
    Json rigEdits=Json::array();
    void editRig(const Json& edit,const Json& value=Json(),bool merge=false){
        const auto kept=sceneSelection;auto changed=request("rig.edit",{{"edit",edit},{"value",value},{"id",sceneSelection},{"ids",selectedIds()},{"merge",merge},{"expectedRevision",document.at("revision")}});
        const auto message=changed.value("message",std::string());if(changed.contains("selection")){sceneSelection=changed.at("selection").get<std::string>();sceneExtra.clear();}
        const auto next=sceneSelection;if(changed.value("graph",false))view="graph";showDocument(std::move(changed));if(next!=kept){sceneSelection=next;refreshHierarchy();refreshForm();}queueViewport();if(!message.empty())statusText(wide(message).c_str());
    }
    void editScene(Json input){
        if(!sceneOpen())return;
        input["expectedRevision"]=document.at("revision");
        const auto action=input.value("action",std::string());
        if(action=="add"&&!input.contains("position")&&viewTarget.is_array())input["position"]=viewTarget;
        if(snapOn&&(action=="translate"||action=="rotate"||action=="scale"))input["snap"]={{"grid",snapGrid},{"angle",snapAngle},{"scale",snapScale}};
        auto changed=request("scene.edit",input);
        const auto selection=changed.value("selection",std::string());
        if(sceneSelection!=selection)fieldPath=Json::array();
        if(changed.contains("selections")){sceneExtra.clear();for(std::size_t i=1;i<changed.at("selections").size();++i)sceneExtra.push_back(changed.at("selections").at(i).get<std::string>());}
        else if(sceneSelection!=selection)sceneExtra.clear();
        sceneSelection=selection;
        showDocument(std::move(changed));
    }
    void refreshForm(){
        if(!document.value("form",false)&&!gameplayGraphOpen())return;
        if(rigOpen()){auto panel=request("rig.fields",{{"id",sceneSelection},{"ids",selectedIds()}});rigEdits=std::move(panel.at("edits"));fields=Json::array();fieldPath=Json::array();form.update({{"rows",std::move(panel.at("rows"))},{"revision",++formRevision}});return;}
        Json base=Json::array();
        if(!selectedTransition.empty()){
            const auto transitions=request("graph.transitions",{{"view",view}});
            if(std::none_of(transitions.begin(),transitions.end(),[this](const Json& row){return row.at("id")==selectedTransition;}))selectedTransition.clear();
            else{
                fields=request("graph.transitionFields",{{"view",view},{"id",selectedTransition}});
                Json rows=Json::array();
                for(std::size_t i=0;i<fields.size();++i){
                    auto control=fields.at(i).at("control");control["i"]=i;
                    rows.push_back({{"label",fields.at(i).at("label")},{"controls",Json::array({std::move(control)})}});
                }
                form.update({{"rows",std::move(rows)},{"revision",++formRevision}});return;
            }
        }
        if(sceneOpen()&&!sceneSelection.empty()){
            for(std::size_t i=0;i<sceneRows.size();++i)if(sceneRows.at(i).at("id")==sceneSelection){
                base=Json::array({"objects",std::to_string(i)});break;
            }
        }
        if(widgetOpen()&&!widgetSelection.empty()){
            const auto nodes=request("widget.nodes");
            for(std::size_t i=0;i<nodes.size();++i)if(nodes.at(i).at("id")==widgetSelection){base=Json::array({"nodes",std::to_string(i)});break;}
        }
        if(gameplayGraphOpen()&&!graphSelection.empty())base=request("graph.inspectorPath",{{"id",graphSelection},{"view",view}});
        if(timelineOpen()&&!timelineItem.empty())base=request("timeline.inspectorPath",{{"track",timelineTrack},{"id",timelineItem}});
        const auto fetch=[&](){
            auto parts=base;
            for(const auto& key:fieldPath)parts.push_back(key);
            return request("asset.fields",{{"parts",parts}});
        };
        try{fields=fetch();}
        catch(const std::exception&){if(fieldPath.empty())throw;fieldPath=Json::array();fields=fetch();}
        Json rows=Json::array();
        if(!fieldPath.empty())rows.push_back({{"label",fieldPath.back()},{"controls",Json::array({{{"kind","button"},{"i",fields.size()},{"text","상위 속성"}}})}});
        for(std::size_t i=0;i<fields.size();++i){
            const auto& field=fields[i];auto control=field.at("control");control["i"]=i;
            if(field.at("key")=="id"||field.at("key")=="parent")control["disabled"]=true;
            rows.push_back({{"label",field.at("label")},{"controls",Json::array({std::move(control)})}});
        }
        // Scene object Details (Unreal-style): Transform rows show X/Y/Z inline, then general, components and read-only fields.
        if(sceneOpen()&&fieldPath.empty()&&base.size()==2&&base.at(0)=="objects"){
            const auto field=[&](const char* key){for(std::size_t i=0;i<fields.size();++i)if(fields[i].at("key")==key)return int(i);return -1;};
            const auto single=[&](int i,bool disabled=false){auto control=fields[i].at("control");control["i"]=i;if(disabled)control["disabled"]=true;
                static const std::map<std::string,std::string> names{{"visible","보임"},{"locked","잠금"},{"components","컴포넌트"},{"kind","종류"},{"group","그룹"},{"id","ID"},{"parent","부모"}};
                const auto key=fields[i].at("key").get<std::string>();const auto named=names.find(key);
                return Json{{"label",named!=names.end()?Json(named->second):fields[i].at("label")},{"controls",Json::array({std::move(control)})}};};
            const std::size_t objectFields=fields.size();
            rows=Json::array({{{"kind","heading"},{"text","트랜스폼"}}});
            for(const auto& [key,label]:std::initializer_list<std::pair<const char*,const char*>>{{"position","위치"},{"rotation","회전"},{"scale","스케일"}}){
                if(field(key)<0)continue;auto parts=base;parts.push_back(key);
                Json controls=Json::array();const auto axes=request("asset.fields",{{"parts",parts}});
                for(const auto& [component,sign]:unrealAxes(key)){if(component>=int(axes.size()))continue;auto axis=axes.at(component);axis["via"]=key;axis["component"]=component;axis["sign"]=sign;auto control=axis.at("control");control["i"]=fields.size();control["step"]=std::string(key)=="rotation"?.5:std::string(key)=="scale"?.01:.05;if(sign<0)control["value"]=shortNumber(-std::atof(control.value("value",std::string("0")).c_str()));controls.push_back(std::move(control));fields.push_back(std::move(axis));}
                rows.push_back({{"label",label},{"controls",std::move(controls)}});
            }
            rows.push_back({{"kind","heading"},{"text","일반"}});
            for(const char* key:{"name","visible","locked"})if(const int i=field(key);i>=0)rows.push_back(single(i));
            // Every other object property (material, colour, light, text, ...) stays editable like the original inspector.
            static const std::set<std::string> laidOut{"position","rotation","scale","name","visible","locked","components","kind","group","id","parent"};
            bool other=false;
            for(std::size_t i=0;i<objectFields;++i)if(!laidOut.count(fields[i].at("key").get<std::string>())){if(!other){rows.push_back({{"kind","heading"},{"text","속성"}});other=true;}auto row=single(int(i));
                if(fields[i].contains("asset")){row["controls"].push_back({{"kind","button"},{"text","…"},{"i",fields.size()}});Json pick={{"key","__pickAsset"},{"label",""},{"action","pickAsset"},{"target",fields[i].at("key")},{"assetKind",fields[i].at("asset")},{"current",fields[i].at("control").value("value",std::string())},{"viaParts",Json::array()},{"control",{{"kind","button"},{"text","…"}}}};fields.push_back(std::move(pick));}
                rows.push_back(std::move(row));}
            // Components (Unity inspector + Unreal "+ 추가"): each component inline with its properties and a remove button.
            rows.push_back({{"kind","heading"},{"text","컴포넌트"}});
            const auto action=[&](Json field,const char* text){field["control"]={{"kind","button"},{"text",text}};auto control=field.at("control");control["i"]=fields.size();fields.push_back(std::move(field));return control;};
            {Json top=Json::array({action({{"key","__addComponent"},{"label",""},{"action","addComponent"}},"+ 컴포넌트 추가")});if(componentClipboard.is_object())top.push_back(action({{"key","__pasteComponent"},{"label",""},{"action","pasteComponent"}},"컴포넌트 붙여넣기"));rows.push_back({{"label",""},{"controls",top}});}
            const auto object=Json::parse(document.at("text").get<std::string>()).at("objects").at(std::stoul(base.at(1).get<std::string>()));
            const auto components=object.value("components",Json::array());
            for(std::size_t j=0;j<components.size();++j){
                const auto& component=components.at(j);const auto type=component.value("type",std::string());if(type=="Transform")continue;
                rows.push_back({{"kind","heading"},{"text",type}});
                {const auto id=component.value("id",std::string());const auto button=[&](const char* act,const char* text,Json extra=Json::object()){Json field={{"key",std::string("__")+act},{"label",""},{"action",act},{"component",id}};field.update(extra);return action(field,text);};
                Json tools=Json::array({button("moveUp","▲"),button("moveDown","▼"),button("resetComponent","초기화"),button("copyComponent","복사",{{"data",{{"type",type},{"properties",component.value("properties",Json::object())}}}})});
                if(componentClipboard.is_object()&&componentClipboard.value("type",std::string())==type)tools.push_back(button("pasteComponentValues","값 붙여넣기"));
                tools.push_back(button("removeComponent","제거"));rows.push_back({{"label",""},{"controls",tools}});
                if(type=="Ragdoll"||type=="Destructible")rows.push_back({{"label",""},{"controls",Json::array({button("physicsAsset",component.value("properties",Json::object()).value("asset",std::string()).empty()?"에셋 만들기":"에셋 다시 만들기")})}});}
                const Json via=Json::array({"components",std::to_string(j),"properties"});
                auto parts=base;for(const auto& p:via)parts.push_back(p);
                Json properties;try{properties=request("asset.fields",{{"parts",parts}});}catch(const std::exception&){continue;}
                // Particle System: properties grouped into Unity-style modules under headings, plus starter presets.
                std::string lastModule;
                const auto particleButton=[&](const char* act,const char* text){Json field={{"key",std::string("__")+act},{"label",""},{"action",act},{"component",component.value("id",std::string())}};return action(field,text);};
                if(type=="ParticleSystem"){
                    std::stable_sort(properties.begin(),properties.end(),[](const Json& a,const Json& b){return particleModule(a.value("key",std::string())).first<particleModule(b.value("key",std::string())).first;});
                    rows.push_back({{"label","프리셋"},{"controls",Json::array({particleButton("presetFire","불꽃"),particleButton("presetSmoke","연기"),particleButton("presetSparks","불티"),particleButton("presetRain","비"),particleButton("presetBurst","폭발")})}});
                    rows.push_back({{"label","미리보기"},{"controls",Json::array({particleButton("particlePlay",particlePlaying?"멈춤":"재생"),particleButton("particleRestart","다시 시작")})}});
                }
                for(auto property:properties){
                    if(type=="ParticleSystem"){const auto moduleName=particleModule(property.value("key",std::string())).second;if(moduleName!=lastModule){rows.push_back({{"kind","heading"},{"text",std::string("· ")+moduleName}});lastModule=moduleName;}}
                    if(property.value("type",std::string())=="object"){
                        // Vectors and colours show their numbers inline; other objects open as before.
                        auto inner=parts;inner.push_back(property.at("key"));Json axes;try{axes=request("asset.fields",{{"parts",inner}});}catch(const std::exception&){axes=Json::array();}
                        if(!axes.empty()&&axes.size()<=4&&std::all_of(axes.begin(),axes.end(),[](const Json& a){return a.at("control").value("kind",std::string())=="text";})){
                            Json controls=Json::array();auto innerVia=via;innerVia.push_back(property.at("key"));
                            for(auto axis:axes){axis["viaParts"]=innerVia;auto control=axis.at("control");control["i"]=fields.size();control["step"]=.05;controls.push_back(std::move(control));fields.push_back(std::move(axis));}
                            // Colour properties also get a swatch that opens the Windows colour picker.
                            if(property.value("color",false)&&axes.size()>=3){int rgb[3]{};for(int k=0;k<3;k++){double v=0;try{v=std::stod(axes.at(k).at("control").value("value",std::string("0")));}catch(const std::exception&){}rgb[k]=int(std::lround(std::clamp(v,0.0,1.0)*255));}
                                char hex[8];std::snprintf(hex,sizeof(hex),"#%02x%02x%02x",rgb[0],rgb[1],rgb[2]);auto swatch=property;swatch["viaParts"]=via;controls.push_back({{"kind","color"},{"value",hex},{"i",fields.size()}});fields.push_back(std::move(swatch));}
                            rows.push_back({{"label",property.at("label")},{"controls",std::move(controls)}});continue;
                        }
                    }
                    property["viaParts"]=via;auto control=property.at("control");control["i"]=fields.size();
                    // Asset path fields: a … button opens a picker (assets of the right kind, clear, show in the content browser).
                    // Changed component values get a ↺ button that puts the default back.
                    if(property.value("changed",false)){Json reset={{"key","__reset"},{"label",""},{"action","resetProperty"},{"target",property.at("key")},{"viaParts",via}};const auto label=property.at("label");Json controls=Json::array({std::move(control)});fields.push_back(std::move(property));controls.push_back(action(reset,"↺"));rows.push_back({{"label",label},{"controls",std::move(controls)}});continue;}
                    if(property.contains("asset")){Json pick={{"key","__pickAsset"},{"label",""},{"action","pickAsset"},{"target",property.at("key")},{"assetKind",property.at("asset")},{"current",property.at("control").value("value",std::string())},{"viaParts",via}};
                        Json controls=Json::array({std::move(control)});fields.push_back(std::move(property));auto button=action(pick,"…");controls.push_back(button);rows.push_back({{"label",fields.at(fields.size()-2).at("label")},{"controls",std::move(controls)}});continue;}
                    rows.push_back({{"label",property.at("label")},{"controls",Json::array({std::move(control)})}});fields.push_back(std::move(property));
                }
            }
            rows.push_back({{"kind","heading"},{"text","고급"}});
            for(const char* key:{"kind","group","id","parent"})if(const int i=field(key);i>=0)rows.push_back(single(i,std::string(key)=="id"||std::string(key)=="parent"));
        }
        inspectedBase=std::move(base);
        form.update({{"rows",rows},{"revision",++formRevision}});
    }
    // Details shows Unreal axes (X forward = +z map front, Y right = -x, Z up = +y); the scene keeps three.js axes.
    static std::array<std::pair<int,int>,3> unrealAxes(const std::string& key){
        if(key=="scale")return {{{2,1},{0,1},{1,1}}};
        if(key=="rotation")return {{{2,1},{0,-1},{1,-1}}};
        return {{{2,1},{0,-1},{1,1}}};
    }
    static std::string shortNumber(double v){
        v=std::round(v*10000)/10000;if(v==0)v=0;
        auto t=std::to_string(v);t.erase(t.find_last_not_of('0')+1);if(!t.empty()&&t.back()=='.')t.pop_back();return t;
    }
    // Profiler panel: the running game's latest profile (written by the player twice a second).
    // Source control rows: status label (staged ● / changed ○) and project path; double-click stages or unstages.
    // Particle System module of a property key: sort order and heading (Unity modules / Niagara stages).
    static std::pair<int,std::string> particleModule(const std::string& k){
        const auto in=[&](std::initializer_list<const char*> keys){for(const char* x:keys)if(k==x)return true;return false;};
        const auto starts=[&](const char* p){return k.rfind(p,0)==0;};
        if(in({"enabled","playOnStart","duration","loop","startDelay","seed","simulationSpace","maxParticles"}))return {0,"기본"};
        if(in({"rate","rateOverDistance"})||starts("burst"))return {1,"방출"};
        if(in({"shape","radius","angle","extent"}))return {2,"모양"};
        if(in({"lifetime","lifetimeMax","speed","size","endSize","color","endColor","minParticleSize","maxParticleSize"}))return {3,"수명 · 크기 · 색"};
        if(in({"gravity","force","drag"}))return {4,"힘"};
        if(starts("collision"))return {5,"충돌"};
        if(in({"texture","blend","sortingLayer","sortingOrder","maskInteraction","sortMode"})||starts("sheet"))return {6,"렌더"};
        if(starts("trail"))return {7,"트레일"};
        if(starts("subEmitter"))return {8,"하위 이미터"};
        if(in({"deathEvents","eventName","eventCapacity"}))return {9,"이벤트"};
        return {10,"기타"};
    }
    static const char* gitLabel(char code){switch(code){case 'M':return "수정";case 'A':return "추가";case 'D':return "삭제";case 'R':return "이름 변경";case 'C':return "복사";case 'U':return "충돌";default:return "";}}
    // Picker for an asset path property: (비우기), show the current asset in the content browser, or one asset of the field's kind.
    Json withOthers(Json input){if(sceneOpen()&&!sceneExtra.empty()&&input.at("parts").size()>=2&&input.at("parts").at(0)=="objects")input["others"]=sceneExtra;return input;}
    void pickAssetFor(const Json& field){
        const auto current=field.value("current",std::string());std::vector<std::string> paths;
        for(const auto& p:[&]{return request("content.assetsOfKind",{{"kind",field.value("assetKind",std::string())}}).at("paths");}())paths.push_back(p.get<std::string>());
        HMENU menu=CreatePopupMenu();AppendMenuW(menu,MF_STRING,1,L"(비우기)");if(!current.empty())AppendMenuW(menu,MF_STRING,2,L"콘텐츠 브라우저에서 보기");AppendMenuW(menu,MF_SEPARATOR,0,nullptr);
        if(paths.empty())AppendMenuW(menu,MF_STRING|MF_GRAYED,0,L"이 종류의 에셋이 없어요");
        for(std::size_t i=0;i<paths.size()&&i<80;++i)AppendMenuW(menu,MF_STRING|(paths[i]==current?MF_CHECKED:0),UINT(100+i),wide(paths[i]).c_str());
        POINT at{};GetCursorPos(&at);const int choice=popup(menu,at);DestroyMenu(menu);if(!choice)return;
        if(choice==2){revealInBrowser(current);return;}
        Json parts=inspectedBase;for(const auto& p:fieldPath)parts.push_back(p);for(const auto& p:field.value("viaParts",Json::array()))parts.push_back(p);
        const std::string value=choice==1?std::string():paths.at(std::size_t(choice-100));
        showDocument(request("asset.fieldEdit",withOthers({{"parts",parts},{"key",field.at("target")},{"value",value},{"expectedRevision",document.at("revision")}})));
    }
    // Content browser: open the asset's folder and select it.
    void revealInBrowser(const std::string& path){
        const auto slash=path.rfind('/');navigateFolder(slash==std::string::npos?std::string():path.substr(0,slash));const auto slot=dockSlotOf("content");dockActive[slot]="content";layout();
        for(std::size_t i=0;i<entries.size();++i)if(entries.at(i).value("path",std::string())==path){ListView_SetItemState(files,-1,0,LVIS_SELECTED|LVIS_FOCUSED);ListView_SetItemState(files,int(i),LVIS_SELECTED|LVIS_FOCUSED,LVIS_SELECTED|LVIS_FOCUSED);ListView_EnsureVisible(files,int(i),FALSE);break;}
    }
    // Explorer drag & drop import: every dropped file goes into the open content folder (or Assets); folders are skipped.
    std::size_t importPaths(const std::vector<fs::path>& paths){
        if(projectRoot.empty())throw std::runtime_error("프로젝트를 먼저 여세요.");
        const auto destination=folder=="Assets"||folder.rfind("Assets/",0)==0?folder:"Assets";std::size_t imported=0;std::wstring failed;
        for(const auto& path:paths){std::error_code error;if(!fs::is_regular_file(path,error))continue;try{request("content.import",{{"folder",destination},{"file",utf8(path.wstring())}});++imported;}catch(const std::exception& e){if(failed.size()<400)failed+=L"\n· "+path.filename().wstring()+L": "+wide(e.what());}}
        refreshFiles();statusText((std::to_wstring(imported)+L"개 파일을 "+wide(destination)+L"로 가져왔어요."+failed).c_str(),failed.empty()?0:1);return imported;
    }
    // Long jobs (packaging, C++ compile, UV atlas): a moving bar and a cancel button in the status bar while they run,
    // and a taskbar flash when one finishes while the editor is in the background.
    void beginBusy(Command cancel){busyJobs++;busyCommand=cancel;ShowWindow(busyBar,SW_SHOW);SendMessageW(busyBar,PBM_SETMARQUEE,TRUE,30);ShowWindow(busyCancel,cancel?SW_SHOW:SW_HIDE);layout();}
    void endBusy(){if(busyJobs<=0)return;if(--busyJobs==0){SendMessageW(busyBar,PBM_SETMARQUEE,FALSE,0);ShowWindow(busyBar,SW_HIDE);ShowWindow(busyCancel,SW_HIDE);busyCommand=Command(0);layout();}
        if(GetForegroundWindow()!=window){FLASHWINFO flash{sizeof(flash),window,FLASHW_TRAY|FLASHW_TIMERNOFG,3,0};FlashWindowEx(&flash);}}
    void refreshSource(){
        Json items=Json::array();
        if(projectFile.empty())items.push_back({{"detail","소스 관리"},{"name","프로젝트를 여세요."}});
        else{
            try{sourceStatus=request("sourceControl.status",{});}catch(const std::exception& error){sourceStatus=nullptr;items.push_back({{"detail","오류"},{"name",error.what()}});}
            if(sourceStatus.is_object()&&!sourceStatus.value("available",false))items.push_back({{"detail","소스 관리"},{"name","Git 저장소가 없어요. 오른쪽 클릭 > Git 저장소 만들기."}});
            else if(sourceStatus.is_object()){
                const auto& entries=sourceStatus.at("entries");
                items.push_back({{"detail","브랜치"},{"name",sourceStatus.value("branch",std::string())+"  · 변경 "+std::to_string(entries.size())+"개"}});
                for(const auto& e:entries){
                    const auto index=e.value("index",std::string(" ")),working=e.value("working",std::string(" "));
                    const bool staged=index!=" "&&index!="?";std::string label=e.value("conflict",false)?"충돌":e.value("untracked",false)?"새 파일":gitLabel((staged?index:working)[0]);
                    items.push_back({{"detail",std::string(staged?"● ":"○ ")+label},{"name",e.value("path",std::string())},{"icon",e.value("conflict",false)?"ERROR":""}});
                }
            }
        }
        static std::uint64_t revision=0;sourceList.update({{"items",items},{"revision",++revision}});
    }
    const Json* sourceEntry(int row)const{if(!sourceStatus.is_object()||!sourceStatus.contains("entries"))return nullptr;const auto& e=sourceStatus.at("entries");return row>=1&&row<=int(e.size())?&e.at(std::size_t(row-1)):nullptr;}
    void toggleStage(int row){
        const auto* e=sourceEntry(row);if(!e)return;const auto index=e->value("index",std::string(" "));const bool staged=index!=" "&&index!="?";
        request("sourceControl.stage",{{"paths",Json::array({e->at("path")})},{"unstage",staged},{"expectedIndexRevision",sourceStatus.at("indexRevision")}});refreshSource();
    }
    void sourceMenu(int row,POINT at){
        const auto* e=sourceEntry(row);const bool repo=sourceStatus.is_object()&&sourceStatus.value("available",false);
        HMENU menu=CreatePopupMenu();
        if(!repo)AppendMenuW(menu,MF_STRING,5,L"Git 저장소 만들기");
        else{if(e){AppendMenuW(menu,MF_STRING,1,L"스테이징 / 취소");AppendMenuW(menu,MF_STRING,6,L"열기");AppendMenuW(menu,MF_SEPARATOR,0,nullptr);}AppendMenuW(menu,MF_STRING,2,L"모두 스테이징");AppendMenuW(menu,MF_STRING,3,L"커밋…");}
        AppendMenuW(menu,MF_STRING,4,L"새로 고침");
        const int choice=popup(menu,at);DestroyMenu(menu);
        if(choice==1)toggleStage(row);
        else if(choice==2){Json paths=Json::array();for(const auto& x:sourceStatus.at("entries"))if(!x.value("conflict",false))paths.push_back(x.at("path"));if(!paths.empty())request("sourceControl.stage",{{"paths",paths},{"expectedIndexRevision",sourceStatus.at("indexRevision")}});refreshSource();}
        else if(choice==3){const auto message=inputName(L"커밋 설명",L"",200);if(message.empty())return;request("sourceControl.commit",{{"message",utf8(message)},{"expectedIndexRevision",sourceStatus.at("indexRevision")}});refreshSource();statusText((L"커밋했어요 · "+message).c_str());}
        else if(choice==4)refreshSource();
        else if(choice==5){request("sourceControl.init",{});refreshSource();}
        else if(choice==6&&e){captureSource();showDocument(request("document.open",{{"path",e->at("path")}}));}
    }
    void readProfile(){
        Json items=Json::array();const auto row=[&](const char* label,std::string value){items.push_back({{"detail",label},{"name",std::move(value)}});};
        Json p;if(playProcess){const auto file=editorProfile/L"Sessions"/(L"profile-"+std::to_wstring(playPid)+L".json");std::error_code error;if(fs::file_size(file,error)<=64*1024&&!error)try{p=Json::parse(read(file));}catch(const std::exception&){}}
        const auto ms=[](const Json& v){if(!v.is_number())return std::string("-");char text[32];std::snprintf(text,sizeof(text),"%.2f ms",v.get<double>());return std::string(text);};
        const auto num=[](const Json& v,const char* unit){if(!v.is_number())return std::string("-");char text[32];std::snprintf(text,sizeof(text),"%.1f%s",v.get<double>(),unit);return std::string(text);};
        if(!p.is_object())row("상태",playProcess?"측정 중…":"플레이(F5)하면 게임 성능을 보여 줘요.");
        else{
            row("상태",p.value("paused",false)?"일시정지":"실행 중");row("FPS",num(p.value("fps",Json()),""));row("프레임",ms(p.value("frameMs",Json()))+"  (최대 "+ms(p.value("maxFrameMs",Json()))+")");
            row("로직",ms(p.value("logicMs",Json()))+"  입력·물리·블루프린트·C++");row("GPU",ms(p.value("gpuMs",Json())));row("그리기 호출",num(p.value("calls",Json()),""));row("오브젝트",num(p.value("objects",Json()),""));
            row("메모리",num(p.value("heapMB",Json())," MB")+" JS 힙 · "+num(p.value("rssMB",Json())," MB")+" 스크립트 프로세스");
        }
        static std::uint64_t revision=0;profilerList.update({{"items",items},{"revision",++revision}});
    }
    void refreshHistory(){
        Json items=Json::array();historyRows=Json::array();
        if(document.contains("path")){try{historyRows=request("editor.history",{{"path",document.at("path")}}).at("rows");}catch(const std::exception&){historyRows=Json::array();}}
        for(const auto& row:historyRows)items.push_back({{"name",(row.value("current",false)?"▶ ":"    ")+row.value("label",std::string())},{"selected",row.value("current",false)}});
        static std::uint64_t revision=0;historyList.update({{"items",items},{"revision",++revision}});
    }
    // Editor console (Unreal-style): stat fps, camera.speed, and r.* settings that edit the open scene's runtime settings (undoable, used by the game too).
    void runConsole(){
        const auto line=utf8(controlText(consoleInput));SetWindowTextW(consoleInput,L"");if(line.empty())return;
        std::istringstream in(line);std::string name,arg;in>>name>>arg;std::string lower=name;for(auto& c:lower)c=char(std::tolower(static_cast<unsigned char>(c)));
        statusText(wide("> "+line).c_str());
        static const std::map<std::string,std::pair<std::string,std::string>> settings{{"r.screenpercentage",{"renderScale","int"}},{"r.dynamicresolution",{"dynamicResolution","bool"}},{"r.dynamicresolution.min",{"minRenderScale","int"}},{"r.quality",{"quality","text"}},{"r.gamma",{"displayGamma","number"}},{"r.brightness",{"displayBrightness","number"}},{"r.hdr",{"hdrOutput","bool"}},{"r.raytracing.reflections",{"rayTracedReflections","bool"}},{"r.raytracing.shadows",{"rayTracedShadows","bool"}},{"r.raytracing.gi",{"rayTracedGI","bool"}},{"r.upscaling",{"upscaling","text"}},{"r.upscaler",{"upscaler","text"}}};
        if(lower=="help"||lower=="?"){statusText(L"명령: stat fps · camera.speed 1-8 · camera.fov 5-170 · camera.near · camera.far · r.ScreenPercentage 25-200(100 초과=슈퍼샘플링) · r.DynamicResolution 0/1 · r.DynamicResolution.Min 25-100 · r.Quality low/medium/high/epic · r.Gamma 0.5-2.5 · r.Brightness 0.5-2 · r.HDR 0/1 · r.RayTracing.Reflections/Shadows/GI 0/1 · r.Upscaling off/quality/balanced/performance · r.Upscaler temporal/spatial");return;}
        if(lower=="stat"&&arg=="fps"){perform(ToggleFps);return;}
        if(lower=="camera.fov"||lower=="fov"||lower=="camera.near"||lower=="camera.far"){const double v=arg.empty()?NAN:std::atof(arg.c_str());if(!(v>0)){setCameraLens(cameraFov,cameraNear,cameraFar);return;}if(lower=="camera.near")setCameraLens(cameraFov,v,cameraFar);else if(lower=="camera.far")setCameraLens(cameraFov,cameraNear,v);else setCameraLens(v,cameraNear,cameraFar);return;}
        if(lower=="camera.speed"){if(arg.empty()){statusText((L"카메라 속도 "+std::to_wstring(cameraSpeed)).c_str());return;}perform(Command(CameraSpeedFirst+std::clamp(std::atoi(arg.c_str()),1,speedLevels)-1));return;}
        const auto found=settings.find(lower);
        if(found==settings.end()){statusText(wide("알 수 없는 명령: "+name+" (help)").c_str());return;}
        if(!sceneOpen())throw std::runtime_error("장면을 연 뒤 실행하세요.");
        const auto& [key,type]=found->second;
        if(arg.empty()){const auto runtime=Json::parse(document.at("text").get<std::string>()).value("runtime",Json::object());statusText(wide(name+" = "+(runtime.contains(key)?runtime.at(key).dump():"기본값")).c_str());return;}
        Json value=type=="bool"?Json(arg=="1"||arg=="true"||arg=="on"):type=="int"?Json(std::atoi(arg.c_str())):type=="number"?Json(std::atof(arg.c_str())):Json(arg);
        showDocument(request("scene.runtimeSet",{{"path",document.at("path")},{"key",key},{"value",value},{"expectedRevision",document.at("revision")}}));
        statusText(wide(name+" = "+value.dump()).c_str());
    }
    static void displayText(HWND editor,const std::string& original){
        std::string displayed;displayed.reserve(original.size());
        for(std::size_t i=0;i<original.size();++i){
            if(original[i]=='\n'&&(i==0||original[i-1]!='\r'))displayed+='\r';
            displayed+=original[i];
        }
        SetWindowTextW(editor,wide(displayed).c_str());
    }
    static std::string editedText(HWND editor,const Json& doc){
        auto text=utf8(controlText(editor));
        if(doc.value("text",std::string()).find("\r\n")!=std::string::npos)return text;
        std::string normalized;normalized.reserve(text.size());
        for(std::size_t i=0;i<text.size();++i)
            if(text[i]!='\r'||i+1==text.size()||text[i+1]!='\n')normalized+=text[i];
        return normalized;
    }
    // Title bar: "* scene — project — HBEngine"; the star shows while any open document has unsaved changes.
    std::wstring windowTitle()const{bool dirty=false;if(document.contains("tabs"))for(const auto& item:document.at("tabs"))dirty=dirty||item.value("dirty",false);
        const auto path=document.value("path",std::string());std::wstring title=dirty?L"* ":L"";if(!path.empty())title+=fs::u8path(path).filename().wstring()+L" — ";return title+(projectTitle.empty()?L"":projectTitle+L" — ")+L"HBEngine";}
    void updateWindowTitle(){if(window)SetWindowTextW(window,windowTitle().c_str());}
    void refreshTabs(){
        TabCtrl_DeleteAllItems(tabs);
        int index=0;
        for(const auto& item:document.at("tabs")){
            auto title=fs::u8path(item.at("path").get<std::string>()).filename().wstring();
            if(item.at("dirty").get<bool>())title+=L" *";
            TCITEMW tab{};tab.mask=TCIF_TEXT;tab.pszText=title.data();
            TabCtrl_InsertItem(tabs,index,&tab);
            if(item.at("path")==document.value("path",std::string()))TabCtrl_SetCurSel(tabs,index);
            ++index;
        }
        updateWindowTitle();
    }
    void showDocument(Json value,HWND editingPane=nullptr){
        stopSpritePreview();
        stopAudioPreview();
        const auto previous=document.value("path",std::string());
        Json updatedGraph;
        if(value.contains("model")){updatedGraph=std::move(value.at("model"));value.erase("model");}
        document=std::move(value);updating=true;
        if(previous!=document.value("path",std::string())){tileOrigin={};tileLayer.clear();tileAtlasSource=nullptr;assetCanvas.updateAtlas(nullptr,{});if(modelOpen()||worldOpen())previewOpen=true;
            previewInput=nullptr;clearWorldMeshSelection();worldInstances.clear();foliageSelect=false;meshSelectionMode=0;
            worldBrush["layer"]=0;meshUVOpen=false;meshUVCenter=nullptr;meshUVZoom=1;
            previewViewport.useBrush(document.value("kind",std::string())=="terrain"||document.value("kind",std::string())=="foliage");}
        if(previous!=document.value("path",std::string())){view="event";sourceMode=false;graph.resetView();graphSelection.clear();selectedTransition.clear();fieldPath=modelOpen()?Json::array({"settings"}):Json::array();sceneSelection.clear();cameraId.clear();cameraDirection.clear();cameraOutputs=false;folded.clear();viewport.setHandles(Json::array());cameraInput=nullptr;viewportPreparing=false;widgetSelection.clear();widgetRevision.clear();widgetPreview=nullptr;timelineTrack.clear();timelineItem.clear();timelineKey=timelineChannel=-1;curveView=false;assetCanvas.resetTimeline();imageIndex=imageLevel=0;}
        displayText(source,document.value("text",std::string()));
        sourceChanged=false;
        refreshTabs();
        updating=false;refreshGraph(updatedGraph);refreshScene();refreshForm();layout();if(historyShown)refreshHistory();
        if(timelineOpen()){
            if(curveView){assetCanvas.updateCurve(request("timeline.curveGraph",{{"track",timelineTrack}}));refreshCurveHandles();}
            else assetCanvas.updateTimeline(request("timeline.read"));
        }
        if(imageOpen()&&!sourceMode)refreshImage();
        if(tilemapOpen()&&!sourceMode)refreshTilemap();
        if(audioAssetOpen())assetCanvas.updateWaveform(nullptr);
        SetWindowTextW(status,wide(document.value("path",folder)).c_str());
        if(document.contains("revision"))syncDocumentWindows(document,editingPane);
    }
    void captureSource(){
        if(!sourceChanged)return;
        showDocument(request("document.replace",{{"text",editedText(source,document)},{"expectedRevision",document.at("revision")}}));
    }
    void editGraph(Json event){
        captureSource();
        event["view"]=view;event["expectedRevision"]=document.at("revision");
        showDocument(request("graph.edit",event));
    }
    void graphClipboardAction(const Json& key,EditorGraphPanel& panel,const std::string& graphView,const std::string& selection,const Json& doc,HWND owner){
        const auto kind=doc.value("kind",std::string());
        if(kind=="animgraph"||kind=="statemachine"||kind=="behaviortree")return;
        Json payload=graphClipboard;
        if(key=="c"||key=="d"||key=="x"){
            if(selection.empty())return;
            Json ids=Json::array({selection});for(const auto& id:panel.extraIds())if(id!=selection)ids.push_back(id);
            payload=request("graph.copy",{{"path",doc.at("path")},{"view",graphView},{"ids",ids}});
            if(payload.at("nodes").empty())return;
            if(key=="c"){graphClipboard=std::move(payload);return;}
            // Cut = copy, then delete the copied nodes in one edit.
            if(key=="x"){graphClipboard=std::move(payload);Json edit{{"action","deleteMany"},{"id",selection},{"ids",ids}};if(owner)editWindowGraph(owner,documentWindows.at(owner),std::move(edit));else editGraph(std::move(edit));return;}
        }
        if(payload.is_null())return;
        auto edit=panel.spawnPosition();edit["action"]="paste";edit["clipboard"]=std::move(payload);
        if(owner)editWindowGraph(owner,documentWindows.at(owner),std::move(edit));else editGraph(std::move(edit));
    }
    void dropAsset(const std::string& asset,POINT screen){
        for(auto& [owner,item]:documentWindows)if(item.sceneView&&!item.source){
            if(item.doc.at("path")==document.value("path",std::string())&&sourceChanged)continue;
            if(const auto point=item.sceneView->dropPoint(screen)){
                const auto frame=drawWindowScene(owner,item,{{"command","place"},{"x",point->x},{"y",point->y}});
                if(!frame.contains("placement"))return;
                auto input=documentWindowTarget(item);
                input.update(Json{{"action","placeAsset"},{"asset",asset},{"id",item.selection},{"position",frame.at("placement")}});
                auto result=request("scene.edit",input);
                item.selection=result.at("selection");commitDocumentWindowChange(owner,item,std::move(result));return;
            }
        }
        if(!sceneOpen()||sourceMode)return;
        {POINT at=screen;ScreenToClient(window,&at);const auto slot=dockSlotOf("outliner");if(dockActive[slot]=="outliner"&&PtInRect(&dockRects[slot],at)){editScene({{"action","placeAsset"},{"asset",asset},{"id",sceneSelection},{"position",viewTarget.is_array()?viewTarget:Json::array({0,0,0})}});return;}}
        if(const auto point=viewport.dropPoint(screen)){
            const auto frame=drawViewport({{"command","place"},{"x",point->x},{"y",point->y}});
            if(frame.contains("placement"))editScene({{"action","placeAsset"},{"asset",asset},{"id",sceneSelection},{"position",frame.at("placement")}});
        }
    }
    static LRESULT CALLBACK fileProcedure(HWND list,UINT message,WPARAM w,LPARAM l,UINT_PTR,DWORD_PTR ref){
        auto& self=*reinterpret_cast<NativeEditorShell*>(ref);
        if(message==WM_MOUSEWHEEL&&(GET_KEYSTATE_WPARAM(w)&MK_CONTROL)&&self.browserTiles){self.setTileScale(self.tileScale*(GET_WHEEL_DELTA_WPARAM(w)>0?1.25:.8));self.saveLayout();return 0;}
        if(message==WM_MOUSEMOVE&&!self.draggedAsset.empty()){SetCursor(LoadCursorW(nullptr,IDC_HAND));return 0;}
        if(message==WM_LBUTTONUP&&!self.draggedAsset.empty()){
            auto asset=std::move(self.draggedAsset);self.draggedAsset.clear();
            POINT screen{short(LOWORD(l)),short(HIWORD(l))};ClientToScreen(list,&screen);
            if(GetCapture()==list)ReleaseCapture();
            try{
                // Dropped on a folder in the tree: move the asset there instead of placing it.
                if(WindowFromPoint(screen)==self.folderTree){
                    TVHITTESTINFO hit{};hit.pt=screen;ScreenToClient(self.folderTree,&hit.pt);
                    if(const auto item=TreeView_HitTest(self.folderTree,&hit)){TVITEMW row{};row.mask=TVIF_PARAM;row.hItem=item;TreeView_GetItem(self.folderTree,&row);
                        self.moveAsset(asset,row.lParam>0&&std::size_t(row.lParam)<=self.browserFolders.size()?self.browserFolders.at(row.lParam-1).at("path").get<std::string>():std::string());}
                }else self.dropAsset(asset,screen);
            }catch(const std::exception& error){self.report(error);}
            return 0;
        }
        if(message==WM_CAPTURECHANGED||message==WM_CANCELMODE||message==WM_NCDESTROY)self.draggedAsset.clear();
        if(message==WM_KEYDOWN&&(w==VK_DELETE||w==VK_F2)){try{self.perform(w==VK_DELETE?DeleteAsset:RenameAsset);}catch(const std::exception& error){self.report(error);}return 0;}
        return DefSubclassProc(list,message,w,l);
    }
    static LRESULT CALLBACK tabProcedure(HWND owner,UINT message,WPARAM w,LPARAM l,UINT_PTR,DWORD_PTR ref){
        auto& self=*reinterpret_cast<NativeEditorShell*>(ref);
        if(message==WM_ERASEBKGND)return 1;
        if(message==WM_PAINT){self.paintTabs(owner);return 0;}
        // Double-click on a document tab maximizes the scene view (Unreal tab double-click), again restores.
        if(message==WM_LBUTTONDBLCLK&&owner==self.tabs&&self.sceneOpen()){try{self.perform(MaximizeViewport);}catch(const std::exception& error){self.report(error);}return 0;}
        // Middle click closes a tab; right click opens the tab menu.
        if((message==WM_MBUTTONUP||message==WM_RBUTTONUP)&&self.document.contains("tabs")){
            TCHITTESTINFO hit{{short(LOWORD(l)),short(HIWORD(l))},0};const int at=TabCtrl_HitTest(owner,&hit);
            const auto& list=self.document.at("tabs");if(at<0||std::size_t(at)>=list.size())return 0;const auto path=list.at(std::size_t(at)).at("path").get<std::string>();
            try{
                if(message==WM_MBUTTONUP){self.closeTabPath(path);return 0;}
                HMENU menu=CreatePopupMenu();AppendMenuW(menu,MF_STRING,CloseDocument,L"닫기\tCtrl+W");AppendMenuW(menu,MF_STRING|(list.size()>1?0:MF_GRAYED),CloseOtherTabs,L"다른 탭 닫기");
                AppendMenuW(menu,MF_STRING|(std::size_t(at)+1<list.size()?0:MF_GRAYED),CloseTabsRight,L"오른쪽 탭 닫기");AppendMenuW(menu,MF_STRING,CloseAllTabs,L"모든 탭 닫기");
                AppendMenuW(menu,MF_SEPARATOR,0,nullptr);AppendMenuW(menu,MF_STRING|(self.closedTabs.empty()?MF_GRAYED:0),ReopenClosedTab,L"닫은 탭 다시 열기\tCtrl+Shift+T");
                POINT screen=hit.pt;ClientToScreen(owner,&screen);const int choice=self.popup(menu,screen);DestroyMenu(menu);
                if(choice==CloseDocument)self.closeTabPath(path);else if(choice>0){self.tabMenuIndex=at;self.perform(static_cast<Command>(choice));}
            }catch(const std::exception& error){self.tabMenuIndex=-1;self.report(error);}
            return 0;
        }
        if(message==WM_LBUTTONDOWN){
            // × on a document tab: switch to it (normal selection path) and close it with the usual save prompt.
            {TCHITTESTINFO probe{{short(LOWORD(l)),short(HIWORD(l))},0};const int at=TabCtrl_HitTest(owner,&probe);RECT item{};
             if(at>=0&&TabCtrl_GetItemRect(owner,at,&item)&&probe.pt.x>=item.right-self.S(22)){
                 try{if(at!=TabCtrl_GetCurSel(owner)){TabCtrl_SetCurSel(owner,at);NMHDR change{owner,UINT_PTR(GetDlgCtrlID(owner)),UINT(TCN_SELCHANGE)};SendMessageW(GetParent(owner),WM_NOTIFY,change.idFrom,LPARAM(&change));}self.perform(CloseDocument);}catch(const std::exception& error){self.report(error);}
                 return 0;}}
            TCHITTESTINFO hit{{short(LOWORD(l)),short(HIWORD(l))},0};
            const int index=TabCtrl_HitTest(owner,&hit);
            self.draggedTab.clear();self.tabDragging=false;self.tabDragStart=hit.pt;
            if(self.document.contains("tabs")){
                const auto& tabs=self.document.at("tabs");
                if(index>=0&&std::size_t(index)<tabs.size())self.draggedTab=tabs.at(index).at("path");
            }
        }else if(message==WM_MOUSEMOVE&&(w&MK_LBUTTON)&&!self.draggedTab.empty()){
            const int dx=short(LOWORD(l))-self.tabDragStart.x,dy=short(HIWORD(l))-self.tabDragStart.y;
            if(!self.tabDragging&&(std::abs(dx)>=GetSystemMetrics(SM_CXDRAG)||std::abs(dy)>=GetSystemMetrics(SM_CYDRAG))){
                self.tabDragging=true;SetCapture(owner);
            }
            if(self.tabDragging){SetCursor(LoadCursorW(nullptr,IDC_SIZEALL));return 0;}
        }else if(message==WM_LBUTTONUP&&self.tabDragging){
            self.tabDragging=false;
            auto path=std::move(self.draggedTab);self.draggedTab.clear();
            POINT point{short(LOWORD(l)),short(HIWORD(l))};ClientToScreen(owner,&point);
            if(GetCapture()==owner)ReleaseCapture();
            try{self.dropTab(path,point);}catch(const std::exception& error){self.report(error);}
            return 0;
        }else if(message==WM_CAPTURECHANGED||message==WM_CANCELMODE||message==WM_LBUTTONUP){
            self.tabDragging=false;self.draggedTab.clear();
        }
        return DefSubclassProc(owner,message,w,l);
    }
    void dropTab(const std::string& path,POINT screen){
        captureSource();
        RECT tabRect{},frame{};GetWindowRect(tabs,&tabRect);GetWindowRect(window,&frame);
        if(PtInRect(&tabRect,screen)){
            POINT local=screen;ScreenToClient(tabs,&local);
            TCHITTESTINFO hit{local,0};const int index=TabCtrl_HitTest(tabs,&hit);
            const auto& list=document.at("tabs");
            std::size_t position=index<0?list.size():std::size_t(index);
            RECT item{};
            if(index>=0&&TabCtrl_GetItemRect(tabs,index,&item)&&local.x>(item.left+item.right)/2)++position;
            const Json before=position<list.size()?list.at(position).at("path"):Json(nullptr);
            document["tabs"]=request("document.reorder",{{"path",path},{"before",before}}).at("tabs");
            refreshTabs();
        }else{
            POINT client=screen;ScreenToClient(window,&client);
            const bool below=!detached&&PtInRect(&belowTarget,client);
            const bool split=below||(!detached&&PtInRect(&splitTarget,client));
            if(!split&&PtInRect(&frame,screen))return;
            const auto currentPath=document.value("path",std::string());
            openDocumentWindow(request("document.read",{{"path",path}}),{{"view",path==currentPath?view:"event"},{"window",{screen.x,screen.y,950,640}},{"split",split},{"below",below}});
        }
    }
    static LRESULT CALLBACK dockProcedure(HWND control,UINT message,WPARAM w,LPARAM l,UINT_PTR,DWORD_PTR ref){
        auto& self=*reinterpret_cast<NativeEditorShell*>(ref);
        if(message==WM_LBUTTONDOWN){SetFocus(control);self.dockDragControl=control;SetCapture(control);return 0;}
        if(message==WM_MOUSEMOVE&&self.dockDragControl==control){SetCursor(LoadCursorW(nullptr,IDC_SIZEALL));return 0;}
        if(message==WM_LBUTTONUP&&self.dockDragControl==control){
            self.dockDragControl=nullptr;
            if(GetCapture()==control)ReleaseCapture();
            POINT point{short(LOWORD(l)),short(HIWORD(l))};ClientToScreen(control,&point);
            RECT tabs{},button{};GetWindowRect(self.tabs,&tabs);GetWindowRect(control,&button);
            if(PtInRect(&tabs,point)||PtInRect(&button,point))PostMessageW(self.window,redockMessage,WPARAM(GetParent(control)),0);
            return 0;
        }
        if((message==WM_CAPTURECHANGED||message==WM_CANCELMODE||message==WM_NCDESTROY)&&self.dockDragControl==control)
            self.dockDragControl=nullptr;
        return DefSubclassProc(control,message,w,l);
    }
    void redockDocument(HWND owner){
        const auto it=documentWindows.find(owner);
        if(it==documentWindows.end())return;
        auto& pane=it->second;
        captureSource();captureDocumentWindow(owner,pane);
        const auto path=pane.doc.at("path").get<std::string>(),restoredView=pane.view;
        const bool restoredSource=pane.source;
        showDocument(request("document.open",{{"path",path}}));
        if(view!=restoredView){selectedTransition.clear();graphSelection.clear();fieldPath=Json::array();graph.resetView();}
        view=restoredView;sourceMode=restoredSource;
        refreshGraph();layout();
        destroyDocumentWindow(owner);
    }
    void layoutDocumentWindow(HWND owner,DocumentWindow& item){
        RECT rect{};GetClientRect(owner,&rect);
        const int width=std::max(1L,rect.right),height=std::max(1L,rect.bottom);
        const bool graphShown=item.graph&&!item.source;
        const bool sceneShown=item.sceneView&&!item.source;
        const bool assetShown=item.assetForm&&!item.source;
        MoveWindow(item.editor,S(5),S(70),std::max(1,width-S(10)),std::max(1,height-S(98)),TRUE);
        MoveWindow(item.status,S(5),height-S(23),std::max(1,width-S(10)),S(20),TRUE);
        MoveWindow(GetDlgItem(owner,DocDock),std::min(S(295),std::max(S(5),width-S(113))),S(5),S(108),S(26),TRUE);
        MoveWindow(item.viewPicker,S(5),S(37),std::min(S(160),width/3),S(220),TRUE);
        MoveWindow(item.palette,S(10)+std::min(S(160),width/3),S(37),std::max(1,width-S(125)-std::min(S(160),width/3)),S(300),TRUE);
        MoveWindow(GetDlgItem(owner,DocAdd),std::max(S(5),width-S(107)),S(37),S(100),S(26),TRUE);
        ShowWindow(GetDlgItem(owner,DocReload),width>=S(410)?SW_SHOWNOACTIVATE:SW_HIDE);
        ShowWindow(item.editor,graphShown||sceneShown||assetShown?SW_HIDE:SW_SHOWNOACTIVATE);
        ShowWindow(item.viewPicker,(sceneShown&&!item.assetPreview)||(graphShown&&!item.model.value("views",Json::array()).empty())?SW_SHOWNOACTIVATE:SW_HIDE);
        ShowWindow(item.palette,graphShown?SW_SHOWNOACTIVATE:SW_HIDE);
        ShowWindow(GetDlgItem(owner,DocAdd),graphShown?SW_SHOWNOACTIVATE:SW_HIDE);
        const int side=graphShown&&item.graphForm&&width>=S(365)?std::min(S(240),width*42/100):0;
        if(item.graph)item.graph->layout(S(5),S(70),std::max(1,width-side-S(10)),std::max(1,height-S(98)),graphShown);
        if(item.graphForm)item.graphForm->update({{"rect",{width-side-S(5),S(70),side,std::max(1,height-S(98))}},{"visible",side>0}});
        const int assetSide=assetShown&&sceneShown&&item.assetPreview?std::clamp(width/3,S(130),S(280)):0;
        if(item.assetForm)item.assetForm->update({{"rect",{assetSide?width-assetSide:S(5),S(38),assetSide?assetSide-S(5):std::max(1,width-S(10)),std::max(1,height-S(62))}},{"visible",assetShown}});
        if(item.sceneView){
            item.sceneView->layout(owner,S(5),item.assetPreview?S(38):S(70),std::max(1,width-S(10)-assetSide),std::max(1,height-(item.assetPreview?S(66):S(98))),sceneShown);
            if(sceneShown)scheduleWindowScene(owner,item);
            else{KillTimer(owner,1);item.sceneQueued=false;}
        }
    }
    static void scheduleWindowScene(HWND owner,DocumentWindow& item,UINT delay=16){
        if(!item.sceneQueued)item.sceneQueued=SetTimer(owner,1,delay,nullptr)!=0;
    }
    Json drawWindowScene(HWND owner,DocumentWindow& item,Json input=Json::object()){
        const auto size=item.sceneView->size();
        input["width"]=size.cx;input["height"]=size.cy;
        input["path"]=item.doc.at("path");input["surface"]=item.surface;if(auto flight=item.sceneView->takeFlight();flight.is_object()){flight["speedScale"]=speedScale(cameraSpeed);input["flight"]=std::move(flight);}
        input["cameraId"]=item.cameraId;input["cameraOutputs"]=item.cameraOutputs;input["direction"]=item.cameraDirection;input["selected"]=item.selection;
        if(input.value("command",std::string())=="focus")input["id"]=item.selection;
        if(!input.contains("tool"))input["tool"]=item.sceneView->transformTool();
        auto state=request(item.assetPreview?"asset.preview":"scene.viewport",input);
        if(item.assetPreview){
            if(state.at("shaderPreparation").value("pending",false))scheduleWindowScene(owner,item,120);
            else if(state.value("animating",false))scheduleWindowScene(owner,item);
            else if(!state.at("warnings").empty())SetWindowTextW(item.status,wide(state.at("warnings").front()).c_str());
            return state;
        }
        item.sceneView->setHandles(state.at("segments"));item.sceneView->setProjection(state.value("projection",std::string()));
        const auto action=input.value("command",std::string());
        if(action=="pick")item.selection=state.at("selection");
        else if((action=="translate"||action=="transform")&&(state.contains("translation")||state.contains("sceneTransform"))){
            auto edit=documentWindowTarget(item);edit["id"]=item.selection;
            if(state.contains("translation")){edit["action"]="translate";edit["delta"]=state.at("translation");}
            else{edit["action"]=input.at("tool");edit.update(state.at("sceneTransform"));}
            if(item.doc.at("path")==document.value("path",std::string())&&sourceChanged)throw std::runtime_error("같은 장면의 기본 창 초안을 먼저 처리하세요.");
            commitDocumentWindowChange(owner,item,request("scene.edit",edit));
        }
        if(state.at("shaderPreparation").value("pending",false))scheduleWindowScene(owner,item,120);
        else if(!state.at("warnings").empty())SetWindowTextW(item.status,wide(state.at("warnings").front()).c_str());
        return state;
    }
    void refreshWindowGraphInputs(DocumentWindow& item){
        if(!item.graphForm)return;
        if(!item.selection.empty()&&std::none_of(item.model.at("nodes").begin(),item.model.at("nodes").end(),[&](const Json& row){return row.at("id")==item.selection;}))item.selection.clear();
        item.inputs=item.selection.empty()?Json::array():request("graph.inputs",{{"path",item.doc.at("path")},{"view",item.view},{"id",item.selection}});
        item.graphForm->update({{"rows",graphInputRows(item.inputs)},{"revision",++item.inputRevision}});
    }
    void refreshWindowAssetFields(DocumentWindow& item){
        const auto fetch=[&](){return request("asset.fields",{{"path",item.doc.at("path")},{"parts",item.assetPath}});};
        try{item.assetFields=fetch();}
        catch(const std::exception&){if(item.assetPath.empty())throw;item.assetPath=Json::array();item.assetFields=fetch();}
        Json rows=Json::array();
        if(!item.assetPath.empty())rows.push_back({{"label",item.assetPath.back()},
            {"controls",Json::array({{{"kind","button"},{"i",item.assetFields.size()},{"text","상위 속성"}}})}});
        for(std::size_t i=0;i<item.assetFields.size();++i){
            const auto& field=item.assetFields.at(i);
            auto control=field.at("control");control["i"]=i;
            if(field.at("key")=="id"||field.at("key")=="parent")control["disabled"]=true;
            rows.push_back({{"label",field.at("label")},{"controls",Json::array({std::move(control)})}});
        }
        item.assetForm->update({{"rows",rows},{"revision",++item.inputRevision}});
    }
    void editWindowAsset(HWND owner,DocumentWindow& item,const Json& event){
        const auto action=event.value("event",std::string());
        if(action=="graphicsError"){SetWindowTextW(item.status,wide(event.at("message")).c_str());return;}
        if(action=="key"&&event.value("ctrl",false)){
            const auto key=event.at("key");
            if(key=="s")saveDocumentWindow(owner,item);
            else if(key=="z"||key=="y")commitDocumentWindowChange(owner,item,request(key=="z"?"editor.undo":"editor.redo",documentWindowTarget(item)));
            return;
        }
        if((action!="change"&&action!="click")||event.at("revision")!=item.inputRevision)return;
        const auto index=event.at("i").get<std::size_t>();
        if(action=="click"){
            if(index==item.assetFields.size()){if(!item.assetPath.empty())item.assetPath.erase(item.assetPath.end()-1);}
            else item.assetPath.push_back(item.assetFields.at(index).at("key"));
            refreshWindowAssetFields(item);return;
        }
        if(item.doc.at("path")==document.value("path",std::string())&&sourceChanged)
            throw std::runtime_error("같은 문서의 기본 창 초안을 먼저 저장하세요.");
        auto input=documentWindowTarget(item);
        input.update({{"parts",item.assetPath},{"key",item.assetFields.at(index).at("key")},
            {"value",event.contains("checked")?event.at("checked"):event.at("value")}});
        commitDocumentWindowChange(owner,item,request("asset.fieldEdit",input));
    }
    void refreshDocumentWindow(HWND owner,DocumentWindow& item,Json next){
        item.doc=std::move(next);
        item.updating=true;
        displayText(item.editor,item.doc.at("text"));
        item.updating=false;item.draft=false;
        if(item.graph){
            Json input={{"path",item.doc.at("path")},{"view",item.view}};
            try{item.model=request("graph.read",input);}
            catch(const std::exception&){
                if(item.view=="event")throw;
                item.view="event";input["view"]=item.view;
                item.model=request("graph.read",input);item.graph->resetView();
            }
            if(item.model.value("kind",std::string())=="vfx")item.view=item.model.at("view").get<std::string>();
            item.graph->update(item.model);
            SendMessageW(item.viewPicker,CB_RESETCONTENT,0,0);
            int index=0;
            for(const auto& row:item.model.at("views")){
                SendMessageW(item.viewPicker,CB_ADDSTRING,0,LPARAM(wide(row.at(1)).c_str()));
                if(row.at(0)==item.view)SendMessageW(item.viewPicker,CB_SETCURSEL,index,0);
                ++index;
            }
            const auto selection=SendMessageW(item.palette,CB_GETCURSEL,0,0);
            SendMessageW(item.palette,CB_RESETCONTENT,0,0);
            for(const auto& row:item.model.at("palette"))SendMessageW(item.palette,CB_ADDSTRING,0,LPARAM(wide(row.at("title")).c_str()));
            const auto last=LRESULT(item.model.at("palette").size())-1;
            if(last>=0)SendMessageW(item.palette,CB_SETCURSEL,std::clamp<LRESULT>(selection,0,last),0);
            refreshWindowGraphInputs(item);
        }
        if(item.sceneView&&!item.assetPreview){
            const auto scene=Json::parse(item.doc.at("text").get<std::string>());
            auto& cameras=item.model["cameras"];cameras=Json::array();
            const int active=populateCameraViews(item.viewPicker,cameras,item.cameraId,item.cameraDirection,item.cameraOutputs);
            int selected=active;
            for(const auto& actor:scene.at("objects")){
                const auto components=actor.value("components",Json::array());
                if(!std::any_of(components.begin(),components.end(),[](const Json& component){return component.at("type")=="Camera"&&component.at("properties").value("enabled",true);}))continue;
                if(actor.at("id")==item.cameraId)selected=int(cameras.size());
                cameras.push_back({{"camera",actor.at("id")}});
                SendMessageW(item.viewPicker,CB_ADDSTRING,0,LPARAM(wide(actor.at("name")).c_str()));
            }
            if(selected==active)item.cameraId.clear();
            SendMessageW(item.viewPicker,CB_SETCURSEL,selected,0);
        }
        if(item.assetForm)refreshWindowAssetFields(item);
        SetWindowTextW(item.status,item.doc.value("dirty",false)?L"저장하지 않은 변경 사항":L"");
        layoutDocumentWindow(owner,item);
    }
    Json documentWindowTarget(const DocumentWindow& item)const{
        return {{"path",item.doc.at("path")},{"expectedRevision",item.doc.at("revision")}};
    }
    void syncDocumentWindows(const Json& changed,HWND editingPane){
        for(auto& [owner,item]:documentWindows){
            if(owner==editingPane||item.draft||item.doc.is_null()||item.doc.at("path")!=changed.at("path"))continue;
            if(item.doc.at("revision")!=changed.at("revision")||item.doc.at("dirty")!=changed.at("dirty"))refreshDocumentWindow(owner,item,changed);
        }
    }
    void commitDocumentWindowChange(HWND owner,DocumentWindow& item,Json changed){
        if(changed.at("path")==document.value("path",std::string()))showDocument(changed,owner);
        else{
            document["tabs"]=changed.at("tabs");
            refreshTabs();
            syncDocumentWindows(changed,owner);
        }
        refreshDocumentWindow(owner,item,std::move(changed));
    }
    void captureDocumentWindow(HWND owner,DocumentWindow& item){
        if(!item.draft)return;
        if(item.doc.at("path")==document.value("path",std::string())&&sourceChanged)
            throw std::runtime_error("같은 문서를 편집하는 기본 창의 변경을 먼저 처리하세요.");
        auto input=documentWindowTarget(item);input["text"]=editedText(item.editor,item.doc);
        commitDocumentWindowChange(owner,item,request("document.replace",input));
    }
    void saveDocumentWindow(HWND owner,DocumentWindow& item){
        if(item.doc.at("path")==document.value("path",std::string())&&sourceChanged)
            throw std::runtime_error("같은 문서를 편집하는 기본 창의 변경을 먼저 처리하세요.");
        captureDocumentWindow(owner,item);
        commitDocumentWindowChange(owner,item,request("document.save",documentWindowTarget(item)));
        SetWindowTextW(item.status,L"저장했어요.");
    }
    void editWindowGraph(HWND owner,DocumentWindow& item,Json event){
        if(item.doc.at("path")==document.value("path",std::string())&&sourceChanged)
            throw std::runtime_error("같은 문서를 편집하는 기본 창의 변경을 먼저 처리하세요.");
        auto input=documentWindowTarget(item);input.update(event);input["view"]=item.view;
        commitDocumentWindowChange(owner,item,request("graph.edit",input));
    }
    void openDocumentWindow(Json target=Json(),const Json& settings=Json()){
        if(target.is_null()){
            if(!document.contains("path"))return;
            captureSource();target=document;
        }
        const bool split=settings.is_object()&&settings.value("split",false);
        const bool below=split&&settings.value("below",false);
        const bool lower=below&&(settings.value("lower",false)||splitDocument&&!splitBelow&&documentWindows.at(splitDocument).doc.at("path")!=target.at("path"));
        for(const auto& [owner,item]:documentWindows)if(item.doc.at("path")==target.at("path")&&((owner==splitDocument||owner==lowerSplitDocument)==split)){
            if(split&&owner==splitDocument&&!lower&&!lowerSplitDocument){splitBelow=below;layout();}
            if(!split)ShowWindow(owner,SW_RESTORE);
            return;
        }
        auto& destination=lower?lowerSplitDocument:splitDocument;
        if(split&&destination){SendMessageW(destination,WM_CLOSE,0,0);if(destination)return;}
        const auto title=fs::u8path(target.at("path").get<std::string>()).filename().wstring();
        const DWORD style=(split?WS_CHILD|WS_BORDER:WS_OVERLAPPEDWINDOW)|WS_CLIPCHILDREN;
        const auto owner=CreateWindowExW(split?0:WS_EX_TOOLWINDOW,L"HBEngine.NativeAuthoring",title.c_str(),style,
            CW_USEDEFAULT,CW_USEDEFAULT,950,640,window,nullptr,instance,this);
        if(!owner)throw std::runtime_error("독립 문서 창을 열지 못했어요.");
        auto& item=documentWindows.try_emplace(owner).first->second;
        if(split){destination=owner;if(!lower)splitBelow=below&&!lowerSplitDocument;}
        try{
            const auto make=[&](const wchar_t* type,const wchar_t* label,DWORD style,int id,int x,int y,int width,int height){
                const auto child=CreateWindowExW(0,type,label,WS_CHILD|WS_VISIBLE|style,x,y,width,height,owner,HMENU(INT_PTR(id)),instance,nullptr);
                if(!child)throw std::runtime_error("독립 문서의 컨트롤을 열지 못했어요.");
                SendMessageW(child,WM_SETFONT,WPARAM(font),TRUE);return child;
            };
            item.editor=make(L"EDIT",L"",WS_BORDER|WS_VSCROLL|WS_HSCROLL|ES_MULTILINE|ES_WANTRETURN|ES_AUTOVSCROLL|ES_AUTOHSCROLL,DocSource,0,0,1,1);
            SendMessageW(item.editor,EM_SETLIMITTEXT,0,0);
            item.save=make(L"BUTTON",L"저장",0,DocSave,5,5,70,26);
            item.toggle=make(L"BUTTON",L"그래프 / 소스",0,DocToggle,80,5,120,26);
            make(L"BUTTON",L"다시 읽기",0,DocReload,205,5,85,26);
            const auto dock=make(L"BUTTON",L"탭으로 합치기",0,DocDock,295,5,108,26);
            if(!SetWindowSubclass(dock,dockProcedure,1,reinterpret_cast<DWORD_PTR>(this)))throw std::runtime_error("독립 창 도킹을 초기화하지 못했어요.");
            item.status=make(L"STATIC",L"",SS_LEFT,0,0,0,1,1);
            item.viewPicker=make(L"COMBOBOX",L"",CBS_DROPDOWNLIST|WS_VSCROLL,DocView,5,37,160,220);
            item.palette=make(L"COMBOBOX",L"",CBS_DROPDOWNLIST|WS_VSCROLL,DocPalette,170,37,250,300);
            make(L"BUTTON",L"노드 추가",0,DocAdd,425,37,100,26);
            if(target.value("graph",false)){
                item.graph=std::make_unique<EditorGraphPanel>();
                item.graph->attach(owner,instance,[this,owner](const Json& event){
                    auto& pane=documentWindows.at(owner);
                    try{
                        const auto action=event.at("event").get<std::string>();
                        if(action=="edit")editWindowGraph(owner,pane,event);
                        else if(action=="palette"||action=="find")searchGraph(event,*pane.graph,pane.model,pane.selection,owner);
                        else if(action=="comment"&&pane.doc.at("kind")=="blueprint"){
                            auto input=event;input["action"]="comment";editWindowGraph(owner,pane,std::move(input));
                        }else if(action=="select"){pane.selection=event.at("id");if(pane.graphForm)refreshWindowGraphInputs(pane);}
                        else if(action=="graphicsError")SetWindowTextW(pane.status,wide(event.at("message")).c_str());
                        else if(action=="key"&&event.value("ctrl",false)){
                            const auto key=event.at("key");
                            if(key=="s")saveDocumentWindow(owner,pane);
                            else if(key=="z"||key=="y")commitDocumentWindowChange(owner,pane,request(key=="z"?"editor.undo":"editor.redo",documentWindowTarget(pane)));
                            else if(key=="c"||key=="v"||key=="d"||key=="x")graphClipboardAction(key,*pane.graph,pane.view,pane.selection,pane.doc,owner);
                        }
                    }catch(const std::exception& error){SetWindowTextW(pane.status,wide(std::string(error.what())).c_str());}
                });
                item.graph->useD3D12(graphics);
                const auto kind=target.at("kind");
                if(kind!="animgraph"&&kind!="behaviortree"&&kind!="statemachine"){
                    item.graphForm=std::make_unique<EditorFormPanel>();
                    item.graphForm->attach(owner,instance,[this,owner](const Json& event){
                        auto& pane=documentWindows.at(owner);
                        try{
                            const auto action=event.at("event");
                            if(action=="graphicsError")SetWindowTextW(pane.status,wide(event.at("message")).c_str());
                            if((action=="click"||action=="change")&&event.at("revision")==pane.inputRevision){
                                const auto edit=graphInputEdit(pane.inputs.at(event.at("i").get<int>()),pane.selection,event);
                                if(!edit.is_null())editWindowGraph(owner,pane,edit);
                            }
                        }catch(const std::exception& error){SetWindowTextW(pane.status,wide(std::string(error.what())).c_str());}
                    },"graph");
                    item.graphForm->useD3D12(graphics);
                }
                item.view=settings.is_object()?settings.value("view",std::string("event")):view;
                item.source=settings.is_object()&&settings.value("source",false);
            }else if(target.at("kind")=="scene"){
                item.surface="native-scene-"+std::to_string(nextSceneSurface++);
                item.source=settings.is_object()&&settings.value("source",false);
                if(settings.is_object()){item.cameraId=settings.value("cameraId",std::string());item.cameraOutputs=settings.value("cameraOutputs",false);item.cameraDirection=settings.value("direction",std::string());}
                SetWindowTextW(item.toggle,L"장면 / 소스");
                item.sceneView=std::make_unique<EditorScenePanel>();if(acceptance)item.sceneView->setCursorLock(false);
                item.sceneView->attach(owner,instance,[this,owner](Json input){
                    auto& pane=documentWindows.at(owner);
                    mergeCameraInput(pane.sceneInput,std::move(input));scheduleWindowScene(owner,pane);
                });
                sceneSurfaces.emplace(item.surface,item.sceneView.get());
            }else if(target.value("form",false)){
                SetWindowTextW(item.toggle,L"속성 / 소스");
                item.source=settings.is_object()&&settings.value("source",false);
                if(target.at("kind")=="modelimport")item.assetPath=Json::array({"settings"});
                if(settings.is_object()&&settings.contains("assetPath")&&settings.at("assetPath").is_array())item.assetPath=settings.at("assetPath");
                item.assetForm=std::make_unique<EditorFormPanel>();
                item.assetForm->attach(owner,instance,[this,owner](const Json& event){
                    auto& pane=documentWindows.at(owner);
                    try{editWindowAsset(owner,pane,event);}
                    catch(const std::exception& error){SetWindowTextW(pane.status,wide(std::string(error.what())).c_str());}
                },"asset");
                item.assetForm->useD3D12(graphics);
                const auto kind=target.at("kind");
                item.assetPreview=kind=="modelimport"||kind=="materialinstance"||kind=="mesh"||kind=="terrain"||kind=="foliage"||kind=="lod";
                if(item.assetPreview){
                    item.surface="native-asset-"+std::to_string(nextSceneSurface++);
                    item.sceneView=std::make_unique<EditorScenePanel>();if(acceptance)item.sceneView->setCursorLock(false);
                    item.sceneView->attach(owner,instance,[this,owner](Json input){
                        auto& pane=documentWindows.at(owner);
                        mergeCameraInput(pane.sceneInput,std::move(input));scheduleWindowScene(owner,pane);
                    });
                    item.sceneInput={{"command","focus"}};
                    sceneSurfaces.emplace(item.surface,item.sceneView.get());
                    SetWindowTextW(item.toggle,L"미리보기 / 소스");
                }
            }else ShowWindow(item.toggle,SW_HIDE);
            refreshDocumentWindow(owner,item,request("document.read",{{"path",target.at("path")}}));
            if(split)layout();
            else if(settings.is_object()&&settings.contains("window"))placeSavedWindow(owner,settings.at("window"),480,320);
            if(!split&&acceptance)SetWindowPos(owner,nullptr,-20000,-20000,0,0,SWP_NOSIZE|SWP_NOZORDER|SWP_NOACTIVATE|SWP_SHOWWINDOW);
            else if(!split)ShowWindow(owner,SW_SHOW);
        }catch(...){destroyDocumentWindow(owner);throw;}
    }
    void destroyDocumentWindow(HWND owner){
        const bool split=owner==splitDocument||owner==lowerSplitDocument;
        if(owner==splitDocument)splitDocument=nullptr;
        if(owner==lowerSplitDocument)lowerSplitDocument=nullptr;
        auto& item=documentWindows.at(owner);
        if(item.sceneView){
            KillTimer(owner,1);
            if(!waiting)try{request(item.assetPreview?"asset.previewClose":"scene.viewportClose",{{"surface",item.surface}});}catch(const std::exception&){}
            sceneSurfaces.erase(item.surface);
        }
        SetWindowLongPtrW(owner,GWLP_USERDATA,0);
        DestroyWindow(owner);
        documentWindows.erase(owner);
        if(split)layout();
    }
    LRESULT documentWindowEvent(HWND owner,DocumentWindow& item,UINT message,WPARAM w,LPARAM l){
        if(message==WM_DPICHANGED&&owner!=splitDocument&&owner!=lowerSplitDocument){
            const auto& rect=*reinterpret_cast<const RECT*>(l);
            SetWindowPos(owner,nullptr,rect.left,rect.top,rect.right-rect.left,rect.bottom-rect.top,SWP_NOZORDER|SWP_NOACTIVATE);
            return 0;
        }
        if(message==WM_SIZE){if(item.status)layoutDocumentWindow(owner,item);return 0;}
        if(message==WM_TIMER&&w==1){
            KillTimer(owner,1);item.sceneQueued=false;
            if(item.sceneView&&!item.source&&IsWindowVisible(owner)&&!IsIconic(owner)){
                auto input=std::move(item.sceneInput);item.sceneInput=nullptr;
                drawWindowScene(owner,item,input.is_object()?std::move(input):Json::object());
            }
            return 0;
        }
        if(message==WM_CLOSE){
            if(item.draft){
                const auto choice=MessageBoxW(owner,L"이 창에서 편집한 소스를 저장할까요?",L"HBEngine",MB_YESNOCANCEL|MB_ICONWARNING);
                if(choice==IDCANCEL)return 0;
                if(choice==IDYES)saveDocumentWindow(owner,item);
            }
            destroyDocumentWindow(owner);return 0;
        }
        if(message==WM_ACTIVATE&&LOWORD(w)!=WA_INACTIVE&&!item.draft&&!waiting&&!item.doc.is_null()){
            const auto latest=request("document.read",{{"path",item.doc.at("path")}});
            if(latest.at("revision")!=item.doc.at("revision")||latest.at("dirty")!=item.doc.at("dirty"))refreshDocumentWindow(owner,item,latest);
        }
        if(message==WM_COMMAND){
            const auto id=LOWORD(w),notification=HIWORD(w);
            if(id==DocSource&&notification==EN_CHANGE&&!item.updating){item.draft=true;SetWindowTextW(item.status,L"저장하지 않은 변경 사항");}
            else if(id==DocSave||id==Save)saveDocumentWindow(owner,item);
            else if(id==DocDock)PostMessageW(window,redockMessage,WPARAM(owner),0);
            else if(id==CloseDocument)PostMessageW(owner,WM_CLOSE,0,0);
            else if(id==DocToggle){captureDocumentWindow(owner,item);item.source=!item.source;layoutDocumentWindow(owner,item);}
            else if(id==DocReload){
                if(item.doc.at("path")==document.value("path",std::string())&&sourceChanged)throw std::runtime_error("같은 문서의 기본 창 초안을 먼저 처리하세요.");
                const auto latest=request("document.read",{{"path",item.doc.at("path")}});
                if((item.draft||latest.value("dirty",false))&&MessageBoxW(owner,L"저장하지 않은 변경을 버리고 디스크에서 다시 읽을까요?",L"HBEngine",MB_YESNO|MB_ICONWARNING)!=IDYES)return 0;
                commitDocumentWindowChange(owner,item,request("document.reload",{{"path",latest.at("path")},{"expectedRevision",latest.at("revision")},{"discard",true}}));
            }
            else if(id==DocView&&notification==CBN_SELCHANGE){
                const auto index=SendMessageW(item.viewPicker,CB_GETCURSEL,0,0);
                if(index>=0){
                    if(item.sceneView){selectCameraView(item.model.at("cameras").at(index),item.cameraId,item.cameraDirection,item.cameraOutputs);scheduleWindowScene(owner,item);}
                    else{item.view=item.model.at("views").at(index).at(0);item.selection.clear();item.graph->resetView();refreshDocumentWindow(owner,item,item.doc);}
                }
            }else if(id==DocAdd){
                const auto index=SendMessageW(item.palette,CB_GETCURSEL,0,0);
                if(index>=0){
                    auto input=item.graph->spawnPosition();input["action"]="add";input["key"]=item.model.at("palette").at(index).at("id");
                    if(input.at("key")=="functionCall"){
                        const auto asset=chooseProjectAsset(L"머테리얼 함수",L".hbmaterialfunction.json");
                        if(asset.empty())return 0;
                        input["asset"]=asset;
                    }
                    editWindowGraph(owner,item,std::move(input));
                }
            }else if(id==Undo||id==Redo){
                if((item.source||!item.graph)&&item.draft){if(id==Undo)SendMessageW(item.editor,EM_UNDO,0,0);}
                else commitDocumentWindowChange(owner,item,request(id==Undo?"editor.undo":"editor.redo",documentWindowTarget(item)));
            }
            return 0;
        }
        return DefWindowProcW(owner,message,w,l);
    }
    bool closeDocumentWindows(const std::string& only={}){
        std::vector<HWND> owners;
        for(const auto& [owner,item]:documentWindows)if(only.empty()||item.doc.at("path")==only)owners.push_back(owner);
        for(auto owner:owners){SendMessageW(owner,WM_CLOSE,0,0);if(documentWindows.count(owner))return false;}
        return true;
    }
    struct NameDialog {const wchar_t* title;HINSTANCE instance;HWND input=nullptr;std::wstring value;int limit=80;};
    static INT_PTR CALLBACK nameProcedure(HWND dialog,UINT message,WPARAM w,LPARAM l){
        auto* state=reinterpret_cast<NameDialog*>(GetWindowLongPtrW(dialog,DWLP_USER));
        if(message==WM_INITDIALOG){
            state=reinterpret_cast<NameDialog*>(l);SetWindowLongPtrW(dialog,DWLP_USER,reinterpret_cast<LONG_PTR>(state));
            SetWindowTextW(dialog,state->title);
            RECT rect{};GetClientRect(dialog,&rect);
            const auto add=[&](const wchar_t* type,const wchar_t* label,DWORD style,int x,int y,int width,int height,int id){
                const auto child=CreateWindowExW(0,type,label,WS_CHILD|WS_VISIBLE|WS_TABSTOP|style,x,y,width,height,dialog,HMENU(INT_PTR(id)),state->instance,nullptr);
                SendMessageW(child,WM_SETFONT,WPARAM(GetStockObject(DEFAULT_GUI_FONT)),TRUE);return child;
            };
            state->input=add(L"EDIT",state->value.c_str(),WS_BORDER|ES_AUTOHSCROLL,12,12,rect.right-24,26,10);
            SendMessageW(state->input,EM_SETLIMITTEXT,state->limit,0);SendMessageW(state->input,EM_SETSEL,0,-1);
            add(L"BUTTON",L"확인",BS_DEFPUSHBUTTON,rect.right-174,52,74,26,IDOK);
            add(L"BUTTON",L"취소",BS_PUSHBUTTON,rect.right-90,52,74,26,IDCANCEL);
            SetFocus(state->input);return FALSE;
        }
        if(message==WM_COMMAND&&state){
            if(LOWORD(w)==IDOK){state->value=controlText(state->input);EndDialog(dialog,IDOK);return TRUE;}
            if(LOWORD(w)==IDCANCEL){EndDialog(dialog,IDCANCEL);return TRUE;}
        }
        if(message==WM_CLOSE){EndDialog(dialog,IDCANCEL);return TRUE;}
        return FALSE;
    }
    struct PaletteDialog{HINSTANCE instance;std::vector<std::pair<std::wstring,int>> commands;std::vector<std::wstring> assets;HWND edit=nullptr,list=nullptr;std::vector<int> shown;int result=0;};
    static bool paletteMatch(const std::wstring& text,const std::wstring& query){
        std::wstring hay=text;for(auto& c:hay)c=wchar_t(towlower(c));
        std::wstring word;for(std::size_t i=0;i<=query.size();++i){const wchar_t c=i<query.size()?wchar_t(towlower(query[i])):L' ';if(c==L' '){if(!word.empty()&&hay.find(word)==std::wstring::npos)return false;word.clear();}else word+=c;}
        return true;
    }
    static void paletteFill(PaletteDialog& p){
        const auto query=controlText(p.edit);SendMessageW(p.list,WM_SETREDRAW,FALSE,0);SendMessageW(p.list,LB_RESETCONTENT,0,0);p.shown.clear();
        for(std::size_t i=0;i<p.commands.size()&&p.shown.size()<400;++i)if(paletteMatch(p.commands[i].first,query)){p.shown.push_back(int(i));SendMessageW(p.list,LB_ADDSTRING,0,LPARAM((L"명령   "+p.commands[i].first).c_str()));}
        if(!query.empty())for(std::size_t i=0;i<p.assets.size()&&p.shown.size()<400;++i)if(paletteMatch(p.assets[i],query)){p.shown.push_back(-int(i)-1);SendMessageW(p.list,LB_ADDSTRING,0,LPARAM((L"에셋   "+p.assets[i]).c_str()));}
        SendMessageW(p.list,LB_SETCURSEL,0,0);SendMessageW(p.list,WM_SETREDRAW,TRUE,0);InvalidateRect(p.list,nullptr,TRUE);
    }
    static LRESULT CALLBACK paletteEditProcedure(HWND edit,UINT message,WPARAM w,LPARAM l,UINT_PTR,DWORD_PTR data){
        auto& p=*reinterpret_cast<PaletteDialog*>(data);
        if(message==WM_KEYDOWN&&(w==VK_UP||w==VK_DOWN||w==VK_PRIOR||w==VK_NEXT)){const int count=int(SendMessageW(p.list,LB_GETCOUNT,0,0));if(count){int at=int(SendMessageW(p.list,LB_GETCURSEL,0,0));at+=w==VK_UP?-1:w==VK_DOWN?1:w==VK_PRIOR?-10:10;SendMessageW(p.list,LB_SETCURSEL,std::clamp(at,0,count-1),0);}return 0;}
        return DefSubclassProc(edit,message,w,l);
    }
    static INT_PTR CALLBACK paletteProcedure(HWND dialog,UINT message,WPARAM w,LPARAM l){
        auto* p=reinterpret_cast<PaletteDialog*>(GetWindowLongPtrW(dialog,DWLP_USER));
        if(message==WM_INITDIALOG){
            p=reinterpret_cast<PaletteDialog*>(l);SetWindowLongPtrW(dialog,DWLP_USER,reinterpret_cast<LONG_PTR>(p));SetWindowTextW(dialog,L"명령·에셋 검색");
            RECT rect{};GetClientRect(dialog,&rect);const auto font=WPARAM(GetStockObject(DEFAULT_GUI_FONT));
            p->edit=CreateWindowExW(0,L"EDIT",L"",WS_CHILD|WS_VISIBLE|WS_TABSTOP|WS_BORDER|ES_AUTOHSCROLL,10,10,rect.right-20,26,dialog,HMENU(INT_PTR(10)),p->instance,nullptr);
            p->list=CreateWindowExW(0,L"LISTBOX",L"",WS_CHILD|WS_VISIBLE|WS_TABSTOP|WS_BORDER|WS_VSCROLL|LBS_NOTIFY|LBS_NOINTEGRALHEIGHT,10,42,rect.right-20,rect.bottom-52,dialog,HMENU(INT_PTR(11)),p->instance,nullptr);
            SendMessageW(p->edit,WM_SETFONT,font,TRUE);SendMessageW(p->list,WM_SETFONT,font,TRUE);
            SetWindowSubclass(p->edit,paletteEditProcedure,1,reinterpret_cast<DWORD_PTR>(p));paletteFill(*p);SetFocus(p->edit);return FALSE;
        }
        if(message==WM_COMMAND&&p){
            if(LOWORD(w)==10&&HIWORD(w)==EN_CHANGE){paletteFill(*p);return TRUE;}
            if(LOWORD(w)==IDOK||(LOWORD(w)==11&&HIWORD(w)==LBN_DBLCLK)){const int at=int(SendMessageW(p->list,LB_GETCURSEL,0,0));if(at>=0&&at<int(p->shown.size())){p->result=p->shown[at];EndDialog(dialog,IDOK);}return TRUE;}
            if(LOWORD(w)==IDCANCEL){EndDialog(dialog,IDCANCEL);return TRUE;}
        }
        if(message==WM_CLOSE){EndDialog(dialog,IDCANCEL);return TRUE;}
        if(message==WM_DESTROY&&p)RemoveWindowSubclass(p->edit,paletteEditProcedure,1);
        return FALSE;
    }
    // Menu items with their menu path ("장면 › 플레이 (F5)"), skipping separators, grayed items and submenu headers.
    static void collectMenu(HMENU menu,const std::wstring& prefix,std::vector<std::pair<std::wstring,int>>& out){
        for(int i=0,count=GetMenuItemCount(menu);i<count;++i){
            wchar_t text[256]{};MENUITEMINFOW info{sizeof(info)};info.fMask=MIIM_STRING|MIIM_ID|MIIM_SUBMENU|MIIM_STATE|MIIM_FTYPE;info.dwTypeData=text;info.cch=255;
            if(!GetMenuItemInfoW(menu,UINT(i),TRUE,&info)||(info.fType&MFT_SEPARATOR))continue;
            std::wstring label=text,keys;if(const auto tab=label.find(L'\t');tab!=std::wstring::npos){keys=label.substr(tab+1);label.resize(tab);}
            label.erase(std::remove(label.begin(),label.end(),L'&'),label.end());
            if(info.hSubMenu){collectMenu(info.hSubMenu,prefix+label+L" › ",out);continue;}
            if(info.fState&MFS_DISABLED||!info.wID)continue;
            out.push_back({prefix+label+(keys.empty()?L"":L"  ("+keys+L")"),int(info.wID)});
        }
    }
    int openPalette(bool pick=false){
        PaletteDialog palette{instance};collectMenu(GetMenu(window),L"",palette.commands);
        if(!pick&&!projectFile.empty())try{for(const auto& row:[&]{return request("content.list",{{"query",""},{"recursive",true}}).at("entries");}())if(row.value("kind",std::string())!="folder"&&palette.assets.size()<20000)palette.assets.push_back(wide(row.at("path")));}catch(const std::exception&){}
        struct alignas(DWORD) Dialog {DLGTEMPLATE value;WORD menu=0,windowClass=0,title=0;} layout{};
        layout.value.style=WS_POPUP|WS_CAPTION|WS_SYSMENU|DS_MODALFRAME|DS_CENTER;layout.value.cx=320;layout.value.cy=220;
        if(DialogBoxIndirectParamW(instance,&layout.value,window,paletteProcedure,reinterpret_cast<LPARAM>(&palette))!=IDOK)return 0;
        if(pick)return palette.result>=0?palette.commands.at(palette.result).second:0;
        if(palette.result>=0)PostMessageW(window,WM_COMMAND,WPARAM(palette.commands.at(palette.result).second),0);
        else{captureSource();showDocument(request("document.open",{{"path",utf8(palette.assets.at(-palette.result-1))}}));}
        return 0;
    }
    // Custom shortcuts: any menu command can get a key (Help > 단축키 지정…); saved in UserData/native-editor-keys.json,
    // they win over the built-in accelerator for the same key and replace the command's old key in the menu label.
    HACCEL accelerator=nullptr;std::vector<ACCEL> defaultKeys,customKeys;
    fs::path keysFile()const{return layoutFile.parent_path()/L"native-editor-keys.json";}
    static std::wstring keyText(const ACCEL& a){
        std::wstring text;if(a.fVirt&FCONTROL)text+=L"Ctrl+";if(a.fVirt&FSHIFT)text+=L"Shift+";if(a.fVirt&FALT)text+=L"Alt+";
        wchar_t name[64]{};const UINT scan=MapVirtualKeyW(a.key,MAPVK_VK_TO_VSC);const bool extended=a.key==VK_UP||a.key==VK_DOWN||a.key==VK_LEFT||a.key==VK_RIGHT||a.key==VK_HOME||a.key==VK_END||a.key==VK_PRIOR||a.key==VK_NEXT||a.key==VK_INSERT||a.key==VK_DELETE;
        if(GetKeyNameTextW(LONG(scan<<16)|(extended?1L<<24:0),name,64)>0)text+=name;else text+=L"Key"+std::to_wstring(a.key);return text;
    }
    static bool setMenuShortcut(HMENU menu,UINT id,const std::wstring& keys){
        for(int i=0,count=GetMenuItemCount(menu);i<count;++i){
            wchar_t text[256]{};MENUITEMINFOW info{sizeof(info)};info.fMask=MIIM_STRING|MIIM_ID|MIIM_SUBMENU;info.dwTypeData=text;info.cch=255;
            if(!GetMenuItemInfoW(menu,UINT(i),TRUE,&info))continue;
            if(info.hSubMenu){if(setMenuShortcut(info.hSubMenu,id,keys))return true;continue;}
            if(info.wID!=id)continue;
            std::wstring label=text;if(const auto tab=label.find(L'\t');tab!=std::wstring::npos)label.resize(tab);if(!keys.empty())label+=L"\t"+keys;
            MENUITEMINFOW change{sizeof(change)};change.fMask=MIIM_STRING;change.dwTypeData=label.data();SetMenuItemInfoW(menu,UINT(i),TRUE,&change);return true;
        }
        return false;
    }
    void loadKeyBindings(){
        customKeys.clear();if(!fs::is_regular_file(keysFile()))return;
        const auto data=Json::parse(read(keysFile()),nullptr,false);if(!data.is_object()||!data.contains("bindings")||!data.at("bindings").is_array())return;
        for(const auto& b:data.at("bindings")){const int command=b.value("command",0),key=b.value("key",0);if(command<=0||command>0xffff||key<=0||key>0xff)continue;customKeys.push_back({BYTE(FVIRTKEY|(b.value("ctrl",false)?FCONTROL:0)|(b.value("shift",false)?FSHIFT:0)|(b.value("alt",false)?FALT:0)),WORD(key),WORD(command)});}
    }
    void saveKeyBindings(){
        Json rows=Json::array();for(const auto& a:customKeys)rows.push_back({{"command",a.cmd},{"key",a.key},{"ctrl",(a.fVirt&FCONTROL)!=0},{"shift",(a.fVirt&FSHIFT)!=0},{"alt",(a.fVirt&FALT)!=0}});
        write(keysFile(),Json{{"version",1},{"bindings",rows}}.dump(2));
    }
    void rebuildAccelerators(){
        const auto same=[](const ACCEL& a,const ACCEL& b){return (a.fVirt&~FNOINVERT)==(b.fVirt&~FNOINVERT)&&a.key==b.key;};
        std::vector<ACCEL> table=customKeys;
        for(const auto& d:defaultKeys)if(std::none_of(customKeys.begin(),customKeys.end(),[&](const ACCEL& c){return same(c,d)||c.cmd==d.cmd;}))table.push_back(d);
        if(accelerator)DestroyAcceleratorTable(accelerator);
        accelerator=table.empty()?nullptr:CreateAcceleratorTableW(table.data(),int(table.size()));
        for(const auto& c:customKeys)setMenuShortcut(GetMenu(window),c.cmd,keyText(c));
    }
    void bindShortcut(WORD command,ACCEL key){
        key.cmd=command;key.fVirt|=FVIRTKEY;
        customKeys.erase(std::remove_if(customKeys.begin(),customKeys.end(),[&](const ACCEL& c){return c.cmd==command||((c.fVirt&~FNOINVERT)==(key.fVirt&~FNOINVERT)&&c.key==key.key);}),customKeys.end());
        customKeys.push_back(key);saveKeyBindings();rebuildAccelerators();
    }
    struct HotkeyDialog{HINSTANCE instance;std::wstring title;HWND control=nullptr;WORD value=0;};
    static INT_PTR CALLBACK hotkeyProcedure(HWND dialog,UINT message,WPARAM w,LPARAM l){
        auto* p=reinterpret_cast<HotkeyDialog*>(GetWindowLongPtrW(dialog,DWLP_USER));
        if(message==WM_INITDIALOG){
            p=reinterpret_cast<HotkeyDialog*>(l);SetWindowLongPtrW(dialog,DWLP_USER,reinterpret_cast<LONG_PTR>(p));SetWindowTextW(dialog,p->title.c_str());
            RECT rect{};GetClientRect(dialog,&rect);const auto font=WPARAM(GetStockObject(DEFAULT_GUI_FONT));
            p->control=CreateWindowExW(0,HOTKEY_CLASSW,L"",WS_CHILD|WS_VISIBLE|WS_TABSTOP|WS_BORDER,12,12,rect.right-24,26,dialog,HMENU(INT_PTR(10)),p->instance,nullptr);SendMessageW(p->control,WM_SETFONT,font,TRUE);
            for(const auto& [text,id,x]:std::initializer_list<std::tuple<const wchar_t*,int,int>>{{L"확인",IDOK,174},{L"취소",IDCANCEL,90}}){const HWND b=CreateWindowExW(0,L"BUTTON",text,WS_CHILD|WS_VISIBLE|WS_TABSTOP|(id==IDOK?BS_DEFPUSHBUTTON:BS_PUSHBUTTON),rect.right-x,52,74,26,dialog,HMENU(INT_PTR(id)),p->instance,nullptr);SendMessageW(b,WM_SETFONT,font,TRUE);}
            SetFocus(p->control);return FALSE;
        }
        if(message==WM_COMMAND&&p){if(LOWORD(w)==IDOK){p->value=WORD(SendMessageW(p->control,HKM_GETHOTKEY,0,0));EndDialog(dialog,IDOK);return TRUE;}if(LOWORD(w)==IDCANCEL){EndDialog(dialog,IDCANCEL);return TRUE;}}
        if(message==WM_CLOSE){EndDialog(dialog,IDCANCEL);return TRUE;}
        return FALSE;
    }
    void rebindShortcut(){
        const int command=openPalette(true);if(!command)return;
        HotkeyDialog input{instance,L"새 단축키를 누르세요"};
        struct alignas(DWORD) Dialog {DLGTEMPLATE value;WORD menu=0,windowClass=0,title=0;} layout{};
        layout.value.style=WS_POPUP|WS_CAPTION|WS_SYSMENU|DS_MODALFRAME|DS_CENTER;layout.value.cx=230;layout.value.cy=62;
        if(DialogBoxIndirectParamW(instance,&layout.value,window,hotkeyProcedure,reinterpret_cast<LPARAM>(&input))!=IDOK||!LOBYTE(input.value))return;
        const BYTE mods=HIBYTE(input.value);const ACCEL key{BYTE(FVIRTKEY|((mods&HOTKEYF_CONTROL)?FCONTROL:0)|((mods&HOTKEYF_SHIFT)?FSHIFT:0)|((mods&HOTKEYF_ALT)?FALT:0)),WORD(LOBYTE(input.value)),WORD(command)};
        bindShortcut(WORD(command),key);statusText((L"단축키 지정 · "+keyText(key)).c_str());
    }
    std::wstring inputName(const wchar_t* title,std::wstring initial={},int limit=80){
        struct alignas(DWORD) Dialog {DLGTEMPLATE value;WORD menu=0,windowClass=0,title=0;} layout{};
        layout.value.style=WS_POPUP|WS_CAPTION|WS_SYSMENU|DS_MODALFRAME|DS_CENTER;
        layout.value.cx=230;layout.value.cy=62;
        NameDialog input{title,instance,nullptr,std::move(initial),limit};
        const auto result=DialogBoxIndirectParamW(instance,&layout.value,detached?detached:window,nameProcedure,reinterpret_cast<LPARAM>(&input));
        if(result==-1)throw std::runtime_error("Windows 이름 입력 창을 열 수 없어요.");
        return result==IDOK?input.value:L"";
    }
    struct SearchDialog{
        const wchar_t* title;
        HINSTANCE instance;
        std::vector<std::wstring> labels,keys;
        std::wstring probe;
        HWND query=nullptr,list=nullptr;
        std::optional<std::size_t> result;
    };
    static bool searchContains(const std::wstring& input,const std::wstring& query){
        if(query.empty())return true;
        return FindNLSStringEx(LOCALE_NAME_USER_DEFAULT,FIND_FROMSTART|NORM_IGNORECASE,input.c_str(),int(input.size()),query.c_str(),int(query.size()),nullptr,nullptr,nullptr,0)>=0;
    }
    static void filterSearch(SearchDialog& state){
        const auto query=controlText(state.query);
        SendMessageW(state.list,WM_SETREDRAW,FALSE,0);
        SendMessageW(state.list,LB_RESETCONTENT,0,0);
        for(std::size_t i=0;i<state.labels.size();++i){
            if(!searchContains(state.labels[i],query)&&!searchContains(state.keys[i],query))continue;
            const auto row=SendMessageW(state.list,LB_ADDSTRING,0,LPARAM(state.labels[i].c_str()));
            if(row>=0)SendMessageW(state.list,LB_SETITEMDATA,row,i);
        }
        SendMessageW(state.list,LB_SETCURSEL,0,0);
        SendMessageW(state.list,WM_SETREDRAW,TRUE,0);InvalidateRect(state.list,nullptr,TRUE);
    }
    static INT_PTR CALLBACK searchProcedure(HWND dialog,UINT message,WPARAM w,LPARAM l){
        auto* state=reinterpret_cast<SearchDialog*>(GetWindowLongPtrW(dialog,DWLP_USER));
        if(message==WM_INITDIALOG){
            state=reinterpret_cast<SearchDialog*>(l);SetWindowLongPtrW(dialog,DWLP_USER,reinterpret_cast<LONG_PTR>(state));
            SetWindowTextW(dialog,state->title);
            RECT rect{};GetClientRect(dialog,&rect);
            const auto add=[&](const wchar_t* type,const wchar_t* label,DWORD style,int x,int y,int width,int height,int id){
                const auto child=CreateWindowExW(0,type,label,WS_CHILD|WS_VISIBLE|WS_TABSTOP|style,x,y,width,height,dialog,HMENU(INT_PTR(id)),state->instance,nullptr);
                SendMessageW(child,WM_SETFONT,WPARAM(GetStockObject(DEFAULT_GUI_FONT)),TRUE);return child;
            };
            state->query=add(L"EDIT",L"",WS_BORDER|ES_AUTOHSCROLL,12,10,rect.right-24,25,10);
            SendMessageW(state->query,EM_SETCUEBANNER,TRUE,LPARAM(hb::editor_english::translate(std::wstring(L"이름 또는 키로 검색")).c_str()));
            state->list=add(L"LISTBOX",L"",LBS_NOTIFY|WS_BORDER|WS_VSCROLL,12,41,rect.right-24,rect.bottom-85,11);
            add(L"BUTTON",L"선택",BS_DEFPUSHBUTTON,rect.right-174,rect.bottom-37,74,26,IDOK);
            add(L"BUTTON",L"취소",BS_PUSHBUTTON,rect.right-90,rect.bottom-37,74,26,IDCANCEL);
            filterSearch(*state);SetFocus(state->query);
            if(!state->probe.empty()){
                SetWindowPos(dialog,nullptr,-20000,-20000,0,0,SWP_NOACTIVATE|SWP_NOSIZE|SWP_NOZORDER);
                SetWindowTextW(state->query,state->probe.c_str());PostMessageW(dialog,WM_COMMAND,IDOK,0);
            }
            return FALSE;
        }
        if(message==WM_COMMAND&&state){
            if(LOWORD(w)==10&&HIWORD(w)==EN_CHANGE&&state->list){filterSearch(*state);return TRUE;}
            if(LOWORD(w)==IDOK||(LOWORD(w)==11&&HIWORD(w)==LBN_DBLCLK)){
                const auto row=SendMessageW(state->list,LB_GETCURSEL,0,0);
                if(row!=LB_ERR){state->result=SendMessageW(state->list,LB_GETITEMDATA,row,0);EndDialog(dialog,IDOK);}
                else if(!state->probe.empty())EndDialog(dialog,IDCANCEL);
                return TRUE;
            }
            if(LOWORD(w)==IDCANCEL){EndDialog(dialog,IDCANCEL);return TRUE;}
        }
        if(message==WM_CLOSE){EndDialog(dialog,IDCANCEL);return TRUE;}
        return FALSE;
    }
    void showSearch(SearchDialog& input,HWND owner){
        struct alignas(DWORD) Dialog {DLGTEMPLATE value;WORD menu=0,windowClass=0,title=0;} layout{};
        layout.value.style=WS_POPUP|WS_CAPTION|WS_SYSMENU|DS_MODALFRAME|DS_CENTER;
        layout.value.cx=285;layout.value.cy=196;
        if(DialogBoxIndirectParamW(instance,&layout.value,owner?owner:window,searchProcedure,reinterpret_cast<LPARAM>(&input))==-1)
            throw std::runtime_error("Windows 검색 창을 열 수 없어요.");
    }
    // Variables of the open blueprint: the open function's local variables first, then class variables, then other functions.
    std::optional<Json> pickVariable(const std::wstring& probe={}){
        const auto members=request("blueprint.members");
        SearchDialog input{L"블루프린트 변수",instance,{},{},probe};std::vector<Json> rows;
        const auto add=[&](const Json& list,const std::wstring& section){for(const auto& v:list){
            const bool text=v.at("value").is_string();auto value=text?wide(v.at("value")):wide(v.at("value").dump());if(value.size()>60)value=value.substr(0,60)+L"…";
            input.labels.push_back(section+L" · "+wide(v.at("name"))+L" : "+wide(v.at("type"))+(v.value("container",std::string())=="array"?L"[]":L"")+L" = "+value);
            input.keys.push_back(wide(v.at("id")));rows.push_back(v);}};
        const auto locals=members.value("locals",Json::array());
        for(const bool open:{true,false}){
            for(const auto& group:locals)if((group.at("view")==view)==open)add(group.at("variables"),L"로컬 변수 · "+wide(group.at("name")));
            if(open)add(members.at("variables"),L"변수");
        }
        if(rows.empty())throw std::runtime_error("변수가 없어요. 편집 메뉴에서 변수를 추가하세요.");
        showSearch(input,window);
        return input.result?std::optional<Json>(rows.at(*input.result)):std::nullopt;
    }
    // Changes against the saved file or the last commit: coloured nodes, a searchable list and a jump to each row.
    bool diffShown()const{return !diffRows.empty()&&diffPath==document.value("path",std::string())&&diffRevision==document.value("revision",Json());}
    void markChanges(){
        std::map<std::string,UINT32> marks;
        if(diffShown())for(const auto& row:diffRows)if(row.value("view",std::string())==view&&row.value("focus",std::string())!=""){
            const bool node=row.at("kind")=="node";if(!node&&marks.count(row.at("focus")))continue;
            marks[row.at("focus")]=node&&row.at("change")=="added"?0x5fae6b:0xd9b83f;
        }
        graph.markNodes(std::move(marks));
    }
    void showChange(std::size_t index){
        diffAt=index;const auto row=diffRows.at(index);const auto target=row.value("view",std::string());
        if(!target.empty()&&target!=view&&std::any_of(model.at("views").begin(),model.at("views").end(),[&](const Json& v){return v.at(0)==target;})){view=target;graph.resetView();graphSelection.clear();refreshGraph();layout();}
        if(row.contains("focus")&&view==target)graph.focusNode(row.at("focus"));
        statusText((std::to_wstring(index+1)+L"/"+std::to_wstring(diffRows.size())+L" · "+changeLabel(row)).c_str());
    }
    static std::wstring changeLabel(const Json& row){
        static const std::map<std::string,std::wstring> changes{{"added",L"추가됨"},{"removed",L"삭제됨"},{"changed",L"변경됨"},{"moved",L"이동됨"}},kinds{{"node",L"노드"},{"connection",L"연결"},{"graph",L"그래프"},{"variable",L"변수"},{"localVariable",L"로컬 변수"},{"component",L"컴포넌트"},{"dispatcher",L"디스패처"},{"interface",L"인터페이스"}};
        const auto word=[](const auto& words,const std::string& key){const auto found=words.find(key);return hb::editor_english::translate(found==words.end()?wide(key):found->second);};
        const auto place=row.contains("graph")?wide(row.at("graph"))+L" · ":std::wstring();
        return word(changes,row.at("change"))+L" · "+word(kinds,row.at("kind"))+L" · "+place+wide(row.at("title"));
    }
    void compareGraph(const std::string& against,const std::wstring& probe={}){
        const auto diff=request("graph.diff",{{"against",against}});diffRows=diff.at("rows");diffPath=document.at("path");diffRevision=document.at("revision");markChanges();
        if(diffRows.empty()){statusText(L"바뀐 곳이 없어요.");return;}
        SearchDialog input{L"블루프린트 변경",instance,{},{},probe};for(const auto& row:diffRows){input.labels.push_back(changeLabel(row));input.keys.push_back(wide(row.at("id")));}
        showSearch(input,window);if(input.result)showChange(*input.result);
    }
    void addBookmark(const std::wstring& name){
        auto bookmark=graph.viewCenter();bookmark.update({{"view",view},{"name",utf8(name)},{"expectedRevision",document.at("revision")}});
        showDocument(request("graph.bookmark",bookmark));statusText((L"책갈피를 추가했어요 · "+name).c_str());
    }
    void useBookmark(bool remove,const std::wstring& probe={}){
        if(document.value("kind",std::string())!="blueprint"||sourceMode)return;
        const auto rows=model.value("bookmarks",Json::array());if(rows.empty()){statusText(L"책갈피가 없어요. 편집 메뉴에서 추가하세요.");return;}
        SearchDialog input{L"그래프 책갈피",instance,{},{},probe};for(const auto& row:rows){input.labels.push_back(wide(row.at("name"))+L" · "+wide(row.at("graph")));input.keys.push_back(wide(row.at("id")));}
        showSearch(input,window);if(!input.result)return;const auto row=rows.at(*input.result);
        if(remove){showDocument(request("graph.bookmark",{{"id",row.at("id")},{"remove",true},{"expectedRevision",document.at("revision")}}));return;}
        if(view!=row.at("view")){view=row.at("view");graph.resetView();graphSelection.clear();refreshGraph();layout();}
        graph.lookAt(row.at("x"),row.at("y"),row.at("zoom"));
    }
    void editVariables(){
        if(document.value("kind",std::string())!="blueprint"||sourceMode)return;
        const auto variable=pickVariable();if(!variable)return;
        const auto action=chooseMenu({L"이름 변경",L"자료형 변경",L"기본값",L"변수 삭제"});if(!action)return;
        const bool array=variable->value("container",std::string())=="array",text=variable->at("type")=="string"&&!array;
        Json edit={{"id",variable->at("id")},{"expectedRevision",document.at("revision")}};
        if(*action==0){const auto name=inputName(L"변수 이름",wide(variable->at("name")));if(name.empty())return;edit.update({{"action","rename"},{"name",utf8(name)}});}
        else if(*action==1){
            const auto members=request("blueprint.members");const auto& types=members.at("types");std::vector<std::wstring> labels;for(const auto& type:types)labels.push_back(wide(type.at("label")));
            const auto type=chooseMenu(labels);if(!type)return;const auto container=chooseMenu({L"단일 값",L"배열"});if(!container)return;
            edit.update({{"action","type"},{"type",types.at(*type).at("id")},{"array",*container==1}});
        }else if(*action==2){
            const auto entered=inputName(L"변수 기본값",text?wide(variable->at("value")):wide(variable->at("value").dump()),4000);if(entered.empty())return; // "" clears a string
            const auto value=text?Json(entered==L"\"\""?std::string():utf8(entered)):Json::parse(utf8(entered),nullptr,false);if(value.is_discarded())throw std::runtime_error("기본값을 확인하세요. 예: 1.5, true, [0,1,0]");
            edit.update({{"action","value"},{"value",value}});
        }else edit["action"]="delete";
        auto changed=request("blueprint.variableEdit",edit);const int nodes=changed.value("removedNodes",0),links=changed.value("removedConnections",0);
        showDocument(std::move(changed));
        if(nodes||links)statusText((L"변수를 바꿨어요 · 지운 노드 "+std::to_wstring(nodes)+L"개, 끊긴 연결 "+std::to_wstring(links)+L"개").c_str());
    }
    void searchGraph(Json event,EditorGraphPanel& panel,const Json& graphModel,const std::string& selection,HWND owner){
        const bool find=event.at("event")=="find";
        const auto& rows=graphModel.at(find?"nodes":"palette");
        if(rows.empty())return;
        SearchDialog input{find?L"그래프 노드 찾기":L"그래프 노드 추가",instance,{},{},std::move(graphSearchProbe)};
        graphSearchProbe.clear();
        for(const auto& row:rows){input.labels.push_back(wide(row.at("title")));input.keys.push_back(wide(row.at("id")));}
        showSearch(input,owner);
        if(!input.result)return;
        const auto key=rows.at(*input.result).at("id").get<std::string>();
        if(find){panel.focusNode(key);return;}
        event["action"]="add";event["key"]=key;event["id"]=selection;
        if(key=="functionCall"){
            const auto asset=chooseProjectAsset(L"머테리얼 함수",L".hbmaterialfunction.json");
            if(asset.empty())return;
            event["asset"]=asset;
        }
        const Json wire=event.value("wire",Json());const bool fromOutput=event.value("wireOutput",true);event.erase("wire");event.erase("wireOutput");
        if(owner){editWindowGraph(owner,documentWindows.at(owner),std::move(event));return;}
        const auto path=document.value("path",std::string());std::set<std::string> before;if(wire.is_object())for(const auto& n:request("graph.read",{{"path",path},{"view",view}}).value("nodes",Json::array()))before.insert(n.value("id",std::string()));
        editGraph(std::move(event));
        if(wire.is_object())connectDroppedWire(path,wire,fromOutput,before);
    }
    // Wire dropped on empty space: the new node's first pin of the other direction that the graph accepts gets the link.
    // Align (Shift+W/A/S/D) or distribute the selected graph nodes as one moveMany edit.
    void selectGraphPair(const std::string& a,const std::string& b){graphSelection=a;graph.selectPair(a,b);}
    void alignGraphNodes(const std::string& mode){
        std::vector<std::string> ids{graphSelection};for(const auto& id:graph.extraIds())if(id!=graphSelection)ids.push_back(id);if(ids.size()<2||graphSelection.empty())return;
        const auto model=request("graph.read",{{"path",document.value("path",std::string())},{"view",view}});std::vector<std::tuple<std::string,double,double>> rows;
        for(const auto& n:model.value("nodes",Json::array()))if(std::find(ids.begin(),ids.end(),n.value("id",std::string()))!=ids.end())rows.emplace_back(n.value("id",std::string()),n.value("x",0.0),n.value("y",0.0));if(rows.size()<2)return;
        double lo=1e9,hi=-1e9;for(auto& [id,x,y]:rows){const double w=graph.nodeWidth(id),h=graph.nodeHeight(id);if(mode=="left")lo=std::min(lo,x);else if(mode=="top")lo=std::min(lo,y);else if(mode=="right")hi=std::max(hi,x+w);else if(mode=="bottom")hi=std::max(hi,y+h);}
        if(mode=="spreadX"||mode=="spreadY"){const bool horizontal=mode=="spreadX";std::sort(rows.begin(),rows.end(),[&](auto& a,auto& b){return horizontal?std::get<1>(a)<std::get<1>(b):std::get<2>(a)<std::get<2>(b);});const double first=horizontal?std::get<1>(rows.front()):std::get<2>(rows.front()),last=horizontal?std::get<1>(rows.back()):std::get<2>(rows.back());
            for(std::size_t i=0;i<rows.size();++i){const double v=first+(last-first)*double(i)/double(rows.size()-1);(horizontal?std::get<1>(rows[i]):std::get<2>(rows[i]))=v;}}
        else for(auto& [id,x,y]:rows){if(mode=="left")x=lo;else if(mode=="top")y=lo;else if(mode=="right")x=hi-graph.nodeWidth(id);else if(mode=="bottom")y=hi-graph.nodeHeight(id);}
        Json value=Json::array();for(const auto& [id,x,y]:rows)value.push_back({{"id",id},{"x",x},{"y",y}});editGraph({{"event","edit"},{"action","moveMany"},{"id",graphSelection},{"value",value}});
    }
    bool connectDroppedWire(const std::string& path,const Json& wire,bool fromOutput,const std::set<std::string>& before){
        for(const auto& n:request("graph.read",{{"path",path},{"view",view}}).value("nodes",Json::array())){
            const auto id=n.value("id",std::string());if(before.count(id))continue;
            for(const auto& pin:n.value(fromOutput?"inputs":"outputs",Json::array())){
                const Json end={{"node",id},{"pin",pin.value("id",std::string())}};
                try{editGraph({{"event","edit"},{"action","connect"},{"from",fromOutput?wire:end},{"to",fromOutput?end:wire}});return true;}catch(const std::exception&){}
            }
        }
        return false;
    }
    std::optional<std::size_t> chooseMenu(const std::vector<std::wstring>& labels){
        if(labels.empty())return std::nullopt;
        const auto menu=CreatePopupMenu();
        for(std::size_t i=0;i<labels.size();++i)AppendMenuW(menu,MF_STRING,i+1,labels[i].c_str());
        POINT at{};GetCursorPos(&at);
        const auto selected=TrackPopupMenu(hb::editor_english::translateMenu(menu),TPM_RETURNCMD|TPM_NONOTIFY,at.x,at.y,0,window,nullptr);
        DestroyMenu(menu);
        return selected?std::optional<std::size_t>(selected-1):std::nullopt;
    }
    std::wstring pickFile(bool create,const std::wstring& description,const std::wstring& suffix,const std::wstring& name,const fs::path& initialFolder={}){
        IFileDialog* dialog=nullptr;
        const auto& clsid=create?CLSID_FileSaveDialog:CLSID_FileOpenDialog;
        if(FAILED(CoCreateInstance(clsid,nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&dialog))))throw std::runtime_error("Windows 파일 선택 창을 열 수 없어요.");
        const auto filter=suffix.empty()?std::wstring(L"*.*"):L"*"+suffix;
        const COMDLG_FILTERSPEC type{description.c_str(),filter.c_str()};
        dialog->SetFileTypes(1,&type);
        if(!suffix.empty())dialog->SetDefaultExtension(suffix.c_str()+1);
        if(create)dialog->SetFileName(name.c_str());
        if(!initialFolder.empty()){
            IShellItem* initial=nullptr;
            if(SUCCEEDED(SHCreateItemFromParsingName(initialFolder.c_str(),nullptr,IID_PPV_ARGS(&initial)))){dialog->SetFolder(initial);initial->Release();}
        }
        std::wstring result;
        if(SUCCEEDED(dialog->Show(window))){
            IShellItem* item=nullptr;
            if(SUCCEEDED(dialog->GetResult(&item))){
                PWSTR path=nullptr;
                if(SUCCEEDED(item->GetDisplayName(SIGDN_FILESYSPATH,&path))){result=path;CoTaskMemFree(path);}
                item->Release();
            }
        }
        dialog->Release();return result;
    }
    std::string chooseTimelineAsset(const std::string& type){
        const bool sequence=type=="shot"||type=="subsequence";
        const auto name=pickFile(false,sequence?L"하위 시퀀스":type=="audio"?L"오디오 클립":L"애니메이션 클립",sequence?L".hbsequence.json":L"",L"",projectRoot/L"Assets");
        if(name.empty())return {};
        std::error_code error;
        const auto relative=fs::relative(fs::path(name),projectRoot,error);
        if(error||relative.empty()||*relative.begin()!=L"Assets")throw std::runtime_error("프로젝트의 Assets 폴더에서 클립을 고르세요.");
        return utf8(relative.generic_wstring());
    }
    std::string chooseProjectAsset(const wchar_t* description,const wchar_t* extension){
        const auto selected=pickFile(false,description,extension,L"",projectRoot/L"Assets");
        if(selected.empty())return {};
        const auto relative=fs::relative(fs::path(selected),projectRoot);
        if(relative.empty()||*relative.begin()!=L"Assets")throw std::runtime_error("프로젝트의 에셋을 선택하세요.");
        return utf8(relative.generic_wstring());
    }
    void openProject(Json project){
        projectTitle=wide(project.at("name"));updateWindowTitle();
        projectFile=fs::path(wide(project.at("file")));
        projectRoot=projectFile.parent_path();
        for(auto& [key,bitmap]:thumbnails)if(bitmap)DeleteObject(bitmap);thumbnails.clear();
        folderHistory.clear();folderPosition=0;navigateFolder("Assets");
        startupScenePath=project.at("startupScene").get<std::string>();
        showDocument(request("document.open",{{"path",project.at("startupScene")}}));
        refreshRecent();
        PostMessageW(window,WM_APP+46,0,0);
    }
    void saveCurrent(){
        if(!document.contains("path"))return;
        captureSource();showDocument(request("document.save",{{"expectedRevision",document.at("revision")}}));
        statusText(L"저장했어요.");
    }
    // Switch to a tab and close it like Ctrl+W; false when it is still open (the user cancelled the save prompt).
    bool closeTabPath(const std::string& path){
        if(document.value("path",std::string())!=path){captureSource();showDocument(request("document.open",{{"path",path}}));}
        perform(CloseDocument);
        for(const auto& tab:document.value("tabs",Json::array()))if(tab.value("path",std::string())==path)return false;
        return true;
    }
    bool confirmClose(){
        if(!sourceChanged&&!document.value("dirty",false))return true;
        const int choice=MessageBoxW(window,L"현재 문서의 변경 사항을 저장할까요?",L"HBEngine",MB_YESNOCANCEL|MB_ICONWARNING);
        if(choice==IDYES){saveCurrent();return true;}
        return choice==IDNO;
    }
    bool confirmWorkspace(){
        if(!confirmClose())return false;
        const auto active=document.value("path",std::string());
        for(const auto& tab:document.value("tabs",Json::array())){
            if(tab.at("path")==active||!tab.at("dirty").get<bool>())continue;
            return MessageBoxW(window,L"다른 문서에 저장하지 않은 변경 사항이 있어요. 버릴까요?",L"HBEngine",MB_YESNO|MB_ICONWARNING)==IDYES;
        }
        return true;
    }
    void startPlay(const fs::path& reportFile={},const std::wstring& recording={},const std::string& preset="transform",bool allActors=false,const std::wstring& audio={}){
        if(projectFile.empty()||playProcess)return;
        captureSource();
        if(std::any_of(documentWindows.begin(),documentWindows.end(),[](const auto& pane){return pane.second.draft;}))
            throw std::runtime_error("플레이 전에 독립 창에서 편집한 문서를 저장하세요.");
        for(const auto& tab:document.value("tabs",Json::array()))
            if(tab.value("dirty",false))throw std::runtime_error("플레이 전에 수정한 문서를 저장하세요.");
        if(!fs::is_regular_file(playLauncher))throw std::runtime_error("네이티브 플레이 실행 파일을 찾을 수 없어요.");
        const auto root=playRuntimeRoot.empty()?playLauncher.parent_path():playRuntimeRoot;
        auto args=quote(playLauncher.wstring())+L" --package "+quote(root.wstring())+L" --editor-project "+quote(projectFile.wstring())+L" --editor-profile "+quote(editorProfile.wstring())+
            L" --editor-owner "+std::to_wstring(reinterpret_cast<std::uintptr_t>(window));
        if(sceneOpen()&&!prefabMode())args+=L" --editor-scene "+quote(wide(document.at("path")));
        if(!playSpawn.empty())args+=L" --editor-spawn "+quote(wide(std::exchange(playSpawn,std::string())));
        if(!playSimulate.empty())args+=L" --editor-simulate "+quote(wide(std::exchange(playSimulate,std::string())));
        if(playSize!="1280x720")args+=L" --editor-size "+wide(playSize);
        const auto base=args;const auto rendezvous=editorProfile/L"Sessions"/(L"players-"+std::to_wstring(GetCurrentProcessId())+L"-"+std::to_wstring(GetTickCount64())+L".json");
        const auto netArgs=[&](int index){return L" --editor-net "+quote(std::to_wstring(index)+L","+std::to_wstring(playPlayers)+L","+rendezvous.wstring());};
        if(playPlayers>1){fs::create_directories(rendezvous.parent_path());args+=netArgs(0);}
        fs::path recordingFile;
        if(!recording.empty()){
            if(!sceneOpen()||(!allActors&&sceneSelection.empty()))throw std::runtime_error("장면에서 녹화할 오브젝트를 선택하세요.");
            recordingFile=editorProfile/L"Sessions"/(L"take-"+std::to_wstring(GetCurrentProcessId())+L"-"+std::to_wstring(GetTickCount64())+L".json");
            const Json targets=allActors?Json(nullptr):Json::array({sceneSelection});
            args+=L" --editor-take-output "+quote(recordingFile.wstring())+L" --editor-take-name "+quote(recording)
                +L" --editor-take-target "+quote(wide(targets.dump()))+L" --editor-take-preset "+quote(wide(preset));
        }
        fs::path capturedAudio;
        if(!audio.empty()){
            capturedAudio=editorProfile/L"Sessions"/(L"mix-"+std::to_wstring(GetCurrentProcessId())+L"-"+std::to_wstring(GetTickCount64())+L".wav");
            args+=L" --editor-audio-output "+quote(capturedAudio.wstring());
        }
        if(!reportFile.empty())args+=L" --hidden --silent --frames "+std::to_wstring(audio.empty()?4:16)+L" --report "+quote(reportFile.wstring());
        STARTUPINFOW startup{sizeof(startup)};PROCESS_INFORMATION child{};
        HANDLE ownership=CreateJobObjectW(nullptr,nullptr);JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};
        limits.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if(!ownership||!SetInformationJobObject(ownership,JobObjectExtendedLimitInformation,&limits,sizeof(limits))
            ||!CreateProcessW(playLauncher.c_str(),args.data(),nullptr,nullptr,FALSE,CREATE_SUSPENDED,nullptr,root.c_str(),&startup,&child)){
            if(ownership)CloseHandle(ownership);
            throw std::runtime_error("편집기 플레이를 시작하지 못했어요.");
        }
        if(!AssignProcessToJobObject(ownership,child.hProcess)||ResumeThread(child.hThread)==DWORD(-1)){
            TerminateProcess(child.hProcess,1);CloseHandle(child.hThread);CloseHandle(child.hProcess);CloseHandle(ownership);
            throw std::runtime_error("편집기 플레이 프로세스를 관리할 수 없어요.");
        }
        CloseHandle(child.hThread);playJob=ownership;playProcess=child.hProcess;playPid=child.dwProcessId;stopPlayRequested=false;playPaused=false;playLogOffset=0;playBreaks=0;playDebug=nullptr;atBreakpoint=false;
        startPeers(root,base,netArgs,!reportFile.empty());
        takeOutput=std::move(recordingFile);takeName=recording;
        if(!audio.empty()){audioOutput=std::move(capturedAudio);audioProject=projectFile;audioName=audio;}
        SetTimer(window,6,150,nullptr);statusText(L"플레이를 시작했어요.");
    }
    // The other players of a play with several players: same project and scene, joined to the first window.
    template<class NetArgs> void startPeers(const fs::path& root,const std::wstring& base,const NetArgs& netArgs,bool hiddenRun){
        if(peerJob){CloseHandle(peerJob);peerJob=nullptr;}
        peerCount=0;if(playPlayers<2)return;
        peerJob=CreateJobObjectW(nullptr,nullptr);JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};limits.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if(!peerJob||!SetInformationJobObject(peerJob,JobObjectExtendedLimitInformation,&limits,sizeof(limits))){appendLog("다른 플레이어 창을 시작하지 못했어요.",2);return;}
        for(int i=1;i<playPlayers;++i){
            auto args=base+netArgs(i)+(hiddenRun?L" --hidden --silent":L"");STARTUPINFOW startup{sizeof(startup)};PROCESS_INFORMATION peer{};
            if(!CreateProcessW(playLauncher.c_str(),args.data(),nullptr,nullptr,FALSE,CREATE_SUSPENDED,nullptr,root.c_str(),&startup,&peer)){appendLog("다른 플레이어 창을 시작하지 못했어요.",2);continue;}
            if(AssignProcessToJobObject(peerJob,peer.hProcess)&&ResumeThread(peer.hThread)!=DWORD(-1))++peerCount;else TerminateProcess(peer.hProcess,1);
            CloseHandle(peer.hThread);CloseHandle(peer.hProcess);
        }
    }
    void finishTake(){
        if(takeOutput.empty())return;
        const auto output=std::exchange(takeOutput,fs::path{});
        if(!fs::is_regular_file(output))throw std::runtime_error("녹화된 시퀀스가 없어요.");
        captureSource();
        const auto data=Json::parse(read(output));
        showDocument(request("timeline.importTake",{{"name",utf8(takeName)},{"data",data}}));
        DeleteFileW(output.c_str());refreshFiles();statusText(L"녹화한 시퀀스를 저장했어요.");
    }
    void finishAudioCapture(){
        if(audioOutput.empty())return;
        if(!fs::is_regular_file(audioOutput)){audioOutput.clear();throw std::runtime_error("녹음된 게임 믹스가 없어요.");}
        if(projectFile!=audioProject)throw std::runtime_error("녹음을 시작한 프로젝트에서 WAV를 저장하세요.");
        const auto result=request("audio.importCapture",{{"name",utf8(audioName)},{"file",utf8(audioOutput.wstring())}});
        DeleteFileW(audioOutput.c_str());audioOutput.clear();
        refreshFiles();statusText((L"게임 믹스 저장 · "+wide(result.at("path"))).c_str());
    }
    // mode: 0 continue, 1 step into, 2 step over, 3 step out.
    void continuePlay(int mode){
        if(!playProcess||!atBreakpoint)return;
        atBreakpoint=false;graph.debugAt({},{});
        struct Target{DWORD pid;int mode;} target{playPid,mode};
        EnumWindows([](HWND candidate,LPARAM value)->BOOL{
            const auto& target=*reinterpret_cast<Target*>(value);
            DWORD pid=0;GetWindowThreadProcessId(candidate,&pid);
            wchar_t name[64]{};GetClassNameW(candidate,name,64);
            if(pid!=target.pid||std::wstring_view(name)!=L"HBEngine.NativeGame")return TRUE;
            PostMessageW(candidate,WM_APP+42,target.mode,0);return FALSE;
        },reinterpret_cast<LPARAM>(&target));
    }
    void inspectPlay(bool showValues){
        if(!atBreakpoint||!playDebug.is_object())return;
        const auto file=playDebug.value("file",std::string());
        const auto node=playDebug.value("node",std::string());
        if(!file.empty()&&!node.empty()){
            captureSource();
            showDocument(request("document.open",{{"path",file}}));
            if(document.value("kind",std::string())=="blueprint"){
                const auto shown=playDebug.value("view",std::string("event"));
                if(view!=shown){view=shown;graph.resetView();}
                graphSelection.clear();refreshGraph();layout();graph.focusNode(node);
                auto name=playDebug.value("shown",playDebug.value("actor",std::string()));for(const auto& row:playDebug.value("instances",Json::array()))if(row.at("id")==name){name=row.at("name");break;}
                std::vector<std::wstring> lines{wide(playDebug.value("title",std::string()))+L" · "+wide(name)};
                for(const auto& row:playDebug.value("stack",Json::array()))lines.push_back(L"→ "+wide(row));
                for(const auto* group:{"pins","watched","variables"})for(const auto& row:playDebug.value(group,Json::array()))if(lines.size()<24)lines.push_back(wide(row.at("title"))+L" = "+wide(row.at("value")));
                graph.debugAt(node,std::move(lines));
            }
        }
        if(showValues){
            auto body=wide(playDebug.value("title",std::string()))+L" · "+wide(playDebug.value("actor",std::string()));
            for(const auto& row:playDebug.value("stack",Json::array()))body+=L"\n→ "+wide(row);
            for(const auto& [group,title]:std::array<std::pair<const char*,const wchar_t*>,3>{{{"pins",L"입력 핀"},{"watched",L"관찰 핀"},{"variables",L"블루프린트 변수"}}}){
                const auto rows=playDebug.value(group,Json::array());
                if(rows.empty())continue;
                body+=L"\n\n";body+=title;
                for(const auto& row:rows)body+=L"\n"+wide(row.at("title"))+L" = "+wide(row.at("value"));
            }
            if(body.size()>7000){body.resize(7000);body+=L"\n…";}
            MessageBoxW(window,body.c_str(),L"블루프린트 중단점",MB_OK|MB_ICONINFORMATION);
        }
    }
    void readPlayBreakpoint(){
        const auto snapshot=editorProfile/L"Sessions"/(L"debug-"+std::to_wstring(playPid)+L".json");
        playDebug=nullptr;
        std::error_code error;
        const auto size=fs::file_size(snapshot,error);
        if(!error&&size<=128*1024){
            try{playDebug=Json::parse(read(snapshot));}catch(const Json::exception&){}
            DeleteFileW(snapshot.c_str());
        }
    }
    // Objects sharing the paused blueprint: only the chosen one stops at breakpoints, and its variables are shown.
    void chooseDebugObject(const std::wstring& probe={}){
        const auto rows=playDebug.is_object()?playDebug.value("instances",Json::array()):Json::array();
        if(!playProcess||rows.empty())throw std::runtime_error("중단점에서 멈춘 뒤 디버그할 오브젝트를 고르세요.");
        SearchDialog input{L"디버그할 오브젝트",instance,{L"모든 오브젝트"},{L""},probe};
        for(const auto& row:rows){input.labels.push_back(wide(row.at("name"))+(row.at("id")==playDebug.value("target",std::string())?L" · 선택됨":L""));input.keys.push_back(wide(row.at("id")));}
        showSearch(input,window);if(!input.result)return;
        postToGame(WM_APP+48,WPARAM(*input.result));statusText((L"디버그할 오브젝트 · "+input.labels.at(*input.result)).c_str());
    }
    // Pause / frame step: the game keeps presenting the last frame while its simulation is held.
    void postToGame(UINT message,WPARAM value){
        struct Target{DWORD pid;UINT message;WPARAM value;} target{playPid,message,value};
        EnumWindows([](HWND candidate,LPARAM data)->BOOL{const auto& t=*reinterpret_cast<Target*>(data);DWORD pid=0;GetWindowThreadProcessId(candidate,&pid);wchar_t name[64]{};GetClassNameW(candidate,name,64);if(pid!=t.pid||std::wstring_view(name)!=L"HBEngine.NativeGame")return TRUE;PostMessageW(candidate,t.message,t.value,0);return FALSE;},reinterpret_cast<LPARAM>(&target));
    }
    void stopPlay(){
        if(!playProcess||WaitForSingleObject(playProcess,0)!=WAIT_TIMEOUT)return;
        stopPlayRequested=true;
        EnumWindows([](HWND candidate,LPARAM value)->BOOL{
            DWORD pid=0;GetWindowThreadProcessId(candidate,&pid);
            if(pid!=DWORD(value))return TRUE;
            wchar_t name[64]{};GetClassNameW(candidate,name,64);
            if(std::wstring_view(name)!=L"HBEngine.NativeGame")return TRUE;
            PostMessageW(candidate,WM_CLOSE,0,0);return FALSE;
        },LPARAM(playPid));
    }
    // Acceptance: pick the second object, then step over, into and out with the real shortcuts.
    std::vector<std::string> debugPath;bool debugHighlight=true;
    void debugSmokeStep(){
        if(!playDebug.is_object()||!atBreakpoint)return;
        const auto key=[&](bool shift,UINT code){BYTE keep[256]{},state[256]{};GetKeyboardState(keep);if(shift)state[VK_SHIFT]=0x80;SetKeyboardState(state);MSG m{window,WM_KEYDOWN,code,0};const bool hit=TranslateAcceleratorW(window,accelerator,&m)!=0;SetKeyboardState(keep);if(!hit)throw std::runtime_error("Native debugger shortcut failed");};
        if(playBreaks==1&&!playDebug.value("refreshed",false)){debugPath.clear();debugHighlight=true;chooseDebugObject(L"debug-other");return;}
        debugPath.push_back(playDebug.value("shown",std::string())+":"+playDebug.value("title",std::string())+":"+std::to_string(playDebug.value("stack",Json::array()).size()));
        debugHighlight=debugHighlight&&graph.debugShown().first==playDebug.at("node")&&graph.debugShown().second>1;
        if(playBreaks==2)key(false,VK_F10);else if(playBreaks==3)key(false,VK_F11);else if(playBreaks==4)key(true,VK_F11);else continuePlay(0);
    }
    void waitForPlaySmoke(){
        const auto deadline=GetTickCount64()+120000;
        profileSeen=false;
        while(WaitForSingleObject(playProcess,0)==WAIT_TIMEOUT&&GetTickCount64()<deadline){
            if(!profileSeen){std::error_code error;profileSeen=fs::exists(editorProfile/L"Sessions"/(L"profile-"+std::to_wstring(playPid)+L".json"),error);}
            MSG message{};
            while(PeekMessageW(&message,nullptr,WM_PAINT,WM_PAINT,PM_REMOVE))DispatchMessageW(&message);
            while(PeekMessageW(&message,window,WM_APP+43,WM_APP+43,PM_REMOVE)){DispatchMessageW(&message);debugSmokeStep();}
            Sleep(20);
        }
        DWORD code=STILL_ACTIVE;
        GetExitCodeProcess(playProcess,&code);
        if(code==STILL_ACTIVE){stopPlay();throw std::runtime_error("Native editor play timeout");}
        readPlayLog();{const auto stale=editorProfile/L"Sessions"/(L"profile-"+std::to_wstring(playPid)+L".json");DeleteFileW(stale.c_str());}CloseHandle(playProcess);playProcess=nullptr;playPaused=false;playPid=0;CloseHandle(playJob);playJob=nullptr;KillTimer(window,6);
        if(code)throw std::runtime_error("Native editor play failed");
    }
    static void placeSavedWindow(HWND owner,const Json& value,int minWidth,int minHeight){
        const auto r=value.get<std::array<int,4>>();
        const LONG x=std::clamp(r[0],-100000,100000),y=std::clamp(r[1],-100000,100000);
        RECT area{x,y,x+std::clamp(r[2],minWidth,10000),y+std::clamp(r[3],minHeight,10000)};
        if(MonitorFromRect(&area,MONITOR_DEFAULTTONULL))SetWindowPos(owner,nullptr,area.left,area.top,area.right-area.left,area.bottom-area.top,SWP_NOZORDER|SWP_NOACTIVATE);
    }
    Json documentWindowLayout()const{
        Json panes=Json::array();
        for(const auto& [owner,item]:documentWindows){
            WINDOWPLACEMENT placement{sizeof(placement)};
            if(!GetWindowPlacement(owner,&placement))continue;
            const auto& r=placement.rcNormalPosition;
            panes.push_back({{"path",item.doc.at("path")},{"view",item.view},{"source",item.source},{"assetPath",item.assetPath},{"split",owner==splitDocument||owner==lowerSplitDocument},{"below",owner==lowerSplitDocument||owner==splitDocument&&splitBelow},{"lower",owner==lowerSplitDocument},{"cameraId",item.cameraId},{"cameraOutputs",item.cameraOutputs},{"direction",item.cameraDirection},{"window",{r.left,r.top,r.right-r.left,r.bottom-r.top}}});
        }
        return panes;
    }
    void saveLayout(Json panes=Json::array()){
        WINDOWPLACEMENT placement{sizeof(placement)};
        if(!GetWindowPlacement(window,&placement))return;
        const auto& r=placement.rcNormalPosition;
        const Json saved={{"browse",browsePercent},{"inspector",inspectorPercent},{"splitPercent",splitPercent},{"lowerSplitPercent",lowerSplitPercent},{"window",{r.left,r.top,r.right-r.left,r.bottom-r.top}},{"maximized",placement.showCmd==SW_SHOWMAXIMIZED},{"uiScale",userScale},{"dock",{{"slots",dockSlots},{"active",dockActive},{"left",dockLeft},{"right",dockRight},{"bottom",dockBottom}}},{"snap",{{"on",snapOn},{"grid",snapGrid},{"angle",snapAngle},{"scale",snapScale}}},{"console",consoleVisible},{"openLast",openLast},{"cameraSpeed",cameraSpeed},{"autosaveSeconds",autosaveSeconds},{"playSize",playSize},{"playPlayers",playPlayers},{"favoriteFolders",favoriteFolders},{"lightTheme",lightThemeSaved},{"language",languageSaved},{"cameraFov",cameraFov},{"cameraNear",cameraNear},{"cameraFar",cameraFar},{"browserSort",browserSort},{"tileScale",tileScale},{"browserTiles",browserTiles},{"contentDetached",contentWindow!=nullptr},{"project",utf8(projectFile.wstring())},{"documents",std::move(panes)}};
        auto temp=layoutFile;temp+=L"."+std::to_wstring(GetCurrentProcessId())+L".tmp";
        write(temp,saved.dump());
        if(!MoveFileExW(temp.c_str(),layoutFile.c_str(),MOVEFILE_REPLACE_EXISTING|MOVEFILE_WRITE_THROUGH))DeleteFileW(temp.c_str());
    }
    // Named layouts (Unreal "Save Layout As" / Unity layouts): copies of the layout file under UserData/Layouts.
    fs::path layoutsFolder()const{return layoutFile.parent_path()/L"Layouts";}
    void saveNamedLayout(const std::wstring& name){
        if(name.empty()||name.size()>40||name.find_first_of(L"\\/:*?\"<>|")!=std::wstring::npos||name.find_first_not_of(L" .")==std::wstring::npos)throw std::runtime_error("레이아웃 이름을 확인하세요.");
        saveLayout();fs::create_directories(layoutsFolder());fs::copy_file(layoutFile,layoutsFolder()/(name+L".json"),fs::copy_options::overwrite_existing);
    }
    void loadNamedLayout(const fs::path& file){
        if(!fs::is_regular_file(file))throw std::runtime_error("레이아웃 파일이 없어요.");
        fs::copy_file(file,layoutFile,fs::copy_options::overwrite_existing);restoreLayout();applyScale();
        if(!acceptance)ShowWindow(window,layoutMaximized?SW_SHOWMAXIMIZED:SW_SHOWNORMAL);
        layout();refreshChrome();
    }
    std::vector<fs::path> namedLayouts()const{
        std::vector<fs::path> files;std::error_code error;
        for(const auto& entry:fs::directory_iterator(layoutsFolder(),error))if(entry.path().extension()==L".json")files.push_back(entry.path());
        std::sort(files.begin(),files.end());return files;
    }
    void restoreLayout(){
        if(!fs::is_regular_file(layoutFile))return;
        const auto data=Json::parse(read(layoutFile),nullptr,false);
        if(!data.is_object())return;
        try{
            browsePercent=std::clamp(data.value("browse",24u),18u,40u);
            inspectorPercent=std::clamp(data.value("inspector",25u),18u,42u);
            splitPercent=std::clamp(data.value("splitPercent",43u),25u,75u);
            lowerSplitPercent=std::clamp(data.value("lowerSplitPercent",43u),25u,75u);
            layoutMaximized=data.value("maximized",false);
            userScale=std::clamp(data.value("uiScale",0.0),0.0,3.0);if(userScale>0&&userScale<1)userScale=0;
            if(data.contains("dock")){
                // Accept only an arrangement that holds each of the four panels exactly once.
                const auto& d=data.at("dock");std::map<std::string,std::vector<std::string>> slots;std::multiset<std::string> seen;
                for(const char* slot:{"left","right","bottom"})for(const auto& p:d.at("slots").value(slot,Json::array()))if(p.is_string()){slots[slot].push_back(p.get<std::string>());seen.insert(p.get<std::string>());}
                // Layouts saved before the history panel existed get it in the bottom area.
                if(seen==std::multiset<std::string>{"content","details","log","outliner"}){slots["bottom"].push_back("history");seen.insert("history");}
                if(seen==std::multiset<std::string>{"content","details","history","log","outliner"}){slots["bottom"].push_back("profiler");seen.insert("profiler");}
                if(seen==std::multiset<std::string>{"content","details","history","log","outliner","profiler"}){slots["bottom"].push_back("source");seen.insert("source");}
                if(seen==std::multiset<std::string>{"content","details","history","log","outliner","profiler","source"}){dockSlots=slots;for(const char* slot:{"left","right","bottom"})if(d.at("active").contains(slot))dockActive[slot]=d.at("active").at(slot).get<std::string>();}
                dockLeft=std::max(0,d.value("left",0));dockRight=std::max(0,d.value("right",0));dockBottom=std::max(0,d.value("bottom",0));
            }
            if(data.contains("snap")){const auto& s=data.at("snap");snapOn=s.value("on",false);snapGrid=std::clamp(s.value("grid",.5),.01,100.0);snapAngle=std::clamp(s.value("angle",15.0),1.0,180.0);snapScale=std::clamp(s.value("scale",.25),.01,10.0);}updateSnapMenu();
            consoleVisible=data.value("console",false);openLast=data.value("openLast",true);
            cameraSpeed=std::clamp(data.value("cameraSpeed",10),1,speedLevels);{const int s=data.value("autosaveSeconds",30);autosaveSeconds=s==60||s==300||s==0?s:30;applyAutosave();}{const auto size=data.value("playSize",std::string("1280x720"));playSize=size=="1920x1080"||size=="960x540"||size=="640x360"?size:"1280x720";playPlayers=std::clamp(data.value("playPlayers",1),1,4);}try{favoriteFolders=data.value("favoriteFolders",std::map<std::string,std::vector<std::string>>());}catch(...){favoriteFolders.clear();}cameraFov=std::clamp(data.value("cameraFov",60.0),5.0,170.0);cameraNear=std::clamp(data.value("cameraNear",.05),.001,100.0);cameraFar=std::clamp(data.value("cameraFar",100000.0),cameraNear*2,1e7);browserSort=std::clamp(data.value("browserSort",0),0,3);tileScale=std::clamp(data.value("tileScale",1.0),.75,2.0);updateBrowserViewMenu();setBrowserTiles(data.value("browserTiles",true));
            contentDetachedOnStart=data.value("contentDetached",false);
            if(data.contains("window"))placeSavedWindow(window,data.at("window"),720,480);
        }catch(const Json::exception&){browsePercent=24;inspectorPercent=25;splitPercent=lowerSplitPercent=43;}
        applyScale();
    }
    void restoreDocumentWindows(){
        if(projectFile.empty()||!fs::is_regular_file(layoutFile))return;
        const auto saved=Json::parse(read(layoutFile),nullptr,false);
        if(!saved.is_object()||saved.value("project",std::string())!=utf8(projectFile.wstring()))return;
        for(const auto& pane:saved.value("documents",Json::array())){
            try{
                auto opened=request("document.load",{{"path",pane.at("path")}});
                document["tabs"]=opened.at("tabs");refreshTabs();
                openDocumentWindow(std::move(opened),pane);
            }catch(const std::exception& error){statusText(wide(std::string(error.what())).c_str());}
        }
    }
    void recoverAssets(){
        if(projectRoot.empty())return;
        const auto pending=request("project.recovery").at("pending");
        if(pending.empty()){SetWindowTextW(status,L"복구할 저장 충돌이 없어요.");return;}
        HMENU menu=CreatePopupMenu();
        for(std::size_t i=0;i<pending.size();++i)AppendMenuW(menu,MF_STRING,i+1,wide(pending.at(i).at("label")).c_str());
        POINT at{};GetCursorPos(&at);
        const auto selected=TrackPopupMenu(hb::editor_english::translateMenu(menu),TPM_RETURNCMD|TPM_NONOTIFY,at.x,at.y,0,window,nullptr);
        DestroyMenu(menu);
        if(!selected)return;
        const auto transaction=pending.at(selected-1).at("id");
        auto result=request("project.recovery",{{"transaction",transaction}});
        const auto revision=result.at("revision");
        Json choices=Json::object();
        for(;;){
            for(const auto& row:result.at("rows"))choices[row.at("path").get<std::string>()]="disk";
            if(result.at("nextOffset").is_null())break;
            result=request("project.recovery",{{"transaction",transaction},{"offset",result.at("nextOffset")}});
            if(result.at("revision")!=revision)throw std::runtime_error("복구 대상이 변경됐어요. 다시 열어 주세요.");
        }
        const Json input={{"transaction",transaction},{"expectedRevision",revision},{"choices",choices}};
        auto preview=input;preview["dryRun"]=true;
        if(!request("project.recover",preview).value("valid",false))throw std::runtime_error("복구할 파일을 확인하세요.");
        const auto message=std::to_wstring(choices.size())+L"개 파일의 현재 디스크 내용을 보존하고 복구 기록을 정리할까요?";
        if(MessageBoxW(window,message.c_str(),L"저장 충돌 복구",MB_YESNO|MB_ICONWARNING)!=IDYES)return;
        request("project.recover",input);refreshFiles();SetWindowTextW(status,L"현재 디스크 내용을 보존했어요.");
    }
    void attachDocument(HWND owner){
        for(HWND child:{source,palette,views}){ShowWindow(child,SW_HIDE);SetParent(child,owner);}
        graph.reparent(owner);form.reparent(owner);hierarchy.reparent(owner);assetCanvas.reparent(owner);layout();
    }
    void attachBrowser(HWND owner){
        for(HWND child:{files,search,folderBack,folderForward,folderPath,folderTree,assetType,assetRecursive,assetTiles}){
            ShowWindow(child,SW_HIDE);
            if(!SetParent(child,owner))throw std::runtime_error("콘텐츠 브라우저 창을 이동하지 못했어요.");
            ShowWindow(child,SW_SHOWNOACTIVATE);
        }
        layout();
    }
    Json editBuildProfile(const Json& profile,const Json& effective){
        struct Field {
            const char* key;
            const wchar_t* label;
            int limit=0;
            bool number=false;
            std::vector<std::wstring> labels={};
            std::vector<Json> options={};
        };
        const std::vector<std::wstring> groups={L"이름·화면 크기",L"대상·실행기",L"프레임 설정",L"키오스크",L"모바일",L"Windows 서명",L"패키징할 장면"};
        const auto group=chooseMenu(groups);
        if(!group)return Json::object();
        if(*group==6)return editBuildScenes(profile.at("scenes"));
        const std::vector<std::wstring> toggle={L"사용",L"사용 안 함"};
        const std::vector<Json> toggleValues={true,false};
        const std::vector<std::vector<Field>> fields={
            {{"name",L"프로필 이름",80},{"productName",L"게임 이름",80},{"windowsVersion",L"게임 버전 (예: 1.2.0)",20},{"windowsIcon",L"Windows 아이콘 (Assets/….ico, 비우면 기본)",240},{"splash",L"스플래시 이미지 (Assets/….png, 비우면 없음)",240},{"width",L"화면 너비",5,true},{"height",L"화면 높이",5,true}},
            {{"target",L"대상 플랫폼",0,false,{L"Windows x64",L"웹",L"Android",L"iOS",L"Linux x64",L"macOS",L"Linux 전용 서버"},{"windows-x64","web","android","ios","linux-x64","macos","linux-server"}},
             {"configuration",L"빌드 구성",0,false,{L"개발",L"배포"},{"development","release"}},
             {"nativeGraphicsAPI",L"Windows 그래픽 API",0,false,{L"자동 · DirectX 12 우선",L"DirectX 12",L"DirectX 12 · 11On12",L"DirectX 11"},{"auto","d3d12","d3d12-11on12","d3d11"}}},
            {{"targetFrameRate",L"목표 FPS (15–240)",3,true},{"framePacing",L"프레임 표시 방식",0,false,{L"고정 목표 FPS",L"화면 주사율 동기화",L"제한 없음 · Windows 네이티브"},{"fixed","display","uncapped"}}},
            {{"enabled",L"키오스크 모드",0,false,toggle,toggleValues},{"fullscreen",L"전체 화면",0,false,toggle,toggleValues},
             {"hideCursor",L"커서 숨기기",0,false,toggle,toggleValues},{"preventMinimize",L"최소화 막기",0,false,toggle,toggleValues},
             {"idleResetSeconds",L"재시작 대기 시간 (초, 0은 사용 안 함)",5,true}},
            {{"applicationId",L"앱 식별자",200},{"versionCode",L"버전 코드",10,true},{"versionName",L"버전 이름",80},
             {"orientation",L"화면 방향",0,false,{L"가로",L"세로",L"자동"},{"landscape","portrait","auto"}},{"minSdk",L"Android 최소 SDK",2,true},
             {"abis",L"Android CPU",0,false,{L"ARM64",L"x86-64",L"ARM64 및 x86-64"},{Json::array({"arm64-v8a"}),Json::array({"x86_64"}),Json::array({"arm64-v8a","x86_64"})}},
             {"format",L"Android 출력 형식",0,false,{L"APK",L"AAB"},{"apk","aab"}},{"signingRef",L"서명 프로필 ID",40}},
            {{"certificateThumbprint",L"인증서 지문 (16진수 40자)",40},{"timestampServer",L"타임스탬프 서버 URL",512}}
        };
        const std::array<std::string,6> sections={"","","","kiosk","mobile","windowsSigning"};
        const auto& section=sections.at(*group);
        const auto& choices=fields.at(*group);
        std::vector<std::wstring> labels;
        for(const auto& field:choices)labels.push_back(field.label);
        const bool clearable=*group==4||*group==5;
        if(clearable)labels.push_back(*group==4?L"서명 프로필 제거":L"서명 설정 제거");
        const auto choice=chooseMenu(labels);if(!choice)return Json::object();
        Json values=section.empty()?effective:effective.value(section,profile.value(section,Json::object()));
        if(clearable&&*choice==choices.size()){
            if(*group==4)values.erase("signingRef");else values=Json::object();
            return {{section,values}};
        }
        const auto& field=choices.at(*choice);
        const auto previous=values.value(field.key,profile.value(field.key,Json()));
        Json next;
        if(field.options.empty()){
            const auto current=previous.is_string()?wide(previous.get<std::string>()):previous.is_null()?std::wstring():wide(previous.dump());
            const auto input=inputName(field.label,current,field.limit);
            if(input.empty())return Json::object();
            next=field.number?Json::parse(utf8(input)):Json(utf8(input));
        }else{
            auto marked=field.labels;
            if(std::string(field.key)=="framePacing"&&effective.value("target",std::string("windows-x64"))!="windows-x64")marked.pop_back();
            for(std::size_t i=0;i<marked.size();++i)if(field.options.at(i)==previous)marked.at(i)=L"● "+marked.at(i);
            const auto option=chooseMenu(marked);if(!option)return Json::object();
            next=field.options.at(*option);
        }
        if(section.empty()){
            Json changes={{field.key,next}};
            if(effective.value("framePacing",std::string())=="uncapped"){
                const auto key=std::string(field.key);
                if(key=="target"&&next!="windows-x64")changes["framePacing"]=next=="android"||next=="ios"?"display":"fixed";
            }
            return changes;
        }
        values[field.key]=next;
        return {{section,values}};
    }
    Json editBuildScenes(Json scenes){
        const auto action=chooseMenu({L"장면 추가",L"포함 여부 바꾸기",L"시작 장면으로 이동",L"장면 제거"});if(!action)return Json::object();
        std::vector<std::wstring> labels;
        if(*action==0){
            const auto assets=request("content.list",{{"folder","Assets"},{"type","scene"},{"recursive",true}});
            std::vector<std::string> paths;
            for(const auto& asset:assets.at("entries")){
                if(asset.at("kind")!="scene")continue;
                const auto path=asset.at("path").get<std::string>();
                if(std::any_of(scenes.begin(),scenes.end(),[&](const Json& row){return row.at("path")==path;}))continue;
                paths.push_back(path);labels.push_back(wide(path));
            }
            const auto choice=chooseMenu(labels);if(!choice)return Json::object();
            scenes.push_back({{"path",paths.at(*choice)},{"enabled",true}});
        }else{
            for(const auto& scene:scenes)labels.push_back((scene.at("enabled").get<bool>()?L"● ":L"○ ")+wide(scene.at("path")));
            const auto choice=chooseMenu(labels);if(!choice)return Json::object();
            auto& scene=scenes.at(*choice);
            if(*action==1)scene["enabled"]=!scene.at("enabled").get<bool>();
            else if(*action==2){scene["enabled"]=true;std::rotate(scenes.begin(),scenes.begin()+*choice,scenes.begin()+*choice+1);}
            else scenes.erase(scenes.begin()+*choice);
        }
        return {{"scenes",scenes}};
    }
    void editModelSubasset(){
        const auto data=Json::parse(document.at("text").get<std::string>());
        const auto type=chooseMenu({L"모든 하위 에셋",L"메시",L"머테리얼",L"애니메이션",L"스킨",L"미연결 메시"});
        if(!type)return;
        const std::vector<std::string> kinds={"","mesh","material","animation","skin","mesh"};
        const auto pick=[&](const Json& rows,const std::string& kind,const wchar_t* title)->std::optional<Json>{
            SearchDialog dialog{title,instance,{},{},{},nullptr,nullptr,{}};
            std::vector<const Json*> items;
            for(const auto& row:rows){
                if(!kind.empty()&&row.at("kind")!=kind)continue;
                dialog.labels.push_back(wide(row.at("name"))+L" · "+wide(row.at("kind")));
                dialog.keys.push_back(wide(row.at("id")));items.push_back(&row);
            }
            if(items.empty())return std::nullopt;
            showSearch(dialog,window);
            return dialog.result?std::optional<Json>(*items.at(*dialog.result)):std::nullopt;
        };
        const auto row=pick(data.value(*type==5?"unresolvedSubassets":"subassets",Json::array()),kinds.at(*type),L"모델 하위 에셋 검색");
        if(!row)return;
        Json params={{"id",row->at("id")},{"expectedRevision",document.at("revision")}};
        if(*type==5){
            const auto target=pick(data.at("subassets"),"mesh",L"연결할 메시 검색");if(!target)return;
            params.update({{"action","remap"},{"target",target->at("id")}});
        }else{
            const auto kind=row->at("kind").get<std::string>();
            if(kind=="material"||kind=="animation"){
                const auto name=inputName(kind=="material"?L"독립 머테리얼 이름":L"독립 클립 이름",kind=="material"?L"M_Extracted":L"SK_Extracted",70);
                if(name.empty())return;
                params["kind"]=kind;params["subasset"]=row->at("id");params["name"]=utf8(name);
                if(kind=="animation"){
                    const auto mode=chooseMenu({L"원본 보간 사용",L"사용자 보간 베이크"});if(!mode)return;
                    params["custom"]=*mode?"bake":"reject";
                    if(*mode){
                        const auto fps=inputName(L"베이크 FPS",L"30",3);if(fps.empty())return;
                        params["fps"]=Json::parse(utf8(fps));
                    }
                    const auto range=chooseMenu({L"클립 전체",L"시간 구간 지정"});if(!range)return;
                    if(*range){
                        const auto start=inputName(L"시작 시간 (초)",L"0",20);if(start.empty())return;
                        const auto end=inputName(L"종료 시간 (초)",L"1",20);if(end.empty())return;
                        params["start"]=Json::parse(utf8(start));params["end"]=Json::parse(utf8(end));
                    }
                }
                const auto created=request("modelimport.extract",params);
                showDocument(request("document.open",{{"path",created.at("path")}}));refreshFiles();return;
            }
            if(kind!="mesh"){statusText(wide(row->at("id")).c_str());return;}
            const auto setting=chooseMenu({L"표시",L"그림자 생성",L"그림자 받기"});if(!setting)return;
            const std::vector<std::string> keys={"visible","castShadow","receiveShadow"};
            const auto& key=keys.at(*setting);
            const auto previous=row->at("overrides").value(key,Json());
            const auto choice=chooseMenu({previous.is_null()?L"● 원본 설정":L"원본 설정",previous==true?L"● 켜기":L"켜기",previous==false?L"● 끄기":L"끄기"});
            if(!choice)return;
            params.update({{"action","override"},{"key",key},{"value",*choice==0?Json():Json(*choice==1)}});
        }
        showDocument(request("modelimport.edit",params));
    }
    std::optional<double> worldNumber(const wchar_t* title,double current){
        const auto value=inputName(title,wide(Json(current).dump()),24);
        if(value.empty())return {};
        const auto number=Json::parse(utf8(value),nullptr,false);
        if(!number.is_number()||!std::isfinite(number.get<double>()))throw std::runtime_error("숫자를 입력하세요.");
        return number.get<double>();
    }
    std::optional<std::array<double,3>> worldVector(const std::array<const wchar_t*,3>& titles,const std::array<double,3>& initial){
        auto values=initial;
        for(std::size_t i=0;i<values.size();++i){
            const auto number=worldNumber(titles[i],initial[i]);if(!number)return {};
            values[i]=*number;
        }
        return values;
    }
    void configureWorld(){
        if(!worldOpen()||sourceMode)return;
        const auto kind=document.at("kind").get<std::string>();
        if(kind!="terrain"&&kind!="foliage")return;
        const auto data=Json::parse(document.at("text").get<std::string>());
        if(kind=="terrain"){
            const auto mode=chooseMenu({L"높이 올리기",L"높이 내리기",L"높이 맞추기",L"평활화",L"레이어 칠하기",L"구멍 뚫기",L"구멍 메우기",L"높이 스탬프"});if(!mode)return;
            const std::array<const char*,8> modes={"raise","lower","flatten","smooth","paint","hole","fillHole","stamp"};
            auto settings=worldBrush;
            settings["mode"]=modes[*mode];
            const auto radius=worldNumber(L"지형 브러시 반경",settings.at("radius"));if(!radius)return;
            const auto strength=worldNumber(L"지형 브러시 강도",settings.at("strength"));if(!strength)return;
            settings["radius"]=*radius;settings["strength"]=*strength;
            if(*mode==2||*mode==7){const auto height=worldNumber(L"높이",settings.at("height"));if(!height)return;settings["height"]=*height;}
            if(*mode==4){
                std::vector<std::wstring> labels;
                for(const auto& layer:data.at("layers"))labels.push_back(wide(layer.at("name")));
                const auto layer=chooseMenu(labels);if(!layer)return;settings["layer"]=*layer;
            }
            if(*radius<=0||*radius>1000000||*strength<0||*strength>10000)throw std::runtime_error("지형 브러시 반경과 강도를 확인하세요.");
            worldBrush=std::move(settings);previewViewport.useBrush(true);
        }else{
            const auto tool=chooseMenu({L"산포 브러시 · Shift로 소거",L"인스턴스 선택"});if(!tool)return;
            if(*tool==0){
                const auto radius=worldNumber(L"폴리지 브러시 반경",foliageBrush.at("radius"));if(!radius)return;
                const auto count=worldNumber(L"한 번에 뿌릴 인스턴스 수",foliageBrush.at("count"));if(!count)return;
                const auto spacing=worldNumber(L"폴리지 최소 간격",foliageBrush.at("minDistance"));if(!spacing)return;
                if(*radius<.001||*radius>1000000||*count<0||*count>1000000||std::floor(*count)!=*count||*spacing<.0001||*spacing>100000)
                    throw std::runtime_error("폴리지 브러시 설정을 확인하세요.");
                foliageBrush={{"radius",*radius},{"count",int(*count)},{"minDistance",*spacing}};
            }
            foliageSelect=*tool==1;previewViewport.useBrush(!foliageSelect);
        }
        previewOpen=true;layout();
    }
    Json meshEditSettings(const char* operation){
        auto vertices=worldVertices;
        Json faces=Json::array();
        for(const auto& [face,ids]:worldFaces){faces.push_back(face);vertices.insert(ids.begin(),ids.end());}
        for(const auto& edge:worldEdges)vertices.insert(edge.begin(),edge.end());
        return {{"operation",operation},{"faces",faces},{"vertices",vertices},{"edges",worldEdges}};
    }
    void startMeshAtlas(){
        if(document.value("kind",std::string())!="mesh"||sourceMode||meshAtlasRunning)return;
        const auto channel=chooseMenu({L"UV0",L"UV1 · 라이트맵"});if(!channel)return;
        const auto resolution=worldNumber(L"아틀라스 해상도",512);if(!resolution)return;
        const auto padding=worldNumber(L"섬 사이 여백 (픽셀)",4);if(!padding)return;
        if(*resolution<32||*resolution>8192||std::floor(*resolution)!=*resolution||*padding<0||
            *padding>*resolution/8||std::floor(*padding)!=*padding)throw std::runtime_error("아틀라스 해상도와 여백을 확인하세요.");
        request("world.meshAtlasStart",{{"settings",{{"channel",*channel},{"resolution",int(*resolution)},{"padding",int(*padding)}}},
            {"expectedRevision",document.at("revision")}});
        meshAtlasRunning=true;SetTimer(window,12,150,nullptr);statusText(L"UV 아틀라스를 만들고 있어요.");beginBusy(MeshAtlasCancel);
    }
    bool pollMeshAtlas(){
        if(!meshAtlasRunning)return true;
        const auto result=request("world.meshAtlasStatus",{{"apply",true}});
        const auto state=result.at("status").get<std::string>();
        if(state=="running"){
            if(result.contains("progress"))statusText((L"UV 아틀라스 · "+wide(result.at("progress").at("value").dump())+L"%").c_str());
            return false;
        }
        meshAtlasRunning=false;
        if(state=="error")throw std::runtime_error(result.at("error").get<std::string>());
        if(state=="done"){
            const auto changed=request("document.read",{{"path",result.at("path")}});
            if(document.at("path")==result.at("path")){
                clearWorldMeshSelection();meshUVCenter=nullptr;showDocument(changed);
            }else{
                syncDocumentWindows(changed,nullptr);
                document["tabs"]=changed.at("tabs");refreshTabs();
            }
            statusText(L"UV 아틀라스를 생성했어요.");
        }
        return true;
    }
    Json refreshMeshUV(Json pick=nullptr){
        const auto [width,height]=assetCanvas.canvasSize();
        if(width<=0||height<=0)return nullptr;
        const auto scale=std::min(1.,1280./std::max(width,height));
        Json faces=Json::array();for(const auto& [face,vertices]:worldFaces)faces.push_back(face);
        Json input={{"channel",meshUVChannel},{"width",std::max(1,int(width*scale))},{"height",std::max(1,int(height*scale))},
            {"zoom",meshUVZoom},{"faces",faces},{"expectedRevision",document.at("revision")}};
        if(!meshUVCenter.is_null())input["center"]=meshUVCenter;
        if(!pick.is_null())input["pick"]=std::move(pick);
        auto result=request("world.meshUVView",input);
        meshUVCenter=result.at("center");meshUVZoom=result.at("zoom");meshUVUnit=result.at("unit");
        auto pixels=takePixels(result);
        assetCanvas.updateUV(result,std::move(pixels));return result;
    }
    void editMeshUVView(const Json& event){
        const auto action=event.at("event").get<std::string>();
        if(action=="uvZoom"){
            meshUVZoom=std::clamp(meshUVZoom*std::pow(1.2,event.at("delta").get<double>()),.000001,10000.);
        }else if(action=="uvPan"&&!meshUVCenter.is_null()){
            meshUVCenter[0]=meshUVCenter.at(0).get<double>()-event.at("dx").get<double>()/meshUVUnit;
            meshUVCenter[1]=meshUVCenter.at(1).get<double>()+event.at("dy").get<double>()/meshUVUnit;
        }else if(action=="uvPick"){
            const auto result=refreshMeshUV({{"point",event.at("point")},{"island",event.at("island")}});
            if(!event.at("add").get<bool>())clearWorldMeshSelection();
            if(!result.is_null()){
                const auto data=Json::parse(document.at("text").get<std::string>());
                for(const int face:result.at("selection")){
                    const auto& indices=data.at("indices");
                    if(!worldFaces.erase(face))worldFaces[face]={indices.at(face*3),indices.at(face*3+1),indices.at(face*3+2)};
                }
            }
        }else if(action=="uvTranslate"){
            if(worldFaces.empty())return;
            auto settings=meshEditSettings("uvTransform");
            settings["channel"]=meshUVChannel;settings["wholeIsland"]=false;
            settings["offset"]={event.at("dx").get<double>()/meshUVUnit,-event.at("dy").get<double>()/meshUVUnit};
            editWorld({{"action","geometry"},{"settings",settings}});
        }
        refreshMeshUV();
    }
    void editAdvancedMesh(){
        if(document.value("kind",std::string())!="mesh"||sourceMode)return;
        const auto group=chooseMenu({L"간선·영역·토폴로지",L"노멀",L"UV"});if(!group)return;
        const auto action=*group==0?chooseMenu({L"간선 분할",L"경계 루프 선택",L"경계 연결",L"개별 면 인셋",L"영역 인셋",L"영역 베벨",L"영역 재삼각화",L"정점 용접"})
            :*group==1?chooseMenu({L"플랫 노멀",L"스무스 노멀",L"UV 경계 노멀 잇기",L"선택 노멀 지정"})
            :chooseMenu({L"면별 패킹",L"섬 펼치기",L"섬 패킹",L"경계 맞추기",L"선택 면 분리",L"UV0을 UV1로 복사",L"UV1 삭제",L"UV 검사"});
        if(!action)return;
        const std::array<const char*,8> geometry={"splitEdges","","bridge","insetFaces","insetRegion","bevelRegion","retriangulateRegion","weld"};
        const std::array<const char*,4> normals={"flatNormals","smoothNormals","stitchNormals","setNormals"};
        const std::array<const char*,8> uv={"uvPack","uvUnwrap","uvPackIslands","uvStitch","uvCut","uvCopy","uvRemove",""};
        auto settings=meshEditSettings(*group==0?geometry[*action]:*group==1?normals[*action]:uv[*action]);
        if(*group==0&&*action==1){
            const auto result=request("world.meshBoundary",{{"edges",worldEdges},{"expectedRevision",document.at("revision")}});
            clearWorldMeshSelection();meshSelectionMode=1;
            for(auto edge:result.at("edges").get<std::vector<std::array<int,2>>>()){
                if(edge[1]<edge[0])std::swap(edge[0],edge[1]);
                worldEdges.insert(edge);
            }
            queuePreview();statusText((L"경계 루프 · "+wide(result.at("loops").dump())).c_str());return;
        }
        if(*group==0&&*action>=2&&*action<=5){
            const auto value=worldNumber(*action==2?L"경계 연결 시작 오프셋":L"거리",*action==2?0:.1);if(!value)return;
            settings[*action==2?"bridgeOffset":"distance"]=*value;
            if(*action==5){
                const auto height=worldNumber(L"베벨 높이",.1);if(!height)return;
                const auto segments=worldNumber(L"베벨 분할",4);if(!segments)return;
                const auto profile=chooseMenu({L"직선",L"둥글게"});if(!profile)return;
                settings.update({{"height",*height},{"segments",*segments},{"profile",*profile==0?"linear":"round"}});
            }
        }
        if(*group==0&&*action==7){
            const auto tolerance=worldNumber(L"용접 허용 오차",.001);if(!tolerance)return;
            const auto preserve=chooseMenu({L"UV 경계 유지",L"UV 경계 병합 허용"});if(!preserve)return;
            settings.update({{"tolerance",*tolerance},{"preserveUV",*preserve==0}});
        }
        if(*group==1&&*action==2){
            const auto angle=worldNumber(L"최대 노멀 각도",60);if(!angle)return;settings["maxAngle"]=*angle;
        }
        if(*group==1&&*action==3){
            if(settings.at("vertices").empty())throw std::runtime_error("노멀을 적용할 정점을 선택하세요.");
            const auto normal=worldVector({L"노멀 X",L"노멀 Y",L"노멀 Z"},{0,1,0});if(!normal)return;settings["normal"]=*normal;
        }
        if(*group==2){
            if(*action==4&&worldFaces.empty())throw std::runtime_error("분리할 UV 면을 선택하세요.");
            if(*action==6)settings["channel"]=1;
            if(*action!=0&&*action!=5&&*action!=6){
                const auto channel=chooseMenu({L"UV0",L"UV1"});if(!channel)return;settings["channel"]=*channel;
                if(*action==7){
                    const auto result=request("world.meshUVInspect",{{"channel",*channel},{"expectedRevision",document.at("revision")}});
                    clearWorldMeshSelection();
                    const auto data=Json::parse(document.at("text").get<std::string>());
                    for(const int face:result.at("faces")){
                        const auto& indices=data.at("indices");
                        worldFaces[face]={indices.at(face*3),indices.at(face*3+1),indices.at(face*3+2)};
                    }
                    queuePreview();
                    if(!result.at("present").get<bool>()){statusText(L"선택한 UV 채널이 없어요.");return;}
                    const auto status=L"UV 검사 · 겹침 "+wide(result.at("overlapPairs").dump())+L" · 범위 밖 "+
                        wide(result.at("outside").dump())+L" · 퇴화 "+wide(result.at("degenerate").dump());
                    statusText((status+(result.at("complete").get<bool>()?L"":L" · 부분 검사")).c_str());return;
                }
            }
            if(*action<=2){
                const auto padding=worldNumber(L"UV 여백",.04);if(!padding)return;settings["padding"]=*padding;
            }
        }
        editWorld({{"action","geometry"},{"settings",settings}});clearWorldMeshSelection();
    }
    void editWorldAsset(){
        if(!worldOpen()||sourceMode)return;
        const auto kind=document.at("kind").get<std::string>();
        const auto data=Json::parse(document.at("text").get<std::string>());
        if(kind=="terrain"){
            const auto action=chooseMenu({L"레이어 추가",L"레이어 색 수정",L"지형 가로·세로 크기"});if(!action)return;
            if(*action==2){
                const auto width=worldNumber(L"지형 가로",data.at("size").at(0));if(!width)return;
                const auto depth=worldNumber(L"지형 세로",data.at("size").at(1));if(!depth)return;
                editWorld({{"action","terrainSize"},{"settings",{{"size",{*width,*depth}}}}});
            }else{
                const std::array<const wchar_t*,3> rgb={L"레이어 색 R (0–1)",L"레이어 색 G (0–1)",L"레이어 색 B (0–1)"};
                if(*action==0){
                    const auto name=inputName(L"지형 레이어 이름",L"Ground",120);if(name.empty())return;
                    const auto color=worldVector(rgb,{.3,.45,.2});
                    if(color)editWorld({{"action","addLayer"},{"settings",{{"name",utf8(name)},{"color",*color}}}});
                }else{
                    std::vector<std::wstring> labels;
                    for(const auto& layer:data.at("layers"))labels.push_back(wide(layer.at("name")));
                    const auto layer=chooseMenu(labels);if(!layer)return;
                    const auto color=worldVector(rgb,data.at("layers").at(*layer).at("color").get<std::array<double,3>>());
                    if(color)editWorld({{"action","layerColor"},{"settings",{{"index",*layer},{"color",*color}}}});
                }
            }
        }else if(kind=="foliage"){
            const auto action=chooseMenu({L"이동",L"회전 지정",L"크기 지정",L"복제",L"삭제",L"폴리지 메시",L"배치 기준 지형"});if(!action)return;
            if(*action>=5){
                const auto source=*action==5?chooseMenu({L"메시 선택",L"지형 메시 선택",L"기본 메시 사용"}):chooseMenu({L"지형 선택",L"지형 연결 해제"});
                if(!source)return;
                std::string asset;
                if(*source==0||(*action==5&&*source==1)){
                    asset=chooseProjectAsset(L"폴리지 에셋",*action==5&&*source==0?L".hbmesh.json":L".hbterrain.json");
                    if(asset.empty())return;
                }
                editWorld({{"action","reference"},{"settings",{{"key",*action==5?"mesh":"terrain"},{"asset",asset}}}});return;
            }
            if(worldInstances.empty())throw std::runtime_error("폴리지 인스턴스를 선택하세요.");
            Json settings={{"ids",worldInstances},{"operation",*action==3?"duplicate":*action==4?"delete":"transform"}};
            if(*action<3){
                const std::array<const char*,3> keys={"delta","rotation","scale"};
                const auto values=worldVector({L"X",L"Y",L"Z"},*action==2?std::array<double,3>{1,1,1}:std::array<double,3>{});
                if(!values)return;
                settings[keys[*action]]=*values;
            }
            editWorld({{"action","instances"},{"settings",settings}});
            if(*action==4)worldInstances.clear();
        }else if(kind=="mesh"){
            const auto action=chooseMenu({L"정점 이동",L"면 분할",L"면 압출",L"면 뒤집기",L"면 삭제",L"면 복제",L"XZ UV 투영",L"LOD용 메시 생성"});if(!action)return;
            if(*action==7){
                const auto name=inputName(L"새 메시 이름",wide(data.at("name"))+L"_LOD",80);if(name.empty())return;
                const auto cell=worldNumber(L"단순화 셀 크기",.25);if(!cell)return;
                const auto created=request("world.simplify",{{"name",utf8(name)},{"cellSize",*cell},{"expectedRevision",document.at("revision")}});
                refreshFiles();statusText(wide(created.at("path")).c_str());return;
            }
            if(worldFaces.empty()&&*action!=6&&(*action!=0||(worldVertices.empty()&&worldEdges.empty())))
                throw std::runtime_error("메시 정점이나 면을 선택하세요.");
            const std::array<const char*,7> operations={"move","subdivide","extrude","flip","deleteFaces","duplicateFaces","uvXZ"};
            auto settings=meshEditSettings(operations[*action]);
            if(*action==0){
                const auto delta=worldVector({L"이동 X",L"이동 Y",L"이동 Z"},{0,0,0});if(!delta)return;
                settings["delta"]=*delta;
            }
            if(*action==2){
                const auto distance=worldNumber(L"압출 거리",1);if(!distance)return;
                settings["distance"]=*distance;
            }
            editWorld({{"action","geometry"},{"settings",settings}});
            clearWorldMeshSelection();
        }else{
            const auto action=chooseMenu({L"LOD 단계 추가",L"LOD 단계 삭제",L"LOD 단계 수정"});if(!action)return;
            const auto& levels=data.at("levels");
            std::optional<std::size_t> level;
            if(*action!=0){
                std::vector<std::wstring> labels;
                for(const auto& row:levels)labels.push_back(wide(row.at("asset")));
                if(labels.empty())return;
                level=chooseMenu(labels);if(!level)return;
            }
            if(*action==1){editWorld({{"action","removeLevel"},{"settings",{{"index",*level}}}});return;}
            {
                const auto type=chooseMenu({L"메시",L"지형",L"폴리지"});if(!type)return;
                const std::array<const wchar_t*,3> extensions={L".hbmesh.json",L".hbterrain.json",L".hbfoliage.json"};
                const auto asset=chooseProjectAsset(L"LOD 단계 에셋",extensions[*type]);if(asset.empty())return;
                const bool distance=data.at("mode")=="distance";
                const double initial=level?levels.at(*level).at("threshold").get<double>():levels.empty()?1.0:levels.back().at("threshold").get<double>()*(distance?2.:.5);
                const auto threshold=worldNumber(distance?L"거리 기준":L"화면 높이 비율",initial);if(!threshold)return;
                Json settings={{"asset",asset},{"threshold",*threshold}};
                if(level)settings["index"]=*level;
                editWorld({{"action",level?"replaceLevel":"addLevel"},{"settings",settings}});
            }
        }
    }
    void perform(Command command){
        if(command==ShowHelp||command==ShowShortcuts){showHelp(command==ShowHelp);return;}
        if(command==DeleteAsset){deleteSelectedAsset();return;}
        if(command==CopyActor){copyActors();return;}
        if(command==CutActor){if(!sceneOpen()||sceneSelection.empty())return;copyActors();editScene({{"action","delete"},{"id",sceneSelection},{"ids",selectedIds()}});statusText(L"잘라냈어요. Ctrl+V로 붙여넣어요.");return;}
        if(command==RenameActor){
            if(!sceneOpen()||sceneSelection.empty())return;std::string current;for(const auto& row:sceneRows)if(row.at("id")==sceneSelection)current=row.value("name",std::string());
            const auto name=inputName(L"오브젝트 이름 바꾸기",wide(current),200);if(!name.empty())editScene({{"action","rename"},{"id",sceneSelection},{"value",utf8(name)}});return;
        }
        if(command==ReplaceWithAsset){if(!sceneOpen()||sceneSelection.empty())return;const int i=ListView_GetNextItem(files,-1,LVNI_SELECTED);if(i<0||i>=int(entries.size())||entries.at(i).value("kind",std::string())=="folder"){statusText(L"콘텐츠 브라우저에서 바꿀 에셋을 먼저 선택하세요");return;}
            editScene({{"action","replaceWithAsset"},{"id",sceneSelection},{"ids",selectedIds()},{"asset",entries.at(i).at("path")}});return;}
        if(command==FindInBlueprints){if(projectFile.empty())return;const auto query=inputName(L"블루프린트에서 찾기",L"",200);if(query.empty())return;const auto found=request("content.findInBlueprints",{{"query",utf8(query)}}).at("results");
            if(found.empty()){statusText(L"찾은 항목이 없어요");return;}HMENU menu=CreatePopupMenu();for(std::size_t k=0;k<found.size()&&k<40;++k)AppendMenuW(menu,MF_STRING,UINT(1+k),wide(found.at(k).value("path",std::string())+"  ·  "+found.at(k).value("text",std::string())).c_str());
            POINT at{};GetCursorPos(&at);lastFindResults=found;const int choice=popup(menu,at);DestroyMenu(menu);if(choice>0)showDocument(request("document.open",{{"path",found.at(choice-1).at("path")}}));statusText(wide(std::to_string(found.size())+(hb::editor_english::enabled()?" found":"개 찾음")).c_str());return;}
        if(command>=PlaySize720&&command<=PlaySize360){static const char* sizes[]={"1280x720","1920x1080","960x540","640x360"};playSize=sizes[command-PlaySize720];CheckMenuRadioItem(GetMenu(window),PlaySize720,PlaySize360,command,MF_BYCOMMAND);saveLayout();return;}
        if(command>=PlayPlayers1&&command<=PlayPlayers4){playPlayers=1+command-PlayPlayers1;CheckMenuRadioItem(GetMenu(window),PlayPlayers1,PlayPlayers4,command,MF_BYCOMMAND);saveLayout();return;}
        if(command==MeasureSelection){if(!sceneOpen())return;const auto ids=selectedIds();if(ids.size()<2){statusText(L"거리를 잴 오브젝트 두 개를 선택하세요");return;}const auto measured=request("scene.measure",{{"a",ids.at(0)},{"b",ids.at(1)}});lastMeasure=measured.value("distance",-1.0);
            char text[160];std::snprintf(text,sizeof(text),"%s %.3f  (X %.3f · Y %.3f · Z %.3f)",hb::editor_english::enabled()?"Distance":"거리",lastMeasure,measured.at("delta").at(0).get<double>(),measured.at("delta").at(1).get<double>(),measured.at("delta").at(2).get<double>());statusText(wide(text).c_str());return;}
        if(command==CollapseToFunction||command==CollapseToMacro){if(document.value("kind",std::string())!="blueprint"||graphSelection.empty())return;const auto name=inputName(command==CollapseToFunction?L"함수 이름":L"매크로 이름",command==CollapseToFunction?L"NewFunction":L"NewMacro",80);if(name.empty())return;
            Json ids=Json::array({graphSelection});for(const auto& id:graph.extraIds())if(id!=graphSelection)ids.push_back(id);editGraph({{"event","edit"},{"action","collapse"},{"key",command==CollapseToFunction?"function":"macro"},{"ids",ids},{"value",utf8(name)}});graphSelection.clear();return;}
        if(command>=AlignNodesLeft&&command<=DistributeNodesV){alignGraphNodes(command==AlignNodesLeft?"left":command==AlignNodesTop?"top":command==DistributeNodesH?"spreadX":"spreadY");return;}
        if(command>=Autosave30&&command<=AutosaveOff){static const int seconds[]={30,60,300,0};autosaveSeconds=seconds[command-Autosave30];applyAutosave();saveLayout();statusText(autosaveSeconds?wide("자동 저장 "+std::to_string(autosaveSeconds)+"초마다").c_str():L"자동 저장 끔");return;}
        if(command==SimulateScene){if(!sceneOpen()||prefabMode())return;const auto state=drawViewport();const auto at=state.value("cameraPosition",Json());const auto aim=viewTarget;if(!at.is_array()||at.size()!=3||!aim.is_array()||aim.size()!=3)return;
            char text[200];std::snprintf(text,sizeof(text),"%.3f,%.3f,%.3f,%.3f,%.3f,%.3f",at.at(0).get<double>(),at.at(1).get<double>(),at.at(2).get<double>(),aim.at(0).get<double>(),aim.at(1).get<double>(),aim.at(2).get<double>());playSimulate=text;perform(PlayScene);return;}
        if(command==ShowTabList){const auto& list=document.value("tabs",Json::array());if(list.empty())return;HMENU menu=CreatePopupMenu();const auto current=document.value("path",std::string());
            for(std::size_t i=0;i<list.size()&&i<60;++i){const auto p=list.at(i).value("path",std::string());AppendMenuW(menu,MF_STRING|(p==current?MF_CHECKED:0),UINT(1+i),(fs::u8path(p).filename().wstring()+(list.at(i).value("dirty",false)?L" *":L"")).c_str());}
            RECT r{};GetWindowRect(tabs,&r);const int choice=popup(menu,POINT{r.right-4,r.bottom});DestroyMenu(menu);if(choice>0)showDocument(request("document.open",{{"path",list.at(choice-1).at("path")}}));return;}
        if(command==NextTab||command==PreviousTab){const auto& list=document.value("tabs",Json::array());if(list.size()<2)return;const auto current=document.value("path",std::string());std::size_t at=0;for(std::size_t i=0;i<list.size();++i)if(list.at(i).value("path",std::string())==current)at=i;
            const auto next=(at+(command==NextTab?1:list.size()-1))%list.size();showDocument(request("document.open",{{"path",list.at(next).at("path")}}));return;}
        if(command==BrowseToAsset||command==EditActorAsset){if(!sceneOpen()||sceneSelection.empty())return;const auto asset=request("scene.objectAsset",{{"id",sceneSelection}}).value("asset",std::string());
            if(asset.empty()){statusText(L"이 오브젝트가 쓰는 에셋이 없어요");return;}if(command==BrowseToAsset)revealInBrowser(asset);else showDocument(request("document.open",{{"path",asset}}));return;}
        if(command==EditorFullscreen&&playProcess&&atBreakpoint){continuePlay(1);return;} // F11 steps into while a blueprint is paused
        if(command==EditorFullscreen){
            // F11: borderless window over the monitor; again restores the frame and placement.
            const auto style=GetWindowLongPtrW(window,GWL_STYLE);
            if(style&WS_OVERLAPPEDWINDOW){fullscreenPlacement.length=sizeof(fullscreenPlacement);GetWindowPlacement(window,&fullscreenPlacement);MONITORINFO info{sizeof(info)};GetMonitorInfoW(MonitorFromWindow(window,MONITOR_DEFAULTTONEAREST),&info);
                SetWindowLongPtrW(window,GWL_STYLE,style&~WS_OVERLAPPEDWINDOW);SetWindowPos(window,HWND_TOP,info.rcMonitor.left,info.rcMonitor.top,info.rcMonitor.right-info.rcMonitor.left,info.rcMonitor.bottom-info.rcMonitor.top,SWP_NOOWNERZORDER|SWP_FRAMECHANGED|SWP_SHOWWINDOW);editorFullscreen=true;}
            else{SetWindowLongPtrW(window,GWL_STYLE,style|WS_OVERLAPPEDWINDOW);SetWindowPlacement(window,&fullscreenPlacement);SetWindowPos(window,nullptr,0,0,0,0,SWP_NOMOVE|SWP_NOSIZE|SWP_NOZORDER|SWP_NOOWNERZORDER|SWP_FRAMECHANGED|SWP_SHOWWINDOW);editorFullscreen=false;}
            layout();RedrawWindow(window,nullptr,nullptr,RDW_INVALIDATE|RDW_ALLCHILDREN|RDW_UPDATENOW|RDW_FRAME);queueViewport();
            return;}
        if(command==FocusSearch){
            // Ctrl+F: the search box of the dock area under the keyboard focus (outliner, details, content).
            POINT at{};RECT r{};if(const HWND f=GetFocus()){GetWindowRect(f,&r);at={(r.left+r.right)/2,(r.top+r.bottom)/2};ScreenToClient(window,&at);}
            HWND box=search;for(const auto& [slot,rect]:dockRects)if(PtInRect(&rect,at)){const auto& panel=dockActive[slot];if(panel=="outliner")box=hierarchySearch;else if(panel=="details")box=detailsSearch;}
            if(at.x>=dockRects["left"].right&&at.x<dockRects["right"].left&&at.y<dockRects["bottom"].top&&sceneOpen())box=hierarchySearch;
            SetFocus(box);SendMessageW(box,EM_SETSEL,0,-1);return;}
        if(command==RefreshContent){browserFolders=Json();showFolder();statusText(L"콘텐츠 새로 고침");return;}
        if(command==GridSmaller||command==GridLarger){static const double grids[]={.1,.25,.5,1,2};int i=0;for(int k=0;k<5;k++)if(std::abs(grids[k]-snapGrid)<1e-9)i=k;i=std::clamp(i+(command==GridLarger?1:-1),0,4);perform(Command(SnapGridFirst+i));statusText(wide(std::string(hb::editor_english::enabled()?"Grid ":"이동 격자 ")+shortNumber(grids[i])).c_str());return;}
        if(command>=ViewPerspective&&command<=ViewSide){static const char* directions[]={"","front","top","left"};const std::string want=directions[command-ViewPerspective];
            for(std::size_t i=0;i<cameraRows.size();++i)if(!cameraRows.at(i).value("outputs",false)&&cameraRows.at(i).value("camera",std::string()).empty()&&cameraRows.at(i).value("direction",std::string())==want){SendMessageW(views,CB_SETCURSEL,WPARAM(i),0);SendMessageW(window,WM_COMMAND,MAKEWPARAM(Views,CBN_SELCHANGE),LPARAM(views));break;}
            return;}
        if(command==BatchRename){if(!sceneOpen()||sceneSelection.empty())return;const auto pattern=inputName(L"이름 일괄 바꾸기 (# = 번호)",L"Object_##",190);if(!pattern.empty())editScene({{"action","renameMany"},{"id",sceneSelection},{"ids",selectedIds()},{"value",utf8(pattern)}});return;}
        if(command==FavoriteToggle){if(folder.empty())return;auto& list=favoriteFolders[projectFile.u8string()];if(const auto at=std::find(list.begin(),list.end(),folder);at!=list.end())list.erase(at);else list.push_back(folder);browserFolders=Json();updateFolderTree(lastFolderRows);saveLayout();return;}
        if(command==MoveToFolder||command==RemoveFromFolder){if(!sceneOpen()||sceneSelection.empty())return;std::string current;for(const auto& row:sceneRows)if(row.at("id")==sceneSelection)current=row.value("folder",std::string());
            const auto name=command==RemoveFromFolder?std::wstring():inputName(L"폴더로 옮기기",wide(current),200);if(command==MoveToFolder&&name.empty())return;editScene({{"action","folder"},{"id",sceneSelection},{"ids",selectedIds()},{"value",utf8(name)}});return;}
        if(command==ExpandAllOutliner||command==CollapseAllOutliner){folded.clear();if(command==CollapseAllOutliner){std::unordered_set<std::string> parents;for(const auto& row:sceneRows){const auto p=row.value("parent",std::string());if(!p.empty())parents.insert(p);const auto f=row.value("folder",std::string());if(!f.empty()&&p.empty())folded.insert("folder:"+f);}for(const auto& p:parents)folded.insert(p);}refreshHierarchy();return;}
        if(command==SelectSimilar){if(!sceneOpen()||sceneSelection.empty())return;const auto keep=sceneSelection;const auto same=request("scene.similar",{{"id",keep}});selectActor(keep,0);for(const auto& id:same)if(id!=keep)selectActor(id.get<std::string>(),1);statusText(wide(std::to_string(same.size())+(hb::editor_english::enabled()?" selected":"개 선택")).c_str());queueViewport();return;}
        if(command==SnapSelectionToGrid){if(!sceneOpen()||sceneSelection.empty())return;editScene({{"action","snapToGrid"},{"id",sceneSelection},{"ids",selectedIds()},{"value",snapGrid>0?snapGrid:1.0}});return;}
        if(command==DetachActor){if(sceneOpen()&&!sceneSelection.empty())editScene({{"action","reparent"},{"id",sceneSelection},{"target",""}});return;}
        if(command==OpenAsset){const int i=ListView_GetNextItem(files,-1,LVNI_SELECTED);if(i>=0){NMHDR open{files,UINT_PTR(GetDlgCtrlID(files)),UINT(NM_DBLCLK)};SendMessageW(GetParent(files),WM_NOTIFY,open.idFrom,LPARAM(&open));}return;}
        if(command==RevealAsset||command==CopyAssetPath){
            const int i=ListView_GetNextItem(files,-1,LVNI_SELECTED);const auto relative=i>=0&&i<int(entries.size())?entries.at(i).value("path",std::string()):folder;
            const auto full=(projectRoot/fs::path(wide(relative))).lexically_normal().wstring();
            if(command==RevealAsset){const auto args=L"/select,\""+full+L"\"";ShellExecuteW(window,L"open",L"explorer.exe",args.c_str(),nullptr,SW_SHOWNORMAL);return;}
            if(OpenClipboard(window)){EmptyClipboard();const auto bytes=(full.size()+1)*sizeof(wchar_t);if(const HGLOBAL memory=GlobalAlloc(GMEM_MOVEABLE,bytes)){std::memcpy(GlobalLock(memory),full.c_str(),bytes);GlobalUnlock(memory);if(!SetClipboardData(CF_UNICODETEXT,memory))GlobalFree(memory);}CloseClipboard();statusText(L"경로를 복사했어요.");}return;
        }
        if(command==CreateItem){perform(sceneOpen()?AddActor:NewAsset);return;}
        if(command==GameViewToggle){gameView=!gameView;refreshChrome();queueViewport();return;}
        if(command==GridToggle){showGrid=!showGrid;refreshChrome();queueViewport();return;}
        if(command==QuadToggle){quadView=!quadView;refreshChrome();queueViewport();return;}
        if(command==SpaceToggle){localSpace=!localSpace;statusText(localSpace?L"기즈모: 로컬 좌표":L"기즈모: 월드 좌표");refreshChrome();queueViewport();return;}
        if(command==SurfaceSnapToggle){surfaceSnap=!surfaceSnap;refreshChrome();return;}
        if(command>=ViewLit&&command<=ViewWireframe){viewMode=command==ViewLit?"lit":command==ViewUnlit?"unlit":"wireframe";refreshChrome();queueViewport();return;}
        if(command==SaveNamedLayout){const auto name=inputName(L"레이아웃 이름",L"",40);if(name.empty())return;saveNamedLayout(name);statusText((L"레이아웃 저장 · "+name).c_str());return;}
        if(command==LoadNamedLayout){
            const auto files=namedLayouts();if(files.empty()){statusText(L"저장한 레이아웃이 없어요. 보기 > 레이아웃 저장…으로 만드세요.",1);return;}
            HMENU menu=CreatePopupMenu();for(std::size_t i=0;i<files.size()&&i<40;++i)AppendMenuW(menu,MF_STRING,UINT(i+1),files[i].stem().c_str());
            POINT at{};GetCursorPos(&at);const int choice=popup(menu,at);DestroyMenu(menu);if(!choice)return;
            loadNamedLayout(files.at(choice-1));statusText((L"레이아웃 불러오기 · "+files.at(choice-1).stem().wstring()).c_str());return;
        }
        // Scene selection: all objects, none, or the objects not selected now (outliner order).
        if(command==ResetPosition||command==ResetRotation||command==ResetScale){if(!sceneOpen()||sceneSelection.empty())return;editScene({{"action","resetTransform"},{"id",sceneSelection},{"ids",selectedIds()},{"value",command==ResetPosition?"position":command==ResetRotation?"rotation":"scale"}});return;}
        // Collision layers (Unity layer collision matrix): one submenu per layer to rename it or toggle which layers it hits.
        // Play from here (Unreal): the player pawn spawns at the editor camera instead of the PlayerStart.
        if(command==CopyTransform){if(!sceneOpen()||rigOpen()||sceneSelection.empty())return;for(const auto& o:[&]{return Json::parse(document.at("text").get<std::string>()).at("objects");}())if(o.value("id",std::string())==sceneSelection){transformClipboard={{"position",o.value("position",Json::array({0,0,0}))},{"rotation",o.value("rotation",Json::array({0,0,0}))},{"scale",o.value("scale",Json::array({1,1,1}))}};statusText(L"트랜스폼을 복사했어요.");}return;}
        if(command==PasteTransform){if(!sceneOpen()||sceneSelection.empty()||!transformClipboard.is_object())return;editScene({{"action","pasteTransform"},{"id",sceneSelection},{"ids",selectedIds()},{"value",transformClipboard}});return;}
        if(command==FrameAll){if(sceneOpen())queueViewport({{"command","frameAll"}});return;}
        if(command==GroupSelection){if(!sceneOpen()||sceneSelection.empty())return;editScene({{"action","groupParent"},{"id",sceneSelection},{"ids",selectedIds()}});return;}
        if(command==PlayFromHere){if(!sceneOpen()||prefabMode())return;const auto at=drawViewport().value("cameraPosition",Json());if(!at.is_array()||at.size()!=3)return;char text[96];std::snprintf(text,sizeof(text),"%.3f,%.3f,%.3f",at.at(0).get<double>(),at.at(1).get<double>(),at.at(2).get<double>());playSpawn=text;perform(PlayScene);return;}
        if(command==CollisionLayers){
            if(projectFile.empty())return;request("project.settings",Json::object());
            const auto info=request("project.collisionLayers",Json::object());const auto& names=info.at("names");const auto& matrix=info.at("matrix");
            const auto title=[&](int i){const auto n=names.at(i).get<std::string>();return std::to_wstring(i)+L": "+(n.empty()?L"레이어 "+std::to_wstring(i):wide(n));};
            HMENU menu=CreatePopupMenu();std::vector<HMENU> subs;
            for(int i=0;i<32;i++){HMENU sub=CreatePopupMenu();subs.push_back(sub);AppendMenuW(sub,MF_STRING,UINT(5000+i),L"이름 바꾸기…");AppendMenuW(sub,MF_SEPARATOR,0,nullptr);
                const auto row=matrix.at(i).get<std::uint32_t>();for(int j=0;j<32;j++)AppendMenuW(sub,MF_STRING|((row>>j)&1u?MF_CHECKED:0),UINT(6000+i*32+j),(L"충돌: "+title(j)).c_str());
                AppendMenuW(menu,MF_POPUP,UINT_PTR(sub),title(i).c_str());}
            POINT at{};GetCursorPos(&at);const int choice=popup(menu,at);DestroyMenu(menu);
            if(choice>=5000&&choice<5032){const int i=choice-5000;const auto name=inputName(L"레이어 이름",wide(names.at(i).get<std::string>()),40);if(!name.empty()||names.at(i).get<std::string>().size())request("project.collisionLayerName",{{"index",i},{"name",utf8(name)}});statusText((L"레이어 "+std::to_wstring(i)+L" 이름 · "+name).c_str());}
            else if(choice>=6000){const int a=(choice-6000)/32,b=(choice-6000)%32;request("project.collisionToggle",{{"a",a},{"b",b}});statusText((title(a)+L" ↔ "+title(b)+L" 충돌 설정을 바꿨어요.").c_str());}
            refreshForm();return;
        }
        if(command==BusyCancel){if(busyCommand)perform(busyCommand);return;}
        // Reference viewer: a popup of users and dependencies; choosing one selects it in the content browser.
        if(command==ShowReferences){
            const auto rows=selectedEntries();if(rows.empty())return;const auto target=entries.at(rows.front()).at("path").get<std::string>();
            const auto refs=request("content.references",{{"path",target}});std::vector<std::string> paths;HMENU menu=CreatePopupMenu();
            const auto& users=refs.at("referencers");const auto& uses=refs.at("dependencies");
            AppendMenuW(menu,MF_STRING|MF_GRAYED,0,(L"이 에셋을 쓰는 곳 ("+std::to_wstring(users.size())+L")").c_str());
            for(const auto& p:users){if(paths.size()>=80)break;paths.push_back(p.get<std::string>());AppendMenuW(menu,MF_STRING,UINT(paths.size()),(L"   "+wide(paths.back())).c_str());}
            AppendMenuW(menu,MF_SEPARATOR,0,nullptr);AppendMenuW(menu,MF_STRING|MF_GRAYED,0,(L"이 에셋이 쓰는 것 ("+std::to_wstring(uses.size())+L")").c_str());
            for(const auto& d:uses){if(paths.size()>=160)break;paths.push_back(d.at("path").get<std::string>());AppendMenuW(menu,MF_STRING|(d.value("missing",false)?MF_GRAYED:0),UINT(paths.size()),(L"   "+wide(paths.back())+(d.value("missing",false)?L"  (없음)":L"")).c_str());}
            POINT at{};GetCursorPos(&at);const int choice=popup(menu,at);DestroyMenu(menu);
            if(choice>0&&choice<=int(paths.size()))revealInBrowser(paths.at(std::size_t(choice-1)));
            statusText((wide(target)+L" · 쓰는 곳 "+std::to_wstring(users.size())+L"개, 쓰는 것 "+std::to_wstring(uses.size())+L"개").c_str());return;
        }
        if(command==DuplicateAsset){const auto rows=selectedEntries();std::vector<std::string> paths;for(const int i:rows)if(entries.at(i).value("kind",std::string())!="folder")paths.push_back(entries.at(i).at("path").get<std::string>());std::string last;for(const auto& p:paths)last=request("content.duplicate",{{"path",p}}).value("path",std::string());refreshFiles();if(!last.empty())statusText((std::to_wstring(paths.size())+L"개 복제 · "+wide(last)).c_str());return;}
        if(command==SaveAllDocuments){if(projectFile.empty())return;captureSource();auto result=request("document.saveAll",Json::object());const int saved=result.value("saved",0);if(result.contains("path"))showDocument(std::move(result));statusText((std::to_wstring(saved)+L"개 문서를 저장했어요.").c_str());return;}
        if(command==SaveDocumentAs){if(!document.contains("path"))return;captureSource();const auto name=inputName(L"새 파일 이름 (확장자 없이)",L"",80);if(name.empty())return;showDocument(request("document.saveAs",{{"name",utf8(name)}}));refreshFiles();statusText((L"다른 이름으로 저장 · "+wide(document.at("path"))).c_str());return;}
        if(command==HideSelected||command==ShowAllHidden||command==IsolateSelected){
            if(!sceneOpen())return;const auto chosen=selectedIds();
            if(command==ShowAllHidden)editorHidden.clear();
            else if(command==HideSelected){for(const auto& id:chosen)editorHidden.insert(id.get<std::string>());}
            else{editorHidden.clear();for(const auto& row:request("scene.hierarchy",Json::object())){const auto id=row.value("id",std::string());if(std::find(chosen.begin(),chosen.end(),Json(id))==chosen.end())editorHidden.insert(id);}}
            statusText(editorHidden.empty()?L"모두 보여요.":(std::to_wstring(editorHidden.size())+L"개를 편집기에서 숨겼어요 (게임에는 영향 없음)").c_str());queueViewport();return;
        }
        if(command==SelectAllActors||command==DeselectActors||command==InvertSelection){
            if(!sceneOpen())return;std::vector<std::string> ids;
            if(command!=DeselectActors){const auto now=selectedIds();for(const auto& row:request("scene.hierarchy",Json::object())){const auto id=row.value("id",std::string());const bool chosen=std::find(now.begin(),now.end(),Json(id))!=now.end();if(command==SelectAllActors||!chosen)ids.push_back(id);}}
            sceneSelection=ids.empty()?std::string():ids.front();sceneExtra.assign(ids.size()>1?ids.begin()+1:ids.end(),ids.end());
            fieldPath=Json::array();refreshHierarchy();refreshForm();queueViewport();statusText((std::to_wstring(ids.size())+L"개 선택").c_str());return;
        }
        if(command==ParticlePlayToggle){particlePlaying=!particlePlaying;statusText(particlePlaying?L"파티클 미리보기 재생":L"파티클 미리보기 멈춤");queueViewport();return;}
        if(command==ParticleRestart){++particleRestartSerial;particlePlaying=true;statusText(L"파티클 미리보기 다시 시작");queueViewport();return;}
        if(command==StreamingToggle){showStreaming=!showStreaming;statusText(showStreaming?L"레벨 스트리밍 범위 표시 켬 (초록 불러오기 · 주황 내리기)":L"레벨 스트리밍 범위 표시 끔");queueViewport();return;}
        if(command==CollisionToggle){showCollision=!showCollision;statusText(showCollision?L"충돌 표시 켬":L"충돌 표시 끔");queueViewport();return;}
        if(command==NavigationToggle){showNavigation=!showNavigation;statusText(showNavigation?L"내비게이션 표시 켬 (NavigationMesh 컴포넌트)":L"내비게이션 표시 끔");queueViewport();return;}
        if(command==GenerateLods){
            if(document.value("kind",std::string())!="lod"){statusText(L"LOD 문서를 열고 자동 생성을 실행하세요.",1);return;}
            std::vector<std::string> sources;for(const auto& row:[&]{return request("content.list",{{"query",""},{"recursive",true}}).at("entries");}()){const auto p=row.value("path",std::string());if(p.size()>12&&p.compare(p.size()-12,12,".hbmesh.json")==0&&p.find("_LOD")==std::string::npos)sources.push_back(p);}
            if(sources.empty()){statusText(L"원본 메시 에셋이 없어요.",1);return;}
            HMENU menu=CreatePopupMenu();for(std::size_t i=0;i<sources.size()&&i<60;++i)AppendMenuW(menu,MF_STRING,UINT(i+1),wide(sources[i]).c_str());
            POINT at{};GetCursorPos(&at);const int choice=popup(menu,at);DestroyMenu(menu);if(!choice)return;
            captureSource();auto result=request("lod.generate",{{"path",document.at("path")},{"source",sources.at(choice-1)},{"count",2},{"expectedRevision",document.at("revision")}});
            const auto made=result.value("generated",Json::array()).size();showDocument(std::move(result));refreshFiles();statusText((L"LOD 자동 생성 완료 · "+std::to_wstring(made)+L"단계").c_str());return;
        }
        if(command==BakeNavMesh){
            if(document.value("kind",std::string())!="navmesh"){statusText(L"내비 메시 문서를 열고 굽기를 실행하세요.",1);return;}
            std::vector<std::string> sources;for(const auto& row:[&]{return request("content.list",{{"query",""},{"recursive",true}}).at("entries");}()){const auto p=row.value("path",std::string());if((p.size()>12&&p.compare(p.size()-12,12,".hbmesh.json")==0)||(p.size()>15&&p.compare(p.size()-15,15,".hbterrain.json")==0))sources.push_back(p);}
            if(sources.empty()){statusText(L"굽기 원본 메시·지형 에셋이 없어요.",1);return;}
            HMENU menu=CreatePopupMenu();for(std::size_t i=0;i<sources.size()&&i<60;++i)AppendMenuW(menu,MF_STRING,UINT(i+1),wide(sources[i]).c_str());
            POINT at{};GetCursorPos(&at);const int choice=popup(menu,at);DestroyMenu(menu);if(!choice)return;
            captureSource();auto result=request("navmesh.bake",{{"path",document.at("path")},{"source",sources.at(choice-1)},{"expectedRevision",document.at("revision")}});
            const int triangles=result.value("triangles",0);showDocument(std::move(result));statusText((L"내비 메시 굽기 완료 · 삼각형 "+std::to_wstring(triangles)).c_str());return;
        }
        if(command==BakeLighting){
            if(!sceneOpen())return;captureSource();
            const auto targets=selectedIds();statusText(L"조명 빌드 중…");
            auto result=request("scene.bakeLightmaps",{{"path",document.at("path")},{"objects",targets},{"expectedRevision",document.at("revision")}});
            const auto info=result.value("lightmap",Json::object());showDocument(std::move(result));
            statusText(wide("조명 빌드 완료 · "+info.value("path",std::string())+" · 오브젝트 "+std::to_string(info.value("updated",Json::array()).size())).c_str());return;
        }
        if(command==CommandPalette){openPalette();return;}
        if(command==RebindShortcut){rebindShortcut();return;}
        if(command==ResetShortcuts){customKeys.clear();std::error_code error;fs::remove(keysFile(),error);rebuildAccelerators();statusText(L"지정한 단축키를 지웠어요. 메뉴의 기본 표시는 다시 시작하면 돌아와요.");return;}
        if(command==PivotToggle){pivotCenter=!pivotCenter;statusText(pivotCenter?L"기즈모: 경계 중심":L"기즈모: 피벗");refreshChrome();queueViewport();return;}
        if(command==ProjectSettings){if(projectFile.empty())return;captureSource();showDocument(request("document.open",{{"path",request("project.settings",{}).at("path")}}));statusText(L"프로젝트 설정: 장면에 게임 설정이 없으면 이 값을 써요.");return;}
        if(command==PauseGame){if(!playProcess)return;playPaused=!playPaused;postToGame(WM_APP+44,playPaused);statusText(playPaused?L"플레이 일시정지":L"플레이 계속");refreshChrome();return;}
        if(command==StepGameFrame){if(!playProcess)return;playPaused=true;postToGame(WM_APP+45,0);statusText(L"한 프레임 진행");refreshChrome();return;}
        if(command>=ShowPanelFirst&&command<=ShowPanelLast){static const char* panels[]={"outliner","details","content","log","history","profiler","source"};const std::string panel=panels[command-ShowPanelFirst];if(panel=="content"&&contentWindow){ShowWindow(contentWindow,SW_SHOW);SetForegroundWindow(contentWindow);return;}dockActive[dockSlotOf(panel)]=panel;layout();return;}
        if(command>=PreviewShapeFirst&&command<=PreviewShapeLast){static const char* shapes[]={"sphere","cube","plane","cylinder","capsule"};previewShape=shapes[command-PreviewShapeFirst];CheckMenuRadioItem(GetMenu(window),PreviewShapeFirst,PreviewShapeLast,command,MF_BYCOMMAND);queuePreview();return;}
        if(command==NewScene){if(projectFile.empty())return;const auto name=inputName(L"새 장면 이름",L"NewScene",80);if(name.empty())return;captureSource();showDocument(request("content.create",{{"folder","Assets/Scenes"},{"kind","scene"},{"name",utf8(name)}}));refreshFiles();return;}
        if(command==SelectChildren){if(!sceneOpen()||rigOpen()||sceneSelection.empty())return;const auto data=Json::parse(document.at("text").get<std::string>());std::vector<std::string> open;for(const auto& id:selectedIds())open.push_back(id.get<std::string>());std::set<std::string> seen(open.begin(),open.end());
            for(std::size_t k=0;k<open.size();++k)for(const auto& o:data.value("objects",Json::array())){const auto parent=o.value("parent",o.value("parentId",std::string()));if(parent==open[k]&&seen.insert(o.value("id",std::string())).second){open.push_back(o.value("id",std::string()));selectActor(open.back(),1);}}
            statusText(wide(std::to_string(selectedIds().size())+(hb::editor_english::enabled()?" selected":"개 선택")).c_str());queueViewport();return;}
        if(command==FindReferences){if(document.value("kind",std::string())!="blueprint"||graphSelection.empty())return;const auto found=request("graph.references",{{"view",view},{"id",graphSelection}}).at("results");
            if(found.empty()){statusText(L"다른 참조가 없어요");return;}HMENU menu=CreatePopupMenu();for(std::size_t k=0;k<found.size()&&k<60;++k)AppendMenuW(menu,MF_STRING,UINT(1+k),wide(found.at(k).value("graph",std::string())+"  ·  "+found.at(k).value("title",std::string())).c_str());
            POINT at{};GetCursorPos(&at);lastReferences=found;const int choice=popup(menu,at);DestroyMenu(menu);if(choice>0){const auto& row=found.at(choice-1);view=row.at("view").get<std::string>();refreshGraph();graphSelection=row.at("id").get<std::string>();graph.selectPair(graphSelection,graphSelection);graph.frame({graphSelection});refreshGraphInputs();layout();}
            statusText(wide(std::to_string(found.size())+(hb::editor_english::enabled()?" references":"개 참조")).c_str());return;}
        // Ctrl+Space (Unreal content drawer): bring the Content Browser up with its search focused; again to go back.
        if(command==ContentDrawer){if(contentWindow){ShowWindow(contentWindow,SW_SHOW);SetForegroundWindow(contentWindow);SetFocus(search);return;}const auto slot=dockSlotOf("content");
            if(dockActive[slot]=="content"&&GetFocus()==search){dockActive[slot]=drawerPrevious.empty()||drawerPrevious=="content"?std::string("log"):drawerPrevious;layout();SetFocus(viewport.handle());return;}
            drawerPrevious=dockActive[slot];dockActive[slot]="content";layout();SetFocus(search);SendMessageW(search,EM_SETSEL,0,-1);return;}
        if(command==ShowBoundsToggle){showBounds=!showBounds;CheckMenuItem(GetMenu(window),ShowBoundsToggle,showBounds?MF_CHECKED:MF_UNCHECKED);queueViewport();return;}
        if(command==CameraTransform){if(!sceneOpen())return;char text[96];std::snprintf(text,sizeof text,"%.3f, %.3f, %.3f",lastCameraPosition.at(0).get<double>(),lastCameraPosition.at(1).get<double>(),lastCameraPosition.at(2).get<double>());const auto value=utf8(inputName(L"카메라 위치 (x, y, z)",wide(text),80));if(value.empty())return;double v[3]{};if(std::sscanf(value.c_str(),"%lf , %lf , %lf",&v[0],&v[1],&v[2])!=3){statusText(L"x, y, z 세 숫자를 입력하세요",2);return;}queueViewport({{"command","cameraSet"},{"position",{v[0],v[1],v[2]}}});return;}
        if(command==ClearRecent){request("project.recentClear");refreshRecent();statusText(L"최근 프로젝트 목록을 지웠어요.");return;}
        if(command==ExitEditor){PostMessageW(window,WM_CLOSE,0,0);return;}
        if(command>=OpenDocsFirst&&command<=OpenDocsLast){static const wchar_t* files[]={L"EDITOR_NATIVE.md",L"NODE_CATALOG.md",L"BLUEPRINT_SPEC.md"};const auto file=engineFolder()/L"docs"/files[command-OpenDocsFirst];if(!fs::exists(file)){statusText(L"문서를 찾지 못했어요.",2);return;}if(!acceptance)ShellExecuteW(window,L"open",file.c_str(),nullptr,nullptr,SW_SHOWNORMAL);return;}
        if(command==ShowSource){const auto slot=dockSlotOf("source");dockActive[slot]="source";layout();return;}
        if(command==ShowProfiler){const auto slot=dockSlotOf("profiler");dockActive[slot]="profiler";layout();return;}
        if(command==ShowHistory){const auto slot=dockSlotOf("history");dockActive[slot]="history";layout();return;}
        if(command==DropToFloor){if(sceneOpen()&&!sceneSelection.empty())queueViewport({{"command","dropToFloor"},{"ids",selectedIds()}});return;}
        if(command==PilotToggle){if(!sceneOpen())return;if(pilotId.empty()){if(sceneSelection.empty())return;pilotId=sceneSelection;queueViewport({{"command","pilot"},{"id",pilotId}});statusText(L"조종 중: 카메라를 움직인 뒤 Esc 또는 '조종 끝내기'로 위치를 적용해요.");}else queueViewport({{"command","pilotEnd"}});refreshChrome();return;}
        if(command==ToggleFps){showFps=!showFps;fpsTimes.clear();fpsGpuMs=-1;refreshChrome();if(showFps)queueViewport();return;}
        if(command>=CameraSpeedFirst&&command<=CameraSpeedLast){cameraSpeed=int(command-CameraSpeedFirst)+1;refreshChrome();saveLayout();return;}
        if(command>=QuickCube&&command<=QuickLight){if(sceneOpen()&&!sourceMode)editScene({{"action","add"},{"key",command==QuickCube?"cube":command==QuickSphere?"sphere":"directionalLight"}});return;}
        if(command==FindAsset){if(!consoleVisible||contentWindow){SetFocus(search);SendMessageW(search,EM_SETSEL,0,-1);}else{perform(ShowConsole);SetFocus(search);}return;}
        if(command>=ToolMove&&command<=ToolScale){if(sceneOpen()&&!sourceMode){viewport.selectTransformTool(command==ToolMove?"translate":command==ToolRotate?"rotate":"scale");updateToolButtons();}return;}
        if(command==PasteActor){pasteActors();return;}
        if(command==MoveAsset){moveSelectedAsset();return;}
        if(command>=SnapScaleFirst&&command<=SnapScaleLast){static const double scales[]={.1,.25,.5,1};snapScale=scales[command-SnapScaleFirst];snapOn=true;updateSnapMenu();saveLayout();statusText(L"크기 스냅을 바꿨어요.");return;}
        if(command>=SnapToggle&&command<=SnapAngleLast){
            static const double grids[]={.1,.25,.5,1,2},angles[]={5,15,45,90};
            if(command==SnapToggle)snapOn=!snapOn;else if(command<=SnapGridLast){snapGrid=grids[command-SnapGridFirst];snapOn=true;}else{snapAngle=angles[command-SnapAngleFirst];snapOn=true;}
            updateSnapMenu();saveLayout();statusText(snapOn?L"스냅을 켰어요.":L"스냅을 껐어요.");return;
        }
        if(command>=ScaleAuto&&command<=Scale200){static const double scales[]={0,1,1.25,1.5,1.75,2};userScale=scales[command-ScaleAuto];applyScale();saveLayout();return;}
        if(command>=PrefabApply&&command<=PrefabUnpack){
            if(sceneSelection.empty())throw std::runtime_error("프리팹 인스턴스를 선택하세요.");
            editScene({{"action",command==PrefabApply?"prefabApply":command==PrefabRevert?"prefabRevert":command==PrefabRefresh?"prefabRefresh":"prefabUnpack"},{"id",sceneSelection}});
            statusText(command==PrefabApply?L"프리팹에 적용했어요. 프리팹 문서도 저장하세요.":command==PrefabRevert?L"프리팹 변경을 되돌렸어요.":command==PrefabRefresh?L"프리팹과 다시 동기화했어요.":L"프리팹 연결을 풀었어요.");return;
        }
        if(playProcess&&(command==OpenProject||command==NewProject||(command>=RecentBase&&std::size_t(command-RecentBase)<recent.size())))
            throw std::runtime_error("플레이를 중지한 뒤 프로젝트를 바꾸세요.");
        if(command>=SortByName&&command<=SortBySize){browserSort=command-SortByName;sortEntries();if(files){ListView_SetItemCountEx(files,int(entries.size()),0);InvalidateRect(files,nullptr,TRUE);}updateBrowserViewMenu();saveLayout();return;}
        if(command>=TileSmall&&command<=TileHuge){static const double scales[]={.75,1,1.5,2};setTileScale(scales[command-TileSmall]);saveLayout();return;}
        if(command==ViewportScreenshot){if(!sceneOpen()&&document.value("kind",std::string())=="blueprint"&&!sourceMode){if(!graphSelection.empty())editGraph({{"event","edit"},{"action","breakpoint"},{"id",graphSelection}});return;}if(!sceneOpen()){statusText(L"장면을 열면 스크린샷을 찍을 수 있어요");return;}drawViewport({{"capture",true}});const auto shot=request("scene.screenshot",Json::object());lastScreenshot=shot.at("file").get<std::string>();statusText(wide("스크린샷 저장: "+fs::u8path(lastScreenshot).filename().u8string()).c_str());return;}
        if(command==ShowAbout){showAbout();return;}
        if(command==ShowWorldMap){showWorldMap();return;}
        if(command==BakePlacement){if(sceneOpen()&&!sceneSelection.empty()){showDocument(request("scene.bakePlacement",{{"id",sceneSelection},{"expectedRevision",document.at("revision")}}));queueViewport();}return;}
        if(command==ShowPerformance){showProjectTools(ProjectToolsWindow::Mode::Performance);return;}
        if(command==ShowPublish){showProjectTools(ProjectToolsWindow::Mode::Publish);return;}
        if(command>=ShowTests&&command<=ShowEditorScripts){showProjectTools(ProjectToolsWindow::Mode(command-ShowTests));return;}
        if(command==LanguageKorean||command==LanguageEnglish){languageSaved=command==LanguageEnglish?"en":"ko";CheckMenuRadioItem(GetMenu(window),LanguageKorean,LanguageEnglish,command,MF_BYCOMMAND);saveLayout();statusText((languageSaved=="en")==hb::editor_english::enabled()?L"지금 언어 유지":L"편집기를 다시 시작하면 언어가 바뀌어요 / Restart the editor to change the language");return;}
        if(command==LightThemeToggle){lightThemeSaved=!lightThemeSaved;CheckMenuItem(GetMenu(window),LightThemeToggle,MF_BYCOMMAND|(lightThemeSaved?MF_CHECKED:MF_UNCHECKED));saveLayout();statusText(lightThemeSaved==lightTheme?L"지금 테마 유지":L"편집기를 다시 시작하면 테마가 바뀌어요");return;}
        if(command==MaximizeViewport){viewportMaximized=!viewportMaximized;CheckMenuItem(GetMenu(window),MaximizeViewport,MF_BYCOMMAND|(viewportMaximized?MF_CHECKED:MF_UNCHECKED));layout();queueViewport();return;}
        if(command==OpenLastToggle){openLast=!openLast;refreshRecent();saveLayout();statusText(openLast?L"시작할 때 마지막 프로젝트를 열어요.":L"시작할 때 프로젝트를 열지 않아요.");return;}
        if(command>=RecentBase&&std::size_t(command-RecentBase)<recent.size()){
            if(!closeDocumentWindows())return;
            captureSource();openProject(request("project.open",{{"file",recent.at(command-RecentBase).at("file")}}));return;
        }
        switch(command){
        case WidgetAnchor:{
            if(!widgetOpen()||sourceMode||widgetSelection.empty())return;
            const auto choice=chooseMenu({L"왼쪽 위",L"오른쪽 위",L"왼쪽 아래",L"오른쪽 아래",L"가운데",L"전체 늘이기",L"가로 늘이기"});
            if(!choice)return;
            const std::array<const char*,7> keys={"topLeft","topRight","bottomLeft","bottomRight","center","stretch","wide"};
            editWidget({{"action","anchor"},{"id",widgetSelection},{"key",keys.at(*choice)}});return;
        }
        case WidgetMobile:{
            if(!widgetOpen()||sourceMode)return;
            const auto choice=chooseMenu({L"조이스틱과 버튼",L"십자 키와 버튼"});
            if(choice)editWidget({{"action","mobile"},{"key",*choice==0?"Joystick":"DPad"}});
            return;
        }
        case NewCppClass:{
            captureSource();
            const auto name=inputName(L"C++ 클래스 이름",L"NewActor",80);
            if(name.empty())return;
            const auto parents=request("cpp.parents");std::vector<std::wstring> labels;
            for(const auto& parent:parents)labels.push_back(wide(parent));
            const auto parent=chooseMenu(labels);if(!parent)return;
            const auto destination=folder=="Source"||folder.rfind("Source/",0)==0?folder:std::string("Source");
            showDocument(request("cpp.create",{{"folder",destination},{"name",utf8(name)},{"parent",parents.at(*parent)}}));
            if(folder==destination)refreshFiles();else navigateFolder(destination);return;
        }
        case RenameAsset:{
            const int i=ListView_GetNextItem(files,-1,LVNI_SELECTED);
            if(i<0||i>=int(entries.size()))return;
            const auto entry=entries.at(i);
            const auto name=inputName(L"에셋 이름 바꾸기",wide(entry.at("name")),220);
            if(name.empty())return;
            request("content.rename",{{"path",entry.at("path")},{"name",utf8(name)}});
            refreshFiles();statusText(L"에셋 이름을 바꿨어요.");return;
        }
        case ExternalCpp:
            if(document.contains("path"))request("cpp.openExternal",{{"path",document.at("path")}});
            return;
        case CppBlueprint:{
            if(!document.contains("path"))return;
            captureSource();const auto classes=request("cpp.classes");
            std::vector<std::wstring> labels;
            for(const auto& row:classes.at("classes"))labels.push_back(wide(row));
            const auto choice=chooseMenu(labels);if(!choice)return;
            const auto name=inputName(L"블루프린트 이름",L"BP_"+labels.at(*choice),80);if(name.empty())return;
            const auto destination=folder=="Assets"||folder.rfind("Assets/",0)==0?folder:std::string("Assets");
            showDocument(request("cpp.blueprint",{{"folder",destination},{"name",utf8(name)},{"className",classes.at("classes").at(*choice)},{"headerPath",classes.at("headerPath")},{"sourcePath",classes.at("sourcePath")}}));
            if(folder==destination)refreshFiles();else navigateFolder(destination);return;
        }
        case CompileCpp:
            if(document.contains("path")){
                captureSource();request("cpp.build",{{"expectedRevision",document.at("revision")}});
                statusText(L"C++ 클래스를 컴파일하고 있어요.");SetTimer(window,9,150,nullptr);beginBusy(Command(0));
            }
            return;
        case ReloadCpp:
            captureSource();request("cpp.reload");
            statusText(L"실행 중인 게임에 C++을 적용하고 있어요.");SetTimer(window,9,150,nullptr);beginBusy(Command(0));return;
        case DebugCpp:{
            captureSource();const auto result=request("cpp.debug",{{"path",document.value("path",std::string())}});
            statusText(wide(result.at("message")).c_str());return;
        }
        case ShowAudioWaveform:case PlayAudioPreview:
            if(sourceMode||!audioAssetOpen())return;
            if(command==PlayAudioPreview&&audioPreviewPlaying){stopAudioPreview();return;}
            stopAudioPreview();
            assetCanvas.updateWaveform(request("asset.audioPreview",{{"play",command==PlayAudioPreview}}));
            audioPreviewPlaying=command==PlayAudioPreview;return;
        case PlaySpriteAnimation:
            if(sourceMode||document.value("kind",std::string())!="spriteanimation")return;
            if(spritePlayStart){stopSpritePreview();refreshImage();}
            else{spritePlayStart=GetTickCount64();spriteFrame=-1;spritePreviewTick();if(spritePlayStart)SetTimer(window,8,33,nullptr);}
            return;
        case EditSpriteFrames:{
            if(sourceMode||document.value("kind",std::string())!="spriteanimation")return;
            stopSpritePreview();
            const auto data=Json::parse(document.at("text").get<std::string>());
            const auto choice=chooseMenu({L"프레임 선택",L"스프라이트 추가",L"선택 프레임 길이",L"선택 프레임 앞으로",L"선택 프레임 삭제"});
            if(!choice)return;
            if(*choice==0){
                std::vector<std::wstring> names;
                for(const auto& frame:data.at("frames"))names.push_back(fs::u8path(frame.at("sprite").get<std::string>()).filename().wstring());
                const auto index=chooseMenu(names);if(index){imageIndex=unsigned(*index);refreshImage();}return;
            }
            Json input={{"index",imageIndex},{"expectedRevision",document.at("revision")}};
            if(*choice==1){
                const auto selected=pickFile(false,L"스프라이트",L".hbsprite.json",L"",projectRoot/L"Assets");
                if(selected.empty())return;
                const auto relative=fs::relative(fs::path(selected),projectRoot);
                if(relative.empty()||*relative.begin()!=L"Assets")throw std::runtime_error("프로젝트의 스프라이트를 선택하세요.");
                input["action"]="add";input["asset"]=utf8(relative.generic_wstring());imageIndex=unsigned(data.at("frames").size());
            }else{
                if(imageIndex>=data.at("frames").size())return;
                if(*choice==2){
                    const auto duration=inputName(L"프레임 길이 (초)",wide(data.at("frames").at(imageIndex).at("duration").dump()),12);
                    if(duration.empty())return;
                    input["action"]="duration";input["duration"]=Json::parse(utf8(duration));
                }else if(*choice==3){if(!imageIndex)return;input["action"]="up";--imageIndex;}
                else{input["action"]="delete";if(imageIndex>0)--imageIndex;}
            }
            showDocument(request("spriteAnimation.edit",input));return;
        }
        case EditTileBrush:{
            if(sourceMode||!tilemapOpen())return;
            const auto options=request("tilemap.view",{{"columns",1},{"rows",1}}).at("layers");
            std::vector<std::wstring> names;
            for(const auto& layer:options)names.push_back(wide(layer.at("name")));
            const auto layer=chooseMenu(names);if(!layer)return;
            const auto tool=chooseMenu({L"붓",L"지우개",L"사각형",L"채우기"});if(!tool)return;
            const auto index=inputName(L"타일 번호",std::to_wstring(tileIndex),7);if(index.empty())return;
            std::size_t count=0;const auto value=std::stoi(index,&count);
            if(count!=index.size()||value<0||value>1048575)throw std::runtime_error("타일 번호를 확인하세요.");
            const std::array<const char*,4> tools={"brush","erase","rectangle","fill"};
            tileLayer=options.at(*layer).at("id");tileTool=tools.at(*tool);tileIndex=value;return;
        }
        case ConfigureWorld:configureWorld();return;
        case EditWorld:editWorldAsset();return;
        case MeshAdvanced:editAdvancedMesh();return;
        case MeshUVView:
            if(document.value("kind",std::string())=="mesh"&&!sourceMode){
                const auto view=chooseMenu({L"3D 미리보기",L"UV0",L"UV1"});if(!view)return;
                meshUVOpen=*view!=0;meshUVChannel=meshUVOpen?unsigned(*view-1):0;meshUVCenter=nullptr;meshUVZoom=1;
                layout();
            }
            return;
        case MeshUVFit:if(meshUVOpen){meshUVCenter=nullptr;refreshMeshUV();}return;
        case MeshAtlasStart:startMeshAtlas();return;
        case MeshAtlasCancel:
            if(meshAtlasRunning){request("world.meshAtlasCancel");meshAtlasRunning=false;KillTimer(window,12);statusText(L"UV 작업을 취소했어요.");}
            return;
        case DenseCancel:if(request("mesh.denseCancel").value("canceled",0)){denseBuilding=false;statusText(uiText(L"고밀도 메시 만들기를 취소했어요.").c_str());}return;
        case MeshSelection:
            if(document.value("kind",std::string())=="mesh"&&!sourceMode){
                const auto mode=chooseMenu({L"면",L"간선",L"정점"});if(!mode)return;
                meshSelectionMode=unsigned(*mode);clearWorldMeshSelection();queuePreview();
            }
            return;
        case ShowCurve:
            if(document.value("kind",std::string())!="sequenceasset"||sourceMode)return;
            if(curveView){assetCanvas.updateTimeline(request("timeline.read"));curveView=false;timelineChannel=-1;}
            else{
                if(timelineTrack.empty()){statusText(L"타임라인에서 곡선 트랙을 선택하세요.");return;}
                assetCanvas.updateCurve(request("timeline.curveGraph",{{"track",timelineTrack}}));curveView=true;refreshCurveHandles();
            }
            return;
        case EditSequenceCurve:{
            if(sourceMode||document.value("kind",std::string())!="sequenceasset"||timelineTrack.empty())return;
            const auto options=request("timeline.curveOptions",{{"track",timelineTrack},{"index",timelineKey}});
            const auto selected=chooseMenu({L"키 보간",L"이전 범위",L"이후 범위",L"트랙 곡선 도구"});
            if(!selected)return;
            const std::array<const char*,4> keys={"interpolation","preInfinity","postInfinity","tool"};
            const auto& items=options.at(*selected==0?"interpolation":*selected==3?"tools":"infinity");
            if(items.empty()){statusText(L"곡선 키 또는 값 트랙을 선택하세요.");return;}
            std::vector<std::wstring> labels;
            for(const auto& item:items)labels.push_back(wide(item));
            const auto choice=chooseMenu(labels);if(!choice)return;
            showDocument(request("timeline.curveEdit",{{"track",timelineTrack},{"index",timelineKey},{"key",keys.at(*selected)},
                {"value",items.at(*choice)},{"expectedRevision",document.at("revision")}}));
            return;
        }
        case EditTransition:{
            if(sourceMode||document.value("kind",std::string())!="animgraph"||view.rfind("machine:",0)!=0)return;
            const auto transitions=request("graph.transitions",{{"view",view}});
            std::vector<std::wstring> labels;
            for(const auto& transition:transitions)labels.push_back(wide(transition.at("label")));
            if(labels.empty()){statusText(L"그래프에서 상태를 연결해 전이를 먼저 추가하세요.");return;}
            const auto choice=chooseMenu(labels);if(!choice)return;
            selectedTransition=transitions.at(*choice).at("id");graphSelection.clear();fieldPath=Json::array();
            refreshForm();layout();return;
        }
        case PlayScene:if(playProcess&&atBreakpoint)continuePlay(0);else startPlay();return;
        case EditTakeInheritance:{
            if(document.value("kind",std::string())!="takepreset")return;
            const auto choice=chooseMenu({L"상위 프리셋 선택",L"그룹별 상속·재정의",L"유효 설정을 복사하고 상속 해제"});if(!choice)return;
            Json input={{"expectedRevision",document.at("revision")}};
            if(*choice==0){
                const auto parent=chooseProjectAsset(L"상위 녹화 프리셋",L".hbtakepreset.json");if(parent.empty())return;
                input.update({{"action","parent"},{"parent",parent}});
            }else if(*choice==1){
                const auto data=Json::parse(document.at("text").get<std::string>());
                if(!data.contains("parentPreset"))throw std::runtime_error("먼저 상위 프리셋을 선택하세요.");
                const std::vector<std::string> keys={"fps","tolerance","settings","sources","clock"};
                std::vector<std::wstring> labels={L"FPS",L"키 오차",L"녹화 설정",L"녹화 소스",L"녹화 시계"};
                const auto& overrides=data.at("overrides");
                const auto enabled=[&](std::size_t i){return std::find(overrides.begin(),overrides.end(),keys.at(i))!=overrides.end();};
                for(std::size_t i=0;i<keys.size();++i)labels.at(i)=(enabled(i)?L"재정의 · ":L"상속 · ")+labels.at(i);
                const auto field=chooseMenu(labels);if(!field)return;
                input.update({{"action","override"},{"group",keys.at(*field)},{"enabled",!enabled(*field)}});
            }else input["action"]="flatten";
            showDocument(request("take.preset.edit",input));return;
        }
        case ApplyTakePreset:case CreateTakePreset:{
            if(document.value("kind",std::string())!="sequenceasset")return;
            Json input={{"expectedRevision",document.at("revision")}};
            if(command==ApplyTakePreset){
                const auto preset=chooseProjectAsset(L"시퀀스에 적용할 녹화 프리셋",L".hbtakepreset.json");if(preset.empty())return;
                input["presetAsset"]=preset;
                showDocument(request("take.preset.apply",input));
            }else{
                const auto name=inputName(L"새 녹화 프리셋 이름",L"TakePreset",80);if(name.empty())return;
                input["name"]=utf8(name);showDocument(request("take.preset.fromSequence",input));refreshFiles();
            }
            return;
        }
        case RecordTake:{
            if(playProcess||!sceneOpen())return;
            const auto name=inputName(L"시퀀스 녹화 이름",L"Take",70);
            if(name.empty())return;
            if(name.find_first_of(L"/\\:<>?\"|*")!=std::wstring::npos)throw std::runtime_error("시퀀스 파일 이름을 확인하세요.");
            const auto targets=chooseMenu({L"선택한 오브젝트",L"장면의 모든 오브젝트"});if(!targets)return;
            const auto preset=chooseMenu({L"트랜스폼",L"트랜스폼과 컴포넌트 속성",L"녹화 프리셋 에셋"});if(!preset)return;
            auto profile=*preset==0?std::string("transform"):std::string("default");
            if(*preset==2){profile=chooseProjectAsset(L"녹화 프리셋",L".hbtakepreset.json");if(profile.empty())return;}
            startPlay({},name,profile,*targets==1);return;
        }
        case RecordAudio:{
            if(playProcess||!sceneOpen())return;
            if(!audioOutput.empty()&&fs::is_regular_file(audioOutput))throw std::runtime_error("앞서 녹음한 WAV를 저장한 뒤 다시 시작하세요.");
            const auto name=inputName(L"녹음할 WAV 이름",L"GameMix",100);
            if(name.empty())return;
            if(name.find_first_of(L"/\\:<>?\"|*")!=std::wstring::npos||name.back()==L'.'||name.back()==L' ')
                throw std::runtime_error("녹음 파일 이름을 확인하세요.");
            startPlay({},{},"transform",false,name);return;
        }
        case SaveCapturedMix:if(!playProcess)finishAudioCapture();return;
        case StopPlay:stopPlay();return;
        case ContinuePlay:continuePlay(0);return;
        case StepPlay:continuePlay(1);return;
        case StepOverPlay:continuePlay(2);return;
        case StepOutPlay:continuePlay(3);return;
        case DebugObject:chooseDebugObject();return;
        case InspectPlay:inspectPlay(true);return;
        case OpenProject:case NewProject:{
            std::string templateId;
            if(command==NewProject){
                const auto choice=chooseMenu({L"2D",L"3D",L"2D 게임플레이",L"3D 게임플레이",L"2D 슈터",L"정원",L"3D 예제 게임: 하늘 등대",L"2D 예제 게임: 별 토끼"});
                if(!choice)return;
                const std::array<std::string,8> templates={"2d","3d","gameplay2d","gameplay3d","shooter2d","garden","skylighthouse","starrabbit"};
                templateId=templates.at(*choice);
            }
            captureSource();const auto target=pickFile(command==NewProject,L"HBEngine 프로젝트",L".hbproject",L"새 프로젝트.hbproject");
            if(target.empty()||!closeDocumentWindows())return;
            const fs::path path(target);
            openProject(command==OpenProject?request("project.open",{{"file",utf8(target)}}):request("project.create",{{"name",utf8(path.stem().wstring())},{"directory",utf8(path.parent_path().wstring())},{"template",templateId}}));
            return;
        }
        case NewFolder:{
            if(projectRoot.empty())return;
            const auto name=inputName(L"새 폴더 이름");
            if(name.empty())return;
            navigateFolder(request("content.mkdir",{{"folder",folder},{"name",utf8(name)}}).at("path"));
            return;
        }
        case NewAsset:{
            if(projectRoot.empty())return;
            captureSource();
            const auto kinds=request("content.types");
            HMENU menu=CreatePopupMenu();
            for(std::size_t i=0;i<kinds.size();++i)AppendMenuW(menu,MF_STRING,i+1,wide(kinds.at(i).at("label")).c_str());
            POINT at{12,68};ClientToScreen(window,&at);
            const auto choice=TrackPopupMenu(hb::editor_english::translateMenu(menu),TPM_RETURNCMD|TPM_NONOTIFY,at.x,at.y,0,window,nullptr);
            DestroyMenu(menu);
            if(!choice)return;
            const auto& kind=kinds.at(choice-1);const auto suffix=wide(kind.at("suffix"));
            const auto start=projectRoot/(folder.empty()?fs::path(L"Assets"):fs::u8path(folder));
            const auto selected=pickFile(true,wide(kind.at("label")),suffix,wide(kind.at("prefix"))+L"New"+suffix,start);
            if(selected.empty())return;
            const fs::path file(selected);const auto parent=file.parent_path().lexically_relative(projectRoot);
            if(parent.empty()||parent==L"."||parent.begin()->wstring()==L".."||file.filename().wstring().size()<=suffix.size()||_wcsicmp(file.filename().wstring().substr(file.filename().wstring().size()-suffix.size()).c_str(),suffix.c_str()))
                throw std::runtime_error("프로젝트 안에서 에셋 이름과 확장자를 선택하세요.");
            const auto name=file.filename().wstring().substr(0,file.filename().wstring().size()-suffix.size());
            showDocument(request("content.create",{{"folder",utf8(parent.generic_wstring())},{"kind",kind.at("kind")},{"name",utf8(name)}}));
            refreshFiles();return;
        }
        case ImportAsset:{
            if(projectRoot.empty())return;
            const auto destination=folder=="Assets"||folder.rfind("Assets/",0)==0?folder:"Assets";
            const auto selected=pickFile(false,L"가져올 파일",L"",L"",projectRoot/fs::u8path(destination));
            if(selected.empty())return;
            const auto result=request("content.import",{{"folder",destination},{"file",utf8(selected)}});
            refreshFiles();SetWindowTextW(status,wide(result.at("path")).c_str());return;
        }
        case Save:
            saveCurrent();return;
        case CloseDocument:
            if(document.contains("path")){const auto closing=document.at("path").get<std::string>();
                if(closeDocumentWindows(closing)&&confirmClose()){showDocument(request("document.close",{{"path",closing},{"discard",true}}));closedTabs.push_back(closing);if(closedTabs.size()>20)closedTabs.erase(closedTabs.begin());}}
            return;
        // Tab menu: close others / to the right / all (each with the usual save prompt; Cancel stops), reopen the last closed tab.
        case CloseOtherTabs:case CloseTabsRight:case CloseAllTabs:{
            const auto all=document.value("tabs",Json::array());const int keep=tabMenuIndex>=0?tabMenuIndex:TabCtrl_GetCurSel(tabs);tabMenuIndex=-1;
            std::vector<std::string> paths;for(int i=0;i<int(all.size());++i)if(command==CloseAllTabs||(command==CloseOtherTabs&&i!=keep)||(command==CloseTabsRight&&i>keep))paths.push_back(all.at(std::size_t(i)).at("path").get<std::string>());
            const auto kept=command!=CloseAllTabs&&keep>=0&&keep<int(all.size())?all.at(std::size_t(keep)).at("path").get<std::string>():std::string();
            for(const auto& path:paths)if(!closeTabPath(path))break;
            if(!kept.empty()&&document.value("path",std::string())!=kept){captureSource();showDocument(request("document.open",{{"path",kept}}));}
            return;}
        case ReopenClosedTab:
            while(!closedTabs.empty()){const auto path=closedTabs.back();closedTabs.pop_back();try{captureSource();showDocument(request("document.open",{{"path",path}}));return;}catch(const std::exception&){}}
            statusText(L"다시 열 닫은 탭이 없어요.");return;
        case PinDocument:openDocumentWindow();return;
        case SplitDocument:case SplitDocumentBelow:
            if(document.contains("path")){captureSource();openDocumentWindow(document,{{"split",true},{"below",command==SplitDocumentBelow},{"view",view},{"source",sourceMode}});}
            return;
        case Undo:case Redo:
            if(command==Undo&&sourceChanged&&SendMessageW(source,EM_CANUNDO,0,0)){SendMessageW(source,EM_UNDO,0,0);return;}
            if(document.contains("path")){captureSource();showDocument(request(command==Undo?"editor.undo":"editor.redo"));}return;
        case Detach:
            if(detached){SendMessageW(detached,WM_CLOSE,0,0);return;}
            if(!document.contains("path"))return;
            detached=CreateWindowExW(WS_EX_TOOLWINDOW,L"HBEngine.NativeAuthoring",L"HBEngine 문서",WS_OVERLAPPEDWINDOW,CW_USEDEFAULT,CW_USEDEFAULT,S(900),S(650),window,nullptr,instance,this);
            if(!detached)throw std::runtime_error("문서 창을 분리하지 못했어요.");
            attachDocument(detached);
            if(acceptance)SetWindowPos(detached,nullptr,-20000,-20000,0,0,SWP_NOSIZE|SWP_NOZORDER|SWP_NOACTIVATE|SWP_SHOWWINDOW);
            else ShowWindow(detached,SW_SHOW);
            return;
        case DetachContent:
            if(contentWindow){SendMessageW(contentWindow,WM_CLOSE,0,0);return;}
            contentWindow=CreateWindowExW(WS_EX_TOOLWINDOW,L"HBEngine.NativeAuthoring",L"콘텐츠 브라우저",WS_OVERLAPPEDWINDOW|WS_CLIPCHILDREN,CW_USEDEFAULT,CW_USEDEFAULT,S(490),S(670),window,nullptr,instance,this);
            if(!contentWindow)throw std::runtime_error("콘텐츠 브라우저 창을 열지 못했어요.");
            attachBrowser(contentWindow);
            if(acceptance)SetWindowPos(contentWindow,nullptr,-20000,-20000,0,0,SWP_NOSIZE|SWP_NOZORDER|SWP_NOACTIVATE|SWP_SHOWWINDOW);
            else ShowWindow(contentWindow,SW_SHOW);
            return;
        case ShowConsole:
            {const auto slot=dockSlotOf("log");if(dockActive[slot]=="log"){const auto& list=dockSlots[slot];for(const auto& panel:list)if(panel!="log"){dockActive[slot]=panel;break;}}else dockActive[slot]="log";}
            if(dockActive[dockSlotOf("log")]=="log")console.update({{"items",logItems},{"revision",++logRevision}});
            layout();return;
        case ToggleSource:captureSource();stopSpritePreview();sourceMode=!sourceMode;layout();if(imageOpen()&&!sourceMode)refreshImage();return;
        case PickImageView:{
            if(!imageOpen()||document.at("kind")=="sprite"||document.at("kind")=="spriteanimation")return;
            const auto data=Json::parse(document.at("text").get<std::string>());
            std::vector<std::wstring> levels;
            const auto mips=data.value("mips",Json::array());
            for(std::size_t i=0;i<=mips.size();++i)levels.push_back(L"밉 "+std::to_wstring(i));
            const auto level=chooseMenu(levels);if(!level)return;
            const auto& images=*level==0?data.at("images"):mips.at(*level-1).at("images");
            std::vector<std::wstring> names;
            for(const auto& name:images)names.push_back(wide(name));
            const auto index=chooseMenu(names);if(!index)return;
            imageIndex=unsigned(*index);imageLevel=unsigned(*level);refreshImage();return;
        }
        case AddActor:case AddComponent:{
            if(!sceneOpen()||sourceMode||(command==AddComponent&&sceneSelection.empty()))return;
            const auto catalog=request("scene.catalog");const auto& choices=catalog.at(command==AddActor?"placements":"components");
            HMENU menu=CreatePopupMenu();
            std::map<std::string,HMENU> groups;
            for(std::size_t i=0;i<choices.size();++i){
                const auto& choice=choices.at(i);
                auto parent=menu;
                if(command==AddActor){
                    const auto group=choice.at("group").get<std::string>();
                    if(!groups.count(group)){
                        const auto category=CreatePopupMenu();groups.emplace(group,category);
                        AppendMenuW(menu,MF_POPUP,UINT_PTR(category),wide(group).c_str());
                    }
                    parent=groups.at(group);
                }
                AppendMenuW(parent,MF_STRING,i+1,wide(command==AddActor?choice.at("label"):choice).c_str());
            }
            POINT at{};GetCursorPos(&at);
            const auto chosen=TrackPopupMenu(hb::editor_english::translateMenu(menu),TPM_RETURNCMD|TPM_NONOTIFY,at.x,at.y,0,window,nullptr);
            DestroyMenu(menu);
            if(chosen){
                const auto& choice=choices.at(chosen-1);
                editScene({{"action",command==AddActor?"add":"component"},{"id",sceneSelection},{"key",command==AddActor?choice.at("id"):choice}});
            }
            return;
        }
        case DeleteActor:
            if(!sceneSelection.empty())editScene({{"action","delete"},{"id",sceneSelection},{"ids",selectedIds()}});
            return;
        case DuplicateActor:
            if(!sceneSelection.empty())editScene({{"action","duplicate"},{"id",sceneSelection},{"ids",selectedIds()}});
            return;
        case FocusActor:queueViewport({{"command","focus"}});return;
        case TranslateActor:case RotateActor:case ScaleActor:
            if(sceneOpen()&&!sourceMode)viewport.selectTransformTool(command==TranslateActor?"translate":command==RotateActor?"rotate":"scale");
            return;
        case AddSequenceTrack:{
            if(document.value("kind",std::string())!="sequenceasset"||sourceMode)return;
            const auto types=request("timeline.trackTypes");
            std::vector<std::wstring> labels;
            for(const auto& type:types)labels.push_back(wide(type));
            const auto selection=chooseMenu(labels);
            if(selection)showDocument(request("timeline.edit",{{"action","trackAdd"},{"type",types.at(*selection)},{"expectedRevision",document.at("revision")}}));
            return;
        }
        case WideBrowser:browsePercent=browsePercent==24?34:24;layout();return;
        case WideInspector:inspectorPercent=inspectorPercent==25?38:25;layout();return;
        case ResetLayout:
            browsePercent=24;inspectorPercent=25;splitPercent=lowerSplitPercent=43;consoleVisible=false;
            dockSlots={{"left",{"outliner"}},{"right",{"details"}},{"bottom",{"content","log","history","profiler","source"}}};dockActive={{"left","outliner"},{"right","details"},{"bottom","content"}};dockLeft=dockRight=dockBottom=0;
            if(detached)SendMessageW(detached,WM_CLOSE,0,0);
            if(contentWindow)SendMessageW(contentWindow,WM_CLOSE,0,0);
            layout();return;
        case Recovery:recoverAssets();return;
        case ModelSettings:
            if(modelOpen()){fieldPath=Json::array({"settings"});refreshForm();layout();}return;
        case ModelFocus:
            if(modelOpen()||worldOpen()){previewOpen=true;layout();drawPreview({{"command","focus"}});}return;
        case ModelSubassets:
            if(modelOpen())editModelSubasset();return;
        case ModelReimport:
            if(modelOpen()){captureSource();showDocument(request("modelimport.reimport",{{"expectedRevision",document.at("revision")}}));refreshFiles();}return;
        case PreviewAsset:
            if(canPreview()){
                previewOpen=!previewOpen;
                if(!previewOpen)request("asset.previewClose");
                layout();
            }
            return;
        case CheckBuild:case BuildGame:case BuildServer:case EditBuildProfile:case CopyBuildProfile:case DeleteBuildProfile:{
            if(projectRoot.empty()||building)return;
            captureSource();
            const auto settings=request("project.buildProfiles");const auto& profiles=settings.at("profiles");
            std::vector<std::wstring> labels;
            for(const auto& profile:profiles)labels.push_back(wide(profile.at("name")));
            const auto choice=chooseMenu(labels);
            if(!choice)return;
            const auto& profile=profiles.at(*choice);
            if(command==CopyBuildProfile||command==DeleteBuildProfile){
                Json input={{"id",profile.at("id")},{"expectedRevision",settings.at("revision")}};
                if(command==DeleteBuildProfile){
                    if(MessageBoxW(window,L"선택한 빌드 프로필을 삭제할까요?",L"HBEngine",MB_YESNO|MB_ICONWARNING)!=IDYES)return;
                    input["action"]="delete";
                }else{
                    const auto id=inputName(L"새 프로필 ID",wide(profile.at("id"))+L"-copy",40);
                    if(id.empty())return;
                    const auto name=inputName(L"새 프로필 이름",wide(profile.at("name"))+L" 복사본",80);
                    if(name.empty())return;
                    input["action"]="copy";input["newId"]=utf8(id);input["changes"]={{"name",utf8(name)}};
                }
                request("project.buildProfileSave",input);statusText(L"빌드 프로필을 저장했어요.");return;
            }
            if(command==EditBuildProfile){
                const auto changes=editBuildProfile(profile,settings.at("effective").at(profile.at("id").get<std::string>()));
                if(changes.empty())return;
                request("project.buildProfileSave",{{"id",profile.at("id")},{"expectedRevision",settings.at("revision")},{"changes",changes}});
                statusText(L"빌드 프로필을 저장했어요.");return;
            }
            if(std::any_of(documentWindows.begin(),documentWindows.end(),[](const auto& pane){return pane.second.draft;}))
                throw std::runtime_error("빌드하기 전에 독립 창에서 편집한 문서를 저장하세요.");
            statusText(command==CheckBuild?L"빌드 검사 중":L"패키징 중");
            request("project.build",{{"id",profile.at("id")},{"expectedRevision",settings.at("revision")},{"dryRun",command==CheckBuild},{"server",command==BuildServer}});
            building=true;checkingBuild=command==CheckBuild;SetTimer(window,4,350,nullptr);beginBusy(CancelBuild);
            return;
        }
        case ShowBuildReport:if(!projectRoot.empty())showBuildReport();return;
        case RunBuild:if(!projectRoot.empty())request("project.buildRun");return;
        case CancelBuild:if(building)request("project.buildCancel");return;
        case AddWidget:{
            if(!widgetOpen()||sourceMode)return;
            const auto kinds=request("widget.catalog");
            const auto menu=CreatePopupMenu();
            for(std::size_t i=0;i<kinds.size();++i)AppendMenuW(menu,MF_STRING,i+1,wide(kinds.at(i).at("label")).c_str());
            POINT at{};GetCursorPos(&at);
            const auto choice=TrackPopupMenu(hb::editor_english::translateMenu(menu),TPM_RETURNCMD|TPM_NONOTIFY,at.x,at.y,0,window,nullptr);
            DestroyMenu(menu);
            if(choice)editWidget({{"action","add"},{"id",widgetSelection},{"key",kinds.at(choice-1).at("id")}});
            return;
        }
        case Up:
            if(!folder.empty()){const auto at=folder.rfind('/');navigateFolder(at==std::string::npos?"":folder.substr(0,at));}return;
        case FolderBack:case FolderForward:{
            if(command==FolderBack&&folderPosition>0)--folderPosition;
            else if(command==FolderForward&&folderPosition+1<folderHistory.size())++folderPosition;
            else return;
            folder=folderHistory[folderPosition];showFolder();return;
        }
        case FolderPath:{
            if(projectTitle.empty())return;
            std::vector<std::wstring> labels={L"프로젝트"};std::vector<std::string> paths={""};
            for(std::size_t i=folder.find('/');i!=std::string::npos;i=folder.find('/',i+1)){
                paths.push_back(folder.substr(0,i));labels.push_back(wide(paths.back()));
            }
            if(!folder.empty()){paths.push_back(folder);labels.push_back(wide(folder));}
            if(const auto choice=chooseMenu(labels))navigateFolder(paths.at(*choice));
            return;
        }
        case AddNode:{
            if(!document.value("graph",false))return;
            const auto index=SendMessageW(palette,CB_GETCURSEL,0,0);if(index<0)return;
            auto event=graph.spawnPosition();event["action"]="add";event["key"]=model.at("palette").at(index).at("id");event["id"]=graphSelection;
            if(event.at("key")=="functionCall"){
                const auto asset=chooseProjectAsset(L"머테리얼 함수",L".hbmaterialfunction.json");
                if(asset.empty())return;
                event["asset"]=asset;
            }
            editGraph(std::move(event));return;
        }
        case RefreshMaterialFunction:
            if(!graphSelection.empty()&&document.value("graph",false)&&!gameplayGraphOpen()&&document.value("kind",std::string())!="blueprint")
                editGraph({{"action","refreshFunction"},{"id",graphSelection}});
            return;
        case EditSymbol:{
            if(document.value("kind",std::string())!="blueprint"||sourceMode)return;
            const auto members=request("blueprint.members");
            std::vector<std::wstring> labels;std::vector<std::pair<Json,bool>> entries;
            for(const auto* collection:{"dispatchers","interfaces"})for(const auto& symbol:members.at(collection)){
                const bool dispatcher=std::string(collection)=="dispatchers";
                labels.push_back((dispatcher?L"디스패처 · ":L"인터페이스 · ")+wide(symbol.at("name")));
                entries.push_back({symbol,dispatcher});
            }
            const auto selected=chooseMenu(labels);if(!selected)return;
            const auto& [symbol,dispatcher]=entries.at(*selected);
            const auto direction=dispatcher?std::optional<std::size_t>(0):chooseMenu({L"입력 핀",L"출력 핀"});if(!direction)return;
            const auto field=*direction?"outputs":"inputs";
            auto ports=symbol.at(field);
            std::vector<std::wstring> actions={L"핀 추가"};
            for(const auto& pin:ports)actions.push_back(wide(pin.at("label")));
            const auto action=chooseMenu(actions);if(!action)return;
            if(*action==0){
                const auto name=inputName(L"핀 이름");if(name.empty())return;
                std::vector<std::wstring> types;for(const auto& row:members.at("types"))types.push_back(wide(row.at("label")));
                const auto type=chooseMenu(types);if(!type)return;
                const auto container=chooseMenu({L"단일 값",L"배열"});if(!container)return;
                const auto pin=request("blueprint.newPort",{{"label",utf8(name)},{"type",members.at("types").at(*type).at("id")},{"array",*container==1}});
                ports.push_back(pin);
            }else{
                const auto edit=chooseMenu({L"핀 이름 변경",L"핀 삭제"});if(!edit)return;
                if(*edit==1)ports.erase(ports.begin()+(*action-1));
                else{auto& pin=ports.at(*action-1);const auto name=inputName(L"핀 이름",wide(pin.at("label")));if(name.empty())return;pin["label"]=utf8(name);}
            }
            showDocument(request("blueprint.symbolPorts",{{"id",symbol.at("id")},{"direction",field},{"ports",std::move(ports)},{"expectedRevision",document.at("revision")}}));
            return;
        }
        case EditVariables:editVariables();return;
        case AddBookmark:if(document.value("kind",std::string())=="blueprint"&&!sourceMode)if(const auto name=inputName(L"책갈피 이름");!name.empty())addBookmark(name);return;
        case GoBookmark:case DeleteBookmark:useBookmark(command==DeleteBookmark);return;
        case CompareGraph:{if(document.value("kind",std::string())!="blueprint"||sourceMode)return;const auto against=chooseMenu({L"저장된 파일과 비교",L"마지막 커밋과 비교"});if(against)compareGraph(*against?"commit":"saved");return;}
        case NextGraphChange:if(diffShown())showChange((diffAt+1)%diffRows.size());else statusText(L"편집 메뉴에서 블루프린트 변경을 먼저 비교하세요.");return;
        case AddVariable:case AddLocalVariable:case AddFunction:case AddMacro:case AddDispatcher:case AddInterface:{
            if(document.value("kind",std::string())!="blueprint"||sourceMode)return;
            const auto members=request("blueprint.members");
            Json type="float";
            if(command==AddVariable||command==AddLocalVariable){
                const auto& types=members.at("types");const auto menu=CreatePopupMenu();
                for(std::size_t i=0;i<types.size();++i)AppendMenuW(menu,MF_STRING,i+1,wide(types.at(i).at("label")).c_str());
                POINT at{};GetCursorPos(&at);
                const auto choice=TrackPopupMenu(hb::editor_english::translateMenu(menu),TPM_RETURNCMD|TPM_NONOTIFY,at.x,at.y,0,window,nullptr);
                DestroyMenu(menu);
                if(!choice)return;
                type=types.at(choice-1).at("id");
            }
            const auto name=inputName(command==AddVariable?L"변수 이름":command==AddLocalVariable?L"로컬 변수 이름":command==AddFunction?L"함수 이름":command==AddMacro?L"매크로 이름":command==AddDispatcher?L"디스패처 이름":L"인터페이스 이름");
            if(name.empty())return;
            if(command==AddLocalVariable){showDocument(request("blueprint.variableEdit",{{"action","add"},{"local",true},{"view",view},{"name",utf8(name)},{"type",type},{"expectedRevision",document.at("revision")}}));return;}
            auto changed=request("blueprint.memberAdd",{{"kind",command==AddVariable?"variable":command==AddFunction?"function":command==AddMacro?"macro":command==AddDispatcher?"dispatcher":"interface"},{"name",utf8(name)},{"type",type},{"expectedRevision",document.at("revision")}});
            if(command==AddFunction||command==AddMacro){view=changed.at("view");graph.resetView();graphSelection.clear();}
            showDocument(std::move(changed));return;
        }
        default:return;
        }
    }
    // Dark menu bar: Windows sends WM_UAHDRAWMENU (0x91) / WM_UAHDRAWMENUITEM (0x92) to themed menu bars; older systems keep the light bar.
    struct UahMenu{HMENU menu;HDC dc;DWORD flags;};struct UahItem{DRAWITEMSTRUCT draw;UahMenu menu;struct{int position;BYTE metrics[32];DWORD popup[5];}item;};
    bool drawMenuBar(HWND owner,UINT message,WPARAM w,LPARAM l,LRESULT& result){
        if(message==0x0091){const auto& m=*reinterpret_cast<const UahMenu*>(l);MENUBARINFO bar{sizeof(bar)};if(!GetMenuBarInfo(owner,OBJID_MENU,0,&bar))return false;RECT frame{};GetWindowRect(owner,&frame);OffsetRect(&bar.rcBar,-frame.left,-frame.top);bar.rcBar.top-=1;FillRect(m.dc,&bar.rcBar,bgBrush);result=TRUE;return true;}
        if(message==0x0092){
            auto& d=*reinterpret_cast<UahItem*>(l);wchar_t label[128]{};MENUITEMINFOW info{sizeof(info)};info.fMask=MIIM_STRING;info.dwTypeData=label;info.cch=127;GetMenuItemInfoW(d.menu.menu,d.item.position,TRUE,&info);
            const bool hot=(d.draw.itemState&(ODS_HOTLIGHT|ODS_SELECTED))!=0;static const HBRUSH hotBrush=CreateSolidBrush(menuHotColor);
            FillRect(d.menu.dc,&d.draw.rcItem,hot?hotBrush:bgBrush);SetBkMode(d.menu.dc,TRANSPARENT);SetTextColor(d.menu.dc,(d.draw.itemState&ODS_INACTIVE)?mutedColor:textColor);
            DrawTextW(d.menu.dc,label,-1,&d.draw.rcItem,DT_CENTER|DT_SINGLELINE|DT_VCENTER|((d.draw.itemState&ODS_NOACCEL)?DT_HIDEPREFIX:0));result=TRUE;return true;
        }
        if(message==WM_NCPAINT||message==WM_NCACTIVATE){
            result=DefWindowProcW(owner,message,w,l);
            MENUBARINFO bar{sizeof(bar)};if(!GetMenu(owner)||!GetMenuBarInfo(owner,OBJID_MENU,0,&bar))return true;
            RECT client{};GetClientRect(owner,&client);MapWindowPoints(owner,nullptr,reinterpret_cast<POINT*>(&client),2);RECT frame{};GetWindowRect(owner,&frame);OffsetRect(&client,-frame.left,-frame.top);
            RECT line=client;line.bottom=line.top;line.top--;HDC dc=GetWindowDC(owner);FillRect(dc,&line,bgBrush);ReleaseDC(owner,dc);return true;
        }
        return false;
    }
    LRESULT event(HWND owner,UINT message,WPARAM w,LPARAM l){
        if(owner==window&&(message==0x0091||message==0x0092||message==WM_NCPAINT||message==WM_NCACTIVATE)){LRESULT result=0;if(drawMenuBar(owner,message,w,l,result))return result;}
        if(message==WM_CREATE){const BOOL dark=!lightTheme;DwmSetWindowAttribute(owner,20/*DWMWA_USE_IMMERSIVE_DARK_MODE*/,&dark,sizeof(dark));}
        if(message==WM_CTLCOLOREDIT||message==WM_CTLCOLORLISTBOX){SetTextColor(HDC(w),textColor);SetBkColor(HDC(w),fieldColor);return LRESULT(fieldBrush);}
        if(message==WM_CTLCOLORSTATIC||message==WM_CTLCOLORBTN){SetTextColor(HDC(w),HWND(l)==status?faintColor:textColor);SetBkColor(HDC(w),bgColor);return LRESULT(bgBrush);}
        if(owner==window&&message==redockMessage){redockDocument(reinterpret_cast<HWND>(w));return 0;}
        if(const auto it=documentWindows.find(owner);it!=documentWindows.end()){
            try{return documentWindowEvent(owner,it->second,message,w,l);}
            catch(const std::exception& error){SetWindowTextW(it->second.status,wide(std::string(error.what())).c_str());return 0;}
        }
        if(owner!=window&&owner!=detached&&owner!=contentWindow)return DefWindowProcW(owner,message,w,l);
        if(moveDivider(owner,message,l))return 0;
        if(message==WM_SETCURSOR&&LOWORD(l)==HTCLIENT){
            POINT point{};GetCursorPos(&point);ScreenToClient(owner,&point);
            const auto part=dividerAt(owner,point.x,point.y);
            if(part!=Divider::None){SetCursor(LoadCursorW(nullptr,part==Divider::LowerDocuments||part==Divider::DockBottom||part==Divider::Documents&&splitBelow?IDC_SIZENS:IDC_SIZEWE));return TRUE;}
        }
        if(message==WM_DPICHANGED){
            const auto& rect=*reinterpret_cast<const RECT*>(l);
            SetWindowPos(owner,nullptr,rect.left,rect.top,rect.right-rect.left,rect.bottom-rect.top,SWP_NOZORDER|SWP_NOACTIVATE);
            if(owner==window)applyScale();
            return 0;
        }
        if(message==WM_SIZE){layout();return 0;}
        if(message==WM_TIMER&&w==1){KillTimer(window,1);refreshFiles();return 0;}
        if(message==WM_TIMER&&w==13&&owner==window){autosaveNow();return 0;}
        if(message==WM_APP+46&&owner==window){if(!acceptance)try{offerAutosaves();}catch(const std::exception& error){report(error);}return 0;}
        if(message==WM_APP+44&&owner==window){if(queuedFolder)navigateFolder(std::move(*queuedFolder));return 0;}
        // AI bridge: changes made by an external AI app (tools/hb-mcp.mjs) refresh the open document and the content browser.
        if(message==WM_TIMER&&w==14){
            if(projectFile.empty())return 0;
            try{const auto state=request("editor.externalRevision",Json::object());showDense(state.value("dense",Json::object()));const int revision=state.value("revision",0);
                if(revision!=aiRevision){aiRevision=revision;if(document.contains("path"))showDocument(request("document.open",{{"path",document.at("path")}}));refreshFiles();statusText(L"AI 앱이나 스크립트가 프로젝트를 바꿨어요. Ctrl+Z로 되돌릴 수 있어요.");}}
            catch(const std::exception&){}
            return 0;
        }
        if(message==WM_TIMER&&w==10){
            try{if(pollContentList())KillTimer(window,10);}
            catch(...){KillTimer(window,10);throw;}
            return 0;
        }
        if((message==WM_TIMER&&w==2)||(message==WM_APP+47&&owner==window)){
            KillTimer(window,2);viewportQueued=false;
            if(sceneOpen()&&!sourceMode){auto input=std::move(cameraInput);cameraInput=nullptr;drawViewport(input.is_object()?std::move(input):Json::object());}
            return 0;
        }
        if(message==WM_TIMER&&w==3){KillTimer(window,3);refreshWidget();return 0;}
        if(message==WM_TIMER&&w==4){
            const auto state=request("project.buildStatus");
            if(state.value("status",std::string())=="running"){SetWindowTextW(status,wide(state.at("stage")).c_str());return 0;}
            KillTimer(window,4);building=false;endBusy();
            if(state.value("status",std::string())=="canceled"){SetWindowTextW(status,L"빌드를 취소했어요.");return 0;}
            if(state.contains("error"))throw std::runtime_error(state.at("error").get<std::string>());
            if(!state.contains("result"))return 0;
            const auto& result=state.at("result");
            const auto output=wide(result.value("output",std::string()));
            SetWindowTextW(status,checkingBuild?L"빌드 검사 통과":output.c_str());
            if(result.contains("testedOnTarget"))showBuildReport();
            return 0;
        }
        if(message==WM_TIMER&&w==5){
            KillTimer(window,5);
            if(previewOpen&&canPreview()&&!sourceMode&&!meshUVOpen){auto input=std::move(previewInput);previewInput=nullptr;applyPreviewInput(input.is_object()?std::move(input):Json::object());}
            return 0;
        }
        if(message==WM_APP+43&&owner==window){
            if(playProcess&&w==playPid){
                readPlayBreakpoint();const bool refreshed=playDebug.is_object()&&playDebug.value("refreshed",false);
                if(refreshed&&!atBreakpoint)return 0;
                if(!refreshed)++playBreaks;
                atBreakpoint=true;statusText(L"블루프린트 중단점 · F5 계속, F10 건너뛰기, F11 들어가기, Shift+F11 나가기");
                inspectPlay(false);
            }
            return 0;
        }
        if(message==WM_TIMER&&w==6){
            if(playProcess&&WaitForSingleObject(playProcess,0)==WAIT_TIMEOUT){if(stopPlayRequested)stopPlay();if(profilerShown)readProfile();readPlayLog();return 0;}
            KillTimer(window,6);
            if(playProcess){
                DWORD result=0;GetExitCodeProcess(playProcess,&result);readPlayLog();{const auto stale=editorProfile/L"Sessions"/(L"profile-"+std::to_wstring(playPid)+L".json");DeleteFileW(stale.c_str());}CloseHandle(playProcess);playProcess=nullptr;playPaused=false;playPid=0;
                CloseHandle(playJob);playJob=nullptr;atBreakpoint=false;graph.debugAt({},{});
                statusText(result?L"플레이 실행 오류. 세션 로그를 확인하세요.":L"플레이를 종료했어요.");
                if(!result)try{finishTake();finishAudioCapture();}catch(const std::exception& error){report(error);}
            }
            if(closeAfterPlay){closeAfterPlay=false;PostMessageW(window,WM_CLOSE,0,0);}
            return 0;
        }
        if(message==WM_TIMER&&w==12){
            try{if(pollMeshAtlas()){KillTimer(window,12);endBusy();}}
            catch(...){meshAtlasRunning=false;KillTimer(window,12);endBusy();throw;}
            return 0;
        }
        if(message==WM_TIMER&&w==11){KillTimer(window,11);if(meshUVOpen&&!sourceMode)refreshMeshUV();return 0;}
        if(message==WM_TIMER&&w==7){KillTimer(window,7);if(tilemapOpen()&&!sourceMode)refreshTilemap();return 0;}
        if(message==WM_TIMER&&w==8){try{spritePreviewTick();}catch(...){stopSpritePreview();throw;}return 0;}
        if(message==WM_TIMER&&w==9){
            const auto result=request("cpp.buildStatus");
            if(result.at("status")=="running")return 0;
            KillTimer(window,9);endBusy();
            if(result.at("status")=="done"&&result.value("reload",false)){
                statusText(result.at("applied")==true?(L"실행 중인 게임에 C++을 적용했어요. 액터 "+std::to_wstring(result.at("actors").get<int>())+L"개").c_str():L"바뀐 C++이 없어요.",0);
                for(const auto& text:result.at("warnings"))appendLog(text.get<std::string>(),1);
            }
            else if(result.at("status")=="done")statusText((L"C++ 빌드 성공 · "+wide(result.at("compiler"))).c_str());
            else if(result.contains("error"))statusText(wide(result.at("error")).c_str());
            return 0;
        }
        if(message==WM_DROPFILES){const HDROP drop=HDROP(w);std::vector<fs::path> paths;const UINT count=DragQueryFileW(drop,0xFFFFFFFF,nullptr,0);
            for(UINT k=0;k<count&&k<500;++k){const UINT length=DragQueryFileW(drop,k,nullptr,0);std::wstring name(length+1,L'\0');DragQueryFileW(drop,k,name.data(),length+1);name.resize(length);paths.emplace_back(name);}
            DragFinish(drop);try{importPaths(paths);}catch(const std::exception& error){report(error);}return 0;}
        if(message==WM_COMMAND){
            const auto id=Command(LOWORD(w));
            if(id==Search&&HIWORD(w)==EN_CHANGE&&!updating)SetTimer(window,1,180,nullptr);
            else if(id==DetailsSearch&&HIWORD(w)==EN_CHANGE){form.update({{"filter",utf8(controlText(detailsSearch))}});}
            else if(id==HierarchySearch&&HIWORD(w)==EN_CHANGE){const auto length=GetWindowTextLengthW(hierarchySearch);std::wstring text(size_t(length)+1,L' ');text.resize(GetWindowTextW(hierarchySearch,text.data(),length+1));hierarchyQuery=utf8(text);try{refreshScene();}catch(const std::exception& error){report(error);}}
            else if(id==ContentType&&HIWORD(w)==CBN_SELCHANGE&&!updating)refreshFiles();
            else if(id==ContentRecursive&&HIWORD(w)==BN_CLICKED)refreshFiles();
            else if(id==ContentTiles&&HIWORD(w)==BN_CLICKED){setBrowserTiles(SendMessageW(assetTiles,BM_GETCHECK,0,0)==BST_CHECKED);layout();}
            else if(id==Source&&HIWORD(w)==EN_CHANGE&&!updating){sourceChanged=true;SetWindowTextW(status,L"저장하지 않은 변경 사항");}
            else if(id==Views&&HIWORD(w)==CBN_SELCHANGE){
                const auto i=SendMessageW(views,CB_GETCURSEL,0,0);
                if(i>=0){
                    if(sceneOpen()){selectCameraView(cameraRows.at(i),cameraId,cameraDirection,cameraOutputs);queueViewport();}
                    else if(model.value("kind",std::string())=="controlrig"){if(model.at("views").at(i).at(0)=="rig")try{editRig({{"op","rig"}});}catch(const std::exception& error){report(error);}}
                    else{view=model.at("views").at(i).at(0);graph.resetView();graphSelection.clear();selectedTransition.clear();refreshGraph();layout();}
                }
            }else if(HIWORD(w)==0||(HIWORD(w)==1&&l==0))perform(id); // 0 = menu / button, 1 with no control = accelerator key
            return 0;
        }
        if(message==WM_NOTIFY){
            const auto* header=reinterpret_cast<const NMHDR*>(l);
            if(header->hwndFrom==dockTabs&&header->code==TCN_SELCHANGE){if((TabCtrl_GetCurSel(dockTabs)==1)!=consoleVisible)perform(ShowConsole);return 0;}
            if(header->hwndFrom==tabs&&header->code==TCN_SELCHANGE&&!updating){
                const int i=TabCtrl_GetCurSel(tabs);
                if(i>=0){const auto file=document.at("tabs").at(i).at("path");captureSource();showDocument(request("document.open",{{"path",file}}));}
            }
            if(header->hwndFrom==folderTree&&header->code==TVN_SELCHANGEDW&&!refreshingFolders){
                const auto index=reinterpret_cast<const NMTREEVIEWW*>(l)->itemNew.lParam;
                if(index<0){const auto& pins=favoriteFolders[projectFile.u8string()];if(std::size_t(-1-index)<pins.size()){queuedFolder=pins[std::size_t(-1-index)];PostMessageW(window,WM_APP+44,0,0);}return 0;}
                if(index>=0&&std::size_t(index)<=browserFolders.size()){
                    queuedFolder=index?browserFolders.at(index-1).at("path").get<std::string>():"";
                    if(!PostMessageW(window,WM_APP+44,0,0))throw std::runtime_error("콘텐츠 폴더 열기를 요청하지 못했어요.");
                }
                return 0;
            }
            if(header->hwndFrom==files&&header->code==NM_RCLICK){
                POINT at{};GetCursorPos(&at);
                if(ListView_GetNextItem(files,-1,LVNI_SELECTED)>=0)contextMenu({{OpenAsset,L"열기\tEnter"},{RenameAsset,L"이름 바꾸기\tF2"},{MoveAsset,L"다른 폴더로 이동…"},{DuplicateAsset,L"복제"},{ShowReferences,L"참조 보기…"},{DeleteAsset,L"삭제 (휴지통)\tDelete"},{Command(0),nullptr},{RevealAsset,L"탐색기에서 보기"},{CopyAssetPath,L"경로 복사"}},at);
                else contextMenu({{NewFolder,L"새 폴더"},{NewAsset,L"새 에셋…"},{NewCppClass,L"새 C++ 클래스…"},{Command(0),nullptr},{ImportAsset,L"가져오기…"},{RevealAsset,L"탐색기에서 보기"}},at);
                return 0;
            }
            if(header->hwndFrom==folderTree&&header->code==NM_RCLICK){POINT at{};GetCursorPos(&at);const auto& pins=favoriteFolders[projectFile.u8string()];const bool pinned=std::find(pins.begin(),pins.end(),folder)!=pins.end();contextMenu({{FavoriteToggle,pinned?L"즐겨찾기에서 빼기":L"즐겨찾기에 추가"},{NewFolder,L"새 폴더"},{NewAsset,L"새 에셋…"},{ImportAsset,L"가져오기…"},{Command(0),nullptr},{RevealAsset,L"탐색기에서 보기"}},at);return 0;}
            if(header->hwndFrom==files&&header->code==NM_CUSTOMDRAW){auto& draw=*reinterpret_cast<NMLVCUSTOMDRAW*>(l);if(draw.nmcd.dwDrawStage==CDDS_PREPAINT)return CDRF_NOTIFYITEMDRAW;if(draw.nmcd.dwDrawStage==CDDS_ITEMPREPAINT)return drawAssetItem(draw);return CDRF_DODEFAULT;}
            if(header->hwndFrom==files&&header->code==LVN_GETDISPINFOW){
                auto& item=reinterpret_cast<NMLVDISPINFOW*>(l)->item;
                if(item.iItem>=0&&item.iItem<int(entries.size())){
                    const auto& row=entries.at(item.iItem);
                    if(item.mask&LVIF_IMAGE)item.iImage=row.at("kind")=="folder"?0:1;
                    if((item.mask&LVIF_TEXT)&&item.pszText&&item.cchTextMax>0){
                        const auto name=wide(row.at("name"));
                        lstrcpynW(item.pszText,name.c_str(),item.cchTextMax);
                    }
                }
            }
            if(header->hwndFrom==files&&header->code==LVN_BEGINDRAG){
                const auto index=reinterpret_cast<const NMLISTVIEW*>(l)->iItem;
                if(index>=0&&index<int(entries.size())&&entries.at(index).at("kind")!="folder"){
                    draggedAsset=entries.at(index).at("path");SetCapture(files);
                }
                return 0;
            }
            if(header->hwndFrom==files&&header->code==LVN_KEYDOWN&&reinterpret_cast<const NMLVKEYDOWN*>(l)->wVKey==VK_F2){perform(RenameAsset);return 0;}
            if(header->hwndFrom==files&&(header->code==NM_DBLCLK||header->code==NM_RETURN)){
                const int i=ListView_GetNextItem(files,-1,LVNI_SELECTED);
                if(i>=0&&i<int(entries.size())){
                    const auto item=entries.at(i);
                    if(item.at("kind")=="folder")navigateFolder(item.at("path"));
                    else{captureSource();showDocument(request(item.at("kind")=="model"?"modelimport.open":"document.open",{{"path",item.at("path")}}));}
                }
            }
            return 0;
        }
        if(message==WM_CLOSE){
            if(owner==detached){detached=nullptr;attachDocument(window);DestroyWindow(owner);return 0;}
            if(owner==contentWindow){contentWindow=nullptr;attachBrowser(window);DestroyWindow(owner);return 0;}
            if(playProcess){closeAfterPlay=true;stopPlay();statusText(L"플레이를 종료하고 있어요.");return 0;}
            if(building){SetWindowTextW(status,L"빌드가 끝나면 창을 닫을 수 있어요.");return 0;}
            auto panes=documentWindowLayout();
            if(!closeDocumentWindows()||!confirmWorkspace())return 0;
            saveLayout(std::move(panes));
            if(detached)SendMessageW(detached,WM_CLOSE,0,0);
            if(contentWindow)SendMessageW(contentWindow,WM_CLOSE,0,0);
            DestroyWindow(owner);return 0;
        }
        if(message==WM_DESTROY&&owner==window){PostQuitMessage(0);return 0;}
        return DefWindowProcW(owner,message,w,l);
    }
    static LRESULT CALLBACK procedure(HWND owner,UINT message,WPARAM w,LPARAM l){
        auto* self=reinterpret_cast<NativeEditorShell*>(GetWindowLongPtrW(owner,GWLP_USERDATA));
        if(message==WM_NCCREATE){self=static_cast<NativeEditorShell*>(reinterpret_cast<CREATESTRUCTW*>(l)->lpCreateParams);SetWindowLongPtrW(owner,GWLP_USERDATA,reinterpret_cast<LONG_PTR>(self));}
        if(self)try{return self->event(owner,message,w,l);}catch(const std::exception& error){self->report(error);return 0;}
        return DefWindowProcW(owner,message,w,l);
    }
public:
    explicit NativeEditorShell(HINSTANCE appInstance):instance(appInstance){}
    ~NativeEditorShell(){if(playProcess){stopPlay();CloseHandle(playProcess);}if(playJob)CloseHandle(playJob);if(peerJob)CloseHandle(peerJob);while(!documentWindows.empty())destroyDocumentWindow(documentWindows.begin()->first);if(IsWindow(window))DestroyWindow(window);if(assetIcons)ImageList_Destroy(assetIcons);if(font)DeleteObject(font);if(childInput)CloseHandle(childInput);if(job)CloseHandle(job);if(childOutput)CloseHandle(childOutput);}
    int run(const fs::path& node,const fs::path& script,const fs::path& profile,const std::wstring& project,int show,const fs::path& smoke){
        acceptance=!smoke.empty();
        layoutFile=profile/L"native-editor-layout.json";
        lightThemeSaved=false;try{std::ifstream saved(layoutFile);if(saved){const auto prefs=Json::parse(saved);if(prefs.value("lightTheme",false)){lightThemeSaved=true;useLightTheme();}languageSaved=prefs.value("language",std::string("ko"))=="en"?"en":"ko";}}catch(...){}
        if(const char* forced=std::getenv("HB_EDITOR_LIGHT_THEME");forced&&*forced=='1'&&!lightTheme)useLightTheme();
        if(const char* language=std::getenv("HB_EDITOR_LANGUAGE"))languageSaved=std::string(language)=="en"?"en":"ko";
        hb::editor_english::enabled()=languageSaved=="en";
        if(lightTheme)for(EditorPanelBase* p:std::initializer_list<EditorPanelBase*>{&topStrip,&viewStrip,&outlinerTitle,&outlinerHead,&outlinerFoot,&detailsTitle,&statusStrip,&contentStrip,&bottomTabs,&graph,&form,&hierarchy,&console,&historyList,&profilerList,&sourceList,&assetCanvas})p->setTheme(EditorPanelBase::Theme::active());
        editorProfile=profile;
        playLauncher=node.parent_path().parent_path()/L"HBNativePlayer.exe";
        if(acceptance){
            const auto testLauncher=env(L"HB_EDITOR_TEST_PLAYER"),testRuntime=env(L"HB_EDITOR_TEST_RUNTIME");
            if(!testLauncher.empty())playLauncher=testLauncher;
            if(!testRuntime.empty())playRuntimeRoot=testRuntime;
        }
        startWorker(node,script,profile);
        WNDCLASSW type{};type.hInstance=instance;type.lpszClassName=L"HBEngine.NativeAuthoring";type.lpfnWndProc=procedure;type.hCursor=LoadCursorW(nullptr,IDC_ARROW);type.hbrBackground=bgBrush;type.hIcon=LoadIconW(instance,MAKEINTRESOURCEW(101));
        RegisterClassW(&type);
        window=CreateWindowExW(0,type.lpszClassName,L"HBEngine · 네이티브 편집기",WS_OVERLAPPEDWINDOW|WS_CLIPCHILDREN,CW_USEDEFAULT,CW_USEDEFAULT,1280,850,nullptr,nullptr,instance,this);
        if(!window)throw std::runtime_error("Native editor window");
        makeControls();applyScale();refreshRecent();applyAutosave();SetTimer(window,14,500,nullptr);DragAcceptFiles(window,TRUE);
        if(!project.empty())openProject(request("project.open",{{"file",utf8(project)}}));
        else if(!acceptance&&!recent.empty()){
            // Start where the user left off (File > Recent > toggle); a missing or broken project just leaves the start screen.
            const auto saved=fs::is_regular_file(layoutFile)?Json::parse(read(layoutFile),nullptr,false):Json();openLast=!saved.is_object()||saved.value("openLast",true);refreshRecent();
            const auto last=recent.at(0).value("file",std::string());
            if(openLast&&!last.empty()&&fs::is_regular_file(fs::path(wide(last))))try{openProject(request("project.open",{{"file",last}}));}catch(const std::exception& error){statusText((L"마지막 프로젝트를 열지 못했어요: "+wide(error.what())).c_str(),2);}
        }
        ACCEL keys[]={{FVIRTKEY|FCONTROL,VK_SPACE,ContentDrawer},{FVIRTKEY|FALT,'4',ViewLit},{FVIRTKEY|FALT,'3',ViewUnlit},{FVIRTKEY|FALT,'2',ViewWireframe},{FVIRTKEY|FCONTROL,'N',NewScene},{FVIRTKEY|FALT|FSHIFT,'F',FindReferences},{FVIRTKEY|FCONTROL|FSHIFT,'A',SelectChildren},{FVIRTKEY|FCONTROL,'O',OpenProject},{FVIRTKEY|FCONTROL,'S',Save},{FVIRTKEY|FCONTROL,'W',CloseDocument},{FVIRTKEY|FCONTROL|FSHIFT,'T',ReopenClosedTab},{FVIRTKEY|FCONTROL,'Z',Undo},{FVIRTKEY|FCONTROL,'Y',Redo},{FVIRTKEY|FALT,VK_UP,Up},{FVIRTKEY,VK_F1,ShowShortcuts},{FVIRTKEY,VK_F5,PlayScene},{FVIRTKEY|FSHIFT,VK_F5,StopPlay},{FVIRTKEY,VK_F6,PauseGame},{FVIRTKEY|FCONTROL,'K',CommandPalette},{FVIRTKEY|FCONTROL|FSHIFT,'S',SaveAllDocuments},{FVIRTKEY|FALT,'C',CollisionToggle},{FVIRTKEY|FALT,'P',PlayFromHere},{FVIRTKEY|FCONTROL|FSHIFT,VK_SPACE,ParticlePlayToggle},{FVIRTKEY|FCONTROL|FSHIFT,'R',ParticleRestart},{FVIRTKEY,VK_F7,StepGameFrame},{FVIRTKEY,VK_F9,ViewportScreenshot},{FVIRTKEY|FCONTROL|FSHIFT,'F',FindInBlueprints},{FVIRTKEY|FCONTROL|FALT,'T',ShowTabList},{FVIRTKEY|FALT,'S',SimulateScene},{FVIRTKEY|FCONTROL,VK_TAB,NextTab},{FVIRTKEY|FCONTROL|FSHIFT,VK_TAB,PreviousTab},{FVIRTKEY|FCONTROL,VK_NEXT,NextTab},{FVIRTKEY|FCONTROL,VK_PRIOR,PreviousTab},{FVIRTKEY|FCONTROL|FSHIFT,'Z',Redo},{FVIRTKEY|FCONTROL,'B',BrowseToAsset},{FVIRTKEY|FCONTROL,'E',EditActorAsset},{FVIRTKEY,VK_F11,EditorFullscreen},{FVIRTKEY,VK_F10,StepOverPlay},{FVIRTKEY|FSHIFT,VK_F11,StepOutPlay},{FVIRTKEY|FCONTROL,'R',RefreshContent},{FVIRTKEY|FALT,'G',ViewPerspective},{FVIRTKEY|FALT,'H',ViewFront},{FVIRTKEY|FALT,'J',ViewTop},{FVIRTKEY|FALT,'K',ViewSide}};
        defaultKeys.assign(std::begin(keys),std::end(keys));if(!acceptance)loadKeyBindings();rebuildAccelerators(); // before the smoke test so acceptance sends keys through the real table
        if(acceptance){viewport.setCursorLock(false);return smokeTest(smoke);}
        restoreLayout();
        ShowWindow(window,layoutMaximized?SW_SHOWMAXIMIZED:show);
        if(contentDetachedOnStart)perform(DetachContent);
        restoreDocumentWindows();
        MSG message;
        while(GetMessageW(&message,nullptr,0,0)>0){
            if(message.message==WM_KEYDOWN&&message.hwnd==consoleInput&&message.wParam==VK_RETURN){try{runConsole();}catch(const std::exception& error){report(error);}continue;}
            if(message.message==WM_KEYDOWN&&message.wParam=='H'&&(GetKeyState(VK_CONTROL)&0x8000)&&(GetKeyState(VK_SHIFT)&0x8000)){perform(ToggleFps);continue;}
            const bool flyingNow=(message.message==WM_KEYDOWN||message.message==WM_KEYUP)&&viewportFlying();
            if(message.message==WM_KEYDOWN&&!flyingNow&&sceneOpen()&&!sourceMode&&GetAncestor(message.hwnd,GA_ROOT)==window){
                wchar_t cls[32]{};if(const HWND f=GetFocus())GetClassNameW(f,cls,32);
                const bool typing=!lstrcmpiW(cls,L"Edit")||!lstrcmpiW(cls,L"ComboBox")||!lstrcmpiW(cls,L"SysListView32")||!lstrcmpiW(cls,L"SysTreeView32");const bool ctrl=(GetKeyState(VK_CONTROL)&0x8000)!=0,shift=(GetKeyState(VK_SHIFT)&0x8000)!=0;const auto key=message.wParam;
                if(!typing){
                    if(ctrl&&shift&&key=='P'){perform(PilotToggle);continue;}
                    if(ctrl&&key==VK_OEM_3){perform(SpaceToggle);continue;}
                    if(!ctrl&&key==VK_END){perform(DropToFloor);continue;}
                    if(!ctrl&&!shift&&key=='P'){perform(NavigationToggle);continue;}
                    if(!pilotId.empty()&&key==VK_ESCAPE){perform(PilotToggle);continue;}
                    if(!ctrl&&!shift&&key==VK_ESCAPE&&!sceneSelection.empty()){perform(DeselectActors);continue;}
                    if(ctrl&&!shift&&key=='A'&&lstrcmpiW(cls,L"HBEngine.EditorListPanel")){perform(SelectAllActors);continue;}
                    if(ctrl&&!shift&&key=='I'){perform(InvertSelection);continue;}
                    if(ctrl&&!shift&&key=='G'){perform(GroupSelection);continue;}
                    if(ctrl&&shift&&key=='C'){perform(CopyTransform);continue;}
                    if(ctrl&&shift&&key=='V'){perform(PasteTransform);continue;}
                    if(!ctrl&&!shift&&key==VK_HOME){perform(FrameAll);continue;}
                    if(key=='H'&&!(GetKeyState(VK_MENU)&0x8000)&&!(ctrl&&shift)){perform(ctrl?ShowAllHidden:shift?IsolateSelected:HideSelected);continue;}
                    if(key>='1'&&key<='9'&&!(GetKeyState(VK_MENU)&0x8000)&&!shift){queueViewport({{"command",ctrl?"bookmarkSet":"bookmarkGo"},{"bookmark",int(key-'0')},{"smooth",true}});continue;}
                }
            }
            if(message.message==WM_KEYDOWN&&!flyingNow&&message.wParam==VK_OEM_3&&GetAncestor(message.hwnd,GA_ROOT)==window){wchar_t cls[32]{};if(const HWND f=GetFocus())GetClassNameW(f,cls,32);if(lstrcmpiW(cls,L"Edit")){if(!consoleVisible)perform(ShowConsole);SetFocus(consoleInput);continue;}}
            if(editorKeys(message))continue;
            if(letterShortcut(message))continue;
            HWND owner=message.hwnd;
            while(owner&&owner!=window&&!documentWindows.count(owner)&&(GetWindowLongPtrW(owner,GWL_STYLE)&WS_CHILD))owner=GetParent(owner);
            const bool independent=documentWindows.count(owner)!=0;
            const bool documentShortcut=message.wParam=='S'||message.wParam=='W'||message.wParam=='Z'||message.wParam=='Y';
            if((independent&&!documentShortcut)||!TranslateAcceleratorW(independent?owner:window,accelerator,&message)){TranslateMessage(&message);DispatchMessageW(&message);}
        }
        if(accelerator)DestroyAcceleratorTable(accelerator);accelerator=nullptr;return 0;
    }
private:
    int smokeTest(const fs::path& smoke){
        if(!document.contains("path"))throw std::runtime_error("검사 프로젝트를 지정하세요.");
        SetWindowPos(window,nullptr,-20000,-20000,0,0,SWP_NOSIZE|SWP_NOZORDER|SWP_NOACTIVATE|SWP_SHOWWINDOW);
        // Viewport frame benchmark (HB_EDITOR_VIEWPORT_BENCH=<json>): 120 camera look frames; per-stage averages and the round trip.
        if(const wchar_t* bench=_wgetenv(L"HB_EDITOR_VIEWPORT_BENCH")){if(const char* size=std::getenv("HB_EDITOR_VIEWPORT_BENCH_SIZE")){int w=0,h=0;if(std::sscanf(size,"%dx%d",&w,&h)==2&&w>200&&h>200)SetWindowPos(window,nullptr,0,0,w,h,SWP_NOMOVE|SWP_NOZORDER|SWP_NOACTIVATE);}layout();drawViewport();Json sums=Json::object();double total=0;const int frames=120;LARGE_INTEGER freq{},t0{},t1{};QueryPerformanceFrequency(&freq);
            for(int i=0;i<frames;i++){QueryPerformanceCounter(&t0);const auto state=drawViewport({{"command",i%2?"look":"zoom"},{"dx",2},{"dy",i%2?0.0:(i%4?0.2:-0.2)}});QueryPerformanceCounter(&t1);total+=double(t1.QuadPart-t0.QuadPart)*1000.0/double(freq.QuadPart);const auto timingRow=state.value("timing",Json::object());for(const auto& [k,v]:timingRow.items())if(v.is_number())sums[k]=sums.value(k,0.0)+v.get<double>();}
            for(auto& [k,v]:sums.items())v=v.get<double>()/frames;drawViewport();std::string shot;try{shot=request("scene.screenshot").value("file",std::string());}catch(const std::exception&){}std::ofstream(fs::path(bench))<<Json{{"frames",frames},{"roundTripMs",total/frames},{"stages",sums},{"screenshot",shot},{"viewport",{viewport.size().cx,viewport.size().cy}}}.dump();return 0;}
        // Capture-only review mode (HB_EDITOR_CAPTURE_ONLY): open the startup scene, optionally orbit, save the window and stop.
        if(const char* only=std::getenv("HB_EDITOR_CAPTURE_ONLY")){layout();drawViewport();if(const char* orbit=std::getenv("HB_EDITOR_CAPTURE_ORBIT")){double dx=0,dy=0;std::sscanf(orbit,"%lf,%lf",&dx,&dy);drawViewport({{"command","orbit"},{"dx",dx},{"dy",dy}});}if(std::getenv("HB_EDITOR_CAPTURE_SELECT")&&!hierarchyOrder.empty())selectActor(hierarchyOrder.front());if(const char* modes=std::getenv("HB_EDITOR_CAPTURE_MODES")){const std::string m(modes);quadView=m.find("quad")!=std::string::npos;gameView=m.find("game")!=std::string::npos;showGrid=m.find("nogrid")==std::string::npos;viewMode=m.find("wire")!=std::string::npos?"wireframe":m.find("unlit")!=std::string::npos?"unlit":"lit";localSpace=m.find("local")!=std::string::npos;}Json frameTimes=Json::array();if(const char* add=std::getenv("HB_EDITOR_CAPTURE_ADD")){editScene({{"action","add"},{"key",add}});const auto st=drawViewport();frameTimes.push_back({{"added",Json::parse(document.at("text").get<std::string>()).at("objects").back()},{"segments",st.value("segments",Json::array()).size()}});}if(const char* zoom=std::getenv("HB_EDITOR_CAPTURE_ZOOM"))drawViewport({{"command","zoom"},{"dy",std::atof(zoom)}});const char* frames=std::getenv("HB_EDITOR_CAPTURE_FRAMES");Json last;for(int frame=0,count=frames?std::atoi(frames):6;frame<count;++frame)last=drawViewport();frameTimes.push_back({{"resolution",last.value("resolution",Json())}});if(const char* probe=std::getenv("HB_EDITOR_FRAME_PROBE"))for(int i=0,n=std::atoi(probe);i<n;++i){const auto start=std::chrono::steady_clock::now();auto state=drawViewport({{"command","orbit"},{"dx",3.0},{"dy",0.0}});frameTimes.push_back({{"ms",std::chrono::duration<double,std::milli>(std::chrono::steady_clock::now()-start).count()},{"timing",state.value("timing",Json())}});}if(const char* sequence=std::getenv("HB_EDITOR_CAPTURE_SEQUENCE")){/* "orbit:N" or "drag:N": capture every frame to find flicker */const std::string kind(sequence);const int n=std::atoi(kind.substr(kind.find(':')+1).c_str());const auto size=viewport.size();for(int i=0;i<n;++i){auto state=kind.rfind("drag",0)==0?drawViewport({{"command","translatePreview"},{"x",size.cx/2},{"y",size.cy/2},{"dx",i*4},{"dy",0}}):drawViewport({{"command","orbit"},{"dx",4.0},{"dy",0.0}});state.erase("segments");frameTimes.push_back(std::move(state));auto file=fs::path(wide(only));file.replace_filename(file.stem().wstring()+L"-"+std::to_wstring(i)+L".bmp");captureWindow(file);}}captureWindow(fs::path(wide(only)));write(fs::path(wide(only)).replace_extension(L".frames.json"),Json{{"frames",frameTimes}}.dump());write(smoke,Json{{"ok",true},{"captureOnly",true}});return 0;}
        const auto command=[this](Command id){SendMessageW(window,WM_COMMAND,id,0);};
        const auto assets=entries.size();
        command(DetachContent);
        if(!contentWindow||GetParent(files)!=contentWindow||GetParent(search)!=contentWindow)
            throw std::runtime_error("Native content window detach failed");
        command(ShowConsole);
        statusText(L"네이티브 출력 로그");
        if(console.inspect().at("items").empty())throw std::runtime_error("Native output log is empty");
        saveLayout();
        const auto savedLayout=Json::parse(read(layoutFile));
        if(!savedLayout.at("contentDetached").get<bool>()||!savedLayout.at("console").get<bool>())
            throw std::runtime_error("Native dock layout did not persist");
        command(ResetLayout);
        if(contentWindow||GetParent(files)!=window||GetParent(search)!=window)
            throw std::runtime_error("Native content window redock failed");
        navigateFolder("Assets/Empty");
        SendMessageW(folderBack,BM_CLICK,0,0);
        if(folder!="Assets"||!IsWindowEnabled(folderForward))throw std::runtime_error("Native folder history back failed");
        SendMessageW(folderForward,BM_CLICK,0,0);
        if(folder!="Assets/Empty"||IsWindowEnabled(folderForward))throw std::runtime_error("Native folder history forward failed");
        command(Up);
        const auto branch=std::find_if(browserFolders.begin(),browserFolders.end(),[](const Json& row){return row.at("path")=="Assets/Empty";});
        if(branch==browserFolders.end())throw std::runtime_error("Native folder tree item missing");
        NMTREEVIEWW selection{};selection.hdr.hwndFrom=folderTree;selection.hdr.code=TVN_SELCHANGEDW;selection.itemNew.lParam=1+(branch-browserFolders.begin());
        SendMessageW(window,WM_NOTIFY,ContentFolders,LPARAM(&selection));
        MSG navigation{};
        if(PeekMessageW(&navigation,window,WM_APP+44,WM_APP+44,PM_REMOVE))DispatchMessageW(&navigation);
        if(folder!="Assets/Empty")throw std::runtime_error("Native folder tree selection failed");
        command(Up);
        const auto imageType=std::find_if(assetTypes.begin(),assetTypes.end(),[](const Json& row){return row.at("kind")=="sprite";});
        if(imageType==assetTypes.end())throw std::runtime_error("Native asset type filter missing");
        SendMessageW(assetType,CB_SETCURSEL,1+(imageType-assetTypes.begin()),0);
        SendMessageW(window,WM_COMMAND,MAKEWPARAM(ContentType,CBN_SELCHANGE),LPARAM(assetType));
        if(std::none_of(entries.begin(),entries.end(),[](const Json& row){return row.at("kind")=="sprite";})||
            std::any_of(entries.begin(),entries.end(),[](const Json& row){return row.at("kind")!="folder"&&row.at("kind")!="sprite";}))
            throw std::runtime_error("Native asset type filter failed");
        SendMessageW(assetType,CB_SETCURSEL,0,0);refreshFiles();
        // Tiles (thumbnail cards) are the default; the toggle switches to the list and back.
        const bool tilesBefore=browserTiles;SendMessageW(assetTiles,BM_CLICK,0,0);
        if(browserTiles==tilesBefore||SendMessageW(files,LVM_GETVIEW,0,0)!=(browserTiles?LV_VIEW_ICON:LV_VIEW_DETAILS))throw std::runtime_error("Native asset icon view failed");
        SendMessageW(assetTiles,BM_CLICK,0,0);if(browserTiles!=tilesBefore)throw std::runtime_error("Native asset view restore failed");
        SendMessageW(assetTiles,BM_CLICK,0,0);
        // The content browser is docked under the documents now; its tab strip switches to the output log and back.
        if(!contentWindow&&!detached&&!dockStrip(dockSlotOf("content")).inspect().value("shown",false))throw std::runtime_error("Native content dock missing");
        command(ResetLayout);
        const auto sceneSurface=drawViewport({{"capture",true}});
        if(sceneSurface.at("backend")!="D3D12"||sceneSurface.at("calls")<1)
            throw std::runtime_error("Native scene did not draw: "+sceneSurface.dump());
        const auto capture=viewport.capture();
        const auto& rgba=capture.at("rgba");
        std::set<std::array<int,3>> colors;
        for(std::size_t i=0;i+3<rgba.size();i+=std::max<std::size_t>(4,(rgba.size()/2000)&~std::size_t(3)))
            colors.insert({rgba.at(i).get<int>(),rgba.at(i+1).get<int>(),rgba.at(i+2).get<int>()});
        if(colors.size()<4)throw std::runtime_error("Native scene captured only a flat clear");
        const auto initialRows=sceneRows.size();
        editScene({{"action","add"},{"key","cube"}});
        const auto newCube=sceneSelection;
        if(newCube.empty()||sceneRows.size()!=initialRows+1)throw std::runtime_error("Native scene placement failed");
        editScene({{"action","component"},{"id",newCube},{"key","AudioSource"}});
        const auto tree=hierarchy.inspect().at("rows");
        const auto item=std::find_if(tree.begin(),tree.end(),[&](const Json& row){return row.at("id")==newCube;});
        if(item==tree.end())throw std::runtime_error("New object missing from hierarchy");
        hierarchy.probe({{"action","click"},{"row",item-tree.begin()},{"part","item"}});
        if(sceneSelection!=newCube)throw std::runtime_error("Native hierarchy selection failed");
        // Details shows Transform inline: edit the X field of 위치 directly.
        int positionX=0;
        while(fields.at(positionX).value("via",std::string())!="position")++positionX;
        form.probe({{"action","edit"},{"i",positionX},{"text","2.5"}});
        // Details X is Unreal forward: it writes the scene z axis.
        if(Json::parse(document.at("text").get<std::string>()).at("objects").back().at("position").at(2)!=2.5)
            throw std::runtime_error("Native scene transform failed");
        command(FocusActor);
        viewport.probe(WM_MOUSEWHEEL,MAKEWPARAM(0,WHEEL_DELTA),0);
        auto cameraChange=std::move(cameraInput);cameraInput=nullptr;
        const auto afterZoom=drawViewport(std::move(cameraChange));
        if(afterZoom.at("backend")!="D3D12")throw std::runtime_error("Native scene zoom failed");
        viewport.probe(WM_RBUTTONDOWN,MK_RBUTTON,MAKELPARAM(20,20));
        viewport.probe(WM_KEYDOWN,'W',0);Sleep(24);viewport.probe(WM_TIMER,1,0);
        auto flight=std::move(cameraInput);cameraInput=nullptr;
        const auto flown=flight.is_object()?drawViewport(std::move(flight)):Json::object();
        viewport.probe(WM_KEYUP,'W',0);viewport.probe(WM_RBUTTONUP,0,MAKELPARAM(20,20));cameraInput=nullptr;
        if(!flown.contains("cameraPosition")||flown.at("cameraPosition")==afterZoom.at("cameraPosition"))throw std::runtime_error("Native viewport flight failed");
        SendMessageW(views,CB_SETCURSEL,4,0);
        SendMessageW(window,WM_COMMAND,MAKEWPARAM(Views,CBN_SELCHANGE),LPARAM(views));
        if(cameraDirection!="top"||drawViewport().at("projection")!="orthographic")throw std::runtime_error("Native top viewport failed");
        SendMessageW(views,CB_SETCURSEL,2,0);
        SendMessageW(window,WM_COMMAND,MAKEWPARAM(Views,CBN_SELCHANGE),LPARAM(views));
        if(drawViewport().at("projection")!="perspective")throw std::runtime_error("Native perspective viewport restore failed");
        POINT planeAt{220,220};{const auto handles=drawViewport().at("segments");for(const auto& s:handles)if(s.at(0)==5){planeAt={LONG(std::lround((s.at(1).get<double>()+s.at(3).get<double>())/2)),LONG(std::lround((s.at(2).get<double>()+s.at(4).get<double>())/2))};break;}}
        viewport.probe(WM_LBUTTONDOWN,MK_LBUTTON,MAKELPARAM(planeAt.x,planeAt.y));
        viewport.probe(WM_MOUSEMOVE,MK_LBUTTON,MAKELPARAM(planeAt.x+35,planeAt.y+8));
        const auto moveBefore=Json::parse(document.at("text").get<std::string>()).at("objects").back().at("position");
        auto previewMove=std::move(cameraInput);cameraInput=nullptr;
        const auto previewState=drawViewport(std::move(previewMove));
        if(!previewState.contains("translation")||!previewState.contains("preview")||Json::parse(document.at("text").get<std::string>()).at("objects").back().at("position")!=moveBefore)
            throw std::runtime_error("Native viewport move preview failed");
        {// Details follows the drag live; a plain redraw keeps the dragged pose.
            std::string shown;int p=0;while(p<int(fields.size())&&fields.at(p).value("via",std::string())!="position")++p;
            const auto inspected=form.inspect();for(const auto& row:inspected.at("rows"))for(const auto& c:row.value("controls",Json::array()))if(c.value("i",-1)==p)shown=c.value("value",std::string());
            const auto expected=shortNumber(previewState.at("preview").at("position").at(2).get<double>());
            if(shown!=expected)throw std::runtime_error("Native live Details failed: "+shown+" vs "+expected);
            if(drawViewport().at("cameraPosition").is_null())throw std::runtime_error("Native drag redraw failed");
        }
        viewport.probe(WM_LBUTTONUP,0,MAKELPARAM(planeAt.x+35,planeAt.y+8));
        auto finishMove=std::move(cameraInput);cameraInput=nullptr;drawViewport(std::move(finishMove));
        if(Json::parse(document.at("text").get<std::string>()).at("objects").back().at("position")==moveBefore)throw std::runtime_error("Native viewport transform failed");
        command(Undo);
        if(Json::parse(document.at("text").get<std::string>()).at("objects").back().at("position")!=moveBefore)throw std::runtime_error("Native viewport transform undo failed");
        command(Save);
        const auto inspectActor=[&]{return Json::parse(document.at("text").get<std::string>()).at("objects").back();};
        const auto transformBefore=inspectActor();
        Json transformEvidence=Json::object();bool uniformScale=false,flightKeys=false;
        for(const auto& [key,field]:std::array<std::pair<WPARAM,const char*>,3>{{{'W',"position"},{'E',"rotation"},{'R',"scale"}}}){
            viewport.probe(WM_KEYDOWN,key,0);
            const auto state=drawViewport();
            const auto& segments=state.at("segments");
            if(segments.empty())throw std::runtime_error("Native transform handles missing");
            const auto& segment=segments.front();
            const double x0=segment.at(1),y0=segment.at(2),x1=segment.at(3),y1=segment.at(4);
            const double length=std::hypot(x1-x0,y1-y0);
            const auto x=std::lround((x0+x1)*.5),y=std::lround((y0+y1)*.5);
            const auto xEnd=x+std::lround(34*(x1-x0)/length),yEnd=y+std::lround(34*(y1-y0)/length);
            viewport.probe(WM_LBUTTONDOWN,MK_LBUTTON,MAKELPARAM(x,y));
            viewport.probe(WM_MOUSEMOVE,MK_LBUTTON,MAKELPARAM(xEnd,yEnd));
            auto preview=std::move(cameraInput);cameraInput=nullptr;
            if(preview.value("command",std::string())!="transformPreview")throw std::runtime_error("Native transform hit failed");
            const auto frame=drawViewport(std::move(preview));
            if((!frame.contains("translation")&&!frame.contains("sceneTransform"))||inspectActor()!=transformBefore)throw std::runtime_error("Native transform preview failed");
            viewport.probe(WM_LBUTTONUP,0,MAKELPARAM(xEnd,yEnd));
            auto commit=std::move(cameraInput);cameraInput=nullptr;const auto sent=commit.dump();const auto committed=drawViewport(std::move(commit));
            const auto after=inspectActor();
            if(after.at(field)==transformBefore.at(field))throw std::runtime_error(std::string("Native transform commit failed: ")+field+" sent "+sent+" got "+committed.value("sceneTransform",Json()).dump()+" preview "+committed.value("preview",Json()).dump());
            for(const auto* other:{"position","rotation","scale"})
                if(std::string(other)!=field&&after.at(other)!=transformBefore.at(other))throw std::runtime_error("Native transform changed a separate field");
            command(Undo);
            if(inspectActor()!=transformBefore)throw std::runtime_error("Native transform undo failed");
            transformEvidence[field]=true;
        }
        {// Uniform scale: the centre handle of the scale gizmo scales every axis.
            viewport.probe(WM_KEYDOWN,'R',0);const auto handles=drawViewport().at("segments");POINT c{-1,-1};for(const auto& s:handles)if(s.at(0)==6){c={LONG(std::lround((s.at(1).get<double>()+s.at(3).get<double>())/2)),LONG(std::lround((s.at(2).get<double>()+s.at(4).get<double>())/2))};break;}
            if(c.x>=0){viewport.probe(WM_LBUTTONDOWN,MK_LBUTTON,MAKELPARAM(c.x,c.y));viewport.probe(WM_MOUSEMOVE,MK_LBUTTON,MAKELPARAM(c.x+30,c.y-30));viewport.probe(WM_LBUTTONUP,0,MAKELPARAM(c.x+30,c.y-30));auto commit=std::move(cameraInput);cameraInput=nullptr;drawViewport(std::move(commit));
                const auto after=inspectActor().at("scale"),before=transformBefore.at("scale");uniformScale=after.at(0)!=before.at(0)&&std::abs(after.at(0).get<double>()/before.at(0).get<double>()-after.at(1).get<double>()/before.at(1).get<double>())<1e-6;command(Undo);}}
        {// Flying: W/E reach the viewport while the right button is held (the editor-wide tool keys stand aside), and RMB drag looks in place.
            viewport.probe(WM_RBUTTONDOWN,MK_RBUTTON,MAKELPARAM(30,30));MSG m{};m.hwnd=viewport.handle();m.message=WM_KEYDOWN;m.wParam='E';const bool taken=letterShortcut(m);const auto toolKept=viewport.transformTool();
            const auto ground=drawViewport().at("cameraPosition");viewport.probe(WM_KEYDOWN,'E',0);Sleep(20);viewport.probe(WM_TIMER,1,0);auto fly=std::move(cameraInput);cameraInput=nullptr;const auto raised=drawViewport(fly).at("cameraPosition");viewport.probe(WM_KEYUP,'E',0);
            const auto eye=drawViewport().at("cameraPosition");viewport.probe(WM_MOUSEMOVE,MK_RBUTTON,MAKELPARAM(60,40));auto look=std::move(cameraInput);cameraInput=nullptr;const auto looked=drawViewport(look);
            viewport.probe(WM_RBUTTONUP,0,MAKELPARAM(60,40));cameraInput=nullptr;
            double drift=0;for(int k=0;k<3;k++)drift=std::max(drift,std::abs(looked.at("cameraPosition").at(k).get<double>()-eye.at(k).get<double>()));
            flightKeys=!taken&&toolKept==viewport.transformTool()&&fly.value("command",std::string())=="flyTick"&&raised.at(1).get<double>()>ground.at(1).get<double>()&&look.value("command",std::string())=="look"&&drift<1e-3&&!viewportFlying();}
        bool outline=false,hover=false,arrowCamera=false,doubleFocus=false,escCancel=false,drawer=false,englishHelp=false;
        {// Selection outline, hover under the cursor, arrows move the camera with nothing selected, double-click focus, Esc puts a dragged camera back.
            if(sceneSelection.empty()&&!hierarchyOrder.empty())selectActor(hierarchyOrder.front());command(FocusActor);cameraInput=nullptr;
            const auto selectedFrame=drawViewport();outline=selectedFrame.value("outlines",0)>0;
            const auto size=viewport.size();viewport.probe(WM_MOUSEMOVE,0,MAKELPARAM(size.cx/2,size.cy/2));viewport.probe(WM_TIMER,2,0);auto hoverInput=std::move(cameraInput);cameraInput=nullptr;const auto hovered=drawViewport(hoverInput.is_object()?std::move(hoverInput):Json::object());hover=hovered.value("hovered",std::string())!="";
            viewport.probe(WM_LBUTTONDBLCLK,MK_LBUTTON,MAKELPARAM(size.cx/2,size.cy/2));auto dbl=std::move(cameraInput);cameraInput=nullptr;doubleFocus=dbl.is_object()&&dbl.value("command",std::string())=="focus";
            const auto keep=sceneSelection;perform(DeselectActors);const auto before=drawViewport().at("cameraPosition");viewport.probe(WM_KEYDOWN,VK_UP,0);auto arrow=std::move(cameraInput);cameraInput=nullptr;const auto after=arrow.is_object()?drawViewport(std::move(arrow)).at("cameraPosition"):before;arrowCamera=after!=before;selectActor(keep);
            const auto start=drawViewport().at("cameraPosition");viewport.probe(WM_RBUTTONDOWN,MK_RBUTTON,MAKELPARAM(40,40));viewport.probe(WM_MOUSEMOVE,MK_RBUTTON,MAKELPARAM(140,90));auto look=std::move(cameraInput);cameraInput=nullptr;drawViewport(std::move(look));
            viewport.probe(WM_KEYDOWN,VK_ESCAPE,0);auto cancel=std::move(cameraInput);cameraInput=nullptr;const auto cancelCommand=cancel.is_object()?cancel.value("command",std::string()):std::string();const auto restored=cancel.is_object()?drawViewport(std::move(cancel)):Json::object();viewport.probe(WM_RBUTTONUP,0,MAKELPARAM(140,90));cameraInput=nullptr;
            double drift=1;if(restored.contains("cameraPosition")){drift=0;for(int k=0;k<3;k++)drift=std::max(drift,std::abs(restored.at("cameraPosition").at(k).get<double>()-start.at(k).get<double>()));}escCancel=cancelCommand=="dragCancel"&&drift<1e-4;
            const auto slot=dockSlotOf("content");const auto keepTab=dockActive[slot];dockActive[slot]="log";perform(ContentDrawer);drawer=dockActive[slot]=="content";dockActive[slot]=keepTab;layout();
            {auto& on=hb::editor_english::enabled();const bool was=on;on=true;englishHelp=std::wstring(helpText(false)).rfind(L"Keyboard Shortcuts",0)==0;on=was;}}
        if(!outline||!hover||!arrowCamera||!doubleFocus||!escCancel||!drawer||!englishHelp)throw std::runtime_error("Native viewport UI failed: "+Json{{"outline",outline},{"hover",hover},{"arrowCamera",arrowCamera},{"doubleFocus",doubleFocus},{"escCancel",escCancel},{"drawer",drawer},{"englishHelp",englishHelp}}.dump());
        if(!uniformScale||!flightKeys)throw std::runtime_error(std::string("Native viewport controls failed: uniform=")+(uniformScale?"1":"0")+" flight="+(flightKeys?"1":"0"));
        viewport.probe(WM_KEYDOWN,'W',0);
        const auto beforeAssetDrop=Json::parse(document.at("text").get<std::string>()).at("objects").size();
        const auto surface=viewport.size();
        POINT dropPoint{surface.cx/2,surface.cy/2};
        viewport.toScreen(dropPoint);ScreenToClient(files,&dropPoint);
        draggedAsset="Assets/S_Native.hbsprite.json";
        SendMessageW(files,WM_LBUTTONUP,0,MAKELPARAM(dropPoint.x,dropPoint.y));
        const auto placed=Json::parse(document.at("text").get<std::string>()).at("objects");
        if(placed.size()!=beforeAssetDrop+1||placed.back().at("kind")!="sprite"||placed.back().at("id")!=sceneSelection)
            throw std::runtime_error("Native scene asset drop failed: "+utf8(controlText(status)));
        command(Undo);
        if(Json::parse(document.at("text").get<std::string>()).at("objects").size()!=beforeAssetDrop)
            throw std::runtime_error("Native scene asset drop undo failed");
        Json playEvidence;
        if(!env(L"HB_EDITOR_TEST_PLAYER").empty()){
            auto playReport=smoke;playReport+=L".play.json";
            startPlay(playReport,L"NativeTake","Assets/TakeNative.hbtakepreset.json",true,L"NativeMix");waitForPlaySmoke();
            const auto result=Json::parse(read(playReport));
            playEvidence={{"frames",result.at("frames")},{"webview",result.at("webview")},{"backend",result.at("renderer").at("backend")},{"scene",result.at("logic").at("scene")},{"profile",profileSeen},{"log",std::any_of(logEntries.begin(),logEntries.end(),[](const LogEntry& e){return e.text.rfind("플레이: 플레이 시작",0)==0;})}};
            if(!profileSeen||!playEvidence.at("log").get<bool>()||playEvidence.at("frames")!=16||playEvidence.at("webview")!=false||playEvidence.at("backend")!="D3D12"||playEvidence.at("scene")!=document.at("path"))
                throw std::runtime_error("Native editor play evidence mismatch");
            finishAudioCapture();
            finishTake();
            const auto take=Json::parse(document.at("text").get<std::string>());
            if(std::none_of(take.at("tracks").begin(),take.at("tracks").end(),[&](const Json& row){return row.at("target")==newCube&&row.at("type")=="component";}))
                throw std::runtime_error("Native editor take has no recorded object");
            playEvidence["take"]=document.at("path");
            showDocument(request("document.open",{{"path","Assets/Scenes/TravelAudio.hbscene.json"}}));
            auto audioReport=smoke;audioReport+=L".travel-audio.json";
            startPlay(audioReport,{},"transform",false,L"TravelMix");waitForPlaySmoke();
            const auto audioPlay=Json::parse(read(audioReport)).at("logic");
            if(audioPlay.at("scene")!="Assets/Scenes/ArrivalAudio.hbscene.json"||audioPlay.at("sceneHistory").size()!=2)
                throw std::runtime_error("Native audio capture did not travel to the second scene");
            finishAudioCapture();
            showDocument(request("document.open",{{"path","Assets/Scenes/NativeDebug.hbscene.json"}}));
            auto debugReport=smoke;debugReport+=L".debug.json";
            startPlay(debugReport);waitForPlaySmoke();
            const auto debug=Json::parse(read(debugReport));
            if(playBreaks!=5||!debugHighlight||debugPath!=std::vector<std::string>{"debug-other:Print String:0","debug-other:Print String:0","debug-other:DebugInner:0","debug-other:Print String:1","debug-other:Print String:0"}||debug.at("logic").at("logs").dump().find("HB_BREAK_NEXT")==std::string::npos)throw std::runtime_error("Native breakpoint, step and continue failed: "+std::to_string(playBreaks)+" "+Json(debugPath).dump());
            if(!playDebug.is_object()||playDebug.at("file")!="Assets/BP_NativeDebug.hbblueprint.json"||
                playDebug.at("variables").empty()||playDebug.at("variables").front().at("value")!="27"||
                playDebug.at("watched").empty()||playDebug.at("watched").front().at("value")!="미실행")
                throw std::runtime_error("Native debugger snapshot failed: "+playDebug.dump());
            atBreakpoint=true;inspectPlay(false);atBreakpoint=false;
            if(document.at("path")!=playDebug.at("file")||graphSelection!=playDebug.at("node"))
                throw std::runtime_error("Native debugger graph focus failed");
            // Three players in one go: the first window hosts, two hidden ones join, all end together.
            showDocument(request("document.open",{{"path","Assets/Scenes/NativeCameras.hbscene.json"}}));
            auto playersReport=smoke;playersReport+=L".players.json";command(static_cast<Command>(PlayPlayers1+2));
            const auto breaks=playBreaks;const auto debugged=playDebug; // the report below tells these of the breakpoint run
            startPlay(playersReport);const int peers=peerCount;waitForPlaySmoke();command(PlayPlayers1);playBreaks=breaks;playDebug=debugged;
            const auto network=Json::parse(read(playersReport)).value("network",Json::object());
            JOBOBJECT_BASIC_ACCOUNTING_INFORMATION left{};for(int i=0;i<300;++i){QueryInformationJobObject(peerJob,JobObjectBasicAccountingInformation,&left,sizeof(left),nullptr);if(!left.ActiveProcesses)break;Sleep(100);}
            if(peers!=2||network.value("players",Json::array()).size()!=3||network.value("state",std::string())!="playing"||left.ActiveProcesses)throw std::runtime_error("Native play with several players failed: "+std::to_string(peers)+" "+std::to_string(left.ActiveProcesses)+" "+network.dump());
            playEvidence["players"]=network.at("players");
            showDocument(request("document.open",{{"path",playEvidence.at("take")}}));
        }
        showDocument(request("document.open",{{"path","Assets/Scenes/NativeCameras.hbscene.json"}}));
        SendMessageW(views,CB_SETCURSEL,1,0);
        SendMessageW(window,WM_COMMAND,MAKEWPARAM(Views,CBN_SELCHANGE),LPARAM(views));
        const auto multiCamera=drawViewport({{"capture",true}});
        if(multiCamera.at("backend")!="D3D12"||multiCamera.at("cameraViews")!=2)throw std::runtime_error("Native camera composition failed: "+multiCamera.dump());
        const auto cameraSize=viewport.size();
        for(int i=0;i<2;++i){
            const auto picked=drawViewport({{"command","pick"},{"x",cameraSize.cx*(i?3:1)/4},{"y",cameraSize.cy/2}});
            if(picked.at("selection")!=(i?"cube-right":"cube-left"))throw std::runtime_error("Native camera region selection failed: "+picked.dump());
        }
        command(PinDocument);
        const auto cameraWindow=documentWindows.begin()->first;
        auto& cameraPane=documentWindows.at(cameraWindow);
        SendMessageW(cameraPane.viewPicker,CB_SETCURSEL,1,0);
        SendMessageW(cameraWindow,WM_COMMAND,MAKEWPARAM(DocView,CBN_SELCHANGE),LPARAM(cameraPane.viewPicker));
        const auto independentCamera=drawWindowScene(cameraWindow,cameraPane,{{"capture",true}});
        if(independentCamera.at("backend")!="D3D12"||independentCamera.at("cameraViews")!=2)throw std::runtime_error("Independent native scene surface failed");
        SendMessageW(cameraWindow,WM_CLOSE,0,0);
        if(!sceneSurfaces.empty()||!documentWindows.empty())throw std::runtime_error("Independent scene surface close failed");
        showDocument(request("document.open",{{"path","Assets/AN_Native.hbanimation.json"}}));
        assetCanvas.probeAddKey();assetCanvas.probePaint();
        const auto timelineSurface=assetCanvas.inspect();
        if(timelineSurface.at("backend")!="D3D12"||!document.at("dirty").get<bool>())
            throw std::runtime_error("Native timeline key editing failed");
        command(Save);
        showDocument(request("document.open",{{"path","Assets/LS_Native.hbsequence.json"}}));
        showDocument(request("timeline.edit",{{"action","trackAdd"},{"type","position"},{"expectedRevision",document.at("revision")}}));
        assetCanvas.probeAddKey();assetCanvas.probePaint();
        if(!document.at("dirty").get<bool>()||assetCanvas.inspect().at("backend")!="D3D12")
            throw std::runtime_error("Native sequence editing failed");
        assetCanvas.probeSelectFirstKey();
        if(timelineTrack.empty()||timelineKey!=0)throw std::runtime_error("Sequence curve key selection failed");
        showDocument(request("timeline.curveEdit",{{"track",timelineTrack},{"index",timelineKey},{"key","interpolation"},{"value","constant"},{"expectedRevision",document.at("revision")}}));
        command(ShowCurve);assetCanvas.probePaint();assetCanvas.probeCurveDrag();
        const auto curveTrack=Json::parse(document.at("text").get<std::string>()).at("tracks").front();
        const auto curveValue=curveTrack.at("keys").front().at("value").at(0).get<double>();
        if(curveValue<=0||assetCanvas.inspect().at("backend")!="D3D12")
            throw std::runtime_error("Native sequence curve editing failed: "+std::to_string(curveValue)+" "+assetCanvas.inspect().dump()+" "+utf8(controlText(status)));
        assetCanvas.probeCurveHandle();
        const auto curveEdited=Json::parse(document.at("text").get<std::string>()).at("tracks").front().at("keys").front();
        if(!curveEdited.contains("leaveControl")||curveEdited.at("leaveControl").at(0).get<double>()<=0)
            throw std::runtime_error("Native curve tangent editing failed: "+utf8(controlText(status)));
        const auto groupBefore=Json::parse(document.at("text").get<std::string>()).at("tracks").front().at("keys");
        assetCanvas.probeCurveGroup();
        const auto groupAfter=Json::parse(document.at("text").get<std::string>()).at("tracks").front().at("keys");
        for(std::size_t i=0;i<2;++i){
            if(groupAfter.at(i).at("value").at(0).get<double>()<=groupBefore.at(i).at("value").at(0).get<double>()||groupAfter.at(i).at("value").at(1)!=groupBefore.at(i).at("value").at(1))
                throw std::runtime_error("Native curve multi-key editing failed: "+utf8(controlText(status)));
        }
        assetCanvas.probeCurveBox();
        const auto boxAfter=Json::parse(document.at("text").get<std::string>()).at("tracks").front().at("keys");
        for(std::size_t i=0;i<2;++i)
            if(boxAfter.at(i).at("value").at(1).get<double>()<=groupAfter.at(i).at("value").at(1).get<double>())
                throw std::runtime_error("Native curve selection box did not move selected channels");
        showDocument(request("timeline.curveEdit",{{"track",timelineTrack},{"index",timelineKey},{"key","interpolation"},{"value","constant"},{"expectedRevision",document.at("revision")}}));
        command(ShowCurve);
        command(Save);
        showDocument(request("document.open",{{"path","Assets/BT_Native.hbbehaviortree.json"}}));
        editGraph({{"action","add"},{"key","task"},{"x",340},{"y",260}});
        if(model.at("edges").size()!=1)throw std::runtime_error("Native behavior tree editing failed");
        graph.probePaint();command(Save);
        showDocument(request("document.open",{{"path","Assets/FSM_Native.hbstatemachine.json"}}));
        editGraph({{"action","add"},{"key","state"},{"x",420},{"y",340}});
        graph.probeConnect({{"node",model.at("nodes").front().at("id")},{"pin","out"}},{{"node",model.at("nodes").back().at("id")},{"pin","in"}});
        if(model.at("edges").size()!=1)throw std::runtime_error("Native state machine transition failed");
        command(Save);
        // Visual effect: a module from the palette, a value typed in the details panel, and the preview running on the GPU.
        showDocument(request("document.open",{{"path","Assets/VFX_Native.hbvfx.json"}}));
        if(model.at("views").size()<2||view!=model.at("view"))throw std::runtime_error("Native effect graph emitters missing");
        editGraph({{"action","add"},{"key","update/limitSpeed"},{"x",1120},{"y",900}});
        graphSelection=Json::parse(document.at("text").get<std::string>()).at("emitters").at(0).at("update").back().at("id").get<std::string>();refreshGraphInputs();
        form.probe({{"action","edit"},{"i",1},{"text","6.5"}});
        if(Json::parse(document.at("text").get<std::string>()).at("emitters").at(0).at("update").back().at("speed")!=6.5)throw std::runtime_error("Native effect value edit failed");
        command(PreviewAsset);
        std::size_t effectAlive=0;for(int i=0;i<200&&!effectAlive;i++){Sleep(40);const auto shown=drawPreview();for(const auto& e:shown.value("effects",Json::array())){if(e.contains("error"))throw std::runtime_error("Native effect preview: "+e.dump());if(e.value("source",std::string())=="gpu")effectAlive+=e.value("alive",std::size_t(0));}}
        if(!effectAlive)throw std::runtime_error("Native effect preview shows no particles");
        command(PreviewAsset);
        command(Save);
        // Procedural placement: a node from the palette, a value typed in the details panel, and the preview.
        showDocument(request("document.open",{{"path","Assets/PG_Native.hbplacement.json"}}));const auto placementNodes=model.at("nodes").size();
        editGraph({{"action","add"},{"key","chance"},{"x",300},{"y",300}});graph.probeConnect({{"node","surface1"},{"pin","out"}},{{"node","chance1"},{"pin","points"}});
        graphSelection="chance1";refreshGraphInputs();form.probe({{"action","edit"},{"i",1},{"text","0.25"}});
        {const auto data=Json::parse(document.at("text").get<std::string>());if(model.at("nodes").size()!=placementNodes+1||data.at("nodes").back().at("points")!="surface1"||data.at("nodes").back().at("keep")!=.25)throw std::runtime_error("Native placement graph edit failed: "+data.at("nodes").back().dump());}
        command(PreviewAsset);drawPreview();command(PreviewAsset);command(Save);
        showDocument(request("document.open",{{"path","Assets/W_Native.hbwidget.json"}}));
        editWidget({{"action","add"},{"key","Button"}});
        const auto widget=widgetSelection;
        refreshWidget();
        assetCanvas.probeMoveWidget(widget,20,15);
        const auto widgetDocument=Json::parse(document.at("text").get<std::string>());
        if(widgetDocument.at("nodes").back().at("slot").at("offset").at(0)<=32)
            throw std::runtime_error("Native widget pointer move failed");
        refreshWidget();assetCanvas.probeResizeWidget(widget,24,12);
        const auto resizedWidget=Json::parse(document.at("text").get<std::string>()).at("nodes").back();
        if(resizedWidget.at("slot").at("offset").at(2).get<double>()<=widgetDocument.at("nodes").back().at("slot").at("offset").at(2).get<double>())
            throw std::runtime_error("Native widget resize failed");
        refreshWidget();assetCanvas.probePaint();
        const auto widgetSurface=assetCanvas.inspect();
        if(widgetSurface.at("backend")!="D3D12"||widgetSurface.at("rows")<2)
            throw std::runtime_error("Native widget canvas failed");
        command(Save);
        showDocument(request("document.open",{{"path","Assets/Blueprints/BP_Garden.hbblueprint.json"}}));
        const auto count=model.at("nodes").size();
        graphSearchProbe=L"print";
        graph.probePalette(456,376);
        if(!graphSearchProbe.empty()||model.at("nodes").back().at("x")!=420)throw std::runtime_error("Native graph palette search failed");
        if(model.at("nodes").size()!=count+1)throw std::runtime_error("Blueprint node creation failed");
        command(Undo);if(model.at("nodes").size()!=count)throw std::runtime_error("Blueprint undo failed");
        command(Redo);
        const auto movedId=model.at("nodes").back().at("id").get<std::string>();
        graph.probeMove(movedId,32,16);
        if(model.at("nodes").back().at("x")!=452||model.at("nodes").back().at("y")!=356)throw std::runtime_error("Blueprint native drag failed");
        editGraph({{"action","add"},{"key","print"},{"x",145},{"y",340}});
        const auto edgeCount=model.at("edges").size();
        graph.probeWire({{"node",model.at("nodes").back().at("id")},{"pin","then"}},{{"node",movedId},{"pin","exec"}});
        if(model.at("edges").size()!=edgeCount+1)throw std::runtime_error("Blueprint native connection failed");
        graphSearchProbe=wide(movedId);graph.probeFind();
        if(graphSelection!=movedId)throw std::runtime_error("Native graph node find failed");
        form.probe({{"action","edit"},{"i",0},{"text","네이티브 그래프 검사"}});
        if(document.at("text").get<std::string>().find("네이티브 그래프 검사")==std::string::npos)throw std::runtime_error("Blueprint input value edit failed");
        command(PreviewAsset);
        const auto componentPreview=drawPreview({{"capture",true}});
        if(componentPreview.at("backend")!="D3D12"||componentPreview.at("calls")<1||!componentPreview.at("warnings").empty()||!componentPreview.at("shaderPreparation").at("ready").get<bool>())
            throw std::runtime_error("Native component preview failed: "+componentPreview.dump());
        command(PreviewAsset);
        graph.probePaint();const auto blueprintSurface=graph.inspect();
        if(blueprintSurface.at("backend")!="D3D12")throw std::runtime_error("Blueprint graph present failed: "+blueprintSurface.at("graphicsError").get<std::string>());
        command(Save);
        showDocument(request("document.open",{{"path","Assets/Materials/Moss_stone.hbmaterial.json"}}));
        const auto materialCount=model.at("nodes").size();const auto paletteEntry=model.at("palette").front();
        editGraph({{"action","add"},{"key",paletteEntry.at("id")},{"x",230},{"y",200}});
        if(model.at("nodes").size()!=materialCount+1)throw std::runtime_error("Material node creation failed");
        command(PreviewAsset);
        const auto materialPreview=drawPreview({{"capture",true}});
        if(materialPreview.at("backend")!="D3D12"||materialPreview.at("calls")<1||!materialPreview.at("warnings").empty()||!materialPreview.at("shaderPreparation").at("ready").get<bool>())
            throw std::runtime_error("Native material preview failed: "+materialPreview.dump());
        command(PreviewAsset);
        command(Save);command(Detach);
        if(!detached||graph.parentWindow()!=detached)throw std::runtime_error("Graph detach failed");
        graph.probePaint();const auto materialSurface=graph.inspect();
        if(materialSurface.at("backend")!="D3D12"||materialSurface.at("paints")<=blueprintSurface.at("paints"))throw std::runtime_error("Detached graph present failed: "+materialSurface.at("graphicsError").get<std::string>());
        command(Detach);
        if(detached||graph.parentWindow()!=window)throw std::runtime_error("Graph redock failed");
        showDocument(request("document.open",{{"path","Assets/Materials/PM_Native.hbphysicalmaterial.json"}}));
        int controlId=0;
        while(fields.at(controlId).at("key")!="friction")++controlId;
        form.probe({{"action","edit"},{"i",controlId},{"text","0.75"}});
        if(!document.at("dirty").get<bool>())throw std::runtime_error("Native asset edit failed");
        command(Save);
        form.probe({{"action","paint"}});
        const auto assetSurface=form.inspect();
        if(assetSurface.at("backend")!="D3D12")throw std::runtime_error("Asset panel present failed: "+assetSurface.at("graphicsError").get<std::string>());
        showDocument(request("document.open",{{"path","Assets/Blueprints/BP_Garden.hbblueprint.json"}}));
        command(PinDocument);
        if(documentWindows.size()!=1)throw std::runtime_error("Independent graph window missing");
        const auto graphWindow=documentWindows.begin()->first;
        auto& graphPane=documentWindows.at(graphWindow);
        graphPane.graph->probeMove(graphPane.model.at("nodes").front().at("id"),0,0);
        if(graphPane.selection.empty())throw std::runtime_error("Independent graph selection failed");
        graphPane.graphForm->probe({{"action","paint"}});
        if(graphPane.graphForm->inspect().at("backend")!="D3D12")throw std::runtime_error("Independent graph inspector present failed");
        showDocument(request("document.open",{{"path","Assets/Empty/가져오기.txt"}}));
        command(PinDocument);
        if(documentWindows.size()!=2)throw std::runtime_error("Independent text window missing");
        const auto textWindow=std::find_if(documentWindows.begin(),documentWindows.end(),[&](const auto& row){return row.first!=graphWindow;})->first;
        auto& textPane=documentWindows.at(textWindow);
        showDocument(request("document.open",{{"path","Assets/AM_Native.hbmontage.json"}}));
        assetCanvas.probePaint();graphPane.graph->probePaint();
        const auto independent=graphPane.graph->inspect();
        if(independent.at("backend")!="D3D12"||independent.at("paints")==0)throw std::runtime_error("Independent graph present failed");
        SendMessageW(textPane.editor,EM_SETSEL,0,-1);
        SendMessageW(textPane.editor,EM_REPLACESEL,TRUE,LPARAM(L"독립 문서 저장"));
        if(!textPane.draft)throw std::runtime_error("Independent text edit did not mark the draft");
        SendMessageW(textWindow,WM_COMMAND,DocSave,0);
        if(textPane.draft||textPane.doc.at("dirty")!=false||document.at("kind")!="montage")throw std::runtime_error("Independent document save changed the active document");
        const Json independentDocuments={{"graph",independent.at("backend")},{"count",documentWindows.size()}};
        saveLayout(documentWindowLayout());
        if(!closeDocumentWindows())throw std::runtime_error("Independent documents close failed");
        restoreDocumentWindows();
        if(documentWindows.size()!=2||document.at("kind")!="montage")throw std::runtime_error("Independent document layout restore changed the active document");
        if(!closeDocumentWindows())throw std::runtime_error("Restored independent documents close failed");
        showDocument(request("document.open",{{"path",document.at("tabs").front().at("path")}}));
        RECT firstTab{};if(!TabCtrl_GetItemRect(tabs,0,&firstTab))throw std::runtime_error("Native tab missing");
        const auto firstPath=document.at("tabs").front().at("path");
        RECT client{};GetClientRect(window,&client);
        POINT splitDrop{client.right-30,client.bottom/2};ClientToScreen(window,&splitDrop);
        dropTab(firstPath.get<std::string>(),splitDrop);
        if(!splitDocument||GetParent(splitDocument)!=window)throw std::runtime_error("Split document is not inside the main editor");
        const int splitX=splitDivider.left+2,splitY=splitDivider.top+65;
        SendMessageW(window,WM_LBUTTONDOWN,MK_LBUTTON,MAKELPARAM(splitX,splitY));
        SendMessageW(window,WM_MOUSEMOVE,MK_LBUTTON,MAKELPARAM(splitX-90,splitY));
        SendMessageW(window,WM_LBUTTONUP,0,MAKELPARAM(splitX-90,splitY));
        if(splitPercent<=43)throw std::runtime_error("Document split divider drag failed");
        POINT belowDrop{belowTarget.left+25,belowTarget.bottom-25};ClientToScreen(window,&belowDrop);
        dropTab(firstPath.get<std::string>(),belowDrop);
        if(!splitBelow||splitDivider.right<=splitDivider.left+5)throw std::runtime_error("Bottom document split failed");
        const int belowX=splitDivider.left+25,belowY=splitDivider.top+2;
        const auto previousSplitPercent=splitPercent;
        SendMessageW(window,WM_LBUTTONDOWN,MK_LBUTTON,MAKELPARAM(belowX,belowY));
        SendMessageW(window,WM_MOUSEMOVE,MK_LBUTTON,MAKELPARAM(belowX,belowY+70));
        SendMessageW(window,WM_LBUTTONUP,0,MAKELPARAM(belowX,belowY+70));
        if(splitPercent>=previousSplitPercent)throw std::runtime_error("Bottom divider drag failed");
        const auto resizedSplitPercent=splitPercent;
        saveLayout(documentWindowLayout());closeDocumentWindows();restoreDocumentWindows();
        if(!splitDocument||!splitBelow||splitPercent!=resizedSplitPercent||documentWindows.at(splitDocument).doc.at("path")!=firstPath)throw std::runtime_error("Split document restore failed");
        redockDocument(splitDocument);
        if(splitDocument)throw std::runtime_error("Split document merge failed");
        const auto lowerPath=document.at("tabs").at(1).at("path");
        openDocumentWindow(request("document.read",{{"path",firstPath}}),{{"split",true}});
        openDocumentWindow(request("document.read",{{"path",lowerPath}}),{{"split",true},{"below",true}});
        if(!splitDocument||!lowerSplitDocument||documentWindows.size()!=2||splitBelow)throw std::runtime_error("Native right and lower split failed");
        const auto lowerBefore=lowerSplitPercent;
        const auto lx=lowerSplitDivider.left+25,ly=lowerSplitDivider.top+2;
        SendMessageW(window,WM_LBUTTONDOWN,MK_LBUTTON,MAKELPARAM(lx,ly));
        SendMessageW(window,WM_MOUSEMOVE,MK_LBUTTON,MAKELPARAM(lx,ly+45));
        SendMessageW(window,WM_LBUTTONUP,0,MAKELPARAM(lx,ly+45));
        if(lowerSplitPercent>=lowerBefore)throw std::runtime_error("Native lower split resize failed");
        saveLayout(documentWindowLayout());closeDocumentWindows();restoreDocumentWindows();
        if(!splitDocument||!lowerSplitDocument||documentWindows.at(lowerSplitDocument).doc.at("path")!=lowerPath)throw std::runtime_error("Native simultaneous split restore failed");
        if(!closeDocumentWindows())throw std::runtime_error("Native simultaneous split close failed");
        const auto startX=(firstTab.left+firstTab.right)/2,startY=(firstTab.top+firstTab.bottom)/2;
        SendMessageW(tabs,WM_LBUTTONDOWN,MK_LBUTTON,MAKELPARAM(startX,startY));
        SendMessageW(tabs,WM_MOUSEMOVE,MK_LBUTTON,MAKELPARAM(startX,startY+2000));
        SendMessageW(tabs,WM_LBUTTONUP,0,MAKELPARAM(startX,startY+2000));
        if(documentWindows.size()!=1||documentWindows.begin()->second.doc.at("path")!=firstPath)
            throw std::runtime_error("Dragging a tab out did not detach the document");
        const auto draggedWindow=documentWindows.begin()->first;
        const auto dock=GetDlgItem(draggedWindow,DocDock);
        POINT destination{startX,startY};ClientToScreen(tabs,&destination);ScreenToClient(dock,&destination);
        SendMessageW(dock,WM_LBUTTONDOWN,MK_LBUTTON,MAKELPARAM(5,5));
        SendMessageW(dock,WM_MOUSEMOVE,MK_LBUTTON,MAKELPARAM(destination.x,destination.y));
        SendMessageW(dock,WM_LBUTTONUP,0,MAKELPARAM(destination.x,destination.y));
        MSG docking{};
        if(!PeekMessageW(&docking,window,redockMessage,redockMessage,PM_REMOVE))throw std::runtime_error("Dock drop did not post");
        DispatchMessageW(&docking);
        if(!documentWindows.empty()||document.at("path")!=firstPath)throw std::runtime_error("Dragging back did not dock the document");
        auto fieldDocument=request("document.open",{{"path","Assets/Materials/PM_Native.hbphysicalmaterial.json"}});
        const auto fieldFile=fieldDocument.at("path");
        openDocumentWindow(fieldDocument);
        auto& fieldPane=documentWindows.begin()->second;
        showDocument(request("document.open",{{"path","Assets/Scenes/Garden.hbscene.json"}}));
        const auto friction=std::find_if(fieldPane.assetFields.begin(),fieldPane.assetFields.end(),[](const Json& row){return row.at("key")=="friction";});
        if(friction==fieldPane.assetFields.end())throw std::runtime_error("Independent asset property missing");
        const auto index=friction-fieldPane.assetFields.begin();
        const auto originalField=Json::parse(fieldPane.doc.at("text").get<std::string>()).at("friction");
        fieldPane.assetForm->probe({{"action","paint"}});
        fieldPane.assetForm->probe({{"action","edit"},{"i",index},{"text","0.45"}});
        const auto changedField=request("document.read",{{"path",fieldFile}});
        if(fieldPane.assetForm->inspect().at("backend")!="D3D12"||Json::parse(changedField.at("text").get<std::string>()).at("friction")!=.45||
            document.at("path")==fieldFile)throw std::runtime_error("Independent native asset form editing failed");
        SendMessageW(documentWindows.begin()->first,WM_COMMAND,Undo,0);
        if(Json::parse(fieldPane.doc.at("text").get<std::string>()).at("friction")!=originalField)
            throw std::runtime_error("Independent native asset form undo failed");
        closeDocumentWindows();
        showDocument(request("document.open",{{"path","Assets/AG_Native.hbanimgraph.json"}}));
        const auto machineView=std::find_if(model.at("views").begin(),model.at("views").end(),[](const Json& row){
            return row.at(0).get<std::string>().rfind("machine:",0)==0;
        });
        if(machineView==model.at("views").end())throw std::runtime_error("Animation machine view missing");
        SendMessageW(views,CB_SETCURSEL,machineView-model.at("views").begin(),0);
        SendMessageW(window,WM_COMMAND,MAKEWPARAM(Views,CBN_SELCHANGE),LPARAM(views));
        if(model.at("nodes").size()<4||model.at("edges").size()<2)throw std::runtime_error("Animation state graph missing nodes or transitions");
        selectedTransition=request("graph.transitions",{{"view",view}}).front().at("id");refreshForm();
        const auto durationField=std::find_if(fields.begin(),fields.end(),[](const Json& row){return row.at("key")=="duration";});
        if(durationField==fields.end())throw std::runtime_error("Transition form missing duration");
        form.probe({{"action","edit"},{"i",durationField-fields.begin()},{"text","0.35"}});
        command(Save);
        graph.probePaint();
        const auto stateSurface=graph.inspect();
        if(stateSurface.at("backend")!="D3D12")throw std::runtime_error("Animation state graph present failed");
        showDocument(request("document.open",{{"path","Assets/S_Native.hbsprite.json"}}));
        const auto paintsBefore=assetCanvas.inspect().at("paints").get<std::uint64_t>();
        assetCanvas.probePaint();
        const auto imageSurface=assetCanvas.inspect();
        if(imageSurface.at("backend")!="D3D12"||imageSurface.at("paints").get<std::uint64_t>()<=paintsBefore||imageSurface.at("pixelBytes")!=64)
            throw std::runtime_error("Sprite canvas present failed: "+imageSurface.dump());
        showDocument(request("document.open",{{"path","Assets/SA_Native.hbspriteanimation.json"}}));
        command(PlaySpriteAnimation);assetCanvas.probePaint();
        if(spriteFrame!=0||assetCanvas.inspect().at("pixelBytes")!=64)throw std::runtime_error("Native sprite animation preview failed");
        command(PlaySpriteAnimation);
        showDocument(request("document.open",{{"path","Assets/TM_Native.hbtilemap.json"}}));
        tileIndex=7;
        assetCanvas.probe(WM_LBUTTONDOWN,MK_LBUTTON,MAKELPARAM(40,40));
        assetCanvas.probe(WM_LBUTTONUP,0,MAKELPARAM(104,40));
        assetCanvas.probePaint();command(Save);
        if(request("tilemap.view",{{"columns",4},{"rows",2}}).at("tiles").size()!=3||
            assetCanvas.inspect().at("backend")!="D3D12")throw std::runtime_error("Native tilemap stroke failed: "+utf8(controlText(status)));
        showDocument(request("document.open",{{"path","Assets/TM_Iso.hbtilemap.json"}}));
        tileIndex=3;assetCanvas.probeTileCell(1,2);assetCanvas.probePaint();command(Save);
        if(request("tilemap.view",{{"columns",4},{"rows",4}}).at("tiles").size()!=1)
            throw std::runtime_error("Native isometric tile painting failed");
        navigateFolder("Assets/Models");
        const auto nativeModel=std::find_if(entries.begin(),entries.end(),[](const Json& row){return row.at("path")=="Assets/Models/NativePreview.obj";});
        if(nativeModel==entries.end())throw std::runtime_error("Native model asset missing");
        const auto modelIndex=int(nativeModel-entries.begin());
        ListView_SetItemState(files,modelIndex,LVIS_SELECTED,LVIS_SELECTED);
        NMHDR openModel{files,Assets,NM_DBLCLK};SendMessageW(window,WM_NOTIFY,Assets,LPARAM(&openModel));
        if(!modelOpen())throw std::runtime_error("Native model settings did not open from the browser");
        const auto modelPreview=drawPreview({{"capture",true},{"command","focus"}});
        if(modelPreview.at("backend")!="D3D12"||modelPreview.at("calls")<1||!modelPreview.at("warnings").empty())
            throw std::runtime_error("Native model preview: "+modelPreview.dump());
        const auto modelPath=document.at("path");
        openDocumentWindow(document);
        auto modelPane=documentWindows.begin()->first;
        showDocument(request("document.open",{{"path","Assets/T_Native.hbterrain.json"}}));
        auto& independentModel=documentWindows.at(modelPane);
        const auto independentPreview=drawWindowScene(modelPane,independentModel,{{"capture",true},{"command","focus"}});
        if(!independentModel.assetPreview||independentModel.doc.at("path")!=modelPath||
            independentPreview.at("backend")!="D3D12"||independentPreview.at("calls")<1||!independentPreview.at("warnings").empty())
            throw std::runtime_error("Independent D3D12 asset preview: "+independentPreview.dump());
        destroyDocumentWindow(modelPane);
        const auto terrainBefore=document.at("revision");
        const auto terrainView=drawPreview({{"capture",true},{"command","focus"}});
        if(terrainView.at("backend")!="D3D12"||!terrainView.at("warnings").empty())throw std::runtime_error("Native terrain preview: "+terrainView.dump());
        const auto brushSize=previewViewport.size();
        const auto brushPoint=MAKELPARAM(brushSize.cx/2,brushSize.cy/2);
        const auto brushEnd=MAKELPARAM(brushSize.cx/2+16,brushSize.cy/2);
        previewViewport.probe(WM_LBUTTONDOWN,MK_LBUTTON,brushPoint);
        previewViewport.probe(WM_MOUSEMOVE,MK_LBUTTON,brushEnd);
        previewViewport.probe(WM_LBUTTONUP,0,brushEnd);
        if(previewInput.value("command",std::string())!="worldBrush"||previewInput.at("points").size()!=2)
            throw std::runtime_error("Native terrain pointer stroke missing");
        auto stroke=std::exchange(previewInput,Json());
        const auto terrainStroke=applyPreviewInput(std::move(stroke));
        if(document.at("revision")==terrainBefore||terrainStroke.at("worldBrush").empty())throw std::runtime_error("Native terrain stroke failed");
        command(Undo);
        if(document.at("revision")!=terrainBefore)throw std::runtime_error("Native terrain stroke undo failed");
        command(Redo);command(Save);
        showDocument(request("document.open",{{"path","Assets/F_Native.hbfoliage.json"}}));
        drawPreview({{"command","focus"}});
        const auto foliageView=applyPreviewInput({{"command","worldBrush"},{"points",{{brushSize.cx/2,brushSize.cy/2}}}});
        const auto planted=Json::parse(document.at("text").get<std::string>()).at("instances");
        if(foliageView.at("backend")!="D3D12"||!foliageView.at("warnings").empty()||planted.empty())
            throw std::runtime_error("Native foliage paint: "+foliageView.dump());
        const auto changedFoliage=drawPreview({{"capture",true}});
        if(changedFoliage.at("calls")<1||!changedFoliage.at("warnings").empty())throw std::runtime_error("Native foliage preview after paint: "+changedFoliage.dump());
        command(Save);
        showDocument(request("document.open",{{"path","Assets/SM_Native.hbmesh.json"}}));
        const auto meshView=drawPreview({{"capture",true},{"command","focus"}});
        const auto hit=applyPreviewInput({{"command","pick"},{"x",brushSize.cx/2},{"y",brushSize.cy/2}});
        if(meshView.at("backend")!="D3D12"||!meshView.at("warnings").empty()||worldFaces.size()!=1)
            throw std::runtime_error("Native mesh face selection: "+hit.dump());
        editWorld({{"action","geometry"},{"settings",{{"operation","subdivide"},{"faces",{worldFaces.begin()->first}}}}});
        clearWorldMeshSelection();meshSelectionMode=1;
        applyPreviewInput({{"command","pick"},{"x",brushSize.cx/2},{"y",brushSize.cy/2}});
        if(worldEdges.size()!=1)throw std::runtime_error("Native mesh edge selection failed");
        const auto beforeEdges=Json::parse(document.at("text").get<std::string>()).at("indices").size();
        editWorld({{"action","geometry"},{"settings",meshEditSettings("splitEdges")}});
        if(Json::parse(document.at("text").get<std::string>()).at("indices").size()<=beforeEdges)
            throw std::runtime_error("Native mesh edge split failed");
        command(Undo);
        clearWorldMeshSelection();meshSelectionMode=2;
        applyPreviewInput({{"command","pick"},{"x",brushSize.cx/2},{"y",brushSize.cy/2}});
        if(worldVertices.size()!=1)throw std::runtime_error("Native mesh vertex selection failed");
        auto normal=meshEditSettings("setNormals");normal["normal"]={0,1,0};
        editWorld({{"action","geometry"},{"settings",normal}});
        auto mesh=Json::parse(document.at("text").get<std::string>());
        if(mesh.at("normals").at(*worldVertices.begin())!=Json::array({0,1,0}))
            throw std::runtime_error("Native mesh vertex normal failed");
        editWorld({{"action","geometry"},{"settings",meshEditSettings("uvCopy")}});
        const auto inspection=request("world.meshUVInspect",{{"channel",1},{"expectedRevision",document.at("revision")}});
        if(inspection.at("present")!=true||inspection.at("triangles")!=15)
            throw std::runtime_error("Native UV copy and inspection failed");
        clearWorldMeshSelection();meshUVOpen=true;meshUVChannel=1;layout();
        const auto uv=refreshMeshUV();
        const int ux=uv.at("width").get<int>()/2,uy=uv.at("height").get<int>()/2;
        assetCanvas.probe(WM_LBUTTONDOWN,MK_LBUTTON,MAKELPARAM(ux,uy));
        assetCanvas.probe(WM_LBUTTONUP,0,MAKELPARAM(ux,uy));
        if(worldFaces.empty())throw std::runtime_error("Native UV face pick failed");
        const auto uvBefore=document.at("revision");
        assetCanvas.probe(WM_LBUTTONDOWN,MK_LBUTTON,MAKELPARAM(ux,uy));
        assetCanvas.probe(WM_LBUTTONUP,0,MAKELPARAM(ux+12,uy));
        assetCanvas.probePaint();
        if(document.at("revision")==uvBefore||assetCanvas.inspect().at("backend")!="D3D12")
            throw std::runtime_error("Native UV drag and presentation failed");
        command(Undo);
        if(document.at("revision")!=uvBefore)throw std::runtime_error("Native UV drag undo failed");
        command(Save);
        showDocument(request("document.open",{{"path","Assets/LOD_Native.hblod.json"}}));
        editWorld({{"action","addLevel"},{"settings",{{"asset","Assets/SM_Native.hbmesh.json"},{"threshold",1}}}});
        const auto lodView=drawPreview({{"capture",true},{"command","focus"}});
        if(lodView.at("backend")!="D3D12"||lodView.at("calls")<1||!lodView.at("warnings").empty())
            throw std::runtime_error("Native LOD preview: "+lodView.dump());
        command(Save);
        showDocument(request("document.open",{{"path","Assets/A_Native.hbaudioasset.json"}}));
        command(ShowAudioWaveform);assetCanvas.probePaint();
        if(assetCanvas.inspect().at("backend")!="D3D12")throw std::runtime_error("Native waveform present failed");
        // Help menu: both pages open in the one help window and the shortcut page lists the real accelerators.
        const auto helpPage=[&](Command page){command(page);wchar_t title[128]{};GetWindowTextW(helpWindow,title,128);const HWND text=GetWindow(helpWindow,GW_CHILD);std::wstring body(size_t(GetWindowTextLengthW(text))+1,L' ');body.resize(GetWindowTextW(text,body.data(),int(body.size())));return std::pair<std::wstring,std::wstring>{title,body};};
        const auto startPage=helpPage(ShowHelp),keysPage=helpPage(ShowShortcuts);const HWND helpOwner=helpWindow;
        const auto helpHas=[&](const std::wstring& body,const wchar_t* korean,const wchar_t* english){return body.find(hb::editor_english::enabled()?english:korean)!=std::wstring::npos;};
        const bool help=helpHas(startPage.first,L"시작하기",L"Getting Started")&&helpHas(startPage.second,L"새 프로젝트",L"New Project")&&helpHas(keysPage.first,L"단축키",L"Keyboard Shortcuts")&&keysPage.second.find(L"Shift+F5")!=std::wstring::npos&&keysPage.second.find(L"Ctrl+Z")!=std::wstring::npos&&helpWindow==helpOwner;
        SendMessageW(helpWindow,WM_CLOSE,0,0);if(!help||IsWindow(helpOwner))throw std::runtime_error("Native help window failed");
        // Docking: the output log tab moves to the right area, shows there, and moves back.
        moveDockPanel("log","right");const bool logRight=dockSlotOf("log")=="right"&&dockActive["right"]=="log"&&console.inspect().value("shown",false);
        moveDockPanel("log","bottom");dockActive["bottom"]="content";layout();const bool logBack=dockSlotOf("log")=="bottom"&&dockSlots["right"]==std::vector<std::string>{"details"};
        if(!logRight||!logBack)throw std::runtime_error("Native docking failed");
        // Editing basics through the real menu commands: Ctrl-select two rows, copy, paste, undo, search filter.
        showDocument(request("document.open",{{"path",startupScenePath}}));refreshScene();
        const auto objectCount=[&]{return request("scene.hierarchy").size();};const auto countBefore=objectCount();
        if(hierarchyOrder.size()<2)throw std::runtime_error("Native editing basics need two scene objects");
        selectActor(hierarchyOrder.at(0));selectActor(hierarchyOrder.at(1),1);const bool multiSelect=selectedIds().size()==2;
        command(CopyActor);command(PasteActor);const bool pasted=objectCount()==countBefore+2&&selectedIds().size()==2;
        command(Undo);const bool undone=objectCount()==countBefore;
        SetWindowTextW(hierarchySearch,L"no-such-object-name");const bool filtered=hierarchyOrder.empty();
        SetWindowTextW(hierarchySearch,L"");const bool unfiltered=hierarchyOrder.size()==countBefore;
        // Outliner double-click frames the object; a selected object shows gizmo handles.
        selectActor(hierarchyOrder.at(0));const auto viewBefore=drawViewport().value("cameraPosition",Json());
        // Real mouse order: press, release, double-click, release.
        hierarchy.probe({{"action","click"},{"row",0},{"part","item"}});hierarchy.probe({{"action","dblclick"},{"row",0},{"part","item"}});auto focusInput=std::move(cameraInput);cameraInput=nullptr;
        const auto focusState=drawViewport(focusInput.is_object()?std::move(focusInput):Json::object());const bool focusMoved=focusState.value("cameraPosition",Json())!=viewBefore&&focusState.value("animating",false);const bool gizmoShown=!focusState.value("segments",Json::array()).empty();
        // Box select, view modes, game view, quad panes and the undo history panel.
        const auto keptPrimary=sceneSelection;const auto keptExtra=sceneExtra;const auto area=viewport.size();
        const auto boxed=drawViewport({{"command","boxSelect"},{"box",{0,0,int(area.cx),int(area.cy)}}});const bool boxSelected=boxed.contains("boxSelection")&&!boxed.at("boxSelection").empty()&&!sceneSelection.empty();
        sceneSelection=keptPrimary;sceneExtra=keptExtra;refreshHierarchy();
        viewMode="wireframe";const bool wireframe=drawViewport().contains("segments");viewMode="unlit";const bool unlit=drawViewport().contains("segments");viewMode="lit";
        gameView=true;const bool gameViewHidden=drawViewport().value("segments",Json::array()).empty();gameView=false;
        quadView=true;const bool quad=drawViewport({{"command","orbit"},{"dx",4.0},{"dy",0.0},{"x",int(area.cx)*3/4},{"y",4}}).contains("cameraPosition");quadView=false;drawViewport();
        refreshHistory();const bool history=historyRows.size()>1;
        // Output log: repeats merge with a count, severity filters hide rows.
        const auto logBefore=logEntries.size();statusText(L"콘솔 검사 경고",1);statusText(L"콘솔 검사 경고",1);const bool logMerged=logEntries.size()==logBefore+1&&logEntries.back().count==2;
        logShow[1]=false;refreshLog();const bool logFiltered=std::none_of(logItems.begin(),logItems.end(),[](const Json& row){return row.value("icon",std::string())=="WARN";});logShow[1]=true;refreshLog();const bool consoleLog=logMerged&&logFiltered&&!logItems.empty();
        // Build lighting: a tiny bake writes the scene lightmap and points the meshes at it; undo restores the scene.
        bool lightBuilt=false;{const auto keep=sceneSelection;auto baked=request("scene.bakeLightmaps",{{"path",document.at("path")},{"objects",Json::array()},{"settings",{{"resolution",16},{"samples",4},{"bounces",1}}},{"expectedRevision",document.at("revision")}});const auto info=baked.value("lightmap",Json::object());showDocument(std::move(baked));lightBuilt=!info.value("updated",Json::array()).empty()&&info.value("path",std::string()).rfind("Assets/Lighting/LM_",0)==0&&document.at("text").get<std::string>().find(info.value("path",std::string()))!=std::string::npos;command(Undo);sceneSelection=keep;}
        // Particle preview: a ParticleSystem on the selection emits in the editor viewport over a few frames.
        bool particlePreview=false;{const auto host=sceneSelection;if(!host.empty()){editScene({{"action","component"},{"id",host},{"key","ParticleSystem"}});particlePlaying=true;std::size_t most=0;for(int i=0;i<6;i++){Sleep(60);most=std::max<std::size_t>(most,drawViewport().value("particles",0));}particlePreview=most>0;command(Undo);drawViewport();}}
        // A placed visual effect plays in the scene viewport too.
        bool effectPreview=false;{const auto host=sceneSelection;if(!host.empty()){editScene({{"action","component"},{"id",host},{"key","VisualEffect"}});const auto placed=Json::parse(document.at("text").get<std::string>());std::string row,column;for(std::size_t o=0;o<placed.at("objects").size();o++)if(placed.at("objects")[o].at("id")==host){row=std::to_string(o);column=std::to_string(placed.at("objects")[o].at("components").size()-1);}showDocument(request("asset.fieldEdit",{{"parts",{"objects",row,"components",column,"properties"}},{"key","effect"},{"value","Assets/VFX_Native.hbvfx.json"},{"expectedRevision",document.at("revision")}}));particlePlaying=true;for(int i=0;i<200&&!effectPreview;i++){Sleep(40);const auto shown=drawViewport();for(const auto& e:shown.value("effects",Json::array()))if(e.value("source",std::string())=="gpu"&&e.value("alive",0)>0)effectPreview=true;}command(Undo);command(Undo);drawViewport();}}
        // Ragdoll: the button in Details makes the physics asset of a model, Show Collision draws its bodies, the asset opens with its fields.
        Json ragdollEvidence={{"skipped",true}};if(fs::is_regular_file(projectRoot/L"Assets/RagdollSmoke.glb")){const auto keepPath=document.value("path",std::string()),keepActor=sceneSelection;
            editScene({{"action","placeAsset"},{"asset","Assets/RagdollSmoke.glb"},{"id",sceneSelection},{"position",Json::array({0,0,0})}});const auto actor=sceneSelection;editScene({{"action","component"},{"id",actor},{"key","Ragdoll"}});selectActor(actor);fieldPath=Json::array();refreshForm();layout();
            const auto press=[&]{for(std::size_t i=0;i<fields.size();++i)if(fields[i].value("action",std::string())=="physicsAsset"){showDocument(request("physics.asset",{{"path",document.at("path")},{"id",sceneSelection},{"component",fields[i].at("component")}}));return true;}return false;};const bool button=press();
            std::string asset;const auto placed=Json::parse(document.at("text").get<std::string>());for(const auto& o:placed.at("objects"))if(o.at("id")==actor)for(const auto& c:o.at("components"))if(c.at("type")=="Ragdoll")asset=c.at("properties").value("asset",std::string());
            showCollision=true;int lines=0;for(int i=0;i<60&&lines==0;++i){lines=drawViewport().value("ragdollLines",0);if(!lines)Sleep(30);}showCollision=false;drawViewport();
            bool bodies=false;if(!asset.empty()){showDocument(request("document.open",{{"path",asset}}));for(const auto& f:fields)if(f.value("key",std::string())=="bodies")bodies=true;}
            ragdollEvidence={{"button",button},{"asset",asset},{"lines",lines>100},{"bodies",bodies}};if(!keepPath.empty())showDocument(request("document.open",{{"path",keepPath}}));command(Undo);command(Undo);command(Undo);if(!keepActor.empty())selectActor(keepActor);drawViewport();}
        // A crowd in the viewport: the default street walks as soon as the component is there.
        bool crowdPreview=false;std::string crowdProblem="no crowd in the viewport";{const auto host=sceneSelection;if(!host.empty()){editScene({{"action","component"},{"id",host},{"key","Crowd"}});particlePlaying=true;for(int i=0;i<300&&!crowdPreview;i++){Sleep(40);const auto shown=drawViewport();for(const auto& c:shown.value("crowds",Json::array())){crowdProblem=c.dump();if(c.value("members",0)>0&&c.value("averageSpeed",0.0)>.2&&c.value("error",std::string()).empty())crowdPreview=true;}}command(Undo);drawViewport();}if(!crowdPreview)throw std::runtime_error("Native crowd preview: "+crowdProblem);}
        // Level streaming ranges: each LevelStreaming component draws its load and unload rings.
        const auto streamingHost=sceneSelection.empty()?std::string():sceneSelection;if(!streamingHost.empty())editScene({{"action","component"},{"id",streamingHost},{"key","LevelStreaming"}});showStreaming=true;const auto streamingOn=drawViewport().value("streamingRings",0);if(!streamingHost.empty())command(Undo);showStreaming=false;const auto streamingOff=drawViewport().value("streamingRings",0);const bool streamingView=streamingOn>=2&&streamingOff==0;
        // Show collision: the scene's colliders add wire segments to the viewport.
        const auto collisionOff=drawViewport().value("collisionShapes",0);showCollision=true;const auto collisionOn=drawViewport().value("collisionShapes",0);showCollision=false;drawViewport();const bool collisionView=collisionOff==0&&collisionOn>0;
        // Engine thumbnails: a mesh asset gets a rendered picture in the content browser.
        thumbnails.erase("Assets/SM_Native.hbmesh.json");const bool engineThumb=thumbnail("Assets/SM_Native.hbmesh.json")!=nullptr;
        // Custom shortcut: binding the palette to Ctrl+Shift+K reaches the accelerator table and the menu label.
        bool shortcutBinding=false;{const auto keep=customKeys;if(defaultKeys.empty()){defaultKeys={{FVIRTKEY|FCONTROL,'K',WORD(CommandPalette)}};}
            bindShortcut(WORD(CommandPalette),{BYTE(FVIRTKEY|FCONTROL|FSHIFT),WORD('K'),0});
            std::vector<ACCEL> table(std::size_t(accelerator?CopyAcceleratorTableW(accelerator,nullptr,0):0));if(!table.empty())CopyAcceleratorTableW(accelerator,table.data(),int(table.size()));
            std::vector<std::pair<std::wstring,int>> rows;collectMenu(GetMenu(window),L"",rows);
            shortcutBinding=std::any_of(table.begin(),table.end(),[](const ACCEL& a){return a.cmd==CommandPalette&&a.key=='K'&&(a.fVirt&FSHIFT);})&&std::none_of(table.begin(),table.end(),[](const ACCEL& a){return a.cmd==CommandPalette&&!(a.fVirt&FSHIFT);})
                &&std::any_of(rows.begin(),rows.end(),[](const auto& r){return r.second==CommandPalette&&r.first.find(L"Shift+K")!=std::wstring::npos;});
            customKeys=keep;saveKeyBindings();rebuildAccelerators();}
        // Prefab mode: a prefab opens in the scene editor and draws in the viewport.
        bool prefabEditor=false;{const auto scenePath=document.at("path");captureSource();showDocument(request("document.open",{{"path","Assets/PF_Mode.hbprefab.json"}}));layout();const auto drawn=drawViewport();prefabEditor=prefabMode()&&sceneOpen()&&drawn.contains("cameraPosition");captureSource();showDocument(request("document.open",{{"path",scenePath}}));layout();}
        // Control rig: controls listed as objects, one picked and dragged in the viewport, keyed, undone and shown as nodes.
        Json rigEditor=false;{const auto scenePath=document.at("path");captureSource();showDocument(request("document.open",{{"path","Assets/CR_Native.hbcontrolrig.json"}}));layout();queueViewport({{"command","frameAll"}});
            for(int i=0;i<40;++i)drawViewport({{"command",i?"":"frameAll"}});const auto rows=sceneRows.size();const auto grab=[&]{const auto size=viewport.size();for(int y=4;y<size.cy;y+=5)if(!drawViewport({{"command","pick"},{"x",size.cx/2},{"y",y}}).value("selection",std::string()).empty())return true;return false;};
            const bool picked=grab();selectActor("arm_r_ik");editRig({{"op","value"}},1);selectActor("hand_r");drawViewport();
            const int size=int(std::min(viewport.size().cx,viewport.size().cy));Json drag={{"x",viewport.size().cx/2},{"y",viewport.size().cy/2},{"dx",size/12},{"dy",-size/8},{"tool","translate"}};drag["command"]="translatePreview";const auto preview=drawViewport(drag);const auto before=document.at("revision");drag["command"]="translate";drawViewport(drag);const bool moved=document.at("revision")!=before;
            editRig({{"op","key"}});const auto keyed=Json::parse(document.at("text").get<std::string>()).at("editor").contains("sequence");perform(Undo);const bool undone=!Json::parse(document.at("text").get<std::string>()).at("editor").contains("sequence");
            perform(Redo);editRig({{"op","time"}},1);drag["command"]="translate";drag["dx"]=size/6;drag["dy"]=size/5;drawViewport(drag);editRig({{"op","key"}});editRig({{"op","onion"}},true);editRig({{"op","time"}},.5);for(int i=0;i<30;++i)drawViewport();const auto shot=request("scene.screenshot").value("file",std::string());editRig({{"op","graph"}});layout();const bool nodes=document.value("graph",false)&&!sceneOpen()&&model.at("nodes").size()>50;graphSelection=model.at("nodes").at(0).at("id").get<std::string>();refreshGraphInputs();const bool inputs=graphInputs.size()>3;editRig({{"op","rig"}});layout();
            rigEditor={{"controls",rows>40},{"picked",picked},{"preview",preview.contains("preview")},{"moved",moved},{"keyed",keyed},{"undone",undone},{"nodes",nodes},{"inputs",inputs},{"back",sceneOpen()},{"screenshot",shot}};
            captureSource();showDocument(request("document.open",{{"path",scenePath}}));layout();}
        // Named layouts: a saved arrangement comes back after the dock changes.
        bool namedLayout=false;{const auto keepSlots=dockSlots;saveNamedLayout(L"검사 레이아웃");auto moved=dockSlots;std::swap(moved["left"],moved["right"]);dockSlots=moved;layout();
            const auto files=namedLayouts();if(!files.empty()&&files.front().stem()==L"검사 레이아웃"){loadNamedLayout(files.front());namedLayout=dockSlots==keepSlots;}dockSlots=keepSlots;layout();}
        // Details search: typing a property name leaves only matching rows.
        bool detailsFilter=false;{const auto before=form.inspect().value("rows",Json::array()).size();form.update({{"filter","zzz-no-such-property"}});const auto none=form.inspect().value("rows",Json::array()).size();form.update({{"filter",""}});const auto after=form.inspect().value("rows",Json::array()).size();detailsFilter=before>1&&none==1&&after==before;}
        // Transform copy / paste: the copied values come back when pasted.
        bool transformCopy=false;{const auto keep=transformClipboard;const auto keepSelection=sceneSelection;{const auto objects=Json::parse(document.at("text").get<std::string>()).at("objects");if(!objects.empty())sceneSelection=objects.at(0).value("id",std::string());}if(!sceneSelection.empty()){perform(CopyTransform);transformCopy=transformClipboard.is_object()&&transformClipboard.at("scale").size()==3;if(transformCopy){try{perform(PasteTransform);}catch(const std::exception&){transformCopy=false;}}}transformClipboard=keep;sceneSelection=keepSelection;}
        // Frame all (Home): the editor camera starts flying to fit every object.
        bool frameAll=false;{const auto before=drawViewport().value("target",Json());const auto moved=drawViewport({{"command","frameAll"}});frameAll=moved.value("animating",false)||moved.value("target",Json())!=before;for(int i=0;i<40&&drawViewport().value("animating",false);i++)Sleep(10);}
        // AI bridge: the session serves external AI apps on a local port.
        bool aiBridge=false;{const auto state=request("editor.externalRevision",Json::object());aiBridge=state.contains("bridge")&&state.at("bridge").is_object()&&state.at("bridge").value("port",0)>0;}
        // Busy bar: visible with a cancel button during a job, hidden after.
        bool busyIndicator=false;{beginBusy(CancelBuild);const bool shown=IsWindowVisible(busyBar)&&IsWindowVisible(busyCancel);endBusy();busyIndicator=shown&&!IsWindowVisible(busyBar)&&!IsWindowVisible(busyCancel)&&busyJobs==0;}
        // Editor-only hide / show all / isolate.
        bool editorHide=false;{const auto keep=editorHidden;const auto keepSelection=sceneSelection;if(sceneSelection.empty()){const auto rows=request("scene.hierarchy",Json::object());if(!rows.empty())sceneSelection=rows.at(0).value("id",std::string());}editorHidden.clear();perform(IsolateSelected);const auto isolated=drawViewport().value("editorHidden",0);perform(ShowAllHidden);const auto shown=drawViewport().value("editorHidden",0);editorHide=!sceneSelection.empty()&&isolated>0&&shown==0;editorHidden=keep;sceneSelection=keepSelection;}
        // Scene select all / invert / deselect.
        bool selectAll=false;{const auto keepPrimary=sceneSelection;const auto keepExtra=sceneExtra;const auto total=request("scene.hierarchy",Json::object()).size();
            perform(SelectAllActors);const auto all=selectedIds().size();perform(InvertSelection);const auto inverted=selectedIds().size();perform(SelectAllActors);perform(DeselectActors);
            selectAll=total>1&&all==total&&inverted==0&&selectedIds().empty();sceneSelection=keepPrimary;sceneExtra=keepExtra;refreshHierarchy();refreshForm();}
        // Explorer drop: a dropped file is imported into the content folder.
        bool dropImport=false;{const auto file=editorProfile/L"drop-import.txt";write(file,"drop");dropImport=importPaths({file,editorProfile})==1;std::error_code error;fs::remove(file,error);}
        // Content browser multi-select: two rows selected at once are both reported.
        bool browserMultiSelect=false;{ListView_SetItemState(files,-1,0,LVIS_SELECTED);const int count=int(entries.size());if(count>=2){ListView_SetItemState(files,0,LVIS_SELECTED,LVIS_SELECTED);ListView_SetItemState(files,1,LVIS_SELECTED,LVIS_SELECTED);browserMultiSelect=selectedEntries().size()==2;ListView_SetItemState(files,-1,0,LVIS_SELECTED);}}
        // Command palette: every menu command is listed and words filter it.
        std::vector<std::pair<std::wstring,int>> paletteCommands;collectMenu(GetMenu(window),L"",paletteCommands);
        const bool palette=paletteCommands.size()>40&&std::any_of(paletteCommands.begin(),paletteCommands.end(),[](const auto& c){return c.second==PlayScene&&paletteMatch(c.first,hb::editor_english::enabled()?L"Play":L"장면 플레이");})&&!paletteMatch(L"장면 › 플레이",L"플레이 저장");
        // Console r.* edits the scene runtime settings; stat fps and camera speed change the viewport.
        SetWindowTextW(consoleInput,L"r.ScreenPercentage 80");runConsole();const bool consoleSet=Json::parse(document.at("text").get<std::string>()).at("runtime").value("renderScale",0)==80;perform(Undo);
        // Ray tracing and upscaling settings: the console writes the scene, one undo per command.
        bool raySettings=false;{const auto runtime=[&]{return Json::parse(document.at("text").get<std::string>()).at("runtime");};SetWindowTextW(consoleInput,L"r.RayTracing.Reflections 1");runConsole();SetWindowTextW(consoleInput,L"r.Upscaling balanced");runConsole();const Json set=runtime();raySettings=set.value("rayTracedReflections",false)&&set.value("upscaling","")=="balanced";perform(Undo);perform(Undo);raySettings=raySettings&&!runtime().value("rayTracedReflections",false)&&runtime().value("upscaling","off")=="off";}
        SetWindowTextW(consoleInput,L"stat fps");runConsole();drawViewport();const bool fpsShown=showFps&&!fpsTimes.empty();perform(ToggleFps);
        SetWindowTextW(consoleInput,L"camera.speed 7");runConsole();const bool speedSet=cameraSpeed==7;perform(Command(CameraSpeedFirst+9));
        bool cameraLens=false;{const auto keep=std::array<double,3>{cameraFov,cameraNear,cameraFar};const auto keepDir=cameraDirection;cameraDirection="3d";SetWindowTextW(consoleInput,L"camera.fov 90");runConsole();SetWindowTextW(consoleInput,L"camera.near 0.2");runConsole();const auto st=drawViewport();cameraLens=std::abs(cameraFov-90)<1e-9&&std::abs(cameraNear-.2)<1e-9&&st.value("fov",Json()).is_number()&&std::abs(st.at("fov").get<double>()-90)<1e-6;cameraDirection=keepDir;setCameraLens(keep[0],keep[1],keep[2]);}
        // Tab menu: a clean extra tab closed with "close tabs to the right" comes back with reopen closed tab.
        bool tabMenu=false;{const auto keep=document.value("path",std::string());const auto listed=request("content.list",{{"query",""},{"recursive",true}});std::string other;
            for(const auto& e:listed.at("entries")){const auto p=e.value("path",std::string());if(p!=keep&&p.size()>16&&p.compare(p.size()-16,16,".hbmaterial.json")==0){other=p;break;}}
            try{if(!other.empty()){showDocument(request("document.open",{{"path",other}}));const auto open=document.value("tabs",Json::array());int at=-1;for(int i=0;i<int(open.size());++i)if(open.at(std::size_t(i)).value("path",std::string())==other)at=i;
                if(at==int(open.size())-1&&at>0){tabMenuIndex=at-1;perform(CloseTabsRight);}else perform(CloseDocument);
                const bool closed=document.value("tabs",Json::array()).size()+1==open.size()&&!closedTabs.empty()&&closedTabs.back()==other;perform(ReopenClosedTab);const bool back=document.value("path",std::string())==other;
                perform(CloseDocument);if(!keep.empty())try{showDocument(request("document.open",{{"path",keep}}));}catch(const std::exception&){}tabMenu=closed&&back;}}
            catch(const std::exception& error){throw std::runtime_error(std::string("tab menu check: ")+error.what()+" other="+other+" keep="+keep);}}
        // Outliner arrows: Down moves to the next row, Up back, End to the last row.
        bool outlinerKeys=false;{const auto keepPrimary=sceneSelection;const auto keepExtra=sceneExtra;refreshHierarchy();if(hierarchyOrder.size()>=2){selectActor(hierarchyOrder.at(0));outlinerKey("ArrowDown",false);const bool down=sceneSelection==hierarchyOrder.at(1);outlinerKey("ArrowUp",false);const bool up=sceneSelection==hierarchyOrder.at(0);outlinerKey("End",false);outlinerKeys=down&&up&&sceneSelection==hierarchyOrder.back();}sceneSelection=keepPrimary;sceneExtra=keepExtra;refreshHierarchy();refreshForm();}
        // Viewport nudge: Right moves the selection one step on X; undo restores it.
        bool nudge=false;{const auto keepSnap=snapOn;snapOn=false;if(sceneSelection.empty()&&!hierarchyOrder.empty())selectActor(hierarchyOrder.front());
            const auto positionOf=[&]{const auto scene=Json::parse(document.at("text").get<std::string>());for(const auto& o:scene.at("objects"))if(o.value("id",std::string())==sceneSelection)return o.value("position",Json::array({0,0,0}));return Json();};
            const auto before=positionOf();nudgeSelection("right",false);const auto after=positionOf();
            nudge=before.is_array()&&after.is_array()&&std::abs(after.at(0).get<double>()-before.at(0).get<double>()-.1)<1e-6&&std::abs(after.at(1).get<double>()-before.at(1).get<double>())<1e-9;if(nudge)perform(Undo);snapOn=keepSnap;}
        // Alt+drag copy: the in-place duplicate adds an object at the same position and selects it; undo removes it.
        bool altDuplicate=false;{if(sceneSelection.empty()&&!hierarchyOrder.empty())selectActor(hierarchyOrder.front());const auto original=sceneSelection;
            const auto objects=[&]{return Json::parse(document.at("text").get<std::string>()).at("objects");};const auto positionOf=[&](const std::string& id){for(const auto& o:objects())if(o.value("id",std::string())==id)return o.value("position",Json::array({0,0,0}));return Json();};
            const auto count=objects().size();const auto from=positionOf(original);queueViewport({{"command","shortcut"},{"key","duplicateInPlace"}});
            altDuplicate=!original.empty()&&objects().size()>count&&sceneSelection!=original&&positionOf(sceneSelection)==from;if(objects().size()>count)perform(Undo);selectActor(original);}
        // Content browser order and thumbnail size: newest-first puts the newer file first; bigger tiles get a taller cell.
        bool browserView=false;{const auto keepSort=browserSort;const auto keepScale=tileScale;Json probe=Json::array({{{"name","b"},{"kind","texture"},{"modified",1.0},{"size",9.0}},{{"name","a"},{"kind","texture"},{"modified",5.0},{"size",1.0}},{{"name","z"},{"kind","folder"}}});
            std::swap(entries,probe);browserSort=2;sortEntries();const bool newest=entries.at(0).value("name","")=="z"&&entries.at(1).value("name","")=="a";browserSort=3;sortEntries();const bool largest=entries.at(1).value("name","")=="b";browserSort=0;sortEntries();const bool named=entries.at(1).value("name","")=="a";std::swap(entries,probe);
            if(!browserTiles)setBrowserTiles(true);setTileScale(1);const int small=ImageList_GetImageCount(tileImages)>=0?(int)HIWORD(ListView_GetItemSpacing(files,FALSE)):0;setTileScale(2);const int big=(int)HIWORD(ListView_GetItemSpacing(files,FALSE));
            browserView=newest&&largest&&named&&big>small;browserSort=keepSort;tileScale=keepScale;setTileScale(keepScale);sortEntries();ListView_SetItemCountEx(files,int(entries.size()),0);}
        // Shift+Space maximize hides the outliner; dirty title gets a star after an edit and loses it on undo.
        bool maximize=false,dirtyTitle=false;{const auto panels=[&]{std::size_t n=0;for(const auto& [slot,list]:dockVisible)n+=list.size();return n;};const auto before=panels();perform(MaximizeViewport);const bool hidden=panels()==0;perform(MaximizeViewport);maximize=before>0&&hidden&&panels()==before;
            if(sceneSelection.empty()&&!hierarchyOrder.empty())selectActor(hierarchyOrder.front());nudgeSelection("right",false);const bool starred=windowTitle().rfind(L"* ",0)==0;perform(Undo);
            wchar_t shown[256]{};GetWindowTextW(window,shown,256);dirtyTitle=starred&&std::wstring(shown)==windowTitle();}
        // F9 screenshot writes a PNG (signature + viewport size) under Saved/Screenshots; the about text carries a version.
        bool screenshot=false,about=false;{perform(ViewportScreenshot);std::ifstream png(fs::u8path(lastScreenshot),std::ios::binary);unsigned char head[24]{};png.read(reinterpret_cast<char*>(head),24);const auto size=viewport.size();
            const unsigned w=head[16]<<24|head[17]<<16|head[18]<<8|head[19],h=head[20]<<24|head[21]<<16|head[22]<<8|head[23];screenshot=png.gcount()==24&&head[1]=='P'&&head[2]=='N'&&head[3]=='G'&&lastScreenshot.find("Screenshots")!=std::string::npos&&w>16&&h>16&&size.cx>0;png.close();std::error_code ignored;fs::remove(fs::u8path(lastScreenshot),ignored);
            const auto text=aboutText();about=text.find(L"HBEngine ")==0&&text.find(L"HBEngine ?")==std::wstring::npos;}
        bool english=false;{auto& on=hb::editor_english::enabled();const bool keep=on;on=true;english=hb::editor_english::translate(std::wstring(L"되돌리기\tCtrl+Z"))==L"Undo\tCtrl+Z"&&hb::editor_english::translate(std::wstring(L"카메라 속도 3"))==L"Camera Speed 3"&&hb::editor_english::translate(std::string("Ground"))=="Ground";on=keep;}
        // Outliner basics: a folder row appears for a foldered root, collapse-all folds it, select-similar selects 2+ cubes,
        // snap-to-grid rounds a nudged position; every edit is undone.
        bool outlinerFolder=false,collapseAll=false,selectSimilar=false,gridSnap=false;std::size_t similarCount=0;{if(sceneSelection.empty()&&!hierarchyOrder.empty())selectActor(hierarchyOrder.front());const auto first=sceneSelection;
            editScene({{"action","folder"},{"id",first},{"ids",Json::array({first})},{"value","Props"}});outlinerFolder=outlinerFolders==1;perform(CollapseAllOutliner);collapseAll=folded.count("folder:Props")>0&&std::find(hierarchyOrder.begin(),hierarchyOrder.end(),first)==hierarchyOrder.end();perform(ExpandAllOutliner);perform(Undo);
            selectActor(first);perform(DuplicateActor);perform(SelectSimilar);similarCount=selectedIds().size();selectSimilar=similarCount>=2;perform(Undo);
            selectActor(first);const auto keepSnap=snapOn;snapOn=false;nudgeSelection("right",false);snapOn=keepSnap;const auto grid=snapGrid;snapGrid=.5;perform(SnapSelectionToGrid);snapGrid=grid;
            const auto snapped=Json::parse(document.at("text").get<std::string>());for(const auto& o:snapped.at("objects"))if(o.value("id",std::string())==first){const double x=o.at("position").at(0).get<double>();gridSnap=std::abs(x/.5-std::round(x/.5))<1e-9;}
            perform(Undo);perform(Undo);selectActor(first);}
        // Cut removes the selection and keeps it on the clipboard; window menu activates a dock tab and resets the layout; scale snap value; graph cut.
        bool cutPaste=false,windowMenu=false,scaleSnap=false;{if(sceneSelection.empty()&&!hierarchyOrder.empty())selectActor(hierarchyOrder.front());const auto first=sceneSelection;const auto before=Json::parse(document.at("text").get<std::string>()).at("objects").size();perform(CutActor);const auto after=Json::parse(document.at("text").get<std::string>()).at("objects").size();cutPaste=!first.empty()&&after<before&&!sceneClipboard.empty();perform(Undo);selectActor(first);
            perform(Command(ShowPanelFirst+4));const bool shown=dockActive[dockSlotOf("history")]=="history";perform(ResetLayout);windowMenu=shown&&dockActive["bottom"]=="content"&&GetMenuItemCount(GetMenu(window))>=7;
            const double keepScale=snapScale;const bool keepOn=snapOn;perform(Command(SnapScaleFirst+2));scaleSnap=snapScale==.5&&snapOn;snapScale=keepScale;snapOn=keepOn;updateSnapMenu();}
        // Multi-select details: a numeric field edited on the primary also changes the second selected object (one undo).
        bool multiEdit=false,selectChildren=false;{std::string unlocked;for(const auto& o:Json::parse(document.at("text").get<std::string>()).at("objects"))if(!o.value("locked",false)){unlocked=o.value("id",std::string());break;}if(!unlocked.empty())selectActor(unlocked);const auto first=sceneSelection;editScene({{"action","duplicate"},{"id",first},{"ids",Json::array({first})}});const auto copy=sceneSelection;selectActor(first,0);selectActor(copy,1);const bool paired=copy!=first&&sceneExtra.size()==1;
            const auto scene=Json::parse(document.at("text").get<std::string>());int index=-1;for(std::size_t k=0;k<scene.at("objects").size();++k)if(scene.at("objects").at(k).value("id",std::string())==sceneSelection)index=int(k);
            if(index>=0){showDocument(request("asset.fieldEdit",withOthers({{"parts",Json::array({"objects",std::to_string(index),"position"})},{"key","1"},{"value",7.25},{"expectedRevision",document.at("revision")}})));int same=0;const auto edited=Json::parse(document.at("text").get<std::string>());for(const auto& o:edited.at("objects"))if((o.value("id",std::string())==first||o.value("id",std::string())==copy)&&o.at("position").at(1).get<double>()==7.25)++same;multiEdit=paired&&same==2;perform(Undo);}
            perform(Undo);selectActor(first,0);
            editScene({{"action","duplicate"},{"id",first},{"ids",Json::array({first})},{"value",{0,0,0}}});const auto child=sceneSelection;editScene({{"action","reparent"},{"id",child},{"target",first}});selectActor(first,0);perform(SelectChildren);const auto ids=selectedIds();selectChildren=std::find(ids.begin(),ids.end(),Json(child))!=ids.end();perform(Undo);perform(Undo);selectActor(first,0);}
        // Batch rename numbers two objects with a padded counter; a favourite folder adds a pinned tree row.
        bool batchRename=false,favorite=false;{const auto first=sceneSelection.empty()&&!hierarchyOrder.empty()?hierarchyOrder.front():sceneSelection;selectActor(first);perform(DuplicateActor);
            editScene({{"action","renameMany"},{"id",sceneSelection},{"ids",Json::array({first,sceneSelection})},{"value","Tree_##"}});std::set<std::string> names;for(const auto& row:sceneRows)names.insert(row.value("name",std::string()));batchRename=names.count("Tree_01")&&names.count("Tree_02");perform(Undo);perform(Undo);selectActor(first);
            const auto keepFolder=folder;const auto rows=request("content.list",{{"query",""},{"recursive",true}});std::string any;for(const auto& e:rows.value("entries",Json::array()))if(e.value("kind",std::string())=="folder"){any=e.value("path",std::string());break;}
            if(any.empty())any="Assets";folder=any;const auto before=TreeView_GetCount(folderTree);perform(FavoriteToggle);browserFolders=Json();updateFolderTree(lastFolderRows);const auto after=TreeView_GetCount(folderTree);perform(FavoriteToggle);folder=keepFolder;browserFolders=Json();updateFolderTree(lastFolderRows);favorite=after==before+1&&TreeView_GetCount(folderTree)==before;}
        // Measure two objects (duplicate offset 0.5,0,0.5 -> 0.7071), find a blueprint node by text, replace an object with an asset.
        bool measure=false,findBlueprints=false,replaceAsset=false;{const auto first=sceneSelection.empty()&&!hierarchyOrder.empty()?hierarchyOrder.front():sceneSelection;selectActor(first);perform(DuplicateActor);const auto copy=sceneSelection;selectActor(first);selectActor(copy,1);perform(MeasureSelection);measure=std::abs(lastMeasure-std::sqrt(.5))<1e-6;perform(Undo);selectActor(first);
            findBlueprints=!request("content.findInBlueprints",{{"query","begin"}}).at("results").empty();
            const auto listed=request("content.list",{{"query",""},{"recursive",true}});std::string prefab;for(const auto& e:listed.value("entries",Json::array())){const auto p=e.value("path",std::string());if(p.size()>12&&p.compare(p.size()-12,12,".hbmesh.json")==0){prefab=p;break;}}
            if(!prefab.empty()){const auto count=Json::parse(document.at("text").get<std::string>()).at("objects").size();editScene({{"action","replaceWithAsset"},{"id",first},{"ids",Json::array({first})},{"asset",prefab}});const auto after=Json::parse(document.at("text").get<std::string>());bool gone=true;for(const auto& o:after.at("objects"))if(o.value("id",std::string())==first)gone=false;replaceAsset=gone&&after.at("objects").size()==count&&sceneSelection!=first;perform(Undo);selectActor(first);}}
        // Graph multi-select: selectAll (Ctrl+A) picks every node; moveMany shifts two nodes in one edit, undone by one undo.
        bool graphMulti=false;{const auto keepPath=document.value("path",std::string());const auto listed=request("content.list",{{"query",""},{"recursive",true}});std::string bp;for(const auto& e:listed.value("entries",Json::array())){const auto p=e.value("path",std::string());if(p.size()>17&&p.compare(p.size()-17,17,".hbblueprint.json")==0){bp=p;break;}}
            if(!bp.empty()){showDocument(request("document.open",{{"path",bp}}));graph.selectAll();const auto model=request("graph.read",{{"path",bp},{"view","event"}});
                if(model.contains("nodes")&&model.at("nodes").size()>=2){const auto& a=model.at("nodes").at(0);const auto& b=model.at("nodes").at(1);const auto ax=a.value("x",0.0),bx=b.value("x",0.0);
                    editGraph({{"event","edit"},{"action","moveMany"},{"id",a.at("id")},{"value",Json::array({{{"id",a.at("id")},{"x",ax+40},{"y",a.value("y",0.0)}},{{"id",b.at("id")},{"x",bx+40},{"y",b.value("y",0.0)}}})}});
                    const auto moved=request("graph.read",{{"path",bp},{"view","event"}});graphMulti=std::abs(moved.at("nodes").at(0).value("x",0.0)-ax-40)<1e-6&&std::abs(moved.at("nodes").at(1).value("x",0.0)-bx-40)<1e-6&&graph.extraIds().size()+1==model.at("nodes").size();perform(Undo);
                    const auto back=request("graph.read",{{"path",bp},{"view","event"}});graphMulti=graphMulti&&std::abs(back.at("nodes").at(0).value("x",0.0)-ax)<1e-6;}
                if(!keepPath.empty())showDocument(request("document.open",{{"path",keepPath}}));}}
        // Shortcuts: Ctrl+Tab cycles documents, ] grows the grid, Alt+J switches to the top view, Alt+G back to perspective.
        bool tabCycle=false,gridKeys=false,orthoKeys=false;{const auto before=document.value("path",std::string());if(document.value("tabs",Json::array()).size()>=2){perform(NextTab);const auto after=document.value("path",std::string());perform(PreviousTab);tabCycle=after!=before&&document.value("path",std::string())==before;}else tabCycle=true;
            const auto grid=snapGrid;const auto snap=snapOn;perform(Command(SnapGridFirst+2));perform(GridLarger);gridKeys=std::abs(snapGrid-1)<1e-9;perform(GridSmaller);gridKeys=gridKeys&&std::abs(snapGrid-.5)<1e-9;snapGrid=grid;snapOn=snap;
            if(sceneOpen()){const auto dir=cameraDirection;perform(ViewTop);const bool top=cameraDirection=="top";perform(ViewPerspective);orthoKeys=top&&cameraDirection.empty();if(!dir.empty())cameraDirection=dir;}else orthoKeys=true;}
        // Real input path: set the thread key state, then send the key through the accelerator table, the editor key
        // handler or the panel window procedure exactly as the message loop does.
        Json realInput=Json::object();{
            const auto withKeys=[&](std::initializer_list<int> held,auto&& run){BYTE keep[256]{},state[256]{};GetKeyboardState(keep);/* start from no keys: the person may be holding Shift in another app */for(const int k:held)state[k]=0x80;SetKeyboardState(state);run();SetKeyboardState(keep);};
            const auto accel=[&](std::initializer_list<int> held,UINT key){bool hit=false;withKeys(held,[&]{MSG m{window,WM_KEYDOWN,key,0};hit=TranslateAcceleratorW(window,accelerator,&m)!=0;});return hit;};
            // Ctrl+Shift+Z redo
            if(sceneOpen()){if(sceneSelection.empty()&&!hierarchyOrder.empty())selectActor(hierarchyOrder.front());const auto keep=snapOn;snapOn=false;nudgeSelection("right",false);snapOn=keep;perform(Undo);const auto before=document.value("revision",Json());realInput["redo"]=accel({VK_CONTROL,VK_SHIFT},'Z')&&document.value("revision",Json())!=before;perform(Undo);}
            // F11 fullscreen and back
            {const bool on=accel({},VK_F11)&&!(GetWindowLongPtrW(window,GWL_STYLE)&WS_OVERLAPPEDWINDOW);const bool off=accel({},VK_F11)&&(GetWindowLongPtrW(window,GWL_STYLE)&WS_OVERLAPPEDWINDOW);realInput["fullscreen"]=on&&off&&IsWindowVisible(window);SetWindowPos(window,nullptr,-20000,-20000,0,0,SWP_NOSIZE|SWP_NOZORDER|SWP_NOACTIVATE);}
            // Ctrl+B / Ctrl+E on an object that uses an asset
            {std::string actor,asset;for(const auto& row:sceneRows){const auto a=request("scene.objectAsset",{{"id",row.at("id")}}).value("asset",std::string());if(!a.empty()){actor=row.at("id").get<std::string>();asset=a;break;}}
                if(!asset.empty()){const auto scenePath=document.value("path",std::string());selectActor(actor);const auto slash=asset.rfind('/');const bool browsed=accel({VK_CONTROL},'B')&&folder==(slash==std::string::npos?std::string():asset.substr(0,slash));
                    const bool edited=accel({VK_CONTROL},'E')&&document.value("path",std::string())==asset;showDocument(request("document.open",{{"path",scenePath}}));realInput["browseEdit"]=browsed&&edited;}else realInput["browseEdit"]="no asset in scene";}
            // Ctrl+F from the content list focuses the content search; Backspace goes up; mouse back returns
            {SetFocus(files);withKeys({VK_CONTROL},[&]{MSG m{files,WM_KEYDOWN,'F',0};editorKeys(m);});realInput["ctrlF"]=GetFocus()==search;
                const auto start=folder;const auto listed=request("content.list",{{"query",""},{"recursive",true}});std::string sub;for(const auto& e:listed.value("entries",Json::array()))if(e.value("kind",std::string())=="folder"&&e.value("path",std::string()).find('/')!=std::string::npos){sub=e.value("path",std::string());break;}
                if(!sub.empty()){navigateFolder(sub);MSG back{files,WM_KEYDOWN,VK_BACK,0};const bool up=editorKeys(back)&&folder==sub.substr(0,sub.rfind('/'));MSG mouse{files,WM_XBUTTONUP,MAKEWPARAM(0,XBUTTON1),MAKELPARAM(5,5)};const bool backed=editorKeys(mouse)&&folder==sub;realInput["browserNav"]=up&&backed;}else realInput["browserNav"]="no nested folder";
                navigateFolder(start);}
            // Ctrl+Alt+T offers the open documents list; double-click on the document tabs maximizes the view and back
            {const auto offered=popupsOffered;realInput["tabList"]=accel({VK_CONTROL,VK_MENU},'T')&&popupsOffered==offered+1;
                if(sceneOpen()){const bool before=viewportMaximized;RECT r{};GetClientRect(tabs,&r);SendMessageW(tabs,WM_LBUTTONDBLCLK,MK_LBUTTON,MAKELPARAM(r.right/2,r.bottom/2));const bool flipped=viewportMaximized!=before;SendMessageW(tabs,WM_LBUTTONDBLCLK,MK_LBUTTON,MAKELPARAM(r.right/2,r.bottom/2));realInput["tabDoubleClick"]=flipped&&viewportMaximized==before;}}
            // eye icon: Ctrl+click isolates that object (others editor-hidden), Shift+click toggles its visibility with children
            if(sceneOpen()&&hierarchyOrder.size()>=2){refreshHierarchy();const auto target=hierarchyOrder.front();editorHidden.clear();
                withKeys({VK_CONTROL},[&]{hierarchy.probe({{"action","click"},{"row",0},{"part","eye"}});});const bool isolated=!editorHidden.count(target)&&editorHidden.size()+1>=hierarchyOrder.size();editorHidden.clear();queueViewport();
                const auto shown=[&]{for(const auto& row:sceneRows)if(row.at("id")==target)return row.value("visible",true);return true;};const bool was=shown();
                withKeys({VK_SHIFT},[&]{hierarchy.probe({{"action","click"},{"row",0},{"part","eye"}});});const bool toggled=shown()!=was;if(toggled)perform(Undo);
                realInput["eyeModifiers"]=isolated&&toggled;}
            // outliner drop places the asset
            {const auto listed=request("content.list",{{"query",""},{"recursive",true}});std::string mesh;for(const auto& e:listed.value("entries",Json::array())){const auto p=e.value("path",std::string());if(p.size()>12&&p.compare(p.size()-12,12,".hbmesh.json")==0){mesh=p;break;}}
                const auto slot=dockSlotOf("outliner");const auto& r=dockRects[slot];POINT at{(r.left+r.right)/2,(r.top+r.bottom)/2};ClientToScreen(window,&at);const auto count=Json::parse(document.at("text").get<std::string>()).at("objects").size();
                if(!mesh.empty()){dropAsset(mesh,at);realInput["outlinerDrop"]=Json::parse(document.at("text").get<std::string>()).at("objects").size()==count+1;if(Json::parse(document.at("text").get<std::string>()).at("objects").size()>count)perform(Undo);}}
            // graph: Home / F change the view, Alt+click on a linked pin removes its links, double-click emits activate
            {const auto keepPath=document.value("path",std::string());const auto listed=request("content.list",{{"query",""},{"recursive",true}});std::string bp;for(const auto& e:listed.value("entries",Json::array())){const auto p=e.value("path",std::string());if(p.size()>17&&p.compare(p.size()-17,17,".hbblueprint.json")==0){bp=p;break;}}
                if(!bp.empty()){showDocument(request("document.open",{{"path",bp}}));const auto model=request("graph.read",{{"path",bp},{"view","event"}});
                    const auto v0=graph.view();graph.probe(WM_KEYDOWN,VK_HOME,0);const auto v1=graph.view();realInput["graphHome"]=v0!=v1||model.value("nodes",Json::array()).size()<2;
                    if(!model.value("edges",Json::array()).empty()){const auto& e=model.at("edges").at(0);const auto from=e.at("from").at("node").get<std::string>(),pin=e.at("from").at("pin").get<std::string>();
                        if(const auto at=graph.pinAt(from,pin,true)){const auto edges=model.at("edges").size();withKeys({VK_MENU},[&]{graph.probe(WM_LBUTTONDOWN,MK_LBUTTON,MAKELPARAM(at->x,at->y));graph.probe(WM_LBUTTONUP,0,MAKELPARAM(at->x,at->y));});
                            const auto after=request("graph.read",{{"path",bp},{"view","event"}}).value("edges",Json::array()).size();realInput["altBreak"]=after<edges;if(after<edges)perform(Undo);}else realInput["altBreak"]="pin off screen";}
                    else realInput["altBreak"]="no edges";
                    if(!model.value("nodes",Json::array()).empty()){const auto id=model.at("nodes").at(0).at("id").get<std::string>();if(const auto at=graph.headerAt(id)){graph.probe(WM_LBUTTONDOWN,MK_LBUTTON,MAKELPARAM(at->x,at->y));graph.probe(WM_LBUTTONUP,0,MAKELPARAM(at->x,at->y));const auto v2=graph.view();graph.probe(WM_KEYDOWN,'F',0);realInput["graphFrame"]=graph.view()!=v2?"moved":"same";}}
                    if(!keepPath.empty())showDocument(request("document.open",{{"path",keepPath}}));}}
        }
        bool realKeys=true;for(const auto& [k,v]:realInput.items())if(v.is_boolean()&&!v.get<bool>())realKeys=false;write(fs::path(smoke.wstring()+L".input.json"),realInput.dump());
        // Wire drop: a Get Current Scene added from Print String's Message input gets connected automatically.
        bool wireDrop=false;{const auto keepPath=document.value("path",std::string());const auto listed=request("content.list",{{"query",""},{"recursive",true}});std::string bp;for(const auto& e:listed.value("entries",Json::array())){const auto p=e.value("path",std::string());if(p.size()>17&&p.compare(p.size()-17,17,".hbblueprint.json")==0){bp=p;break;}}
            if(!bp.empty()){showDocument(request("document.open",{{"path",bp}}));view="event";const auto model=request("graph.read",{{"path",bp},{"view","event"}});std::string begin;for(const auto& n:model.value("nodes",Json::array()))if(n.value("key",std::string())=="print"||n.value("title",std::string())=="Print String")begin=n.value("id",std::string());
                if(!begin.empty()){std::set<std::string> before;for(const auto& n:model.at("nodes"))before.insert(n.value("id",std::string()));const auto edges=model.value("edges",Json::array()).size();
                    editGraph({{"event","edit"},{"action","add"},{"key","getCurrentScene"},{"x",600},{"y",400}});const bool linked=connectDroppedWire(bp,{{"node",begin},{"pin","message"}},false,before);
                    wireDrop=linked&&request("graph.read",{{"path",bp},{"view","event"}}).value("edges",Json::array()).size()==edges+1;perform(Undo);perform(Undo);}
                if(!keepPath.empty())showDocument(request("document.open",{{"path",keepPath}}));}}
        bool wireEdit=false;{const auto keepPath=document.value("path",std::string());const auto listed=request("content.list",{{"query",""},{"recursive",true}});std::string bp;for(const auto& e:listed.value("entries",Json::array())){const auto p=e.value("path",std::string());if(p.size()>17&&p.compare(p.size()-17,17,".hbblueprint.json")==0){bp=p;break;}}
            if(!bp.empty()){showDocument(request("document.open",{{"path",bp}}));view="event";graph.probe(WM_KEYDOWN,VK_HOME,0);const auto model=request("graph.read",{{"path",bp},{"view","event"}});const auto& list=model.value("edges",Json::array());
                if(!list.empty()){std::size_t found=list.size();for(std::size_t i=0;i<list.size()&&found==list.size();++i)if(const auto mid=graph.wireMiddle(i);mid&&graph.wireAt(mid->x,mid->y)>=0)found=i;
                    if(found<list.size()){editGraph({{"event","edit"},{"action","disconnectEdge"},{"from",list.at(found).at("from")},{"to",list.at(found).at("to")}});wireEdit=request("graph.read",{{"path",bp},{"view","event"}}).value("edges",Json::array()).size()+1==list.size();perform(Undo);}}
                if(!keepPath.empty())showDocument(request("document.open",{{"path",keepPath}}));}}
        bool graphTips=false;{const auto keepPath=document.value("path",std::string());const auto listed=request("content.list",{{"query",""},{"recursive",true}});std::string bp;for(const auto& e:listed.value("entries",Json::array())){const auto p=e.value("path",std::string());if(p.size()>17&&p.compare(p.size()-17,17,".hbblueprint.json")==0){bp=p;break;}}
            if(!bp.empty()){showDocument(request("document.open",{{"path",bp}}));view="event";graph.probe(WM_KEYDOWN,VK_HOME,0);for(const auto& n:request("graph.read",{{"path",bp},{"view","event"}}).value("nodes",Json::array()))if(n.value("title",std::string())=="Print String"){const auto id=n.value("id",std::string());
                    const auto head=graph.headerAt(id);const auto pin=graph.pinAt(id,"message",false);graphTips=head&&pin&&graph.hoverAt(head->x,head->y).find(L"디버그")!=std::wstring::npos&&graph.hoverAt(pin->x,pin->y).find(L"string")!=std::wstring::npos;break;}
                if(!keepPath.empty())showDocument(request("document.open",{{"path",keepPath}}));}}
        // Graph tools: align left puts two nodes on one x; a comment changes colour; two nodes collapse into a function.
        bool graphTools=false;{const auto keepPath=document.value("path",std::string());const auto listed=request("content.list",{{"query",""},{"recursive",true}});std::string bp;for(const auto& e:listed.value("entries",Json::array())){const auto p=e.value("path",std::string());if(p.size()>17&&p.compare(p.size()-17,17,".hbblueprint.json")==0){bp=p;break;}}
            if(!bp.empty()){showDocument(request("document.open",{{"path",bp}}));view="event";const auto read=[&]{return request("graph.read",{{"path",bp},{"view","event"}});};const auto model=read();
                std::string a,b;for(const auto& n:model.value("nodes",Json::array())){const auto title=n.value("title",std::string());if(title=="Branch")a=n.value("id",std::string());if(title=="Open Door")b=n.value("id",std::string());}
                if(!a.empty()&&!b.empty()){selectGraphPair(a,b);alignGraphNodes("left");double xa=0,xb=1;const auto aligned_=read();for(const auto& n:aligned_.at("nodes")){if(n.value("id",std::string())==a)xa=n.value("x",0.0);if(n.value("id",std::string())==b)xb=n.value("x",0.0);}const bool aligned=std::abs(xa-xb)<1e-6;perform(Undo);
                    editGraph({{"event","edit"},{"action","comment"},{"x",20},{"y",20}});std::string comment;for(const auto& c:read().value("comments",Json::array()))comment=c.value("id",std::string());editGraph({{"event","edit"},{"action","commentColor"},{"id",comment},{"value","#4a6a9a"}});bool colored=false;for(const auto& c:read().value("comments",Json::array()))if(c.value("id",std::string())==comment)colored=c.value("color",std::string())=="#4a6a9a";perform(Undo);perform(Undo);
                    selectGraphPair(a,b);const auto functions=Json::parse(document.at("text").get<std::string>()).value("macros",Json::array()).size();editGraph({{"event","edit"},{"action","collapse"},{"key","macro"},{"ids",Json::array({a,b})},{"value","SmokeFolded"}});const bool collapsed=Json::parse(document.at("text").get<std::string>()).value("macros",Json::array()).size()==functions+1;perform(Undo);
                    selectGraphPair(a,b);graphClipboardAction(Json("x"),graph,view,graphSelection,document,nullptr);bool cut=true;for(const auto& n:read().value("nodes",Json::array()))if(n.value("id",std::string())==a||n.value("id",std::string())==b)cut=false;cut=cut&&!graphClipboard.is_null();perform(Undo);
                    graphSelection=a;const auto refs=request("graph.references",{{"view","event"},{"id",a}}).value("results",Json::array());previewShape="cube";const bool shape=drawPreview().is_object();previewShape="sphere";
                    graphTools=aligned&&colored&&collapsed&&cut&&refs.is_array()&&shape;}
                if(!keepPath.empty())showDocument(request("document.open",{{"path",keepPath}}));}}
        // Local variable of a function, comparison with the saved file, bookmark: lists, jumps and marks, all undone afterwards.
        Json blueprintDepth=Json::object();{const auto keepPath=document.value("path",std::string());const std::string bp="Assets/BP_NativeDebug.hbblueprint.json";
            showDocument(request("document.open",{{"path",bp}}));view="event";refreshGraph();std::string inner;for(const auto& v:model.at("views"))if(v.at(1).get<std::string>().find("DebugInner")!=std::string::npos)inner=v.at(0);
            view=inner;graph.resetView();refreshGraph();showDocument(request("blueprint.variableEdit",{{"action","add"},{"local",true},{"view",view},{"name","SmokeLocal"},{"type","int"},{"value",7},{"expectedRevision",document.at("revision")}}));
            const auto local=pickVariable(L"SmokeLocal");bool offered=false;for(const auto& row:model.at("palette"))offered=offered||row.at("title")=="Get SmokeLocal";blueprintDepth["localVariable"]=local&&local->at("value")==7&&offered&&view==inner;
            editGraph({{"event","edit"},{"action","add"},{"key","branch"},{"id",""},{"x",60},{"y",220}});
            view="event";graph.resetView();refreshGraph();compareGraph("saved",L"Branch");blueprintDepth["compare"]=diffShown()&&diffRows.size()==2&&view==inner&&graph.marked()==1&&!graphSelection.empty();perform(NextGraphChange);blueprintDepth["nextChange"]=diffAt<2;
            graph.lookAt(50,60,.5f);addBookmark(L"SmokeMark");view="event";graph.resetView();refreshGraph();useBookmark(false,L"SmokeMark");const auto at=graph.viewCenter();blueprintDepth["bookmark"]=view==inner&&std::abs(at.at("x").get<double>()-50)<.1&&std::abs(at.at("y").get<double>()-60)<.1&&at.at("zoom")==.5f;
            if(const char* shot=std::getenv("HB_EDITOR_SMOKE_CAPTURE")){graph.frame({});compareGraph("saved",L"Branch");graph.debugAt(model.at("nodes").at(0).at("id"),{L"Print String · debug-other",L"→ DebugInner",L"Message = HB_BREAK_INNER",L"로컬 · SmokeLocal = 7"});auto file=fs::u8path(shot);file.replace_filename(file.stem().wstring()+L"-debug.png.b64");write(file,graph.snapshot());graph.debugAt({},{});}
            useBookmark(true,L"SmokeMark");blueprintDepth["bookmarkRemoved"]=model.value("bookmarks",Json::array()).empty();for(int i=0;i<4;++i)perform(Undo);blueprintDepth["undone"]=!document.value("dirty",true);
            if(!keepPath.empty())showDocument(request("document.open",{{"path",keepPath}}));
            for(const auto& [name,ok]:blueprintDepth.items())if(ok!=true)throw std::runtime_error("Native blueprint authoring failed: "+blueprintDepth.dump());
            blueprintDepth["debuggerPath"]=debugPath;}
        bool autosaveSetting=false;{const int keep=autosaveSeconds;perform(Autosave300);autosaveSetting=autosaveSeconds==300;perform(AutosaveOff);autosaveSetting=autosaveSetting&&autosaveSeconds==0;autosaveSeconds=keep;applyAutosave();}
        // Project tools window: approve a plugin, its node appears; run its command and a project test from the window.
        Json projectToolsEvidence={{"skipped",true}};if(!request("plugin.list").at("plugins").empty()){
            using Mode=ProjectToolsWindow::Mode;const auto wait=[&]{for(int i=0;i<600&&projectTools.poll();i++)Sleep(50);};const auto first=[&](const char* key){return projectTools.rows().at(0).value(key,std::string());};
            perform(ShowPlugins);const auto before=first("state");projectTools.press(ProjectToolsWindow::Second);const auto after=first("state");const bool node=!request("ai.discover",{{"kind","node"},{"query","Smoke.wave"}}).at("results").empty();
            perform(ShowEditorScripts);projectTools.select("Smoke:paint");projectTools.press(ProjectToolsWindow::First);wait();const auto script=request("script.status");
            perform(ShowTests);projectTools.press(ProjectToolsWindow::First);wait();const auto tests=request("test.status");projectTools.close();
            perform(ShowPerformance);projectTools.press(ProjectToolsWindow::First);for(int i=0;i<1800&&projectTools.poll();i++)Sleep(50);const auto measured=request("performance.status");const auto measuredRows=projectTools.rows().size();const auto measuredText=utf8(projectTools.detailText());projectTools.close();
            projectToolsEvidence={{"before",before},{"after",after},{"node",node},{"script",script.value("status",std::string())},{"changed",script.value("changed",Json::array())},{"tests",tests.value("passed",0)},{"failed",tests.value("failed",-1)},{"performance",{{"status",measured.value("status",std::string())},{"error",measured.value("error",std::string())},{"rows",measuredRows},{"text",measuredText}}}};
            // Publish window: makes the update key and opens the settings.
            const auto keepShown=document.value("path",std::string());perform(ShowPublish);const auto keyBefore=first("state");projectTools.press(ProjectToolsWindow::First);const auto keyAfter=first("state");const int publishRows=int(projectTools.rows().size());projectTools.press(ProjectToolsWindow::Second);projectTools.close();
            const auto settingsPath=document.value("path",std::string());projectToolsEvidence["publish"]={{"before",keyBefore},{"after",keyAfter},{"rows",publishRows},{"settings",settingsPath}};if(!keepShown.empty())showDocument(request("document.open",{{"path",keepShown}}));request("document.close",{{"path",settingsPath},{"discard",true}});
            for(const auto& path:script.value("changed",Json::array()))request("document.close",{{"path",path},{"discard",true}});}
        bool cppTools=false;{
            const auto keepPath=document.value("path",std::string());showDocument(request("cpp.create",{{"folder","Source"},{"name","SmokeCpp"},{"parent","Actor"}}));
            appendLog("플레이:     at SmokeCpp::Start() (Source/SmokeCpp.cpp:3)",2);openLogSource(int(logItems.size())-1);
            DWORD from=0,to=0;SendMessageW(source,EM_GETSEL,WPARAM(&from),LPARAM(&to));const bool atLine=document.at("path")=="Source/SmokeCpp.cpp"&&to>from&&SendMessageW(source,EM_LINEFROMCHAR,WPARAM(from),0)==2;
            const auto debug=request("cpp.debug",{{"open",false}});const bool workspace=fs::is_regular_file(fs::u8path(debug.at("workspace").get<std::string>()))&&!debug.at("modules").empty();
            bool refused=false;try{request("cpp.reload");}catch(const std::exception& error){refused=std::string(error.what()).find("플레이")!=std::string::npos;}
            cppTools=atLine&&workspace&&refused&&GetMenuState(buildMenuHandle,ReloadCpp,MF_BYCOMMAND)!=UINT(-1)&&GetMenuState(buildMenuHandle,DebugCpp,MF_BYCOMMAND)!=UINT(-1);
            if(!keepPath.empty())showDocument(request("document.open",{{"path",keepPath}}));}
        // World map: turn world partition on, load a dragged area, then everything; the level itself stays as it was.
        Json worldMapEvidence,placementEvidence;{
            const auto keepPath=document.value("path",std::string());showDocument(request("document.open",{{"path",request("ai.status").at("startupScene")}}));
            perform(ShowWorldMap);const bool before=worldMap.state().value("enabled",true);worldMap.press(WorldMapWindow::First);const auto cells=worldMap.state().value("cellCount",0);const int objects=worldMap.state().value("objects",0);
            worldMap.mark(.02,.02,.06,.06);worldMap.press(WorldMapWindow::First);const auto part=worldMap.state();worldMap.press(WorldMapWindow::Second);const auto all=worldMap.state();const int colors=worldMap.paintedColors();worldMap.close();
            worldMapEvidence={{"before",before},{"cells",cells},{"part",part.value("region",Json()).is_array()&&part.value("inViewport",objects)<objects},{"all",all.value("inViewport",0)==objects},{"painted",colors>2},{"menu",GetMenuState(GetMenu(window),ShowWorldMap,MF_BYCOMMAND)!=UINT(-1)}};
            perform(Undo);
            // Procedural placement in the level: it draws, and the menu command turns it into ordinary objects that undo takes back.
            const auto count=[&]{return Json::parse(document.at("text").get<std::string>()).at("objects").size();};const auto start=count();editScene({{"action","placeAsset"},{"asset","Assets/PG_Native.hbplacement.json"},{"position",{0,0,0}}});drawViewport();const auto placedCount=count();
            perform(BakePlacement);const auto baked=count();drawViewport();perform(Undo);const auto undone=count();perform(Undo);placementEvidence={{"placed",placedCount==start+1},{"baked",baked>placedCount},{"undone",undone==placedCount&&count()==start}};
            if(!keepPath.empty())showDocument(request("document.open",{{"path",keepPath}}));}
        // Dense mesh: tick the box in the model's settings, save, the build runs in the background, the preview then draws clusters.
        Json denseEvidence={{"skipped",true}};if(fs::is_regular_file(projectRoot/L"Assets/DenseSmoke.obj")){
            const auto keepPath=document.value("path",std::string());showDocument(request("modelimport.open",{{"path","Assets/DenseSmoke.obj"}}));fieldPath=Json::array({"settings"});refreshForm();
            bool box=false;for(const auto& f:fields)if(f.value("target",f.value("key",std::string()))=="denseMesh")box=true;
            showDocument(request("asset.fieldEdit",{{"parts",Json::array({"settings"})},{"key","denseMesh"},{"value",true},{"expectedRevision",document.at("revision")}}));perform(Save);
            layout();drawPreview();const int before=denseSerial;bool progress=false;
            for(int i=0;i<400&&denseSerial==before;++i){showDense(request("editor.externalRevision").at("dense"));progress=progress||denseBuilding;if(denseSerial==before)Sleep(50);}
            for(int i=0;i<8;++i)drawPreview();const auto state=request("mesh.dense",{{"path","Assets/DenseSmoke.obj"}});const auto row=state.at("meshes").at("Assets/DenseSmoke.obj").at(0);
            denseEvidence={{"box",box},{"progress",progress},{"state",row.at("state")},{"clusters",row.value("clusters",0)>1},{"drawn",state.at("drawn").is_object()&&state.at("drawn").value("drawnTriangles",0)>0},{"cancel",GetMenuState(GetMenu(window),DenseCancel,MF_BYCOMMAND)!=UINT(-1)},{"saved",!document.value("dirty",true)}};
            if(!keepPath.empty())showDocument(request("document.open",{{"path",keepPath}}));}
        // A Linux build check through the menus' own steps, and its report in the text window.
        Json buildReport;{
            request("document.saveAll");request("plugin.setEnabled",{{"name","Smoke"},{"enabled",false}}); // plugin code runs only in Windows games
            const auto settings=request("project.buildProfiles");const auto id=settings.at("profiles").at(0).at("id");const auto saved=request("project.buildProfileSave",{{"id",id},{"action","copy"},{"newId","smoke-linux"},{"changes",{{"name","Linux"},{"target","linux-x64"},{"framePacing","fixed"}}},{"expectedRevision",settings.at("revision")}});
            request("project.build",{{"id","smoke-linux"},{"expectedRevision",saved.at("revision")},{"dryRun",true}});Json state;for(int i=0;i<600;++i){state=request("project.buildStatus");if(state.value("status",std::string())!="running")break;Sleep(50);}
            std::wstring shown;if(state.contains("result")){perform(ShowBuildReport);wchar_t text[8192]{};GetWindowTextW(GetWindow(helpWindow,GW_CHILD),text,8192);shown=text;DestroyWindow(helpWindow);}
            buildReport={{"status",state.value("status",std::string())},{"error",state.value("error",std::string())},{"target",shown.find(L"Linux x64")!=std::wstring::npos},{"untested",shown.find(L"시험: 하지 않음")!=std::wstring::npos||shown.find(L"not tested")!=std::wstring::npos},{"menu",GetMenuState(GetMenu(window),ShowBuildReport,MF_BYCOMMAND)!=UINT(-1)}};
            request("project.buildProfileSave",{{"id","smoke-linux"},{"action","delete"},{"expectedRevision",saved.at("revision")}});request("plugin.setEnabled",{{"name","Smoke"},{"enabled",true}});}
        const Json editingBasics={{"cppTools",cppTools},{"multiEdit",multiEdit},{"selectChildren",selectChildren},{"cutPaste",cutPaste},{"windowMenu",windowMenu},{"scaleSnap",scaleSnap},{"autosaveSetting",autosaveSetting},{"graphTools",graphTools},{"graphTips",graphTips},{"wireEdit",wireEdit},{"wireDrop",wireDrop},{"realKeys",realKeys},{"tabCycle",tabCycle},{"gridKeys",gridKeys},{"orthoKeys",orthoKeys},{"graphMulti",graphMulti},{"measure",measure},{"findBlueprints",findBlueprints},{"replaceAsset",replaceAsset},{"batchRename",batchRename},{"favorite",favorite},{"outlinerFolder",outlinerFolder},{"collapseAll",collapseAll},{"selectSimilar",selectSimilar},{"gridSnap",gridSnap},{"english",english},{"screenshot",screenshot},{"about",about},{"maximize",maximize},{"dirtyTitle",dirtyTitle},{"browserView",browserView},{"altDuplicate",altDuplicate},{"nudge",nudge},{"outlinerKeys",outlinerKeys},{"tabMenu",tabMenu},{"multiSelect",multiSelect},{"copyPaste",pasted},{"undo",undone},{"searchFilter",filtered&&unfiltered},{"focusOnDoubleClick",focusMoved},{"gizmo",gizmoShown},{"console",consoleSet},{"raySettings",raySettings},{"fps",fpsShown},{"cameraSpeed",speedSet},{"cameraLens",cameraLens},{"boxSelect",boxSelected},{"viewModes",wireframe&&unlit},{"gameView",gameViewHidden},{"quad",quad},{"history",history},{"consoleLog",consoleLog},{"palette",palette},{"browserMultiSelect",browserMultiSelect},{"dropImport",dropImport},{"selectAll",selectAll},{"detailsFilter",detailsFilter},{"editorHide",editorHide},{"busyIndicator",busyIndicator},{"aiBridge",aiBridge},{"frameAll",frameAll},{"transformCopy",transformCopy},{"namedLayout",namedLayout},{"prefabMode",prefabEditor},{"shortcutBinding",shortcutBinding},{"engineThumbnail",engineThumb},{"collisionView",collisionView},{"streamingView",streamingView},{"particlePreview",particlePreview},{"effectPreview",effectPreview},{"crowdPreview",crowdPreview},{"lightBuild",lightBuilt}};
        if(!cppTools||!multiEdit||!selectChildren||!cutPaste||!windowMenu||!scaleSnap||!autosaveSetting||!graphTools||!graphTips||!wireEdit||!wireDrop||!realKeys||!tabCycle||!gridKeys||!orthoKeys||!graphMulti||!measure||!findBlueprints||!replaceAsset||!batchRename||!favorite||!outlinerFolder||!collapseAll||!selectSimilar||!gridSnap||!english||!screenshot||!about||!maximize||!dirtyTitle||!cameraLens||!browserView||!altDuplicate||!nudge||!outlinerKeys||!tabMenu||!multiSelect||!pasted||!undone||!filtered||!unfiltered||!focusMoved||!gizmoShown||!consoleSet||!raySettings||!fpsShown||!speedSet||!boxSelected||!wireframe||!unlit||!gameViewHidden||!quad||!history||!consoleLog||!palette||!browserMultiSelect||!dropImport||!selectAll||!detailsFilter||!editorHide||!busyIndicator||!aiBridge||!frameAll||!transformCopy||!namedLayout||!prefabEditor||!shortcutBinding||!engineThumb||!collisionView||!streamingView||!particlePreview||!effectPreview||!lightBuilt)throw std::runtime_error("Native editing basics failed: "+editingBasics.dump());
        // Optional evidence for UI-scale review: open the startup scene and save the whole window as a BMP.
        if(const char* capture=std::getenv("HB_EDITOR_CAPTURE")){showDocument(request("document.open",{{"path",startupScenePath}}));layout();UpdateWindow(window);if(!browserTiles)setBrowserTiles(true);navigateFolder("Assets");refreshFiles();if(!hierarchyOrder.empty())selectActor(hierarchyOrder.back());if(const char* orbit=std::getenv("HB_EDITOR_CAPTURE_ORBIT")){double dx=0,dy=0;std::sscanf(orbit,"%lf,%lf",&dx,&dy);drawViewport({{"command","orbit"},{"dx",dx},{"dy",dy}});}layout();UpdateWindow(window);captureWindow(fs::path(capture));}
        // Theme review: HB_EDITOR_SMOKE_CAPTURE=<file.bmp> saves the window as the smoke test leaves it.
        if(const char* shot=std::getenv("HB_EDITOR_SMOKE_CAPTURE")){command(ResetLayout);drawViewport();captureWindow(fs::u8path(shot));{auto outliner=fs::u8path(shot);outliner.replace_filename(outliner.stem().wstring()+L"-outliner.png.b64");write(outliner,hierarchy.snapshot());}const auto scenePath=document.value("path",std::string());const auto listed=request("content.list",{{"query",""},{"recursive",true}});for(const auto& [suffix,name]:std::initializer_list<std::pair<std::string,const wchar_t*>>{{".hbblueprint.json",L"-graph"},{".hbmaterial.json",L"-material"}})for(const auto& e:listed.value("entries",Json::array())){const auto p=e.value("path",std::string());if(p.size()>suffix.size()&&p.compare(p.size()-suffix.size(),suffix.size(),suffix)==0){try{showDocument(request("document.open",{{"path",p}}));layout();auto file=fs::u8path(shot);file.replace_filename(file.stem().wstring()+name+L".png.b64");write(file,graph.snapshot());}catch(...){}break;}}if(!scenePath.empty())showDocument(request("document.open",{{"path",scenePath}}));}
        write(smoke,Json{{"ok",true},{"help",help},{"projectTools",projectToolsEvidence},{"buildReport",buildReport},{"worldMap",worldMapEvidence},{"placement",placementEvidence},{"docking",true},{"editingBasics",editingBasics},{"rigEditor",rigEditor},{"blueprintDepth",blueprintDepth},{"denseMesh",denseEvidence},{"ragdoll",ragdollEvidence},{"webview",GetModuleHandleW(L"WebView2Loader.dll")!=nullptr},{"assets",assets},{"contentDock",savedLayout.at("contentDetached")},{"outputLog",savedLayout.at("console")},{"sceneSurface",sceneSurface},{"sceneColors",colors.size()},{"sceneTransforms",transformEvidence},{"viewportControls",{{"uniformScale",uniformScale},{"flightKeys",flightKeys},{"outline",outline},{"hover",hover},{"arrowCamera",arrowCamera},{"doubleFocus",doubleFocus},{"escCancel",escCancel},{"drawer",drawer},{"englishHelp",englishHelp}}},{"sceneAssetDrop",true},{"graphSearchAndWire",true},{"newCube",newCube},{"play",playEvidence},{"timelineSurface",timelineSurface},{"widgetSurface",widgetSurface},{"widget",widget},{"blueprintNodes",count+2},{"materialNodes",materialCount+1},{"blueprintSurface",blueprintSurface},{"materialSurface",materialSurface},{"materialPreview",{{"backend",materialPreview.at("backend")},{"calls",materialPreview.at("calls")}}},{"componentPreview",{{"backend",componentPreview.at("backend")},{"calls",componentPreview.at("calls")}}},{"assetSurface",{{"backend",assetSurface.at("backend")},{"paints",assetSurface.at("paints")}}},{"imageSurface",imageSurface},{"stateSurface",stateSurface},{"independentDocuments",independentDocuments},{"simultaneousDocking",true},{"browserTreeAndFilter",true},{"modelImportPreview",true},{"independentAssetPreview",true},{"worldAssets",{{"backend","D3D12"},{"terrain",true},{"foliage",true},{"mesh",true},{"meshTools",true},{"uvView",true},{"lod",true}}},{"curveBox",true},{"debugSnapshot",playDebug},{"independentAssetForm",true},{"debugBreaks",playBreaks},{"saved",!document.at("dirty").get<bool>()}}.dump());
        return 0;
    }
};
