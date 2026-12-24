// One finished build or build check as text a person can read; shown by the editor and written beside Linux and macOS games.
import {buildTargets} from '../prototype/build-profile.js';
const size=n=>n>=1<<30?(n/(1<<30)).toFixed(2)+' GB':n>=1<<20?(n/(1<<20)).toFixed(1)+' MB':Math.ceil(n/1024)+' KB';
export function buildReportText(r,{english=false}={}){
  const t=(ko,en)=>english?en:ko,lines=[],section=(title,rows)=>{if(rows.length)lines.push('','['+title+']',...rows);};
  lines.push(r.profile?.productName||'',t('대상: ','Target: ')+(buildTargets[r.target]?.label||r.target),t('화면: ','Renderer: ')+r.renderer);
  if(r.artifact||r.executable)lines.push(t('결과: ','Result: ')+(r.artifact||r.executable)+' ('+size(r.totalBytes||r.bytes)+')');else lines.push(t('검사만 했어요. 콘텐츠: ','Check only. Content: ')+r.files+t('개, ',' files, ')+size(r.bytes));
  if(r.start)lines.push(t('실행: ','Start: ')+r.start);if(r.saveFolder)lines.push(t('저장 위치: ','Saves: ')+r.saveFolder);
  if(r.bundledNode)lines.push(t('넣은 Node: ','Bundled Node: ')+(r.bundledNode.map(n=>n.system+' '+n.version).join(', ')||t('없음','none')));
  if(r.testedOnTarget===false)lines.push(t('실제 시스템 시험: 하지 않음','Run on the real system: not tested'));
  section(t('Windows 게임과 다른 점','Different from the Windows game'),(r.windowsOnly||[]).map(row=>'- '+(english?row.english:row.feature+': '+row.result)+' ('+row.where.join(', ')+')'));
  section(t('알림','Notes'),(r.warnings||[]).map(w=>'- '+w));return lines.join('\r\n')+'\r\n';
}
