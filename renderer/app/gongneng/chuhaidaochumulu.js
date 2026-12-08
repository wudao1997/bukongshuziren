// 独立管理成片导出目录：本地记忆，与生成任务的缓存目录分开。
export function mountExportDirectory(root,{api,notify,toast}){
 const storageKey='ipfactory.chuhai.exportDirectory.v1';let directory='';try{directory=localStorage.getItem(storageKey)||'';}catch{}
 const panel=document.createElement('div');panel.className='card-actions';panel.style.cssText='margin-top:14px;flex-wrap:wrap';
 const choose=document.createElement('button');choose.className='btn';choose.textContent='选择导出文件夹';choose.id='overseas-export-directory';
 const label=document.createElement('span');label.className='hint';label.id='overseas-export-directory-name';label.style.cssText='overflow-wrap:anywhere;max-width:100%';
 const render=()=>{label.textContent=directory?'成片导出到：'+directory:'尚未选择导出文件夹';label.title=directory;};
 const pick=async()=>{const result=await window.api.openDirectory();if(!result?.directoryPath)return false;directory=result.directoryPath;render();try{localStorage.setItem(storageKey,directory);}catch{toast('目录已选择，本地记忆保存失败');}return true;};
 choose.onclick=notify(pick);panel.append(choose,label);root.querySelector('#overseas-export').parentElement.after(panel);render();
 return {async exportFiles(ids){if(!directory&&!await pick())return;const button=root.querySelector('#overseas-export');button.disabled=true;try{const result=await api.exportBatch({directory,...(ids?{ids}: {})});if(!result?.ok)throw Error(result?.message||'导出失败，请检查文件夹');toast(result.count?`已导出${result.count}条成片及字幕到：${directory}`:'暂无可导出的已完成视频');}finally{button.disabled=false;}}};
}
