// 出海IPC：按用户隔离队列，凭证只保留在内存，重启需重新解锁配置。
const fs=require('fs');const path=require('path');const crypto=require('crypto');
const {ChuhaiQueue,safeData}=require('./chuhairenwuduilie');
const {createChuhaiExecutor}=require('./chuhailiucheng');
function registerChuhai({ipcMain,rootForUser,userId,services}){
  const managers=new Map();
  let worker=Promise.resolve();
  const manager=()=>{
    const id=String(userId()||'').trim();if(!id)throw Error('请先登录');
    if(!managers.has(id)){
      const root=path.join(rootForUser(id),'clone-overseas');const profiles=new Map();
      const execute=createChuhaiExecutor({...services,directory:(jobId,settings)=>path.join(settings.outputDir||root,'clone-overseas',crypto.createHash('sha256').update(id).digest('hex').slice(0,12),jobId),runtime:profile=>profiles.get(profile),
        assertUser:()=>{if(String(userId()||'').trim()!==id){const error=Error('登录账号已切换，请核实当前任务结果后在原账号继续');error.needsReview=true;throw error;}}});
      const queue=new ChuhaiQueue({filePath:path.join(root,'queue.json'),execute:(job,ctx)=>{
        const pending=worker.then(()=>{if(ctx.signal.aborted)throw Error('任务已取消');return execute(job,ctx);});
        worker=pending.catch(()=>{});return pending;
      }});
      managers.set(id,{queue,profiles,root});
    }return managers.get(id);
  };
  const handle=(name,fn)=>ipcMain.handle('chuhai:'+name,async(event,payload={})=>{
    try{return {ok:true,...await fn(manager(),payload,event)};}catch(e){return {ok:false,message:String(e.message||e)};}
  });
  handle('state',m=>({state:m.queue.snapshot()}));
  handle('fontCatalog',()=>services.fontCatalog?.()||{fonts:[],presets:[]});
  handle('voices',()=>({items:(services.listVoices?.()||[]).map(v=>({id:v.id,name:v.name,source:v.source,targetModel:v.targetModel,providerId:v.providerId}))}));
  handle('logs',m=>{
    const file=path.join(m.root,'events.jsonl');
    if(!fs.existsSync(file))return {lines:[]};
    const stat=fs.statSync(file),size=Math.min(stat.size,128*1024),buf=Buffer.alloc(size),fd=fs.openSync(file,'r');
    try{fs.readSync(fd,buf,0,size,stat.size-size);}finally{fs.closeSync(fd);}
    return {lines:buf.toString('utf8').split('\n').filter(Boolean).slice(-120).flatMap(line=>{try{return [JSON.parse(line)];}catch{return [];}})};
  });

  handle('configure',(m,p)=>{
    if(!p.llm?.model||!p.llm?.endpoint||!p.llm?.apiKey)throw Error('请选择已配置凭证的翻译模型');
    if(p.tts?.source!=='local'&&(!p.tts?.modelId||!p.tts?.apiKey))throw Error('请选择已配置凭证的跨语言克隆模型');
    if(!p.tts)throw Error('请选择配音模型');
    const runtime={llm:p.llm,tts:p.tts,asr:p.asr||{source:'local'},video:p.video||{source:'local'}};
    for(const [label,choice]of [['识别',runtime.asr],['口型',runtime.video]])if(choice.source==='cloud'&&(!choice.apiKey||!choice.endpoint||!(choice.modelId||choice.model)))throw Error(`请补齐云端${label}模型及平台凭证`);
    // 凭证参与不可逆指纹，防止换账号后继续使用旧账号的专属音色ID；不落盘密钥。
    const profileId=crypto.createHash('sha256').update(JSON.stringify(safeData(runtime))+'\0'+[runtime.llm.apiKey,runtime.tts.apiKey,runtime.asr.apiKey,runtime.video.apiKey,runtime.llm.endpoint,runtime.tts.endpoint,runtime.asr.endpoint,runtime.video.endpoint].join('\0')).digest('hex');
    m.profiles.set(profileId,runtime);return {profileId};
  });
  handle('enqueue',(m,p)=>{
    const s=p.settings||{};if(!m.profiles.has(s.profileId))throw Error('请先保存模型配置');
    const selectedVoiceId=String(s.selectedVoiceId||'').trim();
    if(selectedVoiceId){
      const voice=services.listVoices?.().find(v=>v.id===selectedVoiceId);
      const tts=m.profiles.get(s.profileId).tts;
      const localVoice=voice&&(voice.source==='local'||!voice.source&&voice.id.startsWith('clone_'));
      if(!voice||(tts.source==='local'?!localVoice:voice.providerId!=='aliyun-bailian'||voice.targetModel!==tts.modelId))throw Error('指定音色与当前克隆模型不匹配，请重新选择');
      if(s.multiSpeaker)throw Error('指定音色模式请关闭多人分别克隆');
    }
    s.selectedVoiceId=selectedVoiceId;s.subtitleRemoval='none';
    if(!['none','cover','crop','inpaint'].includes(s.subtitleRemoval))throw Error('字幕处理模式无效');
    const outputDir=String(s.outputDir||services.defaultOutputRoot?.()||m.root);
    if(!path.isAbsolute(outputDir))throw Error('输出目录必须为绝对路径');
    fs.mkdirSync(outputDir,{recursive:true});fs.accessSync(outputDir,fs.constants.W_OK);
    const settings={subtitleStyle:require('./chuhaizimuyangshi').normalizeStyle(s.subtitleStyle),outputDir,selectedVoiceId,prompts:require('./chuhaizidongjiaozheng').normalizePrompts(s.prompts),profileId:s.profileId,modelSnapshot:safeData(m.profiles.get(s.profileId)),subtitleRemoval:'none',previewBeforeFull:false,multiSpeaker:!!s.multiSpeaker,speakerCount:Math.max(0,Math.min(8,Number(s.speakerCount)||0)),lipSync:!!s.lipSync,keepBackground:!!s.keepBackground,backgroundPath:String(s.backgroundPath||'')};
    settings.smartScenes=s.smartScenes!==false;settings.trimPauses=s.trimPauses!==false;
    settings.pauseKeep=Math.max(.15,Math.min(.8,Number(s.pauseKeep)||.32));
    settings.silenceMinimum=Math.max(.4,Math.min(3,Number(s.silenceMinimum)||.65));
    settings.silenceThreshold=Math.max(-65,Math.min(-35,Number(s.silenceThreshold)||-48));
    return {ids:m.queue.enqueue(p.files,settings)};
  });
  handle('start',(m,p)=>{
    for(const task of m.queue.state.tasks){
      if(task.status==='failed'&&/英文过长|翻译结果句数不匹配|翻译结构无效|自动文案校正暂未收敛/.test(task.message||'')){
        task.status='pending';task.message='已启用自动校正，等待继续';
      }
      if(task.status==='pending'){task.settings.previewBeforeFull=false;if(p.prompts)task.settings.prompts=require('./chuhaizidongjiaozheng').normalizePrompts(p.prompts);}
    }m.queue.start();return {};
  });
  handle('pause',m=>{m.queue.pause();return {};});
  let restyling=false;
  handle('restyle',async(m,p)=>{
    if(restyling||m.queue.running)throw Error('请先暂停队列并等待当前任务完成，再本地重导出');
    const task=m.queue.find(p.id);if(task.status!=='completed')throw Error('请选择已完成的任务');
    restyling=true;try{const result=await require('./chuhaichongxindaocu').restyle(task,p.subtitleStyle,services);task.generatedAt=new Date().toISOString();task.result.previousOutputPath=task.result.outputPath;task.result.outputPath=result.outputPath;task.settings.subtitleStyle=result.subtitleStyle;task.settings.subtitleRemoval='none';task.message='已本地重导出完整画面，原成片保留';m.queue.save();return result;}finally{restyling=false;}
  });
  handle('remove',(m,p)=>{
    const task=m.queue.find(p.id);if(['running','canceling'].includes(task.status))throw Error('请先停止任务，等待当前步骤退出后再删除');
    m.queue.state.tasks=m.queue.state.tasks.filter(t=>t.id!==task.id);m.queue.save();return {};
  });
  handle('removeMany',(m,p)=>{
    if(!Array.isArray(p.ids)||!p.ids.length||p.ids.length>1000)throw Error('请选择要删除的任务');
    const selected=[...new Set(p.ids)].map(id=>m.queue.find(id));if(selected.some(task=>['running','canceling'].includes(task.status)))throw Error('请先停止正在执行的任务，等待退出后再删除');
    if(restyling)throw Error('本地重导出中，请完成后再删除');
    const plans=p.deleteFiles?require('./chuhaianquanshanchu').deletionPlan(m.queue.state.tasks,selected,String(userId())):[];
    for(const plan of plans)if(fs.existsSync(plan.directory))fs.rmSync(plan.directory,{recursive:true,force:false});
    const ids=new Set(selected.map(task=>task.id));m.queue.state.tasks=m.queue.state.tasks.filter(task=>!ids.has(task.id));m.queue.save();return {count:ids.size,deletedDirectories:plans.length};
  });
  handle('stop',m=>{m.queue.pause();const current=m.queue.state.tasks.find(t=>t.status==='running');if(current)m.queue.cancel(current.id);return {};});
  handle('prompts',()=>({defaults:require('./chuhaizidongjiaozheng').defaults}));
  handle('export',async(m,p)=>{
    if(typeof p.directory!=='string'||!path.isAbsolute(p.directory))throw Error('请选择导出目录');
    if(p.ids!==undefined&&(!Array.isArray(p.ids)||!p.ids.length||p.ids.length>1000))throw Error('请选择要导出的已完成任务');
    const tasks=p.ids?[...new Set(p.ids)].map(id=>m.queue.find(id)):m.queue.state.tasks.filter(t=>t.status==='completed'&&t.result?.outputPath);
    if(tasks.some(t=>t.status!=='completed'||!t.result?.outputPath))throw Error('仅可导出已完成的视频');
    for(const task of tasks)if(!fs.existsSync(task.result.outputPath))throw Error('成片文件已移动或丢失：'+task.name);
    fs.mkdirSync(p.directory,{recursive:true});let count=0;
    for(const task of tasks){
      if(!fs.existsSync(task.result.outputPath))throw Error('成片文件已移动或丢失：'+task.name);
      const folder=path.join(p.directory,path.parse(task.name).name.replace(/[<>:"/\\|?*]/g,'_')+'-'+task.id.slice(0,8));
      fs.mkdirSync(folder,{recursive:true});
      for(const file of [task.result.outputPath,task.result.subtitlePath,path.join(task.result.directory||task.artifacts.directory,'英文配音.wav'),path.join(task.result.directory||task.artifacts.directory,'中英对照稿.json')]){
        if(file&&fs.existsSync(file)){const destination=path.join(folder,path.basename(file));if(path.resolve(file)!==path.resolve(destination))fs.copyFileSync(file,destination);}
      }count++;
    }return {count};
  });
  handle('changeTranslation',(m,p)=>{
    if(p.confirmed!==true)throw Error('请先确认更换翻译模型');
    const task=m.queue.find(p.id),runtime=m.profiles.get(p.profileId);
    if(!['failed','needs_review','canceled'].includes(task.status))throw Error('请等待当前任务停止后再更换翻译模型');
    if(!runtime)throw Error('请先配置当前模型');
    // 仅允许在克隆/配音前切换，防止旧账号voiceID与新凭证混用。
    if(Object.keys(task.artifacts.voices||{}).length||Object.keys(task.artifacts).some(k=>/^audio\d+$/.test(k)||['clips','outputPath'].includes(k)))throw Error('此任务已生成音色或配音，请保留原模型恢复，或取消后重新导入');
    for(const key of ['tts','asr','video'])if(JSON.stringify(safeData(runtime[key]))!==JSON.stringify(task.settings.modelSnapshot?.[key]))throw Error('这里只更换翻译模型，请保持克隆、识别及口型模型与任务列表中原配置相同');
    m.queue.pause();task.settings.profileId=p.profileId;task.settings.modelSnapshot=safeData(runtime);
    delete task.artifacts.translationParts;delete task.artifacts.translationRecovered;delete task.artifacts.translated;delete task.result;
    task.status='needs_review';task.message='已应用当前翻译模型，保留中文稿；请确认后重新入队并继续';task.error='';m.queue.save();return {};
  });
  handle('cancelPending',(m,p)=>{
    if(p.confirmed!==true)throw Error('请先确认取消等待任务');m.queue.pause();let count=0;
    for(const task of m.queue.state.tasks)if(task.status==='pending'){task.status='canceled';task.canceledAt=new Date().toISOString();task.message='批量取消等待任务';count++;}
    m.queue.save();return {count};
  });
  handle('retryAll',(m,p)=>{
    if(p.confirmed!==true)throw Error('请核实所有待重试任务的远端状态');m.queue.pause();
    const retry=m.queue.state.tasks.filter(t=>['failed','needs_review'].includes(t.status));
    m.queue.state.tasks=m.queue.state.tasks.filter(t=>!retry.includes(t));
    for(const task of retry){task.status='pending';task.message='已确认，重新排队';task.error='';}
    m.queue.state.tasks.push(...retry);m.queue.save();return {count:retry.length};
  });
  handle('cancel',(m,p)=>{m.queue.cancel(p.id);return {};});
  handle('retry',(m,p)=>{m.queue.retry(p.id,{confirmed:p.confirmed===true});return {};});
  handle('moveUp',(m,p)=>{
    const tasks=m.queue.state.tasks;const index=tasks.findIndex(t=>t.id===p.id);
    if(index<0||tasks[index].status!=='pending')throw Error('只能调整等待中的任务');
    let previous=index-1;while(previous>=0&&tasks[previous].status!=='pending')previous--;
    if(previous>=0){[tasks[previous],tasks[index]]=[tasks[index],tasks[previous]];m.queue.save();}return {};
  });
  handle('edit',(m,p)=>{
    const task=m.queue.find(p.id);if(['running','canceling','completed'].includes(task.status))throw Error('当前任务不能编辑，请先暂停并等待停止');
    const source=task.artifacts.translated||task.artifacts.script;if(!Array.isArray(source)||!Array.isArray(p.rows)||p.rows.length!==source.length)throw Error('句数不匹配');
    const rows=source.map((old,i)=>{
      const row=p.rows[i];if(row.start!==old.start||row.end!==old.end||row.speaker!==old.speaker||typeof row.zh!=='string'||!row.zh.trim()||row.zh.length>5000)throw Error('请保留时间与说话人字段，只修改zh/en');
      if(!p.retranslate&&(typeof row.en!=='string'||!/[a-z]/i.test(row.en)||row.en.length>5000))throw Error('请填写英文，或勾选重新翻译');
      return {...old,zh:row.zh.trim(),en:String(row.en||'').trim()};
    });
    if(!task.artifacts.asrOriginal)task.artifacts.asrOriginal=task.artifacts.script;
    task.artifacts.script=rows.map(({en,...row})=>row);
    delete task.artifacts.translationParts;delete task.artifacts.translationRecovered;delete task.artifacts.repairCounts;delete task.artifacts.speechTextRepairs;
    if(p.retranslate)delete task.artifacts.translated;else task.artifacts.translated=rows;
    for(const key of Object.keys(task.artifacts))if(/^audio\d+$/.test(key)||key==='clips'||key==='outputPath'||key==='previewReady')delete task.artifacts[key];
    task.message='英文稿已修改，请确认后重新入队';task.status='needs_review';m.queue.save();return {};
  });
  handle('folder',async(m,p)=>{
    if(typeof p.directory!=='string'||!path.isAbsolute(p.directory))throw Error('请选择视频文件夹');
    return {files:fs.readdirSync(p.directory,{withFileTypes:true}).filter(e=>e.isFile()&&/\.(mp4|mov|mkv|avi|webm|m4v|mts)$/i.test(e.name)).sort((a,b)=>a.name.localeCompare(b.name,'zh-CN',{numeric:true})).slice(0,500).map(e=>path.join(p.directory,e.name))};
  });
}
module.exports={registerChuhai};
