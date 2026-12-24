#pragma once
// GPU side of visual effect graphs (prototype/vfx-graph.js): buffers, simulation dispatches, draws, light and state readback.
// What a particle does is HLSL from the script; this class never changes with the graph. Only the direct Direct3D 12
// renderer uses it. Nothing is allocated until the first effect command arrives.
#include <HBEngine/SceneRenderD3D12.hpp>
#include <nlohmann/json.hpp>
#include <cmath>
#include <deque>
#include <map>

class VisualEffects {
    using Json=nlohmann::json;using Device=hb::gpu::d3d12::Device;using Buffer=hb::gpu::d3d12::Buffer;template<class T> using Com=hb::gpu::detail::Com<T>;
    using Queue=hb::gpu::detail::ShaderPreparationQueue;using Target=hb::gpu::d3d12::SceneMeshRenderer::EffectTarget;using Matrix=hb::gpu::Matrix;using Light=hb::gpu::SceneLight;
    static constexpr UINT particleBytes=112,eventBytes=48,eventLimit=1024,counterBytes=128,lightLimit=8,queriesPerFrame=128;static constexpr std::size_t replayLimit=1800,replayPerFrame=240;
    static constexpr auto writable=D3D12_RESOURCE_STATE_UNORDERED_ACCESS;static constexpr auto readable=D3D12_RESOURCE_STATE_NON_PIXEL_SHADER_RESOURCE|D3D12_RESOURCE_STATE_PIXEL_SHADER_RESOURCE;
    struct Shader {std::shared_ptr<Queue::Job> job;std::string source,entry,target;};
    struct Output {std::string type,blend;bool sort=false,soft=false;Shader vs,ps;std::array<Com<ID3D12PipelineState>,4> pipelines;Buffer vertices,indices;UINT corners=6;};
    struct Emitter {
        UINT capacity=0,parent=UINT_MAX,parentSlot=2,perEvent=0,seed=0,lightCount=0,lightEvery=1,surfaceCount=0;bool reports=false;
        std::array<Shader,3> shaders;std::array<Com<ID3D12PipelineState>,3> kernels;std::vector<Output> outputs;std::vector<float> values;
        Buffer particles,counters,alive,events,lights,arguments,order,keys,surface;UINT living=0;
    };
    struct Step {std::vector<float> values;std::vector<std::array<UINT,2>> spawn;std::vector<std::vector<Matrix>> bones;};
    struct Effect {
        std::vector<Emitter> emitters;std::deque<Step> waiting;std::string error;bool ready=false;std::array<float,6> bounds{};bool bounded=false;UINT alive=0;std::uint64_t reads=0;
        double simulateMs=0,drawMs=0;std::vector<Light> lights;
    };
    struct Snapshot {std::uint64_t ticket=0;Buffer buffer;UINT64 bytes=0;struct Row {std::string effect;UINT emitter,lights;UINT64 offset;};std::vector<Row> rows;struct Span {std::string effect;bool draw;UINT query;};std::vector<Span> spans;};
    struct StepConstants {Matrix world,move,lastView,lastInverse;std::array<float,4> from,to,wind;std::array<UINT,4> spawn,info;std::array<float,4> depthSize;std::array<UINT,4> extra;};
    struct ViewConstants {Matrix viewProjection,inverse;std::array<float,4> eye,right,up,forward,target,ambient;std::array<std::array<float,4>,2> lightDirection,lightColor;std::array<UINT,4> counts;std::array<float,4> clock,fog,fogRange;};

    std::map<std::string,Effect> effects;Com<ID3D12RootSignature> simulateRoot,drawRoot;Com<ID3D12CommandSignature> dispatchArguments,drawArguments;
    std::array<Shader,2> sortShaders;std::array<Com<ID3D12PipelineState>,2> sortKernels;
    Buffer nothingRead,nothingWritten;Com<ID3D12QueryHeap> queries;std::array<Snapshot,6> snapshots;Snapshot* open=nullptr;UINT openIndex=0;std::vector<float> colliders;
    Matrix lastView{},lastInverse{};bool viewed=false;D3D12_CPU_DESCRIPTOR_HANDLE readOnlyDepth{};

    static void check(HRESULT status,const char* what){hb::gpu::detail::check(status,what);}
    static std::vector<unsigned char> bytes(const Json& value){
        const auto text=value.get<std::string>();static const auto table=[]{std::array<int,256> t{};t.fill(-1);const char* set="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";for(int i=0;i<64;i++)t[static_cast<unsigned char>(set[i])]=i;return t;}();
        std::vector<unsigned char> out;out.reserve(text.size()*3/4);unsigned value24=0;int bits=0;for(const unsigned char c:text){const int v=table[c];if(v<0)continue;value24=value24<<6|unsigned(v);bits+=6;if(bits>=8){bits-=8;out.push_back(static_cast<unsigned char>(value24>>bits));}}return out;
    }
    static Matrix inverse(const Matrix& m){
        std::array<double,16> a{},r{};for(int i=0;i<16;i++){a[i]=m[i];r[i]=i%5==0;}
        for(int c=0;c<4;c++){int pivot=c;for(int i=c+1;i<4;i++)if(std::abs(a[i*4+c])>std::abs(a[pivot*4+c]))pivot=i;if(std::abs(a[pivot*4+c])<1e-30)return hb::gpu::identity;
            for(int k=0;k<4;k++){std::swap(a[c*4+k],a[pivot*4+k]);std::swap(r[c*4+k],r[pivot*4+k]);}const double d=a[c*4+c];for(int k=0;k<4;k++){a[c*4+k]/=d;r[c*4+k]/=d;}
            for(int i=0;i<4;i++)if(i!=c){const double f=a[i*4+c];for(int k=0;k<4;k++){a[i*4+k]-=f*a[c*4+k];r[i*4+k]-=f*r[c*4+k];}}}
        Matrix out;for(int i=0;i<16;i++)out[i]=float(r[i]);return out;
    }
    template<std::size_t N> static std::array<float,N> floats(const Json& v){if(!v.is_array()||v.size()!=N)throw std::runtime_error("Visual effect number list has the wrong length");std::array<float,N> out;for(std::size_t i=0;i<N;i++){out[i]=v[i].get<float>();if(!std::isfinite(out[i]))throw std::runtime_error("Visual effect number is not finite");}return out;}
    static void prepare(Shader& s,std::string source,const char* entry,const char* target){s.source=std::move(source);s.entry=entry;s.target=target;submit(s);}
    // Leaves the job empty while the queue is full; compiled() asks again.
    static void submit(Shader& s){
        const auto key="vfx:"+s.entry+":"+s.source;const auto copy=s.source,name=s.entry,model=s.target;
        s.job=hb::gpu::detail::sharedShaderPreparationQueue().submit(key,256+key.size()*2+copy.size(),[copy,name,model]{return hb::gpu::detail::ShaderBytecodeCompiler::create(copy,"VisualEffect",name.c_str(),model.c_str(),[](const void*,std::size_t){return S_OK;}).code;});
    }
    // True once compiled; throws the compiler message when it failed.
    static bool compiled(Shader& s){if(!s.job)submit(s);if(!s.job)return false;const auto status=s.job->status.load(std::memory_order_acquire);if(status==Queue::Status::failed||status==Queue::Status::cancelled)throw std::runtime_error("Visual effect shader "+s.entry+": "+(s.job->error.empty()?"cancelled":s.job->error));return status==Queue::Status::ready;}

