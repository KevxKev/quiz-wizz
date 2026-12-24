"""Renders the small objects of the phone screens: the player's brazier, the chalice of the
Worthy vote and the champion's laurel crown. They use the materials and shapes of the 3D world.

Run from the repo root:
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b --factory-startup \
      -P art/olympus/build_phone.py -- <folder for the PNG files>

make_phone_art.mjs turns them, and pictures of the real 3D places, into public/olympus/phone/.
"""
import math
import os
import random
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
from kit import AMETHYST, ARGS, GOLD, LAPIS, Builder, laurel, scene, star  # noqa: E402

random.seed(5)
OUT = ARGS[0]
scene.render.engine = "CYCLES"
scene.cycles.samples = 96
scene.cycles.use_denoising = True
scene.render.film_transparent = True
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.view_settings.view_transform = "Standard"

# A night sky with a bright horizon, so that gold has something to reflect.
world = bpy.data.worlds.new("Night")
scene.world = world
world.use_nodes = True
nodes, links = world.node_tree.nodes, world.node_tree.links
background = next(n for n in nodes if n.type == "BACKGROUND")
coord, split, ramp = nodes.new("ShaderNodeTexCoord"), nodes.new("ShaderNodeSeparateXYZ"), nodes.new("ShaderNodeValToRGB")
links.new(coord.outputs["Generated"], split.inputs[0])
links.new(split.outputs["Z"], ramp.inputs[0])
links.new(ramp.outputs[0], background.inputs[0])
for at, colour in ((0.0, (.03, .04, .14)), (.42, (.10, .14, .42)), (.52, (.55, .62, .95)), (.62, (.12, .13, .42)), (1.0, (.03, .02, .12))):
    e = ramp.color_ramp.elements.new(at) if at not in (0.0, 1.0) else ramp.color_ramp.elements[0 if at == 0 else -1]
    e.color = (*colour, 1)
background.inputs[1].default_value = .75


