// 克隆出海媒体流程：复用ASR/翻译/克隆/配音/口型服务，分句对齐及英文字幕导出。
const fs = require('fs');
const path = require('path');
function checked(result) { if (!result?.ok) throw Error(result?.message || '生成服务返回失败'); return result; }
function parseTranslation(raw, source) {
  return require('./chuhaifanyixiufu').parse(raw,source);
}
function srtTime(seconds) { return new Date(Math.max(0,Math.round(seconds*1000))).toISOString().slice(11,23).replace('.',','); }
function wrapEnglish(text, limit=38) {
  const lines=[]; let line='';
  for(const word of String(text).split(/\s+/)) { if(line && (line+' '+word).length>limit){lines.push(line);line='';} line += (line?' ':'')+word; }
  if(line) lines.push(line); return lines;
}
function assText(text) { return String(text).replace(/\\/g,'＼').replace(/[{}]/g,'').replace(/\r?\n/g,'\\N'); }
function createChuhaiExecutor(services) {
  return async (job, ctx) => {
    const settings={...job.settings,subtitleRemoval:'none'}; const dir=services.directory(job.id,settings); fs.mkdirSync(dir,{recursive:true});
    const artifacts={...job.artifacts};
    const prompts=require('./chuhaizidongjiaozheng').normalizePrompts(settings.prompts);
    const save=(stage,key,value,message,progress)=> { artifacts[key]=value; ctx.checkpoint(stage,{[key]:value},message,progress); };
    const mediaTask={canceled:false,proc:null};
    const abort=()=>{mediaTask.canceled=true;services.cancelRemote?.(job.id);if(services.cancelTask)services.cancelTask(mediaTask);else{try{mediaTask.proc?.kill();}catch{}}};
    ctx.signal.addEventListener('abort',abort,{once:true});
    const check=()=>{services.assertUser?.();if(ctx.signal.aborted) throw Error('任务已停止；请核实当前步骤是否已在云端完成');};
    const ff=async(args)=>{check();await services.ffmpeg(args,{cwd:dir,task:mediaTask,isCanceled:()=>ctx.signal.aborted});check();};
    const remote=async(stage,fn)=>{
      check();ctx.checkpoint(stage,{},'正在'+stage,0);
      try{return await fn();}catch(e){if(/timeout|timed.?out|fetch failed|ECONNRESET|已停止/i.test(String(e.message)))e.needsReview=true;throw e;}
    };
    let runtime;
    try {
      check();ctx.checkpoint('准备',{directory:dir},'检查素材和本地依赖',0);
      if(job.inputFingerprint){
        const stat=fs.statSync(job.inputPath);
        if(stat.size!==job.inputFingerprint.size||Math.abs(stat.mtimeMs-job.inputFingerprint.mtimeMs)>1){const error=Error('原视频排队后已被替换或修改，请取消此任务后重新导入');error.needsReview=true;throw error;}
      }
      runtime=services.runtime(settings.profileId);
      if(!runtime){const error=Error('模型配置尚未恢复，请选择入队时相同的模型及账号凭证并点击继续');error.needsReview=true;error.pauseQueue=true;throw error;}
      const repairText=async(rows,prompt,cache={},onProgress=()=>{},validate)=>require('./chuhaifanyixiufu').recoverTranslation(rows,{
        prompt,formatPrompt:prompts.format,cache,validate,onProgress,
        call:async(input,options)=>{
          let previous=options.previousResponse;for(const choice of Object.values(runtime))if(choice?.apiKey&&previous)previous=previous.split(String(choice.apiKey)).join('[凭证已隐藏]');
          const reply=checked(await remote(options.previousResponse||options.mode==='text'?'AI格式校正':'英文翻译',()=>services.translate(input,{...runtime.llm,chuhaiPrompt:options.prompt,chuhaiPreviousResponse:previous,chuhaiValidationError:options.validationError,chuhaiResponseMode:options.mode},job.id+'-repair-'+require('crypto').randomBytes(6).toString('hex'))));
          return reply.content;
        }
      });
      try{await services.preflight?.(settings,runtime);}catch(error){error.pauseQueue=true;throw error;}
      if(settings.multiSpeaker&&settings.lipSync)throw Error('多人逐脸口型映射尚不支持，请关闭口型同步后生成多人英文配音');
      const meta=await services.probe(job.inputPath); const duration=Number(meta.durationSec);
      if(!(duration>0)) throw Error('无法取得有效视频时长');
      let sceneAnalysis=artifacts.sceneAnalysis;
      if(settings.smartScenes&&!sceneAnalysis){
        ctx.checkpoint('分镜人脸检测',{},'正在本地检测镜头与人脸可用性，识别不稳的片段保留原画面配音',3);
        sceneAnalysis=await services.analyzeScenes(job.inputPath,dir,mediaTask);
        if(!Array.isArray(sceneAnalysis.segments)||!sceneAnalysis.segments.length)throw Error('分镜检测没有返回可用时间轴');
        save('分镜检测完成','sceneAnalysis',sceneAnalysis,`检测到${sceneAnalysis.shots.length-1}个镜头，${sceneAnalysis.segments.filter(s=>s.lip).length}段可尝试口型`,3);
      }
      const lipHealth={disabled:!!artifacts.lipHealthDisabled};
      if(settings.keepBackground&&settings.backgroundPath){const bg=await services.probe(settings.backgroundPath);if(!(bg.durationSec>0))throw Error('伴奏文件无效，请重新选择可解码的音频');}
      let backgroundPath=settings.backgroundPath||'';let recognitionInput=job.inputPath;
      if(!artifacts.originalAudio||!fs.existsSync(artifacts.originalAudio)){
        const originalAudio=path.join(dir,'原视频口播.wav');
        await ff(['-y','-i',job.inputPath,'-vn','-ac','1','-ar','24000','-c:a','pcm_s16le',originalAudio]);
        save('音频提取完成','originalAudio',originalAudio,'原视频口播音频已提取并保存',3);
      }
      if(settings.keepBackground&&!backgroundPath){
        let separation=artifacts.separation;
        if(!separation||!fs.existsSync(separation.vocals)||!fs.existsSync(separation.background)){
          const input=path.join(dir,'source.wav');await ff(['-y','-i',job.inputPath,'-vn','-ar','44100','-ac','2',input]);
          ctx.checkpoint('人声分离',{},'正在本地分离人声与背景音乐',5);
          separation=await services.separate(input,path.join(dir,'separated'),mediaTask);
          save('分离完成','separation',separation,'已保存独立人声与背景音乐',10);
        }
        backgroundPath=separation.background;recognitionInput=separation.vocals;
      }
      let script=artifacts.script;
      if(!script) {
        const result=checked(await remote('中文识别',()=>settings.multiSpeaker?services.diarize(recognitionInput,dir,settings.speakerCount,mediaTask):services.asr(recognitionInput,runtime.asr,dir)));
        let previous=0;
        const rows=result.segments.map(s=>({zh:String(s.text||'').trim(),start:Number(s.startSec),end:Number(s.endSec),speaker:settings.multiSpeaker?String(s.speaker||''):'speaker1'})).filter(s=>s.zh);
        if(rows.some(s=>!s.speaker))throw Error('多人识别缺少说话人标识，请校对说话人后重试');
        if(settings.multiSpeaker&&new Set(rows.map(s=>s.speaker)).size<2){const error=Error('多人模式仅识别到一位说话人；请取消后重新导入并填写实际人数，或改用单人模式，避免统一配成一个音色');error.needsReview=true;throw error;}
        for(const row of rows){if(!Number.isFinite(row.start)||!Number.isFinite(row.end)||row.start<previous-0.03||row.end<=row.start||row.end>duration+0.5)throw Error('识别时间轴无效，需要人工校对');previous=row.end;}
        if(!rows.length)throw Error('视频没有识别到中文语音');
        save('中文识别完成','script',rows,'中文稿已保存',15);script=rows;
      }
      let translated=artifacts.translated;
      if(!translated){
        const parts=[...(artifacts.translationParts||[])];
        for(let begin=0;begin<script.length;begin+=12){
          const index=begin/12,chunk=script.slice(begin,begin+12);
          if(!parts[index]){
            const recovered={...(artifacts.translationRecovered||{})};recovered[index]||={};
            parts[index]=await repairText(chunk,prompts.translation,recovered[index],event=>save(event.stage,'translationRecovered',recovered,event.message,15));
            save('翻译片段完成','translationParts',parts,`已翻译${Math.min(begin+12,script.length)}/${script.length}句`,15+10*Math.min(begin+12,script.length)/script.length);
          }
        }
        translated=parts.flat();save('翻译完成','translated',translated,'中英稿已保存',25);
      }
      fs.writeFileSync(path.join(dir,'中英对照稿.json'),JSON.stringify(translated,null,2));
      const voices={...(artifacts.voices||{})};
      if(settings.selectedVoiceId){
        if(settings.multiSpeaker)throw Error('指定单个音色时请关闭多人分别克隆');
        for(const speaker of new Set(translated.map(s=>s.speaker||'speaker1')))voices[speaker]=settings.selectedVoiceId;
        save('指定音色','voices',voices,'使用指定音色，跳过原视频声音克隆',35);
      }
      for(const speaker of [...new Set(translated.map(s=>s.speaker||'speaker1'))]) {
        if(voices[speaker])continue;
        const candidates=translated.filter(s=>(s.speaker||'speaker1')===speaker);
        const refPath=path.join(dir,`reference-${Object.keys(voices).length}.wav`);
        let length=0;const references=[];const text=[];
        for(let n=0;n<candidates.length&&length<20;n++){
          const ref=candidates[n],seconds=Math.min(20-length,ref.end-ref.start);
          const part=path.join(dir,`ref-${Object.keys(voices).length}-${n}.wav`);
          await ff(['-y','-ss',String(ref.start),'-i',recognitionInput,'-t',String(seconds),'-vn','-ac','1','-ar','24000',part]);
          references.push(part);text.push(ref.zh);length+=seconds;
        }
        if(length<6)throw Error(`${speaker} 的参考语音累计不足6秒，请提供更长的清晰参考素材`);
        const refList=path.join(dir,'reference-list.txt');fs.writeFileSync(refList,references.map(p=>`file '${p.replace(/\\/g,'/').replace(/'/g,"'\\''")}'`).join('\n'));
        await ff(['-y','-f','concat','-safe','0','-i',refList,'-c:a','pcm_s16le',refPath]);
        const result=await remote('克隆音色',()=>services.clone(refPath,text.join(''),runtime.tts,job.id+'-'+Object.keys(voices).length));
        if(result?.voice?.id){voices[speaker]=result.voice.id;save('音色完成','voices',voices,'音色ID已保存；后续始终复用相同ID',35);}
        if(!result?.voiceCreated)checked(result);if(!result.voice?.id)throw Error('克隆服务未返回音色ID');
      }
      const clips=[...(artifacts.clips||[])];const captions=[];let cursor=0;
      const speak=async(row,index,suffix='')=>{
        const repairs={...(artifacts.speechTextRepairs||{})};
        for(;;){
          const reply=await remote('英文配音',()=>services.speech(row.en,voices[row.speaker||'speaker1'],runtime.tts,job.id+'-'+index+suffix+'-text-'+(repairs[index]||0)));
          if(reply?.ok)return reply;
          const message=String(reply?.message||'');
          if(!/text.{0,40}(?:too long|empty|unsupported character)|文本.{0,30}(?:过长|为空|不支持的字符)|字数.{0,20}(?:超|上限)/i.test(message)||(repairs[index]||0)>=3)return checked(reply);
          repairs[index]=(repairs[index]||0)+1;save('AI修订配音文案','speechTextRepairs',repairs,`第${index+1}句文案不符合配音输入要求，自动修订`,40);
          const revised=(await repairText([row],prompts.shorten+'\n配音接口提示：'+message.slice(0,300)+'\n输出简洁、可直接朗读的纯英文，保留中文原意及事实，不包含标记或控制字符。',{},event=>ctx.checkpoint(event.stage,{},event.message,40),value=>{if(value.en===row.en)throw Error('AI修订文案与失败文案相同，请改写表达方式');}))[0];
          row.en=revised.en;save('配音文案已修订','translated',translated,'已保存修订稿，继续配音',40);
        }
      };
      for(let i=0;i<translated.length;i++){
        check();const row=translated[i];let clip=clips[i];
        if(!clip || !fs.existsSync(clip.videoPath)||clip.renderVersion!==2) {
          let audioPath=artifacts[`audio${i}`];
          if(!audioPath||!fs.existsSync(audioPath)){
            const result=await speak(row,i);
            audioPath=result.audioPath;if(!audioPath||!fs.existsSync(audioPath))throw Error('英文音频生成后未找到文件');
            save('配音完成',`audio${i}`,audioPath,`第${i+1}句英文配音已保存`,40);
          }
          if(i===0&&settings.previewBeforeFull&&!artifacts.previewReady){
            save('首句试听','previewReady',true,'英文首句已生成，请试听后确认继续',40);
            const error=Error('英文首句已生成，请试听后点击确认继续；该音频及音色会复用');error.needsReview=true;throw error;
          }
          let audioMeta=await services.probe(audioPath);let audioDuration=Number(audioMeta.durationSec);
          if(!(audioDuration>0))throw Error('英文配音时长无效');
          const start=i===0?0:translated[i-1].end;
          const end=i===translated.length-1?duration:row.end;
          const slot=end-start;
          const repairCounts={...(artifacts.repairCounts||{})};
          while(audioDuration/slot>1.15&&(repairCounts[i]||0)<8){
            check();repairCounts[i]=(repairCounts[i]||0)+1;
            save('AI精简英文','repairCounts',repairCounts,`第${i+1}句过长，自动校正 ${repairCounts[i]}/8`,40);
            const words=row.en.split(/\s+/).length,targetWords=Math.max(1,Math.floor(words*slot/audioDuration*.85));
            const revised=(await repairText([{...row,availableSeconds:slot,targetWords}],prompts.shorten+`\n当前英文配音${audioDuration.toFixed(2)}秒，可用${slot.toFixed(2)}秒。最多${targetWords}个英文单词，必须比原英文更短。`,{},event=>ctx.checkpoint(event.stage,{},event.message,40),value=>{if(value.en.split(/\s+/).length>targetWords)throw Error('精简后的英文仍超过目标词数');}))[0];row.en=revised.en;
            save('英文已校正','translated',translated,'自动精简稿已保存，正在重新配音',40);
            delete artifacts[`audio${i}`];save('配音失效',`audio${i}`,null,'旧英文配音已失效',40);
            const speech=await speak(row,i,'-repair-'+repairCounts[i]);
            audioPath=speech.audioPath;if(!audioPath||!fs.existsSync(audioPath))throw Error('校正配音没有有效输出');
            save('配音完成',`audio${i}`,audioPath,'校正后的英文配音已保存',40);
            audioMeta=await services.probe(audioPath);audioDuration=Number(audioMeta.durationSec);if(!(audioDuration>0))throw Error('校正配音时长无效');
          }
          if(audioDuration/slot>1.6)throw Error(`第${i+1}句英文过长，自动精简8轮后仍未收敛；已保留结果，停止无效循环并处理后续视频`);
          if(audioDuration>slot){const fitted=path.join(dir,`fitted-audio-${i}.wav`);await ff(['-y','-i',audioPath,'-af',`atempo=${audioDuration/slot}`,'-c:a','pcm_s16le',fitted]);audioPath=fitted;audioDuration=Math.min(slot,(await services.probe(fitted)).durationSec);}
          const length=slot;
          const videoPath=path.join(dir,`clip-${i}.mp4`);
          const filter='setpts=PTS-STARTPTS';
          await ff(['-y','-ss',String(start),'-t',String(slot),'-i',job.inputPath,'-i',audioPath,'-filter_complex',`[0:v]${filter},fps=25,format=yuv420p[v];[1:a]apad,atrim=duration=${length},asetpts=PTS-STARTPTS[a]`,'-map','[v]','-map','[a]','-t',String(length),'-c:v','libx264','-preset','fast','-c:a','aac',videoPath]);
          if(settings.lipSync&&settings.smartScenes){
            const hybrid=await require('./chuhaifenjinghecheng').renderHybrid({cacheKey:JSON.stringify([job.id,job.inputFingerprint,settings.profileId,row.en,audioPath]),input:videoPath,start,end,length,analysis:sceneAnalysis,dir,index:i,ff,probe:services.probe,lip:(...args)=>remote('分镜口型',()=>services.lip(...args)),model:runtime.video,jobId:job.id,check,health:lipHealth,keys:Object.values(runtime).map(choice=>choice?.apiKey),report:event=>ctx.checkpoint('分镜处理',{},`镜头${event.shot+1}：${event.mode==='lip'?'口型完成':event.mode==='fallback'?'口型失败，已回退原画面配音':'保留原画面配音'}；${event.reason}`,40+45*i/translated.length)});
            if(lipHealth.disabled)save('口型降级','lipHealthDisabled',true,'当前任务口型服务异常，后续镜头沿用原画面配音',40+45*i/translated.length);
            clip={videoPath:hybrid.videoPath,length,audioDuration:require('./chuhaijiqikou').mapTime(audioDuration,hybrid.events),sceneEvents:hybrid.events};
          }else if(settings.lipSync){
            const lipAudio=path.join(dir,`lip-audio-${i}.wav`);
            await ff(['-y','-i',audioPath,'-af',`apad,atrim=duration=${length}`,'-c:a','pcm_s16le',lipAudio]);
            const lip=checked(await remote('英文口型',()=>services.lip(videoPath,lipAudio,runtime.video,job.id+'-lip-'+i)));
            if(!lip.videoPath)throw Error('口型服务没有输出视频');
            // 统一编码，避免不同口型片段编码不一致导致拼接异常。
            const lipPath=path.join(dir,`lip-${i}.mp4`);
            await ff(['-y','-i',lip.videoPath,'-t',String(length),'-vf','fps=25,format=yuv420p','-c:v','libx264','-preset','fast','-c:a','aac',lipPath]);
            clip={videoPath:lipPath,length,audioDuration};
          }else clip={videoPath,length,audioDuration,sceneEvents:settings.smartScenes?require('./chuhaifenjinghecheng').intersectPlan(sceneAnalysis,start,end,length).map(event=>({...event,mode:'voice',reason:'未启用口型，保留原画面配音',finalStart:event.start,finalEnd:event.end})):undefined};
          const rendered=await services.probe(clip.videoPath);
          if(!(rendered.durationSec>0))throw Error(`第${i+1}个视频片段校验失败`);
          clip.length=Number(rendered.videoDurationSec||rendered.durationSec);clip.durationVerified=true;
          clip.renderVersion=2;clips[i]=clip;save('片段完成','clips',clips,`已完成 ${i+1}/${translated.length} 句`,40+45*(i+1)/translated.length);
        }else if(!clip.durationVerified){
          const rendered=await services.probe(clip.videoPath);if(!(rendered.durationSec>0))throw Error('缓存片段无有效时长，请校对稿件后重新生成');
          clip.length=Number(rendered.videoDurationSec||rendered.durationSec);clip.durationVerified=true;clips[i]=clip;save('片段校验','clips',clips,'已校验片段实际时长',85);
        }
        const lines=wrapEnglish(row.en); const groups=[];
        for(let n=0;n<lines.length;n+=2)groups.push(lines.slice(n,n+2).join('\n'));
        for(let n=0;n<groups.length;n++)captions.push({start:cursor+clip.audioDuration*n/groups.length,end:cursor+clip.audioDuration*(n+1)/groups.length,text:groups[n]});
        cursor+=clip.length;
      }
      const list=clips.map(c=>`file '${c.videoPath.replace(/\\/g,'/').replace(/'/g,"'\\''")}'`).join('\n');fs.writeFileSync(path.join(dir,'clips.txt'),list);
      const joined=path.join(dir,'joined.mp4');await require('./chuhaipinghuapinjie').smoothConcat(clips.map(clip=>clip.videoPath),joined,{ff,probe:services.probe,dir,check});
      const {mapTime,cutPauses}=require('./chuhaijiqikou');let pauseResult=null;
      const sourceToBefore=time=>{let cursor=0;for(let index=0;index<translated.length;index++){const begin=index===0?0:translated[index-1].end,stop=index===translated.length-1?duration:translated[index].end;if(time<=stop){const local=(time-begin)/(stop-begin)*(clips[index].sceneEvents?.at(-1)?.end||clips[index].length);return cursor+(clips[index].sceneEvents?mapTime(local,clips[index].sceneEvents):local);}cursor+=clips[index].length;}return cursor;};
      if(settings.trimPauses){
        ctx.checkpoint('自动剪气口',{},'按英文配音静音同步剪视频与音频，保护镜头最低展示时间',88);
        const wav=path.join(dir,'pause-analysis.wav');await ff(['-y','-i',joined,'-vn','-ac','1','-ar','24000','-c:a','pcm_s16le',wav]);
        const silence=await services.analyzeSilence(wav,dir,settings.silenceThreshold??-48,settings.silenceMinimum??.65,mediaTask);
        const boundaries=sceneAnalysis?.shots||[0,...translated.map(row=>row.end),duration];
        const protect=boundaries.slice(0,-1).map((time,index)=>{const start=sourceToBefore(time),stop=sourceToBefore(boundaries[index+1]);return [start,Math.min(stop,start+.4)];});
        pauseResult=await cutPauses({input:joined,dir,analysis:silence,keep:settings.pauseKeep??.32,protect,ff,probe:services.probe,check});
        if(pauseResult.path!==joined){fs.copyFileSync(joined,path.join(dir,'joined-before-pauses.mp4'));fs.copyFileSync(pauseResult.path,joined);}
        for(const caption of captions){caption.start=mapTime(caption.start,pauseResult.mapping);caption.end=mapTime(caption.end,pauseResult.mapping);}
        fs.writeFileSync(path.join(dir,'剪气口时间映射.json'),JSON.stringify(pauseResult,null,2));
        save('剪气口完成','pauseSummary',{removedSeconds:pauseResult.removedSeconds},`已同步缩短${pauseResult.removedSeconds.toFixed(2)}秒静音`,90);
      }
      const sceneReport=[];let sceneCursor=0;
      for(const [index,clip]of clips.entries()){for(const event of clip.sceneEvents||[]){const begin=sceneCursor+event.finalStart,stop=sceneCursor+event.finalEnd;sceneReport.push({...event,sentence:index+1,beforeCutStart:begin,beforeCutEnd:stop,finalStart:pauseResult?mapTime(begin,pauseResult.mapping):begin,finalEnd:pauseResult?mapTime(stop,pauseResult.mapping):stop});}sceneCursor+=clip.length;}
      fs.writeFileSync(path.join(dir,'分镜处理记录.json'),JSON.stringify(sceneReport,null,2));
      if(settings.smartScenes){const counts={lip:sceneReport.filter(event=>event.mode==='lip').length,voice:sceneReport.filter(event=>event.mode==='voice').length,fallback:sceneReport.filter(event=>event.mode==='fallback').length};save('分镜处理汇总','sceneSummary',counts,`口型${counts.lip}段、原画面配音${counts.voice}段、失败回退${counts.fallback}段`,92);}
      const srt=captions.map((c,i)=>`${i+1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join('\n');fs.writeFileSync(path.join(dir,'英文字幕.srt'),srt);
      let finalCursor=0;
      fs.writeFileSync(path.join(dir,'中英对照稿.json'),JSON.stringify(translated,null,2));
      const timeline=translated.map((row,i)=>{const start=finalCursor;finalCursor+=clips[i].length;const convert=time=>pauseResult?mapTime(time,pauseResult.mapping):time;return {speaker:row.speaker,zh:row.zh,en:row.en,sourceStart:i===0?0:translated[i-1].end,sourceEnd:i===translated.length-1?duration:row.end,finalStart:convert(start),finalEnd:convert(finalCursor),speechEnd:convert(start+clips[i].audioDuration)};});
      fs.writeFileSync(path.join(dir,'原片成片时间映射.json'),JSON.stringify(timeline,null,2));
      const assTime=s=>srtTime(s).replace(',','.').slice(1,-1);
      const ass='[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\n[V4+ Styles]\nFormat: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\nStyle: Default,Arial,48,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,1,2,65,65,110,1\n[Events]\nFormat: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text\n'+captions.map(c=>`Dialogue: 0,${assTime(c.start)},${assTime(c.end)},Default,,0,0,0,,${assText(c.text)}`).join('\n');
      const subtitleStyle=require('./chuhaizimuyangshi');
      fs.writeFileSync(path.join(dir,'captions.ass'),subtitleStyle.decorateAss(ass.replace(/^Style: Default,.*$/m,()=>subtitleStyle.assStyle(settings.subtitleStyle)),settings.subtitleStyle));
      const filters=[];
      const finalSource=joined;
      const fontDir=services.fontDirectory?.();
      filters.push("ass=filename=captions.ass"+(fontDir&&fs.existsSync(fontDir)?":fontsdir='"+fontDir.replace(/\\/g,'/').replace(/:/g,'\\:').replace(/'/g,"'\\''")+"'":''));
      const out=path.join(dir,'英文口播视频.mp4');const args=['-y','-i',finalSource];
      if(settings.keepBackground){args.push('-stream_loop','-1','-i',backgroundPath,'-filter_complex',`[0:a][1:a]amix=inputs=2:duration=first:weights=1 0.18[a]`,'-map','0:v','-map','[a]');}
      args.push('-vf',filters.join(','),'-c:v','libx264','-preset','fast','-c:a','aac',out);await ff(args);
      await ff(['-y','-i',joined,'-vn','-c:a','pcm_s16le',path.join(dir,'英文配音.wav')]);
      const outputMeta=await services.probe(out);if(!(outputMeta.durationSec>0))throw Error('成片校验失败');
      ctx.checkpoint('完成',{outputPath:out},'已生成英文口播视频及字幕',100);
      return {outputPath:out,directory:dir,subtitlePath:path.join(dir,'英文字幕.srt'),timing:'字幕按分句音频及行长分配，非逐词强制对齐'};
    } catch(error){
      for(const key of [runtime?.llm?.apiKey,runtime?.tts?.apiKey,runtime?.asr?.apiKey,runtime?.video?.apiKey])if(key&&typeof error.message==='string')error.message=error.message.split(String(key)).join('[凭证已隐藏]');
      if(/AllocationQuota\.FreeTierOnly|Free (?:quota|tier).*exhausted/i.test(String(error.message))){
        error.message='当前云端模型的免费额度已用尽，队列已暂停。请到对应平台核实额度及“仅免费”设置，是否开通付费由你决定；软件不会自动开启付费或切换模型。（AllocationQuota.FreeTierOnly）';error.pauseQueue=true;
      }
      if(/HTTP\s*(?:429|401|403)|tokenhub http (?:429|401|403)/i.test(String(error.message))){error.pauseQueue=true;error.message+='；队列已暂停，已有中文稿保留，不会自动重发或切换付费模型。';}
      if(/out of memory|CUDA error|显存不足|No module named|DLL load failed|numpy\.dtype size changed/i.test(String(error.message))){error.pauseQueue=true;error.message+='；本地模型环境或GPU资源异常，队列已暂停，修复后再确认重新入队。';}
      throw error;
    } finally {ctx.signal.removeEventListener('abort',abort);}
  };
}
module.exports={createChuhaiExecutor,parseTranslation,wrapEnglish,srtTime};
