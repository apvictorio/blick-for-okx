"""Setup guide pictures (public/tutorial/step-N.webp) from l0ck's okx.com screenshots (1600x927, 24/11/2026).

Each step: cut to the part that matters (readable on a phone), the rest dimmed, what to click outlined in lime, and
anything private (UID, API key, secret key, the QR with them) pixelated past reading. The originals stay OUT of the repo
(the last one shows a real key): pass their folder.

Usage: python3 -I tools/tutorial-shots.py ~/Documentos/Oculos_Inteligentes/okx_tutorial_raw public/tutorial
"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

RAW, OUT = Path(sys.argv[1]), Path(sys.argv[2])
LIME = (188, 255, 47)
SS = 2  # drawn at twice the size, then reduced: smooth outlines

# file, crop box, boxes to outline, boxes to hide (all in screenshot pixels)
STEPS = {
    1: ('1_113206.jpg', (0, 0, 820, 500), [(268, 3, 332, 31)], []),
    2: ('1_113206.jpg', (0, 0, 820, 500), [(160, 422, 447, 472)], []),
    3: ('2_113249.jpg', (1000, 0, 1600, 560), [(1360, 2, 1393, 32), (1181, 422, 1394, 454)], [(1183, 46, 1398, 114)]),
    4: ('3_113323.jpg', (60, 0, 1340, 740), [(672, 564, 920, 606)], []),
    5: ('5_113455.jpg', (676, 12, 1300, 842), [(686, 70, 1290, 108), (1086, 306, 1146, 330), (698, 377, 745, 398), (686, 686, 1290, 722)], []),
    6: ('5_113455.jpg', (300, 10, 1300, 340), [(316, 223, 616, 268)], []),
    7: ('6_113634.jpg', (556, 238, 1036, 686), [(579, 385, 694, 498), (878, 353, 1006, 383)],
        [(582, 389, 691, 495), (704, 414, 1000, 440), (704, 459, 990, 485)]),
}


def hide(im: Image.Image, box) -> None:
    """Pixelated in blocks far bigger than a QR module or a letter, then blurred: nothing left to read or scan."""
    part = im.crop(box)
    w, h = part.size
    small = part.resize((max(1, w // 14), max(1, h // 14)), Image.BILINEAR)
    part = small.resize((w, h), Image.NEAREST).filter(ImageFilter.GaussianBlur(5))
    im.paste(part, box[:2])


def shot(n: int) -> None:
    name, crop, marks, private = STEPS[n]
    im = Image.open(RAW / name).convert('RGB')
    for b in private:
        hide(im, b)
    im = im.crop(crop)
    ox, oy = crop[:2]
    k = max(1.0, 900 / im.width) * SS  # at least 900 px wide in the end
    big = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    rel = [tuple(round(v * k) for v in (b[0] - ox, b[1] - oy, b[2] - ox, b[3] - oy)) for b in marks]
    pad, r = 6 * SS, 10 * SS
    # dim everything but the places to click
    shade = Image.new('L', big.size, 150)
    d = ImageDraw.Draw(shade)
    for x0, y0, x1, y1 in rel:
        d.rounded_rectangle((x0 - pad, y0 - pad, x1 + pad, y1 + pad), r, fill=0)
    big = Image.composite(Image.new('RGB', big.size, (0, 0, 0)), big, shade)
    # a soft lime glow, then the outline
    glow = Image.new('L', big.size, 0)
    g = ImageDraw.Draw(glow)
    for x0, y0, x1, y1 in rel:
        g.rounded_rectangle((x0 - pad, y0 - pad, x1 + pad, y1 + pad), r, outline=255, width=7 * SS)
    glow = glow.filter(ImageFilter.GaussianBlur(5 * SS)).point(lambda v: v * 0.55)
    big = Image.composite(Image.new('RGB', big.size, LIME), big, glow)
    d = ImageDraw.Draw(big)
    for x0, y0, x1, y1 in rel:
        d.rounded_rectangle((x0 - pad, y0 - pad, x1 + pad, y1 + pad), r, outline=LIME, width=3 * SS)
    out = big.resize((big.width // SS, big.height // SS), Image.LANCZOS)
    OUT.mkdir(parents=True, exist_ok=True)
    out.save(OUT / f'step-{n}.webp', quality=88, method=6)
    print(f'step-{n}.webp', out.size)


for n in STEPS:
    shot(n)
