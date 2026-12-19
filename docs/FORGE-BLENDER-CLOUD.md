# FORGE Blender Cloud Runtime (Free CPU Mode)

## Purpose

FORGE uses two complementary 3D paths:

1. The browser-based Three.js editor at https://majsjsj.github.io/FORGE-OS/studio/3d/ for fast interactive scene blocking and WebGL previews.
2. A temporary GitHub Actions runner that downloads the official Blender 5.2.5 LTS Linux binary, verifies its SHA-256 checksum, and runs Blender in background mode using Python scripts.

The native Blender runner is free for this public repository's standard GitHub-hosted runner usage. It is not a continuously running VM, a GPU server, or a remote desktop.

## How to run

Create or reuse an isolated forge/projects/<slug> branch with a project folder at workspace/<slug>/.

Write a complete Blender Python script to workspace/<slug>/blender/build.py. Use bpy to build and save the native project and any outputs under workspace/<slug>/outputs/. Recommended deliverables:

- outputs/project.blend
- outputs/preview.png
- outputs/final.mp4 (only when requested)

Call the forge_cloud_run MCP tool using:

- branch: the selected forge/projects/<slug> branch
- project_path: workspace/<slug>
- runtime: blender
- command: "$BLENDER_BIN" --background --factory-startup --python blender/build.py
- save_changes: true
- confirm: true after the user has explicitly requested execution

The job downloads Blender 5.2.5 LTS from the official Blender download host, verifies the release-provided SHA-256 checksum, checks the Blender runtime and FFmpeg, then runs the script. Blender jobs have a 20-minute command limit and a 30-minute workflow limit. The native Blender binary is not committed to the repository.

Track the run with forge_cloud_latest, forge_cloud_details, and forge_cloud_logs. Never report a successful render or save until the workflow run has completed with a successful conclusion.

## Supported native Blender work

Because scripts use the actual Blender Python API, they can create and modify real Blender datablocks, including:

- Mesh creation/editing and sculpt-mode operations
- UV layers, seams, and UV unwrap operations
- Material Shader Node trees
- Geometry Node groups and modifiers
- Keyframed animation and scene setup
- Physics and simulation configuration
- Compositor node trees
- CPU still rendering and H.264 MP4 output through Blender's FFmpeg integration
- Native .blend project saving

These are capabilities of Blender itself, accessed through scripted jobs. They are not separate live GUI panels in the Three.js page.

## Free-tier limits

- CPU only: no CUDA/OptiX GPU rendering or GPU simulation.
- Each run is temporary. There is no always-on Blender process or live desktop stream.
- The command can run for up to 20 minutes; complex Cycles scenes, dense geometry, high resolutions, long animations, or simulations may not finish in that budget.
- Use a preview pass first, low samples and modest resolution; use Eevee or Workbench when suitable, and Cycles CPU for small/final jobs only when feasible.
- Workflow saves are restricted to the project's isolated branch and the existing cloud-session delta limits (250 changed paths / 75 MB). Large MP4 files may exceed this limit; compress or shorten them, or keep only the native project and preview in the branch.
- Project branches in this repository are public. Do not store passwords, credentials, personal secrets, private client assets, or content the user is not authorized to publish.

## What the user sees

The user can work from a phone through Claude and the browser editor. Claude submits Blender jobs, checks logs, and returns direct GitHub links to committed outputs. The browser editor remains the interactive Three.js viewport. The user does not see or control a live Blender desktop in this free mode; a true streamed GUI and GPU-backed interactive session would require a different, typically paid, always-on compute host.
