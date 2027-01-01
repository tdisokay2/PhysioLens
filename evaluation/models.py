"""Ba model pose với cùng giao diện.

predict(frames, boxes, fps) -> dict: xy (T, 6, 2) pixel, score (T, 6), world (T, 6, 3) hoặc NaN.
frames là iterable ảnh RGB uint8.
"""
import itertools
import os
import time
from pathlib import Path

import cv2
import numpy as np

from joints import BLAZEPOSE, COCO

ROOT = Path(__file__).resolve().parent.parent
WEIGHTS = Path(os.environ.get("PHYSIOLENS_WEIGHTS_ROOT") or ROOT / "weights")


def crop_transform(box, size=(192, 256), padding=1.25):
    """Ma trận affine ảnh gốc -> ảnh cắt, giữ tỷ lệ, theo TopdownAffine của MMPose."""
    x1, y1, x2, y2 = box
    w, h = (x2 - x1) * padding, (y2 - y1) * padding
    w = max(w, h * size[0] / size[1])
    s = size[0] / w
    return np.array([[s, 0, size[0] / 2 - s * (x1 + x2) / 2],
                     [0, s, size[1] / 2 - s * (y1 + y2) / 2]], np.float32)


def batched(iterable, n):
    it = iter(iterable)
    while chunk := list(itertools.islice(it, n)):
        yield chunk


class TopDown:
    """Khung chung cho model cần hộp người. Hộp NaN cho kết quả NaN."""
    needs_box = True

    def __init__(self, device, batch=32):
        import torch
        self.torch, self.device, self.batch = torch, torch.device(device), batch

    def predict(self, frames, boxes, fps):
        xy, score = [], []
        for chunk in batched(zip(frames, boxes), self.batch):
            px = np.full((len(chunk), 6, 2), np.nan)
            ps = np.full((len(chunk), 6), np.nan)
            ok = [i for i, (_, b) in enumerate(chunk)
                  if np.isfinite(b).all() and b[2] - b[0] > 1 and b[3] - b[1] > 1]
            if ok:
                with self.torch.inference_mode():
                    k, s = self.infer([chunk[i][0] for i in ok], [chunk[i][1] for i in ok])
                px[ok], ps[ok] = k[:, COCO], s[:, COCO]
            xy.append(px)
            score.append(ps)
        xy, score = np.concatenate(xy), np.concatenate(score)
        return {"xy": xy, "score": score, "world": np.full((len(xy), 6, 3), np.nan)}


class RTMPoseM(TopDown):
    name = "rtmpose"
    MEAN, STD = (123.675, 116.28, 103.53), (58.395, 57.12, 57.375)

    def __init__(self, device, batch=32):
        super().__init__(device, batch)
        import rtmpose
        path = next((WEIGHTS / "rtmpose").glob("rtmpose-m_*.pth"))
        self.model = rtmpose.load(path).to(self.device)
        self.mean = self.torch.tensor(self.MEAN, device=self.device).view(1, 3, 1, 1)
        self.std = self.torch.tensor(self.STD, device=self.device).view(1, 3, 1, 1)

    def infer(self, images, boxes):
        mats = [crop_transform(b) for b in boxes]
        crops = np.stack([cv2.warpAffine(im, m, (192, 256), flags=cv2.INTER_LINEAR)
                          for im, m in zip(images, mats)])
        x = self.torch.from_numpy(crops).to(self.device).permute(0, 3, 1, 2).float()
        k, s = self.model((x - self.mean) / self.std)
        k = k.cpu().numpy()
        for i, m in enumerate(mats):
            k[i] = (k[i] - m[:, 2]) / m[0, 0]
        return k, s.cpu().numpy()


