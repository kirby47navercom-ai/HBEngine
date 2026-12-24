#pragma once
// Timestamp pairs of named passes inside a frame. Results arrive when the frame slot is recorded again (no waiting).
#include "D3D12Direct.hpp"
#if defined(_WIN32) && !defined(HB_COMPUTE_UNAVAILABLE)
#include <map>
#include <string>
namespace hb::gpu::d3d12 {
class PassTimers {
    static constexpr UINT Passes=24;
    Device& gpu;Com<ID3D12QueryHeap> heap;Buffer readback;std::array<std::vector<std::string>,FrameCount> names;std::uint64_t recording=0;std::map<std::string,double> results;
public:
    explicit PassTimers(Device& device):gpu(device){}
    const std::map<std::string,double>& milliseconds()const{return results;}
    void clear(const std::string& name){results.erase(name);}
    template<class Work> void measure(const char* name,Work work){
        const UINT slot=gpu.frameIndex(),bytes=Passes*16;
        if(!heap.p){D3D12_QUERY_HEAP_DESC q{};q.Type=D3D12_QUERY_HEAP_TYPE_TIMESTAMP;q.Count=2*Passes*FrameCount;check(gpu.device->CreateQueryHeap(&q,__uuidof(ID3D12QueryHeap),reinterpret_cast<void**>(&heap.p)),"Direct3D12 pass timers");
            D3D12_RESOURCE_DESC d{};d.Dimension=D3D12_RESOURCE_DIMENSION_BUFFER;d.Width=bytes*FrameCount;d.Height=1;d.DepthOrArraySize=1;d.MipLevels=1;d.SampleDesc.Count=1;d.Layout=D3D12_TEXTURE_LAYOUT_ROW_MAJOR;readback.value=gpu.committed(D3D12_HEAP_TYPE_READBACK,d,D3D12_RESOURCE_STATE_COPY_DEST,nullptr,"Direct3D12 pass timer readback");}
        if(recording!=gpu.ticket()){recording=gpu.ticket();auto& old=names[slot];
            if(!old.empty()){std::uint64_t* ticks=nullptr,frequency=0;const D3D12_RANGE range{slot*bytes,slot*bytes+old.size()*16},none{0,0};check(readback.value->Map(0,&range,reinterpret_cast<void**>(&ticks)),"Direct3D12 pass timer map");ticks+=slot*Passes*2;
                if(SUCCEEDED(gpu.queue->GetTimestampFrequency(&frequency))&&frequency){std::map<std::string,double> sums;for(std::size_t i=0;i<old.size();i++)if(ticks[i*2+1]>=ticks[i*2])sums[old[i]]+=double(ticks[i*2+1]-ticks[i*2])*1000/double(frequency);for(const auto& s:sums)results[s.first]=s.second;}
                readback.value->Unmap(0,&none);old.clear();}}
        const UINT index=UINT(names[slot].size());if(index>=Passes){work();return;}names[slot].push_back(name);const UINT query=(slot*Passes+index)*2;
        gpu.list->EndQuery(heap.p,D3D12_QUERY_TYPE_TIMESTAMP,query);work();gpu.list->EndQuery(heap.p,D3D12_QUERY_TYPE_TIMESTAMP,query+1);gpu.list->ResolveQueryData(heap.p,D3D12_QUERY_TYPE_TIMESTAMP,query,2,readback.get(),std::uint64_t(query)*8);
    }
};
// The whole frame cut into named stages: every stage lasts until the next mark, so the stages of a frame add up to its GPU time.
class StageTimers {
    static constexpr UINT Marks=48;
    Device& gpu;Com<ID3D12QueryHeap> heap;Buffer readback;std::array<std::vector<const char*>,FrameCount> names;std::map<std::string,double> results;bool open=false;UINT started=0;
    // A picture read back in the middle of a frame moves on to the next slot; that frame is not measured.
    bool recording(){if(open&&gpu.frameIndex()!=started){names[started].clear();open=false;}return open;}
public:
    explicit StageTimers(Device& device):gpu(device){}
    const std::map<std::string,double>& milliseconds()const{return results;}
    // First mark of a recorded frame: reads what the reused slot measured.
    void begin(const char* name){
        const UINT slot=gpu.frameIndex(),bytes=Marks*8;
        if(!heap.p){D3D12_QUERY_HEAP_DESC q{};q.Type=D3D12_QUERY_HEAP_TYPE_TIMESTAMP;q.Count=Marks*FrameCount;check(gpu.device->CreateQueryHeap(&q,__uuidof(ID3D12QueryHeap),reinterpret_cast<void**>(&heap.p)),"Direct3D12 stage timers");
            D3D12_RESOURCE_DESC d{};d.Dimension=D3D12_RESOURCE_DIMENSION_BUFFER;d.Width=bytes*FrameCount;d.Height=1;d.DepthOrArraySize=1;d.MipLevels=1;d.SampleDesc.Count=1;d.Layout=D3D12_TEXTURE_LAYOUT_ROW_MAJOR;readback.value=gpu.committed(D3D12_HEAP_TYPE_READBACK,d,D3D12_RESOURCE_STATE_COPY_DEST,nullptr,"Direct3D12 stage timer readback");}
        auto& old=names[slot];
        if(old.size()>1&&!old.back()){std::uint64_t* ticks=nullptr,frequency=0;const D3D12_RANGE range{slot*bytes,slot*bytes+old.size()*8},none{0,0};check(readback.value->Map(0,&range,reinterpret_cast<void**>(&ticks)),"Direct3D12 stage timer map");ticks+=slot*Marks;
            if(SUCCEEDED(gpu.queue->GetTimestampFrequency(&frequency))&&frequency){results.clear();for(std::size_t i=0;i+1<old.size();i++)if(ticks[i+1]>=ticks[i])results[old[i]]+=double(ticks[i+1]-ticks[i])*1000/double(frequency);}
            readback.value->Unmap(0,&none);}
        old.clear();open=true;started=slot;mark(name);
    }
    void mark(const char* name){auto& list=names[gpu.frameIndex()];if(!recording()||(!list.empty()&&list.back()==name)||list.size()>=Marks-1)return;gpu.list->EndQuery(heap.p,D3D12_QUERY_TYPE_TIMESTAMP,gpu.frameIndex()*Marks+UINT(list.size()));list.push_back(name);}
    void end(){if(!recording())return;const UINT slot=gpu.frameIndex();auto& list=names[slot];gpu.list->EndQuery(heap.p,D3D12_QUERY_TYPE_TIMESTAMP,slot*Marks+UINT(list.size()));list.push_back(nullptr);gpu.list->ResolveQueryData(heap.p,D3D12_QUERY_TYPE_TIMESTAMP,slot*Marks,UINT(list.size()),readback.get(),std::uint64_t(slot)*Marks*8);open=false;}
};
}
#endif
