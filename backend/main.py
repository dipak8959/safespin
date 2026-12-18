"""FastAPI entry point for Song Decision Guard (Gemini Decision 2)."""

from __future__ import annotations

import time
from collections import defaultdict, deque

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from backend.config import settings
from backend.models import (
    AnalyzeRequest,
    AnalyzeResponse,
    AudioPreviewMetadataDTO,
    HealthResponse,
    QuestionAnswerDTO,
    SearchResponse,
    ThresholdConfig,
    VerdictDTO,
)
from backend.services.decision_engine import SONG_DECISION_QUESTIONS, run_song_decision
from backend.services.llm_benchmark import run_llm_benchmark
from backend.services.verdict import evaluate_verdict
from backend.services.youtube import (
    InvalidYouTubeURLError,
    VideoPolicyError,
    fetch_video_metadata,
    search_songs,
    validate_audio_preview_url,
)

app = FastAPI(
    title="Song Decision Guard — Gemini Decision 2 API",
    description=(
        "Educational open-source backend demonstrating Google Gemini Decision 2 "
        "(noul, choice, score) with Buffett/Munger inversion guardrails."
    ),
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.allowed_origins),
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type"],
)

# Simple in-memory per-IP sliding-window rate limiter (Margin of Safety)
_rate_buckets: dict[str, deque[float]] = defaultdict(deque)


def _enforce_rate_limit(client_ip: str) -> None:
    now = time.monotonic()
    window = 60.0
    bucket = _rate_buckets[client_ip]
    while bucket and (now - bucket[0]) > window:
        bucket.popleft()
    if len(bucket) >= settings.rate_limit_requests_per_minute:
        raise HTTPException(
            status_code=429,
            detail=(
                f"Rate limit exceeded ({settings.rate_limit_requests_per_minute} requests/minute). "
                "Please wait a moment before sending another evaluation."
            ),
        )
    bucket.append(now)


@app.get("/api/health", response_model=HealthResponse)
async def health() -> HealthResponse:
    """Return runtime status and whether API keys are configured (never leaks keys)."""
    return HealthResponse(
        model=settings.model_name,
        api_version=settings.api_version,
        gemini_configured=settings.has_gemini_key,
        youtube_configured=settings.has_youtube_key,
        max_video_duration_seconds=settings.max_video_duration_seconds,
        rate_limit_rpm=settings.rate_limit_requests_per_minute,
    )


@app.get("/api/schema")
async def get_schema() -> dict:
    """Expose the exact 7-question Gemini Decision 2 schema for educational inspection."""
    return {
        "model": settings.model_name,
        "api_version": settings.api_version,
        "schema_version": settings.schema_version,
        "question_count": len(SONG_DECISION_QUESTIONS),
        "questions": SONG_DECISION_QUESTIONS,
    }


@app.get("/api/search", response_model=SearchResponse)
async def search(
    q: str = Query(default="", max_length=120, description="Song title or artist query"),
    limit: int = Query(default=8, ge=1, le=10),
) -> SearchResponse:
    """Search songs using official YouTube Data API v3 or compliant open metadata."""
    return await search_songs(q, limit=limit)


@app.post("/api/analyze", response_model=AnalyzeResponse)
async def analyze(payload: AnalyzeRequest, request: Request) -> AnalyzeResponse:
    """Evaluate a hosted YouTube song URL, 30s audio preview, or text fallback with Gemini Decision 2."""
    client_ip = request.client.host if request.client else "unknown"
    _enforce_rate_limit(client_ip)

    video_meta = None
    audio_meta = None
    if payload.mode == "youtube":
        if not payload.youtube_url:
            raise HTTPException(status_code=400, detail="youtube_url is required in youtube mode.")
        try:
            video_meta = await fetch_video_metadata(
                payload.youtube_url,
                fallback_title=payload.song_title,
                fallback_artist=payload.artist,
                allow_offline_fallback=payload.simulate,
            )
        except InvalidYouTubeURLError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except VideoPolicyError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
    elif payload.mode == "audio_preview":
        if not payload.audio_preview_url:
            raise HTTPException(status_code=400, detail="audio_preview_url is required in audio_preview mode.")
        try:
            valid_url = validate_audio_preview_url(payload.audio_preview_url)
        except InvalidYouTubeURLError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        audio_meta = AudioPreviewMetadataDTO(
            preview_url=valid_url,
            title=payload.song_title or "Audio Preview",
            artist=payload.artist or "Unknown Artist",
            thumbnail_url=payload.thumbnail_url,
            youtube_search_url=payload.youtube_search_url,
        )
    else:
        text = (payload.text_content or "").strip()
        if len(text) < 10:
            raise HTTPException(
                status_code=400,
                detail="Please enter at least 10 characters of lyrics or text to evaluate.",
            )

    try:
        result = await run_song_decision(payload, video_meta, audio_meta)
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001 - surface exact API diagnostics cleanly
        raise HTTPException(
            status_code=502,
            detail=(
                f"Gemini Decision 2 API error: {exc}. "
                "If this specific YouTube video is age-restricted, region-locked, or rejected by "
                "the media fetcher, try another public video or switch to Text Fallback mode."
            ),
        ) from exc

    if payload.compare_with_llm:
        result.llm_comparison = await run_llm_benchmark(
            payload, video_meta, audio_meta, result.answers, result.verdict
        )
    return result


class ReEvaluateRequest(BaseModel):
    answers: dict[str, QuestionAnswerDTO]
    thresholds: ThresholdConfig


@app.post("/api/re-evaluate", response_model=VerdictDTO)
async def re_evaluate(payload: ReEvaluateRequest) -> VerdictDTO:
    """Deterministically re-run the 3-zone policy gate on existing probabilities (0 API calls)."""
    return evaluate_verdict(payload.answers, payload.thresholds)
