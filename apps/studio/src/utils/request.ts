const CHINESE_CHAR_RE = /[\u4e00-\u9fa5]/;

function humanizeServerError(rawMessage: unknown, status: number): string {
  const raw = typeof rawMessage === "string" ? rawMessage.trim() : "";
  const lower = raw.toLowerCase();

  if (raw) {
    if (lower.includes("insufficient balance") || lower.includes("quota") || lower.includes("arrears")) {
      return "AI 账号余额或额度不足，请充值后再试，或在右上角「设置」中切换其他可用模型";
    }
    if (lower.includes("invalid api key") || lower.includes("invalid_api_key") || lower.includes("unauthorized")) {
      return "AI 密钥无效或已过期，请在右上角「设置」中检查配置";
    }
    if (lower.includes("no longer available") || lower.includes("model not found") || lower.includes("invalid model")) {
      return "当前所选 AI 模型暂不可用，请稍后重试或切换其他模型";
    }
    if (lower.includes("rate limit") || lower.includes("too many requests")) {
      return "当前请求过于频繁，请稍等几秒后再试";
    }
    if (lower.includes("timeout") || lower.includes("timed out")) {
      return "等待响应超时，建议精简内容或稍后再试";
    }
    if (CHINESE_CHAR_RE.test(raw) && !/exception|stacktrace|http\s+\d{3}/i.test(raw)) {
      return raw;
    }
  }

  switch (status) {
    case 400:
      return "提交的内容格式有误，请检查后重试";
    case 401:
      return "当前登录状态已失效，请重新登录";
    case 403:
      return "当前没有权限执行该操作";
    case 404:
      return "请求的内容不存在或已被删除";
    case 413:
      return "提交的内容过大，请精简后再试";
    case 429:
      return "操作过于频繁，请稍等几秒后再试";
    case 502:
    case 503:
      return "创作服务正在启动或暂时忙碌，请稍等几秒后再试";
    case 504:
      return "生成耗时较长已超时，建议精简内容或稍后再试";
    case 500:
      return raw ? "服务暂时遇到异常，请稍后再试" : "创作服务正在启动或暂未就绪，请稍等几秒后再试";
    default:
      return "服务暂时遇到异常，请稍后再试";
  }
}

export async function request<T = any>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: options.method || (options.body ? "POST" : "GET"),
      headers: options.body ? { "content-type": "application/json" } : undefined,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error("本次等待时间过长，请稍后重试");
    }
    const raw = error instanceof Error ? error.message : "";
    if (!raw || /failed to fetch|networkerror|load failed|fetch/i.test(raw)) {
      throw new Error("暂时连不上本地创作服务，请稍等片刻或刷新页面后再试");
    }
    throw new Error("网络连接出现异常，请检查网络或刷新页面后再试");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(humanizeServerError(data?.error ?? data?.message, res.status));
  return data as T;
}
