"""BallHead environment props. Run in Blender with PROJECT set to the repo.

Every prop is one mesh with three vertex attributes:
  Col    linear vertex colour with baked ambient occlusion
  _wind  how strongly the game's wind shader moves each vertex (signed for bird wings)
  _glow  emissive mask, animated by the game (lava, windows, lamps)
Props are written to art/export/env/<name>.glb (npm run pack compresses them into public/env) and the scene is saved as art/Environment.blend.
Set ONLY to a list of names to rebuild a subset.
"""
import bpy, bmesh, os, math, random
from math import pi, sin, cos, sqrt
from mathutils import Vector, Matrix, noise

PROJECT = globals()['PROJECT']
ONLY = globals().get('ONLY')
BAKE = globals().get('BAKE', True)
OUT = os.path.join(PROJECT, 'art', 'export', 'env')   # npm run pack compresses these into public/env
os.makedirs(OUT, exist_ok=True)
NAME = 'BallHead • Environment'
env = bpy.data.scenes.get(NAME)
if env is None:
    env = bpy.data.scenes.new(NAME)
bpy.context.window.scene = env
UP = Vector((0, 0, 1))


def lin(h):
    h = h.lstrip('#')
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255
        out.append(((c + .055) / 1.055) ** 2.4 if c > .04045 else c / 12.92)
    return Vector(out)


def mix(a, b, t):
    a = lin(a) if isinstance(a, str) else a
    b = lin(b) if isinstance(b, str) else b
    t = max(0.0, min(1.0, t))
    return a * (1 - t) + b * t


def smooth(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def fbm(p, octaves=4):
    return noise.fractal(Vector(p), 1.0, 2.0, octaves, noise_basis='PERLIN_ORIGINAL')


def n3(p):
    return noise.noise(Vector(p), noise_basis='PERLIN_ORIGINAL')


class Prop:
    """Accumulates geometry in one bmesh with colour, wind and glow layers."""

    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.C = self.bm.verts.layers.float_color.new('Col')
        self.W = self.bm.verts.layers.float.new('_wind')
        self.G = self.bm.verts.layers.float.new('_glow')

    def vert(self, co, col, wind=0.0, glow=0.0):
        v = self.bm.verts.new(co)
        c = lin(col) if isinstance(col, str) else col
        v[self.C] = (c[0], c[1], c[2], 1.0)
        v[self.W] = wind
        v[self.G] = glow
        return v

    def face(self, vs):
        try:
            return self.bm.faces.new(vs)
        except ValueError:
            return None

    def paint(self, verts, col, wind=0.0, glow=0.0):
        for v in verts:
            c = col(v.co) if callable(col) else col
            c = lin(c) if isinstance(c, str) else c
            v[self.C] = (c[0], c[1], c[2], 1.0)
            v[self.W] = wind(v.co) if callable(wind) else wind
            v[self.G] = glow(v.co) if callable(glow) else glow

    # ---- primitives -------------------------------------------------------
    def blob(self, center, radius, col, sub=2, wind=0.0, glow=0.0, warp=None, flat=None):
        """Icosphere scaled by radius (x, y, z). warp(co_unit) returns a radial factor."""
        r = bmesh.ops.create_icosphere(self.bm, subdivisions=sub, radius=1.0)
        vs = r['verts']
        c = Vector(center)
        for v in vs:
            u = v.co.normalized()
            k = warp(u) if warp else 1.0
            p = Vector((u.x * radius[0], u.y * radius[1], u.z * radius[2])) * k
            if flat is not None and p.z < flat:
                p.z = flat + (p.z - flat) * 0.15
            v.co = c + p
        self.paint(vs, col, wind, glow)
        return vs

    def tube(self, pts, rads, col, sides=8, wind=0.0, glow=0.0, cap=(True, True), shape=None, phase=0.0):
        """Swept tube with parallel-transport frames. col/wind take (t, angle, co)."""
        pts = [Vector(p) for p in pts]
        n = len(pts)
        tans = [(pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized() for i in range(n)]
        ref = UP if abs(tans[0].z) < .9 else Vector((1, 0, 0))
        nrm = tans[0].cross(ref).normalized()
        rings = []
        for i, p in enumerate(pts):
            t = tans[i]
            nrm = (nrm - t * nrm.dot(t)).normalized()
            bi = t.cross(nrm)
            ring = []
            for k in range(sides):
                a = 2 * pi * k / sides + phase
                r = rads[i] * (shape(a, i / (n - 1)) if shape else 1.0)
                co = p + (nrm * cos(a) + bi * sin(a)) * r
                f = i / (n - 1)
                ring.append(self.vert(co,
                                      col(f, a, co) if callable(col) else col,
                                      wind(f, a, co) if callable(wind) else wind,
                                      glow(f, a, co) if callable(glow) else glow))
            rings.append(ring)
        for i in range(n - 1):
            for k in range(sides):
                self.face([rings[i][k], rings[i][(k + 1) % sides], rings[i + 1][(k + 1) % sides], rings[i + 1][k]])
        for end, on in ((0, cap[0]), (n - 1, cap[1])):
            if on and rads[end] > 1e-4:
                ring = rings[end]
                mid = sum((v.co for v in ring), Vector()) / sides
                c = self.vert(mid + tans[end] * (rads[end] * 0.35 * (1 if end else -1)), ring[0][self.C][:3],
                              ring[0][self.W], ring[0][self.G])
                for k in range(sides):
                    self.face([ring[k], ring[(k + 1) % sides], c])
        return rings

    def strip(self, rows, col, wind=0.0, glow=0.0):
        """rows: list of lists of points (same length). Builds a quad grid."""
        grid = []
        for i, row in enumerate(rows):
            line = []
            for j, p in enumerate(row):
                u, v = i / max(1, len(rows) - 1), j / max(1, len(row) - 1)
                p = Vector(p)
                line.append(self.vert(p, col(u, v, p) if callable(col) else col,
                                      wind(u, v, p) if callable(wind) else wind,
                                      glow(u, v, p) if callable(glow) else glow))
            grid.append(line)
        for i in range(len(grid) - 1):
            for j in range(len(grid[i]) - 1):
                self.face([grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]])
        return grid

    def box(self, center, size, col, bevel=0.0, wind=0.0, glow=0.0, rot=0.0):
        r = bmesh.ops.create_cube(self.bm, size=1.0)
        vs = r['verts']
        m = Matrix.Rotation(rot, 3, 'Z')
        for v in vs:
            v.co = Vector(center) + m @ Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        self.paint(vs, col, wind, glow)
        if bevel:
            edges = list({e for v in vs for e in v.link_edges})
            bmesh.ops.bevel(self.bm, geom=edges + vs, offset=bevel, segments=2, affect='EDGES', profile=0.5)
        return vs

    def cone(self, base, top, r0, r1, col, sides=12, wind=0.0, glow=0.0):
        return self.tube([base, top], [r0, r1], col, sides, wind, glow)


# ---- finishing ------------------------------------------------------------
BUILT = []


def finish(p, sharp=None):
    bm = p.bm
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if sharp:
        bm.normal_update()
        edges = [e for e in bm.edges if e.is_manifold and e.calc_face_angle(0) > math.radians(sharp)]
        bmesh.ops.split_edges(bm, edges=edges)
    old = bpy.data.objects.get(p.name)
    if old:
        bpy.data.objects.remove(old)
    me = bpy.data.meshes.new(p.name)
    bm.to_mesh(me)
    bm.free()
    me.shade_smooth()
    ob = bpy.data.objects.new(p.name, me)
    env.collection.objects.link(ob)
    BUILT.append(ob)
    return ob


def ground_plane():
    g = bpy.data.objects.get('BakeGround')
    if g is None:
        me = bpy.data.meshes.new('BakeGround')
        bm = bmesh.new()
        bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=200)
        bm.to_mesh(me)
        bm.free()
        g = bpy.data.objects.new('BakeGround', me)
        env.collection.objects.link(g)
    return g


def bake(ob, dist=0.6, ground=True, strength=0.8, samples=48):
    """Bake Cycles ambient occlusion into the vertex colours."""
    if not BAKE:
        return
    env.render.engine = 'CYCLES'
    env.cycles.samples = samples
    env.render.bake.target = 'VERTEX_COLORS'
    if env.world is None:
        env.world = bpy.data.worlds.new('BakeWorld')
    env.world.light_settings.distance = dist
    g = ground_plane()
    for o in env.objects:
        o.hide_render = o is not ob and not (o is g and ground)
        o.select_set(False)
    me = ob.data
    ao = me.color_attributes.get('AO') or me.color_attributes.new('AO', 'FLOAT_COLOR', 'POINT')
    me.color_attributes.active_color = ao
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    col = me.color_attributes['Col']
    ao = me.color_attributes['AO']
    for a, b in zip(col.data, ao.data):
        k = 1 - strength + strength * b.color[0]
        c = a.color
        a.color = (c[0] * k, c[1] * k, c[2] * k, 1.0)
    me.color_attributes.remove(ao)
    me.color_attributes.active_color = me.color_attributes['Col']
    me.color_attributes.render_color_index = me.color_attributes.find('Col')
    for o in env.objects:
        o.hide_render = False
    g.hide_render = True


def export(ob):
    for o in env.objects:
        o.select_set(False)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(OUT, ob.name + '.glb'), use_selection=True, use_active_scene=True,
        export_format='GLB', export_attributes=True, export_vertex_color='ACTIVE',
        export_active_vertex_color_when_no_material=True, export_materials='NONE',
        export_texcoords=False, export_normals=True, export_yup=True)


PROPS = {}


def prop(dist=0.6, ground=True, strength=0.8):
    def wrap(fn):
        PROPS[fn.__name__] = (fn, dist, ground, strength)
        return fn
    return wrap


