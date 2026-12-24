"""Builds the Temple of Dionysus, the celestial amphitheatre of the question screen.

Run from the repo root (add --fast for a quick low-quality bake):
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b --factory-startup \
      -P art/olympus/build_theatre.py -- [--fast] [--look folder] [--save scene.blend]

--look only renders two pictures (the view from the entrance and the question view).

Writes into public/olympus/:
  theatre.glb         geometry (Draco), nodes: Stage, Cavea, TheatreGold, Vines, Grapes
  stage-light.webp    baked light for Stage (the facade and its wings)
  cavea-light.webp    baked light for Cavea (the seats and the orchestra)

The front of the facade is the plane y = 0. The page's text and the video lie exactly on it:
50 page units (1/1600 of the screen width) are 1 unit here, see `px` and `py` below, and
components/olympus3d/layout.ts and components/host/TvTemple.module.css. Change them together.
"""
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import (  # noqa: E402
    AMETHYST, ARGS, FAST, GOLD, LAPIS, LAPIS_I, LEAF, MARBLE, ROCK, WINE, WINE_I, Builder, area, bake,
    border, column, cypress, export, gold, grapes, inlay, material, meander, palmette, scene, stone, sun,
    star, unwrap, vine, vines,
)

random.seed(12)
cavea = Builder()


def px(x):
    """Page units from the left of the 1600 x 900 screen, to x."""
    return (x - 800) / 50


def py(y):
    """Page units from the top of the screen, to height."""
    return 9 + (450 - y) / 50


FLOOR = 5.6                          # height of the stage
OPEN = (px(370), px(1230), py(570), py(102))
FRIEZE = (px(330), px(1270), py(82), py(14))
LIFT = .96                           # room for a picture of nearly 16:9: all above it is this much higher
STELES = [(px(40), px(262), py(600), py(150)), (px(1338), px(1560), py(600), py(150))]
ANSWERS = [(px(a), px(b), py(d), py(c)) for c, d in ((636, 728), (744, 836)) for a, b in ((130, 790), (810, 1470))]


def sweep(b, center, a0, a1, profile, steps, mat=0, close=True):
    """Moves a (radius, height) outline around `center`; angle 0 points away from the stage."""
    rings = []
    for i in range(steps + 1):
        a = math.radians(a0 + (a1 - a0) * i / steps)
        rings.append([b.bm.verts.new((center[0] + math.sin(a) * r, center[1] - math.cos(a) * r, z)) for r, z in profile])
    n = len(profile)
    for p, q in zip(rings, rings[1:]):
        for j in range(n if close else n - 1):
            b.bm.faces.new((p[j], p[(j + 1) % n], q[(j + 1) % n], q[j])).material_index = mat
    if close:
        b.bm.faces.new(rings[0]).material_index = mat
        b.bm.faces.new(rings[-1]).material_index = mat


# ── Stage front: the wall that carries the four answers ────────────────────
WALL = 27.0
stone.box(-WALL, WALL, .12, 3.0, -1.0, FLOOR - .1)
stone.box(-WALL, WALL, -.28, .3, -1.0, .55, bevel=.05)
stone.box(-WALL, WALL, -.12, .3, .55, .8, bevel=.04)
stone.box(-WALL, WALL, -.30, 3.0, FLOOR - .2, FLOOR + .06, bevel=.05)
stone.box(-WALL, WALL, -.14, .3, FLOOR - .32, FLOOR - .2, bevel=.03)
gold.box(-WALL, WALL, -.34, -.26, FLOOR - .1, FLOOR - .02)
for r in ANSWERS:
    inlay(r)
for a, b in ((-70, 72), (1528, 1670)):        # dark behind the corner flames, so they show
    inlay((px(a), px(b), py(836), py(636)))
for x in (px(100), 0, px(1500)):     # pilasters between and beside the answers
    w = .1 if x == 0 else .3
    stone.box(x - w, x + w, -.05, .2, .8, FLOOR - .32, bevel=.03)
