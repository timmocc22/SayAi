import type { Degradation } from "@sayai/contracts";
import { dataUriFromFile, extractErrorMessage, postAuthedJson, requestJson, scrubSecrets } from "../http.ts";
import type { CreateResult, ProviderAdapter, RemoteView, ResolvedProviderRuntime, ShotPlan } from "../types.ts";

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

// 通用异步视频网关适配器，适用于自建聚合网关或兼容 OpenAI Videos 协议的第三方服务。
export const openaiCompatibleAdapter: ProviderAdapter = {
  id: "custom-gateway",
  label: "自定义视频网关（通用协议）",
  description: "通过标准 Bearer 鉴权与 REST 任务接口接入自建聚合网关或第三方视频模型（如 Kling、Veo、Runway 代理）。",
  keyEnvName: "CUSTOM_VIDEO_API_KEY",
  defaultBaseUrl: null,
  mode: "poll",
  maxPromptLength: 8000,
  capabilities: {
    modalities: ["video"],
    models: [
      { id: "sora-2", label: "Sora 2（网关透传）", durationRange: [4, 20] },
      { id: "veo-3", label: "Veo 3（网关透传）", durationRange: [4, 16] },
      { id: "kling-v2", label: "Kling v2（网关透传）", durationRange: [5, 10] },
    ],
    defaultModel: "veo-3",
    resolutions: ["720p", "1080p"],
    ratios: ["16:9", "9:16", "1:1", "4:3", "3:4"],
    maxReferenceImages: 4,
    supportsNativeExtend: false,
    supportsFirstFrame: true,
    supportsReferenceAndFirstFrameTogether: false,
    supportsAudioGeneration: true,
    supportsWebhook: false,
    supportsCameraFixedParam: false,
    cameraPromptTokens: false,
    requiresWorkspaceOrigin: false,
  },

  resolveOrigin({ baseUrl }) {
    return baseUrl ? baseUrl.replace(/\/+$/, "") : null;
  },

  resolveDurationRange() {
    return [4, 20];
  },

  resolveResolution(height, degradations: Degradation[]) {
    if (height > 1080) {
      degradations.push({
        code: "resolution",
        field: "resolution",
        message: "自定义网关最高请求 1080p，更高的交付规格留给本地 ffmpeg",
      });
    }
    return height >= 900 ? "1080p" : "720p";
  },

  supportsCameraFixed() {
    return false;
  },

  async createTask(runtime: ResolvedProviderRuntime, plan: ShotPlan): Promise<CreateResult> {
    if (!runtime.key || !runtime.origin) {
      return { ok: false, transient: false, message: "自定义视频网关未配置地址或密钥" };
    }
    const body = {
      model: runtime.model,
      prompt: plan.prompt,
      duration: plan.duration,
      ratio: plan.ratio,
      resolution: plan.resolution,
      generate_audio: plan.generateAudio,
      images: plan.images.map((image) => ({
        role: image.role,
        url: dataUriFromFile(image.path),
      })),
    };
    try {
      const posted = await postAuthedJson(`${runtime.origin}/v1/videos`, runtime.key, body);
      if (!posted.ok) return posted;
      const taskId = posted.json?.id || posted.json?.task_id;
      if (!taskId) return { ok: false, transient: false, message: "自定义网关响应里没有任务编号" };
      return { ok: true, taskId: String(taskId) };
    } catch (error: any) {
      return {
        ok: false,
        transient: Boolean(error?.transient),
        message: scrubSecrets(error?.message || "请求失败", [runtime.key]),
      };
    }
  },

  async pollTask(runtime: ResolvedProviderRuntime, taskId: string): Promise<RemoteView> {
    if (!runtime.key || !runtime.origin) return { kind: "failed", message: "自定义视频网关未配置" };
    const url = `${runtime.origin}/v1/videos/${encodeURIComponent(taskId)}`;
    try {
      const result = await requestJson(
        url,
        { method: "GET", headers: { authorization: `Bearer ${runtime.key}` } },
        30_000,
        [runtime.key],
      );
      if (result.status === 429 || result.status >= 500) {
        return { kind: "transient", message: extractErrorMessage(result.json, result.text, result.status, [runtime.key]) };
      }
      if (result.status < 200 || result.status >= 300) {
        return { kind: "failed", message: extractErrorMessage(result.json, result.text, result.status, [runtime.key]) };
      }
      return this.parsePayload(result.json);
    } catch (error: any) {
      return { kind: "transient", message: scrubSecrets(error?.message || "轮询失败", [runtime.key]) };
    }
  },

  parsePayload(body: any): RemoteView {
    const status = text(body?.status).toLowerCase();
    if (!status) return { kind: "ignored" };
    if (status === "queued" || status === "running" || status === "in_progress" || status === "pending") {
      return { kind: "pending" };
    }
    if (status === "succeeded" || status === "completed") {
      const videoUrl = body?.video_url || body?.url || body?.output?.video_url;
      if (!videoUrl) return { kind: "failed", message: "自定义网关返回成功但没有视频地址" };
      return {
        kind: "succeeded",
        videoUrl: String(videoUrl),
        lastFrameUrl: body?.last_frame_url ? String(body.last_frame_url) : null,
      };
    }
    const message = body?.error?.message || body?.message || status;
    return { kind: "failed", message: `自定义网关：${message}` };
  },

  extractTaskId(body: any): string | null {
    return text(body?.id || body?.task_id) || null;
  },
};
