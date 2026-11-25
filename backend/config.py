import os
import secrets
from typing import Optional
from pydantic_settings import BaseSettings

# Locate the root .env file relative to this file
backend_dir = os.path.dirname(os.path.abspath(__file__))
root_dir = os.path.dirname(backend_dir)
root_env = os.path.join(root_dir, ".env")
backend_env = os.path.join(backend_dir, ".env")

WEAK_JWT_SECRETS = {
    "",
    "supersecretjwtkey123!",
    "your_super_secret_jwt_key_change_in_production",
    "secret",
    "changeme",
}

_EPHEMERAL_DEV_SECRET = secrets.token_urlsafe(32)


class Settings(BaseSettings):
    DATABASE_URL: str = "sqlite:///./vidking.db"
    REDIS_URL: str = "redis://localhost:6379/0"
    TMDB_API_KEY: str = ""
    JWT_SECRET: str = ""
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 43200  # 30 days
    OPENAI_API_KEY: str = ""
    GEMINI_API_KEY: str = ""
    CORS_ORIGINS: str = ""
    ENVIRONMENT: str = "development"
    COOKIE_SECURE: Optional[bool] = None
    ADMIN_BOOTSTRAP_EMAIL: str = ""

    class Config:
        env_file = (root_env, backend_env)
        extra = "ignore"

    @property
    def is_production(self) -> bool:
        return bool(
            os.getenv("VERCEL")
            or os.getenv("RENDER")
            or os.getenv("RAILWAY_ENVIRONMENT")
            or self.ENVIRONMENT.lower() == "production"
            or os.getenv("ENVIRONMENT", "").lower() == "production"
        )

    @property
    def effective_jwt_secret(self) -> str:
        if self.JWT_SECRET:
            return self.JWT_SECRET
        return _EPHEMERAL_DEV_SECRET


settings = Settings()
