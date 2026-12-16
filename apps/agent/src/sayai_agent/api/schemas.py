from pydantic import BaseModel, Field


class ChatRequest(BaseModel):
    """前端或网关发送聊天消息的请求体。"""

    message: str = Field(..., min_length=1, description="用户发送的消息内容")
    session_id: str | None = Field(default=None, description="会话标识，留空时由服务端自动生成")


class ConfirmRequest(BaseModel):
    """前端或网关提交人工确认结果的请求体。"""

    confirmation_id: str = Field(..., min_length=1, description="待确认工具调用的唯一标识")
    approved: bool = Field(..., description="True 表示允许执行，False 表示拒绝执行")
