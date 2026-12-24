"""Christmas decorations (Santa hat, tree, garland) as real 3D renders. pip install bpy (Python 3.13), then:\n  python tools/render-christmas.py hat-mruk|hat-skywood|tree|garland|lights SCALE SAMPLES /abs/out.png [MODE]   (hats need BRAND_DIR=apps/web/public/brand; tools/compose-christmas.py builds the site's WebP files)\n"""
import bpy,sys,math,random,numpy as np
from mathutils import Vector,Matrix,Euler
what,q=sys.argv[1],float(sys.argv[2]); MODE=sys.argv[5] if len(sys.argv)>5 else 'full'  # full | glow | glow0 | glow1 | shade | plain (last two: logo shadow passes)
rnd=random.Random(7); nr=np.random.default_rng(7)
bpy.ops.wm.read_factory_settings(use_empty=True); sc=bpy.context.scene; col=sc.collection
def mat(name,c,rough=.4,metal=0,emit=0,sheen=0,coat=0,sss=0):
    m=bpy.data.materials.new(name); m.use_nodes=True; b=m.node_tree.nodes['Principled BSDF']
    def s(k,v):
        if k in b.inputs:b.inputs[k].default_value=v
    s('Base Color',(*c,1));s('Roughness',rough);s('Metallic',metal);s('Sheen Weight',sheen);s('Coat Weight',coat);s('Subsurface Weight',sss)
    if sheen:s('Sheen Tint',(1,.35,.35,1));s('Sheen Roughness',.35)
    if emit:s('Emission Color',(*c,1));s('Emission Strength',emit)
    return m
RED=mat('red',(.55,.004,.012),.14,.25,coat=1); GREEN=mat('green',(.004,.13,.035),.16,.35,coat=1); GOLD=mat('gold',(.9,.52,.12),.2,1)
VEL=mat('velvet',(.42,.003,.01),.75,sheen=.7); FUR=mat('fur',(.98,.97,.95),.6,sss=.0); LEAF=[mat('l%d'%i,c,.5) for i,c in enumerate([(.012,.085,.022),(.02,.13,.035),(.035,.17,.05)])]
STEM=mat('stem',(.09,.045,.02),.8); BULB=mat('bulb',(1,.62,.2),.3,emit=2.6); RIB=mat('rib',(.6,.006,.015),.35,sheen=.4); PR=mat('pr',(.5,.006,.014),.45); PG=mat('pg',(.01,.16,.05),.45); CAP=mat('cap',(.85,.6,.25),.3,1)
def obj(name,v,f,m,smooth=True):
    me=bpy.data.meshes.new(name); me.from_pydata(v,[],f); 
    if smooth: me.polygons.foreach_set('use_smooth',[True]*len(me.polygons))
    for x in (m if isinstance(m,list) else [m]): me.materials.append(x)
    return me
def add(me,M=Matrix()):
    o=bpy.data.objects.new(me.name,me); o.matrix_world=M; col.objects.link(o); return o
