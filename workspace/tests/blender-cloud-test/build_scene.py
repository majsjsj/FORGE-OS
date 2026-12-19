import math
import os
import struct
import subprocess
import wave
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "outputs"
OUT.mkdir(parents=True, exist_ok=True)
TMP = Path(os.environ.get("RUNNER_TEMP", "/tmp")) / "forge-engine-frames"
TMP.mkdir(parents=True, exist_ok=True)

# ---------- Reset ----------
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
for block in bpy.data.materials:
    bpy.data.materials.remove(block)

scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE"
if hasattr(scene, "eevee") and hasattr(scene.eevee, "taa_render_samples"):
    scene.eevee.taa_render_samples = 12
scene.render.resolution_x = 720
scene.render.resolution_y = 1280
scene.render.resolution_percentage = 75
scene.render.fps = 20
scene.frame_start = 1
scene.frame_end = 360
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGB"
scene.render.film_transparent = False
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"
scene.world = bpy.data.worlds.new("Deep navy studio")
scene.world.use_nodes = True
scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.006, 0.014, 0.032, 1)
scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.22

# ---------- Materials ----------
def make_mat(name, color, metallic=0.0, rough=0.4, emission=None, strength=0.0, alpha=1.0):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, alpha)
    m.use_nodes = True
    bs = m.node_tree.nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value = (*color, alpha)
    bs.inputs["Metallic"].default_value = metallic
    bs.inputs["Roughness"].default_value = rough
    if emission:
        bs.inputs["Emission Color"].default_value = (*emission, 1)
        bs.inputs["Emission Strength"].default_value = strength
    return m

steel = make_mat("CNC titanium | satin", (0.30, 0.40, 0.52), 0.86, 0.24)
dark = make_mat("Graphite engine block", (0.018, 0.032, 0.052), 0.72, 0.29)
silver = make_mat("Polished piston alloy", (0.66, 0.76, 0.86), 0.9, 0.19)
copper = make_mat("Copper connecting rods", (0.62, 0.20, 0.075), 0.82, 0.25)
gold = make_mat("Warm anodized brass", (0.88, 0.43, 0.10), 0.78, 0.2)
blue = make_mat("Intake | ion blue", (0.02, 0.36, 0.78), 0.38, 0.23, (0.01, 0.19, 0.7), 1.2)
orange = make_mat("Combustion | amber", (0.95, 0.19, 0.025), 0.15, 0.24, (1.0, 0.08, 0.005), 3.5)
exhaust = make_mat("Exhaust | warm red", (0.48, 0.075, 0.025), 0.28, 0.31, (0.75, 0.045, 0.008), 0.8)
white = make_mat("HUD | ice white", (0.8, 0.92, 1.0), 0.1, 0.25, (0.56, 0.78, 1.0), 1.5)
muted = make_mat("HUD | cyan", (0.02, 0.62, 0.92), 0.1, 0.25, (0.01, 0.36, 0.9), 2.2)
floor_mat = make_mat("Stage | midnight", (0.008, 0.018, 0.033), 0.45, 0.36)

def assign(obj, mat):
    obj.data.materials.append(mat)
    return obj

def bevel(obj, width=0.06, segments=3):
    mod = obj.modifiers.new("Machined edge radii", "BEVEL")
    mod.width = width
    mod.segments = segments
    obj.modifiers.new("Weighted corner normals", "WEIGHTED_NORMAL")
    return obj

def cube(name, loc, scale, mat, bevel_width=0.04):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.object
    o.name = name
    o.dimensions = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    assign(o, mat)
    if bevel_width:
        bevel(o, bevel_width, 4)
    return o

def cyl(name, loc, radius, depth, mat, axis_x=False, vertices=48):
    rot = (0, math.pi / 2, 0) if axis_x else (0, 0, 0)
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    assign(o, mat)
    for p in o.data.polygons:
        p.use_smooth = True
    bevel(o, min(0.035, radius * 0.12), 3)
    return o

def torus(name, loc, major, minor, mat, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=48, minor_segments=12, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    assign(o, mat)
    for p in o.data.polygons:
        p.use_smooth = True
    return o

def link_cylinder(name, mat, radius):
    bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=radius, depth=1, location=(0, 0, 0))
    o = bpy.context.object
    o.name = name
    assign(o, mat)
    bevel(o, 0.025, 3)
    return o

def point_link(obj, a, b):
    a, b = Vector(a), Vector(b)
    d = b - a
    obj.location = (a + b) * 0.5
    obj.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    obj.scale.z = d.length

