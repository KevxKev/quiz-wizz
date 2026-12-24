"""Builds the Hall of Champions: the marble summit where the game's results are celebrated.

Run from the repo root (add --fast for a quick low-quality bake):
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b --factory-startup \
      -P art/olympus/build_hall.py -- [--fast] [--look folder]

--look only renders three pictures (from afar, the results, the champion).

Writes into public/olympus/:
  hall.glb            nodes Hall, First, Second, Third, Stele (stone, each with baked light),
                      HallGold, FirstGold, SecondGold, ThirdGold, SteleGold, Halo, Orbit (gold)
  hall-light.webp     baked light for Hall; hall-first, -second, -third, -stele the same

The three blocks and the stele (used twice) rise out of the floor in the game, so each is a node
of its own. Their fronts are the plane y = 0, on which the page writes: 50 page units are 1 unit,
as in build_theatre.py. HALL in components/olympus3d/layout.ts and TvHall.module.css repeat
these numbers; change them together. Halo and Orbit are built around their own centre.
"""
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
from kit import (  # noqa: E402
    ARGS, FAST, GOLD, LAPIS, LAPIS_I, LEAF, MARBLE, ROCK, WINE, Builder, area, bake, border, cypress, export,
    hoop, laurel, material, palmette, rock, scene, star, sun, sweep, unwrap,
)

random.seed(21)
STONES = [MARBLE, ROCK, LEAF, LAPIS, WINE]


def px(x):
    return (x - 800) / 50


def py(y):
    return 9 + (450 - y) / 50


FLOOR = py(800)
# centre, half width, top of each block; the text panel lies inside
BLOCKS = {"First": (0, 2.6, py(490)), "Second": (-4.86, 2.24, py(560)), "Third": (4.86, 2.24, py(600))}
STELE = (px(44), px(404), py(776), py(186))       # its text panel; the right one is a copy
CX, R, H = (0, -2.0), 24.0, 13.0                  # the colonnade: centre, radius, height of the columns
MARKS = [19 + 14 * i for i in range(6)]


def panel(st, go, rect, y=0.0):
    """As kit.inlay, for any pair of builders."""
    a, b, c, d = rect
    st.box(a - .02, b + .02, y, y + .14, c - .02, d + .02, mat=LAPIS_I)
    border(a, b, c, d, .05, y - .07, y + .1, go)


BOWL = [(.3, 0), (.16, .12), (.42, .24), (.72, .45), (.86, .68), (.86, .73), (.76, .72), (.5, .5), (.02, .44)]

# ── The podium: three blocks ───────────────────────────────────────────────
objects, golds = {}, {}
for name, (cx, w, top) in BLOCKS.items():
    st, go = Builder(), Builder()
    first = name == "First"
    st.box(cx - w + .1, cx + w - .1, .1, 4.2, FLOOR - 1.0, top - .5)
    st.box(cx - w, cx + w, -.10, 4.3, FLOOR - 1.0, FLOOR + .3, bevel=.04)
    st.box(cx - w, cx + w, -.12, 4.3, top - .5, top - .28, bevel=.04)
    st.box(cx - w - .08, cx + w + .08, -.26, 4.4, top - .28, top, bevel=.05)
    go.box(cx - w - .1, cx + w + .1, -.30, -.22, top - .12, top - .04)
    go.box(cx - w, cx + w, -.15, -.09, FLOOR + .12, FLOOR + .2)
    panel(st, go, (cx - w + .36, cx + w - .36, FLOOR + .56, top - .66))
    if first:                          # laurel climbs both sides of the champion's panel
        for s in (-1, 1):
            branch = [(cx + s * (w - .16 + .05 * math.sin(i / 40 * 9)), -.02, FLOOR + .45 + (top - FLOOR - 1.15) * i / 40) for i in range(41)]
            laurel(go, branch, .30, (0, -1, 0))
    r = 1.3 if first else 1.0         # the bowl for the player's flame
    st.box(cx - r, cx + r, 1.3 - r, 1.3 + r, top, top + .16, bevel=.04)
    if first:
        st.box(cx - .95, cx + .95, .35, 2.25, top + .16, top + .32, bevel=.04)
    z = top + (.32 if first else .16)
    go.lathe([(q * r, h * r) for q, h in BOWL], (cx, 1.3, z), seg=48)
    objects[name], golds[name] = st.build(name, STONES), go.build(name + "Gold", [GOLD])

