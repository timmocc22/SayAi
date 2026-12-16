from contextvars import ContextVar, Token
from typing import Any

import httpx

from sayai_agent.config import get_sayai_base_url

# 请求级转发头上下文：隔离并发 HTTP 请求的身份令牌与工作空间，命令行模式下默认为空
_REQUEST_HEADERS_VAR: ContextVar[dict[str, str] | None] = ContextVar(
    "sayai_request_headers",
    default=None,
)


def set_sayai_request_headers(
    authorization: str | None = None,
    workspace_id: str | None = None,
) -> Token[dict[str, str] | None]:
    """绑定当前请求需要透传给 SayAi 主后端的身份与工作空间请求头，返回用于复位的 Token。"""
    headers: dict[str, str] = {}
    if authorization and authorization.strip():
        headers["Authorization"] = authorization.strip()
    if workspace_id and workspace_id.strip():
        headers["X-Workspace-Id"] = workspace_id.strip()
    return _REQUEST_HEADERS_VAR.set(headers or None)


def reset_sayai_request_headers(token: Token[dict[str, str] | None]) -> None:
    """按 Token 恢复请求头上下文，避免工作线程复用时残留上一次请求的身份信息。"""
    _REQUEST_HEADERS_VAR.reset(token)


def get_sayai_request_headers() -> dict[str, str]:
    """返回当前请求上下文中待转发的请求头副本。"""
    current = _REQUEST_HEADERS_VAR.get()
    return dict(current) if current else {}


def request_sayai_api(
    method: str,
    path: str,
    json_body: dict[str, Any] | None = None,
) -> dict[str, Any]:
    url = f"{get_sayai_base_url()}{path}"
    headers = get_sayai_request_headers() or None
    try:
        # 本地主后端回环请求不读取系统代理环境变量，避免被本机 SOCKS/HTTP 代理劫持
        with httpx.Client(timeout=10.0, trust_env=False) as client:
            response = client.request(method, url, json=json_body, headers=headers)
            response.raise_for_status()
            return response.json()
    except httpx.ConnectError:
        return {
            "error": f"无法连接到 SayAi 后端（{url}）。请确认已运行 pnpm dev 或启动后端服务。"
        }
    except httpx.HTTPStatusError as exc:
        return {
            "error": f"后端返回错误状态码 {exc.response.status_code}：{exc.response.text[:300]}"
        }
    except Exception as exc:
        return {"error": f"请求失败：{exc}"}
