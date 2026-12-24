"""Builds the inside of the Library of the Muses: the nave behind the golden doors, the domed hall
with its archive and golden lyre, and the chamber of the Scriptorium. Its outside is the "Vault" of
build_gateway.py; library_plan.py holds the measures both follow.

Run from the repo root (add --fast for a quick low-quality bake):
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b --factory-startup \
      -P art/olympus/build_muses.py -- [--fast] [--look folder]

--look only renders pictures. Writes public/olympus/library.glb and art/olympus/light/library-light.webp:
  Hall      marble, lapis and the polished floor, with baked light
  Books     shelves, volumes, rolls and papers: colour and light together in the vertices, so they
            need neither a texture nor a lamp
  HallGold  gilding, lit by reflections
Prints where the flames stand (LIBRARY in components/olympus3d/layout.ts).
"""
import math
import os
import random
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
import library_plan as plan  # noqa: E402
from kit import ARGS, FAST, GOLD, LAPIS, MARBLE, Builder, area, bake, export, hoop, laurel, lyre, material, scene, star, sun, sweep, unwrap  # noqa: E402
from library_plan import CY, DESK, DRUM, ENTRY, FLOOR, GREAT, INNER, NAVE, SHELVES, Shell, bay, curved, pierced, put, tracery  # noqa: E402

random.seed(12)
PALE, DARK = material("FloorPale", (.42, .45, .62), rough=.3), material("FloorDark", (.10, .12, .27), rough=.3)
STONES = [MARBLE, LAPIS, PALE, DARK]
stone, walls, gold, books = Builder(), Shell(), Builder(), Builder()
kit.stone, kit.gold = stone, gold
FLAMES = {}

# What the shelves hold: marble boards, papyrus, leather, gold leaf, dark backs.
TINTS = [(.60, .63, .80), (.83, .69, .46), (.07, .10, .38), (.30, .07, .36), (.44, .08, .12), (.08, .25, .28), (.46, .27, .11), (.72, .60, .40), (.15, .16, .44), (.86, .60, .22), (.035, .045, .14)]
BOARD, PAPER, LEATHER, LEAF_GOLD, BACK = 0, 1, range(2, 9), 9, 10
HOLD = [material(f"Hold{i}", c, rough=.8) for i, c in enumerate(TINTS)]


def fire(kind, at, power, size=.25):
    FLAMES.setdefault(kind, []).append((round(at[0], 2), round(at[2], 2), round(-at[1], 2)))   # as in three.js
    d = bpy.data.lights.new("fire", "POINT")
    d.energy, d.color, d.shadow_soft_size = power, (1, .60, .27), size
    o = bpy.data.objects.new("fire", d)
    o.location = Vector(at) + Vector((0, 0, .6))
    scene.collection.objects.link(o)


BOWL = [(.3, 0), (.16, .12), (.42, .24), (.72, .45), (.86, .68), (.86, .73), (.76, .72), (.5, .5), (.02, .44)]


def bracket(x, y, out, kind):
    """A lamp on a column at (x, y); `out` points into the room."""
    o = Vector((*out, 0)).normalized()
    at = Vector((x, y, 6.3)) + o * 1.42
    gold.tube([Vector((x, y, 6.0)) + o * .62, at + Vector((0, 0, -.42)), at + Vector((0, 0, -.1))], .055, seg=8)
    gold.lathe([(r * .5, z * .5) for r, z in BOWL], at + Vector((0, 0, -.12)), seg=28)
    fire(kind, (at.x, at.y, at.z + .2), 95)


