// 克隆音色合成参数：将默认“自然”视为不干预情感，与创建音色时的试听保持一致。
// 显式选择其他情感时仍保留用户的控制；不通过额外提示词改写原音色风格。
function buildDashscopeSpeechInput({ text, voice, speed, emotion, languageHint }) {
  const input = {
    text,
    voice,
    format: "wav",
    sample_rate: 24000,
    rate: Math.max(0.5, Math.min(2, Number(speed || 1) || 1))
  };
  if (languageHint) input.language_hints = [languageHint];
  const style = String(emotion || "").trim();
  if (style && !["自然", "默认", "neutral", "natural"].includes(style.toLowerCase())) {
    input.instruction = `请使用${style}的情感语气进行播报。`;
  }
  return input;
}

module.exports = { buildDashscopeSpeechInput };
