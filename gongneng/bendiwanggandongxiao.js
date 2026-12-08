// 本地ASS入场动画：独立实现淡入、缩放弹入和上移；不调用云服务或开拍配方。
function localMotionTags(config, { x, y, durationMs } = {}) {
  if (!config || !["fade", "pop", "slide"].includes(config.mode)) return "";
  const duration = Math.max(20, Number(durationMs) || 1000);
  const enter = Math.round(Math.min(duration / 2, Math.max(30, Number(config.enterMs) || 160)));
  const fade = Math.round(Math.min(duration / 4, Math.max(10, Number(config.fadeMs) || 70)));
  if (config.mode === "pop") return `{\\fad(${fade},${fade})\\fscx85\\fscy85\\t(0,${enter},\\fscx100\\fscy100)}`;
  if (config.mode === "slide" && Number.isFinite(x) && Number.isFinite(y)) return `{\\fad(${fade},${fade})\\move(${Math.round(x)},${Math.round(y + 18)},${Math.round(x)},${Math.round(y)},0,${enter})}`;
  return `{\\fad(${enter},${fade})}`;
}
module.exports = { localMotionTags };
