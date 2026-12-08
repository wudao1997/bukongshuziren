// 翻译自修复：容错解析→带失败响应修复→逐句隔离→纯英文回退；只重试已明确返回的文案错误。
function parse(raw,source){
 let text=String(raw||'').replace(/^\s*<think>[\s\S]*?<\/think>\s*/i,'').trim(),value;
 const candidates=[text,text.replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'')];
 for(const opening of ['[','{']){const start=text.indexOf(opening),end=text.lastIndexOf(opening==='['?']':'}');if(start>=0&&end>start)candidates.push(text.slice(start,end+1));}
 for(const candidate of candidates){try{value=JSON.parse(candidate);break;}catch{}}
 if(value===undefined)throw Error('翻译JSON无法解析');
 if(value&&!Array.isArray(value))value=value.translations||value.segments||value.results||value.data||(source.length===1?[value]:null);
 if(!Array.isArray(value)||value.length!==source.length)throw Error('翻译结果句数不匹配');
 const ids=value.map(row=>row&&typeof row==='object'?(row.id??row.index):null),hasIds=ids.some(id=>id!=null);
 let ordered=value;
 if(hasIds){if(ids.some(id=>id==null||!/^\d+$/.test(String(id))))throw Error('翻译句子ID无效');const numbers=ids.map(Number);if(new Set(numbers).size!==source.length)throw Error('翻译句子ID重复');const base=numbers.includes(0)?0:1;ordered=Array(source.length);numbers.forEach((id,i)=>{if(id-base<0||id-base>=source.length)throw Error('翻译句子ID越界');ordered[id-base]=value[i];});}
 return ordered.map((row,index)=>{const en=typeof row==='string'?row:row?.en??row?.english??row?.translation??row?.translatedText??row?.text;
  if(typeof en!=='string'||!/[a-z]/i.test(en)||en.length>5000||/[\u3400-\u9fff]/.test(en))throw Error('翻译缺少有效英文，或仍包含中文');
  return {...source[index],en:en.trim()};});
}
function plainEnglish(raw){const text=String(raw||'').trim().replace(/^["“]|["”]$/g,'');if(!/[a-z]/i.test(text)||/[\u3400-\u9fff\[\]{}]/.test(text)||text.length>5000||/^(?:here (?:is|are)|translation:|english:|sorry|as an ai|i (?:cannot|can't)|unable to)/i.test(text))throw Error('单句回退未返回可用英文');return text;}
async function recoverTranslation(rows,{call,prompt,formatPrompt,onProgress=()=>{},cache={},validate=()=>{}}){
 let previous='',reason='';const validateRows=value=>{value.forEach(validate);return value;};
 for(let attempt=0;!Object.keys(cache).length&&attempt<3;attempt++){
  const raw=await call(rows,{prompt:attempt?prompt+'\n'+formatPrompt:prompt,previousResponse:previous,validationError:reason,mode:'json'});
  try{return validateRows(parse(raw,rows));}catch(error){reason=error.message;previous=String(raw).slice(0,24000);onProgress({stage:'格式校验未通过',message:`第${attempt+1}轮：${reason}；将自动修复`});}
 }
 const result=[];
 for(let index=0;index<rows.length;index++){
  if(cache[index]){try{result.push(...validateRows(parse(JSON.stringify([{id:0,en:cache[index]}]),[rows[index]])));continue;}catch{delete cache[index];}}
  let fixed;
  for(let attempt=0;attempt<3;attempt++){
   const raw=await call([rows[index]],{prompt:prompt+'\n只处理当前这一句，不输出其他句子。\n'+formatPrompt,previousResponse:attempt?previous:'',validationError:reason,mode:attempt===2?'text':'json'});
   try{let value;try{value=parse(raw,[rows[index]]);}catch(error){if(attempt!==2)throw error;value=[{...rows[index],en:plainEnglish(raw)}];}fixed=validateRows(value)[0];break;}catch(error){reason=error.message;previous=String(raw).slice(0,8000);onProgress({stage:'逐句AI校正',message:`第${index+1}/${rows.length}句第${attempt+1}轮：${reason}`});}
  }
  if(!fixed)throw Error(`自动文案校正暂未收敛：第${index+1}/${rows.length}句，${reason}。已修复句子已缓存，避免无效循环消耗额度`);
  cache[index]=fixed.en;result.push(fixed);onProgress({stage:'逐句校正完成',message:`已校正${index+1}/${rows.length}句`,cache:{...cache}});
 }
 return result;
}
module.exports={parse,recoverTranslation};
