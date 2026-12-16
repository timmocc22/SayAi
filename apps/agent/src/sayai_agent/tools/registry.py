import json
import time
import uuid
from typing import Any

from pydantic import ValidationError

from sayai_agent.tools.definitions import TOOL_SPEC_MAP, TOOL_SPECS
from sayai_agent.tools.schemas import RISK_LEVEL_LABELS, ToolRiskLevel

# 需要人工确认的敏感工具集合（依据风险分级自动推导：所有非只读工具均需确认）
TOOLS_REQUIRING_CONFIRMATION: set[str] = {
    spec.name
    for spec in TOOL_SPECS
    if spec.risk_level != ToolRiskLevel.READ_ONLY
}

# 单条待确认记录的有效期（单位：秒），超时后按用户拒绝处理
CONFIRMATION_TTL_SECONDS = 300

# 待确认记录的内存存储表，键为 confirmation_id，值为待执行工具及所属会话上下文
# 仅用于本地单进程开发；多实例部署时应替换为 Redis 或数据库
PENDING_CONFIRMATIONS: dict[str, dict[str, Any]] = {}


def parse_tool_args(raw_args: str | dict[str, Any] | None) -> dict[str, Any]:
    """将工具参数统一解析为字典。

    大模型接口返回的工具参数通常是 JSON 字符串，代码直接调用时则可能传入字典或 None；
    本函数统一处理这几种输入，确保后续可以交给 Pydantic 模型做入参校验。
    """
    if raw_args is None:
        return {}
    if isinstance(raw_args, dict):
        return raw_args
    text = raw_args.strip()
    if not text:
        return {}
    parsed = json.loads(text)
    if not isinstance(parsed, dict):
        raise ValueError("工具参数必须是 JSON 对象")
    return parsed


def _format_validation_error(exc: ValidationError) -> str:
    """将 Pydantic 校验异常整理为简明的字段级错误说明，便于模型自行修正。"""
    details: list[str] = []
    for err in exc.errors():
        loc = ".".join(str(part) for part in err.get("loc", ()))
        msg = err.get("msg", "参数不合法")
        details.append(f"{loc}: {msg}" if loc else msg)
    return "；".join(details)


def validate_tool_args(
    tool_call_name: str,
    raw_args: str | dict[str, Any] | None = None,
) -> dict[str, Any]:
    """先解析 JSON 参数，再用该工具对应的 Pydantic 模型做严格校验，返回规范化字典。"""
    spec = TOOL_SPEC_MAP.get(tool_call_name)
    if spec is None:
        raise KeyError(f"未注册的工具：{tool_call_name}")

    parsed = parse_tool_args(raw_args)
    validated = spec.args_model.model_validate(parsed, strict=True)
    return validated.model_dump(exclude_none=True)


def get_tool_risk_level(tool_call_name: str) -> ToolRiskLevel | None:
    """查询指定工具的风险分级；未注册时返回 None。"""
    spec = TOOL_SPEC_MAP.get(tool_call_name)
    return spec.risk_level if spec is not None else None


def get_risk_level_label(risk_level: ToolRiskLevel) -> str:
    """返回风险分级对应的中文标签。"""
    return RISK_LEVEL_LABELS[risk_level]


def serialize_tool_result(payload: dict[str, Any]) -> str:
    """将工具执行结果字典序列化为 JSON 字符串，供写入 role='tool' 对话消息。"""
    return json.dumps(payload, ensure_ascii=False)


def requires_confirmation(tool_call_name: str) -> bool:
    """判断指定工具在执行前是否需要经过人工确认。"""
    spec = TOOL_SPEC_MAP.get(tool_call_name)
    if spec is None:
        return False
    return spec.risk_level != ToolRiskLevel.READ_ONLY


def execute_tool(
    tool_call_name: str,
    tool_args: str | dict[str, Any] | None = None,
    approved: bool = True,
) -> dict[str, Any]:
    """校验并执行已注册的工具，返回统一的结果字典。

    返回值约定：
    - 执行成功：{"result": 工具原始返回值}
    - 用户拒绝：{"rejected": True, "message": 说明文案}
    - 校验或执行异常：{"error": 错误说明}
    """
    spec = TOOL_SPEC_MAP.get(tool_call_name)
    if spec is None:
        return {"error": f"未注册的工具：{tool_call_name}"}
    if not approved:
        return {
            "rejected": True,
            "message": f"工具调用 {tool_call_name} 未获用户确认，已取消执行。",
        }

    # 先通过 Pydantic 模型严格校验入参，非法参数立即拦截并返回字段级错误供模型重试
    try:
        validated_args = validate_tool_args(tool_call_name, tool_args)
    except ValidationError as exc:
        return {"error": f"工具参数校验失败：{_format_validation_error(exc)}"}
    except Exception as exc:
        return {"error": f"工具参数解析失败：{exc}"}

    try:
        result = spec.handler(**validated_args)
        return {"result": result}
    except Exception as exc:
        return {"error": f"工具执行失败：{exc}"}


