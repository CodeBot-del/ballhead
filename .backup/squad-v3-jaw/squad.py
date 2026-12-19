"""BallHead squad: nine footballers in a modern stylized sports-game look.

Run in Blender with PROJECT set to the repo (see README). Coordinates below are game
space: x right, y up, z toward the camera. Every part is one mesh with
  Col    linear vertex colour, multiplied by baked ambient occlusion
  _surf  material class: 0 skin, 1 fabric, 2 hair, 3 gloss (eyes, boots), 4 metal
The game hinges the eyelids itself; each Head carries its eye centre and the skin
tone as custom properties (glTF extras). The Face mesh (brows and lips) carries the
expression shape keys Happy, Angry, Sad, Focus and Dizzy.
Set ONLY = [indices] to rebuild a subset and BAKE = False to skip the AO bake.
"""
import bpy, os, math, random
from math import pi, sin, cos, sqrt, atan2
from mathutils import Vector, Matrix, noise
from mathutils.bvhtree import BVHTree

PROJECT = globals()['PROJECT']
ONLY = globals().get('ONLY')
BAKE = globals().get('BAKE', True)
OUT = os.path.join(PROJECT, 'public', 'squad')
os.makedirs(OUT, exist_ok=True)
NAME = 'BallHead • Squad'
for sc in [s for s in bpy.data.scenes if s.name.startswith(NAME)]:
    for ob in list(sc.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.scenes.remove(sc)
studio = bpy.data.scenes.new(NAME)
bpy.context.window.scene = studio
SKIN, CLOTH, HAIR, GLOSS, METAL = 0, 1, 2, 3, 4

# skin, blush, hair, tip, kit, dark, accent, iris, style, beard, socks, (boot, boot trim), earring
TEAMS = [
    ('e9a172', 'd8694c', '4a2a1e', '9a6a3e', '0b6cf0', '0a2a7a', '39eaff', '5a3a22', 'quiff', False, 'ffffff', ('101a3a', '39eaff'), False),
    ('8e4a2c', '6e2b25', '1c1418', 'e8b23a', 'ef3524', '8c1222', 'ffc02a', '2e1a12', 'hightop', False, 'ef3524', ('111111', 'ffc02a'), False),
    ('f2c39a', 'd77a5e', '5a2418', 'b8452c', '12b8a2', '06343f', 'b6ff3a', '3e7a4a', 'spikes', False, 'ffffff', ('f4f4f4', '12b8a2'), False),
    ('c9774c', '9a3c2a', '181530', '6a2fb8', '7d32f2', '2c1458', 'ff5aec', '3a2416', 'mohawk', True, '7d32f2', ('1a1230', 'ff5aec'), True),
    ('f0ab7a', 'cf6850', '9a3e1a', 'ff9a2a', 'ff6a0a', '3a1931', 'ffe85a', '4a6a2a', 'fauxhawk', False, 'ffffff', ('ff6a0a', '3a1931'), False),
    ('6e3a2a', '54212b', '17121f', '3a2a3a', '00b8d4', '152060', 'fbf6ff', '24140e', 'afro', False, '00b8d4', ('f4f4f4', '152060'), False),
    ('f3c296', 'd8705a', '1a1a32', '2e4a7a', 'f4267a', '5a1648', '00f0e0', '2a3a5a', 'bun', False, 'ffffff', ('ffffff', 'f4267a'), False),
    ('a85a34', '83301e', '2a1418', 'f2402a', '8ee81a', '10322a', 'ffe94a', '3a1a0e', 'twists', True, '10322a', ('10322a', '8ee81a'), True),
    ('cf8550', '8d3e2a', '3a2540', 'f6efde', 'f2ede0', '242040', 'ffbe16', '2a4a6a', 'mohawk', True, 'f2ede0', ('242040', 'ffbe16'), True),
]
INK = '1a1420'


def lin(h):
    if not isinstance(h, str):
        return Vector(h)
    h = h.lstrip('#')
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255
        out.append(((c + .055) / 1.055) ** 2.4 if c > .04045 else c / 12.92)
    return Vector(out)


def smooth(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def gauss(d2, r):
    return math.exp(-d2 / (r * r))


def nz(p, s=1.0):
    return noise.noise(Vector(p) * s)


def resample(pts, rads, n):
    """Evenly re-space a polyline (and its radii) to n points by arc length."""
    rads = [r if isinstance(r, (tuple, list)) else (r, r) for r in rads]
    acc = [0.0]
    for a, b in zip(pts, pts[1:]):
        acc.append(acc[-1] + (b - a).length)
    out, rr = [], []
    for k in range(n):
        d = acc[-1] * k / (n - 1)
        j = max(0, min(len(pts) - 2, next((i for i in range(len(acc) - 1) if acc[i + 1] >= d), len(acc) - 2)))
        f = (d - acc[j]) / max(acc[j + 1] - acc[j], 1e-9)
        out.append(pts[j].lerp(pts[j + 1], f))
        rr.append(tuple(rads[j][i] + (rads[j + 1][i] - rads[j][i]) * f for i in (0, 1)))
    return out, rr


class Part:
    """Accumulates one mesh in game space; converted to Blender's Z-up on finish."""

    def __init__(self, name):
        self.name, self.v, self.f, self.c, self.s = name, [], [], [], []

    def add(self, p, col, surf):
        self.v.append((p[0], -p[2], p[1]))
        self.c.append(tuple(col)[:3])
        self.s.append(surf)

    def grid(self, rows, col, surf, closed=True):
        n, start = len(rows[0]), len(self.v)
        for j, row in enumerate(rows):
            for i, p in enumerate(row):
                p = Vector(p)
                self.add(p, col(p) if callable(col) else lin(col), surf(p) if callable(surf) else surf)
                if j and (closed or i < n - 1):
                    a, b = start + (j - 1) * n + i, start + (j - 1) * n + (i + 1) % n
                    self.f.append((a, a + n, b + n, b))
        return start

    def sphere(self, c, r, col, surf, nu=24, nv=16, warp=None, rot=None):
        rows = []
        for j in range(nv + 1):
            t = -pi / 2 + pi * j / nv
            row = []
            for i in range(nu):
                a = 2 * pi * i / nu
                u = Vector((cos(a) * cos(t), sin(t), sin(a) * cos(t)))
                p = Vector((u.x * r[0], u.y * r[1], u.z * r[2]))
                if rot:
                    p = rot @ p
                p = p + Vector(c)
                if warp:
                    p = warp(p, u)
                row.append(p)
            rows.append(row)
        return self.grid(rows, col, surf)

    def tube(self, pts, rads, col, surf, sides=12, up=(0, 0, 1), e=1.0, warp=None, rows=0):
        """Sweep a (possibly elliptical) section along pts; rads are r or (r1, r2).
        rows > 0 resamples the path so painted trims stay crisp."""
        pts = [Vector(p) for p in pts]
        if rows:
            pts, rads = resample(pts, rads, rows)
        m = len(pts)
        tang = [(pts[min(j + 1, m - 1)] - pts[max(j - 1, 0)]).normalized() for j in range(m)]
        u = Vector(up)
        n1 = (u - tang[0] * u.dot(tang[0])).normalized()
        rows = []
        for j, p in enumerate(pts):
            if j:
                n1 = tang[j - 1].rotation_difference(tang[j]) @ n1
                n1 = (n1 - tang[j] * n1.dot(tang[j])).normalized()
            n2 = n1.cross(tang[j])
            r = rads[j] if isinstance(rads[j], (tuple, list)) else (rads[j], rads[j])
            row = []
            for i in range(sides):
                a = 2 * pi * i / sides
                ca, sa = cos(a), sin(a)
                ca = math.copysign(abs(ca) ** e, ca)
                sa = math.copysign(abs(sa) ** e, sa)
                q = p + n1 * ca * r[0] + n2 * sa * r[1]
                if warp:
                    q = warp(q, j / (m - 1), a)
                row.append(q)
            rows.append(row)
        return self.grid(rows, col, surf)

    def finish(self, parent, keys=(), props=None):
        me = bpy.data.meshes.new(self.name)
        me.from_pydata(self.v, [], self.f)
        me.update()
        col = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        col.data.foreach_set('color', [x for c in self.c for x in (*c, 1.0)])
        me.color_attributes.active_color = col
        me.color_attributes.render_color_index = 0
        sa = me.attributes.new('_surf', 'FLOAT', 'POINT')
        sa.data.foreach_set('value', [float(s) for s in self.s])
        me.polygons.foreach_set('use_smooth', [True] * len(self.f))
        ob = bpy.data.objects.new(self.name, me)
        studio.collection.objects.link(ob)
        ob.parent = parent
        for k, v in (props or {}).items():
            ob[k] = v
        if keys:
            ob.shape_key_add(name='Basis', from_mix=False)
            for key, co in keys:
                assert len(co) == len(self.v), key
                sk = ob.shape_key_add(name=key, from_mix=False)
                sk.data.foreach_set('co', [x for c in co for x in c])
        return ob


# ---------------------------------------------------------------------------- head
# A caricature head: round cranium over a big square jaw, heavy brow, deep-set eyes.
HC = Vector((0, 2.24, 0))
EYE_X, EYE_Y, EYE_R = .35, 2.28, .22


def sq(v, e):
    return math.copysign(abs(v) ** e, v)


def head_surface(u):
    lo = smooth(.2, -.7, u.y)                  # 0 over the cranium .. 1 through the jaw
    e = 1 - .44 * lo                           # boxier toward the jaw
    # square in the front silhouette only; seen from above the face stays round so it projects forward
    x, z, y = sq(u.x, e), sq(u.z, 1 - .12 * lo), sq(u.y, 1 - .2 * lo)
    W = .82 + .16 * smooth(.45, -.3, u.y)      # a narrower cranium over a wide jaw
    D = .86 - .03 * lo
    p = Vector((x * W, y * (.95 if y > 0 else .96), z * D))
    front = smooth(-.15, .55, z)
    X, Y = p.x, p.y + HC.y
    # the jaw juts forward and the chin squares off
    p.z += .1 * lo * front
    p.z += .09 * gauss(X * X * 1.5 + ((Y - 1.43) * 1.8) ** 2, .3) * front
    p.z -= .016 * gauss(X * X, .035) * gauss((Y - 1.42) ** 2, .02) * front      # chin cleft
    # wide jaw corners, then a straight taper into a broad chin
    p.x *= 1 + .08 * gauss((Y - 1.64) ** 2, .09) * (1 - front * .4)
    p.x *= 1 - .36 * smooth(1.72, 1.26, Y) * (.6 + .4 * front)
    for s in (-1, 1):
        # sharp cheekbones with a hollow under them, deep eye sockets
        p.z += .05 * gauss((X - s * .52) ** 2 + ((Y - 2.08) * 2.2) ** 2, .13) * front
        p.z -= .05 * gauss((X - s * .55) ** 2 + ((Y - 1.86) * 1.6) ** 2, .12) * front
        p.z -= .11 * gauss((X - s * EYE_X) ** 2 + ((Y - EYE_Y) * 1.1) ** 2, .17) * front
    # heavy brow ridge, a strong muzzle around the mouth
    p.z += .1 * gauss((Y - 2.49) ** 2, .065) * gauss(X * X, .55) * front
    p.z += .08 * gauss(X * X * 1.4 + ((Y - 1.7) * 1.25) ** 2, .28) * front
    p.x *= 1 - .05 * gauss((Y - 2.5) ** 2, .2)                                   # temples
    return HC + p


def head_normal(u):
    u = Vector(u).normalized()
    a = Vector((0, 1, 0)) if abs(u.y) < .9 else Vector((1, 0, 0))
    t1 = u.cross(a).normalized()
    t2 = u.cross(t1)
    p = head_surface(u)
    n = (head_surface((u + t1 * 1e-3).normalized()) - p).cross(head_surface((u + t2 * 1e-3).normalized()) - p).normalized()
    return n if n.dot(p - HC) > 0 else -n


def head_point(u, off=0.0):
    p = head_surface(Vector(u).normalized())
    return p + head_normal(u) * off if off else p


def skin_paint(T):
    skin, blush = lin(T[0]), lin(T[1])
    hi = skin.lerp(Vector((1, .93, .85)), .22)
    # clean-shaven players get a faint stubble shadow that draws the jawline
    stubble = .0 if T[9] or T[8] == 'bun' else .28
    shadow = skin.lerp(lin(T[2]), .5) * .8

    def paint(p):
        c = skin.copy()
        # a lighter T-zone and darker jaw underside give the planes some punch
        c = c.lerp(hi, .5 * gauss(p.x * p.x * 3 + ((p.y - 2.62) * .9) ** 2, .1) + .4 * gauss(p.x * p.x * 6, .1) * smooth(1.9, 2.1, p.y) * smooth(2.5, 2.3, p.y))
        c = c * (1 - .16 * smooth(1.6, 1.3, p.y))
        for s in (-1, 1):
            c = c.lerp(blush, .14 * gauss((p.x - s * .52) ** 2 + ((p.y - 1.98) * 1.2) ** 2, .15))
            c = c * (1 - .14 * gauss((p.x - s * EYE_X) ** 2 + (p.y - (EYE_Y - .2)) ** 2, .1))     # under-eye
            c = c * (1 - .1 * gauss((p.x - s * EYE_X) ** 2 + (p.y - (EYE_Y + .17)) ** 2, .08))    # lid crease
            c = c.lerp(blush, .2 * gauss((p.x - s * .95) ** 2 + (p.y - 2.12) ** 2, .14))
            fold = abs(p.x - s * (.2 + (1.98 - p.y) * .55)) if 1.62 < p.y < 1.98 else 1
            c = c * (1 - .15 * gauss(fold ** 2, .03))
        c = c.lerp(blush, .16 * gauss(p.x ** 2 + (p.y - 1.98) ** 2, .1))
        if stubble:
            ax = abs(p.x)
            jaw = smooth(1.66 + .3 * smooth(.3, .8, ax) + .03, 1.66 + .3 * smooth(.3, .8, ax) - .05, p.y) * smooth(2.1, 1.98, p.y)
            lip = gauss(p.x * p.x / .7 + ((p.y - 1.665) * 2.6) ** 2, .16)
            c = c.lerp(shadow, stubble * max(0, jaw - lip) * (.85 + .3 * nz(p, 60)))
        c = c * (1 - .12 * gauss(p.x ** 2 + ((p.y - 1.53) * 1.5) ** 2, .06))                     # under the lip
        return c * (1 + .035 * nz(p, 9))
    return paint


def hairline(p, u):
    phi = abs(atan2(u.x, u.z))
    if phi < .5:
        hl = 2.6 - .1 * smooth(0, .5, phi)
    elif phi < 1.2:
        hl = 2.5 - .16 * smooth(.5, 1.2, phi)
    elif phi < 1.85:
        hl = 2.34
    else:
        hl = 2.34 - .5 * smooth(1.85, 2.7, phi)
    hl += .035 * nz((u.x * 7, u.z * 7, 0))
    return smooth(hl - .03, hl + .03, p.y)


def build_head(T):
    skin, blush, iris, ring = T[0], T[1], T[7], T[12]
    P = Part('Head')
    paint = skin_paint(T)
    NU, NV = 96, 72
    rows = []
    for j in range(NV + 1):
        t = -pi / 2 + pi * j / NV
        rows.append([head_point(Vector((cos(2 * pi * k / NU) * cos(t), sin(t), sin(2 * pi * k / NU) * cos(t)))) for k in range(NU)])
    P.grid(rows, paint, SKIN)
    bvh = BVHTree.FromPolygons(list(P.v), P.f)

    def surf(x, y):
        hit = bvh.ray_cast(Vector((x, -5, y)), Vector((0, 1, 0)))[0]
        return -hit.y

    # nose: broad bridge into a big rounded tip, flared nostril wings
    nz0 = surf(0, 2.04)

    def nose_warp(p, u):
        o = Vector((0, 2.04, nz0))
        q = p - o
        q.x *= .62 + .38 * smooth(.14, -.16, q.y)
        q.z += .07 * smooth(.04, -.16, q.y) * smooth(-.24, -.1, q.y)
        q.z *= 1 - .25 * smooth(.0, .22, q.y)
        return o + q
    P.sphere((0, 2.06, nz0 - .03), (.135, .23, .2), paint, SKIN, 32, 24, warp=nose_warp)
    for s in (-1, 1):
        P.sphere((s * .105, 1.905, surf(s * .105, 1.905) + .01), (.075, .06, .07), paint, SKIN, 16, 10)
    # ears with a pressed-in bowl
    for s in (-1, 1):
        c = Vector((s * .93, 2.12, -.04))

        def ear_warp(p, u, s=s, c=c):
            q = p - c
            if u.x * s > 0:
                q -= Vector((s * .05, 0, 0)) * gauss(u.y * u.y + u.z * u.z, .6)
            return c + q
        P.sphere(c, (.07, .2, .14), lambda p, c=c: lin(skin).lerp(lin(blush), .18 * smooth(.1, .0, (p - c).length)) * .95, SKIN, 20, 14,
                 warp=ear_warp, rot=Matrix.Rotation(s * .38, 3, 'Y'))
        if ring:
            P.sphere((s * .99, 1.93, .02), (.045, .045, .045), lin('ffc83a'), METAL, 10, 8)
    # big eyeballs set under the brow; pole along the gaze so iris and pupil are perfect discs
    gaze = Vector((.2, -.04, 1)).normalized()
    rot = Vector((0, 1, 0)).rotation_difference(gaze).to_matrix()
    ez = surf(EYE_X, EYE_Y) + .1 - EYE_R
    for s in (-1, 1):
        c = Vector((s * EYE_X, EYE_Y, ez))

        def eye_col(p, c=c):
            d = (p - c).normalized()
            ang = math.acos(max(-1, min(1, d.dot(gaze))))
            w = lin('f5f1ea').lerp(lin('dcaaa0'), .5 * smooth(.95, 1.5, ang))
            ir = lin(iris) * (.5 + 1.0 * smooth(.66, .2, ang))
            ir = ir.lerp(lin(INK), .85 * smooth(.6, .74, ang)) * (1 + .25 * nz(d * 22))
            out = w.lerp(ir, 1 - smooth(.74, .78, ang))
            return out.lerp(lin('050508'), 1 - smooth(.3, .33, ang))
        P.sphere(c, (EYE_R, EYE_R, EYE_R), eye_col, GLOSS, 40, 28, rot=rot)
    return P, ez


def hair_cap(P, T, thick, fade=0.0):
    """Hair shell over the scalp; thick(u, p) gives its height above the skin."""
    skin, hair = lin(T[0]), lin(T[2])
    NU, NV = 88, 44
    rows = []
    for j in range(NV + 1):
        t = -pi / 2 + .25 + (pi - .25) * j / NV
        row = []
        for k in range(NU):
            a = 2 * pi * k / NU
            u = Vector((cos(a) * cos(t), sin(t), sin(a) * cos(t)))
            base = head_point(u)
            m = hairline(base, u)
            row.append(head_point(u, thick(u, base) * m - .03 * (1 - m)))
        rows.append(row)

    def col(p):
        u = p - HC
        streak = nz((p.x * 26, p.y * 3, p.z * 26)) * .5 + .5
        c = hair * (.7 + .65 * streak ** 2)
        if fade:
            c = c.lerp(skin * .8, fade * smooth(.55, .9, abs(u.x)) * smooth(2.65, 2.2, p.y))
        return c
    P.grid(rows, col, HAIR)


def hair_col(T, root_y=2.6, top=3.2):
    hair, tip = lin(T[2]), lin(T[3])

    def col(p):
        c = hair.lerp(tip, smooth(root_y, top, p.y) * .9)
        streak = nz((p.x * 30, p.y * 5, p.z * 30)) * .5 + .5
        return c * (.68 + .7 * streak ** 2)
    return col


def clump(P, root, d, L, w, col, bend=(0, 0, 0), n=10, sides=8, flat=.6):
    """A tapered, slightly flattened lock of hair."""
    root, d, bend = Vector(root), Vector(d).normalized(), Vector(bend)
    pts, rads = [], []
    for k in range(n + 1):
        f = k / n
        pts.append(root + d * L * f + bend * f * f)
        r = w * (1 - f) ** .8 * (.6 + .4 * sin(pi * min(1, f * 1.6 + .2)))
        rads.append((max(r, .002), max(r * flat, .002)))
    side = d.cross(Vector((0, 1, 0)))
    if side.length < .1:
        side = Vector((1, 0, 0))
    P.tube(pts, rads, col, HAIR, sides, up=side.normalized().cross(d))


def lock(P, u0, u1, lift0, lift1, w, col, n=12, flat=.32, curl=0.0):
    """A ribbon of hair that lies along the scalp from u0 toward u1, lifting away at its end."""
    u0, u1 = Vector(u0).normalized(), Vector(u1).normalized()
    pts, rads = [], []
    for k in range(n + 1):
        f = k / n
        u = u0.slerp(u1, f) if (u0 - u1).length > 1e-3 else u0
        lift = lift0 + (lift1 - lift0) * f ** 1.6
        q = head_point(u, lift) + head_normal(u) * curl * sin(pi * f)
        pts.append(q)
        r = w * (1 - f) ** .65 * (.75 + .25 * sin(pi * min(1, f * 2 + .3)))
        rads.append((max(r * flat, .003), max(r, .004)))
    P.tube(pts, rads, col, HAIR, 10, up=head_normal(u0))


def build_hair(P, T, rnd):
    style = T[8]
    hc = hair_col(T)
    if style == 'quiff':
        hair_cap(P, T, lambda u, p: .05 + .05 * smooth(2.5, 3.0, p.y), fade=.25)
        # layered rows from the nape forward; the front row lifts into the quiff
        for row, (zz, lift, L) in enumerate([(-.85, .07, .45), (-.55, .1, .5), (-.2, .14, .55), (.15, .2, .55), (.45, .3, .5)]):
            for k in range(9 - abs(row - 2)):
                a = -.8 + 1.6 * (k + rnd.uniform(.2, .8)) / (9 - abs(row - 2))
                u0 = Vector((a, .6 + .2 * (1 - abs(a)), zz))
                u1 = Vector((a * .85, .8 + .4 * (row == 4), zz + L + .1 * (row == 4)))
                lock(P, u0, u1, .06, lift + rnd.uniform(0, .05), .26, hc, flat=.4, curl=.05 + .06 * (row == 4))
        for s_ in (-1, 1):
            for k in range(3):
                lock(P, Vector((s_ * .95, .45, -.4 + k * .3)), Vector((s_ * 1, .25, -.2 + k * .3)), .04, .06, .2, hc, flat=.35)
    elif style == 'spikes':
        hair_cap(P, T, lambda u, p: .035 + .02 * smooth(2.5, 3.0, p.y))
        for k in range(42):
            u0 = Vector((rnd.uniform(-.9, .9), rnd.uniform(.3, .85), rnd.uniform(-.8, .55)))
            u1 = u0 + Vector((0, .45, .25 + .2 * rnd.random()))
            lock(P, u0, u1, .05, .32 + rnd.uniform(0, .12), .22, hc, flat=.45)
    elif style == 'mohawk':
        hair_cap(P, T, lambda u, p: .012 + .03 * gauss(u.x * u.x, .12), fade=.75)
        for k in range(34):
            f = k / 33
            ang = .2 + 2.3 * f
            x = rnd.uniform(-.1, .1)
            u0 = Vector((x, sin(ang), cos(ang)))
            u1 = Vector((x * .4, sin(ang + .5) + .5, cos(ang + .5)))
            h = .26 + .3 * sin(pi * min(1, .1 + f))
            lock(P, u0, u1, .03, h, .2, hc, flat=.38)
    elif style == 'fauxhawk':
        hair_cap(P, T, lambda u, p: .03 + .05 * gauss(u.x * u.x, .2), fade=.45)
        for k in range(36):
            x, zz = rnd.uniform(-.55, .55), rnd.uniform(-.7, .6)
            u0 = Vector((x, .7, zz))
            u1 = Vector((x * .15, 1.0, zz + .3))
            lock(P, u0, u1, .04, .24 + .16 * (1 - abs(x)) + rnd.uniform(0, .06), .21, hc, flat=.4)
    elif style == 'hightop':
        hair_cap(P, T, lambda u, p: .035, fade=.55)
        tc = hair_col(T, 3.15, 3.55)
        P.sphere((0, 3.06, .02), (.7, .34, .64), tc, HAIR, 28, 14)
        for k in range(340):
            x, zz, y = rnd.uniform(-.72, .72), rnd.uniform(-.62, .66), rnd.uniform(2.8, 3.42)
            if (x / .74) ** 4 + (zz / .68) ** 4 > 1 or (abs(x) < .6 and abs(zz) < .55 and y < 3.3):
                continue
            r = rnd.uniform(.06, .085)
            P.sphere((x, y, zz + .02), (r, r * .85, r), tc, HAIR, 8, 6)
    elif style == 'afro':
        hair_cap(P, T, lambda u, p: .05)
        P.sphere((0, 2.74, -.14), (1.0, .84, .94), hc, HAIR, 36, 22)
        for k in range(260):
            u = Vector((rnd.uniform(-1, 1), rnd.uniform(-.1, 1), rnd.uniform(-1, 1))).normalized()
            if u.z > .5 and u.y < .45:
                continue
            r = rnd.uniform(.1, .15)
            P.sphere(Vector((0, 2.74, -.14)) + Vector((u.x * 1.0, u.y * .84, u.z * .94)), (r, r, r), hc, HAIR, 10, 7)
    elif style == 'bun':
        hair_cap(P, T, lambda u, p: .06 + .02 * smooth(2.6, 3.0, p.y))
        P.sphere((0, 3.22, -.38), (.32, .28, .3), hc, HAIR, 24, 16)
        P.tube([(-.3, 3.12, -.3), (0, 3.06, -.15), (.3, 3.12, -.3)], [.05, .06, .05], lin(T[6]), CLOTH, 10)
        for k in range(40):
            a = rnd.uniform(-1, 1)
            lock(P, Vector((a * .6, .5, rnd.uniform(-.9, .2))), Vector((0, .85, -.5)), .05, .08, .2, hc)
        for k in range(12):
            x = -.6 + k * .11
            lock(P, Vector((x * .5, .9, .2)), Vector((x * 1.1 + .25, .42, .85)), .07, .09, .18, hc, flat=.35)
    elif style == 'twists':
        hair_cap(P, T, lambda u, p: .05)
        tc = hair_col(T, 2.9, 3.4)
        for k in range(70):
            u = Vector((rnd.uniform(-1, 1), rnd.uniform(.25, 1), rnd.uniform(-.95, .85))).normalized()
            root, n, L = head_point(u, .0), head_normal(u), rnd.uniform(.22, .34)
            d = (n + Vector((0, .35, 0))).normalized()
            pts = [root + d * L * (q / 12) + Vector((cos(q * 1.1 + k) * .03, 0, sin(q * 1.1 + k) * .03)) for q in range(13)]
            P.tube(pts, [.085 * (1 - q / 14) ** .6 for q in range(13)], tc, HAIR, 8)
    # sweatband across the forehead
    rows = []
    for yy in (-.1, -.085, .085, .1):
        row = []
        for k in range(72):
            a = 2 * pi * k / 72
            v = Vector((cos(a) * .9, .43 + .12 * sin(a) + yy * 1.5, sin(a) * .9)).normalized()
            row.append(head_point(v, .1 - abs(yy) * .4))
        rows.append(row)
    kit, accent = lin(T[4]), lin(T[6])
    P.grid(rows, lambda p: kit * (.92 + .08 * nz(p * 30)), CLOTH)


def build_beard(P, T):
    def thick(u, p):
        ax = abs(p.x)
        edge = 1.7 + .32 * smooth(.28, .78, ax)          # rises along the jaw into the sideburns
        jaw = smooth(edge + .03, edge - .03, p.y) * smooth(2.12, 2.02, p.y)
        mouth = gauss(p.x * p.x / .7 + ((p.y - 1.665) * 2.6) ** 2, .2)
        must = gauss(p.x * p.x / 1.4 + ((p.y - 1.78) * 4) ** 2, .17) * smooth(.34, .22, ax)
        return max(0, jaw - mouth * 1.4) * .04 + must * .028
    NU, NV = 72, 34
    rows = []
    for j in range(NV + 1):
        t = -pi / 2 + .35 + (pi / 2 - .35 + .05) * j / NV
        row = []
        for k in range(NU):
            a = -pi * .05 + pi * 1.1 * k / (NU - 1)
            u = Vector((cos(a) * cos(t), sin(t), sin(a) * cos(t)))
            h = thick(u, head_point(u))
            row.append(head_point(u, h if h > .004 else -.015))
        rows.append(row)
    hair, skin = lin(T[2]), lin(T[0])

    def col(p):
        # coarse, slightly see-through bristle so the beard reads as hair, not a mask
        grain = nz((p.x * 70, p.y * 40, p.z * 70)) * .5 + .5
        return hair.lerp(skin * .7, .22 + .2 * grain) * (.75 + .5 * grain)
    P.grid(rows, col, HAIR, closed=False)


# ---------------------------------------------------------------------------- face
# Expressions. brow: lift, tilt (outer end up), arch, pinch toward the nose, skew (one brow up, one down).
# mouth: centre x, half width, y, corner curve, tilt, opening, upper share, upper teeth, lower teeth,
# tongue, squareness. Teeth and tongue are shares of the opening, top to bottom.
FACES = [
    ('Basis', (0, 0, 0, 0, 0), (.02, .27, 1.665, .035, .03, .03, .45, .4, .0, 0, .7)),
    ('Happy', (.08, -.03, .05, 0, 0), (0, .31, 1.665, .13, 0, .2, .22, .4, .14, .26, .55)),
    ('Angry', (-.09, .24, -.02, .06, 0), (0, .3, 1.665, -.05, 0, .13, .5, .47, .45, 0, .18)),
    ('Sad', (.03, -.25, -.03, .045, 0), (0, .2, 1.665, -.1, 0, .03, .5, .0, .0, 0, .7)),
    ('Focus', (-.07, .12, -.015, .035, 0), (.015, .22, 1.665, -.025, .02, .06, .5, .46, .44, 0, .3)),
    ('Dizzy', (.05, -.08, .03, 0, .09), (.03, .22, 1.665, -.02, .07, .14, .4, .3, .0, .45, .85)),
]
BROW = [(.1, 2.47), (.2, 2.515), (.34, 2.545), (.48, 2.53), (.62, 2.46)]
NAMES = [name for name, _, _ in FACES]


def face(T, brow, mth, surf):
    P = Part('Face')
    lift, tilt, arch, pinch, skew = brow
    bc = hair_col(T, 3, 4)
    for s in (-1, 1):
        pts = []
        for x, y in BROW:
            u = (x - .1) / .52
            nx, ny = x - pinch * (1 - u), y + lift + s * skew + tilt * (u - .4) + arch * sin(pi * u)
            pts.append((s * nx, ny, surf(s * nx, ny) + .02))
        # chunky wedge brows with crisp, squared edges
        P.tube(pts, [(.03, .05), (.045, .064), (.045, .06), (.04, .045), (.012, .01)], bc, HAIR, 12, up=(0, 0, 1), e=.6, rows=14)
    cx, w, ym, curve, tl, op, up, tu, tlo, tg, box = mth
    us = [-1 + 2 * k / 48 for k in range(49)]
    lipU = lin(T[0]).lerp(lin(T[1]), .5) * .72
    lipL = lin(T[0]).lerp(lin(T[1]), .4) * .86
    tooth, gap = lin('f4efe4'), lin('b8ab98')

    def teeth(p):
        f = ((p.x - cx) / .072) % 1
        return tooth.lerp(gap, smooth(.12, .0, min(f, 1 - f)))

    def row(f, lip=0.0):
        r = []
        for u in us:
            mid = ym + curve * u * u + tl * u
            h = max(op * (1 - u * u) ** box, .006)
            a, b = mid + h * up, mid - h * (1 - up)
            th = (.03 if lip > 0 else .042) * (1 - .8 * u * u)
            x, y = cx + w * u, a + (b - a) * f + lip * th
            bulge = .02 * (1 - u * u) * (1 - abs(abs(lip) - .5) * 2) if lip else 0
            r.append(Vector((x, y, surf(x, y) + .016 + bulge)))
        return r
    for c, f0, f1 in [(teeth, 0, tu), (lin('300a14'), tu, 1 - tlo - tg), (lin('c84a5a'), 1 - tlo - tg, 1 - tlo), (teeth, 1 - tlo, 1)]:
        P.grid([row(f0), row(f1)], c, SKIN, closed=False)
    P.grid([row(0, 1), row(0, .5), row(0)], lipU, SKIN, closed=False)
    P.grid([row(1), row(1, -.5), row(1, -1)], lipL, SKIN, closed=False)
    return P


# ---------------------------------------------------------------------------- body
def torso(T):
    skin, kit, dark, accent = lin(T[0]), lin(T[4]), lin(T[5]), lin(T[6])
    P = Part('Shirt')
    prof = [(.5, .38, .28), (.6, .41, .3), (.76, .4, .29), (.8, .42, .3), (.95, .45, .31), (1.1, .5, .33), (1.25, .53, .33),
            (1.36, .47, .3), (1.45, .3, .23), (1.52, .17, .16)]
    dense = []
    for (y0, w0, d0), (y1, w1, d1) in zip(prof, prof[1:]):
        for q in range(6):
            f = q / 6
            dense.append((y0 + (y1 - y0) * f, w0 + (w1 - w0) * f, d0 + (d1 - d0) * f))
    dense.append(prof[-1])
    rows = []
    for y, w, d in dense:
        row = []
        for k in range(64):
            a = 2 * pi * k / 64
            ca, sa = cos(a), sin(a)
            x = math.copysign(abs(ca) ** (2 / 2.4), ca) * w
            z = math.copysign(abs(sa) ** (2 / 2.4), sa) * d + .015 * nz((x * 4, y * 6, 0)) * (y > .8)
            row.append(Vector((x, y, z)))
        rows.append(row)

    def col(p):
        if p.y < .79:
            return dark.lerp(accent, .7 * smooth(.008, 0, abs(p.y - .77) - .004)) * (.94 + .06 * nz(p * 40))
        c = kit.lerp(dark, .85 * smooth(.33, .41, abs(p.x)) * smooth(.3, .12, abs(p.z)))
        c = c.lerp(accent, smooth(.02, .0, abs(p.y - (1.36 + abs(p.x) * 1.5)) - .014) * (p.z > .05) * (abs(p.x) < .15))
        c = c.lerp(accent, smooth(.02, .0, abs(p.y - 1.47) - .012))
        c = c.lerp(accent, smooth(.015, 0, abs(abs(p.x) - .36) - .008) * smooth(1.2, 1.32, p.y))
        if p.z > .2:
            d = Vector((p.x - .2, p.y - 1.16, 0)).length
            c = c.lerp(lin('ffffff'), smooth(.075, .065, d)).lerp(accent, smooth(.06, .05, d)).lerp(dark, smooth(.03, .02, d))
        return c * (.94 + .06 * nz(p * 40))
    P.grid(rows, col, CLOTH)
    P.sphere((0, .5, 0), (.37, .03, .27), dark, CLOTH, 24, 6)
    P.tube([(0, 1.36, 0), (0, 1.55, 0), (0, 1.8, .02)], [.15, .14, .13], skin, SKIN, 16)
    return P


def arm(T, s):
    skin, kit, dark, accent = lin(T[0]), lin(T[4]), lin(T[5]), lin(T[6])
    P = Part('Arm' + ('L' if s < 0 else 'R'))
    sh, el, wr = Vector((s * .46, 1.25, 0)), Vector((s * .6, .98, .03)), Vector((s * .66, .8, .08))
    L = (el - sh).length

    def sleeve(p):
        c = kit.lerp(accent, smooth(.02, 0, abs((p - sh).length - L * .8) - .015))
        return c * (.94 + .06 * nz(p * 30))
    P.tube([sh + Vector((-s * .04, .08, 0)), sh, sh.lerp(el, .5), sh.lerp(el, .82), sh.lerp(el, .86), sh.lerp(el, .9)],
           [.18, .19, .17, .155, .15, .1], sleeve, CLOTH, 16, rows=24)
    P.tube([sh.lerp(el, .7), el, el.lerp(wr, .5), wr], [.11, .105, .098, .085], lambda p: skin * (.95 + .05 * nz(p * 10)), SKIN, 14)
    back = (el - wr).normalized()
    P.tube([wr + back * .07, wr + back * .035, wr - back * .02], [.1, .102, .1], accent * .8, CLOTH, 14)
    hand = wr + Vector((s * .02, -.11, .03))
    P.sphere(hand, (.09, .11, .1), skin, SKIN, 16, 12)
    for k in range(4):
        dz = .055 - k * .036
        P.tube([hand + Vector((s * .05, .03, dz)), hand + Vector((s * .085, -.03, dz)), hand + Vector((s * .05, -.09, dz)), hand + Vector((s * .0, -.085, dz))],
               [.032, .031, .029, .026], skin, SKIN, 8)
    P.tube([hand + Vector((-s * .02, .02, .08)), hand + Vector((s * .02, -.04, .115)), hand + Vector((s * .05, -.08, .09))], [.033, .031, .026], skin, SKIN, 8,
           up=(1, 0, 0))
    return P


def leg(T, s):
    skin, kit, dark, accent = lin(T[0]), lin(T[4]), lin(T[5]), lin(T[6])
    socks, (boot, trim) = lin(T[10]), T[11]
    P = Part('Boot' + ('L' if s < 0 else 'R'))
    x = s * .27
    P.tube([(x * .9, .84, 0), (x, .68, 0), (x * 1.05, .52, .01), (x * 1.05, .5, .01), (x, .49, .01)], [.23, .225, .21, .21, .13],
           lambda p: (dark.lerp(accent, .8 * smooth(.012, .0, abs(abs(p.x) - (abs(x) * 1.05 + .2)) - .006) * (abs(p.z) < .06)).lerp(accent, smooth(.01, 0, abs(p.y - .52) - .005))) * (.94 + .06 * nz(p * 40)),
           CLOTH, 24, rows=22)
    P.tube([(x, .55, .01), (x, .44, .02), (x, .36, .02)], [.11, .105, .1], skin, SKIN, 14)
    stripe = accent if T[10] != T[6] else dark
    P.tube([(x, .43, .02), (x, .4, .02), (x, .38, .02), (x, .25, .02), (x, .14, .0)], [.1, .113, .102, .092, .088],
           lambda p: socks.lerp(stripe, smooth(.008, 0, abs(p.y - .345) - .008) + smooth(.008, 0, abs(p.y - .315) - .005)), CLOTH, 16, rows=20)
    zs = [-.17, -.14, -.05, .06, .16, .24, .29, .315]
    ws = [.07, .1, .118, .122, .12, .1, .07, .03]
    hs = [.13, .15, .15, .12, .095, .07, .05, .03]

    def boot_warp(q, f, a):
        q.y = max(q.y, .03)
        return q

    def boot_col(p):
        if p.y < .062:
            return lin('16161c')
        c = lin(boot)
        c = c.lerp(lin(trim), smooth(.018, .0, abs(p.y - (.09 + .12 * (p.z + .1))) - .012) * (abs(p.x - x) > .07))
        lace = (abs(p.x - x) < .04) * (p.y > .12) * (-.02 < p.z < .14) * (sin(p.z * 110) > 0)
        return c.lerp(lin('f4f4f4'), lace * .9)
    P.tube([(x, .03 + h / 2, z) for z, h in zip(zs, hs)], [(w, h / 2) for w, h in zip(ws, hs)], boot_col, GLOSS, 20, up=(1, 0, 0), e=.8, warp=boot_warp, rows=22)
    for z in (-.12, -.04, .08, .18, .25):
        for dx in (-.05, .05):
            dx *= 1 - .4 * (z > .2)
            P.tube([(x + dx, .035, z), (x + dx, .0, z)], [.018, .014], '2a2a30', GLOSS, 6)
    return P


# ---------------------------------------------------------------------------- bake & export
def bake(objs, dist=.35, strength=.75, samples=40, ignore={}):
    if not BAKE:
        return
    studio.render.engine = 'CYCLES'
    studio.cycles.samples = samples
    studio.render.bake.target = 'VERTEX_COLORS'
    if studio.world is None:
        studio.world = bpy.data.worlds.new('SquadWorld')
    studio.world.light_settings.distance = dist
    for ob in objs:
        # the mouth interior sits inside the head: never let it shade the chin
        for o in studio.objects:
            o.hide_render = o not in objs or o is ignore.get(ob)
            o.select_set(False)
        me = ob.data
        ao = me.color_attributes.new('AO', 'FLOAT_COLOR', 'POINT')
        me.color_attributes.active_color = ao
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
        col, ao = me.color_attributes['Col'], me.color_attributes['AO']
        for a, b in zip(col.data, ao.data):
            k = 1 - strength + strength * b.color[0]
            c = a.color
            a.color = (c[0] * k, c[1] * k, c[2] * k, 1.0)
        me.color_attributes.remove(ao)
        me.color_attributes.active_color = me.color_attributes['Col']
        me.color_attributes.render_color_index = me.color_attributes.find('Col')
    for o in studio.objects:
        o.hide_render = False


def build(i):
    T = TEAMS[i]
    rnd = random.Random(i * 7 + 3)
    root = bpy.data.objects.new('Striker' + str(i), None)
    studio.collection.objects.link(root)
    H, ez = build_head(T)
    bvh = BVHTree.FromPolygons(H.v, H.f)

    def surf(x, y):
        hit = bvh.ray_cast(Vector((x, -5, y)), Vector((0, 1, 0)))[0]
        return -hit.y if hit else .7
    build_hair(H, T, rnd)
    if T[9]:
        build_beard(H, T)
    objs = [H.finish(root, props={'skin': list(lin(T[0])), 'eye': [EYE_X, EYE_Y, ez, EYE_R]})]
    shapes = [(name, face(T, b, m, surf).v) for name, b, m in FACES]
    objs.append(face(T, FACES[0][1], FACES[0][2], surf).finish(root, shapes[1:]))
    objs.append(torso(T).finish(root))
    for s in (-1, 1):
        objs.append(arm(T, s).finish(root))
        objs.append(leg(T, s).finish(root))
    bake(objs, ignore={objs[0]: objs[1]})
    for o in studio.objects:
        o.select_set(False)
    root.select_set(True)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = root
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(OUT, str(i) + '.glb'), use_selection=True, use_active_scene=True,
        export_format='GLB', export_attributes=True, export_vertex_color='ACTIVE',
        export_active_vertex_color_when_no_material=True, export_materials='NONE',
        export_texcoords=False, export_normals=True, export_yup=True, export_extras=True,
        export_morph=True, export_morph_normal=True)
    root.location = ((i % 3 - 1) * 3.4, -(i // 3) * 4, 0)
    return root


done = [build(i).name for i in (ONLY or range(len(TEAMS)))]
mat = bpy.data.materials.get('BallHead • Painted vinyl') or bpy.data.materials.new('BallHead • Painted vinyl')
mat.use_nodes = True
tree = mat.node_tree
shader = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
attr = next((n for n in tree.nodes if n.type == 'VERTEX_COLOR'), None) or tree.nodes.new('ShaderNodeVertexColor')
attr.layer_name = 'Col'
tree.links.new(attr.outputs[0], shader.inputs[0])
for ob in studio.objects:
    if ob.type == 'MESH' and not ob.data.materials:
        ob.data.materials.append(mat)
if not ONLY:
    bpy.data.libraries.write(os.path.join(PROJECT, 'art', 'Squad.blend'), {studio}, fake_user=True, compress=True)
print('Squad exported', done)
