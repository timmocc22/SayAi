import { CAMERA_MOVES, type CameraPath, type Degradation, type ProviderId } from "@sayai/contracts";
import { defaultRegistry, type ProviderRegistry } from "./registry.ts";
import type { PlanInput, PlannedImage, RefImage, ShotPlan } from "./types.ts";

const SPEED: Record<string, string> = { slow: "缓慢", medium: "中速", fast: "较快" };
const AMP: Record<string, string> = { small: "小幅度", medium: "中等幅度", large: "大幅度" };
const MAX_INLINE_BYTES = 6 * 1024 * 1024;

export function nearestRatio(width: number, height: number): string {
  if (!(width > 0) || !(height > 0)) return "16:9";
  const ratio = width / height;
  const options: [string, number][] = [
    ["21:9", 21 / 9],
    ["16:9", 16 / 9],
    ["4:3", 4 / 3],
    ["1:1", 1],
    ["3:4", 3 / 4],
    ["9:16", 9 / 16],
  ];
  let best = options[1][0];
  let score = Number.POSITIVE_INFINITY;
  for (const [label, value] of options) {
    const distance = Math.abs(Math.log(ratio) - Math.log(value));
    if (distance < score) {
      score = distance;
      best = label;
    }
  }
  return best;
}

export function decideContinuation(
  input: {
    provider: ProviderId;
    remoteVideoUrl: string | null;
    hasLocalVideo: boolean;
    ffmpeg: boolean;
  },
  registry: ProviderRegistry = defaultRegistry,
): { mode: "native"; remoteVideoUrl: string; reason: string } | { mode: "tail_frame"; reason: string } | { mode: "blocked"; reason: string } {
  const adapter = registry.get(input.provider);
  const native = Boolean(adapter?.capabilities.supportsNativeExtend);
  if (native && input.remoteVideoUrl && /^https?:\/\//i.test(input.remoteVideoUrl)) {
    return {
      mode: "native",
      remoteVideoUrl: input.remoteVideoUrl,
      reason: adapter?.nativeExtendReason || `${adapter?.label || input.provider} 使用原生视频延长接口从上一段结尾继续`,
    };
  }
  if (!input.hasLocalVideo) {
    return { mode: "blocked", reason: "上一段还没有本地成片，不能续作" };
  }
  if (!input.ffmpeg) {
    return {
      mode: "blocked",
      reason: native
        ? "没有可拉取的上一段视频地址，且未找到 ffmpeg，无法抽取尾帧"
        : `${adapter?.label || input.provider} 没有视频延长接口，且未找到 ffmpeg，无法抽取尾帧`,
    };
  }
  return {
    mode: "tail_frame",
    reason: native
      ? "没有可拉取的上一段视频地址，已用 ffmpeg 抽取尾帧，作为下一镜的首帧"
      : `${adapter?.label || input.provider} 没有视频延长接口，已用 ffmpeg 抽取上一段尾帧，作为下一镜的首帧`,
  };
}

function clip(text: string, max: number, field: string, label: string, degradations: Degradation[]): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  degradations.push({ code: "text_clipped", field, message: `${label}过长，写入提示词时保留前 ${max} 字` });
  return trimmed.slice(0, max);
}

function cameraSentence(camera: CameraPath, includeMinimaxToken: boolean): string {
  const known = CAMERA_MOVES.find((item) => item.id === camera.move);
  const base = known?.sentence || camera.move;
  const token = includeMinimaxToken && known?.minimax ? ` ${known.minimax}` : "";
  return `${SPEED[camera.speed] || ""}${AMP[camera.amplitude] || ""}${base}${token}`.trim();
}

