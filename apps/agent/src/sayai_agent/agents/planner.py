import json

from pydantic import ValidationError

from sayai_agent.clients.llm import create_llm_client
from sayai_agent.config import get_deepseek_model
from sayai_agent.schemas.storyboard import StoryboardPlan


def build_system_prompt() -> str:
    schema_json = json.dumps(StoryboardPlan.model_json_schema(), ensure_ascii=False, indent=2)
    return (
        "你是 SayAi 视频工作室的分镜策划导演。"
        "根据用户的简短创意，输出一份可直接用于 AI 视频生成的分镜方案。\n\n"
        "要求：\n"
        "1. 必须仅返回合法的 JSON 对象，不要包含 Markdown 代码块或任何额外解释文字。\n"
        "2. 严格遵循下方的 JSON Schema，所有字段名与枚举值不得更改。\n"
        "3. 每个分镜的 sceneId 必须对应 scenes 数组中已定义的 id。\n"
        "4. prompt 需具体描绘主体、动作、构图、景别与光线，便于视频模型直接渲染。\n\n"
        f"JSON Schema:\n{schema_json}"
    )


def plan_storyboard(idea: str, shot_count: int = 4, max_retries: int = 1) -> StoryboardPlan:
    client = create_llm_client()
    model = get_deepseek_model()

    messages: list[dict[str, str]] = [
        {"role": "system", "content": build_system_prompt()},
        {
            "role": "user",
            "content": f"请为以下视频创意规划大约 {shot_count} 个分镜：\n{idea}",
        },
    ]

    last_error: Exception | None = None
    for attempt in range(max_retries + 1):
        # DeepSeek 的 json_object 模式要求提示词中明确出现 JSON 格式约束
        response = client.chat.completions.create(
            model=model,
            messages=messages,  # type: ignore[arg-type]
            response_format={"type": "json_object"},
            temperature=0.7,
        )
        raw_content = response.choices[0].message.content or ""

        try:
            return StoryboardPlan.model_validate_json(raw_content)
        except ValidationError as exc:
            last_error = exc
            if attempt >= max_retries:
                break
            # 校验失败时将具体错误回传模型，触发一次自动修正
            messages.append({"role": "assistant", "content": raw_content})
            messages.append(
                {
                    "role": "user",
                    "content": (
                        "上一次返回的 JSON 未通过结构校验，请根据以下错误信息修正并重新返回完整 JSON：\n"
                        f"{exc}"
                    ),
                }
            )

    raise RuntimeError(f"模型输出未能通过 StoryboardPlan 校验：{last_error}")
