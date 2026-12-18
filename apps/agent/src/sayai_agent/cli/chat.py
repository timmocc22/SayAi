import argparse
import json
import sys
import uuid
from typing import Any

from sayai_agent.agents.producer import ProducerAgent
from sayai_agent.storage import CheckpointStore
from sayai_agent.tools import ToolRiskLevel, get_risk_level_label


def _print_tool_call(name: str, args: str) -> None:
    print(f"  [调用工具] {name}({args})", flush=True)


def _print_tool_result(name: str, result: str) -> None:
    preview = result if len(result) <= 240 else f"{result[:240]}..."
    print(f"  [工具返回] {name} -> {preview}", flush=True)


def _confirm_tool_call(
    name: str,
    risk_level: ToolRiskLevel,
    validated_args: dict[str, Any],
) -> bool:
    risk_label = get_risk_level_label(risk_level)
    preview = json.dumps(validated_args, ensure_ascii=False, indent=2)
    print(f"\n  [等待确认] 风险等级：{risk_label} | 工具：{name}", flush=True)
    if risk_level == ToolRiskLevel.EXTERNAL_BILLING:
        print("  [计费提醒] 该工具会触发外部视频生成服务，可能产生实际费用。", flush=True)
    print("  [参数预览]", flush=True)
    for line in preview.splitlines():
        print(f"    {line}", flush=True)
    try:
        answer = input("  确认执行请输 y/yes，其他键拒绝 [y/N]：").strip().lower()
    except (EOFError, KeyboardInterrupt):
        print("\n  已拒绝本次工具调用。", flush=True)
        return False
    return answer in {"y", "yes"}


def _print_sessions(store: CheckpointStore) -> None:
    sessions = store.list_sessions(limit=20)
    if not sessions:
        print("暂无历史会话。")
        return
    print("历史会话列表（按最近活跃排序）：")
    for item in sessions:
        title = item["title"] or "未命名会话"
        print(
            f"  - {item['session_id']} | 轮次: {item['turn_count']} | {title} | 更新于: {item['updated_at'][:19]}"
        )


def _print_history(agent: ProducerAgent) -> None:
    turns = agent.list_turns()
    if not turns:
        print("当前会话暂无对话轮次。")
        return
    print(f"会话 {agent.session_id} 的有效历史轮次：")
    for turn in turns:
        tools_text = f" | 工具: {', '.join(turn['tools_used'])}" if turn["tools_used"] else ""
        print(f"  [第 {turn['turn_index']} 轮] 你：{turn['user_input']}{tools_text}")
        if turn["assistant_reply"]:
            print(f"           助理：{turn['assistant_reply']}")


def _handle_slash_command(
    raw_input: str,
    agent: ProducerAgent,
    store: CheckpointStore,
) -> bool:
    """处理命令行内置管理指令，返回 True 表示已拦截处理。"""
    if not raw_input.startswith("/"):
        return False

    parts = raw_input.split()
    cmd = parts[0].lower()

    if cmd == "/help":
        print("可用命令：")
        print("  /history            查看当前会话的历史轮次")
        print("  /rollback <轮次>    回滚到指定轮次结束后的状态（0 表示清空对话）")
        print("  /sessions           查看最近的历史会话列表")
        print("  exit / quit         退出命令行（当前会话已自动保存）")
        return True

    if cmd == "/sessions":
        _print_sessions(store)
        return True

    if cmd == "/history":
        _print_history(agent)
        return True

    if cmd == "/rollback":
        if len(parts) != 2 or not parts[1].isdigit():
            print("用法：/rollback <轮次编号>，例如 /rollback 1（输入 0 清空全部轮次）。")
            return True
        target_turn = int(parts[1])
        affected = agent.rollback_to_turn(target_turn)
        print(
            f"已回滚到第 {target_turn} 轮（标记失效 {affected} 条消息），当前轮次：{agent.current_turn}。"
        )
        return True

    print(f"未知命令：{cmd}，输入 /help 查看可用命令。")
    return True


def main() -> None:
    parser = argparse.ArgumentParser(description="SayAi 制片助理（支持 SQLite 检查点持久化与回滚）")
    parser.add_argument("--once", help="单次提问并退出，不进入交互模式")
    parser.add_argument("--session-id", help="指定会话标识，用于恢复已有会话或命名新会话")
    parser.add_argument("--list-sessions", action="store_true", help="列出最近的历史会话并退出")
    args = parser.parse_args()

    store = CheckpointStore()
    if args.list_sessions:
        _print_sessions(store)
        return

    session_id = (args.session_id or "").strip() or f"cli-{uuid.uuid4().hex[:8]}"

    try:
        agent = ProducerAgent(session_id=session_id, store=store)
    except Exception as exc:
        print(f"初始化失败：{exc}", file=sys.stderr)
        sys.exit(1)

    if args.once:
        reply = agent.run(
            args.once,
            on_tool_call=_print_tool_call,
            on_tool_result=_print_tool_result,
            on_confirm=_confirm_tool_call,
        )
        print(f"\n助理：{reply}")
        print(f"\n[会话已保存] session_id={agent.session_id}（下次可通过 --session-id {agent.session_id} 继续）")
        return

    if agent.current_turn > 0:
        print(
            f"SayAi 制片助理已恢复会话 {agent.session_id}（已有 {agent.current_turn} 轮历史，输入 /history 查看，/help 查看命令）。"
        )
    else:
        print(
            f"SayAi 制片助理已启动，新会话 {agent.session_id}（输入 /help 查看命令，exit 或 quit 退出）。"
        )
    while True:
        try:
            user_input = input("\n你：").strip()
        except (EOFError, KeyboardInterrupt):
            print(f"\n已退出。下次可通过 --session-id {agent.session_id} 恢复本次会话。")
            break

        if not user_input:
            continue
        if user_input.lower() in {"exit", "quit"}:
            print(f"已退出。下次可通过 --session-id {agent.session_id} 恢复本次会话。")
            break
        if _handle_slash_command(user_input, agent, store):
            continue

        try:
            reply = agent.run(
                user_input,
                on_tool_call=_print_tool_call,
                on_tool_result=_print_tool_result,
                on_confirm=_confirm_tool_call,
            )
            print(f"\n助理：{reply}")
        except Exception as exc:
            print(f"\n执行失败：{exc}", file=sys.stderr)


if __name__ == "__main__":
    main()
