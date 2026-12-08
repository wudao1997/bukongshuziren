// 功能：阿里云百炼（DashScope）接口错误中文友好化。
// 命名：bailiancuowuyouhua.js（百炼错误优化，中文拼音），遵循"每个功能单独文件、中文注释"的项目规则。
//
// 背景：百炼接口报错时返回的原始响应常为英文 JSON，例如：
//       {"code":"AllocationQuota.FreeTierOnly","message":"Free tier exhausted. To continue accessing..."
//       过去主进程直接把这段原文拼进日志，用户看不懂是什么问题、也不知道怎么解决。
//       最常见的是"免费层额度用尽"（AllocationQuota.FreeTierOnly），属于账号/额度层面的问题，
//       软件本身无法绕过，必须给出清晰的中文指引。
//
// 目标：把常见错误码翻译成中文说明 + 可操作的解决建议，同时在括号里保留原始错误码，
//       既好懂又不丢失排查信息。识别不了的错误码回退为"截断的原文"，行为与原来一致。
//
// 使用方式（主进程 CommonJS）：
//   const { formatDashScopeError } = require("./gongneng/bailiancuowuyouhua.js");
//   throw new Error(formatDashScopeError(raw, statusCode, "百炼 Fun-ASR-Flash 请求失败"));
//
// 本模块为纯函数，无副作用、无云对象依赖，改动无需重新上传部署 uniCloud 文件。

// 尝试从原始响应里解析出 code / message。
function parseDashScopePayload(raw) {
  const text = String(raw || "").trim();
  if (!text) return { code: "", message: "" };
  try {
    const obj = JSON.parse(text);
    return {
      code: String(obj?.code || obj?.error_code || "").trim(),
      message: String(obj?.message || obj?.error_message || "").trim()
    };
  } catch {
    // 非 JSON：直接在原文里匹配常见错误码关键字。
    const codeMatch = text.match(/AllocationQuota\.FreeTierOnly|InvalidApiKey|Arrearage|Throttling|Model\.NotExist|FreeTierOnly/i);
    return { code: codeMatch ? codeMatch[0] : "", message: text.slice(0, 200) };
  }
}

// 错误码 -> 中文指引。返回空字符串表示未识别，走原文回退。
function describeDashScopeCode(code, message) {
  const c = String(code || "").trim();
  const m = String(message || "").trim();
  const blob = `${c} ${m}`.toUpperCase();

  if (/FREETIERONLY|FREE.?TIER|免费/.test(blob)) {
    return "该模型免费层额度已用尽（当前账号只能使用免费层）。可到阿里云百炼控制台充值开通按量付费，或在管理控制台关闭“仅使用免费层”模式；也可以换用其它仍有额度的识别模型。";
  }
  if (/ARREARAGE|欠费|INSUFFICIENT|BALANCE/.test(blob)) {
    return "阿里云百炼账户余额不足或已欠费，请先到阿里云控制台充值后重试。";
  }
  if (/INVALIDAPIKEY|INVALID_API_KEY|APIKEY.*INVALID|API.?KEY|UNAUTHORIZED|401/.test(blob)) {
    return "阿里云百炼 API Key 无效、过期或无权限，请到“模型 → 平台凭证”重新保存有效的 API Key。";
  }
  if (/THROTTLLING|THROTTLING|429|RATE.?LIMIT|请求过于频繁/.test(blob)) {
    return "调用过于频繁，已触发阿里云百炼限流，请稍后再试或降低并发。";
  }
  if (/MODEL\.NOTEXIST|MODELNOTEXIST|INVALIDMODEL|MODEL.*NOT.*FOUND|模型.*不存在/.test(blob)) {
    return "模型 ID 不存在或当前账号无权限调用，请检查模型 ID 是否正确、是否已在百炼控制台开通该模型。";
  }
  if (/FORBIDDEN|403/.test(blob)) {
    return "阿里云百炼拒绝访问（403），通常是模型未开通、免费层额度用尽或账号权限不足，请到百炼控制台检查模型开通状态与额度。";
  }
  return "";
}

// 生成友好错误字符串。
//   raw        —— 接口原始响应（字符串，通常是 JSON）
//   statusCode —— HTTP 状态码
//   prefix     —— 原有前缀文案，例如"百炼 Fun-ASR-Flash 请求失败"
function formatDashScopeError(raw, statusCode, prefix) {
  const head = `${String(prefix || "云端接口请求失败").trim()} HTTP ${String(statusCode || "")}`.trim();
  const { code, message } = parseDashScopePayload(raw);
  let guide = describeDashScopeCode(code, message);
  // 口播额度错误提供本地替代入口，不自动切换模型、不自动重试付费请求。
  if (/VideoRetalk/i.test(String(prefix || "")) && /FREETIERONLY|FREE.?TIER/i.test(`${code} ${message}`)) {
    guide = "VideoRetalk 免费额度已用尽，且账号开启了“仅使用免费额度”，因此云端拒绝生成。可在首页“数字人模型”手动选择“本地模型｜Video Sync”后重新生成（需要本地模型环境）；若继续使用云端，请到阿里云百炼控制台核实额度，并自行决定是否关闭“仅使用免费额度”、开通按量付费（会产生费用）。软件不会自动开启付费或更换模型。";
  }
  const codeTag = code ? `原始错误码：${code}` : "";

  if (guide) {
    const tail = codeTag ? `（${codeTag}）` : "";
    return `${head}：${guide}${tail}`;
  }

  // 未识别：保留原始响应（截断），行为与改动前一致。
  const rawText = String(raw || "").trim();
  if (rawText) return `${head}：${rawText.slice(0, 200)}`;
  return head;
}

module.exports = {
  parseDashScopePayload,
  describeDashScopeCode,
  formatDashScopeError
};