# ── The stele: name plates of all players, or the votes ────────────────────
st, go = Builder(), Builder()
a, b, c, d = STELE
mid = (a + b) / 2
st.box(a - .24, b + .24, .1, .95, c - 1.4, d + .3, bevel=.04)
panel(st, go, (a, b, c - 1.2, d))
st.box(a - .36, b + .36, -.12, 1.05, d + .24, d + .46, bevel=.04)
go.box(a - .38, b + .38, -.16, -.08, d + .34, d + .41)
star(go, Matrix.Translation((mid, .2, d + .98)), .52)
for s in (-1, 1):
    top = [(mid + s * (.7 + ((b - a) / 2 - .55) * i / 40), .1, d + .56 + .22 * math.sin(i / 40 * math.pi)) for i in range(41)]
    laurel(go, list(reversed(top)), .34, (0, -1, .35))
objects["Stele"], golds["Stele"] = st.build("Stele", STONES), go.build("SteleGold", [GOLD])

# ── The dais ───────────────────────────────────────────────────────────────
stone, gold = kit.stone, kit.gold
stone.box(-20.5, 20.5, -1.6, 14, .8, FLOOR, bevel=.05)
stone.box(-20.6, 20.6, -1.72, 0, FLOOR - .14, FLOOR + .012, bevel=.03)
gold.box(-20.6, 20.6, -1.76, -1.68, FLOOR - .30, FLOOR - .22)
stone.box(-21.4, 21.4, -2.7, 14, .4, .82, bevel=.05)
stone.box(-22.3, 22.3, -3.8, 14, -.4, .42, bevel=.05)
for i in range(-9, 10):               # joints and small stars along the front
    star(gold, Matrix.Translation((i * 2.2, -1.62, 1.28)), .24, inner=.3, thick=.02)

# ── Colonnade ──────────────────────────────────────────────────────────────
sweep(stone, CX, -80, 80, [(3.2, FLOOR - 2.5), (R - 2.2, FLOOR - 2.5), (R - 2.2, FLOOR - .02), (3.2, FLOOR - .02)], 64)
sweep(stone, CX, -98, 98, [(R - 2.3, FLOOR - 3), (R + 2.4, FLOOR - 3), (R + 2.4, FLOOR + .3), (R - 2.3, FLOOR + .3)], 96)
BASE = FLOOR + .3
TOP = BASE + H + 2.5
for s in (-1, 1):
    spots = []
    for a in MARKS:
        t = math.radians(a)
        p = (s * math.sin(t) * R, CX[1] + math.cos(t) * R)
        spots.append(p)
        kit.column(stone, *p, BASE, H, .95, seg=60 if a < 65 else 40)
    lo, hi = sorted((s * (MARKS[0] - 3.4), s * (MARKS[-1] + 3)))
    z = BASE + H
    for prof, b in (([(R - 1.05, z), (R + 1.05, z), (R + 1.05, z + .7), (R - 1.05, z + .7)], stone),
                    ([(R - .92, z + .7), (R + .92, z + .7), (R + .92, z + 1.85), (R - .92, z + 1.85)], stone),
                    ([(R - 1.5, z + 2.0), (R + 1.5, z + 2.0), (R + 1.5, TOP), (R - 1.5, TOP)], stone),
                    ([(R - 1.2, z + 1.8), (R + 1.2, z + 1.8), (R + 1.2, z + 2.02), (R - 1.2, z + 2.02)], stone),
                    ([(R - 1.12, z + .6), (R - 1.04, z + .6), (R - 1.04, z + .74), (R - 1.12, z + .74)], gold),
                    ([(R - 1.57, z + 2.28), (R - 1.48, z + 2.28), (R - 1.48, z + 2.42), (R - 1.57, z + 2.42)], gold)):
        sweep(b, CX, lo, hi, prof, 60)
    n = 60
    for i in range(n):                 # dentils, and a frieze of golden stars
        a = math.radians(lo + (hi - lo) * (i + .5) / n)
        m = Matrix.Translation((CX[0], CX[1], 0)) @ Matrix.Rotation(-a, 4, "Z")
        vs = stone.box(-.2, .2, R - 1.38, R - 1.1, z + 1.72, z + 2.0)
        bmesh.ops.transform(stone.bm, matrix=m, verts=vs)
        if i % 3 == 1:
            star(gold, m @ Matrix.Translation((0, R - .93, z + 1.25)), .40 if i % 2 else .28)
    for (ax, ay), (bx, by) in zip(spots[:-1], spots[1:]):      # laurel swags from column to column
        A, B = Vector((ax, ay, 0)), Vector((bx, by, 0))
        inward = Vector((-(ax + bx) / 2, CX[1] - (ay + by) / 2, 0)).normalized()
        for half in (0, 1):
            swag = []
            for i in range(25):
                t = i / 24 / 2
                q = 1 - t if half else t
                swag.append(A.lerp(B, .06 + .88 * q) + inward * .95 + Vector((0, 0, z - .1 - 1.9 * math.sin(math.pi * t))))
            laurel(gold, swag, .55, inward)
    # where the colonnade opens for the great light: a pedestal with a brazier
    t = math.radians(MARKS[0])
    x, y = s * math.sin(t) * R, CX[1] + math.cos(t) * R
    stone.box(x - 1.0, x + 1.0, y - 1.0, y + 1.0, TOP, TOP + .7, bevel=.06)
    gold.lathe([(q * 1.35, h * 1.35) for q, h in BOWL], (x, y, TOP + .7), seg=48)
    for a in MARKS[2::2]:
        t = math.radians(a)
        palmette(gold, s * math.sin(t) * (R - .9), CX[1] + math.cos(t) * (R - .9), TOP, 1.5)
    for a, r, h in ((24, 5, 12.0), (40, 5.5, 10.0), (54, 4.5, 13.0), (68, 6, 11.0)):
        t = math.radians(a)
        cypress(stone, s * math.sin(t) * (R + r), CX[1] + math.cos(t) * (R + r), -1.0, h)

