# SayAi Agent 对话窗口人工确认设计与问答整理

本文整理了在 `apps/agent` 中实现“对话窗口内人工确认（Human-in-the-Loop）”过程中的核心问题、原理说明与落地改动，涵盖从单个工具执行函数演进到本地 FastAPI HTTP 服务的完整推导过程。

## 一、背景与现状

`apps/agent` 原先只提供命令行交互入口（`sayai-chat`、`sayai-plan`），所有工具调用均由 `ProducerAgent.run()` 自动执行。为了在浏览器对话窗口中安全调用涉及数据落库的写操作工具（`create_project`、`add_shots_to_project`），需要将“工具调用”改造为支持人工确认的挂起与恢复机制，并为前端暴露本地 HTTP 服务（默认监听 `http://127.0.0.1:8790`）。

本轮涉及的核心文件如下：

- `apps/agent/src/sayai_agent/tools/registry.py`：工具执行校验、待确认记录管理、超时处理与会话清理。
- `apps/agent/src/sayai_agent/tools/__init__.py`：统一导出确认相关函数与常量。
- `apps/agent/src/sayai_agent/agents/producer.py`：在保留 CLI 入口 `run()` 的前提下，新增面向对话窗口的 `run_turn()`、`resume_after_confirmation()` 与 `_process_tool_calls()`。
- `apps/agent/src/sayai_agent/server.py`：基于 FastAPI 的本地 HTTP 服务，提供健康检查、对话、人工确认与会话重置接口。
- `apps/agent/src/sayai_agent/config.py` 与 `apps/agent/pyproject.toml`：补充监听地址配置，注册 `sayai-agent-server` 启动命令。

---

## 二、工具人工确认的基础设计

### 问题 1：最初的 `confirm_tool` 写法是否正确？

最初的写法如下：

```python
def confirm_tool(tool_call_name: str, on_tool_call: callable) -> dict[str, Any]:
    if tool_call_name not in TOOL_HANDLERS:
        return {"error": f"未注册的工具：{tool_call_name}"}
    try:
        result = on_tool_call()
        return {"result": result}
    except Exception as exc:
        return {"error": f"工具执行失败：{exc}"}
```

解答：这段代码只完成了注册校验、函数调用和异常捕获，并没有实现人工确认，存在三处问题：

1. 缺少确认环节与拒绝分支：校验通过后直接执行了 `on_tool_call()`，没有等待用户同意或拒绝，也未区分“用户拒绝”和“工具执行出错”。
2. 缺少调用参数展示：仅展示 `tool_call_name` 不足以让用户判断风险，确认时必须一并展示本次调用的参数（例如目标项目名或待写入分镜）。
3. 类型注解有误：小写的 `callable` 是 Python 内置函数（用于运行时检查对象是否可调用），不能用作类型注解，应改用 `collections.abc.Callable`。

### 问题 2：如何做成对话窗口内的人工确认？

解答：在 Web 对话窗口中，后端不能在函数内部使用阻塞式的终端输入（如 `input()`），需要把“发起确认”和“接收用户点击结果”拆开，与通信方式配合。常见有两种架构模式：

1. 中断当前轮次，分两次请求完成（适用于普通 HTTP 或 SSE，本项目采用该方式）：模型触发敏感工具时，后端保存待确认记录并立刻返回确认卡片数据；用户点击允许或拒绝后，前端发第二个请求提交 `confirmation_id` 和选择结果，后端再继续执行或取消并恢复对话。这种方式不长期占用服务端连接，且便于状态持久化。
2. 异步挂起等待（适用于 WebSocket 长连接）：后端创建 `asyncio.Future` 挂起当前协程，推送确认事件给前端，待前端回传结果后唤醒该协程继续执行。

实际落地可按四个阶段渐进推进：

1. 解耦执行与确认结果：在执行函数上增加 `approved: bool` 参数，明确处理同意、拒绝和异常。
2. 拆分“发起确认”和“处理确认”：引入 `PENDING_CONFIRMATIONS` 与 `confirmation_id`，在纯 Python 层面跑通挂起和恢复。
3. 包装 HTTP 接口与前端卡片：提供 `/chat` 与 `/confirm` 接口，前端识别确认消息类型并渲染“允许 / 拒绝”按钮。
4. 接入大模型循环与工程完善：区分只读工具与写操作工具、记录 `session_id` 与 `tool_call_id` 以便续跑对话、为待确认记录设置超时时间。

---

## 三、Python 关键语法解惑

### 问题 3：`on_tool_call: Callable[[], Any]` 是什么意思？

解答：它表示参数 `on_tool_call` 必须是一个“无参数、返回值类型不限的可调用对象”（例如函数或 `lambda` 表达式），因此函数体内可以直接写成 `on_tool_call()`。

- `Callable`（来自 `collections.abc`）：表示可调用对象类型。
- 第一个位置 `[]`：参数类型列表，空列表代表调用时不接收任何参数。
- 第二个位置 `Any`（来自 `typing`）：返回值可以是任意类型。

