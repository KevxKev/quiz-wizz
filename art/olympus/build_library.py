"""Builds and photographs the Library of the Muses and, at its far end, the Scriptorium: the two
workplaces of the song manager. They are still pictures, so that the pages stay quick to work in.

Run from the repo root (add --fast for small, grainy pictures):
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b --factory-startup \
      -P art/olympus/build_library.py -- <folder for the PNG files> [--fast] [--only library,desk]

Writes library.png, library-tall.png, desk.png and desk-tall.png, and prints where the flames are in
each picture (in percent; Treasury.module.css lets them flicker there). make_library_art.mjs
compresses the pictures into public/olympus/library/.
"""
import math
import os
import random
import sys

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
from kit import ARGS, FAST, GOLD, Builder, area, border, hoop, laurel, lyre, meander, palmette, scene, star, sweep  # noqa: E402

random.seed(9)
OUT = ARGS[0]
ONLY = ARGS[ARGS.index("--only") + 1].split(",") if "--only" in ARGS else ["library", "desk"]


# ── Materials ──────────────────────────────────────────────────────────────
def veined(name, tint, rough=.45, scale=.22):
    """The marble of the 3D world, projected onto the object."""
    m = kit.material(name, tint, rough=rough)
    n, l = m.node_tree.nodes, m.node_tree.links
    image, where, size, mix = n.new("ShaderNodeTexImage"), n.new("ShaderNodeTexCoord"), n.new("ShaderNodeMapping"), n.new("ShaderNodeMixRGB")
    image.image = bpy.data.images.load(os.path.join(kit.OUT, "marble.webp"))
    image.projection, image.projection_blend = "BOX", .3
    size.inputs["Scale"].default_value = (scale,) * 3
    mix.blend_type, mix.inputs[0].default_value, mix.inputs[2].default_value = "MULTIPLY", 1, (*tint, 1)
    l.new(where.outputs["Object"], size.inputs[0])
    l.new(size.outputs[0], image.inputs[0])
    l.new(image.outputs[0], mix.inputs[1])
    l.new(mix.outputs[0], next(x for x in n if x.type == "BSDF_PRINCIPLED").inputs["Base Color"])
    return m


next(x for x in GOLD.node_tree.nodes if x.type == "BSDF_PRINCIPLED").inputs["Emission Color"].default_value = (.95, .58, .20, 1)
next(x for x in GOLD.node_tree.nodes if x.type == "BSDF_PRINCIPLED").inputs["Emission Strength"].default_value = .10
PALE = veined("LibraryMarble", (.58, .62, .80))
FLOOR = veined("LibraryFloor", (.20, .23, .40), rough=.13, scale=.12)
DESK = veined("DeskMarble", (.13, .15, .30), rough=.2, scale=.16)
DEEP = kit.material("DeepLapis", (.022, .030, .115), rough=.4)
PAPER = kit.material("Papyrus", (.80, .66, .43), rough=.85)
BOOKS = [kit.material(f"Book{i}", c, rough=.55) for i, c in enumerate(
    [(.035, .06, .24), (.15, .035, .20), (.26, .045, .07), (.05, .15, .17), (.30, .17, .07), (.62, .50, .32), (.09, .09, .30)])]
SHELF = [PALE, DEEP, PAPER, *BOOKS]
FLAME = kit.material("Flame", (1, .36, .06), emission=2.4)
CORE = kit.material("FlameCore", (1, .66, .24), emission=6)


def sky():
    """Night with violet mist and stars, behind the window."""
    m = bpy.data.materials.new("LibrarySky")
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    n.clear()
    out, shine, where = n.new("ShaderNodeOutputMaterial"), n.new("ShaderNodeEmission"), n.new("ShaderNodeTexCoord")
    mist, ramp = n.new("ShaderNodeTexNoise"), n.new("ShaderNodeValToRGB")
    mist.inputs["Scale"].default_value, mist.inputs["Detail"].default_value, mist.inputs["Distortion"].default_value = .075, 9, .9
    for at, c in ((.0, (.010, .016, .085)), (.46, (.030, .045, .22)), (.60, (.17, .09, .46)), (.74, (.50, .26, .72)), (1.0, (.8, .6, .95))):
        e = ramp.color_ramp.elements.new(at) if at not in (0, 1) else ramp.color_ramp.elements[0 if at == 0 else -1]
        e.color = (*c, 1)
    l.new(where.outputs["Object"], mist.inputs[0])
    l.new(mist.outputs[0], ramp.inputs[0])
    shine.inputs[1].default_value = .85
    l.new(ramp.outputs[0], shine.inputs[0])
    l.new(shine.outputs[0], out.inputs[0])
    return m