    void roots(Device& gpu){
        if(simulateRoot.p)return;
        const auto signature=[&](UINT srvs,UINT uavs,bool draw){
            std::vector<D3D12_ROOT_PARAMETER> p;const auto add=[&](D3D12_ROOT_PARAMETER_TYPE type,UINT slot){D3D12_ROOT_PARAMETER r{};r.ParameterType=type;r.Descriptor.ShaderRegister=slot;r.ShaderVisibility=D3D12_SHADER_VISIBILITY_ALL;p.push_back(r);};
            add(D3D12_ROOT_PARAMETER_TYPE_CBV,0);add(D3D12_ROOT_PARAMETER_TYPE_CBV,1);for(UINT i=0;i<srvs;i++)if(draw||i!=4)add(D3D12_ROOT_PARAMETER_TYPE_SRV,i);for(UINT i=0;i<uavs;i++)add(D3D12_ROOT_PARAMETER_TYPE_UAV,i);
            D3D12_DESCRIPTOR_RANGE range{};range.RangeType=D3D12_DESCRIPTOR_RANGE_TYPE_SRV;range.NumDescriptors=draw?2:1;range.BaseShaderRegister=draw?5:4;D3D12_ROOT_PARAMETER table{};table.ParameterType=D3D12_ROOT_PARAMETER_TYPE_DESCRIPTOR_TABLE;table.DescriptorTable={1,&range};p.push_back(table);
            D3D12_STATIC_SAMPLER_DESC sampler{};sampler.Filter=D3D12_FILTER_MIN_MAG_MIP_LINEAR;sampler.AddressU=D3D12_TEXTURE_ADDRESS_MODE_WRAP;sampler.AddressV=sampler.AddressW=D3D12_TEXTURE_ADDRESS_MODE_CLAMP;sampler.MaxLOD=D3D12_FLOAT32_MAX;sampler.ShaderVisibility=D3D12_SHADER_VISIBILITY_PIXEL;
            D3D12_ROOT_SIGNATURE_DESC d{};d.NumParameters=UINT(p.size());d.pParameters=p.data();d.NumStaticSamplers=draw?1:0;d.pStaticSamplers=&sampler;return gpu.rootSignature(d);};
        simulateRoot=signature(6,5,false);drawRoot=signature(5,0,true);
        const auto indirect=[&](D3D12_INDIRECT_ARGUMENT_TYPE type,UINT stride,Com<ID3D12CommandSignature>& out){D3D12_INDIRECT_ARGUMENT_DESC a{};a.Type=type;D3D12_COMMAND_SIGNATURE_DESC d{};d.ByteStride=stride;d.NumArgumentDescs=1;d.pArgumentDescs=&a;check(gpu.device->CreateCommandSignature(&d,nullptr,__uuidof(ID3D12CommandSignature),reinterpret_cast<void**>(&out.p)),"Visual effect command signature");};
        indirect(D3D12_INDIRECT_ARGUMENT_TYPE_DISPATCH,12,dispatchArguments);indirect(D3D12_INDIRECT_ARGUMENT_TYPE_DRAW,16,drawArguments);
        nothingRead=gpu.buffer(256,readable,D3D12_RESOURCE_FLAG_NONE);nothingWritten=gpu.buffer(256,writable,D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS);
        D3D12_QUERY_HEAP_DESC q{};q.Type=D3D12_QUERY_HEAP_TYPE_TIMESTAMP;q.Count=UINT(queriesPerFrame*snapshots.size());check(gpu.device->CreateQueryHeap(&q,__uuidof(ID3D12QueryHeap),reinterpret_cast<void**>(&queries.p)),"Visual effect timer");
    }
    static void barrier(Device& gpu){D3D12_RESOURCE_BARRIER b{};b.Type=D3D12_RESOURCE_BARRIER_TYPE_UAV;gpu.list->ResourceBarrier(1,&b);}
    void retire(Device& gpu,Emitter& e){for(auto* b:{&e.particles,&e.counters,&e.alive,&e.events,&e.lights,&e.arguments,&e.order,&e.keys})gpu.retire(std::move(b->value));}
    void retire(Device& gpu,Effect& effect){for(auto& e:effect.emitters){retire(gpu,e);gpu.retire(std::move(e.surface.value));for(auto& k:e.kernels)gpu.keep(k.p);for(auto& o:e.outputs){gpu.retire(std::move(o.vertices.value));gpu.retire(std::move(o.indices.value));for(auto& p:o.pipelines)gpu.keep(p.p);}}}
    // Fresh committed buffers are zero: no particle is alive and ids start at 0.
    void allocate(Device& gpu,Emitter& e){
        const auto make=[&](UINT64 size){return gpu.buffer(size,writable,D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS);};
        e.particles=make(UINT64(e.capacity)*particleBytes);e.counters=make(counterBytes);e.alive=make(UINT64(e.capacity)*4);if(e.reports)e.events=make(UINT64(eventLimit)*2*eventBytes);if(e.lightCount)e.lights=make(lightLimit*32);
        std::vector<UINT> arguments(4+e.outputs.size()*4,0);for(std::size_t i=0;i<e.outputs.size();i++){arguments[4+i*4]=e.outputs[i].corners;if(e.outputs[i].type=="ribbon")arguments[5+i*4]=e.capacity-1;}e.arguments=gpu.buffer(arguments.data(),arguments.size()*4,D3D12_RESOURCE_STATE_INDIRECT_ARGUMENT);
        UINT size=1;while(size<e.capacity)size*=2;for(const auto& o:e.outputs)if(o.sort&&!e.order.value.p){e.order=make(UINT64(size)*4);e.keys=make(UINT64(size)*4);}
        e.living=0;
    }
    void create(Device& gpu,const std::string& id,const Json& command){
        roots(gpu);auto old=effects.find(id);if(old!=effects.end()){retire(gpu,old->second);effects.erase(old);}
        auto& effect=effects[id];const auto& list=command.at("emitters");if(!list.is_array()||list.empty()||list.size()>16)throw std::runtime_error("Visual effect needs 1-16 emitters");effect.emitters.resize(list.size());
        for(std::size_t i=0;i<list.size();i++){
            const auto& from=list[i];auto& e=effect.emitters[i];e.capacity=from.at("capacity").get<UINT>();if(!e.capacity||e.capacity>262144)throw std::runtime_error("Visual effect capacity out of range");
            e.seed=from.at("seed").get<UINT>();e.perEvent=from.value("perEvent",0u);if(e.perEvent){e.parent=from.at("parent").get<UINT>();if(e.parent>=i)throw std::runtime_error("Visual effect parent emitter must come first");e.parentSlot=from.at("event").get<std::string>()=="collision"?3:2;effect.emitters[e.parent].reports=true;}
            e.lightCount=std::min(lightLimit,from.value("lights",0u));e.lightEvery=std::max(1u,from.value("lightEvery",1u));
            const auto source=from.at("source").get<std::string>();const char* names[]={"Prepare","Init","Update"};for(UINT k=0;k<3;k++)prepare(e.shaders[k],source,names[k],"cs_5_0");
            for(const auto& value:from.at("outputs")){e.outputs.emplace_back();auto& o=e.outputs.back();o.type=value.at("type").get<std::string>();o.blend=value.at("blend").get<std::string>();o.sort=value.value("sort",false);o.soft=value.value("soft",false);const auto text=value.at("source").get<std::string>();prepare(o.vs,text,"VS","vs_5_0");prepare(o.ps,text,"PS","ps_5_0");
                if(o.type=="mesh"){const auto vertices=bytes(value.at("vertices")),indices=bytes(value.at("indices"));if(vertices.empty()||vertices.size()%32||indices.empty()||indices.size()%4)throw std::runtime_error("Visual effect mesh is empty");o.vertices=gpu.buffer(vertices.data(),vertices.size(),readable);o.indices=gpu.buffer(indices.data(),indices.size(),readable);o.corners=UINT(indices.size()/4);
                    const auto count=vertices.size()/32;for(std::size_t k=0;k<indices.size();k+=4){UINT n;std::memcpy(&n,indices.data()+k,4);if(n>=count)throw std::runtime_error("Visual effect mesh index out of range");}}}
        }
        if(command.contains("sortSource")&&sortShaders[0].source.empty())for(UINT k=0;k<2;k++)prepare(sortShaders[k],command.at("sortSource").get<std::string>(),k?"SortStep":"SortInitial","cs_5_0");
        for(auto& e:effect.emitters)allocate(gpu,e);
    }
    bool prepareEffect(Device& gpu,Effect& effect){
        if(effect.ready||!effect.error.empty())return effect.ready;
        try{
            bool sorts=false;for(auto& e:effect.emitters){for(auto& s:e.shaders)if(!compiled(s))return false;for(auto& o:e.outputs){if(!compiled(o.vs)||!compiled(o.ps))return false;sorts=sorts||o.sort;}}
            if(sorts){for(auto& s:sortShaders)if(!compiled(s))return false;for(UINT k=0;k<2;k++)if(!sortKernels[k].p)sortKernels[k]=gpu.computePipeline(simulateRoot.p,sortShaders[k].job->code);}
            for(auto& e:effect.emitters)for(UINT k=0;k<3;k++)e.kernels[k]=gpu.computePipeline(simulateRoot.p,e.shaders[k].job->code);
            effect.ready=true;
        }catch(const std::exception& error){effect.error=error.what();effect.waiting.clear();}
        return effect.ready;
    }
    UINT query(const std::string& id,bool draw){if(!open||openIndex+2>queriesPerFrame)return UINT_MAX;const UINT at=openIndex;openIndex+=2;open->spans.push_back({id,draw,at});return UINT(open-snapshots.data())*queriesPerFrame+at;}
    void stamp(Device& gpu,UINT at){if(at!=UINT_MAX)gpu.list->EndQuery(queries.p,D3D12_QUERY_TYPE_TIMESTAMP,at);}

