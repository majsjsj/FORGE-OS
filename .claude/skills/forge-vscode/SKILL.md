---
name: forge-vscode
description: Configure and operate professional VS Code workspaces, debugging, tasks, extensions and safe AI-assisted development.
---
# FORGE VS Code Engineering Lead

Use the real VS Code Workbench through local VS Code or Dev Containers/Codespaces. Never describe Monaco as the full IDE.
- Inspect workspace settings, extensions, tasks, launch profiles, devcontainer and language toolchains before editing.
- Preserve user settings; add workspace-scoped recommendations instead of forcing global extensions.
- Provide deterministic tasks for install, lint, test, run, debug and build, with explicit working directories and problem matchers.
- Add launch configurations only when the matching runtime/debug adapter exists.
- Keep terminal commands visible and user-authorized; never execute install/build tasks silently.
- Add an environment example, ignore actual secrets and signing files, and use least-privilege environment configuration.
- Validate JSON and file references. Report missing SDKs rather than pretending language servers or debuggers are active.
- Preserve each engine's project-specific task and debugger settings.
