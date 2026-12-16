# SayAi Agent 模块说明

`apps/agent`（包名 `sayai-agent`）是 SayAi 的独立 Python Agent 子工程，采用 `uv` + `hatchling` 管理。它没有引入 LangChain / LangGraph 等重框架，而是基于 `openai`、`pydantic`、`httpx` 和 `python-dotenv` 手写了 Agent 开发中最核心的两种范式，并通过本地 HTTP API 与 SayAi 后端交互：

1. **结构化输出（Structured Output）**：根据一句简短创意，生成严格符合 SayAi 数据契约的分镜策划方案，并具备校验失败自修复重试能力。
2. **ReAct 工具调用循环（Tool Calling Agent）**：多轮对话的“制片助理”，可自主查询本地工作区中的项目、分镜、素材库与视频供应商状态，并按用户指令向项目批量补充分镜。

---

## 一、目录结构与模块职责

```text
apps/agent/
├── pyproject.toml                  # 项目元数据、依赖与 CLI 脚本入口（Python >= 3.11）
├── uv.lock                         # uv 依赖锁文件
└── src/sayai_agent/
    ├── __init__.py                 # 顶层导出入口
    ├── config.py                   # 环境变量加载（向上定位根目录 .env）与默认配置
    ├── clients/                    # 外部服务客户端层
    │   ├── __init__.py
    │   ├── llm.py                  # OpenAI / DeepSeek 客户端工厂
    │   └── sayai_api.py            # SayAi 后端 HTTP 请求封装
    ├── schemas/                    # Pydantic 数据契约层（与 packages/contracts/src/domain.ts 对齐）
    │   ├── __init__.py
    │   └── storyboard.py           # CameraPath / SceneDef / PlannedShot / StoryboardPlan
    ├── agents/                     # Agent 与核心推理编排层
    │   ├── __init__.py
    │   ├── planner.py              # 分镜策划器：JSON Schema 约束与自修复重试
    │   └── producer.py             # ProducerAgent：对话上下文管理与手写 ReAct 循环
    ├── tools/                      # 工具定义、实现与分发层
    │   ├── __init__.py
    │   ├── definitions.py          # Function Calling 工具说明书（TOOL_DEFINITIONS）
    │   ├── handlers.py             # 后端工具函数实现与 TOOL_HANDLERS 映射
    │   └── registry.py             # 工具确认与执行分发（confirm_tool / execute_tool）
    └── cli/                        # 命令行入口层
        ├── __init__.py
        ├── plan.py                 # 分镜策划 CLI（sayai-plan）
        └── chat.py                 # 制片助理 CLI（sayai-chat）
```

---

## 二、架构概览

```mermaid
flowchart LR
    User["用户 (CLI)"]
    CLI["cli/plan.py\n分镜策划入口"]
    Chat["cli/chat.py\n制片助理入口"]
    Planner["agents/planner.py\n结构化输出 + 自修复重试"]
    Schemas["schemas/storyboard.py\nPydantic Schema"]
    Agent["agents/producer.py\nProducerAgent (ReAct 循环)"]
    Tools["tools/\n工具定义、实现与分发"]
    LLM["DeepSeek / OpenAI 兼容模型"]
    API["SayAi 本地后端\nhttp://127.0.0.1:8787/api"]

    User --> CLI --> Planner
    Planner --> Schemas
    Planner <-->|"json_object 模式"| LLM

    User --> Chat --> Agent
    Agent <-->|"Function Calling (tool_calls)"| LLM
    Agent <-->|"execute_tool()"| Tools
    Tools <-->|"httpx REST 调用"| API
```

---

## 三、核心范式拆解

### 1. 分镜策划：结构化输出与自动纠错

涉及文件：`schemas/storyboard.py`、`agents/planner.py`、`cli/plan.py`。

#### 1.1 跨语言数据契约（`schemas/storyboard.py`）

为了确保 Python 端规划出的分镜可直接对接 SayAi 后端与视频生成供应商，`schemas.py` 中的字段名与枚举取值严格对齐 `packages/contracts/src/domain.ts`：

