// 官方账号入口与模型用途约束；未知能力不默认为通用文本模型。
export const consoles={
 'aliyun-bailian':'https://bailian.console.aliyun.com/',minmax:'https://platform.minimaxi.com/', 'zhipu-bigmodel':'https://open.bigmodel.cn/',
 'deepseek-open-platform':'https://platform.deepseek.com/','moonshot-kimi':'https://platform.moonshot.ai/',
 'tencent-tokenhub':'https://console.cloud.tencent.com/', 'baidu-qianfan':'https://console.bce.baidu.com/qianfan/',
 'volcengine-ark':'https://console.volcengine.com/ark',siliconflow:'https://cloud.siliconflow.cn/',openrouter:'https://openrouter.ai/',kaipai:'https://www.kaipai.com/'
};
export function allowedModules(item){
 const id=String(item.model||item.id||'').toLowerCase();
 if(/cosyvoice|tts|speech|voice/.test(id))return ['tts','voiceclone','audio','speech'];
 if(/asr|whisper|paraformer|sensevoice/.test(id))return ['asr','speechtotext','audiototext','videototext'];
 if(/videoretalk|videosync/.test(id))return ['videosync','talkingvideo','videoretalk'];
 if(/image|wan[x-]|flux|stable.diffusion|embedding|rerank/.test(id))return [];
 if(/qwen|glm|deepseek|kimi|moonshot|gpt|claude|minimax.*m[0-9]/.test(id))return ['copy','hotcopy','meta','ipbrain','llm','chat'];
 return Array.isArray(item.supportedModuleKeys)?item.supportedModuleKeys:Array.isArray(item.moduleKeys)?item.moduleKeys:[];
}
export async function chooseModules(item){
 const allowed=allowedModules(item);const labels={copy:'文案',hotcopy:'爆款文案',meta:'标题',ipbrain:'IP大脑',llm:'出海翻译/文本',chat:'对话',tts:'配音',voiceclone:'声音克隆',asr:'语音识别',videosync:'口型同步'};
 const keys=allowed.filter(k=>labels[k]);
 return new Promise(resolve=>{const d=document.createElement('dialog');d.style.cssText='padding:24px;border:1px solid #ddd;border-radius:16px;max-width:520px';
 const title=document.createElement('h3');title.textContent='激活用途（仅可选择兼容类别）';d.append(title);
 for(const key of keys){const label=document.createElement('label');label.style.cssText='display:block;margin:12px';const check=document.createElement('input');check.type='checkbox';check.value=key;check.checked=item.moduleKeys?.includes(key);label.append(check,document.createTextNode(labels[key]));d.append(label);}
 const note=document.createElement('p');note.textContent=keys.length?'未选用途将停止在功能菜单提供此模型。':'尚无可靠能力类别，请先核实目录信息，不能作为任意类型使用。';d.append(note);
 const save=document.createElement('button');save.className='btn btn-primary';save.textContent='保存';save.onclick=()=>{resolve([...d.querySelectorAll('input:checked')].map(i=>i.value));d.close();};d.append(save);
 d.addEventListener('close',()=>{d.remove();resolve(null);});document.body.append(d);d.showModal();});
}
