"""Generate tablet/desktop store assets from the phone screenshots.

Play specs:
  7-inch tablet : 9:16, sides 320-3840   -> 1080x1920
  10-inch tablet: 9:16, sides 1080-7680  -> 1440x2560
  Desktop       : 16:9, sides 1080-7680  -> 1920x1080
Each canvas: blurred cover-fit screenshot background (darkened) with the
sharp screenshot centered on top. Run from the repo root; writes into
store-assets/.
"""
import os
from PIL import Image, ImageEnhance, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_DIR = os.path.join(ROOT, "store-assets")

SHOTS = [
    ("01-protection-center", "kidguard-phone-01-protection-center.png"),
    ("02-blocked-apps", "kidguard-phone-02-blocked-apps.png"),
    ("04-web-filter", "kidguard-phone-04-web-filter.png"),
    ("05-parent-gate", "kidguard-phone-05-parent-gate.png"),
]


def cover(im, w, h):
    scale = max(w / im.width, h / im.height)
    nw, nh = round(im.width * scale), round(im.height * scale)
    im = im.resize((nw, nh), Image.LANCZOS)
    x = (nw - w) // 2
    y = (nh - h) // 2
    return im.crop((x, y, x + w, y + h))


def compose(src_path, w, h, margin_frac):
    im = Image.open(src_path).convert("RGB")
    bg = cover(im, w, h).filter(ImageFilter.GaussianBlur(40))
    bg = ImageEnhance.Brightness(bg).enhance(0.45)
    fh = round(h * (1 - 2 * margin_frac))
    fw = round(fh * im.width / im.height)
    if fw > w * (1 - 2 * margin_frac):
        fw = round(w * (1 - 2 * margin_frac))
        fh = round(fw * im.height / im.width)
    fg = im.resize((fw, fh), Image.LANCZOS)
    bg.paste(fg, ((w - fw) // 2, (h - fh) // 2))
    return bg


JOBS = [
    ("tablet7", 1080, 1920, 0.04),
    ("tablet10", 1440, 2560, 0.04),
    ("desktop", 1920, 1080, 0.06),
]

if __name__ == "__main__":
    for prefix, w, h, margin in JOBS:
        for name, fname in SHOTS:
            out = os.path.join(SRC_DIR, f"kidguard-{prefix}-{name}.png")
            img = compose(os.path.join(SRC_DIR, fname), w, h, margin)
            img.save(out, optimize=True)
            print(out, img.size, os.path.getsize(out) // 1024, "KB")