# ── The hall ───────────────────────────────────────────────────────────────
W, END, H = 6.0, 27.0, 8.6            # half width of the nave, its end wall, height of the columns
stone, gold, flames, cores = Builder(), Builder(), Builder(), Builder()
shelves = []                          # one mesh a shelf: Blender slows down as a mesh grows
BAY = 4.6
SPOTS = [-6.9 + BAY * i for i in range(8)]
LAMPS = []


def fire(at, s):
    """An oil flame."""
    LAMPS.append(Vector(at) + Vector((0, 0, .55 * s)))
    shape = [(.001 + .17 * math.sin(math.pi * t ** .62) ** 1.15 * (1 - .25 * t), 1.05 * t) for t in [k / 22 for k in range(23)]]
    flames.lathe([(r * s, z * s) for r, z in shape], at, seg=20)
    cores.lathe([(r * s * .5, z * s * .55 + .06 * s) for r, z in shape], (at[0], at[1] - .06 * s, at[2]), seg=14)
    d = bpy.data.lights.new("fire", "POINT")
    d.energy, d.color, d.shadow_soft_size = 190 * s * s, (1, .56, .26), .22 * s
    o = bpy.data.objects.new("fire", d)
    o.location = Vector(at) + Vector((0, -.15 * s, .7 * s))
    scene.collection.objects.link(o)


BOWL = [(.3, 0), (.16, .12), (.42, .24), (.72, .45), (.86, .68), (.86, .73), (.76, .72), (.5, .5), (.02, .44)]


def fill(side, y0, y1, z, room, wall):
    """One shelf: books standing, books lying, or rolls in a pile."""
    books, gold = Builder(), Builder()
    shelves.append((books, gold))
    y = y0 + .06
    while y < y1 - .1:
        kind = random.random()
        if kind < .30 and y < y1 - 1.0:           # papyrus rolls, their gilded ends to the nave
            r = random.uniform(.085, .115)
            across = random.choice((3, 4, 5))
            for row in range(3):
                for k in range(across - row):
                    c = (y + r + k * 2 * r + row * r, z + r + row * r * 1.74)
                    if c[1] + r > z + room:
                        continue
                    out = wall - side * random.uniform(.92, 1.04)
                    books.tube([(wall - side * .1, c[0], c[1]), (out, c[0], c[1])], r * .96, seg=12, mat=2)
                    gold.tube([(out + side * .03, c[0], c[1]), (out - side * .05, c[0], c[1])], r * .5, seg=8)
            y += across * 2 * r + .08
        elif kind < .42 and y < y1 - .9:          # a lying stack
            top, w = z, random.uniform(.62, .8)
            for _ in range(random.randint(2, 4)):
                t = random.uniform(.09, .15)
                if top + t > z + room:
                    break
                x = sorted((wall - side * .12, wall - side * random.uniform(.88, 1.0)))
                books.box(*x, y, y + w * random.uniform(.88, 1), top, top + t, bevel=.012, mat=3 + random.randrange(len(BOOKS)))
                top += t
            y += w + .06
        else:                                     # a run of standing volumes
            colour, tall, deep = 3 + random.randrange(len(BOOKS)), random.uniform(.66, .90), random.uniform(.82, .97)
            for _ in range(random.randint(4, 9)):
                t = random.uniform(.085, .16)
                if y + t > y1 - .04:
                    break
                h = room * tall * random.uniform(.96, 1.02)
                x = sorted((wall - side * .1, wall - side * deep))
                books.box(*x, y, y + t - .008, z, z + h, bevel=.014, mat=colour if random.random() < .8 else 3 + random.randrange(len(BOOKS)))
                face = wall - side * deep
                for f in (.16, .80):
                    gold.box(*sorted((face, face - side * .008)), y + .006, y + t - .014, z + h * f, z + h * f + .022)
                y += t
            y += random.choice((0, 0, .07, .16))


