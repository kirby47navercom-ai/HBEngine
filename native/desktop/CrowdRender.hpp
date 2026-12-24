#pragma once
// Thousands of members drawn as instances of a few meshes whose bone matrices were baked for every animation frame.
// The script sends one row per member and frame; here they are culled per view (frustum, occluders, distance), given a
// level of detail and listed for the main view, every shadow layer and the ray scene. The vertex shader does the rest.
#include <HBEngine/SceneRenderD3D12.hpp>
#include <nlohmann/json.hpp>
#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstring>
#include <map>
#include <string>
#include <unordered_map>
#include <vector>
class CrowdRender {
    using Json=nlohmann::json;using Renderer=hb::gpu::d3d12::SceneMeshRenderer;using Buffer=Renderer::CrowdBuffer;using Matrix=hb::gpu::Matrix;
    static constexpr std::size_t levels=4,rowFloats=12;
    struct Row {float at[4],shape[4],before[4],earlier[4];};static_assert(sizeof(Row)==64,"HLSL crowd row layout");
    struct Part {Buffer skin;UINT vertices=0;};
    struct Choice {UINT group,index,count;};
    struct Look {UINT bones=0,frames=0,poseRows=0;float height=1.8f,reach=1.2f;Buffer pose;std::vector<std::vector<Part>> parts;std::vector<Choice> choices;std::vector<std::uint16_t> rayPose;UINT rayPoses=0;};
    struct List {UINT first=0,count=0;};
    struct Settings {float detail=1,shadowDistance=60,viewDistance=2000,rayDistance=120;};
    struct Crowd {std::vector<std::string> looks;std::vector<Row> rows;std::vector<std::uint32_t> look,seed;std::vector<unsigned char> known;Buffer rowBuffer,order;Settings settings;bool fresh=false,still=false;std::vector<std::vector<std::vector<float>>> lists;std::vector<std::vector<List>> ranges;std::vector<std::vector<typename Renderer::Instances>> rays;std::vector<std::vector<std::vector<hb::gpu::SceneInstance>>> rayRows;};
    std::unordered_map<std::string,Look> looks;std::unordered_map<std::string,Crowd> crowds;
    struct {bool active=false;UINT width=0,height=0;float nearPlane=.1f;Matrix view{},projection{};std::vector<float> depth;} occluders;
    using Planes=std::array<std::array<float,4>,6>;
    static Planes planesOf(const Matrix& m){Planes planes{{{m[3]-m[0],m[7]-m[4],m[11]-m[8],m[15]-m[12]},{m[3]+m[0],m[7]+m[4],m[11]+m[8],m[15]+m[12]},{m[3]+m[1],m[7]+m[5],m[11]+m[9],m[15]+m[13]},{m[3]-m[1],m[7]-m[5],m[11]-m[9],m[15]-m[13]},{m[3]-m[2],m[7]-m[6],m[11]-m[10],m[15]-m[14]},{m[3]+m[2],m[7]+m[6],m[11]+m[10],m[15]+m[14]}}};
        for(auto& p:planes){const float l=std::sqrt(p[0]*p[0]+p[1]*p[1]+p[2]*p[2]);if(l>0)for(auto& v:p)v/=l;}return planes;}
    static bool inside(const Planes& planes,std::size_t count,float x,float y,float z,float r){for(std::size_t i=0;i<count;i++){const auto& p=planes[i];if(p[0]*x+p[1]*y+p[2]*z+p[3]<-r)return false;}return true;}
    // Same conservative test as SoftwareOcclusion.occludedSphere in prototype/occlusion-culling.js.
    bool hidden(float x,float y,float z,float r)const{
        const auto& v=occluders.view;const auto& p=occluders.projection;const float vx=v[0]*x+v[4]*y+v[8]*z+v[12],vy=v[1]*x+v[5]*y+v[9]*z+v[13],vz=-(v[2]*x+v[6]*y+v[10]*z+v[14]),nearest=vz-r;if(nearest<=occluders.nearPlane)return false;
        const float sx=p[0]*r/nearest,sy=p[5]*r/nearest,cx=p[0]*vx/vz,cy=p[5]*vy/vz,w=float(occluders.width),h=float(occluders.height);const int x0=int(std::floor(((cx-sx)*.5f+.5f)*w)),x1=int(std::floor(((cx+sx)*.5f+.5f)*w)),y0=int(std::floor((1-((cy+sy)*.5f+.5f))*h)),y1=int(std::floor((1-((cy-sy)*.5f+.5f))*h));
        if(x0<0||y0<0||x1>=int(occluders.width)||y1>=int(occluders.height))return false;for(int j=y0;j<=y1;j++)for(int i=x0;i<=x1;i++)if(!(occluders.depth[std::size_t(j)*occluders.width+i]<nearest))return false;return true;
    }
    static bool wears(const Choice& c,std::uint32_t seed){return ((seed>>(c.group*5%24))*2654435761u>>12)%c.count==c.index;}
public:
    struct {std::size_t members=0,visible=0,outside=0,occluded=0,shadows=0,rays=0;std::array<std::size_t,levels> levels{};double ms=0;} counts;
    std::size_t layer=0;
    bool active()const{return !crowds.empty();}
    void clear(){looks.clear();crowds.clear();occluders.active=false;}
    // Buffers come from the pool of the renderer, which frees them after the GPU is done with the frame.
    void clear(Renderer& r){for(auto& l:looks)retire(r,l.second);for(auto& c:crowds)retire(r,c.second);clear();}
    void retire(Renderer& r,Look& l){r.crowdRetire(l.pose);for(auto& level:l.parts)for(auto& p:level)r.crowdRetire(p.skin);}
    void retire(Renderer& r,Crowd& c){r.crowdRetire(c.rowBuffer);r.crowdRetire(c.order);for(auto& l:c.rays)for(auto& i:l)r.release(i);}
    template<class Bytes> void upload(Renderer& r,const std::string& key,const std::string& kind,const Json& data,const Bytes& bytes){
        if(kind=="crowdLook"){
            Look l;l.bones=data.at("bones").get<UINT>();l.frames=data.at("frames").get<UINT>();l.height=data.at("height").get<float>();l.reach=data.at("reach").get<float>();const auto pose=bytes(data.at("pose"));
            if(!l.bones||l.bones>255||!l.frames||pose.size()%16||pose.size()<std::size_t(l.frames)*l.bones*48)throw std::runtime_error("Crowd look pose invalid");l.poseRows=UINT(pose.size()/16);
            for(const auto& c:data.at("choices"))l.choices.push_back({c.at(0).get<UINT>(),c.at(1).get<UINT>(),std::max(1u,c.at(2).get<UINT>())});if(l.choices.size()>32)throw std::runtime_error("Crowd look choices invalid");
            const auto& list=data.at("levels");if(list.size()!=levels)throw std::runtime_error("Crowd look levels invalid");
            for(const auto& level:list){l.parts.emplace_back();for(const auto& p:level){const auto skin=bytes(p);if(skin.empty()||skin.size()%sizeof(hb::gpu::SceneSkin))throw std::runtime_error("Crowd skin invalid");for(std::size_t i=0;i<skin.size();i+=sizeof(hb::gpu::SceneSkin)){hb::gpu::SceneSkin s;std::memcpy(&s,skin.data()+i,sizeof(s));for(const auto j:s.joints)if((j&65535)>=l.bones)throw std::runtime_error("Crowd skin bone invalid");}l.parts.back().push_back({r.crowdBuffer(skin.data(),skin.size()),UINT(skin.size()/sizeof(hb::gpu::SceneSkin))});}}
            l.pose=r.crowdBuffer(pose.data(),pose.size());auto old=looks.find(key);if(old!=looks.end())retire(r,old->second);looks.insert_or_assign(key,std::move(l));return;
        }
        if(kind=="crowdRayPoses"){auto& l=looks.at(key);const auto frames=data.at("poses").get<std::vector<UINT>>();const auto clips=data.at("clips").get<std::vector<std::array<UINT,2>>>();if(frames.empty()||frames.size()>1024)throw std::runtime_error("Crowd ray poses invalid");l.rayPoses=UINT(frames.size());l.rayPose.assign(l.frames,0);
            for(const auto& clip:clips)for(UINT f=clip[0];f<=clip[0]+clip[1]&&f<l.frames;f++){UINT best=0,nearest=UINT_MAX;for(UINT k=0;k<frames.size();k++)if(frames[k]>=clip[0]&&frames[k]<=clip[0]+clip[1]){const UINT d=frames[k]>f?frames[k]-f:f-frames[k];if(d<nearest){nearest=d;best=k;}}l.rayPose[f]=std::uint16_t(best);}return;}
        if(kind=="crowdOccluders"){const auto depth=bytes(data.at("depth"));occluders.width=data.at("width").get<UINT>();occluders.height=data.at("height").get<UINT>();if(!occluders.width||!occluders.height||depth.size()!=std::size_t(occluders.width)*occluders.height*4)throw std::runtime_error("Crowd occluders invalid");occluders.depth.resize(depth.size()/4);std::memcpy(occluders.depth.data(),depth.data(),depth.size());occluders.nearPlane=data.at("near").get<float>();const auto v=data.at("view").get<std::vector<float>>(),p=data.at("projection").get<std::vector<float>>();if(v.size()!=16||p.size()!=16)throw std::runtime_error("Crowd occluders invalid");std::copy_n(v.begin(),16,occluders.view.begin());std::copy_n(p.begin(),16,occluders.projection.begin());occluders.active=true;return;}
        if(kind=="crowdRemove"){const auto c=crowds.find(key);if(c!=crowds.end()){retire(r,c->second);crowds.erase(c);}const auto l=looks.find(key);if(l!=looks.end()){retire(r,l->second);looks.erase(l);}return;}
        if(kind!="crowd")throw std::runtime_error("Crowd resource unknown");
        const auto values=bytes(data.at("rows"));if(values.size()%(rowFloats*4)||values.size()/(rowFloats*4)>65536)throw std::runtime_error("Crowd rows invalid");const std::size_t count=values.size()/(rowFloats*4);auto& c=crowds[key];c.looks=data.at("looks").get<std::vector<std::string>>();for(const auto& l:c.looks)if(!looks.count(l))throw std::runtime_error("Crowd look missing");
        const auto& s=data.at("settings");c.settings={s.value("detail",1.f),s.value("shadowDistance",60.f),s.value("viewDistance",2000.f),s.value("rayDistance",120.f)};
        c.rows.resize(count);c.look.resize(count,UINT_MAX);c.seed.resize(count);c.known.resize(count,0);
        for(std::size_t i=0;i<count;i++){float v[rowFloats];std::uint32_t word;std::memcpy(v,values.data()+i*sizeof(v),sizeof(v));std::memcpy(&word,&v[8],4);std::memcpy(&c.seed[i],&v[9],4);auto& row=c.rows[i];if(word==UINT_MAX){c.look[i]=UINT_MAX;c.known[i]=0;continue;}for(int k=0;k<8;k++)if(!std::isfinite(v[k]))throw std::runtime_error("Crowd row must be finite");
            c.look[i]=word&255u;if(c.look[i]>=c.looks.size())throw std::runtime_error("Crowd row look invalid");const float last=float(looks.at(c.looks[c.look[i]]).frames-1);v[5]=std::min(std::max(v[5],0.f),last);v[6]=std::min(std::max(v[6],0.f),last);const bool jump=(word&256u)!=0||!c.known[i];
            if(!jump){std::copy_n(row.at,4,row.before);row.earlier[0]=row.shape[1];row.earlier[1]=row.shape[2];row.earlier[2]=row.shape[3];}std::copy_n(v,4,row.at);std::copy_n(v+4,4,row.shape);if(jump){std::copy_n(v,4,row.before);std::copy_n(v+5,3,row.earlier);}row.earlier[3]=float(c.seed[i]&0xffffffu);c.known[i]=1;}
        c.fresh=true;c.still=false;
    }
    void noOccluders(){occluders.active=false;}
    // Lists for this picture. Shadow layers only see members near the camera, one level of detail lower.
    void prepare(Renderer& r,const hb::gpu::SceneFrame& frame,const std::vector<hb::gpu::SceneShadow>& shadows,bool rays,float pixels){
        if(crowds.empty())return;const auto began=std::chrono::steady_clock::now();counts={};const auto main=planesOf(frame.viewProjection);std::vector<Planes> lights;for(const auto& s:shadows)lights.push_back(planesOf(s.viewProjection));
        // The projection's vertical scale: length of the clip y row over the length of the clip w row.
        const auto& m=frame.viewProjection;const float rowY=std::sqrt(m[1]*m[1]+m[5]*m[5]+m[9]*m[9]);const bool flat=frame.viewDirection[3]!=0;
        for(auto& entry:crowds){auto& c=entry.second;const std::size_t count=c.rows.size();if(!count)continue;
            if(!c.fresh&&!c.still){for(auto& row:c.rows){std::copy_n(row.at,4,row.before);std::copy_n(row.shape+1,3,row.earlier);}c.still=true;c.fresh=true;}
            if(c.fresh){const auto bytes=count*sizeof(Row);if(!c.rowBuffer.value.p||c.rowBuffer.size<bytes){r.crowdRetire(c.rowBuffer);c.rowBuffer=r.crowdBuffer(nullptr,std::max<std::size_t>(bytes,64*64)*5/4/64*64);}r.crowdUpdate(c.rowBuffer,c.rows.data(),bytes);c.fresh=false;}
            const std::size_t layers=1+lights.size();c.lists.resize(layers);std::vector<const Look*> shapes;std::vector<std::size_t> offset;std::size_t slots=0;for(const auto& id:c.looks){shapes.push_back(&looks.at(id));offset.push_back(slots);slots+=levels*(1+shapes.back()->choices.size());}
            for(auto& l:c.lists){l.resize(slots);for(auto& v:l)v.clear();}
            if(rays){c.rayRows.resize(shapes.size());for(std::size_t k=0;k<shapes.size();k++){c.rayRows[k].resize(shapes[k]->rayPoses);for(auto& v:c.rayRows[k])v.clear();}}
            const float shadowFar=c.settings.shadowDistance,rayFar=c.settings.rayDistance;
            for(std::size_t i=0;i<count;i++){if(c.look[i]==UINT_MAX)continue;++counts.members;const auto& row=c.rows[i];const auto& look=*shapes[c.look[i]];const float size=row.shape[0],height=look.height*size,x=row.at[0],y=row.at[1]+height*.5f,z=row.at[2],radius=look.reach*size;
                const float dx=x-frame.eye[0],dy=y-frame.eye[1],dz=z-frame.eye[2],distance=std::sqrt(dx*dx+dy*dy+dz*dz),tall=(flat?rowY:rowY/std::max(distance,.01f))*std::max(height,radius*1.2f)*pixels*.5f*c.settings.detail;
                const std::size_t level=tall>170?0:tall>64?1:tall>24?2:3;const auto put=[&](std::size_t layerIndex,std::size_t lod){auto* list=&c.lists[layerIndex][offset[c.look[i]]+lod*(1+look.choices.size())];list[0].push_back(float(i));for(std::size_t k=0;k<look.choices.size();k++)if(wears(look.choices[k],c.seed[i]))list[k+1].push_back(float(i));};
                if(distance>c.settings.viewDistance||tall<.8f||!inside(main,6,x,y,z,radius))++counts.outside;else if(occluders.active&&hidden(x,y,z,radius))++counts.occluded;else{put(0,level);++counts.visible;++counts.levels[level];}
                if(distance<shadowFar)for(std::size_t l=0;l<lights.size();l++)if(inside(lights[l],4,x,y,z,radius)){put(l+1,std::min<std::size_t>(level+1,levels-1));++counts.shadows;}
                if(rays&&distance<rayFar&&look.rayPoses){const float at=row.shape[3]>.5f?row.shape[2]:row.shape[1];hb::gpu::SceneInstance q;const float cs=std::cos(row.at[3])*size,sn=std::sin(row.at[3])*size;q.world={cs,0,-sn,0,0,size,0,0,sn,0,cs,0,row.at[0],row.at[1],row.at[2],1};q.normal=q.world;c.rayRows[c.look[i]][look.rayPose[std::size_t(at+.5f)]].push_back(q);++counts.rays;}
            }
            std::vector<float> order;c.ranges.assign(layers,std::vector<List>(slots));for(std::size_t l=0;l<layers;l++)for(std::size_t s=0;s<slots;s++){const auto& v=c.lists[l][s];c.ranges[l][s]={UINT(order.size()/4),UINT(v.size())};order.insert(order.end(),v.begin(),v.end());order.resize((order.size()+3)/4*4,0.f);}
            if(!order.empty()){const auto bytes=order.size()*4;if(!c.order.value.p||c.order.size<bytes){r.crowdRetire(c.order);c.order=r.crowdBuffer(nullptr,(bytes*3/2+15)/16*16);}r.crowdUpdate(c.order,order.data(),bytes);}
            if(rays){r.keepRayRows=true;c.rays.resize(shapes.size());for(std::size_t k=0;k<shapes.size();k++){c.rays[k].resize(shapes[k]->rayPoses);for(std::size_t p=0;p<c.rays[k].size();p++){auto& target=c.rays[k][p];const auto& rows=c.rayRows[k][p];if(rows.empty()){target.count=0;continue;}if(target.capacity<rows.size()){if(target.data.value.p)r.release(target);target=r.createInstances(rows.size()*3/2+4);}r.setInstances(target,rows);}}}
        }
        counts.ms=std::chrono::duration<double,std::milli>(std::chrono::steady_clock::now()-began).count();
    }
    // The members of one draw in the layer being drawn; false when nobody is there.
    bool select(const Json& d,Renderer::CrowdDraw& out)const{
        const auto found=crowds.find(d.at("crowd").get_ref<const std::string&>());if(found==crowds.end()||found->second.rows.empty())return false;const auto& c=found->second;const std::size_t at=d.at("look").get<std::size_t>(),level=d.at("level").get<std::size_t>(),part=d.at("part").get<std::size_t>(),choice=d.at("choice").get<std::size_t>();if(at>=c.looks.size()||layer>=c.ranges.size())return false;
        std::size_t slot=0;for(std::size_t k=0;k<at;k++)slot+=levels*(1+looks.at(c.looks[k]).choices.size());const auto& l=looks.at(c.looks[at]);if(level>=levels||part>=l.parts[level].size()||choice>l.choices.size())throw std::runtime_error("Crowd draw invalid");const auto& range=c.ranges[layer][slot+level*(1+l.choices.size())+choice];if(!range.count)return false;
        out={&c.rowBuffer,&l.parts[level][part].skin,&l.pose,&c.order,UINT(c.rows.size()),l.parts[level][part].vertices,l.poseRows,l.bones,l.frames*l.bones*3,range.first,range.count};return true;
    }
    template<class Add> void rayDraws(const Json& d,const Add& add)const{const auto found=crowds.find(d.at("crowd").get_ref<const std::string&>());if(found==crowds.end())return;const std::size_t at=d.at("look").get<std::size_t>();if(at>=found->second.rays.size())return;const auto& poses=found->second.rays[at];for(std::size_t p=0;p<poses.size();p++)if(poses[p].count)add(p,poses[p]);}
    Json stats()const{return {{"members",counts.members},{"visible",counts.visible},{"outside",counts.outside},{"occluded",counts.occluded},{"levels",counts.levels},{"shadows",counts.shadows},{"rays",counts.rays},{"prepareMs",counts.ms}};}
};
