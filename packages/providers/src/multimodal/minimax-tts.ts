import { extractErrorMessage, requestJson, scrubSecrets } from "../http.ts";
import type { ResolvedProviderRuntime } from "../types.ts";
import type { TtsSynthesisRequest, TtsSynthesisResult } from "./types.ts";

export async function synthesizeMiniMaxSpeech(
  runtime: ResolvedProviderRuntime,
  req: TtsSynthesisRequest,
): Promise<TtsSynthesisResult> {
  if (!runtime.key || !runtime.origin) {
    return { ok: false, message: "MiniMax 尚未配置密钥或接口地址" };
  }
  const text = req.text.trim().slice(0, 5000);
  if (!text) return { ok: false, message: "请输入需要合成的台词文本" };

  const model = req.model || "speech-02-turbo";
  const voiceSetting: Record<string, unknown> = {
    voice_id: req.voiceId || "female-yujie",
    speed: typeof req.speed === "number" ? Math.min(2, Math.max(0.5, req.speed)) : 1,
    vol: 1,
    pitch: 0,
  };
  if (req.emotion && req.emotion !== "neutral") {
    voiceSetting.emotion = req.emotion;
  }

  const body = {
    model,
    text,
    stream: false,
    output_format: "hex",
    voice_setting: voiceSetting,
    audio_setting: {
      sample_rate: 32000,
      bitrate: 128000,
      format: "mp3",
      channel: 1,
    },
  };

  try {
    const res = await requestJson(
      `${runtime.origin}/v1/t2a_v2`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${runtime.key}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      },
      60_000,
      [runtime.key],
    );
    if (res.status < 200 || res.status >= 300) {
      return { ok: false, message: extractErrorMessage(res.json, res.text, res.status, [runtime.key]) };
    }
    const baseResp = res.json?.base_resp;
    if (baseResp && Number(baseResp.status_code) !== 0) {
      return { ok: false, message: scrubSecrets(baseResp.status_msg || "MiniMax 语音合成失败", [runtime.key]) };
    }
    const hexAudio: string | undefined = res.json?.data?.audio;
    if (!hexAudio) {
      return { ok: false, message: "MiniMax 语音接口未返回音频数据" };
    }
    const buffer = Buffer.from(hexAudio, "hex");
    if (buffer.length < 64) {
      return { ok: false, message: "生成的音频数据为空或损坏" };
    }
    return { ok: true, mime: "audio/mpeg", data: buffer, model };
  } catch (error: any) {
    return { ok: false, message: scrubSecrets(error?.message || "语音合成请求失败", [runtime.key]) };
  }
}