def request_tool_confirmation(
    session_id: str,
    tool_call_id: str,
    tool_call_name: str,
    tool_args: str | dict[str, Any] | None,
    remaining_tool_calls: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """创建一条待人工确认的工具调用记录，并返回发给前端渲染确认卡片的数据。

    参数说明：
    - session_id：当前对话窗口所属会话标识，确认后用于找回对应的 Agent 实例。
    - tool_call_id：大模型为本次工具调用分配的唯一 ID，确认后回写 tool 消息时必须原样配对。
    - tool_call_name / tool_args：本次待确认的工具名称及参数。
    - remaining_tool_calls：大模型在同一轮中一并返回、排在当前工具之后尚未执行的其余工具。
    """
    spec = TOOL_SPEC_MAP.get(tool_call_name)
    if spec is None:
        return {"error": f"未注册的工具：{tool_call_name}"}

    try:
        validated_args = validate_tool_args(tool_call_name, tool_args)
    except ValidationError as exc:
        return {"error": f"工具参数校验失败：{_format_validation_error(exc)}"}
    except Exception as exc:
        return {"error": f"工具参数解析失败：{exc}"}

    risk_label = get_risk_level_label(spec.risk_level)
    confirmation_id = str(uuid.uuid4())
    # 暂存完整现场与过期时间，前端提交确认后通过 confirmation_id 取回并恢复执行
    PENDING_CONFIRMATIONS[confirmation_id] = {
        "session_id": session_id,
        "tool_call_id": tool_call_id,
        "tool_call_name": tool_call_name,
        "tool_args": validated_args,
        "risk_level": spec.risk_level.value,
        "remaining_tool_calls": remaining_tool_calls or [],
        "expires_at": time.time() + CONFIRMATION_TTL_SECONDS,
    }
    return {
        "type": "tool_confirmation",
        "session_id": session_id,
        "confirmation_id": confirmation_id,
        "tool_call_name": tool_call_name,
        "tool_args": validated_args,
        "risk_level": spec.risk_level.value,
        "risk_label": risk_label,
        "message": f"请确认是否执行【{risk_label}】工具调用：{tool_call_name}",
    }


def resolve_tool_confirmation(confirmation_id: str, approved: bool) -> dict[str, Any] | None:
    """消费一条待确认记录并根据用户选择执行或取消工具。

    若 confirmation_id 不存在或已被处理，返回 None；
    否则返回包含 session_id、tool_call_id、tool_output 及 remaining_tool_calls 的字典。
    """
    # 使用 pop 取出后立即从表中删除，防止用户重复点击按钮导致工具被多次执行
    pending = PENDING_CONFIRMATIONS.pop(confirmation_id, None)
    if pending is None:
        return None

    # 超时记录按拒绝处理，仍生成明确的 tool_output 以便写回对话历史，维持消息序列完整
    if time.time() > pending["expires_at"]:
        tool_output: dict[str, Any] = {
            "rejected": True,
            "message": f"工具调用 {pending['tool_call_name']} 确认已超时，已自动取消执行。",
        }
    else:
        tool_output = execute_tool(
            tool_call_name=pending["tool_call_name"],
            tool_args=pending["tool_args"],
            approved=approved,
        )

    return {
        "session_id": pending["session_id"],
        "tool_call_id": pending["tool_call_id"],
        "tool_call_name": pending["tool_call_name"],
        "tool_args": pending["tool_args"],
        "tool_output": tool_output,
        "remaining_tool_calls": pending["remaining_tool_calls"],
    }


def get_confirmation_session_id(confirmation_id: str) -> str | None:
    """根据 confirmation_id 只读查询所属的 session_id。

    HTTP 确认接口需要先知道该确认属于哪个会话，才能定位对应的 ProducerAgent 实例；
    记录本身的移除动作留给 resolve_tool_confirmation 统一执行。
    """
    pending = PENDING_CONFIRMATIONS.get(confirmation_id)
    if pending is None:
        return None
    return str(pending["session_id"])


def clear_session_confirmations(session_id: str) -> None:
    """清理指定会话名下所有尚未处理的待确认记录，避免会话重置后残留无效数据。"""
    expired_ids = [
        cid
        for cid, item in PENDING_CONFIRMATIONS.items()
        if item.get("session_id") == session_id
    ]
    for cid in expired_ids:
        PENDING_CONFIRMATIONS.pop(cid, None)
