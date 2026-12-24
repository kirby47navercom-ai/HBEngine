// Everything about getting a finished game to players, in one project asset (.hbdistribution.json, named by the project
// file as "distribution"): the store platform, achievements, statistics, leaderboards, remote updates and content packs.
// It never goes into the package as an asset; the parts a game needs are copied into the package manifest.
import {validProjectPath} from './project-path.js';

export const distributionSuffix='.hbdistribution.json';
export const distributionType={label:'배포·스토어 설정',prefix:'DS_',group:'프로젝트',editorOnly:true};
// The developer puts Valve's file here; the engine never ships, downloads or commits it.
export const steamLibraryPath='Platform/Steam/steam_api64.dll';
export const defaultDistribution=name=>({version:1,name,
  platform:{provider:'local',steamAppId:0,steamRequired:false},
  achievements:[],stats:[],leaderboards:[],
  update:{url:'',publicKey:'',checkOnStart:false,limitKBps:0,notes:''},
  packs:[],allowUnsignedPacks:false});
// What a new row of each list starts with (the editor's list size field and AI tools use it).
export const distributionRows={
  achievements:i=>({id:'ACHIEVEMENT_'+i,title:'',description:'',hidden:false,stat:'',goal:0}),
  stats:i=>({id:'stat_'+i,title:'',type:'int'}),
  leaderboards:i=>({id:'board_'+i,title:'',order:'descending',display:'number'}),
  packs:i=>({id:'pack'+i,title:'',version:'1.0.0',folder:'Assets/Packs/Pack'+i,minGame:'0.0.0',maxGame:'',steamAppId:0,mountOnStart:true}),
};
export const distributionChoices={provider:[['local','로컬 (스토어 없음)'],['steam','Steam']],type:[['int','정수'],['float','실수']],order:[['descending','큰 값이 1등'],['ascending','작은 값이 1등']],display:[['number','숫자'],['seconds','초'],['milliseconds','밀리초']]};
export const distributionLabels={provider:'플랫폼',steamAppId:'Steam 앱 ID',steamRequired:'Steam으로만 실행',achievements:'업적',stats:'통계',leaderboards:'순위표',update:'원격 업데이트',url:'업데이트 주소',publicKey:'공개 키',checkOnStart:'시작할 때 확인',limitKBps:'내려받기 제한(KB/s, 0=없음)',notes:'새로워진 점',packs:'콘텐츠 팩·DLC',allowUnsignedPacks:'서명 없는 팩(모드) 허용',platform:'스토어 플랫폼',id:'ID',title:'이름',description:'설명',hidden:'달성 전 숨김',stat:'연결할 통계',goal:'목표 값',type:'형식',order:'순서',display:'표시',folder:'폴더',version:'버전',minGame:'최소 게임 버전',maxGame:'최대 게임 버전',mountOnStart:'시작할 때 연결'};

