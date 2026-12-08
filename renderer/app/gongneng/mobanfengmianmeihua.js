// 模板图库美化：原创人像、可读的样式示意封面及一次性本地名称升级。
// 仅用于选择卡片，不修改成片样式、用户底图、模板 ID 或选中状态。
let portrait = "";
let artworkPromise;
export const prepareTemplateGalleryArtwork = () => artworkPromise ||= new Promise((resolve) => {
  const image = new Image();
  image.onload = () => {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 360; canvas.height = 540;
      const ctx = canvas.getContext("2d");
      const scale = Math.max(360 / image.width, 540 / image.height);
      const w = image.width * scale, h = image.height * scale;
      ctx.drawImage(image, (360 - w) / 2, (540 - h) / 2, w, h);
      portrait = canvas.toDataURL("image/jpeg", 0.86);
    } catch (error) { console.warn("模板展示人像读取失败", error); }
    resolve();
  };
  image.onerror = () => resolve();
  image.src = new URL("../assets/moban/yuanchuangrenxiang.png", import.meta.url).href;
});

const subtitleNames = {
  "tonghang-subtitle-jinhei": "鎏金夜语", "tonghang-subtitle-hongbai": "赤焰锋芒",
  "tonghang-subtitle-fense": "樱语轻声", "tonghang-subtitle-qinglan": "晴蓝映语",
  "tonghang-subtitle-heidi-jinhuang": "曜金焦点", "tonghang-subtitle-lanse-biaoqian": "蓝调对白",
  bendi_wanggan_WSEC0001: "暖白絮语", bendi_wanggan_WSEC0006: "轻樱漫语", bendi_wanggan_WSEC0009: "流金映像"
};
const coverNames = {
  "tonghang-cover-xiehuangbai": "日光焦点", "tonghang-cover-dasizibao": "一眼入题",
  "tonghang-cover-landi-baizi": "深蓝序章", "tonghang-cover-huangbai-shimiao": "鎏光宣言",
  "tonghang-cover-renxiang-juzhong": "主角时刻", "tonghang-cover-qinglan-xumiao": "晴岚映像",
  "tonghang-cover-fenghong-xubai": "绯色灵感", "tonghang-cover-honghuang-xumiao": "赤金热映"
};
// 原名称留档；已完成升级的模板不再改名，之后用户手动重命名仍然有效。
export const beautifyTemplateStore = (type, store) => {
  if (!store || !Array.isArray(store.templates)) return store;
  const names = type === "subtitle" ? subtitleNames : coverNames;
  const pool = type === "subtitle" ? ["星河清谈", "清风独白", "光影拾句", "晨光有声", "月白心语", "金橙热话"] : ["光影开场", "星幕主张", "晨曦映像", "青空来信", "浮光纪事", "暖阳定格"];
  const used = new Set([...Object.values(names), ...store.templates.filter(t => t?.galleryNameVersion === 1).map(t => t.name)]);
  let changed = false, index = 0;
  for (const tpl of store.templates) {
    if (!tpl || tpl.id === "system" || (tpl.templateSource || tpl.source) === "cloud" || tpl.galleryNameVersion === 1) continue;
    let name = names[tpl.id];
    if (!name) {
      const base = pool[index++ % pool.length]; name = base;
      let n = 2; while (used.has(name)) name = `${base}·${n++}`;
    }
    used.add(name);
    tpl.galleryOriginalName = tpl.name || "";
    tpl.name = name; tpl.galleryNameVersion = 1; changed = true;
  }
  if (changed) {
    try { localStorage.setItem(`ipfactory.${type}.templates.v1`, JSON.stringify(store)); }
    catch (error) { console.warn("模板名称保存失败", error); }
  }
  return store;
};

const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]));
const color = (value, fallback) => /^#[\da-f]{3,8}$/i.test(String(value || "")) ? value : fallback;
const cache = new Map();
export const createTemplateGalleryPreview = (type, tpl = {}) => {
  // 旧快照统一换成新展示封面；更新后主动保存的自定义封面仍可覆盖。
  if (((tpl.templateSource || tpl.source) === "cloud" || tpl.galleryUseSavedCover === true) && tpl.previewCover) return tpl.previewCover;
  const key = JSON.stringify([type, tpl, !!portrait]);
  if (cache.has(key)) return cache.get(key);
  const isSub = type === "subtitle", top = isSub ? (tpl.title?.lines?.[0] || tpl.title || {}) : (tpl.main || {});
  const second = isSub ? (tpl.title?.lines?.[1] || top) : (tpl.sub || {});
  const body = tpl.body || {};
  const mainColor = color(top.color, "#ffe259"), subColor = color(second.color, "#ffffff");
  const stroke = color(top.outlineColor, "#232128");
  const text = (content, y, size, fill, outline = stroke, extra = "") => `<text x="180" y="${y}" text-anchor="middle" font-family="Microsoft YaHei, sans-serif" font-weight="900" font-size="${size}" fill="${fill}" stroke="${outline}" stroke-width="${Math.max(1.5, size * .065)}" paint-order="stroke" stroke-linejoin="round" ${extra}>${esc(content)}</text>`;
  const name = String(tpl.name || "光影主张").replace(/·\d+$/, "").slice(0, 6);
  let lettering;
  if (isSub) {
    lettering = tpl.title?.enable === false ? "" : text("让表达", 65, 47, mainColor) + text("自带光芒", 119, 45, subColor, color(second.outlineColor, stroke));
    lettering += text("把热爱说给世界听", 422, 29, color(body.color, "#ffffff"), color(body.outlineColor, "#222222"));
    if (tpl.keywordFx?.enable === true) {
      const groups = Object.values(tpl.keywordFx.groups || {});
      lettering += text("每一句 都有力量", 462, 27, color(groups[0]?.color, "#ffe259"));
    } else lettering += text("记录每一个闪光时刻", 461, 23, color(body.color, "#ffffff"));
  } else {
    const layout = String(tpl.id || "").includes("juzhong") ? 1 : String(tpl.id || "").includes("dasizibao") ? 2 : 0;
    const y = layout === 1 ? 355 : layout === 2 ? 75 : 72;
    lettering = text(name.slice(0, 2), y, 57, mainColor) + text(name.slice(2) || "时刻", y + 65, 57, mainColor);
    if (tpl.sub?.enable !== false) lettering += text("让好内容 · 被看见", layout === 1 ? 465 : 463, 27, subColor, color(second.outlineColor, "#232128"));
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="540" viewBox="0 0 360 540"><defs><linearGradient id="shade" x2="0" y2="1"><stop stop-color="#101016" stop-opacity=".38"/><stop offset=".42" stop-color="#101016" stop-opacity="0"/><stop offset="1" stop-color="#101016" stop-opacity=".66"/></linearGradient></defs><rect width="360" height="540" fill="#8d999f"/>${portrait ? `<image href="${portrait}" width="360" height="540"/>` : ""}<rect width="360" height="540" fill="url(#shade)"/>${lettering}<text x="180" y="518" text-anchor="middle" fill="#fff" opacity=".82" font-family="Microsoft YaHei, sans-serif" font-size="16">${isSub ? "字幕样式示意" : "封面排版示意"}</text></svg>`;
  const result = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  if (cache.size > 80) cache.clear();
  cache.set(key, result); return result;
};