# ===========================================================================
#  Coast
# ===========================================================================
def palm_tree(name, seed, h, lean, fronds):
    rnd = random.Random(seed)
    p = Prop(name)
    sway = rnd.uniform(-.25, .25)
    P = lambda t: Vector((lean * (0.62 * t * t + 0.38 * t), sway * sin(t * 2.6) * lean, h * t))
    n = 64
    pts = [P(i / n) for i in range(n + 1)]
    rads = []
    for i in range(n + 1):
        t = i / n
        band = (i % 4) / 3
        r = 0.2 * (1 - t) ** 1.2 + 0.105
        r *= 0.9 + 0.13 * band
        r += 0.32 * (1 - t) ** 14
        rads.append(r)

    def trunk(t, a, co):
        i = round(t * n)
        band = (i % 4) / 3
        c = mix('#6b4127', '#b07a49', band * 0.8 + 0.2 * n3(co * 6))
        return mix(c, '#4a2c1c', (1 - t) ** 10 * 0.6)
    p.tube(pts, rads, trunk, sides=14, wind=lambda t, a, co: 0.16 * t * t, cap=(False, True))
    o = P(1) + Vector((0, 0, 0.05))
    # fibrous crown
    p.blob(o + Vector((0, 0, -0.06)), (0.22, 0.22, 0.2), lambda co: mix('#5e3d22', '#8a6034', n3(co * 9) * .5 + .5),
           sub=2, wind=0.18)
    for k in range(4):
        a = k * 1.7 + rnd.random()
        p.blob(o + Vector((cos(a) * 0.15, sin(a) * 0.15, -0.2)), (0.12, 0.12, 0.13),
               lambda co: mix('#4b5a1f', '#7a6a28', n3(co * 7) * .5 + .5), sub=2, wind=0.18)

    def frond(a, L, lift, droop, dead=False):
        d = Vector((cos(a), sin(a), 0))
        side = Vector((-sin(a), cos(a), 0))
        R = lambda s: o + d * (L * s) + UP * (L * (lift * sin(s * 2.0) - droop * s * s))
        hue = rnd.uniform(0, 1)
        base_c = mix('#1f6a31', '#2f7d2a', hue) if not dead else lin('#7d5f33')
        tip_c = mix('#79bb3a', '#a8cc45', hue) if not dead else lin('#b99459')
        p.tube([R(i / 10) for i in range(11)], [0.035 * (1 - i / 12) + .008 for i in range(11)],
               mix(base_c, '#8d9a40', .4), sides=5, wind=lambda t, aa, co: 0.3 + 0.7 * t, cap=(False, True))
        count = 20
        for i in range(count):
            s = 0.07 + 0.92 * i / (count - 1)
            base = R(s)
            tangent = (R(min(1, s + .02)) - R(max(0, s - .02))).normalized()
            ll = L * 0.36 * sin(pi * (0.1 + 0.85 * s)) ** 0.6 * (0.6 if dead else 1)
            for sgn in (-1, 1):
                out = (side * sgn * 0.82 + tangent * 0.45).normalized()
                drop = (-0.42 - 0.3 * s) if not dead else -0.9
                dirv = (out + UP * drop).normalized()
                across = dirv.cross(UP).normalized()
                normal = across.cross(dirv).normalized()
                rows = []
                segs = 4
                for k in range(segs + 1):
                    f = k / segs
                    c = base + dirv * (ll * f) + UP * (-ll * 0.22 * f * f)
                    hw = ll * 0.085 * sin(pi * (0.12 + 0.88 * f)) ** 0.8 + 0.004
                    rows.append([c + across * hw, c + normal * hw * 0.45, c - across * hw])
                p.strip(rows, lambda u, v, co, s=s: mix(mix(base_c, tip_c, 0.55 * s + 0.45 * u),
                                                        '#d6e070', 0.25 * u * u * (not dead)),
                        wind=lambda u, v, co, s=s: 0.32 + 0.6 * s + 0.12 * u)

    for j in range(fronds):
        a = j * 2.39996 + rnd.uniform(-.2, .2)
        L = h * rnd.uniform(0.36, 0.48)
        lift = rnd.choice([0.25, 0.45, 0.62, 0.78])
        frond(a, L, lift, rnd.uniform(0.5, 0.75))
    for j in range(3):
        frond(j * 2.1 + 0.7, h * 0.25, -0.15, 0.95, dead=True)
    for k in range(5):
        a = k * 1.3 + 0.4
        p.blob(o + Vector((cos(a) * 0.2, sin(a) * 0.2, -0.32 - 0.06 * (k % 2))), (0.13, 0.13, 0.15),
               lambda co: mix('#5c6a1c', '#8a7d2a', n3(co * 5) * .5 + .5), sub=2, wind=0.2)
    return finish(p)


@prop(dist=0.7)
def palm_a():
    return palm_tree('palm_a', 3, 6.2, 1.3, 13)


@prop(dist=0.7)
def palm_b():
    return palm_tree('palm_b', 11, 4.8, 2.0, 12)


def rock_shape(name, seed, scale, cuts=4):
    rnd = random.Random(seed)
    p = Prop(name)
    off = Vector((rnd.uniform(0, 50), rnd.uniform(0, 50), rnd.uniform(0, 50)))
    planes = []
    for _ in range(cuts):
        nrm = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-.2, 1))).normalized()
        planes.append((nrm, rnd.uniform(0.62, 0.82)))
    vs = p.blob((0, 0, 0), (1, 1, 1), '#ffffff', sub=4)
    for v in vs:
        u = v.co.normalized()
        r = 1 + 0.2 * fbm(u * 1.3 + off, 3) + 0.035 * n3(u * 6 + off)
        q = u * r
        for nrm, d in planes:
            k = q.dot(nrm)
            if k > d:
                q -= nrm * (k - d) * 0.9
        q = Vector((q.x * scale[0], q.y * scale[1], q.z * scale[2]))
        v.co = q
    lo = min(v.co.z for v in vs)
    for v in vs:
        v.co.z -= lo + scale[2] * 0.18
        if v.co.z < 0:
            v.co.z *= 0.3
    H = max(v.co.z for v in vs)
    p.paint(vs, lambda co: mix(mix('#8f877d', '#cfc8bb', smooth(-0.1, 1, co.z / H)), '#a59a8a',
                               0.35 * (n3(co * 2.5 + off) * .5 + .5)))
    return finish(p)


@prop(dist=0.5)
def rock_a():
    return rock_shape('rock_a', 1, (1.0, 0.8, 0.7))


@prop(dist=0.5)
def rock_b():
    return rock_shape('rock_b', 7, (1.2, 0.9, 0.55), 5)


@prop(dist=0.5)
def rock_c():
    return rock_shape('rock_c', 21, (0.8, 0.75, 1.05), 3)


@prop(dist=0.35)
def bush():
    rnd = random.Random(5)
    p = Prop('bush')
    H = 1.0
    lumps = [((0, 0, .42), .55), ((.45, .1, .32), .42), ((-.46, -.05, .3), .44), ((.12, -.3, .62), .38),
             ((-.2, .25, .7), .34), ((.3, .3, .55), .33), ((-.05, .0, .82), .3)]
    for (c, r) in lumps:
        off = Vector((rnd.random() * 9, rnd.random() * 9, rnd.random() * 9))
        p.blob(c, (r, r, r * .9), lambda co: mix(mix('#24572a', '#7db541', smooth(0, H, co.z)), '#3f7f2f',
                                                    0.4 * (n3(co * 7) * .5 + .5)),
               sub=3, wind=lambda co: 0.08 + 0.32 * smooth(0, H, co.z),
               warp=lambda u, off=off: 1 + 0.16 * n3(u * 3.2 + off) + 0.06 * n3(u * 9 + off), flat=0.0)
    return finish(p)


@prop(dist=0.12, strength=0.6)
def grass():
    rnd = random.Random(8)
    p = Prop('grass')
    for i in range(16):
        a = rnd.uniform(0, 2 * pi)
        r = rnd.uniform(0, 0.12)
        base = Vector((cos(a) * r, sin(a) * r, 0))
        h = rnd.uniform(0.3, 0.62)
        out = Vector((cos(a), sin(a), 0)) * rnd.uniform(0.1, 0.3)
        side = Vector((-sin(a), cos(a), 0))
        w = rnd.uniform(0.022, 0.035)
        rows = []
        for k in range(6):
            t = k / 5
            c = base + out * (t * t) + UP * (h * t * (1 - 0.15 * t))
            hw = w * (1 - t) + 0.002
            rows.append([c - side * hw, c + side * hw])
        p.strip(rows, lambda u, v, co: mix('#2f6b25', '#b6d65a', u ** 1.2), wind=lambda u, v, co: u ** 1.5)
    return finish(p)


@prop(dist=0.12, strength=0.5)
def flower():
    p = Prop('flower')
    rnd = random.Random(4)
    for i in range(3):
        a = i * 2.1
        base = Vector((cos(a) * 0.06, sin(a) * 0.06, 0))
        h = 0.32 + 0.1 * i
        top = base + Vector((0.05 * cos(a), 0.05 * sin(a), h))
        p.tube([base, base.lerp(top, .5) + Vector((0, 0, .02)), top], [0.012, 0.01, 0.008], '#3b7a2a', sides=4,
               wind=lambda t, aa, co, h=h: t * 0.9, cap=(False, False))
        for k in range(5):
            b = k * 2 * pi / 5 + a
            d = Vector((cos(b), sin(b), 0.25)).normalized()
            rows = [[top + d * 0.01 + Vector((-sin(b), cos(b), 0)) * s * 0.012 for s in (-1, 1)],
                    [top + d * 0.05 + Vector((-sin(b), cos(b), 0)) * s * 0.03 for s in (-1, 1)],
                    [top + d * 0.08 + Vector((0, 0, 0.01)) + Vector((-sin(b), cos(b), 0)) * s * 0.012 for s in
                     (-1, 1)]]
            p.strip(rows, '#ffffff', wind=1.0)
        p.blob(top + Vector((0, 0, 0.012)), (0.02, 0.02, 0.014), '#ffc928', sub=1, wind=1.0)
    return finish(p)


