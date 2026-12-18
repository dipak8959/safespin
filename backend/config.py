"""Application configuration and safety guardrails (Buffett/Munger Margin of Safety)."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

# Load .env from project root if present
PROJECT_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(PROJECT_ROOT / ".env")


@dataclass(frozen=True)
class Settings:
    """Immutable runtime settings with conservative safety defaults."""

    model_name: str = "gemini-decision-2"
    api_version: str = "v1beta"
    schema_version: str = "song-guard-v1"

    # Margin-of-safety caps to prevent quota/token runaway
    max_video_duration_seconds: int = 600  # 10 minutes
    max_text_chars: int = 12_000
    rate_limit_requests_per_minute: int = 15
    cache_ttl_seconds: int = 3600
    cache_max_entries: int = 256

    allowed_origins: tuple[str, ...] = field(
        default_factory=lambda: (
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:4173",
            "http://127.0.0.1:4173",
        )
    )

    @property
    def gemini_api_key(self) -> str:
        return os.getenv("GEMINI_API_KEY", "").strip()

    @property
    def youtube_api_key(self) -> str:
        return os.getenv("YOUTUBE_API_KEY", "").strip()

    @property
    def has_gemini_key(self) -> bool:
        return bool(self.gemini_api_key)

    @property
    def has_youtube_key(self) -> bool:
        return bool(self.youtube_api_key)


settings = Settings()
