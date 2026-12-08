import {allowedModules} from '../gongneng/pingtaizhanghaorukou.js';
import {sortTasks,formatTaskTime} from '../gongneng/chuhaishijianpaixu.js';
import {confirmTaskDeletion} from '../gongneng/chuhaishanchuqueren.js';
import {mountExportDirectory} from '../gongneng/chuhaidaochumulu.js';
import {mountSharedVoices} from '../gongneng/chuhaigongxiangyinse.js';
import {mountSubtitleEditor} from '../gongneng/chuhaizimubianji.js';
// 克隆出海工作台：批量导入、顺序队列、共享模型配置和分阶段成片结果。
import {elFromHTML,topToast,confirmDialog} from '../ui.js';
import {getCloudLlms,getOutputDir} from '../store.js';
import {hydrateCloudLlmApiKey} from '../gongneng/yunmoxingmimiyuebuji.js';
import {buildCloneModelCatalog,resolveCloneModelSelection} from '../gongneng/shouyekelongyinpin.js';
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const route={path:'/clone-overseas',title:'克隆出海',async render(){
  const root=elFromHTML(`<div class="page chuhai-workspace"><div class="page-header"><div><h1>克隆出海</h1><p class="hint">中文视频转英文口播 · 按导入顺序逐条生成</p></div></div>
    <div class="grid cols-2 chuhai-grid"><section class="card"><div class="card-title"><h3>生成配置</h3><span class="pill">入队时锁定</span></div>
    <div class="field"><label class="label">英文翻译模型</label><select id="overseas-llm"></select></div>
    <div class="field"><label class="label">配音与克隆模型</label><select id="overseas-tts"></select></div>
    <div class="field"><label class="label">口播音色</label><select id="overseas-voice"><option value="">自动克隆原视频口播声音</option></select><p class="hint">可选择同模型的已有克隆音色。录制新声音请在首页添加克隆音色，保存后回到本页选择。</p></div>
    <div class="field"><label class="label">语音识别模型</label><select id="overseas-asr"></select></div>
    <p class="hint">翻译使用所选云端模型；云端配音、识别和口型按平台规则计费。本地音色需安装支持英文的本地TTS模型包，建议先试听。额度不足不会自动切换模型。</p>
    <div class="field"><label class="label">原画面中文字幕</label><select id="overseas-removal"><option value="none">保留画面</option><option value="cover" selected>遮盖画面底部</option><option value="crop">裁切画面底部</option><option value="inpaint">无痕处理（实验性局部补绘）</option></select></div>
    <p class="hint" id="overseas-removal-note" hidden>实验性补绘使用OpenCV图像修复，非深度视频修复模型，可能变形或闪烁，无法还原被字幕遮住的真实内容。建议优先遮盖／裁切。</p>
    <div class="field"><label class="label">底部处理高度（5%—40%）</label><input id="overseas-height" type="number" min="5" max="40" value="18"></div>
    <input type="checkbox" id="overseas-preview-first" hidden><p class="hint">全自动处理文案：格式异常会带错误反馈修复，批量失败自动逐句处理；超时英文最多精简重配8轮。已修复句子缓存，避免重复生成。持续不收敛、额度或环境问题会保留结果并停止无效循环。</p><details class="chuhai-advanced"><summary>口型、多人和背景音乐</summary><label><input type="checkbox" id="overseas-lip">同步人物英文口型</label>
    <div class="field"><label class="label">口型模型（开启口型同步时使用）</label><select id="overseas-video"></select></div>
    <label><input type="checkbox" id="overseas-smart-scenes" checked>智能分镜口型处理：无可靠人脸保留画面配音</label>
    <p class="hint">本地分镜及人脸检测不是口型成功保证；口型失败自动回退原画面配音。需要Video Sync包内Python/OpenCV，检测会增加本地处理时间。</p>
    <label><input type="checkbox" id="overseas-trim-pauses" checked>自动剪气口（同步剪视频、配音与字幕）</label>
    <div class="chuhai-style-fields"><label>保留停顿（秒）<input id="overseas-pause-keep" type="number" min="0.15" max="0.8" step="0.05" value="0.32"></label><label>超过多久视为长静音（秒）<input id="overseas-silence-min" type="number" min="0.4" max="3" step="0.05" value="0.65"></label><label>静音阈值（dB）<input id="overseas-silence-db" type="number" min="-65" max="-35" value="-48"></label></div>
    <p class="hint">按英文配音音量判断静音，保留换气缓冲与镜头最低展示窗口；低声说话建议降低阈值或关闭剪气口。</p>

    <div class="field"><label><input type="checkbox" id="overseas-multi">多人分别克隆配音（本地说话人分段）</label><label class="label">实际人数（建议填写，0为自动估计）</label><input id="overseas-speakers" type="number" min="0" max="8" value="2"></div>
    <p class="hint">多人模式使用独立本地识别器并分别创建音色，建议每人有10–20秒清晰语音，少于6秒会停止。重叠讲话需人工处理，不支持多人逐脸口型映射。</p>
    <label><input type="checkbox" id="overseas-keep-background">自动分离并保留原视频背景音乐（本地Demucs）</label>
    <div class="card-actions"><button class="btn" id="overseas-bg">选择纯伴奏文件（可选）</button><span class="hint" id="overseas-bg-name">默认移除原音轨</span></div>
    </details></section><div class="chuhai-main"><section class="card"><div class="card-title"><h3>批量制作</h3><span class="pill">单任务顺序执行</span></div>
    <p>先选好模型与字幕处理方式，再导入视频。后台按排队顺序生成；列表可按时间排序查看。</p>
    <div class="card-actions" style="flex-wrap:wrap"><button class="btn btn-primary" id="overseas-files">批量导入视频</button><button class="btn" id="overseas-folder">导入文件夹</button><button class="btn" id="overseas-source">预览原片</button></div>
    <div class="card-actions"><button class="btn" id="overseas-output">选择输出目录</button><span class="hint" id="overseas-output-name">软件目录 exports</span></div><div class="card-actions" style="margin-top:20px"><button class="btn btn-primary" id="overseas-start">开始／继续队列</button><button class="btn" id="overseas-pause">暂停后续任务</button></div>
    <p class="hint" id="overseas-state">读取队列…</p>
    <div class="card-actions"><button class="btn" id="overseas-cancel-pending">取消等待任务</button><button class="btn" id="overseas-retry-all">失败／待确认任务重新入队</button></div>
    <p class="hint">暂停不会中断当前视频；取消当前任务会在可停止步骤退出，已提交云端任务需要核实。重启后默认暂停，不会自动重发。</p>
    <p class="hint">英文字幕按分句配音时长分配，尚非逐词对齐。英文明显过长时会停止该任务，允许编辑稿件后确认重试。</p>
    </section>
    <section class="card"><h3>后台运行日志</h3><p class="hint" id="overseas-heartbeat">读取状态…</p><pre id="overseas-logs" style="max-height:220px;overflow:auto;white-space:pre-wrap;font-size:12px" aria-live="polite"></pre></section><section class="card"><div class="card-title"><h3>生成队列</h3><span class="pill" id="overseas-count">0</span></div><div class="card-actions" style="flex-wrap:wrap;margin-bottom:12px"><input id="overseas-search" type="text" placeholder="搜索视频文件名" aria-label="搜索视频文件名" style="max-width:260px"><select id="overseas-filter" aria-label="筛选任务状态" style="width:auto;max-width:160px"><option value="all">全部状态</option><option value="pending">等待</option><option value="running">生成中</option><option value="completed">完成</option><option value="failed">失败</option><option value="needs_review">待确认</option><option value="canceled">已取消</option></select><button class="btn" id="overseas-prev">上一页</button><span class="hint" id="overseas-page"></span><button class="btn" id="overseas-next">下一页</button></div><div style="overflow:auto"><table style="width:100%;text-align:left"><thead><tr><th>顺序</th><th>视频</th><th>状态与进度</th><th>操作</th></tr></thead><tbody id="overseas-rows"></tbody></table></div></section></div></div>
    <dialog id="overseas-editor" style="width:min(900px,90vw);border:1px solid #ddd;border-radius:16px"><h3>校对中英稿</h3><p class="hint">保留每项的start/end/speaker字段，可修改中文zh和英文en。保存会使英文音频和成片缓存失效；音色保留。原始识别稿留档。</p><label><input type="checkbox" id="overseas-retranslate">按修改后的中文重新翻译（忽略当前英文）</label><textarea id="overseas-script" style="width:100%;height:400px;font-family:monospace"></textarea><div class="card-actions"><button class="btn" id="overseas-editor-close">关闭</button><button class="btn btn-primary" id="overseas-editor-save">保存校对稿</button></div></dialog>
    <dialog id="overseas-audio"><h3>首句英文试听</h3><audio id="overseas-audio-player" controls></audio><button class="btn" id="overseas-audio-close">关闭</button></dialog>
    <dialog id="overseas-preview" style="width:min(900px,90vw);border:1px solid #ddd;border-radius:16px"><video controls id="overseas-preview-video" style="width:100%;max-height:70vh"></video><button class="btn" id="overseas-preview-close">关闭预览</button></dialog>
    </div>`);
  const fileUrl=p=>{const raw=String(p).replace(/\\/g,'/');return(raw.startsWith('//')?'file:':'file:///')+raw.split('/').map(encodeURIComponent).join('/').replace(/^([a-z])%3A/i,'$1:');};
  const $=s=>root.querySelector(s);const api=window.api.chuhai;let backgroundPath='';let outputDir=getOutputDir()||'';let state=null;let editId='';let refreshing=false;let page=0;let rowSignature='';
  if(outputDir)$('#overseas-output-name').textContent=outputDir;
  $('#overseas-output').textContent='选择生成缓存目录';$('#overseas-output').title='保存生成过程和任务缓存；最终成片可另选导出文件夹';
  const llms=getCloudLlms().filter(m=>m.enabled!==false&&allowedModules(m).some(k=>['copy','hotcopy','meta','ipbrain','llm','chat'].includes(k))&&(!m.moduleKeys?.length||m.moduleKeys.some(k=>['copy','hotcopy','meta','ipbrain','llm','chat'].includes(String(k).toLowerCase()))));const voices=buildCloneModelCatalog().filter(m=>m.source==='local'||m.providerId==='aliyun-bailian');
  const all=getCloudLlms().filter(m=>m.enabled!==false);
  const asrs=all.filter(m=>m.moduleKeys?.some(k=>['asr','speechtotext','audiototext','videototext'].includes(String(k).toLowerCase()))||/fun.?asr|paraformer|sensevoice|whisper/i.test(String(m.model||'')));
  const videos=all.filter(m=>m.moduleKeys?.some(k=>['videosync','talkingvideo','videoretalk'].includes(String(k).toLowerCase()))||/videoretalk/i.test(String(m.model||'')));
  $('#overseas-asr').innerHTML='<option value="local">本地 ASR</option>'+asrs.map((m,i)=>`<option value="${i}">云端｜${escape(m.name||m.model)}</option>`).join('');
  $('#overseas-video').innerHTML='<option value="local">本地 Video Sync</option>'+videos.map((m,i)=>`<option value="${i}">云端｜${escape(m.name||m.model)}</option>`).join('');
  $('#overseas-llm').innerHTML=llms.map((m,i)=>`<option value="${i}">${escape(m.name||m.model)}${m.name&&m.name!==m.model?' · '+escape(m.model):''}</option>`).join('');
  $('#overseas-tts').innerHTML=voices.map(m=>`<option value="${escape(m.id)}">${m.source==='local'?'本地｜':''}${escape(m.label)}${m.source==='cloud'&&!m.configured?'（请配置平台凭证）':''}</option>`).join('');
  const checked=r=>{if(!r?.ok)throw Error(r?.message||'操作失败');return r;};
  const notify=fn=>async()=>{try{await fn();}catch(e){topToast(String(e.message||e),{type:'error'});}};
  const subtitleEditor=mountSubtitleEditor(root,{fileUrl,notify});
  const selectedTasks=new Set();let currentPageTasks=[];
  $('#overseas-search').insertAdjacentHTML('afterend','<button class="btn" id="overseas-select-page">全选本页</button><button class="btn" id="overseas-selection-clear">清空选择</button><button class="btn btn-danger" id="overseas-delete-selected">删除所选（0）</button>');
  const updateSelection=()=>{$('#overseas-delete-selected').textContent=`删除所选（${selectedTasks.size}）`;$('#overseas-delete-selected').disabled=!selectedTasks.size;};
  const removeTasks=async ids=>{const answer=await confirmTaskDeletion(ids.length);if(!answer)return;const result=checked(await api.removeMany({ids,...answer}));ids.forEach(id=>selectedTasks.delete(id));updateSelection();topToast(`已删除${result.count}条任务`);rowSignature='';await refresh();};
  $('#overseas-select-page').onclick=()=>{currentPageTasks.filter(task=>!['running','canceling'].includes(task.status)).forEach(task=>selectedTasks.add(task.id));rowSignature='';updateSelection();refresh().catch(()=>{});};
  $('#overseas-selection-clear').onclick=()=>{selectedTasks.clear();rowSignature='';updateSelection();refresh().catch(()=>{});};
  $('#overseas-delete-selected').onclick=notify(async()=>{if(selectedTasks.size)await removeTasks([...selectedTasks]);});
  $('#overseas-lip').checked=true;
  const mediaPreferences='ipfactory.chuhai.scenePause.v1',mediaFields=['overseas-lip','overseas-smart-scenes','overseas-trim-pauses','overseas-pause-keep','overseas-silence-min','overseas-silence-db'];
  try{const saved=JSON.parse(localStorage.getItem(mediaPreferences)||'{}');for(const id of mediaFields)if(saved[id]!==undefined){if($('#'+id).type==='checkbox')$('#'+id).checked=!!saved[id];else $('#'+id).value=saved[id];}}catch{}
  for(const id of mediaFields)$('#'+id).addEventListener('change',()=>{try{localStorage.setItem(mediaPreferences,JSON.stringify(Object.fromEntries(mediaFields.map(key=>[key,$('#'+key).type==='checkbox'?$('#'+key).checked:$('#'+key).value]))));}catch{}});
  $('#overseas-removal').value='none';$('#overseas-removal').closest('.field').hidden=true;$('#overseas-height').closest('.field').hidden=true;
  $('#overseas-removal-note').hidden=false;$('#overseas-removal-note').textContent='完整保留原画面，只叠加字幕；不添加底部遮盖、不裁切、不修补。原视频已有的文字仍会保留。';
  const tabs=document.createElement('div');tabs.className='chuhai-task-tabs';tabs.setAttribute('role','tablist');
  const tabLabels={active:'生成中',failed:'失败',completed:'完成',all:'全部',needs_review:'待确认',canceled:'已取消'};
  $('#overseas-filter').insertAdjacentHTML('beforeend','<option value="active">生成中</option>');$('#overseas-filter').hidden=true;
  $('#overseas-filter').parentElement.before(tabs);
  for(const [key,label]of Object.entries(tabLabels)){const button=document.createElement('button');button.className='btn';button.dataset.tab=key;button.setAttribute('role','tab');button.textContent=label;button.onclick=()=>{$('#overseas-filter').value=key;page=0;refresh().catch(()=>{});};tabs.append(button);}
  $('#overseas-filter').value='active';
  const sortKey='ipfactory.chuhai.taskSort.v1';
  $('#overseas-filter').insertAdjacentHTML('afterend','<select id="overseas-sort" aria-label="任务时间排序" style="width:auto"><option value="newest">最新时间在前</option><option value="oldest">最早时间在前</option><option value="queue">原队列顺序</option></select>');
  try{const saved=localStorage.getItem(sortKey);if(['newest','oldest','queue'].includes(saved))$('#overseas-sort').value=saved;}catch{}
  $('#overseas-sort').onchange=()=>{page=0;try{localStorage.setItem(sortKey,$('#overseas-sort').value);}catch{}refresh().catch(()=>{});};
  const header=$('#overseas-rows').closest('table').tHead.rows[0];header.cells[0].textContent='队列序号';const timeHeader=document.createElement('th');timeHeader.textContent='生成／任务时间';header.insertBefore(timeHeader,header.lastElementChild);
  $('#overseas-voice').insertAdjacentHTML('afterend','<button class="btn" id="overseas-voice-listen">试听所选音色</button>');
  $('#overseas-voice-listen').onclick=notify(async()=>{const voiceId=$('#overseas-voice').value;if(!voiceId)throw Error('自动克隆原声尚未创建音色，可先预览原片');const result=checked(await window.api.voice.resolvePreviewPath({voiceId}));$('#overseas-audio-player').src=fileUrl(result.filePath);$('#overseas-audio').showModal();});
  const promptKey='ipfactory.chuhai.prompts.v1';let promptValues={};
  const defaults=api.prompts?(await api.prompts()).defaults||{}:{};
  try{promptValues={...defaults,...JSON.parse(localStorage.getItem(promptKey)||'{}')};}catch{promptValues={...defaults};}
  const promptPanel=elFromHTML('<details class="chuhai-advanced"><summary>AI环节提示词（自动保存）</summary><p class="hint">识别、音色克隆和口型使用专用模型参数；以下提示词用于文本大模型。任务入队时保存快照，后续修改作用于新任务。</p><div id="overseas-prompt-fields"></div><span class="hint" id="overseas-prompt-state">使用本地设置</span></details>');
  root.querySelector('.chuhai-grid > section').append(promptPanel);
  for(const [key,label]of Object.entries({translation:'英文口播翻译',format:'翻译格式自动修复',shorten:'超时英文自动精简'})){
    const field=document.createElement('label');field.className='field';field.textContent=label;
    const input=document.createElement('textarea');input.rows=5;input.style.width='100%';input.value=promptValues[key]||'';input.maxLength=8000;
    input.addEventListener('input',()=>{promptValues[key]=input.value;try{localStorage.setItem(promptKey,JSON.stringify(promptValues));$('#overseas-prompt-state').textContent='已自动保存到本地';}catch{$('#overseas-prompt-state').textContent='保存失败，请检查本地存储';}});field.append(input);$('#overseas-prompt-fields').append(field);
  }
  $('#overseas-pause').insertAdjacentHTML('afterend','<button class="btn" id="overseas-stop">停止当前任务</button><button class="btn" id="overseas-export">批量导出已完成视频</button>');
  $('#overseas-stop').onclick=notify(async()=>{checked(await api.stop());await refresh();});
  const exportDirectory=mountExportDirectory(root,{api,notify,toast:topToast});
  $('#overseas-export').onclick=notify(()=>exportDirectory.exportFiles());
  const sharedVoices=mountSharedVoices(root,{api:{voices:()=>api.voices?api.voices():window.api.cloneVoiceStore.list()},models:voices,notify,toast:topToast});
  await sharedVoices.refresh().catch(error=>topToast(String(error.message||error),{type:'error'}));
  const configure=async()=>{
    const llm=await hydrateCloudLlmApiKey(llms[Number($('#overseas-llm').value)]);
    const voice=await resolveCloneModelSelection($('#overseas-tts').value);
    const media=async(item,type)=>{const value=await hydrateCloudLlmApiKey(item);return {...value,source:'cloud',type,modelId:value?.modelId||value?.model,sceneKey:type==='ASR'?'asr':'videosync',label:value?.name||value?.model};};
    const asr=$('#overseas-multi').checked||$('#overseas-asr').value==='local'?{source:'local'}:await media(asrs[Number($('#overseas-asr').value)],'ASR');
    const video=!$('#overseas-lip').checked||$('#overseas-video').value==='local'?{source:'local'}:await media(videos[Number($('#overseas-video').value)],'VideoSync');
    return checked(await api.configure({llm,tts:voice?.modelChoice,asr,video})).profileId;
  };
  const refresh=async()=>{
    if(refreshing)return;refreshing=true;
    try{
      state=checked(await api.state()).state;
      for(const id of selectedTasks)if(!state.tasks.some(task=>task.id===id))selectedTasks.delete(id);updateSelection();
      const running=state.tasks.find(t=>['running','canceling'].includes(t.status));
      $('#overseas-heartbeat').textContent=running?`执行阶段：${running.stage} · 已等待 ${running.waitSeconds||0} 秒 · 最近心跳 ${running.heartbeatAt||running.startedAt}（心跳仅表示调度器存活，不代表云端已完成）`:state.paused?'队列已暂停，后台没有执行新任务。请点击“开始／继续队列”。':'等待任务调度';
      if(api.logs){const logResult=await api.logs();if(logResult.ok)$('#overseas-logs').textContent=logResult.lines.map(l=>`[${new Date(l.at).toLocaleTimeString()}] ${l.name} | ${l.status} | ${l.stage} ${l.progress}% | ${l.message}${l.waitSeconds?' · 等待'+l.waitSeconds+'秒':''}`).join('\n');}

      const labels={pending:'等待',running:'生成中',canceling:'正在停止',completed:'完成',failed:'失败',needs_review:'待确认',canceled:'已取消'};
      $('#overseas-state').textContent=state.paused?'队列已暂停':'队列运行中';$('#overseas-count').textContent=state.tasks.length;
      $('#overseas-state').textContent += ` · 完成 ${state.tasks.filter(t=>t.status==='completed').length} · 等待 ${state.tasks.filter(t=>t.status==='pending').length} · 待确认 ${state.tasks.filter(t=>t.status==='needs_review').length} · 失败 ${state.tasks.filter(t=>t.status==='failed').length}`;
      const query=$('#overseas-search').value.trim().toLowerCase(),filter=$('#overseas-filter').value;
      const matches=(task,key)=>key==='all'||key==='active'&&['pending','running','canceling'].includes(task.status)||task.status===key;
      for(const button of tabs.children){button.textContent=`${tabLabels[button.dataset.tab]} ${state.tasks.filter(t=>matches(t,button.dataset.tab)).length}`;button.setAttribute('aria-selected',String(button.dataset.tab===filter));}
      const filtered=sortTasks(state.tasks.filter(t=>matches(t,filter)&&t.name.toLowerCase().includes(query)),$('#overseas-sort').value);
      const pages=Math.max(1,Math.ceil(filtered.length/25));page=Math.max(0,Math.min(page,pages-1));
      $('#overseas-page').textContent=`${page+1}/${pages}页 · ${filtered.length}条`;
      $('#overseas-prev').disabled=page===0;$('#overseas-next').disabled=page>=pages-1;
      const visible=filtered.slice(page*25,page*25+25);
      currentPageTasks=visible;
      const signature=JSON.stringify(visible)+query+filter+page+$('#overseas-sort').value;
      if(signature===rowSignature)return;rowSignature=signature;
      const focused=document.activeElement?.closest?.('[data-action][data-id]');
      const restore=focused&&$('#overseas-rows').contains(focused)?{id:focused.dataset.id,action:focused.dataset.action}:null;
      $('#overseas-rows').innerHTML=visible.map((t,i)=>`<tr><td>${state.tasks.indexOf(t)+1}</td><td title="${escape(t.inputPath||'')}" style="max-width:260px;overflow-wrap:anywhere">${escape(t.name)}<div class="hint">${escape(t.settings?.modelSnapshot?.llm?.name||t.settings?.modelSnapshot?.llm?.model||'')} / ${escape(t.settings?.modelSnapshot?.tts?.modelId||'')}</div><div class="hint">识别：${escape(t.settings?.modelSnapshot?.asr?.label||'本地')} · 口型：${escape(t.settings?.modelSnapshot?.video?.label||'本地')}</div></td><td style="max-width:420px;overflow-wrap:anywhere"><strong>${t.status==='pending'&&state.paused?'等待继续（已保留进度）':labels[t.status]||escape(t.status)} ${Math.round(t.progress||0)}%</strong><div class="hint">${escape(t.message)}</div></td><td><div class="card-actions" style="flex-wrap:wrap">${t.status==='pending'?`<button class="btn" data-action="up" data-id="${t.id}">上移</button>`:''}${['pending','running','failed','needs_review'].includes(t.status)?`<button class="btn" data-action="cancel" data-id="${t.id}">取消</button>`:''}${['failed','needs_review','canceled'].includes(t.status)?`<button class="btn" data-action="retry" data-id="${t.id}">确认后重新入队</button>`:''}${['failed','needs_review','canceled'].includes(t.status)&&!Object.keys(t.artifacts?.voices||{}).length?`<button class="btn" data-action="translation" data-id="${t.id}">应用当前翻译模型</button>`:''}${t.artifacts?.script&&!['running','canceling','completed'].includes(t.status)?`<button class="btn" data-action="edit" data-id="${t.id}">校对稿件</button>`:''}${t.artifacts?.directory?`<button class="btn" data-action="workspace" data-id="${t.id}">任务目录</button>`:''}${t.artifacts?.audio0?`<button class="btn" data-action="listen" data-id="${t.id}">试听首句</button>`:''}${t.result?.outputPath?`<button class="btn" data-action="preview" data-id="${t.id}">预览</button><button class="btn" data-action="open" data-id="${t.id}">打开文件位置</button>`:''}</div></td></tr>`).join('')||'<tr><td colspan="4" class="hint">暂无符合条件的视频</td></tr>';
      for(const [index,task]of visible.entries())if(!['running','canceling'].includes(task.status)){const actions=$('#overseas-rows').rows[index].lastElementChild.querySelector('.card-actions');if(task.status==='completed'){for(const [action,text]of [['export','导出到指定文件夹'],['restyle','按当前字幕重导出']]){const button=document.createElement('button');button.className='btn';button.dataset.action=action;button.dataset.id=task.id;button.textContent=text;actions.append(button);}}const button=document.createElement('button');button.className='btn';button.dataset.action='remove';button.dataset.id=task.id;button.textContent='删除任务';actions.append(button);}
      for(const [index,task]of visible.entries())if(task.artifacts?.sceneSummary||task.artifacts?.pauseSummary){const hint=document.createElement('div');hint.className='hint';const s=task.artifacts.sceneSummary;hint.textContent=(s?`口型${s.lip}段 · 原画面${s.voice}段 · 回退${s.fallback}段`:'')+(task.artifacts.pauseSummary?` · 已剪气口${task.artifacts.pauseSummary.removedSeconds.toFixed(2)}秒`:'');$('#overseas-rows').rows[index].cells[2].append(hint);}
      for(const [index,task]of visible.entries()){const cell=document.createElement('td'),time=formatTaskTime(task);cell.style.whiteSpace='nowrap';const label=document.createElement('div');label.className='hint';label.textContent=time.label+'时间';const value=document.createElement('time');if(time.value!==null)value.dateTime=new Date(time.value).toISOString();value.textContent=time.text;cell.append(label,value);cell.title='完成任务按最近生成时间排序；其他任务按对应任务时间排序。';const row=$('#overseas-rows').rows[index];row.insertBefore(cell,row.lastElementChild);const select=document.createElement('input');select.type='checkbox';select.checked=selectedTasks.has(task.id);select.disabled=['running','canceling'].includes(task.status);select.setAttribute('aria-label','选择任务 '+task.name);select.onchange=()=>{if(select.checked)selectedTasks.add(task.id);else selectedTasks.delete(task.id);updateSelection();};row.cells[0].prepend(select);}
      if(!visible.length)$('#overseas-rows').rows[0].cells[0].colSpan=5;
      if(restore)$('#overseas-rows').querySelector(`[data-id="${restore.id}"][data-action="${restore.action}"]`)?.focus({preventScroll:true});
    }finally{refreshing=false;}
  };
  $('#overseas-removal').addEventListener('change',()=>{$('#overseas-removal-note').hidden=$('#overseas-removal').value!=='inpaint';});
  $('#overseas-search').addEventListener('input',()=>{page=0;refresh().catch(()=>{});});
  $('#overseas-filter').addEventListener('change',()=>{page=0;refresh().catch(()=>{});});
  $('#overseas-prev').onclick=()=>{page--;refresh().catch(()=>{});};
  $('#overseas-next').onclick=()=>{page++;refresh().catch(()=>{});};
  const enqueue=async files=>{
    if(!files?.length)return;
    if($('#overseas-removal').value==='inpaint'&&!await confirmDialog({title:'实验性局部补绘',message:'将补绘指定的整个底部区域，不是深度视频修复。可能影响人物衣服、背景和画面连贯性，不能保证无痕。确认对这批视频使用？'}))return;
    const profileId=await configure();
    subtitleEditor.setVideo(files[0]);
    if($('#overseas-multi').checked&&$('#overseas-lip').checked)throw Error('多人模式请先关闭口型同步，当前不支持逐脸映射');
    const result=checked(await api.enqueue({files,settings:{smartScenes:$('#overseas-smart-scenes').checked,trimPauses:$('#overseas-trim-pauses').checked,pauseKeep:Number($('#overseas-pause-keep').value),silenceMinimum:Number($('#overseas-silence-min').value),silenceThreshold:Number($('#overseas-silence-db').value),subtitleStyle:subtitleEditor.settings(),outputDir,prompts:promptValues,selectedVoiceId:$('#overseas-voice').value,profileId,previewBeforeFull:false,subtitleRemoval:'none',multiSpeaker:$('#overseas-multi').checked,speakerCount:Number($('#overseas-speakers').value),lipSync:$('#overseas-lip').checked,keepBackground:!!backgroundPath||$('#overseas-keep-background').checked,backgroundPath}}));
    topToast(`已加入${result.ids.length}条，重复等待任务自动跳过`);await refresh();
  };
  $('#overseas-files').onclick=notify(async()=>{const r=await window.api.openFile({properties:['openFile','multiSelections'],filters:[{name:'视频',extensions:['mp4','mov','mkv','avi','webm','m4v','mts']}]});await enqueue(r.filePaths);});
  $('#overseas-folder').onclick=notify(async()=>{const r=await window.api.openDirectory();if(r.directoryPath)await enqueue(checked(await api.folder({directory:r.directoryPath})).files);});
  $('#overseas-source').onclick=notify(async()=>{const r=await window.api.openFile({filters:[{name:'视频',extensions:['mp4','mov','mkv','avi','webm','m4v','mts']}]});if(r.filePaths?.[0]){$('#overseas-preview-video').src=fileUrl(r.filePaths[0]);$('#overseas-preview').showModal();}});
  $('#overseas-bg').onclick=notify(async()=>{const r=await window.api.openFile({filters:[{name:'纯伴奏',extensions:['wav','mp3','m4a','flac']}]});if(r.filePaths?.[0]){backgroundPath=r.filePaths[0];$('#overseas-bg-name').textContent=backgroundPath;}});
  $('#overseas-output').onclick=notify(async()=>{const r=await window.api.openDirectory();if(r.directoryPath){outputDir=r.directoryPath;$('#overseas-output-name').textContent=outputDir;}});
  $('#overseas-start').onclick=notify(async()=>{if(!state?.tasks.some(t=>t.status==='pending'||t.status==='failed'&&/英文过长|翻译结果句数不匹配|翻译结构无效|自动文案校正暂未收敛/.test(t.message||'')))throw Error('请先导入视频；额度、凭证或远端结果不明的问题请先处理');await configure();checked(await api.start({prompts:promptValues}));await refresh();});
  $('#overseas-pause').onclick=notify(async()=>{checked(await api.pause());await refresh();});
  $('#overseas-cancel-pending').onclick=notify(async()=>{if(await confirmDialog({title:'取消等待任务',message:'将暂停队列并取消所有尚未开始的视频，保留任务记录。当前正在生成的视频会继续完成。'})){checked(await api.cancelPending());await refresh();}});
  $('#overseas-retry-all').onclick=notify(async()=>{if(await confirmDialog({title:'批量重新入队',message:'请先核实全部失败及待确认任务，确保没有仍在运行的远端生成。重新执行缺失步骤可能产生费用。任务将追加到队尾，之后需点击开始／继续队列。'})){checked(await api.retryAll());await refresh();}});
  $('#overseas-rows').addEventListener('click',async event=>{
    const button=event.target.closest('[data-action]');if(!button)return;button.disabled=true;
    try{
      const t=state.tasks.find(t=>t.id===button.dataset.id);const action=button.dataset.action;
      if(action==='cancel')checked(await api.cancel(t.id));
      if(action==='restyle'){topToast('正在本地重导出完整画面，复用配音，不调用云端');checked(await api.restyle({id:t.id,subtitleStyle:subtitleEditor.settings()}));topToast('完整画面已重新导出，旧成片保留');}
      if(action==='remove')await removeTasks([t.id]);
      if(action==='export')await exportDirectory.exportFiles([t.id]);
      if(action==='retry'&&await confirmDialog({title:'重新入队',message:'请确认该任务没有仍在运行的云端生成，且已核实已有结果。继续将从缓存阶段恢复，缺失的步骤可能产生新费用。将追加到队尾；队列暂停时仍需点击“开始／继续队列”。'}))checked(await api.retry(t.id));
      if(action==='translation'&&await confirmDialog({title:'更换此任务的翻译模型',message:'将使用左侧当前选择的英文翻译模型及凭证，保留已有中文识别稿，清除旧英文翻译。请保持其他模型不变；本操作不开始生成，之后确认重新入队再继续。'}))checked(await api.changeTranslation({id:t.id,profileId:await configure(),confirmed:true}));
      if(action==='up')checked(await api.moveUp(t.id));
      if(action==='edit'){editId=t.id;$('#overseas-script').value=JSON.stringify(t.artifacts.translated||t.artifacts.script,null,2);$('#overseas-retranslate').checked=!t.artifacts.translated;$('#overseas-editor').showModal();}
      if(action==='listen'){$('#overseas-audio-player').src=fileUrl(t.artifacts.audio0);$('#overseas-audio').showModal();}
      if(action==='preview'){$('#overseas-preview-video').src=fileUrl(t.result.outputPath);$('#overseas-preview').showModal();}
      if(action==='workspace')await window.api.shell.reveal({path:t.artifacts.directory});
      if(action==='open')await window.api.shell.reveal({path:t.result.outputPath});
      await refresh();
    }catch(e){topToast(String(e.message||e),{type:'error'});}finally{button.disabled=false;}
  });
  $('#overseas-editor-close').onclick=()=>$('#overseas-editor').close();
  $('#overseas-editor-save').onclick=notify(async()=>{checked(await api.edit({id:editId,rows:JSON.parse($('#overseas-script').value),retranslate:$('#overseas-retranslate').checked}));$('#overseas-editor').close();await refresh();});
  $('#overseas-audio-close').onclick=()=>{$('#overseas-audio-player').pause();$('#overseas-audio').close();};
  $('#overseas-preview-close').onclick=()=>{$('#overseas-preview-video').pause();$('#overseas-preview').close();};
  $('#overseas-audio').addEventListener('close',()=>$('#overseas-audio-player').pause());
  $('#overseas-preview').addEventListener('close',()=>$('#overseas-preview-video').pause());
  await refresh();const timer=setInterval(()=>{if(!root.isConnected){subtitleEditor.dispose();$('#overseas-audio-player').pause();$('#overseas-preview-video').pause();clearInterval(timer);return;}refresh().catch(()=>{});},1500);
  return root;
}};