def lamp(name, at, size, power, colour, target=(0, 0, 0)):
    data = bpy.data.lights.new(name, "AREA")
    data.size, data.energy, data.color = size, power, colour
    ob = bpy.data.objects.new(name, data)
    ob.location = at
    ob.rotation_euler = (Vector(target) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(ob)
    return ob


moon = lamp("Moon", (-5, -5, 5), 3, 420, (.72, .82, 1))
rim = lamp("Rim", (4, 4, 3), 3, 320, (.62, .52, 1))
card = lamp("Card", (3.5, -5, 1.5), 2.5, 170, (1, .86, .66))
fire = lamp("Fire", (0, -.1, 1.9), .7, 0, (1, .55, .18), (0, 0, 0))

camera = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
camera.data.type = "ORTHO"
scene.collection.objects.link(camera)
scene.camera = camera


def veined(name, tint):
    """The marble of the 3D world, projected onto the object."""
    m = kit.material(name, tint, rough=.45)
    n, l = m.node_tree.nodes, m.node_tree.links
    image, where, mix = n.new("ShaderNodeTexImage"), n.new("ShaderNodeTexCoord"), n.new("ShaderNodeMixRGB")
    image.image = bpy.data.images.load(os.path.join(kit.OUT, "marble.webp"))
    image.projection, image.projection_blend = "BOX", .3
    mix.blend_type, mix.inputs[0].default_value, mix.inputs[2].default_value = "MULTIPLY", 1, (*tint, 1)
    l.new(where.outputs["Object"], image.inputs[0])
    l.new(image.outputs[0], mix.inputs[1])
    l.new(mix.outputs[0], next(x for x in n if x.type == "BSDF_PRINCIPLED").inputs["Base Color"])
    return m


def shoot(name, objects, center, width, height, tilt=0.0, pixels=420):
    for ob in scene.collection.objects:
        if ob.type == "MESH":
            ob.hide_render = ob not in objects
    camera.data.ortho_scale = max(width, height)
    away = Vector((0, -10 * math.cos(tilt), 10 * math.sin(tilt)))
    camera.location = Vector(center) + away
    camera.rotation_euler = (-away).to_track_quat("-Z", "Y").to_euler()
    scene.render.resolution_x, scene.render.resolution_y = pixels, round(pixels * height / width)
    scene.render.filepath = os.path.join(OUT, name + ".png")
    bpy.ops.render.render(write_still=True)


# ── The brazier: the same bowl as on the stair, on a short fluted pedestal ──
st, go = Builder(), Builder()
go.lathe([(.3, 0), (.16, .12), (.42, .24), (.72, .45), (.86, .68), (.86, .73), (.76, .72), (.5, .5), (.02, .44)], (0, 0, 0), seg=96)
go.lathe([(.84, .60), (.90, .64), (.90, .72), (.84, .76)], (0, 0, 0), seg=96)
go.lathe([(.30, -.06), (.36, -.02), (.30, .04)], (0, 0, 0), seg=64)
for i in range(24):
    a = i * math.pi / 12
    go.lathe([(.001, -.035), (.03, 0), (.001, .035)], (math.sin(a) * .80, -math.cos(a) * .80, .56), seg=8)
for s in (-1, 1):                       # two ring handles
    pts = [(s * (.92 + .13 * math.sin(k * math.pi / 12)), 0, .60 + .15 * math.cos(k * math.pi / 12)) for k in range(13)]
    go.tube(pts, .028)
st.lathe([(.62, -.10), (.66, -.14), (.66, -.24), (.58, -.30), (.50, -.38)], (0, 0, 0), seg=64)
st.lathe([(.50, -1.7), (.46, -1.0), (.47, -.38)], (0, 0, 0), seg=160, flutes=16, depth=.09)
st.lathe([(.66, -2.0), (.68, -1.92), (.62, -1.80), (.50, -1.70)], (0, 0, 0), seg=64)
st.box(-.78, .78, -.78, .78, -2.25, -2.0, bevel=.03)
go.lathe([(.505, -.44), (.525, -.42), (.525, -.38), (.505, -.36)], (0, 0, 0), seg=64)
bowl = [st.build("BrazierStone", [veined("PhoneMarble", (.62, .64, .74))]), go.build("BrazierGold", [GOLD])]
shoot("brazier", bowl, (0, 0, -.72), 2.4, 3.2, tilt=.12)
fire.data.energy, moon.data.energy = 260, 260
shoot("brazier-lit", bowl, (0, 0, -.72), 2.4, 3.2, tilt=.12)
fire.data.energy, moon.data.energy = 0, 420

# ── The chalice of Dionysus ────────────────────────────────────────────────
go, blue, gem = Builder(), Builder(), Builder()
go.lathe([(.62, -1.45), (.64, -1.40), (.60, -1.34), (.40, -1.26), (.20, -1.12), (.12, -.95), (.11, -.80), (.20, -.70), (.22, -.62),
          (.12, -.52), (.13, -.42), (.36, -.26), (.62, -.02), (.76, .30), (.80, .62), (.84, .74), (.80, .75), (.74, .60), (.66, .52)], (0, 0, 0), seg=96)
blue.lathe([(.655, .02), (.735, .17), (.785, .34), (.80, .40)], (0, 0, 0), seg=96)
for r, z in ((.655, .02), (.803, .41)):
    go.lathe([(r, -.025), (r + .03, 0), (r, .025)], (0, 0, z), seg=96)
for i in range(16):
    a = i * math.pi / 8
    r = .75 if i % 2 == 0 else .752
    star(go, Matrix.Rotation(a, 4, "Z") @ Matrix.Translation((0, -r, .21)) @ Matrix.Rotation(-.36, 4, "X"), .10 if i % 2 == 0 else .05, thick=.02)
for s in (-1, 1):                       # handles that curl like a lyre
    pts = [(s * (.60 + .62 * math.sin(math.pi * t) * (1 - .15 * t) + .16 * t), 0, -.10 + .80 * t) for t in [k / 24 for k in range(25)]]
    go.tube(pts, lambda t: .055 - .02 * t, seg=10)
for s in (-1, 1):                       # grapes hang from both handles
    for k in range(20):
        t = (k + .5) / 20
        r, a = .16 * (1 - t) ** .8 + .02, k * 2.4
        c = (s * 1.10 + math.cos(a) * r, math.sin(a) * r, .20 - .42 * t)
        gem.lathe([(.001, -.06), (.042, -.042), (.06, 0), (.042, .042), (.001, .06)], c, seg=12)
gem.lathe([(.05, -.76), (.16, -.72), (.22, -.66), (.16, -.60), (.05, -.56)], (0, 0, 0), seg=12, smooth=False)
wine = Builder()
wine.lathe([(.70, .60), (.001, .60)], (0, 0, 0), seg=64)
GLEAM = kit.material("Gleam", (.55, .10, .95), rough=.2, emission=.7)
cup = [go.build("ChaliceGold", [GOLD]), blue.build("ChaliceBand", [LAPIS]), gem.build("ChaliceGrapes", [AMETHYST]), wine.build("ChaliceWine", [GLEAM])]
shoot("chalice", cup, (0, 0, -.34), 2.7, 2.6, tilt=.20)

# ── The champion's laurel crown ────────────────────────────────────────────
go = Builder()
for s in (-1, 1):
    branch = [(s * math.sin(a) * 1.0, 0, -math.cos(a) * 1.0) for a in [.10 + 2.62 * k / 70 for k in range(71)]]
    laurel(go, branch, .34, (0, -1, 0))
    go.tube([(s * .10, 0, -1.0), (0, -.05, -1.02), (-s * .20, -.03, -1.20)], .03)
wreath = [go.build("Crown", [GOLD])]
shoot("laurel", wreath, (0, 0, -.02), 2.75, 2.75, pixels=560)
