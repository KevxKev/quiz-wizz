"""Building blocks shared by the build scripts: materials, marble
columns, ornaments, lights, baking and export. Importing it empties the Blender scene.

Blender axes: x right, y away from the camera, z up. In three.js: (x, z, -y).
"""
import math
import os
import random
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
FAST = "--fast" in ARGS
OUT = os.path.join(os.getcwd(), "public", "olympus")
LIGHT = os.path.join(os.getcwd(), "art", "olympus", "light")  # the originals; pack_light.mjs makes what the game loads
os.makedirs(OUT, exist_ok=True)
os.makedirs(LIGHT, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def material(name, color, metallic=0.0, rough=0.6, emission=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Metallic"].default_value = metallic
    b.inputs["Roughness"].default_value = rough
    if emission:
        b.inputs["Emission Color"].default_value = (*color, 1)
        b.inputs["Emission Strength"].default_value = emission
    return m


MARBLE = material("Marble", (0.78, 0.78, 0.80))
ROCK = material("Rock", (0.20, 0.21, 0.27), rough=0.95)
LEAF = material("Cypress", (0.05, 0.09, 0.09), rough=0.9)
GOLD = material("Gold", (0.83, 0.60, 0.24), metallic=1.0, rough=0.32)
GLOW = material("Glow", (1.0, 0.8, 0.45))
LAPIS = material("Lapis", (0.05, 0.06, 0.20), rough=0.35)
WINE = material("Wine", (0.20, 0.05, 0.26), rough=0.9)
AMETHYST = material("Amethyst", (0.36, 0.10, 0.62), rough=0.25)
LAPIS_I, WINE_I = 3, 4          # their places in the stone material list


class Builder:
    """Collects primitives into one mesh."""

    def __init__(self):
        self.bm = bmesh.new()

    def _finish(self, verts, mat, smooth):
        for f in {f for v in verts for f in v.link_faces}:
            f.material_index = mat
            f.smooth = smooth

    def box(self, x0, x1, y0, y1, z0, z1, bevel=0.0, mat=0, rot=None, pivot=None):
        r = bmesh.ops.create_cube(self.bm, size=1.0)
        verts = r["verts"]
        size = Vector((x1 - x0, y1 - y0, z1 - z0))
        mid = Vector(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
        for v in verts:
            v.co = Vector((v.co.x * size.x, v.co.y * size.y, v.co.z * size.z)) + mid
        if bevel:
            edges = list({e for v in verts for e in v.link_edges})
            r = bmesh.ops.bevel(self.bm, geom=edges, offset=bevel, segments=1, affect="EDGES", profile=0.5)
            verts = r["verts"]
        if rot:
            bmesh.ops.transform(self.bm, matrix=rot, space=Matrix.Translation(-Vector(pivot or mid)), verts=verts)
        self._finish(verts, mat, False)
        return verts

    def lathe(self, profile, at, seg=32, mat=0, smooth=True, flutes=0, depth=0.0, jitter=0.0):
        """profile: list of (radius, z). flutes carve shallow vertical channels."""
        rings = []
        for r, z in profile:
            ring = []
            for i in range(seg):
                a = 2 * math.pi * i / seg
                rr = r
                if flutes:
                    phase = (i / seg * flutes) % 1.0
                    rr = r - depth * r * math.sin(math.pi * phase)
                if jitter:
                    p = Vector((math.cos(a) * r * 1.7 + at[0], math.sin(a) * r * 1.7 + at[1], z * 1.3))
                    rr *= 1 + jitter * noise.noise(p)
                ring.append(self.bm.verts.new((at[0] + math.cos(a) * rr, at[1] + math.sin(a) * rr, at[2] + z)))
            rings.append(ring)
        for lo, hi in zip(rings, rings[1:]):
            for i in range(seg):
                f = self.bm.faces.new((lo[i], lo[(i + 1) % seg], hi[(i + 1) % seg], hi[i]))
                f.material_index = mat
                f.smooth = smooth
        if profile[-1][0] > 0.001:
            f = self.bm.faces.new(rings[-1])
            f.material_index = mat
        return rings

    def prism(self, pts, y0, y1, mat=0):
        """Extrudes an x/z outline along y."""
        a = [self.bm.verts.new((x, y0, z)) for x, z in pts]
        b = [self.bm.verts.new((x, y1, z)) for x, z in pts]
        faces = [self.bm.faces.new(a), self.bm.faces.new(list(reversed(b)))]
        n = len(pts)
        for i in range(n):
            faces.append(self.bm.faces.new((a[i], b[i], b[(i + 1) % n], a[(i + 1) % n])))
        for f in faces:
            f.material_index = mat

    def tube(self, pts, radius, seg=8, mat=0):
        """Round tube through 3D points; radius may be a number or a function of t."""
        rings = []
        n = len(pts)
        for i, p in enumerate(pts):
            p = Vector(p)
            d = (Vector(pts[min(i + 1, n - 1)]) - Vector(pts[max(i - 1, 0)])).normalized()
            side = d.cross(Vector((0, 1, 0)))
            side = side.normalized() if side.length > 1e-4 else Vector((1, 0, 0))
            up = side.cross(d).normalized()
            r = radius(i / (n - 1)) if callable(radius) else radius
            rings.append([self.bm.verts.new(p + side * math.cos(2 * math.pi * k / seg) * r + up * math.sin(2 * math.pi * k / seg) * r) for k in range(seg)])
        for lo, hi in zip(rings, rings[1:]):
            for k in range(seg):
                f = self.bm.faces.new((lo[k], lo[(k + 1) % seg], hi[(k + 1) % seg], hi[k]))
                f.material_index = mat
                f.smooth = True
        for cap in (rings[0], rings[-1]):
            self.bm.faces.new(cap).material_index = mat

    def build(self, name, mats):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        me = bpy.data.meshes.new(name)
        self.bm.to_mesh(me)
        self.bm.free()
        for m in mats:
            me.materials.append(m)
        ob = bpy.data.objects.new(name, me)
        scene.collection.objects.link(ob)
        return ob


stone = Builder()   # everything pale: baked
gold = Builder()    # gilding: lit live by reflections and flames
path = Builder()    # glowing processional line
grapes = Builder()  # amethyst grapes
vines = Builder()   # golden stems, leaves and tendrils: a softer gold of their own


# ── Building blocks ────────────────────────────────────────────────────────
def column(b, x, y, z, h, r, seg=80, trim=True):
    base = 0.55 * r
    b.box(x - 1.38 * r, x + 1.38 * r, y - 1.38 * r, y + 1.38 * r, z, z + base * 0.5, bevel=0.03 * r)
    b.lathe([(1.34 * r, 0), (1.38 * r, .12 * r), (1.34 * r, .24 * r), (1.16 * r, .3 * r), (1.12 * r, .38 * r), (1.2 * r, .46 * r), (1.2 * r, .56 * r), (1.02 * r, .64 * r)],
            (x, y, z + base * 0.5), seg=40)
    z0 = z + base * 0.5 + .62 * r
    top = z + h - 1.05 * r
    shaft = []
    for i in range(9):
        t = i / 8
        shaft.append((r * (1 - 0.17 * t ** 1.6 + 0.012 * math.sin(math.pi * t)), z0 + (top - z0) * t - z))
    b.lathe(shaft, (x, y, z), seg=seg, flutes=20, depth=0.085)
    rt = shaft[-1][0]
    b.lathe([(rt, 0), (rt * 1.06, .06 * r), (rt * 1.02, .14 * r), (rt * 1.12, .22 * r), (rt * 1.42, .48 * r), (rt * 1.5, .6 * r), (rt * 1.46, .66 * r)], (x, y, top), seg=40)
    a = rt * 1.62
    b.box(x - a, x + a, y - a, y + a, top + .64 * r, top + 1.05 * r, bevel=0.04 * r)
    if trim:
        gold.lathe([(rt * 1.0, .02 * r), (rt * 1.1, .05 * r), (rt * 1.1, .13 * r), (rt * 1.0, .16 * r)], (x, y, top), seg=40)


def meander(x0, x1, y, z, h, thick=0.05):
    """Greek key band on a wall that faces the camera."""
    t = h / 9.0
    unit = h * 1.18
    n = max(1, int((x1 - x0) / unit))
    unit = (x1 - x0) / n
    s = unit / (h * 1.18)

    def bar(u0, u1, v0, v1):
        gold.box(u0, u1, y - thick, y + 0.02, z + v0, z + v1)
    bar(x0, x1, 0, t)
    for i in range(n):
        o = x0 + i * unit
        w = h * s
        bar(o, o + t, t, h)
        bar(o + t, o + w, h - t, h)
        bar(o + w - t, o + w, 2.4 * t, h - t)
        bar(o + 2.4 * t, o + w - t, 2.4 * t, 3.4 * t)
        bar(o + 2.4 * t, o + 3.4 * t, 3.4 * t, h - 2.6 * t)
        bar(o + 3.4 * t, o + w - 2.6 * t, h - 3.6 * t, h - 2.6 * t)


def slabs(x0, x1, y0, y1, z, sx, sy, thick=0.25, keep=None):
    """Paving: separate slabs with hairline joints, so the floor has scale."""
    nx, ny = max(1, round((x1 - x0) / sx)), max(1, round((y1 - y0) / sy))
    dx, dy = (x1 - x0) / nx, (y1 - y0) / ny
    for j in range(ny):
        for i in range(nx):
            cx, cy = x0 + (i + .5) * dx, y0 + (j + .5) * dy
            if keep and not keep(cx, cy):
                continue
            g = 0.02
            lift = random.uniform(-0.008, 0.008)
            stone.box(cx - dx / 2 + g, cx + dx / 2 - g, cy - dy / 2 + g, cy + dy / 2 - g, z - thick, z + lift, bevel=0.018)


def lyre(b, x, y, z, s):
    """The game's emblem: a lyre, facing the camera."""
    for sx in (-1, 1):
        pts = []
        for i in range(25):
            t = i / 24
            px = sx * (.34 + .52 * math.sin(math.pi * min(1, t * 1.12)) ** .9 * (1 - .35 * t) + .28 * max(0, t - .72) / .28)
            pts.append((x + px * s, y, z + (.45 + 1.75 * t) * s))
        b.tube(pts, lambda t: s * (.105 - .05 * t), seg=10)
        b.lathe([(.001, -.1 * s), (.09 * s, -.05 * s), (.09 * s, .05 * s), (.001, .1 * s)], (pts[-1][0], y, pts[-1][2]), seg=12)
    b.tube([(x - .62 * s, y, z + 1.78 * s), (x + .62 * s, y, z + 1.78 * s)], .055 * s)
    b.tube([(x + math.cos(a) * .42 * s, y, z + (.42 + math.sin(a) * .24) * s) for a in [math.pi + i * math.pi / 12 for i in range(13)]], .12 * s)
    b.tube([(x - .42 * s, y, z + .44 * s), (x + .42 * s, y, z + .44 * s)], .075 * s)
    for i in range(5):
        px = x + (i - 2) * .13 * s
        b.tube([(px, y, z + .44 * s), (px, y, z + 1.78 * s)], .014 * s, seg=5)
    b.box(x - .3 * s, x + .3 * s, y - .16 * s, y + .16 * s, z, z + .2 * s, bevel=.03 * s)


def palmette(b, x, y, z, s):
    b.box(x - .3 * s, x + .3 * s, y - .16 * s, y + .16 * s, z, z + .22 * s, bevel=.03 * s)
    for i in range(7):
        a = (i - 3) * .36
        ln = s * (1.15 - .09 * abs(i - 3))
        b.tube([(x + math.sin(a * (0.6 + .5 * t)) * ln * t, y, z + .15 * s + math.cos(a * (0.6 + .4 * t)) * ln * t) for t in [j / 8 for j in range(9)]],
               lambda t: s * (.03 + .075 * math.sin(math.pi * min(1, t * .8 + .12))), seg=7)


# ── Framed panels ──────────────────────────────────────────────────────────
def border(x0, x1, z0, z1, w, y0, y1, b, bevel=0.0):
    """Moulding around an opening or an inlay; its inner edge is the given rectangle."""
    b.box(x0 - w, x0, y0, y1, z0 - w, z1 + w, bevel=bevel)
    b.box(x1, x1 + w, y0, y1, z0 - w, z1 + w, bevel=bevel)
    b.box(x0, x1, y0, y1, z0 - w, z0, bevel=bevel)
    b.box(x0, x1, y0, y1, z1, z1 + w, bevel=bevel)


def inlay(rect, y=0.0):
    """Dark lapis panel for page text, framed in marble and a thin line of gold."""
    x0, x1, z0, z1 = rect
    stone.box(x0 - .02, x1 + .02, y, y + .14, z0 - .02, z1 + .02, mat=LAPIS_I)
    border(x0, x1, z0, z1, .05, y - .07, y + .1, gold)


# ── The golden vine ────────────────────────────────────────────────────────
# How far the edge of a grape leaf is from its stalk, every ten degrees from the tip round to the notch.
LEAF_EDGE = (.92, .80, .68, .64, .70, .76, .70, .62, .56, .57, .60, .62, .59, .54, .50, .46, .38, .26, .10)
VEINS = (0, 5, 11)                    # where on that edge the five lobes end


def tint(b, faces, tone, shade):
    """Per piece a tone, per corner a shade (0 in the folds, 1 on the edges), kept as UVs."""
    uv = b.bm.loops.layers.uv.verify()
    for f in faces:
        f.smooth = True
        for loop in f.loops:
            loop[uv].uv = (tone, shade(loop.vert) if callable(shade) else shade)


def leaf(at, tip, out, size):
    """A grape leaf: five rounded lobes, veins that sink in and flesh that swells between them."""
    tip = Vector(tip).normalized()
    out = (Vector(out) - tip * tip.dot(Vector(out))).normalized()
    side = tip.cross(out)
    at = Vector(at) + tip * .12 * size
    turn, curl, tone = random.uniform(0, 6.28), random.uniform(.7, 1.5), random.random()
    shades = {}
    mid = vines.bm.verts.new(at + out * .10 * size)
    shades[mid] = .0
    rows = []
    for q in (.45, .8, 1):
        row = []
        for i in range(36):
            k = min(i, 36 - i)
            a = math.radians(i * 10)
            r = LEAF_EDGE[k] * q * (1 if q < 1 or k in VEINS or k % 2 else .94)
            near = min(abs(k - v) for v in VEINS)
            swell = min(1, near / 2.2)
            lift = .10 + .085 * swell * (1 - q * .75) * 1.6 - .30 * curl * (r ** 2) + .05 * math.sin(a * 2 + turn) * q
            v = vines.bm.verts.new(at + (side * math.sin(a) * r + tip * math.cos(a) * r + out * lift) * size)
            shades[v] = min(1, .25 + .45 * swell + .3 * q) if near else .12 + .3 * q
            row.append(v)
        rows.append(row)
    new = vines.bm.faces.new
    faces = [new((mid, rows[0][i], rows[0][(i + 1) % 36])) for i in range(36)]
    for p, q in zip(rows, rows[1:]):
        faces += [new((p[i], q[i], q[(i + 1) % 36], p[(i + 1) % 36])) for i in range(36)]
    tint(vines, faces, tone, lambda v: shades[v])


def bunch(at, size, n=38):
    """Amethyst grapes hanging from `at`: round, of slightly different sizes and ripeness."""
    at = Vector(at)
    known = len(vines.bm.faces)
    vines.tube([at + Vector((0, 0, .12 * size)), at + Vector((.03, 0, -.05 * size)), at + Vector((0, 0, -.25 * size))], .03 * size, seg=5)
    vines.bm.faces.ensure_lookup_table()
    tint(vines, vines.bm.faces[known:], .5, .6)
    for k in range(n):
        t = (k + .5) / n
        r = size * (.42 * (1 - t) ** .75 * min(1, .62 + t * 3) + .03)
        a = k * 2.39996
        c = at + Vector((math.cos(a) * r, math.sin(a) * r * .75 - .1 * size, -size * (.16 + 1.13 * t)))
        s = size * random.uniform(.118, .15)
        ball = bmesh.ops.create_icosphere(grapes.bm, subdivisions=2, radius=s, matrix=Matrix.Translation(c) @ Matrix.Scale(1.12, 4, (0, 0, 1)))["verts"]
        tint(grapes, {f for v in ball for f in v.link_faces}, random.random(), lambda v: .5 + .5 * (v.co.z - c.z) / (s * 1.12))


def tendril(at, out, size):
    pts = []
    for i in range(20):
        t = i / 19
        a = t * 11
        r = .16 * (1 - t * .75)
        pts.append(Vector(at) + Vector((out * (t * .55 + r * math.sin(a)), -.05, .1 + t * .4 + r * math.cos(a) - .12)) * size)
    known = len(vines.bm.faces)
    vines.tube(pts, lambda t: size * (.022 - .014 * t), seg=5)
    vines.bm.faces.ensure_lookup_table()
    tint(vines, vines.bm.faces[known:], .7, .8)


def vine(pts, thick, spacing, size, normal, bunches=(), ripe=1.25, hang=.12):
    """Stem through `pts` with leaves on alternating sides. `normal(p)` points off the wall.
    A bunch is `ripe` leaves big (it reaches 1.43 times that far down) and hangs `hang` off the stem."""
    pts = [Vector(p) for p in pts]
    known = len(vines.bm.faces)
    vines.tube(pts, lambda t: thick * (1.15 - .45 * t), seg=7)
    vines.bm.faces.ensure_lookup_table()
    tint(vines, vines.bm.faces[known:], .3, .35)
    walked, k = spacing * .5, 0
    for a, b in zip(pts, pts[1:]):
        step = (b - a).length
        walked += step
        if walked < spacing:
            continue
        walked = 0
        d, n = (b - a).normalized(), Vector(normal(a)).normalized()
        side = d.cross(n) * (1 if k % 2 else -1)
        leaf(a + n * thick, side + d * .5 + Vector((0, 0, -.25)), n + side * .2, size * random.uniform(.8, 1.2))
        if k % 5 == 2:
            tendril(a + n * thick, 1 if side.x > 0 else -1, size)
        k += 1
    for t in bunches:
        p = pts[int(t * (len(pts) - 1))]
        bunch(p + Vector(normal(p)).normalized() * (thick + hang), size * ripe)


# ── Curves, stars and laurel ───────────────────────────────────────────────
def sweep(b, center, a0, a1, profile, steps, mat=0, close=True):
    """Moves a (radius, height) outline around `center`; angle 0 points away from the camera."""
    rings = []
    for i in range(steps + 1):
        a = math.radians(a0 + (a1 - a0) * i / steps)
        rings.append([b.bm.verts.new((center[0] + math.sin(a) * r, center[1] + math.cos(a) * r, z)) for r, z in profile])
    n = len(profile)
    for p, q in zip(rings, rings[1:]):
        for j in range(n if close else n - 1):
            b.bm.faces.new((p[j], p[(j + 1) % n], q[(j + 1) % n], q[j])).material_index = mat
    if close and abs(a1 - a0) < 359:
        b.bm.faces.new(rings[0]).material_index = mat
        b.bm.faces.new(rings[-1]).material_index = mat


def star(b, matrix, r, points=8, inner=.36, thick=.06):
    """A raised star; `matrix` puts its flat side (x/z, facing -y) in place."""
    rim = []
    for i in range(points * 2):
        a = math.pi * i / points
        q = r * (1 if i % 4 == 0 else .68) if i % 2 == 0 else r * inner
        rim.append(b.bm.verts.new(matrix @ Vector((math.sin(a) * q, 0, math.cos(a) * q))))
    top = b.bm.verts.new(matrix @ Vector((0, -thick - r * .12, 0)))
    for i in range(len(rim)):
        b.bm.faces.new((top, rim[i], rim[(i + 1) % len(rim)]))


def laurel(b, pts, size, out):
    """A laurel branch: a stem with pairs of slender leaves, all pointing along it."""
    pts = [Vector(p) for p in pts]
    b.tube(pts, lambda t: size * .07 * (1.2 - .6 * t), seg=6)
    walked = 0
    for p, q in zip(pts, pts[1:]):
        walked += (q - p).length
        if walked < size * .42:
            continue
        walked = 0
        d, n = (q - p).normalized(), Vector(out).normalized()
        side = d.cross(n).normalized()
        for s in (-1, 1, 0):
            tip = (d * 1.0 + side * s * .75 + n * (.35 if s else .8)).normalized()
            across = tip.cross(n).normalized()
            ln, w = size * random.uniform(.85, 1.1), size * .17
            v = [b.bm.verts.new(p + tip * ln * t + across * w * k + n * size * lift) for t, k, lift in
                 ((0, 0, 0), (.35, 1, .02), (.75, .6, .05), (1, 0, .02), (.75, -.6, .05), (.35, -1, .02))]
            mid = b.bm.verts.new(p + tip * ln * .5 + n * size * .10)
            for i in range(6):
                b.bm.faces.new((mid, v[i], v[(i + 1) % 6]))


def hoop(b, r, w, t, seg=144):
    """A flat ring with a rounded front, standing upright around the origin."""
    rows = []
    for i in range(seg):
        a = 2 * math.pi * i / seg
        rows.append([b.bm.verts.new((math.sin(a) * q, y, math.cos(a) * q)) for q, y in ((r - w, 0), (r - w * .6, -t), (r + w * .6, -t), (r + w, 0), (r, t * .7))])
    for p, q in zip(rows, rows[1:] + rows[:1]):
        for j in range(5):
            b.bm.faces.new((p[j], p[(j + 1) % 5], q[(j + 1) % 5], q[j]))


# ── Nature ─────────────────────────────────────────────────────────────────
def cypress(b, x, y, z, h):
    """A slender tree, slightly crooked, whose foliage rises in long uneven flames."""
    seg, rows = 44, 38
    own = Vector((x * .37, y * .53, h))
    lean = Vector((noise.noise(own), noise.noise(own + Vector((9, 0, 0))), 0)) * .045 * h
    rings = []
    for i in range(rows + 1):
        t = i / rows
        r = h * .128 * math.sin(math.pi * (t * .87 + .13) ** .9) ** .7 * (1 - .32 * t) + .004 * h
        if i == 0:
            r *= .45
        ring = []
        for k in range(seg):
            a = 2 * math.pi * k / seg
            way = Vector((math.cos(a), math.sin(a), 0))
            # Tall folds that twist a little on their way up, then small tufts.
            folds = 1 - abs(noise.noise(way * 2.6 + own + Vector((t * .8, 0, t * 2.4)))) * 2.2
            tufts = noise.noise(way * 5.5 + own + Vector((0, 0, t * 11)))
            q = r * (1 + .30 * folds - .12 + .26 * tufts)
            ring.append(b.bm.verts.new(Vector((x, y, z)) + lean * t * t + way * q + Vector((0, 0, h * (t + .035 * folds * math.sin(math.pi * t))))))
        rings.append(ring)
    for lo, hi in zip(rings, rings[1:]):
        for k in range(seg):
            f = b.bm.faces.new((lo[k], lo[(k + 1) % seg], hi[(k + 1) % seg], hi[k]))
            f.material_index, f.smooth = 2, True
    for cap in (rings[0], rings[-1]):
        b.bm.faces.new(cap).material_index = 2


def rock(b, at, r, depth, seg=72, rings=16, ysquash=1.0, mat=1):
    prev = None
    for i in range(rings + 1):
        t = i / rings
        rr = r * (1 - t) ** .62 * (1 + .1 * math.sin(t * 9))
        ring = []
        for k in range(seg):
            a = 2 * math.pi * k / seg
            p = Vector((math.cos(a), math.sin(a), -t * 2.2))
            n1 = noise.fractal(p * 1.7 + Vector(at) * .13, 1, 2.1, 5)
            n2 = abs(noise.noise(p * 4.2 + Vector(at)))
            # Buttresses and clefts that run down, and ledges that run round.
            cleft = 1 - min(1, abs(noise.noise(Vector((p.x * 2.6, p.y * 2.6, p.z * .55)) + Vector(at) * .21)) * 3.4)
            ledge = noise.noise(Vector((p.x * .8, p.y * .8, t * 15 + at[0]))) * .055
            # Broken blocks: each stands out by its own measure, with a crack around it.
            far, seeds = noise.voronoi(Vector((p.x * 2.3, p.y * 2.3, t * 5.2)) + Vector(at) * .17)
            block = (noise.cell(seeds[0] * 7.3) - .5) * .20 - .09 * max(0, 1 - (far[1] - far[0]) * 6)
            q = rr * (1 + (.30 * n1 - .10 * n2 - .10 * cleft ** 2 + ledge + block) * min(1, t * 6))
            ring.append(b.bm.verts.new((at[0] + math.cos(a) * q, at[1] + math.sin(a) * q * ysquash, at[2] - t * depth * (1 + .25 * n1 * min(1, t * 4)))))
        if prev:
            for k in range(seg):
                f = b.bm.faces.new((prev[k], ring[k], ring[(k + 1) % seg], prev[(k + 1) % seg]))
                f.material_index = mat
                f.smooth = True
        prev = ring
    return prev


# ── Unwrap, light and bake ─────────────────────────────────────────────────
def unwrap(ob, margin):
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    ob.data.uv_layers.new(name="Light")
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=margin, area_weight=0.0, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")


def sun(direction, strength, color, angle):
    d = bpy.data.lights.new("sun", "SUN")
    d.energy, d.color, d.angle = strength, color, math.radians(angle)
    o = bpy.data.objects.new("sun", d)
    o.rotation_euler = (-Vector(direction)).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(o)


def area(at, target, size, power, color):
    d = bpy.data.lights.new("area", "AREA")
    d.shape, d.size, d.size_y, d.energy, d.color = "RECTANGLE", size[0], size[1], power, color
    o = bpy.data.objects.new("area", d)
    o.location = at
    o.rotation_euler = (Vector(target) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(o)


world = bpy.data.worlds.new("Night")
scene.world = world
world.use_nodes = True
bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
bg.inputs["Color"].default_value = (.16, .20, .46, 1)
bg.inputs["Strength"].default_value = .42

scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
for kind in ("OPTIX", "CUDA"):
    try:
        prefs.compute_device_type = kind
        prefs.get_devices()
        for d in prefs.devices:
            d.use = d.type == kind
        scene.cycles.device = "GPU"
        break
    except TypeError:
        continue
scene.cycles.samples = 48 if FAST else 256
scene.cycles.max_bounces = 5
scene.render.bake.use_pass_direct = True
scene.render.bake.use_pass_indirect = True
scene.render.bake.use_pass_color = False
scene.render.bake.margin = 6


def smooth(px, occupied, passes):
    """Edge-aware blur: removes render grain without softening shadow edges."""
    for _ in range(passes):
        acc, wsum = px.copy(), np.ones(px.shape[:2] + (1,), np.float32)
        lum = px.mean(2, keepdims=True)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            q = np.roll(px, (dy, dx), (0, 1))
            ql = np.roll(lum, (dy, dx), (0, 1))
            w = np.exp(-((ql - lum) / (.12 * lum + .01)) ** 2)
            acc += q * w
            wsum += w
        px = acc / wsum
    return px


LIGHT_MAX = 2.0   # stored range; three.js multiplies it back (layout.ts: LIGHT_RANGE)


def bake(ob, size, filename):
    img = bpy.data.images.new(ob.name + "Light", size, size, float_buffer=True)
    for slot in ob.material_slots:
        nt = slot.material.node_tree
        node = nt.nodes.new("ShaderNodeTexImage")
        node.image = img
        nt.nodes.active = node
        node.select = True
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.bake(type="DIFFUSE")
    px = np.empty(size * size * 4, np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(size, size, 4)
    rgb = smooth(px[..., :3], None, 1 if FAST else 2)
    lit = rgb[rgb.sum(2) > 0]
    print("BAKED", ob.name, "p50/p90/p99", np.percentile(lit, [50, 90, 99]))
    rgb = np.clip(rgb / LIGHT_MAX, 0, 1)
    srgb = np.where(rgb <= .0031308, rgb * 12.92, 1.055 * np.power(np.maximum(rgb, 1e-8), 1 / 2.4) - .055)
    save(srgb, filename, 88, LIGHT)
    for slot in ob.material_slots:
        nt = slot.material.node_tree
        nt.nodes.remove(next(n for n in nt.nodes if n.type == "TEX_IMAGE"))


def save(rgb, filename, quality, folder=OUT):
    h, w = rgb.shape[:2]
    out = bpy.data.images.new(filename, w, h, alpha=False)
    out.colorspace_settings.name = "Non-Color"
    out.pixels.foreach_set(np.dstack([rgb, np.ones((h, w))]).astype(np.float32).ravel())
    out.file_format = "WEBP"
    out.filepath_raw = os.path.join(folder, filename)
    out.save(quality=quality)


def export(filename, objects):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(OUT, filename),
        export_format="GLB",
        use_selection=True,
        export_draco_mesh_compression_enable=True,
        export_draco_position_quantization=15,
        export_draco_texcoord_quantization=14,
        export_yup=True,
    )
    print("DONE", {f: os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT) if os.path.isfile(os.path.join(OUT, f))})
