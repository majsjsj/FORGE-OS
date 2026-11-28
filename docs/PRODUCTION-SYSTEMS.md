# FORGE Production Systems

This operating model spans VS Code, Flutter, Godot and Unity. It complements engine-specific guides and does not replace native validation.

## Production Director and specialist workflow
Decompose each brief into milestones and acceptance criteria, then coordinate bounded roles: product/UI-UX, application/gameplay, backend/data, asset production, performance, QA/security and release. Each role returns changed files, tests/evidence, assumptions and blockers. Avoid conflicting edits. Keep a decision log and never silently change selected frameworks, payment providers, databases or target platforms. Dedicated Claude skills are provided for VS Code, Flutter, Godot and Unity.

## Quality gates
Run `forge qa <project-path>` or MCP tool `forge_project_quality` for non-executing static inspection. It checks project identity, engine markers, entrypoints/tests, README, ignore rules, licensing/asset-rights documentation, likely secret files, VS Code tasks/launch/extensions/settings and optional Dev Container configuration. It emits a JSON report with an explicit verification boundary.

Static checks are not engine certification. A release candidate must separately pass native import/package resolution, compiler/analyzer, unit/widget/gameplay/EditMode/PlayMode/integration tests, runtime smoke tests, accessibility/localization/RTL, privacy/security, target-device profiling, asset provenance, artifact integrity/install verification and human approval.

## Production Center UI
The Studio's **PRODUCTION** panel is a local-first authoring surface for the same three production manifests: `ASSET-RIGHTS.json`, `FORGE-PERFORMANCE.json` and `FORGE-RELEASE.json`. It stores the working draft in this browser's local storage and exports a JSON bundle containing those manifest payloads. Split the exported `files` entries into the three named project-root files before invoking the local or remote MCP tools.

The panel can record asset path/source/owner/license, target device/build details, manually supplied profiler measurements and release evidence states. Empty measurements remain absent; the panel never runs a profiler or validates that user-entered measurements are genuine. Release evidence starts as `not_run`; a user must review evidence before changing a gate. This UI does not call the MCP server, inspect a connected repository, run tests/builds, sign artifacts or publish releases. Browser-local drafts do not sync across devices.

## Project-bound manifest handoff
The Production Center accepts a project path under `workspace/` and an existing isolated branch under `forge/projects/`. **Copy save request to Claude** packages the three manifest files and a bounded instruction for the connected FORGE MCP session. Claude should read existing files first with `forge_workspace_read`, preserve each returned `expected_sha`, and then use `forge_workspace_batch_write` to commit all three files atomically on the selected project branch. The batch-write tool requires explicit confirmation and blocks direct writes to `main`.

This is a handoff, not a browser-to-MCP network connection: copying the request does not commit anything. The user must send it to the Claude conversation with the FORGE MCP server connected. The selected project branch must already exist; branch creation, tests, builds and deployment remain separate actions.
 
## Project versioning and point-in-time backups
The Project Workspace offers handoffs for `forge_project_backup_create`, `forge_project_backup_list` and `forge_project_branch_compare`. A backup is a Git ref pointing to the current project commit; it is a point-in-time snapshot, not a duplicate file archive or external R2 upload. The remote MCP retains up to 25 snapshots per project and blocks creation at the limit rather than silently deleting older backups.

Restore uses `forge_project_backup_restore` and requires the exact backup ref plus a new, unused `forge/projects/` branch. It creates a new branch from the selected snapshot; it never overwrites the source project branch. The UI validates the requested ref shape and destination name, while the MCP verifies that the backup belongs to the selected source project and that the destination branch does not already exist. Backup deletion is deliberately not exposed as a one-click Studio action; use the MCP tool only after reviewing the exact backup ref.

`forge_project_branch_compare` is read-only and compares the selected project branch against `main`. It does not merge, rebase or publish changes. All backup, restore and compare actions are handoffs to Claude with the FORGE MCP connection; copying a prompt does not itself perform the operation.

## Asset Vault
The Project Workspace provides a handoff for `forge_project_asset_vault` and a separate rights-manifest preparation request. The audit is read-only. A rights manifest may be proposed only from verified source/owner/license information; unknown fields must remain unresolved and be returned to the user rather than guessed. Review the proposed diff before approving a write. Binary asset upload and external object storage are separate workflows and are not implied by this text-manifest action. Local MCP tool `forge_asset_vault` inventories common image/audio/video/3D/font assets, calculates SHA-256 hashes and reports provenance gaps. Remote Claude MCP exposes `forge_project_asset_vault`, which inventories committed project assets and reports provenance gaps using Git blob IDs. Copy `templates/production/ASSET-RIGHTS.template.json` to the project root as `ASSET-RIGHTS.json`, then record each asset's exact relative path, source, owner and license. A hash is an integrity identifier, not proof of ownership. Unknown rights block release.

