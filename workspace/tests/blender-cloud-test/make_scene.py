import bpy, math, os, time, json

T0 = time.time()
OUT = os.getcwd()
TMP = '/tmp/frames'
os.makedirs(TMP, exist_ok=True)
report = {'blender': bpy.app.version_string}


def log(msg):
    print('[%6.1fs] %s' % (time.time() - T0, msg), flush=True)


def mat(name, color, metallic=0.0, rough=0.4):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = color
    b.inputs['Metallic'].default_value = metallic
    b.inputs['Roughness'].default_value = rough
    return m


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.context.preferences.edit.keyframe_new_interpolation_type = 'LINEAR'

# floor
bpy.ops.mesh.primitive_plane_add(size=30, location=(0, 0, 0))
floor = bpy.context.object
floor.data.materials.append(mat('Floor', (0.08, 0.09, 0.12, 1), 0.0, 0.35))

pivot = bpy.data.objects.new('Pivot', None)
scene.collection.objects.link(pivot)

bpy.ops.mesh.primitive_torus_add(major_radius=1.3, minor_radius=0.42, location=(0, 0, 1.6),
                                 rotation=(math.radians(70), 0, 0), major_segments=64, minor_segments=24)
torus = bpy.context.object
torus.data.materials.append(mat('Gold', (1.0, 0.65, 0.15, 1), 1.0, 0.18))
bpy.ops.object.shade_smooth()

bpy.ops.mesh.primitive_uv_sphere_add(radius=0.75, location=(0, 0, 1.6), segments=48, ring_count=24)
sphere = bpy.context.object
sphere.data.materials.append(mat('Teal', (0.05, 0.75, 0.7, 1), 0.0, 0.12))
bpy.ops.object.shade_smooth()

bpy.ops.mesh.primitive_cylinder_add(radius=1.1, depth=0.25, location=(0, 0, 0.125))
base = bpy.context.object
base.data.materials.append(mat('Base', (0.9, 0.9, 0.92, 1), 0.6, 0.25))

for o in (torus, sphere):
    o.parent = pivot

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

scene.world = bpy.data.worlds.new('World')
scene.world.use_nodes = True
bg = scene.world.node_tree.nodes['Background']
bg.inputs['Color'].default_value = (0.02, 0.025, 0.04, 1)
bg.inputs['Strength'].default_value = 1.0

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

# Cycles, CPU only, kept light
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.use_adaptive_sampling = True
scene.cycles.max_bounces = 4
scene.cycles.use_denoising = True
scene.render.image_settings.file_format = 'PNG'
scene.render.fps = 24
scene.render.resolution_percentage = 100


def set_turn(n):
    pivot.animation_data_clear()
    pivot.rotation_euler = (0, 0, 0)
    pivot.keyframe_insert('rotation_euler', frame=1)
    pivot.rotation_euler = (0, 0, math.radians(360))
    pivot.keyframe_insert('rotation_euler', frame=n + 1)
    scene.frame_start = 1
    scene.frame_end = n


# 1) native .blend first (so it exists even if later steps fail)
set_turn(48)
blend = os.path.join(OUT, 'scene.blend')
bpy.ops.wm.save_as_mainfile(filepath=blend)
report['blend_saved'] = os.path.exists(blend)
log('saved blend')

# 2) probe one video-size frame to measure speed
scene.render.resolution_x, scene.render.resolution_y = 854, 480
scene.cycles.samples = 8
scene.frame_set(1)
scene.render.filepath = os.path.join(TMP, 'f_0001.png')
t = time.time()
bpy.ops.render.render(write_still=True)
t1 = time.time() - t
report['probe_frame_seconds'] = round(t1, 2)
log('probe frame took %.2fs' % t1)

# 3) hero still
scene.render.resolution_x, scene.render.resolution_y = 1280, 720
scene.cycles.samples = 32
scene.frame_set(12)
scene.render.filepath = os.path.join(OUT, 'render.png')
t = time.time()
bpy.ops.render.render(write_still=True)
report['png_saved'] = os.path.exists(scene.render.filepath)
report['still_seconds'] = round(time.time() - t, 2)
log('still took %.1fs' % report['still_seconds'])

# 4) frames for MP4, count chosen from remaining time budget
remaining = 400 - (time.time() - T0)
n = int(min(48, max(8, remaining / (t1 * 1.15))))
set_turn(n)
bpy.ops.wm.save_as_mainfile(filepath=blend)  # keep .blend animation consistent with video
scene.render.resolution_x, scene.render.resolution_y = 854, 480
scene.cycles.samples = 8
report['video_frames_planned'] = n
log('rendering %d frames' % n)
for i in range(2, n + 1):
    scene.frame_set(i)
    scene.render.filepath = os.path.join(TMP, 'f_%04d.png' % i)
    bpy.ops.render.render(write_still=True)
    if i % 6 == 0:
        log('frame %d/%d' % (i, n))
report['frames_rendered'] = len([f for f in os.listdir(TMP) if f.startswith('f_')])

with open(os.path.join(OUT, 'blender_report.json'), 'w') as f:
    json.dump(report, f, indent=2)
log('REPORT ' + json.dumps(report))
