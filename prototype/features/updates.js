import {action,event,input,pin,pure} from './define.js';
const g='온라인|업데이트',version=pin('version','Version','string');
export const feature={id:'updates',title:'Game Updates · 게임 업데이트',
  ai:'Lets a finished Windows game update itself from a plain web folder of the developer. The address and public key come from the distribution settings; hbengine_publish makes the files to upload. Usual flow: Check For Update, On Update Available shows version, notes and size, Download Update on the player\'s choice, On Update Ready, then Restart To Update or simply the next start. A version that does not start is taken back by itself. In the editor and in games from a store these nodes only report why they are off.',
  nodes:[
    action('updateCheck','Check For Update','업데이트 확인',g,[],[],'Asks the developer\'s web folder. Answers with On Update Available, On No Update or On Update Failed.'),
    action('updateDownload','Download Update','업데이트 내려받기',g,[input('limit','Limit KB per second (0 = project setting)','int',0)],[],'Downloads the update that was found, in the background. A stopped or broken download continues where it was.'),
    action('updateCancel','Pause Update Download','업데이트 내려받기 멈춤',g,[],[],'Stops the download and keeps what arrived.'),
    action('updateRestart','Restart To Update','다시 시작해서 업데이트',g,[],[],'Closes the game and starts it again; a ready update is applied before it opens. Save first.'),
    pure('updateInfo','Get Update Info','업데이트 정보',g,[],[pin('state','State','string'),version,pin('current','Current Version','string'),pin('notes','Notes','string'),pin('megabytes','Size MB','float'),pin('percent','Percent','float'),pin('last','Last Result','string'),pin('reason','Reason','string')],'State is idle, checking, none, available, downloading, ready, failed or off. Last Result is applied, rolledBack or failed for the update of this or an earlier start.'),
    event('onUpdateAvailable','On Update Available','새 업데이트 있음',g,[version,pin('notes','Notes','string'),pin('megabytes','Size MB','float'),pin('contentOnly','Content Only','bool')],'A newer version exists. Content Only means that no program file changes.'),
    event('onUpdateNone','On No Update','업데이트 없음',g,[version],'This version is the newest.'),
    event('onUpdateProgress','On Update Progress','업데이트 진행',g,[pin('received','Received MB','float'),pin('total','Total MB','float'),pin('percent','Percent','float')],'Twice a second while downloading.'),
    event('onUpdateReady','On Update Ready','업데이트 준비됨',g,[version],'Downloaded and checked. It is applied at the next start.'),
    event('onUpdateFailed','On Update Failed','업데이트 실패',g,[pin('step','Step (check / download)','string'),pin('reason','Reason','string')],'Nothing of the game changed.'),
  ]};