const plain=v=>v&&typeof v==='object'&&!Array.isArray(v),text=(v,max=400)=>typeof v==='string'&&v.length<=max&&!/[\x00-\x08\x0b-\x1f]/.test(v),bool=v=>typeof v==='boolean';
export const validPlatformId=v=>typeof v==='string'&&/^[A-Za-z0-9_.-]{1,80}$/.test(v);
export const validPackId=v=>typeof v==='string'&&/^[a-z][a-z0-9_-]{0,39}$/.test(v)&&!/^(con|prn|aux|nul|com\d|lpt\d)$/.test(v);
export const validVersion=v=>typeof v==='string'&&/^\d{1,5}(?:\.\d{1,5}){0,3}$/.test(v);
export function compareVersions(a,b){const x=a.split('.').map(Number),y=b.split('.').map(Number);for(let i=0;i<4;i++){const d=(x[i]||0)-(y[i]||0);if(d)return Math.sign(d);}return 0;}
const appId=v=>Number.isInteger(v)&&v>=0&&v<=4294967295;
function rows(list,max,label,check){
  if(!Array.isArray(list)||list.length>max)return label+'은(는) '+max+'개까지 넣을 수 있어요.';const seen=new Set();
  for(const [i,row] of list.entries()){const at=label+' '+(i+1)+'번: ';if(!plain(row))return at+'항목 형식을 확인하세요.';const problem=check(row);if(problem)return at+problem;const key=String(row.id).toLowerCase();if(seen.has(key))return at+'같은 ID가 두 번 있어요: '+row.id;seen.add(key);}
  return '';
}
const idProblem=row=>validPlatformId(row.id)?text(row.title)?'':'이름은 400자까지예요.':'ID는 영문·숫자·밑줄·점·빼기로 80자까지 적어 주세요.';
export function distributionError(data){
  if(!plain(data)||data.version!==1||!text(data.name,200)||!data.name)return '이름과 version:1이 필요해요.';
  const p=data.platform;if(!plain(p)||!['local','steam'].includes(p.provider))return 'platform.provider는 local 또는 steam이에요.';if(!appId(p.steamAppId))return 'platform.steamAppId는 Steamworks의 앱 ID 숫자예요(없으면 0).';if(!bool(p.steamRequired))return 'platform.steamRequired는 true 또는 false예요.';
  const stats=new Set((Array.isArray(data.stats)?data.stats:[]).map(s=>s?.id));
  const problem=rows(data.stats,1000,'통계',r=>idProblem(r)||(['int','float'].includes(r.type)?'':'type은 int 또는 float예요.'))
    ||rows(data.achievements,1000,'업적',r=>idProblem(r)||(!text(r.description)?'설명은 400자까지예요.':!bool(r.hidden)?'hidden은 true 또는 false예요.':typeof r.stat!=='string'||r.stat&&!stats.has(r.stat)?'연결할 통계가 통계 목록에 없어요: '+r.stat:!Number.isFinite(r.goal)||r.goal<0||r.stat&&!r.goal?'통계를 연결하면 목표 값은 0보다 커야 해요.':''))
    ||rows(data.leaderboards,200,'순위표',r=>idProblem(r)||(!['descending','ascending'].includes(r.order)?'order는 descending 또는 ascending이에요.':!['number','seconds','milliseconds'].includes(r.display)?'display는 number, seconds, milliseconds 중 하나예요.':''));
  if(problem)return problem;
  const u=data.update;if(!plain(u)||!text(u.url,500)||u.url&&!/^https?:\/\/[^\s/?#@]+\/[^\s?#]*$/.test(u.url))return 'update.url은 업데이트 파일을 올려 둘 폴더의 http(s) 주소예요. 예: https://example.com/game/';if(!text(u.publicKey,200)||u.publicKey&&!/^[A-Za-z0-9+/]{43}=$/.test(u.publicKey))return 'update.publicKey는 업데이트 키 만들기가 넣어 주는 값이에요.';if(!bool(u.checkOnStart)||!Number.isInteger(u.limitKBps)||u.limitKBps<0||u.limitKBps>10000000)return 'update.checkOnStart와 limitKBps(0~10000000)를 확인하세요.';if(u.notes!==undefined&&!text(u.notes,20000))return 'update.notes는 20000자까지예요.';if(u.url&&!u.publicKey)return '업데이트 주소를 쓰려면 먼저 업데이트 키를 만드세요.';
  const packs=rows(data.packs,200,'콘텐츠 팩',r=>!validPackId(r.id)?'ID는 영문 소문자로 시작하고 소문자·숫자·밑줄·빼기로 40자까지 적어 주세요.':!text(r.title)?'이름은 400자까지예요.':!validVersion(r.version)||!validVersion(r.minGame)||r.maxGame!==''&&!validVersion(r.maxGame)?'버전은 1.2.3 모양으로 적어 주세요.':r.maxGame&&compareVersions(r.minGame,r.maxGame)>0?'최소 게임 버전이 최대 게임 버전보다 커요.':!validProjectPath(r.folder)||!/^Assets\/[^/]/.test(r.folder)?'폴더는 Assets/ 아래여야 해요.':!appId(r.steamAppId)||!bool(r.mountOnStart)?'steamAppId와 mountOnStart를 확인하세요.':'');
  if(packs)return packs;const folders=data.packs.map(r=>r.folder.toLowerCase()+'/');if(folders.some((a,i)=>folders.some((b,j)=>i!==j&&b.startsWith(a))))return '콘텐츠 팩 폴더는 서로 겹칠 수 없어요.';
  if(!bool(data.allowUnsignedPacks))return 'allowUnsignedPacks는 true 또는 false예요.';
  return '';
}
// The pack whose folder holds this asset, if any.
export const packOfAsset=(settings,name)=>settings?.packs?.find(p=>name.startsWith(p.folder+'/'))||null;
// The part of the settings that travels inside a game package.
export function runtimeDistribution(data){const {platform,achievements,stats,leaderboards,update,packs,allowUnsignedPacks}=structuredClone(data);return {platform,achievements,stats,leaderboards,update,allowUnsignedPacks,packs:packs.map(({id,title,steamAppId,mountOnStart})=>({id,title,steamAppId,mountOnStart}))};}
