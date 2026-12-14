import type { Degradation } from "@sayai/contracts";
import { dataUriFromFile, extractErrorMessage, postAuthedJson, requestJson, scrubSecrets } from "../http.ts";
import type { CreateResult, ProviderAdapter, RemoteView, ResolvedProviderRuntime, ShotPlan } from "../types.ts";

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export const minimaxAdapter: ProviderAdapter = {
  id: "minimax",
  label: "MiniMax（海螺视频）",
  description: "MiniMax 视频生成接口，支持运镜提示词标记、2K 分辨率档位与回调验证。",
  keyEnvName: "MINIMAX_API_KEY",
  defaultBaseUrl: "https://api.minimax.io",
  mode: "webhook",
  maxPromptLength: 7000,
  capabilities: {
    modalities: ["video"],
    models: [
      { id: "MiniMax-H3", label: "MiniMax H3", durationRange: [4, 15] },
      { id: "MiniMax-Hailuo-02", label: "MiniMax Hailuo 02", durationRange: [4, 10] },
    ],
    defaultModel: "MiniMax-H3",
    resolutions: ["480P", "768P", "2K"],
    ratios: ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
    maxReferenceImages: 9,
    supportsNativeExtend: false,
    supportsFirstFrame: true,
    supportsReferenceAndFirstFrameTogether: false,
    supportsAudioGeneration: true,
    supportsWebhook: true,
    supportsCameraFixedParam: false,
    cameraPromptTokens: true,
    requiresWorkspaceOrigin: false,
  },

  resolveOrigin({ baseUrl }) {
    return (baseUrl || this.defaultBaseUrl || "").trim().replace(/\/+$/, "").replace(/\/v[12]$/i, "") || null;
  },

  resolveDurationRange() {
    return [4, 15];
  },

  resolveResolution(height, degradations: Degradation[]) {
    if (height >= 900) {
      degradations.push({
        code: "resolution",
        field: "resolution",
        message: "MiniMax 没有 1080p 档，已请求 2K",
      });
      return "2K";
    }
    if (height >= 600) return "768P";
    return "480P";
  },

  supportsCameraFixed() {
    return false;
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
    const body: Record<string, unknown> = {
      model: runtime.model,
      content,
      resolution: plan.resolution,
      duration: plan.duration,
      ratio: plan.ratio,
      generate_audio: plan.generateAudio,
      response_format: "task",
    };
    if (callbackUrl) body.callback_url = callbackUrl;

    try {
      const posted = await postAuthedJson(`${runtime.origin}/v2/video_generation`, runtime.key, body);
      if (!posted.ok) return posted;
      const base = posted.json?.base_resp;
      if (base && Number(base.status_code) !== 0) {
        return { ok: false, transient: false, message: scrubSecrets(base.status_msg || "MiniMax 拒绝了任务", [runtime.key]) };
      }
      const taskId = posted.json?.task_id;
      if (!taskId) return { ok: false, transient: false, message: "MiniMax 响应里没有 task_id" };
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
    const url = `${runtime.origin}/v2/query/video_generation/${encodeURIComponent(taskId)}`;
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
    if (body && typeof body.challenge === "string" && !body.task && !body.status) return { kind: "ignored" };
    const task = body?.task && typeof body.task === "object" ? body.task : body;
    const status = text(task?.status).toLowerCase();
    if (!status) return { kind: "ignored" };
    if (status === "queued" || status === "running") return { kind: "pending" };
    if (status === "succeeded") {
      const videoUrl = task?.content?.url;
      if (!videoUrl) return { kind: "failed", message: "MiniMax 返回成功但没有视频地址" };
      return { kind: "succeeded", videoUrl: String(videoUrl) };
    }
    const message = task?.error?.message || status;
    return { kind: "failed", message: `MiniMax：${message}` };
  },

  extractTaskId(body: any): string | null {
    return text(body?.task?.id || body?.id || body?.task_id) || null;
  },

  handleCallbackChallenge(body: any): unknown | null {
    if (body && typeof body.challenge === "string" && !body.task && !body.status) {
      return { challenge: body.challenge };
    }
    return null;
  },
};