def cloud_shape(name, seed, width, tall=1.0):
    """Cumulus built from overlapping puffs: a flat base row and taller lobes in the middle."""
    rnd = random.Random(seed)
    p = Prop(name)
    puffs = []
    n = 7
    for i in range(n):
        f = i / (n - 1)
        r = (0.75 + 0.55 * sin(pi * f)) * rnd.uniform(0.85, 1.1)
        puffs.append(((f - 0.5) * width, rnd.uniform(-.5, .5), r * 0.45, r))
    for i in range(5):
        f = rnd.uniform(0.2, 0.8)
        r = (1.0 + 0.9 * sin(pi * f)) * rnd.uniform(0.8, 1.05) * tall
        puffs.append(((f - 0.5) * width * 0.8, rnd.uniform(-.4, .4), 0.6 + r * 0.75, r))
    for i in range(4):
        f = rnd.uniform(0.32, 0.68)
        r = rnd.uniform(0.7, 1.0) * tall
        puffs.append(((f - 0.5) * width * 0.6, rnd.uniform(-.3, .3), 1.6 * tall + r * 0.7, r))
    hi = max(z + r for x, y, z, r in puffs)
    for x, y, z, r in puffs:
        off = Vector((rnd.random() * 20, rnd.random() * 20, 0))
        p.blob((x, y, z), (r, r * 0.9, r * 0.92),
               lambda co: mix('#aebfd8', '#ffffff', smooth(-0.2, hi * 0.75, co.z)),
               sub=3, warp=lambda u, off=off: 1 + 0.05 * n3(u * 3 + off), flat=0.0)
    return finish(p)


@prop(dist=1.6, ground=False, strength=0.55)
def cloud_a():
    return cloud_shape('cloud_a', 2, 8)


@prop(dist=1.6, ground=False, strength=0.55)
def cloud_b():
    return cloud_shape('cloud_b', 9, 5, 0.8)


def parasol(name, color):
    p = Prop(name)
    H, R, ribs = 2.35, 1.35, 8
    p.tube([(0, 0, -0.3), (0, 0, H + 0.05)], [0.035, 0.03], '#f2efe6', sides=8)
    p.tube([(0, 0, 1.0), (0, 0, 1.12)], [0.05, 0.05], '#d9d4c8', sides=8)
    for i in range(ribs):
        a0, a1 = 2 * pi * i / ribs, 2 * pi * (i + 1) / ribs
        col = color if i % 2 == 0 else '#fff6e6'
        rows = []
        for k in range(9):
            s = k / 8
            row = []
            for j in range(7):
                u = j / 6
                a = a0 + (a1 - a0) * u
                belly = sin(pi * u)
                r = R * s * (1 - 0.05 * belly * s)
                z = H - 0.55 * R * s ** 1.7 - 0.04 * belly * s
                row.append((cos(a) * r, sin(a) * r, z))
            rows.append(row)
        p.strip(rows, col, wind=lambda u, v, co: 0.12 * u)
        # scalloped valance
        rows = []
        for k in range(2):
            row = []
            for j in range(7):
                u = j / 6
                a = a0 + (a1 - a0) * u
                r = R * (1 - 0.05 * sin(pi * u))
                z = H - 0.55 * R - 0.04 * sin(pi * u) - k * (0.11 + 0.07 * sin(pi * u))
                row.append((cos(a) * r, sin(a) * r, z))
            rows.append(row)
        p.strip(rows, col, wind=lambda u, v, co: 0.15 + 0.55 * u)
        a = a0
        p.tube([(0, 0, 1.1), (cos(a) * R * 0.55, sin(a) * R * 0.55, H - 0.55 * R * 0.55 ** 1.7 - 0.02)],
               [0.012, 0.012], '#e8e3d8', sides=4)
    p.blob((0, 0, H + 0.06), (0.06, 0.06, 0.07), '#fff6e6', sub=2)
    return finish(p)


@prop(dist=0.5)
def parasol_red():
    return parasol('parasol_red', '#e8432c')


@prop(dist=0.5)
def parasol_orange():
    return parasol('parasol_orange', '#ff9a26')


@prop(dist=0.5)
def parasol_teal():
    return parasol('parasol_teal', '#17b4c9')


@prop(dist=0.5, ground=False)
def sailboat():
    p = Prop('sailboat')
    L, B = 2.8, 0.95
    rows = []
    for i in range(13):
        f = i / 12
        x = (f - 0.5) * L
        w = B / 2 * (1 - abs(2 * f - 1) ** 2.4) ** 0.6 if f > 0.5 else B / 2 * (1 - (1 - 2 * f) ** 6) ** 0.4
        w = max(w, 0.01)
        sheer = 0.42 + 0.1 * (f - 0.5) ** 2 * 4 + 0.08 * f
        row = []
        for j in range(11):
            a = pi * j / 10
            y = cos(a) * w
            z = sheer - sin(a) * (0.62 - 0.2 * abs(f - 0.45))
            row.append((x, y, z))
        rows.append(row)
    def hull(u, v, co):
        if co.z < -0.02:
            return '#a8302f'
        if co.z < 0.08:
            return '#2c3e6b'
        return mix('#f4f1e8', '#ffffff', co.z)
    p.strip(rows, hull)
    deck = [[rows[i][0], ((rows[i][0][0], 0, rows[i][0][2] + 0.03)), rows[i][10]] for i in range(13)]
    p.strip(deck, '#c8925a')
    p.box((-0.25, 0, 0.58), (0.7, 0.46, 0.24), '#f4f1e8', bevel=0.05)
    mx = 0.25
    p.tube([(mx, 0, 0.4), (mx, 0, 3.6)], [0.035, 0.025], '#e9e4da', sides=6)
    p.tube([(mx, 0, 0.75), (-1.15, 0, 0.75)], [0.025, 0.02], '#c8925a', sides=5)
    # mainsail: luff on mast, foot on boom
    rows = []
    for i in range(9):
        u = i / 8
        row = []
        for j in range(9):
            v = j / 8
            top = Vector((mx, 0, 3.45))
            luff = Vector((mx, 0, 0.8)).lerp(top, v)
            leech = Vector((-1.12, 0, 0.8)).lerp(top, v)
            q = luff.lerp(leech, u)
            q.y += 0.28 * sin(pi * u) * (1 - v) ** 0.6
            row.append(q)
        rows.append(row)
    p.strip(rows, lambda u, v, co: '#e84b2f' if 0.18 < v < 0.3 else '#fffdf6',
            wind=lambda u, v, co: 0.55 * u * (1 - v * 0.5))
    rows = []
    for i in range(7):
        u = i / 6
        row = []
        for j in range(7):
            v = j / 6
            top = Vector((mx + 0.04, 0, 3.0))
            luff = Vector((1.38, 0, 0.55)).lerp(top, v)
            leech = Vector((mx + 0.15, 0.0, 0.62)).lerp(top, v)
            q = luff.lerp(leech, u)
            q.y += 0.2 * sin(pi * u) * (1 - v) ** 0.6
            row.append(q)
        rows.append(row)
    p.strip(rows, '#fffdf6', wind=lambda u, v, co: 0.5 * u * (1 - v * 0.5))
    p.strip([[(mx, 0, 3.6), (mx, 0, 3.42)], [(mx - 0.4, 0, 3.6), (mx - 0.4, 0, 3.42)]],
            '#ffcf21', wind=lambda u, v, co: u)
    return finish(p)


@prop(dist=0.25, ground=False, strength=0.4)
def gull():
    p = Prop('gull')
    p.blob((0, 0, 0), (0.24, 0.085, 0.085), '#ffffff', sub=2)
    p.blob((0.22, 0, 0.04), (0.075, 0.065, 0.065), '#ffffff', sub=2)
    p.cone((0.28, 0, 0.035), (0.37, 0, 0.025), 0.022, 0.004, '#ffb21f', sides=6)
    p.blob((0.255, 0.045, 0.06), (0.012, 0.012, 0.012), '#1b1b22', sub=1)
    p.blob((0.255, -0.045, 0.06), (0.012, 0.012, 0.012), '#1b1b22', sub=1)
    p.strip([[(-0.2, -0.05, 0.0), (-0.2, 0.05, 0.0)], [(-0.36, -0.07, 0.02), (-0.36, 0.07, 0.02)]], '#e7ecef')
    for s in (-1, 1):
        rows = []
        for k in range(7):
            f = k / 6
            y = s * (0.05 + 0.62 * f)
            z = 0.02 + 0.14 * sin(pi * f * 1.2) - 0.1 * f * f
            front = 0.11 - 0.05 * f - 0.1 * f ** 3
            back = -0.13 + 0.06 * f
            rows.append([(front, y, z), (back, y, z - 0.01)])
        p.strip(rows, lambda u, v, co: mix('#aab4bf', '#2b2f38', smooth(0.72, 0.95, u)) if u > 0.05 else '#e9eef2',
                wind=lambda u, v, co, s=s: s * u)
    return finish(p)


