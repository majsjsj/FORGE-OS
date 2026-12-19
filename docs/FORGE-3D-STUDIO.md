# FORGE 3D Studio

FORGE 3D now has two execution modes: the existing interactive Three.js editor and an optional native Blender 5.2.5 LTS CPU/headless runner. See [FORGE Blender Cloud Runtime](FORGE-BLENDER-CLOUD.md) for its exact scope and limits.

Browser editor: https://majsjsj.github.io/FORGE-OS/studio/3d/

## Current capabilities
- Realtime WebGL viewport powered by Three.js.
- Orbit, pan, zoom, perspective, and front/back/left/right/top camera views.
- Primitive scene creation: box, sphere, cylinder, cone, torus, plane, torus knot, and icosphere.
- Scene collection/outliner, selection, visibility, duplication, deletion, and focus.
- Move, rotate, and scale gizmos; local/world coordinates; snapping.
- PBR base color, roughness, metalness, opacity, transparency, and material presets.
- Studio, dramatic, and warm lighting presets; editable world background.
- Add cameras and point lights.
- Transform keyframes, timeline scrubbing, playback, and GLB animation export.
- Open GLB, GLTF, OBJ, and FORGE scene project files.
- Browser-local autosave and portable FORGE scene JSON download.
- Export GLB, OBJ, and viewport PNG.

## Claude integration
The `.claude/skills/forge-3d-studio/SKILL.md` provides the director workflow. Claude creates a `forge/projects/<slug>` branch, writes `workspace/<slug>/scene.forge3d.json` with `forge_workspace_write`, verifies it with `forge_workspace_read`, and returns the editor URL with `branch` and `file` parameters.

## Declarative scene contract
A scene project may contain `format: FORGE-3D`, `version: 1`, `name`, `background`, `lighting`, and an `objects` array. Each object supports `type`, `name`, `position`, `rotation` in degrees, `scale`, `material`, `visible`, and optional `keyframes`. Supported mesh types are `box`, `cube`, `sphere`, `cylinder`, `cone`, `torus`, `plane`, `torusKnot`, and `icosphere`; `pointLight` and `camera` are also supported.

## Boundaries
The browser page itself remains a focused Three.js editor, not the Blender desktop application. Native Blender sculpt/mesh operations, UVs, shader/geometry nodes, simulation setup, compositing, CPU rendering, and MP4 encoding are performed by separate headless Blender Python jobs. These jobs create editable `.blend` files but do not provide a streamed Blender GUI. PNG from the browser page is a realtime viewport capture, not a path-traced render. GLB/OBJ export is designed for continuing work in Blender or another 3D application.