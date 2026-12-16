from openai import OpenAI

from sayai_agent.config import get_deepseek_api_key, get_deepseek_base_url


def create_llm_client() -> OpenAI:
    api_key = get_deepseek_api_key()
    if not api_key:
        raise RuntimeError(
            "未检测到环境变量 DEEPSEEK_API_KEY。请在仓库根目录的 .env 文件中添加该配置后重试。"
        )
    return OpenAI(api_key=api_key, base_url=get_deepseek_base_url())