# ── The court in front: paving with a great golden star ────────────────────
OC, EDGE = (0, -14.0), 21.0
for i in range(8):
    a, b = 2.6 + 2.3 * i, 2.6 + 2.3 * (i + 1) - .05
    m = 14 + i * 6
    for j in range(m):
        lift = random.uniform(-.012, .012)
        a0, a1 = 360 * j / m + i * 7, 360 * (j + 1) / m + i * 7 - 2 / b
        sweep(stone, OC, a0, a1, [(a, -.4), (b, -.4), (b, lift), (a, lift)], max(2, 36 // m + 1))
stone.lathe([(2.55, -.4), (2.55, 0), (.01, 0)], (*OC, 0), seg=48, smooth=False)
stone.lathe([(EDGE, -3), (EDGE, -.06), (.01, -.06)], (*OC, 0), seg=96, smooth=False)
stone.lathe([(EDGE + 1.2, -4), (EDGE + 1.2, -.6), (EDGE - .1, -.6)], (*OC, 0), seg=96, smooth=False)
for r in (2.62, 9.5, 16.4, 20.6):
    sweep(gold, OC, 0, 360, [(r, .015), (r + .08, .025), (r + .16, .015)], 128, close=False)
for i in range(16):
    a = i * 2 * math.pi / 16
    c, s = math.cos(a), math.sin(a)
    ln = 9.2 if i % 2 == 0 else 6.6
    gold.bm.faces.new([gold.bm.verts.new((OC[0] + c * p - s * q, OC[1] + s * p + c * q, .035)) for p, q in ((2.9, 0), (4.0, .34), (ln, 0), (4.0, -.34))])
for x, y in ((-12.5, -9.5), (12.5, -9.5)):
    stone.box(x - .9, x + .9, y - .9, y + .9, -.1, .3, bevel=.04)
    stone.lathe([(.7, .3), (.72, .4), (.6, .5), (.54, 2.2), (.7, 2.4), (.74, 2.5)], (x, y, 0), seg=64, flutes=16, depth=.07)
    gold.lathe([(q * 1.1, h * 1.1) for q, h in BOWL], (x, y, 2.5), seg=48)
rock(stone, (0, -6, -1.2), 34, 26, seg=110, rings=18, ysquash=.95)
rock(stone, (0, 12, -1.2), 31, 24, seg=100, rings=16, ysquash=.8)

objects["Hall"], golds["Hall"] = stone.build("Hall", STONES), gold.build("HallGold", [GOLD])

# ── The champion's halo: a ring of stars, and the orbit that turns through it ──
halo = Builder()
FLAT = Matrix.Rotation(math.pi / 2, 4, "X")


hoop(halo, 4.6, .17, .14)
hoop(halo, 4.18, .045, .05)
hoop(halo, 5.06, .045, .05)
for i in range(72):
    m = Matrix.Rotation(2 * math.pi * i / 72, 4, "Y")
    if i % 6:
        halo.box(-.02, .02, -.03, .03, 4.82, 4.98, rot=None)
        vs = [v for v in halo.bm.verts][-8:]
        bmesh.ops.transform(halo.bm, matrix=m, verts=vs)
    else:
        star(halo, m @ Matrix.Translation((0, -.02, 5.06)), .36 if i % 12 == 0 else .24)
orbit = Builder()
hoop(orbit, 3.95, .06, .05)
for i in range(4):
    a = i * math.pi / 2 + .5
    p, s = Vector((math.sin(a) * 3.95, 0, math.cos(a) * 3.95)), .17
    orbit.lathe([(.001, -s), (s * .7, -s * .7), (s, 0), (s * .7, s * .7), (.001, s)], tuple(p), seg=16)
golds["Halo"], golds["Orbit"] = halo.build("Halo", [GOLD]), orbit.build("Orbit", [GOLD])
print("TRIS", {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in scene.objects})

# ── Light: a cool night, and gold from where the champion stands ───────────
MOONLIGHT, FIRE = (.62, .78, 1.0), (1.0, .60, .24)
sun((-.62, -.95, .95), 1.9, MOONLIGHT, 4)
sun((.45, 1.0, .5), 1.2, (.55, .68, 1.0), 6)
area((0, 24, 20), (0, -4, 3), (12, 12), 5200, (1.0, .78, .48))                     # the great light, from behind
area((0, -5, 15.5), (0, 1, 5), (3, 3), 620, (1.0, .74, .42))                       # and from above the podium
for s in (-1, 1):
    area((s * 6.5, -7.5, 3), (s * 4.5, 0, 5), (4, 1.5), 200, FIRE)
    area((s * 12, -8, 3), (s * 12, 0, 7), (7, 1.5), 300, FIRE)
    area((s * 12.5, -9.5, 5.4), (s * 6, -14, 0), (2, 2), 420, FIRE)
    for a in MARKS:                    # uplights at the foot of every column
        t = math.radians(a)
        at, to = R - 3.0, R - .6
        area((s * math.sin(t) * at, CX[1] + math.cos(t) * at, BASE + .2), (s * math.sin(t) * to, CX[1] + math.cos(t) * to, BASE + 9), (1.4, .5), 430, FIRE)


def look(folder):
    shiny = material("GoldLook", (.9, .62, .22), metallic=1.0, rough=.35)
    for o in golds.values():
        o.data.materials[0] = shiny
    golds["Halo"].location = golds["Orbit"].location = (0, 9, 12.63)
    golds["Orbit"].rotation_euler = (.5, 0, .9)
    for o in (objects["Stele"], golds["Stele"]):
        twin = o.copy()
        twin.location.x = 2 * -mid
        scene.collection.objects.link(twin)
    scene.cycles.samples, scene.cycles.use_denoising = 48, True
    scene.render.resolution_x, scene.render.resolution_y = 1280, 720
    cam = bpy.data.cameras.new("cam")
    ob = bpy.data.objects.new("cam", cam)
    scene.collection.objects.link(ob)
    scene.camera = ob
    cam.sensor_width, ob.rotation_euler = 36, (math.pi / 2, 0, 0)
    for name, (x, y, z), zoom, cy in (("afar", (-9, -52, 15), .52, 8.0), ("results", (0, -28, 8.4), 1, 9.0), ("champion", (3, -26, 7), 1.7, 10.0)):
        half = 16 / zoom
        ob.location = (x, y, z)
        cam.lens = 36 * -y / (2 * half)
        cam.shift_x, cam.shift_y = -x / (2 * half), (cy - z) / (2 * half)
        scene.render.filepath = os.path.join(folder, f"hall-{name}.png")
        bpy.ops.render.render(write_still=True)


if "--look" in ARGS:
    look(ARGS[ARGS.index("--look") + 1])
    sys.exit()

golds["Halo"].hide_render = golds["Orbit"].hide_render = True
moving = [o for group in (objects, golds) for name, o in group.items() if name in (*BLOCKS, "Stele")]
for o in moving:                       # no shadows on the floor where a block may be missing
    o.hide_render = True
unwrap(objects["Hall"], .0004)
bake(objects["Hall"], 2048 if FAST else 4096, "hall-light.webp")
for o in moving:
    o.hide_render = False
for name in ("First", "Second", "Third", "Stele"):
    unwrap(objects[name], .003)
    bake(objects[name], 512, f"hall-{name.lower()}.webp")
export("hall.glb", [*objects.values(), *golds.values()])
