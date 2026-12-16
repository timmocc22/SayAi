import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Check,
  ExternalLink,
  RotateCcw,
  Send,
  ShieldAlert,
  Wrench,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  agentApi,
  type AgentConfirmationResponse,
  type AgentHealthResponse,
  type AgentToolEvent,
  type AgentTurnResponse,
} from "../../helper";
import { useStudio } from "../../store";
import "./index.less";

type ChatEntry =
  | {
      id: string;
      role: "user";
      content: string;
    }
  | {
      id: string;
      role: "assistant";
      content: string;
      toolEvents?: AgentToolEvent[];
      createdProjectId?: string;
    }
  | {
      id: string;
      role: "error";
      content: string;
    };

export type AgentChatPanelProps = {
  variant?: "drawer" | "embedded";
  active?: boolean;
  onProjectOpened?: () => void;
};

const WRITE_TOOLS = new Set([
  "create_project",
  "save_project_draft",
  "add_shots_to_project",
  "generate_shot_video",
]);

const TOOL_LABELS: Record<string, string> = {
  list_projects: "查询项目列表",
  get_project_detail: "查询项目详情",
  list_assets: "查询素材库",
  list_providers: "查询视频供应商",
  plan_storyboard: "策划分镜方案",
  create_project: "创建新项目",
  save_project_draft: "保存导播稿与场景草稿",
  add_shots_to_project: "批量写入分镜",
  generate_shot_video: "发起视频生成任务",
};

const QUICK_PROMPTS = [
  "查看当前工作区有哪些项目和可用的视频供应商",
  "帮我策划一个 4 镜头的赛博朋克雨夜短片并创建项目",
  "新建一个名为《清晨咖啡馆》的项目",
];

function nextEntryId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function summarizeToolEvent(event: AgentToolEvent): {
  label: string;
  status: "ok" | "rejected" | "error";
} {
  const name = TOOL_LABELS[event.tool_call_name] || event.tool_call_name;
  const output = event.tool_output || {};
  if (output.rejected) {
    return { label: `${name}（已拒绝）`, status: "rejected" };
  }
  if (output.error) {
    return { label: `${name}（失败）`, status: "error" };
  }
  return { label: `${name}（已完成）`, status: "ok" };
}

function extractCreatedProjectId(events?: AgentToolEvent[]): string | undefined {
  if (!events?.length) return undefined;
  for (const event of events) {
    if (event.tool_call_name !== "create_project") continue;
    const output = event.tool_output || {};
    const result = output.result as Record<string, unknown> | undefined;
    if (result && typeof result.id === "string" && result.id.trim()) {
      return result.id;
    }
  }
  return undefined;
}

function hasSucceededWriteTool(events?: AgentToolEvent[]): boolean {
  if (!events?.length) return false;
  return events.some((event) => {
    if (!WRITE_TOOLS.has(event.tool_call_name)) return false;
    const output = event.tool_output || {};
    return !output.error && !output.rejected;
  });
}