stone.box(-16, 16, -12, END + 3, -.4, -.06)
floor = Builder()
n = 12
for i in range(n):                                # polished slabs; a gilded path in the middle
    for j in range(38):
        x, y = -W - .6 + (i + .5) * (2 * W + 1.2) / n, -11 + j * 1.0
        floor.box(x - .545, x + .545, y - .495, y + .495, -.1, 0, bevel=.008, mat=(i + j) % 2)
for s in (-1, 1):
    gold.box(s * 2.17 - .035, s * 2.17 + .035, -11, END - 3, -.05, .006)
for j in range(7):
    star(gold, Matrix.Translation((0, -3 + j * 4.6, .002)) @ Matrix.Rotation(-math.pi / 2, 4, "X"), .72, inner=.34, thick=.003)

for s in (-1, 1):
    wall = s * (W + 1.5)
    x = sorted((wall, wall + s * .5))
    stone.box(*x, -11, END + 1, 0, H + 3, mat=1)
    for i, y in enumerate(SPOTS):
        kit.column(stone, s * W, y, 0, H, .46, seg=60, trim=False)
        gold.lathe([(.40, -.05), (.46, 0), (.40, .05)], (s * W, y, H - .56), seg=32)
        # A bracket with a flame on every column.
        gold.tube([(s * (W - .38), y, 3.55), (s * (W - .62), y, 3.42), (s * (W - .80), y, 3.60), (s * (W - .80), y, 3.72)], .035)
        gold.lathe([(r * .34, z * .34) for r, z in BOWL], (s * (W - .80), y, 3.70), seg=32)
        fire((s * (W - .80), y, 3.90), .52)
        if i == len(SPOTS) - 1:
            continue
        a, b = y + .52, y + BAY - .52             # a bookcase between two columns
        for p in (a, b):
            stone.box(*sorted((wall, wall - s * 1.22)), p - .12, p + .12, 0, H - .9, bevel=.02)
        stone.box(*sorted((wall, wall - s * 1.3)), a - .14, b + .14, 0, .34, bevel=.03)
        levels = 7
        step = (H - 1.25 - .34) / levels
        for k in range(levels + 1):
            z = .34 + k * step
            stone.box(*sorted((wall, wall - s * 1.2)), a, b, z - .05, z + .05, bevel=.012)
            gold.box(*sorted((wall - s * 1.2, wall - s * 1.215)), a, b, z - .018, z + .018)
            if k < levels:
                fill(s, a + .12, b - .12, z + .05, step - .12, wall)
        stone.box(*sorted((wall, wall - s * 1.36)), a - .2, b + .2, H - .95, H - .62, bevel=.04)
        c = (a + b) / 2
        star(gold, Matrix.Translation((wall - s * 1.22, c, H - .42)) @ Matrix.Rotation(s * math.pi / 2, 4, "Z").inverted(), .2, inner=.34, thick=.03)
    # Entablature with stars, and the spring of the vault.
    stone.box(*sorted((s * (W - .55), wall + s * .5)), -11, END + 1, H, H + .42, bevel=.03)
    stone.box(*sorted((s * (W - .42), wall + s * .5)), -11, END + 1, H + .42, H + 1.2, mat=1)
    stone.box(*sorted((s * (W - .80), wall + s * .5)), -11, END + 1, H + 1.2, H + 1.5, bevel=.05)
    for z in (H + .34, H + 1.32):
        gold.box(*sorted((s * (W - (.57 if z < H + 1 else .82)), s * (W - .5))), -11, END + 1, z, z + .06)
    for k in range(52):
        star(gold, Matrix.Translation((s * (W - .43), -10.4 + k * .72, H + .8)) @ Matrix.Rotation(-s * math.pi / 2, 4, "Z"), .22 if k % 2 else .13, inner=.34, thick=.03)

