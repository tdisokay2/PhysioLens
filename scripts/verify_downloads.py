#!/usr/bin/env python3
"""Kiểm tra weights và benchmark dataset đã tải (chỉ dùng thư viện chuẩn, Python >= 3.8).

Mã thoát: 0 = mọi mục đầy đủ, 1 = có file hỏng hoặc annotation thiếu, 2 = có mục chưa tải.
Script chỉ đọc. Không unpickle file .pkl/.pth vì pickle có thể chạy mã tùy ý.
"""
import argparse
import ast
import hashlib
import json
import os
import shutil
import struct
import subprocess
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# (đường dẫn trong weights/, kích thước byte, sha256)
MODELS = {
    "MediaPipe Full": [
        ("mediapipe/pose_landmarker_full.task", 9398198,
         "5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1"),
    ],
    "RTMPose-M": [
        ("rtmpose/configs/_base_/default_runtime.py", 1431,
         "bb7df18270b1ca337192faae7a416b2dea23b45e798e832caab5781f41189d06"),
        ("rtmpose/configs/body_2d_keypoint/rtmpose/coco/rtmpose-m_8xb256-420e_coco-256x192.py", 6690,
         "f27da50a81c3d3b5c426262118b9a030d15c9dbddccda7100b8cc0bcd07f6fff"),
        ("rtmpose/detector/rtmdet_m_640-8xb32_coco-person.py", 716,
         "88d8a48731ce40e7315304fddfd81f268d0dfb1ec9263b2874e03efb451db2dc"),
        ("rtmpose/rtmpose-m_simcc-coco_pt-aic-coco_420e-256x192-d8dd5ca4_20230127.pth", 54535816,
         "929f00f2d84764aa0297decf13a84556642e43cbf5fca8cfb16e7326d92dfd97"),
    ],
    "ViTPose-Base": [
        ("vitpose/README.md", 11366,
         "5e5c36e4905746e856f2913910fcfe4cb3965e771857154e7075c3d06e6bf98e"),
        ("vitpose/config.json", 1798,
         "72fc2f0fc29eef43e87aa0ddd4c1269c5226ae157a99d0057019dd40129fed7c"),
        ("vitpose/model.safetensors", 343673076,
         "85375373893ddd3641f3912821073e53f5435f9e966e1dca59d004454bfe4fdf"),
        ("vitpose/preprocessor_config.json", 363,
         "9b11cadc98c30b968a70cc1658ce1fbd74b721b0f21402a2ff8bc1dc9d1474a0"),
    ],
}

results = []


def report(status, name, detail=""):
    results.append(status)
    print(f"[{status:<7}] {name}" + (f": {detail}" if detail else ""))


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def verify_models(weights):
    for model, files in MODELS.items():
        for rel, size, digest in files:
            path, name = weights / rel, f"{model} {rel}"
            if not path.is_file():
                report("MISSING", name)
            elif path.stat().st_size != size:
                report("CORRUPT", name, f"{path.stat().st_size} byte, cần {size}")
            elif sha256(path) != digest:
                report("CORRUPT", name, "sai sha256")
            else:
                report("OK", name, f"{size} byte")


def load_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def npy_shape(path):
    """Đọc header .npy và kiểm tra kích thước file, không nạp dữ liệu."""
    with open(path, "rb") as f:
        if f.read(6) != b"\x93NUMPY":
            raise ValueError("không phải file .npy")
        major = f.read(2)[0]
        size = struct.unpack("<H", f.read(2))[0] if major == 1 else struct.unpack("<I", f.read(4))[0]
        header = ast.literal_eval(f.read(size).decode("latin1"))
        offset = f.tell()
    count = 1
    for dim in header["shape"]:
        count *= dim
    descr = header["descr"]
    if isinstance(descr, str) and descr[1] in "fiu":
        if path.stat().st_size != offset + count * int(descr[2:]):
            raise ValueError("file .npy bị cắt cụt")
    return header["shape"]


def video_error(path, use_ffprobe):
    if path.stat().st_size == 0:
        return "file rỗng"
    if use_ffprobe:
        r = subprocess.run(
            ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
             "stream=width,height,avg_frame_rate", "-of", "csv=p=0", str(path)],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, universal_newlines=True)
        if r.returncode or not r.stdout.strip():
            return "ffprobe không đọc được"
    return None


def summarize(name, counts, errors):
    for e in errors[:10]:
        print(f"    - {e}")
    if len(errors) > 10:
        print(f"    ... và {len(errors) - 10} lỗi khác")
    detail = ", ".join(f"{k}={v}" for k, v in counts.items())
    report("CORRUPT" if errors else "OK", name, detail + (f", {len(errors)} lỗi" if errors else ""))


