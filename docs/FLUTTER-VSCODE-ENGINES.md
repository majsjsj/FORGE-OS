# FORGE Flutter and VS Code Engines

## Flutter Engine

The Studio exposes one Flutter Engine for a single Flutter project targeting selected platforms (Android, iOS, Web, Windows, macOS, and Linux). The configuration panel captures app identity, organization ID, platforms, locale, Material 3 color theme, backend choice, authentication, payment provider choice, and requested features.

The browser-side starter generator creates a ZIP containing:
- `pubspec.yaml` with Flutter, Flutter localization, Material icons, and lint/test dependencies.
- `lib/main.dart` with a Material 3 app shell and localized locale configuration.
- `test/widget_test.dart` starter widget test.
- `analysis_options.yaml`, `.gitignore`, README, and `FORGE_PROJECT_SPEC.json`.

The ZIP is a source starter, not a completed application. It must be opened with a compatible Flutter SDK, then dependencies fetched and `flutter analyze` / `flutter test` run. Native platform folders, signing, plugins, backend services, payment SDKs, production auth, and release builds require implementation and platform toolchains. Payment credentials are not generated or embedded; live payment actions are not performed.

## VS Code Engine

The VS Code Engine is a single IDE integration over the existing Monaco-based browser editor. It adds a project Explorer for the current HTML/CSS/JS workspace, file tabs, project-wide search and replace, a command palette, keyboard shortcut, and links to VS Code Web and GitHub.dev.

Monaco is the editor component also used by VS Code; this browser panel is not the full VS Code application. It does not claim to provide a real OS terminal, extension host, language server, debugger, local Git process, or Flutter SDK. Those capabilities require a supported remote development environment or a full VS Code installation.

## Verification boundaries

Static JavaScript parsing and browser-side ZIP structure checks can validate the generator code and package container. They do not replace running Flutter SDK, analyzer, widget tests, native builds, emulators, or device tests.