- `CameraMove`：`static`、`push`、`pull`、`pan_left`、`pan_right`、`tilt_up`、`tilt_down`、`truck_left`、`truck_right`、`orbit`
- `CameraSpeed`：`slow`、`medium`、`fast`
- `CameraAmplitude`：`small`、`medium`、`large`
- `CameraPath`：组合上述三个运镜维度
- `SceneDef`：场景唯一标识 `id`、名称、环境氛围描述、`timeOfDay`、`lighting`
- `PlannedShot`：单镜标题、画面生成提示词 `prompt`、导演备注 `note`、时长 `durationSec`（约束在 `4..15` 秒，兼容 Seedance / MiniMax 默认时长区间）、运镜 `camera`、关联场景 `sceneId`
- `StoryboardPlan`：顶层结构，包含项目标题 `name`、导播稿 `directorScript`、口播稿 `voiceoverScript`、场景列表 `scenes`（至少 1 个）和分镜列表 `shots`（2 到 8 个）

#### 1.2 LLM 客户端与环境变量（`config.py` / `clients/llm.py`）

- 启动时由 `config.py` 向上查找包含 `.env` 或 `pnpm-workspace.yaml` 的仓库根目录并加载 `.env`，无需在 `apps/agent` 中重复维护密钥。
- `clients/llm.py` 封装 `openai.OpenAI` 客户端，默认对接 DeepSeek（`https://api.deepseek.com`、`deepseek-chat`），也可通过环境变量切换任意 OpenAI 兼容接口。

#### 1.3 Schema 约束 + 校验失败自修复（`plan_storyboard`）

1. `build_system_prompt()` 将 `StoryboardPlan.model_json_schema()` 序列化后直接注入 System Prompt，并配合 `response_format={"type": "json_object"}` 强制模型仅输出合法 JSON。
2. 收到回复后调用 `StoryboardPlan.model_validate_json(raw_content)` 进行严格校验。
3. 若抛出 `ValidationError`，在不超过 `max_retries`（默认 `1`）的前提下，将**模型上一轮原始输出**与**具体校验错误信息**追加回 `messages`，驱动模型自动修正并重新生成完整 JSON。

---

### 2. 制片助理：手写 ReAct 工具调用循环

涉及文件：`tools/`、`clients/sayai_api.py`、`agents/producer.py`、`cli/chat.py`。

#### 2.1 工具层设计（`tools/`）

工具层采用标准的三段式结构：**执行函数** + **模型工具说明书（`TOOL_DEFINITIONS`）** + **分发路由（`TOOL_HANDLERS` / `execute_tool`）**。

当前已接入 5 个本地后端接口（4 读 1 写）：

| 工具名 | 对应 SayAi 后端接口 | 用途 |
| :--- | :--- | :--- |
| `list_projects` | `GET /api/projects` | 获取本地工作区全部项目列表（含 `id`、名称、集数、更新时间） |
| `get_project_detail` | `GET /api/projects/{project_id}` | 查询项目详情：导播稿、口播稿、场景定义、现有分镜及近期任务状态 |
| `list_assets` | `GET /api/assets` | 列出素材库中的角色、固定场景、道具、风格模板及多角度数量 |
| `list_providers` | `GET /api/settings/providers` | 查询 Seedance、MiniMax、HappyWan 等供应商的配置与就绪状态 |
| `add_shots_to_project` | `POST /api/projects/{project_id}/shots/batch` | 向指定项目批量添加分镜（包含 `title`、`prompt`、`durationSec`） |

工程细节：

- **上下文裁剪**：后端 `GET /api/projects/:id` 返回的完整 `ProjectBundle` 包含大量历史版本、素材与成片信息；`get_project_detail` 只提取模型推理所需的精简字段，且任务列表 `recentJobs` 仅保留最近 10 条，避免无谓消耗上下文窗口。
- **错误降级为工具结果**：`_request` 与 `execute_tool` 捕获后端连接失败、非 2xx HTTP 状态码、工具未注册、非法 JSON、参数不匹配等异常，统一封装为 `{"error": "..."}` JSON 字符串返还给模型，让模型能理解失败原因并给用户友好提示（例如提醒先执行 `pnpm dev` 启动后端），而不导致主循环崩溃。

#### 2.2 ReAct 主循环（`ProducerAgent` in `agents/producer.py`）

`ProducerAgent` 维护实例级的 `self.messages` 实现多轮对话记忆，单次 `run(user_input, on_tool_call, on_tool_result)` 的执行流程如下：

