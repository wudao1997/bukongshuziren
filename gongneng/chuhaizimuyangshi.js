// 出海字幕样式：入队校验并生成ASS样式，避免字体名和颜色污染字幕脚本。
function normalizeStyle(raw={}){
 const color=(value,fallback)=>/^#[0-9a-f]{6}$/i.test(value||'')?value:fallback;
 const clamp=(value,min,max,fallback)=>Number.isFinite(Number(value))?Math.max(min,Math.min(max,Number(value))):fallback;
 return {font:String(raw.font||'Arial').replace(/[,\r\n{}\\]/g,'').slice(0,80)||'Arial',size:clamp(raw.size,18,120,48),color:color(raw.color,'#ffffff'),outlineColor:color(raw.outlineColor,'#000000'),outline:clamp(raw.outline,0,8,2),position:['top','middle','bottom'].includes(raw.position)?raw.position:'bottom',margin:clamp(raw.margin,0,40,6),bold:!!raw.bold,x:raw.x==null?null:clamp(raw.x,0,100,50),y:raw.y==null?null:clamp(raw.y,0,100,90),shadow:clamp(raw.shadow,0,12,1),shadowColor:color(raw.shadowColor,'#000000'),glow:clamp(raw.glow,0,16,0),glowColor:color(raw.glowColor,'#ffffff')};
}
const assColor=value=>'&H00'+value.slice(5,7)+value.slice(3,5)+value.slice(1,3);
function assStyle(raw){const s=normalizeStyle(raw);return `Style: Default,${s.font},${s.size},${assColor(s.color)},${assColor(s.color)},${assColor(s.outlineColor)},${assColor(s.shadowColor)},${s.bold?-1:0},0,0,0,100,100,0,0,1,${s.outline},${s.shadow},${s.x!=null&&s.y!=null?5:{top:8,middle:5,bottom:2}[s.position]},65,65,${Math.round(s.margin*19.2)},1`;}
function decorateAss(ass,raw){const s=normalizeStyle(raw),position=s.x!=null&&s.y!=null?`\\an5\\pos(${Math.round(s.x*10.8)},${Math.round(s.y*19.2)})`:'';return ass.replace(/^Dialogue: 0,(.*?,Default,,0,0,0,,)(.*)$/gm,(_line,head,text)=>{
 const main=`Dialogue: 1,${head}${position?'{'+position+'}':''}${text}`;
 return s.glow>0?`Dialogue: 0,${head}{${position}\\bord${s.glow}\\blur${s.glow}\\shad0\\1a&HFF&\\3c${assColor(s.glowColor)}}${text}\n${main}`:main;
});}
module.exports={normalizeStyle,assStyle,decorateAss};
