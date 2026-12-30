"""Skywood New Year hero plates, text-free: the beach at dusk and the boombox cut-out. The page draws the year sinking and rising, and the fireworks.
python tools/compose-skywood-hero.py wide|tall|speaker out.(jpg|png)"""
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
mode, out = sys.argv[1:3]; IMG = 'apps/web/public/img/'
def smooth(a, lo, hi): t = np.clip((a - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t)
if mode == 'speaker':
    bx = Image.open(IMG + 'products/skywood/skywood-boombox-2-1.webp').convert('RGB'); bx = bx.crop((10, 10, min(1262, bx.width), bx.height - 22)); key = (255, 0, 255); fl = bx.copy()
    for q in [(v, u) for v in range(0, fl.width, 40) for u in (0, fl.height - 1)] + [(v, u) for u in range(0, fl.height, 40) for v in (0, fl.width - 1)]:
        if fl.getpixel(q) != key and min(fl.getpixel(q)) > 225: ImageDraw.floodfill(fl, q, key, thresh=40)
    for q in [(int(fl.width * u), int(fl.height * v)) for u in (.42, .47, .52) for v in (.24, .27, .30)]:  # see through the handle
        if fl.getpixel(q) != key and min(fl.getpixel(q)) > 225: ImageDraw.floodfill(fl, q, key, thresh=40)
    al = Image.fromarray(((np.asarray(fl) != key).any(2) * 255).astype('uint8')).filter(ImageFilter.MinFilter(5)).filter(ImageFilter.GaussianBlur(1)); bb = al.point(lambda v: 255 if v > 90 else 0).getbbox(); bx, al = bx.crop(bb), al.crop(bb)
    v = (np.asarray(bx) / 255.) ** 1.12 * np.array([1.02, .74, .58]); v = v * .8 + v.mean(2, keepdims=True) * .2; v = v * np.linspace(1.05, .46, bx.height)[:, None, None]
    bx = Image.fromarray((np.clip(v, 0, 1) * 255).astype('uint8')).convert('RGBA'); bx.putalpha(al); bx.resize((900, int(900 * bx.height / bx.width)), Image.LANCZOS).save(out); sys.exit()
W, H, hz, sand = (2000, 1000, .62, .80) if mode == 'wide' else (1080, 2100, .69, .80)
a = np.asarray(Image.open(IMG + 'lifestyle/skywood-beach-wide.webp').convert('RGB')).astype(np.float32) / 255
# The photo's small speaker is covered with the beach beside it.
lo, hi, fe = 602, 932, 25; pw = hi - lo; r = np.arange(pw); k = np.minimum(np.clip(r / fe, 0, 1), np.clip((pw - r) / fe, 0, 1))[None, :, None]; a = a.copy(); a[:, lo:hi] = a[:, lo:hi] * (1 - k) + a[:, lo - pw:lo][:, ::-1] * k
ch = 112 / (sand - hz); cw = ch * W / H; y0 = 385 - hz * ch; pad = max(0, int(-y0) + 2); a = np.pad(a, ((pad, 60), (0, 0), (0, 0)), 'reflect'); y0 += pad
ph = Image.fromarray((a * 255).astype('uint8')); a = np.asarray(ph.resize((W, H), Image.LANCZOS, box=(772 - cw / 2, y0, 772 + cw / 2, min(y0 + ch, ph.height)))).astype(np.float32) / 255
y, x = np.mgrid[0:H, 0:W].astype(np.float32); y /= H; x /= W; L = a.mean(2); sp = 1 if mode == 'wide' else 1.5; c = .64 if mode == 'wide' else .5  # c: where the year stands
top, mid, glow = np.array([.030, .014, .012]), np.array([.20, .070, .030]), np.array([1., .50, .17]); t = np.clip(y / hz, 0, 1)[..., None]
sky = top * (1 - t) + mid * t ** 1.4 + glow * (t ** 8) * .8 * np.exp(-((x - c) / (.40 * sp)) ** 2)[..., None]; sky *= .82 + .36 * smooth(L, .72, .95)[..., None] * smooth(y, .05, .3)[..., None]
sea = (np.array([.16, .062, .030]) + glow * .75 * np.exp(-((x - c) / (.20 * sp)) ** 2)[..., None]) * np.clip(L * 1.9 - .72, .25, 1.4)[..., None]
dry = np.array([.52, .265, .125]) * np.clip((L - .45) * 1.9, 0, 1.2)[..., None] * (.34 + .75 * np.exp(-(((x - c) / (.30 * sp)) ** 2 + ((y - sand) / .22) ** 2)))[..., None]
s1 = smooth(y, hz - .003, hz + .003)[..., None]; s2 = smooth(y, sand - .02, sand + .02)[..., None]; o = sky * (1 - s1) + (sea * (1 - s2) + dry * s2) * s1
o = np.clip(o * 255 + np.random.default_rng(1).normal(0, .8, o.shape), 0, 255)  # a little grain: no banding in the night sky
Image.fromarray(o.astype('uint8')).save(out, quality=92)
