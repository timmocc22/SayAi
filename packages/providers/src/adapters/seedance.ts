import type { Degradation } from "@sayai/contracts";
import { dataUriFromFile, extractErrorMessage, postAuthedJson, requestJson, scrubSecrets } from "../http.ts";
import type { CreateResult, ProviderAdapter, RemoteView, ResolvedProviderRuntime, ShotPlan } from "../types.ts";

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export const seedanceAdapter: ProviderAdapter = {
  id: "seedance",
  label: "Seedance（火山方舟）",
  description: "字节跳动火山方舟视频生成模型，支持参考图、首帧、原生视频延长与 Webhook 回调。",
  keyEnvName: "SEEDANCE_API_KEY",
  defaultBaseUrl: "https://ark.cn-beijing.volces.com/api/v3",
  mode: "webhook",
  maxPromptLength: 8000,
  nativeExtendPromptPrefix: "延长参考视频，从结尾继续，保持角色、场景和光线连续。",
  nativeExtendReason: "Seedance 使用参考视频做延长，从上一段结尾继续",
  capabilities: {
    modalities: ["video"],
    models: [
      { id: "doubao-seedance-2-0-260128", label: "Seedance 2.0", durationRange: [4, 15] },
      { id: "doubao-seedance-1-0-pro-250528", label: "Seedance 1.0 Pro", durationRange: [2, 12] },
    ],
    defaultModel: "doubao-seedance-2-0-260128",
    resolutions: ["480p", "720p", "1080p"],
    ratios: ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
    maxReferenceImages: 9,
    supportsNativeExtend: true,
    supportsFirstFrame: true,
    supportsReferenceAndFirstFrameTogether: false,
    supportsAudioGeneration: true,
    supportsWebhook: true,
    supportsCameraFixedParam: true,
    cameraPromptTokens: false,
    requiresWorkspaceOrigin: false,
  },

  resolveOrigin({ baseUrl }) {
    return (baseUrl || this.defaultBaseUrl || "").replace(/\/+$/, "") || null;
  },

  resolveDurationRange(model) {
    if (/1[.-]0-pro/i.test(model)) return [2, 12];
    return [4, 15];
  },

  resolveResolution(height, degradations: Degradation[]) {
    if (height > 1080) {
      degradations.push({
        code: "resolution",
        field: "resolution",
        message: "Seedance 这次只请求 1080p，更高的交付规格留给本地 ffmpeg",
      });
    }
    if (height >= 900) return "1080p";
    if (height >= 600) return "720p";
    return "480p";
  },

  supportsCameraFixed(model) {
    return /seedance-1[.-]0-pro/i.test(model);
  },

  async createTask(runtime: ResolvedProviderRuntime, plan: ShotPlan, callbackUrl: string | null): Promise<CreateResult> {
    if (!runtime.key || !runtime.origin) {
      return { ok: false, transient: false, message: "供应商未配置" };
    }
    const content: Record<string, unknown>[] = [{ type: "text", text: plan.prompt }];
    for (const image of plan.images) {
      content.push({
        type: "image_url",
        image_url: { url: dataUriFromFile(image.path) },
        role: image.role,
      });
    }
    if (plan.remoteVideoUrl) {
      content.push({ type: "video_url", video_url: { url: plan.remoteVideoUrl }, role: "reference_video" });
    }
    const body: Record<string, unknown> = {
      model: runtime.model,
      content,
      duration: plan.duration,
      ratio: plan.ratio,
      resolution: plan.resolution,
      generate_audio: plan.generateAudio,
      watermark: false,
      return_last_frame: true,
    };
    if (plan.cameraFixed !== null) body.camera_fixed = plan.cameraFixed;
    if (callbackUrl) body.callback_url = callbackUrl;

    try {
      const posted = await postAuthedJson(`${runtime.origin}/contents/generations/tasks`, runtime.key, body);
      if (!posted.ok) return posted;
      const taskId = posted.json?.id;
      if (!taskId) return { ok: false, transient: false, message: "Seedance 响应里没有任务编号" };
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
    if (!runtime.key || !runtime.origin) return { kind: "failed", message: "供应商未配置" };
    const url = `${runtime.origin}/contents/generations/tasks/${encodeURIComponent(taskId)}`;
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
    if (status === "queued" || status === "running") return { kind: "pending" };
    if (status === "succeeded") {
      const videoUrl = body?.content?.video_url;
      if (!videoUrl) return { kind: "failed", message: "Seedance 返回成功但没有 video_url" };
      return {
        kind: "succeeded",
        videoUrl: String(videoUrl),
        lastFrameUrl: body?.content?.last_frame_url ? String(body.content.last_frame_url) : null,
      };
    }
    const message = body?.error?.message || body?.error || status;
    return { kind: "failed", message: `Seedance：${typeof message === "string" ? message : JSON.stringify(message)}` };
  },

  extractTaskId(body: any): string | null {
    return text(body?.id) || null;
  },
};
