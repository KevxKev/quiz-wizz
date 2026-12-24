"""The plan of the Library of the Muses, shared by its outside (build_gateway.py: Vault) and its
inside (build_muses.py), so that both are one building. Measures are those of the gate in front of
it: the doors are 9.2 wide and 13.5 high, the floor lies at 1.2, y leads inwards.

A nave behind the doors leads into a round, domed hall of twelve bays. Bays are named by the
direction in which they lie, in degrees: 0 is straight ahead, -90 to the left. LIBRARY in
components/olympus3d/layout.ts repeats these numbers."""
import math

import kit
from kit import Builder
from mathutils import Matrix, Vector

CY = 34.0                              # centre of the round hall
FLOOR = 1.2
INNER, OUTER = 12.9, 13.9              # its wall
NAVE = 10.8                            # half width of the nave, wall to wall
DRUM = 20.2                            # where the dome begins
ENTRY = 45                             # half of the opening towards the nave, in degrees
GREAT = (-60, -30, 0)                  # bays with a window from the floor to the drum
DESK = -120                            # the bay of the Scriptorium: it looks at the great temple
SHELVES = (30, 60, 90, 120, -90)       # bays with books, and a small window above them
GREAT_HOLE = (2.3, 3.6, 13.4)          # half width, sill, spring of the arch
SMALL_HOLE = (1.75, 13.7, 14.6)
ROOM = (3.9, 13.4, 20.6, 9.3)          # the Scriptorium: half width, from, to, where its vault begins
ROOM_HOLE = (2.75, 4.5, 8.0)


def bay(a):
    """The place of a bay: x across, y outwards from the middle of the hall."""
    return Matrix.Translation((0, CY, 0)) @ Matrix.Rotation(-math.radians(a), 4, "Z")


def put(target, part, matrix):
    """Adds what `part` has collected, moved by `matrix`."""
    ob = part.build("part", [])
    ob.data.transform(matrix)
    target.bm.from_mesh(ob.data)
    data = ob.data
    kit.bpy.data.objects.remove(ob)
    kit.bpy.data.meshes.remove(data)


class Shell(Builder):
    """Walls that are seen from one side only: every face is told which way it looks."""

    def face(self, points, toward, mat=0, smooth=False):
        f = self.bm.faces.new([self.bm.verts.new(p) for p in points])
        f.normal_update()
        if f.normal.dot(Vector(toward)) < 0:
            f.normal_flip()
        f.material_index, f.smooth = mat, smooth

    def build_as_is(self, name, mats):
        """Without asking Blender which side is outside."""
        me = kit.bpy.data.meshes.new(name)
        self.bm.to_mesh(me)
        self.bm.free()
        for m in mats:
            me.materials.append(m)
        ob = kit.bpy.data.objects.new(name, me)
        kit.scene.collection.objects.link(ob)
        return ob

    def weld(self):
        kit.bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts, dist=.0005)


def arch(hole, u):
    """Lower and upper edge of an arched opening at `u` from its middle; None beside it."""
    w, sill, spring = hole
    return None if abs(u) >= w - 1e-6 else (sill, spring + math.sqrt(max(0, w * w - u * u)))


def across(half, hole, steps=22):
    """Where a wall with an opening is divided."""
    w = hole[0]
    inside = [w * -math.cos(math.pi * i / steps) for i in range(steps + 1)]
    return [-half, *inside, half]


