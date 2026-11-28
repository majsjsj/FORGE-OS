"""Deterministic production planning baseline; no model API is required."""
from dataclasses import asdict, dataclass


@dataclass
class Task:
    id: str
    title: str
    description: str
    acceptance_criteria: list[str]
    depends_on: list[str]
    status: str = "pending"


def create_plan(brief: str, project_type: str = "auto") -> dict:
    clean = " ".join(brief.split())
    if len(clean) < 8:
        raise ValueError("Provide a project brief of at least 8 characters.")
    if project_type == "auto":
        lowered = clean.lower()
        if "flutter" in lowered:
            project_type = "flutter"
        elif "godot" in lowered:
            project_type = "godot"
        elif "unity" in lowered:
            project_type = "unity"
        elif any(x in lowered for x in ("android", "apk", "mobile app")):
            project_type = "android"
        elif any(x in lowered for x in ("game", "3d")):
            project_type = "game"
        elif any(x in lowered for x in ("api", "backend", "service")):
            project_type = "api"
        else:
            project_type = "web"
    tasks = [
        Task("T1", "Product requirements and intake", "Define users, outcomes, constraints, platforms, brand, content and non-goals.", ["Requirements, acceptance criteria and unresolved decisions are documented."], []),
        Task("T2", "Architecture and engineering plan", f"Choose the maintainable {project_type} architecture, modules, integrations and data boundaries.", ["Architecture decisions, dependencies and integration contracts are documented."], ["T1"]),
        Task("T3", "UI/UX and experience system", "Define design tokens, navigation, responsive states, accessibility and the primary user journey.", ["Design system and key screen/scene flows are specified."], ["T2"]),
        Task("T4", "Core implementation", "Implement the primary vertical slice with real behavior and robust error states.", ["Core user journey is implemented without placeholder-only behavior."], ["T3"]),
        Task("T5", "Integrations and data layer", "Implement selected APIs, persistence, authentication, payments or platform services with secure configuration.", ["Only selected integrations are implemented and documented; missing credentials are explicit blockers."], ["T4"]),
        Task("T6", "Assets, animation and performance preparation", "Integrate rights-cleared assets, motion, audio, profiling hooks and target-device budgets.", ["Asset provenance and performance budgets are recorded; no unmeasured performance claims."], ["T4", "T5"]),
        Task("T7", "Security, documentation and release preparation", "Review dependency risks, secret boundaries, privacy, setup docs, versioning and release metadata.", ["Release checklist and reproducible setup are prepared; no publishing or signing without approval."], ["T5", "T6"]),
        Task("T8", "Final QA and verification", "Run static analysis, automated tests, engine import, runtime smoke tests and artifact checks after implementation is complete.", ["Test logs, engine/build evidence, defects and remaining blockers are recorded; no gate is marked passed without evidence."], ["T7"]),
    ]
    return {"project_type": project_type, "brief": clean,
            "planning_note": "Production sequence: requirements, architecture, design, implementation, integrations, assets/performance, release preparation, then final QA. Planning does not claim execution.",
            "tasks": [asdict(task) for task in tasks]}
