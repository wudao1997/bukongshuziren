// 从完整画面的拼接缓存本地重导出字幕，保留旧成片、沿用已有配音，不调用云端。
const fs=require('fs'),path=require('path'),{normalizeStyle,assStyle,decorateAss}=require('./chuhaizimuyangshi');
async function restyle(task,raw,services){
 const dir=task.result?.directory||task.artifacts?.directory;if(!dir)throw Error('任务缺少缓存目录');
 const joined=path.join(dir,'joined.mp4'),oldAss=path.join(dir,'captions.ass');if(!fs.existsSync(joined)||!fs.existsSync(oldAss))throw Error('完整画面缓存丢失，请重新导入原视频生成');
 const style=normalizeStyle(raw),stamp=Date.now()+'-'+require('crypto').randomBytes(3).toString('hex'),name='restyle-'+stamp+'.ass',source=fs.readFileSync(oldAss,'utf8'),hasMain=/^Dialogue: 1,/m.test(source);
 const lines=source.split(/\r?\n/).flatMap(line=>!line.startsWith('Dialogue:')?[line]:hasMain&&!line.startsWith('Dialogue: 1,')?[]:[line.replace(/^Dialogue: [01],/,'Dialogue: 0,').replace(/(Default,,0,0,0,,)\{[^}]*\}/,'$1')]).join('\n').replace(/^Style: Default,.*$/m,()=>assStyle(style));
 fs.writeFileSync(path.join(dir,name),decorateAss(lines,style));const output=path.join(dir,'英文口播视频-完整画面-'+stamp+'.mp4'),args=['-y','-i',joined],audio=task.result?.outputPath;
 if(audio&&fs.existsSync(audio))args.push('-i',audio,'-map','0:v','-map','1:a?');
 const fonts=services.fontDirectory?.();const filter='ass=filename='+name+(fonts&&fs.existsSync(fonts)?":fontsdir='"+fonts.replace(/\\/g,'/').replace(/:/g,'\\:').replace(/'/g,"'\\''")+"'":'');
 args.push('-vf',filter,'-c:v','libx264','-preset','fast','-c:a','aac',output);await services.ffmpeg(args,{cwd:dir});const meta=await services.probe(output);if(!(meta.durationSec>0))throw Error('重导出成片校验失败');return {outputPath:output,subtitleStyle:style};
}
module.exports={restyle};
