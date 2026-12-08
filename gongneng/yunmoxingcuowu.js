// 云端文本模型错误：保留HTTP/业务码及必要提示，隐藏密钥，禁止把完整响应和认证URL写入日志。
function clean(value, apiKey) {
  let text=String(value||'');
  if(apiKey)text=text.split(String(apiKey)).join('[凭证已隐藏]');
  return text.replace(/Bearer\s+[^\s"',;]+/gi,'Bearer [凭证已隐藏]')
    .replace(/((?:api[_-]?key|access[_-]?token|authorization|secret|password)["']?\s*[:=]\s*["']?)[^\s"'&,;}]+/gi,'$1[凭证已隐藏]')
    .replace(/https?:\/\/[^\s<>"']+/gi,'[链接已隐藏]').replace(/[\r\n\x00-\x1f]+/g,' ').slice(0,600);
}
function cloudModelError({statusCode,data,endpoint,model,apiKey}) {
  let host='';try{host=new URL(endpoint).hostname;}catch{}
  const provider=host==='open.bigmodel.cn'?'智谱':host.includes('dashscope')?'阿里云百炼':host.includes('tencentmaas')?'腾讯TokenHub':'云端模型';
  const detail=data?.error||data||{};
  const code=clean(detail.code||data?.code,apiKey);
  const message=clean(typeof detail==='string'?detail:detail.message||detail.msg||data?.message,apiKey);
  let hint='请核对所选模型与平台配置';
  if(Number(statusCode)===429)hint='平台限制了此次请求，可能是频率、额度或套餐限制；请查看业务码及平台提示，核实后再继续';
  if(provider==='智谱'){
    if(code==='1113')hint='账户欠费，请到智谱核实账户余额；软件不会自动充值';
    if(code==='1302')hint='请求达到平台速率限制，请暂停其他调用，稍后确认继续';
    if(code==='1305')hint='该模型当前访问量过大，请稍后继续或手动选择其他翻译模型';
    if(['1308','1310','1316','1317','1318','1319','1320','1321'].includes(code))hint='已达到套餐或消费用量上限，请核实平台重置时间及限额';
    if(['1309','1311','1314','1315'].includes(code))hint='当前套餐或密钥不适用于此模型，请核实平台权限与密钥类型';
  }
  if([401,403].includes(Number(statusCode)))hint='平台拒绝认证或访问，请核对凭证、模型权限和账户状态';
  return new Error(`${provider}文本模型 ${clean(model,apiKey)} 请求失败（HTTP ${Number(statusCode)||0}${code?'，业务码 '+code:''}）：${message||'平台未返回具体原因'}。${hint}`);
}
module.exports={cloudModelError};
