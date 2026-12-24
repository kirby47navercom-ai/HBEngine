#pragma once
// 창 > 월드 맵: the cells of a level with world partition seen from above. Dragging marks an area; the buttons choose what the
// editor viewport loads. While the game plays the map shows the cells the game has loaded and what it loads around.
#include "EditorEnglish.hpp"
#include "EditorPanelBase.hpp"
#include <dwmapi.h>
#include <windowsx.h>
#include <algorithm>
#include <functional>
#include <set>

class WorldMapWindow {
public:
    using Json=EditorPanelBase::Json;
    struct Host {
        std::function<Json(Json)> map;       // world.map of the open level
        std::function<void()> enable;        // turn world partition on for the open level
        std::function<void()> changed;       // the viewport shows another part now
        std::function<Json()> live;          // {loaded:[keys],sources:[[x,z]]} of the running game, or null
        std::function<void(const std::exception&)> report;
        HFONT font=nullptr;HBRUSH background=nullptr;COLORREF text=0,backgroundColor=0,fieldColor=0;const wchar_t* theme=L"Explorer";bool dark=true,hidden=false;double scale=1;
    };
    enum Id{First=20,Second=21,Third=22};
    ~WorldMapWindow(){close();}
    void close(){if(frame&&IsWindow(frame))DestroyWindow(frame);frame=nullptr;}
    HWND window()const{return frame;}
    const Json& state()const{return data;}
    void show(HWND owner,Host settings){
        host=std::move(settings);if(!frame||!IsWindow(frame))create(owner);
        for(const HWND h:buttons)SendMessageW(h,WM_SETFONT,WPARAM(host.font),TRUE);
        SetWindowTextW(frame,tr(L"월드 맵").c_str());selection.reset();refresh();ShowWindow(frame,host.hidden?SW_HIDE:SW_SHOWNORMAL);if(!host.hidden)SetForegroundWindow(frame);
    }
    void press(int id){act(id);}
    // Another level was opened, or the level changed.
    void refresh(Json request=Json::object()){data=host.map(std::move(request));poll();update();}
    // The same drag as with the mouse, in fractions of the map (acceptance).
    void mark(double x0,double y0,double x1,double y1){const RECT r=area();const auto at=[&](double x,double y){return MAKELPARAM(int(r.left+x*(r.right-r.left)),int(r.top+y*(r.bottom-r.top)));};
        SendMessageW(frame,WM_LBUTTONDOWN,MK_LBUTTON,at(x0,y0));SendMessageW(frame,WM_MOUSEMOVE,MK_LBUTTON,at(x1,y1));SendMessageW(frame,WM_LBUTTONUP,0,at(x1,y1));}
    // Colours of a painted frame, to prove that cells are really visible (acceptance).
    int paintedColors(){RECT r{};GetClientRect(frame,&r);const HDC screen=GetDC(nullptr),dc=CreateCompatibleDC(screen);const HBITMAP bitmap=CreateCompatibleBitmap(screen,std::max(1L,r.right),std::max(1L,r.bottom)),old=HBITMAP(SelectObject(dc,bitmap));draw(dc,r);
        std::set<COLORREF> seen;const RECT m=area();for(int y=m.top;y<m.bottom;y+=3)for(int x=m.left;x<m.right;x+=3)seen.insert(GetPixel(dc,x,y));SelectObject(dc,old);DeleteObject(bitmap);DeleteDC(dc);ReleaseDC(nullptr,screen);return int(seen.size());}

private:
    struct Area {double x0,y0,x1,y1;};
    Host host;HWND frame=nullptr,buttons[3]={};Json data=Json::object(),playing;std::set<std::string> loaded;std::optional<Area> selection;bool dragging=false;
    static std::wstring tr(const wchar_t* value){return hb::editor_english::translate(std::wstring(value));}
    static std::wstring wide(const std::string& s){const int n=MultiByteToWideChar(CP_UTF8,0,s.data(),int(s.size()),nullptr,0);std::wstring out(std::size_t(n),0);if(n)MultiByteToWideChar(CP_UTF8,0,s.data(),int(s.size()),out.data(),n);return out;}
    int S(int v)const{return int(v*host.scale+.5);}
    bool enabled()const{return data.value("enabled",false);}
    void create(HWND owner){
        RECT at{};GetWindowRect(owner,&at);const HINSTANCE instance=GetModuleHandleW(nullptr);
        frame=CreateWindowExW(0,WC_DIALOG,L"",WS_OVERLAPPEDWINDOW|WS_CLIPCHILDREN,at.left+S(140),at.top+S(90),S(620),S(680),owner,nullptr,instance,nullptr);if(!frame)throw std::runtime_error("World map window");
        for(int i=0;i<3;i++){buttons[i]=CreateWindowExW(0,L"BUTTON",L"",WS_CHILD|WS_VISIBLE|WS_TABSTOP|BS_PUSHBUTTON,0,0,1,1,frame,HMENU(INT_PTR(First+i)),instance,nullptr);SetWindowTheme(buttons[i],host.theme,nullptr);}
        const BOOL dark=host.dark;DwmSetWindowAttribute(frame,20,&dark,sizeof(dark));SetWindowSubclass(frame,procedure,1,DWORD_PTR(this));SetTimer(frame,1,500,nullptr);layout();
    }
    void layout(){RECT r{};GetClientRect(frame,&r);const int gap=S(8),button=S(28),width=(int(r.right)-gap*4)/3;for(int i=0;i<3;i++)MoveWindow(buttons[i],gap+i*(width+gap),r.bottom-button-gap,width,button,TRUE);InvalidateRect(frame,nullptr,FALSE);}
    // The square the level is drawn in, and the metres it shows.
    RECT area()const{RECT r{};GetClientRect(frame,&r);const int gap=S(8),top=S(30),bottom=int(r.bottom)-S(44);const int side=std::max(16,std::min(int(r.right)-gap*2,bottom-top)),left=(int(r.right)-side)/2;return {left,top,left+side,top+side};}
    Area metres()const{Area b{-1,-1,1,1};if(data.contains("bounds")&&data.at("bounds").is_array()){const auto& v=data.at("bounds");b={v.at(0),v.at(1),v.at(2),v.at(3)};}const double side=std::max({b.x1-b.x0,b.y1-b.y0,1.0})*1.04,x=(b.x0+b.x1)/2,y=(b.y0+b.y1)/2;return {x-side/2,y-side/2,x+side/2,y+side/2};}
    POINT pixel(double x,double y)const{const RECT r=area();const Area m=metres();return {LONG(r.left+(x-m.x0)/(m.x1-m.x0)*(r.right-r.left)),LONG(r.top+(y-m.y0)/(m.y1-m.y0)*(r.bottom-r.top))};}
    std::pair<double,double> metre(LPARAM at)const{const RECT r=area();const Area m=metres();return {m.x0+(GET_X_LPARAM(at)-r.left)*(m.x1-m.x0)/(r.right-r.left),m.y0+(GET_Y_LPARAM(at)-r.top)*(m.y1-m.y0)/(r.bottom-r.top)};}
    void draw(HDC dc,const RECT& client)const{
        FillRect(dc,&client,host.background);SetBkMode(dc,TRANSPARENT);SetTextColor(dc,host.text);const HGDIOBJ oldFont=SelectObject(dc,host.font);const RECT map=area();
        const HBRUSH field=CreateSolidBrush(host.fieldColor);FillRect(dc,&map,field);DeleteObject(field);
        const auto shade=[&](COLORREF c,double k){const auto mix=[&](int a,int b){return int(b+(a-b)*k);};return RGB(mix(GetRValue(c),GetRValue(host.fieldColor)),mix(GetGValue(c),GetGValue(host.fieldColor)),mix(GetBValue(c),GetBValue(host.fieldColor)));};
        std::wstring line;
        if(!enabled())line=wide(data.value("message",std::string()));
        else{
            const Json cells=data.value("cells",Json::array());double most=1;int maxLevel=0,shown=0;for(const auto& c:cells){most=std::max(most,c.value("objects",0.0));maxLevel=std::max(maxLevel,c.value("level",0));}
            // Large cells lie below the small ones; more objects make a cell brighter.
            for(int level=maxLevel;level>=0;level--)for(const auto& c:cells){if(c.value("level",0)!=level)continue;const auto& a=c.at("area");const POINT p=pixel(a.at(0),a.at(1)),q=pixel(a.at(2),a.at(3));RECT r{p.x,p.y,std::max(p.x+3,q.x),std::max(p.y+3,q.y)};
                const bool on=playing.is_object()?loaded.count(c.at("key").get<std::string>())>0:c.value("loaded",true);if(on)shown++;const double weight=.25+.6*std::sqrt(c.value("objects",0.0)/most);
                const HBRUSH fill=CreateSolidBrush(shade(on?(playing.is_object()?RGB(90,200,110):RGB(70,140,235)):RGB(150,150,150),on?weight:weight*.35));if(level==0)FillRect(dc,&r,fill);DeleteObject(fill);
                const HBRUSH edge=CreateSolidBrush(shade(on?RGB(150,200,255):RGB(130,130,130),on?.7:.35));FrameRect(dc,&r,edge);DeleteObject(edge);}
            if(playing.is_object())for(const auto& s:playing.value("sources",Json::array())){const POINT p=pixel(s.at(0),s.at(1));const int k=S(4);const HBRUSH dot=CreateSolidBrush(RGB(255,170,40));const HGDIOBJ old=SelectObject(dc,dot);Ellipse(dc,p.x-k,p.y-k,p.x+k,p.y+k);SelectObject(dc,old);DeleteObject(dot);}
            if(selection){const POINT p=pixel(std::min(selection->x0,selection->x1),std::min(selection->y0,selection->y1)),q=pixel(std::max(selection->x0,selection->x1),std::max(selection->y0,selection->y1));const RECT r{p.x,p.y,std::max(p.x+2,q.x),std::max(p.y+2,q.y)};const HBRUSH edge=CreateSolidBrush(RGB(255,170,40));FrameRect(dc,&r,edge);DeleteObject(edge);}
            line=tr(L"셀")+L" "+std::to_wstring(playing.is_object()?playing.value("count",shown):shown)+L" / "+std::to_wstring(cells.size());if(!playing.is_object())line+=L"    "+tr(L"오브젝트")+L" "+std::to_wstring(data.value("inViewport",0))+L" / "+std::to_wstring(data.value("objects",0));else line+=L"    "+tr(L"실행 중");
        }
        RECT label{S(10),S(4),client.right-S(10),S(28)};DrawTextW(dc,line.c_str(),int(line.size()),&label,DT_LEFT|DT_VCENTER|DT_SINGLELINE|DT_END_ELLIPSIS);SelectObject(dc,oldFont);
    }
    void update(){
        const auto button=[&](int i,const wchar_t* label,bool on){SetWindowTextW(buttons[i],tr(label).c_str());EnableWindow(buttons[i],on);};
        if(enabled())button(0,L"선택 영역 불러오기",selection.has_value());else button(0,L"월드 파티션 켜기",true);button(1,L"전체 불러오기",enabled()&&!(data.value("region",Json())=="all"));button(2,L"새로 고침",true);InvalidateRect(frame,nullptr,FALSE);
    }
    void poll(){Json next=host.live?host.live():Json();if(next==playing)return;playing=std::move(next);loaded.clear();if(playing.is_object())for(const auto& key:playing.value("loaded",Json::array()))loaded.insert(key.get<std::string>());InvalidateRect(frame,nullptr,FALSE);}
    void act(int id){
        if(!IsWindowEnabled(buttons[id-First]))return;
        if(id==Third){refresh({{"refresh",true}});return;}
        if(id==First&&!enabled()){host.enable();refresh();return;}
        if(id==First){refresh({{"region",{selection->x0,selection->y0,selection->x1,selection->y1}}});selection.reset();update();}else refresh({{"region","all"}});
        if(host.changed)host.changed();
    }
    static LRESULT CALLBACK procedure(HWND h,UINT m,WPARAM w,LPARAM l,UINT_PTR,DWORD_PTR ref){
        auto& self=*reinterpret_cast<WorldMapWindow*>(ref);
        try{
            if(m==WM_SIZE){self.layout();return 0;}
            if(m==WM_TIMER){self.poll();return 0;}
            if(m==WM_CLOSE||(m==WM_COMMAND&&LOWORD(w)==IDCANCEL)){DestroyWindow(h);return 0;}
            if(m==WM_COMMAND&&HIWORD(w)==BN_CLICKED&&LOWORD(w)>=First&&LOWORD(w)<=Third){self.act(LOWORD(w));return 0;}
            if(m==WM_LBUTTONDOWN&&self.enabled()){const auto [x,y]=self.metre(l);self.selection=Area{x,y,x,y};self.dragging=true;SetCapture(h);self.update();return 0;}
            if(m==WM_MOUSEMOVE&&self.dragging&&self.selection){std::tie(self.selection->x1,self.selection->y1)=self.metre(l);InvalidateRect(h,nullptr,FALSE);return 0;}
            if(m==WM_LBUTTONUP&&self.dragging){self.dragging=false;ReleaseCapture();return 0;}
            if(m==WM_CAPTURECHANGED)self.dragging=false;
            if(m==WM_CTLCOLORBTN)return LRESULT(self.host.background);
            if(m==WM_ERASEBKGND)return 1;
            if(m==WM_PAINT){PAINTSTRUCT ps;const HDC dc=BeginPaint(h,&ps);RECT r{};GetClientRect(h,&r);const HDC memory=CreateCompatibleDC(dc);const HBITMAP bitmap=CreateCompatibleBitmap(dc,std::max(1L,r.right),std::max(1L,r.bottom));const HGDIOBJ old=SelectObject(memory,bitmap);self.draw(memory,r);BitBlt(dc,0,0,r.right,r.bottom,memory,0,0,SRCCOPY);SelectObject(memory,old);DeleteObject(bitmap);DeleteDC(memory);EndPaint(h,&ps);return 0;}
        }catch(const std::exception& error){if(self.host.report)self.host.report(error);return 0;}
        if(m==WM_NCDESTROY){RemoveWindowSubclass(h,procedure,1);self.frame=nullptr;}
        return DefSubclassProc(h,m,w,l);
    }
};
