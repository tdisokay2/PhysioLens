"""Thứ tự khớp dùng chung cho mọi model và dataset.

Mọi mảng keypoint có 6 khớp: vai, khuỷu, cổ tay trái rồi vai, khuỷu, cổ tay phải
(trái/phải theo giải phẫu của người trong hình).
"""
NAMES = ("l_shoulder", "l_elbow", "l_wrist", "r_shoulder", "r_elbow", "r_wrist")
ARMS = {"left": (0, 1, 2), "right": (3, 4, 5)}

COCO = (5, 7, 9, 6, 8, 10)
BLAZEPOSE = (11, 13, 15, 12, 14, 16)
H36M = (11, 12, 13, 14, 15, 16)      # Fit3D (17 khớp đầu) và AthletePose3D *_h36m.npy
H36M_HIPS = (1, 4)
