import bpy, math, os, sys, json

OUT = os.getcwd()
TMP = '/tmp/frames'
os.makedirs(TMP, exist_ok=True)
report = {'blender': bpy.app.version_string}

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def mat(name, color, metallic=0.0, rough=0.4):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = color
    b.inputs['Metallic'].default_value = metallic
    b.inputs['Roughness'].default_value = rough
    return m

# floor
bpy.ops.mesh.primitive_plane_add(size=30, location=(0, 0, 0))
floor = bpy.context.object
floor.data.materials.append(mat('Floor', (0.08, 0.09, 0.12, 1), 0.0, 0.35))

# hero group
pivot = bpy.data.objects.new('Pivot', None)
scene.collection.objects.link(pivot)
pivot.location = (0, 0, 0)

bpy.ops.mesh.primitive_torus_add(major_radius=1.3, minor_radius=0.42, location=(0, 0, 1.6), rotation=(math.radians(70), 0, 0))
torus = bpy.context.object
torus.data.materials.append(mat('Gold', (1.0, 0.65, 0.15, 1), 1.0, 0.18))
bpy.ops.object.shade_smooth()

bpy.ops.mesh.primitive_uv_sphere_add(radius=0.75, location=(0, 0, 1.6), segments=64, ring_count=32)
sphere = bpy.context.object
sphere.data.materials.append(mat('Teal', (0.05, 0.75, 0.7, 1), 0.0, 0.12))
bpy.ops.object.shade_smooth()

bpy.ops.mesh.primitive_cylinder_add(radius=1.1, depth=0.25, location=(0, 0, 0.125))
base = bpy.context.object
base.data.materials.append(mat('Base', (0.9, 0.9, 0.92, 1), 0.6, 0.25))

for o in (torus, sphere):
    o.parent = pivot

# lights
bpy.ops.object.light_add(type='AREA', location=(4, -4, 6))
key = bpy.context.object
key.data.energy = 900
key.data.size = 4
key.rotation_euler = (math.radians(50), 0, math.radians(45))
bpy.ops.object.light_add(type='AREA', location=(-5, 3, 3))
rim = bpy.context.object
rim.data.energy = 500
rim.data.size = 3
rim.data.color = (0.5, 0.7, 1.0)
rim.rotation_euler = (math.radians(70), 0, math.radians(-120))

# world
scene.world = bpy.data.worlds.new('World')
scene.world.use_nodes = True
bg = scene.world.node_tree.nodes['Background']
bg.inputs['Color'].default_value = (0.02, 0.025, 0.04, 1)
bg.inputs['Strength'].default_value = 1.0

# camera
bpy.ops.object.camera_add(location=(5.5, -6.5, 3.2))
cam = bpy.context.object
scene.camera = cam
target = bpy.data.objects.new('Target', None)
scene.collection.objects.link(target)
target.location = (0, 0, 1.4)
c = cam.constraints.new('TRACK_TO')
c.target = target
c.track_axis = 'TRACK_NEGATIVE_Z'
c.up_axis = 'UP_Y'
cam.data.lens = 50

# animation: 48 frames, full turn
scene.frame_start = 1
scene.frame_end = 48
scene.render.fps = 24
pivot.rotation_euler = (0, 0, 0)
pivot.keyframe_insert('rotation_euler', frame=1)
pivot.rotation_euler = (0, 0, math.radians(360))
pivot.keyframe_insert('rotation_euler', frame=49)
for fc in pivot.animation_data.action.fcurves if hasattr(pivot.animation_data.action, 'fcurves') else []:
    for kp in fc.keyframe_points:
        kp.interpolation = 'LINEAR'

# render settings (CPU, headless safe)
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 32
scene.cycles.use_denoising = True
scene.render.image_settings.file_format = 'PNG'

# 1) save .blend
blend = os.path.join(OUT, 'scene.blend')
bpy.ops.wm.save_as_mainfile(filepath=blend)
report['blend_saved'] = os.path.exists(blend)

# 2) still PNG
scene.render.resolution_x = 1280
scene.render.resolution_y = 720
scene.render.resolution_percentage = 100
scene.frame_set(12)
scene.render.filepath = os.path.join(OUT, 'render.png')
bpy.ops.render.render(write_still=True)
report['png_saved'] = os.path.exists(scene.render.filepath)

# 3) frames for MP4 (smaller, fewer samples)
scene.cycles.samples = 16
scene.render.resolution_x = 960
scene.render.resolution_y = 540
scene.render.filepath = os.path.join(TMP, 'f_')
bpy.ops.render.render(animation=True)
report['frames'] = len(os.listdir(TMP))

with open(os.path.join(OUT, 'blender_report.json'), 'w') as f:
    json.dump(report, f, indent=2)
print('REPORT', json.dumps(report))
