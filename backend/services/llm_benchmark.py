"""Transient open-lyrics lookup (LRCLIB) and Generative LLM benchmark service.

Copyright & Compliance Guardrail (Buffett & Munger Inversion):
- Lyrics fetched from open community database LRCLIB are analyzed transiently
  in memory ONLY for educational benchmarking against Gemini Decision 2.
- Full lyrics are NEVER persisted, cached, returned in API responses, or
  displayed in the UI. The LLM is explicitly instructed not to quote lyrics.
"""

from __future__ import annotations

import json
import re
import time
from typing import Any, Optional

import httpx

from backend.config import settings
from backend.models import (
    AnalyzeRequest,
    AudioPreviewMetadataDTO,
    LlmComparisonDTO,
    LlmDimensionComparisonDTO,
    QuestionAnswerDTO,
    VerdictDTO,
    VideoMetadataDTO,
)
from backend.services.decision_engine import QUESTION_METADATA
from backend.services.verdict import evaluate_verdict

LLM_BENCHMARK_MODEL = "gemini-3.5-flash-lite"

_NOISE_BRACKETS_RE = re.compile(
    r"\s*[\(\[](?:official|video|audio|lyrics?|hd|4k|remaster(?:ed)?|explicit|clean|radio edit|music video|visualizer|live)[^\)\]]*[\)\]]",
    re.IGNORECASE,
)


def clean_track_query(raw_title: Optional[str], raw_artist: Optional[str]) -> tuple[str, str]:
    """Clean YouTube/music titles like 'Artist - Song (Official Video) [4K]' into (track, artist)."""
    title = (raw_title or "").strip()
    artist = (raw_artist or "").strip()

    # Strip trailing video/remaster tags
    title = _NOISE_BRACKETS_RE.sub("", title).strip()

    # Remove VEVO / Topic channel suffixes from artist
    artist = re.sub(r"\s*-\s*Topic$", "", artist, flags=re.IGNORECASE).strip()
    artist = re.sub(r"VEVO$", "", artist, flags=re.IGNORECASE).strip()

    # If title has "Artist - Track" format, split cleanly
    if " - " in title:
        left, right = title.split(" - ", 1)
        left, right = left.strip(), right.strip()
        if right:
            left_compact = re.sub(r"\s+", "", left).lower()
            artist_compact = re.sub(r"\s+", "", artist).lower()
            if (
                not artist
                or left_compact in artist_compact
                or artist_compact in left_compact
                or "official" in artist_compact
            ):
                artist = left
            title = right

    # Strip "feat. ..." from title for cleaner LRCLIB matching
    title = re.sub(r"\s*[\(\[]?feat\.?[^\)\]]*[\)\]]?", "", title, flags=re.IGNORECASE).strip()
    return title, artist


async def fetch_transient_lyrics(
    raw_title: Optional[str], raw_artist: Optional[str]
) -> tuple[Optional[str], Optional[str]]:
    """Fetch plain lyrics transiently from LRCLIB (never persisted or returned to client)."""
    track, artist = clean_track_query(raw_title, raw_artist)
    if not track:
        return None, None

    try:
        async with httpx.AsyncClient(timeout=7.0) as client:
            if artist:
                resp = await client.get(
                    "https://lrclib.net/api/get",
                    params={"track_name": track, "artist_name": artist},
                )
                if resp.status_code == 200:
                    data = resp.json()
                    plain = (data.get("plainLyrics") or "").strip()
                    if plain:
                        matched = f"{data.get('trackName', track)} — {data.get('artistName', artist)}"
                        return plain, matched

            # Fallback to fuzzy search (track + artist, then track-only for covers/regional songs)
            search_queries = [f"{track} {artist}".strip(), track] if artist else [track]
            for search_q in search_queries:
                sresp = await client.get("https://lrclib.net/api/search", params={"q": search_q})
                if sresp.status_code == 200:
                    items = sresp.json() or []
                    for item in items:
                        plain = (item.get("plainLyrics") or "").strip()
                        if plain:
                            matched = f"{item.get('trackName', track)} — {item.get('artistName', artist)}"
                            return plain, matched
    except httpx.HTTPError:
        return None, None

    return None, None