def sphere(m,seg=48):
    import bmesh; b=bmesh.new(); bmesh.ops.create_uvsphere(b,u_segments=seg,v_segments=seg//2,radius=1); me=bpy.data.meshes.new('s'); b.to_mesh(me); me.polygons.foreach_set('use_smooth',[True]*len(me.polygons)); me.materials.append(m); return me
def tube(pts,rad,m,n=12,closed=False):
    V=[];F=[];N=len(pts);pts=[Vector(p) for p in pts]
    up=Vector((0,1,.01)).normalized()
    for i,p in enumerate(pts):
        t=(pts[min(i+1,N-1)]-pts[max(i-1,0)]).normalized(); a=t.cross(up).normalized(); b=a.cross(t)
        r=rad(i/(N-1)) if callable(rad) else rad
        for k in range(n):
            w=2*math.pi*k/n; V.append(p+a*math.cos(w)*r+b*math.sin(w)*r)
    for i in range(N-1):
        for k in range(n): F.append((i*n+k,i*n+(k+1)%n,(i+1)*n+(k+1)%n,(i+1)*n+k))
    return obj('t',V,F,m)
S={k:sphere(m) for k,m in dict(r=RED,g=GREEN,o=GOLD).items()}; SB=sphere(BULB,16)
capm=tube([(0,0,.92),(0,0,1.16)],.24,CAP,16); ring=None
def bauble(k,p,r):
    M=Matrix.Translation(p)@Matrix.Scale(r,4); add(S[k],M); add(capm,M)
def light(p,r=.03): add(SB,Matrix.Translation(p)@Matrix.Scale(r,4))
def sprig(seed,needles=2600,twigs=9):
    """fir sprig along +X, length 1"""
    r=np.random.default_rng(seed); V=[];F=[];MI=[]
    segs=[(np.array([0,0,0.]),np.array([1,0,.04]),1.)]
    for i in range(twigs):
        t=.12+.8*i/twigs; side=1 if i%2 else -1; L=.5*(1-t*.72)
        segs.append((np.array([t,0,.04*t]),np.array([L*.72,side*L*.72,r.uniform(-.1,.12)*L]),L))
    tot=sum(s[2] for s in segs)
    for a,d,L in segs:
        n=int(needles*L/tot); dn=d/np.linalg.norm(d); u=np.cross(dn,[0,0,1]);u/=np.linalg.norm(u); w=np.cross(u,dn)
        for j in range(n):
            t=r.uniform(.02,1); ph=r.uniform(0,2*np.pi); o=u*np.cos(ph)+w*np.sin(ph)*.75
            dr=dn*r.uniform(.55,.95)+o; dr/=np.linalg.norm(dr); ln=r.uniform(.085,.13)*(1.05-.35*t); p=a+d*t
            s=np.cross(dr,r.normal(size=3)); s/=np.linalg.norm(s); s2=np.cross(dr,s); wd=.0052; b=len(V)
            for q_ in (s,-.5*s+.87*s2,-.5*s-.87*s2): V.append(tuple(p+q_*wd))
            m_=p+dr*ln*.6
            for q_ in (s,-.5*s+.87*s2,-.5*s-.87*s2): V.append(tuple(m_+q_*wd*.85))
            V.append(tuple(p+dr*ln)); mi=int(r.choice([0,1,1,2]))
            for k in range(3):
                k2=(k+1)%3; F.append((b+k,b+k2,b+3+k2,b+3+k)); F.append((b+3+k,b+3+k2,b+6)); MI+=[mi,mi]
    me=obj('sprig',V,F,LEAF+[STEM]); me.polygons.foreach_set('material_index',MI); return me
def orient(p,d,roll=0,s=1):
    d=Vector(d).normalized(); up=Vector((0,0,1)) if abs(d.z)<.95 else Vector((0,1,0)); y=up.cross(d).normalized(); z=d.cross(y)
    R=Matrix((d,y,z)).transposed().to_4x4(); return Matrix.Translation(p)@R@Matrix.Rotation(roll,4,'X')@Matrix.Scale(s,4)
def ribbonstrip(pts,widthdir,w,m):
    V=[];F=[]
    for i,p in enumerate(pts):
        wd=Vector(widthdir(i/(len(pts)-1)) if callable(widthdir) else widthdir)*w/2; V+=[Vector(p)-wd,Vector(p)+wd]
    for i in range(len(pts)-1): F.append((2*i,2*i+1,2*i+3,2*i+2))
    me=obj('rb',V,F,m); o=add(me); so=o.modifiers.new('s','SOLIDIFY'); so.thickness=.012; return o
def bow(c,s,m,parent_y=-1):
    c=Vector(c); os=[]
    for sg in(-1,1):
        pts=[c+Vector((sg*s*(.95*math.sin(math.pi*t)**.8*(1 if t<.5 else 1)),-s*.18*math.sin(2*math.pi*t)*0-.02,s*(.42*math.sin(2*math.pi*t)+.12*math.sin(math.pi*t)))) for t in np.linspace(0,1,28)]
        ribbonstrip(pts,Vector((0,.6,.8)),s*.36,m)
        pts=[c+Vector((sg*s*(.1+.45*t),-.03-.05*math.sin(6*t),-s*(1.15*t)+0)) for t in np.linspace(0,1,14)]
        ribbonstrip(pts,Vector((.95,.25*sg,.3*sg)),s*.32,m)
    add(sphere(m,24),Matrix.Translation(c+Vector((0,-s*.2,0)))@Matrix.Diagonal((s*.2,s*.17,s*.2,1)))
def fur(P,N,L,rad,name='f',curl=.5):
    n=len(P);k=6;P=np.array(P);N=np.array(N);N/=np.linalg.norm(N,axis=1,keepdims=True)
    h=bpy.data.hair_curves.new(name); h.add_curves([k]*n); pts=np.zeros((n,k,3)); d=N+nr.normal(size=(n,3))*.38; g=nr.normal(size=(n,3)); clump=np.sin(P*17+np.roll(P,1,1)*11)*.35
    for j in range(k):
        t=j/(k-1); pts[:,j]=P+(d+clump*t+g*curl*t*t*.6-np.array([0,0,.35])*t*t)*t*(L*nr.uniform(.99,1.01,(n,1)))*1
    h.attributes['position'].data.foreach_set('vector',pts.astype('f').ravel())
    ra=h.attributes.get('radius') or h.attributes.new('radius','FLOAT','POINT'); ra.data.foreach_set('value',np.tile(np.linspace(1,.25,k)*rad,n).astype('f'))
    h.materials.append(FUR); o=bpy.data.objects.new(name,h); col.objects.link(o)
def area(loc,tgt,size,e,c=(1,1,1)):
    l=bpy.data.lights.new('a','AREA'); l.size=size; l.energy=e; l.color=c; o=bpy.data.objects.new('a',l); o.location=loc; o.rotation_euler=(Vector(tgt)-Vector(loc)).to_track_quat('-Z','Y').to_euler(); col.objects.link(o)
def cam(loc,tgt,ortho,w,h):
    c=bpy.data.cameras.new('c'); c.type='ORTHO'; c.ortho_scale=ortho; o=bpy.data.objects.new('c',c); o.location=loc; o.rotation_euler=(Vector(tgt)-Vector(loc)).to_track_quat('-Z','Y').to_euler(); col.objects.link(o); sc.camera=o; sc.render.resolution_x=int(w*q);sc.render.resolution_y=int(h*q)
wd=bpy.data.worlds.new('w'); sc.world=wd; wd.use_nodes=True; bg=wd.node_tree.nodes['Background']; bg.inputs[0].default_value=(.8,.86,1,1); bg.inputs[1].default_value=.45

# Hat fitted on a logo: canvas in logo pixels (x0,y0,x1,y1), brim centre, brim half-width, tilt (deg), logo file.
FIT={'hat-mruk':((-50,-265,540,370),(170,44),156,-13,'mruk.png'),'hat-skywood':((-32,-88,120,83),(30,2),27,-14,'skywood.png')}
if what in FIT:
    c=[Vector(p) for p in[(0,0,0),(-.12,0,1.25),(.05,0,2.35),(1.75,-.1,2.3),(1.95,-.35,.75)]]
    def bz(t):
        p=c[:]
        while len(p)>1:p=[a.lerp(b,t) for a,b in zip(p,p[1:])]
        return p[0]
    V=[];F=[];N=90;K=96
    for i in range(N):
        t=i/(N-1); p=bz(t); tg=(bz(min(t+.01,1))-bz(max(t-.01,0))).normalized(); b=Vector((0,1,0)); a=b.cross(tg).normalized()
        r=1.22*(1-t)**.85+.13
        for k in range(K):
            w=2*math.pi*k/K; wr=1+.035*math.sin(3*w+9*t)*min(1,t*5)+.05*math.sin(15*t+2.0*math.cos(w))*min(1,t*4)*(1-t)+.02*math.sin(7*w-14*t)+.03*math.sin(26*t+3*math.sin(w+1))*min(1,t*3)
            V.append(p+(a*math.cos(w)+b*math.sin(w)*.9)*r*wr)
    for i in range(N-1):
        for k in range(K):F.append((i*K+k,i*K+(k+1)%K,(i+1)*K+(k+1)%K,(i+1)*K+k))
    o=add(obj('hat',V,F,VEL)); o.modifiers.new('s','SUBSURF').render_levels=1
    P=[];Nn=[]
    for _ in range(int(90000)):
        u=nr.uniform(0,2*np.pi);v=nr.uniform(0,2*np.pi);R=1.2;rr=.23; n=np.array([math.cos(u)*math.cos(v),.92*math.sin(u)*math.cos(v),1.25*math.sin(v)]); P.append([math.cos(u)*(R+rr*math.cos(v)),.92*math.sin(u)*(R+rr*math.cos(v)),1.3*rr*math.sin(v)]);Nn.append(n)
    fur(P,Nn,.17,.0035)
    V=[];F=[]
    for i in range(96):
        for k in range(24):
            u=2*math.pi*i/96;v=2*math.pi*k/24;V.append((math.cos(u)*(1.2+.23*math.cos(v)),.92*math.sin(u)*(1.2+.23*math.cos(v)),.3*math.sin(v)));F.append((i*24+k,((i+1)%96)*24+k,((i+1)%96)*24+(k+1)%24,i*24+(k+1)%24))
    add(obj('core',V,F,FUR))
    e=bz(1)+Vector((.02,0,-.22)); d=nr.normal(size=(45000,3)); d/=np.linalg.norm(d,axis=1,keepdims=True); add(sphere(FUR),Matrix.Translation(e)@Matrix.Scale(.27,4)); fur(np.array(e)+d*.26,d,.17,.0035)
    # velvet nap
    nt=VEL.node_tree; no=nt.nodes.new('ShaderNodeTexNoise'); no.inputs['Scale'].default_value=60; bu=nt.nodes.new('ShaderNodeBump'); bu.inputs['Strength'].default_value=.18; bu.inputs['Distance'].default_value=.03
    nt.links.new(no.outputs[0],bu.inputs['Height']); nt.links.new(bu.outputs[0],nt.nodes['Principled BSDF'].inputs['Normal'])
    (x0,y0,x1,y1),(cx,cy_),hw,tilt,file=FIT[what]; k=1.45/hw  # logo px -> hat units; the logo plane cuts through the brim, so half the fur is in front of it and half behind
    T=Matrix.Rotation(math.radians(tilt),4,'Y')@Matrix.Rotation(math.radians(13),4,'X')
    hat=list(col.objects)
    for o in hat:
        o.matrix_world=T@o.matrix_world; o.visible_camera=MODE=='full'
        if MODE=='plain': o.hide_render=True
    im=bpy.data.images.load(__import__('os').path.join(__import__('os').environ['BRAND_DIR'],file)); W,Hh=im.size
    X=lambda px:(px-cx)*k; Z=lambda py:-(py-cy_)*k
    pl=bpy.data.meshes.new('logo'); pl.from_pydata([(X(0),0,Z(Hh)),(X(W),0,Z(Hh)),(X(W),0,Z(0)),(X(0),0,Z(0))],[],[(0,1,2,3)]); uv=pl.uv_layers.new()
    for l,c_ in zip(uv.data,((0,0),(1,0),(1,1),(0,1))): l.uv=c_
    lm=bpy.data.materials.new('logo'); lm.use_nodes=True; n=lm.node_tree; n.nodes.clear(); out=n.nodes.new('ShaderNodeOutputMaterial'); mx=n.nodes.new('ShaderNodeMixShader'); tr=n.nodes.new('ShaderNodeBsdfTransparent'); tx=n.nodes.new('ShaderNodeTexImage'); tx.image=im
    sh=n.nodes.new('ShaderNodeHoldout' if MODE=='full' else 'ShaderNodeBsdfDiffuse'); n.links.new(tr.outputs[0],mx.inputs[1]); n.links.new(sh.outputs[0],mx.inputs[2]); n.links.new(mx.outputs[0],out.inputs[0])
    if MODE=='full': n.links.new(tx.outputs['Alpha'],mx.inputs[0])
    else: mx.inputs[0].default_value=1
    pl.materials.append(lm); add(pl)
    area((-3.2,-5,5.5),(0,0,.6),1.8,560); area((4,-5,1.5),(0,0,.8),3,120,(1,.93,.85)); area((1,4,5),(0,0,1),2,300)
    cam((X((x0+x1)/2),-12,Z((y0+y1)/2)),(X((x0+x1)/2),0,Z((y0+y1)/2)),(x1-x0)*k,x1-x0,y1-y0)
def gift(x,y,w,d,h,m,rm,rot=0,z=0):
    M=Matrix.Translation((x,y,z+h/2))@Matrix.Rotation(rot,4,'Z')
    def box(sx,sy,sz,mm,dz=0):
        v=[(a*sx/2,b*sy/2,c_*sz/2+dz) for a in(-1,1) for b in(-1,1) for c_ in(-1,1)]; f=[(0,1,3,2),(4,6,7,5),(0,4,5,1),(2,3,7,6),(0,2,6,4),(1,5,7,3)]
        o=add(obj('b',v,f,mm,False),M); bv=o.modifiers.new('b','BEVEL'); bv.width=.015; bv.segments=3
    box(w,d,h,m); box(w*1.05,d*1.05,h*.2,m,h*.42); box(w*.16,d*1.065,h*1.02,rm,.005); box(w*1.065,d*.16,h*1.02,rm,.005)
    n0=set(col.objects); bow((0,0,0),w*.33,rm)
    for o in set(col.objects)-n0: o.matrix_world=M@Matrix.Translation((0,0,h/2+w*.09))@Matrix.Rotation(-.5,4,'X')@o.matrix_world
if what=='tree':
    SP=[sprig(i,2200) for i in range(4)]; H=4.3; z0=.75
    add(tube([(0,0,0),(0,0,4.6)],lambda t:.13*(1-t)+.02,STEM,16))
    R=lambda z:1.66*(1-(z-z0)/(H+.1-z0))**.95+.02
    n=460
    for i in range(n):
        t=(i/n)**1.35; z=z0+(H-z0)*t; a=i*2.39996; r=R(z)*rnd.uniform(.86,1.08); dz=-.32+.75*t**3+rnd.uniform(-.1,.1)
        s=max(.2,min(r*.95,1.15)); st=max(0,r-s*.95); d=Vector((math.cos(a),math.sin(a),dz)); add(SP[i%4],orient(Vector((math.cos(a)*st,math.sin(a)*st,z+.1)),d,rnd.uniform(-.5,.5),s))
    for i in range(40):
        a=i*2.4; add(SP[i%4],orient((0,0,H-.25+.012*i),(math.cos(a)*.35,math.sin(a)*.35,1),0,.3))
    pos=[]
    for i in range(900):
        z=z0+(H-.35-z0)*rnd.random()**1.3; a=rnd.uniform(-math.pi,0); k=rnd.choice('rrrogo'); br=rnd.uniform(.075,.125)*(1.1-.35*(z-z0)/(H-z0)); r=R(z)*1.0; p=Vector((math.cos(a)*r,math.sin(a)*r,z-.16))
        if all((p-x).length>.34 for x in pos): pos.append(p); bauble(k,p,br)
    for i in range(210):
        z=z0+(H-.15-z0)*(i/210)**1.2; a=i*2.39996+rnd.uniform(-.3,.3); r=R(z)*1.0+.05; light((math.cos(a)*r,math.sin(a)*r,z-.05),.024)
    pts=[];NN=700
    for i in range(NN):
        t=i/(NN-1); z=z0+.12+(H-.5-z0)*t; a=t*2*math.pi*4.5; r=R(z)*1.0+.03; pts.append((math.cos(a)*r,math.sin(a)*r,z-.06+.035*math.sin(a*7)))
    ribbonstrip(pts,(0,0,1),.1,RIB)
    V=[(0,-.09,0),(0,.09,0)]+[(math.sin(k*math.pi/5)*(.33 if k%2==0 else .14),0,math.cos(k*math.pi/5)*(.33 if k%2==0 else .14)) for k in range(10)]
    F=[(0,2+k,2+(k+1)%10) for k in range(10)]+[(1,2+(k+1)%10,2+k) for k in range(10)]; SM=mat('star',(1,.6,.13),.22,.9,emit=.35); add(obj('star',V,F,SM,False),Matrix.Translation((0,-.03,4.72)))
    gift(-.95,-1.35,.72,.6,.55,PR,GOLD,.25);gift(.05,-1.65,.62,.55,.42,PG,GOLD,-.2);gift(.95,-1.3,.8,.6,.66,PR,GOLD,-.3);gift(-.25,-1.05,.6,.5,.85,PG,RIB,.1);gift(-1.6,-.9,.5,.5,.42,PG,GOLD,.5);gift(1.62,-.95,.5,.45,.4,PG,RIB,-.1)
    area((-5,-7,7),(0,0,2),4,1100);area((6,-6,3),(0,0,2),4,420,(1,.9,.8));area((2,6,7),(0,0,3),3,900)
    cam((0,-14,3.2),(0,0,2.47),5.35,900,1200)
if what=='garland':
    SP=[sprig(i,2000) for i in range(4)]; L=8.0; sag=lambda x:-.42*(.5-.5*math.cos(2*math.pi*x/L))
    items=[]
    n=190
    for i in range(n):
        x=L*i/n; dr=1 if i%2 else -1; items.append((rnd.randrange(4),x,rnd.uniform(-.14,.12),Vector((dr*rnd.uniform(.55,1),rnd.uniform(-.8,.1),rnd.uniform(-.62,.5))),rnd.uniform(-1,1),rnd.uniform(.42,.66)))
    for w in(-L,0,L):
        for k,x,y,d,ro,s in items: add(SP[k],orient((x+w,y,sag(x)),d,ro,s))
    B=[];r2=random.Random(3)
    for i in range(24): 
        x=L*(i+.5)/24
        if min(abs(x-c) for c in(0,L/2,L))<.45: continue
        B.append(('rogr'[i%4],x+r2.uniform(-.08,.08),r2.uniform(-.3,.12),r2.uniform(.1,.16)))
    for w in(-L,0,L):
        for k,x,dz,r in B: bauble(k,Vector((x+w,-.42,sag(x)+dz)),r)
        for i in range(64): 
            x=L*i/64; light((x+w,-.47-.05*math.sin(i*5),sag(x)+.2*math.sin(i*2.4)),.026)
        for i in range(20):
            x=L*(i+.2)/20
            for j in range(3): add(S['r'],Matrix.Translation((x+w+.05*math.cos(j*2.1),-.46,sag(x)+.13*math.sin(i*3)+.05*math.sin(j*2.1)))@Matrix.Scale(.036,4))
        for x,s in((0,.44),(L/2,.44)): bow((x+w,-.55,sag(x)+.02),s,RIB)
        for k,x,dl,r in(('r',1.35,.72,.17),('o',1.95,.98,.13),('g',2.6,.66,.16),('g',5.4,.66,.16),('o',6.05,.98,.13),('r',6.65,.72,.17)):
            z=sag(x)-dl; bauble(k,Vector((x+w,-.3,z)),r); add(tube([(x+w,-.3,z+r),(x+w,-.3,sag(x))],.008,GOLD,6))
    area((4-5,-7,6),(4,0,0),6,900);area((4+6,-6,2),(4,0,0),6,350,(1,.9,.8));area((4,5,6),(4,0,0),6,500)
    cam((L/2,-14,-.32),(L/2,0,-.32),L,1920,528)
if what=='lights':
    L=8.0; wire=mat('wire',(.012,.05,.022),.45); COL=[(.8,.004,.008),(1,.3,.012),(.0,.36,.05),(1,.5,.1)]
    BM=[[mat(f'bulb{p}{i}',c_,.08,emit=.75,coat=1) for i,c_ in enumerate(COL)] for p in(0,1)]
    for m,c_ in [(m,c_) for row in BM for m,c_ in zip(row,COL)]:  # hot filament core, saturated glass at the edge
        t=m.node_tree; lw=t.nodes.new('ShaderNodeLayerWeight'); lw.inputs['Blend'].default_value=.35; rp=t.nodes.new('ShaderNodeValToRGB'); e=rp.color_ramp.elements
        e[0].position=.0; e[0].color=(*[min(1.6,x*1.3+y) for x,y in zip(c_,(.45,.26,.07))],1); e[1].position=.42; e[1].color=(*c_,1); x=e.new(1); x.color=(*[v*.35 for v in c_],1)
        t.links.new(lw.outputs['Facing'],rp.inputs[0]); t.links.new(rp.outputs[0],t.nodes['Principled BSDF'].inputs['Emission Color'])
    y=lambda x:-.5*(.5-.5*math.cos(2*math.pi*x/4))
    for ph in(0,math.pi): add(tube([(x,.03*math.sin(x*9+ph),y(x)+.022*math.cos(x*9+ph)) for x in np.linspace(-1,9,500)],.026,wire,8))
    prof=[(0,0),(.055,.0),(.085,-.05),(.105,-.12),(.1,-.2),(.07,-.29),(.03,-.35),(0,-.37)]
    def lathe(m):
        V=[];F=[];K=32
        for r_,z in prof: V+=[(r_*math.cos(2*math.pi*a/K),r_*math.sin(2*math.pi*a/K),z) for a in range(K)]
        for i in range(len(prof)-1): F+=[(i*K+a,i*K+(a+1)%K,(i+1)*K+(a+1)%K,(i+1)*K+a) for a in range(K)]
        return obj('c9',V,F,m)
    ML=[[lathe(m) for m in row] for row in BM]; SO=tube([(0,0,.02),(0,0,-.11)],lambda t:.07,CAP,20)
    n=16
    for i in range(-2,n+2):
        x=L*(i+.5)/n; j=i%n; M=Matrix.Translation((x,-.02,y(x)))@Matrix.Rotation(math.radians([-9,6,-3,10][j%4]),4,'Y')
        add(SO,M); o=add(ML[j%2][(j*3+j//4)%4],M@Matrix.Translation((0,0,-.09))); o.modifiers.new('s','SUBSURF').render_levels=2
    area((0,-7,6),(4,0,0),6,500);area((9,-6,2),(4,0,0),6,200,(1,.9,.8))
    cam((L/2,-14,-.42),(L/2,0,-.42),L,1920,336)
if MODE.startswith('glow'):  # only the lit bulbs, hidden where something is in front of them
    for m in bpy.data.materials:
        if m.name=='bulb' or (m.name.startswith('bulb') and MODE in('glow','glow'+m.name[4])): continue
        m.node_tree.nodes.clear(); o=m.node_tree.nodes.new('ShaderNodeOutputMaterial'); h=m.node_tree.nodes.new('ShaderNodeHoldout'); m.node_tree.links.new(h.outputs[0],o.inputs[0])
sc.render.engine='CYCLES'; cy=sc.cycles; cy.samples=int(sys.argv[3]); cy.use_adaptive_sampling=True; cy.adaptive_threshold=.03; cy.use_denoising=True; cy.max_bounces=6
sc.render.film_transparent=True; sc.view_settings.view_transform='Standard'; sc.view_settings.exposure=.1
if MODE in('shade','plain'): cy.max_bounces=0
sc.render.image_settings.file_format='PNG'; sc.render.image_settings.color_mode='RGBA'; sc.render.filepath=sys.argv[4]; bpy.ops.render.render(write_still=True)