def hollow_sleeve(name, x, z0, z1, outer, inner, mat):
    n = 64
    verts = []
    for z, r in ((z0, outer), (z1, outer), (z0, inner), (z1, inner)):
        for i in range(n):
            a = i * math.tau / n
            verts.append((x + r * math.cos(a), r * math.sin(a), z))
    faces = []
    for i in range(n):
        j = (i + 1) % n
        faces.append((i, j, n + j, n + i))
        faces.append((2*n + i, 3*n + i, 3*n + j, 2*n + j))
        faces.append((n + i, n + j, 3*n + j, 3*n + i))
        faces.append((i, 2*n + i, 2*n + j, j))
    mesh = bpy.data.meshes.new(name + " | open bore mesh")
    mesh.from_pydata(verts, [], faces)
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    for p in mesh.polygons:
        p.use_smooth = True
    bevel(obj, 0.018, 2)
    return obj

# ---------- Stage and engine architecture ----------
cube("Infinite dark studio floor", (0, 0, -0.38), (200, 200, 0.25), floor_mat, 0)
cube("Engine lower crankcase", (0, 0, 0.42), (4.55, 1.55, 0.62), dark, 0.16)
cube("Front machined rail", (0, -0.72, 2.70), (4.55, 0.18, 0.22), steel, 0.055)
cube("Rear cylinder head rail", (0, 0.62, 2.70), (4.55, 0.18, 0.22), dark, 0.055)
cube("Left end casing", (-2.17, 0, 1.55), (0.22, 1.45, 2.45), dark, 0.07)
cube("Right end casing", (2.17, 0, 1.55), (0.22, 1.45, 2.45), dark, 0.07)
cube("Front lower trim", (0, -0.83, 0.60), (4.25, 0.08, 0.12), gold, 0.035)

xs = [-1.48, -0.49, 0.49, 1.48]
for i, x in enumerate(xs):
    hollow_sleeve(f"Cylinder liner {i+1}", x, 0.78, 2.64, 0.47, 0.385, steel)
    torus(f"Liner lip {i+1}", (x, 0, 2.62), 0.425, 0.035, gold)
    # Four intake/exhaust port mouths at the head.
    cyl(f"Intake port collar {i+1}", (x, -0.64, 2.86), 0.16, 0.34, blue, axis_x=False, vertices=32).rotation_euler[0] = math.pi/2
    cyl(f"Exhaust port collar {i+1}", (x, 0.64, 2.86), 0.16, 0.34, exhaust, axis_x=False, vertices=32).rotation_euler[0] = math.pi/2
    # Head bolts.
    for side in (-1, 1):
        cyl(f"Head bolt {i+1}-{side}", (x + side*0.34, -0.84, 2.71), 0.055, 0.045, gold, vertices=24)

# Open-face visual framing, leaving the moving parts visible.
for x in xs:
    cube("Crankcase rib", (x, -0.68, 1.18), (0.09, 0.12, 0.75), steel, 0.025)

# ---------- Rotating crankshaft ----------
crank_z = 0.66
bpy.ops.object.empty_add(type="PLAIN_AXES", location=(0, 0, crank_z))
crank_root = bpy.context.object
crank_root.name = "Animated crankshaft assembly"
shaft = cyl("Forged crankshaft main journal", (0, 0, 0), 0.16, 4.35, gold, axis_x=True)
shaft.parent = crank_root
shaft.location = (0, 0, 0)
shaft.rotation_euler = (0, 0, 0)

phases = [0, math.pi, math.pi, 0]
crank_radius = 0.30
rod_objects = []
pistons = []
spark_objects = []
for i, (x, phase) in enumerate(zip(xs, phases)):
    web = cyl(f"Crank web {i+1}", (x, 0, 0), 0.40, 0.18, copper, axis_x=True, vertices=40)
    web.parent = crank_root
    web.rotation_euler = (0, math.pi / 2, 0)
    web.location = (x, 0, 0)
    pin = cyl(f"Offset crank pin {i+1}", (x, 0.30, 0), 0.135, 0.24, silver, axis_x=True, vertices=32)
    pin.parent = crank_root
    pin.rotation_euler = (0, math.pi / 2, 0)
    pin.location = (x, crank_radius * math.sin(phase), crank_radius * math.cos(phase))
    piston = cyl(f"Moving piston {i+1}", (x, 0, 2.0), 0.345, 0.32, silver, vertices=64)
    for k in range(3):
        ring = torus(f"Piston ring {i+1}-{k+1}", (x, 0, 2.0 + (k-1)*0.075), 0.342, 0.018, gold)
        ring.parent = piston
        ring.location = (0, 0, (k-1)*0.075)
    pistons.append(piston)
    rod = link_cylinder(f"Animated connecting rod {i+1}", copper, 0.105)
    rod_objects.append(rod)
    # Spark glow above the chamber; its size pulses during the power stroke.
    spark = bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=0.13, location=(x, 0, 2.52))
    spark_obj = bpy.context.object
    spark_obj.name = f"Combustion flash {i+1}"
    assign(spark_obj, orange)
    spark_objects.append(spark_obj)

