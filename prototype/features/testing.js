// Automatic tests of the user's own game: assertion nodes for .hbgametest.json runs (tools/project-tests.mjs).
// They only report during a test run or as a log line in the editor, and packaging removes them (test-assets.js).
import {action,input} from './define.js';
const text=()=>input('message','Message','string','');
export const feature={id:'testing',title:'Automatic Tests · 자동 테스트',ai:'Assertion nodes for automated tests of the game. Create a "gametest" asset (scene, optional test blueprint, inputs, time limit) and run it with hbengine_play tests; the nodes are removed from packaged games.',components:{},nodes:[
  action('assertTrue','Assert True','참인지 검사','테스트',[input('condition','Condition','bool',false),text()],[],'Fails the running test when condition is false, with message and this node; the game keeps running.'),
  action('assertEqual','Assert Equal','같은지 검사','테스트',[input('actual','Actual','any'),input('expected','Expected','any'),text()],[],'Fails the running test when two values of the same type differ. Use Assert Near for float and Assert Near (Vector) for positions.'),
  action('assertNear','Assert Near','가까운 수인지 검사','테스트',[input('actual','Actual','float',0),input('expected','Expected','float',0),input('tolerance','Tolerance','float',.001),text()],[],'Fails the running test when actual differs from expected by more than tolerance.'),
  action('assertNearVector','Assert Near (Vector)','가까운 위치인지 검사','테스트',[input('actual','Actual','vec3'),input('expected','Expected','vec3'),input('tolerance','Tolerance','float',.01),text()],[],'Fails the running test when two vec3 values are farther apart than tolerance (metres for positions).'),
  action('finishTest','Finish Test','테스트 끝내기','테스트',[text()],[],'Ends the running test. It passes when no assertion failed. A test that never gets here fails at its time limit unless its asset has passAtEnd.'),
  action('failTest','Fail Test','테스트 실패','테스트',[text()],[],'Ends the running test as failed with message.'),
]};
