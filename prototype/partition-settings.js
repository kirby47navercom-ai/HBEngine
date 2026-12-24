// Level settings of world partition (scene.runtime). Data only: shared by the scene format, the editor and the runtime.
export const partitionFields={
  worldPartition:{label:'월드 파티션 (자동 셀 분할)',value:false},
  partitionCellSize:{label:'셀 크기 (m)',value:128,min:8,max:8192},
  partitionRange:{label:'불러올 거리 (m)',value:256,min:8,max:100000},
  partitionBudgetMs:{label:'프레임당 불러오기 시간 (ms)',value:2,min:.25,max:50},
  partitionHlod:{label:'먼 셀 대체 메시 (HLOD)',value:true},
};
export function validPartitionSettings(runtime){return Object.entries(partitionFields).every(([key,f])=>runtime[key]===undefined||(typeof f.value==='boolean'?typeof runtime[key]==='boolean':Number.isFinite(runtime[key])&&runtime[key]>=f.min&&runtime[key]<=f.max));}
export function partitionSettings(runtime){
  if(runtime?.worldPartition!==true)return null;const read=key=>runtime[key]??partitionFields[key].value,cellSize=read('partitionCellSize');
  // The plane the grid lies in: X and Z in 3D, X and Y in 2D.
  return {cellSize,range:Math.max(read('partitionRange'),cellSize/4),budgetMs:read('partitionBudgetMs'),hlod:read('partitionHlod'),axes:runtime.dimension==='2d'?[0,1]:[0,2]};
}
