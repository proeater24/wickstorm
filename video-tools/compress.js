// Mediabunny source: https://github.com/Vanilagy/mediabunny/tree/v1.66.8 (MPL-2.0)
import { Input, BlobSource, ALL_FORMATS, Output, BufferTarget, Mp4OutputFormat, WebMOutputFormat, Conversion, canEncodeVideo, canEncodeAudio } from 'mediabunny';

export async function compress(file, progress, signal) {
  const input = new Input({ source:new BlobSource(file), formats:ALL_FORMATS });
  try {
    const track=await input.getPrimaryVideoTrack();
    if(!track || !await track.canDecode()) throw Error('Choose a video this browser can decode.');
    const audio=await input.getPrimaryAudioTrack();
    const duration=await input.computeDuration();
    if(!(duration>0 && duration<=120.1)) throw Error('Trim this clip to two minutes or less.');
    const w=await track.getDisplayWidth(), h=await track.getDisplayHeight();
    for(let pass=0;pass<2;pass++){
      signal.throwIfAborted();
      const bitrate=Math.min(pass?1200000:3000000,Math.floor((pass?15300000:20700000)/duration)-(audio?48000:0));
      const max=pass?480:bitrate>1200000?1280:bitrate>500000?854:bitrate>240000?640:426;
      const ratio=Math.min(1,max/Math.max(w,h));
      const even=n=>Math.max(2,2*Math.round(n*ratio/2));
      const size={width:even(w),height:even(h)};
      const mp4=await canEncodeVideo('avc',{...size,bitrate})&&(!audio||await canEncodeAudio('aac',{bitrate:48000,numberOfChannels:1,sampleRate:48000}));
      const output=new Output({format:mp4?new Mp4OutputFormat():new WebMOutputFormat(),target:new BufferTarget()});
      const job=await Conversion.init({input,output,tracks:'primary',tags:{},showWarnings:false,
        video:{...size,fit:'contain',allowTransformationMetadata:false,codec:mp4?'avc':'vp8',bitrate,frameRate:bitrate<300000?15:24,forceTranscode:true},
        audio:{codec:mp4?'aac':'opus',bitrate:48000,numberOfChannels:1,sampleRate:48000,forceTranscode:true}});
      if(!job.isValid || job.discardedTracks.length)throw Error('Compression unavailable for this format. Try a smaller MP4 or WebM.');
      const stop=()=>job.cancel().catch(()=>{});
      job.onProgress=p=>progress((pass?'Optimising':'Compressing')+' · '+Math.round(p*100)+'%');
      signal.throwIfAborted();
      signal.addEventListener('abort',stop,{once:true});
      try{await job.execute();}finally{signal.removeEventListener('abort',stop);}
      const blob=new Blob([output.target.buffer],{type:mp4?'video/mp4':'video/webm'});
      if(blob.size<=3000000)return blob;
    }
    throw Error('This clip is still too large. Shorten it and try again.');
  } finally {input.dispose();}
}
