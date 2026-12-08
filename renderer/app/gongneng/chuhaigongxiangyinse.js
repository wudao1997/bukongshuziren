// 首页与出海共用音色库：列出全部克隆音色，选择后匹配绑定模型；不复制音频、不重新克隆。
export function mountSharedVoices(root,{api,models,notify,toast}){
 const picker=root.querySelector('#overseas-voice'),tts=root.querySelector('#overseas-tts');let items=[];
 const local=voice=>voice.source==='local'||!voice.source&&String(voice.id).startsWith('clone_');
 const match=voice=>models.find(model=>local(voice)?model.source==='local':model.source==='cloud'&&model.providerId===voice.providerId&&model.modelId===voice.targetModel);
 const hint=picker.parentElement.querySelector('.hint');
 const refresh=async()=>{const selected=picker.value,response=await api.voices();if(!response?.ok)throw Error(response?.message||'读取首页音色失败');items=response.items||[];picker.replaceChildren(new Option('自动克隆原视频口播声音',''));const group=document.createElement('optgroup');group.label='首页已保存音色';for(const voice of items){const model=match(voice),label=(voice.name||voice.id)+(model?' ｜'+model.label:' ｜当前出海模型暂不支持');const option=new Option(label,voice.id);option.disabled=!model;group.append(option);}picker.append(group);if(items.some(voice=>voice.id===selected&&match(voice)))picker.value=selected;if(hint)hint.textContent=`已同步首页音色 ${items.length} 个；选择音色会匹配绑定的配音模型，云端生成需配置对应平台凭证。`;};
 const button=document.createElement('button');button.className='btn';button.textContent='刷新首页音色';button.id='overseas-voice-refresh';button.onclick=notify(refresh);picker.after(button);
 picker.addEventListener('change',()=>{const voice=items.find(item=>item.id===picker.value);if(!voice)return;const model=match(voice);if(!model)return;if(tts.value!==model.id){tts.value=model.id;toast('已匹配配音模型：'+model.label);}if(model.source==='cloud'&&!model.configured)toast('请先在模型菜单配置该平台的凭证，再开始生成');});
 tts.addEventListener('change',()=>{const voice=items.find(item=>item.id===picker.value);if(voice&&match(voice)?.id!==tts.value){picker.value='';toast('配音模型已更改，已切回自动克隆原视频声音');}});
 return {refresh};
}
