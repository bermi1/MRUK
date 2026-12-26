"""Skywood share images, made from Skywood's own campaign photos (a different concept from Mr UK's product stage).
python tools/compose-skywood.py newyear|everyday out.jpg"""
import sys, os, math, random, tempfile
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
mode, out = sys.argv[1:3]; K = 2; W, H = 1200 * K, 630 * K; LIFE = 'apps/web/public/img/lifestyle/'
def font(size, italic=False, **ax):
    f = TTFont(f"apps/web/node_modules/@fontsource-variable/fraunces/files/fraunces-latin-opsz-{'italic' if italic else 'normal'}.woff2")
    f = instancer.instantiateVariableFont(f, {q.axisTag: ax.get(q.axisTag, q.defaultValue) for q in f['fvar'].axes}); f.flavor = None
    t = os.path.join(tempfile.mkdtemp(), 'f.ttf'); f.save(t); return ImageFont.truetype(t, int(size * K))
def logo(h, white):
    m = Image.open(f"assets/logos/skywood{'-white' if white else ''}.png").convert('RGBA'); m = m.crop(m.getchannel('A').point(lambda v: 255 if v > 20 else 0).getbbox())
    return m.resize((int(m.width * h * K / m.height), h * K), Image.LANCZOS)
def smooth(a, lo, hi): t = np.clip((a - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t)
def arr(m): return np.asarray(m).astype(np.float32) / 255
def pic(a): return Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8))

