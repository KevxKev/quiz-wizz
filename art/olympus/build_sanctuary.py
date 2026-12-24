"""Builds the Celestial Olympus sanctuary (TV lobby) and bakes its moonlight.

Run from the repo root (add --fast for a quick low-quality bake):
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b --factory-startup \
      -P art/olympus/build_sanctuary.py -- [--fast] [--save scene.blend]

Writes into public/olympus/:
  sanctuary.glb          geometry (Draco), nodes: Sanctuary, Gold, Path, Islet, Laurel
  sanctuary-light.webp   baked moonlight + temple glow for Sanctuary
  islet-light.webp       same for the floating islets
  marble.webp            tileable marble (RGB = albedo tint, veins in luminance)

The building blocks it shares with build_theatre.py are in kit.py.

Blender axes: x right, y away from the camera, z up. In three.js: (x, z, -y).
The positions of the braziers and the doorway are repeated in
components/olympus3d/layout.ts; change both together.
"""
import math
import os
import random
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import (  # noqa: E402
    ARGS, FAST, GLOW, GOLD, LEAF, MARBLE, OUT, ROCK, Builder, area, bake, column, cypress, export,
    gold, lyre, meander, palmette, path, rock, save, scene, slabs, stone, sun, unwrap,
)

random.seed(7)

# ── Layout ─────────────────────────────────────────────────────────────────
STEP = 7.0            # depth of one terrace
RISE = 2.8            # height of one terrace
TERRACE_HALF = [14.5, 12.8, 11.6, 27.0]
BRAZIER_X = [9.4, 7.6, 6.4, 5.5]
BRAZIER_Y = [1.5 + STEP * k for k in range(4)]
STAIR_HALF = 3.6
TOP_Z = RISE * 3
TEMPLE_Y = 33.0       # front edge of the temple floor
TEMPLE_Z = TOP_Z + 1.5

# ── Terraces and processional stair ────────────────────────────────────────
def terrace(k):
    y0, z1 = STEP * k, RISE * k
    half = TERRACE_HALF[k] if k < 3 else 11.6
    y1 = y0 + STEP + (0.0 if k < 3 else 6.0)
    z0 = z1 - RISE - 0.1
    if k == 0:
        z0 = -7.0
    for sx in (-1, 1):
        a, b = sorted((sx * STAIR_HALF, sx * half))
        # wall, plinth and coping
        stone.box(a, b, y0, y1, z0, z1 - 0.26)
        stone.box(a - (0.12 if sx < 0 else 0), b + (0.12 if sx > 0 else 0), y0 - 0.14, y0 + 0.2, z1 - RISE, z1 - RISE + 0.32, bevel=0.04)
        stone.box(a - (0.16 if sx < 0 else 0), b + (0.16 if sx > 0 else 0), y0 - 0.2, y0 + 0.25, z1 - 0.26, z1 + 0.0, bevel=0.05)
        inner = STAIR_HALF + 1.15
        ma, mb = sorted((sx * inner, sx * (half - 0.5)))
        meander(ma, mb, y0, z1 - 1.55, 0.72)
        # cheek block beside the steps
        ca, cb = sorted((sx * STAIR_HALF, sx * (STAIR_HALF + 0.85)))
        stone.box(ca, cb, y0 - 3.05, y0 + 0.4, z1 - RISE - .1, z1 - 0.2, bevel=0.03)
        stone.box(ca - 0.08, cb + 0.08, y0 - 3.13, y0 + 0.4, z1 - 0.2, z1 + 0.03, bevel=0.04)
    stone.box(-STAIR_HALF, STAIR_HALF, y0, y1, z0, z1 - 0.26)
    # On the top terrace the paving lies clearly above the round floor: level with it, slabs in its
    # shadow showed through as black holes.
    slabs(-half, half, y0 + 0.25, y1, z1 + (0.03 if k == 3 else 0), 1.75, 1.7)
    # steps up to this terrace
    n = 9
    for i in range(n):
        zt = z1 - RISE + RISE * (i + 1) / n
        yy = y0 - 2.8 + 2.8 * i / n
        stone.box(-STAIR_HALF, STAIR_HALF, yy, y0 + 0.3, zt - RISE / n - 0.02, zt, bevel=0.022)


