"""The shot "computer - HDMI - television - phones" of the Oracle's Guide.

blender -b -P art/guide/build_setup.py -- <work folder> [--stills] [--full] [--slow 1.2]
Writes <work>/setup/0001.jpg…, where each label belongs (<work>/setup/tags.json) and setup.blend, whose
objects (Laptop, Television, Phone, Cable) can be used again. --stills: six pictures only; --full: 1920 x 1080.
The screens show real pictures of the game: <work>/screens/tv.jpg and phone.jpg (made by screens.mjs).
"""
import json, math, os, sys
import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

ARGS = sys.argv[sys.argv.index("--") + 1:]
WORK, STILLS, FULL = ARGS[0], "--stills" in ARGS, "--full" in ARGS
ART, OUT = os.path.join(os.getcwd(), "public", "olympus"), os.path.join(WORK, "setup")
os.makedirs(OUT, exist_ok=True)
# A slower voice gets a slower camera: --slow 1.2; the film itself always runs at 30 pictures a second.
SLOW = float(ARGS[ARGS.index("--slow") + 1]) if "--slow" in ARGS else 1.0
FPS, SECS = 30 * SLOW, 9.0
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
F = lambda s: 1 + s * FPS


def shader(mat, kind):
    return next(n for n in mat.node_tree.nodes if n.type == kind)


def material(name, color, metal=0.0, rough=0.5, picture=None, scale=1.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = shader(m, "BSDF_PRINCIPLED"); b.inputs["Base Color"].default_value = (*color, 1); b.inputs["Metallic"].default_value = metal; b.inputs["Roughness"].default_value = rough
    if picture:
        t = m.node_tree; i = t.nodes.new("ShaderNodeTexImage"); i.image = bpy.data.images.load(picture); c = t.nodes.new("ShaderNodeTexCoord"); p = t.nodes.new("ShaderNodeMapping"); p.inputs["Scale"].default_value = (scale,) * 3
        i.projection = "BOX"; i.projection_blend = 0.2; t.links.new(c.outputs["Object"], p.inputs["Vector"]); t.links.new(p.outputs["Vector"], i.inputs["Vector"]); t.links.new(i.outputs["Color"], b.inputs["Base Color"])
    return m


def light(name, color, strength=1.0, picture=None):
    """Shines by itself and adds to what is behind it, so strength 0 is invisible. Pictures are solid."""
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; t.nodes.clear()
    out, e = t.nodes.new("ShaderNodeOutputMaterial"), t.nodes.new("ShaderNodeEmission"); e.inputs["Color"].default_value = (*color, 1); e.inputs["Strength"].default_value = strength
    if picture:
        i = t.nodes.new("ShaderNodeTexImage"); i.image = bpy.data.images.load(picture); t.links.new(i.outputs["Color"], e.inputs["Color"]); t.links.new(e.outputs[0], out.inputs["Surface"])
    else:
        a, c = t.nodes.new("ShaderNodeAddShader"), t.nodes.new("ShaderNodeBsdfTransparent"); t.links.new(e.outputs[0], a.inputs[0]); t.links.new(c.outputs[0], a.inputs[1]); t.links.new(a.outputs[0], out.inputs["Surface"])
        m.surface_render_method = "BLENDED"
    m["shine"] = 1
    return m


def shine(mat, keys):
    s = shader(mat, "EMISSION").inputs["Strength"]
    for sec, v in keys:
        s.default_value = v; s.keyframe_insert("default_value", frame=F(sec))


def box(name, size, at, mat, bevel=0.02, parent=None, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at, rotation=rot); o = bpy.context.object; o.name = name; o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True); o.data.materials.append(mat)
    if bevel:
        b = o.modifiers.new("Bevel", "BEVEL"); b.width = bevel; b.segments = 3
    for p in o.data.polygons: p.use_smooth = False
    if parent: o.parent = parent
    return o


def screen(name, w, h, at, mat, parent=None, rot=(math.pi / 2, 0, 0)):
    bpy.ops.mesh.primitive_plane_add(size=1, location=at, rotation=rot); o = bpy.context.object; o.name = name; o.scale = (w, h, 1); o.data.materials.append(mat)
    if parent: o.parent = parent
    return o


