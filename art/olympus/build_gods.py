"""Builds the five shadow gods that dance in the sanctuary.

  blender -b --factory-startup -P art/olympus/build_gods.py -- zeus [--preview folder]

Run it once per god (they can run at the same time). Writes public/olympus/gods/<god>.glb:
one skinned body with its dance as a loop.

Sources, in art/olympus/sources:
  bodies.blend   Human Base Meshes, Blender Studio (CC0)
  cmu_*.fbx      dances from mocap.cs.cmu.edu, free to use and modify, not to be sold as data.
                 The database was created with funding from NSF EIA-0196217.
"""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ARGS = sys.argv[sys.argv.index("--") + 1:]
GOD = ARGS[0]
PREVIEW = ARGS[ARGS.index("--preview") + 1] if "--preview" in ARGS else None
OUT = os.path.join(HERE, "..", "..", "public", "olympus", "gods", GOD + ".glb")
FPS = 30
rng = np.random.default_rng(7)

# clip, frames to search for the loop's start and end, extra turn towards the viewer (degrees),
# how far the dancer may wander from the spot (metres)
DANCE = {
    # A medley: the parts of one recording, each fading into the next: Swim, Twist, Cabbage
    # Patch (from the side: in front of a black body the arms would not show), free steps
    "zeus": ("15_04", [(3172, 3238, 0), (3284, 3422, 0), (3516, 3620, 60), (3702, 3822, 0)], None, 0, .16),
    "hermes": ("90_31", (78, 112), (186, 226), 48, .3),
    "dionysus": ("141_12", (18, 42), (116, 134), 20, .3),
    "poseidon": ("103_03", (12, 34), (88, 108), 55, .2),
    "athena": ("55_01", (5, 110), (320, 448), 0, .12),
}[GOD]
# Steps to get about with, for the one who changes places: skipping, straight ahead
SKIP = {"poseidon": ("56_06", (333, 362), (378, 410), 0, .05)}.get(GOD)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = FPS

# ── Body ───────────────────────────────────────────────────────────────────
SEX = "female" if GOD == "athena" else "male"
with bpy.data.libraries.load(os.path.join(HERE, "sources", "bodies.blend")) as (_, to):
    to.meshes = [SEX]
body = bpy.data.objects.new(GOD, to.meshes[0])
scene.collection.objects.link(body)
CO = np.array([v.co[:] for v in body.data.vertices])

if GOD == "dionysus":  # a life of banquets
    g = np.exp(-((CO[:, 2] - 1.03) / .13) ** 2) * (np.abs(CO[:, 0]) < .24)
    CO[:, 1] -= .13 * g * np.clip((-CO[:, 1] + .03) / .12, 0, 1) * np.exp(-(CO[:, 0] / .14) ** 2)
    CO[:, 0] *= 1 + .16 * g
    body.data.vertices.foreach_set("co", CO.ravel())