for k in range(4):
    terrace(k)

# Forecourt in front of the first stair, with a round inlay.
slabs(-14.5, 14.5, -24.0, -2.8, -RISE, 2.0, 2.0)
stone.box(-14.5, 14.5, -24.0, 0.0, -8.0, -RISE - 0.25)
for r in (2.2, 4.4, 4.75):
    gold.lathe([(r, -RISE + .012), (r + .09, -RISE + .02), (r + .09, -RISE - .02)][:2], (0, -9.5, 0), seg=96, smooth=False)

# Round top terrace carrying the temple and the curved colonnade.
CY = 48.8            # its front edge meets the last flight of steps
stone.lathe([(27.0, -1.4), (27.0, -0.3), (27.3, -0.26), (27.3, 0.0), (26.9, 0.02)], (0, CY, TOP_Z - 0.02), seg=128, smooth=False)

# ── Glowing path: two thin lines that climb the stair to the doorway ───────
for sx in (-1, 1):
    for off, w in ((1.55, 0.05),):
        x0, x1 = sx * off - w, sx * off + w
        zprev, yprev = -RISE, -22.0

        def quad(p):
            path.bm.faces.new([path.bm.verts.new(q) for q in p])
        for k in range(4):
            y0, z1 = STEP * k, RISE * k
            for i in range(9):
                yy = y0 - 2.8 + 2.8 * i / 9
                zt = z1 - RISE + RISE * (i + 1) / 9
                e = 0.02
                quad([(x0, yprev, zprev + e), (x1, yprev, zprev + e), (x1, yy - e, zprev + e), (x0, yy - e, zprev + e)])
                quad([(x0, yy - e, zprev + e), (x1, yy - e, zprev + e), (x1, yy - e, zt + e), (x0, yy - e, zt + e)])
                yprev, zprev = yy - e, zt
        quad([(x0, yprev, zprev + .055), (x1, yprev, zprev + .055), (x1, TEMPLE_Y - 2.4, zprev + .055), (x0, TEMPLE_Y - 2.4, zprev + .055)])

# ── Pedestals and braziers ─────────────────────────────────────────────────
BOWL_Z = 2.35
for k in range(4):
    for sx in (-1, 1):
        x, y, z = sx * BRAZIER_X[k], BRAZIER_Y[k], RISE * k
        stone.box(x - .86, x + .86, y - .86, y + .86, z, z + .22, bevel=.03)
        stone.box(x - .72, x + .72, y - .72, y + .72, z + .22, z + .4, bevel=.03)
        stone.lathe([(.66, .4), (.68, .47), (.6, .55), (.54, .62), (.5, 1.5), (.52, 1.56)], (x, y, z), seg=64, flutes=16, depth=.07)
        stone.lathe([(.56, 1.55), (.66, 1.68), (.7, 1.74)], (x, y, z), seg=40)
        stone.box(x - .74, x + .74, y - .74, y + .74, z + 1.74, z + 1.9, bevel=.03)
        gold.lathe([(.55, .53), (.6, .56), (.6, .62), (.54, .65)], (x, y, z), seg=48)
        # bowl: outer wall, lip, inside
        gold.lathe([(.3, 1.9), (.32, 1.95), (.16, 2.02), (.16, 2.08), (.42, 2.16), (.68, 2.32), (.82, 2.52), (.9, 2.55), (.9, 2.6), (.82, 2.61), (.74, 2.52), (.5, 2.36), (.02, 2.3)], (x, y, z), seg=48)
        for a in range(8):
            t = a * math.pi / 4 + math.pi / 8
            gold.lathe([(.045, 0), (.06, .04), (.045, .09), (.005, .12)], (x + math.cos(t) * .86, y + math.sin(t) * .86, z + 2.6), seg=8)