def empty(name, at, rot=(0, 0, 0)):
    o = bpy.data.objects.new(name, None); scene.collection.objects.link(o); o.location = at; o.rotation_euler = rot; return o


def wire(name, points, width, mat):
    c = bpy.data.curves.new(name, "CURVE"); c.dimensions = "3D"; c.bevel_depth = width; c.resolution_u = 24; c.use_fill_caps = True; s = c.splines.new("BEZIER"); s.bezier_points.add(len(points) - 1)
    for b, p in zip(s.bezier_points, points): b.co = p; b.handle_left_type = b.handle_right_type = "AUTO"
    o = bpy.data.objects.new(name, c); scene.collection.objects.link(o); c.materials.append(mat); bpy.context.view_layer.update()
    for b in s.bezier_points: # what lies on the floor stays on it: no handle goes lower than its point
        if b.co.z < 0.1:
            l, r = b.handle_left.copy(), b.handle_right.copy(); b.handle_left_type = b.handle_right_type = "FREE"; b.handle_left, b.handle_right = (l.x, l.y, b.co.z), (r.x, r.y, b.co.z)
    return o


def grow(o, a, b):
    o.data.bevel_factor_end = 0; o.data.keyframe_insert("bevel_factor_end", frame=F(a)); o.data.bevel_factor_end = 1; o.data.keyframe_insert("bevel_factor_end", frame=F(b))


MARBLE = material("Marble", (0.75, 0.75, 0.82), rough=0.28, picture=os.path.join(ART, "marble.webp"), scale=0.45)
GOLD = material("Gold", (0.83, 0.58, 0.22), metal=1, rough=0.26); DARK = material("Dark metal", (0.02, 0.02, 0.05), metal=0.7, rough=0.3); GREY = material("Case", (0.10, 0.10, 0.17), metal=0.8, rough=0.35)
TVPIC, PHPIC = os.path.join(WORK, "screens", "tv.jpg"), os.path.join(WORK, "screens", "phone.jpg")

# The night of the game behind everything, and a floor of its marble.
sky = screen("Night", 40, 40 * 1080 / 2560, (-1.8, 15, 5.2), light("Night picture", (1, 1, 1), 0.42, os.path.join(ART, "harbour.webp")))
bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=6.2, depth=0.5, location=(0, 1.2, -0.25)); floor = bpy.context.object; floor.data.materials.append(MARBLE)
bpy.ops.mesh.primitive_torus_add(major_radius=6.2, minor_radius=0.05, major_segments=128, location=(0, 1.2, -0.02)); bpy.context.object.data.materials.append(GOLD)


def plinth(x, y, w, d, h):
    box("Plinth", (w, d, h), (x, y, h / 2), MARBLE); box("Plinth top", (w + 0.16, d + 0.16, 0.1), (x, y, h + 0.05), MARBLE); box("Plinth foot", (w + 0.16, d + 0.16, 0.12), (x, y, 0.06), MARBLE); box("Plinth gold", (w + 0.04, d + 0.04, 0.035), (x, y, h - 0.05), GOLD, 0.005)


# Laptop
plinth(-2.75, -0.35, 1.9, 1.2, 0.85)
lap = empty("Laptop", (-2.75, -0.45, 0.95), (0, 0, math.radians(14)))
box("Laptop base", (1.5, 1.0, 0.05), (0, 0, 0.03), GREY, 0.02, lap); box("Laptop keys", (1.3, 0.46, 0.012), (0, 0.17, 0.058), DARK, 0.004, lap); box("Laptop pad", (0.42, 0.26, 0.008), (0, -0.28, 0.057), DARK, 0.003, lap)
lid = empty("Laptop lid", (0, 0.48, 0.05), (math.radians(-14), 0, 0)); lid.parent = lap
box("Laptop lid case", (1.5, 0.04, 0.96), (0, 0, 0.48), GREY, 0.02, lid); screen("Laptop screen", 1.42, 1.42 * 9 / 16, (0, -0.022, 0.5), light("Laptop picture", (1, 1, 1), 0.9, TVPIC), lid)