```mermaid
sequenceDiagram
    participant U as 用户
    participant A as ProducerAgent
    participant L as LLM (DeepSeek)
    participant T as tools.py -> SayAi API

    U->>A: user_input
    A->>A: append {"role": "user", "content": user_input}
    loop 最多 max_steps (默认 8) 步
        A->>L: chat.completions.create(messages, tools, tool_choice="auto")
        L-->>A: assistant_msg
        alt 无 tool_calls
            A->>A: append assistant 回复
            A-->>U: 返回最终答复
        else 存在 tool_calls
            A->>A: append assistant_msg.model_dump(exclude_none=True)
            loop 遍历每个 tool_call
                A->>T: execute_tool(name, arguments)
                T-->>A: JSON 结果字符串
                A->>A: append {"role": "tool", "tool_call_id": id, "content": result}
            end
        end
    end
```

关键设计点：

- **消息配对协议**：在调用工具前，必须先将包含 `tool_calls` 的 `assistant` 消息写入 `self.messages`，随后逐条写入带有对应 `tool_call_id` 的 `role: "tool"` 消息，满足 OpenAI / DeepSeek Function Calling 协议要求。
- **步数护栏**：通过 `max_steps=8` 限制单轮最大推理/调用步数，防止模型陷入工具调用死循环。
- **行为边界**：`SYSTEM_PROMPT` 约束模型在回答项目/素材/供应商相关问题前必须先调工具核实、仅知项目名时先通过 `list_projects` 换取 `project_id`、且仅在用户明确要求新增分镜时才触发写操作 `add_shots_to_project`。
- **回调解耦**：通过 `on_tool_call` 和 `on_tool_result` 两个可选回调把 Agent 内核与交互界面解耦，`chat.py` 借此在终端实时打印工具调用轨迹，后续接入 Web / SSE 时也无需改动内核逻辑。

---

## 四、环境配置与运行方式

### 1. 环境变量

在仓库根目录 `.env` 中配置以下变量：

| 变量 | 必填 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `DEEPSEEK_API_KEY` | 是 | 无 | LLM API 密钥（缺失时直接报错提示） |
| `DEEPSEEK_BASE_URL` | 否 | `https://api.deepseek.com` | OpenAI 兼容接口地址 |
| `DEEPSEEK_MODEL` | 否 | `deepseek-chat` | 使用的模型名称 |
| `SAYAI_API_BASE` | 否 | 由 `SAYAI_HOST` + `SAYAI_PORT` 拼接 | SayAi 后端根地址（显式设置时优先） |
| `SAYAI_HOST` | 否 | `127.0.0.1` | 本地后端主机 |
| `SAYAI_PORT` | 否 | `8787` | 本地后端端口 |

### 2. 运行命令

在 `apps/agent` 目录下使用 `uv` 执行：

```bash
# 1) 分镜策划（独立调用 LLM，不依赖 SayAi 后端）
uv run sayai-plan "赛博朋克雨夜，一只机械猫在霓虹屋顶追逐全息蝴蝶" --shots 4
# 或通过模块方式运行：uv run python -m sayai_agent.cli.plan ...

# 输出原始 JSON（便于管道处理或调试）
uv run sayai-plan "清晨海边咖啡馆的一杯手冲咖啡" --shots 3 --json

# 2) 制片助理（需先在仓库根目录运行 pnpm dev 启动后端）
uv run sayai-chat
# 或通过模块方式运行：uv run python -m sayai_agent.cli.chat

# 单次提问模式（执行后直接退出）
uv run sayai-chat --once "查看当前工作区有哪些项目，以及哪些视频供应商已配置就绪"
```

---

## 五、现状与演进方向

当前 `apps/agent` 定位为独立的 CLI 工具与 Agent 核心模式实践，尚未直接接入 `apps/studio` 前端界面，后续可沿以下方向演进：

1. **打通“策划 → 落库”闭环**：将 `plan_storyboard` 注册为 `ProducerAgent` 的一个工具，或补充“创建项目（`POST /api/projects`）+ 保存导播稿/场景草稿（`PUT /api/projects/:id/draft`）”工具，实现一句话直接创建完整项目。
2. **补全分镜写入字段**：`add_shots_to_project` 目前仅向模型暴露了 `title`、`prompt`、`durationSec` 三个字段，后续可扩展 `camera`、`sceneId`、`note` 等导演控制字段，与 `PlannedShot` 完全对齐。
3. **接入生成与编排动作**：补充触发单镜生成、尾帧续作、母版合成等后端接口工具，并针对写操作/计费操作增加人工确认机制（Human-in-the-loop）。
4. **服务化与前端集成**：在 `apps/agent` 外层封装 FastAPI + SSE 接口（复用 `on_tool_call` / `on_tool_result` 流式推送工具执行过程），由 `apps/studio` 或后端网关统一接入。