# ── Temple ─────────────────────────────────────────────────────────────────
TW = 11.0             # half width of the floor
TD = 25.0             # depth
for i in range(5):
    s = 1.5 * i / 5
    e = 1.8 - 0.42 * i
    stone.box(-TW - e, TW + e, TEMPLE_Y - e, TEMPLE_Y + TD + e, TOP_Z + s - .02, TOP_Z + s + .3, bevel=.025)

COL_H, COL_R = 10.4, 0.82
xs = [-9.6 + 19.2 * i / 5 for i in range(6)]
for i in (2, 3):      # wider middle bay frames the doorway
    xs[i] *= 1.42
for i in (1, 4):
    xs[i] *= 1.06
fy = TEMPLE_Y + 1.3
for x in xs:
    column(stone, x, fy, TEMPLE_Z, COL_H, COL_R)
for j in range(1, 7):
    for x in (xs[0], xs[-1]):
        column(stone, x, fy + 3.7 * j, TEMPLE_Z, COL_H, COL_R, seg=40, trim=j < 3)
for x in xs[1:-1]:     # the back row, seen when the camera circles the temple
    column(stone, x, fy + 3.7 * 6, TEMPLE_Z, COL_H, COL_R, seg=40)

z = TEMPLE_Z + COL_H
BACK = TEMPLE_Y + TD - 1.0
OW = xs[-1] + .95     # half width of the entablature
stone.box(-OW, OW, TEMPLE_Y + .35, BACK, z, z + .5, bevel=.03)
stone.box(-OW - .06, OW + .06, TEMPLE_Y + .27, BACK, z + .5, z + 1.0, bevel=.03)
gold.box(-OW - .1, OW + .1, TEMPLE_Y + .2, TEMPLE_Y + .4, z + 1.0, z + 1.09)
stone.box(-OW, OW, TEMPLE_Y + .4, BACK, z + 1.0, z + 2.2)
n = 15
for i in range(n):    # triglyphs, with small gilded suns between them
    x = -OW + .42 + (2 * OW - .84) * i / (n - 1)
    for d in (-.26, 0, .26):
        stone.box(x + d - .1, x + d + .1, TEMPLE_Y + .26, TEMPLE_Y + .5, z + 1.1, z + 2.1, bevel=.035)
    stone.box(x - .42, x + .42, TEMPLE_Y + .24, TEMPLE_Y + .5, z + 2.06, z + 2.22, bevel=.02)
    if i < n - 1:
        cx = x + (2 * OW - .84) / (n - 1) / 2
        rot = Matrix.Rotation(math.pi / 2, 4, "X")
        ring = gold.lathe([(.27, 0), (.25, .07), (.1, .1), (.01, .14)], (0, 0, 0), seg=16)
        vs = [v for r in ring for v in r]
        bmesh.ops.transform(gold.bm, matrix=Matrix.Translation((cx, TEMPLE_Y + .4, z + 1.6)) @ rot, verts=vs)
z += 2.2
for i in range(46):   # dentils
    x = -OW - .1 + (2 * OW + .2) * (i + .5) / 46
    stone.box(x - .14, x + .14, TEMPLE_Y - .02, TEMPLE_Y + .5, z, z + .26)
