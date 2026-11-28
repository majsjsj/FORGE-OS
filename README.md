# FORGE-OS

**FORGE-OS** is a model-agnostic AI development workspace. It is designed to work with Claude through MCP, or with a separately hosted model through the FORGE AI gateway.

## Current foundation

- FORGE Director: deterministic project classification, task breakdown, and specialist-agent routing (planning only).
- Project studios and scaffolds for web, Android, Flutter, browser games, Unity, Godot, SaaS, and APIs.
- A clean, project-agnostic browser workspace with Monaco editing, a sandboxed preview, and desktop/mobile viewport sizing.
- Mobile build pipeline: local toolchain detection and guarded APK/AAB build adapters for Gradle/Flutter, plus Unity/Godot Android export entry points.
- Google Play preparation: listing metadata and a human-review release checklist.
- AdMob planning: platform-specific setup plans with test-mode placeholders; no live ad IDs or automatic publishing.
- FORGE Vision: image metadata and basic screenshot pixel-difference comparison (optional Pillow).
- Repair engine: bounded verification/repair-loop primitive with caller-supplied callbacks.
- FORGE AI gateway: OpenAI-compatible endpoint adapter for local models.
- MCP server, CLI, workspace-scoped file operations, tests, and Claude Code skills.

## Install

Requires Python 3.11+ and uv.

```bash
git clone https://github.com/majsjsj/FORGE-OS.git
cd FORGE-OS
uv sync --dev
uv sync --extra vision
```

## CLI

```bash
uv run forge direct "Build an Android habit tracker"
uv run forge scaffold web ./my-web-app
uv run forge scaffold android ./my-android-app
uv run forge scaffold flutter ./my-flutter-app
uv run forge scaffold godot ./my-godot-game
uv run forge scaffold unity ./my-unity-game
uv run forge toolchains
uv run forge build ./my-flutter-app apk
uv run forge build ./my-flutter-app aab
uv run forge play-package ./my-flutter-app --name 'My App' --package-id com.example.myapp --short 'A useful app' --description 'Full app description'
uv run forge ads ./my-flutter-app --platform flutter --formats banner,interstitial,rewarded
uv run forge scaffold game ./my-game
uv run forge scaffold saas ./my-saas
uv run forge scaffold api ./my-api
uv run forge inspect ./my-web-app
uv run forge model-status
uv run pytest
```

Scaffolding refuses to overwrite existing files.

## Universal browser workspace

Open [FORGE Studio](studio/index.html). It starts with a clean, empty HTML/CSS/JavaScript workspace in `workspace/blank-project/`. There is no preloaded sample game or reference app. The AI can generate the project structure and files from the user's brief.

The browser editor uses Monaco (the VS Code editor engine), a sandboxed local preview, and desktop/mobile viewport sizing. Drafts are stored in browser localStorage. For the **real VS Code workbench** (integrated terminal, Git, extension host, Dart analyzer/debugger and Flutter tasks), open the repository in GitHub Codespaces or a local VS Code Dev Container. The Dev Container installs Flutter 3.50.1 and the Dart/Flutter extensions, and recommends Godot GDScript, Unity/C# and cross-engine tooling. Codespaces creation is user-triggered and may consume quota or incur charges. The embedded Monaco editor does not commit automatically.

## On-demand development environments

See [on-demand environments](docs/ON-DEMAND-ENVIRONMENTS.md). The repository now includes a reproducible VS Code Dev Container definition with Flutter 3.50.1, Dart/Flutter extensions, launch/debug settings and runnable build/test tasks, plus a manual-only GitHub Actions workflow for Web, Flutter (test/APK/AAB/Web/Linux), Godot headless checks/exports, and Unity Linux builds gated by a `UNITY_LICENSE` secret. Jobs use temporary GitHub-hosted runners, short timeouts, and short artifact retention; they do not run on every push. Godot exports require matching project presets; Flutter Android exports require the Android SDK, while Flutter Web/Linux outputs use their matching runner dependencies. Unity requires an authorized license. No paid service is activated automatically. GitHub Actions and Codespaces quotas/billing remain account-dependent.

### Flutter and full VS Code development

- The FORGE Flutter Engine generates a layered 27-file Flutter starter (app/core/features), Material 3 light/dark themes, English/Arabic/Egyptian Arabic ARB localization, ChangeNotifier state, debug-safe logging, environment-safe --dart-define configuration, unit/widget/integration test starters, and a verified ZIP directory/CRC structure. It also generates project-level VS Code settings, launch profiles and tasks.
- Advanced architecture, navigation, API, storage, authentication, payments, notifications and analytics selections are recorded as implementation requirements. They are not claimed as integrated until their SDKs, code, credentials and tests are actually added.
- The Dev Container provides Flutter/Dart, Java 17 and Linux desktop build dependencies. The full remote VS Code Workbench is available through GitHub Codespaces or local VS Code Dev Containers, with terminal, Git, extensions, debugger and Flutter + Godot + Unity tasks (Godot/Unity executables remain separate installs).
- Flutter cloud builds support test, Android APK/AAB, Web and Linux. iOS/macOS/Windows require matching host runners. Android SDK setup is interactive and requires the developer to review and accept licenses.

