#pragma once
// Video files for the game player, decoded by Windows Media Foundation on one thread per clip. The game script owns the
// clock: it names the time to show, this side keeps a few frames decoded ahead and hands pictures straight to the
// renderer. The clip's sound is returned as PCM ranges, so it plays through the game's own mixer.
// ponytail: software decode to RGBA. A D3D device manager (hardware decode, NV12 sampling) is the upgrade for 4K clips.
#include <windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <mferror.h>
#include <algorithm>
#include <atomic>
#include <cmath>
#include <condition_variable>
#include <cstring>
#include <deque>
#include <functional>
#include <memory>
#include <mutex>
#include <stdexcept>
#include <string>
#include <thread>
#include <unordered_map>
#include <vector>
#include <nlohmann/json.hpp>
#include "SceneRenderBridge.hpp"

namespace native_video {
template<class T> struct Com {
    T* p=nullptr;Com()=default;Com(const Com&)=delete;Com& operator=(const Com&)=delete;~Com(){reset();}
    void reset(){if(p){p->Release();p=nullptr;}}T** operator&(){reset();return &p;}T* operator->()const{return p;}explicit operator bool()const{return p!=nullptr;}
};
// Loaded on first use: Windows N editions have no Media Foundation and must still start the game.
struct Foundation {
    decltype(&::MFStartup) startup=nullptr;decltype(&::MFCreateAttributes) attributes=nullptr;decltype(&::MFCreateMediaType) mediaType=nullptr;
    HRESULT (WINAPI* byteStream)(IStream*,IMFByteStream**)=nullptr;/* not in the MinGW headers */ decltype(&::MFCreateSourceReaderFromByteStream) reader=nullptr;
    static const Foundation& get(){
        static const Foundation api=[]{
            Foundation f;const auto platform=LoadLibraryExW(L"mfplat.dll",nullptr,LOAD_LIBRARY_SEARCH_SYSTEM32),read=LoadLibraryExW(L"mfreadwrite.dll",nullptr,LOAD_LIBRARY_SEARCH_SYSTEM32);
            const auto load=[](HMODULE module,const char* name,auto& to){if(module)to=reinterpret_cast<std::decay_t<decltype(to)>>(reinterpret_cast<void*>(GetProcAddress(module,name)));};
            load(platform,"MFStartup",f.startup);load(platform,"MFCreateAttributes",f.attributes);load(platform,"MFCreateMediaType",f.mediaType);
            load(platform,"MFCreateMFByteStreamOnStream",f.byteStream);load(read,"MFCreateSourceReaderFromByteStream",f.reader);
            if(!f.startup||!f.attributes||!f.mediaType||!f.byteStream||!f.reader||FAILED(f.startup(MF_VERSION,MFSTARTUP_LITE)))f.startup=nullptr;
            return f;
        }();
        if(!api.startup)throw std::runtime_error(u8"영상 재생에 필요한 Windows 미디어 기능이 없어요. Windows 설정의 선택적 기능에서 미디어 기능 팩을 설치하세요.");
        return api;
    }
};
inline void check(HRESULT result,const char* step){
    if(SUCCEEDED(result))return;
    char code[48];std::snprintf(code,sizeof(code)," (%s 0x%08lX)",step,static_cast<unsigned long>(result));
    if(result==MF_E_UNSUPPORTED_BYTESTREAM_TYPE||result==MF_E_TOPO_CODEC_NOT_FOUND||result==MF_E_INVALIDMEDIATYPE||result==MF_E_UNSUPPORTED_FORMAT||result==MF_E_INVALIDSTREAMNUMBER)
        throw std::runtime_error(std::string(u8"이 PC의 Windows가 이 영상 형식을 해독하지 못해요. H.264 영상과 AAC 소리의 MP4로 바꿔 넣으세요.")+code);
    throw std::runtime_error(std::string(u8"영상 파일을 읽지 못했어요. 파일이 손상되지 않았는지 확인하세요.")+code);
}
// Read-only part of a file: a loose project asset, or an entry stored inside the packaged game data.
class RangeStream final:public IStream {
    std::atomic<ULONG> references{1};HANDLE file=INVALID_HANDLE_VALUE;std::uint64_t start=0,size=0,position=0;std::mutex mutex;
    ~RangeStream(){if(file!=INVALID_HANDLE_VALUE)CloseHandle(file);}
public:
    RangeStream(const std::wstring& path,std::uint64_t offset,std::uint64_t length):start(offset),size(length){
        file=CreateFileW(path.c_str(),GENERIC_READ,FILE_SHARE_READ|FILE_SHARE_WRITE|FILE_SHARE_DELETE,nullptr,OPEN_EXISTING,FILE_ATTRIBUTE_NORMAL,nullptr);
        LARGE_INTEGER total{};if(file==INVALID_HANDLE_VALUE||!GetFileSizeEx(file,&total)||start>std::uint64_t(total.QuadPart)||size>std::uint64_t(total.QuadPart)-start){if(file!=INVALID_HANDLE_VALUE)CloseHandle(file);file=INVALID_HANDLE_VALUE;throw std::runtime_error(u8"영상 파일을 열지 못했어요.");}
    }
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id,void** out)override{if(!out)return E_POINTER;if(id==__uuidof(IUnknown)||id==__uuidof(ISequentialStream)||id==__uuidof(IStream)){*out=static_cast<IStream*>(this);AddRef();return S_OK;}*out=nullptr;return E_NOINTERFACE;}
    ULONG STDMETHODCALLTYPE AddRef()override{return ++references;}
    ULONG STDMETHODCALLTYPE Release()override{const auto left=--references;if(!left)delete this;return left;}
    HRESULT STDMETHODCALLTYPE Read(void* to,ULONG count,ULONG* read)override{
        std::lock_guard<std::mutex> lock(mutex);const auto want=DWORD(std::min<std::uint64_t>(count,size-position));DWORD got=0;
        if(want){OVERLAPPED at{};const auto offset=start+position;at.Offset=DWORD(offset);at.OffsetHigh=DWORD(offset>>32);if(!ReadFile(file,to,want,&got,&at)&&GetLastError()!=ERROR_HANDLE_EOF)return STG_E_READFAULT;}
        position+=got;if(read)*read=got;return got==count?S_OK:S_FALSE;
    }
    HRESULT STDMETHODCALLTYPE Seek(LARGE_INTEGER move,DWORD origin,ULARGE_INTEGER* now)override{
        std::lock_guard<std::mutex> lock(mutex);const auto base=origin==STREAM_SEEK_SET?0:origin==STREAM_SEEK_CUR?std::int64_t(position):std::int64_t(size),next=base+move.QuadPart;
        if(next<0)return STG_E_INVALIDFUNCTION;position=std::min<std::uint64_t>(next,size);if(now)now->QuadPart=position;return S_OK;
    }
    HRESULT STDMETHODCALLTYPE Stat(STATSTG* out,DWORD)override{if(!out)return STG_E_INVALIDPOINTER;*out={};out->type=STGTY_STREAM;out->cbSize.QuadPart=size;out->grfMode=STGM_READ;return S_OK;}
    HRESULT STDMETHODCALLTYPE Write(const void*,ULONG,ULONG*)override{return STG_E_ACCESSDENIED;}
    HRESULT STDMETHODCALLTYPE SetSize(ULARGE_INTEGER)override{return STG_E_ACCESSDENIED;}
    HRESULT STDMETHODCALLTYPE CopyTo(IStream*,ULARGE_INTEGER,ULARGE_INTEGER*,ULARGE_INTEGER*)override{return E_NOTIMPL;}
    HRESULT STDMETHODCALLTYPE Commit(DWORD)override{return S_OK;}
    HRESULT STDMETHODCALLTYPE Revert()override{return E_NOTIMPL;}
    HRESULT STDMETHODCALLTYPE LockRegion(ULARGE_INTEGER,ULARGE_INTEGER,DWORD)override{return E_NOTIMPL;}
    HRESULT STDMETHODCALLTYPE UnlockRegion(ULARGE_INTEGER,ULARGE_INTEGER,DWORD)override{return E_NOTIMPL;}
    HRESULT STDMETHODCALLTYPE Clone(IStream**)override{return E_NOTIMPL;}
};

