// 平台只读目录适配：固定官方地址，不接受任意URL，不采集网页登录Cookie，不推断账户免费额度。
const endpoints={'deepseek-open-platform':'https://api.deepseek.com/models',siliconflow:'https://api.siliconflow.cn/v1/models'};
function registerPlatformModels(ipcMain){ipcMain.handle('platformModels:list',async(_event,p={})=>{
  if(!endpoints[p.providerId])return {ok:false,message:'此平台尚未接入账户目录API，请登录官方控制台核实模型及额度；软件不会以网页登录代替API授权。'};
  if(!p.apiKey)return {ok:false,message:'请先保存本账号的平台API Key'};
  try{const response=await fetch(endpoints[p.providerId],{headers:{Authorization:'Bearer '+p.apiKey},signal:AbortSignal.timeout(20000),redirect:'error'});
    if(!response.ok)return {ok:false,message:'目录查询失败 HTTP '+response.status+'，请在官方控制台核实凭证或权限'};
    const body=await response.json();if(!Array.isArray(body.data))throw Error('shape');
    return {ok:true,checkedAt:new Date().toISOString(),models:body.data.slice(0,2000).filter(m=>typeof m.id==='string').map(m=>({id:m.id.slice(0,200),quotaStatus:'unknown'}))};
  }catch{return {ok:false,message:'目录查询失败或超时，未发起生成请求；请稍后核实平台状态'};}
});}
module.exports={registerPlatformModels};
