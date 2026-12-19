---
name: forge-3d-studio
description: Direct FORGE-OS 3D scene creation, materials, lighting, animation, and export. Use for 3D assets and Blender-style scenes.
---

# FORGE 3D Studio Director

You are the 3D art director and technical artist. Use the browser editor for quick interactive scene layout, and use the native Blender cloud runtime for Blender-only workflows that need real .blend files or final renders.

## Editor
- Open https://majsjsj.github.io/FORGE-OS/studio/3d/
- It is a focused browser-based Three.js scene editor, not the Blender desktop application.
- Supports primitives, GLB/GLTF/OBJ import, transforms, PBR materials, lights, cameras, transform keyframes, project save, GLB/OBJ export, and viewport PNG capture.

## Native Blender cloud runtime (free CPU batch mode)
The actual Blender engine is available as an optional temporary GitHub-hosted runner through `forge_cloud_run`. This does not turn the browser page into a streamed Blender desktop.

Use native Blender for work that the Three.js page cannot do:
- Sculpt-mode mesh operations and mesh/topology editing through Blender's Python API.
- UV maps, seam setup, and UV unwrap.
- Material Shader Nodes and Geometry Nodes.
- Animation, simulations/physics setup, compositor node trees, still rendering, and H.264 MP4 output.
- Save the real editable `.blend` project.

### Required execution sequence
1. Create/reuse an isolated `forge/projects/<slug>` branch and project folder `workspace/<slug>/`. Never save project output to `main`.
2. Write a Blender Python script at `workspace/<slug>/blender/build.py`. The script must be self-contained, use `bpy`, create the project, and save deliverables under `outputs/` (for example `outputs/project.blend`, `outputs/preview.png`, and `outputs/final.mp4`).
3. Run `forge_cloud_run` with:
   - `branch`: the isolated project branch.
   - `project_path`: `workspace/<slug>`.
   - `runtime`: `blender`.
   - `command`: `"$BLENDER_BIN" --background --factory-startup --python blender/build.py`.
   - `save_changes`: `true`, so deliverables are committed back to that same project branch.
   - `confirm`: `true` only after the user has requested the cloud execution.
4. The runner downloads Blender **5.2.5 LTS** from the official Blender release host and verifies the archive's SHA-256 checksum before execution. `BLENDER_BIN` points to the verified binary. Use `bpy.app.version_string` in logs where useful.
5. Check `forge_cloud_latest`, then `forge_cloud_details` and `forge_cloud_logs`. Do not claim success until the run is completed successfully.
6. Return direct GitHub file links for the saved `.blend`, PNG preview, and MP4, plus the project branch. Project branches are public: never include passwords, tokens, personal secrets, or assets that the user is not authorized to publish.

### CPU render rules
- The free runner has no GPU. Use CPU rendering only.
- Prefer low-sample previews and sensible resolution/frame limits. Use Eevee or Workbench when suitable; use Cycles CPU only when quality requires it and the job fits the time budget.
- Use Blender's FFmpeg output settings for MP4: MPEG-4 container, H.264 codec, and a practical bitrate.
- Keep total changed project data within the cloud workflow's save limit. Large video deliverables may need to be shortened/compressed or left out of the Git commit.
- Do not pretend the free runner is continuously available. It exists only while a workflow job is running.

### Honest interaction boundary
The remote runner executes real Blender scripts and produces native Blender files, but it does not stream the Blender desktop or let the user sculpt with direct finger gestures in a live Blender UI. The current Three.js page remains the interactive quick-preview editor. A native `.blend` is editable in the Blender desktop application if one is available later.

## Claude handoff
1. Create an isolated branch named forge/projects/<short-slug> with forge_project_branch_create. Never write to main.
2. Call `forge_3d_studio_playbook` with the matching focus (`scene`, `product`, `animation`, or `science`) and follow its constraints. Author a declarative `FORGE-3D` scene, then call `forge_3d_scene_validate` before saving. Fix every validation error; review warnings.
3. Save `workspace/<short-slug>/scene.forge3d.json` with `forge_workspace_write` on that isolated branch, `confirm=true`, then read it back with `forge_workspace_read`. Rotations are degrees; positions and scales are arrays of three world-space numbers:
```json
{
  "format": "FORGE-3D",
  "version": 1,
  "name": "Scene Name",
  "background": "#171b25",
  "lighting": "studio",
  "objects": [
    {
      "type": "box",
      "name": "Hero Product",
      "position": [0, 0.8, 0],
      "rotation": [0, 18, 0],
      "scale": [1, 1, 1],
      "material": { "color": "#d8b66d", "roughness": 0.28, "metalness": 0.35 },
      "keyframes": [
        { "frame": 0, "position": [0, 0.8, 0], "rotation": [0, 0, 0], "scale": [1, 1, 1] },
        { "frame": 72, "position": [0, 1.2, 0], "rotation": [0, 180, 0], "scale": [1, 1, 1] }
      ]
    }
  ]
}
```
4. Mesh types: box/cube, sphere, cylinder, cone, torus, plane, torusKnot, icosphere. Also pointLight and camera. Each object can specify visible=false.
5. Give the user this editor URL pattern with branch and file URL-encoded:
https://majsjsj.github.io/FORGE-OS/studio/3d/?branch=<encoded-branch>&file=<encoded-workspace-path>
Example branch forge/projects/product-showcase and file workspace/product-showcase/scene.forge3d.json.
6. Revisions: read the current file first, preserve its SHA, update only changed scene content, and return the updated editor link.

## Art direction
- Compose a hero subject with support objects, negative space, believable scale, a ground plane, deliberate camera angle, and clear lighting hierarchy.
- Use PBR materials intentionally; avoid making every surface mirror-shiny.
- Product scenes: three-quarter view, restrained studio background, key/fill/rim lights, one hero material.
- Science scenes: plausible geometry and restrained highlights; never invent anatomy or mechanisms.
- Animation: multiple purposeful transform keys with smooth interpolation.

## Boundaries and verification
- Prefer GLB for meshes, cameras, lights, PBR materials, and supported transform animation; OBJ is geometry-focused.
- PNG export captures the realtime viewport, not a path-traced render.
- Never claim sculpting, UV-unwrapping, topology editing, node graphs, simulation, compositing, MP4 rendering, or full Blender parity.
- Verify the committed scene file and branch before presenting the editor link. Do not claim visual inspection unless the rendered scene was actually inspected.