import json
import os
from typing import Any
from sayai_agent.planner import plan_storyboard
import httpx


def get_sayai_base_url() -> str:
    explicit = os.getenv("SAYAI_API_BASE", "").strip()
    if explicit:
        return explicit.rstrip("/")
    host = os.getenv("SAYAI_HOST", "127.0.0.1").strip() or "127.0.0.1"
    port = os.getenv("SAYAI_PORT", "8787").strip() or "8787"
    return f"http://{host}:{port}"


def _request(method: str, path: str, json_body: dict[str, Any] | None = None) -> dict[str, Any]:
    url = f"{get_sayai_base_url()}{path}"
    try:
        with httpx.Client(timeout=10.0) as client:
            response = client.request(method, url, json=json_body)
            response.raise_for_status()
            return response.json()
    except httpx.ConnectError:
        return {
            "error": f"无法连接到 SayAi 后端（{url}）。请确认已运行 pnpm dev 或启动后端服务。"
        }
    except httpx.HTTPStatusError as exc:
        return {
            "error": f"后端返回错误状态码 {exc.response.status_code}：{exc.response.text[:300]}"
        }
    except Exception as exc:
        return {"error": f"请求失败：{exc}"}


def list_projects() -> dict[str, Any]:
    data = _request("GET", "/api/projects")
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
    data = _request("GET", f"/api/projects/{project_id}")
    if "error" in data:
        return data
    project = data.get("project", {})
    shots = [
        {
            "id": s.get("id"),
            "orderIndex": s.get("orderIndex"),
            "title": s.get("title"),
            "prompt": s.get("prompt"),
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
    data = _request("GET", "/api/assets")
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
    data = _request("GET", "/api/settings/providers")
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
    data = _request("POST", f"/api/projects/{project_id}/shots/batch", json_body={"items": shots})
    if "error" in data:
        return data
    created = [
        {
            "id": s.get("id"),
            "title": s.get("title"),
            "durationSec": s.get("durationSec")
        }
        for s in data.get("shots", [])
    ]
    return {"createdCount": len(created), "shots": created}

def create_project(name: str) -> dict[str, Any]:
    data = _request("POST", "/api/projects", json_body={"name": name.strip()})
    if "error" in data:
        return data
    project = data.get("project", {})
    return {
        "id": project.get("id"),
        "name": project.get("name"),
        "episodeNumber": project.get("episodeNumber"),
    }

def plan_storyboard_tool(idea: str, shot_count: int = 4) -> dict[str, Any]:
    clamped_shots = max(2, min(8, int(shot_count)))
    try:
        plan = plan_storyboard(idea=idea, shot_count=clamped_shots, max_retries=1)
        return plan.model_dump()
    except Exception as exc:
        return {
            "error": f"分镜策划失败：{exc}"
        }

# 传给大模型的工具说明书，格式遵循 OpenAI / DeepSeek Function Calling 协议
TOOL_DEFINITIONS: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "list_projects",
            "description": "获取 SayAi 本地工作区中的全部视频项目列表（包含项目 id 和名称）。",
            "parameters": {
                "type": "object",
                "properties": {},
                "required": [],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "plan_storyboard",
            "description": (
                "根据用户的简短创意，策划分镜方案并返回结构化结果（包含项目标题 name、导播稿、口播稿、场景定义 scenes 和分镜列表 shots）。"
                "注意：该工具只负责策划，不会自动创建项目或写入数据库；如需保存，请继续调用 create_project 和 add_shots_to_project。"
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "idea": {
                        "type": "string",
                        "description": "用户的视频创意或主题描述。",
                    },
                    "shot_count": {
                        "type": "integer",
                        "description": "期望规划的分镜数量，范围 2 到 8，默认为 4。",
                    },
                },
                "required": ["idea"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "create_project",
            "description": "创建SayAi的空项目",
            "parameters": {
                "type": "object",
                "properties": {
                    "name": {
                        "type": "string",
                        "description": "新的项目名称"
                    }
                },
                "required": ["name"]
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "get_project_detail",
            "description": "根据项目 id 查询项目详情，包括导播稿、口播稿、场景定义、现有分镜和近期任务状态。",
            "parameters": {
                "type": "object",
                "properties": {
                    "project_id": {
                        "type": "string",
                        "description": "项目唯一编号，可先通过 list_projects 获取。",
                    }
                },
                "required": ["project_id"],
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "list_assets",
            "description": "列出素材库中的角色、固定场景、道具和风格模板。",
            "parameters": {
                "type": "object",
                "properties": {},
                "required": [],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "list_providers",
            "description": "查询 Seedance、MiniMax、HappyWan 等视频生成供应商的配置与就绪状态。",
            "parameters": {
                "type": "object",
                "properties": {},
                "required": [],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "add_shots_to_project",
            "description": "向指定项目批量添加新的分镜条目。仅在用户明确要求创建或补充分镜时调用。",
            "parameters": {
                "type": "object",
                "properties": {
                    "project_id": {
                        "type": "string",
                        "description": "目标项目的 id。",
                    },
                    "shots": {
                        "type": "array",
                        "description": "待添加的分镜列表。",
                        "items": {
                            "type": "object",
                            "properties": {
                                "title": {"type": "string", "description": "分镜标题"},
                                "prompt": {"type": "string", "description": "画面生成提示词"},
                                "durationSec": {
                                    "type": "integer",
                                    "description": "单镜时长（秒），建议 4 到 15",
                                },
                            },
                        },
                    },
                },
                "required": ["project_id", "shots"],
            },
        },
    },
]

TOOL_HANDLERS = {
    "list_projects": list_projects,
    "create_project": create_project,
    "get_project_detail": get_project_detail,
    "list_assets": list_assets,
    "list_providers": list_providers,
    "add_shots_to_project": add_shots_to_project,
    "plan_storyboard": plan_storyboard_tool,
}

def execute_tool(name: str, raw_arguments: str) -> str:
    handler = TOOL_HANDLERS.get(name)
    if handler is None:
        return json.dumps({"error": f"未注册的工具：{name}"}, ensure_ascii=False)

    try:
        arguments = json.loads(raw_arguments) if raw_arguments.strip() else {}
    except json.JSONDecodeError as exc:
        return json.dumps({"error": f"工具参数不是合法 JSON：{exc}"}, ensure_ascii=False)

    try:
        result = handler(**arguments)
    except TypeError as exc:
        return json.dumps({"error": f"工具参数不匹配：{exc}"}, ensure_ascii=False)

    return json.dumps(result, ensure_ascii=False)
