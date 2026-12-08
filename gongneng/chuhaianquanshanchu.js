// 仅删除当前用户、指定任务的独立生成目录；拒绝原素材、共享目录和链接。
const fs=require('fs'),path=require('path'),crypto=require('crypto');
function inside(file,folder){const relative=path.relative(folder,path.resolve(file));return relative===''||relative&&!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative);}
function deletionPlan(tasks,selected,userId){const plans=[];for(const task of selected){
 if(!/^[a-f0-9-]{36}$/i.test(task.id)||!task.settings?.outputDir)throw Error('旧任务缺少可信目录信息，仅可删除记录');
 const expected=path.resolve(task.settings.outputDir,'clone-overseas',crypto.createHash('sha256').update(userId).digest('hex').slice(0,12),task.id),actual=task.result?.directory||task.artifacts?.directory;
 if(!actual||path.resolve(actual)!==expected)throw Error('任务目录不符合独立生成目录规则，仅可删除记录：'+task.name);
 const referenced=value=>typeof value==='string'?path.isAbsolute(value)&&inside(value,expected):Array.isArray(value)?value.some(referenced):value&&typeof value==='object'?Object.values(value).some(referenced):false;
 if(tasks.some(other=>other.inputPath&&inside(other.inputPath,expected)||referenced(other.settings)))throw Error('该目录中有任务使用的原素材或配置素材，不能删除生成文件');
 for(let ancestor=expected;;ancestor=path.dirname(ancestor)){if(fs.existsSync(ancestor)&&fs.lstatSync(ancestor).isSymbolicLink())throw Error('生成目录路径包含链接，已拒绝删除');if(path.dirname(ancestor)===ancestor)break;}
 const generated=/^(?:原视频口播\.wav|英文配音\.wav|英文字幕\.srt|英文口播视频(?:-完整画面-[\w-]+)?\.mp4|中英对照稿\.json|原片成片时间映射\.json|剪气口时间映射\.json|分镜处理记录\.json|captions\.ass|stages\.jsonl|source\.wav|speakers\.json|speaker-source\.wav|reference-list\.txt|clips\.txt|pause-list\.txt|pause-analysis\.(?:wav|json)|scene-analysis\.json|joined(?:-before-pauses|-pauses-cut)?\.mp4|(?:reference|ref|clip|scene|lip|lip-audio|fitted-audio|pause-kept|restyle|smooth)[\w.-]*\.(?:wav|mp4|mkv|ass|txt|json)(?:\.tmp)?|inpaint(?:-raw)?\.mp4)$/;
 const visit=folder=>{if(fs.lstatSync(folder).isSymbolicLink())throw Error('目录包含链接，已拒绝删除');for(const entry of fs.readdirSync(folder,{withFileTypes:true})){const file=path.join(folder,entry.name);if(fs.lstatSync(file).isSymbolicLink())throw Error('目录包含链接，已拒绝删除');if(entry.isDirectory()){if(!['python-temp','separated','htdemucs','source'].includes(entry.name))throw Error('目录含无法确认用途的子目录，仅可删除记录');visit(file);}else if(!generated.test(entry.name)&&!path.relative(expected,file).startsWith('python-temp'+path.sep)&&!path.relative(expected,file).startsWith('separated'+path.sep))throw Error('目录含非程序生成文件，仅可删除记录：'+entry.name);}};
 if(fs.existsSync(expected))visit(expected);plans.push({task,directory:expected});
 }return plans;}
module.exports={deletionPlan};
