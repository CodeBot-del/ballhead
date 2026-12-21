"""BallHead squad v3: caricature footballers, big defined heads on tiny bodies in huge boots.

Every body part is sculpted as a signed distance field (smooth unions and carves of ellipsoids,
capsules and boxes, evaluated with numpy), meshed with surface nets, snapped to the true
surface, decimated and vertex painted. Run in Blender with PROJECT set to the repo (see README).

Game space: x right, y up, z toward the camera.
Objects and attributes the game relies on:
  Face   the skin of the head, with brows, teeth, tongue and beard; its shape keys Happy, Angry,
         Sad, Focus and Dizzy move the real lips, jaw, cheeks and brows
  Head   hair and eyeballs; custom properties skin (linear rgb) and eye [x, y, z, r]
  Shirt, ArmL/ArmR, BootL/BootR   body parts, hinged by the game at fixed pivots
  Col    linear vertex colour multiplied by baked ambient occlusion
  _surf  material class: 0 skin, 1 fabric, 2 hair, 3 gloss (eyes, teeth, boots), 4 metal
Set ONLY = [indices] to rebuild a subset and BAKE = False to skip the AO bake.
"""
import bpy, os, math, random
import numpy as np
from math import pi, sin, cos
from mathutils import Vector
from mathutils.bvhtree import BVHTree

PROJECT = globals()['PROJECT']
ONLY = globals().get('ONLY')
BAKE = globals().get('BAKE', True)
OUT = os.path.join(PROJECT, 'art', 'export', 'squad')   # npm run pack compresses these into public/squad
os.makedirs(OUT, exist_ok=True)
NAME = 'BallHead • Squad'
for sc in [s for s in bpy.data.scenes if s.name.startswith(NAME)]:
    for ob in list(sc.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.scenes.remove(sc)
for me in [m for m in bpy.data.meshes if m.users == 0]:
    bpy.data.meshes.remove(me)
studio = bpy.data.scenes.new(NAME)
bpy.context.window.scene = studio
SKIN, CLOTH, HAIR, GLOSS, METAL = 0, 1, 2, 3, 4
f32 = np.float32

# Each striker: colours, hairstyle, beard, shirt number and a few face proportions for personality.
TEAMS = [
    dict(skin='e3a476', blush='d0705a', hair='3b2418', tip='8a5a34', iris='5a3a22', style='crop', beard=None,
         kit='0b6cf0', dark='0a2a7a', accent='39eaff', shorts='0a2a7a', socks='ffffff', boot=('141a30', '39eaff', 'e9edf5'), num=10,
         face=dict()),
    dict(skin='7a4128', blush='6a2a22', hair='1a1210', tip='e0b040', iris='3a2214', style='twists', beard=None,
         kit='ef3524', dark='8c1222', accent='ffc02a', shorts='1a1416', socks='ef3524', boot=('111111', 'ffc02a', 'c89a2a'), num=7,
         face=dict(jaw=.96, nose=1.12, lips=1.12, cheek=1.05)),
    dict(skin='f3c49e', blush='e0806a', hair='8a3216', tip='d0702e', iris='3e7a4a', style='spikes', beard=None,
         kit='12b8a2', dark='06343f', accent='b6ff3a', shorts='06343f', socks='ffffff', boot=('f2f2f2', '12b8a2', '06343f'), num=9,
         face=dict(jaw=.92, chin=1.15, nose=.9, ears=1.12)),
    dict(skin='c27a4e', blush='9a3c2a', hair='17142c', tip='7a3ad0', iris='3a2416', style='mohawk', beard='full',
         kit='7d32f2', dark='2c1458', accent='ff5aec', shorts='2c1458', socks='7d32f2', boot=('1a1230', 'ff5aec', 'ffffff'), num=4,
         face=dict(jaw=1.12, brow=1.2, nose=1.05)),
    dict(skin='eeaa7c', blush='cf6850', hair='a8461c', tip='ffae3a', iris='4a6a2a', style='fauxhawk', beard=None,
         kit='ff6a0a', dark='3a1931', accent='ffe85a', shorts='3a1931', socks='ffffff', boot=('ff6a0a', '3a1931', 'ffe85a'), num=11,
         face=dict(jaw=.98, chin=1.1, cheek=1.1)),
    dict(skin='5e3222', blush='4c1e1e', hair='15101a', tip='3a2a30', iris='2a160e', style='afro', beard=None,
         kit='00b8d4', dark='152060', accent='fbf6ff', shorts='152060', socks='00b8d4', boot=('f4f4f4', '152060', '00b8d4'), num=5,
         face=dict(jaw=1.04, nose=1.15, lips=1.15)),
    dict(skin='f2c6a0', blush='e2836c', hair='1a1a30', tip='3a4a7a', iris='2a3a5a', style='bun', beard=None,
         kit='f4267a', dark='5a1648', accent='00f0e0', shorts='5a1648', socks='ffffff', boot=('ffffff', 'f4267a', '00f0e0'), num=8,
         face=dict(jaw=.88, chin=1.04, nose=.82, lips=.95, cheek=1.08, brow=.8)),
    dict(skin='9c5432', blush='7a2e1c', hair='241212', tip='f2402a', iris='3a1a0e', style='locs', beard='goatee',
         kit='8ee81a', dark='10322a', accent='ffe94a', shorts='10322a', socks='10322a', boot=('10322a', '8ee81a', 'ffe94a'), num=6,
         face=dict(jaw=1.06, nose=1.08, brow=1.1)),
    dict(skin='c8824e', blush='8d3e2a', hair='2e2236', tip='f6efde', iris='2a4a6a', style='mohawk', beard='full',
         kit='f2ede0', dark='242040', accent='ffbe16', shorts='242040', socks='f2ede0', boot=('242040', 'ffbe16', 'f2ede0'), num=1,
         face=dict(jaw=1.15, chin=1.1, brow=1.15, nose=1.1)),
]


def lin(h):
    h = h.lstrip('#')
    c = np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], f32)
    return np.where(c > .04045, ((c + .055) / 1.055) ** 2.4, c / 12.92).astype(f32)


def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def gs(d2, r=1.0):
    return np.exp(-d2 / (r * r))


def mix(a, b, t):
    """Blend per vertex: t is a scalar or one weight per row of the (N, 3) colours."""
    t = np.asarray(t, f32)
    if t.ndim and max(np.ndim(a), np.ndim(b)) > 1:
        t = t[:, None]
    return a + (b - a) * t


# ---------------------------------------------------------------------------- distance fields
def V3(*a):
    return np.array(a, f32)


def length(q):
    return np.sqrt((q * q).sum(1))


def sph(P, c, r):
    return length(P - V3(*c)) - r


def ell(P, c, r):
    r = V3(*r)
    q = (P - V3(*c)) / r
    k0 = length(q)
    k1 = length(q / r)
    return k0 * (k0 - 1) / np.maximum(k1, 1e-6)


def cone(P, a, b, ra, rb):
    """Capsule whose radius runs from ra at a to rb at b."""
    a, b = V3(*a), V3(*b)
    pa, ba = P - a, b - a
    h = np.clip((pa @ ba) / (ba @ ba), 0, 1)
    return length(pa - np.outer(h, ba)) - (ra + (rb - ra) * h)


def rbox(P, c, hw, r):
    q = np.abs(P - V3(*c)) - V3(*hw)
    return length(np.maximum(q, 0)) + np.minimum(q.max(1), 0) - r


