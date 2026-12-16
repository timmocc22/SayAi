import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException

from sayai_agent.api.dependencies import bind_sayai_request_context
from sayai_agent.api.schemas import ChatRequest, ConfirmRequest
from sayai_agent.api.session_store import session_store
from sayai_agent.tools import clear_session_confirmations, get_confirmation_session_id

router = APIRouter(
    prefix="/agent-api",
    tags=["agent"],
    dependencies=[Depends(bind_sayai_request_context)],
)


@router.post("/chat")
def chat(req: ChatRequest) -> dict[str, Any]:
    """对话接口：接收用户消息并推进一轮 Agent 推理。"""
    message = req.message.strip()
    if not message:
        raise HTTPException(status_code=400, detail="消息内容不能为空")

    session_id = (req.session_id or "").strip() or str(uuid.uuid4())
    try:
        agent = session_store.get_or_create(session_id)
        return agent.run_turn(session_id=session_id, user_input=message)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"对话处理失败：{exc}") from exc


@router.post("/confirm")
def confirm(req: ConfirmRequest) -> dict[str, Any]:
    """人工确认接口：提交用户对敏感工具的允许或拒绝结果，并恢复该轮对话。"""
    session_id = get_confirmation_session_id(req.confirmation_id)
    if session_id is None:
        raise HTTPException(status_code=404, detail="确认请求不存在或已处理")

    agent = session_store.get(session_id)
    if agent is None:
        clear_session_confirmations(session_id)
        raise HTTPException(status_code=404, detail="对应的对话会话已不存在")

    try:
        result = agent.resume_after_confirmation(
            confirmation_id=req.confirmation_id,
            approved=req.approved,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"确认恢复失败：{exc}") from exc

    if result is None:
        raise HTTPException(status_code=404, detail="确认请求不存在或已处理")
    return result


@router.delete("/sessions/{session_id}")
def reset_session(session_id: str) -> dict[str, Any]:
    """重置会话接口：清空指定会话的对话历史与待确认记录。"""
    session_store.delete(session_id)
    return {"status": "ok", "session_id": session_id}
