"""Everyday Mr UK share image: real product cut-outs standing on a lit 3D stage. (Skywood: tools/compose-skywood.py)
python tools/render-share.py mruk SCALE SAMPLES /abs/out.png   (needs bpy, pillow, numpy)
Then: python tools/compose-newyear.py mruk render.png out.jpg everyday"""
import bpy, sys, math, os, tempfile
import numpy as np
from collections import deque
from PIL import Image, ImageFilter, ImageDraw
from mathutils import Vector
TH, SCALE, SPP, OUT = sys.argv[1], float(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
UK = TH == 'mruk'; TMP = tempfile.mkdtemp(); P = f'apps/web/public/img/products/{TH}/{TH}-'
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; col = sc.collection

def cut(name):
    """Product photo -> tight transparent cut-out (white backgrounds are flood-filled from the edge)."""
    im = Image.open(P + name + '-1.webp').convert('RGBA')
    if im.getchannel('A').getpixel((2, 2)) > 10:
        im = im.crop((12, 12, im.width - 12, im.height - 12))  # some photos have a thin frame line
        rgb = im.convert('RGB'); w, h = rgb.size; k = (255, 0, 255)
        for p in [(x, y) for x in range(0, w, 40) for y in (0, h - 1)] + [(x, y) for y in range(0, h, 40) for x in (0, w - 1)]:
            if rgb.getpixel(p) != k and min(rgb.getpixel(p)) > 225: ImageDraw.floodfill(rgb, p, k, thresh=34)
        a = (np.asarray(rgb) != k).any(2); im.putalpha(Image.fromarray((a * 255).astype('uint8')).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(.8)))
    if name == 'xqb100-1729az':  # leftover white scrap of the old background, bottom right
        a = np.asarray(im).copy(); h, w = a.shape[:2]; q = a[int(h * .6):, int(w * .86):]; q[(q[..., :3].min(2) > 170)] = 0; im = Image.fromarray(a)
    im = im.crop(im.getchannel('A').point(lambda v: 255 if v > 60 else 0).getbbox()); f = os.path.join(TMP, name + '.png'); im.save(f); return f, im.width / im.height

def pbr(c, rough=.4, metal=0., coat=0., emit=0.):
    m = bpy.data.materials.new('m'); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF'].inputs
    b['Base Color'].default_value = (*c, 1); b['Roughness'].default_value = rough; b['Metallic'].default_value = metal; b['Coat Weight'].default_value = coat
    if emit: b['Emission Color'].default_value = (*c, 1); b['Emission Strength'].default_value = emit
    return m
def obj(v, f, m, loc=(0, 0, 0), smooth=False, uv=None):
    me = bpy.data.meshes.new('o'); me.from_pydata(v, [], f); me.materials.append(m)
    if uv: me.uv_layers.new().data.foreach_set('uv', uv)
    if smooth: me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    o = bpy.data.objects.new('o', me); o.location = loc; col.objects.link(o); return o
def product(name, x, y, h, z=0., gain=1.):
    f, r = cut(name); w = h * r; m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); N = nt.nodes.new; L = nt.links.new
    t = N('ShaderNodeTexImage'); t.image = bpy.data.images.load(f); t.extension = 'CLIP'; e = N('ShaderNodeEmission'); e.inputs[1].default_value = gain; tr = N('ShaderNodeBsdfTransparent'); mx = N('ShaderNodeMixShader'); o = N('ShaderNodeOutputMaterial')
    L(t.outputs[0], e.inputs[0]); L(t.outputs[1], mx.inputs[0]); L(tr.outputs[0], mx.inputs[1]); L(e.outputs[0], mx.inputs[2]); L(mx.outputs[0], o.inputs[0])
    obj([(-w / 2, 0, 0), (w / 2, 0, 0), (w / 2, 0, h), (-w / 2, 0, h)], [(0, 1, 2, 3)], m, (x, y, z + .004), uv=[0, 0, 1, 0, 1, 1, 0, 1])
    shadow(x, y - .02, w * .60, .17 + h * .05, z + .003)
def shadow(x, y, rx, ry, z):
    """Soft dark patch where a product touches the ground, so it does not look like it floats."""
    m = bpy.data.materials.new('sh'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); N = nt.nodes.new; L = nt.links.new
    tc = N('ShaderNodeTexCoord'); g = N('ShaderNodeTexGradient'); g.gradient_type = 'SPHERICAL'; mu = N('ShaderNodeMath'); mu.operation = 'MULTIPLY'; mu.inputs[1].default_value = 1.7; mu.use_clamp = True
    d = N('ShaderNodeEmission'); d.inputs[0].default_value = (.002, .004, .02, 1) if UK else (.012, .004, .001, 1); tr = N('ShaderNodeBsdfTransparent'); mx = N('ShaderNodeMixShader'); o = N('ShaderNodeOutputMaterial')
    L(tc.outputs['Object'], g.inputs[0]); L(g.outputs[1], mu.inputs[0]); L(mu.outputs[0], mx.inputs[0]); L(tr.outputs[0], mx.inputs[1]); L(d.outputs[0], mx.inputs[2]); L(mx.outputs[0], o.inputs[0])
    q = obj([(-1, -1, 0), (1, -1, 0), (1, 1, 0), (-1, 1, 0)], [(0, 1, 2, 3)], m, (x, y, z)); q.scale = (rx, ry, 1)
