"""New Year share images: a 3D "2027" whose zero is a product (Mr UK: gas burner, Skywood: speaker).
pip install bpy fonttools brotli pillow (Python 3.13), then:
  python tools/render-newyear.py mruk|skywood SCALE SAMPLES /abs/out.png
Add `wide` or `tall` for the text-free home page hero : no fireworks (the page draws them live);
`before` = the closing year, 2026 with the burner not yet lit.
tools/compose-newyear.py adds the glow, logo and headline and writes the 1200x630 JPEGs."""
import bpy, sys, math, random, os, tempfile
from mathutils import Vector, Matrix, Euler
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
TH, SCALE, SPP, OUT = sys.argv[1], float(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
FRAME = sys.argv[5] if len(sys.argv) > 5 else ''; BEFORE = 'before' in sys.argv; UK = TH == 'mruk'; rnd = random.Random(11 if UK else 5)
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; col = sc.collection
FD = 'apps/web/node_modules/@fontsource-variable/'

def mat(name, c, rough=.3, metal=0., emit=0., coat=0., alpha=1.):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF'].inputs
    b['Base Color'].default_value = (*c, 1); b['Roughness'].default_value = rough; b['Metallic'].default_value = metal
    b['Coat Weight'].default_value = coat; b['Alpha'].default_value = alpha
    if emit: b['Emission Color'].default_value = (*c, 1); b['Emission Strength'].default_value = emit
    return m
def add(me, m, M=Matrix(), smooth=True):
    if m: me.materials.clear(); me.materials.append(m)
    if smooth: me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    o = bpy.data.objects.new(me.name, me); o.matrix_world = M; col.objects.link(o); return o
def mesh(v, f, name='m'):
    me = bpy.data.meshes.new(name); me.from_pydata(v, [], f); return me
def lathe(prof, n=160):
    """Revolve (radius, depth) around the axis that faces the camera (-Y = towards camera)."""
    v = [(r * math.cos(2 * math.pi * k / n), -d, r * math.sin(2 * math.pi * k / n)) for r, d in prof for k in range(n)]
    f = [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(len(prof) - 1) for k in range(n)]
    return mesh(v, f)
def torus(R, r, d=0., flat=1.):
    return lathe([(R + r * math.cos(a), d + r * flat * math.sin(a)) for a in [2 * math.pi * i / 32 for i in range(33)]])
def tube(pts, rad, n=6):
    V, F, N = [], [], len(pts); pts = [Vector(p) for p in pts]
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, N - 1)] - pts[max(i - 1, 0)]).normalized(); a = t.cross(Vector((.01, 1, .02))).normalized(); b = a.cross(t); r = rad(i / (N - 1))
        V += [p + a * math.cos(2 * math.pi * k / n) * r + b * math.sin(2 * math.pi * k / n) * r for k in range(n)]
    F = [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(N - 1) for k in range(n)]
    return V, F

# Digits ------------------------------------------------------------------------------------------
src, axes = (FD + 'archivo/files/archivo-latin-wdth-normal.woff2', dict(wdth=112, wght=860)) if UK else (FD + 'fraunces/files/fraunces-latin-opsz-normal.woff2', dict(opsz=60, wght=760))
f = TTFont(src); axes = {a.axisTag: max(a.minValue, min(a.maxValue, axes[a.axisTag])) for a in f['fvar'].axes if a.axisTag in axes}
f = instancer.instantiateVariableFont(f, {a.axisTag: axes.get(a.axisTag, a.defaultValue) for a in f['fvar'].axes}); f.flavor = None
ttf = os.path.join(tempfile.mkdtemp(), 'd.ttf'); f.save(ttf); font = bpy.data.fonts.load(ttf)
FACE = mat('face', (.90, .93, 1.), .13, 0, coat=1) if UK else mat('face', (1, .66, .30), .3, 1)
SIDE = mat('side', (.012, .05, .42), .16, .55, coat=1) if UK else mat('side', (.70, .36, .11), .24, 1)
H = 2.0
def digit(ch, cx):
    cu = bpy.data.curves.new(ch, 'FONT'); cu.body = ch; cu.font = font; cu.size = 1; cu.extrude = .13; cu.bevel_depth = .024; cu.bevel_resolution = 5; cu.resolution_u = 24
    o = bpy.data.objects.new(ch, cu); col.objects.link(o); dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(o.evaluated_get(dg)); bpy.data.objects.remove(o)
    xs = [v.co.x for v in me.vertices]; ys = [v.co.y for v in me.vertices]; s = H / (max(ys) - min(ys)); w = (max(xs) - min(xs)) * s
    for v in me.vertices: v.co = Vector(((v.co.x - (max(xs) + min(xs)) / 2) * s, -v.co.z * s * .9, (v.co.y - min(ys)) * s))
    me.materials.clear(); me.materials.append(FACE); me.materials.append(SIDE)
    front = min(v.co.y for v in me.vertices)
    for p in me.polygons: p.material_index = 0 if all(me.vertices[i].co.y < front + .012 for i in p.vertices) else 1
    ob = bpy.data.objects.new(ch, me); ob.location = (cx, 0, 0); col.objects.link(ob)
    return w