BROAD = .045 if GOD == "zeus" else 0  # how much further out his shoulders and arms are
if BROAD:  # the build of a king: wide shoulders, deep chest, strong arms and calves
    soft = lambda a, b, v: (lambda t: t * t * (3 - 2 * t))(np.clip((v - a) / (b - a), 0, 1))
    side, wide, z = np.sign(CO[:, 0]), np.abs(CO[:, 0]), CO[:, 2].copy()
    joints = [np.array(q) for q in ((.175, 1.335), (.305, 1.085), (.392, .865))]
    near, best = np.zeros((len(CO), 2)), np.full(len(CO), 9.0)
    for a, b in zip(joints, joints[1:]):  # closest point on the middle line of the arm
        q = np.stack([wide, z], 1)
        t = np.clip(((q - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)
        c = a + t[:, None] * (b - a)
        d = np.linalg.norm(q - c, axis=1)
        near[d < best], best = c[d < best], np.minimum(best, d)
    arm_part = soft(.19, .25, wide) * soft(.86, .93, z)
    depth = np.median(CO[arm_part > .9][:, 1])
    wide = wide + (wide - near[:, 0]) * .24 * arm_part
    CO[:, 2] += (z - near[:, 1]) * .24 * arm_part * soft(1.36, 1.28, z)
    CO[:, 1] += (CO[:, 1] - depth) * .24 * arm_part
    torso = soft(1.02, 1.22, z) * soft(1.44, 1.36, z) * (1 - arm_part)
    CO[:, 1] += CO[:, 1] * .16 * torso
    wide = wide * (1 + .07 * soft(1.38, 1.42, z) * soft(1.47, 1.43, z))  # neck
    calf = np.exp(-((z - .33) / .10) ** 2) * (z < .6)
    wide = wide + (wide - .16) * .22 * calf
    CO[:, 1] += (CO[:, 1] - .02) * .18 * calf
    outer = np.maximum(soft(.21, .25, wide), soft(1.0, 1.2, z) * soft(1.42, 1.36, z))
    CO[:, 0] = side * (wide + BROAD * outer * soft(.0, .15, wide))
    body.data.vertices.foreach_set("co", CO.ravel())


def on_body(x, z, r=.035):
    """Middle of the body's depth at this height and distance from the centre."""
    near = CO[(np.abs(CO[:, 0] - x) < r) & (np.abs(CO[:, 2] - z) < r)]
    return Vector((x, (near[:, 1].min() + near[:, 1].max()) / 2, z))


J = {  # joints: x and height, measured on each body
    "male": dict(sh=(.175, 1.335), el=(.305, 1.085), wr=(.392, .865), ha=(.43, .74), hip=(.09, .87), kn=(.137, .47), an=(.183, .075)),
    "female": dict(sh=(.155, 1.305), el=(.245, 1.075), wr=(.338, .855), ha=(.385, .73), hip=(.085, .86), kn=(.11, .46), an=(.148, .075)),
}[SEX]
P = {k: on_body(v[0] + (BROAD if k in ("sh", "el", "wr", "ha") else 0), v[1]) for k, v in J.items()}
P["hips"] = on_body(0, .93)
P["abdomen"] = on_body(0, 1.05)
P["chest"] = on_body(0, 1.19)
P["neck"] = on_body(0, 1.405 if SEX == "male" else 1.375)
P["head"] = on_body(0, 1.475 if SEX == "male" else 1.44)
P["toe"] = Vector((P["an"].x + .035, P["an"].y - .17, .02))
HEAD = CO[(CO[:, 2] > P["head"].z + .02) & (np.abs(CO[:, 0]) < .1)]
HC = Vector((0, (HEAD[:, 1].min() + .02 + HEAD[:, 1].max()) / 2, HEAD[:, 2].max() - .115))  # skull centre
FACE = HEAD[:, 1].min()
CHIN = Vector((0, FACE + .035, P["head"].z - .005))

BONES = [  # name, parent, head, tail, name in the capture
    ("hips", None, P["hips"], P["abdomen"], "hip"),
    ("abdomen", "hips", P["abdomen"], P["chest"], "abdomen"),
    ("chest", "abdomen", P["chest"], P["neck"], "chest"),
    ("neck", "chest", P["neck"], P["head"], "neck"),
    ("head", "neck", P["head"], P["head"] + Vector((0, 0, .2)), "head"),
]
for s, k in (("l", 1), ("r", -1)):
    m = lambda n: Vector((P[n].x * k, P[n].y, P[n].z))
    BONES += [
        (s + "Collar", "chest", Vector((.03 * k, P["neck"].y, P["neck"].z - .03)), m("sh"), s + "Collar"),
        (s + "Arm", s + "Collar", m("sh"), m("el"), s + "Shldr"),
        (s + "Fore", s + "Arm", m("el"), m("wr"), s + "ForeArm"),
        (s + "Hand", s + "Fore", m("wr"), m("ha"), s + "Hand"),
        (s + "Thigh", "hips", m("hip"), m("kn"), s + "Thigh"),
        (s + "Shin", s + "Thigh", m("kn"), m("an"), s + "Shin"),
        (s + "Foot", s + "Shin", m("an"), m("toe"), s + "Foot"),
    ]
REST = {b[0]: (b[2], b[3]) for b in BONES}

# ── Costume: meshes that follow one bone, and cloth on simulated chains ─────
V, F, GROUPS = [], [], []  # vertices, faces, per-vertex {bone: weight}


def add(verts, faces, weights):
    n = len(V)
    V.extend(tuple(v) for v in verts)
    F.extend(tuple(i + n for i in f) for f in faces)
    GROUPS.extend(weights if isinstance(weights, list) else [weights] * len(verts))


def ball(c, r, bone, seg=12):
    r = Vector((r, r, r)) if isinstance(r, (int, float)) else Vector(r)
    verts, faces = [], []
    for i in range(seg + 1):
        a = math.pi * i / seg
        for j in range(seg * 2):
            b = math.pi * j / seg
            verts.append((c[0] + r.x * math.sin(a) * math.cos(b), c[1] + r.y * math.sin(a) * math.sin(b), c[2] + r.z * math.cos(a)))
    w = seg * 2
    faces = [(i * w + j, i * w + (j + 1) % w, (i + 1) * w + (j + 1) % w, (i + 1) * w + j) for i in range(seg) for j in range(w)]
    add(verts, faces, {bone: 1})


def tube(points, radii, bone, seg=8, steps=5):
    """Smooth tapering tube through the points."""
    pts = [Vector(p) for p in points]
    line, rad = [], []
    for i in range(len(pts) - 1):
        a, b, c, d = pts[max(0, i - 1)], pts[i], pts[i + 1], pts[min(len(pts) - 1, i + 2)]
        for k in range(steps + (i == len(pts) - 2)):
            t = k / steps
            line.append(.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
            rad.append(radii[i] + (radii[i + 1] - radii[i]) * t)
    verts, side = [], None
    for i, p in enumerate(line):
        d = (line[min(i + 1, len(line) - 1)] - line[max(i - 1, 0)]).normalized()
        side = (side - d * side.dot(d)).normalized() if side else d.orthogonal().normalized()
        up = d.cross(side)
        verts += [p + (side * math.cos(2 * math.pi * j / seg) + up * math.sin(2 * math.pi * j / seg)) * max(rad[i], .0015) for j in range(seg)]
    faces = [(i * seg + j, i * seg + (j + 1) % seg, (i + 1) * seg + (j + 1) % seg, (i + 1) * seg + j) for i in range(len(line) - 1) for j in range(seg)]
    add(verts, faces, {bone: 1})


def plate(outline, bone, frame, thick=.012, smooth=True):
    """Flat shape with a little thickness; `frame` places its 2D points."""
    pts = [Vector((x, y, 0)) for x, y in outline]
    if smooth:
        n = len(pts)
        pts = [.5 * ((2 * pts[i]) + (pts[(i + 1) % n] - pts[i - 1]) * t + (2 * pts[i - 1] - 5 * pts[i] + 4 * pts[(i + 1) % n] - pts[(i + 2) % n]) * t * t
                     + (3 * pts[i] - pts[i - 1] - 3 * pts[(i + 1) % n] + pts[(i + 2) % n]) * t ** 3) for i in range(n) for t in (0, .25, .5, .75)]
    n = len(pts)
    verts = [frame @ (p + Vector((0, 0, z))) for z in (-thick / 2, thick / 2) for p in pts]
    add(verts, [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], {bone: 1})


def skull(theta, phi, out=1.0):
    """Point on the scalp. theta: around (0 is the face, 180 the back), phi: 90 is the top."""
    t, p = math.radians(theta), math.radians(phi)
    return HC + Vector((math.sin(t) * math.cos(p) * .082, -math.cos(t) * math.cos(p) * .104, math.sin(p) * .112)) * out


CLOTHS = []  # name, anchor bone, rest points [column][row], closed


def cloth(name, anchor, rest, closed, around, down, ripple=0.0):
    """Bones run down each column; the mesh between them is smooth."""
    cols, rows = len(rest), len(rest[0]) - 1
    CLOTHS.append((name, anchor, rest, closed))
    span = cols if closed else cols - 1
    verts, weights = [], []
    for v in range(down + 1):
        t = v / down * rows
        r = min(int(t), rows - 1)
        for u in range(around if closed else around + 1):
            s = u / around * span
            c = int(s) if closed else min(int(s), cols - 2)
            f, g = s - c, t - r
            q = [Vector(rest[(c + k) % cols if closed else min(max(c + k, 0), cols - 1)][r]).lerp(Vector(rest[(c + k) % cols if closed else min(max(c + k, 0), cols - 1)][r + 1]), g) for k in (-1, 0, 1, 2)]
            p = .5 * ((2 * q[1]) + (q[2] - q[0]) * f + (2 * q[0] - 5 * q[1] + 4 * q[2] - q[3]) * f * f + (3 * q[1] - q[0] - 3 * q[2] + q[3]) * f ** 3)
            mid = Vector((0, p.y if not closed else P["hips"].y, p.z))
            fold = ripple * (v / down) * math.sin(s * math.tau * 1.5 + .6 * math.sin(s * 2.1))
            verts.append(p + ((p - mid).normalized() if closed else Vector((0, 1, 0))) * fold)
            # Blend with the next bone near its joint, so the cloth bends instead of folding.
            near = g - .5
            other = max(0, min(rows - 1, r + (1 if near > 0 else -1)))
            w2 = abs(near) if other != r else 0
            w = {}
            for cc, wc in ((c % cols, 1 - f), ((c + 1) % cols, f)):
                for rr, wr in ((r, 1 - w2), (other, w2)):
                    if wc * wr > 0:
                        w[f"{name}{cc}_{rr}"] = w.get(f"{name}{cc}_{rr}", 0) + wc * wr
            weights.append(w)
    n = around if closed else around + 1
    add(verts, [(v * n + u, v * n + (u + 1) % n, (v + 1) * n + (u + 1) % n, (v + 1) * n + u) for v in range(down) for u in range(around)], weights)


def skirt(top, bottom, flare, cols=12, rows=4, ripple=.012, name="skirt", bone="hips", margin=.012):
    rest = []
    for c in range(cols):
        a = math.tau * c / cols
        line, wide = [], 0
        for r in range(rows + 1):
            z = top + (bottom - top) * r / rows
            ring = CO[(np.abs(CO[:, 2] - max(z, .8)) < .02) & (np.abs(CO[:, 0]) < (.25 if z < 1.03 else .165))]
            cy = (ring[:, 1].min() + ring[:, 1].max()) / 2
            rx, ry = np.abs(ring[:, 0]).max() + margin, (ring[:, 1].max() - ring[:, 1].min()) / 2 + margin
            wide = max(wide, 1 / math.hypot(math.cos(a) / rx, math.sin(a) / ry))
            d = wide + flare * (r / rows) ** 1.2
            line.append(Vector((math.cos(a) * d, cy + math.sin(a) * d, z)))
        rest.append(line)
    cloth(name, bone, rest, True, cols * 6, rows * 5, ripple)


def cape(left, right, length, cols=5, rows=5, spread=1.25, name="cape"):
    left, right = Vector(left), Vector(right)
    mid = (left + right) / 2
    rest = []
    for c in range(cols):
        a = left.lerp(right, c / (cols - 1))
        rest.append([a + Vector(((a.x - mid.x) * (spread - 1) * r / rows, .10 * r / rows, -length * r / rows)) for r in range(rows + 1)])
    cloth(name, "chest", rest, False, cols * 5, rows * 5, .018)


def hair(count, length, wave, thick, around=(60, 300), bone="head"):
    for i in range(count):
        th = around[0] + (around[1] - around[0]) * (i + .5) / count + rng.uniform(-4, 4)
        a, b = skull(th, 38, 1.0), skull(th, 2, 1.12)
        out = Vector((b.x - HC.x, b.y - HC.y, 0)).normalized()
        pts = [a, b]
        for k in range(1, 5):
            sway = math.sin(k * 2.2 + i * 1.7) * wave
            pts.append(b + Vector((0, 0, -length * k / 4)) + out * (.012 + sway) + Vector((-out.y, out.x, 0)) * sway)
        tube(pts, [thick * .8, thick, thick * 1.05, thick * .95, thick * .7, .002], bone)
    ball(HC + Vector((0, .008, .012)), (.09, .11, .115), bone)


def beard(length, width, locks=9):
    ball(CHIN + Vector((0, .008, .0)), (width * .9, .04, .045), "head")
    for i in range(locks):
        s = (i / (locks - 1) - .5) * 2
        a = CHIN + Vector((s * width, .03 * abs(s), .035 * abs(s)))
        l = length * (1 - .5 * abs(s) ** 1.5) * rng.uniform(.9, 1.1)
        pts = [a + Vector((0, .01, .02))] + [a + Vector((s * width * .10 * k + .008 * math.sin(k * 2 + i), -.012 * math.sin(k * 1.1), -l * k / 4)) for k in range(1, 5)]
        tube(pts, [.02, .021, .017, .011, .001], "head")


def wreath(leaves, size, phi=22, bone="head"):
    for i in range(leaves):
        th = 360 * i / leaves
        c = skull(th, phi, 1.14)
        out = (c - HC).normalized()
        side = Vector((0, 0, 1)).cross(out).normalized()
        x = (side * (.5 if i % 2 else -.5) + Vector((0, 0, 1)) + out * .5).normalized()
        frame = Matrix.Translation(c) @ Matrix((x, x.cross(out).normalized(), out)).transposed().to_4x4()
        plate([(-size * .3, 0), (size * .3, size * .26), (size, 0), (size * .3, -size * .26)], bone, frame, .008)


def frame_at(origin, x, y):
    x = Vector(x).normalized()
    y = (Vector(y) - x * x.dot(Vector(y))).normalized()
    return Matrix.Translation(origin) @ Matrix((x, y, x.cross(y))).transposed().to_4x4()


def wing(origin, out, up, size, bone):
    f = frame_at(origin, out, up)
    for k, (l, a) in enumerate([(1, 62), (.95, 44), (.82, 26), (.66, 8)]):
        ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
        q = lambda x, y: ((x * ca - y * sa) * size * l, (x * sa + y * ca) * size * l)
        plate([q(0, -.07), q(.45, -.12), q(.85, -.08), q(1, .03), q(.75, .1), q(.35, .1), q(0, .07)], bone, f @ Matrix.Translation((0, 0, k * .004)), .008)


HAND = REST["rHand"][0].lerp(REST["rHand"][1], .62)  # what the right hand holds, upright
PROP = None  # how much the prop follows the hand's tilt (0 stays upright)
RAISED = []  # frames in which Zeus's right fist is up, clear of his head

if GOD == "zeus":
    skirt(1.0, .66, .018, cols=12, rows=4, margin=.004)
    tube([(.21, -.11, 1.22), (.20, -.08, 1.33), (.19, .0, 1.40), (.16, .10, 1.35)], [.03, .042, .045, .04], "chest")
    tube([(.18, -.09, 1.27), (.08, -.145, 1.18), (-.05, -.14, 1.08), (-.15, -.06, 1.01)], [.026, .022, .018, .014], "abdomen")
    # Wavy hair down to the neck and a laurel wreath: spikes on a round head look like a helmet.
    hair(17, .13, .017, .017, (70, 290))
    ball(HC + Vector((0, .004, .008)), (.080, .102, .112), "head")
    beard(.21, .05, 11)
    for i in range(15):  # laurel, open at the front, its leaves pointing up and forward
        for s in (-1, 1):
            c = skull(s * (18 + i * 10.5), 34 - i * .9, 1.07)
            out = Vector((c.x - HC.x, c.y - HC.y, 0)).normalized()
            ahead = Vector((0, 0, 1)).cross(out) * -s
            l = .064 - .012 * abs(i - 7) / 7
            for up in (.95, .1):
                plate([(0, 0), (l * .45, l * .24), (l, 0), (l * .45, -l * .24)], "head", frame_at(c, ahead + Vector((0, 0, up)) + out * .30, out.cross(ahead)), .007)
    PROP = 0
    f = Matrix.Translation(HAND) @ Matrix.Rotation(math.pi / 2, 4, "X") @ Matrix.Scale(.95, 4)
    plate([(.05, .40), (-.105, .02), (-.015, .035), (-.06, -.38), (.115, .055), (.02, .045)], "prop", f, .025, False)
elif GOD == "poseidon":
    PROP = .3
    skirt(1.0, .60, .06, cols=12, rows=4)
    hair(15, .22, .02, .024)
    beard(.20, .055)
    # A round crown of pearls: any spike would read as a horn from the side.
    tube([skull(i * 360 / 18, 30, 1.12) for i in range(19)], [.013] * 19, "head", seg=6)
    for i in range(18):
        ball(skull(i * 360 / 18, 30, 1.12) + Vector((0, 0, .024)), .017, "head", 6)
    # A classical trident: straight prongs with leaf-shaped points on a square base. Curved
    # prongs with barbs would make him look like a devil.
    tube([HAND + Vector((0, 0, -.72)), HAND, HAND + Vector((0, 0, .72))], [.014, .015, .015], "prop")
    ball(HAND + Vector((0, 0, -.73)), (.024, .024, .032), "prop", 8)
    top = HAND + Vector((0, 0, .74))
    ball(top - Vector((0, 0, .075)), (.030, .030, .016), "prop", 8)
    ball(top - Vector((0, 0, .03)), (.026, .026, .036), "prop", 8)
    up = lambda x, z: frame_at(top + Vector((x, 0, z)), (0, 0, 1), (1, 0, 0))
    plate([(-.012, -.135), (.022, -.135), (.022, .135), (-.012, .135)], "prop", up(0, .015), .03, False)
    for x in (-1, 0, 1):
        length = .30 if x == 0 else .20
        tube([top + Vector((x * .12, 0, 0)), top + Vector((x * .12, 0, length))], [.014, .012], "prop")
        plate([(0, .012), (.045, .036), (.09, .026), (.155, 0), (.09, -.026), (.045, -.036), (0, -.012)], "prop", up(x * .12, length - .01), .014, False)
    for s in (-1, 1):  # a breaking wave under each side
        curl = [top + Vector((s * (.075 + (.052 - .006 * k) * math.cos(-.5 * math.pi + k * .8) - .012), 0, -.045 + (.045 - .005 * k) * math.sin(-.5 * math.pi + k * .8))) for k in range(7)]
        tube([top + Vector((s * .015, 0, -.085))] + curl, [.010] * 6 + [.008, .006], "prop", 6)
elif GOD == "dionysus":
    PROP = 0
    skirt(1.13, .56, .04, cols=12, rows=5, margin=.018)
    tube([(.17, -.09, 1.30), (.05, -.13, 1.27), (-.10, -.12, 1.20), (-.19, -.04, 1.12)], [.03, .034, .034, .03], "chest")
    hair(13, .09, .016, .024)
    beard(.07, .05, 7)
    wreath(16, .075, 26)
    for s in (-1, 1):  # bunches of grapes over the ears
        for k in range(11):
            r = int((math.sqrt(8 * k + 1) - 1) / 2)
            c = skull(s * 78, 18, 1.28) + Vector((s * .004 * (3 - r), (k - r * (r + 1) / 2 - r / 2) * .03, -.028 * (3 - r) * -1 - .05))
            ball(c + Vector((0, 0, -.03 * (3 - r) + .03)), .018, "head", 6)
    cup = HAND + Vector((0, 0, .02))
    prof = [(.045, -.05), (.012, -.035), (.010, .02), (.03, .035), (.085, .06), (.10, .10), (.092, .10), (.07, .066), (.001, .05)]
    n = 20
    add([(cup.x + r * math.cos(math.tau * j / n), cup.y + r * math.sin(math.tau * j / n), cup.z + z) for r, z in prof for j in range(n)],
        [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(len(prof) - 1) for j in range(n)], {"prop": 1})
    for s in (-1, 1):
        tube([cup + Vector((s * .09, 0, .09)), cup + Vector((s * .135, 0, .085)), cup + Vector((s * .11, 0, .05)), cup + Vector((s * .06, 0, .045))], [.006] * 4, "prop", 6)
elif GOD == "athena":
    skirt(1.08, .05, .10, cols=14, rows=7, ripple=.018, margin=.006)
    skirt(1.12, .86, .035, cols=12, rows=2, ripple=.014, name="fold", bone="abdomen", margin=.012)
    for s in (-1, 1):  # gathered cloth on the shoulders
        tube([(s * .10, -.10, 1.24), (s * .12, -.055, 1.33), (s * .12, .02, 1.36), (s * .10, .07, 1.28)], [.03, .024, .024, .03], "chest")
    hair(7, .20, .014, .018, (135, 225))
    ball(HC + Vector((0, .005, .018)), (.090, .112, .114), "head")  # helmet
    tube([skull(-62, 6, 1.16), skull(-30, 26, 1.2), skull(0, 32, 1.3), skull(30, 26, 1.2), skull(62, 6, 1.16)], [.010, .013, .016, .013, .010], "head")
    arc = [(-math.cos(a) * 1, math.sin(a)) for a in np.linspace(math.radians(42), math.radians(200), 14)]
    inner = [(HC.y + x * .11, HC.z + .02 + y * .145) for x, y in arc]
    outer = [(HC.y + x * (.20 + .09 * k / 13) + .01, HC.z + .05 + y * (.25 + .02 * k / 13)) for k, (x, y) in enumerate(arc)]
    tail = [(HC.y + .36, HC.z - .24), (HC.y + .25, HC.z - .16)]
    plate(outer + tail + inner[::-1], "head", Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1))), .035)
