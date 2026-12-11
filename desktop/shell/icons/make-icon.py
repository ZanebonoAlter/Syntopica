#!/usr/bin/env python3
"""从品牌标记生成壳图标 icons/icon.png（512）与 icons/icon.ico（16~256 多尺寸）。

用法（仓库根）：uv run --with pillow desktop/shell/icons/make-icon.py
源图：front/public/brand-mark.png（调色板索引里的洋红 = 透明）。
底色取应用页面的 --color-bg-base（front/app/assets/css/main.css 的 --raw-stone-50，#faf7f2），
描边取 --color-border-medium（rgba(26,26,26,.15)）叠在这个底色上的结果。
"""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[3]
SRC = ROOT / "front/public/brand-mark.png"
OUT = Path(__file__).resolve().parent

SIZE = 1024
PAPER = (250, 247, 242)
BORDER = (216, 214, 210)
RADIUS = 0.22
LOGO_RATIO = 0.70
# 小尺寸（任务栏 16~32px）按原比例缩完只剩一团模糊：留白收窄、去掉描边，把像素让给图形本身。
SMALL = 64
SMALL_LOGO_RATIO = 0.82
ICO_SIZES = (16, 24, 32, 48, 64, 128, 256)


def render(flat: Image.Image, size: int) -> Image.Image:
    stroke = 0 if size <= SMALL else max(2, round(size * 6 / SIZE))
    ratio = SMALL_LOGO_RATIO if size <= SMALL else LOGO_RATIO
    tile = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    inset = stroke + 1
    ImageDraw.Draw(tile).rounded_rectangle(
        (stroke, stroke, size - stroke - 1, size - stroke - 1),
        radius=round(size * RADIUS), fill=PAPER + (255,),
        outline=BORDER + (255,) if stroke else None, width=stroke or 0,
    )
    inner = int((size - 2 * inset) * ratio)
    scale = min(inner / flat.width, inner / flat.height)
    logo = flat.resize((max(1, round(flat.width * scale)), max(1, round(flat.height * scale))), Image.LANCZOS)
    tile.paste(logo, ((size - logo.width) // 2, (size - logo.height) // 2))
    return tile


def main() -> None:
    mark = Image.open(SRC).convert("RGBA")
    # 先把透明处填成纸白再缩放：调色板 PNG 只有二值透明，直接缩会把洋红渗进边缘。
    flat = Image.new("RGB", mark.size, PAPER)
    flat.paste(mark, mask=mark.getchannel("A"))
    bbox = mark.getchannel("A").point(lambda v: 255 if v > 16 else 0).getbbox()
    assert bbox
    flat = flat.crop(bbox)

    render(flat, SIZE).resize((512, 512), Image.LANCZOS).save(OUT / "icon.png", optimize=True)
    frames = [render(flat, n) for n in reversed(ICO_SIZES)]
    # ICO 的基准帧必须是最大的那张，插件只会收录不大于它的尺寸。
    frames[0].save(OUT / "icon.ico", format="ICO", sizes=[(n, n) for n in ICO_SIZES], append_images=frames[1:])
    print("icon.png 512x512, icon.ico", "/".join(str(n) for n in ICO_SIZES))


if __name__ == "__main__":
    main()
