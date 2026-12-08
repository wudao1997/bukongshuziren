// 解码后统一时间基拼接，按视频实际时长裁齐音频，避免AAC容器填充产生边界停顿。
const fs=require('fs'),path=require('path');
async function smoothConcat(files,output,{ff,probe,dir,check=()=>{}}){
 if(!files.length)throw Error('没有可拼接片段');
 if(files.length>12){const groups=[];for(let index=0;index<files.length;index+=12){const group=path.join(dir,`smooth-group-${require('crypto').randomBytes(4).toString('hex')}.mkv`);await smoothConcat(files.slice(index,index+12),group,{ff,probe,dir,check});groups.push(group);}return smoothConcat(groups,output,{ff,probe,dir,check});}
 const args=['-y'],filters=[];let duration=0;
 for(let index=0;index<files.length;index++){check();const meta=await probe(files[index]),seconds=meta.videoDurationSec||Math.round(meta.durationSec*25)/25;if(!(seconds>0))throw Error('拼接片段无有效视频时长');duration+=seconds;args.push('-threads','1','-i',files[index]);filters.push(`[${index}:v]fps=25,settb=AVTB,setpts=N/(25*TB),format=yuv420p[v${index}]`);filters.push(`[${index}:a]aresample=24000:async=1:first_pts=0,apad,atrim=duration=${seconds},asetpts=N/SR/TB[a${index}]`);}
 filters.push(files.map((_,index)=>`[v${index}][a${index}]`).join('')+`concat=n=${files.length}:v=1:a=1[v][a]`);
 const script=path.join(dir,'smooth-'+require('crypto').randomBytes(5).toString('hex')+'.txt');fs.writeFileSync(script,filters.join(';'));
 args.push('-filter_complex_script',script,'-map','[v]','-map','[a]','-c:v','libx264','-preset','fast','-threads','2','-c:a',output.endsWith('.mkv')?'pcm_s16le':'aac',output);await ff(args);return {duration};
}
module.exports={smoothConcat};