# Crankshaft root turns around the X axis.
for f in range(1, 361, 6):
    theta = (f - 1) / 359 * math.tau * 2
    crank_root.rotation_euler.x = -theta
    crank_root.keyframe_insert(data_path="rotation_euler", frame=f, index=0)

# Piston and connecting-rod kinematics; keyframe densely enough for smooth 20 fps playback.
rod_len = 1.52
radius = 0.30
for f in range(1, 361, 3):
    theta = (f - 1) / 359 * math.tau * 2
    for i, (x, phase) in enumerate(zip(xs, phases)):
        a = theta + phase
        crank_pin = (x, radius * math.sin(a), crank_z + radius * math.cos(a))
        piston_pin_z = crank_z + rod_len + radius * math.cos(a)
        pistons[i].location = (x, 0, piston_pin_z + 0.16)
        pistons[i].keyframe_insert(data_path="location", frame=f)
        top_pin = (x, 0, piston_pin_z - 0.10)
        point_link(rod_objects[i], crank_pin, top_pin)
        rod_objects[i].keyframe_insert(data_path="location", frame=f)
        rod_objects[i].keyframe_insert(data_path="rotation_euler", frame=f)
        rod_objects[i].keyframe_insert(data_path="scale", frame=f)
    for i, spark in enumerate(spark_objects):
        phase_frame = ((f - 1) / 359 * 2.0 + phases[i] / math.tau) % 1.0
        on = 0.13 if 0.48 < phase_frame < 0.58 else 0.001
        spark.scale = (on, on, on)
        spark.keyframe_insert(data_path="scale", frame=f)

# Set linear interpolation for mechanical motion.
for obj in [crank_root, *pistons, *rod_objects, *spark_objects]:
    if obj.animation_data and obj.animation_data.action:
        for fc in obj.animation_data.action.fcurves:
            for kp in fc.keyframe_points:
                kp.interpolation = "LINEAR"

# ---------- Lighting ----------
def area_light(name, loc, energy, color, size, target=(0, 0, 1.4)):
    bpy.ops.object.light_add(type="AREA", location=loc)
    l = bpy.context.object
    l.name = name
    l.data.energy = energy
    l.data.color = color
    l.data.shape = "DISK"
    l.data.size = size
    l.rotation_euler = (Vector(target) - l.location).to_track_quat("-Z", "Y").to_euler()
    return l

area_light("Cool softbox key", (2.5, -4.5, 6.4), 1550, (0.52, 0.72, 1.0), 4.0)
area_light("Warm copper rim", (-4.0, 1.8, 4.8), 1900, (1.0, 0.33, 0.12), 3.2)
area_light("Top strip reflection", (0.2, 2.7, 6.0), 1350, (0.18, 0.52, 1.0), 2.7)
area_light("Front fill", (0, -5.5, 2.0), 520, (0.75, 0.88, 1.0), 4.5)

# ---------- Camera and camera-space typography ----------
bpy.ops.object.camera_add(location=(4.4, -8.8, 5.0))
camera = bpy.context.object
camera.name = "Engine explainer | moving macro camera"
camera.data.lens = 27
camera.data.sensor_fit = "AUTO"
scene.camera = camera

def aim_camera(frame, loc, target):
    camera.location = loc
    camera.rotation_euler = (Vector(target) - camera.location).to_track_quat("-Z", "Y").to_euler()
    camera.keyframe_insert(data_path="location", frame=frame)
    camera.keyframe_insert(data_path="rotation_euler", frame=frame)

aim_camera(1, (4.4, -8.8, 5.0), (0, 0, 1.45))
aim_camera(90, (2.4, -8.0, 3.7), (0, 0, 1.55))
aim_camera(180, (-3.8, -8.6, 3.5), (0, 0, 1.55))
aim_camera(270, (-1.0, -7.2, 5.8), (0, 0, 1.45))
aim_camera(360, (4.4, -8.8, 5.0), (0, 0, 1.45))
for fc in camera.animation_data.action.fcurves:
    for kp in fc.keyframe_points:
        kp.interpolation = "BEZIER"

def hud_text(body, y, size, mat, start, end, name):
    curve = bpy.data.curves.new(name, "FONT")
    curve.body = body
    curve.size = size
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    curve.extrude = 0
    obj = bpy.data.objects.new(name, curve)
    scene.collection.objects.link(obj)
    obj.parent = camera
    obj.location = (0, y, -7.5)
    obj.rotation_euler = (0, 0, 0)
    assign(obj, mat)
    obj.scale = (0.001, 0.001, 0.001)
    obj.keyframe_insert(data_path="scale", frame=1)
    obj.scale = (1, 1, 1)
    obj.keyframe_insert(data_path="scale", frame=start)
    obj.keyframe_insert(data_path="scale", frame=end)
    obj.scale = (0.001, 0.001, 0.001)
    obj.keyframe_insert(data_path="scale", frame=min(360, end+8))
    return obj

