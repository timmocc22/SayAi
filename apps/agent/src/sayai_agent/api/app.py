from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from sayai_agent.api.routes import agent_router, health_router


def create_app() -> FastAPI:
    """装配 Agent HTTP 基础服务：初始化应用实例、注册中间件并挂载业务路由。"""
    app = FastAPI(title="SayAi Agent Local Server", version="0.1.0")

    # 放行本地 Vite 开发服务器，便于直接调试；经主后端代理访问时同样兼容
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://127.0.0.1:5173",
            "http://localhost:5173",
        ],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(health_router)
    app.include_router(agent_router)
    return app