stone.box(-OW - .55, OW + .55, TEMPLE_Y - .35, BACK + .3, z + .26, z + .62, bevel=.05)
gold.box(-OW - .58, OW + .58, TEMPLE_Y - .39, TEMPLE_Y - .3, z + .5, z + .6)
z += .62
PED_H, PW = 3.9, OW + .55
stone.prism([(-PW + .3, z), (PW - .3, z), (0, z + PED_H - .1)], TEMPLE_Y + .5, BACK, mat=0)
slope = math.atan2(PED_H, PW)
L = math.hypot(PED_H, PW)
for sx in (-1, 1):    # raking cornice and roof
    m = Matrix.Translation((sx * PW, 0, z)) @ Matrix.Rotation(sx * slope if sx < 0 else -(-slope), 4, "Y")
    for (y0, y1, z0, z1, b) in ((TEMPLE_Y - .35, BACK + .4, .06, .42, stone), (TEMPLE_Y - .1, TEMPLE_Y + .6, -.22, .06, stone), (TEMPLE_Y - .4, TEMPLE_Y - .28, .3, .4, gold)):
        vs = b.box(0, L + .12, y0, y1, z0, z1)
        flip = Matrix.Scale(-1, 4, (1, 0, 0)) if sx > 0 else Matrix.Identity(4)
        bmesh.ops.transform(b.bm, matrix=Matrix.Translation((sx * PW, 0, z)) @ Matrix.Rotation(sx * slope, 4, "Y") @ flip, verts=vs)
APEX = z + PED_H
stone.box(-.62, .62, TEMPLE_Y - .37, TEMPLE_Y + 1.0, APEX - .1, APEX + .3, bevel=.05)


lyre(gold, 0, TEMPLE_Y + .3, z + .42, 1.12)                 # in the pediment
for sx in (-1, 1):
    palmette(gold, sx * (PW - .25), TEMPLE_Y + .1, z + .5, 1.25)
    # laurel sprays either side of the lyre
    for i in range(9):
        t = i / 8
        px, pz = sx * (1.5 + 4.2 * t), z + .42 + .34 * math.sin(t * 2.4) + .1
        for u in (-1, 1):
            a = u * .75
            ln = .52 * (1 - .45 * t)
            gold.tube([(px + sx * math.cos(a) * ln * q, TEMPLE_Y + .42, pz + math.sin(a) * ln * q) for q in (0, .25, .5, .75, 1)],
                      lambda q: .085 * math.sin(math.pi * (q * .9 + .08)) + .004, seg=6)

# cella: walls with a tall doorway, ceiling
WY = TEMPLE_Y + 7.0
DW, DH = 2.5, 8.0
stone.box(-7.6, -DW - .5, WY, WY + .8, TEMPLE_Z, TEMPLE_Z + COL_H)
stone.box(DW + .5, 7.6, WY, WY + .8, TEMPLE_Z, TEMPLE_Z + COL_H)
stone.box(-DW - .5, DW + .5, WY, WY + .8, TEMPLE_Z + DH + .4, TEMPLE_Z + COL_H)
for sx in (-1, 1):
    a, b = sorted((sx * DW, sx * (DW + .6)))
    stone.box(a, b, WY - .22, WY + .5, TEMPLE_Z, TEMPLE_Z + DH, bevel=.05)
    a, b = sorted((sx * (DW + .02), sx * (DW + .14)))
    gold.box(a, b, WY - .27, WY - .2, TEMPLE_Z, TEMPLE_Z + DH)
    stone.box(sx * 7.6 - .4, sx * 7.6 + .4, WY, BACK - 3, TEMPLE_Z, TEMPLE_Z + COL_H)
stone.box(-DW - .95, DW + .95, WY - .35, WY + .5, TEMPLE_Z + DH, TEMPLE_Z + DH + .5, bevel=.06)
gold.box(-DW - .14, DW + .14, WY - .4, WY - .33, TEMPLE_Z + DH + .1, TEMPLE_Z + DH + .22)
stone.box(-7.6, 7.6, BACK - 3.4, BACK - 2.8, TEMPLE_Z, TEMPLE_Z + COL_H)   # back wall
slabs(-TW + .3, TW - .3, TEMPLE_Y + .2, WY, TEMPLE_Z + .03, 1.8, 1.7, thick=.05)