### Multi-engine VS Code workspace\n\nThe root VS Code workspace now recommends Godot Tools, Unity Visual Studio Tools, C# Dev Kit, C/C++ tooling and GitHub Actions alongside Flutter. Its task runner exposes guarded Godot validate/run/test/export and Unity launch/EditMode/PlayMode/Android APK tasks. Each generated Godot/Unity project also includes its own `.vscode` extension recommendations, settings and engine tasks. Godot 4 and Unity 6 Editor are not bundled into the Flutter container; Unity also requires a valid license and matching modules. See [the multi-engine VS Code guide](docs/FLUTTER-VSCODE-ENGINES.md).\n\n## Shared production quality systems\n\nFORGE now includes a non-executing static quality gate exposed as `forge qa <project-path>` and the MCP tool `forge_project_quality`. It checks project structure, engine entrypoints/tests, secret hygiene, licensing/asset-rights records and optional VS Code task configuration. It reports native engine import, runtime tests, performance profiling and release artifact verification as `not_run` until those separate workflows produce evidence. See [Production Systems](docs/PRODUCTION-SYSTEMS.md) and the [FORGE Production Director skill](.claude/skills/forge-production-director/SKILL.md).\n\n## Run your own model (no Claude required)

See [FORGE AI setup](docs/FORGE-AI.md). Configure `FORGE_MODEL_BASE_URL` and `FORGE_MODEL_NAME` for an OpenAI-compatible endpoint such as a local Ollama server. FORGE does not yet ship its own trained foundation-model weights.

## Remote chat controller

The repository now includes a deployable, authenticated stateless MCP Worker for Claude custom connectors. It can create/edit project files in isolated project branches, run explicitly authorized short terminal commands or 10-minute cloud sessions, optionally save cloud-session changes (up to 200 files / 50 MB) back to the same project branch, dispatch on-demand builds, and inspect run status, jobs, artifacts, and logs. See [remote MCP setup](docs/REMOTE-MCP-SETUP.md) and the manual [deployment workflow](.github/workflows/deploy-remote-mcp.yml). **It is source code only until you add the required GitHub repository secrets and run the deployment workflow.** After deployment, add it as a custom connector in Claude web; the connected tools can then be enabled in Claude mobile. The current controller is single-owner and does not yet sync uncommitted browser drafts, download artifact bytes, or provide multi-user isolation and a per-user secret vault.

See [chat-operated studio architecture](docs/CHAT-OPERATED-STUDIO.md) for the full security and delivery gates. The `forge-studio` Claude Code skill defines safe project execution and honest capability reporting.

## MCP tools

The stdio MCP server exposes project inspection, safe file operations, planning/routing, studio scaffolding, model status/chat, screenshot comparison, image metadata, and Python pytest. Open this repository in an MCP-compatible host. The checked-in `.mcp.json` is configured for Claude Code.

## Honest capability boundaries

This release is a functional foundation, not a fully autonomous software factory. Director routing does not yet execute independent agents. Studio templates are starters, not production apps. Vision currently performs pixel-level comparison, not semantic image understanding or automatic image-to-UI conversion. The repair loop needs an external trusted repair callback. The model gateway connects to an existing model; it does not train FORGE weights.

See [mobile and game pipeline](docs/MOBILE-GAME-PIPELINE.md), [architecture](docs/ARCHITECTURE.md), [studios](docs/STUDIOS.md), [vision and repair](docs/VISION-AND-REPAIR.md), and [roadmap](docs/ROADMAP.md).


## Unified Flutter and VS Code Engines

See [Flutter and VS Code Engines](docs/FLUTTER-VSCODE-ENGINES.md). FORGE Studio now includes one Flutter project configurator/starter generator and one Monaco-based IDE integration. Their actual SDK/build boundaries are documented explicitly.

## Production systems added on the development branch

The production toolset includes the FORGE Production Director, specialist Claude skills for VS Code/Flutter/Godot/Unity, static project quality inspection (`forge qa` / `forge_project_quality`), asset provenance inventory (`forge_asset_vault` / remote `forge_project_asset_vault`), evidence-based performance budget comparison (`forge_performance_budget` / remote `forge_project_performance_budget`) and release evidence assessment (`forge_release_readiness` / remote `forge_project_release_readiness`). Templates live in `templates/production/`; details are in [Production Systems](docs/PRODUCTION-SYSTEMS.md). The project planner now sequences final QA after implementation, integrations, assets/performance and release preparation. These are committed on the feature branch; they are not yet merged or deployed.
