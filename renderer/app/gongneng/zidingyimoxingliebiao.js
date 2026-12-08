// 功能：平台自定义模型列表（在各云平台的模型目录里手动增/删模型，服务器到期或云目录为空时也能用）
// 命名：zidingyimoxingliebiao.js（功能中文拼音），遵循“每个功能单独文件、中文注释说明功能”的项目规则。
//
// 背景：模型菜单里每个平台的模型列表来自内置目录 + 云端目录。服务器到期后云端目录拉不到，
//       很多平台模型为空，导致“添加云模型”时无模型可选。本功能允许用户为每个平台手动录入模型，
//       本地持久化，并与内置/云端目录模型合并去重，供弹窗下拉框使用。
//
// 存储：localStorage 键 ipfactory.custom.provider.models，结构：
//   { [providerId]: [ { id, label, abilities, moduleKeys, summary, badge, source:"custom", createdAt } ] }
// 说明：只做本地存储与目录合并，不改动云端业务；关闭/卸载不影响原云端目录逻辑。

const STORAGE_KEY = "ipfactory.custom.provider.models";

// 默认能力标签与适用模块：手动录入的模型通常是对话大模型，用于文案/IP大脑等模块。
const DEFAULT_ABILITIES = ["对话大模型", "文本生成"];
const DEFAULT_MODULE_KEYS = ["copy", "hotcopy", "meta", "ipbrain"];

function trim(v) {
  return String(v == null ? "" : v).trim();
}

// 读取全部自定义模型映射，异常时返回空对象（保证调用方永不崩）。
export function readAllCustomModels() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

// 覆盖写入全部自定义模型映射。
function writeAllCustomModels(map) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map && typeof map === "object" ? map : {}));
    return true;
  } catch {
    return false;
  }
}

// 标准化一个自定义模型条目；id 即模型 ID（平台实际调用用的 model 值）。
export function normalizeCustomModel(input, providerId) {
  const id = trim(input?.id ?? input?.model);
  const label = trim(input?.label || input?.name) || id;
  return {
    id,
    label,
    abilities: Array.isArray(input?.abilities) && input.abilities.length
      ? input.abilities.map(trim).filter(Boolean)
      : [...DEFAULT_ABILITIES],
    moduleKeys: Array.isArray(input?.moduleKeys) && input.moduleKeys.length
      ? input.moduleKeys.map(trim).filter(Boolean)
      : [...DEFAULT_MODULE_KEYS],
    summary: trim(input?.summary),
    badge: trim(input?.badge) || "自定义",
    source: "custom",
    providerId: trim(providerId),
    createdAt: Number(input?.createdAt || 0) || Date.now()
  };
}

// 读取某个平台的自定义模型列表（已标准化）。
export function getCustomModels(providerId) {
  const all = readAllCustomModels();
  const list = all[trim(providerId)];
  if (!Array.isArray(list)) return [];
  return list.map((item) => normalizeCustomModel(item, providerId)).filter((item) => item.id);
}

// 新增一个自定义模型到指定平台。返回 { ok, message, item, list }。
// 同平台下模型 ID 重复时不重复添加（大小写不敏感）。
export function addCustomModel(providerId, input) {
  const pid = trim(providerId);
  if (!pid) return { ok: false, message: "缺少平台标识" };
  const item = normalizeCustomModel(input, pid);
  if (!item.id) return { ok: false, message: "模型 ID 不能为空" };
  const all = readAllCustomModels();
  const list = Array.isArray(all[pid]) ? all[pid] : [];
  const dup = list.some((m) => trim(m?.id ?? m?.model).toLowerCase() === item.id.toLowerCase());
  if (dup) return { ok: false, message: "该模型已在本平台自定义列表中", list };
  const normalizedList = list.map((m) => normalizeCustomModel(m, pid));
  normalizedList.unshift(item);
  all[pid] = normalizedList;
  writeAllCustomModels(all);
  return { ok: true, message: "已加入本平台模型列表", item, list: normalizedList };
}

// 删除某个平台下的一个自定义模型（按模型 ID，大小写不敏感）。
export function removeCustomModel(providerId, modelId) {
  const pid = trim(providerId);
  const mid = trim(modelId).toLowerCase();
  const all = readAllCustomModels();
  const list = Array.isArray(all[pid]) ? all[pid] : [];
  const next = list.filter((m) => trim(m?.id ?? m?.model).toLowerCase() !== mid);
  all[pid] = next;
  writeAllCustomModels(all);
  return { ok: true, list: next.map((m) => normalizeCustomModel(m, pid)) };
}

// 合并“目录模型 + 本平台自定义模型”，按模型 ID 去重（自定义不覆盖目录，目录优先展示）。
// 返回数组元素带 source 字段：catalog / custom，便于 UI 区分展示。
export function mergeModelsWithCustom(providerId, catalogModels = []) {
  const catalog = (Array.isArray(catalogModels) ? catalogModels : [])
    .map((m) => ({ ...m, id: trim(m?.id), source: m?.source || "catalog" }))
    .filter((m) => m.id);
  const seen = new Set(catalog.map((m) => m.id.toLowerCase()));
  const custom = getCustomModels(providerId)
    .filter((m) => !seen.has(m.id.toLowerCase()));
  return [...catalog, ...custom];
}

// 判断某模型是否为用户自定义（用于 UI 显示“删除”按钮）。
export function isCustomModel(model) {
  return String(model?.source || "") === "custom";
}
