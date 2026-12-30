"""Pack the New Year hero for the web: python tools/build-newyear-hero.py DIR
DIR holds the renders: F-{wide,tall}-{before,after}.png (render-newyear.py mruk), sky-{wide,tall}.jpg and speaker.png (compose-skywood-hero.py)."""
import sys, os, tempfile
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
D = sys.argv[1] + '/'; O = 'apps/web/public/img/season/'
def save(im, n, q): im.save(O + n, quality=q, method=6); print(n, im.size, os.path.getsize(O + n) // 1024, 'KB')
for f in ('wide', 'tall'):
    for b, y in (('before', 2026), ('after', 2027)): save(Image.open(D + f'F-{f}-{b}.png').convert('RGB'), f'ny-mruk-{y}-{f}.webp', 84)
    sky = Image.open(D + f'sky-{f}.jpg').convert('RGB')
    if f == 'wide':  # a stray post at the shoreline: cover it with the water and sand beside it
        m = Image.new('L', (76, 116)); ImageDraw.Draw(m).rectangle((9, 9, 66, 106), fill=255); sky.paste(sky.crop((1270, 710, 1346, 826)), (1204, 710), m.filter(ImageFilter.GaussianBlur(4)))
    save(sky, f'ny-skywood-{f}.webp', 82)
# The year as type: baseline at y=560, 500 px font, warm glow around it.
f = TTFont('apps/web/node_modules/@fontsource-variable/fraunces/files/fraunces-latin-opsz-normal.woff2'); f = instancer.instantiateVariableFont(f, {q.axisTag: {'opsz': 144, 'wght': 380}.get(q.axisTag, q.defaultValue) for q in f['fvar'].axes}); f.flavor = None
t = os.path.join(tempfile.mkdtemp(), 'f.ttf'); f.save(t); F = ImageFont.truetype(t, 500)
for y in ('2026', '2027'):
    m = Image.new('L', (1400, 700)); d = ImageDraw.Draw(m); ws = [d.textlength(c, font=F) for c in y]; x = (1400 - sum(ws) - 30) / 2
    for c, w in zip(y, ws): d.text((x, 560), c, font=F, anchor='ls', fill=255); x += w + 10
    a = np.asarray(m) / 255.; g = np.clip((np.arange(700) - 200) / 360, 0, 1)[:, None, None]; col = np.array([255, 237, 200]) * (1 - g) + np.array([245, 154, 66]) * g
    gl = np.asarray(m.filter(ImageFilter.GaussianBlur(26))) / 255. * .55; al = a + gl * (1 - a); k = (a / np.maximum(al, 1e-4))[..., None]
    rgb = np.broadcast_to(col, (700, 1400, 3)) * k + np.array([255, 140, 50]) * (1 - k); save(Image.fromarray(np.dstack([rgb, al * 255]).clip(0, 255).astype('uint8'), 'RGBA'), f'ny-skywood-{y}.webp', 86)
# Speaker with its horizon rim light and shadow on the sand, on a 1000 px wide canvas.
sp = Image.open(D + 'speaker.png'); sp = sp.resize((800, int(800 * sp.height / sp.width)), Image.LANCZOS); h = sp.height; c = Image.new('RGBA', (1000, h + 90)); X, Y = 100, 20
for box, blur, fill in (((X - 10, Y + h - 62, X + 860, Y + h + 34), 26, (6, 2, 1, 205)), ((X + 90, Y + h - 40, X + 800, Y + h + 6), 9, (4, 1, 0, 242))):
    s = Image.new('RGBA', c.size, fill[:3] + (0,)); ImageDraw.Draw(s).ellipse(box, fill=fill); c.alpha_composite(s.filter(ImageFilter.GaussianBlur(blur)))
rim = Image.new('RGBA', sp.size, (255, 156, 74, 255)); rim.putalpha(sp.getchannel('A')); c.alpha_composite(rim, (X, Y - 5)); c.alpha_composite(sp, (X, Y)); save(c, 'ny-skywood-speaker.webp', 86)
