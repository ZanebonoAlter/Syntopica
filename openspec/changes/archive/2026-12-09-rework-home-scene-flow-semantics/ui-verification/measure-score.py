#!/usr/bin/env python3
"""按 ui-design.md「量法」给 measure-blobs-raw.json 离线判分（不依赖浏览器）。

量法（与 ui-design.md Delivery Contract 表后「量法」段一致）：
- 货物像素 = 正常帧与「只隐藏该实例」对照帧的 RGB 欧氏差分 ≥ 10；
- 可见色块 = 窗口内最大四连通簇的宽×高与像素数；
- 达标线：管内载体面积 ≥ 6 且短边 ≥ 2（至少 2×3）；其余面积 ≥ 30 且短边 ≥ 4；
- 颜色归属看核心色 = 簇内饱和度最高的 1/4 像素（至少 1 个）的中位色：
  彩色类要求色相与本类语义色相差 ≤ 40°、彩度 ≥ max(4, 本类语义色彩度 × 0.4)；近无彩类（article）要求彩度 < 16；
- 徽章可见取 DOM 合成帧（badgeNormal / badgeControl），没有则用画布帧；
- 货物可见态下两帧逐像素全等 = 截图时序失误，标「需重拍」，不得记作零簇；
- 相位通过 = 该类该载体在途（非停靠）实例里至少一件达标。
"""
import base64
import io
import json
import math
import sys
from collections import defaultdict, deque

import numpy as np
from PIL import Image

PIPES = {"trunk-tag", "furnace-feed", "trunk-embedding"}
TYPE_KEY = {"candidate-feed": "CandidateFeed"}
HUE_TOL = 40.0
CHROMA_RATIO = 0.4
ACHROMATIC = {"article": 16.0}


def rgb2lab(c):
    f = lambda u: ((u + 0.055) / 1.055) ** 2.4 if u > 0.04045 else u / 12.92
    r, g, b = [f(v / 255) for v in c]
    X = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047
    Y = r * 0.2126 + g * 0.7152 + b * 0.0722
    Z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883
    g2 = lambda t: t ** (1 / 3) if t > 0.008856 else 7.787 * t + 16 / 116
    fx, fy, fz = g2(X), g2(Y), g2(Z)
    return 116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)


def lch(lab):
    L, a, b = lab
    return L, math.hypot(a, b), math.degrees(math.atan2(b, a)) % 360


def hue_dist(a, b):
    x = abs(a - b) % 360
    return min(x, 360 - x)


def decode(b64):
    return np.array(Image.open(io.BytesIO(base64.b64decode(b64))).convert("RGB")).astype(int)


def biggest_cluster(norm, ctrl):
    diff = np.sqrt(((norm - ctrl) ** 2).sum(axis=2))
    mask = diff >= 10
    if not mask.any():
        return None
    seen = np.zeros_like(mask)
    best = []
    for y0, x0 in zip(*np.nonzero(mask)):
        if seen[y0, x0]:
            continue
        queue = deque([(y0, x0)])
        seen[y0, x0] = 1
        comp = []
        while queue:
            y, x = queue.popleft()
            comp.append((y, x))
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                yy, xx = y + dy, x + dx
                if 0 <= yy < mask.shape[0] and 0 <= xx < mask.shape[1] and mask[yy, xx] and not seen[yy, xx]:
                    seen[yy, xx] = 1
                    queue.append((yy, xx))
        if len(comp) > len(best):
            best = comp
    return best


