# FORGE-OS MCP Integration Matrix

This document defines the MCP contract for the complete FORGE production workspace. It distinguishes source handoff, read-only inspection, real execution, and features that remain browser-only or require external configuration.

## Connection surfaces

| Surface | Endpoint/configuration | Scope |
|---|---|---|
| Local stdio MCP | Repository `.mcp.json` → `uv run --directory . forge-mcp` | Local workspace inspection/editing, planning, scaffolding, static QA, image comparison, mobile toolchains/builds, production manifests |
| Remote MCP | `https://forge-os-remote-mcp.majsjsj.workers.dev/mcp` | Isolated GitHub project branches, memory/plans, source batch writes, previews, ephemeral/cloud execution, R2 assets, on-demand builds and artifacts |
| Motion Director sync | `GET /motion-plan?project=workspace/<project>&ref=forge/projects/<name>` | Read-only polling of the latest committed `FORGE_MOTION_PLAN.json` |
| Web preview | `forge_preview_url` | Read-only preview of committed web source |
| Game preview | `forge_game_preview_url` | URL for the latest successfully published Godot/Unity Web build |

Local stdio and remote Worker MCP are separate connections. Adding the local `.mcp.json` does not automatically connect the remote Worker. The Worker source in this branch is not live until an explicitly authorized deployment.

## Domain coverage

| Production domain | MCP handoff | Actual boundary |
|---|---|---|
| Product intake and planning | `forge_project_plan`, `forge_project_plan_save/read`, `forge_project_task_update` | Structured planning and persisted progress; specialist agents are model-directed, not autonomously spawned |
| Project continuity | `forge_project_resume`, `forge_project_context_read/save` | Read/write confirmed decisions, architecture and TODOs; never credentials |
| Version control and recovery | `forge_project_branch_create/list/compare/delete`, `forge_project_backup_create/list/restore/delete` | Isolated branches, point-in-time refs and restore into a new branch |
| Source editing | `forge_workspace_list/read/write/batch_write` | UTF-8 source files; branch-scoped writes; optimistic SHA checks; no direct main writes |
| VS Code | Workspace source tools | Tasks, launch, extensions, settings and Dev Container files are committed source; not a hosted VS Code service |
| Web and SaaS | Workspace, preflight, preview and build tools | Browser preview of committed source; build outputs depend on selected supported workflow |
| Flutter | Workspace, preflight and build tools | Cloud test/APK/AAB/Web/Linux jobs when explicitly dispatched; platform-specific host limits apply |
| Godot and Unity | Workspace, capability audit, preflight, asset/performance/release tools, build and game-preview tools | Native project source and generated systems can be handed off; import/compile/gameplay proof only comes from engine jobs and runtime QA |
| Game asset and character pipeline | Capability audit, asset vault, R2 tools, workspace writes | Rights metadata, catalogs, integrity helpers, character/rig profiles; no automatic model/rig/animation asset generation |
| Animation and cinematics | Workspace source handoff and capability audit | Controllers, IK, viseme and timeline helpers; require authored rigs, clips, blendshapes and engine wiring |
| World and level design | Workspace source handoff and capability audit | World Studio JSON, biome/terrain/foliage/importer source; actual authored materials, colliders, navigation and runtime verification remain project tasks |
| Gameplay/runtime | Workspace source handoff and capability audit | Inventory, quests, dialogue, combat, checkpoints, pooling, audio and game-flow foundations; not a finished game loop |
| Enemy/squad/adaptive AI | Workspace source handoff and capability audit | Perception, memory/noise, behavior trees, roles, posture, encounter orchestration and adaptive scoring; actions/navigation still require project-specific integration |
| UI/UX and visual design | Workspace source handoff, preview and preflight | Source and browser preview; accessibility, RTL and device checks still need review |
| Motion Director | `forge_motion_plan_publish/read` plus polling route | Version-1 plan sync to local Motion Studio; not cloud rendering, audio mastering or verified MP4 export |
| Media/assets | R2 upload/list/download/delete/import/batch-import/multipart tools | Requires configured R2 bucket and signing token; R2 assets must be explicitly imported/synced before build |
| Production readiness | `forge_project_asset_vault`, `forge_project_performance_budget`, `forge_project_release_readiness`, `forge_studio_artifact_save` | Checks committed metadata and user-supplied evidence; does not run profiler, sign or publish |
| Execution and QA | Preflight, terminal/cloud session, build dispatch/status/logs/artifact tools | Preflight is read-only; terminal/cloud/build jobs execute only when explicitly authorized and may consume Actions quota |

## Capability audit

The local and remote MCP servers expose `forge_studio_capabilities` and `forge_project_capability_audit`.

The project audit reports the presence of feature marker files for:
- VS Code workspace
- asset provenance/catalog
- character/rig pipeline
- animation/IK/retarget/visemes
- cinematic timeline
- world/biome/level design
- gameplay/runtime foundations
- enemy/squad/adaptive AI
- scene/prefab tooling
- production manifests
- test scaffolding

The audit is source inventory only. A marker file does not prove that all systems are wired, compile, run, behave correctly or meet performance budgets.

## Motion Director integration contract

1. Claude reads the existing plan with `forge_motion_plan_read`.
2. Claude prepares/revises a version-1 plan with a bounded `clips` array and optional `scenes` and `voiceSegments`.
3. Claude publishes using `forge_motion_plan_publish`, `confirm=true`, and the current `expected_sha` when replacing an existing plan.
4. The tool commits `workspace/<project>/FORGE_MOTION_PLAN.json` on the selected `forge/projects/<name>` branch.
5. The Motion Director browser UI polls `/motion-plan` and imports the latest `{project, branch, sha, plan}` response. HTTP 404 means no plan exists yet.
6. This workflow synchronizes editorial/shot data only. It does not render video or prove MP4 output.

## Final QA order

1. Source inventory and project preflight.
2. Resolve missing feature source, mapping IDs, dependencies and configuration.
3. Verify asset provenance and performance/release manifests.
4. Engine import and package/dependency resolution.
5. Static analyzers and automated unit/gameplay/widget/EditMode/PlayMode/integration tests.
6. Desktop/mobile/Web runtime smoke tests and visual/UX/RTL/accessibility checks.
7. Target-device profiling, artifact signature/hash/install verification.
8. Security/privacy and human release approval.

Tests and builds are intentionally deferred until the user authorizes the final QA phase. No Worker deployment, branch merge, public release or paid service activation is implied by this integration matrix.
