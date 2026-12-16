# SayAi Agent 工具参数契约自动化与人机协同改造总结

本文总结 `apps/agent` 工具层与命令行执行链路的本阶段改造，重点覆盖两个核心机制：基于 Pydantic 的参数契约自动化，以及面向高风险工具的三档风险分级与人机协同（Human-in-the-Loop，简称 HITL，指 Agent 在执行高风险动作前主动暂停流程，将拟执行的操作参数交给人类审批，获批后再继续执行）。

## 1. 背景与改造前的问题

在本次改造之前，`apps/agent` 的工具层与命令行入口存在四个明显短板：

1. 策划字段在落库阶段丢失：`plan_storyboard` 产出的结构化分镜已经包含 `camera`（运镜路径）、`sceneId`（关联场景编号）与 `note`（导演备注），同时还产出 `directorScript`（导播稿）、`voiceoverScript`（口播稿）和 `scenes`（场景定义）。但原有 `add_shots_to_project` 仅暴露了 `title`、`prompt`、`durationSec` 三个字段，且缺少保存导播稿与场景草稿的工具接口，导致大量策划细节无法写入后端项目。
2. 工具说明书与入参校验脱节：传给大模型的工具说明书（以 JSON Schema 形式表达，即一种用 JSON 描述数据结构、字段类型、必填项与取值约束的标准规范）全部为手写字典；而执行工具前仅做了 `json.loads` 解析，未对字段类型、数值边界或枚举值做运行时校验，非法参数会直接透传至业务函数或后端接口。
3. 风险控制粒度单一：原有机制仅使用一个布尔集合 `TOOLS_REQUIRING_CONFIRMATION` 区分是否需要确认，无法区分「修改本地数据」与「调用第三方供应商产生实际费用」两种不同等级的风险，也未接入视频生成工具。
4. 命令行入口缺少人工确认闸门：HTTP 对话服务（`run_turn` / `resume_after_confirmation`）已具备暂停确认能力，但命令行入口 `ProducerAgent.run` 仍直接调用 `execute_tool`，绕过了高风险操作的审批环节。

## 2. 核心设计方案与关键取舍

### 2.1 参数契约自动化：单一数据源

本次改造引入 Pydantic（Python 中用于数据建模与运行时类型校验的库）作为工具入参的唯一定义来源：

- 所有工具入参模型继承自 `ToolArgsModel`，统一启用 `ConfigDict(extra="forbid")`，拒绝大模型传入未声明的额外字段。
- 复杂嵌套工具直接复用 `schemas/storyboard.py` 中已有的 `CameraPath` 与 `SceneDef`，避免同一套领域结构在策划层和工具层重复维护。
- 无参数工具（`list_projects`、`list_assets`、`list_providers`）共用一个 `EmptyArgs` 模型，不单独建空类；带参数的简单工具则各建一个轻量模型。这样做的取舍是：以极低的代码量换取全链路统一，使 `TOOL_DEFINITIONS` 的生成、执行前入参校验以及人工确认前的参数规范化全部走同一套逻辑，避免「一半手写字典、一半用模型」的割裂。
- 通过 `ToolSpec` 将每个工具的名称、说明、Pydantic 入参模型、处理函数与风险等级集中绑定在 `TOOL_SPECS` 清单中，由 `build_tool_definitions` 调用各模型的 `.model_json_schema()` 自动生成 `TOOL_DEFINITIONS`。

### 2.2 后端草稿保存的合并策略

SayAi 后端的 `PUT /api/projects/{id}/draft` 接口接收完整的 `Draft` 对象，如果只提交局部字段，后端校验逻辑会将未传字段重置为空。因此新增的 `save_project_draft` 工具采用「先读后写」策略：

1. 先调用 `GET /api/projects/{project_id}` 获取项目当前快照与已有分镜列表；
2. 仅覆盖本次传入的 `name`、`freePrompt`、`directorScript`、`voiceoverScript` 或 `scenes`，完整保留原有的 `shots`、`camera`、`delivery` 与 `timeline`；
3. 再调用 `PUT /api/projects/{project_id}/draft` 提交合并后的完整草稿。

### 2.3 三档风险分级与人机协同

在 `tools/schemas.py` 中定义 `ToolRiskLevel` 枚举，将全部 9 个工具按影响范围划分为三档：

| 风险等级 | 标识 | 覆盖工具 | 执行策略 |
| --- | --- | --- | --- |
| 只读查询 | `read_only` | `list_projects`、`get_project_detail`、`list_assets`、`list_providers`、`plan_storyboard` | 自动执行 |
| 本地写入 | `local_write` | `create_project`、`add_shots_to_project`、`save_project_draft` | 暂停并等待人工确认 |
| 外部计费 | `external_billing` | `generate_shot_video` | 暂停并等待人工确认，附加费用提示 |

