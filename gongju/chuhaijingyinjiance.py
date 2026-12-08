"""只检测配音PCM静音，输出区间；不直接删除音频，不依据人脸存在与否判断气口。"""
import argparse
import array
import json
import math
import sys
import wave
from pathlib import Path


def analyze(filename, threshold, minimum):
    with wave.open(filename, 'rb') as audio:
        if audio.getsampwidth() != 2 or audio.getnchannels() != 1:
            raise RuntimeError('静音分析需要16位单声道PCM')
        rate, count = audio.getframerate(), audio.getnframes()
        step = max(1, round(rate * .02))
        position, start, spans = 0, None, []
        while True:
            raw = audio.readframes(step)
            if not raw:
                break
            samples = array.array('h', raw)
            if sys.byteorder == 'big':
                samples.byteswap()
            rms = math.sqrt(sum(value * value for value in samples) / max(1, len(samples))) / 32768
            silent = rms < 10 ** (threshold / 20)
            if silent and start is None:
                start = position / rate
            if not silent and start is not None:
                if position / rate - start >= minimum:
                    spans.append([start, position / rate])
                start = None
            position += len(samples)
        duration = count / rate
        if start is not None and duration - start >= minimum:
            spans.append([start, duration])
        return {'duration': duration, 'silences': spans, 'thresholdDb': threshold, 'windowSeconds': .02}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--input', required=True)
    parser.add_argument('--output', required=True)
    parser.add_argument('--threshold', type=float, default=-48)
    parser.add_argument('--minimum', type=float, default=.65)
    args = parser.parse_args()
    Path(args.output).write_text(json.dumps(analyze(args.input, args.threshold, args.minimum)), encoding='utf-8')
