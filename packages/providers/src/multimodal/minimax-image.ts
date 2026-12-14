import { extractErrorMessage, requestJson, scrubSecrets } from "../http.ts";
import type { ResolvedProviderRuntime } from "../types.ts";
import type { ImageGenerationRequest, ImageGenerationResult } from "./types.ts";

const SUPPORTED_RATIOS = new Set(["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"]);

export async function generateMiniMaxImage(
  runtime: ResolvedProviderRuntime,
  req: ImageGenerationRequest,
): Promise<ImageGenerationResult> {
  if (!runtime.key || !runtime.origin) {
    return { ok: false, message: "MiniMax 尚未配置密钥或接口地址" };
  }
  const model = req.model || "image-01";
  const aspect_ratio = SUPPORTED_RATIOS.has(req.aspectRatio) ? req.aspectRatio : "16:9";
  const body: Record<string, unknown> = {
    model,
    prompt: req.prompt.slice(0, 1500),
    aspect_ratio,
    response_format: "base64",
    n: 1,
    // 关闭自动改写，避免模型将 3D 国漫等指定画风洗成真人摄影或默认风格
    prompt_optimizer: false,
  };
  if (req.subjectReferenceDataUrl) {
    body.subject_reference = [{ type: "character", image_file: req.subjectReferenceDataUrl }];
  }

  try {
    const res = await requestJson(
      `${runtime.origin}/v1/image_generation`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${runtime.key}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      },
      90_000,
      [runtime.key],
    );
    if (res.status < 200 || res.status >= 300) {
      return { ok: false, message: extractErrorMessage(res.json, res.text, res.status, [runtime.key]) };
    }
    const baseResp = res.json?.base_resp;
    if (baseResp && Number(baseResp.status_code) !== 0) {
      return { ok: false, message: scrubSecrets(baseResp.status_msg || "MiniMax 图像生成失败", [runtime.key]) };
    }
    const b64: string | undefined = res.json?.data?.image_base64?.[0];
    if (b64) {
      return { ok: true, mime: "image/jpeg", data: Buffer.from(b64, "base64"), model };
    }
    const imageUrl: string | undefined = res.json?.data?.image_urls?.[0];
    if (imageUrl) {
      const imgRes = await fetch(imageUrl, { signal: AbortSignal.timeout(60_000) });
      if (!imgRes.ok) return { ok: false, message: `下载生成的首帧图片失败（HTTP ${imgRes.status}）` };
      const mime = imgRes.headers.get("content-type") || "image/jpeg";
      return { ok: true, mime, data: Buffer.from(await imgRes.arrayBuffer()), model };
    }
    return { ok: false, message: "MiniMax 图像接口未返回图片数据" };
  } catch (error: any) {
    return { ok: false, message: scrubSecrets(error?.message || "图像生成请求失败", [runtime.key]) };
  }
}
