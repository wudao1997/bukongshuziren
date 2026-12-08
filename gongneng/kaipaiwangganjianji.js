// 开拍网感模板（SKM0011）：AK/SK 签名、OSS 上传、权益扣减、任务提交/续查。
// 不重试扣费或提交请求；任务编号落盘，停止等待后可续查，防止重复扣费。
const crypto = require("crypto");
const https = require("https");
const fs = require("fs");
const path = require("path");
const { queryKaipaiTemplates } = require("./kaipaimobanliebiao.js");
const capturedCatalog = require("./kaipaimobanmulu.json");
const PLATFORM = "https://webapi-action-skill.meitu.com";
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");

function signRequest(ak, sk, method, address, body = "", date = new Date().toISOString().replace(/[-:]|\.\d{3}/g, "")) {
  const url = new URL(address);
  const headers = { "Content-Type": "application/json", Host: url.host, "X-Sdk-Date": date };
  const keys = Object.keys(headers).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  const signed = keys.map((k) => k.toLowerCase()).join(";");
  const quote = (value) => encodeURIComponent(value).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase()).replace(/%20/g, "+");
  const query = [];
  [...new Set(url.searchParams.keys())].sort().forEach((key) => url.searchParams.getAll(key).filter(Boolean).forEach((v) => query.push(`${quote(key)}=${quote(v)}`)));
  const uri = url.pathname.endsWith("/") ? url.pathname : url.pathname + "/";
  const canonical = [method, uri, query.join("&"), keys.map((k) => `${k.toLowerCase()}:${headers[k].trim()}`).join("\n"), signed, sha(body)].join("\n");
  const signature = crypto.createHmac("sha256", sk).update(`SDK-HMAC-SHA256\n${date}\n${sha(canonical)}`).digest("hex");
  headers.Authorization = "Bearer " + Buffer.from(`SDK-HMAC-SHA256 Access=${ak}, SignedHeaders=${signed}, Signature=${signature}`).toString("base64");
  return headers;
}

function transfer(address, { method = "GET", headers = {}, body = "", filePath, signal, timeoutMs = 180000 } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(address);
    if (url.protocol !== "https:") return reject(new Error("开拍接口必须使用 HTTPS"));
    const req = https.request(url, { method, headers, signal }, (res) => {
      const chunks = [];
      res.on("data", (d) => chunks.push(d));
      res.on("error", reject);
      res.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        if (res.statusCode < 200 || res.statusCode >= 300) return reject(new Error(`开拍请求失败 HTTP ${res.statusCode}，请检查凭证、额度或网络。`));
        if (filePath) return resolve({});
        try { resolve(JSON.parse(raw)); } catch { reject(new Error("开拍返回了非 JSON 响应")); }
      });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error("开拍请求超时；请勿立即重复提交，以免重复扣费。")));
    req.on("error", reject);
    if (filePath) {
      const stream = fs.createReadStream(filePath);
      stream.on("error", (e) => req.destroy(e));
      req.on("close", () => stream.destroy());
      stream.pipe(req);
    } else req.end(body);
  });
}

// OSS 标准 V1 PUT 签名，使用开拍下发的 STS 三元组，不额外引入 SDK 或永久密钥。
function ossUploadRequest(policy, filePath) {
  const c = policy.credentials;
  if (!c?.access_key || !c?.secret_key || !c?.session_token || !policy.bucket || !policy.key) throw new Error("开拍上传策略缺少 OSS 临时凭证");
  const url = new URL(/^https?:/.test(policy.url) ? policy.url : `https://${policy.url}`);
  if (!url.hostname.startsWith(policy.bucket + ".")) url.hostname = policy.bucket + "." + url.hostname;
  url.pathname = "/" + policy.key.split("/").map(encodeURIComponent).join("/");
  const date = new Date().toUTCString();
  const type = "application/octet-stream";
  const canonical = `PUT\n\n${type}\n${date}\nx-oss-security-token:${c.session_token}\n/${policy.bucket}/${policy.key}`;
  const signature = crypto.createHmac("sha1", c.secret_key).update(canonical).digest("base64");
  return { url: url.toString(), options: { method: "PUT", filePath, headers: { Date: date, "Content-Type": type, "Content-Length": fs.statSync(filePath).size, "x-oss-security-token": c.session_token, Authorization: `OSS ${c.access_key}:${signature}` } } };
}

