(() => {
"use strict";
const $ = (id, root=document) => root.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const download = (name, bytes, type) => { const url=URL.createObjectURL(new Blob([bytes],{type})); const a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000); };
const crc32 = bytes => { let c=~0; for(const b of bytes){c^=b;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0)} return (~c)>>>0; };
function zip(files){
 const enc=new TextEncoder(),local=[],central=[];let offset=0;
 const u16=n=>[n&255,(n>>>8)&255],u32=n=>[n&255,(n>>>8)&255,(n>>>16)&255,(n>>>24)&255],join=(...a)=>{const out=new Uint8Array(a.reduce((n,x)=>n+x.length,0));let p=0;for(const x of a){out.set(x,p);p+=x.length}return out};
 for(const [name,value] of Object.entries(files)){const n=enc.encode(name),d=enc.encode(value),crc=crc32(d),lh=join(new Uint8Array([80,75,3,4]),new Uint8Array(u16(20)),new Uint8Array(u16(0x800)),new Uint8Array(u16(0)),new Uint8Array(4),new Uint8Array(u32(crc)),new Uint8Array(u32(d.length)),new Uint8Array(u32(d.length)),new Uint8Array(u16(n.length)),new Uint8Array(u16(0)),n,d);local.push(lh);const ch=join(new Uint8Array([80,75,1,2]),new Uint8Array(u16(20)),new Uint8Array(u16(20)),new Uint8Array(u16(0x800)),new Uint8Array(u16(0)),new Uint8Array(4),new Uint8Array(u32(crc)),new Uint8Array(u32(d.length)),new Uint8Array(u32(d.length)),new Uint8Array(u16(n.length)),new Uint8Array(u16(0)),new Uint8Array(u16(0)),new Uint8Array(u16(0)),new Uint8Array(u16(0)),new Uint8Array(u32(0)),new Uint8Array(u32(offset)),n);central.push(ch);offset+=lh.length}
 const cd=join(...central),end=join(new Uint8Array([80,75,5,6]),new Uint8Array(u16(0)),new Uint8Array(u16(0)),new Uint8Array(u16(Object.keys(files).length)),new Uint8Array(u16(Object.keys(files).length)),new Uint8Array(u32(cd.length)),new Uint8Array(u32(offset)),new Uint8Array(u16(0)));return join(...local,cd,end);
}
function flutterFiles(cfg){
 cfg={name:"Forge App",org:"com.forgeos",platforms:["Android","Web"],locale:"en",color:"72E4DB",brightness:"light",architecture:"Feature-first Clean Architecture",stateManagement:"ChangeNotifier (implemented, Flutter SDK)",navigation:"Navigator 1.0 (starter)",apiClient:"Not configured",storage:"Not configured",push:"Not required",analytics:"Not required",backend:"None / local-first",auth:"Not required",payments:"Not required",description:"A production-minded Flutter application starter.",features:"",...cfg};
 cfg.name=String(cfg.name||"Forge App").trim().slice(0,60)||"Forge App";
 cfg.description=String(cfg.description||"").replace(/\r/g,"");
 cfg.features=String(cfg.features||"");
 cfg.platforms=Array.isArray(cfg.platforms)?[...new Set(cfg.platforms.filter(x=>["Android","iOS","Web","Windows","macOS","Linux"].includes(x)))]:[];
 cfg.locale=["en","ar","ar_EG"].includes(cfg.locale)?cfg.locale:"en";
 cfg.brightness=cfg.brightness==="dark"?"dark":"light";
 cfg.color=/^[0-9A-Fa-f]{6}$/.test(String(cfg.color||""))?String(cfg.color).toUpperCase():"72E4DB";
 const reserved=new Set(["abstract","as","assert","async","await","break","case","catch","class","const","continue","covariant","default","deferred","do","dynamic","else","enum","export","extends","extension","external","factory","false","final","finally","for","Function","get","hide","if","implements","import","in","interface","is","late","library","mixin","new","null","on","operator","part","required","rethrow","return","set","show","static","super","switch","sync","this","throw","true","try","typedef","var","void","while","with","yield"]);
 let title=cfg.name.toLowerCase().replace(/[^a-z0-9_]/g,"_").replace(/^[^a-z_]/,"app_").replace(/_+/g,"_").replace(/^_|_$/g,"")||"forge_app";
 if(reserved.has(title)) title="forge_"+title;
 const org=/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(cfg.org)?cfg.org:"com.forgeos";
 const pkg=org+"."+title;
 const localeExpr=cfg.locale==="ar_EG"?"const Locale('ar', 'EG')":cfg.locale==="ar"?"const Locale('ar')":"const Locale('en')";
 const dartTitle=JSON.stringify(cfg.name);
 const yamlDescription=JSON.stringify(cfg.description.replace(/\n/g," ").slice(0,140));
 const platformArgs=cfg.platforms.map(x=>({Android:"android",iOS:"ios",Web:"web",Windows:"windows",macOS:"macos",Linux:"linux"}[x])).filter(Boolean).join(",")||"android,web";
 const features=cfg.features.split(",").map(x=>x.trim()).filter(Boolean);
 const main=`import 'package:flutter/material.dart';
import 'app/app.dart';
import 'core/config/app_config.dart';
import 'core/logging/app_logger.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  AppLogger.debug('Starting FORGE app in \${AppConfig.environment}');
  runApp(const ForgeApp());
}
`;
 const readme=`# ${cfg.name}

FORGE Flutter Engine starter.

## Configuration
- Platforms: ${cfg.platforms.join(", ")}
- Locale: ${cfg.locale}
- Theme: Material 3 / ${cfg.brightness}
- Backend: ${cfg.backend}
- Authentication: ${cfg.auth}
- Payments: ${cfg.payments}
- Dart package: ${pkg}
- Flutter SDK: 3.50.1 stable (matches FORGE cloud runner)
- Requested architecture: ${cfg.architecture}\n- Implemented architecture baseline: Feature-first (app/core/features)\n- Requested state management: ${cfg.stateManagement}\n- Active state management: ChangeNotifier (implemented)\n- Requested navigation: ${cfg.navigation}\n- Active navigation: Navigator 1.0 starter (single home route)\n- Requested API client: ${cfg.apiClient}\n- Active API client: none\n- Requested offline storage: ${cfg.storage}\n- Active offline storage: none\n- Runtime config: FORGE_ENV / API_BASE_URL / ENABLE_DEBUG_LOGS via --dart-define
- Planned integrations: auth=${cfg.auth}; payments=${cfg.payments}; backend=${cfg.backend}
- Planned features: ${features.join(", ")||"Not specified"}

## Run
1. Install Flutter 3.50.1 stable and the platform toolchains required by your target.
2. Generate native platform folders once: \`flutter create --platforms=${platformArgs} --org ${org} .\` (iOS/macOS builds require macOS).
3. Run \`flutter pub get\`.
4. Run \`flutter analyze --no-fatal-infos\`.
5. Run \`flutter test\`.
6. Run \`flutter run -d chrome\` for Web, or \`flutter run\` for a connected device.
7. Release builds: \`flutter build web --release\`, \`flutter build apk --release\`, \`flutter build appbundle --release\`, or \`flutter build linux --release\`.

The generated archive is an executable starter source project, not a completed production product. Implement and test requested backend, auth, payment provider SDKs, data models, signing, privacy and platform-specific setup before release. The FORGE cloud workflow supports test, APK, AAB, Web and Linux; iOS/macOS/Windows require the corresponding host runner.
`;
 return {
 "pubspec.yaml":`name: ${title}
description: ${yamlDescription}
publish_to: 'none'
version: 1.0.0+1
environment:
  sdk: '>=3.6.0 <4.0.0'
dependencies:
  flutter:
    sdk: flutter
  cupertino_icons: ^1.0.8
  flutter_localizations:
    sdk: flutter
dev_dependencies:
  flutter_test:
    sdk: flutter
  integration_test:
    sdk: flutter
  flutter_lints: ^5.0.0
flutter:
  generate: true
  uses-material-design: true
`,
 "l10n.yaml":"arb-dir: lib/l10n\ntemplate-arb-file: app_en.arb\noutput-localization-file: app_localizations.dart\noutput-dir: lib/l10n/generated\nsynthetic-package: false\n",
 "lib/l10n/app_en.arb":JSON.stringify({"@@locale":"en","welcome":"Your app starts here","generatedByForge":"Generated by FORGE Flutter Engine","counter":"Counter: {value}","@counter":{"placeholders":{"value":{"type":"int"}}}},null,2)+"\n",
 "lib/l10n/app_ar.arb":JSON.stringify({"@@locale":"ar","welcome":"تطبيقك يبدأ من هنا","generatedByForge":"تم إنشاؤه بواسطة محرك FORGE Flutter","counter":"العداد: {value}","@counter":{"placeholders":{"value":{"type":"int"}}}},null,2)+"\n",
 "lib/l10n/app_ar_EG.arb":JSON.stringify({"@@locale":"ar_EG","welcome":"تطبيقك بيبدأ من هنا","generatedByForge":"تم إنشاؤه بواسطة محرك FORGE Flutter","counter":"العداد: {value}","@counter":{"placeholders":{"value":{"type":"int"}}}},null,2)+"\n",
 "analysis_options.yaml":"include: package:flutter_lints/flutter.yaml\n\nlinter:\n  rules:\n    avoid_print: true\n    prefer_const_constructors: true\n    always_declare_return_types: true\n",
 "lib/main.dart":main,
 "lib/app/app.dart":`import 'package:flutter/material.dart';
import 'package:${title}/l10n/generated/app_localizations.dart';
import '../core/state/app_controller.dart';
import 'app_theme.dart';
import '../features/home/presentation/home_screen.dart';

class ForgeApp extends StatefulWidget {
  const ForgeApp({super.key});
  @override
  State<ForgeApp> createState() => _ForgeAppState();
}
class _ForgeAppState extends State<ForgeApp> {
  final AppController controller = AppController();
  @override
  void dispose() { controller.dispose(); super.dispose(); }
  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: controller,
    builder: (context, _) => MaterialApp(
      title: ${dartTitle},
      debugShowCheckedModeBanner: false,
      theme: ForgeTheme.light,
      darkTheme: ForgeTheme.dark,
      themeMode: controller.isDark ? ThemeMode.dark : ThemeMode.light,
      locale: ${localeExpr},
      localizationsDelegates: AppLocalizations.localizationsDelegates,
      supportedLocales: AppLocalizations.supportedLocales,
      home: HomeScreen(controller: controller),
    ),
  );
}
`,
 "lib/app/app_theme.dart":`import 'package:flutter/material.dart';
class ForgeTheme {
  static const seed = Color(0xFF${cfg.color.replace("#","")});
  static ThemeData get light => ThemeData(useMaterial3: true, colorScheme: ColorScheme.fromSeed(seedColor: seed, brightness: Brightness.light));
  static ThemeData get dark => ThemeData(useMaterial3: true, colorScheme: ColorScheme.fromSeed(seedColor: seed, brightness: Brightness.dark));
}
`,
 "lib/core/config/app_config.dart":`class AppConfig {
  static const environment = String.fromEnvironment('FORGE_ENV', defaultValue: 'development');
  static const apiBaseUrl = String.fromEnvironment('API_BASE_URL', defaultValue: '');
  static const enableDebugLogs = bool.fromEnvironment('ENABLE_DEBUG_LOGS', defaultValue: true);
  static bool get isProduction => environment == 'production';
}
`,
 "lib/core/logging/app_logger.dart":`import 'package:flutter/foundation.dart';
import '../config/app_config.dart';

class AppLogger {
  static void debug(String message) {
    if (kDebugMode && AppConfig.enableDebugLogs) {
      debugPrint('[FORGE] $message');
    }
  }

  static void error(String message, [Object? error, StackTrace? stackTrace]) {
    if (kDebugMode && AppConfig.enableDebugLogs) {
      debugPrint('[FORGE][ERROR] $message');
      if (error != null) debugPrint(error.toString());
      if (stackTrace != null) debugPrintStack(stackTrace: stackTrace);
    }
  }
}
`,
 ".env.example":"# Flutter uses --dart-define; this file is documentation only. Never commit secrets.\nFORGE_ENV=development\nAPI_BASE_URL=https://api.example.invalid\nENABLE_DEBUG_LOGS=true\n",
 "lib/core/state/app_controller.dart":`import 'package:flutter/foundation.dart';
class AppController extends ChangeNotifier {
  int _counter = 0;
  bool _isDark = ${cfg.brightness==="dark"};
  int get counter => _counter;
  bool get isDark => _isDark;
  void increment() { _counter++; notifyListeners(); }
  void toggleTheme() { _isDark = !_isDark; notifyListeners(); }
}
`,
 "lib/features/home/data/home_repository.dart":`abstract interface class HomeRepository {
  Future<String> loadWelcomeMessage();
}
class LocalHomeRepository implements HomeRepository {
  @override
  Future<String> loadWelcomeMessage() async => 'Your app starts here';
}
`,
 "lib/features/home/presentation/home_screen.dart":`import 'package:flutter/material.dart';
import 'package:${title}/l10n/generated/app_localizations.dart';
import '../../../core/state/app_controller.dart';
class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key, required this.controller});
  final AppController controller;
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text(${dartTitle}), actions: [
      IconButton(tooltip: 'Toggle theme', onPressed: controller.toggleTheme, icon: const Icon(Icons.contrast)),
    ]),
    body: SafeArea(child: Center(child: Padding(
      padding: const EdgeInsets.all(24),
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        const Icon(Icons.rocket_launch_outlined, size: 56),
        const SizedBox(height: 16),
        Text(AppLocalizations.of(context)!.welcome, style: Theme.of(context).textTheme.headlineSmall),
        const SizedBox(height: 8),
        Text(AppLocalizations.of(context)!.generatedByForge),
        const SizedBox(height: 20),
        FilledButton.icon(onPressed: controller.increment, icon: const Icon(Icons.add), label: Text(AppLocalizations.of(context)!.counter(controller.counter))),
      ]),
    ))),
  );
}
`,
 "integration_test/app_test.dart":`import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:${title}/app/app.dart';
import 'package:${title}/l10n/generated/app_localizations.dart';
void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets('app launches and counter interaction works', (tester) async {
    final strings = await AppLocalizations.delegate.load(${localeExpr});
    await tester.pumpWidget(const ForgeApp());
    expect(find.text(strings.welcome), findsOneWidget);
    expect(find.text(strings.counter(0)), findsOneWidget);
    await tester.tap(find.text(strings.counter(0)));
    await tester.pump();
    expect(find.text(strings.counter(1)), findsOneWidget);
  });
}
`,
 "test/core/state/app_controller_test.dart":`import 'package:flutter_test/flutter_test.dart';
import 'package:${title}/core/state/app_controller.dart';

void main() {
  group('AppController', () {
    test('increments the counter', () {
      final controller = AppController();
      addTearDown(controller.dispose);
      controller.increment();
      expect(controller.counter, 1);
    });

    test('toggles the theme state', () {
      final controller = AppController();
      addTearDown(controller.dispose);
      final initial = controller.isDark;
      controller.toggleTheme();
      expect(controller.isDark, !initial);
    });
  });
}
`,
 "test/widget_test.dart":`import 'package:flutter_test/flutter_test.dart';
import 'package:${title}/app/app.dart';
import 'package:${title}/l10n/generated/app_localizations.dart';
void main() {
  testWidgets('starter app renders and responds', (tester) async {
    final strings = await AppLocalizations.delegate.load(${localeExpr});
    await tester.pumpWidget(const ForgeApp());
    expect(find.text(strings.welcome), findsOneWidget);
    expect(find.text(strings.counter(0)), findsOneWidget);
    await tester.tap(find.text(strings.counter(0)));
    await tester.pump();
    expect(find.text(strings.counter(1)), findsOneWidget);
  });
}
`,
 "README.md":readme,
 ".gitignore":".dart_tool/\n.packages\n.pub-cache/\n.pub/\nbuild/\n.flutter-plugins\n.flutter-plugins-dependencies\n*.iml\n.idea/\n.env\n.env.*\n!.env.example\n/android/key.properties\n/android/app/*.jks\n/android/app/*.keystore\n*.jks\n*.keystore\n",
 ".vscode/settings.json":JSON.stringify({"editor.formatOnSave":true,"editor.formatOnPaste":true,"editor.rulers":[100],"editor.wordWrap":"on","editor.minimap.enabled":true,"editor.bracketPairColorization.enabled":true,"editor.guides.bracketPairs":"active","dart.lineLength":100,"dart.previewFlutterUiGuides":true,"dart.showTodos":true,"files.trimTrailingWhitespace":true,"files.insertFinalNewline":true,"files.autoSave":"afterDelay","files.autoSaveDelay":1000,"explorer.compactFolders":false,"git.autofetch":true,"terminal.integrated.scrollback":10000},null,2)+"\n",
 ".vscode/extensions.json":JSON.stringify({recommendations:["dart-code.dart-code","dart-code.flutter","usernamehw.errorlens","eamodio.gitlens","ms-python.python","ms-python.vscode-pylance","dbaeumer.vscode-eslint","esbenp.prettier-vscode","redhat.vscode-yaml","GitHub.vscode-pull-request-github","ms-azuretools.vscode-docker","humao.rest-client","qwtel.sqlite-viewer","davidanson.vscode-markdownlint","gruntfuggly.todo-tree","christian-kohler.path-intellisense","pkief.material-icon-theme","streetsidesoftware.code-spell-checker"]},null,2)+"\n",
 ".vscode/launch.json":JSON.stringify({version:"0.2.0",configurations:[{name:"Flutter (current device)",request:"launch",type:"dart",program:"lib/main.dart"},{name:"Flutter Web (web-server)",request:"launch",type:"dart",program:"lib/main.dart",deviceId:"web-server",args:["--web-hostname","0.0.0.0","--web-port","8080"]},{name:"Flutter Profile",request:"launch",type:"dart",program:"lib/main.dart",flutterMode:"profile"},{name:"Flutter Release",request:"launch",type:"dart",program:"lib/main.dart",flutterMode:"release"},{name:"Flutter Integration Tests",request:"launch",type:"dart",program:"integration_test/app_test.dart"},{name:"Dart Unit Tests",request:"launch",type:"dart",program:"test"}]},null,2)+"\n",
 ".vscode/tasks.json":JSON.stringify({version:"2.0.0",tasks:[{label:"Flutter: Doctor",type:"shell",command:"flutter doctor -v",group:"test",problemMatcher:[]},{label:"Flutter: Pub Get",type:"shell",command:"flutter pub get",group:"build",problemMatcher:[]},{label:"Flutter: Generate Localizations",type:"shell",command:"flutter gen-l10n",group:"build",problemMatcher:[]},{label:"Flutter: Format",type:"shell",command:"dart format lib test integration_test",group:"build",problemMatcher:[]},{label:"Flutter: Analyze",type:"shell",command:"flutter analyze --no-fatal-infos",group:"test",problemMatcher:[]},{label:"Flutter: Fix Safe Lints",type:"shell",command:"dart fix --apply",group:"build",problemMatcher:[]},{label:"Flutter: Test",type:"shell",command:"flutter test",group:"test",problemMatcher:[]},{label:"Flutter: Test with Coverage",type:"shell",command:"flutter test --coverage",group:"test",problemMatcher:[]},{label:"Flutter: Integration Tests (connected device required)",type:"shell",command:"flutter test integration_test",group:"test",problemMatcher:[]},{label:"Flutter: Dependency Audit",type:"shell",command:"flutter pub outdated",group:"test",problemMatcher:[]},{label:"Flutter: Dependency Tree",type:"shell",command:"flutter pub deps",group:"test",problemMatcher:[]},{label:"Flutter: Clean",type:"shell",command:"flutter clean",group:"build",problemMatcher:[]},{label:"Flutter: Run Web",type:"shell",command:"flutter run -d web-server --web-hostname 0.0.0.0 --web-port 8080",group:"build",problemMatcher:[]},{label:"Flutter: Run Development Web",type:"shell",command:"flutter run -d web-server --web-hostname 0.0.0.0 --web-port 8080 --dart-define=FORGE_ENV=development",group:"build",problemMatcher:[]},{label:"Flutter: Run Staging Web",type:"shell",command:"flutter run -d web-server --web-hostname 0.0.0.0 --web-port 8080 --dart-define=FORGE_ENV=staging",group:"build",problemMatcher:[]},{label:"Flutter: Run Profile Mode",type:"shell",command:"flutter run --profile",group:"build",problemMatcher:[]},{label:"Flutter: Build Web",type:"shell",command:"flutter build web --release",group:"build",problemMatcher:[]},{label:"Flutter: Build Production Web",type:"shell",command:"flutter build web --release --dart-define=FORGE_ENV=production --dart-define=ENABLE_DEBUG_LOGS=false",group:"build",problemMatcher:[]},{label:"Flutter: Build APK",type:"shell",command:"flutter build apk --release",group:"build",problemMatcher:[]},{label:"Flutter: Build Production APK",type:"shell",command:"flutter build apk --release --dart-define=FORGE_ENV=production --dart-define=ENABLE_DEBUG_LOGS=false",group:"build",problemMatcher:[]},{label:"Flutter: Build AAB",type:"shell",command:"flutter build appbundle --release",group:"build",problemMatcher:[]},{label:"Flutter: Build Production AAB",type:"shell",command:"flutter build appbundle --release --dart-define=FORGE_ENV=production --dart-define=ENABLE_DEBUG_LOGS=false",group:"build",problemMatcher:[]},{label:"Flutter: Build APK Split per ABI",type:"shell",command:"flutter build apk --release --split-per-abi",group:"build",problemMatcher:[]},{label:"Flutter: Build Linux",type:"shell",command:"flutter build linux --release",group:"build",problemMatcher:[]},{label:"Flutter: Build iOS (macOS + Xcode required)",type:"shell",command:"flutter build ios --release",group:"build",problemMatcher:[]},{label:"Flutter: Build macOS (macOS required)",type:"shell",command:"flutter build macos --release",group:"build",problemMatcher:[]},{label:"Flutter: Build Windows (Windows required)",type:"shell",command:"flutter build windows --release",group:"build",problemMatcher:[]}]},null,2)+"\n",
 ".vscode/keybindings.json":JSON.stringify([{key:"ctrl+shift+p",command:"workbench.action.showCommands"},{key:"ctrl+p",command:"workbench.action.quickOpen"},{key:"ctrl+shift+f",command:"workbench.action.findInFiles"},{key:"ctrl+shift+h",command:"workbench.action.replaceInFiles"},{key:"f5",command:"workbench.action.debug.start"},{key:"ctrl+shift+b",command:"workbench.action.tasks.build"},{key:"ctrl+shift+t",command:"workbench.action.tasks.test"}],null,2)+"\n",
 ".vscode/snippets/flutter.json":JSON.stringify({"Stateless Widget":{prefix:"stwidget",body:["class ${1:ExampleWidget} extends StatelessWidget {","  const ${1:ExampleWidget}({super.key});","","  @override","  Widget build(BuildContext context) => ${2:const SizedBox.shrink()};","}"]},"Stateful Widget":{prefix:"sfwidget",body:["class ${1:ExampleWidget} extends StatefulWidget {","  const ${1:ExampleWidget}({super.key});","","  @override","  State<${1:ExampleWidget}> createState() => _${1:ExampleWidget}State();","}","","class _${1:ExampleWidget}State extends State<${1:ExampleWidget}> {","  @override","  Widget build(BuildContext context) => ${2:const SizedBox.shrink()};","}"]},"ChangeNotifier Controller":{prefix:"notifier",body:["class ${1:FeatureController} extends ChangeNotifier {","  bool _isLoading = false;","  bool get isLoading => _isLoading;","","  Future<void> load() async {","    _isLoading = true;","    notifyListeners();","    try {","      ${2:// TODO: implement feature action}","    } finally {","      _isLoading = false;","      notifyListeners();","    }","  }","}"]}},null,2)+"\n",
 "FORGE_PROJECT_SPEC.json":JSON.stringify({format:"forge.flutter.project.v3",createdAt:new Date().toISOString(),...cfg,organization:org,packageName:pkg,features,generatedArchitecture:{requestedStyle:cfg.architecture,implementedStarterStyle:"Feature-first baseline",stateManagement:"ChangeNotifier (Flutter SDK native)",navigation:"Navigator 1.0 starter",layers:["app","core","features/home/data","features/home/presentation"],themeModes:["light","dark"],localRepository:true},integrationStatus:{stateManagement:"implemented: ChangeNotifier",navigation:"starter: Navigator 1.0",apiClient:"not_configured",storage:"not_configured",backend:"not_connected",authentication:"not_implemented",payments:"not_implemented",pushNotifications:"not_implemented",analytics:"not_implemented"},verification:{sdkTarget:"3.50.1",analyze:"not_run",tests:"not_run",nativeBuilds:"not_run"}},null,2)
 };
}
function flutterPanel(root){
 root.innerHTML=`<div class="fe-head"><div><small>ONE ENGINE · MULTI-PLATFORM</small><h2>FORGE Flutter Engine</h2><p>محرك واحد لمشروع Flutter موحّد يستهدف Android وiOS والويب وسطح المكتب. جهّز مشروعًا متعدد المنصات ببنية Feature-first، وإدارة حالة ChangeNotifier، وLight/Dark Theme، وترجمة ARB عربية وإنجليزية، واختبارات Widget وIntegration قابلة للتوسعة.</p></div><span class="fe-pill">FLUTTER</span></div>
 <div class="fe-grid">
 <label>اسم التطبيق<input id="flName" value="Forge App" maxlength="60"></label>
 <label>معرّف المؤسسة (reverse domain)<input id="flOrg" value="com.example" maxlength="80"></label>
 <label>المنصات المستهدفة<select id="flPlatforms" multiple size="5"><option selected>Android</option><option>iOS</option><option selected>Web</option><option>Windows</option><option>macOS</option><option>Linux</option></select><small>استخدم Ctrl أو الضغط المطوّل لاختيار أكثر من منصة.</small></label>
 <label>اللغة الأساسية<select id="flLocale"><option value="en">English</option><option value="ar">العربية (RTL)</option><option value="ar_EG">العربية المصرية</option></select></label>
 <label>لون الهوية<input id="flColor" type="color" value="#72e4db"></label>
 <label>نمط السطوع<select id="flBrightness"><option value="light">Light</option><option value="dark">Dark</option></select></label>
 <label>Architecture target<select id="flArchitecture"><option>Feature-first Clean Architecture</option><option>Feature-first Modular</option><option>Layered Architecture</option><option>MVVM</option></select></label>
 <label>State Management target<select id="flState"><option>ChangeNotifier (implemented, Flutter SDK)</option><option>Riverpod (planned integration)</option><option>Bloc/Cubit (planned integration)</option></select></label>
 <label>Navigation target<select id="flNavigation"><option>Navigator 1.0 (starter)</option><option>go_router (planned integration)</option></select></label>
 <label>API Client target<select id="flApi"><option>Not configured</option><option>Dio (planned integration)</option><option>package:http (planned integration)</option></select></label>
 <label>Offline Storage target<select id="flStorage"><option>Not configured</option><option>SharedPreferences (planned integration)</option><option>Hive (planned integration)</option><option>SQLite / Drift (planned integration)</option></select></label>
 <label>Backend<select id="flBackend"><option>None / local-first</option><option>REST API</option><option>Firebase</option><option>Supabase</option><option>Custom backend</option></select></label>
 <label>Authentication<select id="flAuth"><option>Not required</option><option>Email / Password</option><option>Google / Apple / Social</option><option>Phone OTP</option><option>Custom identity provider</option></select></label>
 <label>Payments<select id="flPayments"><option>Not required</option><option>Stripe</option><option>PayPal</option><option>Paymob</option><option>Other / decide later</option></select></label>
 <label>Push Notifications<select id="flPush"><option>Not required</option><option>Firebase Cloud Messaging (planned integration)</option><option>OneSignal (planned integration)</option></select></label>
 <label>Analytics & Crash Reports<select id="flAnalytics"><option>Not required</option><option>Firebase Analytics + Crashlytics (planned integration)</option><option>Sentry (planned integration)</option></select></label>
 <label>وصف التطبيق<textarea id="flDescription" rows="2">A production-minded Flutter application starter.</textarea></label>
 <label class="fe-wide">المزايا المطلوبة (افصل بينها بفواصل)<textarea id="flFeatures" rows="3" placeholder="Onboarding, dashboard, notifications, offline mode..."></textarea></label>
 </div>
 <div class="fe-actions"><button class="feature-btn" id="flGenerate">إنشاء مشروع Flutter ZIP</button><button class="feature-btn secondary" id="flPrompt">نسخ موجّه Claude</button><button class="feature-btn secondary" id="flSpec">تنزيل المواصفات JSON</button></div>
 <div class="feature-report" id="flReport">ينشئ المشروع طبقات app/core/features، وثيمات Light/Dark، وترجمات ARB عربية وإنجليزية، واختبارات Widget وIntegration وملفات VS Code. اختيارات المعمارية البديلة وإدارة الحالة والتنقل وAPI والتخزين تُسجل كأهداف؛ النسخة الأساسية المنفذة تستخدم Feature-first + ChangeNotifier + Navigator 1.0، ولا ندّعي تفعيل أي بديل قبل إضافة الكود والحزم والاختبارات.</div>
 <div class="fe-note"><b>تشغيل حقيقي:</b> افتح المستودع في Codespaces/Dev Container للحصول على Flutter 3.50.1 وDart وملحقات Flutter وTasks وDebugger وطرفية Linux. شغّل flutter doctor ثم pub get وanalyze وtest. Android يحتاج Android SDK ورخصه؛ iOS يحتاج macOS وXcode؛ Windows يحتاج Windows runner. FORGE Cloud Build يدعم test وAPK وAAB وWeb وLinux. لا توجد معاملات دفع حية ولا أسرار داخل ملفات المصدر.</div>`;
 const cfg=()=>({name:$("flName",root).value.trim()||"Forge App",org:$("flOrg",root).value.trim()||"com.example",platforms:Array.from($("flPlatforms",root).selectedOptions).map(x=>x.value),locale:$("flLocale",root).value,color:$("flColor",root).value.slice(1).toUpperCase(),brightness:$("flBrightness",root).value,architecture:$("flArchitecture",root).value,stateManagement:$("flState",root).value,navigation:$("flNavigation",root).value,apiClient:$("flApi",root).value,storage:$("flStorage",root).value,push:$("flPush",root).value,analytics:$("flAnalytics",root).value,backend:$("flBackend",root).value,auth:$("flAuth",root).value,payments:$("flPayments",root).value,description:$("flDescription",root).value,features:$("flFeatures",root).value});
 $("flGenerate",root).onclick=()=>{try{const c=cfg(),files=flutterFiles(c),bytes=zip(files);download((c.name.toLowerCase().replace(/[^a-z0-9]+/g,"-")||"forge-app")+"-flutter.zip",bytes,"application/zip");$("flReport",root).textContent="تم إنشاء حزمة ZIP في المتصفح: "+Object.keys(files).length+" ملفات. تحتوي pubspec وDart starter واختبار Widget ومواصفات المشروع. يلزم تشغيل flutter pub get / analyze / test على بيئة Flutter للتحقق الفعلي."}catch(e){$("flReport",root).textContent="تعذر إنشاء الحزمة: "+e.message}};
 $("flSpec",root).onclick=()=>download("forge-flutter-spec.json",JSON.stringify(cfg(),null,2),"application/json");
 $("flPrompt",root).onclick=()=>{const c=cfg(),p="أنت مهندس Flutter خبير. ابنِ التطبيق التالي داخل مشروع Flutter الحالي، ولا تكتفِ بواجهة شكلية.\n"+JSON.stringify(c,null,2)+"\nابدأ بتحليل المتطلبات، والتزم بإعدادات architecture/state/navigation/API/storage المختارة في المواصفات. نفّذ الشاشات والحالة والتنقل والتخزين وواجهات API والاختبارات المطلوبة. أي اختيار موصوف بأنه planned integration يجب تنفيذه وإضافة اعتماده واختباره فعليًا قبل الادعاء بتكامله. لا تخترع مفاتيح أو بيانات دفع. استخدم sandbox/test mode للمدفوعات، ولا تنفذ live transactions. شغّل flutter analyze و flutter test ثم اذكر ما تم اختباره فعليًا وما لم يتم.";navigator.clipboard?.writeText(p).then(()=>$("flReport",root).textContent="تم نسخ موجّه Claude.").catch(()=>$("flReport",root).textContent=p);};
}
function vscodePanel(root){
 root.innerHTML=`<div class="fe-head"><div><small>ONE IDE ENGINE · MONACO CORE</small><h2>FORGE VS Code Engine</h2><p>بيئة تطوير كاملة عبر VS Code Workbench في Codespaces/Dev Containers، مع محرر FORGE المدمج كواجهة خفيفة. تشمل Explorer وGit وTerminal وDebugger وExtensions وTasks وLaunch Profiles وFlutter toolchain.</p></div><span class="fe-pill">IDE</span></div>
 <div class="fe-actions"><button class="feature-btn" id="vsQuick">FORGE Quick Actions · Ctrl+Shift+P</button><button class="feature-btn secondary" id="vsFind">بحث في المشروع</button><button class="feature-btn secondary" id="vsReplace">بحث واستبدال</button><a class="feature-btn secondary" href="https://vscode.dev/" target="_blank" rel="noopener">فتح محرر VS Code Web ↗</a><a class="feature-btn secondary" href="https://github.dev/majsjsj/FORGE-OS/tree/forge/pro-game-studio-resumable-cloud" target="_blank" rel="noopener">فتح GitHub.dev ↗</a><a class="feature-btn" href="https://github.com/codespaces/new?repo=majsjsj/FORGE-OS&ref=forge%2Fpro-game-studio-resumable-cloud" target="_blank" rel="noopener">تشغيل VS Code كاملًا (Codespaces) ↗</a></div>
 <div class="vs-layout"><aside class="vs-tree"><b>EXPLORER · CURRENT WORKSPACE</b><div id="vsFiles"></div><small>المجلدات/الملفات التي يديرها هذا الإصدار داخل محرر المتصفح.</small></aside><section class="vs-main"><div class="vs-tabs" id="vsTabs"></div><div class="vs-search" id="vsSearch" hidden><input id="vsQuery" placeholder="نص البحث"><input id="vsReplacement" placeholder="استبدال بـ"><button class="feature-btn" id="vsSearchGo">Find</button><button class="feature-btn secondary" id="vsReplaceGo">Replace all</button></div><div class="feature-report" id="vsResults">جاهز. اختر ملفًا من Explorer أو افتح Command Palette.</div></section></div>
 <div class="fe-note"><b>وضع IDE الحقيقي:</b> Codespaces يفتح VS Code كاملًا على خادم بعيد مع Terminal وGit وExtensions وDebugger وFlutter SDK من Dev Container. إنشاء Codespace يبدأ موردًا سحابيًا وقد يستهلك الحصة أو يترتب عليه رسوم حسب خطة GitHub؛ لن يتم إنشاؤه إلا عندما تضغط الرابط بنفسك. Monaco داخل FORGE يظل محرر المتصفح الخفيف ولا يدّعي امتلاك Terminal أو Debugger محلي.</div>`;
 const names={html:"index.html",css:"styles.css",js:"script.js"},icons={html:"HTML",css:"CSS",js:"JS"};let active="html",opened=["html"],results=[];
 const files=()=>window.forgeModels||{html:"",css:"",js:""};
 const render=()=>{const f=files();$("vsFiles",root).innerHTML=Object.keys(names).map(k=>'<button data-vfile="'+k+'" class="'+(k===active?"active":"")+'"><i>'+icons[k]+'</i>'+names[k]+'</button>').join("");$("vsTabs",root).innerHTML=opened.map(k=>'<button data-vtab="'+k+'" class="'+(k===active?"active":"")+'">'+names[k]+' <span>×</span></button>').join("");root.querySelectorAll("[data-vfile]").forEach(b=>b.onclick=()=>{active=b.dataset.vfile;if(!opened.includes(active))opened.push(active);document.querySelector('.file[data-file="'+active+'"]')?.click();render()});root.querySelectorAll("[data-vtab]").forEach(b=>b.onclick=e=>{active=b.dataset.vtab;if(e.target.tagName==="SPAN")opened=opened.filter(k=>k!==active)||["html"];document.querySelector('.file[data-file="'+active+'"]')?.click();render()})};
 const search=(replace)=>{const q=$("vsQuery",root).value;if(!q){$("vsResults",root).textContent="اكتب نص البحث أولًا.";return}let count=0;const f={...files()};for(const k of Object.keys(names)){const text=String(f[k]||"");if(replace){const n=text.split(q).length-1;if(n){f[k]=text.split(q).join($("vsReplacement",root).value);count+=n}}else{let at=-1;while((at=text.indexOf(q,at+1))!==-1){count++;results.push(names[k]+": "+text.slice(Math.max(0,at-45),Math.min(text.length,at+q.length+65)).replace(/\n/g," "));}}}if(replace){window.forgeApplyFiles?.(f);$("vsResults",root).textContent="تم استبدال "+count+" ظهورًا في ملفات مساحة العمل المفتوحة."}else $("vsResults",root).textContent=count+" نتيجة:\n"+results.slice(0,80).join("\n")};
 $("vsSearch",root).hidden=false;$("vsFind",root).onclick=()=>{$("vsSearch",root).hidden=false;$("vsQuery",root).focus()};$("vsReplace",root).onclick=()=>{$("vsSearch",root).hidden=false;$("vsReplacement",root).focus()};$("vsSearchGo",root).onclick=()=>{results=[];search(false)};$("vsReplaceGo",root).onclick=()=>search(true);
 $("vsQuick",root).onclick=()=>{const choice=prompt("Command Palette\n1 Open index.html\n2 Open styles.css\n3 Open script.js\n4 Run live preview\n5 Open QA panel\n6 Open VS Code Web");const actions={"1":()=>document.querySelector('.file[data-file="html"]')?.click(),"2":()=>document.querySelector('.file[data-file="css"]')?.click(),"3":()=>document.querySelector('.file[data-file="js"]')?.click(),"4":()=>$("runBtn")?.click(),"5":()=>document.querySelector('[data-panel="qa"]')?.click(),"6":()=>window.open("https://vscode.dev/","_blank","noopener")};actions[choice]?.()};
 document.addEventListener("keydown",e=>{if((e.ctrlKey||e.metaKey)&&e.shiftKey&&e.key.toLowerCase()==="p"){e.preventDefault();$("vsQuick",root)?.click()}});
 render();
}
function mount(){
 const nav=document.querySelector(".forge-tools-nav");if(!nav)return;
 for(const [id,label] of [["flutter","FLUTTER ENGINE"],["vscode","VS CODE ENGINE"]]){if(nav.querySelector('[data-panel="'+id+'"]'))continue;const b=document.createElement("button");b.dataset.panel=id;b.textContent=label;nav.append(b);b.onclick=()=>open(id)}
 const modal=document.createElement("section");modal.id="forgeEngineModal";modal.className="feature-modal";modal.hidden=true;modal.innerHTML='<div class="feature-dialog fe-dialog"><header><b id="forgeEngineTitle">FORGE ENGINE</b><button type="button" id="forgeEngineClose" aria-label="Close">×</button></header><div id="forgeEngineBody"></div></div>';document.body.append(modal);
 function close(){modal.hidden=true}
 function open(id){modal.hidden=false;$("forgeEngineTitle").textContent=id==="flutter"?"FORGE FLUTTER ENGINE":"FORGE VS CODE ENGINE";const body=$("forgeEngineBody");body.innerHTML="";(id==="flutter"?flutterPanel:vscodePanel)(body)}
 $("forgeEngineClose").onclick=close;modal.onclick=e=>{if(e.target===modal)close()};document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!modal.hidden)close()});
}
document.addEventListener("DOMContentLoaded",()=>setTimeout(mount,0));
window.ForgeEngines={flutterFiles,zip};
})();