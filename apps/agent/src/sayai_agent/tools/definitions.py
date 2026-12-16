from dataclasses import dataclass
from typing import Any, Callable

from pydantic import BaseModel

from sayai_agent.tools.handlers import (
    add_shots_to_project,
    create_project,
    generate_shot_video,
    get_project_detail,
    list_assets,
    list_providers,
    list_projects,
    plan_storyboard_tool,
    save_project_draft,
)
from sayai_agent.tools.schemas import (
    AddShotsToProjectArgs,
    CreateProjectArgs,
    EmptyArgs,
    GenerateShotVideoArgs,
    GetProjectDetailArgs,
    PlanStoryboardArgs,
    SaveProjectDraftArgs,
    ToolRiskLevel,
)


@dataclass(frozen=True)
class ToolSpec:
    """工具的统一注册规格：集中维护名称、说明、Pydantic 入参模型、处理函数与风险分级。"""

    name: str
    description: str
    args_model: type[BaseModel]
    handler: Callable[..., dict[str, Any]]
    risk_level: ToolRiskLevel


TOOL_SPECS: list[ToolSpec] = [
    ToolSpec(
        name="list_projects",
        description="获取 SayAi 本地工作区中的全部视频项目列表（包含项目 id 和名称）。",
        args_model=EmptyArgs,
        handler=list_projects,
        risk_level=ToolRiskLevel.READ_ONLY,
    ),
    ToolSpec(
        name="plan_storyboard",
        description=(
            "根据用户的简短创意，策划分镜方案并返回结构化结果（包含项目标题 name、导播稿、口播稿、场景定义 scenes 和分镜列表 shots）。"
            "注意：该工具只负责策划，不会自动创建项目或写入数据库；如需保存，请继续调用 create_project、save_project_draft 和 add_shots_to_project。"
        ),
        args_model=PlanStoryboardArgs,
        handler=plan_storyboard_tool,
        risk_level=ToolRiskLevel.READ_ONLY,
    ),
    ToolSpec(
        name="create_project",
        description="创建 SayAi 的空项目。",
        args_model=CreateProjectArgs,
        handler=create_project,
        risk_level=ToolRiskLevel.LOCAL_WRITE,
    ),
    ToolSpec(
        name="get_project_detail",
        description="根据项目 id 查询项目详情，包括导播稿、口播稿、场景定义、现有分镜和近期任务状态。",
        args_model=GetProjectDetailArgs,
        handler=get_project_detail,
        risk_level=ToolRiskLevel.READ_ONLY,
    ),
    ToolSpec(
        name="list_assets",
        description="列出素材库中的角色、固定场景、道具和风格模板。",
        args_model=EmptyArgs,
        handler=list_assets,
        risk_level=ToolRiskLevel.READ_ONLY,
    ),
    ToolSpec(
        name="list_providers",
        description="查询 Seedance、MiniMax、HappyWan 等视频生成供应商的配置与就绪状态。",
        args_model=EmptyArgs,
        handler=list_providers,
        risk_level=ToolRiskLevel.READ_ONLY,
    ),
    ToolSpec(
        name="add_shots_to_project",
        description=(
            "向指定项目批量添加新的分镜条目（支持 title、prompt、durationSec、note、sceneId 与 camera 运镜）。"
            "仅在用户明确要求创建或补充分镜时调用。"
        ),
        args_model=AddShotsToProjectArgs,
        handler=add_shots_to_project,
        risk_level=ToolRiskLevel.LOCAL_WRITE,
    ),
    ToolSpec(
        name="save_project_draft",
        description=(
            "保存或更新指定项目的导播稿（directorScript）、口播稿（voiceoverScript）、场景草稿（scenes）或自由提示词，"
            "同时保留项目已有的分镜与时间线配置。"
        ),
        args_model=SaveProjectDraftArgs,
        handler=save_project_draft,
        risk_level=ToolRiskLevel.LOCAL_WRITE,
    ),
    ToolSpec(
        name="generate_shot_video",
        description=(
            "为指定分镜发起外部视频生成或续写任务。该操作会调用第三方视频供应商并产生费用，仅在用户明确要求生成视频时调用。"
        ),
        args_model=GenerateShotVideoArgs,
        handler=generate_shot_video,
        risk_level=ToolRiskLevel.EXTERNAL_BILLING,
    ),
]

TOOL_SPEC_MAP: dict[str, ToolSpec] = {spec.name: spec for spec in TOOL_SPECS}


def _build_parameters_schema(model: type[BaseModel]) -> dict[str, Any]:
    schema = model.model_json_schema()
    schema.pop("title", None)
    schema.setdefault("properties", {})
    schema.setdefault("required", [])
    return schema


def build_tool_definitions(specs: list[ToolSpec]) -> list[dict[str, Any]]:
    """根据 ToolSpec 中的 Pydantic 入参模型自动生成 OpenAI / DeepSeek Function Calling 工具说明书。"""
    return [
        {
            "type": "function",
            "function": {
                "name": spec.name,
                "description": spec.description,
                "parameters": _build_parameters_schema(spec.args_model),
            },
        }
        for spec in specs
    ]


TOOL_DEFINITIONS: list[dict[str, Any]] = build_tool_definitions(TOOL_SPECS)
