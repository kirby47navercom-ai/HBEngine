import {action,event,pin,pure} from './define.js';
const g='온라인|콘텐츠 팩',pack=pin('pack','Content Pack ID','string');
export const feature={id:'packs',title:'Content Packs · 콘텐츠 팩·DLC',
  ai:'DLC and content packs: folders of the project that are built separately (hbengine_publish pack) and add levels, blueprints, assets and data to an installed game. Packs with "mount on start" are ready before the first level; others by Mount Content Pack. After mounting, use its assets by path like any other: Open Level, spawn, data tables. A missing pack never breaks a save. In the editor the packs are plain project folders and only the mounted state is played.',
  nodes:[
    pure('contentPackList','Get Content Packs','콘텐츠 팩 목록',g,[],[pin('return','Pack IDs','string',true)],'Every pack that is installed or named in the distribution settings.'),
    pure('contentPackInfo','Get Content Pack Info','콘텐츠 팩 정보',g,[pack],[pin('mounted','Mounted','bool'),pin('state','State','string'),pin('title','Title','string'),pin('version','Version','string'),pin('reason','Reason','string'),pin('unsigned','Unsigned Mod','bool')],'State is mounted, installed (ready to mount), missing, incompatible (wrong game version) or invalid (changed, damaged or not signed by the developer). Reason explains the last three.'),
    pure('contentPackAssets','Get Content Pack Assets','콘텐츠 팩 에셋 목록',g,[pack,pin('kind','Kind (scene, blueprint, prefab, data …; empty = all)','string')],[pin('return','Asset Paths','string',true)],'Asset paths of a mounted pack, for example its scenes for a level menu.'),
    action('contentPackMount','Mount Content Pack','콘텐츠 팩 연결',g,[pack],[],'Checks signature, game version and ownership, then adds the pack\'s assets. On Content Pack Mounted or On Content Pack Failed answers.'),
    action('contentPackUnmount','Unmount Content Pack','콘텐츠 팩 분리',g,[pack],[],'Removes the pack\'s assets. Refused while the level or an object uses one of them: open a level of the base game first.'),
    event('onContentPackMounted','On Content Pack Mounted','콘텐츠 팩 연결됨',g,[pack,pin('title','Title','string')],'The assets of the pack can be used now.'),
    event('onContentPackUnmounted','On Content Pack Unmounted','콘텐츠 팩 분리됨',g,[pack],'The assets of the pack are gone.'),
    event('onContentPackFailed','On Content Pack Failed','콘텐츠 팩 실패',g,[pack,pin('reason','Reason','string')],'The pack could not be mounted or unmounted.'),
  ]};
