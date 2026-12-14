import os
from typing import Any, Callable

from sayai_agent.planner import DEFAULT_MODEL, create_client
from sayai_agent.tools import TOOL_DEFINITIONS, execute_tool

SYSTEM_PROMPT = (
    "你是 SayAi 本地视频工作室的制片助理。"
    "你可以通过工具查询工作区里的项目、分镜、素材库和视频供应商状态，也可以在用户明确要求时向项目补充新分镜。\n\n"
    "工作原则：\n"
    "1. 回答与现有项目、素材或供应商状态相关的问题前，先调用对应工具核实数据，不要编造信息。\n"
    "2. 如果用户只提到项目名称，先调用 list_projects 找到对应 project_id，再查询详情或写入分镜。\n"
    "3. 如果工具返回后端未连接错误，直接告知用户需要启动 SayAi 后端（pnpm dev）。\n"
    "4. 仅在用户明确要求新增分镜时调用 add_shots_to_project；写入完成后简明汇报新增了哪些分镜。"
)


class ProducerAgent:
    def __init__(self, max_steps: int = 8) -> None:
        self.client = create_client()
        self.model = os.getenv("DEEPSEEK_MODEL", DEFAULT_MODEL).strip() or DEFAULT_MODEL
        self.max_steps = max_steps
        self.messages: list[dict[str, Any]] = [
            {"role": "system", "content": SYSTEM_PROMPT}
        ]

    def run(
        self,
        user_input: str,
        on_tool_call: Callable[[str, str], None] | None = None,
        on_tool_result: Callable[[str, str], None] | None = None,
    ) -> str:
        self.messages.append({"role": "user", "content": user_input})

        # ReAct 核心循环：推理 -> 决定调用工具 -> 执行并回传结果 -> 继续推理，直到得出最终答复
        for _ in range(self.max_steps):
            response = self.client.chat.completions.create(
                model=self.model,
                messages=self.messages,  # type: ignore[arg-type]
                tools=TOOL_DEFINITIONS,  # type: ignore[arg-type]
                tool_choice="auto",
            )
            assistant_msg = response.choices[0].message

            # 没有工具调用时，说明模型已经准备好直接回复用户
            if not assistant_msg.tool_calls:
                reply = assistant_msg.content or ""
                self.messages.append({"role": "assistant", "content": reply})
                return reply

            # 必须先把包含 tool_calls 的 assistant 消息写入历史，后续 tool 消息才能与之配对
            self.messages.append(assistant_msg.model_dump(exclude_none=True))

            for tool_call in assistant_msg.tool_calls:
                fn_name = tool_call.function.name
                fn_args = tool_call.function.arguments
                if on_tool_call:
                    on_tool_call(fn_name, fn_args)

                result_text = execute_tool(fn_name, fn_args)
                if on_tool_result:
                    on_tool_result(fn_name, result_text)

                self.messages.append(
                    {
                        "role": "tool",
                        "tool_call_id": tool_call.id,
                        "content": result_text,
                    }
                )

        return "已达到单轮最大工具调用步数限制，任务提前结束，请缩小范围后重试。"
