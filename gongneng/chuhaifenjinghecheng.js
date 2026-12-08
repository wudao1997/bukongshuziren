// 将完整句子片段按镜头/人脸时间分流：口型或原画面配音，任何回退都不丢弃画面。
const fs=require('fs'),path=require('path');
function intersectPlan(analysis,start,end,length){
 const source=analysis?.segments||[],cuts=new Set([start,end]);
 for(const part of source){if(part.start>start&&part.start<end)cuts.add(part.start);if(part.end>start&&part.end<end)cuts.add(part.end);}
 const points=[...cuts].sort((a,b)=>a-b);return points.slice(0,-1).map((point,index)=>{const stop=points[index+1],middle=(point+stop)/2,part=source.find(item=>item.start<=middle&&item.end>=middle);return {sourceStart:point,sourceEnd:stop,start:(point-start)/(end-start)*length,end:(stop-start)/(end-start)*length,lip:!!part?.lip,shot:part?.shot??-1,reason:part?.reason||'检测未覆盖，保留原画面'};});
}
async function renderHybrid({input,start,end,length,analysis,dir,index,ff,probe,lip,model,jobId,check,report,health,keys=[],cacheKey=''}){
 const plan=intersectPlan(analysis,start,end,length),parts=[],events=[];let offset=0;
 const cacheFile=path.join(dir,`scene-cache-${index}.json`),signature=require('crypto').createHash('sha256').update(cacheKey+JSON.stringify(plan)).digest('hex');let cache={signature,parts:[]};
 try{const saved=JSON.parse(fs.readFileSync(cacheFile,'utf8'));if(saved.signature===signature)cache=saved;}catch{}
 if(cache.disabled)health.disabled=true;
 for(let number=0;number<plan.length;number++){
  check();const part=plan[number],seconds=part.end-part.start,base=path.join(dir,`scene-${index}-${number}.mp4`);
  const cached=cache.parts[number];if(cached&&fs.existsSync(cached.video)){const measured=await probe(cached.video),seconds=measured.videoDurationSec||measured.durationSec;if(seconds>0){parts.push(cached.video);const event={...part,mode:cached.mode,reason:cached.reason+'（复用缓存）',finalStart:offset,finalEnd:offset+seconds};events.push(event);offset+=seconds;report(event);continue;}}
  await ff(['-y','-ss',String(part.start),'-i',input,'-t',String(seconds),'-map','0:v','-map','0:a','-vf','fps=25,format=yuv420p','-c:v','libx264','-preset','fast','-c:a','aac',base]);
  let video=base,mode='voice',reason=part.reason;
  if(part.lip&&!health.disabled&&seconds>=.3){
   const wav=path.join(dir,`scene-${index}-${number}.wav`);await ff(['-y','-i',base,'-vn','-c:a','pcm_s16le',wav]);
   try{
    const result=await lip(base,wav,model,jobId+`-lip-${index}-${number}`);check();if(!result?.ok||!result.videoPath||!fs.existsSync(result.videoPath))throw Error(result?.message||'口型没有输出可用视频');
    const generated=await probe(result.videoPath),original=await probe(base);if(!Number.isFinite(generated.durationSec)||Math.abs(generated.durationSec-seconds)>.25)throw Error('口型输出时长不匹配，回退原画面');
    if(original.width&&generated.width&&Math.abs(original.width/original.height-generated.width/generated.height)>.02)throw Error('口型输出画面比例变化，回退完整原画面');
    const normalized=path.join(dir,`scene-lip-${index}-${number}.mp4`);
    await ff(['-y','-i',result.videoPath,'-i',base,'-map','0:v','-map','1:a','-t',String(seconds),'-vf',(original.width?`scale=${original.width}:${original.height},setsar=1,`:'')+'fps=25,format=yuv420p','-c:v','libx264','-preset','fast','-c:a','aac',normalized]);video=normalized;mode='lip';reason='人脸片段口型完成';
   }catch(error){
    check();mode='fallback';reason=String(error.message||error);for(const key of keys)if(key)reason=reason.split(String(key)).join('[凭证已隐藏]');reason=reason.slice(0,400);
    if(/429|401|403|quota|额度|欠费|CUDA|memory|No module|DLL|timeout|timed.?out|fetch failed|ECONNRESET/i.test(reason))health.disabled=true;
   }
  }else if(part.lip&&health.disabled)reason='当前任务口型服务异常，后续人脸片段仅配音';
  const measured=await probe(video);if(!(measured.durationSec>0))throw Error('分镜片段无有效时长');
  const actualSeconds=measured.videoDurationSec||measured.durationSec;parts.push(video);events.push({...part,mode,reason,finalStart:offset,finalEnd:offset+actualSeconds});offset+=actualSeconds;report(events[events.length-1]);
  cache.parts[number]={video,mode,reason};cache.disabled=health.disabled;fs.writeFileSync(cacheFile+'.tmp',JSON.stringify(cache));fs.renameSync(cacheFile+'.tmp',cacheFile);
 }
 const list=path.join(dir,`scene-list-${index}.txt`);fs.writeFileSync(list,parts.map(file=>`file '${file.replace(/\\/g,'/').replace(/'/g,"'\\''")}'`).join('\n'));
 const output=path.join(dir,`scene-joined-${index}.mp4`);await require('./chuhaipinghuapinjie').smoothConcat(parts,output,{ff,probe,dir,check});
 return {videoPath:output,events};
}
module.exports={intersectPlan,renderHybrid};
