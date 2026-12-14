import type { DeliverySpec, ProviderId, ShotMotionMode } from "../types";

export type CostEstimate = {
  amountCny: number;
  label: string;
  tier: "free" | "draft" | "hq";
  tip: string | null;
};

export function estimateShotCost(input: {
  motionMode: ShotMotionMode;
  provider: ProviderId;
  delivery: DeliverySpec;
  durationSec: number;
  shotAttempts: number;
}): CostEstimate {
  if (input.motionMode === "ken_burns") {
    return {
      amountCny: 0,
      label: "¥0.00（本地 2.5D 运镜）",
      tier: "free",
      tip: null,
    };
  }

  const sec = Math.max(1, Math.min(60, Math.round(input.durationSec || 5)));
  const shortSide = Math.min(input.delivery.width, input.delivery.height);
  const isFast480 = shortSide <= 540;
  const isHighRes = shortSide >= 900;

  // 参考单价按各平台公开档位区间估算，仅作预算提醒
  const perSec =
    input.provider === "minimax"
      ? isHighRes
        ? 0.45
        : isFast480
          ? 0.09
          : 0.16
      : input.provider === "happywan"
        ? isHighRes
          ? 0.35
          : isFast480
            ? 0.1
            : 0.18
        : isHighRes
          ? 0.4
          : isFast480
            ? 0.11
            : 0.2;

  const amount = Number((perSec * sec).toFixed(2));
  const resTag =
    input.provider === "minimax"
      ? isHighRes
        ? "2K"
        : isFast480
          ? "480P"
          : "768P"
      : input.provider === "happywan"
        ? isHighRes
          ? "1080P"
          : isFast480
            ? "480P"
            : "720P"
        : isHighRes
          ? "1080p"
          : isFast480
            ? "480p"
            : "720p";

  let tip: string | null = null;
  if (input.shotAttempts >= 3 && isHighRes) {
    tip = "该镜已尝试多次，建议先切 480p 极速试拍或改用首帧 2.5D 运镜节省额度";
  } else if (isHighRes) {
    tip = "当前为高清档位；试拍阶段可在上方参数中切 480p 极速试拍或 720p 快拍省一半以上费用";
  } else if (input.shotAttempts >= 3) {
    tip = "多次重拍时，建议先调整首帧定妆图满意后再生成视频";
  }

  return {
    amountCny: amount,
    label: `约 ¥${amount.toFixed(2)}（${resTag} · ${sec}s 估算）`,
    tier: isHighRes ? "hq" : "draft",
    tip,
  };
}
