"""FORGE Director: deterministic task decomposition and specialist routing."""
from dataclasses import asdict, dataclass

from forge_os.core.planner import create_plan

AGENTS = {
    "architect": {"skills": ["requirements", "architecture", "technical_design"], "studio": ["web", "android", "flutter", "game", "godot", "unity", "saas", "api"]},
    "frontend": {"skills": ["frontend_engineering", "responsive", "accessibility"], "studio": ["web", "saas"]},
    "backend": {"skills": ["api", "database", "auth"], "studio": ["api", "saas", "flutter"]},
    "android": {"skills": ["flutter", "gradle", "android", "mobile"], "studio": ["android", "flutter"]},
    "game_developer": {"skills": ["gameplay", "physics", "rendering", "animation", "level_design"], "studio": ["game", "godot", "unity"]},
    "ui_ux": {"skills": ["design_systems", "accessibility", "responsive_ui", "rtl"], "studio": ["web", "android", "flutter", "game", "godot", "unity", "saas"]},
    "vscode_engineer": {"skills": ["workspace", "debugging", "tasks", "devcontainers"], "studio": ["web", "android", "flutter", "game", "godot", "unity", "saas", "api"]},
    "asset_engineer": {"skills": ["asset_pipeline", "provenance", "optimization"], "studio": ["web", "android", "flutter", "game", "godot", "unity"]},
    "performance_engineer": {"skills": ["profiling", "budgets", "optimization"], "studio": ["web", "android", "flutter", "game", "godot", "unity"]},
    "release_engineer": {"skills": ["release_gates", "artifact_integrity", "signing"], "studio": ["web", "android", "flutter", "game", "godot", "unity", "saas", "api"]},
    "qa": {"skills": ["testing", "verification", "quality_gates"], "studio": ["web", "android", "flutter", "game", "godot", "unity", "saas", "api"]},
    "security": {"skills": ["threat_model", "secrets", "dependencies", "privacy"], "studio": ["web", "android", "flutter", "game", "godot", "unity", "saas", "api"]},
}

ROUTES = {
    "T1": "architect", "T2": "architect", "T3": "ui_ux",
    "T4": "frontend", "T5": "backend", "T6": "asset_engineer",
    "T7": "release_engineer", "T8": "qa",
}


@dataclass
class Assignment:
    task_id: str
    agent: str
    rationale: str


def detect_studio(brief: str, requested: str = "auto") -> str:
    if requested != "auto":
        if requested not in {"web", "android", "flutter", "game", "godot", "unity", "saas", "api"}:
            raise ValueError("Unsupported studio.")
        return requested
    s = brief.lower()
    if "flutter" in s: return "flutter"
    if "godot" in s: return "godot"
    if "unity" in s: return "unity"
    if any(x in s for x in ("android", "apk", "aab", "mobile app")): return "android"
    if any(x in s for x in ("game", "2d", "3d")): return "game"
    if any(x in s for x in ("saas", "subscription", "multi-tenant")): return "saas"
    if any(x in s for x in ("api", "backend", "microservice")): return "api"
    return "web"


def direct(brief: str, studio: str = "auto") -> dict:
    selected = detect_studio(brief, studio)
    plan = create_plan(brief, selected)
    assignments = []
    for task in plan["tasks"]:
        agent = ROUTES.get(task["id"], "architect")
        if selected in {"android", "flutter"} and task["id"] == "T4": agent = "android"
        if selected in {"game", "godot", "unity"} and task["id"] in {"T4", "T6"}: agent = "game_developer" if task["id"] == "T4" else "asset_engineer"
        if selected in {"api", "saas"} and task["id"] in {"T4", "T5"}: agent = "backend"
        if task["id"] == "T6": agent = "performance_engineer"
        if task["id"] == "T7": agent = "security"
        assignments.append(asdict(Assignment(task["id"], agent, f"{agent} owns the {task['title'].lower()} workstream.")))
    return {"director": "FORGE DIRECTOR", "studio": selected, "brief": plan["brief"],
            "tasks": plan["tasks"], "assignments": assignments,
            "agents": AGENTS, "execution_mode": "plan_only",
            "notice": "Planning and routing are active. Final QA is deliberately last; autonomous code execution requires a configured model provider and explicit tool permissions."}
