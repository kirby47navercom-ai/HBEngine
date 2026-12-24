// Paths and screen pieces shared by the sample games.
export const bp=name=>'Assets/Blueprints/'+name+'.hbblueprint.json',ui=name=>'Assets/UI/'+name+'.hbwidget.json',audio=name=>'Assets/Audio/'+name+'.wav';
export const label=(name,text,offset,more={})=>({name,type:'Text',text,offset,anchor:'center',align:'center',...more});
export const button=(name,text,offset,event,more={})=>({name,type:'Button',text,offset,anchor:'center',fontSize:26,background:'#3e5c9a',hover:'#4f74c0',pressed:'#2c4273',radius:14,on:{click:event},...more});
export const panel=(name,offset,background='#1d2740e6')=>({name,type:'Panel',anchor:'center',offset,background,radius:24,borderColor:'#ffd257',borderWidth:2});
