// 开拍官方模板候选值查询：按 SDK v2.0.2 的 get_params_field_options 协议读取完整列表。
// 仅查询，不上传、不调用 consume、不生成视频；模板 ID 用于 parameter.material_id。
async function queryKaipaiTemplates({ apiKey, request, sign }) {
  let credential;
  try { credential = JSON.parse(apiKey); } catch { throw new Error("请先在平台凭证库填写开拍 AK/SK。"); }
  if (!credential.ak || !credential.sk) throw new Error("开拍 AK/SK 不完整。");
  const url = "https://webapi-action-skill.meitu.com/skill/params_field_options.json";
  const body = JSON.stringify({ material_id: "SKM0011", field_path: "/parameter/material_id" });
  const data = await request(url, { method: "POST", body, timeoutMs: 30000, headers: sign(credential.ak, credential.sk, "POST", url, body) });
  if (data.meta && Number(data.meta.code) !== 0) throw new Error(String(data.meta.msg || "模板查询失败"));
  if (!Array.isArray(data.response?.items)) throw new Error("开拍模板响应缺少官方 items 列表，需核对实际返回数据。");
  const seen = new Set();
  return data.response.items.filter((item) => {
    if (!item || typeof item.value !== "string" || !item.value || seen.has(item.value)) return false;
    seen.add(item.value);
    return true;
  }).map((item) => ({
    id: item.value,
    name: String(item.label || item.name || item.title || item.value),
    // 图片字段仅在服务端实际提供时显示；不编造模板名称或封面。
    cover: safeImage(item.cover_url || item.thumbnail_url || item.cover || item.thumbnail),
    description: typeof item.description === "string" ? item.description : ""
  }));
}
function safeImage(value) { return typeof value === "string" && /^https:\/\//i.test(value) ? value : ""; }
module.exports = { queryKaipaiTemplates };
