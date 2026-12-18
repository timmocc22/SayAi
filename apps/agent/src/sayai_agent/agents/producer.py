import json
import uuid
from typing import Any, Callable

from pydantic import ValidationError

from sayai_agent.clients.llm import create_llm_client
from sayai_agent.config import get_deepseek_model
from sayai_agent.storage import CheckpointStore
from sayai_agent.tools import (
    TOOL_DEFINITIONS,
    ToolRiskLevel,
    execute_tool,
    get_risk_level_label,
    get_tool_risk_level,
    request_tool_confirmation,
    requires_confirmation,
    resolve_tool_confirmation,
    serialize_tool_result,
    validate_tool_args,
)

SYSTEM_PROMPT = (
    "你是 SayAi 本地视频工作室的制片助理。"
    "你可以通过工具查询工作区里的项目、分镜、素材库和视频供应商状态，"
    "也可以根据创意策划分镜方案、创建新项目、保存导播稿与场景草稿、"
    "向项目批量写入包含运镜与备注的分镜，以及在用户明确要求时发起视频生成任务。\n\n"
    "工作原则：\n"
    "1. 回答与现有项目、素材或供应商状态相关的问题前，先调用对应工具核实数据，不要编造信息。\n"
    "2. 如果用户只提到已有项目名称，先调用 list_projects 找到对应 project_id，再查询详情或写入数据。\n"
    "3. 如果工具返回后端未连接错误，直接告知用户需要启动 SayAi 后端（pnpm dev）。\n"
    "4. 区分“只策划”和“策划并落库”：\n"
    "   - 如果用户只是想先看分镜创意方案（未要求新建项目或保存），仅调用 plan_storyboard 展示策划结果，不要擅自调用写操作。\n"
    "   - 如果用户给出创意并明确要求新建项目/生成分镜并写入，请按顺序自主串联完成：\n"
    "     (1) 调用 plan_storyboard 策划分镜方案；\n"
    "     (2) 调用 create_project 创建新项目（优先使用用户指定的项目名，未指定则使用策划结果中的 name）；\n"
    "     (3) 调用 save_project_draft 保存导播稿（directorScript）、口播稿（voiceoverScript）和场景定义（scenes）；\n"
    "     (4) 调用 add_shots_to_project，将策划结果中的每个分镜（title、prompt、durationSec、note、sceneId、camera）批量写入新建项目的 project_id。\n"
    "5. 本地写操作（create_project、save_project_draft、add_shots_to_project）与外部计费操作（generate_shot_video）仅在用户明确要求时调用；"
    "如果用户在确认环节拒绝了某次工具调用，请尊重用户决定并说明后续可选方案。"
)


def _default_terminal_confirm(
    tool_name: str,
    risk_level: ToolRiskLevel,
    validated_args: dict[str, Any],
) -> bool:
    """命令行默认的人工确认交互：展示风险等级与参数预览，等待用户输入确认。"""
    risk_label = get_risk_level_label(risk_level)
    preview = json.dumps(validated_args, ensure_ascii=False, indent=2)
    print(f"\n  [人工确认] 即将执行【{risk_label}】工具：{tool_name}", flush=True)
    if risk_level == ToolRiskLevel.EXTERNAL_BILLING:
        print("  [费用提示] 该操作会调用外部视频生成服务并可能产生实际费用。", flush=True)
    print("  [参数预览]", flush=True)
    for line in preview.splitlines():
        print(f"    {line}", flush=True)
    try:
        answer = input("  是否允许执行？输入 y/yes 确认，其他键取消 [y/N]：").strip().lower()
    except (EOFError, KeyboardInterrupt):
        print("\n  已取消执行。", flush=True)
        return False
    return answer in {"y", "yes"}


