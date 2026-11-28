# FORGE Professional Game Studio — Production Notes

## Engine profiles

The Studio supports four native starter profiles:

- Godot 2D
- Godot 3D
- Unity 2D
- Unity 3D

The PRO Workbench creates an engine-specific production contract covering architecture, gameplay, rendering, animation, AI, audio, UI/UX, networking, optimization, QA and release. Each native starter ZIP also carries a versioned project manifest with required systems, asset-rights policy, quality gates and explicit engine/test/build verification states.

## Native starter contents

### Godot 2D / 3D
- Godot 4.4.1 cloud-runner target.
- Native `project.godot` and main scene.
- Player controller, camera and collision setup.
- `ForgeGameState` autoload with versioned local save/load and pause control.
- Reusable patrol AI and health components.
- `tests/run_tests.gd` smoke runner checks scene nodes, save/load, AI script loading and health behavior.
- Export presets: `Web`, `Linux`, `Android` (APK), and `Android AAB` (Gradle AAB).

### Unity 2D / 3D
- Unity editor pinned to `6000.0.23f1`.
- Package manifest with Unity Test Framework.
- Editor bootstrap creates a starter scene and enables it in Build Settings only when no Unity scene assets already exist.
- A generated `Assets/Editor/BuildScript.cs` implements the `BuildScript.BuildAndroid` entry point used by the guarded local Unity Android build adapter; it selects ARMv7 + ARM64 and verifies the Unity `BuildReport` before success.
- Each generated Godot/Unity project includes engine-specific `.vscode/extensions.json`, settings and tasks for engine validation, tests, launch or export.
- Player/controller bootstrap, camera (3D), persistent `ForgeGameState`, versioned JSON save/load, patrol AI and health components.
- PlayMode test assembly checks bootstrap, physics/controller setup, camera/light and save/load/health behavior.

## Cloud build matrix

| Engine | Test | Android APK | Android AAB | Web | Linux |
|---|---:|---:|---:|---:|---:|
| Godot | Yes | Yes | Yes | Yes | Yes |
| Unity | Yes | Yes | Yes | Yes (WebGL) | Yes |

Godot APK uses the `Android` preset. Godot AAB uses the separate `Android AAB` preset, which enables Gradle and AAB export format. AAB signing requires the configured release keystore secrets.

Unity cloud jobs require `UNITY_LICENSE`. Android AAB additionally requires the Android signing secrets. Windows, macOS and iOS exports are editor capabilities but are not wired to the current Linux cloud runner; use an appropriate local or dedicated runner.

## Verification boundaries

- JavaScript syntax and starter ZIP structure/CRC/JSON were checked during development.
- Godot and Unity projects have **not** been opened or executed by the engine in this development pass.
- The generated Godot and Unity smoke tests are included but have **not** been run yet.
- The MCP preflight is read-only and static. It checks manifests, main-scene references, export presets, Unity version/packages and test-file presence; it does not prove runtime correctness.
- A Web preview requires a successful engine Web/WebGL export first.
- No build, GitHub Actions dispatch, deployment, merge or publication is performed without explicit approval.

## Claude execution sequence

1. Resume and inspect the exact isolated project branch.
2. Read the production contract and current engine version.
3. Generate/update native files in bounded batches; preserve existing work.
4. Run `forge_project_preflight` before any engine execution.
5. Ask for explicit approval before quota-consuming tests/builds, paid services, signing or publishing.
6. Report exact commands, outputs, logs and test results; never label static checks as runtime tests.
