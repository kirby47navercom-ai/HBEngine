#pragma once
// One small window for what a project brings along: 창 > 자동 테스트 (results of the user's own tests), 플러그인 (on/off and the
// trust decision) and 편집기 스크립트 (run, progress, stop). All state comes from the session commands test.*, plugin.* and
// script.*, the performance table (성능 검사) from performance.*, and 배포 도구 (update key, update files, content packs, store folder) from project.publish; the trust decision is only possible here because the AI bridge refuses plugin.trust.
#include "EditorEnglish.hpp"
#include "EditorPanelBase.hpp"
#include <commctrl.h>
#include <dwmapi.h>
#include <shellapi.h>
#include <algorithm>
#include <filesystem>
#include <functional>

class ProjectToolsWindow {
public:
    using Json=EditorPanelBase::Json;
    enum class Mode{Tests,Plugins,Scripts,Publish,Performance};
    struct Host {
        std::function<Json(const char*,Json)> request;
        std::function<void()> changed;                  // plugins or documents changed: refresh the editor
        std::function<void(const std::string&)> open;   // open an asset in the editor
        std::function<void(const std::exception&)> report;
        std::filesystem::path root;
        HFONT font=nullptr;HBRUSH background=nullptr,field=nullptr;COLORREF text=0,backgroundColor=0,fieldColor=0;const wchar_t* theme=L"Explorer";bool dark=true,hidden=false;double scale=1;
        std::function<bool(HWND,const std::wstring&)> confirm=[](HWND owner,const std::wstring& text){return MessageBoxW(owner,text.c_str(),tr(L"코드 신뢰").c_str(),MB_YESNO|MB_DEFBUTTON2|MB_ICONWARNING)==IDYES;};
    };
    enum Id{List=10,Detail=11,First=20,Second=21,Third=22,Fourth=23};
    ~ProjectToolsWindow(){close();}
    void close(){if(frame&&IsWindow(frame))DestroyWindow(frame);frame=nullptr;}
    HWND window()const{return frame;}
    const Json& rows()const{return items;}
    std::wstring detailText()const{return text(detail);}
    void show(HWND owner,Mode next,Host settings){
        host=std::move(settings);if(!frame||!IsWindow(frame))create(owner);
        mode=next;selected.clear();results=Json::object();for(const HWND h:{list,detail,buttons[0],buttons[1],buttons[2],buttons[3]})SendMessageW(h,WM_SETFONT,WPARAM(host.font),TRUE);
        SetWindowTextW(frame,tr(mode==Mode::Tests?L"자동 테스트":mode==Mode::Plugins?L"플러그인":mode==Mode::Scripts?L"편집기 스크립트":mode==Mode::Publish?L"배포 도구":L"성능 검사").c_str());
        while(ListView_DeleteColumn(list,0)){}
        const wchar_t* columns[5][3]={{L"이름",L"결과",L"시간"},{L"이름",L"상태",L"버전"},{L"이름",L"상태",L"플러그인"},{L"이름",L"상태",L"버전"},{L"측정 항목",L"측정값",L"예산"}};const int widths[]={270,110,90};
        for(int i=0;i<3;i++){auto label=tr(columns[int(mode)][i]);LVCOLUMNW column{};column.mask=LVCF_TEXT|LVCF_WIDTH;column.cx=S(widths[i]);column.pszText=label.data();ListView_InsertColumn(list,i,&column);}
        refresh();ShowWindow(frame,host.hidden?SW_HIDE:SW_SHOWNORMAL);if(!host.hidden)SetForegroundWindow(frame);
    }
    bool select(const std::string& name){for(int i=0;i<int(items.size());++i)if(items.at(i).value("name",std::string())==name||items.at(i).value("id",std::string())==name){ListView_SetItemState(list,i,LVIS_SELECTED|LVIS_FOCUSED,LVIS_SELECTED|LVIS_FOCUSED);selected=key(items.at(i));update();return true;}return false;}
    void press(int id){act(id);}
    // Reads the running job once; false when nothing runs (any more).
    bool poll(){
        if(!running)return false;
        const Json state=host.request(mode==Mode::Tests?"test.status":mode==Mode::Performance?"performance.status":mode==Mode::Publish?"project.publishStatus":"script.status",Json::object());job=state;if(mode==Mode::Performance)items=state.value("table",Json::array());running=state.value("status",std::string())=="running";
        if(mode==Mode::Tests)for(const auto& row:state.value("results",Json::array()))results[row.value("test",std::string())]=row;
        if(!running){KillTimer(frame,1);if(mode==Mode::Scripts&&host.changed)host.changed();if(mode==Mode::Publish){refresh();return false;}}
        fill();return running;
    }

private:
    Host host;HWND frame=nullptr,list=nullptr,detail=nullptr,buttons[4]={};Mode mode=Mode::Tests;Json items=Json::array(),results=Json::object(),job=Json::object(),scripts=Json::object(),publish=Json::object();std::string selected;bool running=false,filling=false;
    static std::wstring tr(const wchar_t* value){return hb::editor_english::translate(std::wstring(value));}
    static std::wstring wide(const std::string& s){const int n=MultiByteToWideChar(CP_UTF8,0,s.data(),int(s.size()),nullptr,0);std::wstring out(std::size_t(n),0);if(n)MultiByteToWideChar(CP_UTF8,0,s.data(),int(s.size()),out.data(),n);return out;}
    static std::wstring text(HWND h){std::wstring out(std::size_t(GetWindowTextLengthW(h)),0);if(!out.empty())GetWindowTextW(h,out.data(),int(out.size())+1);return out;}
    int S(int v)const{return int(v*host.scale+.5);}
    static std::string key(const Json& row){return row.value("path",row.value("id",row.value("name",std::string())));}
    const Json* current()const{for(const auto& row:items)if(key(row)==selected)return &row;return nullptr;}
    void create(HWND owner){
        RECT at{};GetWindowRect(owner,&at);const HINSTANCE instance=GetModuleHandleW(nullptr);
        frame=CreateWindowExW(0,WC_DIALOG,L"",WS_OVERLAPPEDWINDOW|WS_CLIPCHILDREN,at.left+S(120),at.top+S(100),S(560),S(520),owner,nullptr,instance,nullptr);if(!frame)throw std::runtime_error("Project tools window");
        const auto add=[&](const wchar_t* type,DWORD style,int id){return CreateWindowExW(0,type,L"",WS_CHILD|WS_VISIBLE|WS_TABSTOP|style,0,0,1,1,frame,HMENU(INT_PTR(id)),instance,nullptr);};
        list=add(WC_LISTVIEWW,LVS_REPORT|LVS_SHOWSELALWAYS|LVS_SINGLESEL,List);ListView_SetExtendedListViewStyle(list,LVS_EX_FULLROWSELECT|LVS_EX_DOUBLEBUFFER);
        ListView_SetBkColor(list,host.fieldColor);ListView_SetTextBkColor(list,host.fieldColor);ListView_SetTextColor(list,host.text);
        detail=add(L"EDIT",WS_VSCROLL|ES_MULTILINE|ES_READONLY|ES_AUTOVSCROLL,Detail);SendMessageW(detail,EM_SETLIMITTEXT,1<<20,0);
        for(int i=0;i<4;i++)buttons[i]=add(L"BUTTON",BS_PUSHBUTTON,First+i);
        const BOOL dark=host.dark;DwmSetWindowAttribute(frame,20,&dark,sizeof(dark));for(const HWND h:{list,detail,buttons[0],buttons[1],buttons[2],buttons[3]})SetWindowTheme(h,host.theme,nullptr);
        SetWindowSubclass(frame,procedure,1,DWORD_PTR(this));layout();
    }
    void layout(){
        RECT r{};GetClientRect(frame,&r);const int gap=S(8),button=S(28),lower=std::max(S(80),(int(r.bottom)-button)*2/5),upper=std::max(S(60),int(r.bottom)-lower-button-gap*3);
        MoveWindow(list,gap,gap,r.right-gap*2,upper-gap,TRUE);MoveWindow(detail,gap,upper+gap,r.right-gap*2,lower,TRUE);
        const int width=(int(r.right)-gap*5)/4;for(int i=0;i<4;i++)MoveWindow(buttons[i],gap+i*(width+gap),r.bottom-button-gap,width,button,TRUE);
    }
    static LRESULT CALLBACK procedure(HWND h,UINT m,WPARAM w,LPARAM l,UINT_PTR,DWORD_PTR data){
        auto& self=*reinterpret_cast<ProjectToolsWindow*>(data);
        try{
            if(m==WM_SIZE){self.layout();return 0;}
            if(m==WM_TIMER){self.pollQuietly();return 0;}
            if(m==WM_CLOSE||(m==WM_COMMAND&&LOWORD(w)==IDCANCEL)){DestroyWindow(h);return 0;} // tests and scripts go on; the window shows them when opened again
            if(m==WM_COMMAND&&HIWORD(w)==BN_CLICKED&&LOWORD(w)>=First&&LOWORD(w)<=Fourth){self.act(LOWORD(w));return 0;}
            if(m==WM_NOTIFY&&reinterpret_cast<NMHDR*>(l)->idFrom==List){
                const auto& row=*reinterpret_cast<NMLISTVIEW*>(l);
                if(row.hdr.code==LVN_ITEMCHANGED&&!self.filling&&(row.uNewState&LVIS_SELECTED)&&row.iItem>=0&&row.iItem<int(self.items.size())){self.selected=key(self.items.at(row.iItem));self.update();}
                if(row.hdr.code==NM_DBLCLK)if(self.mode!=Mode::Publish)self.act(self.mode==Mode::Plugins?First:self.mode==Mode::Tests?Fourth:First);
            }
            if(m==WM_CTLCOLORSTATIC||m==WM_CTLCOLOREDIT){SetTextColor(HDC(w),self.host.text);SetBkColor(HDC(w),self.host.fieldColor);return LRESULT(self.host.field);}
            if(m==WM_CTLCOLORBTN)return LRESULT(self.host.background);
            if(m==WM_ERASEBKGND){RECT r{};GetClientRect(h,&r);FillRect(HDC(w),&r,self.host.background);return 1;}
        }catch(const std::exception& error){if(self.host.report)self.host.report(error);return 0;}
        if(m==WM_NCDESTROY){RemoveWindowSubclass(h,procedure,1);self.frame=nullptr;}
        return DefSubclassProc(h,m,w,l);
    }
    // The editor may be busy with another request; the next tick asks again.
    void pollQuietly(){try{poll();}catch(const std::exception&){}}
    void refresh(){
        if(mode==Mode::Tests){items=host.request("test.list",Json::object()).at("tests");job=host.request("test.status",Json::object());for(const auto& row:job.value("results",Json::array()))results[row.value("test",std::string())]=row;}
        else if(mode==Mode::Plugins){items=host.request("plugin.list",Json::object()).at("plugins");job=Json::object();}
        else if(mode==Mode::Performance){job=host.request("performance.status",Json::object());items=job.value("table",Json::array());}
        else if(mode==Mode::Publish){publish=host.request("project.publish",{{"action","status"}});items=publish.at("rows");job=host.request("project.publishStatus",Json::object());}
        else{scripts=host.request("script.list",Json::object());items=scripts.at("scripts");job=host.request("script.status",Json::object());}
        running=job.value("status",std::string())=="running";if(running)SetTimer(frame,1,300,nullptr);
        if(!current())selected=items.empty()?std::string():key(items.at(0));fill();
    }
    std::wstring state(const Json& row)const{
        if(mode==Mode::Performance)return wide(row.value("value",std::string()))+(row.contains("ok")?L" · "+tr(row.at("ok").get<bool>()?L"통과":L"초과"):L"");
        if(mode==Mode::Tests){const auto found=results.find(row.value("path",std::string()));if(found!=results.end())return tr(found->value("ok",false)?L"통과":L"실패");
            if(row.contains("error"))return tr(L"오류");return running&&job.value("test",std::string())==row.value("name",std::string())?tr(L"실행 중"):L"";}
        if(mode==Mode::Scripts){if(job.value("script",std::string())!=row.value("id",std::string()))return row.contains("plugin")||scripts.value("state",std::string())=="ready"?L"":stateName(scripts.value("state",std::string()));
            const auto s=job.value("status",std::string());return tr(s=="running"?L"실행 중":s=="done"?L"완료":s=="canceled"?L"취소함":L"실패");}
        if(mode==Mode::Publish)return running&&job.value("row",std::string())==row.value("id",std::string())?tr(L"실행 중"):tr(wide(row.value("state",std::string())).c_str());
        return stateName(row.value("state",std::string()));
    }
    static std::wstring stateName(const std::string& s){return tr(s=="ready"?L"사용 중":s=="off"?L"꺼짐":s=="untrusted"?L"신뢰 필요":s=="changed"?L"코드 바뀜":L"오류");}
    void fill(){
        filling=true;SendMessageW(list,WM_SETREDRAW,FALSE,0);
        if(ListView_GetItemCount(list)!=int(items.size())){ListView_DeleteAllItems(list);for(int i=0;i<int(items.size());++i){LVITEMW item{};item.iItem=i;ListView_InsertItem(list,&item);}}
        for(int i=0;i<int(items.size());++i){const auto& row=items.at(i);auto name=mode==Mode::Performance?tr(wide(row.value("name",std::string())).c_str()):wide(row.value("title",row.value("name",std::string()))),status=state(row),third=std::wstring();
            if(mode==Mode::Tests){const auto found=results.find(row.value("path",std::string()));if(found!=results.end()){wchar_t time[32];swprintf(time,32,L"%.1fs",found->value("durationMs",0.0)/1000);third=time;}}
            else third=wide(row.value(mode==Mode::Performance?"budget":mode==Mode::Scripts?"plugin":"version",std::string()));
            ListView_SetItemText(list,i,0,name.data());ListView_SetItemText(list,i,1,status.data());ListView_SetItemText(list,i,2,third.data());
            if(key(row)==selected)ListView_SetItemState(list,i,LVIS_SELECTED|LVIS_FOCUSED,LVIS_SELECTED|LVIS_FOCUSED);}
        SendMessageW(list,WM_SETREDRAW,TRUE,0);InvalidateRect(list,nullptr,TRUE);filling=false;update();
    }
    void update(){
        const Json* row=current();std::wstring out;const auto line=[&](const std::wstring& value){if(!value.empty())out+=value+L"\r\n";};
        const auto button=[&](int i,const wchar_t* label,bool on){SetWindowTextW(buttons[i],tr(label).c_str());EnableWindow(buttons[i],on);};
        if(mode==Mode::Tests){
            button(0,L"모두 실행",!running&&!items.empty());button(1,L"선택 실행",!running&&row);button(2,L"중지",running);button(3,L"열기",row!=nullptr);
            if(row){line(wide(row->value("error",std::string())));const auto found=results.find(row->value("path",std::string()));
                if(found!=results.end()){line(wide(found->value("message",std::string())));for(const auto& failure:found->value("failures",Json::array())){line(wide("- "+failure.value("message",std::string())));line(wide("  "+failure.value("blueprint",std::string())+" · "+failure.value("title",std::string())));}
                    for(const auto& log:found->value("logs",Json::array()))line(wide("> "+log.value("message",std::string())));}}
            line(wide(job.value("error",std::string())));
        }else if(mode==Mode::Performance){
            button(0,L"측정",!running);button(1,L"플레이한 길로 측정",!running);button(2,L"중지",running);button(3,L"다시 읽기",!running);
            if(running)line(tr(L"실행 중")+L" "+std::to_wstring(job.value("run",0))+L" / "+std::to_wstring(job.value("runs",0)));
            for(const auto& row:job.value("details",Json::array()))line(wide(row.get<std::string>()));line(wide(job.value("error",std::string())));
        }else if(mode==Mode::Plugins){
            const bool readable=row&&row->value("version",std::string())!="";
            button(0,row&&row->value("enabled",false)?L"끄기":L"켜기",readable);button(1,row&&row->value("trusted",false)?L"신뢰 해제":L"신뢰…",row&&row->value("code",false));button(2,L"새로 고침",true);button(3,L"폴더",true);
            if(row){line(wide(row->value("message",std::string())));line(wide(row->value("description",std::string())));const Json needs=row->value("dependencies",Json::object());for(const auto& [name,version]:needs.items())line(L"+ "+wide(name+" "+version.get<std::string>()));for(const auto& file:row->value("files",Json::array()))line(wide(file.get<std::string>()));}
        }else if(mode==Mode::Publish){
            button(0,L"만들기",!running&&row&&row->value("ready",false));button(1,L"설정 열기",true);button(2,L"새로 고침",!running);button(3,L"폴더",true);
            if(row)line(wide(row->value("message",std::string())));
            if(row&&job.value("row",std::string())==row->value("id",std::string())){line(wide(job.value("step",std::string())));line(wide(job.value("error",std::string())));const Json result=job.value("result",Json::object());line(wide(result.value("next",std::string())));for(const auto& warning:result.value("warnings",Json::array()))line(L"- "+wide(warning.get<std::string>()));}
        }else{
            const auto trust=scripts.value("state",std::string());button(0,running?L"중지":L"실행",running||(row&&(row->contains("plugin")||trust=="ready")));button(1,trust=="ready"?L"신뢰 해제":L"신뢰…",!running&&(trust=="ready"||trust=="untrusted"||trust=="changed"));button(2,L"새로 고침",!running);button(3,L"폴더",true);
            line(wide(scripts.value("message",std::string())));
            if(job.value("progress",Json()).is_object()){const auto& p=job.at("progress");wchar_t count[64];swprintf(count,64,L"%.0f / %.0f  ",p.value("done",0.0),p.value("total",0.0));line(count+wide(p.value("text",std::string())));}
            line(wide(job.value("error",std::string())));for(const auto& file:job.value("changed",Json::array()))line(L"* "+wide(file.get<std::string>()));for(const auto& log:job.value("logs",Json::array()))line(wide(log.get<std::string>()));
        }
        if(text(detail)!=out)SetWindowTextW(detail,out.c_str());
    }
    void started(Json state){job=std::move(state);running=true;SetTimer(frame,1,300,nullptr);fill();}
    void trust(const std::string& name,const Json& row,bool trusted){
        if(!trusted){std::wstring files;int count=0;for(const auto& file:row.value("files",Json::array()))if(++count<=12)files+=L"\r\n  "+wide(file.get<std::string>());if(count>12)files+=L"\r\n  … +"+std::to_wstring(count-12);
            if(!host.confirm(frame,tr(L"이 코드는 이 PC에서 편집기와 같은 권한으로 실행돼요. 만든 사람을 믿을 때만 신뢰하세요. 신뢰할까요?")+L"\r\n\r\n"+wide(name)+files))return;}
        host.request("plugin.trust",{{"name",name},{"hash",row.value("hash",std::string())},{"trusted",!trusted}});refresh();if(host.changed)host.changed();
    }
    void act(int id){
        const Json* found=current();const Json row=found?*found:Json::object();const int i=id-First;if(i<0||i>3||!IsWindowEnabled(buttons[i]))return;
        if(mode==Mode::Tests){
            if(i<2){Json params=Json::object();if(i==1)params["tests"]=Json::array({row.at("path")});results=Json::object();host.request("test.run",params);started({{"status","running"}});}
            else if(i==2)host.request("test.cancel",Json::object());else host.open(row.at("path").get<std::string>());return;
        }
        if(mode==Mode::Performance){if(i<2)started(host.request("performance.run",i==1?Json{{"camera","recorded"}}:Json::object()));else if(i==2)host.request("performance.cancel",Json::object());else refresh();return;}
        if(mode==Mode::Publish){
            if(i==0){Json made=host.request("project.publish",{{"action",row.at("action")},{"pack",row.value("pack",std::string())}});if(made.value("status",std::string())=="running")started(std::move(made));else refresh();}
            else if(i==1)host.open(publish.at("settings").get<std::string>());else if(i==2)refresh();
            else{auto folder=host.root/std::filesystem::u8path(row.value("folder",std::string("Builds")));if(!std::filesystem::is_directory(folder))folder=host.root/L"Builds";std::filesystem::create_directories(folder);ShellExecuteW(frame,L"open",folder.c_str(),nullptr,nullptr,SW_SHOWNORMAL);}
            return;
        }
        if(i==3){const auto folder=host.root/(mode==Mode::Plugins?L"Plugins":L"EditorScripts");std::filesystem::create_directories(folder);ShellExecuteW(frame,L"open",folder.c_str(),nullptr,nullptr,SW_SHOWNORMAL);return;}
        if(i==2){refresh();if(mode==Mode::Plugins&&host.changed)host.changed();return;}
        if(mode==Mode::Plugins){if(i==1){trust(row.at("name").get<std::string>(),row,row.value("trusted",false));return;}
            host.request("plugin.setEnabled",{{"name",row.at("name")},{"enabled",!row.value("enabled",false)}});refresh();if(host.changed)host.changed();return;}
        if(i==1){trust("EditorScripts",scripts,scripts.value("state",std::string())=="ready");return;}
        if(running){job=host.request("script.cancel",Json::object());poll();return;}
        started(host.request("script.start",{{"script",row.at("id")}}));
    }
};
