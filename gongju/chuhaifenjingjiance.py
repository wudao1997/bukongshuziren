"""本地分镜/人脸可用性分析：OpenCV级联保守检测，结果不代表口型模型必然成功。"""
import argparse
import json
from pathlib import Path
import cv2


def analyze(filename):
    capture = cv2.VideoCapture(filename)
    fps = capture.get(cv2.CAP_PROP_FPS)
    if not capture.isOpened() or fps <= 0:
        raise RuntimeError('视频无法解码或帧率无效')
    def load_cascade(name):
        # 内存载入绕过OpenCV在Windows中文路径下直接读取XML失败的问题。
        content = Path(cv2.data.haarcascades, name).read_text(encoding='utf-8')
        storage = cv2.FileStorage(content, cv2.FILE_STORAGE_READ | cv2.FILE_STORAGE_MEMORY)
        detector = cv2.CascadeClassifier()
        detector.read(storage.getFirstTopLevelNode())
        storage.release()
        return detector
    frontal = load_cascade('haarcascade_frontalface_alt2.xml')
    profile = load_cascade('haarcascade_profileface.xml')
    if frontal.empty() or profile.empty():
        raise RuntimeError('本地人脸检测模型缺失')
    samples, cuts = [], [0.0]
    previous, index, shot, next_sample, last_time = None, 0, 0, 0.0, -1.0
    try:
        while True:
            ok, frame = capture.read()
            if not ok:
                break
            timestamp = capture.get(cv2.CAP_PROP_POS_MSEC) / 1000
            time = timestamp if timestamp > last_time else index / fps
            last_time = time
            tiny = cv2.resize(frame, (64, 64))
            change = previous is not None and cv2.absdiff(tiny, previous).mean() / 255 > .23
            previous = tiny
            new_shot = False
            if change and time - cuts[-1] > .25:
                shot += 1
                cuts.append(time)
                new_shot = True
            if time >= next_sample or new_shot:
                height, width = frame.shape[:2]
                scale = min(1.0, 640 / width)
                gray = cv2.cvtColor(cv2.resize(frame, (int(width * scale), int(height * scale))), cv2.COLOR_BGR2GRAY)
                faces = frontal.detectMultiScale(gray, 1.1, 5, minSize=(36, 36))
                kind = 'frontal'
                if len(faces) == 0:
                    faces = profile.detectMultiScale(gray, 1.1, 5, minSize=(36, 36))
                    kind = 'profile'
                    if len(faces) == 0:
                        faces = profile.detectMultiScale(cv2.flip(gray, 1), 1.1, 5, minSize=(36, 36))
                        if len(faces):
                            faces = [(gray.shape[1] - x - w, y, w, h) for x, y, w, h in faces]
                usable, reason = False, '没有可靠识别到人脸'
                if len(faces) == 1:
                    x, y, w, h = [int(value) for value in faces[0]]
                    sharpness = cv2.Laplacian(gray[y:y+h, x:x+w], cv2.CV_64F).var()
                    usable = w / scale >= 64 and sharpness >= 25
                    reason = kind if usable else '人脸过小或模糊'
                elif len(faces) > 1:
                    reason = '多个人脸，无法可靠指定口型对象'
                samples.append({'time': time, 'shot': shot, 'usable': usable, 'reason': reason})
                next_sample = time + .25
                if len(samples) % 40 == 0:
                    print(f'face_analysis_seconds={time:.1f}', flush=True)
            index += 1
    finally:
        capture.release()
    duration = max(index / fps, last_time + 1 / fps)
    if not samples or duration <= 0:
        raise RuntimeError('没有可解码的视频帧')
    segments = []
    for number, sample in enumerate(samples):
        following = samples[number + 1] if number + 1 < len(samples) else None
        end = following['time'] if following else duration
        usable = sample['usable'] and (following is None or following['usable'] and following['shot'] == sample['shot'])
        segment = {'start': sample['time'], 'end': end, 'shot': sample['shot'], 'lip': bool(usable), 'reason': sample['reason'] if usable else '无稳定可用人脸，保留原画面配音'}
        if segments and all(segments[-1][key] == segment[key] for key in ['shot', 'lip']):
            segments[-1]['end'] = end
        else:
            segments.append(segment)
    for segment in segments:
        if segment['end'] - segment['start'] < .3:
            segment['lip'] = False
            segment['reason'] = '片段太短，保留原画面配音'
    return {'version': 1, 'duration': duration, 'shots': cuts + [duration], 'segments': segments, 'method': 'opencv-haar-conservative-4fps'}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--input', required=True)
    parser.add_argument('--output', required=True)
    args = parser.parse_args()
    result = analyze(args.input)
    Path(args.output).write_text(json.dumps(result, ensure_ascii=False), encoding='utf-8')
    print('FACE_ANALYSIS_OK segments=' + str(len(result['segments'])), flush=True)
