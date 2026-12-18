from pathlib import Path
import os

from dotenv import load_dotenv

DEFAULT_BASE_URL = "https://api.deepseek.com"
DEFAULT_MODEL = "deepseek-chat"
DEFAULT_SAYAI_HOST = "127.0.0.1"
DEFAULT_SAYAI_PORT = "8787"
# Agent 本地 HTTP 服务默认监听 8790 端口，与主后端（8787）错开
DEFAULT_AGENT_HOST = "127.0.0.1"
DEFAULT_AGENT_PORT = 8790


def _find_repo_root(start: Path) -> Path:
    # 向上查找包含 .env 或 pnpm-workspace.yaml 的仓库根目录，避免依赖固定的目录层级深度
    for parent in [start, *start.parents]:
        if (parent / ".env").exists() or (parent / "pnpm-workspace.yaml").exists():
            return parent
    return start.parents[3]


REPO_ROOT = _find_repo_root(Path(__file__).resolve())
load_dotenv(REPO_ROOT / ".env")


def get_deepseek_api_key() -> str:
    return os.getenv("DEEPSEEK_API_KEY", "").strip()


def get_deepseek_base_url() -> str:
    return os.getenv("DEEPSEEK_BASE_URL", DEFAULT_BASE_URL).strip() or DEFAULT_BASE_URL


def get_deepseek_model() -> str:
    return os.getenv("DEEPSEEK_MODEL", DEFAULT_MODEL).strip() or DEFAULT_MODEL


def get_sayai_base_url() -> str:
    explicit = os.getenv("SAYAI_API_BASE", "").strip()
    if explicit:
        return explicit.rstrip("/")
    host = os.getenv("SAYAI_HOST", DEFAULT_SAYAI_HOST).strip() or DEFAULT_SAYAI_HOST
    port = os.getenv("SAYAI_PORT", DEFAULT_SAYAI_PORT).strip() or DEFAULT_SAYAI_PORT
    return f"http://{host}:{port}"


def get_agent_host() -> str:
    """读取 Agent 本地 HTTP 服务的监听地址，未配置时回退到 127.0.0.1。"""
    return os.getenv("SAYAI_AGENT_HOST", DEFAULT_AGENT_HOST).strip() or DEFAULT_AGENT_HOST


def get_agent_port() -> int:
    """读取 Agent 本地 HTTP 服务的监听端口，配置值无法转为整数时回退到 8790。"""
    raw = os.getenv("SAYAI_AGENT_PORT", str(DEFAULT_AGENT_PORT)).strip()
    try:
        return int(raw)
    except ValueError:
        return DEFAULT_AGENT_PORT


def get_agent_db_path() -> Path:
    """读取 Agent 会话检查点 SQLite 文件路径，未配置时默认存放在仓库 data 目录。"""
    explicit = os.getenv("SAYAI_AGENT_DB_PATH", "").strip()
    if explicit:
        return Path(explicit).expanduser().resolve()
    return REPO_ROOT / "data" / "agent-checkpoints.sqlite"
