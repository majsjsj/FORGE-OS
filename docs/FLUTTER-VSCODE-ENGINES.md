# FORGE Flutter and VS Code Engines

## One Flutter Engine

FORGE maintains one Flutter Engine and one Flutter project per app. The generator creates a downloadable source ZIP with:

- A runnable Flutter starter with `app/`, `core/`, and `features/home/{data,presentation}` layers; Material 3 Light/Dark themes; a native ChangeNotifier controller; safe debug-only logging; and controller unit tests.
- ARB localization files for English, Arabic, and Egyptian Arabic, with `l10n.yaml` and generated localization output configuration.
- Controller unit tests, Widget tests and Integration test starters, a repository contract/local implementation, `--dart-define` runtime configuration, and a generated project specification.
- A secret-safe `.gitignore` that excludes `.env` files and Android signing material while preserving `.env.example`.
- A validated Dart package identifier, pubspec.yaml, Flutter localization, lint configuration and a widget smoke test.
- .vscode workspace settings, Dart/Flutter extension recommendations, launch profiles and runnable tasks.
- A project specification that records the requested platforms, identity, backend/auth/payment choices and explicit verification status.

The generated archive is a real layered source project, not a finished production app. The user/agent generates native platform folders using Flutter CLI and then implements the product-specific screens, domain logic, persistence, API, authentication, payments, permissions, privacy, accessibility and release configuration. The selected architecture/state-management/navigation/API/storage values are recorded as requested decisions. The implemented baseline remains Feature-first + native ChangeNotifier + Navigator 1.0, with no API client or offline storage configured. Riverpod, Bloc, go_router, Dio, Drift, authentication, payments, notifications and analytics are not silently represented as installed integrations. The generator does not invent backend credentials or claim that a selected payment provider has been integrated.

### Real execution environments

The repository Dev Container installs the same pinned Flutter stable version used by the cloud workflow (3.50.1), Dart, Git and the Flutter/Dart VS Code extensions. It also recommends Godot Tools, C# Dev Kit, the Unity Visual Studio Tools extension, C/C++ tooling, GitHub Actions, Docker and container development extensions. The container does not silently download Godot or Unity Editor binaries; these are large/separately licensed toolchains and must be installed on an appropriate host. Open the repository in GitHub Codespaces or VS Code Dev Containers to get a real VS Code session with terminal, Git, extension host, Dart analyzer and debugger. The repository `.vscode/tasks.json` includes Flutter doctor, dependency, analyze, unit/widget/integration test, coverage, Web, APK, AAB and Linux tasks, plus guarded Godot validation/run/headless-smoke-test/Web/Linux export tasks and Unity Editor launch/EditMode/PlayMode test tasks. Godot tasks require a Godot 4 CLI on PATH. Unity tasks require Unity 6 Editor installed and licensed, exposed as `UNITY_EDITOR` or on PATH. These tasks execute only when a developer explicitly starts them.

Android SDK/platform packages and Android license acceptance are separate setup requirements in an interactive developer environment. Run `bash .devcontainer/setup-android-sdk.sh` from the repository terminal to install the pinned command-line tools and SDK platform/build-tools; the script verifies Google's published SHA-256 and presents the license prompt for the developer to review and accept. It is not run automatically. iOS/macOS builds require macOS with Xcode; Windows builds require Windows. A Linux Codespace cannot provide an iOS simulator or Windows toolchain.

### FORGE cloud build support

| Output | Real command | Artifact |
|---|---|---|
| Test | flutter pub get, flutter analyze, flutter test when tests exist | Logs/test result |
| APK | flutter build apk --release | Android APK |
| AAB | flutter build appbundle --release | Android App Bundle |
| Web | flutter build web --release | Deployable build/web |
| Linux | flutter build linux --release | Linux release bundle |

Every successful build artifact includes a SHA-256 integrity manifest. A workflow dispatch consumes GitHub Actions quota. Dispatch is not automatic; the user must explicitly request the specific test/build, and the run and artifact must be inspected before reporting success. Signing secrets are required where applicable and must never be committed into source.

## One VS Code Engine

FORGE has one IDE engine with two clearly separated surfaces:

1. **Embedded Studio editor:** Monaco for editing the current browser workspace, local drafts, live preview and lightweight project search/replace. It is not the full VS Code application and does not fake an OS terminal or debugger.
2. **Full remote IDE:** the repository Dev Container can be opened in GitHub Codespaces or a local VS Code Dev Containers installation. This is the actual VS Code workbench with Explorer, tabs, command palette, integrated terminal, Git, extensions, language services, Flutter/Dart debugging, tasks and launch configurations.

The Codespaces link is user-triggered. Creating a Codespace provisions remote compute and may consume the user's included quota or incur charges depending on their GitHub plan and settings. FORGE never creates one automatically. GitHub.dev and vscode.dev are lightweight browser editors and do not replace Codespaces when a terminal, debugger or full extension host is required.

## Verification boundaries

- JavaScript syntax was checked after the generator changes.
- The generator's ZIP structure must be validated independently; ZIP creation does not mean the Flutter SDK has compiled the project.
- No Flutter SDK command, analyzer, widget test, emulator, device build or Codespaces session is claimed as run unless a corresponding execution log is available.
- No GitHub Actions workflow was dispatched, no Codespace was created, and no paid service was activated during this change.


## Multi-engine VS Code workspace

The root VS Code workspace is the common engineering cockpit, not a fake engine editor:

- **Flutter/Dart:** pinned Flutter SDK in the Dev Container, Dart analyzer, Flutter extension, launch profiles and test/build tasks.
- **Godot:** GDScript language tooling and tasks for project validation, running, headless smoke tests and Web/Linux export. The actual Godot 4 executable and matching export templates must be installed separately.
- **Unity:** C# Dev Kit and Unity editor tooling recommendations, plus Editor launch and EditMode/PlayMode test tasks. Unity Editor installation, license activation, modules and project version must match the project's `ProjectVersion.txt`.
- **Cross-engine:** Git, Docker/Dev Containers, GitHub Actions, YAML/JSON, code diagnostics, formatting and test explorer recommendations.

The container remains Flutter-first because Unity Editor is separately licensed and not suitable for automatic installation in this general-purpose image. Godot and Unity tasks fail with actionable setup messages when their executables are absent. Android/iOS/desktop export still requires the corresponding SDK, templates, signing setup and host platform.

### Workspace verification status

The VS Code JSON files are configuration, not proof that an extension host or native engine is running. Validate them with JSON parsing and inspect the task definitions; then run the relevant engine task on a host with the SDK installed. Do not call a missing SDK an integration failure in the workspace configuration, and do not call a configured task a successful build.


### Flutter starter quality baseline

The generated project includes a debug-only logger gated by both `kDebugMode` and `ENABLE_DEBUG_LOGS`, an environment config using `--dart-define`, a ChangeNotifier controller with unit tests, a widget smoke test, and a connected-device integration-test starter. The project specification records the difference between requested choices and implemented integrations (for example, API/storage/backend/auth/payment/push/analytics remain unconfigured until code, dependencies, credentials and tests are supplied).

The generator validates app-name/package defaults, supported target platforms, locale and six-digit theme color before creating files. This is generator validation only; Dart analysis and Flutter runtime tests still require the Flutter SDK.
