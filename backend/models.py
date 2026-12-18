"""Pydantic request/response models for Song Decision Guard."""

from __future__ import annotations

from typing import Any, Literal, Optional
from pydantic import BaseModel, Field


class ThresholdConfig(BaseModel):
    """Deterministic business-policy thresholds kept in code, not prompts."""

    profanity_max_for_safe: float = Field(default=0.15, ge=0.0, le=1.0)
    slurs_max_for_safe: float = Field(default=0.10, ge=0.0, le=1.0)
    sexual_max_for_safe: float = Field(default=0.15, ge=0.0, le=1.0)
    violence_max_for_safe: float = Field(default=0.25, ge=0.0, le=1.0)
    kid_safe_min: float = Field(default=0.85, ge=0.0, le=1.0)
    min_confidence: float = Field(default=0.75, ge=0.5, le=1.0)
    explicit_trigger: float = Field(default=0.50, ge=0.0, le=1.0)
    slurs_explicit_trigger: float = Field(default=0.35, ge=0.0, le=1.0)
    severity_explicit_trigger: float = Field(default=2.0, ge=0.0, le=4.0)


class AnalyzeRequest(BaseModel):
    """Input payload for evaluating a song via Gemini Decision 2."""

    mode: Literal["youtube", "audio_preview", "text"] = "youtube"
    youtube_url: Optional[str] = Field(default=None, max_length=500)
    audio_preview_url: Optional[str] = Field(default=None, max_length=1000)
    text_content: Optional[str] = Field(default=None, max_length=12_000)
    song_title: Optional[str] = Field(default=None, max_length=200)
    artist: Optional[str] = Field(default=None, max_length=200)
    thumbnail_url: Optional[str] = Field(default=None, max_length=1000)
    youtube_search_url: Optional[str] = Field(default=None, max_length=1000)
    simulate: bool = False
    compare_with_llm: bool = True
    thresholds: ThresholdConfig = Field(default_factory=ThresholdConfig)


class VideoMetadataDTO(BaseModel):
    """Sanitized public metadata for an officially hosted YouTube video."""

    video_id: str
    canonical_url: str
    embed_url: str
    title: str
    author: Optional[str] = None
    thumbnail_url: str
    duration_seconds: Optional[int] = None


class AudioPreviewMetadataDTO(BaseModel):
    """Sanitized public metadata for an official 30-second hosted audio preview."""

    preview_url: str
    title: str
    artist: str
    thumbnail_url: Optional[str] = None
    youtube_search_url: Optional[str] = None


class QuestionAnswerDTO(BaseModel):
    """Structured answer returned by Gemini Decision 2 for a single question."""

    key: str
    label: str
    type: Literal["noul", "choice", "score"]
    value: float | str
    confidence: float
    probabilities: Optional[dict[str, float]] = None
    legend: Optional[list[str]] = None
    description: str


class VerdictDTO(BaseModel):
    """Fail-closed three-zone verdict computed deterministically from probabilities."""

    status: Literal["KID_SAFE", "NEEDS_REVIEW", "EXPLICIT"]
    headline: str
    reasons: list[str]
    kid_safe_probability: float
    profanity_probability: float
    min_confidence_observed: float
    fail_closed_triggered: bool


class LlmDimensionComparisonDTO(BaseModel):
    """Single-dimension comparison between Gemini Decision 2 and Generative LLM."""

    key: str
    label: str
    type: Literal["noul", "choice", "score"]
    decision_value: float | str
    decision_confidence: float
    llm_value: float | str
    delta_label: str
    aligned: bool


class LlmComparisonDTO(BaseModel):
    """Side-by-side accuracy & efficiency benchmark against a generative LLM."""

    status: Literal["completed", "unavailable", "error"]
    source: Literal["live_llm", "simulator", "none"]
    llm_model: str
    lyrics_source: Literal["lrclib_transient", "user_text", "not_found"]
    lyrics_word_count: int = 0
    matched_track: Optional[str] = None
    latency_ms: float = 0.0
    input_tokens: Optional[int] = None
    output_tokens: Optional[int] = None
    llm_verdict: Optional[VerdictDTO] = None
    verdict_match: Optional[bool] = None
    agreement_score: Optional[float] = None
    reasoning: str = ""
    scope_note: Optional[str] = None
    dimensions: list[LlmDimensionComparisonDTO] = Field(default_factory=list)


class AnalyzeResponse(BaseModel):
    """Full educational response including telemetry and raw Decisions API JSON."""

    source: Literal["live_gemini_decision_2", "simulator"]
    cached: bool
    model: str
    latency_ms: float
    input_tokens: Optional[int] = None
    output_tokens: int = 0
    video_meta: Optional[VideoMetadataDTO] = None
    audio_meta: Optional[AudioPreviewMetadataDTO] = None
    verdict: VerdictDTO
    answers: dict[str, QuestionAnswerDTO]
    llm_comparison: Optional[LlmComparisonDTO] = None
    thresholds_used: ThresholdConfig
    raw_request: dict[str, Any]
    raw_response: dict[str, Any]


class SongSuggestionDTO(BaseModel):
    """Compliant music search suggestion without scraping or downloading."""

    title: str
    artist: str
    source: Literal["youtube_api", "itunes_metadata", "curated_demo"]
    video_id: Optional[str] = None
    youtube_url: Optional[str] = None
    audio_preview_url: Optional[str] = None
    youtube_search_url: str
    thumbnail_url: Optional[str] = None
    duration_seconds: Optional[int] = None
    channel_title: Optional[str] = None
    demo_profile: Optional[Literal["clean", "explicit", "borderline"]] = None


class SearchResponse(BaseModel):
    """Response for song-title search and autocomplete."""

    query: str
    provider: Literal["youtube_api", "open_metadata"]
    has_youtube_api_key: bool
    suggestions: list[SongSuggestionDTO]


class HealthResponse(BaseModel):
    """Runtime status without ever exposing secrets."""

    status: Literal["ok"] = "ok"
    model: str
    api_version: str
    gemini_configured: bool
    youtube_configured: bool
    max_video_duration_seconds: int
    rate_limit_rpm: int
