#!/usr/bin/env python3
"""Benchmark MediaPipe Full, RTMPose-M và ViTPose-Base trên góc khuỷu, ROM và số lần lặp.

  python evaluation/run_eval.py fit3d --actions '*curl*'
  python evaluation/run_eval.py athletepose3d --split test_set
  python evaluation/run_eval.py video đường_dẫn.mp4       # không có ground truth, xuất video overlay
"""
import argparse
import csv
import itertools
import json
import os
import sys
from collections import defaultdict
from pathlib import Path

import cv2
import numpy as np

import metrics as M
from datasets import load_athletepose3d, load_fit3d
from joints import ARMS
from models import MODELS, ROOT, boxes_from_mediapipe, latency

VERSION = 1   # tăng khi đổi cách suy luận để bỏ cache cũ


def read_video(path, stride=1, limit=None, size=None):
    cap = cv2.VideoCapture(str(path))
    if not cap.isOpened():
        raise IOError(f"Không mở được {path}")
    try:
        for i in itertools.count():
            if limit is not None and i >= limit:
                return
            if not cap.grab():
                return
            if i % stride:
                continue
            ok, frame = cap.retrieve()
            if not ok:
                return
            if size and (frame.shape[1], frame.shape[0]) != tuple(size):
                raise ValueError(f"{path}: khung {frame.shape[1]}x{frame.shape[0]}, metadata ghi {size}")
            yield cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    finally:
        cap.release()


def predict_cached(model, seq, args):
    """Chạy model hoặc đọc cache. Đổi ngưỡng chấm điểm không cần chạy lại model."""
    path = args.out / "predictions" / seq.dataset / model.name / f"{seq.key}.npz"
    stat = seq.video.stat()
    tag = json.dumps([VERSION, args.stride, args.max_frames, args.bbox if model.needs_box else None,
                      stat.st_size, int(stat.st_mtime)])
    if path.is_file():
        with np.load(path, allow_pickle=False) as z:
            if str(z["tag"]) == tag:
                return {k: z[k] for k in ("xy", "score", "world")}
    limit = min(len(seq.gt2d), args.max_frames or len(seq.gt2d))
    frames = lambda: read_video(seq.video, args.stride, limit, seq.size)
    fps, boxes = seq.fps / args.stride, None
    if model.needs_box:
        boxes = seq.boxes[:limit:args.stride] if args.bbox == "gt" else boxes_from_mediapipe(frames(), fps)
    pred = model.predict(frames(), boxes, fps)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp.npz")
    np.savez_compressed(tmp, tag=tag, **pred)
    os.replace(tmp, path)
    return pred