class ViTPoseB(TopDown):
    name = "vitpose"

    def __init__(self, device, batch=32):
        super().__init__(device, batch)
        from transformers import AutoImageProcessor, VitPoseForPoseEstimation
        path = WEIGHTS / "vitpose"
        self.processor = AutoImageProcessor.from_pretrained(path, local_files_only=True)
        self.model = VitPoseForPoseEstimation.from_pretrained(path, local_files_only=True).to(self.device).eval()

    def infer(self, images, boxes):
        xywh = [np.array([[b[0], b[1], b[2] - b[0], b[3] - b[1]]], np.float32) for b in boxes]
        inputs = self.processor(images, boxes=xywh, return_tensors="pt").to(self.device)
        out = self.model(**inputs)
        res = self.processor.post_process_pose_estimation(out, boxes=xywh, threshold=-1.0)
        k = np.full((len(images), 17, 2), np.nan)
        s = np.full((len(images), 17), np.nan)
        for i, persons in enumerate(res):
            labels = persons[0]["labels"].cpu().numpy()
            k[i, labels] = persons[0]["keypoints"].cpu().numpy()
            s[i, labels] = persons[0]["scores"].cpu().numpy()
        return k, s


class MediaPipeFull:
    """Chế độ VIDEO: có tracking giữa các khung, tự phát hiện người, chạy CPU."""
    name, needs_box, batch = "mediapipe", False, 1

    def __init__(self, device=None, batch=None):
        self.device = "cpu"
        self.path = WEIGHTS / "mediapipe" / "pose_landmarker_full.task"

    def predict(self, frames, boxes, fps, all_landmarks=False):
        import mediapipe as mp
        from mediapipe.tasks.python import BaseOptions, vision
        options = vision.PoseLandmarkerOptions(
            base_options=BaseOptions(model_asset_path=str(self.path)),
            running_mode=vision.RunningMode.VIDEO, num_poses=1)
        idx = list(range(33)) if all_landmarks else list(BLAZEPOSE)
        xy, score, world = [], [], []
        with vision.PoseLandmarker.create_from_options(options) as landmarker:
            for i, frame in enumerate(frames):
                h, w = frame.shape[:2]
                image = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(frame))
                r = landmarker.detect_for_video(image, round(i * 1000 / fps))
                if r.pose_landmarks:
                    lm = r.pose_landmarks[0]
                    wl = r.pose_world_landmarks[0]
                    xy.append([(lm[j].x * w, lm[j].y * h) for j in idx])
                    score.append([lm[j].visibility for j in idx])
                    world.append([(wl[j].x, wl[j].y, wl[j].z) for j in idx])
                else:
                    xy.append(np.full((len(idx), 2), np.nan))
                    score.append(np.full(len(idx), np.nan))
                    world.append(np.full((len(idx), 3), np.nan))
        return {"xy": np.array(xy, float), "score": np.array(score, float), "world": np.array(world, float)}


MODELS = {m.name: m for m in (MediaPipeFull, RTMPoseM, ViTPoseB)}


def boxes_from_mediapipe(frames, fps, margin=0.1):
    """Hộp người từ 33 landmark, dùng khi không có ground truth."""
    xy = MediaPipeFull().predict(frames, None, fps, all_landmarks=True)["xy"]
    lo, hi = xy.min(1), xy.max(1)
    return np.concatenate([lo - (hi - lo) * margin, hi + (hi - lo) * margin], 1)


def latency(model, frames, boxes, fps, warmup=10):
    """Độ trễ mỗi khung, batch 1, gồm tiền xử lý, suy luận và hậu xử lý (không gồm giải mã video)."""
    batch, model.batch = model.batch, 1
    stamps = []

    def tick():
        for f in frames:
            stamps.append(time.perf_counter())
            yield f
    try:
        model.predict(tick(), boxes, fps)
        stamps.append(time.perf_counter())
    finally:
        model.batch = batch
    ms = np.diff(stamps)[warmup:] * 1000
    return {"device": str(model.device), "frames": len(ms), "p50_ms": float(np.percentile(ms, 50)),
            "p95_ms": float(np.percentile(ms, 95)), "fps": float(1000 / ms.mean())} if len(ms) else {}