def verify_athletepose3d(root, ffprobe):
    name = "AthletePose3D"
    cams = None
    cam_path = root / "cam_param.json"
    if not cam_path.is_file():
        report("MISSING", f"{name} cam_param.json")
    else:
        try:
            cams = load_json(cam_path)
            required = {"affine_intrinsics_matrix", "extrinsic_matrix", "xyz", "distortion"}
            errors = [f"camera {c}: thiếu {sorted(required - set(v))}" for c, v in cams.items() if required - set(v)]
            summarize(f"{name} cam_param.json", {"camera": len(cams)}, errors)
        except (ValueError, TypeError, AttributeError) as e:
            report("CORRUPT", f"{name} cam_param.json", str(e))

    for split in ("train_set", "valid_set", "test_set"):
        folders = [p for p in (root / "data").rglob(split) if p.is_dir()]
        videos = sorted(v for f in folders for v in f.rglob("*.mp4"))
        if not videos:
            report("MISSING", f"{name} data/{split}")
            continue
        counts, errors = Counter(video=len(videos)), []
        counts["subject"] = len({v.parent.name for v in videos})
        for v in videos:
            err = video_error(v, ffprobe)
            if err:
                errors.append(f"{v.name}: {err}")
            meta = v.with_suffix(".json")
            try:
                info = load_json(meta)
                missing = {"fps", "cam", "video_width", "video_height"} - set(info)
                if missing:
                    errors.append(f"{meta.name}: thiếu {sorted(missing)}")
                elif cams is not None and info["cam"] not in cams:
                    errors.append(f"{meta.name}: camera {info['cam']} không có trong cam_param.json")
            except (OSError, ValueError) as e:
                errors.append(f"{meta.name}: {e}")
            frames = set()
            for suffix in (".npy", "_coco.npy", "_h36m.npy"):
                p = v.with_name(v.stem + suffix)
                try:
                    frames.add(npy_shape(p)[0])
                except (OSError, ValueError, SyntaxError, IndexError) as e:
                    errors.append(f"{p.name}: {e}")
            if len(frames) > 1:
                errors.append(f"{v.stem}: số frame giữa các file keypoint khác nhau {sorted(frames)}")
        summarize(f"{name} data/{split}", counts, errors)

    for split in ("train.pkl", "valid.pkl"):
        found = [p for p in (root / "pose_3d").rglob(split) if p.stat().st_size]
        report("OK" if found else "MISSING", f"{name} pose_3d/{split}",
               f"{found[0].stat().st_size} byte (không unpickle)" if found else "")


def verify_fit3d(root, ffprobe):
    name = "Fit3D"
    info = root / "fit3d_info.json"
    if not info.is_file():
        report("MISSING", f"{name} fit3d_info.json")
    else:
        try:
            load_json(info)
            report("OK", f"{name} fit3d_info.json")
        except ValueError as e:
            report("CORRUPT", f"{name} fit3d_info.json", str(e))

    reps = sorted((root / "extracted").rglob("train/*/rep_ann.json"))
    if not reps:
        report("MISSING", f"{name} train")
    else:
        # Trang dataset công bố 8 subject cho tập train.
        counts, errors = Counter(subject=len(reps)), []
        if len(reps) != 8:
            errors.append(f"có {len(reps)} subject, công bố 8")
        for rep in reps:
            subj = rep.parent
            try:
                annotated = set(load_json(rep))
            except ValueError as e:
                errors.append(f"{subj.name}/rep_ann.json: {e}")
                annotated = None
            actions = set()
            for v in sorted((subj / "videos").glob("*/*.mp4")):
                counts["video"] += 1
                actions.add(v.stem)
                err = video_error(v, ffprobe)
                if err:
                    errors.append(f"{subj.name}/{v.parent.name}/{v.name}: {err}")
                cam = subj / "camera_parameters" / v.parent.name / (v.stem + ".json")
                try:
                    load_json(cam)
                except (OSError, ValueError) as e:
                    errors.append(f"{subj.name} camera {v.parent.name}/{v.stem}: {e}")
            counts["sequence"] += len(actions)
            if not actions:
                errors.append(f"{subj.name}: không có video")
            for a in sorted(actions):
                try:
                    if not load_json(subj / "joints3d_25" / (a + ".json"))["joints3d_25"]:
                        errors.append(f"{subj.name}/{a}: joints3d_25 rỗng")
                except (OSError, ValueError, KeyError, TypeError) as e:
                    errors.append(f"{subj.name}/{a} joints3d_25: {e!r}")
                if annotated is not None and a not in annotated:
                    errors.append(f"{subj.name}/{a}: thiếu rep annotation")
        summarize(f"{name} train", counts, errors)

    videos = sorted((root / "extracted").rglob("test/*/videos/**/*.mp4"))
    if not videos:
        report("MISSING", f"{name} test")
    else:
        errors = [f"{v.name}: {e}" for v in videos for e in [video_error(v, ffprobe)] if e]
        summarize(f"{name} test (GT không được phát hành)", {"video": len(videos)}, errors)


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--only", choices=["models", "athletepose3d", "fit3d"], action="append")
    ap.add_argument("--weights-root", type=Path, default=ROOT / "weights")
    ap.add_argument("--data-root", type=Path,
                    default=Path(os.environ.get("PHYSIOLENS_DATA_ROOT") or ROOT / "datasets" / "raw"))
    args = ap.parse_args()
    only = args.only or ["models", "athletepose3d", "fit3d"]
    ffprobe = shutil.which("ffprobe") is not None
    if not ffprobe:
        print("Không có ffprobe: chỉ kiểm tra video có rỗng hay không.")
    if "models" in only:
        verify_models(args.weights_root)
    if "athletepose3d" in only:
        verify_athletepose3d(args.data_root / "athletepose3d", ffprobe)
    if "fit3d" in only:
        verify_fit3d(args.data_root / "fit3d", ffprobe)
    c = Counter(results)
    print(f"Tổng: {c['OK']} OK, {c['MISSING']} chưa tải, {c['CORRUPT']} lỗi")
    return 1 if c["CORRUPT"] else 2 if c["MISSING"] else 0


if __name__ == "__main__":
    sys.exit(main())
