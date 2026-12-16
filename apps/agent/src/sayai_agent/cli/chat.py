import argparse
import json
import sys
from typing import Any

from sayai_agent.agents.producer import ProducerAgent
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


def main() -> None:
    parser = argparse.ArgumentParser(description="SayAi 制片助理（手写 ReAct 工具调用循环示例）")
    parser.add_argument("--once", help="单次提问并退出，不进入交互模式")
    args = parser.parse_args()

    try:
        agent = ProducerAgent()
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
        return

    print("SayAi 制片助理已启动（输入 exit 或 quit 退出）。")
    while True:
        try:
            user_input = input("\n你：").strip()
        except (EOFError, KeyboardInterrupt):
            print("\n已退出。")
            break

        if not user_input:
            continue
        if user_input.lower() in {"exit", "quit"}:
            print("已退出。")
            break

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