elif GOD == "hermes":
    skirt(1.0, .69, .03, cols=12, rows=4)
    cape((.08, .10, 1.36), (-.08, .10, 1.36), .36, cols=3, rows=4, spread=1.3)
    tube([(.16, .06, 1.37), (.10, -.07, 1.37), (0, -.11, 1.34), (-.10, -.07, 1.37), (-.16, .06, 1.37)], [.026] * 5, "chest")
    hair(13, .05, .012, .02)
    n = 28  # the traveller's hat
    prof = [(.19, .0), (.185, .012), (.10, .035), (.092, .07), (.06, .105), (.001, .115)]
    tilt = Matrix.Translation(HC + Vector((0, .012, .045))) @ Matrix.Rotation(-.12, 4, "X")
    add([tilt @ Vector((r * math.cos(math.tau * j / n), r * 1.05 * math.sin(math.tau * j / n), z)) for r, z in prof for j in range(n)],
        [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(len(prof) - 1) for j in range(n)], {"head": 1})
    for s in (-1, 1):
        wing(HC + Vector((s * .09, .02, .09)), (s, .35, .1), (0, 0, 1), .21, "head")
        side = "l" if s > 0 else "r"
        an = REST[side + "Foot"][0]
        for k in (-1, 1):
            wing(an + Vector((k * .04, .035, .035)), (k * .8, .7, 0), (0, 0, 1), .15, side + "Shin")

