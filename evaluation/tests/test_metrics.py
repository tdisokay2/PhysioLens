import numpy as np
import pytest

import metrics as M


def arm(deg):
    """Tay trái có góc trong cho trước; tay phải duỗi thẳng."""
    r = np.radians(np.atleast_1d(np.asarray(deg, float)))
    p = np.zeros((len(r), 6, 2))
    p[:, 0] = [1, 0]
    p[:, 2] = np.stack([np.cos(r), np.sin(r)], -1) * 3
    p[:, 3], p[:, 5] = [0, -1], [0, 2]
    return p


def test_elbow_angle_known_values_and_degenerate():
    out = M.elbow_angle(arm([0, 45, 90, 180]))
    np.testing.assert_allclose(out["left"], [0, 45, 90, 180], atol=1e-5)
    np.testing.assert_allclose(out["right"], 180)
    p = arm([90])
    p[0, 0] = p[0, 1]
    assert np.isnan(M.elbow_angle(p)["left"][0])


def wave(reps, fps=50, period=2.0, lo=50, hi=160, start="extended"):
    t = np.arange(int(reps * period * fps) + 1) / fps
    c = np.cos(2 * np.pi * t / period) * (1 if start == "extended" else -1)
    return (hi + lo) / 2 + (hi - lo) / 2 * c


@pytest.mark.parametrize("start", ["extended", "flexed"])
def test_count_reps(start):
    assert M.count_reps(M.ema(wave(5, start=start), 50), 50) == 5


def test_count_ignores_noise_at_threshold_and_partial_motion():
    noise = 140 + np.random.default_rng(0).normal(0, 5, 500)
    assert M.count_reps(noise, 50) == 0
    assert M.count_reps(wave(5, lo=115), 50) == 0


def test_long_tracking_loss_cancels_current_cycle_only():
    a = wave(4)
    a[130:180] = np.nan          # mất 1 giây giữa chu kỳ thứ hai
    assert M.count_reps(a, 50) == 3
    b = wave(4)
    b[130:140] = np.nan          # mất 0,2 giây: giữ chu kỳ
    assert M.count_reps(b, 50) == 4


def test_ema_resets_after_long_gap():
    a = np.r_[np.full(10, 160.0), np.full(50, np.nan), np.full(5, 60.0)]
    out = M.ema(a, 50)
    assert out[60] == 60 and np.isnan(out[30])


def test_angle_errors_and_pck():
    e = M.angle_errors(np.array([10.0, 20, np.nan]), np.array([13.0, 16, 0]), np.ones(3, bool))
    assert (e["n"], e["mae"], e["bias"]) == (2, 3.5, 0.5)
    gt = np.zeros((2, 6, 2))
    pred = gt.copy()
    pred[0, 1] = [21, 0]
    pred[1, 2] = np.nan          # không trả về khớp thì tính là sai
    assert M.pck(pred, gt, np.array([100.0, 100])).tolist() == [1, 0.5, 0.5, 1, 1, 1]


def test_rep_rom_and_bootstrap():
    a = wave(2)
    assert M.rep_rom_mae(a * 0.5, a, [(0, 100), (100, 200)]) == pytest.approx(55, abs=0.1)
    lo, hi = M.bootstrap_ci([1, 1, 3, 3], ["a", "a", "b", "b"])
    assert lo == 1 and hi == 3
    assert np.isnan(M.bootstrap_ci([1, 2], ["a", "a"])[0])
