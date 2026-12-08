"""克隆出海多人识别：独立模型缓存，复用ASR环境，不改首页SenseVoice配置。"""
import argparse
import json
import os
from pathlib import Path
import sys

root = Path(__file__).resolve().parents[1]
bundle = Path(os.environ.get("CHUHAI_ASR_BUNDLE") or root / "models/models/asr_bundle")
cache = root / "models/chuhai_tools/speaker_models"
os.environ["MODELSCOPE_CACHE"] = str(cache)
os.environ["HF_HOME"] = str(cache / "hf")
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
sys.path.insert(0, str(bundle / "upstream/FunASR"))

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--speakers", type=int, default=0)
    args = parser.parse_args()
    from funasr import AutoModel
    import torch
    def cached(prefix, fallback):
        for folder in sorted((cache / "models/iic").glob(prefix + "*")):
            if (folder / "configuration.json").is_file() and any(p.stat().st_size > 1000000 for p in list(folder.glob("*.pt")) + list(folder.glob("*.bin")) + list(folder.glob("*.pth"))):
                return str(folder)
        return fallback
    model = AutoModel(model=cached("speech_seaco_paraformer", "paraformer-zh"), vad_model=str(bundle / "models/asr/fsmn-vad"),
                      punc_model=cached("punc_ct-transformer", "ct-punc"), spk_model=cached("speech_campplus", "cam++"), disable_update=True,
                      device="cuda" if torch.cuda.is_available() else "cpu")
    # 当前FunASR聚类器在少于20个嵌入时直接返回单人，连预设人数也忽略。
    # 仅在用户明确填写人数时，对短片复用原谱聚类；自动估计仍保留原策略。
    class KnownSpeakerShortClip(torch.nn.Module):
        def __init__(self, original):
            super().__init__()
            self.original = original

        def forward(self, embeddings, **params):
            count = params.get("oracle_num")
            if count and int(count) > 1 and embeddings.shape[0] < 20:
                if embeddings.shape[0] < int(count):
                    raise RuntimeError("可用语音片段少于指定人数，请检查说话人数或提供更长视频")
                return self.original.spectral_cluster(embeddings, int(count))
            return self.original(embeddings, **params)

    model.cb_model = KnownSpeakerShortClip(model.cb_model)
    options = {"batch_size_s": 60, "return_spk_res": True, "sentence_timestamp": True}
    if args.speakers:
        options["preset_spk_num"] = max(1, min(8, args.speakers))
    result = model.generate(input=args.input, **options)
    sentences = result[0].get("sentence_info", []) if result else []
    if not sentences or any("spk" not in s for s in sentences):
        raise RuntimeError("识别器未返回可靠说话人分段，不能用单音色冒充多人配音")
    segments = [{"startSec": float(s["start"]) / 1000, "endSec": float(s["end"]) / 1000,
                 "text": s["text"], "speaker": "speaker" + str(s["spk"])} for s in sentences]
    Path(args.output).write_text(json.dumps({"ok": True, "segments": segments}, ensure_ascii=False), encoding="utf-8")
    print("CHUHAI_DIARIZATION_OK")
