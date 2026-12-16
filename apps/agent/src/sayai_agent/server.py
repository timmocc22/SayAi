import uvicorn

from sayai_agent.api import create_app
from sayai_agent.config import get_agent_host, get_agent_port

app = create_app()


def main() -> None:
    """命令行启动入口（对应 pyproject.toml 中的 sayai-agent-server 命令）。"""
    uvicorn.run(
        "sayai_agent.server:app",
        host=get_agent_host(),
        port=get_agent_port(),
        reload=False,
    )


if __name__ == "__main__":
    main()