@prop(dist=0.3)
def crab():
    p = Prop('crab')
    shell = lambda co: mix('#c4371f', '#ff7a45', smooth(0.05, 0.2, co.z))
    p.blob((0, 0, 0.11), (0.17, 0.13, 0.075), shell, sub=3)
    for s in (-1, 1):
        p.tube([(0.08, s * 0.05, 0.15), (0.1, s * 0.06, 0.24)], [0.01, 0.008], '#d8482a', sides=5)
        p.blob((0.1, s * 0.06, 0.25), (0.024, 0.024, 0.024), '#fffef5', sub=2)
        p.blob((0.115, s * 0.065, 0.255), (0.012, 0.012, 0.012), '#141018', sub=1)
        p.tube([(0.1, s * 0.11, 0.1), (0.2, s * 0.2, 0.13), (0.27, s * 0.17, 0.12)], [0.022, 0.02, 0.02], '#e0502e',
               sides=6, wind=lambda t, a, co, s=s: s * 0.5 * t)
        p.blob((0.31, s * 0.17, 0.13), (0.07, 0.045, 0.05), shell, sub=2, wind=s * 0.5)
        for k in range(3):
            x = 0.05 - k * 0.07
            p.tube([(x, s * 0.11, 0.09), (x - 0.02, s * 0.22, 0.12), (x - 0.04, s * 0.27, 0.0)],
                   [0.014, 0.012, 0.006], '#d8482a', sides=5,
                   wind=lambda t, a, co, s=s, k=k: s * t * (1 if k % 2 else -1))
    return finish(p)


@prop(dist=0.3)
def surfboard():
    p = Prop('surfboard')
    vs = p.blob((0, 0, 1.05), (0.28, 0.05, 1.1), '#ffffff', sub=3,
                warp=lambda u: 1 - 0.25 * max(0, u.z) ** 4)
    p.paint(vs, lambda co: '#ff6f3c' if abs(co.x) < 0.05 else ('#29b6d6' if co.z > 1.6 else '#fff8e8'))
    return finish(p)


@prop(dist=0.6)
def lifeguard():
    p = Prop('lifeguard')
    wood, red, white = '#d9a56b', '#e8432c', '#fffaf0'
    for x in (-0.7, 0.7):
        for y in (-0.6, 0.6):
            p.tube([(x * 1.1, y * 1.1, 0), (x, y, 1.6)], [0.07, 0.06], wood, sides=6)
    p.box((0, 0, 1.65), (1.9, 1.7, 0.12), wood, bevel=0.02)
    p.box((0, 0.25, 2.35), (1.5, 1.1, 1.3), lambda co: red if co.z > 2.6 else white, bevel=0.04)
    p.box((0, -0.32, 2.4), (1.0, 0.04, 0.55), '#3c4f74', bevel=0.01)
    roof = [[(-1.0, -0.6, 3.05), (-1.0, 0.95, 3.15)], [(1.0, -0.6, 3.05), (1.0, 0.95, 3.15)]]
    p.strip(roof, red)
    p.box((0, 0.17, 3.12), (2.05, 1.65, 0.06), red, bevel=0.02)
    for x in (-0.9, 0.9):
        p.tube([(x, -0.8, 1.7), (x, -0.8, 2.25)], [0.03, 0.03], white, sides=5)
    p.tube([(-0.9, -0.8, 2.22), (0.9, -0.8, 2.22)], [0.03, 0.03], white, sides=5)
    for k in range(6):
        z = 0.25 * k + 0.1
        p.box((0, -1.0 - 0.28 * (5 - k) * 0.6, z), (0.6, 0.2, 0.05), wood)
    p.tube([(0.8, 0.8, 3.1), (0.8, 0.8, 4.2)], [0.025, 0.02], white, sides=5)
    p.strip([[(0.8, 0.8, 4.18), (0.8, 0.8, 3.82)], [(1.5, 0.8, 4.2), (1.5, 0.8, 3.86)]],
            lambda u, v, co: red if v < 0.5 else '#ffcf21', wind=lambda u, v, co: u)
    p.blob((0, 0.25, 1.85), (0.5, 0.03, 0.2), '#ff9a26', sub=2)
    return finish(p)


@prop(dist=0.35)
def sandcastle():
    p = Prop('sandcastle')
    sand = lambda co: mix('#c99a5c', '#efcf91', smooth(0, 0.8, co.z) * 0.7 + 0.3 * (n3(co * 14) * .5 + .5))
    p.blob((0, 0, 0), (0.75, 0.55, 0.18), sand, sub=3, flat=0.0)
    for (x, y, r, h) in [(-0.35, 0.1, 0.17, 0.62), (0.38, 0.08, 0.15, 0.52), (0.0, 0.18, 0.2, 0.85),
                         (-0.1, -0.22, 0.12, 0.4)]:
        p.tube([(x, y, 0), (x, y, h)], [r * 1.12, r], lambda t, aa, co: sand(co), sides=12,
               shape=lambda a, t: 1 + 0.04 * cos(6 * a) * t, cap=(False, True))
        for k in range(6):
            a = k * pi / 3
            p.box((x + cos(a) * r * 0.85, y + sin(a) * r * 0.85, h + 0.04), (0.06, 0.06, 0.08), sand, rot=a)
    p.box((0, 0.1, 0.22), (0.7, 0.12, 0.36), sand, bevel=0.02)
    p.tube([(0, 0.18, 0.85), (0, 0.18, 1.12)], [0.008, 0.008], '#f2efe6', sides=4)
    p.strip([[(0, 0.18, 1.12), (0, 0.18, 1.0)], [(0.17, 0.18, 1.1), (0.17, 0.18, 1.02)]], '#ff3e26',
            wind=lambda u, v, co: u)
    for k in range(5):
        a = k * 1.3
        p.blob((cos(a) * 0.62, sin(a) * 0.45 - 0.05, 0.03), (0.035, 0.03, 0.012), '#ffd9c2', sub=1)
    return finish(p)


@prop(dist=0.3, ground=False)
def beachball():
    p = Prop('beachball')
    cols = ['#ff3e26', '#fffaf0', '#2b8cff', '#fffaf0', '#ffcf21', '#fffaf0']
    vs = p.blob((0, 0, 0), (0.3, 0.3, 0.3), '#ffffff', sub=4)

    def gore(co):
        if abs(co.z) > 0.27:
            return '#fffaf0'
        a = math.atan2(co.y, co.x) % (2 * pi)
        return cols[int(a / (pi / 3)) % 6]
    p.paint(vs, gore)
    return finish(p)


# ===========================================================================
#  Canyon
# ===========================================================================
def mesa_shape(name, seed, R, H, lobes=1.0):
    rnd = random.Random(seed)
    p = Prop(name)
    off = Vector((rnd.random() * 40, rnd.random() * 40, 0))
    bands = ['#8e3f2a', '#b8553a', '#d9784a', '#a9472f', '#e89a62', '#c4613f', '#f2b57c']
    A, Z = 56, 30
    rows = []
    for k in range(Z + 1):
        z = H * k / Z
        row = []
        for i in range(A + 1):
            a = 2 * pi * i / A
            u = Vector((cos(a), sin(a), 0))
            base = 1 + 0.28 * lobes * fbm(u * 1.1 + off, 3)
            step = 0.05 * math.floor(z / H * 5)
            r = R * base * (1 - 0.1 * z / H - step)
            r *= 1 + 0.06 * n3(Vector((cos(a) * 3, sin(a) * 3, z * 0.25)) + off)
            r *= 1 + 0.55 * max(0, 1 - z / (0.28 * H)) ** 2
            row.append((cos(a) * r, sin(a) * r, z if k < Z else H + 0.05 * n3(u * 4 + off)))
        rows.append(row)

    def col(u, v, co):
        h = co.z / H + 0.03 * n3(co * 1.5 + off)
        c = lin(bands[int(h * 9) % len(bands)])
        c = mix(c, lin(bands[(int(h * 9) + 1) % len(bands)]), smooth(0.7, 1, (h * 9) % 1))
        return mix(c, '#7a3524', 0.25 * (n3(co * 4 + off) * .5 + .5))
    p.strip(rows, col)
    top = rows[-1]
    c = sum((Vector(q) for q in top[:-1]), Vector()) / A
    cv = p.vert(c + Vector((0, 0, 0.05)), '#c98a52')
    ring = [p.vert(q, mix('#c98a52', '#a8653a', n3(Vector(q) * 2) * .5 + .5)) for q in top[:-1]]
    rim = rows[-1]
    for i in range(A):
        p.face([ring[i], ring[(i + 1) % A], cv])
    # scrub tufts on top
    for i in range(6):
        a = rnd.uniform(0, 2 * pi)
        r = rnd.uniform(0, R * 0.5)
        p.blob((cos(a) * r, sin(a) * r, H), (0.35, 0.35, 0.2), '#7f8a3a', sub=2)
    return finish(p)


@prop(dist=1.2)
def mesa_a():
    return mesa_shape('mesa_a', 4, 4.2, 4.6)


@prop(dist=1.2)
def mesa_b():
    return mesa_shape('mesa_b', 12, 1.7, 6.0, 0.6)


@prop(dist=0.4)
def cactus_a():
    p = Prop('cactus_a')
    ribs = lambda a, t: 1 + 0.08 * cos(12 * a)
    col = lambda t, a, co: mix('#2d6338', '#6aa553', 0.5 + 0.5 * cos(12 * a) * 0.8 + 0.2 * t)
    H = 3.2
    p.tube([(0, 0, -0.1)] + [(0.03 * sin(k), 0, H * k / 10) for k in range(1, 11)],
           [0.27] + [0.25 - 0.02 * (k / 10) ** 4 for k in range(1, 11)], col, sides=24, shape=ribs)
    for s, z0, h in ((1, 1.1, 1.2), (-1, 1.6, 0.9)):
        pts = []
        for k in range(11):
            t = k / 10
            a = t * pi / 2
            pts.append((s * (0.2 + 0.45 * (1 - cos(a))), 0, z0 + 0.45 * sin(a) + max(0, t - 0.5) * 2 * h))
        p.tube(pts, [0.16 - 0.01 * t for t in range(11)], col, sides=18, shape=ribs)
    for k in range(4):
        a = k * pi / 2 + 0.3
        p.blob((cos(a) * 0.16, sin(a) * 0.16, H + 0.12), (0.06, 0.06, 0.05), '#ff7fb0', sub=2)
    return finish(p)