`requires_confirmation` 与 `TOOLS_REQUIRING_CONFIRMATION` 均由风险等级自动推导（非 `read_only` 即需确认），不再单独手工维护名单。同时，`request_tool_confirmation` 返回的确认卡片载荷补充了 `risk_level` 与 `risk_label`，便于前端与终端按风险等级给出差异化提示。

### 2.4 命令行中断与恢复链路

在 `ProducerAgent.run` 中增加 `on_confirm` 回调参数，并提供默认的终端确认函数 `_default_terminal_confirm`（即使调用方未传回调，高风险工具也不会被跳过审批）。单次工具调用的执行顺序如下：

```text
大模型输出 tool_call
        │
        ▼
判断 requires_confirmation(fn_name)
        ├─ 只读工具 ──► execute_tool(approved=True) ──► 写回 role="tool" 消息
        │
        └─ 写操作 / 外部计费工具
                │
                ▼
        先执行 validate_tool_args（Pydantic 严格校验）
                ├─ 参数非法 ──► 不打扰用户，直接将字段级错误返回模型重试
                │
                └─ 参数合法 ──► 暂停循环，输出风险等级与格式化参数预览
                                        │
                                        ▼
                                等待用户在终端输入确认 [y/N]
                                        ├─ 同意 ──► execute_tool(approved=True)
                                        └─ 拒绝 ──► execute_tool(approved=False)
                                                        │
                                                        ▼
                                        将执行结果或取消说明写回 role="tool" 消息，恢复推理循环
```

把参数校验放在人工确认之前是一个关键设计：如果模型生成的参数本身就不合法（例如时长超出 4 至 15 秒范围或运镜枚举拼写错误），系统直接拦截并让模型自行修正，避免把明显错误的参数展示给用户审批。

## 3. 涉及的文件清单

- `apps/agent/src/sayai_agent/tools/schemas.py`（新增）：定义 `ToolRiskLevel`、`RISK_LEVEL_LABELS` 及全部工具的 Pydantic 入参模型。
- `apps/agent/src/sayai_agent/tools/handlers.py`（更新）：补全 `add_shots_to_project` 返回字段，新增 `save_project_draft` 与 `generate_shot_video` 处理函数。
- `apps/agent/src/sayai_agent/tools/definitions.py`（重构）：定义 `ToolSpec` 与 `TOOL_SPECS`，通过 `build_tool_definitions` 自动生成 `TOOL_DEFINITIONS` 与 `TOOL_SPEC_MAP`。
- `apps/agent/src/sayai_agent/tools/registry.py`（重构）：接入 `validate_tool_args` 严格校验，将风险分级接入确认判定与确认载荷，统一格式化 `ValidationError`。
- `apps/agent/src/sayai_agent/tools/__init__.py`（更新）：统一导出新增的规格、风险枚举与校验辅助函数。
- `apps/agent/src/sayai_agent/agents/producer.py`（更新）：更新 `SYSTEM_PROMPT`，在 `ProducerAgent.run` 中实现中断、参数预览与确认恢复逻辑。
- `apps/agent/src/sayai_agent/cli/chat.py`（更新）：实现终端确认交互 `_confirm_tool_call` 并接入 `ProducerAgent.run`。

## 4. 验证情况

在 `apps/agent` 环境下运行自动化校验脚本，以下检查全部通过：

1. `TOOL_DEFINITIONS` 自动生成全部 9 个工具，`add_shots_to_project` 的 Schema 正确包含 `title`、`prompt`、`durationSec`、`note`、`sceneId` 与 `camera` 嵌套定义。
2. 三档风险分级及 `TOOLS_REQUIRING_CONFIRMATION` 集合推导与预期完全一致。
3. 越界时长（`durationSec=99`）、非法运镜枚举（`camera.move="fly_away"`）以及未声明的额外字段均在调用处理函数前被拦截，并返回包含具体字段路径的错误说明。
4. `save_project_draft` 在更新导播稿、口播稿和场景草稿时，能够正确保留项目原有的分镜条目。
5. `ProducerAgent.run` 遇到 `generate_shot_video`（`external_billing`）时正确暂停并触发确认回调；用户拒绝后未向后端发起任何请求，且对话循环能正常恢复并给出答复。

## 5. 本地体验与后续演进建议

- 本地体验：在 `apps/agent` 目录执行 `uv run sayai-chat`，发起创建项目、保存导播稿、批量写入分镜或生成视频的指令，即可在终端看到风险分级提示与参数预览。
- 嵌套 `$defs` 兼容性观察：当前 Pydantic 生成的嵌套模型使用标准 JSON Schema `$defs`/`$ref` 引用；若后续接入其他对 `$ref` 支持较弱的模型，可在 `_build_parameters_schema` 中增加一层递归内联展开。
- 命令行与 HTTP 状态机收敛：当前 `run`（命令行同步回调）与 `run_turn`/`resume_after_confirmation`（HTTP 挂起恢复）各自清晰，若未来命令行也需要支持超时控制或跨进程恢复，可进一步让 `chat.py` 直接复用 `run_turn` 状态机。