class Clip {
public:
    using Json=nlohmann::json;using Reply=std::function<void(bool,Json)>;
private:
    using Frame=NativeVideoFrame;
    struct Sound {std::uint64_t cursor=0;std::uint32_t count=0;Reply reply;};
    std::wstring path,name;std::uint64_t offset=0,length=0;Reply opened;
    mutable std::mutex mutex;std::condition_variable wake;std::thread worker;
    bool closing=false,seek=false,ended=false;double wanted=0,lastDecoded=-1,length100=0;std::string failure;
    std::deque<std::shared_ptr<Frame>> queue;std::deque<Sound> sounds;std::shared_ptr<const Frame> shown;
    std::uint64_t serial=0,decoded=0,displayed=0,dropped=0,seeks=0;
    // Worker thread only.
    Com<IMFSourceReader> video,audio;UINT32 width=0,height=0,offsetX=0,offsetY=0,rate=0,channels=0;LONG stride=0;
    std::vector<std::int16_t> pcm;std::int64_t pcmStart=0;bool pcmReady=false;

    void open(Com<IMFSourceReader>& reader,bool picture){
        const auto& mf=Foundation::get();Com<IMFByteStream> bytes;Com<IStream> file;file.p=new RangeStream(path,offset,length);
        check(mf.byteStream(file.p,&bytes),"stream");
        Com<IMFAttributes> about;if(SUCCEEDED(bytes->QueryInterface(__uuidof(IMFAttributes),reinterpret_cast<void**>(&about))))about->SetString(MF_BYTESTREAM_ORIGIN_NAME,name.c_str());
        Com<IMFAttributes> options;check(mf.attributes(&options,1),"options");if(picture)options->SetUINT32(MF_SOURCE_READER_ENABLE_VIDEO_PROCESSING,TRUE);
        check(mf.reader(bytes.p,options.p,&reader),"open");reader->SetStreamSelection(DWORD(MF_SOURCE_READER_ALL_STREAMS),FALSE);
    }
    void pictureType(){
        Com<IMFMediaType> type;check(video->GetCurrentMediaType(DWORD(MF_SOURCE_READER_FIRST_VIDEO_STREAM),&type),"type");
        UINT64 size=0;check(type->GetUINT64(MF_MT_FRAME_SIZE,&size),"size");width=UINT32(size>>32);height=UINT32(size);offsetX=offsetY=0;
        // Coded sizes are multiples of 16 (1088 rows for 1080p); show only the picture.
        MFVideoArea area{};if(SUCCEEDED(type->GetBlob(MF_MT_MINIMUM_DISPLAY_APERTURE,reinterpret_cast<UINT8*>(&area),sizeof(area),nullptr))&&area.Area.cx>0&&area.Area.cy>0&&UINT32(area.OffsetX.value+area.Area.cx)<=width&&UINT32(area.OffsetY.value+area.Area.cy)<=height){offsetX=area.OffsetX.value;offsetY=area.OffsetY.value;stride=0;codedHeight=height;codedWidth=width;width=area.Area.cx;height=area.Area.cy;}
        else{codedWidth=width;codedHeight=height;}
        UINT32 value=0;stride=SUCCEEDED(type->GetUINT32(MF_MT_DEFAULT_STRIDE,&value))?LONG(value):LONG(codedWidth*4);
        if(!width||!height||width>7680||height>7680)throw std::runtime_error(u8"영상 크기를 확인하세요. 한 변은 7680픽셀까지예요.");
    }
    UINT32 codedWidth=0,codedHeight=0;
    Json start(){
        open(video,true);const auto& mf=Foundation::get();
        Com<IMFMediaType> native;if(FAILED(video->GetNativeMediaType(DWORD(MF_SOURCE_READER_FIRST_VIDEO_STREAM),0,&native)))throw std::runtime_error(u8"파일에 영상 트랙이 없어요. 영상이 들어 있는 MP4를 넣으세요.");
        GUID codec{};native->GetGUID(MF_MT_SUBTYPE,&codec);
        Com<IMFMediaType> type;check(mf.mediaType(&type),"type");type->SetGUID(MF_MT_MAJOR_TYPE,MFMediaType_Video);type->SetGUID(MF_MT_SUBTYPE,MFVideoFormat_RGB32);
        check(video->SetCurrentMediaType(DWORD(MF_SOURCE_READER_FIRST_VIDEO_STREAM),nullptr,type.p),"video codec");check(video->SetStreamSelection(DWORD(MF_SOURCE_READER_FIRST_VIDEO_STREAM),TRUE),"video");pictureType();
        PROPVARIANT value;PropVariantInit(&value);if(SUCCEEDED(video->GetPresentationAttribute(DWORD(MF_SOURCE_READER_MEDIASOURCE),MF_PD_DURATION,&value))&&value.vt==VT_UI8)length100=double(value.uhVal.QuadPart)/1e7;PropVariantClear(&value);
        if(!(length100>0))throw std::runtime_error(u8"영상 길이를 확인하지 못했어요. 파일을 다시 내보내세요.");
        std::string soundError;
        try{
            open(audio,false);Com<IMFMediaType> track;
            if(FAILED(audio->GetNativeMediaType(DWORD(MF_SOURCE_READER_FIRST_AUDIO_STREAM),0,&track)))audio.reset();
            else{
                Com<IMFMediaType> pcmType;check(mf.mediaType(&pcmType),"type");pcmType->SetGUID(MF_MT_MAJOR_TYPE,MFMediaType_Audio);pcmType->SetGUID(MF_MT_SUBTYPE,MFAudioFormat_PCM);pcmType->SetUINT32(MF_MT_AUDIO_BITS_PER_SAMPLE,16);
                check(audio->SetCurrentMediaType(DWORD(MF_SOURCE_READER_FIRST_AUDIO_STREAM),nullptr,pcmType.p),"audio codec");check(audio->SetStreamSelection(DWORD(MF_SOURCE_READER_FIRST_AUDIO_STREAM),TRUE),"audio");
                Com<IMFMediaType> current;check(audio->GetCurrentMediaType(DWORD(MF_SOURCE_READER_FIRST_AUDIO_STREAM),&current),"audio");current->GetUINT32(MF_MT_AUDIO_SAMPLES_PER_SECOND,&rate);current->GetUINT32(MF_MT_AUDIO_NUM_CHANNELS,&channels);
                if(rate<8000||rate>192000||channels<1||channels>8)throw std::runtime_error(u8"영상 소리 형식을 확인하세요.");
            }
        }catch(const std::exception& error){audio.reset();soundError=error.what();}
        char fourcc[5]{};std::memcpy(fourcc,&codec.Data1,4);for(auto& c:fourcc)if(c&&(c<32||c>126))c='?';
        Json info={{"width",width},{"height",height},{"duration",length100},{"codec",fourcc},{"audio",nullptr}};
        if(audio)info["audio"]={{"rate",rate},{"channels",channels},{"frames",std::uint64_t(std::llround(length100*rate))}};
        if(!soundError.empty())info["audioError"]=soundError;
        return info;
    }
    static void position(IMFSourceReader* reader,double seconds){PROPVARIANT at;PropVariantInit(&at);at.vt=VT_I8;at.hVal.QuadPart=std::llround(std::max(0.,seconds)*1e7);check(reader->SetCurrentPosition(GUID_NULL,at),"seek");}
    std::shared_ptr<Frame> picture(IMFSample* sample){
        Com<IMFMediaBuffer> buffer;DWORD buffers=0;sample->GetBufferCount(&buffers);check(buffers==1?sample->GetBufferByIndex(0,&buffer):sample->ConvertToContiguousBuffer(&buffer),"frame");
        auto frame=std::make_shared<Frame>();frame->width=width;frame->height=height;frame->rgba.resize(std::size_t(width)*height*4);
        const auto copy=[&](const BYTE* top,LONG pitch){for(UINT32 y=0;y<height;y++){const auto* from=top+std::ptrdiff_t(pitch)*std::ptrdiff_t(y+offsetY)+std::size_t(offsetX)*4;auto* to=frame->rgba.data()+std::size_t(y)*width*4;for(UINT32 x=0;x<width;x++){std::uint32_t v;std::memcpy(&v,from+x*4,4);v=0xff000000u|(v&0xff00u)|((v&0xffu)<<16)|((v>>16)&0xffu);std::memcpy(to+x*4,&v,4);}}};
        Com<IMF2DBuffer> image;BYTE* data=nullptr;LONG pitch=0;
        if(SUCCEEDED(buffer->QueryInterface(__uuidof(IMF2DBuffer),reinterpret_cast<void**>(&image)))&&SUCCEEDED(image->Lock2D(&data,&pitch))){copy(data,pitch);image->Unlock2D();return frame;}
        DWORD size=0;check(buffer->Lock(&data,nullptr,&size),"frame");const auto row=std::size_t(std::abs(stride));
        if(row<std::size_t(codedWidth)*4||size<row*codedHeight){buffer->Unlock();throw std::runtime_error(u8"영상 프레임 크기를 확인하세요.");}
        copy(stride<0?data+row*(codedHeight-1):data,stride);buffer->Unlock();return frame;
    }
    void decode(std::unique_lock<std::mutex>& lock){
        const bool jump=seek;const double target=wanted;seek=false;if(jump){queue.clear();ended=false;lastDecoded=-1;}lock.unlock();
        std::shared_ptr<Frame> frame;bool finish=false;double time=0;
        if(jump)position(video.p,target);
        for(;;){
            DWORD flags=0;LONGLONG stamp=0;Com<IMFSample> sample;check(video->ReadSample(DWORD(MF_SOURCE_READER_FIRST_VIDEO_STREAM),0,nullptr,&flags,&stamp,&sample),"decode");
            if(flags&MF_SOURCE_READERF_CURRENTMEDIATYPECHANGED)pictureType();
            if(flags&MF_SOURCE_READERF_ENDOFSTREAM){finish=true;break;}
            if(!sample)continue;
            LONGLONG lasts=0;sample->GetSampleDuration(&lasts);time=double(stamp)/1e7;
            // A seek lands on the key frame before the target; skip up to the picture that covers it.
            if(jump&&time+std::max(.001,double(lasts)/1e7)<=target&&time+.5<length100){lock.lock();const bool stop=closing||seek;lock.unlock();if(stop)return lock.lock();continue;}
            frame=picture(sample.p);frame->time=time;break;
        }
        lock.lock();if(finish)ended=true;if(frame&&!seek){frame->serial=++serial;++decoded;lastDecoded=time;queue.push_back(std::move(frame));}
    }
    Json sound(std::uint64_t cursor,std::uint32_t count){
        if(!audio)throw std::runtime_error(u8"영상에 소리 트랙이 없어요.");if(!count||count>rate*2)throw std::runtime_error(u8"영상 소리 요청 길이를 확인하세요.");
        const auto want=std::int64_t(cursor),end=want+count;auto held=std::int64_t(pcm.size()/channels);
        if(!pcmReady||want<pcmStart||want>pcmStart+held+std::int64_t(rate)){position(audio.p,double(cursor)/rate-.1);pcm.clear();held=0;pcmReady=false;}
        while(!pcmReady||pcmStart+held<end){
            DWORD flags=0;LONGLONG stamp=0;Com<IMFSample> sample;check(audio->ReadSample(DWORD(MF_SOURCE_READER_FIRST_AUDIO_STREAM),0,nullptr,&flags,&stamp,&sample),"audio");
            if(flags&MF_SOURCE_READERF_ENDOFSTREAM)break;if(!sample)continue;
            Com<IMFMediaBuffer> buffer;check(sample->ConvertToContiguousBuffer(&buffer),"audio");BYTE* data=nullptr;DWORD size=0;check(buffer->Lock(&data,nullptr,&size),"audio");
            if(!pcmReady){pcmStart=std::llround(double(stamp)/1e7*rate);pcmReady=true;}
            const auto at=pcm.size();pcm.resize(at+size/2);std::memcpy(pcm.data()+at,data,(size/2)*2);buffer->Unlock();held=std::int64_t(pcm.size()/channels);
            // Drop what the game has already played.
            const auto old=std::min(held,want-pcmStart);if(old>std::int64_t(rate)){pcm.erase(pcm.begin(),pcm.begin()+old*channels);pcmStart+=old;held-=old;}
        }
        std::vector<std::int16_t> out(std::size_t(count)*channels);
        if(pcmReady){const auto from=std::max(want,pcmStart),to=std::min(end,pcmStart+held);if(to>from)std::copy_n(pcm.begin()+(from-pcmStart)*channels,(to-from)*channels,out.begin()+(from-want)*channels);
            const auto old=std::min(held,end-pcmStart);if(old>0){pcm.erase(pcm.begin(),pcm.begin()+old*channels);pcmStart+=old;}}
        return {{"pcm",encode(reinterpret_cast<const unsigned char*>(out.data()),out.size()*2)}};
    }
    static std::string encode(const unsigned char* data,std::size_t size){
        static constexpr char set[]="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";std::string out;out.reserve((size+2)/3*4);
        for(std::size_t i=0;i<size;i+=3){const std::uint32_t v=std::uint32_t(data[i])<<16|(i+1<size?std::uint32_t(data[i+1])<<8:0)|(i+2<size?data[i+2]:0);out+=set[v>>18];out+=set[(v>>12)&63];out+=i+1<size?set[(v>>6)&63]:'=';out+=i+2<size?set[v&63]:'=';}
        return out;
    }
    void run(){
        CoInitializeEx(nullptr,COINIT_MULTITHREADED);bool ready=false;
        try{auto info=start();ready=true;opened(true,std::move(info));}catch(const std::exception& error){{std::lock_guard<std::mutex> lock(mutex);failure=error.what();}opened(false,error.what());}
        std::unique_lock<std::mutex> lock(mutex);
        while(!closing){
            if(!sounds.empty()){auto job=std::move(sounds.front());sounds.pop_front();lock.unlock();try{if(!ready)throw std::runtime_error(u8"영상이 열려 있지 않아요.");job.reply(true,sound(job.cursor,job.count));}catch(const std::exception& error){job.reply(false,error.what());}lock.lock();continue;}
            if(ready&&failure.empty()&&(seek||!ended&&queue.size()<3)){try{decode(lock);}catch(const std::exception& error){if(!lock.owns_lock())lock.lock();failure=error.what();}continue;}
            wake.wait(lock);
        }
        lock.unlock();video.reset();audio.reset();CoUninitialize();
    }
public:
    Clip(std::wstring file,std::wstring title,std::uint64_t start,std::uint64_t size,Reply reply):path(std::move(file)),name(std::move(title)),offset(start),length(size),opened(std::move(reply)){worker=std::thread([this]{run();});}
    ~Clip(){{std::lock_guard<std::mutex> lock(mutex);closing=true;}wake.notify_all();if(worker.joinable())worker.join();}
    void requestSound(std::uint64_t cursor,std::uint32_t count,Reply reply){{std::lock_guard<std::mutex> lock(mutex);sounds.push_back({cursor,count,std::move(reply)});}wake.notify_all();}
    // Moves to `time` and returns what is on screen for it.
    Json advance(double time){
        if(!std::isfinite(time)||time<0)throw std::runtime_error("Video time invalid");
        std::lock_guard<std::mutex> lock(mutex);
        if(time<wanted-.001||time>std::max(wanted,lastDecoded)+1){seek=true;ended=false;queue.clear();++seeks;}
        wanted=time;
        while(!seek&&queue.size()>1&&queue[1]->time<=time+.001){if(queue.front()!=shown)++dropped;queue.pop_front();}
        if(!seek&&!queue.empty()&&queue.front()!=shown&&(!shown||queue.front()->time<=time+.001||queue.front()->time<shown->time)){shown=queue.front();++displayed;}
        // The last picture has been handed over: free its slot so decoding continues.
        if(!queue.empty()&&queue.front()==shown&&queue.size()>=3)queue.pop_front();
        wake.notify_all();
        Json state={{"time",time},{"frameTime",shown?Json(shown->time):Json(nullptr)},{"decoded",decoded},{"displayed",displayed},{"dropped",dropped},{"seeks",seeks},{"ended",ended&&queue.size()<=1}};
        if(!failure.empty())state["error"]=failure;return state;
    }
    std::shared_ptr<const Frame> frame()const{std::lock_guard<std::mutex> lock(mutex);return shown;}
};
}

