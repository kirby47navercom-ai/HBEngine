// Holds a frame time by changing the render scale first and, when allowed, the quality level after it.
// It never swings between two states: the median of a window decides (one slow frame changes nothing), going up needs a
// forecast that still leaves room, and a step up that had to be taken back makes the next try wait longer.
// ponytail: only GPU time counts; lowering quality does not help a game that is held up by its scripts, and state() says so.
export const qualityLevels=['low','medium','high','epic'];
const WINDOW=30,HOLD=.95,ROOM=.82,GOAL=.8,CALM=4,SETTLE=5;
export class AdaptiveQuality{
  constructor(){this.configure({});}
  // scale/quality: the configured (highest) values. adaptScale, adaptQuality: what may change. minScale, minQuality: limits.
  configure({targetMs=0,scale=1,minScale=.5,quality=3,minQuality=0,adaptScale=false,adaptQuality=false}){
    const next={targetMs,maxScale:scale,minScale:Math.min(scale,minScale),maxQuality:quality,minQuality:Math.min(quality,minQuality),adaptScale:!!adaptScale,adaptQuality:!!adaptQuality},key=JSON.stringify(next);if(key===this.key)return;this.key=key;Object.assign(this,next);
    this.active=(this.adaptScale||this.adaptQuality)&&targetMs>0;this.scale=this.adaptScale?Math.min(scale,Math.max(this.minScale,this.scale??scale)):scale;this.quality=this.adaptQuality?Math.min(quality,Math.max(this.minQuality,this.quality??quality)):quality;
    this.samples=[];this.skip=SETTLE;this.calm=0;this.wait=CALM;this.raised=0;this.windows=0;this.gain=new Map();this.pending=null;this.changes=0;this.last=null;this.reason=this.active?'measuring':'off';
  }
  // GPU time of one frame. True when scale or quality changed.
  sample(ms){
    if(!this.active||!(ms>0))return false;if(this.skip>0){this.skip--;return false;}// frames in flight still show the old settings
    this.samples.push(ms);if(this.samples.length<WINDOW)return false;const median=this.samples.sort((a,b)=>a-b)[WINDOW>>1],t=this.targetMs;this.samples=[];this.gpuMs=median;this.windows++;
    // What a quality step saved, for the forecast of the way back.
    if(this.pending){this.gain.set(this.pending.level,Math.min(1,median/this.pending.ms));this.pending=null;}
    if(median>t*HOLD){
      this.calm=0;if(this.raised&&this.windows-this.raised<=20)this.wait=Math.min(64,this.wait*2);this.raised=0;
      if(this.adaptScale&&this.scale>this.minScale)return this.change({scale:Math.max(this.minScale,Math.min(this.scale-.05,this.scale*Math.sqrt(GOAL*t/median)))},'over');
      if(this.adaptQuality&&this.quality>this.minQuality){this.pending={level:this.quality,ms:median};return this.change({quality:this.quality-1},'over');}
      this.reason='limit';return false;
    }
    const lower=this.quality<this.maxQuality,next=this.scale<this.maxScale?{scale:Math.min(this.maxScale,this.scale+.05)}:lower?{quality:this.quality+1}:null;
    if(!next){this.reason='full';this.calm=0;return false;}
    const forecast=next.scale?median*(next.scale/this.scale)**2:median/(this.gain.get(next.quality)??.7);
    if(forecast>t*ROOM){this.reason='holding';this.calm=0;return false;}
    this.reason='holding';if(++this.calm<this.wait)return false;this.calm=0;this.raised=this.windows;return this.change(next,'room');
  }
  change({scale=this.scale,quality=this.quality},reason){scale=Math.round(scale*100)/100;if(scale===this.scale&&quality===this.quality)return false;Object.assign(this,{scale,quality,reason});this.skip=SETTLE;this.changes++;return true;}
  state(){return {active:this.active,quality:qualityLevels[this.quality],renderScale:this.scale,targetMs:Math.round(this.targetMs*100)/100,gpuMs:this.gpuMs??0,reason:this.reason,atLimit:this.reason==='limit',changes:this.changes};}
}
// Picks the first quality level from a short measurement, from the highest level down: the first whose GPU time leaves
// room under the target. A level that keeps missing goes one down until the lowest.
export class QualityChoice{
  constructor(quality,targetMs){Object.assign(this,{quality,targetMs,samples:[],skip:10,done:false,measured:[]});}
  // The level to draw next; done is set when it is the choice.
  sample(ms){if(this.done||!(ms>0))return this.quality;if(this.skip>0){this.skip--;return this.quality;}this.samples.push(ms);if(this.samples.length<20)return this.quality;
    const median=this.samples.sort((a,b)=>a-b)[10];this.samples=[];this.measured.push({quality:qualityLevels[this.quality],gpuMs:Math.round(median*100)/100});if(median<=this.targetMs*.85||this.quality===0){this.done=true;return this.quality;}this.skip=SETTLE;return --this.quality;}
}
