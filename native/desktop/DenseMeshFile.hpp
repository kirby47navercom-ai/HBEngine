#pragma once
// Reads the .hbdense format written by tools/dense-mesh-core.mjs (encodeDenseMesh).
#include <HBEngine/SceneRenderD3D12.hpp>
#include <nlohmann/json.hpp>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <vector>
namespace hb::dense {
struct Source {std::vector<hb::gpu::SceneVertex> vertices;std::vector<std::array<float,2>> uv1;std::vector<std::uint32_t> indices;std::vector<hb::gpu::d3d12::DenseCluster> clusters;hb::gpu::d3d12::DenseClusters info;};
inline std::vector<std::uint8_t> readFile(const std::string& path){
    std::ifstream file(std::filesystem::u8path(path),std::ios::binary|std::ios::ate);if(!file)throw std::runtime_error("Dense mesh file missing");
    const auto size=std::streamoff(file.tellg());if(size<12||size>(std::streamoff(1)<<30))throw std::runtime_error("Dense mesh file size invalid");
    std::vector<std::uint8_t> bytes(static_cast<std::size_t>(size));file.seekg(0);if(!file.read(reinterpret_cast<char*>(bytes.data()),size))throw std::runtime_error("Dense mesh file unreadable");return bytes;
}
// skip: bytes before the format (the cache stores a 64-character checksum first).
inline Source decode(const std::vector<std::uint8_t>& bytes,std::size_t skip=0){
    const auto fail=[](const char* why){throw std::runtime_error(std::string("Dense mesh data invalid: ")+why);};
    if(bytes.size()<skip+12||std::memcmp(bytes.data()+skip,"HBDENSE1",8))fail("signature");
    std::uint32_t head=0;std::memcpy(&head,bytes.data()+skip+8,4);if(std::uint64_t(head)+skip+12>bytes.size())fail("header");
    const auto json=nlohmann::json::parse(bytes.data()+skip+12,bytes.data()+skip+12+head);if(json.at("version")!=1)fail("version");const std::size_t base=skip+12+head;
    struct Section {const std::uint8_t* data=nullptr;std::size_t size=0;};
    const auto section=[&](const char* name,std::uint64_t expected){const auto& all=json.at("sections");if(!all.contains(name))return Section{};const auto at=all.at(name)[0].get<std::uint64_t>(),size=all.at(name)[1].get<std::uint64_t>();if(at>bytes.size()||size>bytes.size()||base+at+size>bytes.size()||(expected&&size!=expected))fail(name);return Section{bytes.data()+base+at,static_cast<std::size_t>(size)};};
    const auto vertices=json.at("vertices").get<std::uint32_t>(),count=json.at("indexCount").get<std::uint32_t>(),clusters=json.at("clusterCount").get<std::uint32_t>();
    if(!vertices||!count||count%3||!clusters||vertices>24000000||count>100000000||clusters>count)fail("counts");
    Source out;out.vertices.resize(vertices);
    const auto position=section("positions",vertices*12ull),normal=section("normals",vertices*12ull),uv=section("uvs",vertices*8ull),uv1=section("uvs1",vertices*8ull),color=section("colors",vertices*16ull),table=section("clusters",clusters*80ull),packed=section("indices",0);
    if(!position.data||!normal.data||!uv.data||!table.data||!packed.data)fail("sections");
    for(std::size_t i=0;i<vertices;i++){auto& v=out.vertices[i];std::memcpy(v.position.data(),position.data+i*12,12);std::memcpy(v.normal.data(),normal.data+i*12,12);std::memcpy(v.uv.data(),uv.data+i*8,8);if(color.data)std::memcpy(v.color.data(),color.data+i*16,16);}
    if(uv1.data){out.uv1.resize(vertices);std::memcpy(out.uv1.data(),uv1.data,uv1.size);}
    out.indices.resize(count);std::size_t at=0;std::int64_t last=0;
    for(auto& index:out.indices){std::uint64_t z=0;for(int shift=0;;shift+=7){if(at>=packed.size||shift>35)fail("indices");const auto b=packed.data[at++];z|=std::uint64_t(b&127)<<shift;if(!(b&128))break;}last+=(z&1)?-std::int64_t((z+1)/2):std::int64_t(z/2);if(last<0||last>=vertices)fail("index range");index=static_cast<std::uint32_t>(last);}
    out.clusters.resize(clusters);std::memcpy(out.clusters.data(),table.data,table.size);for(const auto& c:out.clusters)if(!c.count||c.count%3||std::uint64_t(c.first)+c.count>count)fail("cluster range");
    auto& info=out.info;info.vertexCount=vertices;info.indexCount=count;info.clusterCount=clusters;info.leafClusters=json.at("leafClusters").get<std::uint32_t>();info.sourceTriangles=json.at("sourceTriangles").get<std::uint64_t>();info.bounds=json.at("bounds").get<std::array<float,4>>();
    const auto& ranges=json.at("ranges");const auto& groups=json.at("fallback").at("groups");if(ranges.size()!=groups.size())fail("ranges");
    for(std::size_t i=0;i<ranges.size();i++){hb::gpu::d3d12::DenseRange r;r.first=ranges[i].at("first").get<std::uint32_t>();r.clusters=ranges[i].at("clusters").get<std::uint32_t>();r.fallbackFirst=groups[i].at("start").get<std::uint32_t>();r.fallbackCount=groups[i].at("count").get<std::uint32_t>();if(std::uint64_t(r.first)+r.clusters>clusters)fail("range");for(UINT c=0;c<r.clusters;c++)r.parentErrors.push_back(out.clusters[r.first+c].parentError);info.ranges.push_back(std::move(r));}
    return out;
}
}
