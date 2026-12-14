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
      label: "¥0.00 · 2.5D",
      tier: "free",
      tip: null,
    };
  }

  const sec = Math.max(1, Math.min(60, Math.round(input.durationSec || 5)));
  const shortSide = Math.min(input.delivery.width, input.delivery.height);
  const isFast480 = shortSide <= 540;
  const isHighRes = shortSide >= 900;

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

  return {
    amountCny: amount,
    label: `≈ ¥${amount.toFixed(2)} · ${resTag} · ${sec}s`,
    tier: isHighRes ? "hq" : "draft",
    tip: null,
  };
}