function pickResultUrl(result) {
  if (typeof result === "string") {
    if (/^https:\/\//.test(result)) return result;
    try { return pickResultUrl(JSON.parse(result)); } catch { return ""; }
  }
  if (!result || typeof result !== "object") return "";
  for (const key of ["video_url", "output_url", "url", "primary_result_url"]) if (typeof result[key] === "string" && /^https:\/\//.test(result[key])) return result[key];
  for (const value of Object.values(result)) { const found = pickResultUrl(value); if (found) return found; }
  return "";
}

function createKaipaiService({ rootDir, download, probe, request = transfer }) {
  const jobs = new Map();
  const activeRoots = new Set();
  const templates = async ({ apiKey }) => {
    try {
      // 网页实际采集目录可直接浏览；配置 AK/SK 后再同步当前 API 账号的可用候选值。
      if (!String(apiKey || "").trim()) return { ok: true, source: "web-capture", capturedAt: capturedCatalog.capturedAt, items: capturedCatalog.items };
      const items = await queryKaipaiTemplates({ apiKey, request, sign: signRequest });
      const details = new Map(capturedCatalog.items.map((item) => [item.id, item]));
      return { ok: true, source: "api", items: items.map((item) => {
        const captured = details.get(item.id);
        return { ...captured, ...item, name: item.name === item.id && captured ? captured.name : item.name, cover: item.cover || captured?.cover || "" };
      }) };
    }
    catch (e) { return { ok: false, message: String(e.message || e), items: [] }; }
  };
  const safeRoot = () => { const dir = rootDir(); fs.mkdirSync(dir, { recursive: true }); return dir; };
  async function run(payload, log = () => {}) {
    const controller = new AbortController();
    const jobKey = payload.taskId;
    const dir = safeRoot();
    if (jobs.has(jobKey) || activeRoots.has(dir)) return { ok: false, message: "当前账号已有开拍任务正在处理中" };
    const statePath = path.join(dir, "kaipai-renwu.json");
    const readState = () => { try { return JSON.parse(fs.readFileSync(statePath, "utf8")); } catch { return {}; } };
    const saveState = (state) => fs.writeFileSync(statePath, JSON.stringify(state, null, 2));
    activeRoots.add(dir);
    jobs.set(jobKey, controller);
    let remoteTaskId = "";
    try {
      let credential;
      try { credential = JSON.parse(payload.apiKey); } catch { throw new Error("请在模型菜单的平台凭证库中保存开拍 Access Key 和 Secret Key。"); }
      const { ak, sk } = credential;
      if (!ak || !sk) throw new Error("开拍 AK/SK 不完整，请重新配置平台凭证。");
      const api = async (method, address, data) => {
        const body = data === undefined ? "" : JSON.stringify(data);
        const result = await request(address, { method, body, headers: signRequest(ak, sk, method, address, body), signal: controller.signal });
        if (result.meta && Number(result.meta.code) !== 0) {
          const error = new Error(String(result.meta.msg || "开拍业务请求失败"));
          error.businessRejection = true;
          throw error;
        }
        return result;
      };
      let state = readState();
      let ai;
      let result;
      if (payload.resume) {
        if ((!state.remoteTaskId && !state.completedResult) || !state.ai) throw new Error(state.uncertain ? "上次提交状态不明确，请先到开拍后台核实，避免重复扣费。" : "没有可续查的开拍任务。");
        remoteTaskId = state.remoteTaskId || "";
        ai = state.ai;
        if (state.completedResult) result = { data: { status: 10, result: state.completedResult } };
        log(`继续查询原任务：${remoteTaskId}（不重复扣费）`);
      } else {
        if (state.remoteTaskId || state.completedResult || state.uncertain) throw new Error("上次开拍任务尚未确认完成，请先续查原任务；提交状态不明确时请先到开拍后台核实，避免重复扣费。");
        const file = String(payload.videoPath || "");
        if (!fs.existsSync(file)) throw new Error("请先生成或选择待剪辑视频。");
        if (fs.statSync(file).size > 300 * 1024 * 1024) throw new Error("开拍网感剪辑单文件不能超过 300MB。");
        const meta = await probe(file);
        if (!(meta.durationSec > 0)) throw new Error("无法读取视频时长。");
        if (meta.durationSec > 600 || meta.width > 4096 || meta.height > 4096) throw new Error("开拍网感剪辑要求视频不超过 600 秒，宽高不超过 4096。");
        const templateId = String(payload.templateId || "").trim();
        if (templateId) {
          const list = await templates({ apiKey: payload.apiKey });
          if (!list.ok) throw new Error(list.message);
          if (!list.items.some((item) => item.id === templateId)) throw new Error("所选模板已下架或当前凭证无权使用，请重新同步并选择模板。");
        }
        log("获取开拍配置与上传策略…");
        const cfg = (await api("POST", `${PLATFORM}/skill/config.json`, { gid: state.gid || "", supported_schemas: ["v2"] })).response;
        if (cfg?.schema !== "v2") throw new Error("开拍返回了不支持的配置版本。");
        const algorithm = cfg.algorithm;
        const tool = algorithm?.invoke?.SKM0011;
        if (!tool?.task) throw new Error("当前开拍账号未开放网感模板 SKM0011。");
        state = { gid: cfg.gid };
        saveState(state);
        const region = algorithm.regions["cn-north-4"] || Object.values(algorithm.regions)[0];
        const base = /^https?:/.test(region) ? region : `https://${region}`;
        const uploadType = algorithm.token_policy_types?.upload || algorithm.token_policy_type || "mtai";
        const aiType = algorithm.token_policy_types?.ai || algorithm.token_policy_type || "mtai";
        const policy = async (type) => (await api("GET", `${base.replace(/\/$/, "")}/ai/token_policy?type=${encodeURIComponent(type)}`)).data.mtai;
        const uploadPolicy = await policy(uploadType);
        const aiPolicy = aiType === uploadType ? uploadPolicy : await policy(aiType);
        const storage = uploadPolicy.upload[uploadPolicy.upload.order[0]];
        ai = aiPolicy.api[aiPolicy.api.order[0]];
        if (!storage || !ai?.url || !ai?.push_path || !ai?.status_query?.path) throw new Error("开拍未返回完整的上传/算法策略。");
        log("正在上传视频到开拍临时存储…");
        const upload = ossUploadRequest(storage, file);
        await request(upload.url, { ...upload.options, signal: controller.signal });
        const mediaUrl = typeof storage.data === "string" ? storage.data : storage.data?.url;
        if (!mediaUrl) throw new Error("开拍上传策略缺少素材 URL。");
        const params = { ...(tool.params || {}), parameter: { ...(tool.params?.parameter || {}), enable_quick_cut: payload.quickCut === true, ...(templateId ? { material_id: templateId } : {}) } };
        // 权益或提交超时时保留不确定状态，禁止自动重新扣费。
        saveState({ ...state, uncertain: true, ai });
        log("校验并消耗开拍权益，提交网感剪辑…");
        let consumed;
        try {
          consumed = await api("POST", `${PLATFORM}/skill/consume.json`, { gid: cfg.gid, task: "SKM0011", url: mediaUrl, urls: [mediaUrl] });
        } catch (e) { if (e.businessRejection) saveState({ gid: state.gid }); throw e; }
        result = await api("POST", new URL(ai.push_path.replace(/^\//, ""), ai.url.replace(/\/?$/, "/")).href, {
          task: tool.task, task_type: tool.task_type || "mtlab", params: JSON.stringify(params),
          init_images: [{ url: mediaUrl, ...(tool.profile ? { profile: tool.profile } : {}) }], context: consumed.response?.context || "", sync_timeout: ai.sync_timeout
        });
        if (Number(result.data?.status) === 9) {
          remoteTaskId = String(result.data?.result?.id || "");
          if (!remoteTaskId) throw new Error("开拍未返回任务编号，请到开拍后台核实提交状态。");
          saveState({ ...state, ai, remoteTaskId });
          log(`已提交开拍任务：${remoteTaskId}，可停止等待后续查。`);
        }
      }
      const durations = String(ai.status_query.durations || "2000").split(",").map(Number).filter((v) => v > 0);
      const deadline = Date.now() + 3600000;
      let attempt = 0;
      let failures = 0;
      while (!result || ![2, 10, 20].includes(Number(result.data?.status))) {
        if (!remoteTaskId) throw new Error("开拍未返回可查询的任务编号，请到后台核实。");
        if (Date.now() > deadline) throw new Error("等待超时，请点击续查原任务。");
        await new Promise((resolve, reject) => {
          const abort = () => { clearTimeout(timer); reject(new Error("已停止等待，云端任务仍可能继续，可稍后续查原任务。")); };
          const timer = setTimeout(() => { controller.signal.removeEventListener("abort", abort); resolve(); }, Math.min(60000, durations[Math.min(attempt++, durations.length - 1)] || 2000));
          if (controller.signal.aborted) abort(); else controller.signal.addEventListener("abort", abort, { once: true });
        });
        const query = new URL(ai.status_query.path.replace(/^\//, ""), ai.url.replace(/\/?$/, "/"));
        query.searchParams.set("task_id", remoteTaskId);
        try { result = await api("GET", query.href); failures = 0; } catch (e) { if (controller.signal.aborted || ++failures >= 5) throw e; }
      }
      if (Number(result.data.status) !== 10) { saveState({ gid: state.gid }); throw new Error(String(result.data.msg || "开拍剪辑失败")); }
      const url = pickResultUrl(result.data.result);
      if (!url) throw new Error("开拍已完成，但未找到成片下载地址，请到后台核实结果。");
      saveState({ gid: state.gid, ai, remoteTaskId, completedResult: result.data.result });
      log("开拍剪辑完成，正在下载成片…");
      const outPath = path.join(dir, `kaipai_${Date.now()}_${crypto.randomBytes(3).toString("hex")}.mp4`);
      await download(url, outPath, { isCanceled: () => controller.signal.aborted });
      saveState({ gid: state.gid });
      return { ok: true, outPath, remoteTaskId };
    } catch (e) {
      return { ok: false, canceled: controller.signal.aborted, remoteTaskId, message: controller.signal.aborted ? "已停止等待；云端任务可能仍在执行，可点击续查原任务。" : String(e.message || e) };
    } finally { jobs.delete(jobKey); activeRoots.delete(dir); }
  }
  return { run, templates, cancel: (id) => { jobs.get(id)?.abort(); return { ok: true }; } };
}
module.exports = { signRequest, ossUploadRequest, pickResultUrl, createKaipaiService };
