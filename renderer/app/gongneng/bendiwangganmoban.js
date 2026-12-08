// 将独立本地基础参考样式注入现有字幕模板库；按ID补充，保留用户修改及现有选中项。
const KEY = "ipfactory.subtitle.templates.v1";
export async function ensureLocalWangganTemplates() {
  if (!window.api?.templateStore?.listLocalWanggan) return;
  const res = await window.api.templateStore.listLocalWanggan();
  if (!res?.ok || !Array.isArray(res.templates)) return;
  let store;
  try { store = JSON.parse(localStorage.getItem(KEY) || "{}"); }
  catch { return { ok: false, message: "本地模板库格式异常，未覆盖原有模板。" }; }
  if (!store || typeof store !== "object" || (store.templates !== undefined && !Array.isArray(store.templates))) return { ok: false, message: "本地模板库结构异常，未覆盖原有模板。" };
  const templates = Array.isArray(store.templates) ? store.templates.slice() : [];
  if (!templates.some((item) => item.id === "system")) templates.unshift({ id: "system", name: "系统模板（默认）", templateSource: "system" });
  const ids = new Set(templates.map((item) => item.id));
  for (const template of res.templates) if (!ids.has(template.id)) { templates.push(template); ids.add(template.id); }
  if (templates.length !== (store.templates || []).length) localStorage.setItem(KEY, JSON.stringify({ ...store, activeId: store.activeId || "system", templates }));
}