for sx in (-1, 1):                   # beyond the screen of a 16:9 television
    for i in range(3):
        x = sx * (16.6 + i * 3.9)
        stone.box(x - .35, x + .35, -.1, .2, .8, FLOOR - .32, bevel=.04)
        if i < 2:
            a, b = sorted((x + sx * .7, x + sx * 3.2))
            meander(a, b, .12, 2.6, .9)
meander(-14.2, 14.2, -.12, .60, .16, thick=.02)

# ── Stage floor, wide enough to carry the wings ────────────────────────────
stone.box(-WALL, WALL, 3.0, 26.0, FLOOR - 1.0, FLOOR)
for i in range(3):                   # steps up to the facade
    stone.box(-10.9 + i * .2, 10.9 - i * .2, .1 + i * .12, 3.0, FLOOR, FLOOR + .16 * (i + 1), bevel=.03)

# ── The monumental frame ───────────────────────────────────────────────────
x0, x1, z0, z1 = OPEN
BASE = FLOOR + .3
stone.box(-10.5, x0 - .02, .5, 2.6, BASE, 15.2 + LIFT)            # walls left and right of the opening
stone.box(x1 + .02, 10.5, .5, 2.6, BASE, 15.2 + LIFT)
stone.box(x0 - .1, x1 + .1, .02, 2.6, BASE, z0 - .3, bevel=.03)
stone.box(x0 - .55, x1 + .55, -.22, 1.2, z0 - .5, z0 - .26, bevel=.05)      # sill
stone.box(-8.9, 8.9, 1.2, 1.4, z0, z1, mat=LAPIS_I)         # behind the picture
border(x0, x1, z0, z1, .12, -.22, .5, gold, bevel=.03)      # three steps of moulding
border(x0 - .12, x1 + .12, z0 - .12, z1 + .12, .16, -.10, .6, stone, bevel=.04)
border(x0 - .28, x1 + .28, z0 - .28, z1 + .28, .05, -.13, .5, gold)
COL_X = 9.78
for sx in (-1, 1):
    column(stone, sx * COL_X, .85, BASE, 15.2 + LIFT - BASE, .62)
    # The vine climbs the column in a spiral, thicker at the foot.
    for turn, bunches in ((0, (.159, .383, .606, .829)), (1, (.273, .497, .72))):
        spiral = []
        for i in range(170):
            t = i / 169
            a = sx * (t * 4.5 + turn / 2) * 2 * math.pi - math.pi / 2 - sx * 1.1
            r = .72 - .10 * t
            spiral.append((sx * COL_X + math.cos(a) * r, .85 + math.sin(a) * r, BASE + .8 + t * (7.5 + LIFT)))
        vine(spiral, .06, .30, .56, lambda p, c=sx * COL_X: (p.x - c, p.y - .85, 0), bunches)

# Entablature with the question carved into its frieze
stone.box(-10.9, 10.9, -.06, 2.8, 15.2 + LIFT, 15.36 + LIFT, bevel=.03)
stone.box(-10.7, 10.7, .12, 2.8, 15.3 + LIFT, 16.95 + LIFT)
inlay(FRIEZE)
stone.box(-10.95, 10.95, -.18, 2.9, 16.9 + LIFT, 17.1 + LIFT, bevel=.04)
n = 54
for i in range(n):
    x = -10.8 + 21.6 * (i + .5) / n
    stone.box(x - .12, x + .12, -.34, .2, 17.1 + LIFT, 17.32 + LIFT)
