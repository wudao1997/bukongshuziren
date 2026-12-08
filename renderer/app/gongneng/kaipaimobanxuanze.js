// 云端网感模板选择窗口：从开拍官方候选值接口同步，搜索、预览封面并选择真实模板 ID。
import { resolveCloudApiKeyByProvider } from "./shouyekelongyinpin.js";

export function mountKaipaiTemplatePicker(container, toast) {
  let items = [];
  let selected = null;
  let fetching = false;
  let returnFocus = null;
  let sourceNote = "";
  const row = document.createElement("div");
  row.className = "kaipai-template-row";
  const picked = document.createElement("span");
  picked.className = "hint";
  picked.textContent = "随机模板（默认）";
  const open = document.createElement("button");
  open.type = "button"; open.className = "btn"; open.textContent = "选择模板";
  row.append(picked, open);
  container.querySelector(".home-cloud-header").after(row);
  const dialog = document.createElement("dialog");
  dialog.className = "kaipai-template-dialog";
  dialog.setAttribute("aria-label", "选择开拍网感模板");
  dialog.innerHTML = `<header><div><strong>选择网感模板</strong><p class="hint">同步模板列表不上传视频、不调用权益扣减。成片生成仍按公开 API 规则计费。</p></div><button type="button" class="btn" data-close aria-label="关闭模板窗口">关闭</button></header>
    <div class="kaipai-template-toolbar"><input type="search" placeholder="搜索模板名称或 ID" aria-label="搜索模板" /><button type="button" class="btn" data-sync>同步模板</button><button type="button" class="btn" data-random>随机模板</button></div>
    <p class="hint" data-status role="status" aria-live="polite">可浏览已采集的网页模板，或同步当前开拍 API 账号的可用列表。</p><div class="kaipai-template-grid"></div>`;
  container.append(dialog);
  const status = dialog.querySelector("[data-status]");
  const sync = dialog.querySelector("[data-sync]");
  const search = dialog.querySelector("input");
  const grid = dialog.querySelector(".kaipai-template-grid");
  const pausePreviews = () => dialog.querySelectorAll("video").forEach((video) => video.pause());
  function close() { pausePreviews(); dialog.close(); returnFocus?.focus(); }
  function render() {
    pausePreviews();
    grid.replaceChildren();
    const query = search.value.trim().toLowerCase();
    const visible = items.filter((item) => `${item.name} ${item.id}`.toLowerCase().includes(query));
    for (const item of visible) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "kaipai-template-card";
      card.setAttribute("aria-pressed", String(selected?.id === item.id));
      const image = document.createElement("div");
      image.className = "kaipai-template-cover";
      image.textContent = "网感模板";
      if (item.localCover || item.cover) {
        const img = document.createElement("img");
        img.src = item.localCover ? new URL(item.localCover, import.meta.url).href : item.cover;
        img.alt = item.name; img.loading = visible.indexOf(item) < 10 ? "eager" : "lazy";
        img.decoding = "async"; img.referrerPolicy = "no-referrer";
        img.addEventListener("error", () => img.remove());
        image.append(img);
      }
      if (item.preview && /^https:\/\//.test(item.preview)) {
        let video = null;
        const preview = () => {
          if (!video) {
            video = document.createElement("video");
            video.src = item.preview; video.muted = true; video.loop = true; video.playsInline = true; video.preload = "none";
            video.setAttribute("aria-label", item.name + "模板效果预览");
            image.append(video);
          }
          video.hidden = false;
          video.play().catch(() => { video.hidden = true; });
        };
        const stop = () => { if (video) { video.pause(); video.hidden = true; } };
        card.addEventListener("mouseenter", preview);
        card.addEventListener("mouseleave", stop);
        card.addEventListener("focus", preview);
        card.addEventListener("blur", stop);
      }
      const name = document.createElement("strong"); name.textContent = item.name;
      const id = document.createElement("small"); id.textContent = item.id;
      card.append(image, name, id);
      if (item.description) card.title = item.description;
      card.addEventListener("click", () => { selected = item; picked.textContent = item.name; picked.title = item.id; close(); });
      grid.append(card);
    }
    if (items.length) status.textContent = `${sourceNote} 共 ${items.length} 个模板，当前显示 ${visible.length} 个。悬停预览，点击选择。`;
  }
  async function syncTemplates(useCaptured = false) {
    if (fetching) return;
    fetching = true; sync.disabled = true; sync.textContent = "同步中…";
    status.textContent = "正在读取开拍模板列表…";
    try {
      const apiKey = useCaptured ? "" : await resolveCloudApiKeyByProvider("kaipai");
      const res = await window.api.kaipai.templates({ apiKey });
      if (!res?.ok) throw new Error(res?.message || "模板同步失败");
      items = res.items || [];
      sourceNote = res.source === "web-capture" ? `网页实采目录（${res.capturedAt}）；配置 AK/SK 后可同步 API 可用列表。` : "已同步当前 API 账号可用模板。";
      if (selected && !items.some((item) => item.id === selected.id)) { selected = null; picked.textContent = "随机模板（默认）"; }
      render();
      if (!items.length) status.textContent = "当前凭证未返回可用模板，请检查开拍权限。";
    } catch (e) { status.textContent = String(e.message || e); }
    finally { fetching = false; sync.disabled = false; sync.textContent = "同步模板"; }
  }
  open.addEventListener("click", () => {
    returnFocus = document.activeElement;
    render(); dialog.showModal();
    if (!items.length) syncTemplates(true).catch((e) => toast(String(e.message || e)));
  });
  dialog.querySelector("[data-close]").addEventListener("click", close);
  dialog.querySelector("[data-random]").addEventListener("click", () => { selected = null; picked.textContent = "随机模板（默认）"; picked.removeAttribute("title"); close(); });
  dialog.addEventListener("cancel", () => { pausePreviews(); returnFocus?.focus(); });
  sync.addEventListener("click", () => syncTemplates(false));
  search.addEventListener("input", render);
  return { getTemplateId: () => selected?.id || "", setDisabled: (disabled) => { open.disabled = disabled; } };
}
