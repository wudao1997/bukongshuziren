// 首页视频剪辑：检测静音后同步裁剪画面与音频，保留呼吸余量；可叠加绿幕背景。
const fs = require("fs");
const path = require("path");

function retainedRanges(log, duration, padding = 0.12) {
  const silences = [];
  let start = null;
  for (const m of log.matchAll(/silence_(start|end):\s*([\d.]+)/g)) {
    if (m[1] === "start") start = Number(m[2]);
    else if (start !== null) { silences.push([start, Number(m[2])]); start = null; }
  }
  if (start !== null) silences.push([start, duration]);
  const ranges = [];
  let cursor = 0;
  for (const [s, e] of silences) {
    const cutStart = Math.max(cursor, s + padding);
    const cutEnd = Math.min(duration, e - padding);
    if (cutEnd <= cutStart) continue;
    if (cutStart - cursor > 0.02) ranges.push([cursor, cutStart]);
    cursor = cutEnd;
  }
  if (duration - cursor > 0.02) ranges.push([cursor, duration]);
  return ranges;
}

async function processHomeVideo({ ffmpeg, input, output, autoCut, threshold, silenceDuration, padding, backgroundPath, similarity, task, run, probe }) {
  const meta = await probe(ffmpeg, input);
  if (!(meta.durationSec > 0)) throw new Error("无法读取视频时长，请更换可播放的视频。");
  if (autoCut && !meta.hasAudio) throw new Error("视频没有音轨，无法检测气口，请关闭自动剪气口。");
  let ranges = [[0, meta.durationSec]];
  const options = { cwd: path.dirname(output), isCanceled: () => task.canceled === true, task };
  if (autoCut) {
    let detection = "";
    await run(ffmpeg, ["-hide_banner", "-i", input, "-vn", "-af", `silencedetect=noise=${threshold}dB:d=${silenceDuration}`, "-f", "null", "-"], { ...options, onStderr: (s) => { detection += s; } });
    ranges = retainedRanges(detection, meta.durationSec, padding);
    if (!ranges.length) throw new Error("未检测到有效人声，请降低静音阈值或关闭自动剪气口。");
  }
  const graph = [];
  const count = ranges.length;
  if (count > 1) {
    graph.push(`[0:v]split=${count}${ranges.map((_, i) => `[vs${i}]`).join("")}`);
    if (meta.hasAudio) graph.push(`[0:a]asplit=${count}${ranges.map((_, i) => `[as${i}]`).join("")}`);
  }
  ranges.forEach(([start, end], i) => {
    graph.push(`${count > 1 ? `[vs${i}]` : "[0:v]"}trim=start=${start}:end=${end},setpts=PTS-STARTPTS[v${i}]`);
    if (meta.hasAudio) graph.push(`${count > 1 ? `[as${i}]` : "[0:a]"}atrim=start=${start}:end=${end},asetpts=PTS-STARTPTS[a${i}]`);
  });
  graph.push(`${ranges.map((_, i) => `[v${i}]${meta.hasAudio ? `[a${i}]` : ""}`).join("")}concat=n=${count}:v=1:a=${meta.hasAudio ? 1 : 0}[cutv]${meta.hasAudio ? "[outa]" : ""}`);
  const args = ["-y", "-hide_banner", "-i", input];
  let videoLabel = "[cutv]";
  if (backgroundPath) {
    if (!fs.existsSync(backgroundPath)) throw new Error("绿幕背景文件不存在，请重新选择。");
    const isImage = /\.(png|jpe?g|webp|bmp)$/i.test(backgroundPath);
    args.push(...(isImage ? ["-loop", "1"] : ["-stream_loop", "-1"]), "-i", backgroundPath);
    const w = Math.max(2, Math.floor(meta.width / 2) * 2);
    const h = Math.max(2, Math.floor(meta.height / 2) * 2);
    graph.push(`[1:v]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1,setpts=PTS-STARTPTS[bg]`);
    graph.push(`[cutv]format=rgba,colorkey=0x00ff00:${similarity}:0.08[fg]`);
    graph.push("[bg][fg]overlay=shortest=1:format=auto[outv]");
    videoLabel = "[outv]";
  }
  const filterPath = path.join(path.dirname(output), "jianjilvjing.txt");
  fs.writeFileSync(filterPath, graph.join(";\n"));
  args.push("-filter_complex_script", filterPath, "-map", videoLabel);
  if (meta.hasAudio) args.push("-map", "[outa]", "-c:a", "aac", "-b:a", "192k");
  args.push("-c:v", "libx264", "-preset", "fast", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart", output);
  await run(ffmpeg, args, options);
  return { ranges, durationSec: ranges.reduce((n, [s, e]) => n + e - s, 0) };
}
module.exports = { retainedRanges, processHomeVideo };