# The vault: lapis, with ribs and golden stars.
top, R = H + 1.5, W - .5
for i in range(9):
    y = SPOTS[0] + BAY * (i - .5) + BAY / 2
    for r0, r1, w, b, m in ((R - .22, R + .3, .24, stone, 0), (R - .26, R - .2, .07, gold, 0)):
        pts = [(math.cos(a) * r1, math.sin(a) * r1) for a in [math.pi * k / 40 for k in range(41)]] + [(math.cos(a) * r0, math.sin(a) * r0) for a in [math.pi * k / 40 for k in range(40, -1, -1)]]
        for k in range(40):
            quad = [pts[k], pts[k + 1], pts[80 - k], pts[81 - k]]
            b.prism([(px, top + pz) for px, pz in quad], y - w, y + w, mat=m)
vault = Builder()
for k in range(40):
    a, c = math.pi * k / 40, math.pi * (k + 1) / 40
    vault.prism([(math.cos(q) * r, top + math.sin(q) * r) for q, r in ((a, R + .1), (c, R + .1), (c, R + .4), (a, R + .4))], -12, END + 1)
for k in range(260):
    a, y = random.uniform(.2, math.pi - .2), random.uniform(-10, END)
    star(gold, Matrix.Translation((math.cos(a) * (R + .09), y, top + math.sin(a) * (R + .09))) @ Matrix.Rotation(math.pi / 2 - a, 4, "Y") @ Matrix.Rotation(math.pi / 2, 4, "X"), random.uniform(.05, .13), inner=.3, thick=.01)

# ── The end wall and its celestial window ──────────────────────────────────
WR, WZ = 4.05, 8.35                               # radius and centre of the round top
hole = [(math.cos(math.pi * k / 48) * WR, WZ + math.sin(math.pi * k / 48) * WR) for k in range(49)]
for k in range(48):                               # wall around the arch
    (x0, z0), (x1, z1) = hole[k], hole[k + 1]
    stone.prism([(x0, z0), (x1, z1), (x1, 17), (x0, 17)], END, END + .8)
for s in (-1, 1):
    stone.box(*sorted((s * WR, s * 12)), END, END + .8, 0, 17)
    stone.box(*sorted((s * WR, s * (WR + .42))), END - .22, END + .1, 3.2, WZ, bevel=.03)
    gold.box(*sorted((s * (WR - .02), s * (WR + .06))), END - .26, END - .16, 3.2, WZ)
stone.box(-WR, WR, END, END + .8, 0, 3.0)
stone.box(-WR - .7, WR + .7, END - .5, END + .2, 2.95, 3.22, bevel=.04)
for r0, r1, y, b in ((WR, WR + .42, END - .22, stone), (WR - .02, WR + .06, END - .26, gold), (WR + .40, WR + .47, END - .25, gold)):
    for k in range(48):
        a, c = math.pi * k / 48, math.pi * (k + 1) / 48
        b.prism([(math.cos(q) * r, WZ + math.sin(q) * r) for q, r in ((a, r0), (c, r0), (c, r1), (a, r1))], y, END + .1)
for x in (-WR / 3, WR / 3):                       # golden tracery: an astrolabe in the arch
    gold.box(x - .035, x + .035, END + .3, END + .4, 3.2, WZ - 1.2)
for z in (4.8, 6.4):
    gold.box(-WR, WR, END + .3, END + .4, z - .03, z + .03)
RING = Vector((0, END + .32, WZ))
for r, w, t in ((3.7, .06, .06), (3.05, .035, .04), (2.2, .05, .05), (1.15, .03, .04)):
    part = Builder()
    hoop(part, r, w, t)
    part.build("Ring", [GOLD]).location = RING
for i in range(24):
    a = math.pi * i / 12
    d = Vector((math.sin(a), 0, math.cos(a)))
    gold.tube([RING + d * 3.05, RING + d * (3.7 if i % 2 == 0 else 3.3)], .022, seg=6)
    if i % 2 == 0:
        star(gold, Matrix.Translation(RING + d * 2.2 + Vector((0, -.05, 0))), .17 if i % 4 == 0 else .10, inner=.32, thick=.03)
