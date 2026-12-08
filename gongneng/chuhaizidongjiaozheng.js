// 出海自动校正：固定结构校验，限制自动重写次数，保留原始中文及事实。
const defaults={translation:'将中文逐句翻译成简洁自然的英语口播。忠实保留事实、人名、数字和品牌；结合上下文理解识别错字，不添加原文没有的信息。优先使用短句，适合原句可用时长。',format:'修复翻译的JSON结构。按输入顺序保留全部句子，逐项返回id和英文en，不增删句子，不输出解释。',shorten:'英文配音超出原视频时长。请在忠实保留原中文事实、数字、人名和品牌的前提下，大幅精简英文，用更短的自然表达，避免重复，不要省略核心信息。'};
function normalizePrompts(value={}){return Object.fromEntries(Object.entries(defaults).map(([key,fallback])=>[key,String(value[key]||fallback).trim().slice(0,8000)]));}
module.exports={defaults,normalizePrompts};
