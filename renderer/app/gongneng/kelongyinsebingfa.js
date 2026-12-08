// 克隆音色并发任务管理：每个模型独立跟踪阶段、进度和取消，避免互相覆盖任务 ID。
export function formatCloneFailure(error) {
  const raw = String(error?.message || error || "生成失败");
  if (/os error 1455|页面文件太小|paging file is too small/i.test(raw)) {
    return "本地 TTS 模型加载失败（os error 1455）：Windows 虚拟内存/提交额度不足。请关闭占内存的程序，增大系统页面文件后重试；云端模型的成功结果不受影响。";
  }
  if (/status_code\s*=\s*1043|asr similarity check failed/i.test(raw)) {
    return "MINMAX 音频与逐字稿相似度检查失败（status_code=1043）。试听文本不应当作参考音频逐字稿；请重新克隆，若仍失败请检查参考音频的人声清晰度。";
  }
  // 网络/域名解析类错误：服务器到期或断网时，自建云函数域名无法解析（getaddrinfo ENOTFOUND）。
  // 阿里云克隆已内置"百炼临时上传通道"兜底，这里给出可读指引，避免卡片显示英文乱码。
  if (/ENOTFOUND|getaddrinfo|EAI_AGAIN|ENETUNREACH|ECONNREFUSED|ECONNRESET|ETIMEDOUT|network|socket hang up/i.test(raw)) {
    return "网络连接失败：无法连接云端服务（域名解析失败或服务器不可达）。云端克隆需要联网，请检查网络；若自建服务器已到期，阿里云百炼克隆会自动改用百炼临时通道上传参考音频，请重新点击“一键复刻”重试。";
  }
  return raw;
}

export function createCloneBatch({ onChange, cancelTask }) {
  const tasks = new Map();
  let running = false;

  const notify = () => onChange?.(tasks);
  const update = (modelId, progress, message) => {
    const task = tasks.get(modelId);
    if (!task || task.finished) return;
    task.progress = Math.max(task.progress, Math.min(99, Number(progress) || 0));
    task.message = String(message || task.message);
    notify();
  };
  const cancel = async (modelId) => {
    const task = tasks.get(modelId);
    if (!task || task.finished || task.cancelRequested) return;
    task.cancelRequested = true;
    task.message = "正在取消...";
    notify();
    if (task.started && task.taskId) {
      try {
        const response = await cancelTask(task.taskId);
        if (response?.ok === false) throw new Error(String(response.message || "主进程未能停止任务"));
      } catch (error) {
        task.cancelRequested = false;
        task.message = `取消请求失败：${String(error?.message || error)}`;
        notify();
      }
    }
  };

  return {
    get tasks() { return tasks; },
    get running() { return running; },
    update,
    cancel,
    cancelAll: async () => Promise.all([...tasks.keys()].map((id) => cancel(id))),
    async start(models, worker) {
      if (running) return;
      tasks.clear();
      for (const model of models) {
        tasks.set(model.id, {
          modelId: model.id,
          taskId: `clone_${Date.now()}_${Math.random().toString(16).slice(2)}`,
          progress: 0,
          message: "等待启动",
          started: false,
          finished: false,
          cancelRequested: false,
          status: "pending"
        });
      }
      running = true;
      notify();
      try {
        let localTail = Promise.resolve();
        await Promise.all(models.map(async (model) => {
          const task = tasks.get(model.id);
          let releaseLocal = null;
          if (model.source !== "cloud") {
            const previousLocal = localTail;
            localTail = new Promise((resolve) => { releaseLocal = resolve; });
            task.message = "等待本地 TTS 模型空闲，云端任务并行进行";
            notify();
            await previousLocal;
          }
          try {
            if (task.cancelRequested) {
              task.status = "canceled";
              task.message = "已取消";
              return;
            }
            task.status = "running";
            task.message = "准备参考音频";
            task.progress = 5;
            notify();
            const result = await worker(model, task, (progress, message) => update(model.id, progress, message));
            task.status = task.cancelRequested || result?.canceled ? "canceled" : result?.ok ? "done" : "error";
            task.message = task.status === "done" ? "已完成，可试听" : task.status === "canceled" ? "已取消" : formatCloneFailure(result?.message || "生成失败");
            task.progress = task.status === "done" ? 100 : task.progress;
          } catch (error) {
            task.status = task.cancelRequested ? "canceled" : "error";
            task.message = task.status === "canceled" ? "已取消" : formatCloneFailure(error);
          } finally {
            task.finished = true;
            notify();
            releaseLocal?.();
          }
        }));
      } finally {
        running = false;
        notify();
      }
    }
  };
}