if PROP is not None:
    BONES.append(("prop", "rHand", HAND, HAND + Vector((0, 0, .15)), None))
    REST["prop"] = (HAND, HAND + Vector((0, 0, .15)))
for name, anchor, rest, _ in CLOTHS:
    for c, line in enumerate(rest):
        for r in range(len(line) - 1):
            b = f"{name}{c}_{r}"
            BONES.append((b, anchor if r == 0 else f"{name}{c}_{r - 1}", Vector(line[r]), Vector(line[r + 1]), None))
            REST[b] = (Vector(line[r]), Vector(line[r + 1]))

# ── Skeleton and skin ──────────────────────────────────────────────────────
arm = bpy.data.armatures.new(GOD)
rig = bpy.data.objects.new(GOD + "Rig", arm)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
for name, parent, head, tail, src in BONES:
    e = arm.edit_bones.new(name)
    e.head, e.tail = head, tail
    e.use_deform = src is not None  # only the body's own bones take part in the automatic skin
    if parent:
        e.parent = arm.edit_bones[parent]
bpy.ops.object.mode_set(mode="OBJECT")
body.select_set(True)
bpy.ops.object.parent_set(type="ARMATURE_AUTO")
loose = sum(1 for v in body.data.vertices if not v.groups)
print("vertices without a bone:", loose)
for b in arm.bones:
    b.use_deform = True

