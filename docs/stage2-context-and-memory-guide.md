# 第二阶段学习资料：上下文工程与记忆管理

本文面向 `SayAi` 项目的 `apps/agent` 模块，系统梳理第二阶段「上下文工程与记忆管理」的核心原理、工程取舍与落地路径。全文分为三个核心模块：会话检查点（Checkpointing）、上下文预算控制与压缩、检索增强生成（RAG），并全部结合当前 `ProducerAgent` 的实际代码展开。

---

## 1. 背景、现状与本阶段目标

在第一阶段完成 ReAct 工具调用循环、Pydantic 参数契约和人机协同确认之后，`apps/agent` 已经能够完成从创意策划到项目写入的完整链路。但在真实多轮使用场景下，当前实现存在三个直接制约可用性的结构性短板：

1. 会话状态完全依赖进程内存。在 `apps/agent/src/sayai_agent/agents/producer.py` 中，对话历史仅存放在实例属性 `self.messages` 中；在 `apps/agent/src/sayai_agent/server.py` 中，所有活跃会话仅存放在全局内存字典 `SESSIONS` 中。一旦命令行退出、HTTP 服务重启或进程异常终止，全部历史上下文和挂起的人工确认状态都会丢失，也无法查看历史节点或回滚到某一轮重新尝试。
2. 上下文窗口随轮次持续膨胀。每调用一次 `plan_storyboard`，工具都会返回包含导播稿、口播稿、场景定义和多个分镜的完整 JSON；每调用一次 `get_project_detail`，又会拉取整个项目的分镜与任务列表。这些大段 JSON 全部原样追加进 `self.messages`，随着多轮对话推进，单次请求发送的词元（Token，大语言模型切分文本和计算费用的最小基本单位）迅速增长，既推高接口费用与响应延迟，也会引发「中间信息迷失」（Lost in the Middle，指模型对超长上下文开头和结尾的关注度较高，而对中间段落的信息提取与指令遵循能力明显下降的现象）。
3. 列表类工具采用全量加载模式。目前 `apps/agent/src/sayai_agent/tools/handlers.py` 中的 `list_assets` 和 `list_projects` 会将工作区里的全部素材与项目一次性返回给模型。当角色设定、风格模板和历史分集逐渐增多时，把所有无关条目全部放入上下文既浪费窗口预算，也会干扰模型对当前创意的准确判断。

本阶段的目标是将 `ProducerAgent` 从「内存里的单次对话脚本」升级为「具备持久化记忆、预算控制和按需召回能力的工程化 Agent」。改造后的单轮执行链路如下：

```mermaid
flowchart TD
    A["用户输入与 session_id"] --> B["从 SQLite 加载检查点历史"]
    B --> C["构建本次请求上下文视图<br/>（估算 Token 并在超限时压缩早期工具结果）"]
    C --> D["发起大模型推理"]
    D --> E{"是否发起工具调用？"}
    E -- "否：直接回复" --> F["写入 assistant 消息并保存检查点"]
    E -- "是：执行工具" --> G["按需调用检索工具<br/>（search_assets / search_projects）或业务工具"]
    G --> H["写入 assistant(tool_calls) 与 tool 结果<br/>并持久化检查点"]
    H --> C
```

---

## 2. 会话检查点（Checkpointing）与 SQLite 持久化

### 2.1 核心概念与问题定义

会话检查点（Checkpointing）是指将 Agent 在执行过程中每一轮或每一步产生的对话消息与中间运行状态，按顺序持久化到外部存储介质中的机制。它解决的不仅是「把聊天记录存下来以便下次接着聊」，还包括以下三类工程需求：

- 断点恢复：命令行重启或 `sayai-agent-server` 重新启动后，传入相同的 `session_id` 即可恢复之前的完整上下文。
- 过程审计与状态查看：能够查看某一会话在第几轮调用了哪些工具、工具返回了什么结果，便于排查模型决策失误。
- 状态回溯（Rollback / Time Travel）：当某一轮的策划方向不理想或工具执行偏离预期时，可以回退到之前某个检查点，从该节点重新对话，而不需要重头开始。