def pierced(shell, put_at, half, z0, z1, hole, look, depth, mat=0):
    """A wall between z0 and z1 with an arched opening. `put_at(u, d, z)`: the point `u` across, `d`
    behind its face. `look`: which way it faces, from put_at. `depth`: how far its sides go back."""
    us = across(half, hole)
    mid = (hole[1] + hole[2]) / 2
    for a, b in zip(us, us[1:]):
        edge = [arch(hole, u) or ((hole[1], hole[2]) if abs(abs(u) - hole[0]) < 1e-6 else None) for u in (a, b)]
        toward = look((a + b) / 2)
        if None in edge:
            shell.face([put_at(a, 0, z0), put_at(b, 0, z0), put_at(b, 0, z1), put_at(a, 0, z1)], toward, mat)
            continue
        (l0, h0), (l1, h1) = edge
        if l0 > z0 + 1e-4:
            shell.face([put_at(a, 0, z0), put_at(b, 0, z0), put_at(b, 0, l1), put_at(a, 0, l0)], toward, mat)
            shell.face([put_at(a, 0, l0), put_at(b, 0, l1), put_at(b, depth, l1), put_at(a, depth, l0)], (0, 0, 1), mat)
        shell.face([put_at(a, 0, h0), put_at(b, 0, h1), put_at(b, 0, z1), put_at(a, 0, z1)], toward, mat)
        c = Vector(put_at(0, 0, mid)) - Vector(put_at((a + b) / 2, 0, (h0 + h1) / 2))
        shell.face([put_at(a, 0, h0), put_at(b, 0, h1), put_at(b, depth, h1), put_at(a, depth, h0)], c, mat, True)
    for s in (-1, 1):
        u = s * hole[0]
        shell.face([put_at(u, 0, hole[1]), put_at(u, depth, hole[1]), put_at(u, depth, hole[2]), put_at(u, 0, hole[2])],
                   Vector(put_at(0, 0, mid)) - Vector(put_at(u, 0, mid)), mat)


def pane(shell, put_at, hole, d, toward):
    """What fills an opening."""
    us = across(hole[0], hole)[1:-1]
    for a, b in zip(us, us[1:]):
        (l0, h0), (l1, h1) = [arch(hole, u) or (hole[1], hole[2]) for u in (a, b)]
        shell.face([put_at(a, d, l0), put_at(b, d, l1), put_at(b, d, h1), put_at(a, d, h0)], toward)


def curved(a, r, inwards):
    """`put_at` and `look` for the round wall at the bay `a`."""
    m, back = bay(a), 1 if inwards else -1

    def put_at(u, d, z):
        t, q = u / r, r + back * d
        return m @ Vector((math.sin(t) * q, math.cos(t) * q, z))

    def look(u):
        t = u / r
        return m.to_3x3() @ (Vector((math.sin(t), math.cos(t), 0)) * -back)
    return put_at, look


def tracery(gold, put_at, hole, d, thick=.05):
    """Golden bars and an astrolabe in a window."""
    w, sill, spring = hole
    rim = [(-w, sill), (-w, spring)] + [(-w * math.cos(math.pi * i / 24), spring + w * math.sin(math.pi * i / 24)) for i in range(25)] + [(w, spring), (w, sill), (-w, sill)]
    gold.tube([put_at(u * .985, d, z) for u, z in rim], thick * 1.7, seg=6)
    if spring - sill > 3:
        for u in (-w / 3, w / 3):
            gold.tube([put_at(u, d, sill), put_at(u, d, spring - w * .55)], thick, seg=6)
        rows = max(2, round((spring - sill) / 2.4))
        for i in range(1, rows):
            z = sill + (spring - sill) * i / rows
            gold.tube([put_at(-w, d, z), put_at(w, d, z)], thick, seg=6)
    for q in (.92, .60, .24) if w > 2 else (.62,):
        gold.tube([put_at(math.sin(math.pi * i / 24) * w * q, d, spring + math.cos(math.pi * i / 24) * w * q * .99) for i in range(49)], thick * (1.2 if q > .5 else .9), seg=6)
    for i in range(12):
        a, q0, q1 = math.pi * i / 6, .60, .92 if i % 3 == 0 else .74
        if w > 2:
            gold.tube([put_at(math.sin(a) * w * q, d, spring + math.cos(a) * w * q) for q in (q0, q1)], thick * .7, seg=5)
