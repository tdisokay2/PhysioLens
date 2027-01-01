"""RTMPose-M 256x192 viết bằng PyTorch thuần, không cần mmcv/mmdet/mmpose.

Kiến trúc theo MMPose v1.3.2 và MMDetection v3.2.0 (Apache-2.0): CSPNeXt-m, RTMCCHead, SimCC.
Tên module giữ nguyên để nạp checkpoint gốc với strict=True.
"""
import collections

import numpy as np
import torch
import torch.nn.functional as F
from torch import nn


class ConvModule(nn.Module):
    def __init__(self, i, o, k, s=1, groups=1):
        super().__init__()
        self.conv = nn.Conv2d(i, o, k, s, k // 2, groups=groups, bias=False)
        self.bn = nn.BatchNorm2d(o)   # config dùng SyncBN mặc định, eps 1e-5

    def forward(self, x):
        return F.silu(self.bn(self.conv(x)))


class DepthwiseSeparable(nn.Module):
    def __init__(self, i, o, k):
        super().__init__()
        self.depthwise_conv = ConvModule(i, i, k, groups=i)
        self.pointwise_conv = ConvModule(i, o, 1)

    def forward(self, x):
        return self.pointwise_conv(self.depthwise_conv(x))


class CSPNeXtBlock(nn.Module):
    def __init__(self, c, identity):
        super().__init__()
        self.conv1 = ConvModule(c, c, 3)
        self.conv2 = DepthwiseSeparable(c, c, 5)
        self.identity = identity

    def forward(self, x):
        y = self.conv2(self.conv1(x))
        return x + y if self.identity else y


class ChannelAttention(nn.Module):
    def __init__(self, c):
        super().__init__()
        self.fc = nn.Conv2d(c, c, 1)

    def forward(self, x):
        return x * F.hardsigmoid(self.fc(x.mean((2, 3), keepdim=True)))


class CSPLayer(nn.Module):
    def __init__(self, c, n, identity):
        super().__init__()
        m = c // 2
        self.main_conv, self.short_conv = ConvModule(c, m, 1), ConvModule(c, m, 1)
        self.final_conv = ConvModule(2 * m, c, 1)
        self.blocks = nn.Sequential(*[CSPNeXtBlock(m, identity) for _ in range(n)])
        self.attention = ChannelAttention(2 * m)

    def forward(self, x):
        y = torch.cat([self.blocks(self.main_conv(x)), self.short_conv(x)], 1)
        return self.final_conv(self.attention(y))


class SPP(nn.Module):
    def __init__(self, c):
        super().__init__()
        self.conv1, self.conv2 = ConvModule(c, c // 2, 1), ConvModule(c * 2, c, 1)

    def forward(self, x):
        x = self.conv1(x)
        return self.conv2(torch.cat([x] + [F.max_pool2d(x, k, 1, k // 2) for k in (5, 9, 13)], 1))


class Backbone(nn.Module):
    def __init__(self):
        super().__init__()
        self.stem = nn.Sequential(ConvModule(3, 24, 3, 2), ConvModule(24, 24, 3), ConvModule(24, 48, 3))
        for i, (a, b, n) in enumerate([(48, 96, 2), (96, 192, 4), (192, 384, 4), (384, 768, 2)], 1):
            spp = [SPP(b)] if i == 4 else []
            self.add_module(f"stage{i}", nn.Sequential(ConvModule(a, b, 3, 2), *spp, CSPLayer(b, n, i != 4)))

    def forward(self, x):
        return self.stage4(self.stage3(self.stage2(self.stage1(self.stem(x)))))


class ScaleNorm(nn.Module):
    def __init__(self, dim):
        super().__init__()
        self.scale, self.g = dim ** -0.5, nn.Parameter(torch.ones(1))

    def forward(self, x):
        return x / (x.norm(dim=-1, keepdim=True) * self.scale).clamp(min=1e-5) * self.g


class Scale(nn.Module):
    def __init__(self, dim):
        super().__init__()
        self.scale = nn.Parameter(torch.ones(dim))

    def forward(self, x):
        return x * self.scale


class GAU(nn.Module):
    def __init__(self, dim=256, s=128):
        super().__init__()
        self.e, self.s = dim * 2, s
        self.uv = nn.Linear(dim, 2 * self.e + s, bias=False)
        self.o = nn.Linear(self.e, dim, bias=False)
        self.gamma, self.beta = nn.Parameter(torch.zeros(2, s)), nn.Parameter(torch.zeros(2, s))
        self.ln, self.res_scale = ScaleNorm(dim), Scale(dim)

    def forward(self, x):
        u, v, base = F.silu(self.uv(self.ln(x))).split([self.e, self.e, self.s], 2)
        q, k = (base.unsqueeze(2) * self.gamma + self.beta).unbind(2)
        kernel = F.relu(q @ k.transpose(1, 2) / self.s ** 0.5).square()
        return self.res_scale(x) + self.o(u * (kernel @ v))


class Head(nn.Module):
    def __init__(self):
        super().__init__()
        self.final_layer = nn.Conv2d(768, 17, 7, padding=3)
        self.mlp = nn.Sequential(ScaleNorm(48), nn.Linear(48, 256, bias=False))
        self.gau = GAU()
        self.cls_x, self.cls_y = nn.Linear(256, 384, bias=False), nn.Linear(256, 512, bias=False)

    def forward(self, x):
        x = self.gau(self.mlp(self.final_layer(x).flatten(2)))
        return self.cls_x(x), self.cls_y(x)


class RTMPose(nn.Module):
    """Đầu vào (B, 3, 256, 192) đã chuẩn hóa -> keypoint (B, 17, 2) trong ảnh cắt và score (B, 17)."""

    def __init__(self):
        super().__init__()
        self.backbone, self.head = Backbone(), Head()

    def forward(self, x):
        (sx, ix), (sy, iy) = (t.max(-1) for t in self.head(self.backbone(x)))
        return torch.stack([ix, iy], -1).float() / 2, torch.minimum(sx, sy)


def load(path):
    """Nạp checkpoint dạng pickle cũ với weights_only và allowlist, không chạy mã tùy ý."""
    from numpy._core import multiarray
    import _codecs

    def reconstruct(*args):
        return multiarray._reconstruct(*args)
    # Checkpoint ghi tên module của NumPy 1.x; allowlist so khớp theo module và tên hàm.
    reconstruct.__module__, reconstruct.__name__ = "numpy.core.multiarray", "_reconstruct"
    allowed = [reconstruct, np.ndarray, np.dtype, _codecs.encode, collections.OrderedDict]
    allowed += [type(np.dtype(t)) for t in (np.uint8, np.int64, np.float32, np.float64)]
    with torch.serialization.safe_globals(allowed):
        state = torch.load(path, map_location="cpu", weights_only=True)["state_dict"]
    model = RTMPose()
    state = {k: v for k, v in state.items() if not k.startswith("data_preprocessor.")}
    model.load_state_dict(state, strict=True)
    return model.eval()