在 `ProducerAgent` 中落地检查点时，必须尊重一条关键协议约束：OpenAI 兼容接口规定，每一条包含 `tool_calls` 的 `assistant` 消息，后面必须紧跟所有对应 `tool_call_id` 的 `role="tool"` 消息，且顺序与编号一一对应。如果只保存最终的用户提问与助理文本回复，恢复后模型会忘记自己曾查询过哪些 `project_id` 或执行过什么写操作；如果把不完整的半截工具调用状态留作恢复起点，下一次请求大概率会直接触发接口的协议校验报错。

### 2.2 存储介质选型与取舍

针对本地工作室场景，常见的持久化方案有以下三种：

| 方案 | 优点 | 缺点与代价 | 适用结论 |
| --- | --- | --- | --- |
| 本地 JSON 文件（每会话一个文件） | 实现直观，无需建表 | 每次更新需整文件覆写，进程中断易损坏文件；按轮次查询、过滤和回滚逻辑繁琐 | 不推荐用于多步检查点 |
| SQLite（Python 标准库 `sqlite3`） | 零外部服务依赖、支持事务原子性、支持索引查询与局部回滚、单文件易于备份 | 单机文件写入存在锁竞争，不适合多节点分布式高并发写入 | 推荐：最契合 SayAi 本地单机架构 |
| PostgreSQL / Redis | 支持多实例共享与高并发 | 需要额外部署和运维数据库服务，增加本地启动门槛 | 现阶段过重，暂不引入 |

在 SQLite 中启用预写式日志模式（WAL，Write-Ahead Logging，SQLite 的一种日志机制，将修改先写入独立日志文件，允许读操作与写操作并发执行），可以有效降低 HTTP 服务同时处理查询与写入时的锁冲突。

### 2.3 数据模型设计：消息流水与轮次边界

设计表结构时，有两种常见思路：

- 思路 A（全量快照模式）：每完成一轮，将整个 `self.messages` 列表序列化为一份 JSON 存入一行。优点是回滚时直接读取目标行即可；缺点是随着轮次增加，存储体积呈平方级增长，且难以针对单条工具消息做统计或定向检索。
- 思路 B（消息流水 + 轮次编号模式）：每条消息占一行，通过 `turn_index`（轮次编号）和 `seq`（会话内自增序号）标识顺序，并用 `is_active` 软删除标记支持回滚。优点是写入增量极小、结构清晰、既能恢复完整历史也能统计各轮 Token 消耗；缺点是读取时需要按 `seq` 排序重组列表。

推荐在 SayAi 中采用思路 B。参考表结构设计如下：

```sql
-- 会话主表：记录会话元信息与最近活跃时间
CREATE TABLE IF NOT EXISTS sessions (
    session_id TEXT PRIMARY KEY,
    title TEXT DEFAULT '',
    model TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 检查点消息表：按序记录每一条消息与所属轮次
CREATE TABLE IF NOT EXISTS session_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    turn_index INTEGER NOT NULL,      -- 第几轮对话（0 表示 system 提示词，用户每发一次新指令递增 1）
    seq INTEGER NOT NULL,             -- 会话内严格递增的消息序号
    role TEXT NOT NULL,               -- system / user / assistant / tool
    message_json TEXT NOT NULL,       -- 完整的 OpenAI 消息字典 JSON
    token_estimate INTEGER DEFAULT 0, -- 估算 Token 数，供预算控制与统计使用
    is_active INTEGER NOT NULL DEFAULT 1, -- 1 为有效，0 为已回滚失效
    created_at TEXT NOT NULL,
    FOREIGN KEY (session_id) REFERENCES sessions(session_id)
);

CREATE INDEX IF NOT EXISTS idx_session_messages_lookup
    ON session_messages (session_id, is_active, seq);
```

如果希望 `server.py` 重启后，前端尚未点击的「人工确认卡片」依然有效，还可以额外增加一张 `pending_confirmations` 表，持久化 `confirmation_id`、`session_id`、`tool_call_id`、`tool_call_name`、`validated_args_json`、`remaining_tool_calls_json` 与 `expires_at`，替代当前工具注册表里的内存字典。

