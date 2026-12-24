"""Runtime settings. Everything comes from environment variables (prefix QALAAIR_)."""

from functools import lru_cache
from zoneinfo import ZoneInfo

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="QALAAIR_", env_file=".env", extra="ignore")

    database_url: SecretStr = SecretStr("postgresql+psycopg://qalaair:qalaair_dev@localhost:5432/qalaair")
    # Display zone. Storage is always UTC.
    local_tz: str = "Asia/Almaty"

    openaq_archive_base: str = "https://openaq-data-archive.s3.amazonaws.com"
    ghcnh_base: str = "https://noaa-ghcnh-pds.s3.amazonaws.com"
    openaq_api_base: str = "https://api.openaq.org/v3"
    openaq_api_key: SecretStr = SecretStr("")
    # How far back a live run looks for a sensor with no stored readings, or after a long gap.
    live_lookback_days: int = Field(default=30, ge=1, le=90)

    http_timeout_s: float = 30.0
    http_concurrency: int = Field(default=16, ge=1, le=64)

    # Public API
    cors_origins: list[str] = ["http://localhost:3000"]
    rate_limit_per_minute: int = 120
    # Networks whose requests skip the limiter: the Next.js server, which relays every visitor.
    rate_limit_exempt_networks: list[str] = []
    artifacts_dir: str = "artifacts"

    @property
    def tz(self) -> ZoneInfo:
        return ZoneInfo(self.local_tz)


@lru_cache
def get_settings() -> Settings:
    return Settings()