# Television, dark until the picture arrives through the cable
plinth(1.35, 1.7, 3.3, 0.9, 0.62)
tv = empty("Television", (1.35, 1.6, 0.72), (0, 0, math.radians(-5)))
box("TV case", (3.9, 0.09, 2.24), (0, 0, 1.36), DARK, 0.03, tv); box("TV line", (3.96, 0.05, 2.3), (0, 0.02, 1.36), GOLD, 0.03, tv); box("TV foot", (1.5, 0.42, 0.05), (0, 0, 0.03), GOLD, 0.02, tv); box("TV neck", (0.3, 0.1, 0.3), (0, 0.03, 0.15), DARK, 0.02, tv)
picture = light("TV picture", (1, 1, 1), 0, TVPIC); screen("TV screen", 3.78, 3.78 * 9 / 16, (0, -0.052, 1.36), picture, tv); shine(picture, [(0, 0.0), (4.15, 0.0), (4.35, 1.7), (4.8, 0.95)])

# HDMI: the dark cable is always there, the gold runs through it
way = [(-1.96, -0.25, 0.99), (-1.60, -0.36, 0.95), (-1.5, -0.5, 0.55), (-1.15, -0.76, 0.045), (-0.45, -0.85, 0.045), (0.1, -0.1, 0.045), (0.15, 0.82, 0.045), (0.25, 1.07, 0.38), (0.33, 1.08, 0.78), (0.45, 1.46, 0.98)]
wire("Cable", way, 0.028, DARK); glow = light("Cable light", (1.0, 0.50, 0.08), 0.95); run = wire("Cable gold", way, 0.036, glow); grow(run, 2.3, 4.1)
for k, at in ((0, way[0]), (1, way[-1])):
    box("HDMI plug", (0.17, 0.12, 0.07), at, GOLD, 0.012, rot=(0, 0, math.radians(14 if k == 0 else 90)))
spark = light("Spark", (1.0, 0.86, 0.55), 1.2)
path = wire("Spark way", way, 0, glow); path.data.use_path = True; path.data.path_duration = 100
for n, (a, b) in enumerate([(2.3, 4.1), (4.6, 5.9), (5.9, 7.2), (7.2, 8.5)]):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.075 if n == 0 else 0.055); s = bpy.context.object; s.data.materials.append(spark); c = s.constraints.new("FOLLOW_PATH"); c.target = path; c.use_fixed_location = True
    for sec, v in ((a, 0.0), (b, 1.0)): c.offset_factor = v; c.keyframe_insert("offset_factor", frame=F(sec))
    for sec, v in ((0, 0), (a - 0.04, 0), (a, 1), (b, 1), (b + 0.05, 0)): s.scale = (v,) * 3; s.keyframe_insert("scale", frame=F(sec))

