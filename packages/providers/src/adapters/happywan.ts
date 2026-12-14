import type { Degradation } from "@sayai/contracts";
import { dataUriFromFile, extractErrorMessage, postAuthedJson, requestJson, scrubSecrets } from "../http.ts";
import type { CreateResult, ProviderAdapter, RemoteView, ResolvedProviderRuntime, ShotPlan } from "../types.ts";

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function happywanOrigin(input: {
  baseUrl: string | null;
  workspaceId: string | null;
  region: string;
}): string | null {
  if (input.baseUrl) return input.baseUrl.replace(/\/+$/, "");
  if (input.workspaceId) {
    return `https://${input.workspaceId}.${input.region}.maas.aliyuncs.com`;
  }
  return null;
}

export const happywanAdapter: ProviderAdapter = {
  id: "happywan",
  label: "HappyWan（阿里云百炼）",
  description: "阿里云百炼 Model Studio 视频生成模型，支持最高 45 秒长镜头与多达 50 张参考图。",
  keyEnvName: "HAPPYWAN_API_KEY",
  defaultBaseUrl: null,
  defaultRegion: "ap-southeast-1",
  mode: "poll",
  maxPromptLength: 25000,
  nativeExtendPromptPrefix: "Extend Video 1 after its end. 从上一段视频的结尾继续，不要从头再讲。",
  nativeExtendReason: "HappyWan 使用 reference_task_type=extend 延长上一段视频",
  capabilities: {
    modalities: ["video"],
    models: [
      { id: "happywan", label: "HappyWan 标准版", durationRange: [2, 45] },
      { id: "happywan-prime", label: "HappyWan Prime（高速）", durationRange: [2, 45] },
    ],
    defaultModel: "happywan",
    resolutions: ["480P", "720P", "1080P"],
    ratios: ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
    maxReferenceImages: 50,
    supportsNativeExtend: true,
    supportsFirstFrame: true,
    supportsReferenceAndFirstFrameTogether: false,
    supportsAudioGeneration: true,
    supportsWebhook: false,
    supportsCameraFixedParam: false,
    cameraPromptTokens: false,
    requiresWorkspaceOrigin: true,
  },

  resolveOrigin({ baseUrl, workspaceId, region }) {
    return happywanOrigin({ baseUrl, workspaceId, region: region || this.defaultRegion || "ap-southeast-1" });
  },

  resolveDurationRange() {
    return [2, 45];
  },

  resolveResolution(height, degradations: Degradation[]) {
    if (height > 1080) {
      degradations.push({
        code: "resolution",
        field: "resolution",
        message: "HappyWan 最高请求 1080P，更高的交付规格留给本地 ffmpeg",
      });
    }
    if (height >= 900) return "1080P";
    if (height >= 600) return "720P";
    return "480P";
  },

  supportsCameraFixed() {
    return false;
  },

  async createTask(runtime: ResolvedProviderRuntime, plan: ShotPlan): Promise<CreateResult> {
    if (!runtime.key || !runtime.origin) {
      return { ok: false, transient: false, message: "供应商未配置" };
    }
    const media: { type: string; url: string }[] = plan.images.map((image) => ({
      type: image.role,
      url: dataUriFromFile(image.path),
    }));
    if (plan.remoteVideoUrl) {
      media.push({ type: "reference_video", url: plan.remoteVideoUrl });
    }
    const input: Record<string, unknown> = { prompt: plan.prompt };
    if (media.length) input.media = media;
    const body = {
      model: runtime.model,
      input,
      parameters: {
        reference_task_type: plan.referenceTaskType,
        resolution: plan.resolution,
        ratio: plan.ratio,
        duration: plan.duration,
        audio: plan.generateAudio,
        watermark: false,
        return_last_frame: true,
      },
    };

    try {
      const posted = await postAuthedJson(
        `${runtime.origin}/api/v1/services/aigc/video-generation/video-synthesis`,
        runtime.key,
        body,
        { "X-DashScope-Async": "enable" },
      );
      if (!posted.ok) return posted;
      if (posted.json?.code && !posted.json?.output?.task_id) {
        return { ok: false, transient: false, message: scrubSecrets(posted.json.message || posted.json.code, [runtime.key]) };
      }
      const taskId = posted.json?.output?.task_id;
      if (!taskId) return { ok: false, transient: false, message: "HappyWan 响应里没有 task_id" };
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
    const url = `${runtime.origin}/api/v1/tasks/${encodeURIComponent(taskId)}`;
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
    if (body?.code && !body?.output) {
      return { kind: "failed", message: `HappyWan：${body.message || body.code}` };
    }
    const output = body?.output ?? body;
    const status = text(output?.task_status).toUpperCase();
    if (!status) return { kind: "ignored" };
    if (status === "PENDING" || status === "RUNNING") return { kind: "pending" };
    if (status === "SUCCEEDED") {
      const videoUrl = output?.video_url;
      if (!videoUrl) return { kind: "failed", message: "HappyWan 返回成功但没有 video_url" };
      return {
        kind: "succeeded",
        videoUrl: String(videoUrl),
        lastFrameUrl: output?.last_frame_url ? String(output.last_frame_url) : null,
      };
    }
    const message = output?.message || status;
    return { kind: "failed", message: `HappyWan：${message}` };
  },

  extractTaskId(body: any): string | null {
    return text(body?.output?.task_id || body?.task_id) || null;
  },
};