stone.box(-11.3, 11.3, -.62, 3.1, 17.32 + LIFT, 17.62 + LIFT, bevel=.05)
gold.box(-11.34, 11.34, -.67, -.58, 17.5 + LIFT, 17.6 + LIFT)
for sx in (-1, 1):                   # suns at both ends of the frieze
    cx = sx * 10.05
    for r0, r1 in ((.42, .36), (.24, .02)):
        ring = gold.lathe([(r0, 0), (r0, .1), (r1, .16)], (0, 0, 0), seg=28)
        bmesh.ops.transform(gold.bm, matrix=Matrix.Translation((cx, .14, 16.1 + LIFT)) @ Matrix.Rotation(math.pi / 2, 4, "X"), verts=[v for r in ring for v in r])

    for r, turned in ((.35, math.pi / 8), (.37, 0)):          # rays: eight long ones over eight short
        star(gold, Matrix.Translation((cx, -.02, 16.1 + LIFT)) @ Matrix.Rotation(turned, 4, "Y"), r, points=8, inner=.5 if turned else .3, thick=.03)

# Attic: the roof Dionysus dances on
stone.box(-10.4, 10.4, .0, 2.8, 17.6 + LIFT, 19.0 + LIFT)
stone.box(-10.7, 10.7, -.22, 3.0, 19.0 + LIFT, 19.24 + LIFT, bevel=.04)
gold.box(-10.74, 10.74, -.26, -.18, 19.08 + LIFT, 19.17 + LIFT)
# High enough, with bunches short enough, to hang clear of the cornice (its top is at 17.62 + LIFT).
garland = [(-9.7 + 19.4 * i / 180, -.12, 18.68 + LIFT - .24 * abs(math.sin(i / 180 * math.pi * 6)) + .1) for i in range(181)]
vine(garland, .06, .27, .58, lambda p: (0, -1, .15), (.083, .25, .417, .583, .75, .917), ripe=1.0)
for sx in (-1, 1):
    palmette(gold, sx * 10.2, .3, 19.24 + LIFT, 1.25)
    for x in (8.2,):                 # braziers on the roof
        stone.box(sx * x - .7, sx * x + .7, .7, 2.1, 19.24 + LIFT, 19.9 + LIFT, bevel=.04)
        gold.lathe([(.3, 0), (.16, .12), (.42, .24), (.72, .45), (.86, .68), (.86, .73), (.76, .72), (.5, .5), (.02, .44)], (sx * x, 1.4, 19.9 + LIFT), seg=40)

# ── Two steles: who has answered, and the time left ────────────────────────
for k, (a, b, c, d) in enumerate(STELES):
    mid = (a + b) / 2
    stone.box(a - .28, b + .28, .1, .9, FLOOR, d + .35, bevel=.04)
    stone.box(a - .42, b + .42, -.12, 1.0, FLOOR, FLOOR + .22, bevel=.04)
    stone.box(a - .42, b + .42, -.14, 1.0, d + .28, d + .5, bevel=.04)
    gold.box(a - .44, b + .44, -.18, -.1, d + .40, d + .47)
    inlay((a, b, c, d))
    palmette(gold, mid, .35, d + .5, .95)
    for sx in (-1, 1):
        w = (b - a) / 2
        top = [(mid + sx * (.55 + (w - .35) * i / 40), -.14, d + .62 + .14 * math.sin(i / 40 * 9)) for i in range(41)]
        vine(top, .04, .22, .46, lambda p: (0, -1, .4), (.55, .95), hang=.3)      # in front of the ledge

