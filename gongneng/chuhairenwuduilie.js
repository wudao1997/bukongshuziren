// 克隆出海持久队列：FIFO单任务执行、暂停后续任务、取消、故障隔离及断电待确认。
// 生成服务由调用者注入，任务只记录资源/模型ID，禁止落盘凭证。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const clone = value => JSON.parse(JSON.stringify(value));
function safeData(value) {
  if (Array.isArray(value)) return value.map(safeData);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !/api.?key|token|password|secret|authorization|cookie/i.test(key))
    .map(([key, item]) => [key, safeData(item)]));
  if(typeof value==='string'){
    const redacted=value.replace(/([?&](?:api[_-]?key|access[_-]?token|token|secret|password)=)[^&\s]+/gi,'$1[凭证已隐藏]');
    if(/^(?:https?|wss?):\/\//i.test(redacted))try{const url=new URL(redacted);if(url.username)url.username='hidden';if(url.password)url.password='hidden';return url.toString();}catch{}
    return redacted;
  }
  return value;
}
class ChuhaiQueue extends EventEmitter {
  constructor({ filePath, execute }) {
    super(); this.filePath = filePath; this.execute = execute; this.running = false;this.signatures=new Map();
    this.state = { version: 1, paused: true, tasks: [] };
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (parsed.version !== 1 || !Array.isArray(parsed.tasks)) throw Error('出海队列文件格式异常，已停止加载以保护数据');
      this.state = parsed; this.state.paused = true;
      this.state.tasks.forEach(task => {
        if (task.status === 'running' || task.status === 'canceling') {
          task.status = 'needs_review'; task.message = '软件中断，请核实当前阶段结果后再继续，避免重复生成';
        }
      });
      this.save();
    }
  }
  snapshot() { return clone(this.state); }
  save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const temp = this.filePath + '.tmp';
    fs.writeFileSync(temp, JSON.stringify(safeData(this.state), null, 2), 'utf8');
    fs.renameSync(temp, this.filePath);
    try {
      const entries=[];
      for(const task of this.state.tasks){
        const summary={id:task.id,name:task.name,status:task.status,stage:task.stage,progress:task.progress,heartbeatAt:task.heartbeatAt,waitSeconds:task.waitSeconds,message:String(task.message||'').slice(0,500)};
        const signature=JSON.stringify(summary);
        if(this.signatures.get(task.id)!==signature){
          const entry=JSON.stringify({at:new Date().toISOString(),...summary});entries.push(entry);this.signatures.set(task.id,signature);
          if(task.artifacts?.directory&&fs.existsSync(task.artifacts.directory))fs.appendFileSync(path.join(task.artifacts.directory,'stages.jsonl'),entry+'\n','utf8');
        }
      }
      if(entries.length)fs.appendFileSync(path.join(path.dirname(this.filePath),'events.jsonl'),entries.join('\n')+'\n','utf8');
    }catch(error){this.state.lastLogError='阶段日志写入失败：'+String(error.message||error);}
    this.emit('change', this.snapshot());
  }
  enqueue(inputs, settings = {}) {
    if (!Array.isArray(inputs) || !inputs.length || inputs.length > 500) throw Error('每批请选择1至500个视频');
    const seen = new Set(this.state.tasks.filter(t => ['pending','running','canceling','needs_review'].includes(t.status)).map(t => t.inputPath.toLowerCase()));
    const tasks = [];
    for (const input of inputs) {
      if (typeof input !== 'string' || !path.isAbsolute(input)) throw Error('视频路径必须是绝对路径');
      const inputPath = path.resolve(input);
      const inputStat=fs.statSync(inputPath);
      if (!inputStat.isFile()) throw Error('不是视频文件：' + inputPath);
      if (!/\.(mp4|mov|mkv|avi|webm|m4v|mts)$/i.test(inputPath)) throw Error('不支持的视频格式：' + inputPath);
      if (seen.has(inputPath.toLowerCase())) continue;
      seen.add(inputPath.toLowerCase());
      tasks.push({ id: crypto.randomUUID(), inputPath, inputFingerprint:{size:inputStat.size,mtimeMs:inputStat.mtimeMs},name: path.basename(inputPath), status: 'pending', stage: 'pending', progress: 0,
        settings: safeData(clone(settings)), artifacts: {}, createdAt: new Date().toISOString(), message: '等待生成' });
    }
    this.state.tasks.push(...tasks); this.save(); void this.drive(); return tasks.map(t => t.id);
  }
  start() { this.state.paused = false; this.save(); void this.drive(); }
  pause() { this.state.paused = true; this.save(); }
  cancel(id) {
    const task = this.find(id);
    if (task.status === 'running') { task.status = 'canceling'; task.message = '正在停止当前步骤；已提交的云端任务可能仍会运行'; this.controller?.abort(); }
    else if (['pending','needs_review','failed'].includes(task.status)) { task.status = 'canceled'; task.canceledAt = new Date().toISOString(); task.message = '已取消'; }
    this.save();
  }
  retry(id, { confirmed = false } = {}) {
    const task = this.find(id);
    if (!['failed','needs_review','canceled'].includes(task.status)) throw Error('当前任务不能重新入队');
    if (!confirmed) throw Error('请先核实已有远端任务及结果，再确认重新入队');
    task.status = 'pending'; task.message = '已确认，等待继续'; task.error = '';
    // 重试追加到队尾，保持其他等待任务的先后顺序。
    this.state.tasks = this.state.tasks.filter(t => t.id !== id); this.state.tasks.push(task);
    this.save(); void this.drive();
  }
  find(id) { const task = this.state.tasks.find(t => t.id === id); if (!task) throw Error('任务不存在'); return task; }
  async drive(){
    try{await this.pump();}catch(error){
      this.state.paused=true;this.state.lastError='队列保存或调度失败：'+String(error.message||error);
      for(const task of this.state.tasks)if(['running','canceling'].includes(task.status)){task.status='needs_review';task.message=this.state.lastError;}
      try{this.save();}catch{}this.emit('change',this.snapshot());
    }
  }
  async pump() {
    if (this.running || this.state.paused) return;
    this.running = true;
    try {
      while (!this.state.paused) {
        const task = this.state.tasks.find(t => t.status === 'pending'); if (!task) {this.state.paused=true;this.save();break;}
        this.controller = new AbortController(); task.status = 'running'; task.startedAt = new Date().toISOString(); this.save();
        const heartbeat=setInterval(()=>{task.heartbeatAt=new Date().toISOString();task.waitSeconds=Math.round((Date.now()-new Date(task.stageStartedAt||task.startedAt).getTime())/1000);try{this.save();}catch(error){this.state.lastError='心跳保存失败：'+String(error.message||error);this.state.paused=true;}},10000);
        try {
          const result = await this.execute(clone(task), {
            signal: this.controller.signal,
            checkpoint: (stage, artifacts = {}, message = '', progress = 0) => {
              // 已提交的远端调用可能在取消后返回；仍记录其结果，避免丢失音色/任务ID。
              if(task.stage!==String(stage))task.stageStartedAt=new Date().toISOString();
              task.stage = String(stage); Object.assign(task.artifacts, safeData(artifacts));
              task.message = String(message); task.progress = Math.max(task.progress||0, Math.min(100, Number(progress) || 0)); this.save();
            }
          });
          if (this.controller.signal.aborted) throw Error('canceled');
          task.status = 'completed'; task.generatedAt = new Date().toISOString(); task.progress = 100; task.result = safeData(result); task.message = '生成完成';
        } catch (error) {
          if(error?.pauseQueue)this.state.paused=true;
          task.status = this.controller.signal.aborted ? 'needs_review' : error?.needsReview ? 'needs_review' : 'failed';
          task.error = String(error?.message || error); task.message = task.error;
        }
        clearInterval(heartbeat);
        task.finishedAt = new Date().toISOString(); this.save(); this.controller = null;
      }
    } finally { this.running = false; }
  }
}
module.exports = { ChuhaiQueue, safeData };