LAST = '6' if BEFORE else '7'; probe = {c: digit(c, 100) for c in '267'}; last = max(probe['6'], probe['7']) if FRAME else probe['7']
for o in list(col.objects): bpy.data.objects.remove(o)
gap, D = (.17, 2.12) if UK else (.15, 2.12)
total = probe['2'] * 2 + last + D + gap * 3; x = -total / 2; pos = []
for c in '202' + LAST:
    w = D if c == '0' else last if c == LAST else probe[c]
    if c == '0': zero = Vector((x + w / 2, 0, D / 2 - .0))
    else: digit(c, x + w / 2)
    x += w + gap
Z = Matrix.Translation(zero)

# The zero ----------------------------------------------------------------------------------------
BLACK = mat('blk', (.012, .013, .016), .42, .2); RUB = mat('rub', (.01, .01, .011), .34, 0, coat=.4)
STEEL = mat('steel', (.72, .76, .84), .2, 1); R = D / 2
if UK:
    ENAM = mat('en', (.90, .93, 1.), .13, 0, coat=1); BLU = SIDE
    add(lathe([(.0, -.3), (R - .02, -.3), (R, -.26), (R, .22), (R - .03, .26), (R - .14, .26), (R - .17, .22), (R - .2, .02), (.0, .02)]), BLU, Z)
    add(torus(R - .085, .085, .24, .55), ENAM, Z)
    add(lathe([(0, .03), (R - .2, .03)]), mat('pan', (.02, .03, .07), .16, .8), Z)
    add(lathe([(.0, .2), (.54, .2), (.57, .17), (.60, .03)]), mat('ringm', (.55, .6, .7), .28, 1), Z)
    add(lathe([(.0, .34), (.10, .345), (.38, .33), (.44, .30), (.46, .25), (.44, .2)]), BLACK, Z)
    add(torus(.27, .012, .345), STEEL, Z); add(lathe([(0, .362), (.07, .358), (.09, .34)]), STEEL, Z)
    # Flames: a gradient from deep blue at the root to pale cyan at the tip, see-through like real gas.
    m = bpy.data.materials.new('flame'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); N = nt.nodes.new
    at = N('ShaderNodeAttribute'); at.attribute_name = 't'; ramp = N('ShaderNodeValToRGB'); e = ramp.color_ramp.elements
    e[0].color = (.01, .06, 1, 1); e[1].color = (.30, .70, 1, 1); k = e.new(.55); k.color = (.015, .20, 1, 1)
    em = N('ShaderNodeEmission'); em.inputs[1].default_value = 2.1; tr = N('ShaderNodeBsdfTransparent'); mx = N('ShaderNodeMixShader'); fr = N('ShaderNodeLayerWeight'); fr.inputs[0].default_value = .42; mo = N('ShaderNodeMath'); mo.operation = 'MULTIPLY_ADD'; mo.inputs[1].default_value = .75; mo.inputs[2].default_value = .16
    o = N('ShaderNodeOutputMaterial'); L = nt.links.new
    L(at.outputs['Fac'], ramp.inputs[0]); L(ramp.outputs[0], em.inputs[0]); L(fr.outputs['Facing'], mo.inputs[0]); L(mo.outputs[0], mx.inputs[0]); L(tr.outputs[0], mx.inputs[1]); L(em.outputs[0], mx.inputs[2]); L(mx.outputs[0], o.inputs[0])
    V, F, T = [], [], []; n = 28
    for i in range(n):
        a = 2 * math.pi * i / n + rnd.uniform(-.02, .02); ln = rnd.uniform(.27, .36); bend = rnd.uniform(-.05, .05); b0 = len(V); st = 14; seg = 12
        for j in range(st + 1):
            t = j / st; w = .060 * math.sin(math.pi * min(1, t * .9 + .13)) ** .8 * (1 - t) ** .55 + .001
            rr = .45 + ln * t; aa = a + bend * t * t; dep = .24 + .22 * t * t; cx, cz = rr * math.cos(aa), rr * math.sin(aa)
            for q in range(seg):
                g = 2 * math.pi * q / seg; V.append((cx - math.sin(aa) * math.cos(g) * w, -dep - math.sin(g) * w, cz + math.cos(aa) * math.cos(g) * w)); T.append(t)
        F += [(b0 + j * seg + q, b0 + j * seg + (q + 1) % seg, b0 + (j + 1) * seg + (q + 1) % seg, b0 + (j + 1) * seg + q) for j in range(st) for q in range(seg)]
    me = mesh(V, F, 'flames'); me.attributes.new('t', 'FLOAT', 'POINT').data.foreach_set('value', T); BEFORE or add(me, m, Z)
    # Pan supports: four cast-iron arms over the flames, so it reads as a cooker and not a fan.
    IRON = mat('iron', (.03, .032, .04), .36, .6, coat=.5)
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2; r0, r1, hw = .30, R - .12, .036
        v = [(x, y, z) for x, y0, y1 in ((r0, -.52, -.60), (r0 + .05, -.50, -.62), (r1 - .08, -.50, -.62), (r1, -.24, -.60)) for y, z in ((y0, -hw), (y0, hw), (y1, hw * .7), (y1, -hw * .7))]
        fc = [(j * 4 + q, j * 4 + (q + 1) % 4, j * 4 + 4 + (q + 1) % 4, j * 4 + 4 + q) for j in range(3) for q in range(4)] + [(0, 1, 2, 3), (12, 13, 14, 15)]
        o = add(mesh(v, fc, 'arm'), IRON, Z @ Matrix.Rotation(-a, 4, 'Y'), False); b = o.modifiers.new('b', 'BEVEL'); b.width = .014; b.segments = 3
    glow = (.10, .32, 1)
