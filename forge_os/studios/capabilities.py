"""Capability catalog and source-only project audit shared by the local MCP server."""
from __future__ import annotations

from pathlib import Path

SKIP_DIRS = {".git", ".venv", "venv", "node_modules", ".dart_tool", ".godot", "Library", "Temp", "obj", "bin", "build", "dist", "__pycache__"}

FEATURE_GROUPS = [
    ("vscode", "VS Code workspace", [".vscode/tasks.json", ".vscode/settings.json", ".vscode/launch.json", ".vscode/extensions.json", ".devcontainer/devcontainer.json"]),
    ("assets", "Asset provenance and integrity", ["ASSET-RIGHTS.json", "FORGE-ASSET-CATALOG.json", "FORGE-ASSET-PIPELINE.md", "forge-assets-manifest.json"]),
    ("characters", "Character and rig pipeline", ["FORGE-CHARACTERS.json", "FORGE-CHARACTER-PIPELINE.md", "FORGE-CHARACTER-STUDIO.md"]),
    ("animation", "Animation, IK and retargeting", ["FORGE-CHARACTER-IK-RETARGET-VISEMES.md", "FORGE-RETARGET-PROFILE.json"]),
    ("cinematics", "Cinematic timeline", ["FORGE-CINEMATIC-TIMELINE.md"]),
    ("world", "World generation and level design", ["FORGE-WORLD-PROFILE.json", "FORGE-BIOME-PROFILE.json", "FORGE-WORLD-STUDIO-IMPORT.md", "FORGE-WORLD-ARTIST-STUDIO.md"]),
    ("gameplay", "Gameplay and runtime foundations", ["FORGE-GAMEPLAY-PROFILE.json", "FORGE-RUNTIME-PROFILE.json", "FORGE-GAMEPLAY-SYSTEMS.md", "FORGE-RUNTIME-FOUNDATIONS.md"]),
    ("ai", "Enemy, squad and adaptive AI", ["FORGE-AI-PROFILE.json", "FORGE-AI-SYSTEMS.md"]),
    ("scene", "Scene and prefab tools", ["FORGE-SCENE-PIPELINE.md"]),
    ("production", "Production quality gates", ["FORGE-PROJECT-MANIFEST.json", "FORGE-PERFORMANCE.json", "FORGE-RELEASE.json"]),
    ("tests", "Automated test scaffolding", ["tests", "integration_test", "Assets/Tests", "scripts/tests", "test"]),
]

def capability_catalog() -> dict:
    """Describe local and remote MCP coverage without claiming unavailable runtime capabilities."""
    return {
        "service": "FORGE-OS local MCP",
        "catalog_version": "1.0",
        "domains": [
            {"id": "project", "label": "Project workspace", "local_tools": ["forge_inspect_project", "forge_list_files", "forge_read_file", "forge_write_file", "forge_scaffold_studio"]},
            {"id": "planning", "label": "Production director and planning", "local_tools": ["forge_create_plan", "forge_direct"]},
            {"id": "quality", "label": "Quality and visual inspection", "local_tools": ["forge_project_quality", "forge_image_info", "forge_compare_screenshots", "forge_run_python_tests"]},
            {"id": "mobile", "label": "Flutter and Android toolchains", "local_tools": ["forge_toolchains", "forge_build_mobile", "forge_prepare_play_store", "forge_prepare_admob"]},
            {"id": "production", "label": "Asset, performance and release gates", "local_tools": ["forge_asset_vault", "forge_performance_budget", "forge_release_readiness"]},
            {"id": "model", "label": "Optional model gateway", "local_tools": ["forge_model_status", "forge_model_chat"]},
            {"id": "remote", "label": "Remote cloud workspace, preview, R2 and builds", "remote_mcp": "https://forge-os-remote-mcp.majsjsj.workers.dev/mcp", "remote_tools": ["forge_workspace_batch_write", "forge_preview_url", "forge_game_preview_url", "forge_terminal_run", "forge_cloud_run", "forge_asset_upload", "forge_asset_import_batch", "forge_dispatch_build", "forge_build_details", "forge_artifact_download"]},
        ],
        "boundaries": ["Local stdio MCP and remote Worker MCP are separate connections.", "Browser authoring panels are not callable as native engine APIs; export or commit their source/data through workspace tools.", "No engine import, native tests, build or deployment is implied by a source audit.", "Builds and external asset synchronization require explicit approval."],
    }

def audit_project_capabilities(root: str) -> dict:
    """Detect committed/generated feature markers; this is not engine validation."""
    base = Path(root).expanduser().resolve()
    if not base.is_dir():
        raise NotADirectoryError(str(base))
    found_paths: set[str] = set()
    for path in base.rglob("*"):
        try:
            relative = path.relative_to(base)
        except ValueError:
            continue
        if any(part in SKIP_DIRS for part in relative.parts):
            continue
        if path.is_file():
            found_paths.add(relative.as_posix())
    features = []
    for feature_id, label, markers in FEATURE_GROUPS:
        matched = [marker for marker in markers if marker in found_paths or any(item.startswith(marker + "/") for item in found_paths)]
        features.append({"id": feature_id, "label": label, "status": "source_present" if matched else "not_detected",
                         "found": matched, "missing": [marker for marker in markers if marker not in matched]})
    detected = sum(item["status"] == "source_present" for item in features)
    return {
        "project_root": str(base),
        "features": features,
        "summary": {"groups_detected": detected, "groups_total": len(features), "groups_missing": len(features) - detected},
        "verification": {"source_inventory": "completed", "native_engine_import": "not_run", "automated_tests": "not_run", "runtime_preview": "not_run", "builds": "not_run"},
        "note": "File presence only; does not prove compilation, runtime integration, behavior, performance or release readiness.",
    }
