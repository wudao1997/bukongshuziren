// 功能：云模型 API Key 补齐——把"平台凭证库"里加密保存的 Key 动态补进云模型对象。
// 命名：yunmoxingmimiyuebuji.js（云模型密钥补齐，中文拼音），遵循"每个功能单独文件、中文注释"的项目规则。
//
// 背景：本项目添加"云端大模型"时，API Key 并不写进模型条目本身，而是按 providerId
//       加密保存在平台凭证库里（getLlmProviderSecrets）。因此模型条目上的 apiKey 字段通常为空。
//       首页 ASR/TTS 等媒体链路会调用 resolveCloudApiKeyByProvider 动态取 Key，所以能正常用；
//       但"文案处理模型/标题模型"等 LLM 链路过去只检查模型条目自带的 apiKey，
//       导致用户明明在"模型-云端大模型"里配好了模型、也在"平台凭证"里存了 Key，
//       却被误判为"未配置文案处理模型"。
//
// 目标：统一提供"补齐 Key + 判定可用"两个能力，让所有 LLM 调用点在校验和调用前
//       都能拿到真正可用的 apiKey，消除误报。
//
// 使用方式：
//   const llm = await hydrateCloudLlmApiKey(active);   // 补齐后返回浅拷贝对象（不改原对象）
//   if (isCloudLlmRuntimeReady(llm)) { ...使用 llm.apiKey... }

import { resolveCloudApiKeyByProvider } from "./shouyekelongyinpin.js";

// 判定一个云模型条目是否具备调用所需三要素：apiKey / endpoint / model。
export function isCloudLlmRuntimeReady(item) {
  if (!item || typeof item !== "object") return false;
  return !!(String(item.apiKey || "").trim() && String(item.endpoint || "").trim() && String(item.model || "").trim());
}

// 把平台凭证库里的 Key 补进云模型对象：
//   1) 模型条目已自带 apiKey —— 直接返回原对象（不重复解密）；
//   2) 否则按 providerId 从凭证库解密获取，拿到后返回带 apiKey 的浅拷贝；
//   3) 凭证库里没有该平台 Key、或解密失败 —— 原样返回，由调用方提示用户去配置。
// 说明：不修改传入对象，避免污染 store 里缓存的云模型列表。
export async function hydrateCloudLlmApiKey(item) {
  if (!item || typeof item !== "object") return item;
  if (String(item.apiKey || "").trim()) return item;
  const providerId = String(item.providerId || "").trim();
  if (!providerId) return item;
  let apiKey = "";
  try {
    apiKey = await resolveCloudApiKeyByProvider(providerId);
  } catch {
    apiKey = "";
  }
  if (!String(apiKey || "").trim()) return item;
  return { ...item, apiKey: String(apiKey).trim() };
}
