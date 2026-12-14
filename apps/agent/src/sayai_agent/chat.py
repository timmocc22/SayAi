import argparse
import sys

from sayai_agent.agent import ProducerAgent


def _print_tool_call(name: str, args: str) -> None:
    print(f"  [调用工具] {name}({args})", flush=True)


def _print_tool_result(name: str, result: str) -> None:
    preview = result if len(result) <= 240 else f"{result[:240]}..."
    print(f"  [工具返回] {name} -> {preview}", flush=True)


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
        reply = agent.run(args.once, on_tool_call=_print_tool_call, on_tool_result=_print_tool_result)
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
            )
            print(f"\n助理：{reply}")
        except Exception as exc:
            print(f"\n执行失败：{exc}", file=sys.stderr)


if __name__ == "__main__":
    main()
