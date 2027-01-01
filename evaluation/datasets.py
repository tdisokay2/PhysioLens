"""Đọc Fit3D và AthletePose3D về cùng một dạng Sequence."""
import fnmatch
import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import List, Optional, Tuple

import numpy as np

from joints import H36M, H36M_HIPS


@dataclass
class Sequence:
    dataset: str
    subject: str
    action: str
    camera: str
    video: Path
    fps: float
    size: Optional[Tuple[int, int]] = None           # (rộng, cao) mong đợi
    gt2d: Optional[np.ndarray] = None                # (T, 6, 2) pixel
    gt3d: Optional[np.ndarray] = None                # (T, 6, 3)
    torso: Optional[np.ndarray] = None               # (T,) vai giữa - hông giữa, pixel
    boxes: Optional[np.ndarray] = None               # (T, 4) x1 y1 x2 y2
    reps: List[Tuple[int, int]] = field(default_factory=list)

    @property
    def key(self):
        return f"{self.subject}__{self.camera}__{self.action}".replace("/", "_").replace(" ", "_")


def _json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def _fill_gt(seq, joints2d, joints3d, margin=0.1):
    """joints2d (T, J, 2) và joints3d (T, J, 3) theo thứ tự H3.6M."""
    seq.gt2d, seq.gt3d = joints2d[:, H36M], joints3d[:, H36M]
    shoulders = joints2d[:, [H36M[0], H36M[3]]].mean(1)
    seq.torso = np.linalg.norm(shoulders - joints2d[:, H36M_HIPS].mean(1), axis=-1)
    # Khớp nằm bên trong cơ thể nên nới hộp thêm mỗi phía; model còn nhân padding 1,25 riêng.
    lo, hi = joints2d.min(1), joints2d.max(1)
    pad = (hi - lo) * margin
    seq.boxes = np.concatenate([lo - pad, hi + pad], 1)
    return seq


def project_fit3d(points, cam):
    """Chiếu điểm thế giới (T, J, 3) lên ảnh, có méo ống kính, theo công thức của IMAR."""
    ext = {k: np.asarray(v, float) for k, v in cam["extrinsics"].items()}
    k = {n: np.asarray(v, float).reshape(-1) for n, v in cam["intrinsics_w_distortion"].items()}
    p = (points - ext["T"].reshape(1, 1, 3)) @ ext["R"].T
    x = p[..., :2] / p[..., 2:3]
    r2 = (x ** 2).sum(-1, keepdims=True)
    radial = 1 + k["k"][0] * r2 + k["k"][1] * r2 ** 2 + k["k"][2] * r2 ** 3
    tangential = k["p"][[1, 0]]
    x = x * (radial + (x * tangential).sum(-1, keepdims=True)) + r2 * tangential
    return x * k["f"] + k["c"]


def parse_reps(ann, name=""):
    """Đổi rep annotation về [(đầu, cuối)].

    Trang Fit3D chỉ nói đây là "time intervals", không mô tả định dạng JSON. Hàm nhận hai dạng:
    danh sách cặp [đầu, cuối], hoặc danh sách mốc tăng dần mà hai mốc liền nhau tạo một lần lặp.
    Dạng khác thì báo lỗi thay vì đoán.
    """
    if isinstance(ann, list) and len(ann) >= 2:
        if all(isinstance(x, (int, float)) for x in ann):
            reps = list(zip(ann[:-1], ann[1:]))
        elif all(isinstance(x, list) and len(x) == 2 for x in ann):
            reps = [tuple(x) for x in ann]
        else:
            reps = []
        if reps and all(a < b for a, b in reps):
            return [(int(a), int(b)) for a, b in reps]
    raise ValueError(f"Định dạng rep_ann chưa hỗ trợ ở {name}: {str(ann)[:200]}")


def load_fit3d(root, actions, subjects=None):
    """Chỉ dùng tập train: ground truth của tập test không được phát hành."""
    anns = sorted((Path(root) / "fit3d" / "extracted").rglob("train/*/rep_ann.json"))
    if not anns:
        raise FileNotFoundError("Chưa có Fit3D. Xem docs/BENCHMARK_DATA.md.")
    available = set()
    for ann in anns:
        subj, reps = ann.parent, _json(ann)
        available |= set(reps)
        if subjects and subj.name not in subjects:
            continue
        for action in sorted(reps):
            if not any(fnmatch.fnmatch(action, a) for a in actions):
                continue
            world = np.asarray(_json(subj / "joints3d_25" / f"{action}.json")["joints3d_25"], float)
            for video in sorted((subj / "videos").glob(f"*/{action}.mp4")):
                cam = _json(subj / "camera_parameters" / video.parent.name / f"{action}.json")
                seq = Sequence("fit3d", subj.name, action, video.parent.name, video, 50.0, (900, 900),
                               reps=parse_reps(reps[action], f"{subj.name}/{action}"))
                yield _fill_gt(seq, project_fit3d(world, cam)[:, :17], world[:, :17])
    if not any(fnmatch.fnmatch(x, a) for x in available for a in actions):
        raise ValueError(f"Không có bài tập khớp {actions}. Các bài hiện có: {sorted(available)}")


def project_athletepose3d(points, cam, width, rotated):
    """Theo pose_3d/gendb.py của tác giả: bỏ qua méo ống kính, xoay 90 độ khi metadata yêu cầu."""
    R = np.array(cam["extrinsic_matrix"], float)
    R[1:] *= -1
    p = (points - np.asarray(cam["xyz"], float)) @ R.T
    K = np.asarray(cam["affine_intrinsics_matrix"], float)
    uv = p[..., :2] / p[..., 2:3] * [K[0][0], K[1][1]] + [K[0][2], K[1][2]]
    return np.stack([uv[..., 1], width - uv[..., 0]], -1) if rotated else uv


def load_athletepose3d(root, actions, subjects=None, split="test_set"):
    root = Path(root) / "athletepose3d"
    videos = sorted(v for d in (root / "data").rglob(split) if d.is_dir() for v in d.rglob("*.mp4"))
    if not videos:
        raise FileNotFoundError(f"Chưa có AthletePose3D {split}. Xem docs/BENCHMARK_DATA.md.")
    cams = _json(root / "cam_param.json")
    found = False
    for video in videos:
        subject = video.parent.name
        if (subjects and subject not in subjects) or not any(fnmatch.fnmatch(video.stem, a) for a in actions):
            continue
        found = True
        info = _json(video.with_suffix(".json"))
        rotated = bool(info.get("rotation_ccw_90", False))
        w, h = info["video_width"], info["video_height"]
        world = np.load(video.with_name(video.stem + "_h36m.npy"), allow_pickle=False).astype(float)
        seq = Sequence("athletepose3d", subject, video.stem, str(info["cam"]), video, float(info["fps"]),
                       (h, w) if rotated else (w, h))
        yield _fill_gt(seq, project_athletepose3d(world, cams[info["cam"]], w, rotated), world)
    if not found:
        raise ValueError(f"Không có video khớp {actions}. Ví dụ tên: {[v.stem for v in videos[:10]]}")
