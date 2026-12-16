# SayAi Agent 工具三档风险分级设计说明

本文梳理 `apps/agent` 工具层三档风险分级机制的设计背景、核心原理、关键取舍以及当前代码落地情况，用于统一工具安全管控的认知与维护标准。

## 一、背景与改造前的问题

在引入风险分级之前，工具安全拦截仅依赖 `registry.py` 中的一个集合 `TOOLS_REQUIRING_CONFIRMATION` 做二元判断，只能区分某个工具“需要确认”或“不需要确认”。随着工具数量增加，这种做法暴露出两处局限：

1. 无法区分不同性质的风险：修改本地项目数据（如新建项目、写入分镜）与调用第三方接口产生实际费用（如发起视频生成任务）虽然都需要人工确认，但后果轻重差异很大。仅有布尔开关时，前端确认卡片和终端提示无法针对计费操作展示更强的警示。
2. 工具定义与确认名单分离：工具名称、描述、参数结构、执行函数与确认集合分散维护，新增写操作或计费工具时，一旦遗漏更新确认名单，高风险工具就会被直接放行。

## 二、核心设计方案

改造包含两项核心调整：将工具元数据收拢到统一注册规格中，以及用三档枚举替代原有的二元名单。

### 1. 统一工具注册规格

在 `apps/agent/src/sayai_agent/tools/definitions.py` 中引入不可变数据类 `ToolSpec`，将每个工具的名称、功能描述、用于校验调用参数的 Pydantic 入参模型（Pydantic 是 Python 中用于数据建模与运行时类型校验的库）、处理函数和风险等级 `risk_level` 集中声明在 `TOOL_SPECS` 清单中。

所有工具规格以 `TOOL_SPECS` 作为唯一配置来源：大模型所需的 Function Calling 工具说明书由 `ToolSpec.args_model` 自动生成，执行时的参数校验与风险判定均读取同一份 `ToolSpec`，避免多处配置不一致。

### 2. 三档风险枚举

在 `apps/agent/src/sayai_agent/tools/schemas.py` 中定义枚举 `ToolRiskLevel`（枚举用于将字段取值限定在固定集合内，防止拼写错误或出现未定义档位），并配套中文标签映射 `RISK_LEVEL_LABELS`：

| 风险等级 | 枚举值 | 中文标签 | 当前覆盖工具 | 执行策略 |
| --- | --- | --- | --- | --- |
| 只读查询 | `read_only` | 只读查询 | `list_projects`、`plan_storyboard`、`get_project_detail`、`list_assets`、`list_providers` | 不修改本地数据也不触发外部计费，默认自动执行 |
| 本地写入 | `local_write` | 本地写入 | `create_project`、`add_shots_to_project`、`save_project_draft` | 会改动本地项目数据，执行前必须人工确认 |
| 外部计费 | `external_billing` | 外部计费 | `generate_shot_video` | 会调用第三方模型并产生费用，执行前必须人工确认，并附加醒目计费提示 |

## 三、关键机制与概念澄清

### 1. `risk_level` 由谁提供

`risk_level` 由编写和注册工具的开发者直接静态写在 Python 代码中（即 `apps/agent/src/sayai_agent/tools/definitions.py` 的 `TOOL_SPECS` 清单里），既不是在独立的网页管理后台里配置，也不是由大模型在调用时生成，更不是程序在运行时自动识别。

这样设计基于三个约束：

- 工具的风险性质在编写处理函数时就已经确定，注册时同步标注最准确。
- 风险分级属于安全边界控制，不能交由大模型决定；若允许模型在调用参数中自行声明风险等级，一旦发生误判或提示词注入，确认机制就会失效。
- 将 `risk_level` 设为 `ToolSpec` 的必填字段（不提供默认值），可在代码加载阶段拦截遗漏定级的新增工具。

### 2. 确认开关如何由风险等级决定

是否需要人工确认不再单独维护手写名单，而是依据已声明的 `risk_level` 按固定规则直接判定：只要工具的风险等级不等于 `ToolRiskLevel.READ_ONLY`，即视为需要人工确认。

- `requires_confirmation(tool_call_name)` 函数直接判断 `spec.risk_level != ToolRiskLevel.READ_ONLY`。
- `TOOLS_REQUIRING_CONFIRMATION` 集合由 `TOOL_SPECS` 遍历生成，用于兼容需要集合形式读取敏感工具名单的调用方。

需要说明的是，部分早期文档和注释将这一关系表述为“由风险等级推导”。该说法源自软件设计中的“派生字段（derived property）”，指由一个已有字段按确定规则计算出另一个字段，而非程序在运行时自动推断工具风险。为减少歧义，后续文档与沟通中宜表述为“由风险等级直接决定”或“依据风险等级直接映射”。

### 3. 运行时数据流向

工具从注册到执行拦截、再到界面差异化提示的完整路径如下：

```mermaid
flowchart LR
    Def["definitions.py\n开发者静态标注 risk_level"]
    Check["registry.py\n判断 risk_level != read_only"]
    Auto["read_only\n直接自动执行"]
    Gate["local_write / external_billing\n暂停执行并携带 risk_level 与 risk_label"]
    UI["前端确认卡片 / 终端交互\n按风险等级展示差异化提示"]
    Exec["用户批准后执行\n或拒绝后取消并返回说明"]

    Def --> Check
    Check --> Auto
    Check --> Gate --> UI --> Exec
```

## 四、当前代码落地位置

该机制已在 `apps/agent` 中完成落地，涉及以下文件：

- `apps/agent/src/sayai_agent/tools/schemas.py`：定义 `ToolRiskLevel` 枚举与 `RISK_LEVEL_LABELS` 中文标签映射。
- `apps/agent/src/sayai_agent/tools/definitions.py`：定义 `ToolSpec`、`TOOL_SPECS` 与 `TOOL_SPEC_MAP`，完成全部 9 个工具的统一注册与风险定级。
- `apps/agent/src/sayai_agent/tools/registry.py`：提供 `get_tool_risk_level`、`get_risk_level_label`、`requires_confirmation`，并在 `request_tool_confirmation` 返回的确认载荷中附带 `risk_level` 与 `risk_label`。
- `apps/agent/src/sayai_agent/agents/producer.py` 与 `apps/agent/src/sayai_agent/cli/chat.py`：命令行确认回调读取 `risk_level`，在遇到 `external_billing` 时输出额外的外部计费提醒。

## 五、边界与待办

- 命令行与 HTTP 服务侧均已按三档风险分级完成拦截与载荷透传；其中 `apps/studio` 前端目前尚未接入 `/agent-api` 的 `tool_confirmation` 确认卡片渲染，后续对接时可直接消费载荷中的 `risk_level` 与 `risk_label` 区分本地写入与外部计费的提示样式。
- 新增工具时，必须在 `TOOL_SPECS` 中显式填写 `risk_level`，禁止通过跳过 `ToolSpec` 直接注册处理函数的方式绕过风险定级。