// Clips by id, their screen layers, and replies that finish on a decoding thread.
class NativeVideos final:public NativeVideoSource {
    using Json=nlohmann::json;struct Reply {std::uint64_t id=0;bool ok=false;Json value;};
    std::unordered_map<std::string,std::unique_ptr<native_video::Clip>> clips;std::mutex mutex;std::vector<Reply> replies;
public:
    std::function<void()> notify;
    std::shared_ptr<const NativeVideoFrame> frame(const std::string& id)const override{const auto found=clips.find(id);return found==clips.end()?nullptr:found->second->frame();}
    // Returns false when the answer comes later through takeReplies.
    bool command(const Json& data,std::uint64_t request,bool layersSupported,Json& value){
        const auto action=data.at("action").get<std::string>();value={{"ok",true}};
        if(action=="layers"){
            layers.clear();for(const auto& row:data.at("layers")){Layer layer;layer.video=row.at("id").get<std::string>();layer.rect=row.at("rect").get<std::array<float,4>>();layer.fit=row.value("fit",std::string("contain"));layer.above=row.value("above",false);for(const auto v:layer.rect)if(!std::isfinite(v))throw std::runtime_error("Video layer rectangle invalid");layers.push_back(std::move(layer));}
            value["supported"]=layersSupported;return true;
        }
        const auto id=data.at("id").get<std::string>();
        if(action=="close"){clips.erase(id);layers.erase(std::remove_if(layers.begin(),layers.end(),[&](const auto& layer){return layer.video==id;}),layers.end());return true;}
        const auto reply=[this,request](bool ok,Json result){{std::lock_guard<std::mutex> lock(mutex);replies.push_back({request,ok,std::move(result)});}if(notify)notify();};
        if(action=="open"){
            const auto wide=[](const std::string& s){std::wstring out(MultiByteToWideChar(CP_UTF8,0,s.data(),int(s.size()),nullptr,0),0);MultiByteToWideChar(CP_UTF8,0,s.data(),int(s.size()),out.data(),int(out.size()));return out;};
            if(clips.count(id))throw std::runtime_error("Video id already open");
            clips.emplace(id,std::make_unique<native_video::Clip>(wide(data.at("file").get<std::string>()),wide(data.at("name").get<std::string>()),data.at("offset").get<std::uint64_t>(),data.at("length").get<std::uint64_t>(),reply));return false;
        }
        const auto found=clips.find(id);if(found==clips.end())throw std::runtime_error(u8"영상이 이미 닫혔어요.");
        if(action=="frame"){value=found->second->advance(data.at("time").get<double>());return true;}
        if(action=="audio"){found->second->requestSound(data.at("cursor").get<std::uint64_t>(),data.at("count").get<std::uint32_t>(),reply);return false;}
        throw std::runtime_error("Unknown video action");
    }
    std::vector<Json> takeReplies(){
        std::vector<Reply> list;{std::lock_guard<std::mutex> lock(mutex);list.swap(replies);}std::vector<Json> out;
        for(auto& row:list){Json packet={{"channel","hb.platform"},{"id",row.id},{"ok",row.ok}};packet[row.ok?"value":"error"]=std::move(row.value);out.push_back(std::move(packet));}
        return out;
    }
    std::size_t count()const{return clips.size();}
    void clear(){layers.clear();clips.clear();}
};
