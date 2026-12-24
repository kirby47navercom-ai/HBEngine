// Dense mesh proof (tools/check-dense-mesh.mjs): the cluster renderer against the full source mesh, on the real GPU, no window.
// Arguments: <mesh.hbdense> <full mesh dump> <output folder> [validation]
#include "../desktop/DenseMeshFile.hpp"
#include <algorithm>
#include <chrono>
#include <fstream>
#include <iostream>
using namespace hb::gpu;using Renderer=d3d12::SceneMeshRenderer;using Pixels=std::vector<std::uint8_t>;
constexpr UINT W=1280,H=720;
static std::size_t validationErrors(d3d12::Device& gpu){
    detail::Com<ID3D12InfoQueue> info;if(FAILED(gpu.device->QueryInterface(__uuidof(ID3D12InfoQueue),reinterpret_cast<void**>(&info.p))))return 0;
    std::size_t errors=0;for(UINT64 i=0;i<info->GetNumStoredMessages();i++){SIZE_T size=0;info->GetMessage(i,nullptr,&size);std::vector<char> raw(size);auto* m=reinterpret_cast<D3D12_MESSAGE*>(raw.data());info->GetMessage(i,m,&size);
        if(m->Severity<=D3D12_MESSAGE_SEVERITY_ERROR){errors++;std::cerr<<"D3D12 validation: "<<std::string(m->pDescription,m->DescriptionByteLength)<<"\n";}}
    return errors;
}
static Matrix lookAt(std::array<float,3> eye,std::array<float,3> target){
    const auto sub=[](auto a,auto b){return std::array<float,3>{a[0]-b[0],a[1]-b[1],a[2]-b[2]};};const auto norm=[](auto v){const float l=std::sqrt(v[0]*v[0]+v[1]*v[1]+v[2]*v[2]);return std::array<float,3>{v[0]/l,v[1]/l,v[2]/l};};
    const auto cross=[](auto a,auto b){return std::array<float,3>{a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]};};const auto dot=[](auto a,auto b){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2];};
    const auto z=norm(sub(eye,target)),x=norm(cross(std::array<float,3>{0,1,.01f},z)),y=cross(z,x);Matrix m=identity;for(int i=0;i<3;i++){m[i*4]=x[i];m[i*4+1]=y[i];m[i*4+2]=z[i];}m[12]=-dot(x,eye);m[13]=-dot(y,eye);m[14]=-dot(z,eye);return m;
}
static Matrix lens(float fov,float aspect,float n,float f){const float s=1/std::tan(fov/2);Matrix p{};p[0]=s/aspect;p[5]=s;p[10]=f/(n-f);p[11]=-1;p[14]=n*f/(n-f);return p;}
static Matrix ortho(float size,float n,float f){Matrix p=identity;p[0]=p[5]=1/size;p[10]=1/(n-f);p[14]=n/(n-f);return p;}
static Matrix place(float x,float y,float z,float s=1){Matrix m=identity;m[0]=m[5]=m[10]=s;m[12]=x;m[13]=y;m[14]=z;return m;}
struct Scene {
    d3d12::Device& gpu;Renderer& r;const Renderer::Mesh& dense;const Renderer::Mesh& full;const Renderer::Mesh& box;Matrix sunView;SceneMaterial matte;
    std::vector<std::pair<Matrix,bool>> blockers;std::vector<Matrix> places{identity};
    void frame(const Matrix& view,std::array<float,3> eye,bool clusters,bool shadow){
        SceneFrame f;f.viewProjection=d3d12::DenseCulling::multiply(lens(.9f,float(W)/H,.02f,400),view);f.eye={eye[0],eye[1],eye[2],1};f.clear={1,0,1,1};
        const auto all=[&](bool main){if(clusters){std::vector<d3d12::DenseItem> items;for(const auto& m:places)items.push_back({dense.dense.get(),m,0,0,main});r.prepareDense(items);}
            for(const auto& b:blockers)if(!main||b.second)r.draw(box,b.first,identity,matte);
            for(std::size_t i=0;i<places.size();i++){if(clusters){if(r.selectDense(i))r.draw(dense,places[i],identity,matte);}else r.draw(full,places[i],identity,matte);}
            if(main&&clusters&&r.prepareDenseLate())for(std::size_t i=0;i<places.size();i++)if(r.selectDense(i,true))r.draw(dense,places[i],identity,matte);};
        SceneLight sun;sun.direction={.5f,.7f,.5f,0};sun.color={1,1,1,2.2f};if(shadow)sun.cone[3]=1;SceneShadow s;s.viewProjection=sunView;s.parameters={-.0005f,.02f,1,1};s.size={2048,2048,0,0};
        if(shadow)r.setShadows({s});else r.setShadows({});r.setLights({sun});r.begin(f);if(shadow){r.beginShadow(0);all(false);r.endShadow();}all(true);
    }
    Pixels image(const Matrix& v,std::array<float,3> eye,bool clusters,bool shadow=false){frame(v,eye,clusters,shadow);return r.readPixels();}
    double milliseconds(const Matrix& v,std::array<float,3> eye,bool clusters,bool shadow){std::vector<double> t;for(int i=0;i<48;i++){frame(v,eye,clusters,shadow);r.finish();r.present(0);if(i>7&&r.gpuTimeMs())t.push_back(*r.gpuTimeMs());}std::sort(t.begin(),t.end());return t[t.size()/2];}
};
static bool background(const Pixels& p,std::size_t i){return p[i*4]>250&&p[i*4+1]<5&&p[i*4+2]>250;}
struct Difference {std::size_t leaks=0,extra=0;double rms=0,changed=0,seen=0;};
// leak: background in the cluster image where the full mesh covers the pixel and all its neighbours two pixels around.
static Difference compare(const Pixels& a,const Pixels& b){
    Difference d;std::size_t inside=0;double sum=0;std::size_t changed=0;
    for(int y=2;y<int(H)-2;y++)for(int x=2;x<int(W)-2;x++){const std::size_t i=std::size_t(y)*W+x;bool solid=true,empty=true;for(int v=-2;v<=2;v++)for(int u=-2;u<=2;u++){const bool g=background(b,i+u+std::ptrdiff_t(v)*W);solid=solid&&!g;empty=empty&&g;}
        if(empty&&!background(a,i))d.extra++;if(!solid)continue;if(background(a,i))d.leaks++;++inside;int most=0;for(int c=0;c<3;c++){const int e=int(a[i*4+c])-b[i*4+c];sum+=e*e;most=std::max(most,std::abs(e));}changed+=most>24;}
    if(inside){d.rms=std::sqrt(sum/(inside*3.));d.changed=double(changed)/inside;}
    // seen: difference of 4x4 block averages. A dense mesh far away has many triangles per pixel, so single pixels of the full
    // mesh are chance samples (moire); the average is what a viewer or temporal anti-aliasing sees.
    double blocks=0;std::size_t used=0;for(std::size_t y=0;y+4<=H;y+=4)for(std::size_t x=0;x+4<=W;x+=4){double e[3]{};bool solid=true;for(std::size_t v=0;v<4;v++)for(std::size_t u=0;u<4;u++){const auto i=(y+v)*W+x+u;solid=solid&&!background(a,i)&&!background(b,i);for(int c=0;c<3;c++)e[c]+=int(a[i*4+c])-b[i*4+c];}if(!solid)continue;++used;for(const double v:e)blocks+=v*v/256;}if(used)d.seen=std::sqrt(blocks/(used*3.));return d;
}
static void save(const std::string& path,const Pixels& p){std::ofstream f(path,std::ios::binary);f<<"P6\n"<<W<<" "<<H<<"\n255\n";for(std::size_t i=0;i<p.size();i+=4)f.write(reinterpret_cast<const char*>(&p[i]),3);}
int main(int argc,char** argv)try{
    if(argc<4)throw std::runtime_error("arguments");const bool validation=argc>4;const std::string out=argv[3];nlohmann::json report;
    d3d12::Device gpu(DeviceDriver::Hardware,validation);Renderer r(gpu,W,H);char name[256]{};WideCharToMultiByte(CP_UTF8,0,gpu.adapter.Description,-1,name,255,nullptr,nullptr);report["gpu"]=name;report["resolution"]={W,H};report["debugLayer"]=gpu.debug;
    const auto t0=std::chrono::steady_clock::now();auto source=hb::dense::decode(hb::dense::readFile(argv[1]));report["decodeMs"]=std::chrono::duration<double,std::milli>(std::chrono::steady_clock::now()-t0).count();report["sourceTriangles"]=source.info.sourceTriangles;report["clusters"]=source.info.clusterCount;
    auto dense=r.createDenseMesh(std::move(source.info),source.vertices,source.indices,source.clusters,std::move(source.uv1));report["bytes"]=dense.dense->bytes();
    Renderer::Mesh full;{std::ifstream f(argv[2],std::ios::binary);std::uint32_t n[2]{};f.read(reinterpret_cast<char*>(n),8);std::vector<SceneVertex> v(n[0]);std::vector<std::uint32_t> i(n[1]);f.read(reinterpret_cast<char*>(v.data()),std::streamsize(v.size()*sizeof(SceneVertex)));f.read(reinterpret_cast<char*>(i.data()),std::streamsize(i.size()*4));if(!f)throw std::runtime_error("full mesh dump");full=r.createMesh(v,i);}
    std::vector<SceneVertex> bv;std::vector<std::uint32_t> bi;for(int axis=0;axis<3;axis++)for(int side=-1;side<=1;side+=2){const auto base=std::uint32_t(bv.size());for(int k=0;k<4;k++){SceneVertex v;const float a=k&1?1.f:-1.f,b=k&2?1.f:-1.f;v.position[axis]=float(side);v.position[(axis+1)%3]=a;v.position[(axis+2)%3]=b;v.normal={0,0,0};v.normal[axis]=float(side);bv.push_back(v);}for(const auto q:side>0?std::array<std::uint32_t,6>{0,1,3,0,3,2}:std::array<std::uint32_t,6>{0,3,1,0,2,3})bi.push_back(base+q);}const auto box=r.createMesh(bv,bi);
    SceneMaterial matte;matte.color={.75f,.7f,.6f,1};matte.roughness=.6f;Scene s{gpu,r,dense,full,box,d3d12::DenseCulling::multiply(ortho(2.2f,.1f,20),lookAt({4,5.6f,4},{0,0,0})),matte,{},{identity}};
    const auto eyeAt=[](float distance,float angle){return std::array<float,3>{distance*std::sin(angle),distance*.35f,distance*std::cos(angle)};};
    const auto stats=[&]{return r.denseCulling()->stats;};
    // 1. Moving camera: every distance against the full mesh, magenta behind.
    {auto rows=nlohmann::json::array();int n=0;for(float d=1.12f;d<60;d*=1.33f,n++){const auto eye=eyeAt(d,n*.37f);const auto view=lookAt(eye,{0,0,0});const auto truth=s.image(view,eye,false);s.image(view,eye,true);const auto got=s.image(view,eye,true);const auto e=compare(got,truth);
        // Far away many triangles share a pixel, so one frame of the full mesh is noise itself. settled compares the averages of
        // 16 sub-pixel camera shifts (what temporal anti-aliasing shows); noise is how far one full frame is from its average.
        const auto average=[&](bool useDense){std::vector<unsigned> sum(truth.size());for(int k=0;k<16;k++){const float px=d*.0016f;const auto shifted=lookAt(eye,{px*(float(k%4)-1.5f)/4,px*(float(k/4)-1.5f)/4,0});if(useDense)s.frame(shifted,eye,true,false),r.finish(),r.present(0);const auto one=s.image(shifted,eye,useDense);for(std::size_t i=0;i<sum.size();i++)sum[i]+=one[i];}Pixels out(sum.size());for(std::size_t i=0;i<sum.size();i++)out[i]=static_cast<typename Pixels::value_type>((sum[i]+8)/16);return out;};
        const auto calm=average(false);const double settled=compare(average(true),calm).seen,noise=compare(truth,calm).seen;
        for(int k=0;k<4;k++){s.frame(view,eye,true,false);r.finish();r.present(0);}
        rows.push_back({{"distance",d},{"leaks",e.leaks},{"extra",e.extra},{"seen",e.seen},{"settled",settled},{"noise",noise},{"rms",e.rms},{"changed",e.changed},{"triangles",stats().triangles},{"clusters",stats().clusters},{"occluded",stats().occludedClusters}});if(n==0||n==5||n==10){save(out+"/full-"+std::to_string(n)+".ppm",truth);save(out+"/dense-"+std::to_string(n)+".ppm",got);}}report["sweep"]=rows;}
    // 2. Popping: tiny camera steps; the picture may only change as much as the full mesh's own picture changes.
    {double most=0;std::size_t leaks=0;Pixels last,lastTruth;for(int i=0;i<40;i++){const float d=1.6f*std::pow(1.012f,float(i));const auto eye=eyeAt(d,.6f);const auto view=lookAt(eye,{0,0,0});const auto got=s.image(view,eye,true),truth=s.image(view,eye,false);const auto e=compare(got,truth);leaks+=e.leaks;if(i)most=std::max(most,compare(got,last).seen-compare(truth,lastTruth).seen);last=got;lastTruth=truth;}report["popping"]={{"steps",40},{"leaks",leaks},{"extraChangeRms",most}};}
    // 3. Shadows on a floor and on the mesh itself.
    {s.blockers={{[]{auto m=place(0,-1.5f,0);m[0]=m[10]=6;m[5]=.3f;return m;}(),true}};const auto eye=eyeAt(4,.5f);const auto view=lookAt(eye,{0,-.4f,0});const auto lit=s.image(view,eye,false,false),truth=s.image(view,eye,false,true);s.image(view,eye,true,true);const auto got=s.image(view,eye,true,true);const auto e=compare(got,truth);report["shadow"]={{"seen",e.seen},{"rms",e.rms},{"changed",e.changed},{"leaks",e.leaks},{"shadowed",compare(lit,truth).changed}};save(out+"/shadow-full.ppm",truth);save(out+"/shadow-dense.ppm",got);s.blockers.clear();}
    // 4. Occlusion: a wall hides most copies, then disappears between two frames; nothing may be missing in that frame.
    {s.places.clear();for(int i=0;i<25;i++)s.places.push_back(place(float(i%5-2)*2.4f,0,float(-(i/5))*2.4f-3));const std::array<float,3> eye{0,1.5f,6};const auto view=lookAt(eye,{0,0,-4});auto wall=place(0,0,1.5f,1);wall[0]=9;wall[5]=9;wall[10]=.05f;
        s.blockers={{wall,true}};for(int i=0;i<6;i++){s.frame(view,eye,true,false);r.finish();r.present(0);}const auto hidden=stats();const double cold=s.milliseconds(view,eye,true,false),plain=s.milliseconds(view,eye,false,false),behind=s.milliseconds(view,eye,true,false);
        s.blockers.clear();const auto got=s.image(view,eye,true),truth=s.image(view,eye,false);const auto e=compare(got,truth);for(int i=0;i<4;i++){s.frame(view,eye,true,false);r.finish();r.present(0);}
        report["occlusion"]={{"copies",25},{"trianglesBehindWall",hidden.triangles},{"occludedClusters",hidden.occludedClusters},{"trianglesVisible",stats().triangles},{"revealLeaks",e.leaks},{"revealSeen",e.seen},{"denseMsBehindWallFirst",cold},{"denseMsBehindWall",behind},{"fullMsBehindWall",plain},{"denseMsVisible",s.milliseconds(view,eye,true,false)},{"fullMsVisible",s.milliseconds(view,eye,false,false)}};save(out+"/reveal.ppm",got);
        // Occlusion must not remove anything while the camera flies through the copies: compared with the same clusters unculled.
        double worst=0;std::size_t leaks=0;for(int i=0;i<16;i++){const std::array<float,3> at{std::sin(i*.5f)*3,.8f,6-i*.9f};const auto v=lookAt(at,{0,0,at[2]-3});const auto a=s.image(v,at,true);const auto b=s.image(v,at,false);r.setDenseQuality(1,false);const auto open=s.image(v,at,true);r.setDenseQuality(1,true);worst=std::max(worst,compare(a,b).seen);leaks+=compare(a,open).leaks;}report["flight"]={{"frames",16},{"leaks",leaks},{"worstSeen",worst}};s.places={identity};}
    // 5. GPU time against the plain mesh.
    if(!validation){auto rows=nlohmann::json::array();for(const auto& [label,d]:{std::pair<const char*,float>{"near",1.3f},{"middle",5.f},{"far",40.f}})for(const bool shadow:{false,true}){const auto eye=eyeAt(d,.6f);const auto view=lookAt(eye,{0,0,0});const double a=s.milliseconds(view,eye,true,shadow);const auto n=stats();const double b=s.milliseconds(view,eye,false,shadow);rows.push_back({{"view",label},{"distance",d},{"shadow",shadow},{"denseMs",a},{"fullMs",b},{"triangles",n.triangles},{"shadowTriangles",n.shadowTriangles}});}report["gpuTime"]=rows;}
    r.finish();report["validationErrors"]=validationErrors(gpu);std::cout<<report.dump()<<std::endl;return 0;
}catch(const std::exception& e){std::cerr<<e.what()<<std::endl;return 1;}
