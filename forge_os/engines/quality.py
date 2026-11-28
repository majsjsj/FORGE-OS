"""Static, non-executing production-readiness checks for FORGE projects."""
from __future__ import annotations
import json
import re
from pathlib import Path

IGNORED_DIRS = {".git", ".dart_tool", ".godot", "Library", "Temp", "obj", "bin", "node_modules", ".venv", "venv", "build", "dist", "__pycache__"}
SECRET_PATTERNS = [
    re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----"),
    re.compile(r"""(?i)(?:api[_-]?key|secret|access[_-]?token)\s*[:=]\s*['"][^'"]{12,}"""),
]
MAX_SCAN_FILES = 5000

def _read_json(path: Path, findings: list[dict], label: str) -> dict | None:
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(value, dict):
            raise ValueError("Expected a JSON object.")
        return value
    except (OSError, UnicodeError, json.JSONDecodeError, ValueError) as exc:
        findings.append({"level": "error", "code": "invalid_json", "message": f"{label}: {exc}"})
        return None

def inspect_project_quality(root: str) -> dict:
    """Inspect structure and release hygiene without executing project code."""
    base = Path(root).expanduser().resolve()
    if not base.is_dir():
        raise NotADirectoryError(f"Project directory does not exist: {base}")
    findings: list[dict] = []
    checks: list[dict] = []
    def check(name: str, passed: bool, detail: str, level: str = "warning") -> None:
        checks.append({"name": name, "passed": bool(passed), "detail": detail})
        if not passed:
            findings.append({"level": level, "code": name, "message": detail})
    files = []
    for path in base.rglob("*"):
        if any(part in IGNORED_DIRS for part in path.relative_to(base).parts):
            continue
        if path.is_file():
            files.append(path)
            if len(files) >= MAX_SCAN_FILES:
                break
    rels = {p.relative_to(base).as_posix() for p in files}
    names = {p.name for p in files}
    has_rights = bool({"LICENSE", "ASSET-LICENSES.md", "ASSET-RIGHTS.json"} & rels)
    check("project_readme", "README.md" in rels or "README" in names, "README exists." if ("README.md" in rels or "README" in names) else "Add setup, run, test and release instructions.")
    check("version_control_hygiene", ".gitignore" in rels, ".gitignore exists." if ".gitignore" in rels else "Add .gitignore for build outputs, caches and secrets.")
    check("license_or_rights_policy", has_rights, "License or asset-rights record exists." if has_rights else "Document project licensing and asset provenance.")
    engine = "unknown"
    if "pubspec.yaml" in rels:
        engine = "flutter"
        check("flutter_entrypoint", "lib/main.dart" in rels, "Flutter entrypoint found." if "lib/main.dart" in rels else "Missing lib/main.dart.", "error")
        found_tests = any(p.startswith("test/") and p.endswith("_test.dart") for p in rels)
        check("flutter_tests", found_tests, "Flutter tests found." if found_tests else "Add unit/widget tests before release.")
    elif "project.godot" in rels:
        engine = "godot"
        project_text = (base / "project.godot").read_text(encoding="utf-8", errors="replace")
        match = re.search(r'run/main_scene\s*=\s*"([^"]+)"', project_text)
        scene = match.group(1).replace("res://", "") if match else ""
        check("godot_main_scene", bool(scene and scene in rels), f"Godot main scene: {scene}" if scene and scene in rels else "Set run/main_scene to an existing scene.", "error")
        found_tests = any(p.startswith("tests/") for p in rels)
        check("godot_tests", found_tests, "Godot tests found." if found_tests else "Add a headless smoke-test suite.")
    elif "Assets" in {p.split("/")[0] for p in rels} and "ProjectSettings/ProjectVersion.txt" in rels:
        engine = "unity"
        check("unity_version", True, "Unity ProjectVersion.txt found.")
        found_tests = any(p.startswith("Assets/Tests/") for p in rels)
        check("unity_tests", found_tests, "Unity test sources found." if found_tests else "Add EditMode and PlayMode tests.")
    elif "package.json" in rels:
        engine = "web"
        package = _read_json(base / "package.json", findings, "package.json")
        scripts = package.get("scripts", {}) if package else {}
        found_test = isinstance(scripts, dict) and "test" in scripts
        check("web_test_script", found_test, "Test script found." if found_test else "Define a repeatable test script in package.json.")
    elif "pyproject.toml" in rels or "requirements.txt" in rels:
        engine = "python"
        found_tests = any(p.startswith("tests/") and p.endswith(".py") for p in rels)
        check("python_tests", found_tests, "Python tests found." if found_tests else "Add automated tests.")
    check("engine_detected", engine != "unknown", f"Detected project type: {engine}." if engine != "unknown" else "Could not identify engine or package manifest.")
    manifest_path = base / "FORGE-PROJECT-MANIFEST.json"
    if manifest_path.exists():
        manifest = _read_json(manifest_path, findings, "FORGE-PROJECT-MANIFEST.json")
        check("forge_manifest", manifest is not None, "FORGE manifest is valid." if manifest is not None else "Fix the FORGE manifest.", "error")
    secret_hits = []
    for path in files:
        rel = path.relative_to(base).as_posix()
        if path.name.startswith(".env") and path.name != ".env.example":
            secret_hits.append(rel)
            continue
        if path.suffix.lower() not in {".txt", ".json", ".yaml", ".yml", ".toml", ".py", ".js", ".ts", ".dart", ".cs", ".gd", ".sh", ".md"}:
            continue
        try:
            content = path.read_text(encoding="utf-8")
        except (OSError, UnicodeError):
            continue
        if any(pattern.search(content) for pattern in SECRET_PATTERNS):
            secret_hits.append(rel)
    check("secret_hygiene", not secret_hits, "No obvious secret files or private-key patterns found." if not secret_hits else "Review possible secrets: " + ", ".join(secret_hits[:20]), "error")
    vscode_configs = {
        "tasks": ("tasks.json", lambda value: isinstance(value.get("tasks"), list)),
        "launch": ("launch.json", lambda value: isinstance(value.get("configurations"), list)),
        "extensions": ("extensions.json", lambda value: isinstance(value.get("recommendations", []), list)),
        "settings": ("settings.json", lambda value: isinstance(value, dict)),
    }
    for label, (filename, validator) in vscode_configs.items():
        config_path = base / ".vscode" / filename
        if config_path.exists():
            config = _read_json(config_path, findings, f".vscode/{filename}")
            valid = config is not None and validator(config)
            check(f"vscode_{label}", valid, f"VS Code {label} configuration is valid." if valid else f"Fix .vscode/{filename}.")
    devcontainer_path = base / ".devcontainer" / "devcontainer.json"
    if devcontainer_path.exists():
        devcontainer = _read_json(devcontainer_path, findings, ".devcontainer/devcontainer.json")
        valid = devcontainer is not None and isinstance(devcontainer.get("image") or devcontainer.get("build"), (str, dict))
        check("vscode_devcontainer", valid, "Dev Container definition is valid JSON with image/build." if valid else "Fix .devcontainer/devcontainer.json.")
    errors = sum(x["level"] == "error" for x in findings)
    warnings = sum(x["level"] == "warning" for x in findings)
    passed = errors == 0 and engine != "unknown"
    return {
        "schema": "forge.quality-report.v1", "project": base.name, "engine": engine,
        "passed": passed, "status": "static_checks_passed" if passed else "needs_attention",
        "checks": checks,
        "summary": {"checks": len(checks), "failed": sum(not x["passed"] for x in checks), "errors": errors, "warnings": warnings, "scanned_files": len(files)},
        "findings": findings,
        "verification_boundary": {"static_inspection": "completed", "engine_import": "not_run", "compile_or_build": "not_run", "automated_runtime_tests": "not_run", "performance_profile": "not_run", "security_review": "not_run", "release_artifact_verification": "not_run"},
        "next_step": "Run native import, analyze, tests and build in an isolated environment. Static checks do not certify production readiness."
    }