@prop(dist=0.35)
def cactus_b():
    p = Prop('cactus_b')
    rnd = random.Random(3)
    pads = [((0, 0, 0.35), 0.0, 0.4), ((0.25, 0, 0.85), 0.5, 0.32), ((-0.22, 0, 0.82), -0.45, 0.3),
            ((0.42, 0, 1.25), 0.2, 0.24), ((-0.02, 0, 1.2), -0.1, 0.27)]
    for (c, tilt, r) in pads:
        vs = p.blob((0, 0, 0), (r * 0.8, r * 0.22, r), lambda co: '#ffffff', sub=3)
        m = Matrix.Rotation(tilt, 3, 'Y') @ Matrix.Rotation(rnd.uniform(-.5, .5), 3, 'Z')
        for v in vs:
            v.co = Vector(c) + m @ v.co
        p.paint(vs, lambda co, c=c: mix('#3f7d3a', '#86b955', smooth(c[2] - 0.3, c[2] + 0.3, co.z)))
        p.blob(Vector(c) + m @ Vector((0, 0, r * 0.95)), (0.05, 0.05, 0.05), '#ffb627', sub=1)
    return finish(p)


@prop(dist=0.2, ground=False, strength=0.5)
def tumbleweed():
    p = Prop('tumbleweed')
    rnd = random.Random(6)
    for i in range(46):
        a = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))).normalized()
        b = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))).normalized()
        pts = []
        for k in range(7):
            t = k / 6
            q = a.slerp(b, t) if a.dot(b) > -0.95 else a
            q = q * (0.38 + 0.08 * sin(t * pi) + rnd.uniform(-.02, .02))
            pts.append(q)
        p.tube(pts, [0.012] * 7, lambda t, aa, co: mix('#8c6a3e', '#d8b885', t * 0.5 + 0.5 * (co.z + .4)), sides=3)
    return finish(p)


@prop(dist=0.6)
def windmill():
    p = Prop('windmill')
    steel = '#b8b4ae'
    H = 6.2
    for x in (-1, 1):
        for y in (-1, 1):
            p.tube([(x * 0.9, y * 0.9, 0), (x * 0.12, y * 0.12, H)], [0.04, 0.03], steel, sides=5)
    for k in range(6):
        z = k * H / 6 + 0.3
        w = 0.9 - (0.78 * z / H)
        for (a, b) in [((-w, -w), (w, -w)), ((w, -w), (w, w)), ((w, w), (-w, w)), ((-w, w), (-w, -w))]:
            p.tube([(a[0], a[1], z), (b[0], b[1], z)], [0.02, 0.02], steel, sides=4)
    p.box((0, 0, H + 0.1), (0.5, 0.5, 0.2), '#8a8580', bevel=0.03)
    p.box((0, 0.1, H + 0.35), (0.22, 0.9, 0.22), '#9a3a2e', bevel=0.04)
    p.tube([(0, 0.4, H + 0.35), (0, 1.6, H + 0.4)], [0.03, 0.03], steel, sides=5)
    p.strip([[(0, 1.3, H + 0.75), (0, 1.3, H + 0.05)], [(0, 2.0, H + 0.85), (0, 2.0, H - 0.05)]],
            lambda u, v, co: '#e8432c' if 0.35 < v < 0.65 else '#f4efe2')
    p.tube([(0.3, 0.6, 0), (0.3, 0.6, 1.1)], [0.6, 0.6], '#7a6f66', sides=14, cap=(False, True))
    return finish(p)


@prop(dist=0.4, ground=False)
def windmill_rotor():
    p = Prop('windmill_rotor')
    p.blob((0, 0, 0), (0.18, 0.2, 0.18), '#8a8580', sub=2)
    for k in range(16):
        a = 2 * pi * k / 16
        rows = []
        for j in range(4):
            r = 0.25 + 1.15 * j / 3
            row = []
            for s in (-1, 1):
                b = a + s * 0.085
                row.append((cos(b) * r, -0.06 * s - 0.08 * j / 3, sin(b) * r))
            rows.append(row)
        p.strip(rows, lambda u, v, co: mix('#d9d5cf', '#9a958f', u * 0.6) if (k % 4) else mix('#e8432c', '#b8352a', u))
    ring = [(cos(2 * pi * k / 40) * 0.95, -0.05, sin(2 * pi * k / 40) * 0.95) for k in range(41)]
    p.tube(ring, [0.02] * 41, '#8a8580', sides=4, cap=(False, False))
    return finish(p)


# ===========================================================================
#  Alpine and frost
# ===========================================================================
def pine_tree(name, seed, H, snow):
    rnd = random.Random(seed)
    p = Prop(name)
    p.tube([(0, 0, -0.1), (0, 0, H * 0.45)], [H * 0.05, H * 0.03], '#5a3a2a', sides=8)
    tiers = 6
    for k in range(tiers):
        f = k / (tiers - 1)
        top = H * (0.32 + 0.68 * (k + 1) / tiers) + H * 0.04
        bot = H * (0.12 + 0.62 * k / tiers)
        R = H * (0.34 - 0.24 * f) * rnd.uniform(0.92, 1.05)
        ph = rnd.uniform(0, 6)
        A = 36
        rows = []
        for j in range(5):
            s = j / 4
            row = []
            for i in range(A + 1):
                a = 2 * pi * i / A
                jag = 1 + 0.16 * cos(9 * a + ph) * s ** 2
                r = R * s * jag
                z = top - (top - bot) * s ** 0.9 - 0.12 * H * 0.05 * (1 - cos(9 * a + ph)) * s ** 3
                row.append((cos(a) * r, sin(a) * r, z))
            rows.append(row)
        p.strip(rows, lambda u, v, co, f=f: mix(mix('#123d33', '#2f7a52', u ** 0.8), '#1a5040', 0.3 * f + 0.2 * (
                n3(co * 3) * .5 + .5)), wind=lambda u, v, co: 0.35 * (co.z / H) ** 2 + 0.1 * u)
        if snow:
            rows = []
            for j in range(4):
                s = j / 3 * 0.8
                row = []
                for i in range(A + 1):
                    a = 2 * pi * i / A
                    jag = 1 + 0.16 * cos(9 * a + ph) * s ** 2
                    edge = s * (1 + 0.15 * n3(Vector((cos(a) * 2, sin(a) * 2, k))))
                    r = R * edge * jag
                    z = top - (top - bot) * edge ** 0.9 + 0.045 * H * (1 - s * 0.6)
                    row.append((cos(a) * r, sin(a) * r, z))
                rows.append(row)
            p.strip(rows, lambda u, v, co: mix('#dfeaf7', '#ffffff', 1 - u * 0.6),
                    wind=lambda u, v, co: 0.35 * (co.z / H) ** 2)
    return finish(p)


@prop(dist=0.6)
def pine():
    return pine_tree('pine', 2, 4.2, False)


@prop(dist=0.6)
def pine_snow():
    return pine_tree('pine_snow', 2, 4.2, True)


def mountain_shape(name, seed, R, H, snowline, peaks=1, fuji=False, volcano=False):
    rnd = random.Random(seed)
    p = Prop(name)
    off = Vector((rnd.random() * 50, rnd.random() * 50, 0))
    A, N = 96, 28
    centers = [(0, 0, 1.0)] + [(rnd.uniform(-.45, .45) * R, rnd.uniform(-.1, .2) * R, rnd.uniform(.55, .8))
                                for _ in range(peaks - 1)]

    def height(x, y):
        h = 0
        for cx, cy, s in centers:
            d = sqrt((x - cx) ** 2 + (y - cy) ** 2) / (R * (0.75 + 0.25 * s))
            if fuji or volcano:
                prof = max(0, 1 - d) ** 1.6
            else:
                prof = max(0, 1 - d) ** 1.25
            h = max(h, H * s * prof)
        q = Vector((x, y, 0)) / R * 3 + off
        if fuji or volcano:
            h *= 1 + 0.05 * n3(q * 2)
        else:
            rid = noise.ridged_multi_fractal(q, 1.0, 2.0, 4, 1.0, 2.0, noise_basis='PERLIN_ORIGINAL')
            h *= 0.78 + 0.18 * rid
        if fuji or volcano:
            d0 = sqrt(x * x + y * y) / R
            crater = 0.09 if volcano else 0.05
            if d0 < crater:
                h = H * (0.86 if fuji else 0.8) - H * 0.12 * (1 - d0 / crater)
            elif d0 < crater * 1.8:
                h = min(h, H * (0.86 if fuji else 0.8) + H * 0.02)
        return h
    rows = []
    for j in range(N + 1):
        s = (j / N) ** 1.3
        row = []
        for i in range(A + 1):
            a = 2 * pi * i / A
            x, y = cos(a) * R * 1.15 * s, sin(a) * R * 0.75 * s
            row.append((x, y, height(x, y) - 0.4 * s))
        rows.append(row)

    def col(u, v, co):
        n = n3(co * 0.6 + off)
        z = co.z / H
        if volcano:
            c = mix('#3a2630', '#5b3a3a', smooth(0, .8, z) + 0.2 * n)
            return mix(c, '#2a1c24', 0.3 * (n3(co * 2.2 + off) * .5 + .5))
        rock = mix('#5f6f88', '#8792a8', 0.5 + 0.5 * n)
        base = mix('#4e7a5c', rock, smooth(0.1, 0.4, z + 0.1 * n))
        sn = smooth(snowline - 0.04, snowline + 0.04, z + 0.08 * n + (0.05 * n3(co * 3) if fuji else 0))
        return mix(base, mix('#dfe9f7', '#ffffff', z), sn)
    glow = None
    if volcano:
        ch = [rnd.uniform(0, 2 * pi) for _ in range(4)]

        def glow(u, v, co):
            d = sqrt(co.x ** 2 + co.y ** 2) / R
            a = math.atan2(co.y / 0.75, co.x / 1.15)
            g = 0
            for c in ch:
                w = (a - c - 1.4 * d) % (2 * pi)
                w = min(w, 2 * pi - w)
                g = max(g, smooth(0.09 + 0.05 * d, 0.0, w) * smooth(0.75, 0.25, d) * smooth(0.04, 0.12, d))
            if d < 0.1:
                g = max(g, smooth(0.1, 0.0, d))
            return g
    grid = p.strip(rows, col, glow=glow or 0.0)
    for v in p.bm.verts:
        if v[p.G] > 0.05:
            c = mix(lin('#5b3a3a'), lin('#ff7a1a'), smooth(0.05, 0.6, v[p.G]))
            v[p.C] = (c[0], c[1], c[2], 1)
    return finish(p)


