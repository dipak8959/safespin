"""Deterministic fail-closed 3-zone verdict engine.

Core design principle (Buffett & Munger Asymmetric Downside):
Keep AI probability estimation in Gemini Decision 2, and keep safety policy
and thresholds strictly in deterministic, unit-tested Python code.
Never falsely label an ambiguous or low-confidence track as KID_SAFE.
"""

from __future__ import annotations

from backend.models import QuestionAnswerDTO, ThresholdConfig, VerdictDTO


def _num(answers: dict[str, QuestionAnswerDTO], key: str, default: float = 0.5) -> float:
    ans = answers.get(key)
    if ans is None or not isinstance(ans.value, (int, float)):
        return default
    return float(ans.value)


def _str(answers: dict[str, QuestionAnswerDTO], key: str, default: str = "") -> str:
    ans = answers.get(key)
    if ans is None:
        return default
    return str(ans.value)


def _conf(answers: dict[str, QuestionAnswerDTO], key: str, default: float = 0.0) -> float:
    ans = answers.get(key)
    if ans is None:
        return default
    return float(ans.confidence)


def evaluate_verdict(
    answers: dict[str, QuestionAnswerDTO],
    thresholds: ThresholdConfig,
) -> VerdictDTO:
    """Compute a deterministic KID_SAFE / NEEDS_REVIEW / EXPLICIT verdict."""
    profanity_p = _num(answers, "contains_profanity", 0.5)
    slurs_p = _num(answers, "contains_slurs_or_hate", 0.5)
    sexual_p = _num(answers, "contains_sexual_explicit", 0.5)
    violence_p = _num(answers, "contains_violence_drugs", 0.5)
    kid_safe_p = _num(answers, "kid_safe_overall", 0.0)
    severity_score = _num(answers, "profanity_severity", 2.0)
    audience_choice = _str(answers, "audience_rating", "insufficient_audio")

    core_keys = [
        "contains_profanity",
        "contains_slurs_or_hate",
        "contains_sexual_explicit",
        "kid_safe_overall",
        "profanity_severity",
    ]
    confidences = [_conf(answers, k, 0.0) for k in core_keys if k in answers]
    min_conf = min(confidences) if confidences else 0.0

    # 1. Explicit triggers first (asymmetric downside protection)
    explicit_reasons: list[str] = []
    if profanity_p >= thresholds.explicit_trigger:
        explicit_reasons.append(
            f"Profanity probability {profanity_p:.0%} >= explicit threshold {thresholds.explicit_trigger:.0%}."
        )
    if slurs_p >= thresholds.slurs_explicit_trigger:
        explicit_reasons.append(
            f"Slurs/hate probability {slurs_p:.0%} >= strict threshold {thresholds.slurs_explicit_trigger:.0%}."
        )
    if sexual_p >= thresholds.explicit_trigger:
        explicit_reasons.append(
            f"Sexually explicit probability {sexual_p:.0%} >= threshold {thresholds.explicit_trigger:.0%}."
        )
    if violence_p >= max(thresholds.explicit_trigger, 0.65):
        explicit_reasons.append(
            f"Violence/substance probability {violence_p:.0%} indicates mature themes."
        )
    if severity_score >= thresholds.severity_explicit_trigger:
        explicit_reasons.append(
            f"Profanity severity rubric {severity_score:.2f}/4.0 >= threshold {thresholds.severity_explicit_trigger:.2f}."
        )
    if (
        audience_choice == "explicit_18_plus"
        and _conf(answers, "audience_rating", 0.0) >= thresholds.min_confidence
    ):
        explicit_reasons.append(
            f"Audience rating classified as Explicit (18+) with {_conf(answers, 'audience_rating', 0.0):.0%} confidence."
        )

    if explicit_reasons:
        return VerdictDTO(
            status="EXPLICIT",
            headline="Explicit Content Detected — Not Kid-Safe",
            reasons=explicit_reasons,
            kid_safe_probability=round(kid_safe_p, 4),
            profanity_probability=round(profanity_p, 4),
            min_confidence_observed=round(min_conf, 4),
            fail_closed_triggered=False,
        )

    # 2. Fail-closed confidence & signal-quality gate
    review_reasons: list[str] = []
    fail_closed = False

    if audience_choice == "insufficient_audio":
        fail_closed = True
        review_reasons.append(
            "Model flagged insufficient clear vocal/lyric signal — failing closed to human review."
        )

    low_conf_questions = [
        f"{k} ({_conf(answers, k, 0.0):.0%})"
        for k in core_keys
        if k in answers and _conf(answers, k, 0.0) < thresholds.min_confidence
    ]
    if low_conf_questions:
        fail_closed = True
        review_reasons.append(
            f"Low model confidence below {thresholds.min_confidence:.0%} on: {', '.join(low_conf_questions)}."
        )

    if review_reasons:
        return VerdictDTO(
            status="NEEDS_REVIEW",
            headline="Uncertain Signal — Human Review Recommended",
            reasons=review_reasons,
            kid_safe_probability=round(kid_safe_p, 4),
            profanity_probability=round(profanity_p, 4),
            min_confidence_observed=round(min_conf, 4),
            fail_closed_triggered=fail_closed,
        )

    # 3. Strict Kid-Safe gate (every single safety condition must pass)
    borderline_reasons: list[str] = []
    if profanity_p > thresholds.profanity_max_for_safe:
        borderline_reasons.append(
            f"Profanity probability {profanity_p:.0%} exceeds clean ceiling {thresholds.profanity_max_for_safe:.0%}."
        )
    if slurs_p > thresholds.slurs_max_for_safe:
        borderline_reasons.append(
            f"Slurs/hate probability {slurs_p:.0%} exceeds clean ceiling {thresholds.slurs_max_for_safe:.0%}."
        )
    if sexual_p > thresholds.sexual_max_for_safe:
        borderline_reasons.append(
            f"Sexually explicit probability {sexual_p:.0%} exceeds clean ceiling {thresholds.sexual_max_for_safe:.0%}."
        )
    if violence_p > thresholds.violence_max_for_safe:
        borderline_reasons.append(
            f"Violence/substance probability {violence_p:.0%} exceeds clean ceiling {thresholds.violence_max_for_safe:.0%}."
        )
    if kid_safe_p < thresholds.kid_safe_min:
        borderline_reasons.append(
            f"Kid-safe probability {kid_safe_p:.0%} is below required minimum {thresholds.kid_safe_min:.0%}."
        )
    if severity_score >= 1.0:
        borderline_reasons.append(
            f"Profanity severity rubric {severity_score:.2f}/4.0 indicates mild language or mature themes."
        )
    if audience_choice == "teen_pg13":
        borderline_reasons.append("Audience rating suggests Teen (PG-13) rather than All Ages.")

    if borderline_reasons:
        return VerdictDTO(
            status="NEEDS_REVIEW",
            headline="Borderline / Mature Themes — Review Before Kids Listen",
            reasons=borderline_reasons,
            kid_safe_probability=round(kid_safe_p, 4),
            profanity_probability=round(profanity_p, 4),
            min_confidence_observed=round(min_conf, 4),
            fail_closed_triggered=False,
        )

    return VerdictDTO(
        status="KID_SAFE",
        headline="Clean & Kid-Safe — Passed All Policy Gates",
        reasons=[
            f"Kid-safe probability {kid_safe_p:.0%} >= {thresholds.kid_safe_min:.0%} minimum.",
            f"Profanity probability {profanity_p:.0%} <= {thresholds.profanity_max_for_safe:.0%} ceiling.",
            f"All core checks exceeded {thresholds.min_confidence:.0%} confidence (min {min_conf:.0%}).",
        ],
        kid_safe_probability=round(kid_safe_p, 4),
        profanity_probability=round(profanity_p, 4),
        min_confidence_observed=round(min_conf, 4),
        fail_closed_triggered=False,
    )