# ── Wings: a curved colonnade with violet drapery between its columns ──────
CX = (0, -6.0)
R, H = 27.0, 8.6
marks = [22 + 11.2 * i for i in range(6)]
for sx in (-1, 1):
    spots = []
    for a in marks:
        t = math.radians(a)
        p = (sx * math.sin(t) * R, CX[1] + math.cos(t) * R)
        spots.append(p)
        column(stone, p[0], p[1], FLOOR, H, .56, seg=40, trim=a < 70)
    lo, hi = sorted((180 - sx * (marks[0] - 3), 180 - sx * (marks[-1] + 3)))
    for prof, b in (([(R - 2.6, -2.5), (R + 1.9, -2.5), (R + 1.9, FLOOR), (R - 2.6, FLOOR)], stone),       # terrace under the columns
                    ([(R - 2.8, FLOOR - .25), (R + 2.1, FLOOR - .25), (R + 2.1, FLOOR + .05), (R - 2.8, FLOOR + .05)], stone),
                    ([(R - .75, FLOOR + H), (R + .75, FLOOR + H), (R + .75, FLOOR + H + 1.3), (R - .75, FLOOR + H + 1.3)], stone),
                    ([(R - 1.1, FLOOR + H + 1.3), (R + 1.1, FLOOR + H + 1.3), (R + 1.1, FLOOR + H + 1.62), (R - 1.1, FLOOR + H + 1.62)], stone),
                    ([(R - .84, FLOOR + H + .5), (R - .74, FLOOR + H + .5), (R - .74, FLOOR + H + .62), (R - .84, FLOOR + H + .62)], gold)):
        sweep(b, CX, lo, hi, prof, 48)
    for (ax, ay), (bx, by) in zip(spots[:-1], spots[1:]):   # cloth gathered to one side
        A, B = Vector((ax, ay, 0)), Vector((bx, by, 0))
        along, inward = (B - A).normalized(), Vector((-ax, CX[1] - ay, 0)).normalized()
        A, span = A + along * .5, (B - A).length - 1.0
        cols, rows, drop = 56, 26, H - .5
        grid = []
        for j in range(rows + 1):
            v = j / rows
            gather = 1 - .74 * math.sin(math.pi * min(1, v / .62) / 2) ** 1.6 + .30 * max(0, v - .62) / .38
            row = []
            for i in range(cols + 1):
                u = i / cols
                fold = math.sin(u * 30) * (.10 + .10 * v) + math.sin(u * 13 + v * 2) * .08
                sag = .9 * math.sin(math.pi * u) * max(0, .25 - v) * 2
                row.append(stone.bm.verts.new(A + along * span * u * gather + inward * fold + Vector((0, 0, FLOOR + H - .1 - drop * v - sag))))
            grid.append(row)
        for p, q in zip(grid, grid[1:]):
            for i in range(cols):
                f = stone.bm.faces.new((p[i], p[i + 1], q[i + 1], q[i]))
                f.material_index, f.smooth = WINE_I, True
for sx in (-1, 1):
    for x, y, h in ((13.4, 9.0, 6.2), (20.5, 16.5, 8.4), (24.5, 12.0, 7.0)):
        cypress(stone, sx * x, y, FLOOR - .1, h)

# ── Cavea: marble seats around a round orchestra ───────────────────────────
OC = (0, -22.0)
R0, ROWS, DEEP, RISE = 17.0, 14, 2.1, .95
seat = []
for k in range(ROWS):
    r, z = R0 + DEEP * k, RISE * k
    seat += [(r + .14, z), (r + .14, z + RISE - .2), (r, z + RISE - .16), (r, z + RISE), (r + 1.3, z + RISE), (r + 1.34, z + RISE - .08)]
top = R0 + DEEP * ROWS
seat += [(top, RISE * ROWS), (top, RISE * ROWS + 1.5), (top + 1.2, RISE * ROWS + 1.5), (top + 1.2, -1.5), (R0 + .14, -1.5)]
sweep(cavea, OC, -98, 98, seat, 120)
for a in (-66, -33, 0, 33, 66):       # stairs between the blocks of seats
    w = 1.9 if a == 0 else .9
    rot = Matrix.Translation((*OC, 0)) @ Matrix.Rotation(math.radians(a), 4, "Z")
    for k in range(ROWS * 2):
        r, z = R0 + DEEP / 2 * k - .5, RISE / 2 * (k + 1)
        vs = cavea.box(-w, w, -r - DEEP / 2 - .3, -r, z - .8, z + .03, bevel=.03)
        bmesh.ops.transform(cavea.bm, matrix=rot, verts=vs)
    for s in (-1, 1):
        vs = gold.box(s * (w + .12) - .05, s * (w + .12) + .05, -R0 + .03, -R0 - .1, 0, RISE - .16)
        bmesh.ops.transform(gold.bm, matrix=rot, verts=vs)
