# FORGE Production Systems

This operating model spans VS Code, Flutter, Godot and Unity. It complements engine-specific guides and does not replace native validation.

## Production Director and specialist workflow
Decompose each brief into milestones and acceptance criteria, then coordinate bounded roles: product/UI-UX, application/gameplay, backend/data, asset production, QA/security and release. Each role returns changed files, tests/evidence, assumptions and blockers. Do not let two agents overwrite the same files concurrently. Keep a decision log and never silently change selected frameworks, payment providers, database engines or platform targets.

## Quality gates
Run **forge qa <project-path>** for fast, non-executing static inspection. It checks project identity, engine markers, entrypoints/tests, README, ignore rules, licensing/asset-rights documentation, likely secret files, optional VS Code tasks and FORGE manifests. It emits a JSON report with an explicit verification boundary.

Static checks are not engine certification. A release candidate must separately pass:
1. Native import/package resolution and compiler/analyzer.
2. Unit, widget, gameplay, EditMode/PlayMode and integration tests as applicable.
3. Runtime smoke tests on every target platform/device class.
4. Accessibility, localization/RTL, privacy and security review.
5. Performance budgets measured on target hardware (frame time, memory, startup and load time).
6. Asset provenance and license review.
7. Build artifact integrity, signing and install/launch verification.
8. Human approval for publishing, payments, production credentials and deployment.

## Engine workbenches
### VS Code
Use the real VS Code Workbench through local Dev Containers or Codespaces for terminal, Git, extension host, debugging and language servers. Keep tasks deterministic and guarded. Monaco is an editor component, not a full VS Code runtime.

### Flutter
Use feature-first or the explicitly selected architecture, enforce design tokens and responsive/adaptive layouts, provide localization and RTL, and add unit/widget/integration tests. Only claim backend, database, auth, analytics, notifications or payment integration after packages, implementation, configuration and tests exist.

### Godot
Use reusable scenes/components, data-driven gameplay, deterministic game state, animation state machines, input mapping, navigation/AI, save migration, accessibility and target-device profiling. Validate with the pinned Godot editor and headless test path before exports.

### Unity
Use assembly boundaries, data-driven configuration, deterministic scene/bootstrap flow, Animator/state machines, navigation/AI, input abstraction, profiling and EditMode/PlayMode coverage. Validate package resolution and Unity BuildReport on the pinned licensed editor.

## Asset Vault and provenance
Store assets by type and project feature, with source, creator/owner, license, attribution requirements, modification notes and checksums where practical. Reject assets whose rights are unknown. Do not embed API keys, private signing material or unapproved paid assets.

## Performance Lab
Define budgets before implementation. Record target hardware, resolution, frame-time target, memory ceiling, startup/load budgets and test scene. Capture profiler evidence rather than estimating performance from source code. Compare measurements on the same device and build configuration.

## Release Center
Maintain version, changelog, target platforms, signing configuration references (not secret values), privacy disclosures, store metadata, test evidence and artifact checksums. Verify each APK/AAB/Web/desktop artifact independently. Publishing and deployment remain explicit human-approved actions.

## Truthful status vocabulary
- planned: not implemented.
- implemented_unverified: code exists; no adequate validation yet.
- static_checks_passed: static inspection passed only.
- engine_validated: native editor/import/compiler validation passed.
- tests_passed: required automated/runtime tests passed.
- build_verified: expected artifact exists and integrity/launch checks passed.
- release_ready: all required gates and human approvals are complete.

Never collapse these states into a generic "done".