def judge(rec, mode, semantic):
    px = rec["pixels"]
    pair = (px.get("badgeNormal"), px.get("badgeControl")) if mode == "badge" else (px.get("normal"), px.get("control"))
    if mode == "badge" and not (pair[0] and pair[1]):
        pair = (px.get("normal"), px.get("control"))
    if not (pair[0] and pair[1]):
        return {"state": "nopair", "reasons": ["无像素对"]}
    norm, ctrl = decode(pair[0]), decode(pair[1])
    comp = biggest_cluster(norm, ctrl)
    if not comp:
        same = bool((norm == ctrl).all())
        if same and rec.get("visible"):
            how = "被徽章盖住或截图时序失误，以无徽口径为准" if mode == "badge" else "截图时序失误，需重拍"
            return {"state": "zero", "reasons": [f"零簇·两帧全等（货物可见态：{how}）"]}
        return {"state": "zero", "reasons": ["零簇·两帧全等（货物不可见或被整体遮挡）" if same else "零簇·差分均 <10"]}
    cols = np.array([norm[y, x] for y, x in comp])
    chroma = np.array([lch(rgb2lab(tuple(int(v) for v in c)))[1] for c in cols])
    k = max(1, len(comp) // 4)
    core = tuple(int(v) for v in np.median(cols[np.argsort(chroma)[::-1][:k]], axis=0))
    L, C, H = lch(rgb2lab(core))
    typ = rec["type"]
    sL, sC, sH = semantic[TYPE_KEY.get(typ, typ.capitalize())]
    w = max(x for _, x in comp) - min(x for _, x in comp) + 1
    h = max(y for y, _ in comp) - min(y for y, _ in comp) + 1
    amin, smin = (6, 2) if str(rec["id"]) in PIPES else (30, 4)
    size_ok = len(comp) >= amin and min(w, h) >= smin
    reasons = []
    if len(comp) < amin:
        reasons.append("面积不足")
    if min(w, h) < smin:
        reasons.append("短边不足")
    if typ in ACHROMATIC:
        ident_ok = C < ACHROMATIC[typ]
        if not ident_ok:
            reasons.append(f"应为近无彩而核心色彩度 {C:.0f}（{core}）")
    else:
        floor = max(4.0, CHROMA_RATIO * sC)
        ident_ok = hue_dist(H, sH) <= HUE_TOL and C >= floor
        if not ident_ok:
            reasons.append(f"色相族不符（核心色{core} h{H:.0f}° C{C:.0f}，需 h≈{sH:.0f}°±{HUE_TOL:.0f}° 且 C≥{floor:.0f}）")
    return {"state": "ok" if size_ok and ident_ok else "fail", "w": w, "h": h, "px": len(comp),
            "core": core, "reasons": reasons}


def main(path):
    data = json.load(open(path, encoding="utf-8"))
    semantic = {k[8:]: lch(rgb2lab(tuple(int(v[i:i + 2], 16) for i in (1, 3, 5))))
                for k, v in data["metadata"]["conf"]["palette"].items() if k != "semanticStaleMark"}
    table = defaultdict(lambda: defaultdict(list))
    for rec in data["instances"]:
        if rec.get("dock") or not rec["pixels"].get("normal"):
            continue
        for mode in ("badge", "nobadge"):
            table[(rec["type"], str(rec["id"]), rec["hour"], mode)][rec["p"]].append(judge(rec, mode, semantic))
    hours = sorted({k[2] for k in table})
    label = lambda h: "昼" if h == 12 else "夜"
    print("| 类／载体 | " + " | ".join(f"{label(h)}{'有徽' if m == 'badge' else '无徽'}" for h in hours for m in ("badge", "nobadge")) + " | 未达标相位 |")
    print("| --- | " + " | ".join("---:" for _ in hours for _ in range(2)) + " | --- |")
    for typ, idn in sorted({(k[0], k[1]) for k in table}):
        cells, fails = [], []
        for h in hours:
            for mode in ("badge", "nobadge"):
                phases = table[(typ, idn, h, mode)]
                ok = 0
                for p, js in sorted(phases.items()):
                    if any(j["state"] == "ok" for j in js):
                        ok += 1
                        continue
                    seen = []
                    for j in js:
                        for r in j["reasons"]:
                            if r not in seen:
                                seen.append(r)
                    fails.append(f"{label(h)}{'徽' if mode == 'badge' else '无徽'}p{p}：" + "、".join(seen))
                cells.append(f"{ok}/{len(phases)}")
        print(f"| {typ}／{idn} | " + " | ".join(cells) + f" | {'；'.join(fails)} |")


if __name__ == "__main__":
    main(sys.argv[1])