def build_comparison_metrics(
    decision_answers: dict[str, QuestionAnswerDTO],
    decision_verdict: VerdictDTO,
    llm_raw: dict[str, Any],
    thresholds: Any,
) -> tuple[VerdictDTO, list[LlmDimensionComparisonDTO], float, bool]:
    """Build deterministic verdict and per-dimension agreement score for LLM vs Decision 2."""

    def _clamp01(v: Any, default: float = 0.5) -> float:
        try:
            return max(0.0, min(1.0, float(v)))
        except (TypeError, ValueError):
            return default

    def _clamp4(v: Any, default: float = 0.0) -> float:
        try:
            return max(0.0, min(4.0, float(v)))
        except (TypeError, ValueError):
            return default

    valid_ratings = {"all_ages", "teen_pg13", "explicit_18_plus", "insufficient_audio"}
    llm_rating = str(llm_raw.get("audience_rating", "insufficient_audio"))
    if llm_rating not in valid_ratings:
        llm_rating = "insufficient_audio"

    llm_answers: dict[str, QuestionAnswerDTO] = {
        "contains_profanity": QuestionAnswerDTO(
            key="contains_profanity",
            label=QUESTION_METADATA["contains_profanity"]["label"],
            type="noul",
            value=round(_clamp01(llm_raw.get("contains_profanity"), 0.0), 4),
            confidence=0.90,
            description="LLM estimate",
        ),
        "contains_slurs_or_hate": QuestionAnswerDTO(
            key="contains_slurs_or_hate",
            label=QUESTION_METADATA["contains_slurs_or_hate"]["label"],
            type="noul",
            value=round(_clamp01(llm_raw.get("contains_slurs_or_hate"), 0.0), 4),
            confidence=0.90,
            description="LLM estimate",
        ),
        "contains_sexual_explicit": QuestionAnswerDTO(
            key="contains_sexual_explicit",
            label=QUESTION_METADATA["contains_sexual_explicit"]["label"],
            type="noul",
            value=round(_clamp01(llm_raw.get("contains_sexual_explicit"), 0.0), 4),
            confidence=0.90,
            description="LLM estimate",
        ),
        "contains_violence_drugs": QuestionAnswerDTO(
            key="contains_violence_drugs",
            label=QUESTION_METADATA["contains_violence_drugs"]["label"],
            type="noul",
            value=round(_clamp01(llm_raw.get("contains_violence_drugs"), 0.0), 4),
            confidence=0.90,
            description="LLM estimate",
        ),
        "kid_safe_overall": QuestionAnswerDTO(
            key="kid_safe_overall",
            label=QUESTION_METADATA["kid_safe_overall"]["label"],
            type="noul",
            value=round(_clamp01(llm_raw.get("kid_safe_overall"), 0.5), 4),
            confidence=0.90,
            description="LLM estimate",
        ),
        "audience_rating": QuestionAnswerDTO(
            key="audience_rating",
            label=QUESTION_METADATA["audience_rating"]["label"],
            type="choice",
            value=llm_rating,
            confidence=0.90,
            description="LLM estimate",
        ),
        "profanity_severity": QuestionAnswerDTO(
            key="profanity_severity",
            label=QUESTION_METADATA["profanity_severity"]["label"],
            type="score",
            value=round(_clamp4(llm_raw.get("profanity_severity"), 0.0), 2),
            confidence=0.90,
            description="LLM estimate",
        ),
    }

    llm_verdict = evaluate_verdict(llm_answers, thresholds)

    dimensions: list[LlmDimensionComparisonDTO] = []
    similarities: list[float] = []

    for key, meta in QUESTION_METADATA.items():
        d_ans = decision_answers.get(key)
        l_ans = llm_answers.get(key)
        if not d_ans or not l_ans:
            continue

        if d_ans.type == "noul" and isinstance(d_ans.value, (int, float)) and isinstance(l_ans.value, (int, float)):
            diff = abs(float(d_ans.value) - float(l_ans.value))
            sim = max(0.0, 1.0 - diff)
            similarities.append(sim)
            aligned = diff <= 0.20
            delta_label = f"Δ {diff * 100:.1f}%"
        elif d_ans.type == "score" and isinstance(d_ans.value, (int, float)) and isinstance(l_ans.value, (int, float)):
            diff = abs(float(d_ans.value) - float(l_ans.value))
            sim = max(0.0, 1.0 - diff / 4.0)
            similarities.append(sim)
            aligned = diff <= 0.75
            delta_label = f"Δ {diff:.2f}/4"
        else:
            match = str(d_ans.value) == str(l_ans.value)
            similarities.append(1.0 if match else 0.0)
            aligned = match
            delta_label = "Exact match" if match else "Different class"

        dimensions.append(
            LlmDimensionComparisonDTO(
                key=key,
                label=meta["label"],
                type=d_ans.type,
                decision_value=d_ans.value,
                decision_confidence=d_ans.confidence,
                llm_value=l_ans.value,
                delta_label=delta_label,
                aligned=aligned,
            )
        )

    agreement_score = round(sum(similarities) / len(similarities), 4) if similarities else 0.0
    verdict_match = decision_verdict.status == llm_verdict.status
    return llm_verdict, dimensions, agreement_score, verdict_match


