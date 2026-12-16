from typing import Literal

from pydantic import BaseModel, Field

# 枚举取值与 packages/contracts/src/domain.ts 中的运镜定义保持一致
CameraMove = Literal[
    "static",
    "push",
    "pull",
    "pan_left",
    "pan_right",
    "tilt_up",
    "tilt_down",
    "truck_left",
    "truck_right",
    "orbit",
]
CameraSpeed = Literal["slow", "medium", "fast"]
CameraAmplitude = Literal["small", "medium", "large"]


class CameraPath(BaseModel):
    move: CameraMove = Field(description="运镜类型")
    speed: CameraSpeed = Field(default="medium", description="运镜速度")
    amplitude: CameraAmplitude = Field(default="medium", description="运镜幅度")


class SceneDef(BaseModel):
    id: str = Field(description="场景唯一标识，例如 scene_1")
    name: str = Field(description="场景名称")
    description: str = Field(description="场景环境与氛围描述")
    timeOfDay: str = Field(description="时段，例如 清晨、黄昏、雨夜")
    lighting: str = Field(description="光线设定，例如 暖色霓虹、自然柔光")


class PlannedShot(BaseModel):
    title: str = Field(description="分镜标题，简洁概括本镜内容")
    prompt: str = Field(description="用于视频生成模型的画面提示词，包含主体、动作、景别与光影")
    note: str = Field(default="", description="导演备注，说明衔接意图或表演重点")
    # Seedance 与 MiniMax 默认支持 4–15 秒，限定在此区间便于后续直接提交生成
    durationSec: int = Field(ge=4, le=15, description="单镜时长（秒），范围 4 到 15")
    camera: CameraPath = Field(description="本镜运镜路径")
    sceneId: str = Field(description="关联的 SceneDef.id")


class StoryboardPlan(BaseModel):
    name: str = Field(description="视频项目标题")
    directorScript: str = Field(description="整体导播稿，概括故事节奏、视觉风格与情绪走向")
    voiceoverScript: str = Field(description="完整口播稿，若为纯画面故事可留空字符串")
    scenes: list[SceneDef] = Field(min_length=1, description="场景定义列表")
    shots: list[PlannedShot] = Field(min_length=2, max_length=8, description="按播放顺序排列的分镜列表")
