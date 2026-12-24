import {action,enabled,event,field,input,pin,pure} from './define.js';
const group='월드|파티션',cell=[pin('cell','셀','string'),pin('center','중심','vec3'),pin('size','크기','vec3')];
export const feature={id:'world-partition',title:'World Partition · 월드 파티션',
  ai:'Keeps one large level playable by dividing it into cells that load and unload around the players. Turn it on with the level runtime settings {worldPartition:true, partitionCellSize:128, partitionRange:256} (metres); every object is placed by itself. Parents with children and objects that refer to each other stay together, cameras, lights without a place, game rules and objects a blueprint graph names stay loaded, large terrains, foliage and navigation meshes are cut into pieces. Changes made during play (moved, destroyed, variables, components) are kept while a cell is away and are part of Save Game.',
  components:{
    WorldStreaming:{label:'World Streaming · 셀 배치',group:'월드',icon:'layers',ai:'Overrides how world partition treats this object and its children. placement auto: decided by the engine. always: never unloads. spatial: loads with its cell even if something refers to it (references read as empty while it is away). dataLayer: the object is only loaded while that data layer is on.',
      properties:{enabled:enabled(),placement:field('불러오기','select','auto',{choices:[['auto','자동'],['always','항상'],['spatial','위치에 따라']]}),dataLayer:field('데이터 레이어','text','')}},
    DataLayer:{label:'Data Layer · 데이터 레이어',group:'월드',icon:'layers',ai:'Declares a data layer of a divided level and whether it is loaded at the start. Put it on any empty object. Objects join with the dataLayer field of World Streaming; switch it during play with the node Set Data Layer.',
      properties:{enabled:enabled(),layer:field('이름','text',''),loaded:field('시작할 때 불러오기','checkbox',true)}},
    StreamingSource:{label:'Streaming Source · 불러오기 기준점',group:'월드',icon:'target',ai:'Cells load around this object as they do around the player and the camera, for example a fast vehicle, a remote player or a place that is about to be shown. radius in metres; 0 uses the loading range of the level.',
      properties:{enabled:enabled(),radius:field('반경 (m)','number',0,{min:0,max:100000})}},
  },
  nodes:[
    event('onCellLoaded','On Cell Loaded','셀을 불러왔을 때',group,cell,'Fires in every blueprint after a cell of a divided level has loaded and its objects have begun play.'),
    event('onCellUnloaded','On Cell Unloaded','셀을 내렸을 때',group,cell,'Fires in every blueprint after a cell of a divided level has left.'),
    action('dataLayerSet','Set Data Layer','데이터 레이어 켜기/끄기',group,[input('layer','이름','string',''),input('loaded','불러오기','bool',true)],[],'Loads or unloads all objects of a data layer. Loading happens over the next frames, as with cells.'),
    pure('dataLayerLoaded','Data Layer Loaded','데이터 레이어 상태',group,[input('layer','이름','string','')],[pin('return','켜짐','bool')],'True while the data layer is on.'),
    pure('worldLoadedAt','World Loaded At','이 위치를 불러왔는지',group,[input('position','위치','vec3',[0,0,0])],[pin('return','불러옴','bool')],'True when every cell at this place is loaded. Always true in a level without world partition.'),
    action('worldLoadAround','Load World Around','이 위치 미리 불러오기',group,[input('position','위치','vec3',[0,0,0]),input('radius','반경 (m)','float',64)],[],'Loads the cells within radius metres and continues when they are there. Use it right before teleporting; the game waits during the load, so show a fade or loading screen.'),
  ]};