def plinth(x, y, r, h, m, edge):
    n = 128; b = .02; prof = [(r, 0), (r, h - b), (r - b * .3, h - b * .3), (r - b, h), (0, h)]
    v = [(q * math.cos(2 * math.pi * k / n), q * math.sin(2 * math.pi * k / n), z) for q, z in prof for k in range(n)]
    obj(v, [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(4) for k in range(n)], m, (x, y, 0), True)
    ring((x, y, .035), r + .004, .012, edge, flat=True)
def ring(loc, R, r, m, flat=False, n=200, k=16, a0=0, a1=2 * math.pi):
    v = []
    for i in range(n + 1):
        a = a0 + (a1 - a0) * i / n
        for j in range(k):
            b = 2 * math.pi * j / k; q = R + r * math.cos(b); s = r * math.sin(b)
            v.append((q * math.cos(a), q * math.sin(a), s) if flat else (q * math.cos(a), s, q * math.sin(a)))
    obj(v, [(i * k + j, i * k + (j + 1) % k, (i + 1) * k + (j + 1) % k, (i + 1) * k + j) for i in range(n) for j in range(k)], m, loc, True)
def area(loc, e, c, size, to):
    d = bpy.data.lights.new('l', 'AREA'); d.energy = e; d.color = c; d.shape = 'RECTANGLE'; d.size, d.size_y = size
    o = bpy.data.objects.new('l', d); o.location = loc; o.rotation_euler = (Vector(to) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); o.visible_glossy = False; col.objects.link(o)

if UK:
    wall, floor, pl, led = pbr((.006, .022, .17), .55), pbr((.005, .018, .13), .14, coat=1), pbr((.80, .86, 1), .3, coat=.6), pbr((.05, .42, 1), .5, emit=2.2)
    disc = pbr((.014, .105, .55), .5)
else:
    wall, floor, pl, led = pbr((.050, .022, .010), .6), pbr((.030, .013, .006), .14, coat=1), pbr((.50, .27, .11), .3, .4, coat=.5), pbr((1, .27, .03), .5, emit=1.35)
    disc = pbr((.20, .082, .026), .5)
obj([(-30, -12, 0), (30, -12, 0), (30, 3, 0), (-30, 3, 0)], [(0, 1, 2, 3)], floor); obj([(-30, 0, 0), (30, 0, 0), (30, 0, 14), (-30, 0, 14)], [(0, 1, 2, 3)], wall, (0, 2.6, 0))
R = 2.72; n = 200; obj([(R * math.cos(2 * math.pi * k / n), 0, R * math.sin(2 * math.pi * k / n)) for k in range(n)], [tuple(range(n))], disc, (0, 2.5, .72)); ring((0, 2.46, .72), R + .03, .026, led)
if UK:
    plinth(0, .35, .92, .14, pl, led); plinth(1.62, .5, .74, .34, pl, led); plinth(-1.52, .45, .62, .28, pl, led)
    product('uk-f215-30-4dl-wd', 0, .35, 1.66, .14, 1.12); product('uk-55-new', 1.62, .5, 1.04, .34); product('uk-wm-16kg', -1.52, .4, 1.14, .28)
    product('uk-g5500q', -2.27, -.25, .62, 0, 1.1); product('blender-stainless', .80, -.4, .60); product('uk-t22', 2.36, -.2, .60, 0, 1.25)
else:
    plinth(0, .35, .92, .14, pl, led); plinth(1.45, .5, .60, .30, pl, led); plinth(-1.45, .45, .62, .30, pl, led)
    product('sky-50-5bi', 0, .35, 1.86, .14, 1.45); product('sk6031ges', -1.45, .4, 1.22, .30, 1.1); product('xqb100-1729az', 1.45, .45, 1.20, .30, 1.3)
    product('boombox-2', .84, -.42, .44); product('boombox-3', -.76, -.42, .48, 0, 1.2); product('sk2023-s05', 2.42, -.1, .88, 0, 1.35); product('nk-b141', -2.36, -.2, .66, 0, 1.15)
c = (1, 1, 1) if UK else (1, .84, .66)
area((-3.5, -5, 6), 420, c, (4, 2), (0, .4, .6)); area((4, -4, 5), 240, c, (3, 2), (0, .4, .6)); area((0, 1.0, 5.2), 200, (.45, .7, 1) if UK else (1, .7, .4), (6, .6), (0, 2.6, 1.4))
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.08, .12, .3, 1) if UK else (.16, .09, .05, 1)
cd = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', cd); col.objects.link(cam); sc.camera = cam; cd.lens = 62; cam.location = (0, -10.4, 1.65); cam.rotation_euler = (Vector((0, .3, 1.42)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
sc.render.engine = 'CYCLES'; cy = sc.cycles; cy.samples = SPP; cy.use_denoising = True; cy.max_bounces = 6; cy.transparent_max_bounces = 16; cy.sample_clamp_indirect = 5
sc.view_settings.view_transform = 'Standard'; sc.render.resolution_x, sc.render.resolution_y = 1200, 630; sc.render.resolution_percentage = int(SCALE * 100)
sc.render.filepath = OUT; bpy.ops.render.render(write_still=True)
