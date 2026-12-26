"""Finish the New Year share images: python tools/compose-newyear.py mruk|skywood render.png out.jpg [everyday]
Adds glow, vignette, the shop's logo and the greeting. Output 1200x630 JPEG (small enough for WhatsApp)."""
import sys, os, tempfile
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
th, src, out = sys.argv[1:4]; DAY = 'everyday' in sys.argv  # everyday = product image with the slogan
UK = th == 'mruk'; W, H, K = 1200, 630, 2
im = Image.open(src).convert('RGB').resize((W * K, H * K), Image.LANCZOS); a = np.asarray(im).astype(np.float32) / 255
hi = np.clip(a - .55, 0, 1) * (a.max(2, keepdims=True) > .6)
for r, g in ((6, .5), (22, .55), (70, .6)):
    b = Image.fromarray((np.clip(hi, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r * K)); b = np.asarray(b).astype(np.float32) / 255
    a = 1 - (1 - a) * (1 - np.clip(b * g * (np.array([.45, .75, 1.2]) if UK else np.array([1.25, .62, .22])) * (.45 if DAY else 1), 0, 1))
y, x = np.mgrid[0:H * K, 0:W * K]; d = np.hypot((x / (W * K) - .5) / .72, (y / (H * K) - .5) / .8); a *= np.clip(1.12 - .55 * d[..., None] ** 2, 0, 1)
im = Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8))
FD = 'apps/web/node_modules/@fontsource-variable/'
def font(p, size, **ax):
    f = TTFont(FD + p); f = instancer.instantiateVariableFont(f, {q.axisTag: ax.get(q.axisTag, q.defaultValue) for q in f['fvar'].axes}); f.flavor = None
    t = os.path.join(tempfile.mkdtemp(), 'f.ttf'); f.save(t); return ImageFont.truetype(t, int(size * K))
F = font('archivo/files/archivo-latin-wdth-normal.woff2', 66, wdth=100, wght=720) if UK else font('fraunces/files/fraunces-latin-opsz-normal.woff2', 70, opsz=48, wght=600)
logo = Image.open('assets/logos/' + ('mruk.png' if UK else 'skywood-white.png')).convert('RGBA'); logo = logo.crop(logo.getchannel('A').point(lambda v: 255 if v > 20 else 0).getbbox())
lh = 74 if UK else 50; logo = logo.resize((int(logo.width * lh * K / logo.height), lh * K), Image.LANCZOS)
ly = 30 if UK else 40; ty = 172; text = 'Heri ya Mwaka Mpya'
if DAY: ly = 22; text = 'Home of the best quality' if UK else 'Beyond Limits'; F = F.font_variant(size=int((46 if UK else 62) * K)); ty = 128 if UK else 144
layer = Image.new('RGBA', im.size); dr = ImageDraw.Draw(layer); dr.text((W * K // 2, ty * K), text, font=F, anchor='mm', fill=(255, 255, 255, 255) if UK else (255, 238, 214, 255))
sh = Image.new('RGBA', im.size, (0, 0, 0, 0)); sh.putalpha(layer.getchannel('A').filter(ImageFilter.GaussianBlur(14 * K)).point(lambda v: int(v * .75)))
im = im.convert('RGBA'); im.alpha_composite(sh); im.alpha_composite(logo, ((W * K - logo.width) // 2, ly * K)); im.alpha_composite(layer)
if UK:  # where to buy
    G = F.font_variant(size=int(25 * K)); d = ImageDraw.Draw(im); t = 'Buy online  ·  www.mruk.co.tz' if DAY else 'Nunua mtandaoni  ·  www.mruk.co.tz'; w = d.textlength(t, font=G); cy = (188 if DAY else 588) * K
    d.rounded_rectangle([(W * K - w) / 2 - 24 * K, cy - 23 * K, (W * K + w) / 2 + 24 * K, cy + 23 * K], radius=23 * K, fill=(255, 255, 255, 255)); d.text((W * K / 2, cy), t, font=G, anchor='mm', fill=(18, 22, 74, 255))
im = im.convert('RGB').resize((W, H), Image.LANCZOS)
im.save(out, quality=88, optimize=True, progressive=True, subsampling=0); print(out, os.path.getsize(out) // 1024, 'KB')
