"""Turn the Blender passes (tools/render-christmas.py) into the site's WebP files.
  python tools/compose-christmas.py PASSES_DIR   (hat-*[-shade|-plain], tree-*, garland-*, lights and *-glow PNGs)"""
import sys, os, numpy as np
from PIL import Image, ImageFilter
D, OUT, BR = sys.argv[1], 'apps/web/public/img/season', 'apps/web/public/brand'
rd = lambda n: Image.open(f'{D}/{n}.png').convert('RGBA')
FIT = {'mruk': (-50, -265, 540, 370), 'skywood': (-32, -88, 120, 83)}
OUTW = {'mruk': 354, 'skywood': 304}
for b, (x0, y0, x1, y1) in FIT.items():
    hat = rd(f'hat-{b}'); q = hat.width / (x1 - x0)
    lum = lambda n: np.asarray(rd(n).convert('L'), float)
    sh = np.clip((1 - lum(f'hat-{b}-shade') / np.maximum(lum(f'hat-{b}-plain'), 1) - .1) * 1.3, 0, .85)
    logo = Image.open(f'{BR}/{b}.png').convert('RGBA').getchannel('A'); full = Image.new('L', (x1 - x0, y1 - y0)); full.paste(logo, (-x0, -y0))
    a = sh * np.asarray(full.resize(hat.size, 1), float)  # contact shadow, on the logo only
    base = Image.merge('RGBA', [Image.new('L', hat.size, v) for v in (4, 6, 24)] + [Image.fromarray(a.astype('uint8'))])
    base.alpha_composite(hat); w = OUTW[b]; base = base.resize((w, round(w * hat.height / hat.width)), 1); base.save(f'{OUT}/hat-{b}.webp', quality=88, method=6)
W = {'tree-mruk': 640, 'tree-skywood': 640, 'garland-mruk': 1280, 'garland-skywood': 1280, 'lights': 1600, 'drape': 1600}
for n, w in W.items():
    im = rd(n); bb = im.getbbox(); box = bb if n.startswith('tree') else (0, max(0, bb[1]), im.width, min(im.height, bb[3] + (60 if n in ('lights', 'drape') else 0)))
    c = im.crop(box); h = round(w * c.height / c.width); c.resize((w, h), 1).save(f'{OUT}/{n}.webp', quality=60 if n in ('lights', 'drape') else 84, method=6); print(n, w, h)
    for g in ('glow', 'glow0', 'glow1'):  # tree and garland glow is the same for both brands
        n2 = n.split('-')[0]
        if not os.path.exists(f'{D}/{n2}-{g}.png') or n.endswith('-skywood'): continue
        p = np.asarray(rd(f'{n2}-{g}'), float) / 255; p = p[..., :3] * p[..., 3:]; W3 = p.shape[1]
        p = np.concatenate([p, p, p], 1) if not n.startswith('tree') else p  # tiles wrap
        acc = 0
        for rad, k in (((3, .5), (9, .75), (28, 1.3)) if n in ('lights', 'drape') else ((5, 1.0), (14, 1.9), (44, 3.2))):
            acc = acc + k * np.stack([np.asarray(Image.fromarray(p[..., i].astype('float32')).filter(ImageFilter.GaussianBlur(rad)) if False else Image.fromarray((np.clip(p[..., i], 0, 1) * 255).astype('uint8')).filter(ImageFilter.GaussianBlur(rad)), float) / 255 for i in range(3)], -1)
        if not n.startswith('tree'): acc = acc[:, W3:2 * W3]
        if n in ('lights', 'drape'): acc = acc.max(-1, keepdims=True) * np.array([1, .62, .16])  # warm gold halo
        al = np.clip(acc.max(-1), 0, 1); rgb = acc / np.maximum(acc.max(-1, keepdims=True), 1e-3)
        o = Image.fromarray((np.dstack([np.clip(rgb, 0, 1), al * .95]) * 255).astype('uint8'), 'RGBA').crop(box); o.resize((w // 2, h // 2), 1).save(f'{OUT}/{n2}-{g}.webp', quality=70, method=6)
