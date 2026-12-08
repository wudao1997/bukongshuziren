"""克隆出海独立人声分离入口。依赖独立pydeps，复用现有torch，不修改Video Sync环境。"""
import argparse
import os
from pathlib import Path
import sys

root = Path(__file__).resolve().parents[1]
tools = root / "models" / "chuhai_tools"
sys.path.insert(0, str(tools / "pydeps"))
os.environ["TORCH_HOME"] = str(tools / "weights")
ffmpeg = Path(os.environ.get("CHUHAI_FFMPEG_DIR") or root / "models/models/video_sync_bundle/runtime/ffmpeg/bin")
os.environ["PATH"] = str(ffmpeg) + os.pathsep + os.environ.get("PATH", "")

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--input")
    parser.add_argument("--output")
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    import torch
    import demucs.separate
    if args.check:
        print("PASS demucs imports; cuda=" + str(torch.cuda.is_available()))
    else:
        if not args.input or not args.output:
            parser.error("必须指定input和output")
        demucs.separate.main(["--two-stems", "vocals", "-n", "htdemucs", "--segment", "7", "--device",
                              "cuda" if torch.cuda.is_available() else "cpu", "--out", args.output, args.input])
        expected = Path(args.output) / "htdemucs" / Path(args.input).stem
        if not (expected / "vocals.wav").is_file() or not (expected / "no_vocals.wav").is_file():
            raise RuntimeError("分离完成但没有得到人声与伴奏文件")
        print("CHUHAI_SEPARATION_OK")