def smin(a, b, k):
    h = np.clip(.5 + .5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


def mirror(P):
    Q = P.copy()
    Q[:, 0] = np.abs(Q[:, 0])
    return Q


def rot(P, c, ax, ang):
    """Points expressed in a frame rotated by ang about axis 'x' | 'y' | 'z' around c."""
    q = P - V3(*c)
    ca, sa = cos(ang), sin(ang)
    i, j = {'x': (1, 2), 'y': (2, 0), 'z': (0, 1)}[ax]
    out = q.copy()
    out[:, i] = ca * q[:, i] + sa * q[:, j]
    out[:, j] = -sa * q[:, i] + ca * q[:, j]
    return out


class Noise:
    """Cheap smooth pseudo-noise: a sum of random plane waves (about -1..1)."""

    def __init__(self, seed, freq, n=7):
        rng = np.random.default_rng(seed)
        k = rng.normal(size=(n, 3))
        self.k = (k / np.linalg.norm(k, axis=1, keepdims=True) * freq).astype(f32)
        self.ph = rng.uniform(0, 2 * pi, n).astype(f32)
        self.n = n

    def __call__(self, P):
        return np.sin(P @ self.k.T + self.ph).sum(1) * (1.6 / self.n)


# ---------------------------------------------------------------------------- meshing
def sample(fn, lo, hi, h):
    lo, hi = np.array(lo, f32), np.array(hi, f32)
    axes = [np.arange(lo[i], hi[i] + h, h, dtype=f32) for i in range(3)]
    F = np.empty([len(a) for a in axes], f32)
    Y, Z = np.meshgrid(axes[1], axes[2], indexing='ij')
    yz = np.stack([Y.ravel(), Z.ravel()], 1)
    step = max(1, 1_500_000 // len(yz))
    for i0 in range(0, len(axes[0]), step):
        xs = axes[0][i0:i0 + step]
        P = np.empty((len(xs) * len(yz), 3), f32)
        P[:, 0] = np.repeat(xs, len(yz))
        P[:, 1:] = np.tile(yz, (len(xs), 1))
        F[i0:i0 + len(xs)] = fn(P).reshape(len(xs), len(axes[1]), len(axes[2]))
    return F, lo


CORNERS = np.array([(0, 0, 0), (1, 0, 0), (0, 1, 0), (1, 1, 0), (0, 0, 1), (1, 0, 1), (0, 1, 1), (1, 1, 1)])
EDGES = [(0, 1), (2, 3), (4, 5), (6, 7), (0, 2), (1, 3), (4, 6), (5, 7), (0, 4), (1, 5), (2, 6), (3, 7)]


def surface_nets(F, lo, h):
    nx, ny, nz = F.shape
    inside = F < 0
    count = np.zeros((nx - 1, ny - 1, nz - 1), np.int8)
    for o in CORNERS:
        count += inside[o[0]:nx - 1 + o[0], o[1]:ny - 1 + o[1], o[2]:nz - 1 + o[2]]
    ci = np.nonzero((count > 0) & (count < 8))
    vals = [F[ci[0] + o[0], ci[1] + o[1], ci[2] + o[2]] for o in CORNERS]
    acc = np.zeros((len(ci[0]), 3), f32)
    n = np.zeros(len(ci[0]), f32)
    for a, b in EDGES:
        fa, fb = vals[a], vals[b]
        x = (fa < 0) != (fb < 0)
        t = np.where(x, fa / np.where(x, fa - fb, 1), 0)
        p = CORNERS[a] + t[:, None] * (CORNERS[b] - CORNERS[a])
        acc[x] += p[x]
        n[x] += 1
    verts = lo + (np.stack(ci, 1) + acc / n[:, None]) * h
    idx = np.full((nx - 1, ny - 1, nz - 1), -1, np.int64)
    idx[ci] = np.arange(len(ci[0]))
    faces = []
    for axis in range(3):
        sl_a = [slice(1, -1)] * 3
        sl_b = [slice(1, -1)] * 3
        sl_a[axis], sl_b[axis] = slice(0, -1), slice(1, None)
        a, b = inside[tuple(sl_a)], inside[tuple(sl_b)]
        I = np.nonzero(a != b)
        flip = a[I]
        I = [I[0] + (axis != 0), I[1] + (axis != 1), I[2] + (axis != 2)]
        u, v = [(1, 2), (2, 0), (0, 1)][axis]
        quad = []
        for du, dv in [(-1, -1), (0, -1), (0, 0), (-1, 0)]:
            c = [I[0].copy(), I[1].copy(), I[2].copy()]
            c[u] = c[u] + du
            c[v] = c[v] + dv
            quad.append(idx[c[0], c[1], c[2]])
        q = np.stack(quad, 1)
        q[~flip] = q[~flip][:, ::-1]
        faces.append(q)
    return verts.astype(f32), np.concatenate(faces)


def to_blender(V):
    return np.stack([V[:, 0], -V[:, 2], V[:, 1]], 1)


def from_blender(B):
    return np.stack([B[:, 0], B[:, 2], -B[:, 1]], 1).astype(f32)


def polish(V, F, keep):
    """Decimate a mesh to about keep vertices (symmetric), returning game-space arrays."""
    me = bpy.data.meshes.new('tmp')
    me.from_pydata(to_blender(V).tolist(), [], F.tolist())
    me.update()
    ob = bpy.data.objects.new('tmp', me)
    studio.collection.objects.link(ob)
    if keep < len(V):
        m = ob.modifiers.new('dec', 'DECIMATE')
        m.ratio = keep / len(V)
        m.use_symmetry = True
        m.symmetry_axis = 'X'
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    em = ev.to_mesh()
    co = np.empty(len(em.vertices) * 3, f32)
    em.vertices.foreach_get('co', co)
    faces = [tuple(p.vertices) for p in em.polygons]
    ev.to_mesh_clear()
    bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.meshes.remove(me)
    return from_blender(co.reshape(-1, 3)), faces


def sculpt(fn, lo, hi, h, keep):
    F, o = sample(fn, lo, hi, h)
    V, Q = surface_nets(F, o, h)
    # snap onto the true surface
    e = f32(h * .5)
    for _ in range(2):
        d = fn(V)
        g = np.stack([fn(V + V3(*(e * np.eye(3)[i]))) - d for i in range(3)], 1) / e
        V = V - np.clip(d, -h, h)[:, None] * g / np.maximum((g * g).sum(1), 1e-6)[:, None]
    return polish(V, Q, keep)


DIRS = np.array([(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)] +
                [(a, b, c) for a in (-1, 1) for b in (-1, 1) for c in (-1, 1)], f32)
DIRS /= np.linalg.norm(DIRS, axis=1, keepdims=True)


def cavity(fn, P, r):
    """-1 in creases .. +1 on ridges: the mean field around each surface point."""
    m = np.zeros(len(P), f32)
    for d in DIRS:
        m += fn(P + d * f32(r))
    return np.clip(m / len(DIRS) / r, -1, 1)


def sculpted(paint, fn, fine=.45, broad=.3):
    """Hand-painted form: darken creases and catch light on ridges."""
    def col(P):
        k = 1 + fine * cavity(fn, P, .02) + broad * cavity(fn, P, .06)
        return paint(P) * np.clip(k, .5, 1.3)[:, None]
    return col


class Mesh:
    """Game-space vertex soup: positions, faces, linear colours, surface classes, groups."""

    def __init__(self, name):
        self.name = name
        self.V, self.F, self.C, self.S, self.G = [], [], [], [], []
        self.n = 0

    def add(self, V, faces, col, surf, group=0):
        V = np.asarray(V, f32)
        if callable(col):
            C = col(V)
        elif np.ndim(col) == 2:
            C = col
        else:
            C = np.tile(np.asarray(col, f32), (len(V), 1))
        S = surf(V) if callable(surf) else np.full(len(V), surf, f32)
        self.V.append(V)
        self.C.append(np.asarray(C, f32))
        self.S.append(np.asarray(S, f32))
        self.G.append(np.full(len(V), group, np.int32))
        self.F += [tuple(int(i) + self.n for i in f) for f in faces]
        self.n += len(V)

    def arrays(self):
        return np.concatenate(self.V), np.concatenate(self.C), np.concatenate(self.S), np.concatenate(self.G)

    def finish(self, parent, keys=(), props=None, base=None):
        V, C, S, G = self.arrays()
        if base is not None:
            V = base
        me = bpy.data.meshes.new(self.name)
        me.from_pydata(to_blender(V).tolist(), [], self.F)
        me.update()
        col = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        col.data.foreach_set('color', np.concatenate([np.clip(C, 0, 4), np.ones((len(C), 1), f32)], 1).ravel())
        me.color_attributes.active_color = col
        me.color_attributes.render_color_index = 0
        sa = me.attributes.new('_surf', 'FLOAT', 'POINT')
        sa.data.foreach_set('value', S)
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
        ob = bpy.data.objects.new(self.name, me)
        studio.collection.objects.link(ob)
        ob.parent = parent
        for k, v in (props or {}).items():
            ob[k] = v
        if keys:
            ob.shape_key_add(name='Basis', from_mix=False)
            for key, co in keys:
                sk = ob.shape_key_add(name=key, from_mix=False)
                sk.data.foreach_set('co', to_blender(co).ravel())
                sk.value = 0        # rest face: the bake and the exported default weights must not stack every mood
        return ob


# Swept tubes and spheres for strands, teeth, brows and eyes.
def tube(pts, rads, sides=10, up=(0, 0, 1), e=1.0, warp=None, caps=True):
    pts = [Vector(p) for p in pts]
    m = len(pts)
    tang = [(pts[min(j + 1, m - 1)] - pts[max(j - 1, 0)]).normalized() for j in range(m)]
    n1 = Vector(up)
    n1 = (n1 - tang[0] * n1.dot(tang[0])).normalized()
    V = []
    for j, p in enumerate(pts):
        if j:
            n1 = tang[j - 1].rotation_difference(tang[j]) @ n1
            n1 = (n1 - tang[j] * n1.dot(tang[j])).normalized()
        n2 = n1.cross(tang[j])
        r = rads[j] if isinstance(rads[j], (tuple, list)) else (rads[j], rads[j])
        for i in range(sides):
            a = 2 * pi * i / sides
            ca, sa = cos(a), sin(a)
            ca, sa = math.copysign(abs(ca) ** e, ca), math.copysign(abs(sa) ** e, sa)
            q = p + n1 * ca * r[0] + n2 * sa * r[1]
            if warp:
                q = warp(q, j / (m - 1), a, p)
            V.append(tuple(q))
    F = [(j * sides + i, (j + 1) * sides + i, (j + 1) * sides + (i + 1) % sides, j * sides + (i + 1) % sides)
         for j in range(m - 1) for i in range(sides)]
    if caps:
        F.append(tuple(range(sides))[::-1])
        F.append(tuple((m - 1) * sides + i for i in range(sides)))
    return np.array(V, f32), F


def ball(c, r, nu=24, nv=16, rotm=None):
    V = []
    for j in range(nv + 1):
        t = -pi / 2 + pi * j / nv
        for i in range(nu):
            a = 2 * pi * i / nu
            u = np.array([cos(a) * cos(t), sin(t), sin(a) * cos(t)], f32)
            if rotm is not None:
                u = rotm @ u
            V.append(np.asarray(c, f32) + u * np.asarray(r, f32))
    F = [(j * nu + i, (j + 1) * nu + i, (j + 1) * nu + (i + 1) % nu, j * nu + (i + 1) % nu) for j in range(nv) for i in range(nu)]
    return np.array(V, f32), F


# ---------------------------------------------------------------------------- the head
EX, EY, ER = .29, 2.265, .135         # eye centre (x, y) and eyeball radius
MOUTH_Y = 1.765                        # resting line between the lips


MOUTH_W = .25                          # half width of the lips' opening


def mouth_line(x):
    return MOUTH_Y + .03 * (x / MOUTH_W) ** 2


class Head:
    """The sculpted head of one striker; f tweaks proportions for personality."""

    def __init__(self, f):
        g = lambda k: f.get(k, 1.0)
        self.jaw, self.chin, self.nose, self.lips = g('jaw'), g('chin'), g('nose'), g('lips') * 1.12
        self.cheek, self.brow, self.ears = g('cheek'), g('brow'), g('ears')
        self.ez = None

    def base(self, P, eyes=True):
        """Skull, face and features without the mouth opening (and optionally the eye sockets)."""
        M = mirror(P)
        j, ch = self.jaw, self.chin
        d = ell(P, (0, 2.47, -.06), (.79, .69, .82))                                      # cranium
        d = smin(d, ell(P, (0, 2.16, .1), (.67, .54, .68)), .18)                         # mid face
        d = smin(d, ell(P, (0, 1.84, .14), (.42 * j, .36, .56)), .2)                     # jaw
        d = smin(d, ell(P, (0, 1.55, .47), (.2 * ch, .16, .21 * ch)), .13)              # chin
        d = smin(d, cone(M, (.44 * j, 2.0, -.06), (.15 * ch, 1.53, .42), .09, .08), .11)  # jawline
        d = smin(d, ell(M, (.4, 2.1, .36), (.22 * self.cheek, .15, .25)), .1)           # cheekbones
        d = smin(d, ell(P, (0, 2.44, .56), (.58, .1 * self.brow, .21)), .1)              # brow ridge
        d = smin(d, ell(P, (0, 1.82, .52), (.33, .25, .3)), .12)                         # muzzle
        # nose: bridge, rounded tip, nostril wings
        n = self.nose
        nose = cone(P, (0, 2.36, .7), (0, 2.04, .86), .06 * n, .085 * n)
        nose = smin(nose, sph(P, (0, 1.985, .88), .118 * n), .06)
        nose = smin(nose, ell(M, (.12 * n, 1.952, .8), (.085 * n, .072, .08)), .045)
        d = smin(d, nose, .06)
        d = smax(d, -ell(M, (.066 * n, 1.91, .845), (.034 * n, .021, .05)), .015)         # nostrils
        # lips
        L = self.lips
        d = smin(d, ell(P, (0, 1.797, .75), (.235 * L, .05 * L, .085)), .04)             # upper lip
        d = smin(d, ell(P, (0, 1.73, .735), (.2 * L, .058 * L, .085)), .04)             # lower lip
        d = smax(d, -ell(P, (0, 1.862, .78), (.026, .045, .03)), .025)                   # philtrum
        d = smax(d, -ell(P, (0, 1.665, .725), (.12, .018, .04)), .03)                    # under the lip
        for s in (-1, 1):
            d = smax(d, -cone(P, (s * .14, 1.95, .78), (s * .26, 1.76, .67), .01, .012), .03)  # smile folds
        # ears
        q = rot(M, (.765, 2.19, -.05), 'y', -.42)
        e = self.ears
        ear = ell(q, (0, 0, 0), (.065, .21 * e, .14 * e))
        ear = smax(ear, -ell(q, (.045, .01, .01), (.045, .14 * e, .085 * e)), .03)        # bowl
        ear = smin(ear, ell(q, (0, -.17 * e, .03), (.045, .07, .06)), .03)               # lobe
        d = smin(d, ear, .05)
        # neck, cut flat where it disappears into the collar
        d = smin(d, cone(P, (0, 1.3, -.07), (0, 1.86, -.12), .155, .18), .12)
        d = smax(d, 1.32 - P[:, 1], .02)
        if eyes:
            d = smax(d, -sph(M, (EX, EY, self.eye_z()), ER * 1.22), .05)                  # sockets
        return d

    def eye_z(self):
        if self.ez is None:
            z = np.linspace(0.2, 1.2, 400, dtype=f32)
            P = np.stack([np.full_like(z, EX), np.full_like(z, EY), z], 1)
            d = self.base(P, eyes=False)
            self.ez = float(z[np.nonzero(d < 0)[0].max()]) - ER * .72
        return self.ez

    def pocket(self, P):
        return ell(P, (0, 1.76, .59), (.245 * self.lips, .11, .14))

    def slit(self, P):
        x, y, z = P[:, 0], P[:, 1], P[:, 2]
        across = (np.sqrt((x / (MOUTH_W * self.lips)) ** 2 + ((z - .79) / .16) ** 2) - 1) * .1
        return np.maximum(np.abs(y - mouth_line(x)) - .0125, across)

    def skin(self, P):
        d = self.base(P)
        return smax(d, -np.minimum(self.slit(P), self.pocket(P)), .012)


# The hairline: height above which the scalp carries hair, by direction around the head.
def hairline(P):
    phi = np.abs(np.arctan2(P[:, 0], P[:, 2] + .05))
    hl = np.interp(phi, [0, .55, 1.0, 1.35, 1.8, 2.4, pi], [2.66, 2.62, 2.52, 2.47, 2.4, 2.2, 2.02])
    return hl.astype(f32)


# ---------------------------------------------------------------------------- expressions
# jaw: radians the jaw drops; lower/upper: lip pulls; smile: corners up (+) or down (-);
# wide: corners out; cheek: cheek raise 0..1; sneer: nose wrinkle 0..1; pout; press; asym: lopsided;
# lift/tilt/pinch/skew: brows; tongue: tongue forward.
EXPRESSIONS = [
    ('Happy', dict(jaw=.035, lower=.075, upper=.022, smile=.085, wide=.07, cheek=1, lift=.035, tilt=-.01)),
    ('Angry', dict(jaw=.012, lower=.06, upper=.05, smile=-.02, wide=.06, sneer=1, cheek=.5, lift=-.06, tilt=.1, pinch=.035)),
    ('Sad', dict(smile=-.05, pout=.025, lower=.008, wide=-.01, lift=.015, tilt=-.11, pinch=.02)),
    ('Focus', dict(smile=-.01, press=.016, wide=-.012, lift=-.045, tilt=.05, pinch=.022)),
    ('Dizzy', dict(jaw=.16, lower=.02, asym=.035, skew=.05, tilt=-.05, lift=.02, tongue=.07)),
]
REST = dict(press=.012, smile=.008)    # the resting face: lips closed, a hint of a smile
G_SKIN, G_BROW, G_UTEETH, G_JAW, G_BEARD = 0, 1, 2, 3, 4


def deform(P, G, E):
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    ax, s = np.abs(x), np.sign(x)
    D = np.zeros_like(P)
    front = ss(.25, .6, z)
    yc = mouth_line(np.minimum(ax, MOUTH_W * 1.1))
    # below the lips: a hard split inside the mouth, a soft one past its corners
    split = (y < yc).astype(f32)
    soft = ss(yc + .07, yc - .07, y)
    low = mix(split, soft, ss(MOUTH_W * 1.05, MOUTH_W * 1.35, ax)) * front
    jaw_w = low * ss(1.3, 1.52, y + .25 * z) * ss(.62, .3, ax)
    jaw_w = np.where(G == G_JAW, 1, jaw_w)
    th = E.get('jaw', 0)
    D[:, 1] -= th * (z + .1) * jaw_w
    D[:, 2] += th * (y - 2.05) * jaw_w * .6
    lower_lip = low * gs((x / .25) ** 2 + ((y - 1.73) / .07) ** 2)
    upper_lip = (1 - low) * front * gs((x / .27) ** 2 + ((y - 1.8) / .065) ** 2)
    D[:, 1] += -E.get('lower', 0) * lower_lip + E.get('upper', 0) * upper_lip
    D[:, 1] += E.get('press', 0) * (lower_lip - upper_lip)
    D[:, 2] += E.get('pout', 0) * lower_lip
    D[:, 1] += E.get('pout', 0) * .4 * lower_lip
    for side in (-1, 1):
        cw = gs(((x - side * MOUTH_W * 1.1) / .12) ** 2 + ((y - 1.77) / .1) ** 2) * front
        lift = E.get('smile', 0) + side * E.get('asym', 0)
        D[:, 0] += side * E.get('wide', 0) * cw
        D[:, 1] += lift * cw
        D[:, 2] -= .35 * abs(lift) * cw
    cheek = gs(((ax - .37) / .16) ** 2 + ((y - 1.99) / .13) ** 2) * front
    D[:, 1] += .045 * E.get('cheek', 0) * cheek
    D[:, 2] += .03 * E.get('cheek', 0) * cheek
    wing = gs(((ax - .1) / .09) ** 2 + ((y - 1.97) / .08) ** 2) * front
    D[:, 1] += .025 * E.get('sneer', 0) * wing
    # brows carry the forehead with them
    bw = np.where(G == G_BROW, 1, gs(((ax - .3) / .24) ** 2 + ((y - 2.47) / .13) ** 2) * front)
    D[:, 1] += bw * (E.get('lift', 0) + E.get('tilt', 0) * (ax - .3) / .2 + s * E.get('skew', 0))
    D[:, 0] -= s * bw * E.get('pinch', 0) * gs(((ax - .12) / .14) ** 2)
    D[:, 2] += np.where(G == G_JAW, E.get('tongue', 0) * ss(1.7, 1.74, y), 0)
    D[G == G_UTEETH] = 0
    D[np.abs(D).max(1) < 3e-4] = 0      # keep the morphs sparse so the files stay small
    return D


# ---------------------------------------------------------------------------- face paint
def skin_paint(T, H):
    skin, blush, hair = lin(T['skin']), lin(T['blush']), lin(T['hair'])
    lip = mix(skin, blush, .55) * .82
    mouth = lin('4a0f18')
    style = T['style']
    fade = style in ('crop', 'twists', 'spikes', 'mohawk', 'fauxhawk')
    nz = Noise(7, 60)

    def paint(P):
        x, y, z = P[:, 0], P[:, 1], P[:, 2]
        ax = np.abs(x)
        c = np.tile(skin, (len(P), 1))
        # warm the cheeks, nose and ears; shade under the jaw
        c = mix(c, blush, .2 * gs(((ax - .42) / .2) ** 2 + ((y - 2.0) / .16) ** 2))
        c = mix(c, blush, .25 * gs((x / .12) ** 2 + ((y - 1.99) / .1) ** 2 + ((z - .92) / .1) ** 2))
        c = mix(c, skin * .85, .5 * ss(.66, .78, ax) * gs(((y - 2.19) / .25) ** 2) * ss(.25, -.1, z))
        c = c * (1 - .1 * ss(1.62, 1.42, y)[:, None])
        # lid creases above the sockets and a little shadow beneath
        for s in (-1, 1):
            r2 = ((x - s * EX) / .2) ** 2 + ((y - (EY + .12)) / .06) ** 2
            c = c * (1 - .14 * gs(r2) * ss(.3, .5, z))[:, None]
            c = c * (1 - .1 * gs(((x - s * EX) / .17) ** 2 + ((y - (EY - .16)) / .05) ** 2))[:, None]
        # lips and the inside of the mouth
        lipd = np.minimum(ell(P, (0, 1.797, .75), (.235 * H.lips, .05 * H.lips, .085)), ell(P, (0, 1.73, .735), (.2 * H.lips, .058 * H.lips, .085)))
        c = mix(c, lip, ss(.02, -.004, lipd) * ss(.62, .72, z))
        inner = np.minimum(H.pocket(P), H.slit(P))
        c = mix(c, mouth, ss(.012, .0, inner) * ss(.86, .76, z))
        # scalp: a skin fade under styled tops, solid hair under full ones
        hl = hairline(P)
        if fade:
            g = ss(hl - .1, hl + .02, y) * (.4 + .6 * ss(2.2, 2.62, y))
            if style == 'mohawk':
                g = g * (.45 + .55 * ss(.3, .12, ax))
            g = g * (.82 + .18 * Noise(8, 220)(P))
            col = mix(skin * .8, hair, .82)
            c = mix(c, col, g)
            if style == 'twists':
                # a shaved part line on the right side
                part = gs(((y - (2.5 + .18 * ss(-.3, .4, z))) / .012) ** 2) * ss(.4, .6, x) * ss(-.4, .0, z) * ss(.5, .3, z)
                c = mix(c, skin * .95, part)
        else:
            c = mix(c, hair * .8, ss(hl - .04, hl + .02, y))
        if T['beard']:
            c = mix(c, mix(skin, hair, .4), .5 * ss(2.0, 1.9, y) * ss(.3, .5, z + .2 * ax) * (1 - ss(.02, -.02, inner)))
        elif style != 'bun':
            # stubble along the jaw
            jaw = ss(1.98 - .25 * ss(.15, .6, ax) + .03, 1.98 - .25 * ss(.15, .6, ax) - .06, y) * ss(.1, .4, z)
            c = mix(c, mix(skin, hair, .55) * .85, .22 * jaw * ss(.14, .32, ax) * (1 - gs((x / .26) ** 2 + ((y - 1.77) / .07) ** 2)) * (.8 + .4 * nz(P)))
        return c * (1 + .03 * nz(P * .3))[:, None]
    return paint


def eyeballs(T, H):
    iris = lin(T['iris'])
    gaze = Vector((.22, -.03, 1)).normalized()
    rm = np.array(Vector((0, 1, 0)).rotation_difference(gaze).to_matrix(), f32)
    g = np.array(gaze, f32)
    out = []
    for s in (-1, 1):
        c = np.array([s * EX, EY, H.eye_z()], f32)
        V, F = ball(c, (ER, ER, ER), 40, 28, rm)

        def col(P, c=c):
            d = (P - c) / ER
            ang = np.arccos(np.clip(d @ g, -1, 1))
            w = mix(np.tile(lin('f4efe8'), (len(P), 1)), lin('d8a8a0'), .5 * ss(.9, 1.6, ang))
            ring = ss(.4, .62, ang)
            ir = iris * (1.35 - .75 * ring)[:, None]
            ir = mix(ir, lin('120a08'), ss(.56, .66, ang))
            o = mix(w, ir, 1 - ss(.66, .7, ang))
            return mix(o, lin('040406'), 1 - ss(.27, .3, ang))
        out.append((V, F, col))
    return out


def brows(T, H, bvh):
    hair = lin(T['hair']) * .8
    V_all, F_all = [], []
    for s in (-1, 1):
        pts, h = [], []
        for k in range(14):
            u = k / 13
            x = .1 + .42 * u
            y = 2.425 + .075 * sin(pi * min(1, u * 1.15)) - .02 * u
            hit = bvh.ray_cast(Vector((s * x, y, 3)), Vector((0, 0, -1)))[0]
            pts.append((s * x, y, (hit.z if hit else .6) + .018))
            h.append(.016 + .024 * sin(pi * min(1, .25 + u * .9)) ** .6)
        V, F = tube(pts, [(r, .016) for r in h], 12, up=(0, 1, 0), e=.6)
        V_all.append(V)
        F_all.append(F)
    nz = Noise(3, 90)
    return V_all, F_all, lambda P: hair * (.75 + .45 * (nz(P * np.array([1, 2.5, 1], f32)) * .5 + .5))[:, None]


def teeth(H):
    out = []
    L = H.lips
    for top, bot, z0, w, group in [(1.815, 1.744, .715, .185 * L, G_UTEETH), (1.744, 1.7, .7, .16 * L, G_JAW)]:
        xs = np.linspace(-w, w, 26)
        pts = [(x, (top + bot) / 2 + .015 * (x / w) ** 2, z0 - 2.1 * x * x) for x in xs]
        V, F = tube(pts, [((top - bot) / 2, .016)] * len(pts), 10, up=(0, 1, 0), e=.35)
        tw = .075 if group == G_UTEETH else .06

        def col(P, tw=tw, w=w):
            f = (np.abs(P[:, 0]) / tw) % 1
            edge = ss(.1, .0, np.minimum(f, 1 - f))
            c = mix(np.tile(lin('f6f1e6'), (len(P), 1)), lin('b9ac98'), .9 * edge)
            return mix(c, lin('3a1418'), ss(.5 * w, .9 * w, np.abs(P[:, 0])))     # back teeth sink into the mouth's shadow
        out.append((V, F, col, group))
    tongue = ball((0, 1.72, .61), (.15 * L, .04, .1), 20, 10)
    out.append((tongue[0], tongue[1], lin('c04a58'), G_JAW))
    return out


# ---------------------------------------------------------------------------- hair
def strands(T, rnd, kind):
    """Twists and locs as coiled tubes rooted on the crown."""
    hair, tip = lin(T['hair']), lin(T['tip'])
    V_all, F_all, C_all = [], [], []
    n = 78 if kind == "twists" else 40
    k = 0
    while k < n:
        if kind == 'twists':
            # rooted all over the styled top, springing up and out like a fountain, tips flopping over
            x, z = rnd.uniform(-.56, .56), rnd.uniform(-.6, .62)
            q = 1 - (x / .79) ** 2 - ((z + .06) / .82) ** 2
            if q < .25:
                continue
            y = 2.47 + .69 * math.sqrt(q)
            yb = 2.6 + .17 * ss(.3, .72, abs(x)) + .1 * ss(-.1, -.6, z) - .04 * ss(.3, .7, z)
            if y < yb + .06:
                continue
            k += 1
            nrm = Vector((x / .79 ** 2, (y - 2.47) / .69 ** 2, (z + .06) / .82 ** 2)).normalized()
            root = Vector((x, y - .03, z))
            hz = Vector((nrm.x, 0, nrm.z + .15))
            hz = hz.normalized() if hz.length > 1e-3 else Vector((0, 0, 1))
            L = rnd.uniform(.36, .56) * (1 - .25 * ss(.3, .62, z))
            d = (nrm * .8 + Vector((0, .75, .12)) + Vector((rnd.uniform(-.15, .15), 0, rnd.uniform(-.15, .15)))).normalized()
            pts = [root + d * L * f + Vector((0, -.5 * L * f ** 2.2, 0)) + hz * .32 * L * f * f for f in np.linspace(0, 1, 18)]
            rads = [.064 * (1 - .35 * f) * (1 + .4 * ss(.06, 0, f)) for f in np.linspace(0, 1, 18)]
        else:
            # locs: rooted over the crown, they hug the skull, sweep back from the face and hang to the shoulders
            k += 1
            ph0 = rnd.uniform(-pi, pi)
            ph1 = math.copysign(max(abs(ph0), rnd.uniform(1.05, 1.5)), ph0 if abs(ph0) > .02 else 1)
            th0 = rnd.uniform(.12, .55)
            pad = .075 + .014 * (k % 3)
            y_end = rnd.uniform(1.55, 1.85)
            pts = []
            for f in np.linspace(0, 1, 12):
                th, ph = th0 + (pi / 2 - th0) * f, ph0 + (ph1 - ph0) * ss(0, .35, f) ** .7
                pts.append(Vector(((.79 + pad) * sin(th) * sin(ph), 2.47 + (.69 + pad) * cos(th), -.06 + (.82 + pad) * sin(th) * cos(ph))))
            end, flare = pts[-1], Vector((sin(ph1), 0, cos(ph1)))
            for f in np.linspace(0, 1, 11)[1:]:
                pts.append(end + Vector((0, -(end.y - y_end) * f, 0)) + flare * .12 * f * f)
            rads = [.058 * (1 - .2 * f) for f in np.linspace(0, 1, len(pts))]
        ph = rnd.uniform(0, 6)

        def warp(q, f, ang, p, ph=ph):
            return p + (q - p) * (1 + .16 * sin(3 * ang + 38 * f + ph))
        V, F = tube(pts, rads, 10, warp=warp)
        f = np.repeat(np.linspace(0, 1, len(pts)), 10).astype(f32)
        grain = (np.sin(np.arange(len(V)) * 1.7) * .5 + .5).astype(f32)
        C = mix(np.tile(hair, (len(V), 1)), tip, ss(.55, .8, f)) * (.75 + .35 * grain)[:, None]
        V_all.append(V)
        F_all.append(F)
        C_all.append(C)
    return V_all, F_all, C_all


def hair_field(T, H, rnd):
    style = T['style']
    nz, nz2 = Noise(11, 16), Noise(12, 34)
    seeds = [(rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(0, 1)) for _ in range(40)]
    seeds.sort(key=lambda q: q[0])

    def scalp(P, t):
        return H.base(P, eyes=False) - t

    def scalp_y(x, z, off):
        k = 1 - (x / .79) ** 2 - ((z + .06) / .82) ** 2
        return 2.47 + .69 * math.sqrt(max(k, 0)) + off

    def top_region(P, y0):
        return smax(hairline(P) - P[:, 1], y0 - P[:, 1], .05)

    def styled_top(P):
        # a top block above faded sides: the boundary climbs over the temples and round the back
        ax, z = np.abs(P[:, 0]), P[:, 2]
        yb = 2.6 + .17 * ss(.3, .72, ax) + .1 * ss(-.1, -.6, z) - .04 * ss(.3, .7, z)
        return smax(yb - P[:, 1], hairline(P) - P[:, 1], .04)

    def fn(P):
        x, y, z = P[:, 0], P[:, 1], P[:, 2]
        if style == 'crop':
            d = smax(scalp(P, .035 + .04 * ss(2.7, 3.05, y)), styled_top(P), .04)
            for (a, b, c) in seeds:
                ang = a * 1.2
                back = -.6 + .55 * (b * .5 + .5)
                r0 = (sin(ang) * .5 * (1 - .3 * c), scalp_y(sin(ang) * .5, back, .02), back)
                tx = sin(ang) * .62
                tz = .5 * cos(ang) + .08
                lift = .1 + .2 * cos(ang) ** 4 + .06 * c                                  # a quiff at the front
                r1 = (tx, scalp_y(tx, tz, .06) + lift, tz)
                d = smin(d, cone(P, r0, r1, .1, .022), .03)
            d = d + .005 * nz2(P)
        elif style == 'spikes':
            d = smax(scalp(P, .05), styled_top(P), .05)
            for k, (a, b, c) in enumerate(seeds[:24]):
                ux, uz = a * .75, b * .7 - .1
                ul = math.hypot(ux, uz)
                d = smin(d, cone(P, (ux, 2.75 + .3 * (1 - ul), uz), (ux * 1.35, 3.35 + .12 * c - .25 * ul, uz * 1.2 - .12), .13, .012), .05)
            d = d + .008 * nz2(P)
        elif style == 'mohawk':
            d = smax(scalp(P, .03), smax(top_region(P, 2.5), np.abs(x) - .17, .05), .05)
            for k in range(11):
                f = k / 10
                ang = -.2 + 2.3 * f
                base = (0, 2.5 + .72 * cos(ang - .6), .82 * sin(ang + .1) - .1)
                tipp = (0, base[1] + .45 + .12 * sin(pi * f), base[2] - .32)
                d = smin(d, cone(P, base, tipp, .16, .02), .07)
            d = d + .01 * np.sin(z * 30 + y * 12 + 2 * nz(P)) * (np.abs(x) < .2)
        elif style == 'fauxhawk':
            d = smax(scalp(P, .06), styled_top(P), .05)
            d = smin(d, ell(P, (0, 3.08, .05), (.3, .28, .62)), .15)
            for k, (a, b, c) in enumerate(seeds[:14]):
                d = smin(d, cone(P, (a * .2, 3.0, b * .5), (a * .1, 3.42 + .1 * c, b * .5 + .15), .1, .015), .06)
            d = d + .01 * nz2(P)
        elif style == 'afro':
            d = ell(P, (0, 2.8, -.22), (1.0, .82, .92))
            d = smax(d, hairline(P) - .03 - y, .05)
            d = smax(d, z - (.42 + .9 * (y - 2.6)), .06)                                 # recede from the face
            d = d + .045 * nz(P * 1.4) + .02 * nz2(P * 1.6)
            d = smin(d, smax(scalp(P, .05), hairline(P) - y, .03), .05)
        elif style == 'bun':
            hl = hairline(P)
            d = smax(scalp(P, .01 + .05 * ss(hl - .02, hl + .2, y)), hl - .02 - y, .03)   # no ledge at the hairline
            d = d + .0012 * np.sin(np.arctan2(x - .15, z + .3) * 70) - .025 * gs(((x - .15) / .03) ** 2) * ss(2.7, 2.9, y) * ss(-.2, .3, z)
            for k in range(7):                                                          # swept bangs
                f = k / 6
                a0 = (.2 - .06 * f, 3.0 - .05 * f, .42 + .06 * f)
                a1 = (-.08 - .16 * f, 2.84 - .07 * f, .76 - .02 * f)
                a2 = (-.3 - .18 * f, 2.56 - .06 * f, .75 - .1 * f)
                d = smin(d, cone(P, a0, a1, .085, .07), .04)
                d = smin(d, cone(P, a1, a2, .07, .022), .04)
            bun = ell(P, (0, 3.2, -.42), (.3, .27, .3))
            bun = bun + .012 * np.sin(np.arctan2(x, z + .42) * 3 + (y - 3.2) * 40)
            d = smin(d, bun, .08)
        else:  # twists, locs: a short base under the strands
            if style == 'twists':
                d = smax(scalp(P, .035), styled_top(P), .05)
            else:
                hl = hairline(P)
                d = smax(scalp(P, .008 + .03 * ss(hl, hl + .2, y)), hl - .02 - y, .03)
            d = d + .006 * nz2(P)
        return d
    return fn


def beard_field(T, H):
    kind = T['beard']
    nz = Noise(21, 70)

    def fn(P):
        x, y, z = P[:, 0], P[:, 1], P[:, 2]
        ax = np.abs(x)
        if kind == 'full':
            top = 1.9 + .06 * ss(.22, .4, ax) + .28 * ss(.45, .68, ax)
            t = .05 + .03 * ss(1.75, 1.45, y)
        else:
            top = 1.88 - .4 * ss(.12, .3, ax)
            t = .045 + 0 * y
        d = H.base(P, eyes=False) - t
        d = smax(d, y - top, .03)
        d = smax(d, -.2 - z, .05)
        d = smax(d, -ell(P, (0, MOUTH_Y, .79), (.3 * H.lips, .08, .2)), .03)
        d = smax(d, -ell(P, (0, 1.99, .9), (.15, .09, .2)), .03)                 # clear of the nose
        return d + .01 * nz(P)
    return fn


# ---------------------------------------------------------------------------- body
SEG = {'a': ((0, 1), (1, 1)), 'b': ((1, 1), (1, .5)), 'c': ((1, .5), (1, 0)), 'd': ((0, 0), (1, 0)),
       'e': ((0, .5), (0, 0)), 'f': ((0, 1), (0, .5)), 'g': ((0, .5), (1, .5))}
GLYPH = {'0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'ab', '8': 'abcdefg', '9': 'abcfgd'}


def number_dist(x, y, num, cx, cy, h):
    """Distance to a painted shirt number centred at (cx, cy) with height h."""
    s = str(num)
    w = h * .55
    gap = w * .45
    total = len(s) * w + (len(s) - 1) * gap
    d = np.full_like(x, 9)
    for i, ch in enumerate(s):
        ox = cx - total / 2 + i * (w + gap)
        for seg in GLYPH[ch]:
            (ax_, ay), (bx, by) = SEG[seg]
            if ch == '7' and seg == 'b':
                ax_, ay, bx, by = 1, 1, .35, 0                                      # a slanted seven
            a = np.array([ox + ax_ * w, cy - h / 2 + ay * h], f32)
            b = np.array([ox + bx * w, cy - h / 2 + by * h], f32)
            p = np.stack([x, y], 1) - a
            ba = b - a
            t = np.clip((p @ ba) / (ba @ ba), 0, 1)
            d = np.minimum(d, length(p - np.outer(t, ba)))
    return d


def torso(T, flip=False):
    kit, dark, acc, shorts = lin(T['kit']), lin(T['dark']), lin(T['accent']), lin(T['shorts'])

    def fn(P):
        M = mirror(P)
        d = ell(P, (0, 1.12, 0), (.37, .3, .26))
        d = smin(d, ell(P, (0, .9, .01), (.33, .2, .24)), .1)
        d = smin(d, sph(M, (.32, 1.24, 0), .13), .12)
        d = smin(d, ell(P, (0, .74, 0), (.35, .14, .26)), .05)
        d = smin(d, cone(M, (.16, .74, 0), (.19, .5, .01), .16, .14), .06)                # shorts legs
        d = smax(d, -cone(P, (0, 1.25, 0), (0, 1.6, -.02), .135, .14), .03)               # neck opening
        rib = smax(np.abs(length(P[:, [0, 2]] - np.array([0, -.015], f32)) - .165) - .035, np.abs(P[:, 1] - 1.38) - .03, .02)
        return smin(d, rib, .02)
    nz = Noise(5, 40)

    def paint(P):
        x, y, z = P[:, 0], P[:, 1], P[:, 2]
        ax = np.abs(x)
        c = np.tile(kit, (len(P), 1))
        c = mix(c, dark, ss(.27, .3, ax) * ss(.8, .95, y))                                 # side panels
        vy = 1.36 - .2 * ss(.13, 0, ax)
        c = mix(c, acc, ss(.025, .012, np.abs(y - vy)) * ss(0, .1, z) * ss(.16, .1, ax))   # V collar
        c = mix(c, acc, ss(1.33, 1.35, y))
        rr = np.sqrt((x - .15) ** 2 + (y - 1.18) ** 2)
        c = mix(c, acc, ss(.055, .045, rr) * ss(.1, .2, z))                                # crest
        c = mix(c, dark, ss(.03, .022, rr) * ss(.1, .2, z))
        nd = number_dist(-x if flip else x, y, T['num'], -.16, 1.13, .16)
        c = mix(c, acc, ss(.026, .018, nd) * ss(.1, .2, z))
        sc = np.tile(shorts, (len(P), 1))
        sc = mix(sc, acc, ss(.025, .015, np.abs(ax - .33 + (.8 - y) * .08)) * ss(.85, .55, y))
        sc = mix(sc, acc, ss(.53, .51, y))
        c = mix(c, sc, ss(.83, .8, y))
        c = mix(c, acc, ss(.012, .0, np.abs(y - .815)))                                   # waistband
        return c * (.95 + .08 * nz(P))[:, None]
    return fn, paint, CLOTH


def arm(T, s):
    kit, acc, skin = lin(T['kit']), lin(T['accent']), lin(T['skin'])

    def fn(P):
        d = cone(P, (s * .4, 1.24, 0), (s * .49, 1.04, .02), .135, .12)                    # sleeve
        d = smin(d, cone(P, (s * .48, 1.06, .02), (s * .52, .86, .06), .072, .064), .04)  # upper arm
        d = smin(d, cone(P, (s * .52, .86, .06), (s * .53, .7, .12), .064, .056), .03)   # forearm
        d = smin(d, ell(P, (s * .535, .63, .13), (.055, .075, .062)), .03)                # hand
        d = smin(d, cone(P, (s * .52, .66, .17), (s * .51, .61, .2), .022, .02), .015)    # thumb
        for k in range(4):
            fx = s * (.56 - .005 * k)
            d = smin(d, cone(P, (fx, .62, .1 + .03 * k), (fx - s * .025, .57, .11 + .03 * k), .019, .017), .012)
        return d

    def sleeve(P):
        return P[:, 1] + .1 * (np.abs(P[:, 0]) - .45)

    def paint(P):
        y = P[:, 1]
        sl = ss(1.02, 1.05, sleeve(P))
        c = mix(np.tile(skin, (len(P), 1)), kit, sl)
        c = mix(c, acc, ss(.016, .008, np.abs(sleeve(P) - 1.065)) * sl)
        c = mix(c, acc, ss(.74, .745, y) * ss(.8, .795, y))                               # wristband
        return c

    def surf(P):
        y = P[:, 1]
        return np.where((sleeve(P) > 1.03) | ((y > .74) & (y < .8)), CLOTH, SKIN).astype(f32)
    return fn, paint, surf


def leg(T, s):
    skin, socks, acc = lin(T['skin']), lin(T['socks']), lin(T['accent'])
    base, trim, sole = (lin(c) for c in T['boot'])
    bx, bz = s * .26, .24
    nz = Noise(9 + s, 25)

    def boot(P):
        q = (P - V3(bx, 0, bz)) / f32(1.3)
        d = rbox(q, (0, .07, 0), (.11, .035, .41), .055)                                  # sole
        d = smin(d, ell(q, (0, .16, .25), (.18, .14, .27)), .07)                         # toe box
        d = smin(d, ell(q, (0, .2, -.02), (.18, .2, .3)), .08)                           # vamp
        d = smin(d, ell(q, (0, .19, -.26), (.16, .18, .15)), .06)                        # heel
        d = smin(d, cone(q, (0, .26, -.14), (0, .36, -.17), .12, .11), .06)             # collar
        d = smax(d, .02 - q[:, 1], .01)
        for k in range(5):                                                               # laces
            zz, yy = .2 - .08 * k, .32 + .025 * k
            d = smin(d, cone(q, (-.075, yy, zz), (.075, yy, zz - .015), .018, .018), .015)
        for zz in (-.3, -.2, .1, .22, .34):                                              # studs
            for xx in (-.08, .08):
                d = smin(d, cone(q, (xx, .045, zz), (xx, -.005, zz), .028, .022), .01)
        return d * f32(1.3)

    def fn(P):
        d = cone(P, (s * .21, .62, 0), (s * .24, .45, .02), .1, .085)                  # thigh
        d = smin(d, cone(P, (s * .24, .45, .02), (s * .25, .3, .02), .085, .08), .03)   # shin and sock
        return smin(d, boot(P), .05)

    def paint(P):
        x, y, z = P[:, 0], P[:, 1], P[:, 2]
        q = (P - V3(bx, 0, bz)) / f32(1.3)
        c = np.tile(skin, (len(P), 1))
        sc = mix(np.tile(socks, (len(P), 1)), acc, ss(.012, .006, np.abs(y - .4)) + ss(.012, .006, np.abs(y - .43)))
        c = mix(c, sc, ss(.47, .45, y))
        b = ss(.025, .004, boot(P))
        bc = np.tile(base, (len(P), 1))
        side = (np.abs(q[:, 0]) > .08).astype(f32)
        for k in range(2):                                                                # swept flashes
            line = q[:, 1] - (.1 + .1 * k) - .35 * (q[:, 2] - .05)
            bc = mix(bc, trim, ss(.025, .016, np.abs(line)) * side * ss(-.35, -.25, q[:, 2]) * ss(.3, .2, q[:, 2]))
        bc = mix(bc, trim, ss(-.25, -.3, q[:, 2]) * ss(.1, .14, q[:, 1]))                # heel counter
        bc = mix(bc, sole, ss(.065, .05, q[:, 1]))
        bc = mix(bc, mix(trim, lin('ffffff'), .35), ss(.33, .345, q[:, 1]) * ss(.085, .065, np.abs(q[:, 0])) * ss(-.2, -.15, q[:, 2]) * ss(.25, .2, q[:, 2]))
        dirt = ss(.15, .04, q[:, 1]) * ss(.2, .6, nz(P) * .5 + .5)
        bc = mix(bc, lin('4a3a26'), .55 * dirt)
        return mix(c, bc, b)

    def surf(P):
        b = boot(P) < .015
        q = (P - V3(bx, 0, bz)) / f32(1.3)
        laces = b & (q[:, 1] > .33) & (np.abs(q[:, 0]) < .08) & (q[:, 2] > -.22)
        return np.where(b, np.where(laces, CLOTH, GLOSS), np.where(P[:, 1] < .47, CLOTH, SKIN)).astype(f32)
    return fn, paint, surf


# ---------------------------------------------------------------------------- assembly
def bake(objs, dist=.3, strength=.7, samples=40):
    if not BAKE:
        return
    studio.render.engine = 'CYCLES'
    studio.cycles.samples = samples
    studio.render.bake.target = 'VERTEX_COLORS'
    if studio.world is None:
        studio.world = bpy.data.worlds.new('SquadWorld')
    studio.world.light_settings.distance = dist
    for ob in objs:
        for o in studio.objects:
            o.hide_render = o not in objs
            o.select_set(False)
        me = ob.data
        studio.world.light_settings.distance = .1 if ob.name.startswith('Face') else dist   # faces: contact shadows only
        ao = me.color_attributes.new('AO', 'FLOAT_COLOR', 'POINT')
        me.color_attributes.active_color = ao
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
        col, ao = me.color_attributes['Col'], me.color_attributes['AO']
        a = np.empty(len(col.data) * 4, f32)
        b = np.empty(len(ao.data) * 4, f32)
        col.data.foreach_get('color', a)
        ao.data.foreach_get('color', b)
        a, b = a.reshape(-1, 4), b.reshape(-1, 4)
        # the nose and the mouth pocket would paint a dark moustache on the lip: fade the occlusion there
        co = np.empty(len(me.vertices) * 3, f32)
        me.vertices.foreach_get('co', co)
        mw = np.array(ob.parent.matrix_world.inverted() @ ob.matrix_world if ob.parent else ob.matrix_world, f32)
        P = from_blender(co.reshape(-1, 3) @ mw[:3, :3].T + mw[:3, 3])
        lipzone = gs((P[:, 0] / .34) ** 2 + ((P[:, 1] - 1.8) / .17) ** 2) * ss(.5, .68, P[:, 2])
        k = strength * (1 - .88 * lipzone)[:, None]
        a[:, :3] *= (1 - k + k * b[:, :1])
        col.data.foreach_set('color', a.ravel())
        me.color_attributes.remove(ao)
        me.color_attributes.active_color = me.color_attributes['Col']
        me.color_attributes.render_color_index = me.color_attributes.find('Col')
    for o in studio.objects:
        o.hide_render = False


def body_part(name, fn, paint, surf, lo, hi, h, keep, parent):
    V, F = sculpt(fn, lo, hi, h, keep)
    m = Mesh(name)
    m.add(V, F, sculpted(paint, fn, .35, .25), surf)
    return m.finish(parent)


def build(i):
    T = TEAMS[i]
    rnd = random.Random(i * 7 + 3)
    H = Head(T['face'])
    root = bpy.data.objects.new('Striker' + str(i), None)
    studio.collection.objects.link(root)
    # face: skin, brows, teeth, tongue and beard, all moved by the expression shape keys
    face = Mesh('Face')
    V, F = sculpt(H.skin, (-.95, 1.3, -.95), (.95, 3.3, 1.15), .0105, 18000)
    face.add(V, F, sculpted(skin_paint(T, H), H.skin, .5, .35), SKIN, G_SKIN)
    bvh = BVHTree.FromPolygons([tuple(v) for v in V.tolist()], F)
    bV, bF, bcol = brows(T, H, bvh)
    for v, f in zip(bV, bF):
        face.add(v, f, bcol, HAIR, G_BROW)
    for v, f, col, g in teeth(H):
        face.add(v, f, col, GLOSS, g)
    if T['beard']:
        bf = beard_field(T, H)
        V2, F2 = sculpt(bf, (-.9, 1.3, -.4), (.9, 2.3, 1.1), .012, 7000)
        hair, skin = lin(T['hair']), lin(T['skin'])
        bn = Noise(5, 120)
        face.add(V2, F2, sculpted(lambda P: mix(np.tile(hair, (len(P), 1)), skin * .6, .18 + .12 * bn(P)) * (.8 + .3 * bn(P * 1.7))[:, None], bf, .6, .3), HAIR, G_BEARD)
    FV, FC, FS, FG = face.arrays()
    keys = [(name, FV + deform(FV, FG, E)) for name, E in EXPRESSIONS]
    objs = [face.finish(root, keys, base=FV + deform(FV, FG, REST))]
    # head: hair and eyeballs
    head = Mesh('Head')
    style = T['style']
    hair, tip = lin(T['hair']), lin(T['tip'])
    hn = Noise(31, 50)
    hf = hair_field(T, H, rnd)
    V, F = sculpt(hf, (-1.1, 1.9, -1.15), (1.1, 3.75, 1.1), .0125, 10000)

    def hair_col(P):
        y = P[:, 1]
        g = ss(2.75, 3.4, y) if style not in ('afro', 'bun') else ss(3.2, 3.7, y) * .6
        streak = hn(P * np.array([1, .3, 1], f32)) * .5 + .5
        return mix(np.tile(hair, (len(P), 1)), tip, g * .85) * (.7 + .55 * streak ** 2)[:, None]
    head.add(V, F, sculpted(hair_col, hf, .4 if style in ('bun', 'afro') else .9, .5), HAIR)
    if style in ('twists', 'locs'):
        sv, sf, sc = strands(T, rnd, style)
        for v, f, c in zip(sv, sf, sc):
            head.add(v, f, c, HAIR)
    if style == 'bun':
        bv, bf = tube([(-.3, 3.03, -.33), (0, 2.99, -.2), (.3, 3.03, -.33)], [.045, .055, .045], 10)
        head.add(bv, bf, lin(T['accent']), CLOTH)
    for v, f, col in eyeballs(T, H):
        head.add(v, f, col, GLOSS)
    objs.append(head.finish(root, props={'skin': [float(c) for c in lin(T['skin'])], 'eye': [EX, EY, H.eye_z(), ER]}))
    # body
    fn, paint, surf = torso(T, flip=i > 0)
    objs.append(body_part('Shirt', fn, paint, surf, (-.6, .4, -.4), (.6, 1.5, .4), .01, 7000, root))
    for s, side in ((-1, 'L'), (1, 'R')):
        fn, paint, surf = arm(T, s)
        lo, hi = (min(s * .25, s * .65), .5, -.2), (max(s * .25, s * .65), 1.42, .3)
        objs.append(body_part('Arm' + side, fn, paint, surf, lo, hi, .009, 2000, root))
        fn, paint, surf = leg(T, s)
        lo, hi = (s * .26 - .36, -.05, -.4), (s * .26 + .36, .66, .92)
        objs.append(body_part('Boot' + side, fn, paint, surf, lo, hi, .011, 4000, root))
    bake(objs)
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
bsdf = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
attr = next((n for n in tree.nodes if n.type == 'VERTEX_COLOR'), None) or tree.nodes.new('ShaderNodeVertexColor')
attr.layer_name = 'Col'
tree.links.new(attr.outputs[0], bsdf.inputs[0])
for o in studio.objects:
    if o.type == 'MESH' and not o.data.materials:
        o.data.materials.append(mat)
if not ONLY:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(PROJECT, 'art', 'Squad.blend'), copy=True)
print('Squad exported', done)
