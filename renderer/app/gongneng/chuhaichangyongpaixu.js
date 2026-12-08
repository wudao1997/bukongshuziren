// 字体与样式本地使用频次排序；同次数优先最近使用，未使用项保持原序。
const key='ipfactory.chuhai.styleUsage.v1';
function read(){try{return JSON.parse(localStorage.getItem(key)||'{}');}catch{return {};}}
export function rememberChoice(group,id){if(!id)return;const data=read();data[group]||={};const old=data[group][id]||{};data[group][id]={count:(Number(old.count)||0)+1,last:Date.now()};try{localStorage.setItem(key,JSON.stringify(data));}catch{}}
export function rankChoices(items,group,getId){const data=read()[group]||{};return [...items].sort((a,b)=>{const left=data[getId(a)]||{},right=data[getId(b)]||{};return (right.count||0)-(left.count||0)||(right.last||0)-(left.last||0);});}