else:
    add(lathe([(0, -.3), (R - .02, -.3), (R, -.26), (R, .16), (R - .04, .21), (R - .15, .21), (R - .17, .18), (R - .17, 0)]), FACE, Z)
    for i in range(8):
        a = math.pi / 8 + i * math.pi / 4; M = Z @ Matrix.Translation(((R - .095) * math.cos(a), 0, (R - .095) * math.sin(a)))
        add(lathe([(0, .232), (.026, .232), (.032, .21)], 24), BLACK, M)
    led = mat('led', (1, .27, 0), .6, 0, 1.15); led.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.02, .004, 0, 1); add(torus(R - .20, .032, .17), led, Z)
    add(lathe([(R - .17, .1), (R - .24, .17), (R - .27, .15)]), BLACK, Z)
    add(torus(R - .345, .085, .10, .95), RUB, Z)
    cone = lathe([(R - .43, .10), (.52, .00), (.40, -.09), (.29, -.17), (.27, -.18)])
    cm = mat('cone', (.028, .026, .026), .38, .35, coat=.3); nt = cm.node_tree; ck = nt.nodes.new('ShaderNodeTexChecker'); ck.inputs['Scale'].default_value = 46; ck.inputs[1].default_value = (.05, .046, .044, 1); ck.inputs[2].default_value = (.012, .011, .011, 1); tc = nt.nodes.new('ShaderNodeTexCoord'); nt.links.new(tc.outputs['Object'], ck.inputs[0]); nt.links.new(ck.outputs[0], nt.nodes['Principled BSDF'].inputs['Base Color'])
    add(cone, cm, Z)
    add(lathe([(0, .02)] + [(.30 * math.sin(a), .02 - .21 * (1 - math.cos(a))) for a in [i / 14 * 1.45 for i in range(1, 15)]]), FACE, Z)
    add(torus(.30, .018, -.155), BLACK, Z)
    glow = (1, .34, .06)
