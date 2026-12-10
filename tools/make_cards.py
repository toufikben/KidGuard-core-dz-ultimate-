"""Generate title/end cards (720x1280 PNG) for the story promo clips.

Arabic text is reshaped (arabic_reshaper + python-bidi) and rendered with
Noto Naskh Arabic when available. Run on the CI runner; outputs to the
story-videos directory given as argv[1].
"""
import os
import sys

import arabic_reshaper
from bidi.algorithm import get_display
from PIL import Image, ImageDraw, ImageFont

OUT = sys.argv[1] if len(sys.argv) > 1 else 'story-videos'
os.makedirs(OUT, exist_ok=True)
W, H = 720, 1280
BG_TOP = (8, 20, 38)
BG_BOT = (11, 32, 56)
ACCENT = (52, 168, 92)
WHITE = (240, 244, 248)
SUB = (170, 190, 210)


def font(size):
    for path in (
        '/usr/share/fonts/truetype/noto/NotoNaskhArabic-Bold.ttf',
        '/usr/share/fonts/truetype/noto/NotoNaskhArabic-Regular.ttf',
        '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
        '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    ):
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size)
            except Exception:
                continue
    return ImageFont.load_default()


def ar(text):
    # Reshape only (presentation forms, visual order). Applying bidi on top
    # reverses the string a second time (verified mirrored on cards).
    # PIL's default (BASIC) layout renders presentation forms left-to-right.
    return arabic_reshaper.reshape(text)


def gradient():
    img = Image.new('RGB', (W, H))
    d = ImageDraw.Draw(img)
    for y in range(H):
        t = y / H
        c = tuple(int(BG_TOP[i] + (BG_BOT[i] - BG_TOP[i]) * t) for i in range(3))
        d.line([(0, y), (W, y)], fill=c)
    return img


def centered(draw, y, text, fnt, fill):
    w = draw.textlength(text, font=fnt)
    draw.text(((W - w) / 2, y), text, font=fnt, fill=fill)
    return y + fnt.size


STORIES = {
    's1-first-phone': ('أول يوم هاتف', 'إعداد في دقائق وحماية من أول لحظة'),
    's2-bedtime': ('وقت النوم', 'جدول يحجب كل شيء في موعد النوم'),
    's3-extra-time': ('طلب وقت إضافي', 'الطفل يطلب… والوالد يوافق بأمان'),
    's4-safe-zone': ('المنطقة الآمنة', 'تنبيه فوري عند الخروج من منطقة الأمان'),
    's5-safe-browsing': ('تصفّح آمن', 'فلترة مواقع محلية على الجهاز فقط'),
    's6-parent-tour': ('لوحة الوالد', 'كل الحماية في مكان واحد'),
}


def shield(draw, cx, cy, s):
    # simple shield outline with a check
    pts = [(cx - s, cy - s), (cx + s, cy - s), (cx + s, cy + s * 0.2),
           (cx, cy + s * 1.15), (cx - s, cy + s * 0.2)]
    draw.polygon(pts, outline=ACCENT, width=7)
    draw.line([(cx - s * 0.45, cy - s * 0.05), (cx - s * 0.1, cy + s * 0.35),
               (cx + s * 0.5, cy - s * 0.4)], fill=ACCENT, width=8)


for key, (title, sub) in STORIES.items():
    img = gradient()
    d = ImageDraw.Draw(img)
    shield(d, W // 2, 300, 72)
    y = 520
    y = centered(d, y, 'KidGuard', font(54), WHITE) + 30
    y = centered(d, y, ar(title), font(64), WHITE) + 36
    centered(d, y, ar(sub), font(34), SUB)
    img.save(os.path.join(OUT, f'card-{key}.png'))
    print('card', key)

# shared end card
img = gradient()
d = ImageDraw.Draw(img)
shield(d, W // 2, 330, 80)
y = 560
y = centered(d, y, 'KidGuard', font(60), WHITE) + 34
y = centered(d, y, ar('حماية أسرية محلية — بلا خادم ولا تجسس'), font(36), SUB) + 26
centered(d, y, ar('إشعار ظاهر دائماً • موافقة واضحة • تحكم كامل للوالد'), font(28), SUB)
img.save(os.path.join(OUT, 'card-end.png'))
print('card end')