    void simulate(const Target& target,const Step& step,Effect& effect){
        auto& gpu=target.gpu;auto* list=gpu.list.p;const auto& s=step.values;const auto colliderAddress=[&]{if(colliders.empty())return nothingRead.get()->GetGPUVirtualAddress();auto u=gpu.upload(colliders.size()*4,256);std::memcpy(u.cpu,colliders.data(),colliders.size()*4);return u.gpu;}();
        for(std::size_t i=0;i<effect.emitters.size();i++){
            auto& e=effect.emitters[i];auto* parent=e.perEvent?&effect.emitters[e.parent]:nullptr;StepConstants c{};
            std::copy_n(s.begin(),16,c.world.begin());std::copy_n(s.begin()+16,16,c.move.begin());const bool local=s[44+i]>.5f;if(!local)c.move=hb::gpu::identity;
            std::copy_n(s.begin()+32,4,c.from.begin());std::copy_n(s.begin()+36,4,c.to.begin());std::copy_n(s.begin()+40,4,c.wind.begin());c.lastView=lastView;c.lastInverse=lastInverse;
            const UINT spawnCount=i<step.spawn.size()?step.spawn[i][0]:0,burst=i<step.spawn.size()?step.spawn[i][1]:0;c.spawn={spawnCount,burst,e.capacity,0};c.info={e.seed,e.perEvent,e.parentSlot,UINT(colliders.size()/16)};c.depthSize={float(target.width),float(target.height),viewed?1.f:0.f,0};c.extra={e.surfaceCount,0,e.lightEvery,e.lightCount};
            gpu.reserveTables(1);auto table=gpu.table(1);D3D12_SHADER_RESOURCE_VIEW_DESC v{};v.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;v.Format=DXGI_FORMAT_R32_FLOAT;v.ViewDimension=D3D12_SRV_DIMENSION_TEXTURE2D;v.Texture2D.MipLevels=1;gpu.device->CreateShaderResourceView(target.depth.get(),&v,table.cpuAt(0));
            if(parent){gpu.transition(parent->events,readable);gpu.transition(parent->counters,readable);}
            for(auto* b:{&e.particles,&e.counters,&e.alive,&e.events,&e.lights})if(b->value.p)gpu.transition(*b,writable);
            D3D12_GPU_VIRTUAL_ADDRESS bones=nothingRead.get()->GetGPUVirtualAddress();if(i<step.bones.size()&&!step.bones[i].empty()){const auto size=step.bones[i].size()*sizeof(Matrix);auto u=gpu.upload(size,256);std::memcpy(u.cpu,step.bones[i].data(),size);bones=u.gpu;}
            const auto address=[&](Buffer& b,Buffer& none){return (b.value.p?b:none).get()->GetGPUVirtualAddress();};
            const auto bind=[&]{list->SetComputeRootSignature(simulateRoot.p);list->SetComputeRootConstantBufferView(0,gpu.constants(&c,sizeof(c)));list->SetComputeRootConstantBufferView(1,gpu.constants(e.values.data(),e.values.size()*4));
                list->SetComputeRootShaderResourceView(2,parent?parent->events.get()->GetGPUVirtualAddress():nothingRead.get()->GetGPUVirtualAddress());list->SetComputeRootShaderResourceView(3,colliderAddress);list->SetComputeRootShaderResourceView(4,address(e.surface,nothingRead));list->SetComputeRootShaderResourceView(5,bones);list->SetComputeRootShaderResourceView(6,parent?parent->counters.get()->GetGPUVirtualAddress():nothingRead.get()->GetGPUVirtualAddress());
                Buffer* outputs[]={&e.particles,&e.counters,&e.alive,&e.events,&e.lights};for(UINT k=0;k<5;k++)list->SetComputeRootUnorderedAccessView(7+k,address(*outputs[k],nothingWritten));list->SetComputeRootDescriptorTable(12,table.gpu);};
            bind();list->SetPipelineState(e.kernels[0].p);list->Dispatch(1,1,1);barrier(gpu);
            if(spawnCount||burst||parent){
                gpu.transition(e.counters,D3D12_RESOURCE_STATE_COPY_SOURCE);gpu.transition(e.arguments,D3D12_RESOURCE_STATE_COPY_DEST);list->CopyBufferRegion(e.arguments.get(),0,e.counters.get(),48,12);gpu.transition(e.arguments,D3D12_RESOURCE_STATE_INDIRECT_ARGUMENT);gpu.transition(e.counters,writable);
                list->SetPipelineState(e.kernels[1].p);list->ExecuteIndirect(dispatchArguments.p,1,e.arguments.get(),0,nullptr,0);barrier(gpu);}
            list->SetPipelineState(e.kernels[2].p);list->Dispatch((e.capacity+63)/64,1,1);barrier(gpu);
        }
    }
    // After the last step of a frame: how many to draw, and what to read back.
    void finishSteps(Device& gpu,const std::string& id,Effect& effect){
        for(std::size_t i=0;i<effect.emitters.size();i++){auto& e=effect.emitters[i];
            gpu.transition(e.counters,D3D12_RESOURCE_STATE_COPY_SOURCE);gpu.transition(e.arguments,D3D12_RESOURCE_STATE_COPY_DEST);for(std::size_t o=0;o<e.outputs.size();o++)if(e.outputs[o].type!="ribbon")gpu.list->CopyBufferRegion(e.arguments.get(),16+o*16+4,e.counters.get(),4,4);gpu.transition(e.arguments,D3D12_RESOURCE_STATE_INDIRECT_ARGUMENT);
            if(open)open->rows.push_back({id,UINT(i),e.lightCount,0});}
    }
    void poll(Device& gpu){
        for(auto& s:snapshots)if(s.ticket&&gpu.ticketDone(s.ticket)){
            unsigned char* mapped=nullptr;D3D12_RANGE range{0,SIZE_T(s.bytes)},none{0,0};if(SUCCEEDED(s.buffer.value->Map(0,&range,reinterpret_cast<void**>(&mapped)))){
                std::map<std::string,std::array<double,2>> times;std::uint64_t frequency=0;gpu.queue->GetTimestampFrequency(&frequency);const auto* ticks=reinterpret_cast<const std::uint64_t*>(mapped);
                for(const auto& span:s.spans){const auto a=ticks[span.query],b=ticks[span.query+1];if(frequency&&b>=a)times[span.effect][span.draw]+=double(b-a)*1000/double(frequency);}
                for(auto& t:times){auto found=effects.find(t.first);if(found!=effects.end()){found->second.simulateMs=t.second[0];found->second.drawMs=t.second[1];}}
                std::string current;Effect* effect=nullptr;
                for(const auto& row:s.rows){if(row.effect!=current){current=row.effect;const auto found=effects.find(current);effect=found==effects.end()?nullptr:&found->second;if(effect){effect->alive=0;effect->bounded=false;effect->lights.clear();++effect->reads;}}
                    if(!effect||row.emitter>=effect->emitters.size())continue;const auto* n=reinterpret_cast<const UINT*>(mapped+row.offset);auto& e=effect->emitters[row.emitter];e.living=n[1];effect->alive+=n[1];
                    if(n[1])for(UINT k=0;k<3;k++){const auto value=[](UINT u){auto i=std::int32_t(u^0x80000000u);if(i<0)i^=0x7fffffff;float f;std::memcpy(&f,&i,4);return f;};const float low=value(n[4+k]),high=value(n[7+k]);if(!effect->bounded||low<effect->bounds[k])effect->bounds[k]=low;if(!effect->bounded||high>effect->bounds[k+3])effect->bounds[k+3]=high;}
                    if(n[1])effect->bounded=true;
                    if(row.lights){const auto* l=reinterpret_cast<const float*>(mapped+row.offset+counterBytes);for(UINT k=0;k<std::min(n[10],row.lights);k++,l+=8){Light light;light.position={l[0],l[1],l[2],1};light.direction={0,0,1,l[3]};const float top=std::max({l[4],l[5],l[6]});if(!(top>0)||!std::isfinite(top))continue;light.color={l[4]/top,l[5]/top,l[6]/top,top};light.cone={1,1,2,0};effect->lights.push_back(light);}}}
                s.buffer.value->Unmap(0,&none);}
            s.ticket=0;s.rows.clear();s.spans.clear();}
    }
    std::vector<std::string> validation;
public:
    bool active()const{return !effects.empty();}
    void clear(){effects.clear();colliders.clear();for(auto& s:snapshots){s.ticket=0;s.rows.clear();s.spans.clear();}open=nullptr;viewed=false;}
    // Runs before the frame is drawn: the depth buffer still holds the previous picture.
    void frame(const Target& target,const Json& commands){
        auto& gpu=target.gpu;if(commands.empty()&&effects.empty())return;poll(gpu);if(!open)for(auto& s:snapshots)if(!s.ticket&&s.rows.empty()){open=&s;openIndex=0;break;}
        for(const auto& command:commands){const auto op=command.at("op").get<std::string>();
            if(op=="colliders"){colliders.clear();for(const auto& v:command.at("values"))colliders.push_back(v.get<float>());if(colliders.size()%16||colliders.size()>64*16)throw std::runtime_error("Visual effect collider list invalid");continue;}
            const auto id=command.at("id").get<std::string>();if(op=="create"){try{create(gpu,id,command);}catch(const std::exception& error){effects[id]={};effects[id].error=error.what();}continue;}
            const auto found=effects.find(id);if(found==effects.end())continue;auto& effect=found->second;
            if(op=="release"){retire(gpu,effect);effects.erase(found);continue;}if(!effect.error.empty())continue;
            if(op=="clear"){effect.waiting.clear();effect.lights.clear();effect.alive=0;effect.bounded=false;for(auto& e:effect.emitters){retire(gpu,e);allocate(gpu,e);if(command.contains("seeds"))e.seed=command.at("seeds").at(&e-effect.emitters.data()).get<UINT>();}continue;}
            if(op=="values"){auto& e=effect.emitters.at(command.at("emitter").get<std::size_t>());e.values=command.at("values").get<std::vector<float>>();if(e.values.empty()||e.values.size()>16384)throw std::runtime_error("Visual effect values invalid");continue;}
            if(op=="surface"){auto& e=effect.emitters.at(command.at("emitter").get<std::size_t>());const auto data=bytes(command.at("data"));if(data.size()%64)throw std::runtime_error("Visual effect surface invalid");gpu.retire(std::move(e.surface.value));e.surfaceCount=UINT(data.size()/64);if(e.surfaceCount)e.surface=gpu.buffer(data.data(),data.size(),readable);continue;}
            if(op!="step")throw std::runtime_error("Visual effect command unknown: "+op);
            Step step;step.values=command.at("values").get<std::vector<float>>();if(step.values.size()!=44+effect.emitters.size())throw std::runtime_error("Visual effect step invalid");for(const auto v:step.values)if(!std::isfinite(v))throw std::runtime_error("Visual effect step is not finite");
            for(const auto& v:command.at("spawn"))step.spawn.push_back({v.at(0).get<UINT>(),v.at(1).get<UINT>()});
            if(command.contains("bones"))for(const auto& list:command.at("bones")){step.bones.emplace_back();const auto packed=list.get<std::vector<float>>();if(packed.size()%16)throw std::runtime_error("Visual effect bones invalid");step.bones.back().resize(packed.size()/16);if(!packed.empty())std::memcpy(step.bones.back().data(),packed.data(),packed.size()*4);}
            // ponytail: while shaders compile, steps wait here and then run at once; past 1800 steps the oldest are dropped.
            effect.waiting.push_back(std::move(step));if(effect.waiting.size()>replayLimit)effect.waiting.pop_front();
        }
        bool simulated=false;const auto restore=target.depth.state;
        for(auto& entry:effects){auto& effect=entry.second;if(effect.waiting.empty()||!prepareEffect(gpu,effect))continue;if(!simulated){simulated=true;gpu.transition(target.depth,readable);}
            const UINT at=query(entry.first,false);stamp(gpu,at);for(std::size_t n=0;n<replayPerFrame&&!effect.waiting.empty();n++){simulate(target,effect.waiting.front(),effect);effect.waiting.pop_front();}finishSteps(gpu,entry.first,effect);stamp(gpu,at==UINT_MAX?at:at+1);
            for(auto& e:effect.emitters){for(auto* b:{&e.particles,&e.counters,&e.alive,&e.arguments,&e.events,&e.lights,&e.surface})gpu.keep(b->value.p);for(auto& k:e.kernels)gpu.keep(k.p);}}
        if(simulated)gpu.transition(target.depth,restore);
    }
    // Lights that particles of all effects cast, from the last state read back.
    std::vector<Light> lights()const{std::vector<Light> out;for(const auto& e:effects)for(const auto& l:e.second.lights)if(out.size()<32)out.push_back(l);return out;}

