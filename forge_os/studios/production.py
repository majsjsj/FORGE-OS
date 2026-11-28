"""Asset provenance, performance evidence and release readiness utilities."""
from __future__ import annotations
import hashlib
import json
from pathlib import Path

SKIP = {".git", ".dart_tool", ".godot", "Library", "Temp", "obj", "bin", "node_modules", ".venv", "venv", "build", "dist", "__pycache__"}
ASSET_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".svg", ".gif", ".mp3", ".wav", ".ogg", ".mp4", ".webm", ".glb", ".gltf", ".fbx", ".obj", ".blend", ".ttf", ".otf", ".woff", ".woff2"}

def _files(root: Path):
    for path in root.rglob("*"):
        if path.is_file() and not any(part in SKIP for part in path.relative_to(root).parts):
            yield path

def asset_vault(root: str) -> dict:
    """Inventory project assets and verify provenance metadata without modifying files."""
    base = Path(root).expanduser().resolve()
    if not base.is_dir():
        raise NotADirectoryError(str(base))
    rights_path = base / "ASSET-RIGHTS.json"
    rights = {}
    if rights_path.exists():
        try:
            raw = json.loads(rights_path.read_text(encoding="utf-8"))
            entries = raw.get("assets", []) if isinstance(raw, dict) else []
            rights = {str(x.get("path")): x for x in entries if isinstance(x, dict) and x.get("path")}
        except (OSError, UnicodeError, json.JSONDecodeError):
            return {"ok": False, "error": "ASSET-RIGHTS.json is invalid JSON.", "assets": [], "summary": {"total": 0, "documented": 0, "missing_provenance": 0}}
    assets = []
    for path in _files(base):
        if path.suffix.lower() not in ASSET_EXTENSIONS:
            continue
        rel = path.relative_to(base).as_posix()
        item = rights.get(rel, {})
        try:
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
            size = path.stat().st_size
        except OSError:
            continue
        documented = bool(item.get("source") and item.get("license") and item.get("owner"))
        assets.append({"path": rel, "type": path.suffix.lower().lstrip("."), "bytes": size,
                       "sha256": digest, "provenance_documented": documented,
                       "source": item.get("source"), "owner": item.get("owner"),
                       "license": item.get("license"), "attribution": item.get("attribution", "")})
    missing = sum(not x["provenance_documented"] for x in assets)
    return {"ok": True, "schema": "forge.asset-vault.v1", "assets": assets,
            "summary": {"total": len(assets), "documented": len(assets)-missing, "missing_provenance": missing},
            "notice": "Inventory only. Missing provenance must be resolved before release; hashes do not establish ownership."}

def release_readiness(root: str, target_platforms: list[str] | None = None) -> dict:
    """Create an evidence-based release checklist; never builds, signs or publishes."""
    base = Path(root).expanduser().resolve()
    if not base.is_dir():
        raise NotADirectoryError(str(base))
    targets = [str(x) for x in (target_platforms or []) if str(x).strip()]
    required = {
        "native_engine_validation": "not_run", "automated_tests": "not_run",
        "target_runtime_smoke_tests": "not_run", "security_privacy_review": "not_run",
        "asset_rights_review": "not_run", "performance_profile": "not_run",
        "artifact_integrity_and_install": "not_run", "signing_configuration": "not_run",
        "human_release_approval": "not_run",
    }
    manifest = base / "FORGE-RELEASE.json"
    existing = {}
    if manifest.exists():
        try:
            value = json.loads(manifest.read_text(encoding="utf-8"))
            if isinstance(value, dict):
                existing = value.get("evidence", {}) if isinstance(value.get("evidence", {}), dict) else {}
                targets = value.get("target_platforms", targets)
        except (OSError, UnicodeError, json.JSONDecodeError):
            return {"ok": False, "error": "FORGE-RELEASE.json is invalid JSON."}
    for key in required:
        if existing.get(key) in {"passed", "failed"}:
            required[key] = existing[key]
    ready = all(value == "passed" for value in required.values())
    return {"ok": True, "schema": "forge.release-readiness.v1", "project": base.name,
            "target_platforms": targets, "status": "release_ready" if ready else "blocked",
            "gates": required, "passed": sum(v == "passed" for v in required.values()),
            "blocked": sum(v != "passed" for v in required.values()),
            "notice": "A gate counts only when evidence is recorded in FORGE-RELEASE.json. This tool never signs, builds, uploads or publishes."}

def performance_budget(root: str) -> dict:
    """Read declared budgets and measurements; never invent runtime profiler data."""
    base = Path(root).expanduser().resolve()
    if not base.is_dir():
        raise NotADirectoryError(str(base))
    path = base / "FORGE-PERFORMANCE.json"
    if not path.exists():
        return {"ok": True, "status": "budget_missing", "budget": None,
                "notice": "Define target device, frame-time, memory, startup and load budgets before profiling."}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError):
        return {"ok": False, "status": "invalid_manifest", "notice": "FORGE-PERFORMANCE.json must contain valid JSON."}
    if not isinstance(data, dict):
        return {"ok": False, "status": "invalid_manifest"}
    budget, measurements = data.get("budget", {}), data.get("measurements", {})
    if not isinstance(budget, dict) or not isinstance(measurements, dict):
        return {"ok": False, "status": "invalid_manifest"}
    comparisons = []
    for metric, limit in budget.items():
        measured = measurements.get(metric)
        if isinstance(limit, (int, float)) and isinstance(measured, (int, float)):
            passed = measured >= limit if metric == "fps_min" else measured <= limit
            comparisons.append({"metric": metric, "limit": limit, "measured": measured, "passed": passed})
        else:
            comparisons.append({"metric": metric, "limit": limit, "measured": measured, "passed": None})
    complete = bool(comparisons) and all(x["passed"] is not None for x in comparisons)
    passed = complete and all(x["passed"] for x in comparisons)
    return {"ok": True, "status": "profile_passed" if passed else "measurements_incomplete_or_over_budget",
            "device": data.get("device"), "build": data.get("build"), "comparisons": comparisons,
            "notice": "Only supplied measurements are evaluated. No live profiler was run."}
