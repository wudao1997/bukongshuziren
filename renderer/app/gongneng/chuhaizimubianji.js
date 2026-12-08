// 出海字幕设置与画面排版预览；设置本地保存，任务入队时读取快照。
import {rememberChoice,rankChoices} from './chuhaichangyongpaixu.js';
export function mountSubtitleEditor(root,{fileUrl,notify}){
 const panel=document.createElement('details');panel.className='chuhai-advanced';panel.open=true;
 panel.innerHTML=`<summary>字幕样式与画面预览</summary><label>短视频样式预设<select data-preset><option value="">自定义样式</option></select></label><p class="hint" data-font-status>正在读取本地字体…</p><div class="chuhai-style-fields">
 <label>位置<select data-style="position"><option value="bottom">底部居中</option><option value="middle">画面居中</option><option value="top">顶部居中</option></select></label>
 <label>字体<input data-style="font" list="chuhai-font-options" value="Arial" maxlength="80"><datalist id="chuhai-font-options"><option>Arial</option><option>Microsoft YaHei</option><option>SimSun</option><option>KaiTi</option><option>Times New Roman</option></datalist></label>
 <label>字号（以1920高画面为基准）<input data-style="size" type="number" min="18" max="120" value="48"></label>
 <label>文字颜色<input data-style="color" type="color" value="#ffffff"></label><label>描边颜色<input data-style="outlineColor" type="color" value="#000000"></label>
 <label>描边粗细<input data-style="outline" type="number" min="0" max="8" value="2"></label><label>距边缘（%）<input data-style="margin" type="number" min="0" max="40" value="6"></label><label><input data-style="bold" type="checkbox">粗体</label></div>
 <div class="chuhai-style-fields"><label>水平位置（%）<input data-style="x" type="number" min="0" max="100" step="0.1" placeholder="拖动后自动填写"></label><label>垂直位置（%）<input data-style="y" type="number" min="0" max="100" step="0.1" placeholder="拖动后自动填写"></label><label>阴影距离<input data-style="shadow" type="number" min="0" max="12" value="1"></label><label>阴影颜色<input data-style="shadowColor" type="color" value="#000000"></label><label>发光强度<input data-style="glow" type="number" min="0" max="16" value="0"></label><label>发光颜色<input data-style="glowColor" type="color" value="#ffffff"></label></div>
 <button class="btn" data-style-video>选择预览视频</button><p class="hint">按住画面中的字幕拖动，坐标会自动保存。位置快捷选项可重置拖动坐标。</p><div class="chuhai-caption-frame"><video controls muted playsinline></video><span class="chuhai-caption-overlay" tabindex="0" role="button" aria-label="拖动字幕位置">Every voice deserves to be heard.</span></div>
 <label>预览文字<input data-style-text value="Every voice deserves to be heard."></label><p class="hint">画面排版预览；实际导出由FFmpeg渲染，字体缺失时可能替换。样式修改用于新导入任务。</p>`;
 root.querySelector('.chuhai-grid > section').append(panel);
 const fields=[...panel.querySelectorAll('[data-style]')],video=panel.querySelector('video'),frame=panel.querySelector('.chuhai-caption-frame'),caption=panel.querySelector('.chuhai-caption-overlay');
 const key='ipfactory.chuhai.subtitleStyle.v1';try{const saved=JSON.parse(localStorage.getItem(key)||'{}');for(const field of fields)if(saved[field.dataset.style]!==undefined){if(field.type==='checkbox')field.checked=!!saved[field.dataset.style];else field.value=saved[field.dataset.style];}}catch{}
 const settings=()=>Object.fromEntries(fields.map(field=>[field.dataset.style,field.type==='checkbox'?field.checked:field.type==='number'?(field.value===''?null:Number(field.value)):field.value]));
 const field=key=>fields.find(input=>input.dataset.style===key);
 const update=()=>{const s=settings(),scale=frame.clientHeight/1920,manual=s.x!=null&&s.y!=null;caption.textContent=panel.querySelector('[data-style-text]').value;Object.assign(caption.style,{fontFamily:`"${s.font}",Arial`,fontSize:`${s.size*scale}px`,fontWeight:s.bold?'700':'400',color:s.color,webkitTextStroke:`${s.outline*scale}px ${s.outlineColor}`,paintOrder:'stroke fill',left:manual?s.x+'%':'6%',right:manual?'auto':'6%',width:manual?'88%':'auto',textShadow:`${s.shadow*scale}px ${s.shadow*scale}px 0 ${s.shadowColor},0 0 ${s.glow*scale}px ${s.glowColor},0 0 ${s.glow*scale*2}px ${s.glowColor}`,top:manual?s.y+'%':s.position==='top'?s.margin+'%':s.position==='middle'?'50%':'auto',bottom:manual?'auto':s.position==='bottom'?s.margin+'%':'auto',transform:manual?'translate(-50%,-50%)':s.position==='middle'?'translateY(-50%)':'none'});try{localStorage.setItem(key,JSON.stringify(s));}catch{}};
 field('position').addEventListener('change',()=>{field('x').value='';field('y').value='';update();});
 let pointer=null,offsetX=0,offsetY=0;
 const move=event=>{const bounds=frame.getBoundingClientRect();if(!bounds.width||!bounds.height)return;field('x').value=(Math.max(0,Math.min(100,(event.clientX-offsetX-bounds.left)/bounds.width*100))).toFixed(1);field('y').value=(Math.max(0,Math.min(100,(event.clientY-offsetY-bounds.top)/bounds.height*100))).toFixed(1);update();};
 caption.addEventListener('pointerdown',event=>{if(event.button!==0)return;const bounds=caption.getBoundingClientRect();offsetX=event.clientX-bounds.left-bounds.width/2;offsetY=event.clientY-bounds.top-bounds.height/2;pointer=event.pointerId;caption.setPointerCapture(pointer);event.preventDefault();});
 caption.addEventListener('pointermove',event=>{if(pointer===event.pointerId)move(event);});
 const release=()=>{pointer=null;};caption.addEventListener('pointerup',release);caption.addEventListener('pointercancel',release);
 caption.addEventListener('keydown',event=>{const offsets={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};if(!offsets[event.key])return;event.preventDefault();const s=settings(),d=offsets[event.key];field('x').value=Math.max(0,Math.min(100,(s.x??50)+d[0]));field('y').value=Math.max(0,Math.min(100,(s.y??(s.position==='top'?s.margin:s.position==='middle'?50:100-s.margin))+d[1]));update();});
 window.api.chuhai.fontCatalog?.().then(async catalog=>{
  if(!catalog.ok)throw Error(catalog.message||'字体目录读取失败');
  const presets=catalog.presets||[],select=panel.querySelector('[data-preset]');
  const fontSelect=document.createElement('select');fontSelect.setAttribute('aria-label','常用优先的字体');field('font').before(fontSelect);
  const fonts=catalog.fonts||[];
  const sortChoices=()=>{const current=select.value;select.replaceChildren(new Option('自定义样式',''),...rankChoices(presets,'styles',p=>p.id).map(p=>new Option(p.name,p.id)));select.value=current;const ordered=rankChoices(fonts,'fonts',font=>font.name);panel.querySelector('datalist').replaceChildren(...ordered.map(font=>new Option(font.name,font.name)));fontSelect.replaceChildren(new Option('选择字体（常用优先）',''),...ordered.map(font=>new Option(font.name,font.name)));fontSelect.value=field('font').value;};
  sortChoices();
  fontSelect.onchange=()=>{if(!fontSelect.value)return;field('font').value=fontSelect.value;rememberChoice('fonts',fontSelect.value);sortChoices();update();};
  field('font').addEventListener('change',()=>{rememberChoice('fonts',field('font').value);sortChoices();});
  select.onchange=()=>{const preset=presets.find(p=>p.id===select.value);if(!preset)return;for(const input of fields){const value=preset[input.dataset.style];if(value!==undefined){if(input.type==='checkbox')input.checked=!!value;else input.value=value;}}rememberChoice('styles',preset.id);rememberChoice('fonts',preset.font);sortChoices();field('x').value='';field('y').value='';update();};
  const cache=window.__chuhaiFontFaces||(window.__chuhaiFontFaces=new Map());
  const loads=fonts.map(async font=>{if(!cache.has(font.name)){const weight=/%5B|\[/.test(font.source||'')?'100 900':/-Bold/i.test(font.source||'')?'700':'400';const face=new FontFace(font.name,`url("${fileUrl(font.path)}")`,{weight});cache.set(font.name,face.load().then(loaded=>document.fonts.add(loaded)));}await cache.get(font.name);});
  const loaded=await Promise.allSettled(loads);panel.querySelector('[data-font-status]').textContent=`本地字体 ${loaded.filter(result=>result.status==='fulfilled').length}/${fonts.length} · 样式 ${presets.length} 套（英文字幕优先，中文可能回退）`;update();
 }).catch(error=>{panel.querySelector('[data-font-status]').textContent='字体目录不可用：'+error.message;});
 panel.addEventListener('input',update);panel.addEventListener('toggle',update);const resize=new ResizeObserver(update);resize.observe(frame);
 video.addEventListener('loadedmetadata',()=>{frame.style.aspectRatio=`${video.videoWidth}/${video.videoHeight}`;update();});
 panel.querySelector('[data-style-video]').onclick=notify(async()=>{const result=await window.api.openFile({filters:[{name:'视频',extensions:['mp4','mov','mkv','webm']}]});if(result.filePaths?.[0])video.src=fileUrl(result.filePaths[0]);});
 return {settings:()=>{rememberChoice('fonts',field('font').value);rememberChoice('styles',panel.querySelector('[data-preset]').value);return settings();},dispose:()=>{resize.disconnect();video.pause();},setVideo:path=>{if(path)video.src=fileUrl(path);}};
}
