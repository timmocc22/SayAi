from enum import Enum
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from sayai_agent.schemas.storyboard import CameraPath, SceneDef


class ToolRiskLevel(str, Enum):
    """工具执行的风险分级，用于决定是否需要暂停并经过人工确认。"""

    READ_ONLY = "read_only"
    LOCAL_WRITE = "local_write"
    EXTERNAL_BILLING = "external_billing"


RISK_LEVEL_LABELS: dict[ToolRiskLevel, str] = {
    ToolRiskLevel.READ_ONLY: "只读查询",
    ToolRiskLevel.LOCAL_WRITE: "本地写入",
    ToolRiskLevel.EXTERNAL_BILLING: "外部计费",
}


class ToolArgsModel(BaseModel):
    """所有工具入参模型的基类，禁止未声明的额外字段并去除字符串首尾空白。"""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class EmptyArgs(ToolArgsModel):
    """无参工具共用的空入参模型。"""


class GetProjectDetailArgs(ToolArgsModel):
    project_id: str = Field(
        min_length=1,
        description="项目唯一编号，可先通过 list_projects 获取。",
    )


class CreateProjectArgs(ToolArgsModel):
    name: str = Field(
        min_length=1,
        max_length=80,
        description="新项目的名称。",
    )


class PlanStoryboardArgs(ToolArgsModel):
    idea: str = Field(
        min_length=1,
        description="用户的视频创意或主题描述。",
    )
    shot_count: int = Field(
        default=4,
        ge=2,
        le=8,
        description="期望规划的分镜数量，范围 2 到 8，默认为 4。",
    )


class ShotItemArgs(ToolArgsModel):
    title: str = Field(min_length=1, max_length=80, description="分镜标题。")
    prompt: str = Field(min_length=1, max_length=8000, description="用于视频生成模型的画面提示词。")
    durationSec: int = Field(
        ge=4,
        le=15,
        description="单镜时长（秒），范围 4 到 15。",
    )
    note: str = Field(default="", max_length=4000, description="导演备注，说明衔接意图或表演重点。")
    sceneId: str | None = Field(default=None, description="关联的场景 id，对应项目 scenes 中的场景编号。")
    camera: CameraPath | None = Field(default=None, description="本镜运镜路径（包含 move、speed、amplitude）。")


class AddShotsToProjectArgs(ToolArgsModel):
    project_id: str = Field(min_length=1, description="目标项目的 id。")
    shots: list[ShotItemArgs] = Field(min_length=1, description="待添加的分镜列表。")


class SaveProjectDraftArgs(ToolArgsModel):
    project_id: str = Field(min_length=1, description="目标项目的 id。")
    name: str | None = Field(default=None, min_length=1, max_length=80, description="项目名称，不传则保留原名称。")
    freePrompt: str | None = Field(default=None, max_length=8000, description="自由创意提示词，不传则保留原内容。")
    directorScript: str | None = Field(default=None, max_length=20000, description="整体导播稿，不传则保留原内容。")
    voiceoverScript: str | None = Field(default=None, max_length=20000, description="完整口播稿，不传则保留原内容。")
    scenes: list[SceneDef] | None = Field(
        default=None,
        description="项目场景定义草稿列表，不传则保留原有场景定义。",
    )


class GenerateShotVideoArgs(ToolArgsModel):
    shot_id: str = Field(min_length=1, description="目标分镜的 id，可先通过 get_project_detail 获取。")
    provider: str = Field(
        min_length=1,
        description="视频生成供应商 id（例如 seedance、minimax、happywan），可先通过 list_providers 查询已就绪的供应商。",
    )
    kind: Literal["generate", "continue"] = Field(
        default="generate",
        description="任务类型：generate 为新生成视频，continue 为基于末帧续写。",
    )
    model: str | None = Field(
        default=None,
        description="可选模型名称，不传则使用该供应商的默认配置模型。",
    )