class ProducerAgent:
    """SayAi 制片助理 Agent，维护单个会话的上下文历史并驱动 ReAct 工具调用循环。"""

    def __init__(
        self,
        max_steps: int = 8,
        session_id: str | None = None,
        store: CheckpointStore | None = None,
    ) -> None:
        self.client = create_llm_client()
        self.model = get_deepseek_model()
        # 单轮对话中允许模型连续发起工具调用的最大步数，用于防止死循环
        self.max_steps = max_steps
        self.session_id = (session_id or "").strip() or str(uuid.uuid4())
        self.store = store
        self.current_turn = 0
        self.messages: list[dict[str, Any]] = [
            {"role": "system", "content": SYSTEM_PROMPT}
        ]
        if self.store is not None:
            self.store.ensure_session(self.session_id, self.model, SYSTEM_PROMPT)
            self._reload_from_store()

    def _reload_from_store(self) -> None:
        """从检查点存储重新同步内存消息列表与当前轮次，保持状态一致。"""
        if self.store is None:
            return
        loaded = self.store.load_messages(self.session_id)
        if loaded and loaded[0].get("role") == "system":
            # 恢复历史会话时同步最新的系统提示词，确保新工具规则即时生效
            loaded[0] = {"role": "system", "content": SYSTEM_PROMPT}
            self.messages = loaded
        else:
            self.messages = [{"role": "system", "content": SYSTEM_PROMPT}, *loaded]
        self.current_turn = self.store.get_current_turn_index(self.session_id)

    def _record_message(self, message: dict[str, Any]) -> None:
        """统一记录消息到内存列表，并在启用检查点存储时同步持久化。"""
        self.messages.append(message)
        if self.store is not None:
            self.store.append_message(self.session_id, self.current_turn, message)

    def _begin_turn(self, user_input: str) -> None:
        """开启新一轮对话：递增轮次号并记录用户输入消息。"""
        self.current_turn += 1
        self._record_message({"role": "user", "content": user_input})

    def list_turns(self) -> list[dict[str, Any]]:
        """返回当前会话的有效轮次摘要列表。"""
        if self.store is None:
            return []
        return self.store.list_turns(self.session_id)

    def rollback_to_turn(self, target_turn: int) -> int:
        """回滚到指定轮次结束后的状态，并同步刷新内存上下文。"""
        if self.store is None:
            raise RuntimeError("当前 Agent 未启用持久化存储，无法执行回滚。")
        affected = self.store.rollback_to_turn(self.session_id, target_turn)
        self._reload_from_store()
        return affected

    def run(
        self,
        user_input: str,
        on_tool_call: Callable[[str, str], None] | None = None,
        on_tool_result: Callable[[str, str], None] | None = None,
        on_confirm: Callable[[str, ToolRiskLevel, dict[str, Any]], bool] | None = None,
    ) -> str:
        """面向命令行（sayai-chat）的执行入口，内置高风险工具的中断与人工确认机制。"""
        confirm_handler = on_confirm or _default_terminal_confirm
        self._begin_turn(user_input)

        # ReAct 核心循环：推理 -> 决定调用工具 -> 校验与人工确认 -> 执行并回传结果 -> 继续推理
        for _ in range(self.max_steps):
            response = self.client.chat.completions.create(
                model=self.model,
                messages=self.messages,  # type: ignore[arg-type]
                tools=TOOL_DEFINITIONS,  # type: ignore[arg-type]
                tool_choice="auto",
            )
            assistant_msg = response.choices[0].message

            if not assistant_msg.tool_calls:
                reply = assistant_msg.content or ""
                self._record_message({"role": "assistant", "content": reply})
                return reply

            # 先将包含 tool_calls 的 assistant 消息写入历史，后续 tool 消息才能按 tool_call_id 配对
            self._record_message(assistant_msg.model_dump(exclude_none=True))

            for tool_call in assistant_msg.tool_calls:
                fn_name = tool_call.function.name
                fn_args = tool_call.function.arguments
                if on_tool_call:
                    on_tool_call(fn_name, fn_args)

                if requires_confirmation(fn_name):
                    # 暂停前先执行 Pydantic 校验，参数非法时直接将错误返回模型重试，无需打扰用户
                    try:
                        validated_args = validate_tool_args(fn_name, fn_args)
                    except (ValidationError, Exception):
                        tool_output = execute_tool(fn_name, fn_args, approved=True)
                    else:
                        risk_level = get_tool_risk_level(fn_name) or ToolRiskLevel.LOCAL_WRITE
                        approved = bool(confirm_handler(fn_name, risk_level, validated_args))
                        tool_output = execute_tool(fn_name, validated_args, approved=approved)
                else:
                    tool_output = execute_tool(fn_name, fn_args, approved=True)

                result_text = serialize_tool_result(tool_output)
                if on_tool_result:
                    on_tool_result(fn_name, result_text)

                self._record_message(
                    {
                        "role": "tool",
                        "tool_call_id": tool_call.id,
                        "content": result_text,
                    }
                )

        return "已达到单轮最大工具调用步数限制，任务提前结束，请缩小范围后重试。"

    def _process_tool_calls(
        self,
        session_id: str,
        pending_calls: list[dict[str, Any]],
        tool_events: list[dict[str, Any]],
    ) -> dict[str, Any] | None:
        """按顺序处理一批待执行的工具调用。

        - 若某个工具不需要人工确认，直接执行并将结果写入 self.messages 与 tool_events；
        - 若某个工具需要人工确认，立刻暂停循环并返回确认卡片数据，同时把排在它后面的
          剩余工具切片（pending_calls[index + 1 :]）暂存，待用户确认后再接着处理；
        - 若全部工具均已处理完毕，返回 None，表示外层可以继续发起下一轮模型推理。
        """
        for index, call in enumerate(pending_calls):
            tool_call_id = call["id"]
            fn_name = call["name"]
            fn_args = call["arguments"]

            if requires_confirmation(fn_name):
                # 跳过当前下标 index，截取其后尚未执行的全部工具一并保存，
                # 保证确认恢复后能补齐本轮 assistant 消息中声明的所有 tool_call_id
                confirmation = request_tool_confirmation(
                    session_id=session_id,
                    tool_call_id=tool_call_id,
                    tool_call_name=fn_name,
                    tool_args=fn_args,
                    remaining_tool_calls=pending_calls[index + 1 :],
                )
                if "error" not in confirmation:
                    # 附带本轮在暂停之前已经自动执行过的工具流水，供前端一并展示
                    confirmation["tool_events"] = tool_events
                    return confirmation
                # 工具未注册或参数 JSON 非法等前置错误无需弹窗确认，直接回传给模型自行修正
                tool_output = confirmation
            else:
                tool_output = execute_tool(fn_name, fn_args, approved=True)

            # 记录面向前端展示的工具执行摘要
            tool_events.append(
                {
                    "tool_call_name": fn_name,
                    "tool_output": tool_output,
                }
            )
            # 按协议将工具结果以 role='tool' 写回对话历史，供下一轮模型推理读取
            self._record_message(
                {
                    "role": "tool",
                    "tool_call_id": tool_call_id,
                    "content": serialize_tool_result(tool_output),
                }
            )
        return None

    def run_turn(
        self,
        session_id: str,
        user_input: str | None = None,
        tool_events: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        """面向对话窗口 HTTP 服务的单轮推进入口。

        - 传入 user_input 时，开启一轮新的用户提问；
        - user_input 为 None 时，表示工具确认完成后的续跑，直接基于现有历史继续询问模型。
        返回结构有两种：
        - 普通回复：{"type": "text", "session_id": ..., "content": ..., "tool_events": [...]}
        - 挂起确认：{"type": "tool_confirmation", "confirmation_id": ..., ...}
        """
        events = list(tool_events) if tool_events else []
        if user_input is not None:
            self._begin_turn(user_input)

        for _ in range(self.max_steps):
            response = self.client.chat.completions.create(
                model=self.model,
                messages=self.messages,  # type: ignore[arg-type]
                tools=TOOL_DEFINITIONS,  # type: ignore[arg-type]
                tool_choice="auto",
            )
            assistant_msg = response.choices[0].message

            # 模型未发起工具调用时，记录回复并结束本轮
            if not assistant_msg.tool_calls:
                reply = assistant_msg.content or ""
                self._record_message({"role": "assistant", "content": reply})
                return {
                    "type": "text",
                    "session_id": session_id,
                    "content": reply,
                    "tool_events": events,
                }

            # 先写入包含 tool_calls 的 assistant 消息，再依次处理每个工具调用
            self._record_message(assistant_msg.model_dump(exclude_none=True))

            # 将 SDK 对象转为纯字典列表，便于在需要暂停时直接存入待确认记录
            normalized_calls = [
                {
                    "id": tc.id,
                    "name": tc.function.name,
                    "arguments": tc.function.arguments,
                }
                for tc in assistant_msg.tool_calls
            ]
            paused = self._process_tool_calls(session_id, normalized_calls, events)
            if paused is not None:
                return paused

        return {
            "type": "text",
            "session_id": session_id,
            "content": "已达到单轮最大工具调用步数限制，任务提前结束，请缩小范围后重试。",
            "tool_events": events,
        }

    def resume_after_confirmation(
        self,
        confirmation_id: str,
        approved: bool,
    ) -> dict[str, Any] | None:
        """在用户点击“允许”或“拒绝”后恢复被挂起的对话轮次。

        执行顺序：
        1. 消费待确认记录并拿到本次工具的执行结果（或拒绝/超时结果）；
        2. 将结果写回 self.messages，补齐该 tool_call_id 对应的 tool 消息；
        3. 若上一轮模型同时请求了多个工具，继续处理剩余工具（若其中还有写操作会再次挂起）；
        4. 本轮所有工具处理完毕后，调用 run_turn(user_input=None) 让模型基于最新结果生成回复。
        """
        resolved = resolve_tool_confirmation(confirmation_id, approved)
        if resolved is None:
            return None

        session_id = resolved["session_id"]
        tool_output = resolved["tool_output"]
        events: list[dict[str, Any]] = [
            {
                "tool_call_name": resolved["tool_call_name"],
                "tool_output": tool_output,
            }
        ]
        # 无论同意、拒绝还是超时，均需按原 tool_call_id 写回 tool 消息以维持协议合法
        self._record_message(
            {
                "role": "tool",
                "tool_call_id": resolved["tool_call_id"],
                "content": serialize_tool_result(tool_output),
            }
        )

        # 继续处理同一轮中排在当前工具之后的其余工具调用
        paused = self._process_tool_calls(
            session_id,
            resolved["remaining_tool_calls"],
            events,
        )
        if paused is not None:
            return paused

        # 全部工具结果已写入历史，传入 user_input=None 续跑大模型推理
        return self.run_turn(session_id=session_id, user_input=None, tool_events=events)
