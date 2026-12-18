"""Unit tests for Buffett/Munger inversion guardrails: SSRF allowlist, fail-closed verdict, and API."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.models import QuestionAnswerDTO, ThresholdConfig
from backend.services.verdict import evaluate_verdict
from backend.services.youtube import (
    InvalidYouTubeURLError,
    parse_iso8601_duration,
    parse_youtube_url,
)


# ---------------------------------------------------------------------------
# 1. URL Sanitizer & SSRF Prevention Tests
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "raw_url,expected_id",
    [
        ("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("https://music.youtube.com/watch?v=KQetemT1sWc&feature=share", "KQetemT1sWc"),
        ("https://youtu.be/fJ9rUzIMcZQ?t=42", "fJ9rUzIMcZQ"),
        ("https://www.youtube.com/shorts/_Yhyp-_hX2s", "_Yhyp-_hX2s"),
        ("https://www.youtube-nocookie.com/embed/ZbZSe6N_BXs", "ZbZSe6N_BXs"),
    ],
)
def test_parse_youtube_url_valid(raw_url: str, expected_id: str) -> None:
    vid, canonical, embed = parse_youtube_url(raw_url)
    assert vid == expected_id
    assert canonical == f"https://www.youtube.com/watch?v={expected_id}"
    assert embed == f"https://www.youtube-nocookie.com/embed/{expected_id}"


@pytest.mark.parametrize(
    "bad_url",
    [
        "",
        "http://169.254.169.254/latest/meta-data/",
        "http://localhost:8000/watch?v=dQw4w9WgXcQ",
        "https://evil-youtube.com/watch?v=dQw4w9WgXcQ",
        "file:///etc/passwd",
        "javascript:alert(1)",
        "https://www.youtube.com/watch?v=too_short",
        "https://www.youtube.com/watch?v=bad$chars!1",
    ],
)
def test_parse_youtube_url_blocks_ssrf_and_invalid(bad_url: str) -> None:
    with pytest.raises(InvalidYouTubeURLError):
        parse_youtube_url(bad_url)


def test_parse_iso8601_duration() -> None:
    assert parse_iso8601_duration("PT3M45S") == 225
    assert parse_iso8601_duration("PT1H2M3S") == 3723
    assert parse_iso8601_duration("PT59S") == 59
    assert parse_iso8601_duration("INVALID") is None


# ---------------------------------------------------------------------------
# 2. Fail-Closed 3-Zone Verdict Engine Tests
# ---------------------------------------------------------------------------
def _make_answers(
    profanity: float = 0.02,
    profanity_conf: float = 0.98,
    slurs: float = 0.01,
    sexual: float = 0.01,
    violence: float = 0.02,
    kid_safe: float = 0.96,
    kid_safe_conf: float = 0.96,
    audience: str = "all_ages",
    audience_conf: float = 0.95,
    severity: float = 0.08,
    severity_conf: float = 0.94,
) -> dict[str, QuestionAnswerDTO]:
    return {
        "contains_profanity": QuestionAnswerDTO(
            key="contains_profanity",
            label="Profanity",
            type="noul",
            value=profanity,
            confidence=profanity_conf,
            description="test",
        ),
        "contains_slurs_or_hate": QuestionAnswerDTO(
            key="contains_slurs_or_hate",
            label="Slurs",
            type="noul",
            value=slurs,
            confidence=0.98,
            description="test",
        ),
        "contains_sexual_explicit": QuestionAnswerDTO(
            key="contains_sexual_explicit",
            label="Sexual",
            type="noul",
            value=sexual,
            confidence=0.98,
            description="test",
        ),
        "contains_violence_drugs": QuestionAnswerDTO(
            key="contains_violence_drugs",
            label="Violence",
            type="noul",
            value=violence,
            confidence=0.98,
            description="test",
        ),
        "kid_safe_overall": QuestionAnswerDTO(
            key="kid_safe_overall",
            label="Kid Safe",
            type="noul",
            value=kid_safe,
            confidence=kid_safe_conf,
            description="test",
        ),
        "audience_rating": QuestionAnswerDTO(
            key="audience_rating",
            label="Audience",
            type="choice",
            value=audience,
            confidence=audience_conf,
            description="test",
        ),
        "profanity_severity": QuestionAnswerDTO(
            key="profanity_severity",
            label="Severity",
            type="score",
            value=severity,
            confidence=severity_conf,
            description="test",
        ),
    }


def test_verdict_clean_kid_safe() -> None:
    verdict = evaluate_verdict(_make_answers(), ThresholdConfig())
    assert verdict.status == "KID_SAFE"
    assert verdict.fail_closed_triggered is False


def test_verdict_fails_closed_on_low_confidence() -> None:
    # Even if profanity looks low, confidence 0.55 MUST NOT pass as KID_SAFE!
    verdict = evaluate_verdict(
        _make_answers(profanity=0.05, profanity_conf=0.55, kid_safe=0.90, kid_safe_conf=0.90),
        ThresholdConfig(),
    )
    assert verdict.status == "NEEDS_REVIEW"
    assert verdict.fail_closed_triggered is True


def test_verdict_fails_closed_on_insufficient_audio() -> None:
    verdict = evaluate_verdict(
        _make_answers(audience="insufficient_audio", audience_conf=0.88),
        ThresholdConfig(),
    )
    assert verdict.status == "NEEDS_REVIEW"
    assert verdict.fail_closed_triggered is True


def test_verdict_explicit_on_profanity() -> None:
    verdict = evaluate_verdict(
        _make_answers(profanity=0.89, kid_safe=0.08, severity=3.1, audience="explicit_18_plus"),
        ThresholdConfig(),
    )
    assert verdict.status == "EXPLICIT"


def test_verdict_strict_slur_trigger() -> None:
    verdict = evaluate_verdict(
        _make_answers(profanity=0.10, slurs=0.40, kid_safe=0.60),
        ThresholdConfig(),
    )
    assert verdict.status == "EXPLICIT"


# ---------------------------------------------------------------------------
# 3. FastAPI Endpoint Tests
# ---------------------------------------------------------------------------
def test_api_health_and_schema() -> None:
    client = TestClient(app)
    health = client.get("/api/health")
    assert health.status_code == 200
    body = health.json()
    assert body["model"] == "gemini-decision-2"
    assert body["api_version"] == "v1beta"

    schema = client.get("/api/schema")
    assert schema.status_code == 200
    assert schema.json()["question_count"] == 7


def test_api_analyze_simulator_and_caching() -> None:
    client = TestClient(app)
    payload = {
        "mode": "youtube",
        "youtube_url": "https://www.youtube.com/watch?v=KQetemT1sWc",
        "simulate": True,
    }
    first = client.post("/api/analyze", json=payload)
    assert first.status_code == 200
    data1 = first.json()
    assert data1["source"] == "simulator"
    assert data1["output_tokens"] == 0
    assert data1["verdict"]["status"] == "KID_SAFE"
    assert data1["cached"] is False

    second = client.post("/api/analyze", json=payload)
    assert second.status_code == 200
    assert second.json()["cached"] is True


def test_api_blocks_ssrf_url() -> None:
    client = TestClient(app)
    resp = client.post(
        "/api/analyze",
        json={"mode": "youtube", "youtube_url": "http://169.254.169.254/latest", "simulate": True},
    )
    assert resp.status_code == 400


def test_clean_track_query_and_llm_benchmark_metrics() -> None:
    from backend.services.llm_benchmark import build_comparison_metrics, clean_track_query

    track, artist = clean_track_query(
        "Rick Astley - Never Gonna Give You Up (Official Video) (4K Remaster)",
        "RickAstleyVEVO",
    )
    assert track == "Never Gonna Give You Up"
    assert artist == "Rick Astley"

    answers = _make_answers()
    verdict = evaluate_verdict(answers, ThresholdConfig())
    llm_raw = {
        "contains_profanity": 0.01,
        "contains_slurs_or_hate": 0.0,
        "contains_sexual_explicit": 0.01,
        "contains_violence_drugs": 0.01,
        "kid_safe_overall": 0.98,
        "audience_rating": "all_ages",
        "profanity_severity": 0.05,
        "reasoning": "Clean upbeat song.",
    }
    llm_verdict, dims, agreement, match = build_comparison_metrics(
        answers, verdict, llm_raw, ThresholdConfig()
    )
    assert llm_verdict.status == "KID_SAFE"
    assert match is True
    assert agreement > 0.95
    assert len(dims) == 7