export function compileShotPlan(input: PlanInput, registry: ProviderRegistry = defaultRegistry): ShotPlan {
  const adapter = registry.require(input.provider);
  const degradations: Degradation[] = [];
  const parts: string[] = [];

  if (input.freePrompt.trim()) parts.push(input.freePrompt.trim());
  if (input.shotPrompt.trim()) parts.push(input.shotPrompt.trim());
  if (input.shotNote.trim()) parts.push(`分镜说明：${input.shotNote.trim()}`);

  const director = clip(input.directorScript, 2000, "director", "导播稿", degradations);
  if (director) parts.push(`导播：${director}`);

  const voice = clip(input.voiceoverScript, 800, "voiceover", "口播稿", degradations);
  if (voice) parts.push(`口播：${voice}`);

  if (input.sceneText) {
    parts.push(`场景：${input.sceneText}`);
    degradations.push({
      code: "scene_to_prompt",
      field: "scene",
      message: "供应商没有场景或道具字段，已写入提示词",
    });
  }

  if (input.styleText) {
    parts.push(`风格：${input.styleText}`);
    degradations.push({ code: "style_to_prompt", field: "style", message: "供应商没有风格模板字段，已写入提示词" });
  }

  let cameraFixed: boolean | null = null;
  if (input.camera) {
    const sentence = cameraSentence(input.camera, adapter.capabilities.cameraPromptTokens);
    parts.push(`运镜：${sentence}`);
    if (adapter.supportsCameraFixed(input.model) && input.camera.move === "static") {
      cameraFixed = true;
      degradations.push({
        code: "camera_fixed",
        field: "camera",
        message: "固定镜头已传 camera_fixed=true",
      });
    } else if (!CAMERA_MOVES.some((item) => item.id === input.camera?.move)) {
      degradations.push({ code: "camera_unknown", field: "camera", message: "未识别的运镜已原文写入提示词" });
    } else {
      degradations.push({
        code: "camera_to_prompt",
        field: "camera",
        message: "供应商没有这条运镜路径的独立参数，已写入提示词",
      });
    }
  }

  let duration = Math.round(input.durationSec);
  if (!Number.isFinite(duration)) duration = 5;
  const [minDur, maxDur] = adapter.resolveDurationRange(input.model);
  if (duration < minDur || duration > maxDur) {
    const clamped = Math.min(maxDur, Math.max(minDur, duration));
    degradations.push({
      code: "duration_clamped",
      field: "duration",
      message: `时长 ${duration} 秒不在该供应商的 ${minDur}–${maxDur} 秒内，已改为 ${clamped}`,
    });
    duration = clamped;
  }

  // 按短边判定分辨率档位，确保竖屏 480p/720p 不会按长边误升为高分辨率
  const shortSide = Math.min(input.delivery.width, input.delivery.height);
  const resolution = adapter.resolveResolution(shortSide, degradations);
  let ratio = nearestRatio(input.delivery.width, input.delivery.height);
  const images: PlannedImage[] = [];
  const folded: RefImage[] = [];
  const continuation = input.continuation;

  if (continuation?.mode === "native") {
    ratio = "adaptive";
    degradations.push({
      code: "ratio_adaptive",
      field: "ratio",
      message: "视频延长要求画幅 adaptive，未使用交付画幅",
    });
    folded.push(...input.refs);
    if (input.refs.length) {
      degradations.push({
        code: "ref_folded",
        field: "reference",
        message: "视频延长不能同时带参考图，参考图已改为提示词",
      });
    }
    parts.unshift(adapter.nativeExtendPromptPrefix || "延长参考视频，从结尾继续，保持角色、场景和光线连续。");
  } else if (continuation?.mode === "tail_frame") {
    ratio = "adaptive";
    degradations.push({
      code: "ratio_adaptive",
      field: "ratio",
      message: "首帧续作的画幅由供应商按首帧决定（adaptive），未使用交付画幅",
    });
    if (!continuation.tailFramePath) {
      return blockedPlan(input, degradations, "尾帧文件没有生成");
    }
    images.push({ role: "first_frame", path: continuation.tailFramePath, label: "上一段尾帧" });
    if (!adapter.capabilities.supportsReferenceAndFirstFrameTogether) {
      folded.push(...input.refs);
      if (input.refs.length) {
        degradations.push({
          code: "ref_folded",
          field: "reference",
          message: "首帧和参考图不能同时传，参考图已改为提示词",
        });
      }
    }
    if (adapter.capabilities.supportsNativeExtend) {
      degradations.push({ code: "continuation_fallback", field: "continuation", message: continuation.reason });
    }
    parts.unshift("从给定的首帧接着拍，画面与上一段的结尾相接。");
  } else if (input.keyframePath && adapter.capabilities.supportsFirstFrame) {
    images.push({ role: "first_frame", path: input.keyframePath, label: "分镜首帧定妆图" });
    if (!adapter.capabilities.supportsReferenceAndFirstFrameTogether) {
      folded.push(...input.refs);
      if (input.refs.length) {
        degradations.push({
          code: "ref_folded",
          field: "reference",
          message: "已使用首帧定妆图驱动图生视频，该供应商不支持首帧与参考图混传，其余资产说明已写入提示词",
        });
      }
    }
    parts.unshift("严格以给定的首帧画面为起点展开动态镜头，保持人物造型、服装与画风高度一致。");
  } else {
    const cap = adapter.capabilities.maxReferenceImages;
    const usable: RefImage[] = [];
    for (const ref of input.refs) {
      if (ref.bytes < 0) {
        degradations.push({ code: "ref_missing", field: "reference", message: `参考图不在本地：${ref.label}` });
        folded.push(ref);
      } else if (ref.bytes > MAX_INLINE_BYTES) {
        degradations.push({
          code: "ref_too_large",
          field: "reference",
          message: `参考图超过 6MB，未附上，已把说明写入提示词：${ref.label}`,
        });
        folded.push(ref);
      } else {
        usable.push(ref);
      }
    }
    const kept = usable.slice(0, cap);
    if (usable.length > cap) {
      folded.push(...usable.slice(cap));
      degradations.push({
        code: "ref_truncated",
        field: "reference",
        message: `参考图超过 ${cap} 张，多出的已改为文字`,
      });
    }
    for (const ref of kept) {
      images.push({ role: "reference_image", path: ref.path, label: ref.label });
    }
  }

  if (folded.length) {
    parts.push(
      `参考素材：${folded.map((ref) => (ref.description ? `${ref.label}，${ref.description}` : ref.label)).join("；")}`,
    );
  }
  if (images.some((image) => image.role === "reference_image")) {
    const line = images
      .filter((image) => image.role === "reference_image")
      .map((image, index) => `Image ${index + 1}（${image.label}）`)
      .join("，");
    parts.push(`请按这些参考图保持造型：${line}`);
  }

  if (input.transport === "poll" && adapter.capabilities.supportsWebhook) {
    degradations.push({
      code: "poll_instead_of_callback",
      field: "callback",
      message: `未配置可从公网访问的 SAYAI_PUBLIC_BASE，${adapter.label} 支持回调，这次改为轮询`,
    });
  }

  let prompt = parts.filter(Boolean).join("\n");
  if (!prompt.trim()) {
    prompt = "一段连贯的电影画面";
    degradations.push({
      code: "empty_prompt",
      field: "prompt",
      message: "提示词是空的，已补了一句最短说明，否则供应商会直接拒绝",
    });
  }
  if (prompt.length > adapter.maxPromptLength) {
    prompt = prompt.slice(0, adapter.maxPromptLength);
    degradations.push({
      code: "prompt_clipped",
      field: "prompt",
      message: `提示词超过 ${adapter.maxPromptLength} 字，已截断`,
    });
  }

  const referenceTaskType: ShotPlan["referenceTaskType"] =
    continuation?.mode === "native" ? "extend" : images.some((image) => image.role === "reference_image") ? "reference" : "auto";

  return {
    prompt,
    duration,
    ratio,
    resolution,
    generateAudio: !input.hasVoiceAudio,
    cameraFixed,
    continuationMode: continuation?.mode ?? "none",
    continuationReason: continuation?.reason ?? null,
    remoteVideoUrl: continuation?.mode === "native" ? continuation.remoteVideoUrl || null : null,
    images,
    referenceTaskType,
    degradations,
    blocking: null,
  };
}

function blockedPlan(input: PlanInput, degradations: Degradation[], blocking: string): ShotPlan {
  return {
    prompt: input.shotPrompt || "",
    duration: 5,
    ratio: "16:9",
    resolution: "720p",
    generateAudio: false,
    cameraFixed: null,
    continuationMode: "tail_frame",
    continuationReason: blocking,
    remoteVideoUrl: null,
    images: [],
    referenceTaskType: "auto",
    degradations,
    blocking,
  };
}

export function sceneLine(scene: {
  name?: string;
  timeOfDay?: string;
  lighting?: string;
  description?: string;
} | null): string | null {
  if (!scene) return null;
  const text = [scene.name, scene.timeOfDay, scene.lighting, scene.description]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join("，");
  return text || null;
}