def light(kind, loc, e, c, size=1, to=(0, 0, 1), seen=True):
    d = bpy.data.lights.new('l', kind); d.energy = e; d.color = c
    if kind == 'AREA': d.shape = 'RECTANGLE'; d.size, d.size_y = size if isinstance(size, tuple) else (size, size)
    else: d.shadow_soft_size = size
    o = bpy.data.objects.new('l', d); o.location = loc; o.visible_glossy = seen; o.rotation_euler = (Vector(to) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); col.objects.link(o)
BEFORE or light('POINT', zero + Vector((0, -.95, 0)), 26 if UK else 20, glow, .3, seen=not FRAME)

# Floor, fireworks, confetti -------------------------------------------------------------------------
fl = mat('floor', (.006, .010, .045) if UK else (.012, .008, .005), .13, .2, coat=1); add(mesh([(-40, -30, 0), (40, -30, 0), (40, 40, 0), (-40, 40, 0)], [(0, 1, 2, 3)]), fl, smooth=False)
cols = [((.55, .78, 1), 3.2), ((.03, .16, 1), 5), ((.08, .50, 1), 3.6)] if UK else [((1, .50, .13), 3), ((1, .20, .02), 3.6), ((1, .74, .40), 2.6)]
FM = [mat('fw%d' % i, c, .5, 0, e) for i, (c, e) in enumerate(cols)]
bursts = [(-6.9, 9, 4.5, 2.55, 0), (7.1, 10, 4.7, 2.7, 0), (-10.4, 13, 6.9, 2.3, 1), (10.6, 13, 6.7, 2.2, 1), (-6.0, 15, 8.3, 1.5, 2), (6.4, 15, 8.2, 1.6, 2), (-9.2, 14, 2.6, 1.7, 2), (9.6, 14, 2.4, 1.6, 2)]
if FRAME: bursts = []
for bx, by, bz, br, mi in bursts:
    V, F = [], []; n = 260
    for i in range(n):
        u = 1 - 2 * (i + .5) / n; ph = i * 2.39996; s = math.sqrt(1 - u * u); d = Vector((s * math.cos(ph), .5 * u, s * math.sin(ph))); ln = br * rnd.uniform(.72, 1.05); st = rnd.uniform(.22, .42)
        pts = [Vector((bx, by, bz)) + d * ln * (st + (1 - st) * t) + Vector((0, 0, -.34 * br * (st + (1 - st) * t) ** 2.4 * .5)) for t in [j / 9 for j in range(10)]]
        v, ff = tube(pts, lambda t: .0015 + .010 * t ** 1.8); b0 = len(V); V += v; F += [tuple(q + b0 for q in g) for g in ff]
        if i % 2 == 0:
            c, r = pts[-1], .026; b0 = len(V); V += [c + Vector(p) * r for p in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1))]; F += [(b0 + a, b0 + b, b0 + e) for a in (0, 1) for b in (2, 3) for e in (4, 5)]
    add(mesh(V, F, 'fw'), FM[mi])