# ── Curved colonnade embracing the temple ──────────────────────────────────
R, HC, RC = 24.0, 7.2, .5
CZ = TOP_Z
for sx in (-1, 1):
    n = 11
    for i in range(n):
        a = math.radians(-14 + 84 * i / (n - 1))
        column(stone, sx * math.cos(a) * R, CY + math.sin(a) * R, CZ + .25, HC, RC, seg=40, trim=False)
    m = 44
    a0, a1 = math.radians(-17), math.radians(73)
    for (r0, r1, z0, z1, b) in ((R - .9, R + .9, 0, .25, stone), (R - .62, R + .62, HC + .25, HC + .95, stone), (R - .56, R + .56, HC + .95, HC + 1.55, stone), (R - .95, R + .95, HC + 1.55, HC + 1.85, stone), (R - .67, R - .6, HC + .86, HC + .95, gold)):
        ring = []
        for i in range(m + 1):
            a = a0 + (a1 - a0) * i / m
            c, s = sx * math.cos(a), math.sin(a)
            ring.append([b.bm.verts.new((c * r, CY + s * r, CZ + h)) for r, h in ((r0, z0), (r1, z0), (r1, z1), (r0, z1))])
        for p, q in zip(ring, ring[1:]):
            for j in range(4):
                b.bm.faces.new((p[j], p[(j + 1) % 4], q[(j + 1) % 4], q[j]))
        b.bm.faces.new(ring[0]); b.bm.faces.new(ring[-1])


# ── Cypresses ──────────────────────────────────────────────────────────────
for sx in (-1, 1):
    for (x, y, h) in ((14.6, 31.5, 7.2), (17.0, 33.2, 8.8), (12.9, 28.6, 5.4)):
        cypress(stone, sx * x, y, TOP_Z - .1, h)


# ── Rock under the sanctuary ───────────────────────────────────────────────
rock(stone, (0, CY, TOP_Z - 1.3), 26.6, 34, seg=200, rings=44)
rock(stone, (0, -2, -6.5), 16.5, 22, seg=140, rings=28, ysquash=1.5)

# ── Floating islet with a small round temple ───────────────────────────────
isl = Builder()
top = isl.lathe([(5.2, -.5), (5.3, -.2), (5.0, 0)], (0, 0, 0), seg=48, mat=1, jitter=.12)
rock(isl, (0, 0, -.35), 5.4, 10, seg=80, rings=24)
isl.lathe([(3.5, 0), (3.5, .25), (3.2, .25), (3.2, .5), (2.9, .5), (2.9, .75)], (0, 0, 0), seg=48, smooth=False)
for i in range(8):
    a = 2 * math.pi * (i + .5) / 8
    column(isl, math.cos(a) * 2.4, math.sin(a) * 2.4, .75, 3.6, .26, seg=40, trim=False)
isl.lathe([(2.05, 4.35), (2.8, 4.35), (2.8, 4.75), (2.95, 4.8), (2.95, 5.0), (2.6, 5.05), (2.5, 5.5), (2.15, 6.05), (1.5, 6.5), (.75, 6.75), (.3, 6.82), (.12, 7.1), (.2, 7.3), (.01, 7.55)], (0, 0, 0), seg=48)
cypress(isl, 3.9, .6, -.1, 3.6)
cypress(isl, -3.7, -1.4, -.1, 2.7)

# ── Laurel wreath that lights up behind a ready player's flame ─────────────
laurel = Builder()
for sx in (-1, 1):
    stem = [(sx * math.sin(a) * 1.0, 0, -math.cos(a) * 1.0) for a in [.12 + i * 2.45 / 30 for i in range(31)]]
    laurel.tube(stem, .018, seg=6)
    for i in range(13):
        a = .25 + i * 2.35 / 13
        c = Vector((sx * math.sin(a), 0, -math.cos(a)))
        tan = Vector((sx * math.cos(a), 0, math.sin(a)))
        out = c.normalized()
        for u in (-1, 1):
            d = (tan * .8 + out * u * .62).normalized()
            ln = .3 * (1 - .35 * i / 13)
            laurel.tube([tuple(c + d * ln * q) for q in (0, .2, .4, .6, .8, 1)], lambda q: .052 * math.sin(math.pi * (q * .88 + .08)) + .002, seg=6)

