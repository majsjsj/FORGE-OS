# FORGE 3D Studio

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
This is a focused browser scene editor, not the Blender desktop application. It does not currently provide sculpting, topology editing, UV unwrapping, node graphs, physics simulation, compositing, or MP4 rendering. PNG is a realtime viewport capture, not a path-traced render. GLB/OBJ export is designed for continuing work in Blender or another 3D application.