me = bpy.data.meshes.new("costume")
me.from_pydata(V, [], F)
costume = bpy.data.objects.new("costume", me)
scene.collection.objects.link(costume)
groups = {}
for i, w in enumerate(GROUPS):
    for b, x in w.items():
        if b not in groups:
            groups[b] = costume.vertex_groups.new(name=b)
        groups[b].add([i], x, "REPLACE")
bpy.ops.object.select_all(action="DESELECT")
costume.select_set(True)
body.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()

# ── The dance ──────────────────────────────────────────────────────────────
mine = {b.name: b.matrix_local.to_3x3() for b in arm.bones}
PARENT = {b[0]: b[1] for b in BONES}


def captured(motion):
    clip, start, end, face, room = motion
    before = set(bpy.data.objects)
    bpy.ops.wm.fbx_import(filepath=os.path.join(HERE, "sources", f"cmu_{clip}.fbx"))
    src = next(o for o in set(bpy.data.objects) - before if o.type == "ARMATURE")
    world = src.matrix_world
    NAMES = [b[0] for b in BONES if b[4]]
    SRC = {b[0]: b[4] for b in BONES if b[4]}


    def direction(bone):
        b = src.data.bones[bone]
        child = {"Shldr": "ForeArm", "ForeArm": "Hand", "Hand": "Mid1", "Thigh": "Shin", "Shin": "Foot"}.get(bone[1:])
        tail = src.data.bones[bone[0] + child].head_local if child else b.tail_local
        return (world.to_3x3() @ (tail - b.head_local)).normalized()


    rest3 = {n: (world @ src.data.bones[SRC[n]].matrix_local).to_3x3().normalized() for n in NAMES}
    align = {n: ((REST[n][1] - REST[n][0]).normalized().rotation_difference(direction(SRC[n])).to_matrix() if n[1:] in ("Arm", "Fore", "Hand", "Thigh", "Shin", "Foot") else Matrix.Identity(3)) for n in NAMES}
    leg = lambda a, b, c: (a - b).length + (b - c).length
    sb = {n: world @ src.data.bones[n].head_local for n in ("lThigh", "lShin", "lFoot")}
    SCALE = leg(P["hip"], P["kn"], P["an"]) / leg(sb["lThigh"], sb["lShin"], sb["lFoot"])

    BLEND = 12
    parts = start if end is None else None
    lo, hi = (parts[0][0] - BLEND, parts[-1][1]) if parts else (start[0], end[1])
    delta, root = [], []  # how far each bone turned from its rest pose; where the hips are
    for f in range(lo, hi + 1):
        scene.frame_set(f)
        delta.append({n: ((world @ src.pose.bones[SRC[n]].matrix).to_3x3().normalized() @ rest3[n].inverted()).to_quaternion() for n in NAMES})
        root.append((world @ src.pose.bones["hip"].head) * SCALE)


    def yaw(q):
        v = q @ Vector((0, -1, 0))
        return math.atan2(v.x, -v.y)


    if parts:
        poses, places, ready = [], [], []
        for a, b, aside in parts:  # each part faces us and is centred on its own
            turn = [yaw(d["hips"]) for d in delta[a - lo:b - lo]]
            fix = Quaternion((0, 0, 1), -math.atan2(np.sin(turn).mean(), np.cos(turn).mean()) + math.radians(face + aside))
            spot = sum((root[f - lo] for f in range(a, b)), Vector()) / (b - a)
            ready.append((a, b - a, fix, Vector((spot.x, spot.y, 0))))
        at = lambda part, f: ({n: part[2] @ delta[part[0] + f - lo][n] for n in NAMES}, part[2] @ (root[part[0] + f - lo] - part[3]))
        for i, part in enumerate(ready):
            for f in range(part[1]):
                pose, pos = at(part, f)
                left = part[1] - f
                if left <= BLEND:  # slide into the frames that lead to the next part
                    t = (BLEND - left + 1) / (BLEND + 1)
                    t = t * t * (3 - 2 * t)
                    after, there = at(ready[(i + 1) % len(ready)], -left)
                    for n in NAMES:
                        pose[n] = pose[n].slerp(after[n] if pose[n].dot(after[n]) > 0 else -after[n], t)
                    pos = pos.lerp(there, t)
                poses.append(pose)
                places.append(pos)
        N = len(poses)
        print(f"medley: {N / FPS:.1f} s")
    else:
        level = [[Quaternion((0, 0, 1), -yaw(d["hips"])) @ d[n] for n in NAMES] for d in delta]
        A = np.array([[q[:] for q in p] for p in level])

        def distance(i, j):
            return sum(np.mean(1 - np.abs(np.sum(A[i + k] * A[j + k], axis=1))) for k in (-3, 0, 3))

        best = min((distance(i, j), i, j) for i in range(3, start[1] - lo + 1) for j in range(end[0] - lo, hi - lo - 2))
        _, i0, i1 = best
        N = i1 - i0
        print(f"loop {i0 + lo}–{i1 + lo}: {N / FPS:.1f} s, mismatch {best[0]:.4f}")

        yaws = np.unwrap([yaw(d["hips"]) for d in delta[i0:i1 + 1]])
        turns = round((yaws[-1] - yaws[0]) / math.tau) * math.tau
        drift = (yaws[-1] - yaws[0] - turns) / N
        flat = yaws - drift * np.arange(N + 1)
        mean = math.atan2(np.sin(flat).mean(), np.cos(flat).mean()) if abs(turns) < 1 else flat[0]
        poses, places = [], []
        for k in range(N):
            fix = Quaternion((0, 0, 1), -(drift * k) - mean + math.radians(face))
            pose = {n: fix @ delta[i0 + k][n] for n in NAMES}
            pos = Vector(root[i0 + k])
            if k >= N - BLEND and i0 - (N - k) >= 0:  # slide into the frames that lead to the start
                t = (k - (N - BLEND) + 1) / (BLEND + 1)
                t = t * t * (3 - 2 * t)
                fix2 = Quaternion((0, 0, 1), drift * (N - k) * 1.0 - mean + math.radians(face))
                for n in NAMES:
                    b = fix2 @ delta[i0 + k - N][n]
                    pose[n] = pose[n].slerp(b if pose[n].dot(b) > 0 else -b, t)
                pos.z = pos.z * (1 - t) + root[i0 + k - N].z * t
            poses.append(pose)
            places.append(pos)
        R = np.array([p[:] for p in places])
        trend = (Vector(root[i1]) - Vector(root[i0])) / N
        spin = Quaternion((0, 0, 1), -mean + math.radians(face))
        R[:, :2] -= np.outer(np.arange(N), [trend.x, trend.y])
        R[:, :2] -= (R[:, :2].max(0) + R[:, :2].min(0)) / 2
        places = [spin @ Vector(p) for p in R]
    for p in places:  # the stage is small
        p.x, p.y = room * math.tanh(p.x / room), room * math.tanh(p.y / room)

    BODY = [b[0] for b in BONES if b[4]]


    def solve(k):
        """Global matrix of every body bone at frame k."""
        out = {}
        for n in BODY:
            m = poses[k][n].to_matrix() @ align[n] @ mine[n]
            if PARENT[n]:
                par = PARENT[n]
                head = out[par] @ (arm.bones[par].matrix_local.inverted() @ REST[n][0])
            else:
                head = places[k]
            out[n] = Matrix.Translation(head) @ m.to_4x4()
        return out


    frames = [solve(k) for k in range(N)]
    low = np.array([min(min((f[s + "Foot"].translation.z - .07), (f[s + "Foot"] @ Vector((0, arm.bones[s + "Foot"].length, 0))).z - .02) for s in "lr") for f in frames])
    # Feet on the ground: follow the lowest foot, but leave real jumps alone.
    wide = np.concatenate([low, low, low])
    floor = np.array([np.percentile(wide[N + k - 9:N + k + 10], 25) for k in range(N)])
    floor = np.array([np.mean(np.take(floor, range(k - 5, k + 6), mode="wrap")) for k in range(N)])
    for k, f in enumerate(frames):
        for m in f.values():
            m.translation.z -= floor[k]
    bpy.data.objects.remove(src)
    return frames, N


