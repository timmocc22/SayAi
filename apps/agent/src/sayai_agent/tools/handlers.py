from typing import Any

from sayai_agent.clients.sayai_api import request_sayai_api


def list_projects() -> dict[str, Any]:
    data = request_sayai_api("GET", "/api/projects")
    if "error" in data:
        return data
    projects = [
        {
            "id": item.get("id"),
            "name": item.get("name"),
            "episodeNumber": item.get("episodeNumber"),
            "updatedAt": item.get("updatedAt"),
        }
        for item in data.get("projects", [])
    ]
    return {"count": len(projects), "projects": projects}


def get_project_detail(project_id: str) -> dict[str, Any]:
    data = request_sayai_api("GET", f"/api/projects/{project_id}")
    if "error" in data:
        return data
    project = data.get("project", {})
    shots = [
        {
            "id": s.get("id"),
            "orderIndex": s.get("orderIndex"),
            "title": s.get("title"),
            "prompt": s.get("prompt"),
            "note": s.get("note"),
            "durationSec": s.get("durationSec"),
            "sceneId": s.get("sceneId"),
            "camera": s.get("camera"),
        }
        for s in data.get("shots", [])
    ]
    jobs = [
        {
            "id": j.get("id"),
            "shotId": j.get("shotId"),
            "provider": j.get("provider"),
            "kind": j.get("kind"),
            "state": j.get("state"),
            "error": j.get("error"),
        }
        for j in data.get("jobs", [])[-10:]
    ]
    return {
        "project": {
            "id": project.get("id"),
            "name": project.get("name"),
            "freePrompt": project.get("freePrompt"),
            "directorScript": project.get("directorScript"),
            "voiceoverScript": project.get("voiceoverScript"),
            "scenes": project.get("scenes", []),
        },
        "shots": shots,
        "recentJobs": jobs,
    }


def list_assets() -> dict[str, Any]:
    data = request_sayai_api("GET", "/api/assets")
    if "error" in data:
        return data
    assets = [
        {
            "id": a.get("id"),
            "kind": a.get("kind"),
            "name": a.get("name"),
            "description": a.get("description"),
            "angleCount": len(a.get("angles", [])),
        }
        for a in data.get("assets", [])
    ]
    return {"count": len(assets), "assets": assets}


def list_providers() -> dict[str, Any]:
    data = request_sayai_api("GET", "/api/settings/providers")
    if "error" in data:
        return data
    providers = [
        {
            "id": p.get("id"),
            "label": p.get("label"),
            "configured": p.get("configured"),
            "enabled": p.get("enabled"),
            "model": p.get("model"),
            "detail": p.get("detail"),
        }
        for p in data.get("providers", [])
    ]
    return {"providers": providers}


def add_shots_to_project(project_id: str, shots: list[dict[str, Any]]) -> dict[str, Any]:
    data = request_sayai_api(
        "POST",
        f"/api/projects/{project_id}/shots/batch",
        json_body={"items": shots},
    )
    if "error" in data:
        return data
    created = [
        {
            "id": s.get("id"),
            "title": s.get("title"),
            "durationSec": s.get("durationSec"),
            "note": s.get("note"),
            "sceneId": s.get("sceneId"),
            "camera": s.get("camera"),
        }
        for s in data.get("shots", [])
    ]
    return {"createdCount": len(created), "shots": created}


def save_project_draft(
    project_id: str,
    name: str | None = None,
    freePrompt: str | None = None,
    directorScript: str | None = None,
    voiceoverScript: str | None = None,
    scenes: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    # PUT /api/projects/{id}/draft 接收完整草稿对象，因此先拉取当前项目快照再合并更新字段
    bundle = request_sayai_api("GET", f"/api/projects/{project_id}")
    if "error" in bundle:
        return bundle

    project = bundle.get("project", {})
    existing_shots = [
        {
            "id": s.get("id"),
            "title": s.get("title", ""),
            "prompt": s.get("prompt", ""),
            "note": s.get("note", ""),
            "durationSec": s.get("durationSec", 5),
            "camera": s.get("camera"),
            "sceneId": s.get("sceneId"),
            "assetIds": s.get("assetIds", []),
            "assetRefs": s.get("assetRefs", []),
            "motionMode": s.get("motionMode", "video"),
            "orderIndex": s.get("orderIndex", idx),
        }
        for idx, s in enumerate(bundle.get("shots", []))
        if s.get("id")
    ]

    draft_body = {
        "name": name.strip() if name is not None else project.get("name", "未命名分集"),
        "freePrompt": freePrompt if freePrompt is not None else project.get("freePrompt", ""),
        "directorScript": directorScript if directorScript is not None else project.get("directorScript", ""),
        "voiceoverScript": voiceoverScript if voiceoverScript is not None else project.get("voiceoverScript", ""),
        "scenes": scenes if scenes is not None else project.get("scenes", []),
        "camera": project.get("camera"),
        "delivery": project.get("delivery") or {"width": 1920, "height": 1080, "fps": 30},
        "timeline": project.get("timeline") or {"clips": [], "audioClips": []},
        "shots": existing_shots,
    }
    data = request_sayai_api("PUT", f"/api/projects/{project_id}/draft", json_body=draft_body)
    if "error" in data:
        return data
    saved_project = data.get("project", {})
    return {
        "id": saved_project.get("id", project_id),
        "name": saved_project.get("name"),
        "directorScriptLength": len(saved_project.get("directorScript") or ""),
        "voiceoverScriptLength": len(saved_project.get("voiceoverScript") or ""),
        "sceneCount": len(saved_project.get("scenes") or []),
        "savedAt": data.get("savedAt"),
    }


def generate_shot_video(
    shot_id: str,
    provider: str,
    kind: str = "generate",
    model: str | None = None,
) -> dict[str, Any]:
    body: dict[str, Any] = {"provider": provider.strip()}
    if model:
        body["model"] = model.strip()
    data = request_sayai_api("POST", f"/api/shots/{shot_id}/{kind}", json_body=body)
    if "error" in data:
        return data
    job = data.get("job", {})
    generation = data.get("generation", {})
    return {
        "jobId": job.get("id"),
        "shotId": job.get("shotId", shot_id),
        "provider": job.get("provider", provider),
        "kind": job.get("kind", kind),
        "state": job.get("state"),
        "generationId": generation.get("id"),
    }


def create_project(name: str) -> dict[str, Any]:
    data = request_sayai_api("POST", "/api/projects", json_body={"name": name.strip()})
    if "error" in data:
        return data
    project = data.get("project", {})
    return {
        "id": project.get("id"),
        "name": project.get("name"),
        "episodeNumber": project.get("episodeNumber"),
    }


def plan_storyboard_tool(idea: str, shot_count: int = 4) -> dict[str, Any]:
    # 延迟导入 planner，避免 agents 与 tools 子包之间产生循环依赖
    from sayai_agent.agents.planner import plan_storyboard

    clamped_shots = max(2, min(8, int(shot_count)))
    try:
        plan = plan_storyboard(idea=idea, shot_count=clamped_shots, max_retries=1)
        return plan.model_dump()
    except Exception as exc:
        return {
            "error": f"分镜策划失败：{exc}",
        }


TOOL_HANDLERS = {
    "list_projects": list_projects,
    "create_project": create_project,
    "get_project_detail": get_project_detail,
    "list_assets": list_assets,
    "list_providers": list_providers,
    "add_shots_to_project": add_shots_to_project,
    "save_project_draft": save_project_draft,
    "generate_shot_video": generate_shot_video,
    "plan_storyboard": plan_storyboard_tool,
}
