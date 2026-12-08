"""实验性字幕区域图像修复：OpenCV Telea逐帧补绘，不宣称恢复被遮挡的真实画面。"""
import argparse
import math
from pathlib import Path
import cv2
import numpy as np

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--height", type=float, default=.18)
    args = parser.parse_args()
    capture = cv2.VideoCapture(args.input)
    fps = capture.get(cv2.CAP_PROP_FPS)
    width, height = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH)), int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT))
    if not capture.isOpened() or min(width, height) <= 0 or not math.isfinite(fps) or fps <= 0:
        raise RuntimeError("修复输入视频不可解码")
    writer = cv2.VideoWriter(args.output, cv2.VideoWriter_fourcc(*"mp4v"), fps, (width, height))
    if not writer.isOpened():
        raise RuntimeError("无法创建修复输出")
    mask = np.zeros((height, width), np.uint8)
    mask[int(height * (1 - max(.05, min(.4, args.height)))):, :] = 255
    frames = 0
    try:
        while True:
            ok, frame = capture.read()
            if not ok:
                break
            writer.write(cv2.inpaint(frame, mask, 3, cv2.INPAINT_TELEA))
            frames += 1
            if frames % 25 == 0:
                print("frames=" + str(frames), flush=True)
    finally:
        capture.release()
        writer.release()
    if frames == 0 or not Path(args.output).is_file():
        raise RuntimeError("修复没有输出可用帧")
    print("CHUHAI_INPAINT_OK frames=" + str(frames))
