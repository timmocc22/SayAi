import fs from "node:fs";
import path from "node:path";
import type { CreateResult } from "./types.ts";

export function scrubSecrets(message: string, secrets: (string | null | undefined)[]): string {
  let out = message;
  for (const secret of secrets) {
    if (secret && secret.length > 4) {
      out = out.split(secret).join("[redacted]");
    }
  }
  return out.slice(0, 800);
}

export function maskApiKey(key: string | null | undefined): string {
  if (!key) return "";
  if (key.length <= 8) return "••••";
  return `${key.slice(0, 4)}••••${key.slice(-4)}`;
}

export function dataUriFromFile(file: string): string {
  const ext = path.extname(file).toLowerCase();
  const mime =
    ext === ".jpg" || ext === ".jpeg"
      ? "image/jpeg"
      : ext === ".webp"
        ? "image/webp"
        : ext === ".gif"
          ? "image/gif"
          : "image/png";
  return `data:${mime};base64,${fs.readFileSync(file).toString("base64")}`;
}

export async function requestJson(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  secrets: (string | null | undefined)[],
): Promise<{ status: number; json: any; text: string }> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    const isTimeout =
      error instanceof Error &&
      (error.name === "TimeoutError" || /aborted due to timeout|timed?\s*out/i.test(error.message));
    const rawMessage = isTimeout
      ? `上游接口请求超时（超过 ${Math.round(timeoutMs / 1000)} 秒未返回），请稍后重试或缩短剧本内容`
      : error instanceof Error
        ? error.message
        : "网络请求失败";
    const message = scrubSecrets(rawMessage, secrets);
    const wrapped = new Error(message) as Error & { transient: boolean };
    wrapped.transient = true;
    throw wrapped;
  }
  const text = await response.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: response.status, json, text: scrubSecrets(text, secrets) };
}

export function extractErrorMessage(
  json: any,
  text: string,
  status: number,
  secrets: (string | null | undefined)[],
): string {
  const raw = json?.error?.message || json?.message || json?.base_resp?.status_msg || text || `HTTP ${status}`;
  return scrubSecrets(typeof raw === "string" ? raw : JSON.stringify(raw), secrets);
}

export async function postAuthedJson(
  url: string,
  apiKey: string,
  body: unknown,
  extraHeaders?: Record<string, string>,
): Promise<CreateResult & { json?: any }> {
  const secrets = [apiKey];
  const headers: Record<string, string> = {
    authorization: `Bearer ${apiKey}`,
    "content-type": "application/json",
    ...extraHeaders,
  };
  const result = await requestJson(url, { method: "POST", headers, body: JSON.stringify(body) }, 60_000, secrets);
  if (result.status === 429 || result.status >= 500) {
    return { ok: false, transient: true, message: extractErrorMessage(result.json, result.text, result.status, secrets) };
  }
  if (result.status < 200 || result.status >= 300) {
    return { ok: false, transient: false, message: extractErrorMessage(result.json, result.text, result.status, secrets) };
  }
  return { ok: true, taskId: "", json: result.json };
}