对照示例：`Callable[[str, int], bool]` 表示接收一个 `str` 和一个 `int` 参数并返回 `bool`；`Callable[..., Any]` 表示参数个数和类型不限。

### 问题 4：`lambda: TOOL_HANDLERS[tool_call_name](**tool_args)` 为什么这样写？

解答：这行代码创建了一个无参数的匿名函数，目的是延迟执行工具调用。

- 如果不加 `lambda:`，Python 在把参数传给外层函数之前就会立刻运行工具，此时尚未检查用户是否同意，也未进入异常捕获块。
- 加上 `lambda:` 后，传进去的是“待执行的函数本身”，直到外层校验通过并真正调用 `on_tool_call()` 时，工具才会运行。
- 如果希望写法更直观，也可以用标准库 `functools.partial(TOOL_HANDLERS[tool_call_name], **tool_args)` 替代，效果等价。

### 问题 5：`**tool_args` 是把参数解构吗？

解答：是的，Python 中称为“字典解包”（类似 JavaScript 的对象展开），会把字典里的键值对拆成对应的关键字参数传给函数。例如 `tool_args = {"path": "/tmp/demo.txt", "force": True}` 时，`delete_file(**tool_args)` 等价于 `delete_file(path="/tmp/demo.txt", force=True)`。

使用约束：字典键名必须是字符串，且与目标函数形参名一致；缺少必填参数或存在多余键名时会抛出 `TypeError`。与之相对，单星号 `*` 用于按位置解包列表或元组。

### 问题 6：`remaining_tool_calls=pending_calls[index + 1 :]` 中的 `+ 1 :` 是什么意思？

解答：这是 Python 列表切片语法 `list[start:]`，表示从下标 `start` 开始一直截取到列表末尾。

- `index` 是当前暂停等待确认的工具下标。
- `index + 1` 表示跳过当前工具本身（它已单独存入待确认记录），从紧跟在它后面的下一个工具开始截取。
- 冒号后省略结束下标，表示取到列表最后一个元素；即使当前工具已经是最后一个元素，`pending_calls[index + 1 :]` 也不会报越界错误，而是安全返回空列表 `[]`。

---

## 四、项目集成与依赖安装

### 问题 7：`apps/agent` 如何安装 FastAPI 和 Uvicorn？

解答：`apps/agent` 使用 `uv` 管理 Python 依赖，在 `apps/agent` 目录下执行：

```bash
cd apps/agent
uv add fastapi uvicorn
```

该命令会自动更新 `pyproject.toml`、`uv.lock` 并将依赖安装到 `apps/agent/.venv`。启动本地 HTTP 服务的命令为：

```bash
cd apps/agent
uv run sayai-agent-server
```

服务默认监听 `http://127.0.0.1:8790`（可通过环境变量 `SAYAI_AGENT_HOST`、`SAYAI_AGENT_PORT` 修改），提供以下四个接口：

- `GET /agent-api/health`：检查服务状态、当前模型与活跃会话数。
- `POST /agent-api/chat`：发送消息推进一轮对话，返回 `type: "text"` 或 `type: "tool_confirmation"`。
- `POST /agent-api/confirm`：提交 `confirmation_id` 与 `approved`，恢复并继续推进该轮对话。
- `DELETE /agent-api/sessions/{session_id}`：清空指定会话历史及未处理的待确认记录。

---

## 五、核心运行机制与常见问题澄清

### 问题 8：`_process_tool_calls` 循环和 `remaining_tool_calls` 是如何配合的？

解答：`_process_tool_calls` 按顺序遍历大模型在一轮中返回的全部工具调用：

1. 遇到不需要确认的只读/策划工具，直接执行并将结果写入 `tool_events`（供前端展示）和 `self.messages`（供模型读取）。
2. 遇到需要确认的写操作工具，调用 `request_tool_confirmation()` 生成 `confirmation_id`，同时把 `pending_calls[index + 1 :]` 存入 `remaining_tool_calls`，随后立刻中断循环返回确认卡片数据。
3. 若创建确认请求本身发生前置错误（例如模型返回的参数不是合法 JSON），不向用户弹窗，直接把错误作为工具结果写回 `self.messages`，让模型自行修正。

保存 `remaining_tool_calls` 是由大模型接口协议决定的：一条包含多个 `tool_calls` 的 `assistant` 消息之后，必须补齐全部对应的 `tool_call_id` 应答消息才能再次请求模型，否则接口会报错。因此在某个工具处暂停时，必须把排在后面的工具暂存，待用户确认后再按原顺序处理完。

### 问题 9：当前的完整调用链路是什么？

解答：HTTP 服务链路分为“发送消息”和“提交确认”两段：