def perform(label, motion, wind=0.0):
    """One motion of the god with his clothes and what he carries, as an action. `wind` blows
    from the front, for someone on the move."""
    RAISED.clear()
    frames, N = captured(motion)

    for k, f in enumerate(frames):
        if GOD == "zeus":
            fist = f["rHand"] @ Vector((0, arm.bones["rHand"].length * .6, 0))
            aside = abs(fist.x - f["head"].translation.x)
            f["prop"] = Matrix.Translation(fist) @ mine["prop"].to_4x4()
            RAISED.append(fist.z > f["head"].translation.z + .05 and aside > .2)
        elif PROP is not None:
            hand = f["rHand"] @ arm.bones["rHand"].matrix_local.inverted()
            q = Quaternion().slerp(hand.to_quaternion(), PROP)
            f["prop"] = Matrix.Translation(hand @ HAND) @ (q.to_matrix() @ mine["prop"]).to_4x4()

    if RAISED:  # the bolt floats around him, flies into the fist when that stays up, and floats back
        held = [any(all(RAISED[(k + a + b) % N] for b in range(5)) for a in range(-4, 1)) for k in range(N)]
        FLY = 10  # frames on the way
        for k, f in enumerate(frames):
            near = max([1 - min((k - j) % N, (j - k) % N) / FLY for j in range(N) if held[j]] + [0])
            near = near * near * (3 - 2 * near)
            t = math.tau * k / N
            # A slow arc from one side over his head to the other, twice per dance; it is on the
            # side of the raised fist when he needs it.
            way = 2 * math.tau * (k - 28) / N
            x, z = -.50 * math.cos(way), 1.80 + .40 * math.sin(way) ** 2
            beside = Vector((x + .03 * math.sin(5 * t), -.05, z + .05 * math.sin(7 * t)))
            lean = Matrix.Rotation((.38 * math.sin(way) + .10 * math.sin(6 * t)) * (1 - near), 4, "Y")
            f["prop"] = Matrix.Translation(beside.lerp(f["prop"].translation, near)) @ lean @ mine["prop"].to_4x4()

    # Cloth: chains of points hanging from the body, pushed out by the legs and torso.
    SUB = 6
    DT = 1 / FPS / SUB


    def lerp_m(a, b, t):
        return Matrix.LocRotScale(a.translation.lerp(b.translation, t), a.to_quaternion().slerp(b.to_quaternion(), t), None)


    for name, anchor, rest, closed in CLOTHS:
        cols, rows = len(rest), len(rest[0]) - 1
        X = np.array([[p[:] for p in line] for line in rest])
        inv = np.array(arm.bones[anchor].matrix_local.inverted())
        local = np.einsum("ij,crj->cri", inv[:3, :3], X) + inv[:3, 3]
        down = np.linalg.norm(X[:, 1:] - X[:, :-1], axis=2)
        pair = [(c, (c + 1) % cols) for c in range(cols if closed else cols - 1)]
        across = np.array([np.linalg.norm(X[a] - X[b], axis=1) for a, b in pair])
        limbs = [(s + n, r0, r1) for s in "lr" for n, r0, r1 in (("Thigh", .095, .07), ("Shin", .068, .05))]
        limbs += [("chest", .13, .12), ("abdomen", .13, .13), ("hips", .13, .13)] if not closed else [("hips", .12, .12)]
        if GOD == "dionysus":
            limbs.append(("abdomen", .19, .19))

        def goal(m):
            m = np.array(m)
            return np.einsum("ij,crj->cri", m[:3, :3], local) + m[:3, 3]

        pos = goal(frames[0][anchor])
        old = pos.copy()
        stiff = np.linspace(1, 0, rows + 1)[None, :, None] ** 2 * .10 + .006
        saved = [None] * N
        for step in range(3 * N * SUB):  # the third round is kept: by then the loop repeats itself
            k, t = (step // SUB) % N, (step % SUB) / SUB
            fa, fb = frames[k], frames[(k + 1) % N]
            if step % SUB == 0:
                saved[k] = pos.copy()
            want = goal(lerp_m(fa[anchor], fb[anchor], t))
            caps = []
            for b, r0, r1 in limbs:
                m = lerp_m(fa[b], fb[b], t)
                caps.append((np.array(m.translation), np.array(m @ Vector((0, arm.bones[b].length, 0))), r0, r1))
            vel = np.clip((pos - old) * .965, -.022, .022)
            old = pos.copy()
            pos = pos + vel + np.array([0, wind, -14.0]) * DT * DT
            pos += (want - pos) * stiff
            for _ in range(5):
                pos[:, 0] = want[:, 0]
                for a, b, r0, r1 in caps:
                    ab = b - a
                    u = np.clip(((pos - a) @ ab) / (ab @ ab), 0, 1)
                    away = pos - (a + u[..., None] * ab)
                    d = np.linalg.norm(away, axis=2) + 1e-9
                    push = np.maximum(0, r0 + (r1 - r0) * u + .012 - d)
                    pos += away / d[..., None] * push[..., None]
                for i, (a, b) in enumerate(pair):
                    e = pos[b] - pos[a]
                    d = np.linalg.norm(e, axis=1) + 1e-9
                    c = (e * ((d - np.clip(d, across[i] * .55, across[i] * 1.15)) / d * .5)[:, None])
                    pos[a] += c
                    pos[b] -= c
                for r in range(rows):
                    e = pos[:, r + 1] - pos[:, r]
                    d = np.linalg.norm(e, axis=1) + 1e-9
                    pos[:, r + 1] -= e * ((d - down[:, r]) / d)[:, None]
                pos[..., 2] = np.maximum(pos[..., 2], .015)
        for k, f in enumerate(frames):
            turn = f[anchor].to_quaternion() @ mine[anchor].to_quaternion().inverted()
            for c in range(cols):
                head = f[anchor] @ (arm.bones[anchor].matrix_local.inverted() @ Vector(rest[c][0]))
                for r in range(rows):
                    b = f"{name}{c}_{r}"
                    d = Vector(saved[k][c, r + 1] - saved[k][c, r]).normalized()
                    was = turn @ (REST[b][1] - REST[b][0]).normalized()
                    q = was.rotation_difference(d) @ turn
                    f[b] = Matrix.Translation(head) @ (q.to_matrix() @ mine[b]).to_4x4()
                    head = head + d * (REST[b][1] - REST[b][0]).length

    # Write it on the skeleton.
    rig.animation_data_clear()
    last = {}
    for k in range(N + 1):
        f = frames[k % N]
        for name, parent, *_ in BONES:
            pb = rig.pose.bones[name]
            r = arm.bones[name].matrix_local
            if parent:
                basis = (arm.bones[parent].matrix_local.inverted() @ r).inverted() @ f[parent].inverted() @ f[name]
            else:
                basis = r.inverted() @ f[name]
            q = basis.to_quaternion()
            if name in last and last[name].dot(q) < 0:
                q.negate()
            last[name] = q
            pb.rotation_quaternion = q
            pb.keyframe_insert("rotation_quaternion", frame=k)
            if not parent or name == "prop":
                pb.location = basis.translation
                pb.keyframe_insert("location", frame=k)
    action = rig.animation_data.action
    action.name = label
    return action, N


# What the captures brought along goes first; then the god's own motions.
steps = perform("skip", SKIP, 7.0)[0] if SKIP else None
dance, N = perform("dance", DANCE)
for a in list(bpy.data.actions):
    if a not in (dance, steps):
        bpy.data.actions.remove(a)
if steps:
    track = rig.animation_data.nla_tracks.new()
    track.name = "skip"
    track.strips.new("skip", 0, steps)
    track.mute = True
scene.frame_start, scene.frame_end = 0, N

mat = bpy.data.materials.new("Shadow")
body.data.materials.clear()
body.data.materials.append(mat)
bpy.ops.object.select_all(action="DESELECT")
rig.select_set(True)
body.select_set(True)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_normals=False, export_texcoords=False, export_materials="NONE",
                          export_animations=True, export_frame_step=1, export_optimize_animation_size=True,
                          export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6)
print("DONE", GOD, os.path.getsize(OUT) // 1024, "kB", len(body.data.vertices), "vertices", len(BONES), "bones")

if PREVIEW:
    if "--skip" in ARGS:
        rig.animation_data.action, N = steps, int(steps.frame_range[1])
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "FLAT"
    scene.display.shading.color_type = "SINGLE"
    scene.display.shading.single_color = (0, 0, 0)
    scene.world = bpy.data.worlds.new("w")
    scene.world.color = (.75, .6, .4)
    scene.render.resolution_x = scene.render.resolution_y = 260
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c"))
    scene.collection.objects.link(cam)
    cam.data.type, cam.data.ortho_scale = "ORTHO", 2.25
    cam.location, cam.rotation_euler = (0, -8, 1.05), (math.pi / 2, 0, 0)
    if "--skip" in ARGS:  # from the side
        cam.location, cam.rotation_euler = (8, 0, 1.05), (math.pi / 2, 0, math.pi / 2)
    scene.camera = cam
    for i in range(12):
        scene.frame_set(int(N * i / 12))
        scene.render.filepath = os.path.join(PREVIEW, f"{GOD}{i:02}.png")
        bpy.ops.render.render(write_still=True)
