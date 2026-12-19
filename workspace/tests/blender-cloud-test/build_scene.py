import math
import os
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "outputs"
OUT.mkdir(parents=True, exist_ok=True)

# Reset to a deterministic clean scene.
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
for datablocks in (bpy.data.materials, bpy.data.cameras, bpy.data.lights, bpy.data.curves, bpy.data.meshes):
    pass

scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE_NEXT"
scene.eevee.taa_render_samples = 24
scene.render.resolution_x = 960
scene.render.resolution_y = 540
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.film_transparent = False
scene.world.color = (0.025, 0.035, 0.06)
scene.view_settings.view_transform = "AgX"

def material(name, color, metallic=0.0, roughness=0.4, emission=None):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    bs = m.node_tree.nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value = (*color, 1)
    bs.inputs["Metallic"].default_value = metallic
    bs.inputs["Roughness"].default_value = roughness
    if emission:
        bs.inputs["Emission Color"].default_value = (*emission, 1)
        bs.inputs["Emission Strength"].default_value = 1.8
    return m

navy = material("Midnight enamel", (0.012, 0.035, 0.075), 0.55, 0.24)
gold = material("Brushed warm gold", (0.82, 0.39, 0.075), 0.82, 0.22)
cyan = material("Ion cyan", (0.015, 0.48, 0.72), 0.5, 0.2, (0.01, 0.28, 0.65))
floor_mat = material("Graphite stage", (0.025, 0.035, 0.052), 0.28, 0.32)
white = material("Soft lettering", (0.75, 0.88, 1.0), 0.25, 0.28)

def assign(obj, mat):
    obj.data.materials.append(mat)
    return obj

# Circular studio plinth and floor.
bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, -0.16))
assign(bpy.context.object, floor_mat)
bpy.ops.mesh.primitive_cylinder_add(vertices=128, radius=2.15, depth=0.24, location=(0, 0, 0))
plinth = bpy.context.object
plinth.name = "Floating circular display plinth"
assign(plinth, navy)
bev = plinth.modifiers.new("Precision softened edges", "BEVEL")
bev.width, bev.segments = 0.08, 4
plinth.modifiers.new("Weighted studio normals", "WEIGHTED_NORMAL")

bpy.ops.mesh.primitive_torus_add(major_radius=1.93, minor_radius=0.035, major_segments=128, minor_segments=16, location=(0, 0, 0.14))
rim = bpy.context.object
rim.name = "Luminous gold perimeter"
assign(rim, gold)

# Hero object: a polished orbital sculpture.
bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, radius=0.78, location=(0, 0, 1.15))
core = bpy.context.object
core.name = "FORGE orbital core"
core.scale = (1.0, 1.0, 1.0)
assign(core, navy)
for p in core.data.polygons:
    p.use_smooth = True

bpy.ops.mesh.primitive_torus_add(major_radius=1.12, minor_radius=0.055, major_segments=128, minor_segments=20, location=(0, 0, 1.15))
orbit_a = bpy.context.object
orbit_a.name = "Gold orbital ring"
orbit_a.rotation_euler = (math.radians(68), math.radians(18), math.radians(12))
assign(orbit_a, gold)
for p in orbit_a.data.polygons:
    p.use_smooth = True

bpy.ops.mesh.primitive_torus_add(major_radius=1.28, minor_radius=0.025, major_segments=128, minor_segments=12, location=(0, 0, 1.15))
orbit_b = bpy.context.object
orbit_b.name = "Cyan orbital trace"
orbit_b.rotation_euler = (math.radians(18), math.radians(72), math.radians(-20))
assign(orbit_b, cyan)
for p in orbit_b.data.polygons:
    p.use_smooth = True

# Small metallic satellites.
for i in range(3):
    a = i * math.tau / 3 + 0.4
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=0.105,
        location=(1.52 * math.cos(a), 1.52 * math.sin(a), 1.18 + 0.16 * math.sin(a * 2)))
    satellite = bpy.context.object
    satellite.name = f"Orbital satellite {i+1}"
    assign(satellite, gold if i != 1 else cyan)
    for p in satellite.data.polygons:
        p.use_smooth = True

# Typography on the front of the stage.
curve = bpy.data.curves.new("FORGE title", "FONT")
curve.body = "FORGE"
curve.align_x = "CENTER"
curve.size = 0.42
curve.extrude = 0.006
title = bpy.data.objects.new("FORGE title", curve)
scene.collection.objects.link(title)
title.location = (0, -1.55, 0.19)
title.rotation_euler = (0, 0, 0)
assign(title, white)

# Camera.
bpy.ops.object.camera_add(location=(5.9, -8.2, 5.4))
camera = bpy.context.object
camera.name = "Cinematic product camera"
direction = Vector((0, 0, 0.8)) - camera.location
camera.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
camera.data.lens = 52
scene.camera = camera

def area(name, loc, energy, color, size, target=(0, 0, 0.8)):
    bpy.ops.object.light_add(type="AREA", location=loc)
    light = bpy.context.object
    light.name = name
    light.data.energy = energy
    light.data.color = color
    light.data.shape = "DISK"
    light.data.size = size
    light.rotation_euler = (Vector(target) - light.location).to_track_quat("-Z", "Y").to_euler()
    return light

area("Large cool key", (3.5, -4.0, 6.0), 1050, (0.48, 0.72, 1.0), 4.0)
area("Warm gold rim", (-4.0, 1.5, 4.5), 1250, (1.0, 0.48, 0.16), 3.0)
area("Cyan edge strip", (2.0, 4.0, 2.8), 950, (0.12, 0.62, 1.0), 2.5)
area("Front soft fill", (-1.5, -4.5, 2.2), 420, (0.72, 0.84, 1.0), 3.0)

# Subtle world illumination.
world = bpy.data.worlds.new("Midnight studio world") if not bpy.data.worlds else bpy.data.worlds[0]
scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.018, 0.028, 0.055, 1)
world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.35

# Animate the orbital assembly for the MP4 test.
for obj in (orbit_a, orbit_b):
    obj.rotation_mode = "XYZ"
    start = obj.rotation_euler.copy()
    obj.keyframe_insert(data_path="rotation_euler", frame=1)
    obj.rotation_euler.z += math.tau
    obj.keyframe_insert(data_path="rotation_euler", frame=48)
    for fc in obj.animation_data.action.fcurves:
        for key in fc.keyframe_points:
            key.interpolation = "LINEAR"

scene.frame_start = 1
scene.frame_end = 48
scene.render.fps = 24
scene.render.image_settings.color_mode = "RGB"
scene.render.image_settings.file_format = "PNG"
scene.render.filepath = str(OUT / "preview.png")
scene.frame_set(1)

# Save native editable project before rendering.
blend_path = OUT / "forge_orbital_studio.blend"
bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))

# Still preview.
bpy.ops.render.render(write_still=True)

# Short H.264 animation.
scene.render.image_settings.file_format = "FFMPEG"
scene.render.ffmpeg.format = "MPEG4"
scene.render.ffmpeg.codec = "H264"
scene.render.ffmpeg.constant_rate_factor = "MEDIUM"
scene.render.ffmpeg.ffmpeg_preset = "GOOD"
scene.render.filepath = str(OUT / "forge_orbital_preview.mp4")
scene.frame_set(1)
bpy.ops.render.render(animation=True)

print("FORGE_BLENDER_TEST_COMPLETE")
for p in sorted(OUT.iterdir()):
    if p.is_file():
        print(f"OUTPUT {p.name} {p.stat().st_size} bytes")