for a in (.52, 2.6, 4.2):
    d = Vector((math.sin(a), 0, math.cos(a)))
    gold.tube([RING + d * 1.15, RING + d * 3.05], .018, seg=6)
backdrop = Builder()
backdrop.box(-46, 46, 70, 70.1, -14, 60)
moon = Builder()
moon.lathe([(.001 + 5.1 * math.sin(math.pi * k / 40), -5.1 * math.cos(math.pi * k / 40)) for k in range(41)], (0, 0, 0), seg=80)

# ── The golden lyre of the Muses, on its dais ──────────────────────────────
for r, z in ((4.0, .22), (3.3, .44), (2.6, .66)):
    stone.lathe([(r, z - .24), (r + .04, z - .05), (r, z)], (0, END - 4.2, 0), seg=96)
    gold.lathe([(r + .005, z - .15), (r + .045, z - .12), (r + .005, z - .09)], (0, END - 4.2, 0), seg=96)
stone.box(-1.0, 1.0, END - 5.0, END - 3.4, .66, 2.1, bevel=.05)
stone.box(-1.16, 1.16, END - 5.16, END - 3.24, 2.1, 2.34, bevel=.05)
meander(-.92, .92, END - 5.0, 1.55, .34, thick=.03)
lyre(gold, 0, END - 4.2, 2.32, 1.42)
for s in (-1, 1):
    x, y = s * 2.05, END - 4.8
    stone.lathe([(.3, 0), (.33, .06), (.2, .2), (.17, 1.0), (.28, 1.15), (.28, 1.24)], (x, y, .66), seg=40)
    gold.lathe([(r * .6, z * .6) for r, z in BOWL], (x, y, 1.9), seg=40)
    fire((x, y, 2.24), .95)

# ── The writing desk of the Scriptorium ────────────────────────────────────
DX, DY0, DY1, DZ = 7.2, 3.9, 12.0, 2.0
desk, tools = Builder(), []
desk.box(-DX, DX, DY0, DY1, DZ - .22, DZ, bevel=.05)
desk.box(-DX + .3, DX - .3, DY1 - .5, DY1 - .1, 0, DZ - .2)
ink = Builder()
for a, b, c, d in ((-DX + .22, DX - .22, DY1 - .30, DY1 - .26), (-DX + .22, -DX + .26, DY0, DY1 - .28), (DX - .26, DX - .22, DY0, DY1 - .28)):
    ink.box(a, b, c, d, DZ - .02, DZ + .004)
Y = 10.95                                          # the instruments stand in a row at the back


def on(x, y=Y, z=DZ):
    return Matrix.Translation((x, y, z))


ink.lathe([(r * .62, z * .62) for r, z in BOWL], (-3.55, Y, DZ), seg=48)      # the lamp
DESK_FIRE = (-3.55, Y, DZ + .36)
paper = Builder()
for k, (x, y, turn, r, l) in enumerate(((3.1, Y - .1, .12, .15, 1.7), (3.25, Y + .24, .05, .13, 1.5), (3.2, Y + .07, .1, .14, 1.6))):
    z = DZ + r + (.23 if k == 2 else 0)
    d = Vector((math.cos(turn), math.sin(turn), 0))
    c = Vector((x, y, z))
    paper.tube([c - d * l / 2, c + d * l / 2], r, seg=24, mat=2)
    for e in (-1, 1):
        ink.tube([c + d * e * l / 2, c + d * e * (l / 2 + .10)], .05, seg=12)
        ink.lathe([(.001, -.07), (.06, -.04), (.075, 0), (.06, .04), (.001, .07)], c + d * e * (l / 2 + .14), seg=16)
    ink.tube([c - d * .10, c + d * .10], r + .012, seg=24)