@prop(dist=3.0, strength=0.6)
def mountain_a():
    return mountain_shape('mountain_a', 3, 10, 8.5, 0.6, peaks=3)


@prop(dist=3.0, strength=0.6)
def mountain_b():
    return mountain_shape('mountain_b', 17, 13, 6.5, 0.7, peaks=2)


@prop(dist=3.0, strength=0.5)
def fuji():
    return mountain_shape('fuji', 5, 13, 8, 0.62, fuji=True)


@prop(dist=3.0, strength=0.6)
def volcano():
    return mountain_shape('volcano', 9, 13, 9.5, 2, volcano=True)


@prop(dist=0.5)
def snowman():
    p = Prop('snowman')
    snow = lambda co: mix('#cfdcf0', '#ffffff', smooth(0, 1.6, co.z))
    p.blob((0, 0, 0.38), (0.45, 0.45, 0.42), snow, sub=3, flat=0.02)
    p.blob((0, 0, 0.98), (0.33, 0.33, 0.31), snow, sub=3)
    p.blob((0, 0, 1.45), (0.23, 0.23, 0.22), snow, sub=3)
    for s in (-1, 1):
        p.blob((0.09 * s, -0.19, 1.52), (0.025, 0.025, 0.025), '#1b1820', sub=1)
        p.tube([(0.27 * s, 0, 1.05), (0.55 * s, -0.05, 1.3), (0.68 * s, -0.05, 1.45)], [0.025, 0.018, 0.01],
               '#5a3a26', sides=4)
    p.cone((0, -0.2, 1.45), (0, -0.42, 1.43), 0.04, 0.004, '#ff7f1e', sides=8)
    for z in (0.85, 1.0, 1.15):
        p.blob((0, -0.32 + abs(z - 1) * 0.3, z), (0.028, 0.02, 0.028), '#1b1820', sub=1)
    p.tube([(0, 0, 1.62), (0, 0, 1.66)], [0.3, 0.3], '#22202c', sides=16)
    p.tube([(0, 0, 1.66), (0, 0, 1.95)], [0.18, 0.19], '#22202c', sides=16)
    p.tube([(0, 0, 1.68), (0, 0, 1.73)], [0.185, 0.185], '#d6283a', sides=16, cap=(False, False))
    ring = [(cos(2 * pi * k / 20) * 0.22, sin(2 * pi * k / 20) * 0.22, 1.26) for k in range(21)]
    p.tube(ring, [0.06] * 21, '#d6283a', sides=6, cap=(False, False))
    p.strip([[(0.12, -0.18, 1.24), (0.2, -0.16, 1.24)], [(0.16, -0.25, 1.0), (0.24, -0.23, 1.0)],
             [(0.25, -0.3, 0.8), (0.33, -0.28, 0.8)]], lambda u, v, co: '#d6283a' if (u * 4) % 2 < 1.2 else '#ffffff',
            wind=lambda u, v, co: u)
    return finish(p)


def chalet_shape(name, snow):
    p = Prop(name)
    wood = lambda co: mix('#8a5230', '#b0703f', 0.5 + 0.5 * sin(co.z * 28))
    p.box((0, 0, 0.3), (3.2, 2.6, 0.6), '#8f8a86', bevel=0.04)
    p.box((0, 0, 1.4), (3.0, 2.4, 1.7), wood, bevel=0.03)
    for x in (-0.8, 0.8):
        p.box((x, -1.22, 1.45), (0.6, 0.06, 0.6), '#ffd27a', glow=0.6)
        p.box((x, -1.24, 1.45), (0.66, 0.04, 0.05), '#5a3220')
        p.box((x, -1.24, 1.45), (0.05, 0.04, 0.66), '#5a3220')
        p.box((x, -1.28, 1.08), (0.7, 0.12, 0.12), '#e8432c')
        for k in range(3):
            p.blob((x - 0.2 + k * 0.2, -1.3, 1.18), (0.08, 0.06, 0.07), '#ff6fa0', sub=1)
    p.box((0, -1.22, 0.95), (0.6, 0.06, 1.0), '#5a3220', bevel=0.02)
    roof_col = '#ffffff' if snow else '#7a2e26'
    for s in (-1, 1):
        rows = [[(-1.95, 0, 3.25), (1.95, 0, 3.25)], [(-1.95, s * 1.75, 1.95), (1.95, s * 1.75, 1.95)]]
        p.strip(rows, roof_col)
        rows = [[(-1.95, 0, 3.15), (1.95, 0, 3.15)], [(-1.95, s * 1.75, 1.85), (1.95, s * 1.75, 1.85)]]
        p.strip(rows, '#5a3220')
    for x in (-1.5, 1.5):
        tri = [p.vert((x, -1.2, 2.25), wood(Vector((0, 0, 2.3)))), p.vert((x, 1.2, 2.25), wood(Vector((0, 0, 2.3)))),
               p.vert((x, 0, 3.15), wood(Vector((0, 0, 3))))]
        p.face(tri)
    p.box((0.9, 0.6, 3.1), (0.4, 0.4, 0.9), '#8f8a86', bevel=0.03)
    if snow:
        p.blob((0.9, 0.6, 3.56), (0.24, 0.24, 0.08), '#ffffff', sub=2)
    return finish(p)


@prop(dist=0.7)
def chalet():
    return chalet_shape('chalet', False)


@prop(dist=0.7)
def chalet_snow():
    return chalet_shape('chalet_snow', True)


@prop(dist=0.2, ground=False, strength=0.3)
def butterfly():
    p = Prop('butterfly')
    p.blob((0, 0, 0), (0.012, 0.06, 0.012), '#2a2024', sub=1)
    for s in (-1, 1):
        for (y0, y1, r) in ((0.0, 0.05, 0.075), (-0.01, -0.05, 0.055)):
            rows = []
            for k in range(4):
                f = k / 3
                rows.append([(s * (0.01 + r * f), y0 + (y1 - y0) * f - r * 0.4 * sin(pi * f), 0),
                             (s * (0.01 + r * f), y0 + (y1 - y0) * f + r * 0.4 * sin(pi * f), 0)])
            p.strip(rows, lambda u, v, co: mix('#ffffff', '#2a2024', smooth(0.7, 1.0, u)),
                    wind=lambda u, v, co, s=s: s * (0.3 + 0.7 * u))
    return finish(p)


# ===========================================================================
#  Harbor
# ===========================================================================
def building_shape(name, seed, w, d, h, body, crown=None):
    rnd = random.Random(seed)
    p = Prop(name)
    p.box((0, 0, h / 2), (w, d, h), body, bevel=0.06)
    rows = int((h - 0.6) / 0.62)
    for face_y, cols in ((-d / 2 - 0.02, int(w / 0.5)), ):
        for r in range(rows):
            for c in range(cols):
                x = -w / 2 + (c + 0.5) * w / cols
                z = 0.6 + r * 0.62
                on = rnd.random()
                lit = on > 0.42
                col = rnd.choice(['#ffd27a', '#ffe3a3', '#9fe8ff', '#ffb36b']) if lit else '#1f2148'
                p.box((x, face_y, z), (w / cols * 0.55, 0.03, 0.34), col, glow=(0.45 + 0.55 * rnd.random()) if lit else 0)
    for c in range(int(d / 0.5)):
        for r in range(rows):
            if rnd.random() < 0.5:
                x = w / 2 + 0.02
                y = -d / 2 + (c + 0.5) * d / int(d / 0.5)
                p.box((x, y, 0.6 + r * 0.62), (0.03, d / int(d / 0.5) * 0.55, 0.34), '#ffd27a', glow=0.7)
    p.box((0, 0, h + 0.06), (w + 0.12, d + 0.12, 0.12), mix(body, '#000000', 0.3), bevel=0.02)
    if crown == 'tank':
        for x in (-0.25, 0.25):
            for y in (-0.25, 0.25):
                p.tube([(x + w * 0.2, y, h), (x * 0.8 + w * 0.2, y * 0.8, h + 0.6)], [0.03, 0.03], '#3a2f3a', sides=4)
        p.tube([(w * 0.2, 0, h + 0.6), (w * 0.2, 0, h + 1.3)], [0.38, 0.38], '#7a5a4a', sides=12)
        p.cone((w * 0.2, 0, h + 1.3), (w * 0.2, 0, h + 1.65), 0.42, 0.02, '#4a3a3a')
    elif crown == 'spire':
        p.box((0, 0, h + 0.5), (w * 0.7, d * 0.7, 1.0), body, bevel=0.04)
        p.box((0, 0, h + 1.3), (w * 0.4, d * 0.4, 0.6), body, bevel=0.04)
        p.cone((0, 0, h + 1.6), (0, 0, h + 3.4), 0.12, 0.01, '#c9c3d8')
        p.blob((0, 0, h + 3.45), (0.07, 0.07, 0.07), '#ff3355', glow=1.0)
    elif crown == 'antenna':
        p.tube([(0.3, 0, h), (0.3, 0, h + 1.6)], [0.04, 0.02], '#8a86a0', sides=5)
        p.blob((0.3, 0, h + 1.62), (0.06, 0.06, 0.06), '#ff3355', glow=1.0)
        p.box((-0.4, 0.1, h + 0.25), (0.6, 0.5, 0.4), '#4a4a6a', bevel=0.03)
    elif crown == 'neon':
        p.box((0, -d / 2 - 0.05, h + 0.45), (w * 0.8, 0.08, 0.7), '#ff4fa8', glow=1.0)
    return finish(p)