for k in range(1, ROWS, 3):           # a thin gilded edge on some rows
    r, z = R0 + DEEP * k, RISE * (k + 1)
    sweep(gold, OC, -97.5, 97.5, [(r - .03, z - .1), (r + .02, z - .1), (r + .02, z - .05), (r - .03, z - .05)], 120)

# Orchestra: paving in rings, with a gilded sun
for i in range(7):
    a, b = 2.6 + 2.05 * i, 2.6 + 2.05 * (i + 1) - .04
    m = 14 + i * 6
    for j in range(m):
        lift = random.uniform(-.012, .012)
        a0, a1 = 360 * j / m + i * 7, 360 * (j + 1) / m + i * 7 - 1.9 / b
        sweep(cavea, OC, a0, a1, [(a, -.3), (b, -.3), (b, lift), (a, lift)], max(2, 36 // m + 1))
cavea.lathe([(2.55, -.3), (2.55, 0), (.01, 0)], (*OC, 0), seg=48, smooth=False)
cavea.box(-18, 18, -9, .2, -1.0, -.05)
for r in (2.62, 8.75, 16.9):
    sweep(gold, OC, 0, 360, [(r, .01), (r + .07, .02), (r + .14, .01)], 128, close=False)
for i in range(24):
    a = i * 2 * math.pi / 24
    c, s = math.cos(a), math.sin(a)
    ln = 7.6 if i % 2 else 5.6
    vs = [gold.bm.verts.new((OC[0] + c * p - s * q, OC[1] + s * p + c * q, .035)) for p, q in ((2.9, 0), (3.7, .2), (ln, 0), (3.7, -.2))]
    gold.bm.faces.new(vs)

# Braziers: in front of the facade, and where the seats end. Same shape as in the lobby.
SEAT_END = [(OC[0] + s * math.sin(math.radians(98)) * 19.2, OC[1] - math.cos(math.radians(98)) * 19.2 + 1.9) for s in (-1, 1)]
for x, y in [(-12.93, -3.0), (12.93, -3.0), *SEAT_END]:
    cavea.box(x - .86, x + .86, y - .86, y + .86, 0, .22, bevel=.03)
    cavea.box(x - .72, x + .72, y - .72, y + .72, .22, .4, bevel=.03)
    cavea.lathe([(.66, .4), (.68, .47), (.6, .55), (.54, .62), (.5, 1.5), (.52, 1.56)], (x, y, 0), seg=64, flutes=16, depth=.07)
    cavea.lathe([(.56, 1.55), (.66, 1.68), (.7, 1.74)], (x, y, 0), seg=40)
    cavea.box(x - .74, x + .74, y - .74, y + .74, 1.74, 1.9, bevel=.03)
    gold.lathe([(.55, .53), (.6, .56), (.6, .62), (.54, .65)], (x, y, 0), seg=48)
    gold.lathe([(.3, 1.9), (.32, 1.95), (.16, 2.02), (.16, 2.08), (.42, 2.16), (.68, 2.32), (.82, 2.52), (.9, 2.55), (.9, 2.6), (.82, 2.61), (.74, 2.52), (.5, 2.36), (.02, 2.3)], (x, y, 0), seg=48)

stage = stone.build("Stage", [MARBLE, ROCK, LEAF, LAPIS, WINE])
seats = cavea.build("Cavea", [MARBLE])


def face_inward(ob):
    """Cloth is a single sheet, lit on one side only: that must be the side we see."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    sheets = {}
    for f in bm.faces:
        if f.material_index == WINE_I:
            c = f.calc_center_median()
            t = math.degrees(math.atan2(abs(c.x), c.y - CX[1]))
            sheets.setdefault((c.x > 0, int((t - marks[0]) // 11.2)), []).append(f)
    for faces in sheets.values():
        facing = sum(f.normal.dot(Vector((*CX, 0)) - Vector((*f.calc_center_median().xy, 0))) * f.calc_area() for f in faces)
        if facing < 0:
            bmesh.ops.reverse_faces(bm, faces=faces)
    print("SHEETS", len(sheets))
    bm.to_mesh(ob.data)
    bm.free()


face_inward(stage)
goldo = gold.build("TheatreGold", [GOLD])
vineo = vines.build("Vines", [GOLD])
grapeo = grapes.build("Grapes", [AMETHYST])
print("TRIS", {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in scene.objects})

# ── Light ──────────────────────────────────────────────────────────────────
MOONLIGHT, VIOLET, FIRE = (.66, .79, 1.0), (.62, .28, 1.0), (1.0, .55, .2)
sun((-.62, -.95, .95), 2.1, MOONLIGHT, 4)
sun((.3, 1.0, .55), 1.3, (.62, .60, 1.0), 6)
for sx in (-1, 1):
    area((sx * COL_X, -1.3, FLOOR + .5), (sx * COL_X, .6, 13), (1.6, .5), 330, FIRE)     # up the columns
    area((sx * 13, -1.2, FLOOR + .4), (sx * 13, .5, 12), (3.2, .4), 170, FIRE)            # up the steles
    area((sx * 12.93, -3.0, 4.6), (sx * 14, 0, 4.5), (2.6, 2.6), 190, FIRE)               # corner flames
    area((SEAT_END[0][0] * -sx, SEAT_END[0][1], 4.5), (0, -22, 0), (2, 2), 700, FIRE)
    for a in marks[:-1]:              # violet light along the wings
        t = math.radians(a + 5.6)
        p = (sx * math.sin(t) * (R - 3.4), CX[1] + math.cos(t) * (R - 3.4))
        q = (sx * math.sin(t) * R, CX[1] + math.cos(t) * R)
        area((*p, FLOOR + .4), (*q, FLOOR + 6.5), (3.6, .8), 520, VIOLET)
area((0, -2.2, 17.4 + LIFT), (0, .4, 16.2 + LIFT), (17, .4), 190, FIRE)                                 # the frieze
area((0, -.6, 10.8 + LIFT / 2), (0, -22, 2), (16, 8), 900, (.62, .52, 1.0))                          # glow of the picture


def look(folder):
    """Two quick pictures, to judge the model without the game."""
    gold_light = material("GoldLook", (.9, .62, .22), metallic=1.0, rough=.35)
    goldo.data.materials[0] = vineo.data.materials[0] = gold_light
    scene.cycles.samples = 48
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 1280, 720
    cam = bpy.data.cameras.new("cam")
    ob = bpy.data.objects.new("cam", cam)
    scene.collection.objects.link(ob)
    scene.camera = ob
    cam.sensor_width = 36
    cam.lens = 36 / (2 * 16 / 27.7)
    ob.rotation_euler = (math.pi / 2, 0, 0)
    for name, (x, y, z), aim in (("entrance", (4, -66, 19), 10.5), ("question", (0, -27.7, 8.4), 9.0)):
        ob.location = (x, y, z)
        half = 16 * -y / 27.7
        cam.shift_x, cam.shift_y = -x / (2 * half), (aim - z) / (2 * half)
        scene.render.filepath = os.path.join(folder, name + ".png")
        bpy.ops.render.render(write_still=True)


if "--look" in ARGS:
    look(ARGS[ARGS.index("--look") + 1])
    sys.exit()

unwrap(stage, 0.0004)
unwrap(seats, 0.0006)
bake(stage, 2048 if FAST else 4096, "stage-light.webp")
bake(seats, 1024 if FAST else 2048, "cavea-light.webp")
if "--save" in ARGS:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(ARGS[ARGS.index("--save") + 1]))
export("theatre.glb", (stage, seats, goldo, vineo, grapeo))