# ── Shelves ────────────────────────────────────────────────────────────────
def slab(b, x0, x1, y0, y1, z0, z1, mat, rot=None):
    """A box without the sides that nobody sees: its back (+y) and, for books, its foot."""
    vs = [Vector((x, y, z)) for z in (z0, z1) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
    if rot:
        mid = Vector(((x0 + x1) / 2, (y0 + y1) / 2, z0))
        vs = [mid + rot @ (v - mid) for v in vs]
    v = [b.bm.verts.new(p) for p in vs]
    for q in ((0, 1, 5, 4), (4, 5, 6, 7), (1, 2, 6, 5), (3, 0, 4, 7), (3, 2, 1, 0)):
        b.bm.faces.new([v[i] for i in q]).material_index = mat


def rolls(b, x, y, z, r, n, rows):
    for row in range(rows):
        for k in range(n - row):
            cx, cz = x + r + k * 2 * r + row * r, z + r + row * r * 1.74
            front = y - random.uniform(0, .12)
            ring = [(cx + math.cos(math.pi * i / 4) * r * .97, cz + math.sin(math.pi * i / 4) * r * .97) for i in range(8)]
            a, c = [b.bm.verts.new((p, front, q)) for p, q in ring], [b.bm.verts.new((p, y + .7, q)) for p, q in ring]
            b.bm.faces.new(a).material_index = PAPER
            for i in range(8):
                b.bm.faces.new((a[i], c[i], c[(i + 1) % 8], a[(i + 1) % 8])).material_index = PAPER
            knob = [b.bm.verts.new((cx + math.cos(math.pi * i / 3) * r * .42, front - .05, cz + math.sin(math.pi * i / 3) * r * .42)) for i in range(6)]
            b.bm.faces.new(knob).material_index = LEAF_GOLD


def fill(b, x0, x1, y, z, room):
    """One shelf from x0 to x1; the backs of the books stand at `y`."""
    x = x0 + .05
    while x < x1 - .14:
        kind = random.random()
        if kind < .30 and x < x1 - 1.1:
            r, n = random.uniform(.11, .14), random.choice((3, 4))
            rolls(b, x, y, z, r, n, 3)
            x += n * 2 * r + .1
        elif kind < .42 and x < x1 - 1.0:
            top, w = z, random.uniform(.7, .92)
            for _ in range(random.randint(2, 4)):
                t = random.uniform(.12, .19)
                if top + t > z + room:
                    break
                slab(b, x, x + w * random.uniform(.88, 1), y - random.uniform(0, .1), y + .6, top, top + t, random.choice(LEATHER))
                top += t
            x += w + .08
        else:
            colour, tall, deep = random.choice(LEATHER), random.uniform(.66, .9), random.uniform(0, .13)
            for _ in range(random.randint(4, 9)):
                t = random.uniform(.11, .2)
                if x + t > x1 - .04:
                    break
                h = room * tall * random.uniform(.96, 1.02)
                slab(b, x, x + t - .012, y - deep, y + .6, z, z + h, colour if random.random() < .8 else random.choice(LEATHER))
                for f in (.16, .80):
                    q = [b.bm.verts.new(p) for p in ((x + .008, y - deep - .006, z + h * f), (x + t - .02, y - deep - .006, z + h * f), (x + t - .02, y - deep - .006, z + h * f + .035), (x + .008, y - deep - .006, z + h * f + .035))]
                    b.bm.faces.new(q).material_index = LEAF_GOLD
                x += t
            x += random.choice((0, 0, .09, .2))


def bookcase(matrix, half, top, levels, foot=.5):
    """Stands on the floor around the local origin; its front looks towards -y, 1.1 deep."""
    st, go, bo = Builder(), Builder(), Builder()
    for s in (-1, 1):
        st.box(*sorted((s * half, s * (half - .22))), 0, 1.2, 0, top, bevel=.03)
        go.box(*sorted((s * (half - .08), s * (half - .14))), -.015, .02, foot, top)
    st.box(-half - .06, half + .06, -.12, 1.2, 0, foot, bevel=.04)
    st.box(-half - .08, half + .08, -.16, 1.2, top, top + .45, bevel=.06)
    go.box(-half - .05, half + .05, -.19, -.13, top + .16, top + .23)
    slab(bo, -half + .2, half - .2, 1.0, 1.1, foot, top, BACK)
    step = (top - foot) / levels
    for k in range(levels):
        z = foot + k * step
        slab(bo, -half + .2, half - .2, .04, 1.0, z - .05, z + .05, BOARD)
        go.box(-half + .2, half - .2, .015, .045, z - .02, z + .025)
        fill(bo, -half + .24, half - .24, .22, z + .05, step - .16)
    for part, target in ((st, stone), (go, gold), (bo, books)):
        put(target, part, matrix)


# ── The floor ──────────────────────────────────────────────────────────────
nx = 9                                                     # the nave: chequered, with a golden line on both sides
for i in range(nx):
    for j in range(13):
        dx, dy = 2 * (NAVE - .2) / nx, 1.86
        x, y = -NAVE + .2 + (i + .5) * dx, 1.4 + (j + .5) * dy
        if math.hypot(x, y - CY) < 11.7:
            continue
        stone.box(x - dx / 2 + .02, x + dx / 2 - .02, y - dy / 2 + .02, y + dy / 2 - .02, FLOOR - .3, FLOOR - .01, bevel=.015, mat=2 + (i + j) % 2)
for s in (-1, 1):
    gold.box(s * 3.55 - .05, s * 3.55 + .05, 2.8, CY - 12.0, FLOOR - .1, FLOOR + .012)
RINGS = [4.4, 5.6, 6.8, 8.1, 9.5, 11.0, 12.75]            # the hall: rings that widen outwards
for i, (r0, r1) in enumerate(zip(RINGS, RINGS[1:])):
    m = 24 if i < 2 else 36 if i < 4 else 48
    for j in range(m):
        a = 360 / m
        sweep(stone, (0, CY), a * j + .12, a * (j + 1) - .12, [(r0 + .02, FLOOR - .3), (r1 - .02, FLOOR - .3), (r1 - .02, FLOOR), (r0 + .02, FLOOR)], 2, mat=2 + (i + j) % 2)
sweep(stone, (0, CY), 0, 360, [(12.55, FLOOR - .1), (12.55, FLOOR + .015), (13.15, FLOOR + .015), (13.15, FLOOR - .1)], 120)    # the threshold
for r in (5.55, 11.0, 12.6):
    sweep(gold, (0, CY), 0, 360, [(r - .05, FLOOR + .004), (r, FLOOR + .016), (r + .05, FLOOR + .004)], 120, close=False)
for y in (6.8, 11.9, 17.0):
    star(gold, Matrix.Translation((0, y, FLOOR + .004)) @ Matrix.Rotation(-math.pi / 2, 4, "X"), 1.1, inner=.34, thick=.004)
stone.box(-14, 14, -.5, CY + 13, FLOOR - .7, FLOOR - .05, mat=3)    # what the joints show

# ── The nave ───────────────────────────────────────────────────────────────
COL, TOP, VAULT = 10.6, 13.2, (7.3, 5.6)                   # columns; where the vaults begin; half width and rise
for s in (-1, 1):
    side = Vector((-s, 0, 0))
    walls.face([(s * NAVE, 2.7, FLOOR), (s * NAVE, 25.7, FLOOR), (s * NAVE, 25.7, TOP), (s * NAVE, 2.7, TOP)], side)
    for y in (5.9, 11.1, 16.3, 21.5):
        kit.column(stone, s * 7.6, y, FLOOR, COL, .72, seg=60)
        bracket(s * 7.6, y, (-s, 0), "nave")
    turn = Matrix.Rotation(-s * math.pi / 2, 4, "Z")
    for y in (8.5, 13.7, 18.9):
        bookcase(Matrix.Translation((s * (NAVE - 1.15), y, FLOOR)) @ turn, 2.3, 8.6, 7)
        star(gold, Matrix.Translation((s * (NAVE - .02), y, 11.0)) @ turn, .5, thick=.05)
    stone.box(*sorted((s * 6.75, s * (NAVE + .1))), 2.7, 25.7, TOP - 1.4, TOP - .5, bevel=.04)
    stone.box(*sorted((s * 6.95, s * (NAVE + .1))), 2.7, 25.7, TOP - .5, TOP - .02, mat=1)
    stone.box(*sorted((s * 6.6, s * (NAVE + .1))), 2.7, 24.6, TOP - .06, TOP + .16, bevel=.04)
    gold.box(*sorted((s * 6.72, s * 6.78)), 2.7, 25.0, TOP - .78, TOP - .68)
    for i in range(17):
        star(gold, Matrix.Translation((s * 6.93, 3.6 + i * 1.28, TOP - .27)) @ turn, .19 if i % 2 else .12, thick=.03)
    stone.box(*sorted((s * 8.9, s * 11.2)), 24.6, 25.9, FLOOR, TOP, bevel=.04)       # where nave and hall meet
drum = lambda x: CY - math.sqrt(INNER ** 2 - x * x)
for k in range(48):
    a, c = math.pi * k / 48, math.pi * (k + 1) / 48
    (x0, z0), (x1, z1) = [(-math.cos(q) * VAULT[0], TOP + math.sin(q) * VAULT[1]) for q in (a, c)]
    for i in range(6):
        y = lambda x, j: 2.7 + (drum(x) - 2.7) * j / 6
        walls.face([(x0, y(x0, i), z0), (x1, y(x1, i), z1), (x1, y(x1, i + 1), z1), (x0, y(x0, i + 1), z0)], (-(x0 + x1), 0, 14 - z0), 1, True)
for y in (3.1, 5.9, 11.1, 16.3):                           # ribs over the columns
    for b, r0, r1, w in ((stone, .985, .93, .42), (gold, .925, .93, .1)):
        pts = [(-math.cos(math.pi * k / 40), math.sin(math.pi * k / 40)) for k in range(41)]
        for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
            b.prism([(x0 * VAULT[0] * r0, TOP + z0 * VAULT[1] * r0), (x1 * VAULT[0] * r0, TOP + z1 * VAULT[1] * r0), (x1 * VAULT[0] * r1, TOP + z1 * VAULT[1] * r1), (x0 * VAULT[0] * r1, TOP + z0 * VAULT[1] * r1)], y - w, y + w)
for _ in range(70):
    a, y = random.uniform(.25, math.pi - .25), random.uniform(3.8, 20.4)
    at = Vector((math.cos(a) * VAULT[0] * .985, y, TOP + math.sin(a) * VAULT[1] * .985))
    star(gold, Matrix.Translation(at) @ Matrix.Rotation(math.pi / 2 - a, 4, "Y") @ Matrix.Rotation(math.pi / 2, 4, "X"), random.uniform(.09, .24), inner=.3, thick=.01)
# The wall with the doors, from inside.
for s in (-1, 1):
    walls.face([(s * 5.45, 2.75, FLOOR), (s * NAVE, 2.75, FLOOR), (s * NAVE, 2.75, 19), (s * 5.45, 2.75, 19)], (0, 1, 0))
    walls.face([(s * 5.45, 0, FLOOR), (s * 5.45, 2.75, FLOOR), (s * 5.45, 2.75, 15), (s * 5.45, 0, 15)], (-s, 0, 0))
    stone.box(*sorted((s * 5.45, s * 6.1)), 2.7, 2.98, FLOOR, 15.0, bevel=.05)
    gold.box(*sorted((s * 5.6, s * 5.7)), 2.96, 3.02, FLOOR, 15.0)
walls.face([(-5.45, 2.75, 15), (5.45, 2.75, 15), (5.45, 2.75, 19), (-5.45, 2.75, 19)], (0, 1, 0))
walls.face([(-5.45, 0, 15), (5.45, 0, 15), (5.45, 2.75, 15), (-5.45, 2.75, 15)], (0, 0, -1))
lyre(gold, 0, 3.0, 15.4, 1.0)

# ── The domed hall ─────────────────────────────────────────────────────────
R = 11.2
half = math.radians(15) * INNER
for a in range(-120, 121, 30):
    put_at, look = curved(a, INNER, True)
    if a == DESK:
        # Below the arch it opens to the Scriptorium.
        pierced(walls, put_at, half, FLOOR, DRUM, (2.55, FLOOR, 7.4), look, .7)
        for i in range(24):
            q0, q1 = math.pi * i / 24, math.pi * (i + 1) / 24
            for b, r0, r1, d0, d1 in ((stone, 2.5, 2.95, -.14, .1), (gold, 2.5, 2.56, -.2, -.12)):
                pts = [put_at(-math.cos(q) * r, d, 7.4 + math.sin(q) * r) for q, r in ((q0, r0), (q1, r0), (q1, r1), (q0, r1)) for d in (d0, d1)]
                v = [b.bm.verts.new(p) for p in pts]
                for f in ((0, 2, 4, 6), (1, 7, 5, 3), (0, 1, 3, 2), (4, 5, 7, 6)):
                    b.bm.faces.new([v[k] for k in f])
        continue
    hole = plan.GREAT_HOLE if a in GREAT else plan.SMALL_HOLE
    pierced(walls, put_at, half, FLOOR, DRUM, hole, look, .5)
    tracery(gold, put_at, hole, .36, .045)
    w, sill, spring = hole
    m = bay(a)
    part = Builder()
    part.box(-w - .45, w + .45, INNER - .45, INNER + .2, sill - .34, sill + .02, bevel=.05)
    if a in GREAT:                                          # a bench of marble under the great windows
        part.box(-w - .2, w + .2, INNER - 1.1, INNER + .1, FLOOR, FLOOR + 1.15, bevel=.05)
    put(stone, part, m)
    if a in SHELVES:
        bookcase(m @ Matrix.Translation((0, 11.75, FLOOR)), 2.28, 9.0, 7)
# Over the nave, the wall follows its vault.
half_entry = math.radians(ENTRY)
us = [-half_entry + 2 * half_entry * i / 60 for i in range(61)]
for a, c in zip(us, us[1:]):
    pts = []
    for t in (a, c):
        x, y = math.sin(math.pi + t) * INNER, CY + math.cos(math.pi + t) * INNER
        q = abs(x) / VAULT[0]
        pts.append((x, y, TOP + (VAULT[1] * math.sqrt(1 - q * q) if q < 1 else 0)))
    (x0, y0, z0), (x1, y1, z1) = pts
    walls.face([(x0, y0, z0), (x1, y1, z1), (x1, y1, DRUM), (x0, y0, DRUM)], (0, 1, 0))
    if min(z0, z1) > TOP + .1:
        gold.tube([(x0, y0 + .05, z0 + .1), (x1, y1 + .05, z1 + .1)], .06, seg=6)
for a in range(-135, 136, 30):
    t = math.radians(a)
    x, y = math.sin(t) * R, CY + math.cos(t) * R
    kit.column(stone, x, y, FLOOR, COL, .72, seg=60)
    bracket(x, y, (-math.sin(t), -math.cos(t)), "hall")
# The entablature runs over the shelves; before the great windows only the columns carry it.
RUNS = [(11, 139), (-139, -71)] + [(c - 4.6, c + 4.6) for c in (-45, -15)]
for a, c in RUNS:
    n = max(3, int(abs(c - a) / 3))
    for prof, mat, b in (([(10.35, TOP - 1.4), (13, TOP - 1.4), (13, TOP - .5), (10.35, TOP - .5)], 0, stone), ([(10.55, TOP - .5), (13, TOP - .5), (13, TOP - .04), (10.55, TOP - .04)], 1, stone),
                         ([(10.2, TOP - .06), (13, TOP - .06), (13, TOP + .18), (10.2, TOP + .18)], 0, stone), ([(10.28, TOP - .8), (10.36, TOP - .8), (10.36, TOP - .7), (10.28, TOP - .7)], 0, gold)):
        sweep(b, (0, CY), a, c, prof, n, mat=mat)
    for i in range(int((c - a) / 5)):
        m = bay(a + 2.5 + 5 * i)
        star(gold, m @ Matrix.Translation((0, 10.53, TOP - .28)), .2 if i % 2 else .13, thick=.03)
sweep(stone, (0, CY), 0, 360, [(12.5, DRUM - .9), (13, DRUM - .9), (13, DRUM), (12.1, DRUM), (12.1, DRUM - .28), (12.4, DRUM - .4)], 120)
for r, z in ((12.44, DRUM - .8), (12.05, DRUM - .12)):
    sweep(gold, (0, CY), 0, 360, [(r + .04, z - .05), (r - .03, z), (r + .04, z + .05)], 120, close=False)
RX, RZ = 12.4, 7.4                                          # the dome: lapis, golden ribs and stars
rows = [(math.cos(q) * RX, DRUM + math.sin(q) * RZ) for q in [math.pi / 2 * i / 16 for i in range(17)]]
for (r0, z0), (r1, z1) in zip(rows, rows[1:]):
    for k in range(72):
        a, c = 2 * math.pi * k / 72, 2 * math.pi * (k + 1) / 72
        pts = [(math.sin(q) * r, CY + math.cos(q) * r, z) for q, r, z in ((a, r0, z0), (c, r0, z0), (c, r1, z1), (a, r1, z1))]
        if r1 < .01:
            pts = pts[:3]
        mid = Vector(pts[0]) + Vector(pts[1])
        walls.face(pts, (-mid.x, 2 * CY - mid.y, 2 * 14 - 2 * z0), 1, True)
for k in range(12):
    t = math.radians(15 + 30 * k)
    for off, thick, b in ((.06, .13, gold),):
        b.tube([(math.sin(t) * (r - off), CY + math.cos(t) * (r - off), z - off) for r, z in rows[:14]], thick, seg=6)
for k in range(230):
    t, q = random.uniform(0, 2 * math.pi), math.asin(random.uniform(.06, .93))
    n = Vector((math.sin(t) * math.cos(q), math.cos(t) * math.cos(q), math.sin(q)))
    at = Vector((n.x * (RX - .1), CY + n.y * (RX - .1), DRUM + n.z * (RZ - .1)))
    star(gold, Matrix.Translation(at) @ n.to_track_quat("Y", "Z").to_matrix().to_4x4(), random.choice((.1, .14, .2, .32)), inner=.3, thick=.01)
for i in range(24):                                         # the sun of Apollo at its top
    a, long = 2 * math.pi * i / 24, i % 2 == 0
    q = 3.5 if long else 2.5
    gold.tube([(math.sin(a) * r, CY + math.cos(a) * r, DRUM + RZ * math.sqrt(1 - (r / RX) ** 2) - .12) for r in (1.3, q)], lambda t: .13 * (1 - t) + .02, seg=6)
for r in (1.15, 3.9):
    z = DRUM + RZ * math.sqrt(1 - (r / RX) ** 2) - .12
    sweep(gold, (0, CY), 0, 360, [(r - .1, z), (r, z - .08), (r + .1, z)], 72, close=False)

# ── The archive in the middle ──────────────────────────────────────────────
for i in range(3):
    r, z = 4.3 - .72 * i, FLOOR + .32 * i
    stone.lathe([(r, z - .3), (r, z + .26), (r - .05, z + .32), (.02, z + .32)], (0, CY, 0), seg=96, smooth=False)
    sweep(gold, (0, CY), 0, 360, [(r + .005, z + .16), (r + .04, z + .2), (r + .005, z + .24)], 96, close=False)
z = FLOOR + .96
stone.lathe([(1.75, 0), (1.8, .12), (1.72, .26), (1.5, .36), (1.4, .5), (1.36, 2.0), (1.42, 2.12), (1.62, 2.26), (1.72, 2.36), (1.72, 2.56), (.02, 2.56)], (0, CY, z), seg=64)
stone.lathe([(1.37, .72), (1.42, .74), (1.42, 1.8), (1.37, 1.82)], (0, CY, z), seg=64, mat=1)
for q, h in ((1.44, .68), (1.44, 1.82), (1.73, 2.42)):
    sweep(gold, (0, CY), 0, 360, [(q, z + h), (q + .05, z + h + .035), (q, z + h + .07)], 72, close=False)
for i in range(12):
    star(gold, bay(30 * i + 15) @ Matrix.Translation((0, 1.43, z + 1.27)) @ Matrix.Rotation(math.pi, 4, "Z"), .34 if i % 2 == 0 else .19, thick=.03)
harp = Builder()
lyre(harp, 0, 0, 0, 1.9)
put(gold, harp, bay(165) @ Matrix.Rotation(math.pi, 4, "Z") @ Matrix.Translation((0, 0, z + 2.5)))
for c in (15, 105, -75, -165):                              # four curved cases of scrolls around it
    a0, a1 = c - 25, c + 25
    sweep(stone, (0, CY), a0, a1, [(6.0, FLOOR), (7.0, FLOOR), (7.0, FLOOR + .34), (6.0, FLOOR + .34)], 18)
    sweep(stone, (0, CY), a0, a1, [(5.92, FLOOR + 1.98), (7.08, FLOOR + 1.98), (7.08, FLOOR + 2.24), (5.92, FLOOR + 2.24)], 18)
    sweep(stone, (0, CY), a0, a1, [(6.36, FLOOR + .3), (6.6, FLOOR + .3), (6.6, FLOOR + 2.0), (6.36, FLOOR + 2.0)], 18, mat=1)
    for q in (5.9, 7.1):
        sweep(gold, (0, CY), a0, a1, [(q - .03, FLOOR + 2.06), (q + .03, FLOOR + 2.06), (q + .03, FLOOR + 2.14), (q - .03, FLOOR + 2.14)], 18)
    for k in range(6):
        a = a0 + 10 * k
        part = Builder()
        part.box(-.09, .09, 6.02, 6.98, FLOOR + .3, FLOOR + 2.0, bevel=.02)
        put(stone, part, bay(a))
        if k == 5:
            continue
        for back in (False, True):
            part = Builder()
            for zz in (.36, 1.14):
                rolls(part, -.44, 0, FLOOR + zz, random.uniform(.13, .15), 3, 2 if zz > 1 else 3)
            q = 6.98 if back else 6.02
            put(books, part, bay(a + 5) @ Matrix.Translation((0, q, 0)) @ (Matrix.Rotation(math.pi, 4, "Z") if back else Matrix.Identity(4)))
    for a in (a0 + 4, a1 - 4):                              # a lamp at both ends, an open book between them
        t = math.radians(a)
        x, y = math.sin(t) * 6.5, CY + math.cos(t) * 6.5
        gold.lathe([(r * .55, q * .55) for r, q in BOWL], (x, y, FLOOR + 2.24), seg=32)
        if a in (a0 + 4,) and c in (15, -165) or a == a1 - 4 and c in (105, -75):
            fire("archive", (x, y, FLOOR + 2.55), 70, .2)
    part, gilt = Builder(), Builder()
    for s in (-1, 1):
        pts = [(0, .0), (s * .18, .11), (s * .42, .10), (s * .66, .02)]
        for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
            part.bm.faces.new([part.bm.verts.new(p) for p in ((x0, -.42, z0), (x1, -.42, z1), (x1, .42, z1), (x0, .42, z0))]).material_index = PAPER
    part.box(-.72, .72, -.46, .46, -.04, .0, mat=4)
    put(books, part, bay(c) @ Matrix.Translation((0, 6.5, FLOOR + 2.30)))

# ── The chamber of the Scriptorium ─────────────────────────────────────────
W2, V0, V1, SPRING = plan.ROOM
room = bay(DESK)
turned = room.to_3x3()


def there(u, v, zz):
    return room @ Vector((u, v, zz))


for s in (-1, 1):
    walls.face([there(s * W2, V0, FLOOR), there(s * W2, V1, FLOOR), there(s * W2, V1, SPRING), there(s * W2, V0, SPRING)], turned @ Vector((-s, 0, 0)))
    bookcase(room @ Matrix.Translation((s * (W2 - 1.15), 17.6, FLOOR)) @ Matrix.Rotation(-s * math.pi / 2, 4, "Z"), 2.1, 6.4, 5)
    part, gilt = Builder(), Builder()
    part.box(*sorted((s * (W2 - .28), s * (W2 + .1))), V0, V1, SPRING - .5, SPRING, bevel=.05)
    gilt.box(*sorted((s * (W2 - .32), s * (W2 - .26))), V0, V1, SPRING - .3, SPRING - .22)
    put(stone, part, room), put(gold, gilt, room)
for k in range(24):
    a, c = math.pi * k / 24, math.pi * (k + 1) / 24
    (x0, z0), (x1, z1) = [(-math.cos(q) * W2, SPRING + math.sin(q) * 2.3) for q in (a, c)]
    walls.face([there(x0, V0, z0), there(x1, V0, z1), there(x1, V1, z1), there(x0, V1, z0)], turned @ Vector((-(x0 + x1), 0, -4)), 1, True)
    walls.face([there(x0, V0, FLOOR), there(x1, V0, FLOOR), there(x1, V0, z1), there(x0, V0, z0)], turned @ Vector((0, 1, 0))) if abs(x0 + x1) / 2 > 2.75 else None
    walls.face([there(x0, V0, 9.9), there(x1, V0, 9.9), there(x1, V0, z1), there(x0, V0, z0)], turned @ Vector((0, 1, 0))) if abs(x0 + x1) / 2 <= 2.75 else None
pierced(walls, lambda u, d, zz: there(u, V1 + d, zz), W2, FLOOR, SPRING + 2.35, plan.ROOM_HOLE, lambda u: turned @ Vector((0, -1, 0)), .4)
tracery(gold, lambda u, d, zz: there(u, V1 + d, zz), plan.ROOM_HOLE, .3, .04)
part = Builder()
part.box(-3.2, 3.2, V1 - .4, V1 + .2, plan.ROOM_HOLE[1] - .3, plan.ROOM_HOLE[1] + .02, bevel=.05)
for i in range(5):
    for j in range(6):
        w, d = 2 * W2 / 5, (V1 - 12.9) / 6
        x, y = -W2 + (i + .5) * w, 12.9 + (j + .5) * d
        part.box(x - w / 2 + .02, x + w / 2 - .02, y - d / 2 + .02, y + d / 2 - .02, FLOOR - .3, FLOOR, bevel=.015, mat=2 + (i + j) % 2)
put(stone, part, room)
part = Builder()
for i in range(26):
    x, y = random.uniform(-3, 3), random.uniform(V0 + .5, V1 - .5)
    star(part, Matrix.Translation((x, y, SPRING + 2.3 * math.sqrt(1 - (x / W2) ** 2) - .04)) @ Matrix.Rotation(math.pi / 2, 4, "X"), random.uniform(.07, .16), inner=.3, thick=.01)
put(gold, part, room)

# The writing desk, half the size of the drawing it began as (in the measures of that drawing).
K, DZ, BACKLINE = .5, 0.0, 7.0
desk, ink, paper = Builder(), Builder(), Builder()
desk.box(-5.3, 5.3, -.9, 8.0, -.30, 0, bevel=.07, mat=3)
for s in (-1, 1):
    desk.box(*sorted((s * 4.9, s * 4.3)), .4, 7.4, -4.6, -.28, bevel=.06)
desk.box(-4.4, 4.4, 6.6, 7.1, -4.6, -.28)
for a, b, c, d in ((-5.1, 5.1, 7.70, 7.76), (-5.1, -5.04, -.8, 7.72), (5.04, 5.1, -.8, 7.72)):
    ink.box(a, b, c, d, -.02, .006)
Y = BACKLINE
ink.lathe([(r * .62, q * .62) for r, q in BOWL], (-2.85, Y, 0), seg=40)
LAMP_AT = Vector((-2.85, Y, .36))
for k, (x, y, turn, r, ln) in enumerate(((2.5, Y - .1, .12, .15, 1.7), (2.65, Y + .24, .05, .13, 1.5), (2.6, Y + .07, .1, .14, 1.6))):
    zz = r + (.23 if k == 2 else 0)
    d, c = Vector((math.cos(turn), math.sin(turn), 0)), Vector((x, y, zz))
    paper.tube([c - d * ln / 2, c + d * ln / 2], r, seg=18, mat=PAPER)
    for e in (-1, 1):
        ink.tube([c + d * e * ln / 2, c + d * e * (ln / 2 + .10)], .05, seg=10)
        ink.lathe([(.001, -.07), (.06, -.04), (.075, 0), (.06, .04), (.001, .07)], c + d * e * (ln / 2 + .14), seg=12)
    ink.tube([c - d * .10, c + d * .10], r + .012, seg=18)
stack = 0
for t, w, dp, m, turn in ((.24, 1.5, 1.02, 2, .06), (.19, 1.32, .92, 4, -.09), (.17, 1.2, .84, 3, .14)):
    rot = Matrix.Rotation(turn, 4, "Z")
    paper.box(-4.35 - w / 2, -4.35 + w / 2, Y - dp / 2, Y + dp / 2, stack, stack + t, bevel=.02, mat=m, rot=rot)
    paper.box(-4.35 - w / 2 + .05, -4.35 + w / 2 + .012, Y - dp / 2 - .012, Y + dp / 2 - .05, stack + .035, stack + t - .035, mat=PAPER, rot=rot, pivot=(-4.35, Y, stack + t / 2))
    stack += t
ink.lathe([(.16, 0), (.27, .05), (.30, .20), (.24, .34), (.13, .40), (.15, .46), (.11, .46), (.10, .38)], (-1.55, Y - .05, 0), seg=32)
P0, P1 = Vector((-1.52, Y - .05, .3)), Vector((-1.02, Y + .10, 1.36))
ink.tube([P0, (P0 + P1) / 2 + Vector((-.02, 0, 0)), P1], lambda t: .014 + .012 * t, seg=8)
for k in range(26):
    t = .30 + .7 * k / 26
    p = P0.lerp(P1, t)
    for s in (-1, 1):
        tip = p + Vector((s * .17 * math.sin(math.pi * (t - .22) / .85) + .05, 0, .13))
        ink.tube([p, p.lerp(tip, .6) + Vector((0, 0, -.01)), tip], .011, seg=4)
harp = Builder()
lyre(harp, 0, 0, 0, .52)
put(ink, harp, Matrix.Translation((4.45, Y + .05, 0)) @ Matrix.Rotation(-.28, 4, "Z"))
ink.lathe([(.36, 0), (.38, .04), (.30, .08), (.10, .14), (.06, .34), (.10, .40), (.05, .46)], (.95, Y, 0), seg=32)
for r, turn, tilt in ((.56, 0, 0), (.53, 1.2, .2), (.50, -.7, .5), (.47, .4, 1.35)):
    part = Builder()
    hoop(part, r, .032, .022, seg=60)
    put(ink, part, Matrix.Translation((.95, Y, 1.02)) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Rotation(tilt, 4, "X"))
ink.lathe([(.001, -.11), (.08, -.08), (.115, 0), (.08, .08), (.001, .11)], (.95, Y, 1.02), seg=18)
page = [(-1.5 + 3 * i / 14, .13 + .03 * math.sin(i * .9)) for i in range(15)]            # an unwritten papyrus
for (x0, z0), (x1, z1) in zip(page, page[1:]):
    paper.bm.faces.new([paper.bm.verts.new(p) for p in ((x0, 3.2, z0), (x1, 3.2, z1), (x1, 5.6, z1), (x0, 5.6, z0))]).material_index = PAPER
DESK_TOP = 3.5
where = room @ Matrix.Translation((0, 14.1, DESK_TOP)) @ Matrix.Scale(K, 4)
put(stone, desk, where), put(gold, ink, where), put(books, paper, where)
fire("desk", where @ LAMP_AT, 26, .1)
bracket_at = [there(s * (W2 - .5), 20.0, 0) for s in (-1, 1)]

# ── Meshes ─────────────────────────────────────────────────────────────────
walls.weld()
for b in (stone, gold, books):
    kit.bmesh.ops.recalc_face_normals(b.bm, faces=b.bm.faces)
hall = stone.build("Hall", STONES)
inner = walls.build_as_is("Walls", STONES)
hold = books.build("Books", HOLD)
sheets = kit.bmesh.new()                                    # open pages are single sheets: their face is on top
sheets.from_mesh(hold.data)
sheets.normal_update()
for f in sheets.faces:
    if f.material_index == PAPER and all(len(e.link_faces) == 1 for e in f.edges) and f.normal.z < -.7:
        f.normal_flip()
sheets.to_mesh(hold.data)
sheets.free()
gilding = gold.build("HallGold", [GOLD])
bpy.ops.object.select_all(action="DESELECT")
inner.select_set(True), hall.select_set(True)
bpy.context.view_layer.objects.active = hall
bpy.ops.object.join()
print("TRIS", {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in (hall, hold, gilding)})
print("FLAMES", FLAMES)

# ── Light: the lamps, and the night through the windows ────────────────────
MOONLIGHT = (.56, .70, 1.0)
moon = Vector((-math.sin(math.radians(30)), math.cos(math.radians(30)), .62))
sun(moon, 5.0, MOONLIGHT, 2)
for a in (*GREAT, *SHELVES):
    w, sill, spring = plan.GREAT_HOLE if a in GREAT else plan.SMALL_HOLE
    m = bay(a)
    area(m @ Vector((0, INNER - .1, (sill + spring) / 2 + .8)), m @ Vector((0, 0, 3 if a in GREAT else 8)), (2 * w, spring - sill + 1.6), 620 if a in GREAT else 90, MOONLIGHT)
area(there(0, V1 - .1, 7), there(0, 13, 2), (5, 5), 330, MOONLIGHT)
area((0, CY, DRUM - .6), (0, CY, DRUM + 7), (15, 15), 900, (1.0, .60, .30))              # the glow of the lamps under the dome
area((0, 13, 12.8), (0, 13, 19), (8, 18), 520, (1.0, .60, .30))
area((0, CY, 7.6), (0, CY, 3), (2, 2), 160, (1.0, .72, .42))
kit.bg.inputs["Strength"].default_value = .16

for ob in bpy.data.objects:
    if ob.type == "LIGHT":
        ob.visible_camera = False

if "--look" in ARGS:
    folder = ARGS[ARGS.index("--look") + 1]
    gilding.data.materials[0] = material("GoldLook", (.9, .62, .22), metallic=.6, rough=.4)
    scene.cycles.samples, scene.cycles.use_denoising = 40, True
    scene.render.resolution_x, scene.render.resolution_y = 1280, 720
    cam = bpy.data.cameras.new("cam")
    ob = bpy.data.objects.new("cam", cam)
    scene.collection.objects.link(ob)
    scene.camera, cam.sensor_width = ob, 36
    eye = bay(150) @ Vector((0, 9, 5.6))
    for name, at, to, lens in (("door", (0, 4, 6.4), (0, 34, 8), 24), ("hall", eye, bay(-30) @ Vector((0, 10, 7.4)), 22), ("desk", there(0, 13.0, 5.1), there(0, 20, 4.9), 24), ("up", (0, 26, 3), (0, 36, 20), 18), ("back", (0, 40, 7), (0, 5, 7), 20)):
        ob.location = at
        ob.rotation_euler = (Vector(to) - ob.location).to_track_quat("-Z", "Y").to_euler()
        cam.lens = lens
        scene.render.filepath = os.path.join(folder, f"li-{name}.png")
        bpy.ops.render.render(write_still=True)
    sys.exit()

# ── Bake ───────────────────────────────────────────────────────────────────
unwrap(hall, .0006)
bake(hall, 2048 if FAST else 4096, "library-light.webp")
light = hold.data.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
hold.data.color_attributes.active_color = light
hold.data.color_attributes.render_color_index = 0
bpy.ops.object.select_all(action="DESELECT")
hold.select_set(True)
bpy.context.view_layer.objects.active = hold
bpy.ops.object.bake(type="DIFFUSE", target="VERTEX_COLORS")
n = len(hold.data.loops)
lit = np.empty(n * 4, np.float32)
light.data.foreach_get("color", lit)
lit = lit.reshape(n, 4)
tint = np.empty((n, 3), np.float32)
rand = np.random.default_rng(4)
for p in hold.data.polygons:
    tint[p.loop_start:p.loop_start + p.loop_total] = np.array(TINTS[p.material_index]) * .84
print("SHELVES p50/p90", np.percentile(lit[:, :3], [50, 90]))
lit[:, :3] = np.clip(lit[:, :3] * tint, 0, 1)
lit[:, 3] = 1
light.data.foreach_set("color", lit.ravel())
hold.data.materials.clear()
hold.data.materials.append(material("Books", (1, 1, 1)))
hold.data.polygons.foreach_set("material_index", np.zeros(len(hold.data.polygons), np.int32))
# The exporter writes the colours only when the material uses them.
tree = hold.data.materials[0].node_tree
node = tree.nodes.new("ShaderNodeVertexColor")
node.layer_name = "Col"
tree.links.new(node.outputs[0], next(x for x in tree.nodes if x.type == "BSDF_PRINCIPLED").inputs["Base Color"])
export("library.glb", [hall, hold, gilding])