@prop(dist=0.8)
def building_a():
    return building_shape('building_a', 1, 2.4, 2.0, 8.5, '#3d3a7c', 'antenna')


@prop(dist=0.8)
def building_b():
    return building_shape('building_b', 2, 4.0, 2.4, 5.6, '#2e2c60', 'tank')


@prop(dist=0.8)
def building_c():
    return building_shape('building_c', 3, 2.8, 2.4, 10.5, '#55408a', 'spire')


@prop(dist=0.8)
def building_d():
    return building_shape('building_d', 4, 3.2, 2.0, 4.2, '#6b3f6e', 'neon')


@prop(dist=0.8)
def lighthouse():
    p = Prop('lighthouse')
    H = 6.5
    n = 20
    pts = [(0, 0, H * k / n) for k in range(n + 1)]
    rads = [0.9 - 0.32 * k / n for k in range(n + 1)]
    p.tube(pts, rads, lambda t, a, co: '#e23b35' if int(t * 5) % 2 else '#fff8ee', sides=24)
    p.tube([(0, 0, H), (0, 0, H + 0.12)], [0.85, 0.85], '#2b2a3a', sides=24)
    for k in range(16):
        a = 2 * pi * k / 16
        p.tube([(cos(a) * 0.8, sin(a) * 0.8, H + 0.12), (cos(a) * 0.8, sin(a) * 0.8, H + 0.45)], [0.015, 0.015],
               '#2b2a3a', sides=4)
    ring = [(cos(2 * pi * k / 32) * 0.8, sin(2 * pi * k / 32) * 0.8, H + 0.45) for k in range(33)]
    p.tube(ring, [0.02] * 33, '#2b2a3a', sides=4, cap=(False, False))
    p.tube([(0, 0, H + 0.12), (0, 0, H + 1.05)], [0.48, 0.48], '#fff2b0', sides=16, glow=1.0)
    for k in range(6):
        a = 2 * pi * k / 6
        p.tube([(cos(a) * 0.5, sin(a) * 0.5, H + 0.12), (cos(a) * 0.5, sin(a) * 0.5, H + 1.05)], [0.03, 0.03],
               '#2b2a3a', sides=4)
    p.cone((0, 0, H + 1.05), (0, 0, H + 1.6), 0.58, 0.05, '#e23b35', sides=16)
    p.blob((0, 0, H + 1.65), (0.08, 0.08, 0.08), '#2b2a3a', sub=1)
    p.box((0, -0.85, 0.6), (0.5, 0.1, 1.0), '#3a2a2a', bevel=0.02)
    p.box((0, -0.86, 3.5), (0.3, 0.06, 0.45), '#ffd27a', glow=0.8)
    p.blob((0, 0, 0), (1.6, 1.4, 0.5), lambda co: mix('#4a4a5a', '#7a7a8a', n3(co * 2) * .5 + .5), sub=3,
           warp=lambda u: 1 + 0.15 * n3(u * 3), flat=0.0)
    return finish(p)


@prop(dist=1.0, ground=False)
def bridge():
    p = Prop('bridge')
    red = '#e0605f'
    L, T, Z = 40.0, 9.5, 2.2
    p.box((0, 0, Z), (L, 1.6, 0.3), '#5a3b56', bevel=0.04)
    p.box((0, -0.82, Z + 0.25), (L, 0.06, 0.2), red)
    for x in (-T, T):
        for y in (-0.75, 0.75):
            p.tube([(x, y, -1), (x, y * 0.85, 9.6)], [0.22, 0.17], red, sides=6)
        for z in (Z + 1.2, 6.0, 9.3):
            p.box((x, 0, z), (0.3, 1.6, 0.3), red, bevel=0.03)
    for y in (-0.72, 0.72):
        pts = []
        for k in range(61):
            x = -L / 2 + L * k / 60
            if abs(x) <= T:
                z = Z + 0.6 + (9.4 - Z - 0.6) * (x / T) ** 2
            else:
                z = 9.4 - (abs(x) - T) / (L / 2 - T) * (9.4 - Z - 0.4)
            pts.append((x, y, z))
        p.tube(pts, [0.06] * 61, red, sides=5, cap=(False, False))
        for k in range(1, 60, 2):
            x, yy, z = pts[k]
            if z - Z > 0.4:
                p.tube([(x, y, Z), (x, y, z)], [0.015, 0.015], red, sides=3, cap=(False, False))
            if k % 4 == 1:
                p.blob((x, y, z + 0.08), (0.07, 0.07, 0.07), '#fff2c0', sub=1, glow=1.0)
    return finish(p)


@prop(dist=0.4)
def lamp():
    p = Prop('lamp')
    p.tube([(0, 0, 0), (0, 0, 3.0)], [0.07, 0.045], '#2b2a40', sides=8)
    p.tube([(0, 0, 3.0), (0.05, 0, 3.25), (0.35, 0, 3.32)], [0.045, 0.04, 0.035], '#2b2a40', sides=6)
    p.cone((0.42, 0, 3.32), (0.42, 0, 3.05), 0.06, 0.18, '#2b2a40', sides=10)
    p.blob((0.42, 0, 3.06), (0.11, 0.11, 0.06), '#fff0b8', sub=2, glow=1.0)
    p.tube([(0, 0, 0), (0, 0, 0.3)], [0.14, 0.11], '#2b2a40', sides=8)
    return finish(p)


# ===========================================================================
#  Sakura
# ===========================================================================
@prop(dist=0.9)
def sakura():
    rnd = random.Random(14)
    p = Prop('sakura')
    bark = lambda t, a, co: mix('#3b2530', '#6b4448', 0.5 + 0.5 * n3(co * 5))
    trunk = [(0.15 * sin(k * 0.6), 0, 2.2 * k / 6) for k in range(7)]
    p.tube(trunk, [0.32 - 0.03 * k for k in range(7)], bark, sides=12)
    tips = []

    def branch(start, d, L, r, depth):
        pts = [start]
        q = Vector(start)
        dd = d.normalized()
        for k in range(5):
            dd = (dd + Vector((rnd.uniform(-.2, .2), rnd.uniform(-.2, .2), 0.06))).normalized()
            q = q + dd * (L / 5)
            pts.append(q.copy())
        p.tube(pts, [r * (1 - 0.6 * k / 5) for k in range(6)], bark, sides=8,
               wind=lambda t, a, co: 0.08 * depth + 0.1 * t)
        if depth < 2:
            for s in (-1, 1):
                nd = (dd + Vector((s * rnd.uniform(.4, .8), rnd.uniform(-.4, .4), rnd.uniform(0.1, .5)))).normalized()
                branch(pts[3 + depth % 2], nd, L * 0.62, r * 0.55, depth + 1)
        tips.append((q, depth))
    for a in (0.3, 2.2, 4.1, 5.5):
        d = Vector((cos(a), sin(a) * 0.6, rnd.uniform(0.7, 1.1)))
        branch(trunk[-1], d, rnd.uniform(1.6, 2.1), 0.17, 0)
    for (q, depth) in tips:
        for k in range(2 if depth == 2 else 1):
            c = q + Vector((rnd.uniform(-.3, .3), rnd.uniform(-.3, .3), rnd.uniform(0, .3)))
            r = rnd.uniform(0.55, 0.85)
            off = Vector((rnd.random() * 9, rnd.random() * 9, 0))
            p.blob(c, (r, r * 0.85, r * 0.75),
                   lambda co, c=c, r=r: mix(mix('#d9658e', '#f8a9c4', smooth(c.z - r, c.z + r * 0.4, co.z)), '#ffe4ef',
                                            smooth(c.z, c.z + r, co.z) * 0.7),
                   sub=3, wind=lambda co: 0.28 + 0.12 * smooth(2, 5, co.z),
                   warp=lambda u, off=off: 1 + 0.12 * n3(u * 3 + off) + 0.05 * n3(u * 9 + off))
    return finish(p)