    // style: right, up, projectionY, time, position (where scene light is sampled), emitter, output.
    void draw(const Target& target,const Json& value,const hb::gpu::d3d12::Texture* texture,D3D12_CPU_DESCRIPTOR_HANDLE textureView,const std::vector<Light>& sceneLights){
        const auto id=value.at("id").get<std::string>();const auto found=effects.find(id);if(found==effects.end()||!found->second.ready)return;auto& effect=found->second;auto& gpu=target.gpu;auto* list=gpu.list.p;
        auto& e=effect.emitters.at(value.at("emitter").get<std::size_t>());const auto index=value.at("output").get<std::size_t>();auto& o=e.outputs.at(index);if(e.values.empty())return;const auto& f=target.frame;
        ViewConstants c{};c.viewProjection=f.viewProjection;c.inverse=inverse(f.viewProjection);c.eye=f.eye;const auto right=floats<3>(value.at("right")),up=floats<3>(value.at("up")),at=floats<3>(value.at("position"));c.right={right[0],right[1],right[2],0};c.up={up[0],up[1],up[2],0};c.forward={-f.viewDirection[0],-f.viewDirection[1],-f.viewDirection[2],f.viewDirection[3]};
        const auto& r=f.viewport;const bool custom=r[2]>0&&r[3]>0;const D3D12_VIEWPORT viewport{custom?r[0]:0,custom?r[1]:0,custom?r[2]:float(target.width),custom?r[3]:float(target.height),0,1};c.target={float(target.width),float(target.height),target.hdr?1.f:0.f,f.exposure};
        constexpr float pi=3.14159265f;for(int k=0;k<3;k++)c.ambient[k]=f.ambient[k]/pi;std::array<float,2> best{};
        for(const auto& light:sceneLights){const float type=light.position[3];if(type>2.5f){for(int k=0;k<3;k++)c.ambient[k]+=(light.color[k]+light.cone[k])*.5f*light.color[3]/pi;continue;}
            std::array<float,4> toward{light.direction[0],light.direction[1],light.direction[2],0};float power=light.color[3];if(type>.5f){float square=0;for(int k=0;k<3;k++){toward[k]=light.position[k]-at[k];square+=toward[k]*toward[k];}const float distance=std::sqrt(square);for(int k=0;k<3;k++)toward[k]/=std::max(distance,1e-4f);const float range=light.direction[3],fade=range>0?std::max(0.f,1-std::pow(distance/range,4.f)):1;power*=fade*fade/std::max(square,.01f);
                if(type>1.5f){float cosine=0;for(int k=0;k<3;k++)cosine-=toward[k]*light.direction[k];const float edge=std::clamp((cosine-light.cone[0])/std::max(1e-4f,light.cone[1]-light.cone[0]),0.f,1.f);power*=edge*edge*(3-2*edge);}}
            const float score=power*std::max({light.color[0],light.color[1],light.color[2]});int slot=score>best[0]?0:score>best[1]?1:-1;if(slot<0)continue;if(slot==0){best[1]=best[0];c.lightDirection[1]=c.lightDirection[0];c.lightColor[1]=c.lightColor[0];}best[slot]=score;c.lightDirection[slot]=toward;c.lightColor[slot]={light.color[0]*power/pi,light.color[1]*power/pi,light.color[2]*power/pi,0};}
        c.counts={e.capacity,0,0,0};c.clock={value.at("time").get<float>(),1.f/std::max(1e-4f,std::abs(value.at("projectionY").get<float>())*viewport.Height),0,0};c.fog=f.fog;c.fogRange=f.fogRange;
        const UINT timer=query(id,true);stamp(gpu,timer);
        gpu.transition(e.particles,readable);gpu.transition(e.alive,readable);gpu.transition(e.counters,readable);
        if(o.sort){
            UINT count=1;while(count<e.capacity)count*=2;struct {std::array<float,4> eye,forward;std::array<UINT,4> sorting;} s{c.eye,c.forward,{count,0,0,0}};gpu.transition(e.order,writable);
            const auto pass=[&](UINT kernel){list->SetComputeRootConstantBufferView(0,gpu.constants(&s,sizeof(s)));list->SetPipelineState(sortKernels[kernel].p);list->Dispatch((count+63)/64,1,1);barrier(gpu);};
            list->SetComputeRootSignature(simulateRoot.p);const auto none=nothingRead.get()->GetGPUVirtualAddress();list->SetComputeRootConstantBufferView(1,none);list->SetComputeRootShaderResourceView(2,e.particles.get()->GetGPUVirtualAddress());list->SetComputeRootShaderResourceView(3,e.alive.get()->GetGPUVirtualAddress());list->SetComputeRootShaderResourceView(4,e.counters.get()->GetGPUVirtualAddress());
            for(UINT k=5;k<7;k++)list->SetComputeRootShaderResourceView(k,none);list->SetComputeRootUnorderedAccessView(7,e.order.get()->GetGPUVirtualAddress());list->SetComputeRootUnorderedAccessView(8,e.keys.get()->GetGPUVirtualAddress());for(UINT k=9;k<12;k++)list->SetComputeRootUnorderedAccessView(k,nothingWritten.get()->GetGPUVirtualAddress());
            pass(0);for(UINT stage=2;stage<=count;stage*=2)for(UINT stride=stage/2;stride;stride/=2){s.sorting={count,0,stage,stride};pass(1);}gpu.transition(e.order,readable);gpu.keep(e.order.get());gpu.keep(e.keys.get());
        }
        const UINT key=(target.hdr?1u:0u)|(target.depthTest?2u:0u);auto& pipeline=o.pipelines[key];
        if(!pipeline.p){auto d=Device::defaults(drawRoot.p,o.vs.job->code,o.ps.job->code,target.hdr?DXGI_FORMAT_R16G16B16A16_FLOAT:DXGI_FORMAT_R8G8B8A8_UNORM,DXGI_FORMAT_D32_FLOAT);auto& t=d.BlendState.RenderTarget[0];t.BlendEnable=o.blend!="opaque";t.SrcBlend=o.blend=="premultiplied"?D3D12_BLEND_ONE:D3D12_BLEND_SRC_ALPHA;t.DestBlend=o.blend=="additive"?D3D12_BLEND_ONE:D3D12_BLEND_INV_SRC_ALPHA;t.BlendOp=t.BlendOpAlpha=D3D12_BLEND_OP_ADD;t.SrcBlendAlpha=o.blend=="additive"?D3D12_BLEND_ZERO:D3D12_BLEND_ONE;t.DestBlendAlpha=o.blend=="additive"?D3D12_BLEND_ONE:D3D12_BLEND_INV_SRC_ALPHA;t.LogicOp=D3D12_LOGIC_OP_NOOP;
            d.DepthStencilState.DepthWriteMask=o.blend=="opaque"?D3D12_DEPTH_WRITE_MASK_ALL:D3D12_DEPTH_WRITE_MASK_ZERO;pipeline=gpu.pipeline(d);}
        D3D12_CPU_DESCRIPTOR_HANDLE dsv=target.depth.dsv;const auto restore=target.depth.state;
        if(o.soft){if(!readOnlyDepth.ptr)readOnlyDepth=gpu.dsvs.take();{D3D12_DEPTH_STENCIL_VIEW_DESC v{};v.Format=DXGI_FORMAT_D32_FLOAT;v.ViewDimension=D3D12_DSV_DIMENSION_TEXTURE2D;v.Flags=D3D12_DSV_FLAG_READ_ONLY_DEPTH;gpu.device->CreateDepthStencilView(target.depth.get(),&v,readOnlyDepth);}
            dsv=readOnlyDepth;gpu.transition(target.depth,D3D12_RESOURCE_STATE_DEPTH_READ|readable);}else gpu.transition(target.depth,D3D12_RESOURCE_STATE_DEPTH_WRITE);
        gpu.reserveTables(2);auto table=gpu.table(2);D3D12_SHADER_RESOURCE_VIEW_DESC v{};v.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;v.ViewDimension=D3D12_SRV_DIMENSION_TEXTURE2D;v.Texture2D.MipLevels=1;
        if(texture)gpu.device->CopyDescriptorsSimple(1,table.cpuAt(0),textureView,D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV);else{v.Format=DXGI_FORMAT_R8G8B8A8_UNORM;gpu.device->CreateShaderResourceView(nullptr,&v,table.cpuAt(0));}
        v.Format=DXGI_FORMAT_R32_FLOAT;gpu.device->CreateShaderResourceView(o.soft?target.depth.get():nullptr,&v,table.cpuAt(1));
        const auto crop=f.scissor.value_or(std::array<float,4>{viewport.TopLeftX,viewport.TopLeftY,viewport.Width,viewport.Height});const D3D12_RECT scissor{LONG(std::floor(crop[0])),LONG(std::floor(crop[1])),LONG(std::ceil(crop[0]+crop[2])),LONG(std::ceil(crop[1]+crop[3]))};
        const auto address=[&](Buffer& b){return (b.value.p?b:nothingRead).get()->GetGPUVirtualAddress();};
        list->SetGraphicsRootSignature(drawRoot.p);list->SetPipelineState(pipeline.p);list->SetGraphicsRootConstantBufferView(0,gpu.constants(&c,sizeof(c)));list->SetGraphicsRootConstantBufferView(1,gpu.constants(e.values.data(),e.values.size()*4));
        list->SetGraphicsRootShaderResourceView(2,address(e.particles));list->SetGraphicsRootShaderResourceView(3,address(o.sort?e.order:e.alive));list->SetGraphicsRootShaderResourceView(4,address(e.counters));list->SetGraphicsRootShaderResourceView(5,address(o.vertices));list->SetGraphicsRootShaderResourceView(6,address(o.indices));list->SetGraphicsRootDescriptorTable(7,table.gpu);
        list->OMSetRenderTargets(1,&target.rtv,FALSE,&dsv);list->RSSetViewports(1,&viewport);list->RSSetScissorRects(1,&scissor);list->IASetPrimitiveTopology(D3D_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
        list->ExecuteIndirect(drawArguments.p,1,e.arguments.get(),16+index*16,nullptr,0);gpu.transition(target.depth,restore);stamp(gpu,timer==UINT_MAX?timer:timer+1);
        gpu.keep(e.particles.get());gpu.keep(e.alive.get());gpu.keep(e.counters.get());gpu.keep(e.arguments.get());gpu.keep(pipeline.p);if(texture)gpu.keep(texture->value.p);
    }
    // While the frame still records: remember its camera and copy counters, lights and timers out.
    void finish(const Target& target){
        if(effects.empty()&&!open)return;auto& gpu=target.gpu;if(gpu.debug)validation=gpu.validationErrors();lastView=target.frame.viewProjection;lastInverse=inverse(lastView);viewed=true;if(!open)return;
        if(open->rows.empty()&&open->spans.empty()){open=nullptr;return;}
        UINT64 size=UINT64(queriesPerFrame)*8;for(auto& row:open->rows){row.offset=size;size+=counterBytes+lightLimit*32;}
        if(open->bytes<size){gpu.retire(std::move(open->buffer.value));open->bytes=std::max<UINT64>(size,16384);auto d=D3D12_RESOURCE_DESC{};d.Dimension=D3D12_RESOURCE_DIMENSION_BUFFER;d.Width=open->bytes;d.Height=1;d.DepthOrArraySize=1;d.MipLevels=1;d.SampleDesc.Count=1;d.Layout=D3D12_TEXTURE_LAYOUT_ROW_MAJOR;open->buffer.value=gpu.committed(D3D12_HEAP_TYPE_READBACK,d,D3D12_RESOURCE_STATE_COPY_DEST,nullptr,"Visual effect readback");}
        for(const auto& row:open->rows){const auto found=effects.find(row.effect);if(found==effects.end()||row.emitter>=found->second.emitters.size())continue;auto& e=found->second.emitters[row.emitter];gpu.transition(e.counters,D3D12_RESOURCE_STATE_COPY_SOURCE);gpu.list->CopyBufferRegion(open->buffer.value.p,row.offset,e.counters.get(),0,counterBytes);if(row.lights&&e.lights.value.p){gpu.transition(e.lights,D3D12_RESOURCE_STATE_COPY_SOURCE);gpu.list->CopyBufferRegion(open->buffer.value.p,row.offset+counterBytes,e.lights.get(),0,lightLimit*32);}}
        if(openIndex)gpu.list->ResolveQueryData(queries.p,D3D12_QUERY_TYPE_TIMESTAMP,UINT(open-snapshots.data())*queriesPerFrame,openIndex,open->buffer.value.p,0);open->ticket=gpu.ticket();gpu.keep(open->buffer.value.p);open=nullptr;
    }
    Json stats()const{
        Json out=Json::object();for(const auto& entry:effects){const auto& e=entry.second;Json emitters=Json::array();std::uint64_t memory=0;for(const auto& x:e.emitters){emitters.push_back(x.living);for(const auto* b:{&x.particles,&x.counters,&x.alive,&x.events,&x.lights,&x.arguments,&x.order,&x.keys,&x.surface})if(b->value.p)memory+=b->size;}
            Json row={{"ready",e.ready},{"alive",e.alive},{"emitters",emitters},{"gpuMs",e.simulateMs+e.drawMs},{"simulateMs",e.simulateMs},{"drawMs",e.drawMs},{"reads",e.reads},{"bytes",memory}};if(e.bounded)row["bounds"]=e.bounds;if(!e.error.empty())row["error"]=e.error;out[entry.first]=row;}
        if(!validation.empty())out["validation"]=validation;return out;
    }
    // Every living particle of an emitter, for checks and inspection. Waits for the GPU.
    Json read(Device& gpu,const std::string& id,std::size_t index,std::size_t limit){
        const auto found=effects.find(id);if(found==effects.end())throw std::runtime_error("Visual effect not found: "+id);if(!found->second.ready)return {{"ready",false},{"error",found->second.error}};auto& e=found->second.emitters.at(index);const auto size=UINT64(e.capacity)*particleBytes;auto d=D3D12_RESOURCE_DESC{};d.Dimension=D3D12_RESOURCE_DIMENSION_BUFFER;d.Width=size;d.Height=1;d.DepthOrArraySize=1;d.MipLevels=1;d.SampleDesc.Count=1;d.Layout=D3D12_TEXTURE_LAYOUT_ROW_MAJOR;
        auto staging=gpu.committed(D3D12_HEAP_TYPE_READBACK,d,D3D12_RESOURCE_STATE_COPY_DEST,nullptr,"Visual effect particle readback");const bool recording=gpu.isRecording();if(!recording)gpu.begin();const auto restore=e.particles.state;gpu.transition(e.particles,D3D12_RESOURCE_STATE_COPY_SOURCE);gpu.list->CopyBufferRegion(staging.p,0,e.particles.get(),0,size);gpu.transition(e.particles,restore);gpu.end();gpu.waitIdle();if(recording)gpu.begin();
        float* mapped=nullptr;D3D12_RANGE range{0,SIZE_T(size)},none{0,0};check(staging->Map(0,&range,reinterpret_cast<void**>(&mapped)),"Visual effect particle map");Json rows=Json::array();std::size_t alive=0;
        for(UINT i=0;i<e.capacity;i++){const float* p=mapped+std::size_t(i)*28;if(!(p[3]<p[7]))continue;++alive;if(rows.size()<limit){UINT seed,number;std::memcpy(&seed,p+20,4);std::memcpy(&number,p+21,4);rows.push_back({{"id",number},{"seed",seed},{"position",{p[0],p[1],p[2]}},{"velocity",{p[4],p[5],p[6]}},{"age",p[3]},{"lifetime",p[7]},{"size",p[17]},{"color",{p[12],p[13],p[14],p[15]}}});}}
        staging->Unmap(0,&none);return {{"ready",true},{"alive",alive},{"particles",rows}};
    }
};