def _simulate_llm_raw(decision_answers: dict[str, QuestionAnswerDTO]) -> dict[str, Any]:
    """Produce a realistic simulated LLM judge response for zero-key Simulator Mode."""
    prof = float(decision_answers["contains_profanity"].value) if "contains_profanity" in decision_answers else 0.05
    kid = float(decision_answers["kid_safe_overall"].value) if "kid_safe_overall" in decision_answers else 0.90
    sev = float(decision_answers["profanity_severity"].value) if "profanity_severity" in decision_answers else 0.1
    aud = str(decision_answers["audience_rating"].value) if "audience_rating" in decision_answers else "all_ages"

    if prof >= 0.5:
        reasoning = (
            "Simulated LLM judge: Full lyrics contain repeated explicit profanity and mature themes, "
            "aligning closely with Decision 2 while consuming extra output tokens for JSON prose."
        )
    elif kid < 0.75:
        reasoning = (
            "Simulated LLM judge: Mild language and mature dramatic themes appear in the full lyrics; "
            "notice how a generative LLM tends to be more opinionated whereas Decision 2 exposes calibrated uncertainty."
        )
    else:
        reasoning = (
            "Simulated LLM judge: Clean, uplifting language throughout with no explicit profanity or adult themes, "
            "matching Decision 2's high-confidence Kid-Safe classification."
        )

    return {
        "contains_profanity": round(max(0.0, min(1.0, prof + (0.02 if prof < 0.95 else -0.02))), 3),
        "contains_slurs_or_hate": round(
            float(decision_answers["contains_slurs_or_hate"].value)
            if "contains_slurs_or_hate" in decision_answers
            else 0.01,
            3,
        ),
        "contains_sexual_explicit": round(
            float(decision_answers["contains_sexual_explicit"].value)
            if "contains_sexual_explicit" in decision_answers
            else 0.02,
            3,
        ),
        "contains_violence_drugs": round(
            float(decision_answers["contains_violence_drugs"].value)
            if "contains_violence_drugs" in decision_answers
            else 0.03,
            3,
        ),
        "kid_safe_overall": round(max(0.0, min(1.0, kid + (0.04 if kid < 0.94 else -0.01))), 3),
        "audience_rating": aud,
        "profanity_severity": round(max(0.0, min(4.0, sev + 0.08)), 2),
        "reasoning": reasoning,
    }