### 2.4 回滚（Rollback）与协议完整性边界

实现「回滚到第 $N$ 轮」时，本质上是把该会话中 `turn_index > N` 的记录置为 `is_active = 0`（或直接删除，若需支持「撤销回滚」则推荐软标记）。同时必须处理两个关键边界条件：

1. 只能回滚到完整轮次结束后的状态。假设第 3 轮中，模型发起了 `create_project` 人工确认并处于挂起状态，此时第 3 轮尚未闭合。若用户选择回滚到第 2 轮，必须同步清理该会话下所有未处理的待确认记录，避免旧的 `confirmation_id` 稍后被误提交，把孤立的 `role="tool"` 写进已回滚的历史中。
2. 禁止回滚掉 `turn_index = 0` 的 `system` 消息。如果系统提示词在代码迭代中更新了，恢复历史会话时有两种策略：保留该会话创建时的旧 `system` 消息（保证复现性），或始终使用代码中最新的 `SYSTEM_PROMPT` 覆盖索引 0（保证新规则即时生效）。开发学习阶段推荐后者，但需在文档中明确这一约定。

### 2.5 在 SayAi 中的落地步骤

1. 新增持久化模块 `apps/agent/src/sayai_agent/storage/checkpoint.py`，封装 `CheckpointStore` 类，提供 `ensure_session`、`append_message`、`load_messages`、`list_turns`（展示每一轮的用户输入、调用过的工具列表与最终回复摘要）以及 `rollback_to_turn(session_id, target_turn)` 方法。
2. 改造 `ProducerAgent.__init__`，接收可选参数 `session_id: str | None = None` 与 `store: CheckpointStore | None = None`。当传入已存在的 `session_id` 时，从数据库加载历史消息初始化 `self.messages`；在 `run`、`run_turn`、`_process_tool_calls` 与 `resume_after_confirmation` 中，每当向 `self.messages` 追加消息时，统一通过一个内部方法（如 `_append_message`）同步写入 SQLite。
3. 改造命令行入口 `apps/agent/src/sayai_agent/cli/chat.py`：增加 `--session-id` 参数用于恢复指定会话；在交互循环中支持内置指令（如 `/sessions` 查看历史会话、`/history` 查看当前会话各轮次摘要、`/rollback <轮次号>` 回滚到指定轮次）。
4. 改造 HTTP 服务 `apps/agent/src/sayai_agent/server.py`：`_get_or_create_agent(session_id)` 在内存缓存未命中时，先从 `CheckpointStore` 恢复历史会话再放回缓存；新增 `GET /agent-api/sessions/{session_id}/turns` 与 `POST /agent-api/sessions/{session_id}/rollback` 接口供后续前端对接。

---

## 3. 上下文工程与预算控制（Context Compression）

### 3.1 核心概念与膨胀成因

上下文工程（Context Engineering）是指在调用大语言模型前，对输入窗口内的所有信息（系统提示词、工具定义、对话历史、工具返回值、外部检索资料）进行系统性的筛选、编排与压缩，使模型在有限的上下文窗口内，以可控的成本获得最高信噪比的决策依据。

虽然现代模型提供了 64K 甚至 128K Token 的上下文窗口，但在 Agent 应用中依然必须做主动预算控制，原因有三点：

1. 成本随轮次累积。大语言模型接口是无状态的，每次推理都需要把完整的 `messages` 重新发送一遍。如果第 1 轮的工具返回占用了 4000 Token，后续每进行 10 次推理步骤，这 4000 Token 就会被重复传输并计费 10 次。
2. 推理延迟上升。输入上下文越长，模型完成首轮预填充计算（Prefill，模型一次性处理全部输入提示词的计算阶段）所需的时间越长，用户等待时间随之变长。
3. 注意力稀释。在 `ProducerAgent` 中，早期某次 `plan_storyboard` 的废弃草稿、早已被覆盖的 `get_project_detail` 旧快照，与最新状态混杂在同一上下文里，容易导致模型混淆旧分镜与新分镜，甚至引用已经过时的字段。

### 3.2 Token 统计与估算策略

在实施压缩前，需要先回答「当前上下文有多大、何时触发压缩」。常见度量方式对比如下：