sanct = stone.build("Sanctuary", [MARBLE, ROCK, LEAF])
islet = isl.build("Islet", [MARBLE, ROCK, LEAF])
goldo = gold.build("Gold", [GOLD])
patho = path.build("Path", [GLOW])
laurelo = laurel.build("Laurel", [GOLD])
islet.location = (400, 0, 0)          # baked away from everything else
laurelo.location = (800, 0, 0)
print("TRIS", {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in scene.objects})

# Faces nobody can see waste light-map space: drop the ones facing straight down near the ground.
for ob in (sanct,):
    bm = bmesh.new(); bm.from_mesh(ob.data)
    dead = [f for f in bm.faces if f.normal.z < -.99 and f.calc_center_median().z < TOP_Z + .4]
    bmesh.ops.delete(bm, geom=dead, context="FACES")
    bm.to_mesh(ob.data); bm.free()


# ── Unwrap and bake ────────────────────────────────────────────────────────
unwrap(sanct, 0.0004)
unwrap(islet, 0.002)


# Key: cool moonlight from the upper left, in front. Rim: the big moon behind the temple.
sun((-.75, -.72, .85), 2.6, (.66, .79, 1.0), 3)
sun((.25, 1.0, .62), 1.5, (.62, .70, 1.0), 6)
# Warm divine light spilling out of the doorway and glowing between the columns.
area((0, WY - .4, TEMPLE_Z + DH * .5), (0, -10, 0), (DW * 2, DH), 1700, (1.0, .58, .20))
for x in (-5.6, 5.6):
    area((x, WY - 2.6, TEMPLE_Z + .6), (x, WY - 1.2, TEMPLE_Z + 9), (2.6, 1.6), 340, (1.0, .50, .15))
for sx in (-1, 1):   # soft uplight along the curved colonnade
    for deg in (8, 38, 62):
        a = math.radians(deg)
        area((sx * math.cos(a) * 26.2, CY + math.sin(a) * 26.2, CZ + .5), (sx * math.cos(a) * 22, CY + math.sin(a) * 22, CZ + 9), (6, 1), 420, (.55, .62, 1.0))
area((400, 0, 1.0), (400, 0, 6), (1.6, 1.6), 260, (1.0, .55, .2))

bake(sanct, 2048 if FAST else 4096, "sanctuary-light.webp")
bake(islet, 512 if FAST else 1024, "islet-light.webp")


# ── Tileable marble ────────────────────────────────────────────────────────
def marble(n=1024):
    rng = np.random.default_rng(3)
    fy_, fx_ = np.meshgrid(np.fft.fftfreq(n, 1 / n), np.fft.fftfreq(n, 1 / n), indexing="ij")
    f = np.hypot(fx_, fy_)

    def field(slope, lo, hi):
        amp = np.where((f >= lo) & (f <= hi), np.maximum(f, 1) ** -slope, 0)
        x = np.fft.ifft2(np.fft.fft2(rng.standard_normal((n, n))) * amp).real
        return x / x.std()
    big, mid, fine = field(1.6, 1, 24), field(1.5, 2, 90), field(.7, 40, 400)
    vein = np.exp(-np.abs(field(1.75, 1, 60)) * 9) * np.clip(.5 + .5 * big, 0, 1)
    thin = np.exp(-np.abs(field(1.7, 3, 120)) * 16) * np.clip(.4 + .5 * mid, 0, 1)
    v = .93 + .03 * big + .014 * mid + .006 * fine - .17 * vein - .08 * thin
    tint = np.dstack([v, v * 1.0 + .004 * mid, v * 1.0 + .03 * vein + .012])
    return np.clip(tint, 0, 1)


save(marble(), "marble.webp", 86)

if "--save" in ARGS:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(ARGS[ARGS.index("--save") + 1]))

# ── Export ─────────────────────────────────────────────────────────────────
islet.location = (0, 0, 0)
laurelo.location = (0, 0, 0)
export("sanctuary.glb", (sanct, islet, goldo, patho, laurelo))