## Performance Lab
Local MCP tool `forge_performance_budget` and remote Claude MCP tool `forge_project_performance_budget` compare supplied profiler measurements against declared budgets; it does not run a profiler or fabricate measurements. Copy `templates/production/FORGE-PERFORMANCE.template.json` to the project root as `FORGE-PERFORMANCE.json`. Record exact device/build conditions, budgets and measurements. The minimum-FPS metric is evaluated as a lower bound; other numeric metrics are upper bounds.

## Release Center
Local MCP tool `forge_release_readiness` and remote Claude MCP tool `forge_project_release_readiness` read `FORGE-RELEASE.json` and report evidence gates. Start from `templates/production/FORGE-RELEASE.template.json`. Each gate remains `not_run` until actual evidence is reviewed and explicitly recorded as `passed` or `failed`. The tool never builds, signs, uploads or publishes. Publishing, production credentials and deployment require separate human approval.

## Evidence-based task lifecycle
Remote MCP exposes `forge_project_plan_read`, `forge_project_plan_save` and `forge_project_task_update` for persistent roadmap tracking in `FORGE_PLAN.json`. Updates require the latest plan blob SHA (`expected_sha`) to prevent stale concurrent writes, and every update requires explicit `confirm=true`. Each task retains a bounded status-update history.

A task cannot be marked `completed` unless all declared dependencies are already completed, an acceptance summary is supplied, and at least one evidence path is provided. Each evidence path must point to an existing file inside `workspace/` on the same project branch; the tool reads it and records its Git blob SHA and verification time. This confirms that the referenced file exists and is pinned to a version, not that its contents prove the acceptance claim. The responsible agent must inspect the evidence and judge the acceptance criteria. Reopening or blocking a task clears its previous completion stamp/evidence while retaining the update history. A stale plan SHA is rejected; reread before retrying.

Task status updates do not execute tasks, tests, builds or deployments. Keep the final QA task last and do not mark it complete until actual final QA evidence exists.

## VS Code
Use the real VS Code Workbench through local VS Code or Dev Containers/Codespaces for terminal, Git, extension host, debugging and language servers. Monaco is an editor component, not a full VS Code runtime. Workspace quality checks validate tasks, launch profiles, extension recommendations, settings and Dev Container JSON when present.

## Flutter
Use feature-first or the explicitly selected architecture, design tokens, responsive/adaptive layouts, localization and RTL, and unit/widget/integration coverage. Only claim backend, database, auth, analytics, notifications or payment integration after packages, implementation, configuration and tests exist.

## Godot
Use reusable scenes/components, data-driven gameplay, animation state machines, input mapping, navigation/AI, save migration, accessibility and target-device profiling. Validate with the pinned Godot editor and headless test path before exports.

## Unity
Use assembly boundaries, data-driven configuration, deterministic scene/bootstrap flow, Animator/state machines, navigation/AI, input abstraction, profiling and EditMode/PlayMode coverage. Validate package resolution and Unity BuildReport on the pinned licensed editor.

## Truthful status vocabulary
- planned: not implemented.
- implemented_unverified: code exists; no adequate validation yet.
- static_checks_passed: static inspection passed only.
- engine_validated: native editor/import/compiler validation passed.
- tests_passed: required automated/runtime tests passed.
- build_verified: expected artifact exists and integrity/launch checks passed.
- release_ready: all required gates and human approvals are complete.

Never collapse these states into a generic "done".

## Project Workspace and resumable project context
The Studio's **PROJECT WORKSPACE** panel reads the public FORGE-OS repository through GitHub's public REST API. It lists existing branches (with bounded pagination), reads the recursive repository tree, filters files under a validated `workspace/` path, supports filename filtering, and opens small text files in a text-only viewer. It does not execute project files, render untrusted HTML/SVG, or expose binary/oversized files in the viewer. GitHub API rate limits and truncated trees may limit discovery.

**Restore project state** reads the project's `FORGE-PROJECT-CONTEXT.json`, `FORGE_CONTEXT.md`, `FORGE_PLAN.json` and `TODO.md` when present. It reports saved context, decision counts, task status totals and the next dependency-ready task; it never modifies these files. **Copy continue request** prepares a handoff asking Claude to call `forge_project_resume` and `forge_project_plan_read`, inspect the actual project files and continue from the next actionable task. The handoff does not execute Claude or call MCP itself.

The editable context and decision log remain in browser local storage on that device. **Copy memory sync request** packages them as `FORGE-PROJECT-CONTEXT.json` for the MCP batch-write workflow. Sync is pre-validated to an existing branch under `forge/projects/` and a project directory below `workspace/`. This is a handoff only: the user must send it to Claude with FORGE MCP connected; no repository write occurs from the browser. Claude must read existing files first and preserve `expected_sha`; the MCP batch-write tool requires explicit confirmation. The browser explorer is read-only and is not a private-repository credential client.
