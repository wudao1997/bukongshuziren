// 按配音静音同步剪视频/音频，保护每个镜头的最低展示窗口；重算字幕及原片映射。
const fs=require('fs'),path=require('path');
function keepPlan(duration,silences,keep=.32,protect=[]){
 const removed=[];
 for(const [begin,stop]of silences){let pieces=[[Math.max(0,begin+keep/2),Math.min(duration,stop-keep/2)]];for(const span of protect){pieces=pieces.flatMap(([a,b])=>span[1]<=a||span[0]>=b?[[a,b]]:[[a,Math.min(b,span[0])],[Math.max(a,span[1]),b]].filter(([x,y])=>y>x));}for(const [a,b]of pieces)if(b-a>=.08)removed.push([a,b]);}
 removed.sort((a,b)=>a[0]-b[0]);const merged=[];for(const span of removed){if(merged.length&&span[0]<=merged[merged.length-1][1])merged[merged.length-1][1]=Math.max(merged[merged.length-1][1],span[1]);else merged.push([...span]);}
 const kept=[];let cursor=0;for(const [a,b]of merged){if(a>cursor)kept.push({start:cursor,end:a});cursor=b;}if(cursor<duration)kept.push({start:cursor,end:duration});return kept;
}
function mapTime(time,mapping){let result=0;for(const part of mapping){if(time>=part.end){result=part.finalEnd;continue;}if(time>=part.start)return part.finalStart+(time-part.start)/(part.end-part.start)*(part.finalEnd-part.finalStart);return result;}return result;}
async function cutPauses({input,dir,analysis,keep,protect,ff,probe,check}){
 const meta=await probe(input),duration=meta.videoDurationSec||meta.durationSec;const plan=keepPlan(duration,analysis.silences,keep,protect);
 if(!plan.length||plan.length===1&&plan[0].start===0&&plan[0].end>=duration-.02)return {path:input,mapping:[{start:0,end:duration,finalStart:0,finalEnd:duration}],removedSeconds:0};
 const files=[],mapping=[];let cursor=0;
 for(let index=0;index<plan.length;index++){
  check();const span=plan[index],length=span.end-span.start,file=path.join(dir,`pause-kept-${index}.mp4`);await ff(['-y','-ss',String(span.start),'-i',input,'-t',String(length),'-map','0:v','-map','0:a','-vf','setpts=PTS-STARTPTS,fps=25,format=yuv420p','-af',`asetpts=PTS-STARTPTS,afade=t=in:d=0.005,afade=t=out:st=${Math.max(0,length-.005)}:d=0.005`,'-c:v','libx264','-preset','fast','-c:a','aac',file]);
  const measured=await probe(file),seconds=measured.videoDurationSec||measured.durationSec;files.push(file);mapping.push({...span,finalStart:cursor,finalEnd:cursor+seconds});cursor+=seconds;
 }
 const list=path.join(dir,'pause-list.txt');fs.writeFileSync(list,files.map(file=>`file '${file.replace(/\\/g,'/').replace(/'/g,"'\\''")}'`).join('\n'));
 const output=path.join(dir,'joined-pauses-cut.mp4');await require('./chuhaipinghuapinjie').smoothConcat(files,output,{ff,probe,dir,check});
 return {path:output,mapping,removedSeconds:Math.max(0,duration-cursor)};
}
module.exports={keepPlan,mapTime,cutPauses};
