# SayAi Agent 深入学习路线

本文档整理了基于 SayAi 项目继续深入学习 Agent 工程的完整路线。路线从项目现有基础出发，划分为两个部分：主干篇（第一至第六阶段）覆盖所有 Agent 工程师都需要掌握的核心工程能力；进阶篇（第七至第十一阶段）面向生产治理、长期演化、长程自主运行、多模态交互与模型侧优化，可按个人方向选择深入。

## 当前起点与基线

截至本路线制定时，`apps/agent` 已在不依赖重框架的前提下完成了 Agent 开发的最小可行闭环：

- 结构化输出与校验自修复：`apps/agent/src/sayai_agent/schemas.py` 与 `planner.py` 实现了基于 Pydantic Schema 的分镜策划输出及校验失败自动重试。
- ReAct 工具调用循环：`apps/agent/src/sayai_agent/agent.py` 与 `tools.py` 实现了多轮对话上下文维护、工具分发路由、上下文裁剪、最大步数护栏以及初步的多工具串联（策划分镜、创建项目、批量写入分镜）。

SayAi 具备视频生成异步耗时、多供应商参数差异、多模态素材管理以及前后端完整架构等特点，适合作为后续工程实践的实验场。

## 整体路线图

```mermaid
flowchart TD
    Base["当前基线：结构化输出 + 手写 ReAct 循环"]

    subgraph Core["主干篇：应用层 Agent 工程核心（建议按顺序完成）"]
        S1["01 工具治理与人机协同"]
        S2["02 上下文工程与记忆管理"]
        S3["03 流式输出、服务化与可观测性"]
        S4["04 确定性工作流与异步任务编排"]
        S5["05 多 Agent 协作与多模态质检闭环"]
        S6["06 自动化评测与协议标准化"]
        S1 --> S2 --> S3 --> S4 --> S5 --> S6
    end

    subgraph Adv["进阶篇：生产治理与高阶方向（按方向选修）"]
        S7["07 安全边界、执行沙箱与成本治理"]
        S8["08 长期记忆架构与动态技能体系"]
        S9["09 后台长程执行与事件驱动架构"]
        S10["10 跨界交互与智能体互联"]
        S11["11 模型侧联合优化与轨迹后训练"]
    end

    Base --> S1
    S6 --> S7
    S6 --> S8
    S6 --> S9
    S6 --> S10
    S6 --> S11
```

## 目录索引

### 主干篇（`core/`）

1. [第一阶段：工具治理与人机协同](./core/01-tool-governance-and-hitl.md) — Pydantic 驱动工具契约、读写风险分级、高风险操作确认中断与恢复。
2. [第二阶段：上下文工程与记忆管理](./core/02-context-and-memory.md) — 会话检查点持久化、上下文窗口压缩、基础 RAG 检索素材与历史项目。
3. [第三阶段：流式输出、服务化与可观测性](./core/03-streaming-and-observability.md) — 流式工具调用、FastAPI 与 SSE 服务化、前端集成、结构化链路追踪。
4. [第四阶段：确定性工作流与异步任务编排](./core/04-workflow-and-async-orchestration.md) — 区分工作流与自主 Agent、手写状态机与 LangGraph 对比、视频生成异步任务编排。
5. [第五阶段：多 Agent 协作与多模态质检闭环](./core/05-multi-agent-and-reflection.md) — 反思迭代模式、角色职责拆分、多模态模型视觉抽帧质检。
6. [第六阶段：自动化评测与协议标准化](./core/06-evals-and-mcp.md) — 离线评测集与回归测试、模型裁判评分、将工具层封装为 MCP Server。

### 进阶篇（`advanced/`）

7. [第七阶段：安全边界、执行沙箱与成本治理](./advanced/07-security-sandbox-and-cost.md) — 提示词注入防御、安全护栏、CodeAct 与受限媒体处理沙箱、测试时计算扩展与模型路由。
8. [第八阶段：长期记忆架构与动态技能体系](./advanced/08-long-term-memory-and-skills.md) — 上下文工程深化、Agentic RAG 与 GraphRAG 检索演进、分层长期记忆、动态工具与技能按需加载。
9. [第九阶段：后台长程执行与事件驱动架构](./advanced/09-durable-execution-and-events.md) — 持久化执行、外部调用幂等性、回调事件驱动唤醒、动态重规划。
10. [第十阶段：跨界交互与智能体互联](./advanced/10-multimodal-and-agent-protocols.md) — 实时双工语音交互、界面操作代理（GUI / Browser Use）、智能体间通信协议（A2A）。
11. [第十一阶段：模型侧联合优化与轨迹后训练](./advanced/11-model-optimization-and-post-training.md) — 程序化提示词优化（DSPy）、基于轨迹数据的监督微调（SFT）与可验证奖励强化学习（RLVR）。

## 前沿技术与阶段映射

路线已将当前 Agent 领域的主流前沿技术主要归入进阶篇对应阶段，主干篇保持聚焦核心工程基础（仅在第六阶段引入已成事实标准的 MCP 协议）：

- 模型上下文协议（MCP）：第六阶段（主干篇）
- CodeAct（以代码作为行动）与测试时计算扩展（Test-Time Compute）：第七阶段（进阶篇）
- 上下文工程（Context Engineering）、Agentic RAG、GraphRAG 与分层长期记忆：第八阶段（进阶篇）
- 持久化执行（Durable Execution）与事件驱动架构：第九阶段（进阶篇）
- 实时双工多模态交互（Realtime / Live API）、界面操作代理（Computer Use / GUI Agent）与智能体间协议（A2A）：第十阶段（进阶篇）
- 程序化提示词优化（DSPy）与基于可验证奖励的强化学习（RLVR）：第十一阶段（进阶篇）

## 推进与方向选择建议

- 坚持先手写、再引入框架的节奏：每个新概念先在 `apps/agent` 中用最小代码实现原理，体会真实工程痛点后，再对照学习成熟框架（如 LangGraph、FastAPI、MCP SDK）。
- 主干篇（第一至第六阶段）构成完整的 Agent 工程底座，建议按顺序逐一落地验证。
- 进阶篇（第七至第十一阶段）不必一次性全部铺开，可按职业与项目目标侧重推进：
  - 偏向后端与系统架构：优先深入第七阶段（安全与成本治理）和第九阶段（持久化执行与事件驱动）。
  - 偏向 AI 产品体验与垂直应用：优先深入第八阶段（长期记忆与技能体系）和第十阶段（实时多模态交互）。
  - 偏向算法工程与模型能力边界：完成第六阶段评测体系后，可直接衔接第十一阶段（自动优化与轨迹后训练）。
