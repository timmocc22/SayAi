import argparse
import sys

from sayai_agent.agents.planner import plan_storyboard


def main() -> None:
    parser = argparse.ArgumentParser(description="SayAi 分镜策划助手（DeepSeek 结构化输出示例）")
    parser.add_argument("idea", help="一句视频创意描述")
    parser.add_argument("--shots", type=int, default=4, help="期望的分镜数量（2 到 8）")
    parser.add_argument("--json", action="store_true", help="直接以原始 JSON 格式输出")
    args = parser.parse_args()

    try:
        plan = plan_storyboard(idea=args.idea, shot_count=args.shots)
    except Exception as exc:
        print(f"执行失败：{exc}", file=sys.stderr)
        sys.exit(1)

    if args.json:
        print(plan.model_dump_json(indent=2))
        return

    print(f"项目标题：{plan.name}")
    print(f"导播稿：{plan.directorScript}")
    if plan.voiceoverScript:
        print(f"口播稿：{plan.voiceoverScript}")

    print("\n场景设定：")
    for scene in plan.scenes:
        print(
            f"  - [{scene.id}] {scene.name}（{scene.timeOfDay} / {scene.lighting}）：{scene.description}"
        )

    print("\n分镜列表：")
    for idx, shot in enumerate(plan.shots, start=1):
        cam = shot.camera
        print(
            f"  {idx}. {shot.title}（{shot.durationSec}s | 场景 {shot.sceneId} | 运镜 {cam.move}/{cam.speed}/{cam.amplitude}）"
        )
        print(f"     画面提示词：{shot.prompt}")
        if shot.note:
            print(f"     导演备注：{shot.note}")


if __name__ == "__main__":
    main()