def score_sequence(seq, preds, args):
    """Trả về một dòng cho mỗi (model, tay)."""
    n = min(len(p["xy"]) for p in preds.values())
    step, fps = args.stride, seq.fps / args.stride
    gt2d, gt3d, torso = (x[::step][:n] for x in (seq.gt2d, seq.gt3d, seq.torso))
    a2, a3 = M.elbow_angle(gt2d), M.elbow_angle(gt3d)
    last = (n - 1) * step
    reps = [(a // step, b // step) for a, b in seq.reps if b <= last]
    complete = bool(seq.reps) and len(reps) == len(seq.reps)   # chỉ chấm đếm khi có đủ cả video
    angles = {m: M.elbow_angle(p["xy"][:n]) for m, p in preds.items()}
    valid = {m: M.arm_valid(p["xy"][:n], p["score"][:n], args.threshold[m]) for m, p in preds.items()}
    count = lambda x: M.count_reps(M.ema(x, fps), fps, args.extended, args.flexed)
    rows = []
    for m, p in preds.items():
        joint_pck = M.pck(p["xy"][:n], gt2d, torso)
        # Nếu đổi trái/phải lại khớp hơn nhiều thì quy ước khớp hoặc dự đoán bị đảo bên.
        swapped = M.pck(p["xy"][:n][:, [3, 4, 5, 0, 1, 2]], gt2d, torso)
        for arm, idx in ARMS.items():
            pred = np.where(valid[m][arm], angles[m][arm], np.nan)
            smooth = M.ema(pred, fps)
            common = np.logical_and.reduce([v[arm] for v in valid.values()])
            e2, e3 = M.angle_errors(pred, a2[arm], valid[m][arm]), M.angle_errors(pred, a3[arm], valid[m][arm])
            c2, c3 = M.angle_errors(pred, a2[arm], common), M.angle_errors(pred, a3[arm], common)
            row = {
                "dataset": seq.dataset, "subject": seq.subject, "action": seq.action, "camera": seq.camera,
                "arm": arm, "model": m, "frames": n, "valid_rate": float(valid[m][arm].mean()),
                "pck_shoulder": joint_pck[idx[0]], "pck_elbow": joint_pck[idx[1]], "pck_wrist": joint_pck[idx[2]],
                "pck_swapped": float(np.nanmean(swapped[list(idx)])),
                "mae_2d": e2["mae"], "rmse_2d": e2["rmse"], "bias_2d": e2["bias"], "p95_2d": e2["p95"],
                "mae_3d": e3["mae"], "rmse_3d": e3["rmse"], "bias_3d": e3["bias"], "p95_3d": e3["p95"],
                "common_rate": float(common.mean()), "common_mae_2d": c2["mae"], "common_mae_3d": c3["mae"],
                "perspective_mae": M.angle_errors(a2[arm], a3[arm], np.ones(n, bool))["mae"],
                "rom_mae_3d": M.rep_rom_mae(smooth, a3[arm], reps) if reps else np.nan,
                "world_mae_3d": np.nan, "rep_gt": np.nan, "rep_pred": np.nan, "rep_error": np.nan,
                "rep_error_gt_angle": np.nan,
            }
            if np.isfinite(p["world"]).any():
                world = M.elbow_angle(p["world"][:n])[arm]
                row["world_mae_3d"] = M.angle_errors(world, a3[arm], valid[m][arm])["mae"]
            if complete:
                k = count(pred)
                row.update(rep_gt=len(reps), rep_pred=k, rep_error=abs(k - len(reps)),
                           rep_error_gt_angle=abs(count(a3[arm]) - len(reps)))
            rows.append(row)
    return rows


SUMMARY = ["valid_rate", "pck_shoulder", "pck_elbow", "pck_wrist", "mae_2d", "rmse_2d", "bias_2d", "mae_3d",
           "rmse_3d", "bias_3d", "p95_3d", "common_rate", "common_mae_2d", "common_mae_3d", "perspective_mae",
           "world_mae_3d", "rom_mae_3d", "rep_error", "rep_error_gt_angle"]


def summarize(rows):
    """Trung bình theo (video, tay), kèm CI 95% bootstrap theo subject."""
    out = {}
    for m in dict.fromkeys(r["model"] for r in rows):
        mine = [r for r in rows if r["model"] == m]
        s = {"sequences": len(mine) // len(ARMS), "subjects": len({r["subject"] for r in mine})}
        for key in SUMMARY:
            v = np.array([r[key] for r in mine], float)
            mean = float(np.nanmean(v)) if np.isfinite(v).any() else np.nan
            s[key] = {"mean": mean, "ci95": M.bootstrap_ci(v, [r["subject"] for r in mine])}
        reps = np.array([r["rep_error"] for r in mine], float)
        reps = reps[np.isfinite(reps)]
        s["rep_within_1"] = float((reps <= 1).mean()) if len(reps) else np.nan
        out[m] = s
    return out


def markdown(summary, args, lat):
    f = lambda s, k, p=1, scale=1: ("—" if not np.isfinite(s[k]["mean"]) else f"{s[k]['mean'] * scale:.{p}f}" + (
        f" [{s[k]['ci95'][0] * scale:.{p}f}, {s[k]['ci95'][1] * scale:.{p}f}]" if np.isfinite(s[k]["ci95"][0]) else ""))
    table = [
        ("Khung hợp lệ (%)", lambda s: f(s, "valid_rate", 1, 100)),
        ("PCK@0.2 khuỷu (%)", lambda s: f(s, "pck_elbow", 1, 100)),
        ("PCK@0.2 cổ tay (%)", lambda s: f(s, "pck_wrist", 1, 100)),
        ("MAE góc so với GT 2D (°)", lambda s: f(s, "mae_2d")),
        ("MAE góc so với GT 3D (°)", lambda s: f(s, "mae_3d")),
        ("RMSE góc so với GT 3D (°)", lambda s: f(s, "rmse_3d")),
        ("Bias so với GT 3D (°)", lambda s: f(s, "bias_3d")),
        ("MAE 3D trên khung mọi model đều hợp lệ (°)", lambda s: f(s, "common_mae_3d")),
        ("MAE góc từ world landmarks (°)", lambda s: f(s, "world_mae_3d")),
        ("MAE ROM từng lần lặp (°)", lambda s: f(s, "rom_mae_3d")),
        ("Sai số đếm (lần)", lambda s: f(s, "rep_error", 2)),
        ("Sai số đếm khi dùng góc GT (lần)", lambda s: f(s, "rep_error_gt_angle", 2)),
        ("Tỷ lệ lệch ≤1 lần (%)", lambda s: "—" if not np.isfinite(s["rep_within_1"]) else f"{s['rep_within_1'] * 100:.1f}"),
    ]
    first = next(iter(summary.values()))
    lines = [f"# Kết quả {args.dataset}", "",
             f"{first['sequences']} video, {first['subjects']} subject. Bài/video: `{' '.join(args.actions)}`. "
             f"Hộp người: `{args.bbox}`. Stride {args.stride}. Ngưỡng tin cậy: {args.threshold}. "
             f"Ngưỡng đếm: duỗi ≥{args.extended}°, gập ≤{args.flexed}°.", "",
             "Trung bình trên từng (video, tay) [CI 95% bootstrap theo subject].", "",
             "| Metric | " + " | ".join(summary) + " |", "| --- |" + " --- |" * len(summary)]
    lines += [f"| {name} | " + " | ".join(fn(s) for s in summary.values()) + " |" for name, fn in table]
    lines += ["", f"Riêng phối cảnh (GT 2D so với GT 3D) đã gây sai lệch {f(first, 'perspective_mae')}°. "
              "Mọi model 2D đều chịu phần sai lệch này."]
    if lat:
        lines += ["", "| Độ trễ batch 1 | Thiết bị | p50 (ms) | p95 (ms) | FPS |", "| --- | --- | --- | --- | --- |"]
        lines += [f"| {m} | {x['device']} | {x['p50_ms']:.1f} | {x['p95_ms']:.1f} | {x['fps']:.0f} |" for m, x in lat.items() if x]
        lines += ["", "Độ trễ đo trên máy chạy eval, không gồm giải mã video hay detector, không đại diện cho trình duyệt."]
    return "\n".join(lines) + "\n"


def clean(x):
    if isinstance(x, dict):
        return {k: clean(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [clean(v) for v in x]
    return None if isinstance(x, float) and not np.isfinite(x) else x


def write_results(rows, args, lat):
    summary = summarize(rows)
    folder = args.out / "results" / args.dataset
    folder.mkdir(parents=True, exist_ok=True)
    with open(folder / "per_sequence.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, rows[0].keys())
        w.writeheader()
        w.writerows(rows)
    config = {k: str(v) if isinstance(v, Path) else v for k, v in vars(args).items()}
    with open(folder / "summary.json", "w", encoding="utf-8") as f:
        json.dump(clean({"config": config, "summary": summary, "latency": lat}), f, ensure_ascii=False, indent=2)
    report = markdown(summary, args, lat)
    (folder / "summary.md").write_text(report, encoding="utf-8")
    print("\n" + report)
    for m in summary:
        mine = [r for r in rows if r["model"] == m]
        same = np.nanmean([(r["pck_shoulder"] + r["pck_elbow"] + r["pck_wrist"]) / 3 for r in mine])
        if np.nanmean([r["pck_swapped"] for r in mine]) > same:
            print(f"CẢNH BÁO: {m} khớp ground truth hơn khi đảo trái/phải. Kiểm tra quy ước khớp trước khi dùng kết quả.")
    print(f"Đã ghi vào {folder}")


def evaluate(args):
    loader = load_fit3d(args.data_root, args.actions, args.subjects) if args.dataset == "fit3d" else \
        load_athletepose3d(args.data_root, args.actions, args.subjects, args.split)
    models = [MODELS[m](args.device, args.batch) for m in args.models]
    rows, lat, failed, total = [], {}, [], 0
    for i, seq in enumerate(itertools.islice(loader, args.limit), 1):
        total = i
        print(f"[{i}] {seq.key}", flush=True)
        try:
            preds = {m.name: predict_cached(m, seq, args) for m in models}
            if not min(len(p["xy"]) for p in preds.values()):
                raise ValueError("không đọc được khung nào")
            if args.latency_frames and not lat:
                frames = list(read_video(seq.video, 1, min(args.latency_frames, len(seq.gt2d))))
                lat = {m.name: latency(m, frames, seq.boxes, seq.fps) for m in models}
            rows += score_sequence(seq, preds, args)
        except (OSError, ValueError, cv2.error) as e:
            failed.append(seq.key)
            print(f"    LỖI: {e}", file=sys.stderr)
    if rows:
        write_results(rows, args, lat)
    if failed:
        print(f"{len(failed)}/{total} video lỗi, không nằm trong kết quả: {failed[:10]}", file=sys.stderr)
    return 1 if failed or not rows else 0


def run_video(args):
    """Overlay ba model lên một video không nhãn để kiểm tra bằng mắt."""
    cap = cv2.VideoCapture(str(args.path))
    fps = cap.get(cv2.CAP_PROP_FPS)
    cap.release()
    if not fps:
        raise SystemExit(f"Không mở được {args.path}")
    limit, fps = args.max_frames, fps / args.stride
    frames = lambda: read_video(args.path, args.stride, limit)
    boxes = boxes_from_mediapipe(frames(), fps)
    preds = {m: MODELS[m](args.device, args.batch).predict(frames(), boxes, fps) for m in args.models}
    folder = args.out / "video"
    folder.mkdir(parents=True, exist_ok=True)
    colors = {"mediapipe": (0, 200, 255), "rtmpose": (80, 220, 80), "vitpose": (255, 90, 200)}
    out = folder / f"{Path(args.path).stem}_overlay.mp4"
    writer, table = None, defaultdict(list)
    for i, frame in enumerate(frames()):
        img = cv2.cvtColor(frame, cv2.COLOR_RGB2BGR)
        for row, (m, p) in enumerate(preds.items()):
            ok, ang = M.arm_valid(p["xy"][i:i + 1], p["score"][i:i + 1], args.threshold[m]), M.elbow_angle(p["xy"][i:i + 1])
            text = m
            for arm, idx in ARMS.items():
                a = ang[arm][0] if ok[arm][0] else np.nan
                table[f"{m}_{arm}"].append(a)
                text += f"  {arm[0].upper()}:{a:.0f}" if np.isfinite(a) else f"  {arm[0].upper()}:--"
                if ok[arm][0]:
                    pts = p["xy"][i, list(idx)].round().astype(int)
                    cv2.polylines(img, [pts.reshape(-1, 1, 2)], False, colors[m], 3)
            cv2.putText(img, text, (15, 35 + 32 * row), cv2.FONT_HERSHEY_SIMPLEX, 0.9, colors[m], 2)
        if writer is None:
            writer = cv2.VideoWriter(str(out), cv2.VideoWriter_fourcc(*"mp4v"), fps, (img.shape[1], img.shape[0]))
        writer.write(img)
    writer.release()
    with open(folder / f"{Path(args.path).stem}_angles.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["timestamp_ms", *table])
        for i, vals in enumerate(zip(*table.values())):
            w.writerow([round(i * 1000 / fps), *("" if np.isnan(v) else f"{v:.2f}" for v in vals)])
    print(f"Đã ghi {out}")
    for m in preds:
        for arm in ARMS:
            a = np.array(table[f"{m}_{arm}"])
            n = M.count_reps(M.ema(a, fps), fps, args.extended, args.flexed)
            print(f"{m:10s} {arm:5s} hợp lệ {np.isfinite(a).mean() * 100:5.1f}%  ROM {M.rom(M.ema(a, fps)):6.1f}°  đếm {n}")
    return 0


def thresholds(text):
    out = {m: 0.3 for m in MODELS}
    out["mediapipe"] = 0.5
    for part in filter(None, text.split(",")):
        k, _, v = part.partition("=")
        if k not in out:
            raise argparse.ArgumentTypeError(f"không rõ model {k}")
        out[k] = float(v)
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="dataset", required=True)
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--models", nargs="+", choices=MODELS, default=list(MODELS))
    common.add_argument("--device", default=None, help="mặc định cuda nếu có; MediaPipe luôn chạy CPU")
    common.add_argument("--batch", type=int, default=32)
    common.add_argument("--stride", type=int, default=1, help="lấy 1 khung mỗi N khung")
    common.add_argument("--max-frames", type=int, help="chỉ dùng N khung đầu của mỗi video")
    common.add_argument("--threshold", type=thresholds, default=thresholds(""), help="vd. mediapipe=0.5,rtmpose=0.3")
    common.add_argument("--extended", type=float, default=140, help="góc trong tối thiểu của tư thế duỗi")
    common.add_argument("--flexed", type=float, default=100, help="góc trong tối đa của tư thế gập")
    common.add_argument("--out", type=Path, default=ROOT / "evaluation" / "outputs")
    data = argparse.ArgumentParser(add_help=False)
    data.add_argument("--data-root", type=Path,
                      default=Path(os.environ.get("PHYSIOLENS_DATA_ROOT") or ROOT / "datasets" / "raw"))
    data.add_argument("--subjects", nargs="+")
    data.add_argument("--limit", type=int, help="chỉ chạy N video đầu")
    data.add_argument("--bbox", choices=["gt", "mediapipe"], default="gt", help="nguồn hộp cho RTMPose và ViTPose")
    data.add_argument("--latency-frames", type=int, default=200, help="0 để bỏ qua đo độ trễ")
    p = sub.add_parser("fit3d", parents=[common, data])
    p.add_argument("--actions", nargs="+", default=["*curl*"])
    p = sub.add_parser("athletepose3d", parents=[common, data])
    p.add_argument("--actions", nargs="+", default=["*"])
    p.add_argument("--split", choices=["train_set", "valid_set", "test_set"], default="test_set")
    p = sub.add_parser("video", parents=[common])
    p.add_argument("path", type=Path)
    args = ap.parse_args()
    if args.stride < 1 or args.flexed >= args.extended:
        ap.error("cần stride >= 1 và flexed < extended")
    if args.device is None:
        import torch
        args.device = "cuda" if torch.cuda.is_available() else "cpu"
    try:
        return run_video(args) if args.dataset == "video" else evaluate(args)
    except (FileNotFoundError, ValueError) as e:
        print(f"LỖI: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
