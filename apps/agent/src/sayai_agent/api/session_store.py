from sayai_agent.agents.producer import ProducerAgent
from sayai_agent.tools import clear_session_confirmations


class SessionStore:
    """本地单进程会话存储：按 session_id 隔离每个会话对应的 ProducerAgent 实例。"""

    def __init__(self) -> None:
        self._sessions: dict[str, ProducerAgent] = {}

    def get(self, session_id: str) -> ProducerAgent | None:
        return self._sessions.get(session_id)

    def get_or_create(self, session_id: str) -> ProducerAgent:
        agent = self._sessions.get(session_id)
        if agent is None:
            agent = ProducerAgent()
            self._sessions[session_id] = agent
        return agent

    def delete(self, session_id: str) -> None:
        self._sessions.pop(session_id, None)
        clear_session_confirmations(session_id)

    def count(self) -> int:
        return len(self._sessions)


session_store = SessionStore()
