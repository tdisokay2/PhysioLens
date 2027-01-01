"""Góc khuỷu, bộ lọc, đếm lần lặp và các metric. Không phụ thuộc model hay dataset."""
import numpy as np

from joints import ARMS


def elbow_angle(points):
    """Góc trong tại khuỷu, đơn vị độ. points: (T, 6, D) -> {"left": (T,), "right": (T,)}.

    Trả NaN khi thiếu khớp hoặc một đoạn tay có độ dài bằng 0.
    """
    out = {}
    for arm, (s, e, w) in ARMS.items():
        u, v = points[:, s] - points[:, e], points[:, w] - points[:, e]
        norm = np.linalg.norm(u, axis=-1) * np.linalg.norm(v, axis=-1)
        with np.errstate(invalid="ignore", divide="ignore"):
            cos = np.where(norm > 1e-9, (u * v).sum(-1) / norm, np.nan)
        out[arm] = np.degrees(np.arccos(np.clip(cos, -1, 1)))
    return out


def arm_valid(points, scores, threshold):
    """Khung hợp lệ khi cả ba khớp của tay đều hữu hạn và đạt ngưỡng tin cậy."""
    ok = np.isfinite(points).all(-1) & (np.nan_to_num(scores, nan=-np.inf) >= threshold)
    return {arm: ok[:, list(idx)].all(1) for arm, idx in ARMS.items()}


def ema(angle, fps, tau=0.1, reset_gap=0.5):
    """EMA theo thời gian, nhân quả. Bỏ qua NaN; đặt lại sau khoảng mất theo dõi > reset_gap giây."""
    out = np.full(len(angle), np.nan)
    last = None
    for i in np.flatnonzero(np.isfinite(angle)):
        if last is None or (i - last) / fps > reset_gap:
            out[i] = angle[i]
        else:
            a = 1 - np.exp(-(i - last) / fps / tau)
            out[i] = out[last] + a * (angle[i] - out[last])
        last = i
    return out


def count_reps(angle, fps, extended=140.0, flexed=100.0, reset_gap=0.5):
    """Đếm chu kỳ duỗi -> gập -> duỗi (hoặc ngược lại) bằng hai ngưỡng trên góc trong.

    Tư thế rõ ràng đầu tiên là tư thế xuất phát; mỗi lần rời đi rồi quay lại tính một lần.
    Mất theo dõi quá reset_gap giây thì hủy chu kỳ dở và chờ thấy lại tư thế xuất phát.
    """
    if flexed >= extended:
        raise ValueError("flexed phải nhỏ hơn extended")
    start, armed, away, count, last = None, False, False, 0, None
    for i in np.flatnonzero(np.isfinite(angle)):
        if last is not None and (i - last) / fps > reset_gap:
            armed = away = False
        last = i
        state = "E" if angle[i] >= extended else "F" if angle[i] <= flexed else None
        if state is None:
            continue
        if start is None:
            start = state
        if state == start:
            count += armed and away
            armed, away = True, False
        elif armed:
            away = True
    return int(count)


def angle_errors(pred, gt, mask):
    m = mask & np.isfinite(pred) & np.isfinite(gt)
    if not m.any():
        return {"n": 0, "mae": np.nan, "rmse": np.nan, "bias": np.nan, "p95": np.nan}
    d = pred[m] - gt[m]
    return {"n": int(m.sum()), "mae": float(np.abs(d).mean()), "rmse": float(np.sqrt((d ** 2).mean())),
            "bias": float(d.mean()), "p95": float(np.percentile(np.abs(d), 95))}


def pck(pred, gt, torso, threshold=0.2):
    """Tỷ lệ khớp có sai số <= threshold * độ dài thân. Khớp model không trả về tính là sai.

    Trả về (6,). Khung thiếu ground truth bị loại.
    """
    err = np.linalg.norm(pred - gt, axis=-1) / torso[:, None]
    known = np.isfinite(gt).all(-1) & np.isfinite(torso)[:, None] & (torso > 0)[:, None]
    hit = np.where(np.isfinite(err), err, np.inf) <= threshold
    n = known.sum(0)
    return np.where(n > 0, (hit & known).sum(0) / np.maximum(n, 1), np.nan)


def rom(angle):
    a = angle[np.isfinite(angle)]
    return float(a.max() - a.min()) if len(a) else np.nan


def rep_rom_mae(pred, gt, reps):
    """MAE của ROM trên từng lần lặp trong ground truth."""
    d = [abs(rom(pred[a:b + 1]) - rom(gt[a:b + 1])) for a, b in reps]
    d = [x for x in d if np.isfinite(x)]
    return float(np.mean(d)) if d else np.nan


def bootstrap_ci(values, groups, n=2000, seed=0):
    """CI 95% của trung bình, lấy mẫu lại theo subject vì các video cùng người không độc lập."""
    values, groups = np.asarray(values, float), np.asarray(groups)
    keep = np.isfinite(values)
    values, groups = values[keep], groups[keep]
    ids = np.unique(groups)
    if len(ids) < 2:
        return (np.nan, np.nan)
    sums = np.array([values[groups == g].sum() for g in ids])
    counts = np.array([(groups == g).sum() for g in ids])
    pick = np.random.default_rng(seed).integers(0, len(ids), (n, len(ids)))
    means = sums[pick].sum(1) / counts[pick].sum(1)
    return tuple(float(x) for x in np.percentile(means, [2.5, 97.5]))
