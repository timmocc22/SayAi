import { request } from "../utils";

export type AgentRiskLevel = "read_only" | "local_write" | "external_billing";

export type AgentToolEvent = {
  tool_call_name: string;
  tool_output: Record<string, unknown>;
};

export type AgentHealthResponse = {
  status: string;
  model: string;
  active_sessions: number;
};

export type AgentTextResponse = {
  type: "text";
  session_id: string;
  content: string;
  tool_events?: AgentToolEvent[];
};

export type AgentConfirmationResponse = {
  type: "tool_confirmation";
  confirmation_id: string;
  session_id: string;
  tool_call_id: string;
  tool_call_name: string;
  risk_level: AgentRiskLevel;
  risk_label: string;
  args: Record<string, unknown>;
  expires_at: number;
  tool_events?: AgentToolEvent[];
};

export type AgentTurnResponse = AgentTextResponse | AgentConfirmationResponse;

export const agentApi = {
  health: () => request<AgentHealthResponse>("/api/agent/health"),

  chat: (message: string, sessionId?: string | null) =>
    request<AgentTurnResponse>("/api/agent/chat", {
      method: "POST",
      body: {
        message,
        ...(sessionId ? { session_id: sessionId } : {}),
      },
    }),

  confirm: (confirmationId: string, approved: boolean) =>
    request<AgentTurnResponse>("/api/agent/confirm", {
      method: "POST",
      body: {
        confirmation_id: confirmationId,
        approved,
      },
    }),

  resetSession: (sessionId: string) =>
    request<{ status: string; session_id: string }>(
      `/api/agent/sessions/${encodeURIComponent(sessionId)}`,
      { method: "DELETE" },
    ),
};