```text
【第一段：发送消息】
前端 / 调用方
  -> POST /agent-api/chat (server.py: chat)
  -> 按 session_id 取出或新建 ProducerAgent (_get_or_create_agent)
  -> ProducerAgent.run_turn(session_id, user_input)
  -> 请求 DeepSeek 大模型 (携带 self.messages 与 TOOL_DEFINITIONS)
       ├─ 无 tool_calls -> 写入 assistant 消息 -> 返回 {type: "text", content}
       └─ 有 tool_calls -> 写入 assistant 消息 -> 进入 _process_tool_calls() 逐个处理：
            ├─ 只读/策划工具 (list_projects / plan_storyboard 等)
            │    -> execute_tool(..., approved=True)
            │    -> TOOL_HANDLERS[name](**args) -> 请求 SayAi 主后端 (8787)
            │    -> 写入 role="tool" 消息 -> 回到循环继续问大模型
            └─ 写操作工具 (create_project / add_shots_to_project)
                 -> request_tool_confirmation() 生成 confirmation_id
                 -> 将当前工具与 remaining_tool_calls 存入 PENDING_CONFIRMATIONS
                 -> 中断循环，返回 {type: "tool_confirmation", confirmation_id, ...}

【第二段：提交人工确认】
前端用户点击“允许”或“拒绝”
  -> POST /agent-api/confirm (server.py: confirm)
  -> get_confirmation_session_id() 定位原 session_id 与 ProducerAgent
  -> ProducerAgent.resume_after_confirmation(confirmation_id, approved)
  -> resolve_tool_confirmation() 取出并移除待确认记录：
       ├─ 超时或 approved=False -> 生成 rejected 结果
       └─ 未超时且 approved=True -> execute_tool() -> TOOL_HANDLERS -> 写入 SayAi 主后端 (8787)
  -> 将结果作为 role="tool" 写回 self.messages
  -> 若有 remaining_tool_calls，继续送入 _process_tool_calls() 处理
  -> 调用 run_turn(session_id, user_input=None) 继续请求大模型
       ├─ 若模型再次触发写操作 -> 再次返回 tool_confirmation
       └─ 若模型完成总结 -> 返回 {type: "text", content}
```

原有命令行入口 `sayai-chat` 走的是 `ProducerAgent.run()`，不经过 `server.py` 与人工确认挂起，保持同步自动执行。

### 问题 10：确认后响应何时返回给用户？普通 HTTP 与 SSE / WebSocket 有何区别？

解答：

- 在当前普通 HTTP（`POST /agent-api/confirm`）模式下，一次请求只能 `return` 一次响应。因此用户点击确认后，后端会在本次请求内部一口气完成：执行（或拒绝）当前工具、写回历史、继续跑完后续不需要确认的剩余工具，直到遇到下一个必须停下来的节点（要么又遇到写操作需要再次确认，要么全部工具执行完并拿到大模型最终文本答复），才一次性把结果返回给前端。
- 只有进入过待确认列表（生成过 `confirmation_id`）的敏感工具，在用户点击后才会走 `resolve_tool_confirmation`；不需要确认的普通工具直接走 `execute_tool(..., approved=True)`，不经过 `resolve`。
- 如果后续升级为 SSE 或 WebSocket，由于单次连接支持服务端多次推送，就可以做到每执行完一个工具立刻向前端推送一条进度，同时继续在后端跑剩余工具，最后再推送大模型的总结文本。两者的差别在于：SSE 是服务端单向推送，提交确认仍需一次独立的 `POST` 请求；WebSocket 是双向长连接，消息、进度、确认卡片和确认结果都在同一条连接上收发。

### 问题 11：为什么要将结果作为 `role="tool"` 写回 `self.messages`？只是把消息存起来吗？

解答：不只是为了记录日志，核心目的是在下一次请求大模型时把本地工具的执行结果转告给模型：

1. 大模型 API 本身无状态，每次调用只能看到本次传入的 `self.messages` 列表。只有把本地执行结果（或用户拒绝结果）写进 `self.messages`，模型在下一轮才能知道工具已经执行、拿到了什么返回值，从而生成准确回复或继续下一步。
2. 接口协议要求每条 `assistant` 消息中的 `tool_calls` 必须与后续的 `role: "tool"` 消息按 `tool_call_id` 一一配对；若缺失配对消息，下一次请求大模型会直接报参数错误。

一条完整对话的 `self.messages` 演变示例如下：

```python
[
    {"role": "system", "content": "你是 SayAi 本地视频工作室的制片助理..."},
    {"role": "user", "content": "帮我新建一个叫夜雨的项目"},
    {
        "role": "assistant",
        "tool_calls": [
            {
                "id": "call_1",
                "type": "function",
                "function": {"name": "create_project", "arguments": "{\"name\": \"夜雨\"}"},
            }
        ],
    },
    # 将本地执行结果（或拒绝结果）以 role="tool" 写回，供模型在下一轮读取
    {
        "role": "tool",
        "tool_call_id": "call_1",
        "content": "{\"result\": {\"id\": \"proj_123\", \"name\": \"夜雨\"}}",
    },
    {"role": "assistant", "content": "已为你创建项目《夜雨》，项目 ID 为 proj_123。"},
]
```
