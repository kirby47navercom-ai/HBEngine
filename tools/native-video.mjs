// Script side of the native video player (native/desktop/NativeVideo.hpp decodes; prototype/features/video-runtime.js
// decides what plays). Pictures never enter this process: it sends the time to show and receives sound ranges.
export function createNativeVideos({pack,send,rects=()=>({})}){
  const clips=new Map();let layers='[]';
  const packet=(action,data)=>send('video',{action,...data});
  return {
    get size(){return clips.size;},
    async open(id,asset){
      const info=await packet('open',{id,name:asset.split('/').at(-1),...await pack.locate(asset)}).catch(async error=>{await packet('close',{id}).catch(()=>{});throw error;});
      clips.set(id,{info,busy:false,state:null});return info;
    },
    // Latest decoder state; the request for `time` is answered in time for the next frame.
    show(id,time){
      const clip=clips.get(id);if(!clip)return null;
      if(!clip.busy){clip.busy=true;packet('frame',{id,time}).then(state=>{clip.state=state;},error=>{clip.state={error:error.message};}).finally(()=>{clip.busy=false;});}
      return clip.state;
    },
    // Screen layers in drawing order. A layer with `element` follows the UI image that shows the clip.
    async layers(rows){
      const list=rows.map(({element,...row})=>element?{...row,rect:rects()[row.id]}:{...row,rect:[0,0,1,1]}).filter(row=>row.rect),text=JSON.stringify(list);
      if(text===layers)return true;layers=text;const {supported}=await packet('layers',{layers:list});return supported||!list.length;
    },
    async close(id){if(clips.delete(id))await packet('close',{id});},
    // The clip's sound as a voice source for nativeAudioRouting.
    sound({videoSound}={}){
      const audio=clips.get(videoSound)?.info.audio;if(!audio)return null;const {rate,channels,frames}=audio;
      return {rate,channels,frames,async read(cursor,channelsFor,signal){
        const count=Math.min(frames-cursor,Math.ceil(rate*.25)),{pcm}=await packet('audio',{id:videoSound,cursor,count});signal?.throwIfAborted();
        const bytes=Buffer.from(pcm,'base64'),outputs=channelsFor(count);
        for(let channel=0;channel<channels;channel++){const out=outputs[channel];for(let i=0,at=channel*2;i<count;i++,at+=channels*2)out[i]=bytes.readInt16LE(at)/32768;}
        return count;
      }};
    },
  };
}
