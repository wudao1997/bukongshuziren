// 仅排序任务列表副本，保留后台FIFO顺序；历史记录兼容旧时间字段。
export function taskTime(task){
 const candidates=task.status==='completed'?[['generatedAt','生成'],['finishedAt','生成'],['startedAt','开始'],['createdAt','导入']]:task.status==='running'||task.status==='canceling'?[['startedAt','开始'],['createdAt','导入']]:task.status==='failed'||task.status==='needs_review'||task.status==='canceled'?[...(task.status==='canceled'?[['canceledAt','取消']]:[]),['finishedAt','结束'],['startedAt','开始'],['createdAt','导入']]:[['createdAt','导入']];
 for(const [field,label]of candidates){const value=Date.parse(task[field]);if(Number.isFinite(value))return {value,label};}return {value:null,label:'时间未知'};
}
export function sortTasks(tasks,order='newest'){if(order==='queue')return [...tasks];return [...tasks].sort((left,right)=>{const a=taskTime(left).value,b=taskTime(right).value;if(a===null)return b===null?0:1;if(b===null)return -1;return order==='oldest'?a-b:b-a;});}
export function formatTaskTime(task){const info=taskTime(task);return {...info,text:info.value===null?'时间未知':new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date(info.value))};}