CM = [FACE, mat('cf1', (.01, .10, .8) if UK else (.95, .50, .16), .22, .7), mat('cf2', (.8, .86, 1) if UK else (.9, .82, .7), .22, .8)]
for i in range(0 if FRAME else 150):
    s = rnd.uniform(.028, .055); v = [(-s, -s * .55, 0), (s, -s * .55, s * .35), (s, s * .55, s * .35), (-s, s * .55, 0)]; ground = i < 80
    p = (rnd.uniform(-6, 6), rnd.uniform(-2.4, 2.5), .02) if ground else (rnd.uniform(-5.4, 5.4), rnd.uniform(-1.6, 3), rnd.uniform(.3, 4.2))
    if not ground and -total / 2 - .1 < p[0] < total / 2 + .1 and p[2] < 2.3 and p[1] < .5: continue
    if not ground and abs(p[0]) < 3.4 and p[2] > 2.2: continue  # keep the greeting clear
    add(mesh(v, [(0, 1, 2, 3)], 'c'), CM[i % 3], Matrix.Translation(p) @ (Euler((rnd.uniform(-.25, .25), 0, rnd.uniform(0, 6)) if ground else [rnd.uniform(0, 6) for _ in range(3)]).to_matrix().to_4x4()), False)

# Light, sky, camera -----------------------------------------------------------------------------------
W = (1, 1, 1); cool = (.55, .72, 1); warm = (1, .80, .55)
light('AREA', (-5, -6, 6.5), 620 if UK else 480, W if UK else warm, (5, 2.2))
light('AREA', (6, -4.5, 3.2), 330 if UK else 260, cool if UK else warm, (1.2, 5))
light('AREA', (0, -11, 5.4 if FRAME else 3.4), 1180 if FRAME else 640 if UK else 620, W if UK else warm, (9, 1.6), seen=not FRAME)
light('AREA', (0, 5, 4.5), (700 if BEFORE else 1900) if FRAME else 900 if UK else 520, (.12, .35, 1) if UK else (1, .42, .12), (10, 1.5), (0, 0, .8), seen=FRAME != 'tall')
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.004, .010, .05, 1) if UK else (.012, .006, .003, 1)
# Night sky: a card behind everything with a soft glow on the horizon behind the digits.
m = bpy.data.materials.new('sky'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); N = nt.nodes.new; L = nt.links.new
tc = N('ShaderNodeTexCoord'); mp = N('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1 / 13, 1, 1 / 7.5); g = N('ShaderNodeTexGradient'); g.gradient_type = 'SPHERICAL'; r = N('ShaderNodeValToRGB'); e = r.color_ramp.elements; r.color_ramp.interpolation = 'EASE'
e[0].color, e[1].color = ((.0016, .0035, .022, 1), (.006, .035, .19, 1) if BEFORE else (.012, .085, .46, 1)) if UK else ((.0045, .0024, .0016, 1), (.17, .050, .010, 1))
em = N('ShaderNodeEmission'); o = N('ShaderNodeOutputMaterial'); L(tc.outputs['Object'], mp.inputs[0]); L(mp.outputs[0], g.inputs[0]); L(g.outputs[0], r.inputs[0]); L(r.outputs[0], em.inputs[0]); L(em.outputs[0], o.inputs[0])
add(mesh([(-60, 0, -4), (60, 0, -4), (60, 0, 40), (-60, 0, 40)], [(0, 1, 2, 3)]), m, Matrix.Translation((0, 26, .4)), False)
cd = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', cd); col.objects.link(cam); sc.camera = cam
cd.lens = 52; cam.location = (0, -14.7, 1.35); cam.rotation_euler = (Vector((0, 0, 1.66)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
if FRAME: cd.sensor_fit = 'HORIZONTAL'; cd.lens = 43 if FRAME == 'wide' else 54; cam.rotation_euler = (math.pi / 2, 0, 0); cd.shift_y = .073 if FRAME == 'wide' else .445
cd.dof.use_dof = True; cd.dof.focus_distance = 14.4; cd.dof.aperture_fstop = 1.6
sc.render.engine = 'CYCLES'; cy = sc.cycles; cy.samples = SPP; cy.use_denoising = True; cy.max_bounces = 7; cy.transparent_max_bounces = 24; cy.sample_clamp_indirect = 6; cy.caustics_reflective = False
sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'
sc.render.resolution_x, sc.render.resolution_y = {'wide': (2000, 1000), 'tall': (1080, 2100)}.get(FRAME, (1200, 630)); sc.render.resolution_percentage = int(SCALE * 100)
sc.render.filepath = OUT; bpy.ops.render.render(write_still=True)
