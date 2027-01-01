import json

import numpy as np
import pytest

import datasets as D


def write(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj))


def test_parse_reps():
    assert D.parse_reps([10, 50, 90]) == [(10, 50), (50, 90)]
    assert D.parse_reps([[1, 5], [7, 9]]) == [(1, 5), (7, 9)]
    for bad in ({"a": 1}, [5, 3, 9], [3], [[1, 2, 3], [4, 5, 6]]):
        with pytest.raises(ValueError):
            D.parse_reps(bad)


def test_fit3d_projection_matches_opencv():
    # Không so phần tiếp tuyến: IMAR dùng công thức hơi khác OpenCV và ta theo IMAR.
    import cv2
    rvec, T = np.array([0.1, -0.2, 0.05]), np.array([0.3, -0.1, -4.0])
    R = cv2.Rodrigues(rvec)[0]
    f, c, k, p = [1100, 1120], [450, 440], [-0.2, 0.1, 0.02], [0.0, 0.0]
    cam = {"extrinsics": {"R": R.tolist(), "T": [T.tolist()]},
           "intrinsics_w_distortion": {"f": [f], "c": [c], "k": [k], "p": [p]}}
    X = np.random.default_rng(0).normal(0, 0.4, (4, 5, 3))
    K = np.array([[f[0], 0, c[0]], [0, f[1], c[1]], [0, 0, 1.0]])
    expected = cv2.projectPoints(X.reshape(-1, 3), rvec, -R @ T, K, np.array([*k[:2], *p, k[2]]))[0]
    np.testing.assert_allclose(D.project_fit3d(X, cam).reshape(-1, 2), expected[:, 0], atol=1e-4)


def test_fit3d_loader_reports_available_actions(tmp_path):
    write(tmp_path / "fit3d/extracted/train/s03/rep_ann.json", {"squat": [1, 2]})
    with pytest.raises(ValueError, match="squat"):
        list(D.load_fit3d(tmp_path, ["*curl*"]))
    with pytest.raises(FileNotFoundError):
        list(D.load_fit3d(tmp_path / "x", ["*"]))


def test_athletepose3d_rotation_matches_author_code():
    cam = {"extrinsic_matrix": np.diag([1, -1, -1]).tolist(), "xyz": [0, 0, 0],
           "affine_intrinsics_matrix": [[1000, 0, 960], [0, 1000, 540], [0, 0, 1]]}
    X = np.array([[[0.1, 0.2, 2.0]]])
    np.testing.assert_allclose(D.project_athletepose3d(X, cam, 1920, False)[0, 0], [1010, 640])
    # gendb.py: x' = y, y' = width - x
    np.testing.assert_allclose(D.project_athletepose3d(X, cam, 1920, True)[0, 0], [640, 910])