hud_text("THE ENGINE\nINSIDE", 2.40, 0.34, white, 1, 55, "Opening title")
hud_text("FOUR STROKES. ONE POWERFUL IDEA.", 1.78, 0.13, muted, 8, 68, "Opening subheading")
hud_text("01  /  INTAKE", 2.46, 0.27, muted, 62, 132, "Intake title")
hud_text("AIR + FUEL ENTER THE CYLINDER", 1.98, 0.145, white, 62, 132, "Intake caption")
hud_text("02  /  COMPRESSION", 2.46, 0.27, muted, 132, 202, "Compression title")
hud_text("THE PISTON SQUEEZES THE MIX", 1.98, 0.145, white, 132, 202, "Compression caption")
hud_text("03  /  POWER", 2.46, 0.27, gold, 202, 272, "Power title")
hud_text("A SPARK DRIVES THE PISTON DOWN", 1.98, 0.145, white, 202, 272, "Power caption")
hud_text("04  /  EXHAUST", 2.46, 0.27, muted, 272, 330, "Exhaust title")
hud_text("BURNT GASES FLOW OUT", 1.98, 0.145, white, 272, 330, "Exhaust caption")
hud_text("INTAKE  •  COMPRESSION  •  POWER  •  EXHAUST", -2.55, 0.105, white, 320, 360, "Closing cycle caption")

# Camera framing animation and object animations use the full 18-second timeline.
scene.frame_set(1)

# Save an editable native Blender file before rendering.
blend_path = OUT / "engine_cutaway_explainer.blend"
bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))

# Render poster at the power-stroke highlight.
scene.frame_set(225)
scene.render.filepath = str(OUT / "engine_explainer_poster.png")
bpy.ops.render.render(write_still=True)

# Render the animated PNG sequence to temporary runner storage.
scene.render.filepath = str(TMP / "frame_")
scene.render.image_settings.file_format = "PNG"
scene.frame_set(1)
bpy.ops.render.render(animation=True)

# Make an original, subtle mechanical sound bed (no third-party audio).
wav_path = OUT / "engine_ambience.wav"
sample_rate = 44100
duration = 18.0
with wave.open(str(wav_path), "wb") as wf:
    wf.setnchannels(2)
    wf.setsampwidth(2)
    wf.setframerate(sample_rate)
    frames = bytearray()
    for n in range(int(sample_rate * duration)):
        t = n / sample_rate
        rev = 46.0 + 18.0 * (0.5 + 0.5 * math.sin(2 * math.pi * 0.085 * t))
        pulse = (0.5 + 0.5 * math.sin(2 * math.pi * 3.5 * t)) ** 7
        hum = 0.075 * math.sin(2 * math.pi * rev * t)
        harmonic = 0.028 * math.sin(2 * math.pi * rev * 2.02 * t)
        tick = 0.018 * pulse * math.sin(2 * math.pi * 170 * t)
        intro = min(1.0, t / 1.2)
        outro = min(1.0, max(0.0, (duration - t) / 1.5))
        sample = max(-0.9, min(0.9, (hum + harmonic + tick) * intro * outro))
        value = int(sample * 32767)
        frames.extend(struct.pack("<hh", value, value))
    wf.writeframes(frames)

mp4_path = OUT / "how_a_car_engine_works.mp4"
cmd = [
    "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
    "-framerate", str(scene.render.fps),
    "-i", str(TMP / "frame_%04d.png"),
    "-i", str(wav_path),
    "-vf", "scale=720:1280:flags=lanczos,format=yuv420p",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "21",
    "-c:a", "aac", "-b:a", "128k", "-shortest", "-movflags", "+faststart",
    str(mp4_path)
]
subprocess.run(cmd, check=True)

voiceover = """HOW A CAR ENGINE WORKS — SHORT VOICEOVER

A car engine is a tiny power plant.
Inside each cylinder, a piston moves up and down while the crankshaft turns that motion into rotation.

First comes intake: the piston moves down and draws in air mixed with fuel.
Next is compression: the piston rises and squeezes that mixture into a small space.
Then comes the power stroke: a spark ignites the compressed mixture, expanding gases force the piston down, and the connecting rod turns the crankshaft.
Finally, exhaust: the piston rises again and pushes the burnt gases out.

Those four strokes repeat again and again — turning controlled explosions into the smooth rotation that moves your car.

Four strokes. One continuous cycle.
"""
(OUT / "voiceover_script.txt").write_text(voiceover, encoding="utf-8")

print("FORGE_ENGINE_EXPLAINER_COMPLETE")
for p in sorted(OUT.iterdir()):
    if p.is_file():
        print(f"OUTPUT {p.name} {p.stat().st_size} bytes")
