import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from sayai_agent.config import get_agent_db_path


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _truncate(text: str, limit: int = 40) -> str:
    cleaned = " ".join(text.split())
    if len(cleaned) <= limit:
        return cleaned
    return f"{cleaned[:limit]}..."


class CheckpointStore:
    """基于 SQLite 的 Agent 会话检查点存储。"""

    def __init__(self, db_path: str | Path | None = None) -> None:
        self.db_path = Path(db_path) if db_path is not None else get_agent_db_path()
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        # 启用 WAL 允许并发读写，开启外键保证关联完整性，设置锁等待超时减少并发冲突
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA foreign_keys=ON;")
        conn.execute("PRAGMA busy_timeout=5000;")
        return conn

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS sessions (
                    session_id TEXT PRIMARY KEY,
                    title TEXT NOT NULL DEFAULT '',
                    model TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS session_messages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id TEXT NOT NULL,
                    turn_index INTEGER NOT NULL,
                    seq INTEGER NOT NULL,
                    role TEXT NOT NULL,
                    message_json TEXT NOT NULL,
                    is_active INTEGER NOT NULL DEFAULT 1,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (session_id) REFERENCES sessions(session_id),
                    UNIQUE (session_id, seq)
                );

                CREATE INDEX IF NOT EXISTS idx_session_messages_active
                    ON session_messages (session_id, is_active, seq);
                """
            )

    def ensure_session(self, session_id: str, model: str, system_prompt: str) -> bool:
        """确保会话存在；首次创建时写入 turn_index=0 的系统提示词。

        返回值：True 表示新建会话，False 表示加载已有会话。
        """
        now = _utc_now()
        with self._connect() as conn:
            exists = conn.execute(
                "SELECT 1 FROM sessions WHERE session_id = ?",
                (session_id,),
            ).fetchone()
            if exists is not None:
                return False

            conn.execute(
                """
                INSERT INTO sessions (session_id, title, model, created_at, updated_at)
                VALUES (?, '', ?, ?, ?)
                """,
                (session_id, model, now, now),
            )
            system_msg = {"role": "system", "content": system_prompt}
            conn.execute(
                """
                INSERT INTO session_messages
                    (session_id, turn_index, seq, role, message_json, is_active, created_at)
                VALUES (?, 0, 0, 'system', ?, 1, ?)
                """,
                (session_id, json.dumps(system_msg, ensure_ascii=False), now),
            )
            return True

    def append_message(
        self,
        session_id: str,
        turn_index: int,
        message: dict[str, Any],
    ) -> int:
        """在事务内追加一条消息并刷新会话活跃时间，返回写入的消息序号 seq。"""
        now = _utc_now()
        role = str(message.get("role", ""))
        payload = json.dumps(message, ensure_ascii=False)

        with self._connect() as conn:
            row = conn.execute(
                "SELECT COALESCE(MAX(seq), -1) AS max_seq FROM session_messages WHERE session_id = ?",
                (session_id,),
            ).fetchone()
            next_seq = int(row["max_seq"]) + 1

            conn.execute(
                """
                INSERT INTO session_messages
                    (session_id, turn_index, seq, role, message_json, is_active, created_at)
                VALUES (?, ?, ?, ?, ?, 1, ?)
                """,
                (session_id, turn_index, next_seq, role, payload, now),
            )

            # 首次收到用户消息时自动填充会话标题
            if role == "user":
                title_candidate = _truncate(str(message.get("content") or ""), limit=30)
                conn.execute(
                    """
                    UPDATE sessions
                    SET title = CASE WHEN title = '' THEN ? ELSE title END,
                        updated_at = ?
                    WHERE session_id = ?
                    """,
                    (title_candidate, now, session_id),
                )
            else:
                conn.execute(
                    "UPDATE sessions SET updated_at = ? WHERE session_id = ?",
                    (now, session_id),
                )
            return next_seq

    def load_messages(self, session_id: str) -> list[dict[str, Any]]:
        """按序号升序加载指定会话的全部有效消息。"""
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT message_json
                FROM session_messages
                WHERE session_id = ? AND is_active = 1
                ORDER BY seq ASC
                """,
                (session_id,),
            ).fetchall()
        return [json.loads(row["message_json"]) for row in rows]

    def get_current_turn_index(self, session_id: str) -> int:
        """查询指定会话当前最大的有效轮次编号，无记录时返回 0。"""
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT COALESCE(MAX(turn_index), 0) AS max_turn
                FROM session_messages
                WHERE session_id = ? AND is_active = 1
                """,
                (session_id,),
            ).fetchone()
        return int(row["max_turn"])

    def list_sessions(self, limit: int = 20) -> list[dict[str, Any]]:
        """按最近活跃时间倒序列出会话列表及各会话有效轮次数。"""
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT
                    s.session_id,
                    s.title,
                    s.model,
                    s.created_at,
                    s.updated_at,
                    COALESCE(MAX(CASE WHEN m.is_active = 1 THEN m.turn_index ELSE 0 END), 0) AS turn_count
                FROM sessions s
                LEFT JOIN session_messages m ON s.session_id = m.session_id
                GROUP BY s.session_id
                ORDER BY s.updated_at DESC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
        return [dict(row) for row in rows]

    def list_turns(self, session_id: str) -> list[dict[str, Any]]:
        """按轮次汇总指定会话的有效对话摘要，供查看历史与选择回滚点。"""
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT turn_index, role, message_json, created_at
                FROM session_messages
                WHERE session_id = ? AND is_active = 1 AND turn_index > 0
                ORDER BY seq ASC
                """,
                (session_id,),
            ).fetchall()

        turns: dict[int, dict[str, Any]] = {}
        for row in rows:
            turn_index = int(row["turn_index"])
            msg = json.loads(row["message_json"])
            entry = turns.setdefault(
                turn_index,
                {
                    "turn_index": turn_index,
                    "user_input": "",
                    "tools_used": [],
                    "assistant_reply": "",
                    "message_count": 0,
                    "created_at": row["created_at"],
                },
            )
            entry["message_count"] += 1
            role = row["role"]
            if role == "user":
                entry["user_input"] = _truncate(str(msg.get("content") or ""), limit=60)
            elif role == "assistant":
                tool_calls = msg.get("tool_calls") or []
                for tc in tool_calls:
                    fn_name = (tc.get("function") or {}).get("name")
                    if fn_name:
                        entry["tools_used"].append(fn_name)
                content = msg.get("content")
                if content:
                    entry["assistant_reply"] = _truncate(str(content), limit=60)

        return [turns[idx] for idx in sorted(turns)]

    def rollback_to_turn(self, session_id: str, target_turn: int) -> int:
        """回滚到指定轮次结束后的状态（软标记失效），返回受影响的消息条数。"""
        if target_turn < 0:
            raise ValueError("target_turn 不能小于 0")
        now = _utc_now()
        with self._connect() as conn:
            cursor = conn.execute(
                """
                UPDATE session_messages
                SET is_active = 0
                WHERE session_id = ? AND is_active = 1 AND turn_index > ?
                """,
                (session_id, target_turn),
            )
            conn.execute(
                "UPDATE sessions SET updated_at = ? WHERE session_id = ?",
                (now, session_id),
            )
            return cursor.rowcount

    def reset_session(self, session_id: str) -> int:
        """清空指定会话中除系统提示词以外的全部有效消息。"""
        return self.rollback_to_turn(session_id, target_turn=0)
