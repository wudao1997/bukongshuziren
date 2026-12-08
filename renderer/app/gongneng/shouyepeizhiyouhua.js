import { mountKaipaiTemplatePicker } from "./kaipaimobanxuanze.js";
// 首页交互增强：本地/云端字幕音乐标签、开拍网感任务入口、剪辑参数与结果定位。
import { resolveCloudApiKeyByProvider } from "./shouyekelongyinpin.js";

export function mountHomeEnhancements({ root, toast, getAudio, getTalking, getEdited, setOutput, persistOutput, getLocalBusy, log }) {
  if (!document.querySelector("#shouye-peizhi-style")) {
    const link = document.createElement("link");
    link.id = "shouye-peizhi-style";
    link.rel = "stylesheet";
    link.href = new URL("./shouyepeizhiyouhua.css", import.meta.url).href;
    document.head.append(link);
  }
  const files = [
    ["#btn-gen-audio", getAudio], ["#btn-gen-talking", getTalking], ["#btn-start-edit", getEdited]
  ].map(([selector, getPath]) => {
    const source = root.querySelector(selector);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn home-result-location";
    button.textContent = "打开文件位置";
    button.title = "在文件夹中选中当前预览的生成文件";
    button.addEventListener("click", async () => {
      const path = String(getPath() || "").trim();
      if (!path) return toast("请先生成文件。");
      try { const res = await window.api.shell.reveal({ path }); if (!res?.ok) toast(res?.message || "文件不存在或打开失败。"); }
      catch { toast("打开文件位置失败。"); }
    });
    source?.after(button);
    return { button, getPath };
  });
  const refreshFiles = () => files.forEach(({ button, getPath }) => { button.disabled = !getPath(); });
  refreshFiles();

  const editToggle = root.querySelector("#home-edit-green-toggle");
  const flags = editToggle.closest(".inline-flags");
  const edit = document.createElement("div");
  edit.className = "home-edit-settings";
  edit.innerHTML = `
    <div class="home-edit-grid">
      <label>静音阈值 <select id="home-edit-threshold"><option value="-45">轻柔人声 · −45 dB</option><option value="-40" selected>标准 · −40 dB</option><option value="-32">明显底噪 · −32 dB</option></select></label>
      <label>气口长度 <select id="home-edit-silence"><option value="0.3">紧凑 · 0.3 秒</option><option value="0.45" selected>自然 · 0.45 秒</option><option value="0.8">舒缓 · 0.8 秒</option></select></label>
    </div>
    <p class="hint">同步剪辑画面和声音，保留句尾余量。底噪较大时可调整静音阈值。</p>
    <div id="home-edit-green-settings" hidden>
      <button type="button" class="btn" id="home-edit-pick-bg">选择替换背景</button>
      <span id="home-edit-bg-name" class="hint">支持图片或视频</span>
      <label>抠像强度 <input id="home-edit-green-similarity" type="range" min="0.05" max="0.5" step="0.01" value="0.22" /></label>
      <p class="hint">适用于纯绿背景；绿色衣物可能被一并去除。背景视频会循环并保留口播原声。</p>
    </div>`;
  flags.after(edit);
  let backgroundPath = "";
  editToggle.addEventListener("change", () => { edit.querySelector("#home-edit-green-settings").hidden = !editToggle.checked; });
  root.querySelector("#home-edit-auto-cut").addEventListener("change", (e) => {
    edit.querySelectorAll(".home-edit-grid select").forEach((item) => { item.disabled = !e.target.checked; });
  });
  edit.querySelector("#home-edit-pick-bg").addEventListener("click", async () => {
    const res = await window.api.openFile({ filters: [{ name: "背景图片或视频", extensions: ["png", "jpg", "jpeg", "webp", "bmp", "mp4", "mov", "mkv", "webm"] }] });
    if (res?.canceled || !res?.filePaths?.[0]) return;
    backgroundPath = res.filePaths[0];
    edit.querySelector("#home-edit-bg-name").textContent = backgroundPath.split(/[\\/]/).pop();
    edit.querySelector("#home-edit-bg-name").title = backgroundPath;
  });

  const body = root.querySelector("#btn-auto-bgm").closest(".module-body");
  const manual = document.createElement("div");
  manual.id = "home-sub-manual";
  const sharedPreview = root.querySelector("#home-sub-bgm-preview").closest(".field");
  [...body.children].filter((child) => child !== sharedPreview).forEach((child) => manual.append(child));
  const tabs = document.createElement("div");
  tabs.className = "home-config-tabs";
  tabs.setAttribute("role", "tablist");
  tabs.innerHTML = `<button type="button" role="tab" id="home-tab-local" aria-controls="home-sub-manual" aria-selected="true" class="is-active">本地手动配置</button><button type="button" role="tab" id="home-tab-cloud" aria-controls="home-sub-cloud" aria-selected="false">云端自动配置</button>`;
  const cloud = document.createElement("div");
  cloud.id = "home-sub-cloud";
  cloud.hidden = true;
  cloud.className = "home-cloud-config";
  cloud.innerHTML = `<div class="home-cloud-header"><span class="pill">开拍 · 网感剪辑</span><strong>一键包装口播视频</strong></div>
    <p class="hint">按开拍网感模板自动包装字幕、音乐等效果，具体效果以模板为准。视频将上传开拍并消耗账号额度。</p>
    <label class="chk"><input type="checkbox" id="home-cloud-quick-cut" /> 同时启用文字快剪</label>
    <p class="hint">先在「模型 → 平台凭证库 → 开拍」填写 Access Key 与 Secret Key。支持最长 10 分钟、300MB、宽高不超过 4096 的视频。</p>
    <div class="card-actions"><button type="button" class="btn btn-primary" id="home-cloud-run">一键剪辑</button><button type="button" class="btn" id="home-cloud-resume">续查原任务</button></div>
    <div class="hint home-cloud-status" role="status" aria-live="polite">待开始 · 默认使用视频编辑结果，也可使用已生成的口播视频。</div>`;
  manual.setAttribute("role", "tabpanel");
  manual.setAttribute("aria-labelledby", "home-tab-local");
  cloud.setAttribute("role", "tabpanel");
  cloud.setAttribute("aria-labelledby", "home-tab-cloud");
  body.prepend(tabs, manual, cloud);
  const templatePicker = mountKaipaiTemplatePicker(cloud, toast);
  let busy = false;
  let currentTask = "";
  const status = cloud.querySelector(".home-cloud-status");
  const runButton = cloud.querySelector("#home-cloud-run");
  const resumeButton = cloud.querySelector("#home-cloud-resume");
  const tabButtons = [...tabs.querySelectorAll("button")];
  const selectTab = (index) => {
    if (busy || getLocalBusy()) return toast("请先等待当前任务结束，或停止当前任务。");
    manual.hidden = index !== 0;
    cloud.hidden = index !== 1;
    tabButtons.forEach((button, i) => { button.classList.toggle("is-active", i === index); button.setAttribute("aria-selected", String(i === index)); button.tabIndex = i === index ? 0 : -1; });
  };
  tabButtons.forEach((button, index) => {
    button.tabIndex = index === 0 ? 0 : -1;
    button.addEventListener("click", () => selectTab(index));
    button.addEventListener("keydown", (e) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
      e.preventDefault();
      const next = e.key === "Home" ? 0 : e.key === "End" ? 1 : 1 - index;
      selectTab(next); tabButtons[next].focus();
    });
  });
  async function runCloud(resume) {
    if (busy) { runButton.disabled = true; await window.api.kaipai.cancel({ taskId: currentTask }); return; }
    if (getLocalBusy()) return toast("本地合成正在进行，请先等待完成。");
    const videoPath = getEdited() || getTalking();
    if (!resume && !videoPath) return toast("请先生成口播视频或剪辑视频。");
    const apiKey = await resolveCloudApiKeyByProvider("kaipai");
    if (!apiKey) return toast("请先在模型菜单的平台凭证库配置开拍 AK/SK。");
    busy = true;
    templatePicker.setDisabled(true);
    currentTask = `kaipai_${Date.now()}`;
    runButton.textContent = "停止等待";
    resumeButton.disabled = true;
    cloud.querySelector("#home-cloud-quick-cut").disabled = true;
    const unsubscribe = window.api.kaipai.onLog((data) => { if (data.taskId === currentTask) { status.textContent = data.message; log(data.message); } });
    status.textContent = resume ? "正在续查原任务…" : "准备提交开拍网感剪辑…";
    try {
      const res = await window.api.kaipai.run({ taskId: currentTask, apiKey, videoPath, resume, templateId: templatePicker.getTemplateId(), quickCut: cloud.querySelector("#home-cloud-quick-cut").checked });
      if (!res?.ok) throw new Error(res?.message || "开拍剪辑失败");
      setOutput(res.outPath);
      persistOutput();
      window.dispatchEvent(new CustomEvent("ipfactory:homeExportRefresh"));
      status.textContent = "网感剪辑完成，已下载成片，可在下方预览。";
      toast("开拍剪辑完成。");
    } catch (e) { status.textContent = String(e.message || e); log(status.textContent); toast(status.textContent); }
    finally { unsubscribe?.(); templatePicker.setDisabled(false); busy = false; currentTask = ""; runButton.textContent = "一键剪辑"; runButton.disabled = false; resumeButton.disabled = false; cloud.querySelector("#home-cloud-quick-cut").disabled = false; }
  }
  runButton.addEventListener("click", () => runCloud(false).catch((e) => toast(String(e.message || e))));
  resumeButton.addEventListener("click", () => runCloud(true).catch((e) => toast(String(e.message || e))));
  return {
    refreshFiles,
    editOptions: () => ({ backgroundPath, greenSimilarity: Number(edit.querySelector("#home-edit-green-similarity").value), silenceThreshold: Number(edit.querySelector("#home-edit-threshold").value), silenceDuration: Number(edit.querySelector("#home-edit-silence").value) })
  };
}