# Sound: golden waves from the television
for n in range(6):
    side, start = (-1, 1)[n % 2], 4.7 + 0.45 * (n // 2); m = light(f"Wave {n}", (1.0, 0.58, 0.16), 0)
    c = bpy.data.curves.new("Wave", "CURVE"); c.dimensions = "3D"; c.bevel_depth = 0.016; s = c.splines.new("POLY"); s.points.add(24)
    for i, p in enumerate(s.points): a = math.radians(-48 + 4 * i); p.co = (side * math.cos(a), 0, math.sin(a), 1)
    o = bpy.data.objects.new("Wave", c); scene.collection.objects.link(o); c.materials.append(m); o.parent = tv
    for turn in range(3):
        a = start + turn * 1.35
        for sec, z, x in ((a, 0.35, 1.72), (a + 1.3, 1.25, 1.95)): o.scale = (z,) * 3; o.location = (side * x, -0.05, 1.36); o.keyframe_insert("scale", frame=F(sec)); o.keyframe_insert("location", frame=F(sec))
        shine(m, [(a, 0), (a + 0.25, 0.95), (a + 1.28, 0)])

# Phones rise at the front; fine lines join them to the television
phone_pic = light("Phone picture", (1, 1, 1), 0.95, PHPIC)
for n, (x, y, turn) in enumerate([(-0.95, -2.0, 16), (0.15, -2.35, 6), (1.25, -2.35, -6), (2.35, -2.0, -16)]):
    a = 6.0 + n * 0.16; ph = empty("Phone", (x, y, -1.6), (math.radians(-12), 0, math.radians(turn)))
    box("Phone case", (0.50, 0.055, 1.02), (0, 0, 0), DARK, 0.05, ph); box("Phone edge", (0.525, 0.035, 1.045), (0, 0.004, 0), GOLD, 0.05, ph); screen("Phone screen", 0.455, 0.455 * 844 / 390, (0, -0.029, 0), phone_pic, ph)
    for sec, z in ((a, -1.2), (a + 0.75, 0.86)): ph.location.z = z; ph.keyframe_insert("location", frame=F(sec))
    line = light(f"Line {n}", (1.0, 0.6, 0.18), 0.9); w = wire("Line", [(x, y + 0.05, 1.42), (x * 0.9 + 0.15, y + 1.7, 1.42), (0.6 + n * 0.5, 1.5, 0.98)], 0.009, line); grow(w, a + 0.7, a + 1.35)

# Light: a blue moon from behind, warm fire from the front
def lamp(kind, at, to, color, power, size):
    d = bpy.data.lights.new("Lamp", kind); d.color = color; d.energy = power
    if kind == "AREA": d.size = size
    o = bpy.data.objects.new("Lamp", d); scene.collection.objects.link(o); o.location = at; o.rotation_euler = (Vector(to) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
lamp("AREA", (-5, -4, 5.5), (-1.5, 0, 0.8), (1.0, 0.76, 0.48), 420, 2.5); lamp("AREA", (5.5, -3, 5), (1.5, 1, 1), (1.0, 0.72, 0.45), 260, 3); lamp("AREA", (1, 8, 7), (0, 0, 0.5), (0.42, 0.52, 1.0), 900, 5); lamp("AREA", (0, -6, 2), (0, 0, 1), (0.6, 0.6, 1.0), 60, 5)
world = bpy.data.worlds.new("World"); scene.world = world; world.use_nodes = True; next(n for n in world.node_tree.nodes if n.type == "BACKGROUND").inputs["Color"].default_value = (0.012, 0.016, 0.06, 1)

# Camera: the computer, along the cable, the television, then everything
cam = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera")); scene.collection.objects.link(cam); scene.camera = cam; cam.data.lens = 38; aim = empty("Aim", (0, 0, 0)); k = cam.constraints.new("TRACK_TO"); k.target = aim; k.track_axis = "TRACK_NEGATIVE_Z"; k.up_axis = "UP_Y"
for sec, at, to in [(0, (-3.0, -5.0, 2.35), (-2.35, 0, 1.25)), (2.0, (-2.6, -4.9, 2.2), (-1.9, 0, 0.95)), (4.3, (-0.4, -6.2, 2.3), (0.2, 0.5, 1.05)), (6.0, (0.3, -7.4, 2.3), (0.35, 0.5, 1.5)), (9.0, (0.35, -8.3, 2.5), (0.1, 0.5, 1.45))]:
    cam.location = at; cam.keyframe_insert("location", frame=F(sec)); aim.location = to; aim.keyframe_insert("location", frame=F(sec))

scene.frame_start, scene.frame_end = 1, round(SECS * FPS); r = scene.render; r.fps = 30
r.resolution_x, r.resolution_y = (1920, 1080) if FULL else (1280, 720); r.resolution_percentage = 100
try: r.engine = "BLENDER_EEVEE"
except TypeError: r.engine = "BLENDER_EEVEE_NEXT"
scene.eevee.taa_render_samples = 64 if FULL else 24; scene.eevee.use_raytracing = True
scene.view_settings.view_transform = "Standard"; r.image_settings.file_format = "JPEG"; r.image_settings.quality = 95; r.filepath = os.path.join(OUT, "")

marks = {"COMPUTER": Vector((-2.75, -0.95, 0.72)), "HDMI CABLE": Vector((-0.55, -0.85, 0.0)), "TELEVISION": Vector((1.35, 1.2, 0.5))}; tags = {n: [] for n in marks}
for f in range(1, scene.frame_end + 1):
    scene.frame_set(f)
    for n, v in marks.items(): p = world_to_camera_view(scene, cam, v); tags[n].append([round(p.x * 1920), round((1 - p.y) * 1080)])
json.dump(tags, open(os.path.join(OUT, "tags.json"), "w"))
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(WORK, "setup.blend"))
if STILLS:
    for s in (0.5, 2.0, 3.3, 5.2, 6.6, 8.6): scene.frame_set(round(F(s))); r.filepath = os.path.join(OUT, f"still-{s}.jpg"); bpy.ops.render.render(write_still=True)
else: bpy.ops.render.render(animation=True)