stack = DZ                                         # volumes, an ink pot and a stylus
for t, w, dp, m, turn in ((.24, 1.5, 1.02, 3, .06), (.19, 1.32, .92, 5, -.09), (.17, 1.2, .84, 4, .14)):
    rot = Matrix.Rotation(turn, 4, "Z")
    paper.box(-5.35 - w / 2, -5.35 + w / 2, Y - dp / 2, Y + dp / 2, stack, stack + t, bevel=.02, mat=m, rot=rot)
    paper.box(-5.35 - w / 2 + .05, -5.35 + w / 2 + .012, Y - dp / 2 - .012, Y + dp / 2 - .05, stack + .035, stack + t - .035, mat=2, rot=rot, pivot=(-5.35, Y, stack + t / 2))
    stack += t
ink.lathe([(.16, 0), (.27, .05), (.30, .20), (.24, .34), (.13, .40), (.15, .46), (.11, .46), (.10, .38)], (-2.15, Y - .05, DZ), seg=40)
ink.tube([(-2.12, Y - .05, DZ + .3), (-1.92, Y + .02, DZ + .82), (-1.62, Y + .10, DZ + 1.36)], lambda t: .014 + .012 * t, seg=10)
for k in range(26):                                # the feather of the stylus, in gold
    t = .30 + .7 * k / 26
    p = Vector((-2.12, Y - .05, DZ + .3)).lerp(Vector((-1.62, Y + .10, DZ + 1.36)), t)
    for s in (-1, 1):
        tip = p + Vector((s * .17 * math.sin(math.pi * (t - .22) / .85) + .05, 0, .13))
        ink.tube([p, p.lerp(tip, .6) + Vector((0, 0, -.01)), tip], .011, seg=5)
small = Builder()
lyre(small, 0, 0, 0, .56)
harp = small.build("DeskLyre", [GOLD])
harp.location, harp.rotation_euler = (5.35, Y + .05, DZ), (0, 0, -.28)
ink.lathe([(.36, 0), (.38, .04), (.30, .08), (.10, .14), (.06, .34), (.10, .40), (.05, .46)], (1.45, Y, DZ), seg=40)   # an armillary sphere
for r, turn, tilt in ((.56, 0, 0), (.53, 1.2, .2), (.50, -.7, .5), (.47, .4, 1.35)):
    part = Builder()
    hoop(part, r, .032, .022, seg=96)
    ob = part.build("Armil", [GOLD])
    ob.location, ob.rotation_euler = (1.45, Y, DZ + 1.02), (tilt, 0, turn)
ink.lathe([(.001, -.11), (.08, -.08), (.115, 0), (.08, .08), (.001, .11)], (1.45, Y, DZ + 1.02), seg=24)

hall = [stone.build("Hall", [PALE, DEEP]), floor.build("Floor", [FLOOR, veined("LibraryFloorDark", (.045, .055, .16), rough=.12, scale=.12)]),
        vault.build("Vault", [DEEP]), gold.build("HallGold", [GOLD]),
        backdrop.build("Sky", [sky()])]
for books, gilt in shelves:
    books.build("Books", SHELF), gilt.build("Gilt", [GOLD])
ball = moon.build("Moon", [veined("MoonStone", (.78, .84, 1), scale=.10)])
ball.location = (0, 58, 17.6)
glow = next(x for x in ball.active_material.node_tree.nodes if x.type == "BSDF_PRINCIPLED")
ball.active_material.node_tree.links.new(glow.inputs["Base Color"].links[0].from_socket, glow.inputs["Emission Color"])
glow.inputs["Emission Strength"].default_value = .9
stars = Builder()
for k in range(420):
    p, r = Vector((random.uniform(-34, 34), 66, random.uniform(-2, 46))), random.choice((.05, .05, .07, .07, .10, .16))
    if (Vector((p.x, 0, p.z)) - Vector((0, 0, 20))).length < 6.2:
        continue
    star(stars, Matrix.Translation(p), r * 1.8, points=4, inner=.22, thick=.01)
