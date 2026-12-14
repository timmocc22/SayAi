import os
from typing import Any, Callable

from sayai_agent.planner import DEFAULT_MODEL, create_client
from sayai_agent.tools import TOOL_DEFINITIONS, execute_tool

SYSTEM_PROMPT = (
    "你是 SayAi 本地视频工作室的制片助理。"
    "你可以通过工具查询工作区里的项目、分镜、素材库和视频供应商状态，"
    "也可以根据创意策划分镜方案、创建新项目，并在用户明确要求时向项目批量写入分镜。\n\n"
    "工作原则：\n"
    "1. 回答与现有项目、素材或供应商状态相关的问题前，先调用对应工具核实数据，不要编造信息。\n"
    "2. 如果用户只提到已有项目名称，先调用 list_projects 找到对应 project_id，再查询详情或写入分镜。\n"
    "3. 如果工具返回后端未连接错误，直接告知用户需要启动 SayAi 后端（pnpm dev）。\n"
    "4. 区分“只策划”和“策划并落库”：\n"
    "   - 如果用户只是想先看分镜创意方案（未要求新建项目或保存），仅调用 plan_storyboard 展示策划结果，不要擅自调用 create_project 或 add_shots_to_project。\n"
    "   - 如果用户给出创意并明确要求新建项目/生成分镜并写入，请按顺序自主串联完成：\n"
    "     (1) 调用 plan_storyboard 策划分镜方案；\n"
    "     (2) 调用 create_project 创建新项目（优先使用用户指定的项目名，未指定则使用策划结果中的 name）；\n"
    "     (3) 调用 add_shots_to_project，将策划结果中的每个分镜（title、prompt、durationSec）批量写入新建项目的 project_id。\n"
    "5. 写操作（create_project、add_shots_to_project）仅在用户明确要求时调用；全部完成后，简明汇报新项目名称、project_id 以及已写入的分镜列表。"
)

class ProducerAgent:
    def __init__(self, max_steps: int = 8) -> None:
        self.client = create_client()
        self.model = os.getenv("DEEPSEEK_MODEL", DEFAULT_MODEL).strip() or DEFAULT_MODEL
        self.max_steps = max_steps
        self.messages: list[dict[str, Any]] = [
            {"role": "system", "content": SYSTEM_PROMPT}
        ]

    # 对，**你的理解完全准确**！这段代码就是最经典的 Agent **ReAct 循环（Tool Calling 循环）**。

    # 可以按下面这 4 步来细化理解整个过程：

    # 1. **带着上下文和工具清单问 AI**
    #    `self.client.chat.completions.create(...)` 把历史对话 `self.messages` 和你能提供的工具说明书 `TOOL_DEFINITIONS` 一起发给模型。`tool_choice="auto"` 的意思是：让 AI 自己决定是**直接回答**，还是**先调工具**。

    # 2. **检查 AI 是“直接答复”还是“请求调工具”**
    #    - **`if not assistant_msg.tool_calls:`** → AI 觉得信息足够，不需要调工具了。直接把 `assistant_msg.content` 记入对话历史并 `return`，这一轮任务结束。
    #    - **有 `tool_calls`** → 进入工具调用流程。*(注意一个小细节：AI 自己不能执行代码，它只是在回复里给出“我要调哪个函数 + 传什么参数”的指令。)*

    # 3. **在你本地真正执行工具，并把结果塞回历史**
    #    - 先把带 `tool_calls` 的 `assistant` 消息放进 `self.messages`（接口协议要求，后面工具结果必须通过 `tool_call_id` 和它一一对应）。
    #    - 遍历 `assistant_msg.tool_calls`（AI 一次可能同时要求调多个工具），用 `execute_tool(fn_name, fn_args)` 在你本地跑出结果。
    #    - 把每个结果包装成 `role: "tool"` 追加到 `self.messages` 里。*(顺便通过 `on_tool_call` / `on_tool_result` 回调通知外部打印日志或更新界面。)*

    # 4. **循环再问 AI，直到结束**
    #    回到 `for _ in range(self.max_steps):` 的下一轮，**带着刚才工具查到的结果**再次调用 `completions.create` 问 AI。AI 看到结果后，可能继续调下一个工具，也可能整理出最终答案直接回复。
    #    外层的 `max_steps` 则是防死循环的保险丝，超过最大步数就强制中止。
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