if mode == 'newyear':
    ph = Image.open(LIFE + 'skywood-beach-wide.webp').convert('RGB')
    cw = 1000; ch = cw * 630 / 1200; cx = 772; y0 = 566 - ch * .90
    a = arr(ph.crop((int(cx - cw / 2), int(y0), int(cx + cw / 2), int(y0 + ch))).resize((W, H), Image.LANCZOS))
    hz = (385 - y0) / ch; sand = (497 - y0) / ch                         # horizon and shoreline, as a share of the height
    y, x = np.mgrid[0:H, 0:W].astype(np.float32); y /= H; x /= W; L = a.mean(2)
    # Clear the small speaker of the photo with the beach next to it; the sharp studio photo of the same model goes there.
    lo, hi, fe = int(.355 * W), int(.66 * W), int(.02 * W); pw = hi - lo; k = np.minimum(np.clip((np.arange(pw)) / fe, 0, 1), np.clip((pw - np.arange(pw)) / fe, 0, 1))[None, :, None]
    a[:, lo:hi] = a[:, lo:hi] * (1 - k) + a[:, lo - pw:lo][:, ::-1] * k if lo >= pw else a[:, lo:hi] * (1 - k) + a[:, hi:hi + pw] * k; L = a.mean(2)
    # Dusk: the daylight photo is re-lit as a deep bronze evening with the last light on the horizon.
    top, mid, glow = np.array([.030, .014, .012]), np.array([.20, .070, .030]), np.array([1., .50, .17])
    t = np.clip(y / hz, 0, 1)[..., None]; sky = top * (1 - t) + mid * t + glow * (t ** 7) * .85 * np.exp(-((x - .5) / .42) ** 2)[..., None]
    sky *= .82 + .36 * smooth(L, .72, .95)[..., None]
    sea = (np.array([.16, .062, .030]) + glow * .75 * np.exp(-((x - .5) / .20) ** 2)[..., None]) * np.clip(L * 1.9 - .72, .25, 1.4)[..., None]
    lum = np.clip((L - .45) * 1.9, 0, 1.2)[..., None]; dry = np.array([.52, .265, .125]) * lum * (.42 + .75 * np.exp(-(((x - .5) / .30) ** 2 + ((y - sand) / .22) ** 2)))[..., None]
    s1 = smooth(y, hz - .004, hz + .004)[..., None]; s2 = smooth(y, sand - .02, sand + .02)[..., None]
    base = sky * (1 - s1) + (sea * (1 - s2) + dry * s2) * s1
    # Fireworks, drawn as light: thin trails that fade towards the centre and fall a little.
    rnd = random.Random(4); fw = Image.new('RGB', (W, H)); d = ImageDraw.Draw(fw)
    for bx, by, r, c in [(.13, .27, 215, (255, 190, 96)), (.87, .24, 235, (255, 176, 80)), (.235, .12, 105, (255, 120, 60)), (.765, .11, 100, (255, 214, 150)), (.02, .55, 110, (255, 130, 62)), (.985, .56, 120, (255, 214, 150))]:
        for i in range(150):
            an = i * 2.39996; rad = r * K * math.sqrt((i + .5) / 150) * rnd.uniform(.9, 1.08); px = None; st = .25 + .3 * rnd.random()
            for j in range(26):
                u = st + (1 - st) * j / 25; q = (bx * W + math.cos(an) * rad * u, by * H + math.sin(an) * rad * u + .16 * r * K * u ** 2.6)
                if px: d.line([px, q], fill=tuple(int(v * (.12 + .88 * (j / 25) ** 1.6)) for v in c), width=2 if j < 19 else 3)
                px = q
            d.ellipse([px[0] - 3, px[1] - 3, px[0] + 3, px[1] + 3], fill=(255, 236, 206))
    f = arr(fw) + arr(fw.filter(ImageFilter.GaussianBlur(9 * K))) * .9 + arr(fw.filter(ImageFilter.GaussianBlur(34 * K))) * 1.1
    base = 1 - (1 - np.clip(base, 0, 1)) * (1 - np.clip(f * (1 - s1), 0, 1))
    # Reflection of the fireworks in the sea.
    hp = int(hz * H); n = H - hp; ref = np.zeros_like(f); src = f[max(0, hp - n * 3):hp][::-1]; src[-2:] = 0; idx = np.minimum(np.arange(n) * 3, len(src) - 1); ref[hp:] = src[idx]; base = 1 - (1 - np.clip(base, 0, 1)) * (1 - np.clip(ref * s1 * (1 - s2) * np.clip(1 - (y[..., None] - hz) / (sand - hz), 0, 1) * .6, 0, 1))
    # 2027 rises from the sea behind the speaker.
    F = font(292, opsz=144, wght=380); lay = Image.new('L', (W, H)); d = ImageDraw.Draw(lay); bb = d.textbbox((0, 0), '2027', font=F); track = 6 * K
    ws = [d.textlength(c, font=F) for c in '2027']; px = (W - sum(ws) - track * 3) / 2
    for c, w in zip('2027', ws): d.text((px, hp + 22 * K), c, font=F, anchor='ls', fill=255); px += w + track
    m = arr(lay); ys = np.nonzero(m.max(1))[0]; g = np.clip((y * H - ys[0]) / (hp - ys[0]), 0, 1)[..., None]
    gold = np.array([1., .93, .78]) * (1 - g) + np.array([.98, .62, .27]) * g; m = (m * (1 - smooth(y, hz - .001, hz + .001)))[..., None]
    gl = arr(lay.filter(ImageFilter.GaussianBlur(26 * K)))[..., None] * (1 - s1); base = base * (1 - gl * .45) + np.array([.55, .22, .07]) * gl * .28
    base = base * (1 - m) + gold * m
    mir = np.zeros_like(m); q = m[max(0, hp - n * 4):hp][::-1].copy(); q[-2:] = 0; idx = np.minimum(np.arange(n) * 4, len(q) - 1); wob = (np.sin(np.arange(n) / 5.) * 5 * K * np.linspace(.2, 1, n)).astype(int)
    for i in range(n): mir[hp + i] = np.roll(q[idx[i]], wob[i], 0)
    base += mir * np.array([1., .55, .2]) * s1 * (1 - s2) * .42
    im = pic(base).convert('RGBA'); bx = Image.open('apps/web/public/img/products/skywood/skywood-boombox-2-1.webp').convert('RGB').crop((10, 10, 1262, 10**4)); bx = bx.crop((0, 0, bx.width, Image.open('apps/web/public/img/products/skywood/skywood-boombox-2-1.webp').height - 22))
    key = (255, 0, 255); fl = bx.copy()
    for q in [(v, u) for v in range(0, fl.width, 40) for u in (0, fl.height - 1)] + [(v, u) for u in range(0, fl.height, 40) for v in (0, fl.width - 1)]:
        if fl.getpixel(q) != key and min(fl.getpixel(q)) > 225: ImageDraw.floodfill(fl, q, key, thresh=40)
    al = Image.fromarray(((np.asarray(fl) != key).any(2) * 255).astype('uint8')).filter(ImageFilter.MinFilter(5)).filter(ImageFilter.GaussianBlur(1)); bb = al.point(lambda v: 255 if v > 90 else 0).getbbox(); bx, al = bx.crop(bb), al.crop(bb)
    sw = 356 * K; sz = (sw, int(sw * bx.height / bx.width)); bx, al = bx.resize(sz, Image.LANCZOS), al.resize(sz, Image.LANCZOS)
    v = arr(bx) ** 1.12 * np.array([1.02, .74, .58]); sh = np.linspace(1.06, .62, sz[1])[:, None, None]; bx = pic(v * sh).convert('RGBA'); bx.putalpha(al)
    X, B = (W - sw) // 2, 566 * K; sd = Image.new('L', (W, H)); ImageDraw.Draw(sd).ellipse([X - 14 * K, B - 30 * K, X + sw + 34 * K, B + 15 * K], fill=235); im.paste((8, 3, 1), (0, 0), sd.filter(ImageFilter.GaussianBlur(10 * K))); im.alpha_composite(bx, (X, B - sz[1]))
    lg = logo(40, True); im.alpha_composite(lg, ((W - lg.width) // 2, 24 * K)); d = ImageDraw.Draw(im)
    d.text((W // 2, 100 * K), 'Heri ya Mwaka Mpya', font=font(46, italic=True, opsz=80, wght=480), anchor='mm', fill=(255, 240, 216, 255)); d.text((W // 2, 596 * K), 'Nunua mtandaoni  ·  www.skywood.co.tz', font=font(23, opsz=20, wght=560), anchor='mm', fill=(255, 226, 184, 255))
else:
    im = Image.new('RGBA', (W, H), (246, 239, 228, 255)); d = ImageDraw.Draw(im)
    def panel(src, box, focus, zoom):
        """Photo in a tall frame with an arched top; focus = the point of the photo kept in the middle."""
        x0, y0, x1, y1 = [int(v * K) for v in box]; w, h = x1 - x0, y1 - y0; p = Image.open(LIFE + src).convert('RGB'); s = max(w / p.width, h / p.height) * zoom
        p = p.resize((int(p.width * s) + 1, int(p.height * s) + 1), Image.LANCZOS); l = min(max(0, int(p.width * focus[0] - w / 2)), p.width - w); t = min(max(0, int(p.height * focus[1] - h / 2)), p.height - h)
        m = Image.new('L', (w * 2, h * 2)); q = ImageDraw.Draw(m); q.rounded_rectangle([0, 0, w * 2 - 1, h * 2 + w * 2], radius=w, fill=255); im.paste(p.crop((l, t, l + w, t + h)), (x0, y0), m.resize((w, h), Image.LANCZOS))
    panel('sky-life-dispenser.webp', (478, 40, 798, 630), (.56, .5), 1.0)
    panel('skywood-pool.webp', (818, 150, 1168, 630), (.80, .5), 1.0)
    lg = logo(66, False); im.alpha_composite(lg, (56 * K, 74 * K))
    d.text((52 * K, 330 * K), 'Beyond', font=font(112, opsz=144, wght=430), anchor='ls', fill=(43, 27, 16, 255)); d.text((52 * K, 442 * K), 'Limits', font=font(112, italic=True, opsz=144, wght=430), anchor='ls', fill=(168, 104, 44, 255))
    F = font(25, opsz=20, wght=600); t = 'Buy online'; w = d.textlength(t, font=F); d.rounded_rectangle([56 * K, 492 * K, 56 * K + w + 52 * K, 542 * K], radius=25 * K, fill=(43, 27, 16, 255)); d.text((82 * K, 517 * K), t, font=F, anchor='lm', fill=(246, 226, 196, 255))
    d.text((56 * K, 578 * K), 'www.skywood.co.tz', font=font(25, opsz=20, wght=480), anchor='ls', fill=(43, 27, 16, 255))
im.convert('RGB').resize((1200, 630), Image.LANCZOS).save(out, quality=88, optimize=True, progressive=True, subsampling=0); print(out, os.path.getsize(out) // 1024, 'KB')
