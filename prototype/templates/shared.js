// Paths and screen pieces shared by the sample games.
export const bp=name=>'Assets/Blueprints/'+name+'.hbblueprint.json',ui=name=>'Assets/UI/'+name+'.hbwidget.json',audio=name=>'Assets/Audio/'+name+'.wav';
export const label=(name,text,offset,more={})=>({name,type:'Text',text,offset,anchor:'center',align:'center',...more});
export const button=(name,text,offset,event,more={})=>({name,type:'Button',text,offset,anchor:'center',fontSize:26,background:'#3e5c9a',hover:'#4f74c0',pressed:'#2c4273',radius:14,on:{click:event},...more});
export const panel=(name,offset,background='#1d2740e6')=>({name,type:'Panel',anchor:'center',offset,background,radius:24,borderColor:'#ffd257',borderWidth:2});

// Steps of a scripted play-through (hbengine_play steps, test assets).
export const A='gamepad_facebutton_bottom',X='gamepad_facebutton_left',walk=(to,more={})=>({walk:to,...more}),wait=s=>({wait:s}),near=(a,b,within=2)=>({near:[a,b],within});
// A test asset that plays the game to its win: the test blueprint ends the test once the best score has been saved.
export const winTest=(stat,least,steps)=>[
  ['blueprint_write',{path:'Assets/Tests/BP_TestWin.hbblueprint.json',create:true,nodes:[
    {id:'best',key:'statGet',inputs:{name:stat}},{id:'saved',key:'greater'},{id:'if',key:'branch'},{id:'enough',key:'greater',inputs:{b:least}},{id:'check',key:'assertTrue',inputs:{message:'기록이 너무 낮아요'}},{id:'done',key:'finishTest',inputs:{message:'끝까지 깼어요'}}],
    connections:['tick -> if','best.return -> saved.a','saved.return -> if.condition','if.true -> check.exec','best.return -> enough.a','enough.return -> check.condition','check -> done']}],
  ['create_asset',{kind:'gametest',folder:'Assets/Tests',name:'T_Win'}],
  ['patch',{path:'Assets/Tests/T_Win.hbgametest.json',operations:[{op:'replace',path:'/blueprint',value:'Assets/Tests/BP_TestWin.hbblueprint.json'},{op:'replace',path:'/seconds',value:120},{op:'add',path:'/steps',value:steps}]}]];
