from pydantic_settings import BaseSettings
from typing import Optional

class Settings(BaseSettings):
    # App
    APP_NAME: str = "Gestora Smart — Sistema Financeiro"
    APP_VERSION: str = "1.2.0"
    DEBUG: bool = False

    # Database
    DATABASE_URL: str = "postgresql://postgres:postgres@db:5432/gestora_smart"

    # Security
    SECRET_KEY: str = "TROQUE-ESTA-CHAVE-EM-PRODUCAO"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 480   # 8 horas

    # Anthropic (diagnóstico IA)
    ANTHROPIC_API_KEY: Optional[str] = None

    # Asaas
    ASAAS_API_KEY: str = ""
    ASAAS_BASE_URL: str = "https://api.asaas.com/v3"

    # SMT Dashboard externo
    SMT_URL: str = "http://localhost:3000"

    # CORS
    FRONTEND_URL: str = "http://localhost:3000"
    CONTROLADORIA_URL: str = ""  # ex.: https://dashboard.gestorasmart.com.br

    # Cookie (A2)
    COOKIE_DOMAIN: str = ""  # vazio = domínio exato; produção: .gestorasmart.com.br

    class Config:
        env_file = ".env"
        case_sensitive = True

settings = Settings()

_DEFAULT_KEYS = {
    "TROQUE-ESTA-CHAVE-EM-PRODUCAO",
    "TROQUE-EM-PRODUCAO-USE-OPENSSL-RAND-HEX-32",
}
if not settings.DEBUG and settings.SECRET_KEY in _DEFAULT_KEYS:
    raise RuntimeError(
        "\n\n[SEGURANÇA] SECRET_KEY está com o valor padrão!\n"
        "Gere uma chave segura e adicione ao .env do servidor:\n"
        "  openssl rand -hex 32\n"
        "Depois adicione: SECRET_KEY=<resultado>\n"
    )
