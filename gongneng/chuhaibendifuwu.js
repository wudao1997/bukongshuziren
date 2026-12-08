// 克隆出海本地工具适配：Python运行环境、子进程取消、模型预检、人声/说话人/图像修复。
const fs=require('fs'),path=require('path'),{spawn}=require('child_process');
function cancelOwnedProcess(task){
  const child=task?.proc;if(!child?.pid||child.exitCode!==null)return;
  if(process.platform==='win32'){
    const killer=spawn(path.join(process.env.SystemRoot||'C:\\Windows','System32','taskkill.exe'),['/PID',String(child.pid),'/T','/F'],{windowsHide:true});
    killer.on('error',()=>{try{child.kill();}catch{}});
  }else{try{child.kill();}catch{}}
}
function createLocalServices({contentRoot,pickVideoBundle,pickAsrBundle,ffmpeg,ffmpegExe}){
  const videoPython=()=>path.join(pickVideoBundle()?.bundleDir||path.join(contentRoot(),'models','models','video_sync_bundle'),'runtime','python','python.exe');
  const asrPython=()=>path.join(pickAsrBundle()?.bundleDir||path.join(contentRoot(),'models','models','asr_bundle'),'runtime','asr','python','python.exe');
  const script=name=>path.join(contentRoot(),'gongju',name);
  const runPython=(python,name,args,task,workspace)=>new Promise((resolve,reject)=>{
    const temp=path.join(workspace,'python-temp');fs.mkdirSync(temp,{recursive:true});
    const child=spawn(python,[script(name),...args],{windowsHide:true,env:{...process.env,TEMP:temp,TMP:temp,PYTHONIOENCODING:'utf-8',PYTHONUTF8:'1',
      CHUHAI_ASR_BUNDLE:pickAsrBundle()?.bundleDir||'',CHUHAI_FFMPEG_DIR:path.dirname(ffmpegExe())}});task.proc=child;
    let tail='';const append=data=>tail=(tail+String(data)).slice(-3000);
    child.stdout.on('data',append);child.stderr.on('data',append);child.on('error',reject);
    child.on('close',code=>code===0?resolve():reject(Error(`${name} 执行失败：${tail}`)));
  });
  return {
    cancelTask:cancelOwnedProcess,
    defaultOutputRoot:()=>path.join(contentRoot(),'exports'),
    fontDirectory:()=>path.join(contentRoot(),'ziti','chuhai50','files'),
    fontCatalog:()=>{const dir=path.join(contentRoot(),'ziti','chuhai50');const catalog=JSON.parse(fs.readFileSync(path.join(dir,'catalog.json'),'utf8'));return {...catalog,fonts:catalog.fonts.map(font=>({...font,path:path.join(dir,font.file)}))};},
    preflight:async(settings,runtime)=>{
      if((runtime?.asr?.source!=='cloud'||settings.multiSpeaker)&&!fs.existsSync(asrPython()))throw Error('请先在模型菜单导入可用的本地ASR模型');
      if(settings.smartScenes||settings.trimPauses||(settings.lipSync&&runtime?.video?.source!=='cloud')||(settings.keepBackground&&!settings.backgroundPath)||settings.subtitleRemoval==='inpaint'){
        if(!fs.existsSync(videoPython()))throw Error('当前配置需要Video Sync自带Python环境，请先在模型菜单完成导入');
      }
      if(!ffmpegExe()||!fs.existsSync(ffmpegExe()))throw Error('未找到FFmpeg，请先修复本地模型环境');
      for(const name of [settings.smartScenes&&'chuhaifenjingjiance.py',settings.trimPauses&&'chuhaijingyinjiance.py',settings.multiSpeaker&&'chuhaishuohuaren.py',settings.keepBackground&&!settings.backgroundPath&&'chuhairenshengfenli.py',settings.subtitleRemoval==='inpaint'&&'chuhaiwuhenxiufu.py'].filter(Boolean)){
        if(!fs.existsSync(script(name)))throw Error('本地出海工具缺失：'+name);
      }
      if(settings.keepBackground&&!settings.backgroundPath&&!fs.existsSync(path.join(contentRoot(),'models','chuhai_tools','pydeps','demucs','__init__.py')))throw Error('请先安装独立人声分离依赖，参见models/chuhai_tools/yilaibanben.txt');
    },
    analyzeScenes:async(input,dir,task)=>{
      const output=path.join(dir,'scene-analysis.json');await runPython(videoPython(),'chuhaifenjingjiance.py',['--input',input,'--output',output],task,dir);return JSON.parse(fs.readFileSync(output,'utf8'));
    },
    analyzeSilence:async(input,dir,threshold,minimum,task)=>{
      const output=path.join(dir,'pause-analysis.json');await runPython(videoPython(),'chuhaijingyinjiance.py',['--input',input,'--output',output,'--threshold',String(threshold),'--minimum',String(minimum)],task,dir);return JSON.parse(fs.readFileSync(output,'utf8'));
    },
    inpaint:async(input,dir,height,task)=>{
      const raw=path.join(dir,'inpaint-raw.mp4'),out=path.join(dir,'inpaint.mp4');
      await runPython(videoPython(),'chuhaiwuhenxiufu.py',['--input',input,'--output',raw,'--height',String(height)],task,dir);
      await ffmpeg(['-y','-i',raw,'-i',input,'-map','0:v','-map','1:a','-c:v','libx264','-c:a','aac',out],{task,isCanceled:()=>task.canceled});return out;
    },
    diarize:async(input,dir,count,task)=>{
      const wav=path.join(dir,'speaker-source.wav'),output=path.join(dir,'speakers.json');
      await ffmpeg(['-y','-i',input,'-vn','-ac','1','-ar','16000',wav],{task,isCanceled:()=>task.canceled});
      await runPython(asrPython(),'chuhaishuohuaren.py',['--input',wav,'--output',output,'--speakers',String(count||0)],task,dir);
      return JSON.parse(fs.readFileSync(output,'utf8'));
    },
    separate:async(input,output,task)=>{
      await runPython(videoPython(),'chuhairenshengfenli.py',['--input',input,'--output',output],task,path.dirname(output));
      const folder=path.join(output,'htdemucs',path.basename(input,path.extname(input)));
      return {vocals:path.join(folder,'vocals.wav'),background:path.join(folder,'no_vocals.wav')};
    }
  };
}
module.exports={createLocalServices,cancelOwnedProcess};
