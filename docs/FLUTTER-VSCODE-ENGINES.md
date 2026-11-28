# FORGE Flutter and VS Code Engines

## One Flutter Engine

FORGE maintains one Flutter Engine and one Flutter project per app. The generator creates a downloadable source ZIP with:

- A runnable Flutter app with `app/`, `core/`, and `features/home/{data,presentation}` layers; Material 3 Light/Dark themes; and a native ChangeNotifier controller.
- ARB localization files for English, Arabic, and Egyptian Arabic, with `l10n.yaml` and generated localization output configuration.
- Widget and Integration test starters, a repository contract/local implementation, `--dart-define` runtime configuration, and a generated project specification.
- A secret-safe `.gitignore` that excludes `.env` files and Android signing material while preserving `.env.example`.
- A validated Dart package identifier, pubspec.yaml, Flutter localization, lint configuration and a widget smoke test.
- .vscode workspace settings, Dart/Flutter extension recommendations, launch profiles and runnable tasks.
- A project specification that records the requested platforms, identity, backend/auth/payment choices and explicit verification status.

The generated archive is a real layered source project, not a finished production app. The user/agent generates native platform folders using Flutter CLI and then implements the product-specific screens, domain logic, persistence, API, authentication, payments, permissions, privacy, accessibility and release configuration. State-management/navigation/API/storage choices other than the included native ChangeNotifier + Navigator starter are captured as implementation requirements; they are not silently represented as installed integrations. The generator does not invent backend credentials or claim that a selected payment provider has been integrated.

### Real execution environments

The repository Dev Container installs the same pinned Flutter stable version used by the cloud workflow (3.50.1), Dart, Git and the Flutter/Dart VS Code extensions. Open the repository in GitHub Codespaces or VS Code Dev Containers to get a real VS Code session with terminal, Git, extension host, Dart analyzer and debugger. The container definition includes tasks for flutter doctor, pub get, analyze, test, Web, APK, AAB and Linux builds.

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
