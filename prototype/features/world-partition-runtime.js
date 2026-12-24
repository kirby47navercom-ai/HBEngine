export const runtime={id:'world-partition',create({partition}){
  const need=()=>{if(!partition)throw Error('이 레벨은 월드 파티션이 꺼져 있어요. 레벨 실행 설정에서 worldPartition을 켜세요.');return partition;};
  return {services:{
    dataLayerSet:async(a)=>{await need().setLayer(a.layer,a.loaded!==false);return {};},
    dataLayerLoaded:a=>({return:need().layerLoaded(a.layer)}),
    worldLoadedAt:a=>({return:partition?partition.loadedAt(a.position):true}),
    worldLoadAround:async a=>{if(partition)await partition.loadAround(a.position,a.radius);return {};},
  }};
}};
