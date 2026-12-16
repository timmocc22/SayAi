from typing import Any

from fastapi import APIRouter

from sayai_agent.api.session_store import session_store
from sayai_agent.config import get_deepseek_model

router = APIRouter(prefix="/agent-api", tags=["health"])


@router.get("/health")
def health() -> dict[str, Any]:
    """健康检查接口，返回服务运行状态、当前使用的模型以及活跃会话数。"""
    return {
        "status": "ok",
        "model": get_deepseek_model(),
        "active_sessions": session_store.count(),
    }