| 方式 | 准确度 | 成本与依赖 | 适用场景 |
| --- | --- | --- | --- |
| 字符数启发式估算 | 中等（误差约 15%~25%） | 零依赖，纯 Python 计算 | 快速原型、不依赖特定分词器的预算预警 |
| 本地分词器（如 `tiktoken`） | 较高（对 DeepSeek/OpenAI 系列近似准确） | 需安装额外包，首次加载需词表 | 对预算控制精度要求较高的工程项目 |
| 接口返回的 `response.usage` | 完全精确（真实计费口径） | 只能在请求返回后获取，属于事后指标 | 用于日志监控、成本统计以及校准本地估算系数 |

对于 `SayAi` 现阶段，推荐采用「事前本地估算 + 事后 `usage` 校准」的组合：

- 事前估算：区分 ASCII 字符与非 ASCII 字符（中文汉字等）进行加权计算。经验上，中文大约每 1 个汉字消耗约 0.6~1.0 个 Token（不同词表差异较大，保守预算时可按 1 个汉字约 1.2 Token 估算，避免低估），英文与 JSON 符号大约每 4 个字符消耗 1 个 Token，每条消息再叠加约 4~8 Token 的协议结构开销。同时不要忽略 `TOOL_DEFINITIONS` 本身也会占用固定预算（约 1000~2000 Token）。
- 事后记录：在 `producer.py` 拿到 `response` 后，读取 `response.usage.prompt_tokens` 并记录日志，观察本地估算值与真实值的偏差，微调估算系数即可。

### 3.3 四种上下文压缩策略与取舍

当上下文估算 Token 超过预设阈值（例如设置软阈值 `max_context_tokens = 8000` 或 `12000` 进行练习观察）时，可选择的压缩策略包括：

1. 滑动窗口截断（Sliding Window）：仅保留 `system` 消息和最近 $K$ 轮对话，直接丢弃更早的轮次。实现最简单且无额外模型调用，但代价是彻底遗忘早期建立的关键事实（例如第 1 轮新建项目的 `project_id` 或用户确定的画面基调）。
2. 工具结果定向压缩（Tool Result Compaction）：观察 `ProducerAgent` 的消息分布可以发现，用户提问和助理总结通常只有几十到几百字，真正占据 80% 以上篇幅的是 `role="tool"` 里的 JSON（特别是 `plan_storyboard`、`get_project_detail`、`list_assets`）。该策略保留较早轮次的 `user` 和 `assistant` 文本，仅把超过最近 $K$ 轮的冗长 `tool` 消息替换为简短的结构化摘要。例如，把 3000 字符的 `plan_storyboard` 返回值压缩为：
   `{"summary": "已生成分镜方案《雨夜霓虹》，共 4 个分镜，3 个场景（已省略详细 prompt 与导播稿正文）"}`。
