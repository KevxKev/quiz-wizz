"""Builds the way to Olympus: the Divine Gate, the altar of the Summoning, and the two islands
that the main menu shows beside the great temple.

Run from the repo root (add --fast for a quick low-quality bake):
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b --factory-startup \
      -P art/olympus/build_gateway.py -- [--fast] [--look folder] [--only Vault]

--look only renders a picture of each.

Writes into public/olympus/:
  gateway.glb   stone, each with its own baked light: Gate, Altar, Harbour, Vault, Foot
                gold: GateGold, AltarGold, HarbourGold, VaultGold, FootGold, Ring1, Ring2, Ring3
                DoorLeft, DoorRight: golden leaves with dark enamel; their origin is the hinge
  gate-light.webp, altar-light.webp, harbour-light.webp, vault-light.webp, foot-light.webp

Every piece stands around its own origin, floor at z = 0, front towards the viewer (-y). The game
puts them in place: REALM in components/olympus3d/layout.ts, which also repeats the numbers of
the doors, the braziers and the centrepiece. Vault is the outside of the Library of the Muses,
behind a second gate; VaultGlass is the light in its windows, seen only from outside.
"""
import math
import os
import random
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
import library_plan as plan  # noqa: E402
from kit import (  # noqa: E402
    ARGS, FAST, GOLD, LAPIS, LAPIS_I, LEAF, MARBLE, ROCK, WINE, Builder, area, bake, column, cypress, export,
    hoop, laurel, material, palmette, rock, scene, star, sun, sweep, unwrap,
)

random.seed(33)
ONLY = ARGS[ARGS.index("--only") + 1] if "--only" in ARGS else ""       # bake or look at one piece; the others keep their light
STONES = [MARBLE, ROCK, LEAF, LAPIS, WINE]
ENAMEL = material("Enamel", (.05, .06, .20), rough=.3)
BOWL = [(.3, 0), (.16, .12), (.42, .24), (.72, .45), (.86, .68), (.86, .73), (.76, .72), (.5, .5), (.02, .44)]
stones, golds = {}, {}


def begin():
    """A fresh pair of builders; columns and key patterns from the kit gild into the second."""
    st, go = Builder(), Builder()
    kit.stone, kit.gold = st, go
    return st, go


def finish(name, st, go):
    stones[name] = st.build(name, STONES)
    golds[name] = go.build(name + "Gold", [GOLD])


def brazier(st, go, x, y, z, h, s=1.0):
    """A fluted pedestal with a golden bowl; the flame burns at z + h + .9 s."""
    st.box(x - .95 * s, x + .95 * s, y - .95 * s, y + .95 * s, z, z + .3 * s, bevel=.04)
    st.lathe([(.72 * s, .3 * s), (.74 * s, .42 * s), (.62 * s, .52 * s), (.54 * s, h - .3 * s), (.72 * s, h - .1 * s), (.76 * s, h)], (x, y, z), seg=64, flutes=16, depth=.07)
    go.lathe([(q * 1.15 * s, k * 1.15 * s) for q, k in BOWL], (x, y, z + h), seg=48)


def island(st, at, r, depth, seg, rings, ysquash=1.0):
    """A rock with uneven ground on top."""
    known = len(st.bm.verts)
    rock(st, at, r, depth, seg=seg, rings=rings, ysquash=ysquash)
    before = None
    for k in range(9):
        q = r * (1 - k / 8.01)
        ring = [st.bm.verts.new((at[0] + math.cos(a) * q, at[1] + math.sin(a) * q * ysquash,
                                 at[2] + (.35 * kit.noise.noise(Vector((math.cos(a) * q * .5, math.sin(a) * q * .5, at[1]))) - .08 if k else 0)))
                for a in (2 * math.pi * i / seg for i in range(seg))]
        if before:
            for i in range(seg):
                f = st.bm.faces.new((before[i], before[(i + 1) % seg], ring[(i + 1) % seg], ring[i]))
                f.material_index, f.smooth = 1, True
        before = ring
    # One closed shell, so that Blender knows which side is outside.
    kit.bmesh.ops.remove_doubles(st.bm, verts=list(st.bm.verts)[known:], dist=.0005)