export function AgentChatPanel({
  variant = "drawer",
  active = true,
  onProjectOpened,
}: AgentChatPanelProps) {
  const refresh = useStudio((s) => s.refresh);
  const openProject = useStudio((s) => s.openProject);

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [pendingConfirm, setPendingConfirm] = useState<AgentConfirmationResponse | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [health, setHealth] = useState<AgentHealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  const listEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    agentApi
      .health()
      .then((res) => {
        if (cancelled) return;
        setHealth(res);
        setHealthError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setHealth(null);
        setHealthError(err instanceof Error ? err.message : "制片助理服务暂不可用");
      });
    return () => {
      cancelled = true;
    };
  }, [active]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, pendingConfirm, busy]);

  async function applyTurnResponse(res: AgentTurnResponse, accumulatedEvents: AgentToolEvent[] = []) {
    setSessionId(res.session_id);
    const mergedEvents = [...accumulatedEvents, ...(res.tool_events ?? [])];

    if (hasSucceededWriteTool(mergedEvents)) {
      void refresh().catch(() => {});
    }

    if (res.type === "tool_confirmation") {
      setPendingConfirm({
        ...res,
        tool_events: mergedEvents,
      });
      return;
    }

    setPendingConfirm(null);
    setMessages((prev) => [
      ...prev,
      {
        id: nextEntryId(),
        role: "assistant",
        content: res.content || "本轮执行已完成。",
        toolEvents: mergedEvents.length > 0 ? mergedEvents : undefined,
        createdProjectId: extractCreatedProjectId(mergedEvents),
      },
    ]);
  }

  async function sendMessage(rawText?: string) {
    const text = (rawText ?? input).trim();
    if (!text || busy || pendingConfirm) return;

    setInput("");
    setMessages((prev) => [...prev, { id: nextEntryId(), role: "user", content: text }]);
    setBusy(true);
    try {
      const res = await agentApi.chat(text, sessionId);
      await applyTurnResponse(res);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: nextEntryId(),
          role: "error",
          content: err instanceof Error ? err.message : "请求制片助理失败，请稍后重试",
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirm(approved: boolean) {
    if (!pendingConfirm || busy) return;
    const current = pendingConfirm;
    const priorEvents = current.tool_events ?? [];
    setBusy(true);
    try {
      const res = await agentApi.confirm(current.confirmation_id, approved);
      await applyTurnResponse(res, priorEvents);
    } catch (err) {
      setPendingConfirm(null);
      setMessages((prev) => [
        ...prev,
        {
          id: nextEntryId(),
          role: "error",
          content: err instanceof Error ? err.message : "提交确认结果失败，请稍后重试",
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  async function handleReset() {
    if (busy) return;
    const currentSession = sessionId;
    setSessionId(null);
    setMessages([]);
    setPendingConfirm(null);
    if (currentSession) {
      await agentApi.resetSession(currentSession).catch(() => {});
    }
  }

  return (
    <div className={`agent-chat-panel is-${variant}`}>
      <div className="agent-panel-bar">
        <div className="flex min-w-0 items-center gap-2">
          <Bot className="size-4 shrink-0 text-primary" />
          <span className="truncate text-[13.5px] font-medium text-foreground">制片助理 Agent</span>
          {health ? (
            <Badge variant="secondary" className="rounded-md bg-emerald-500/15 text-[11px] text-emerald-300">
              {health.model}
            </Badge>
          ) : (
            <Badge variant="secondary" className="rounded-md bg-amber-500/15 text-[11px] text-amber-300">
              未连接
            </Badge>
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={busy || (messages.length === 0 && !pendingConfirm)}
          onClick={() => void handleReset()}
          title="重置当前对话会话"
        >
          <RotateCcw className="mr-1 size-3.5" />
          新对话
        </Button>
      </div>

      {healthError ? <p className="agent-health-error">{healthError}</p> : null}

      <div className="agent-messages">
        {messages.length === 0 && !pendingConfirm ? (
          <div className="agent-empty">
            <p className="agent-empty-title">通过自然语言查询工作区、策划分镜或创建项目</p>
            <p className="agent-empty-desc">
              涉及本地写入或外部计费的工具调用会在执行前暂停，展示参数预览并等待你确认。
            </p>
            <div className="agent-quick-list">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="agent-quick-btn"
                  disabled={busy}
                  onClick={() => void sendMessage(prompt)}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {messages.map((item) => (
          <div key={item.id} className={`agent-msg agent-msg-${item.role}`}>
            {item.role === "assistant" && item.toolEvents && item.toolEvents.length > 0 ? (
              <div className="agent-tool-badges">
                {item.toolEvents.map((ev, idx) => {
                  const summary = summarizeToolEvent(ev);
                  return (
                    <span key={`${ev.tool_call_name}-${idx}`} className={`agent-tool-pill is-${summary.status}`}>
                      <Wrench className="size-3 shrink-0" />
                      <span>{summary.label}</span>
                    </span>
                  );
                })}
              </div>
            ) : null}

            <div className="agent-msg-bubble">{item.content}</div>

            {item.role === "assistant" && item.createdProjectId ? (
              <div className="agent-msg-actions">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    const targetId = item.createdProjectId;
                    if (!targetId) return;
                    void openProject(targetId);
                    onProjectOpened?.();
                  }}
                >
                  <ExternalLink className="mr-1 size-3.5" />
                  打开新建项目
                </Button>
              </div>
            ) : null}
          </div>
        ))}

        {pendingConfirm ? (
          <div
            className={`agent-confirm-card ${
              pendingConfirm.risk_level === "external_billing" ? "is-billing" : "is-write"
            }`}
          >
            {pendingConfirm.tool_events && pendingConfirm.tool_events.length > 0 ? (
              <div className="agent-tool-badges">
                {pendingConfirm.tool_events.map((ev, idx) => {
                  const summary = summarizeToolEvent(ev);
                  return (
                    <span key={`${ev.tool_call_name}-${idx}`} className={`agent-tool-pill is-${summary.status}`}>
                      <Wrench className="size-3 shrink-0" />
                      <span>{summary.label}</span>
                    </span>
                  );
                })}
              </div>
            ) : null}

            <div className="agent-confirm-head">
              <div className="flex items-center gap-1.5">
                {pendingConfirm.risk_level === "external_billing" ? (
                  <AlertTriangle className="size-4 shrink-0 text-rose-400" />
                ) : (
                  <ShieldAlert className="size-4 shrink-0 text-amber-400" />
                )}
                <span className="text-[13px] font-medium text-foreground">
                  待确认操作：{TOOL_LABELS[pendingConfirm.tool_call_name] || pendingConfirm.tool_call_name}
                </span>
              </div>
              <Badge
                variant="secondary"
                className={
                  pendingConfirm.risk_level === "external_billing"
                    ? "rounded-md bg-rose-500/20 text-[11px] text-rose-300"
                    : "rounded-md bg-amber-500/20 text-[11px] text-amber-300"
                }
              >
                {pendingConfirm.risk_label}
              </Badge>
            </div>

            <div className="agent-confirm-tool">工具名称：{pendingConfirm.tool_call_name}</div>

            {pendingConfirm.risk_level === "external_billing" ? (
              <p className="agent-confirm-warning">
                该操作会调用第三方视频生成服务并产生实际费用，请核对参数后再决定是否允许。
              </p>
            ) : null}

            <pre className="agent-confirm-args">
              {JSON.stringify(pendingConfirm.args, null, 2)}
            </pre>

            <div className="agent-confirm-actions">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => void handleConfirm(false)}
              >
                <X className="mr-1 size-3.5" />
                拒绝执行
              </Button>
              <Button
                type="button"
                size="sm"
                variant="default"
                disabled={busy}
                onClick={() => void handleConfirm(true)}
              >
                <Check className="mr-1 size-3.5" />
                允许执行
              </Button>
            </div>
          </div>
        ) : null}

        {busy ? <div className="agent-busy">制片助理正在处理，请稍候…</div> : null}
        <div ref={listEndRef} />
      </div>

      <div className="agent-composer">
        <Textarea
          className="min-h-[72px] resize-none bg-background text-xs"
          placeholder={
            pendingConfirm
              ? "请先处理上方的待确认操作，再继续对话"
              : "输入需求，例如：帮我创建一个名为《夜雨霓虹》的新项目（Enter 发送，Shift+Enter 换行）"
          }
          value={input}
          disabled={busy || Boolean(pendingConfirm)}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void sendMessage();
            }
          }}
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-muted-foreground">
            {pendingConfirm ? "等待人工确认后继续推进本轮任务" : "所有写操作均需人工确认后执行"}
          </span>
          <Button
            type="button"
            size="sm"
            disabled={busy || Boolean(pendingConfirm) || !input.trim()}
            onClick={() => void sendMessage()}
          >
            <Send className="mr-1.5 size-3.5" />
            发送
          </Button>
        </div>
      </div>
    </div>
  );
}