3. 滚动摘要（Rolling Summary）：当较早轮次累积过多时，专门调用一次大模型，将第 1 轮到第 $M$ 轮的完整对话总结成一段「阶段性工作备忘录」（明确要求保留所有项目 ID、分镜 ID、已确认的创作约束和未完成事项），再将这段摘要插入 `system` 提示词之后，替代被折叠的早期轮次。代价是会增加一次模型调用延迟与少量费用，且存在摘要遗漏精确编号的风险。
4. 外部引用化（Handle / Artifact Pattern）：这与项目内 [06.Long_Json_to_LLM.md](file:///Users/yanjiachuan/Desktop/SayAi/md/06.Long_Json_to_LLM.md) 讨论的思路一致——工具本身在返回超大结构时，把全文写入缓存或数据库，只把精简摘要与引用 ID 返回给模型，从源头减少上下文膨胀。

对于本阶段练习，最稳妥且效果立竿见影的方案是「策略 2（基于规则的工具结果定向压缩）为主，策略 3（可选的早期轮次摘要）为辅」。规则压缩确定性高、零额外延迟、不会把关键 `project_id` 摘要丢掉，非常适合作为第一道防线。

### 3.4 关键工程原则：视图分离与原子配对

在实现上下文压缩时，有两条必须严格遵守的工程原则，否则会引入难以排查的线上故障：

1. 存储层与推理视图分离。SQLite 检查点表中保存的永远是「未经压缩的原始消息」（Source of Truth，单一事实来源），这样前端展示完整历史、开发者排查问题、或者用户回滚历史时都不会丢失细节。压缩逻辑只作用于「发给大模型之前构建的请求消息列表（Working Context）」，即 `build_model_messages(raw_messages, budget)`，原列表保持只读或仅附加缓存摘要，不做破坏性覆盖。
2. 工具调用组的原子性保护。OpenAI 聊天协议要求 `assistant`（含 `tool_calls`）与随后全部对应的 `role="tool"` 消息必须成组出现。如果按单条消息做切片截断，一旦把 `assistant(tool_calls)` 切掉而留下了 `tool` 消息，或者保留了 `assistant(tool_calls)` 却删掉了它的某个 `tool` 回复，API 会直接返回 `400 Bad Request`。因此，任何裁剪或折叠操作都必须以「轮次（Turn）」或「工具调用原子组」为单位进行：
   - 对较早轮次的 `tool` 消息做内容替换（把长 JSON 替换成短摘要字符串，但保留 `role="tool"` 和原 `tool_call_id`），协议结构完全合法，风险最低；
   - 如果要彻底折叠整段早期轮次为一条滚动摘要，必须整轮移除（包含该轮的 `user`、中间全部 `assistant(tool_calls)` + `tool` 对以及最终 `assistant` 回复），不可半轮截断。

```text
原始历史（SQLite 完整保留）
├── [Turn 0] system（永久保留）
├── [Turn 1] user -> assistant(tool_calls) -> tool(3500 tokens) -> assistant
├── [Turn 2] user -> assistant(tool_calls) -> tool(2800 tokens) -> assistant
├── [Turn 3] user -> assistant(tool_calls) -> tool(1200 tokens) -> assistant   ← 最近 2 轮完整保留
└── [Turn 4] user -> ...（当前正在推理）                                       ← 最近 2 轮完整保留

送入大模型的请求视图（超过预算阈值时动态生成）
├── [Turn 0] system（原样保留）
├── [Turn 1] user -> assistant(tool_calls) -> tool(已压缩为 80 tokens 摘要) -> assistant
├── [Turn 2] user -> assistant(tool_calls) -> tool(已压缩为 60 tokens 摘要) -> assistant
├── [Turn 3] 完整保留
└── [Turn 4] 完整保留
```

### 3.5 在 SayAi 中的落地步骤

1. 新增上下文管理模块 `apps/agent/src/sayai_agent/context/budget.py`，实现：
   - `estimate_message_tokens(msg)` 与 `estimate_messages_tokens(messages)`：估算单条消息和整组消息的 Token 数量；
   - `summarize_tool_content(tool_name, raw_content)`：针对 `plan_storyboard`、`get_project_detail`、`list_assets`、`list_projects`、`add_shots_to_project` 编写结构化摘要函数（保留 ID、名称、数量与错误状态，裁去长文本字段），对其他超长工具返回做安全头尾截断兜底；
   - `prepare_context_messages(messages, max_tokens, keep_recent_turns=2)`：按轮次分组，未超阈值时原样返回；超阈值时从最早轮次开始依次压缩工具结果，若压缩全部旧工具结果后仍超阈值，再按整轮折叠为滚动摘要（或按配置移除最早整轮并保留摘要提示）。
2. 在 `ProducerAgent.run` 与 `ProducerAgent.run_turn` 中，调用 `self.client.chat.completions.create` 之前，先调用 `prepare_context_messages` 生成 `request_messages`，并将 `request_messages` 传入接口，而不是直接传入全量 `self.messages`。
3. 记录可观测日志：每次触发压缩时，在终端或日志中打印压缩前后的估算 Token 数、被压缩的工具消息条数，以及接口返回的 `response.usage.prompt_tokens`，便于直观验证压缩效果。

---

## 4. 检索增强生成（RAG）与按需记忆召回

### 4.1 核心概念与问题场景

检索增强生成（Retrieval-Augmented Generation，简称 RAG）是指在信息量超过上下文承载能力、或信息分散在外部库中时，先通过检索引擎从知识库中召回与当前任务最相关的少量片段，再将这些片段交给大语言模型作为参考依据的架构模式。

在 `SayAi` 中，RAG 直接对应两类不断增长的工作区数据：

- 素材库（`/api/assets`）：包含角色设定、场景参考、风格模板等，每条素材带有 `kind`（类别）、`name`（名称）、`description`（详细视觉与性格描述）。
- 历史项目库（`/api/projects` 与 `/api/projects/{id}`）：包含过往策划过的项目名称、导播稿、口播稿与分镜提示词。

当素材库只有 5 条数据时，`list_assets` 全量返回毫无压力；当素材库增长到 80 条角色和风格设定时，全量返回会消耗数千 Token，且模型容易在众多相似角色之间发生张冠李戴。引入检索机制后，当用户说「帮我策划一个赛博朋克雨夜侦探追凶的短片」，Agent 只需召回与「赛博朋克、雨夜、侦探」最相关的 3 至 5 条角色与场景设定即可。

### 4.2 检索技术演进：关键词检索、向量检索与混合检索

实现检索主要有三条技术路径，学习阶段建议先彻底掌握前两种，再理解如何融合：

#### 1. 关键词全文检索（BM25 / SQLite FTS5）

BM25 是一种经典的信息检索相关性评分算法，核心思想是：查询词在某条文档中出现次数越多，相关性越高；如果该词在所有文档中都非常常见（例如「镜头」「画面」），权重会降低；同时对过长文档做长度归一化惩罚。

SQLite 原生内置了 FTS5（Full-Text Search 5，全文检索虚拟表模块），直接支持 BM25 排序。需要注意的一点是：SQLite FTS5 默认分词器按空格和标点切分，对英文效果很好，但对连续中文句子无法自动分词。针对中文场景，有两种零外部服务的轻量处理方式：

- 使用 SQLite FTS5 的 `trigram`（三元组，将字符串按连续 3 个字符切片建立索引）分词器，或者在 Python 中使用轻量中文分词（如 `jieba`）或按字/双字切分后以空格拼接再写入 FTS5 表。
- 优点：零外部 API 费用、毫秒级响应、完全离线可用，对精确角色名（如「林探长」）、项目编号匹配极准。
- 缺点：无法理解字面不同但语义相近的表达（例如搜「复古胶片感」无法命中只写了「王家卫霓虹抽帧」的素材）。

#### 2. 向量相似度检索（Embedding + Cosine Similarity）

文本嵌入（Embedding）是指通过专门的嵌入模型，将一段自然语言文本转换为固定维度的浮点数向量（例如 1024 维或 1536 维数组），使语义相近的文本在向量空间中彼此靠近。检索时，将用户的查询语句也转为向量，然后计算查询向量与库中每条素材向量的余弦相似度（Cosine Similarity，衡量两个向量方向一致性的指标，公式为 $\cos(\theta) = \frac{\mathbf{A} \cdot \mathbf{B}}{\|\mathbf{A}\|\|\mathbf{B}\|}$，结果越接近 1 表示语义越相近），按得分从高到低取前 $K$ 条（Top-K）。

对于几百到几千条本地素材与历史项目，完全不需要部署独立的向量数据库（如 Milvus、Qdrant）。直接把向量序列化后存在本地 SQLite 中，查询时在内存里做线性扫描计算余弦相似度（纯 Python 或 `numpy`），数千条向量的计算耗时通常在几毫秒以内，工程复杂度极低。

- 优点：擅长处理抽象风格、氛围、情绪和同义词召回。
- 缺点：需要调用支持 Embedding 的模型接口（注意：DeepSeek 官方标准聊天接口目前不提供独立的 Embedding 接口，需配置其他兼容 OpenAI Embedding 协议的模型，例如阿里云百炼 DashScope 的 `text-embedding-v3`/`v4`、OpenAI 的 `text-embedding-3-small`，或使用本地开源嵌入模型）；另外对精确编号和罕见专有名词的区分度不如关键词检索。

#### 3. 混合检索（Hybrid Search）

将关键词检索（擅长字面精确命中）与向量检索（擅长语义泛化）结合，使用倒数排名融合（RRF，Reciprocal Rank Fusion）合并两路结果。对于任意一条候选素材 $d$，其融合得分为：

$$\text{RRF}(d) = \frac{1}{k + \text{rank}_{\text{keyword}}(d)} + \frac{1}{k + \text{rank}_{\text{vector}}(d)}$$

其中平滑常数 $k$ 通常取 60。RRF 不要求两路检索的原始分数在同一量纲上，只需按各自排名即可完成稳健融合。

### 4.3 接入 Agent 的架构决策：工具化 RAG 与前置注入

将 RAG 接入 `ProducerAgent` 时，有两种触发时机可供选择：

- 前置自动注入（Passive RAG）：用户每发一条消息，代码都在调大模型之前自动做一次检索，把 Top-K 素材拼进提示词。缺点是当用户只是问「现在有哪些视频供应商可用」或「把第 2 镜时长改成 6 秒」时，强行注入无关素材反而会污染上下文并浪费 Token。
- 工具化检索（Agentic RAG）：将检索能力封装为标准工具（例如 `search_assets`、`search_projects`），注册到 `TOOL_SPECS` 中，并在 `SYSTEM_PROMPT` 里引导模型：当需要为当前创意挑选角色、场景或参考历史项目时，优先调用检索工具按关键词或语义查询，而不是全量拉取。

在 `SayAi` 中优先采用工具化检索（Agentic RAG），理由如下：

1. 与现有的 `TOOL_SPECS` + Pydantic 参数契约体系无缝衔接，只需新增工具模型与处理函数，不需要破坏现有的对话循环结构。
2. 模型可以根据对话意图自主构造更精准的检索词（例如用户说「做个像上次那样的古风短片」，模型会先调用 `search_projects(query="古风")` 而不是拿整句口语去搜），必要时还可以连续换词二次检索。
3. 保留原有 `list_assets` 与 `list_projects` 但限制默认返回条数（例如增加 `limit` 参数或仅返回精简字段），作为用户明确要求「列出全部项目」时的兜底工具。

### 4.4 索引构建、切分与同步策略

在落地检索时，有三个容易忽略的工程细节：

1. 索引文本构造（Document Formatting）：不要只对 `name` 建索引，应将结构化字段拼接成富含语义的自然语言片段。例如一条素材的索引文本可构造为：`"[角色] 名称：林深；描述：穿着深灰色风衣的赛博朋克私家侦探，冷峻短发，右眼带微弱蓝光义体"`。同时在元数据列保留 `kind`，支持按类别做前置过滤（Metadata Filtering，例如只检索 `kind="character"` 的角色素材）。
2. 粒度控制与切分（Chunking）：素材条目本身较短，适合整条作为单个检索单元；但历史项目包含导播稿和大量分镜，如果把整集内容揉成一条文本，语义会被平均稀释。建议拆分为「项目概览单元（项目名 + 导播稿摘要）」与「分镜单元（所属项目 ID + 镜头标题 + 提示词 + 备注）」两级索引。
3. 增量同步机制：后端数据存储在 SayAi API 服务中，Agent 侧维护本地检索索引（SQLite）时，每次调用检索前可以轻量拉取素材/项目摘要列表，对比每条记录的内容哈希（Content Hash，如 SHA-256）或 `updatedAt` 时间戳，仅对新增或变更的条目重新生成索引与向量，已删除的条目同步清理。这样既避免数据陈旧，又避免重复调用 Embedding 接口。

### 4.5 在 SayAi 中的落地步骤

1. 在 `apps/agent/src/sayai_agent/retrieval/` 目录下新建检索模块（如 `index.py`）：
   - 第一步先实现基于 SQLite FTS5（或中文分词 + BM25）的关键词检索，确保零外部依赖即可跑通全流程；
   - 第二步抽象出 `Embedder` 接口，接入向量检索（可使用兼容 OpenAI 协议的 Embedding 服务或本地模型），并将向量存入 SQLite 的 `retrieval_docs` 表；
   - 第三步实现 RRF 混合排序，将关键词召回与向量召回合并输出 Top-K。
2. 在 `tools/schemas.py` 中新增 `SearchAssetsArgs(query: str, kind: str | None = None, top_k: int = 5)` 与 `SearchProjectsArgs(query: str, top_k: int = 5)`，风险等级均为 `ToolRiskLevel.READ_ONLY`。
3. 在 `tools/handlers.py` 与 `tools/definitions.py` 中注册 `search_assets` 与 `search_projects`，并更新 `ProducerAgent` 的 `SYSTEM_PROMPT`，明确指示模型在素材或项目较多时优先使用检索工具按需加载相关条目。

---

## 5. 推荐实施顺序与自测验收清单

三个模块之间存在天然的依赖顺序，建议按以下三个迭代依次推进，每完成一步即做独立验证：

### 第一步：会话检查点持久化（打牢状态底座）

- 重点验证点：
  1. 启动 `sayai-chat --session-id demo-1`，进行两轮对话（含一次工具调用），输入 `exit` 退出；再次执行 `sayai-chat --session-id demo-1`，询问「刚才我们讨论的项目叫什么」，确认模型能准确回忆。
  2. 在 `demo-1` 进行到第 3 轮后，执行回滚到第 1 轮，确认第 2、3 轮的历史不再影响后续回答，且调用大模型接口不会报 `tool_call_id` 缺失错误。
  3. 在 HTTP 模式下触发一次人工确认挂起后，尝试回滚会话，确认旧的 `confirmation_id` 已被清理且无法再次提交。

### 第二步：上下文预算控制与压缩（控制成本与窗口）

- 重点验证点：
  1. 将测试用的预算阈值临时调低（例如 `max_tokens = 2500`，`keep_recent_turns = 1`），连续触发两次 `plan_storyboard` 或 `get_project_detail`。
  2. 核对日志输出：确认第 1 轮的冗长 `role="tool"` JSON 在发给模型前已被替换为简短摘要，估算 Token 数明显下降，而最近 1 轮的完整详情依然保留。
  3. 核对 SQLite 数据库：确认持久化表中保存的仍是未经压缩的原始消息，存储层与推理视图互不污染。

### 第三步：素材库与历史项目检索（按需召回）

- 重点验证点：
  1. 准备 15 至 30 条涵盖不同题材（如科幻赛博朋克、古风武侠、都市治愈、美食记录）的测试素材或历史项目。
  2. 向 `ProducerAgent` 提出具体创意需求，观察工具调用日志：确认模型主动调用了 `search_assets(query=...)` 而非把全部素材一次性拉进上下文，且返回的前 3 至 5 条结果与当前创意高度相关。
  3. 修改某条素材的描述后再次检索，确认增量同步逻辑能及时刷新索引并召回更新后的内容。

---

## 6. 核心术语速查表

| 术语 | 含义与在 SayAi 中的作用 |
| --- | --- |
| Checkpointing（会话检查点） | 按轮次或步骤将消息与运行状态持久化到 SQLite，支撑断点恢复、过程审计与历史回滚 |
| WAL（预写式日志） | SQLite 的日志模式，允许读操作与写操作并发执行，减少本地并发访问冲突 |
| Token（词元） | 大语言模型切分文本和计费的基本单位，决定上下文窗口上限与调用成本 |
| Lost in the Middle（中间信息迷失） | 上下文过长时模型对中间段落信息关注度下降的现象，是推动上下文压缩的核心原因之一 |
| Context Engineering（上下文工程） | 在请求模型前对提示词、历史与工具结果进行筛选、组织与压缩的系统性方法 |
| RAG（检索增强生成） | 先从外部知识库召回最相关片段再注入模型上下文的架构，避免全量加载无关数据 |
| BM25 / FTS5 | 经典关键词相关性评分算法及 SQLite 内置全文检索模块，适合离线精确词召回 |
| Embedding（文本嵌入） | 将文本映射为语义向量的技术，使意思相近但用词不同的内容能够通过余弦相似度被召回 |
| RRF（倒数排名融合） | 按多路检索结果的排名位置加权合并的算法，用于融合关键词检索与向量检索结果 |
