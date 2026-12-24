"""Builds the marble tablet that carries the standings during the answer reveal.

Run from the repo root (add --fast for a quick low-quality bake):
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b --factory-startup \
      -P art/olympus/build_tablet.py -- [--fast] [--look folder]

Writes into public/olympus/: tablet.glb (nodes Tablet, TabletGold, TabletGrapes) and
tablet-light.webp. The origin is the middle of the text panel, whose front is the plane y = 0;
its size matches TABLET in components/olympus3d/layout.ts and .tablet in TvReveal.module.css
(50 page units are 1 unit here). The game moves the tablet, so nothing may depend on where it is.
"""
import math
import os
import random
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import (  # noqa: E402
    AMETHYST, ARGS, FAST, GOLD, LAPIS, LEAF, MARBLE, ROCK, WINE, area, bake, border, export, gold, grapes,
    inlay, material, palmette, scene, stone, sun, unwrap, vine,
)

random.seed(5)
W, H = 380 / 50 / 2, 494 / 50 / 2     # half the size of the text panel

inlay((-W, W, -H, H))
stone.box(-W - .34, W + .34, .1, .62, -H - .3, H + .34, bevel=.05)
border(-W, W, -H, H, .2, -.03, .3, stone, bevel=.03)
border(-W - .2, W + .2, -H - .2, H + .2, .04, -.05, .3, gold)
stone.box(-W - .42, W + .42, -.14, .7, -H - .42, -H - .24, bevel=.04)          # foot
gold.box(-W - .44, W + .44, -.18, -.1, -H - .36, -H - .30)
stone.box(-W - .42, W + .42, -.14, .7, H + .28, H + .46, bevel=.04)            # cornice
stone.box(-W - .52, W + .52, -.24, .76, H + .46, H + .60, bevel=.04)
gold.box(-W - .54, W + .54, -.28, -.2, H + .50, H + .56)
palmette(gold, 0, .25, H + .60, 1.15)
for sx in (-1, 1):
    palmette(gold, sx * (W + .1), .25, H + .60, .62)
    top = [(sx * (.55 + (W - .7) * i / 60), .1, H + .72 + .10 * math.sin(i / 60 * 12)) for i in range(61)]
    vine(top, .045, .22, .50, lambda p: (0, -1, .45), (.12, .55, .97))
    # The vine hangs a little way down both sides.
    side = [(sx * (W + .36 + .07 * math.sin(i / 50 * 14)), -.02, H + .30 - 3.4 * i / 50) for i in range(51)]
    vine(side, .035, .24, .40, lambda p, s=sx: (s * .5, -1, 0), (.02, .45))

slab = stone.build("Tablet", [MARBLE, ROCK, LEAF, LAPIS, WINE])
leaves = gold.build("TabletGold", [GOLD])
fruit = grapes.build("TabletGrapes", [AMETHYST])
print("TRIS", {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in scene.objects})

sun((-.62, -.95, .95), 2.1, (.66, .79, 1.0), 4)
area((0, -3.2, -H - 2.5), (0, .2, 0), (6, 1), 420, (1.0, .55, .2))              # firelight from the stage
area((W + 3, -1.5, 2), (W, .2, 0), (1, 6), 160, (.62, .28, 1.0))

if "--look" in ARGS:
    leaves.data.materials[0] = material("GoldLook", (.9, .62, .22), metallic=1.0, rough=.35)
    scene.cycles.samples, scene.cycles.use_denoising = 48, True
    scene.render.resolution_x, scene.render.resolution_y = 760, 900
    cam = bpy.data.cameras.new("cam")
    ob = bpy.data.objects.new("cam", cam)
    scene.collection.objects.link(ob)
    scene.camera = ob
    cam.lens = 60
    ob.location, ob.rotation_euler = (-3, -24, 0), (math.pi / 2, 0, -.124)
    scene.render.filepath = os.path.join(ARGS[ARGS.index("--look") + 1], "tablet.png")
    bpy.ops.render.render(write_still=True)
    sys.exit()

unwrap(slab, 0.002)
bake(slab, 512 if FAST else 1024, "tablet-light.webp")
export("tablet.glb", (slab, leaves, fruit))