def paving(st, rings, m0, top, at=(0, 0)):
    """Round paving with hairline joints."""
    for i, (a, b) in enumerate(zip(rings, rings[1:])):
        m = m0 + i * 6
        for j in range(m):
            lift = top + random.uniform(-.012, .012)
            sweep(st, at, 360 * j / m + i * 7, 360 * (j + 1) / m + i * 7 - 2 / b, [(a, top - .4), (b - .05, top - .4), (b - .05, lift), (a, lift)], max(2, 36 // m + 1))


# ── The Divine Gate ────────────────────────────────────────────────────────
HALF, DOOR, BASE = 4.6, 13.5, 1.2      # half the opening, height of the doors, height of the floor
st, go = begin()
for i in range(3):
    e = 1.8 - .6 * i
    st.box(-19.4 - e, 19.4 + e, -5.4 - e, 5.4, BASE * i / 3 - (1.6 if i == 0 else .02), BASE * (i + 1) / 3, bevel=.04)
go.box(-19.45, 19.45, -5.46, -5.38, BASE - .13, BASE - .06)
for s in (-1, 1):
    a, b = sorted((s * HALF, s * 12.2))
    st.box(a, b, 0, 2.6, BASE, BASE + 15.6)                                   # the pier
    st.box(a - .1, b + .1, -.14, 2.7, BASE, BASE + 1.3, bevel=.06)
    a, b = sorted((s * (HALF - .02), s * (HALF + .75)))                       # moulding around the doors
    st.box(a, b, -.42, .5, BASE, BASE + DOOR + .7, bevel=.07)
    a, b = sorted((s * (HALF + .05), s * (HALF + .2)))
    go.box(a, b, -.5, -.38, BASE, BASE + DOOR + .05)
    for x in (6.75, 10.7):                                                    # the giant order
        kit.column(st, s * x, -2.7, BASE, 15.6, 1.08, seg=80)
    for z, h in ((3.3, 4.6), (9.2, 4.6)):                                     # enamel panels between the columns
        x0, x1 = sorted((s * 7.9, s * 9.55))
        st.box(x0, x1, -.05, .1, BASE + z, BASE + z + h, mat=LAPIS_I)
        kit.border(x0, x1, BASE + z, BASE + z + h, .08, -.14, .05, go)
        star(go, Matrix.Translation(((x0 + x1) / 2, -.07, BASE + z + h / 2)), .62, thick=.03)
        for d in (-1.45, 1.45):
            star(go, Matrix.Translation(((x0 + x1) / 2, -.07, BASE + z + h / 2 + d)), .26, thick=.02)
    # the lower wings
    a, b = sorted((s * 12.1, s * 19.2))
    st.box(a, b, .5, 1.9, BASE, BASE + 8.4)
    st.box(a, b, .4, 2.0, BASE, BASE + 1.0, bevel=.05)
    st.box(a - .2, b + .2, -1.3, 2.2, BASE + 8.4, BASE + 9.1, bevel=.04)
    st.box(a - .5, b + .5, -1.6, 2.4, BASE + 9.4, BASE + 9.8, bevel=.06)
    st.box(a - .1, b + .1, -1.2, 2.1, BASE + 9.05, BASE + 9.45)
    go.box(a - .55, b + .55, -1.66, -1.56, BASE + 9.6, BASE + 9.72)
    x0, x1 = sorted((s * 12.9, s * 18.7))
    kit.meander(x0, x1, .5, BASE + 6.6, .8)
    for x in (14.2, 18.2):
        kit.column(st, s * x, -.4, BASE, 8.4, .62, seg=60)
    go.lathe([(q * 1.3, k * 1.3) for q, k in BOWL], (s * 16.2, .4, BASE + 10.5), seg=48)
    st.box(s * 16.2 - .9, s * 16.2 + .9, -.5, 1.3, BASE + 9.8, BASE + 10.5, bevel=.06)
    brazier(st, go, s * 7.6, -8.6, 0, 2.6, 1.15)
    for x, y, h in ((21.5, 1.0, 9.5), (23.3, -1.6, 7.2), (20.0, 4.4, 11.0)):
        cypress(st, s * x, y, -.3, h)
st.box(-HALF - .8, HALF + .8, -.5, 2.6, BASE + DOOR, BASE + DOOR + .75, bevel=.08)
go.box(-HALF - .2, HALF + .2, -.58, -.46, BASE + DOOR + .05, BASE + DOOR + .2)
st.box(-HALF - .1, HALF + .1, 0, 2.6, BASE + DOOR + .7, BASE + 15.6)
kit.meander(-HALF + .2, HALF - .2, 0, BASE + DOOR + .92, .95)
z = BASE + 15.6                                                               # entablature and pediment
W = 12.6
st.box(-W, W, -3.7, 2.8, z, z + 1.0, bevel=.04)
go.box(-W - .06, W + .06, -3.78, -3.66, z + 1.0, z + 1.12)
st.box(-W + .05, W - .05, -3.6, 2.8, z + 1.1, z + 2.5)
for i in range(13):
    x = -W + 1 + (2 * W - 2) * i / 12
    star(go, Matrix.Translation((x, -3.62, z + 1.8)), .5 if i % 2 == 0 else .3, thick=.04)
for i in range(44):
    x = -W + (2 * W) * (i + .5) / 44
    st.box(x - .16, x + .16, -4.1, -3.5, z + 2.5, z + 2.8)
st.box(-W - .75, W + .75, -4.5, 3.0, z + 2.8, z + 3.25, bevel=.06)
go.box(-W - .8, W + .8, -4.56, -4.46, z + 3.05, z + 3.17)
z += 3.25
PH, PW = 4.4, W + .75
st.prism([(-PW + .4, z), (PW - .4, z), (0, z + PH - .15)], -3.5, 2.8)
ln, sl = math.hypot(PH, PW), math.atan2(PH, PW)
for s in (-1, 1):
    place = Matrix.Translation((s * PW, 0, z)) @ Matrix.Rotation(s * sl, 4, "Y") @ (Matrix.Scale(-1, 4, (1, 0, 0)) if s > 0 else Matrix.Identity(4))
    for y0, y1, z0, z1, b in ((-4.5, 3.0, .08, .55, st), (-4.0, 2.9, -.25, .08, st), (-4.56, -4.44, .38, .5, go)):
        vs = b.box(0, ln + .15, y0, y1, z0, z1)
        kit.bmesh.ops.transform(b.bm, matrix=place, verts=vs)
    palmette(go, s * (PW - .3), -3.6, z + .5, 1.7)
    branch = [(s * (2.0 + 6.4 * i / 30), -3.55, z + .55 + .5 * math.sin(i / 30 * 2.6)) for i in range(31)]
    laurel(go, branch, .62, (0, -1, 0))
emblem = Builder()                                                            # a sun over the doors
hoop(emblem, 1.35, .13, .16, 72)
for i in range(16):
    star(emblem, Matrix.Rotation(2 * math.pi * i / 16, 4, "Y") @ Matrix.Translation((0, 0, 1.78)), .24 if i % 2 else .38)
star(emblem, Matrix.Identity(4), 1.05, points=8, thick=.12)
tmp = emblem.build("tmp", [GOLD])
tmp.data.transform(Matrix.Translation((0, -3.62, z + 2.0)) @ Matrix.Scale(.8, 4))
go.bm.from_mesh(tmp.data)
bpy.data.objects.remove(tmp)
palmette(go, 0, -3.6, z + PH + .35, 2.3)
island(st, (0, -.5, -.5), 26, 22, 130, 24, ysquash=.62)
finish("Gate", st, go)

# ── The doors: gold over dark enamel ───────────────────────────────────────
leaves = []
for name, s in (("DoorLeft", 1), ("DoorRight", -1)):                          # s: from the hinge to the middle
    d = Builder()
    w = HALF - .03

    def bar(x0, x1, z0, z1, y=-.34, mat=0, bevel=.03):
        a, b = sorted((s * x0, s * x1))
        d.box(a, b, y, -.1, z0, z1, bevel=bevel, mat=mat)
    d.box(*sorted((0, s * w)), -.16, .22, 0, DOOR, mat=1)
    for x0, x1 in ((.02, .34), (w - .26, w)):
        bar(x0, x1, 0, DOOR)
    for z0, z1 in ((0, .5), (3.55, 3.85), (4.65, 4.95), (9.75, 10.05), (DOOR - .45, DOOR)):
        bar(.3, w - .2, z0, z1)
    kit.gold = d
    x0, x1 = sorted((s * .4, s * (w - .32)))
    kit.meander(x0, x1, -.16, 3.95, .62, thick=.1)
    for z0, z1 in ((.5, 3.55), (10.05, DOOR - .45)):                          # square panels with a star
        c = (z0 + z1) / 2
        kit.border(*sorted((s * .62, s * (w - .5))), z0 + .28, z1 - .28, .09, -.26, -.12, d)
        star(d, Matrix.Translation((s * (w + .06) / 2, -.18, c)), 1.0, thick=.05)
        for q, r in ((-1, -1), (-1, 1), (1, -1), (1, 1)):
            d.lathe([(.001, -.1), (.1, -.06), (.14, 0), (.1, .06), (.001, .1)], (s * ((w + .06) / 2 + q * 1.42), -.2, c + r * (z1 - z0 - 1.25) / 2), seg=14)
    c = 7.35                                                                  # one great sun over both leaves
    for r, t in ((2.05, .1), (1.72, .05), (.72, .09)):
        arc = [(s * (w - math.sin(math.pi * i / 40) * r), -.26, c + math.cos(math.pi * i / 40) * r) for i in range(41)]
        d.tube(arc, t, seg=8)
    for i in range(9):
        a = math.pi * (i + .5) / 9
        q0, q1 = .84, 1.62 if i % 2 == 0 else 1.35
        out, side = Vector((-s * math.sin(a), 0, math.cos(a))), Vector((s * math.cos(a), 0, math.sin(a)))
        at = Vector((s * w, -.18, c))
        v = [d.bm.verts.new(at + p) for p in (out * q0 + side * .13, out * q1, out * q0 - side * .13)]
        top = d.bm.verts.new(at + out * (q0 + .25) + Vector((0, -.14, 0)))
        for i0 in range(3):
            d.bm.faces.new((top, v[i0], v[(i0 + 1) % 3]))
    for u in (-1, 1):                                                         # laurel towards the hinge
        laurel(d, [(s * (.95 + .25 * math.sin(i / 24 * 3.1)), -.2, c + u * (.25 + 1.9 * i / 24)) for i in range(25)], .42, (0, -1, 0))
    d.tube([(s * (w - .62) + math.sin(2 * math.pi * i / 28) * .34, -.5, 5.55 + math.cos(2 * math.pi * i / 28) * .34) for i in range(29)], .055, seg=8)
    d.lathe([(.001, -.13), (.13, -.08), (.16, 0), (.13, .08), (.001, .13)], (s * (w - .62), -.44, 5.92), seg=16)
    leaves.append(d.build(name, [GOLD, ENAMEL]))

# ── The altar of the Summoning ─────────────────────────────────────────────
st, go = begin()
paving(st, [4.7, 6.6, 8.5, 10.6], 20, 0)
st.lathe([(11.6, -2), (11.6, -.35), (11.45, -.3), (10.55, -.3)], (0, 0, 0), seg=96, smooth=False)
for r in (6.5, 10.35):
    sweep(go, (0, 0), 0, 360, [(r, .015), (r + .09, .03), (r + .18, .015)], 128, close=False)
for i in range(3):
    r = 4.8 - .75 * i
    st.lathe([(r, .35 * i - .3), (r, .35 * i + .29), (r - .05, .35 * (i + 1)), (.02, .35 * (i + 1))], (0, 0, 0), seg=96, smooth=False)
    sweep(go, (0, 0), 0, 360, [(r + .005, .35 * i + .2), (r + .035, .35 * i + .235), (r + .005, .35 * i + .27)], 96, close=False)
for i in range(24):                                                           # a star of golden rays on the floor
    a, long = 2 * math.pi * i / 24, i % 2 == 0
    c, s = math.cos(a), math.sin(a)
    go.bm.faces.new([go.bm.verts.new((c * p - s * q, s * p + c * q, .035)) for p, q in ((5.0, 0), (5.7, .2), (8.3 if long else 6.4, 0), (5.7, -.2))])
z = 1.05
st.lathe([(2.35, 0), (2.4, .15), (2.35, .3), (2.1, .42), (1.95, .55)], (0, 0, z), seg=64)
st.lathe([(1.95, .55), (1.9, .7), (1.86, 2.3), (1.95, 2.42)], (0, 0, z), seg=64)
st.lathe([(1.88, 1.0), (1.93, 1.02), (1.93, 2.1), (1.88, 2.12)], (0, 0, z), seg=64, mat=LAPIS_I)
st.lathe([(1.95, 2.42), (2.2, 2.6), (2.3, 2.72), (2.3, 2.95), (2.2, 3.0), (.02, 3.0)], (0, 0, z), seg=64)
for q, h in ((2.1, .44), (1.94, .98), (1.94, 2.1), (2.31, 2.84)):
    sweep(go, (0, 0), 0, 360, [(q, z + h), (q + .06, z + h + .04), (q, z + h + .08)], 96, close=False)
for i in range(12):
    m = Matrix.Rotation(2 * math.pi * i / 12, 4, "Z") @ Matrix.Translation((0, -1.95, z + 1.56))
    star(go, m, .44 if i % 2 == 0 else .24, thick=.03)
go.lathe([(.5, 3.0), (.62, 3.1), (.36, 3.25), (.7, 3.42), (1.2, 3.62), (1.55, 3.95), (1.62, 4.0), (1.62, 4.08), (1.5, 4.08), (1.15, 3.78), (.3, 3.6), (.02, 3.58)], (0, 0, z), seg=72)
for i in range(16):
    a = 2 * math.pi * i / 16
    go.lathe([(.05, 0), (.075, .06), (.05, .13), (.004, .2)], (math.cos(a) * 1.57, math.sin(a) * 1.57, z + 4.05), seg=8)
MARKS = (42, 66, 90, 114)                                                     # columns to the left and right
for s in (-1, 1):
    for a in MARKS:
        t = math.radians(s * a)
        kit.column(st, math.sin(t) * 9.3, math.cos(t) * 9.3, 0, 7.4, .46, seg=60)
        x, y = math.sin(t) * 9.3, math.cos(t) * 9.3
        if a in (MARKS[0], MARKS[-1]):
            go.lathe([(q * .8, k * .8) for q, k in BOWL], (x, y, 8.5), seg=40)
        else:
            star(go, Matrix.Translation((x, y, 9.15)), .55, thick=.1)
    lo, hi = sorted((s * (MARKS[0] - 4), s * (MARKS[-1] + 4)))
    for prof, b in (([(8.5, 7.4), (10.1, 7.4), (10.1, 7.8), (8.5, 7.8)], st), ([(8.62, 7.8), (9.98, 7.8), (9.98, 8.25), (8.62, 8.25)], st),
                    ([(8.35, 8.25), (10.25, 8.25), (10.25, 8.5), (8.35, 8.5)], st), ([(8.43, 7.72), (8.51, 7.72), (8.51, 7.82), (8.43, 7.82)], go),
                    ([(8.28, 8.34), (8.36, 8.34), (8.36, 8.43), (8.28, 8.43)], go)):
        sweep(b, (0, 0), lo, hi, prof, 40)
    for a, b in zip(MARKS, MARKS[1:]):                                        # laurel swags
        pts = []
        for i in range(25):
            t = math.radians(s * (a + 2.6 + (b - a - 5.2) * i / 24))
            pts.append((math.sin(t) * 8.75, math.cos(t) * 8.5, 7.3 - 1.0 * math.sin(math.pi * i / 24)))
        laurel(go, pts, .34, (-math.sin(math.radians(s * (a + b) / 2)), -math.cos(math.radians(s * (a + b) / 2)), 0))
    cypress(st, s * 11.0, 3.4, -.4, 5.4)
    cypress(st, s * 10.6, 6.2, -.4, 6.8)
island(st, (0, 0, -.6), 12.8, 15, 120, 22)
finish("Altar", st, go)
for i, r in enumerate((1.95, 1.62, 1.3)):                                     # the centrepiece: three rings of an astrolabe
    b = Builder()
    hoop(b, r, .1, .07, 120)
    n = (12, 8, 6)[i]
    for k in range(n):
        m = Matrix.Rotation(2 * math.pi * k / n, 4, "Y") @ Matrix.Translation((0, -.05, r))
        star(b, m, .2 if k % 2 == 0 else .13, thick=.05)
        star(b, m @ Matrix.Translation((0, .1, 0)) @ Matrix.Rotation(math.pi, 4, "Z"), .2 if k % 2 == 0 else .13, thick=.05)
    golds[f"Ring{i + 1}"] = b.build(f"Ring{i + 1}", [GOLD])

# ── The harbour of the mortals: where players arrive ───────────────────────
st, go = begin()
for i in range(3):
    r = 7.0 - .7 * i
    st.lathe([(r, .4 * i - .6), (r, .4 * i + .34), (r - .05, .4 * (i + 1)), (.02, .4 * (i + 1))], (0, 0, 0), seg=72, smooth=False)
sweep(go, (0, 0), 0, 360, [(5.62, 1.05), (5.66, 1.1), (5.62, 1.16)], 96, close=False)
z, H, R = 1.2, 6.2, 4.3
for i in range(10):
    t = 2 * math.pi * (i + .5) / 10
    kit.column(st, math.sin(t) * R, -math.cos(t) * R, z, H, .44, seg=60)
z += H
st.lathe([(3.65, 0), (5.1, 0), (5.1, .5), (4.95, .5), (4.95, 1.0), (5.2, 1.08), (5.25, 1.4), (4.75, 1.45)], (0, 0, z), seg=72, smooth=False)
st.lathe([(4.75, 1.45), (4.6, 2.2), (4.2, 3.0), (3.5, 3.75), (2.6, 4.35), (1.6, 4.75), (1.0, 4.9)], (0, 0, z), seg=72)
st.lathe([(3.75, 0), (3.6, 1.2), (2.4, 3.6), (1.0, 4.4), (1.0, 4.9)], (0, 0, z), seg=48)
go.lathe([(.95, 4.86), (1.2, 4.92), (1.2, 5.12), (.95, 5.18)], (0, 0, z), seg=48)
for k in range(10):                                                           # gilded ribs
    t = 2 * math.pi * k / 10
    rib = [(4.8, 1.5), (4.64, 2.2), (4.24, 3.02), (3.54, 3.78), (2.63, 4.39), (1.62, 4.79), (1.05, 4.93)]
    go.tube([(math.sin(t) * q, -math.cos(t) * q, z + h) for q, h in rib], .055, seg=6)
    star(go, Matrix.Rotation(t, 4, "Z") @ Matrix.Translation((0, -5.0, z + .75)), .3, thick=.04)
sweep(go, (0, 0), 0, 360, [(5.24, z + 1.2), (5.31, z + 1.25), (5.24, z + 1.3)], 96, close=False)
brazier(st, go, 0, 0, 1.2, 1.9, 1.35)
for i in range(7):                                                            # the landing stage
    st.box(-1.9, 1.9, -8.0 - i * 1.3, -6.75 - i * 1.3, -.55 - .02, .02 + random.uniform(-.015, .015), bevel=.03)
for s in (-1, 1):
    a, b = sorted((s * 1.9, s * 2.25))
    st.box(a, b, -15.9, -6.4, -.6, .3, bevel=.05)
    go.box(a - .01, b + .01, -15.95, -6.4, .12, .17)
    for y in (-7.4, -15.4):
        st.box(s * 2.08 - .34, s * 2.08 + .34, y - .34, y + .34, -.5, 1.5, bevel=.05)
        go.lathe([(q * .5, k * .5) for q, k in BOWL], (s * 2.08, y, 1.5), seg=32)
    for x, y, h in ((6.6, 2.4, 5.2), (5.4, 4.6, 6.6), (7.2, -.6, 3.8)):
        cypress(st, s * x, y, -.3, h)
island(st, (0, 0, -.3), 8.8, 13, 100, 22)
finish("Harbour", st, go)

# ── The Library of the Muses, behind a gate of its own ─────────────────────
# The gate's own order goes on along a nave and round the domed hall; library_plan.py has the
# measures, and build_muses.py the inside.
st, go = begin()
wall, glass = plan.Shell(), plan.Shell()
cy, top = plan.CY, BASE + 15.6
for i in range(3):
    e = 1.8 - .6 * i
    st.box(-12.9 - e, 12.9 + e, 5.3, cy - 8, BASE * i / 3 - (1.6 if i == 0 else .02), BASE * (i + 1) / 3, bevel=.04)
    r = 15.7 + e
    st.lathe([(r, BASE * i / 3 - (1.6 if i == 0 else .02)), (r, BASE * (i + 1) / 3 - .06), (r - .05, BASE * (i + 1) / 3), (9, BASE * (i + 1) / 3)], (0, cy, 0), seg=96, smooth=False)
for s in (-1, 1):                                                             # the nave
    a, b = sorted((s * 10.9, s * 11.7))
    st.box(a, b, 2.5, cy - 7, BASE, top)
    st.box(*sorted((s * 11.6, s * 11.95)), 2.7, cy - 9, BASE, BASE + 1.3, bevel=.05)
    for y in (5.9, 11.1, 16.3, 21.5):
        kit.column(st, s * 12.0, y, BASE, 15.6, .8, seg=60)
    a, b = sorted((s * 10.8, s * 12.6))                                       # its entablature is the gate's
    st.box(a, b, 2.75, cy - 7, top, top + 1.0, bevel=.04)
    st.box(*sorted((s * 10.8, s * 12.55)), 2.75, cy - 7, top + 1.1, top + 2.5)
    st.box(*sorted((s * 10.8, s * 13.35)), 2.95, cy - 7, top + 2.8, top + 3.25, bevel=.06)
    go.box(*sorted((s * 12.58, s * 12.67)), 2.8, cy - 8, top + 1.0, top + 1.12)
    go.box(*sorted((s * 13.33, s * 13.41)), 3.0, cy - 8, top + 3.05, top + 3.17)
    for i in range(9):
        star(go, Matrix.Translation((s * 12.57, 4.4 + i * 2.35, top + 1.8)) @ Matrix.Rotation(s * math.pi / 2, 4, "Z"), .5 if i % 2 == 0 else .3, thick=.04)
z = top + 3.25
st.prism([(-12.95, z), (12.95, z), (0, z + 4.25)], 2.7, cy - 5)
for s in (-1, 1):                                                             # tiles on the roof
    ln, sl = math.hypot(4.4, 13.35), math.atan2(4.4, 13.35)
    place = Matrix.Translation((s * 13.35, 0, z)) @ Matrix.Rotation(s * sl, 4, "Y") @ (Matrix.Scale(-1, 4, (1, 0, 0)) if s > 0 else Matrix.Identity(4))
    vs = st.box(0, ln, 2.95, cy - 5, .08, .3)
    for i in range(11):
        vs = vs + st.box(.1, ln, 3.2 + i * 2.2, 3.42 + i * 2.2, .28, .46)
    kit.bmesh.ops.transform(st.bm, matrix=place, verts=vs)
SEEN = [a for a in range(-180, 180, 30) if abs(a) <= 120]                     # the round hall
for a in SEEN:
    put_at, look_ = plan.curved(a, plan.OUTER, False)
    half = math.radians(15) * plan.OUTER
    if a == plan.DESK:
        wall.face([put_at(-half, 0, 9.3), put_at(half, 0, 9.3), put_at(half, 0, top), put_at(-half, 0, top)], look_(0))
        continue
    hole = plan.GREAT_HOLE if a in plan.GREAT else plan.SMALL_HOLE
    plan.pierced(wall, put_at, half, BASE, top + .1, hole, look_, .5)
    plan.tracery(go, put_at, hole, .3)
    plan.pane(glass, put_at, hole, .42, look_(0))
    if a not in plan.GREAT:                                                   # an enamel panel under the small windows
        m = plan.bay(a)
        part, gilt = Builder(), Builder()
        part.box(-1.6, 1.6, plan.OUTER - .3, plan.OUTER + .06, 4.4, 11.4, mat=LAPIS_I)
        kit.border(-1.6, 1.6, 4.4, 11.4, .1, plan.OUTER - .2, plan.OUTER + .16, gilt)
        plan.put(st, part, m)
        for h, r in ((7.9, .8), (5.6, .34), (10.2, .34)):
            star(gilt, Matrix.Translation((0, plan.OUTER + .07, h)) @ Matrix.Rotation(math.pi, 4, "Z"), r, thick=.04)
        plan.put(go, gilt, m)
wall.weld()
for a in range(-165, 180, 30):
    if abs(a) <= 135:
        t = math.radians(a)
        kit.column(st, math.sin(t) * 14.6, cy + math.cos(t) * 14.6, BASE, 15.6, .8, seg=60)
sweep(st, (0, cy), -146, 146, [(plan.OUTER, BASE), (plan.OUTER + .3, BASE), (plan.OUTER + .3, BASE + 1.2), (plan.OUTER, BASE + 1.35)], 120, close=False)
st.lathe([(13.0, 0), (15.3, 0), (15.3, 1.0), (15.2, 1.02), (15.2, 2.5), (15.5, 2.55), (15.9, 2.8), (15.95, 3.25), (13.6, 3.3)], (0, cy, top), seg=96, smooth=False)
for q, h in ((15.32, 1.0), (15.97, 3.05)):
    sweep(go, (0, cy), 0, 360, [(q - .02, top + h), (q + .05, top + h + .06), (q - .02, top + h + .12)], 96, close=False)
z = top + 3.2
DOME = [(14.4, 0), (14.4, 1.0), (13.7, 1.05), (13.6, 1.9), (12.9, 1.95), (12.0, 3.6), (10.4, 5.3), (8.2, 6.9), (5.6, 8.0), (3.2, 8.6), (2.3, 8.7)]
st.lathe(DOME[:5], (0, cy, z), seg=96, smooth=False)
st.lathe(DOME[4:], (0, cy, z), seg=96)
for k in range(24):
    t = 2 * math.pi * k / 24
    if k % 2 == 0:
        go.tube([(math.sin(t) * (q + .06), cy + math.cos(t) * (q + .06), z + h + .06) for q, h in DOME[4:]], .11, seg=6)
    star(go, Matrix.Translation((0, cy, 0)) @ Matrix.Rotation(t, 4, "Z") @ Matrix.Translation((0, -15.23, top + 1.75)), .55 if k % 2 else .34, thick=.06)
st.lathe([(2.4, 8.5), (2.5, 9.0), (2.2, 9.2), (1.5, 9.55), (.7, 9.75), (.02, 9.8)], (0, cy, z), seg=48)   # a plain crown, nothing on top
sweep(go, (0, cy), 0, 360, [(2.44, z + 8.94), (2.58, z + 9.02), (2.4, z + 9.1)], 48, close=False)
# The chamber of the Scriptorium, with its window towards the great temple.
W2, V0, V1, SPRING = plan.ROOM
desk_bay = plan.bay(plan.DESK)
part, gilt = Builder(), Builder()
for i in range(3):
    e = 1.4 - .5 * i
    part.box(-W2 - .7 - e, W2 + .7 + e, 11, V1 + .7 + e, BASE * i / 3 - (1.6 if i == 0 else .02), BASE * (i + 1) / 3, bevel=.04)
for s in (-1, 1):
    part.box(*sorted((s * (W2 + .1), s * (W2 + .7))), 12.5, V1 + .1, BASE, SPRING + 2.4)
    for v in (V1 + .15,):
        part.box(*sorted((s * (W2 - .55), s * (W2 + .85))), v - .5, v + .75, BASE, SPRING + 2.4, bevel=.05)
part.box(-W2 - 1.0, W2 + 1.0, 12.5, V1 + 1.0, SPRING + 2.4, SPRING + 3.0, bevel=.06)
gilt.box(-W2 - 1.05, W2 + 1.05, 12.5, V1 + 1.06, SPRING + 2.62, SPRING + 2.74)
part.prism([(-W2 - 1.0, SPRING + 3.0), (W2 + 1.0, SPRING + 3.0), (0, SPRING + 5.2)], 11.5, V1 + 1.0)
palmette(gilt, 0, V1 + .8, SPRING + 5.1, 1.2)
plan.put(st, part, desk_bay)
plan.put(go, gilt, desk_bay)


def end_wall(u, d, h):
    return desk_bay @ Vector((u, V1 + .7 - d, h))


outwards = desk_bay.to_3x3() @ Vector((0, 1, 0))
plan.pierced(wall, end_wall, W2 + .2, BASE, SPRING + 2.45, plan.ROOM_HOLE, lambda u: outwards, .35)
plan.tracery(go, end_wall, plan.ROOM_HOLE, .25)
plan.pane(glass, end_wall, plan.ROOM_HOLE, .3, outwards)
for s, x, y, h in ((-1, 15.4, 8.0, 8.6), (1, 15.4, 8.0, 8.6), (1, 16.4, 13.0, 10.4), (-1, 16.2, 12.6, 7.4), (1, 17.0, 20.0, 8.0), (1, 14, 49.5, 9.5), (-1, 12, 50.5, 8.2)):
    cypress(st, s * x, y, -.3, h)
island(st, (0, 27, -.5), 21, 30, 140, 26, ysquash=1.42)
stone_ = st.build("Vault", STONES)
walls_ = wall.build_as_is("VaultWall", STONES)
bpy.ops.object.select_all(action="DESELECT")
walls_.select_set(True)
stone_.select_set(True)
bpy.context.view_layer.objects.active = stone_
bpy.ops.object.join()
stones["Vault"], golds["Vault"] = stone_, go.build("VaultGold", [GOLD])
golds["Glass"] = glass.build_as_is("VaultGlass", [kit.GLOW])

# ── The rock under the sanctuary's forecourt: only seen from down here ─────
st, go = begin()
island(st, (0, 0, 0), 17.5, 24, 150, 28, ysquash=1.52)
F, SIDE, TOPF = -22.0, 14.5, 4.7            # its front, its sides and its floor, as in build_sanctuary.py
kit.meander(-SIDE + .7, SIDE - .7, F, 3.0, .95)
for s in (-1, 1):
    key = Builder()
    kit.gold = key
    kit.meander(-22.0 + .8, -.8 + 1.0, -SIDE, 3.0, .95)
    turned = key.build("tmp", [GOLD])
    # Turned to face left or right; it runs from the front to the first terrace on both sides.
    turned.data.transform(Matrix.Translation((0, -21 if s < 0 else 0, 0)) @ Matrix.Rotation(s * math.pi / 2, 4, "Z"))
    go.bm.from_mesh(turned.data)
    bpy.data.objects.remove(turned)
    a, b = sorted((s * (SIDE - .1), s * (SIDE + .35)))                        # coping and plinth along the sides
    st.box(a, b, F - .35, 0, TOPF - .32, TOPF + .1, bevel=.05)
    st.box(a, b, F - .35, 0, -.6, 1.3, bevel=.06)
    go.box(*sorted((s * (SIDE + .3), s * (SIDE + .4))), F - .4, 0, TOPF - .2, TOPF - .1)
    st.box(s * 13.4 - 1.05, s * 13.4 + 1.05, F + .1, F + 2.2, TOPF, TOPF + .5, bevel=.05)
    brazier(st, go, s * 13.4, F + 1.15, TOPF + .5, 2.0, 1.0)
st.box(-SIDE - .35, SIDE + .35, F - .35, F + .1, TOPF - .32, TOPF + .1, bevel=.05)
st.box(-SIDE - .35, SIDE + .35, F - .35, F + .1, -.6, 1.3, bevel=.06)
go.box(-SIDE - .4, SIDE + .4, F - .4, F - .3, TOPF - .2, TOPF - .1)
st.lathe([(5.2, TOPF), (5.2, TOPF + .06), (.02, TOPF + .06)], (0, -7.5, 0), seg=96, smooth=False)
for r in (5.0, 3.1):
    sweep(go, (0, -7.5), 0, 360, [(r, TOPF + .065), (r + .08, TOPF + .09), (r + .16, TOPF + .065)], 96, close=False)
for i in range(16):
    a, ln_ = 2 * math.pi * i / 16, 4.8 if i % 2 == 0 else 2.9
    c, s = math.cos(a), math.sin(a)
    go.bm.faces.new([go.bm.verts.new((c * p - s * q, s * p + c * q - 7.5, TOPF + .08)) for p, q in ((.3, 0), (1.2, .26), (ln_, 0), (1.2, -.26))])
finish("Foot", st, go)

print("TRIS", {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in scene.objects})

# ── Light: each piece alone, far from the others ───────────────────────────
SPOT = {"Gate": 0, "Altar": 300, "Harbour": 600, "Vault": 900}
LOOKS = {**SPOT, "Foot": 1300}
stones["Foot"].location.x = golds["Foot"].location.x = 1300
golds["Glass"].location.x = 900
golds["Glass"].hide_render = True
for name, x in SPOT.items():
    stones[name].location.x = golds[name].location.x = x
for leaf_, x in zip(leaves, (-HALF, HALF)):
    leaf_.location = (x, .5, BASE)
for i in range(3):
    golds[f"Ring{i + 1}"].location = (300, 0, 6.9)
MOONLIGHT, FIRE = (.64, .78, 1.0), (1.0, .58, .22)
sun((-.7, -.85, .8), 2.4, MOONLIGHT, 4)
sun((.3, 1.0, .6), 1.3, (.60, .70, 1.0), 6)
for s in (-1, 1):                                                             # the gate
    area((s * 7.6, -8.6, 5.0), (s * 5, 0, 7), (2, 2), 420, FIRE)
    for x in (6.75, 10.7):
        area((s * x, -5.0, BASE + .3), (s * x, -1.5, 15), (2.4, 1.2), 300, FIRE)
    area((s * 16.2, -2.6, BASE + .3), (s * 16.2, .4, 9), (5, 1), 190, FIRE)
    area((s * 16.2, .4, BASE + 13), (s * 12, 0, 17), (1.6, 1.6), 260, FIRE)
area((0, -1.6, BASE + .4), (0, 0, 13), (6, 1), 200, FIRE)
area((0, -7.5, 19), (0, -3, 23), (12, 1), 420, FIRE)
area((300, 0, 7.0), (300, 0, 0), (2.6, 2.6), 520, (1.0, .74, .42))            # the altar, lit by its star
area((300, -6, 4.0), (300, 0, 3.0), (5, 1), 160, FIRE)
for s in (-1, 1):
    for a in MARKS:
        t = math.radians(s * a)
        area((300 + math.sin(t) * 7.6, math.cos(t) * 7.6, .3), (300 + math.sin(t) * 9.2, math.cos(t) * 9.2, 7), (1.2, .5), 110, FIRE)
for s in (-1, 1):                                                             # the forecourt
    area((1300 + s * 13.4, F - .6, 8.4), (1300 + s * 9, F, 1), (1.6, 1.6), 260, FIRE)
BLUE = (.30, .62, 1.0)
area((600, 0, 5.2), (600, 0, 0), (2, 2), 700, BLUE)                           # the harbour, under its blue flame
area((600, 0, 5.4), (600, 0, 12), (2, 2), 620, BLUE)
for s in (-1, 1):
    area((600 + s * 5, -6, 1.3), (600 + s * 2, 0, 7), (3, .8), 240, (.55, .7, 1.0))
for a in range(-120, 121, 30):                                                # the library
    t = math.radians(a)
    area((900 + math.sin(t) * 17.6, cy + math.cos(t) * 17.6, BASE + .5), (900 + math.sin(t) * 14, cy + math.cos(t) * 14, 14), (4, 1), 560, (1.0, .55, .34))
for s in (-1, 1):
    for y in (8.5, 13.7, 18.9):
        area((900 + s * 14.6, y, BASE + .5), (900 + s * 11.7, y, 14), (1, 3), 380, (1.0, .55, .34))
    area((900 + s * 9, cy - 12, 27), (900, cy, 24), (5, 2), 520, (.80, .52, 1.0))
area((900, cy + 13, 29), (900, cy, 24), (5, 2), 420, (.62, .60, 1.0))


def look(folder):
    shiny, dark = material("GoldLook", (.9, .62, .22), metallic=1.0, rough=.35), material("EnamelLook", (.02, .025, .11), rough=.25)
    for o in (*golds.values(), *leaves):
        o.data.materials[0] = shiny
    for o in leaves:
        o.data.materials[1] = dark
    golds["Ring2"].rotation_euler, golds["Ring3"].rotation_euler = (.6, .3, .9), (1.2, 0, -.7)
    scene.cycles.samples, scene.cycles.use_denoising = 40, True
    scene.render.resolution_x, scene.render.resolution_y = 1200, 760
    cam = bpy.data.cameras.new("cam")
    ob = bpy.data.objects.new("cam", cam)
    scene.collection.objects.link(ob)
    scene.camera = ob
    cam.sensor_width = 36
    for name, at, to, lens in (("gate", (-4, -40, 8), (0, 0, 11.5), 32), ("door", (-3, -15, 7), (0, 0, 7.5), 30), ("altar", (0, -24, 6.5), (0, 0, 4.6), 36),
                               ("harbour", (-14, -30, 12), (0, -2, 4.5), 38), ("vault", (-22, -62, 24), (0, 10, 12), 34), ("vaultrear", (48, 84, 40), (0, 26, 10), 36), ("vaultside", (-66, 26, 26), (0, 26, 10), 36), ("foot", (-40, -60, 24), (0, -8, 1), 36)):
        x = LOOKS.get(name.capitalize(), 0)
        if ONLY and not name.startswith(ONLY.lower()):
            continue
        ob.location = (at[0] + x, at[1], at[2])
        ob.rotation_euler = (Vector((to[0] + x, *to[1:])) - ob.location).to_track_quat("-Z", "Y").to_euler()
        cam.lens = lens
        if name.startswith("vault"):
            ob.location.x, x = at[0] + 900, 900
            ob.rotation_euler = (Vector((to[0] + x, *to[1:])) - ob.location).to_track_quat("-Z", "Y").to_euler()
        if name == "vault":
            for o in (stones["Gate"], golds["Gate"], *leaves):
                twin = o.copy()
                twin.location.x += 900
                scene.collection.objects.link(twin)
        scene.render.filepath = os.path.join(folder, f"gw-{name}.png")
        bpy.ops.render.render(write_still=True)


if "--look" in ARGS:
    look(ARGS[ARGS.index("--look") + 1])
    sys.exit()

for i in range(3):
    golds[f"Ring{i + 1}"].hide_render = True
for name, size in (("Gate", 4096), ("Altar", 2048), ("Harbour", 1024), ("Vault", 2048), ("Foot", 2048)):
    unwrap(stones[name], .0006 if size > 2000 else .0015)
    if ONLY and name != ONLY:
        continue
    bake(stones[name], size // 2 if FAST else size, f"{name.lower()}-light.webp")
for o in (*stones.values(), *golds.values(), *leaves):
    o.location = (0, 0, 0)
export("gateway.glb", [*stones.values(), *golds.values(), *leaves])