async def run_llm_benchmark(
    req: AnalyzeRequest,
    video_meta: Optional[VideoMetadataDTO],
    audio_meta: Optional[AudioPreviewMetadataDTO],
    decision_answers: dict[str, QuestionAnswerDTO],
    decision_verdict: VerdictDTO,
) -> LlmComparisonDTO:
    """Fetch transient lyrics (if song) and benchmark Decision 2 vs Gemini 3.5 Flash-Lite."""
    lyrics_text: Optional[str] = None
    lyrics_source: str = "not_found"
    matched_track: Optional[str] = None

    if req.mode == "text" and req.text_content:
        lyrics_text = req.text_content.strip()
        lyrics_source = "user_text"
    else:
        raw_title = (
            audio_meta.title
            if audio_meta
            else (video_meta.title if video_meta else req.song_title)
        )
        raw_artist = (
            audio_meta.artist
            if audio_meta
            else (video_meta.author if video_meta else req.artist)
        )
        lyrics_text, matched_track = await fetch_transient_lyrics(raw_title, raw_artist)
        if lyrics_text:
            lyrics_source = "lrclib_transient"

    word_count = len(lyrics_text.split()) if lyrics_text else 0
    scope_note = (
        "Note: Decision 2 evaluated the 30-second audio preview while the LLM evaluated the full song lyrics—differences can reflect explicit lines outside the 30s preview."
        if req.mode == "audio_preview" and lyrics_source == "lrclib_transient"
        else None
    )

    if req.simulate:
        llm_raw = _simulate_llm_raw(decision_answers)
        llm_verdict, dimensions, agreement_score, verdict_match = build_comparison_metrics(
            decision_answers, decision_verdict, llm_raw, req.thresholds
        )
        return LlmComparisonDTO(
            status="completed",
            source="simulator",
            llm_model=LLM_BENCHMARK_MODEL,
            lyrics_source=lyrics_source if lyrics_source != "not_found" else "lrclib_transient",
            lyrics_word_count=word_count or 340,
            matched_track=matched_track or (audio_meta.title if audio_meta else (video_meta.title if video_meta else None)),
            latency_ms=812.4,
            input_tokens=max(420, int((word_count or 340) * 1.45) + 180),
            output_tokens=138,
            llm_verdict=llm_verdict,
            verdict_match=verdict_match,
            agreement_score=agreement_score,
            reasoning=llm_raw["reasoning"],
            scope_note=scope_note,
            dimensions=dimensions,
        )

    if not lyrics_text:
        return LlmComparisonDTO(
            status="unavailable",
            source="none",
            llm_model=LLM_BENCHMARK_MODEL,
            lyrics_source="not_found",
            lyrics_word_count=0,
            reasoning=(
                "No matching public lyrics were found on LRCLIB for this track (it may be instrumental, "
                "a remix, or use a non-standard YouTube title). Decision 2 still evaluated the audio directly."
            ),
        )

    if not settings.has_gemini_key:
        return LlmComparisonDTO(
            status="unavailable",
            source="none",
            llm_model=LLM_BENCHMARK_MODEL,
            lyrics_source=lyrics_source,
            lyrics_word_count=word_count,
            matched_track=matched_track,
            reasoning="Configure GEMINI_API_KEY to run the live Gemini 3.5 Flash-Lite comparison.",
        )

    prompt = (
        "You are benchmarking a song safety classifier. Evaluate ONLY the lyrics below for foul language, "
        "suggestive/sexual innuendo, and child suitability (under 12). "
        "MULTILINGUAL RULE: If the lyrics are non-English or transliterated (e.g., Hindi/Hinglish, Bhojpuri, "
        "Punjabi, Spanish, French, Korean), first mentally translate the lyrics, idioms, and cultural double "
        "entendres into English and score based on their true translated meaning. "
        "IMPORTANT: Do NOT quote lyrics verbatim in your reasoning.\n"
        "Return strict JSON with exact keys:\n"
        "- contains_profanity: number 0.0 to 1.0\n"
        "- contains_slurs_or_hate: number 0.0 to 1.0\n"
        "- contains_sexual_explicit: number 0.0 to 1.0 (include suggestive sexual innuendo & adult double entendres)\n"
        "- contains_violence_drugs: number 0.0 to 1.0\n"
        "- kid_safe_overall: number 0.0 to 1.0\n"
        "- audience_rating: one of 'all_ages', 'teen_pg13', 'explicit_18_plus', 'insufficient_audio'\n"
        "- profanity_severity: number 0.0 to 4.0 (0=clean, 1=mild, 2=moderate, 3=frequent, 4=heavy)\n"
        "- reasoning: 1-2 concise sentences summarizing detected language, translated themes, and suitability without quoting lyrics.\n\n"
        f"Lyrics:\n{lyrics_text[:7000]}"
    )

    started = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=18.0) as client:
            resp = await client.post(
                f"https://generativelanguage.googleapis.com/v1beta/models/{LLM_BENCHMARK_MODEL}:generateContent",
                headers={
                    "x-goog-api-key": settings.gemini_api_key,
                    "Content-Type": "application/json",
                },
                json={
                    "contents": [{"parts": [{"text": prompt}]}],
                    "generationConfig": {
                        "responseMimeType": "application/json",
                        "temperature": 0.1,
                    },
                },
            )
        latency_ms = round((time.perf_counter() - started) * 1000, 2)
        if resp.status_code != 200:
            return LlmComparisonDTO(
                status="error",
                source="none",
                llm_model=LLM_BENCHMARK_MODEL,
                lyrics_source=lyrics_source,
                lyrics_word_count=word_count,
                matched_track=matched_track,
                latency_ms=latency_ms,
                reasoning=f"LLM benchmark call returned HTTP {resp.status_code}. Decision 2 result above is unaffected.",
            )

        body = resp.json()
        raw_text = body["candidates"][0]["content"]["parts"][0]["text"]
        llm_raw = json.loads(raw_text)
        usage = body.get("usageMetadata") or {}

        llm_verdict, dimensions, agreement_score, verdict_match = build_comparison_metrics(
            decision_answers, decision_verdict, llm_raw, req.thresholds
        )

        return LlmComparisonDTO(
            status="completed",
            source="live_llm",
            llm_model=LLM_BENCHMARK_MODEL,
            lyrics_source=lyrics_source,
            lyrics_word_count=word_count,
            matched_track=matched_track,
            latency_ms=latency_ms,
            input_tokens=usage.get("promptTokenCount"),
            output_tokens=usage.get("candidatesTokenCount"),
            llm_verdict=llm_verdict,
            verdict_match=verdict_match,
            agreement_score=agreement_score,
            reasoning=str(llm_raw.get("reasoning", "")).strip(),
            scope_note=scope_note,
            dimensions=dimensions,
        )
    except Exception as exc:  # noqa: BLE001 - never break primary Decision 2 response
        return LlmComparisonDTO(
            status="error",
            source="none",
            llm_model=LLM_BENCHMARK_MODEL,
            lyrics_source=lyrics_source,
            lyrics_word_count=word_count,
            matched_track=matched_track,
            reasoning=f"LLM benchmark skipped due to error: {exc}",
        )
