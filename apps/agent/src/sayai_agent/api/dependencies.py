from collections.abc import AsyncIterator

from fastapi import Header

from sayai_agent.clients.sayai_api import (
    reset_sayai_request_headers,
    set_sayai_request_headers,
)


async def bind_sayai_request_context(
    authorization: str | None = Header(default=None),
    x_workspace_id: str | None = Header(default=None),
) -> AsyncIterator[None]:
    """在请求进入路由前绑定身份与工作空间请求头，响应结束后立即复位上下文。

    使用 async def 依赖确保 ContextVar 在主协程中设置，从而稳定复制到同步路由所在线程池。
    """
    token = set_sayai_request_headers(
        authorization=authorization,
        workspace_id=x_workspace_id,
    )
    try:
        yield
    finally:
        reset_sayai_request_headers(token)