stars.build("Stars", [kit.material("Starlight", (.86, .90, 1), emission=16)])
workplace = [desk.build("Desk", [DESK]), ink.build("DeskGold", [GOLD]), paper.build("DeskPapers", SHELF)]
workplace += [o for o in bpy.data.objects if o.name.startswith(("Armil", "DeskLyre"))]
HALL_LAMPS = list(LAMPS)
hall_fire = [o for o in bpy.data.objects if o.name.startswith("fire")]
hall_flames = [flames.build("Flames", [FLAME]), cores.build("Cores", [CORE])]
flames, cores = Builder(), Builder()
fire(DESK_FIRE, .85)
desk_fire = [o for o in bpy.data.objects if o.name.startswith("fire") and o not in hall_fire] + [flames.build("DeskFlame", [FLAME]), cores.build("DeskCore", [CORE])]

# ── Light: the moon through the window, and the lamps ──────────────────────
area((0, END + 3, 9.5), (0, 6, 0), (8, 9), 2300, (.62, .74, 1))
area((0, 2, 12.6), (0, 10, 0), (7, 22), 230, (.42, .50, 1))
area((0, -9, 7), (0, 12, 3), (9, 6), 170, (.55, .62, 1))
area((0, 6.2, 8.6), (0, 11.2, 2), (9, 3), 110, (.72, .78, 1))
desk_light = scene.collection.objects[-1]
kit.bg.inputs["Strength"].default_value = .05
for ob in bpy.data.objects:
    if ob.type == "LIGHT":
        ob.visible_glossy = False

mist = bpy.data.materials.new("Dust")              # dust in the air shows the light
mist.use_nodes = True
mn = mist.node_tree.nodes
mn.clear()
vol, mo = mn.new("ShaderNodeVolumeScatter"), mn.new("ShaderNodeOutputMaterial")
vol.inputs["Density"].default_value, vol.inputs["Anisotropy"].default_value, vol.inputs["Color"].default_value = .0055, .45, (.82, .86, 1, 1)
mist.node_tree.links.new(vol.outputs[0], mo.inputs["Volume"])
air = Builder()
air.box(-9, 9, -11.5, END + 2, .01, 15.4)
air = air.build("Air", [mist])

# ── The photographs ────────────────────────────────────────────────────────
scene.cycles.samples = 48 if FAST else 150
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 6
scene.cycles.volume_bounces = 0
scene.cycles.sample_clamp_indirect = 4
scene.render.image_settings.file_format = "PNG"
scene.view_settings.view_transform = "AgX"
try:
    scene.view_settings.look = "AgX - Medium High Contrast"
except TypeError:
    pass
camera = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
scene.collection.objects.link(camera)
scene.camera = camera

SHOTS = {
    # name: camera, looks at, lens, vertical shift, size, desk
    "library": ((0, -5.4, 4.3), (0, 27, 5.0), 25, -.20, (2560, 1440), False),
    "library-tall": ((0, -5.4, 4.3), (0, 27, 5.0), 36, -.30, (1080, 2340), False),
    "desk": ((0, 3.5, 4.5), (0, 20, 3.7), 23, -.25, (2560, 1440), True),
    "desk-tall": ((0, 3.5, 4.5), (0, 20, 3.7), 25, -.45, (1080, 2340), True),
}
for name, (at, to, lens, shift, size, with_desk) in SHOTS.items():
    if name.split("-")[0] not in ONLY:
        continue
    for ob in workplace + desk_fire + [desk_light]:
        ob.hide_render = not with_desk
    camera.location = at
    camera.rotation_euler = (Vector(to) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    camera.data.lens, camera.data.shift_y = lens, shift
    k = .4 if FAST else 1
    scene.render.resolution_x, scene.render.resolution_y = int(size[0] * k), int(size[1] * k)
    scene.render.filepath = os.path.join(OUT, name + ".png")
    bpy.context.view_layer.update()
    spots = []
    for p in ([LAMPS[-1]] if with_desk else []) + HALL_LAMPS:
        v = world_to_camera_view(scene, camera, p)
        if 0 < v.x < 1 and 0 < v.y < 1 and v.z > 2:
            spots.append((round(v.x * 100, 1), round((1 - v.y) * 100, 1), round(v.z, 1)))
    print("FLAMES", name, spots)
    bpy.ops.render.render(write_still=True)
