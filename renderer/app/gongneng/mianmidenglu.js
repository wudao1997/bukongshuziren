// 功能：免密直登（服务器到期 / 离线时绕过登录界面直接进入软件主界面）
// 命名：mianmidenglu.js（功能中文拼音），遵循“每个功能单独文件、中文注释说明功能”的项目规则。
//
// 背景：软件的登录态与会话凭证依赖云端校验。当服务器到期时，router.js 的云端 token
//       验证、app.js 的定时过期检查都会失败并把用户踢回登录页，导致本地功能也无法使用。
// 目标：在“离线直登”开关打开时，统一短路所有登录拦截，并注入一个本地超级管理员身份，
//       使菜单全部可见、直接进入首页；不改动任何云端业务代码，-cloud 到期时云端功能仍按原样失败。
//
// 使用方式：
//   1) 在 router.js 的 isAuthed() / verifySessionTokenIfNeeded() / doRender() / start() 接入；
//   2) 在 app.js 的启动引导 / checkAuthExpiryTick() / verifySessionTokenTick() 接入；
//   3) 关闭直登只需把 OFFLINE_DIRECT_LOGIN 改为 false，即恢复原云端登录流程。

// 总开关：true=跳过登录直接进主界面；false=恢复原登录流程。
export const OFFLINE_DIRECT_LOGIN = true;

// 免密直登时使用的本地离线用户。identity 设为“超级管理员”，
// 因为 isMenuVisible() 对超级管理员直接放行全部菜单，避免服务器到期后菜单被云端权限隐藏。
const OFFLINE_AUTH_USER = {
  userId: "offline-local-user",
  account: "本地离线用户",
  deviceId: "",
  identity: "超级管理员",
  rolePermissionId: "offline-super-admin",
  effectiveMenus: {},
  roleMenus: {},
  globalMenus: {},
  // 不设置 trialEndAt / sessionTokenEndAt / sessionToken，避免触发各类到期与云端 token 校验。
  isOfflineDirectLogin: true
};

// 是否处于免密直登模式。
export function isOfflineDirectLogin() {
  return OFFLINE_DIRECT_LOGIN === true;
}

// 读取本地登录态（与 app.js / router.js 的 readAuth 保持同一存储键）。
export function readLocalAuth() {
  try {
    const raw = localStorage.getItem("auth.user");
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

// 写入本地登录态。
function saveLocalAuth(user) {
  try {
    localStorage.setItem("auth.user", JSON.stringify(user));
    return true;
  } catch {
    return false;
  }
}

// 构造一份“干净的”离线用户：复制已有身份中的展示信息（若存在），
// 但强制覆盖为超级管理员，并删除所有会触发到期/token 校验的字段。
function buildCleanOfflineUser(base) {
  const src = base && typeof base === "object" ? base : {};
  const next = {
    ...src,
    ...OFFLINE_AUTH_USER,
    // 保留已有账号名/设备号等展示信息（如果有），但没有则用离线默认值。
    account: String(src.account || OFFLINE_AUTH_USER.account),
    deviceId: String(src.deviceId || ""),
    userId: String(src.userId || OFFLINE_AUTH_USER.userId),
    isOfflineDirectLogin: true
  };
  // 清除到期时间与会话凭证字段，防止 isAuthed / checkAuthExpiryTick / verifySessionToken 判失败。
  delete next.trialEndAt;
  delete next.sessionTokenEndAt;
  delete next.sessionToken;
  delete next.kamiEndAt;
  delete next.licenseEndAt;
  return next;
}

// 确保本地存在一个可用于免密直登的登录态。
// 在应用启动引导阶段调用；返回写入后的用户对象。
export function ensureOfflineAuthUser() {
  if (!isOfflineDirectLogin()) return readLocalAuth();
  const current = readLocalAuth();
  // 已经是离线直登用户且字段干净，直接复用。
  if (current && current.isOfflineDirectLogin === true && !current.sessionToken && !current.trialEndAt) {
    return current;
  }
  const next = buildCleanOfflineUser(current);
  saveLocalAuth(next);
  return next;
}

// 路由判定：免密直登模式下一律视为“已登录”。
export function shouldTreatAsAuthed() {
  return isOfflineDirectLogin();
}

// 是否需要跳过云端会话凭证校验。
export function shouldSkipCloudTokenVerify() {
  return isOfflineDirectLogin();
}

// 是否需要在启动时强制跳转登录页。免密直登时始终返回 false。
export function shouldForceLoginOnBoot() {
  return false;
}

// 免密直登时要进入的默认首页路径。
export function getDirectLoginHomePath() {
  return "/home";
}
