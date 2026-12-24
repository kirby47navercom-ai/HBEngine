// Small synthesizer: game sounds and simple music written as notes, rendered to a mono 16-bit WAV. The same text always gives the same bytes.
const rate=22050,names={c:0,d:2,e:4,f:5,g:7,a:9,b:11},waves={
  sine:p=>Math.sin(p*2*Math.PI),square:p=>p%1<.5?.6:-.6,triangle:p=>1-4*Math.abs(Math.round(p-.25)-(p-.25)),saw:p=>(2*(p%1)-1)*.7};
const limits={beat:[.01,4],volume:[0,1],slide:[-48,48],decay:[.005,20],attack:[0,2]};
const frequency=note=>{const m=/^([a-g])([#b]?)([0-8])$/i.exec(note);return m?440*2**((names[m[1].toLowerCase()]+(m[2]==='#'?1:m[2]==='b'?-1:0)+12*(Number(m[3])+1)-69)/12):null;};
export const soundHelp='{"layers":[{"wave":"square","notes":"C5 E5 G5:2 -","beat":0.1,"volume":0.5,"slide":0,"decay":0.2}]}. wave: sine, square, triangle, saw, noise. notes: names C0-B8 with # or b, "-" is a rest, ":2" lasts two beats. beat: seconds per note. slide: semitones the pitch moves during a note. decay: seconds until a note fades to a third. Layers play together.';
export function synthesizeSound(sound){
  const layers=sound?.layers||(sound?.notes?[sound]:null);if(!Array.isArray(layers)||!layers.length||layers.length>8)throw Error('sound는 1~8개 layers로 적으세요. 예: '+soundHelp);
  const parsed=layers.map((layer,index)=>{
    const where='layers['+index+']',{wave='square',notes,...numbers}=layer,settings={beat:.15,volume:.5,slide:0,attack:.004,...numbers};
    if(wave!=='noise'&&!Object.hasOwn(waves,wave))throw Error(where+'.wave는 sine, square, triangle, saw, noise 중에서 고르세요.');
    for(const [key,value] of Object.entries(settings)){const range=limits[key];if(!range)throw Error(where+': "'+key+'" 항목은 없어요. 쓸 수 있는 항목: wave, notes, '+Object.keys(limits).join(', '));if(!Number.isFinite(value)||value<range[0]||value>range[1])throw Error(where+'.'+key+'는 '+range.join('~')+'이에요.');}
    let at=0;const rows=String(notes??'').trim().split(/\s+/).filter(Boolean).map(text=>{const [note,beats='1']=text.split(':'),length=Number(beats)*settings.beat,pitch=note==='-'?0:frequency(note);if(pitch===null||!(length>0))throw Error(where+'.notes: "'+text+'"를 "C5", "F#4:2", "-"처럼 적으세요.');const row={pitch,start:at,length};at+=length;return row;});
    if(!rows.length)throw Error(where+'.notes에 음을 적으세요. 예: "C5 E5 G5"');return {wave,rows,length:at,...settings};
  });
  const seconds=Math.max(...parsed.map(l=>l.length));if(seconds>120)throw Error('소리는 120초까지 만들 수 있어요. 지금 '+seconds.toFixed(1)+'초예요.');
  const mix=new Float64Array(Math.ceil(seconds*rate));
  for(const layer of parsed){let seed=1;for(const {pitch,start,length} of layer.rows){if(!pitch)continue;
    const first=Math.round(start*rate),count=Math.min(mix.length-first,Math.round(length*rate)),decay=layer.decay??length*.6;let phase=0,held=0,last=-1;
    for(let i=0;i<count;i++){const t=i/rate;phase+=pitch*2**(layer.slide*t/length/12)/rate;let value;
      if(layer.wave==='noise'){const step=Math.floor(phase*8);if(step!==last){last=step;seed=(seed*1103515245+12345)%2147483648;held=seed/1073741824-1;}value=held*.7;}else value=waves[layer.wave](phase);
      mix[first+i]+=value*layer.volume*Math.exp(-t/decay)*Math.min(1,layer.attack?t/layer.attack:1)*Math.min(1,(count-i)/(rate*.004));}}}
  const bytes=new Uint8Array(44+mix.length*2),view=new DataView(bytes.buffer),text=(at,value)=>{for(let i=0;i<value.length;i++)bytes[at+i]=value.charCodeAt(i);};
  text(0,'RIFF');view.setUint32(4,36+mix.length*2,true);text(8,'WAVEfmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,rate,true);view.setUint32(28,rate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);text(36,'data');view.setUint32(40,mix.length*2,true);
  for(let i=0;i<mix.length;i++)view.setInt16(44+i*2,Math.round(Math.tanh(mix[i])*32000),true);return {bytes,seconds};
}