@prop(dist=0.6)
def torii():
    p = Prop('torii')
    red, black = '#e2412b', '#231c22'
    for s in (-1, 1):
        p.tube([(s * 1.45, 0, 0), (s * 1.38, 0, 3.3)], [0.2, 0.17], red, sides=16)
        p.tube([(s * 1.45, 0, -0.05), (s * 1.45, 0, 0.35)], [0.26, 0.25], black, sides=16)
    k2 = sqrt(2)
    pts = [(x, 0, 3.62 + 0.28 * (abs(x) / 2.5) ** 3) for x in [-2.5 + 5 * k / 24 for k in range(25)]]
    p.tube(pts, [0.17 * k2] * 25, black, sides=4, phase=pi / 4)
    pts = [(x, 0, 3.36 + 0.1 * (abs(x) / 2.2) ** 3) for x in [-2.2 + 4.4 * k / 16 for k in range(17)]]
    p.tube(pts, [0.12 * k2] * 17, red, sides=4, phase=pi / 4)
    p.tube([(-1.95, 0, 2.6), (1.95, 0, 2.6)], [0.1 * k2, 0.1 * k2], red, sides=4, phase=pi / 4)
    p.box((0, 0, 2.98), (0.28, 0.18, 0.7), red)
    p.box((0, -0.1, 2.98), (0.22, 0.04, 0.5), black)
    return finish(p)


@prop(dist=0.35)
def toro():
    p = Prop('toro')
    stone = lambda t, a, co: mix('#7d7a74', '#b3afa6', 0.5 + 0.5 * n3(co * 6))
    st = lambda co: stone(0, 0, co)
    p.tube([(0, 0, 0), (0, 0, 0.18)], [0.38, 0.34], stone, sides=6)
    p.tube([(0, 0, 0.18), (0, 0, 0.95)], [0.12, 0.11], stone, sides=12)
    p.tube([(0, 0, 0.95), (0, 0, 1.08)], [0.3, 0.34], stone, sides=6)
    p.box((0, 0, 1.3), (0.4, 0.4, 0.36), st, bevel=0.02)
    p.box((0, -0.19, 1.3), (0.2, 0.04, 0.2), '#ffcf7a', glow=1.0)
    p.box((0.19, 0, 1.3), (0.04, 0.2, 0.2), '#ffcf7a', glow=1.0)
    rows = []
    for k in range(5):
        f = k / 4
        row = []
        for i in range(25):
            a = 2 * pi * i / 24
            corner = abs(cos(3 * a)) ** 6
            r = 0.62 * (1 - f) * (1 + 0.15 * corner) + 0.02
            z = 1.5 + 0.38 * f ** 0.8 + 0.08 * corner * (1 - f)
            row.append((cos(a) * r, sin(a) * r, z))
        rows.append(row)
    p.strip(rows, lambda u, v, co: st(co))
    p.blob((0, 0, 1.95), (0.09, 0.09, 0.12), st, sub=2)
    return finish(p)


@prop(dist=0.2, ground=False, strength=0.4)
def chochin():
    p = Prop('chochin')
    p.tube([(0, 0, -0.06), (0, 0, 0.0)], [0.07, 0.08], '#1d1a20', sides=12)
    p.tube([(0, 0, 0.0)] + [(0, 0, 0.05 * k) for k in range(1, 9)] + [(0, 0, 0.42)],
           [0.08] + [0.08 + 0.12 * sin(pi * k / 9) for k in range(1, 9)] + [0.08],
           lambda t, a, co: mix('#e8342a', '#ff6a3a', 0.5 + 0.5 * sin(co.z * 90)), sides=14, glow=0.85,
           cap=(False, False))
    p.tube([(0, 0, 0.42), (0, 0, 0.48)], [0.08, 0.07], '#1d1a20', sides=12)
    return finish(p)


@prop(dist=0.8)
def pagoda():
    p = Prop('pagoda')
    p.box((0, 0, 0.3), (3.2, 3.2, 0.6), '#9a978f', bevel=0.05)
    for k in range(4):
        s = 1 - 0.17 * k
        z = 0.6 + k * 1.35
        p.box((0, 0, z + 0.5), (2.2 * s, 2.2 * s, 1.0), '#d7503a', bevel=0.03)
        p.box((0, -1.1 * s - 0.01, z + 0.5), (1.0 * s, 0.03, 0.6), '#f2d8a0', glow=0.3)
        rows = []
        for j in range(4):
            f = j / 3
            row = []
            for i in range(33):
                a = 2 * pi * i / 32 + pi / 4
                corner = abs(cos(2 * a)) ** 8
                r = (1.55 * s + 0.5 * f) * (1 + 0.12 * corner * f) * 0.8 / max(abs(cos(a)), abs(sin(a)))
                zz = z + 1.25 - 0.45 * f + 0.25 * corner * f ** 2
                row.append((cos(a) * r, sin(a) * r, zz))
            rows.append(row)
        p.strip(rows, '#2f2a35')
    p.tube([(0, 0, 0.6 + 4 * 1.35), (0, 0, 0.6 + 4 * 1.35 + 1.6)], [0.06, 0.03], '#c9a24a', sides=6)
    for k in range(5):
        p.tube([(0, 0, 6.2 + k * 0.25), (0, 0, 6.25 + k * 0.25)], [0.15, 0.15], '#c9a24a', sides=10)
    return finish(p)


# ===========================================================================
#  Arena
# ===========================================================================
@prop(dist=0.8)
def stand():
    p = Prop('stand')
    L = 26
    tiers = 7
    for k in range(tiers):
        y = 0.8 * k
        z = 0.7 + 0.45 * k
        p.box((0, y + 0.4, z / 2), (L, 0.8, z), lambda co, k=k: mix('#2a2a58', '#3a3878', 0.5 + 0.5 * n3(co)),
              bevel=0.02)
        for i in range(int(L / 0.55)):
            x = -L / 2 + 0.28 + i * 0.55
            seat = ['#3a64d8', '#e8432c', '#ffcf21'][(i // 8 + k) % 3] if (k + i // 8) % 4 else '#ffffff'
            p.box((x, y + 0.55, z + 0.12), (0.42, 0.3, 0.06), seat)
            p.box((x, y + 0.72, z + 0.3), (0.42, 0.05, 0.36), seat)
    p.box((0, -0.05, 0.4), (L, 0.12, 0.8), '#151a3a', bevel=0.02)
    p.box((0, -0.12, 0.42), (L - 0.4, 0.04, 0.6), lambda co: '#ffffff', glow=1.0)
    p.box((0, 0.8 * tiers + 0.3, 2.6), (L, 0.4, 5.2), '#232450', bevel=0.04)
    for x in range(-12, 13, 4):
        p.tube([(x, 0.8 * tiers + 0.3, 5.2), (x, 0.8 * tiers - 1.5, 6.3)], [0.08, 0.06], '#d8d8e8', sides=5)
    rows = [[(-L / 2 - 0.3, 0.8 * tiers + 0.5, 5.3), (L / 2 + 0.3, 0.8 * tiers + 0.5, 5.3)],
            [(-L / 2 - 0.3, 0.8 * tiers - 3.2, 6.35), (L / 2 + 0.3, 0.8 * tiers - 3.2, 6.35)]]
    p.strip(rows, '#e9eaf4')
    p.box((0, 0.8 * tiers - 3.2, 6.28), (L + 0.6, 0.12, 0.25), '#2a2a58')
    return finish(p)


@prop(dist=0.6)
def floodlight():
    p = Prop('floodlight')
    H = 13
    steel = '#c5c8d6'
    for x in (-0.45, 0.45):
        for y in (-0.45, 0.45):
            p.tube([(x * 1.4, y * 1.4, 0), (x * 0.6, y * 0.6, H)], [0.06, 0.05], steel, sides=5)
    for k in range(14):
        z = k * H / 14
        w = 0.63 - 0.36 * z / H
        p.tube([(-w, -w, z), (w, -w, z + H / 14)], [0.025, 0.025], steel, sides=3)
        p.tube([(w, -w, z), (-w, -w, z + H / 14)], [0.025, 0.025], steel, sides=3)
    p.box((0, 0, H + 1.0), (3.0, 0.3, 2.2), '#2a2c44', bevel=0.04)
    for i in range(5):
        for j in range(3):
            p.blob((-1.2 + 0.6 * i, -0.17, H + 0.35 + 0.65 * j), (0.22, 0.06, 0.22), '#fbffff', sub=2, glow=1.0)
    return finish(p)


@prop(dist=0.15, strength=0.5)
def fan():
    """Crowd member. _glow marks the jersey (tinted per instance); _wind marks the arms."""
    p = Prop('fan')
    p.blob((0, 0, 0.32), (0.17, 0.13, 0.27), '#ffffff', sub=2, glow=1.0)
    p.blob((0, 0, 0.7), (0.13, 0.13, 0.14), '#e0a878', sub=2)
    p.blob((0, 0.02, 0.79), (0.135, 0.135, 0.08), '#2a1c18', sub=1)
    for s in (-1, 1):
        p.tube([(s * 0.17, 0, 0.5), (s * 0.24, 0, 0.3), (s * 0.24, 0, 0.12)], [0.05, 0.045, 0.04], '#ffffff',
               sides=5, glow=1.0, wind=lambda t, a, co, s=s: s * (0.2 + t))
    return finish(p)


# ===========================================================================
#  Build
# ===========================================================================
def run():
    names = ONLY or list(PROPS)
    done = []
    for name in names:
        fn, dist, ground, strength = PROPS[name]
        ob = fn()
        bake(ob, dist, ground, strength)
        export(ob)
        done.append((ob.name, len(ob.data.vertices), len(ob.data.polygons)))
    # lay props out in a grid for editing
    for i, ob in enumerate(sorted([o for o in env.objects if o.name in PROPS], key=lambda o: o.name)):
        ob.location = ((i % 6) * 9, -(i // 6) * 9, 0)
    if not ONLY:
        bpy.data.libraries.write(os.path.join(PROJECT, 'art', 'Environment.blend'), {env}, fake_user=True, compress=True)
    return done


result = run()
print('Environment exported', result)
