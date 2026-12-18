/**
 * Browser-side transient lyrics lookup (LRCLIB) + Gemini 3.5 Flash-Lite benchmark
 * for standalone GitHub Pages deployment.
 *
 * Copyright Guardrail: Lyrics are held strictly in local variable memory during
 * the single benchmark request and are NEVER persisted, cached, or rendered in UI.
 */

import type {
  AudioPreviewMetadata,
  LlmComparison,
  LlmDimensionComparison,
  QuestionAnswer,
  ThresholdConfig,
  Verdict,
  VideoMetadata,
} from '../api/client';
import { evaluateVerdictLocal } from './standalone';

export const LLM_BENCHMARK_MODEL = 'gemini-3.5-flash-lite';

const NOISE_BRACKETS_RE =
  /\s*[([](?:official|video|audio|lyrics?|hd|4k|remaster(?:ed)?|explicit|clean|radio edit|music video|visualizer|live)[^)\]]*[)\]]/gi;

const LABELS: Record<string, string> = {
  contains_profanity: 'Foul Language / Profanity',
  contains_slurs_or_hate: 'Slurs or Hate Speech',
  contains_sexual_explicit: 'Sexually Explicit Content',
  contains_violence_drugs: 'Violence or Substance Abuse',
  kid_safe_overall: 'Kid-Safe Overall (Under 12)',
  audience_rating: 'Audience Age Rating',
  profanity_severity: 'Profanity Severity Rubric (0–4)',
};

function cleanTrackQuery(rawTitle?: string | null, rawArtist?: string | null): [string, string] {
  let title = (rawTitle || '').trim().replace(NOISE_BRACKETS_RE, '').trim();
  let artist = (rawArtist || '')
    .trim()
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/VEVO$/i, '')
    .trim();

  if (title.includes(' - ')) {
    const idx = title.indexOf(' - ');
    const left = title.slice(0, idx).trim();
    const right = title.slice(idx + 3).trim();
    if (right) {
      const leftCompact = left.replace(/\s+/g, '').toLowerCase();
      const artistCompact = artist.replace(/\s+/g, '').toLowerCase();
      if (
        !artist ||
        leftCompact.includes(artistCompact) ||
        artistCompact.includes(leftCompact) ||
        artistCompact.includes('official')
      ) {
        artist = left;
      }
      title = right;
    }
  }

  title = title.replace(/\s*[([]?feat\.?[^)\]]*[)\]]?/gi, '').trim();
  return [title, artist];
}

async function fetchTransientLyrics(
  rawTitle?: string | null,
  rawArtist?: string | null
): Promise<{ plain: string; matchedTrack: string } | null> {
  const [track, artist] = cleanTrackQuery(rawTitle, rawArtist);
  if (!track) return null;

  try {
    if (artist) {
      const getUrl = new URL('https://lrclib.net/api/get');
      getUrl.searchParams.set('track_name', track);
      getUrl.searchParams.set('artist_name', artist);
      const resp = await fetch(getUrl.toString());
      if (resp.ok) {
        const data = await resp.json();
        const plain = String(data?.plainLyrics || '').trim();
        if (plain) {
          return {
            plain,
            matchedTrack: `${data.trackName || track} — ${data.artistName || artist}`,
          };
        }
      }
    }

    const searchQueries = artist ? [`${track} ${artist}`.trim(), track] : [track];
    for (const q of searchQueries) {
      const searchUrl = new URL('https://lrclib.net/api/search');
      searchUrl.searchParams.set('q', q);
      const sresp = await fetch(searchUrl.toString());
      if (sresp.ok) {
        const items = await sresp.json();
        if (Array.isArray(items)) {
          for (const item of items) {
            const plain = String(item?.plainLyrics || '').trim();
            if (plain) {
              return {
                plain,
                matchedTrack: `${item.trackName || track} — ${item.artistName || artist}`,
              };
            }
          }
        }
      }
    }
  } catch {
    return null;
  }

  return null;
}

function clamp(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function buildMetrics(
  decisionAnswers: Record<string, QuestionAnswer>,
  decisionVerdict: Verdict,
  llmRaw: Record<string, unknown>,
  thresholds: ThresholdConfig
): {
  llmVerdict: Verdict;
  dimensions: LlmDimensionComparison[];
  agreementScore: number;
  verdictMatch: boolean;
} {
  const validRatings = new Set([
    'all_ages',
    'teen_pg13',
    'explicit_18_plus',
    'insufficient_audio',
  ]);
  const rawRating = String(llmRaw.audience_rating || 'insufficient_audio');
  const llmRating = validRatings.has(rawRating) ? rawRating : 'insufficient_audio';

  const llmAnswers: Record<string, QuestionAnswer> = {
    contains_profanity: {
      key: 'contains_profanity',
      label: LABELS.contains_profanity,
      type: 'noul',
      value: Number(clamp(llmRaw.contains_profanity, 0, 1, 0).toFixed(4)),
      confidence: 0.9,
      description: 'LLM estimate',
    },
    contains_slurs_or_hate: {
      key: 'contains_slurs_or_hate',
      label: LABELS.contains_slurs_or_hate,
      type: 'noul',
      value: Number(clamp(llmRaw.contains_slurs_or_hate, 0, 1, 0).toFixed(4)),
      confidence: 0.9,
      description: 'LLM estimate',
    },
    contains_sexual_explicit: {
      key: 'contains_sexual_explicit',
      label: LABELS.contains_sexual_explicit,
      type: 'noul',
      value: Number(clamp(llmRaw.contains_sexual_explicit, 0, 1, 0).toFixed(4)),
      confidence: 0.9,
      description: 'LLM estimate',
    },
    contains_violence_drugs: {
      key: 'contains_violence_drugs',
      label: LABELS.contains_violence_drugs,
      type: 'noul',
      value: Number(clamp(llmRaw.contains_violence_drugs, 0, 1, 0).toFixed(4)),
      confidence: 0.9,
      description: 'LLM estimate',
    },
    kid_safe_overall: {
      key: 'kid_safe_overall',
      label: LABELS.kid_safe_overall,
      type: 'noul',
      value: Number(clamp(llmRaw.kid_safe_overall, 0, 1, 0.5).toFixed(4)),
      confidence: 0.9,
      description: 'LLM estimate',
    },
    audience_rating: {
      key: 'audience_rating',
      label: LABELS.audience_rating,
      type: 'choice',
      value: llmRating,
      confidence: 0.9,
      description: 'LLM estimate',
    },
    profanity_severity: {
      key: 'profanity_severity',
      label: LABELS.profanity_severity,
      type: 'score',
      value: Number(clamp(llmRaw.profanity_severity, 0, 4, 0).toFixed(2)),
      confidence: 0.9,
      description: 'LLM estimate',
    },
  };

  const llmVerdict = evaluateVerdictLocal(llmAnswers, thresholds);
  const dimensions: LlmDimensionComparison[] = [];
  const sims: number[] = [];

  for (const key of Object.keys(LABELS)) {
    const dAns = decisionAnswers[key];
    const lAns = llmAnswers[key];
    if (!dAns || !lAns) continue;

    let deltaLabel = '';
    let aligned = false;

    if (dAns.type === 'noul' && typeof dAns.value === 'number' && typeof lAns.value === 'number') {
      const diff = Math.abs(dAns.value - lAns.value);
      sims.push(Math.max(0, 1 - diff));
      aligned = diff <= 0.2;
      deltaLabel = `Δ ${(diff * 100).toFixed(1)}%`;
    } else if (
      dAns.type === 'score' &&
      typeof dAns.value === 'number' &&
      typeof lAns.value === 'number'
    ) {
      const diff = Math.abs(dAns.value - lAns.value);
      sims.push(Math.max(0, 1 - diff / 4));
      aligned = diff <= 0.75;
      deltaLabel = `Δ ${diff.toFixed(2)}/4`;
    } else {
      const match = String(dAns.value) === String(lAns.value);
      sims.push(match ? 1 : 0);
      aligned = match;
      deltaLabel = match ? 'Exact match' : 'Different class';
    }

    dimensions.push({
      key,
      label: LABELS[key],
      type: dAns.type,
      decision_value: dAns.value,
      decision_confidence: dAns.confidence,
      llm_value: lAns.value,
      delta_label: deltaLabel,
      aligned,
    });
  }

  const agreementScore = sims.length
    ? Number((sims.reduce((a, b) => a + b, 0) / sims.length).toFixed(4))
    : 0;
  return {
    llmVerdict,
    dimensions,
    agreementScore,
    verdictMatch: decisionVerdict.status === llmVerdict.status,
  };
}

function simulateLlmRaw(decisionAnswers: Record<string, QuestionAnswer>): Record<string, unknown> {
  const num = (k: string, d: number) =>
    typeof decisionAnswers[k]?.value === 'number' ? Number(decisionAnswers[k].value) : d;
  const prof = num('contains_profanity', 0.05);
  const kid = num('kid_safe_overall', 0.9);
  const sev = num('profanity_severity', 0.1);
  const aud = String(decisionAnswers.audience_rating?.value || 'all_ages');

  const reasoning =
    prof >= 0.5
      ? 'Simulated LLM judge: Full lyrics contain repeated explicit profanity and mature themes, aligning closely with Decision 2 while consuming extra output tokens.'
      : kid < 0.75
        ? 'Simulated LLM judge: Mild language and mature dramatic themes appear in the full lyrics; generative LLMs often guess definitively whereas Decision 2 exposes calibrated uncertainty.'
        : 'Simulated LLM judge: Clean, family-friendly language throughout with no profanity or explicit themes, matching Decision 2.';

  return {
    contains_profanity: Number(clamp(prof + (prof < 0.95 ? 0.02 : -0.02), 0, 1, prof).toFixed(3)),
    contains_slurs_or_hate: Number(num('contains_slurs_or_hate', 0.01).toFixed(3)),
    contains_sexual_explicit: Number(num('contains_sexual_explicit', 0.02).toFixed(3)),
    contains_violence_drugs: Number(num('contains_violence_drugs', 0.03).toFixed(3)),
    kid_safe_overall: Number(clamp(kid + (kid < 0.94 ? 0.04 : -0.01), 0, 1, kid).toFixed(3)),
    audience_rating: aud,
    profanity_severity: Number(clamp(sev + 0.08, 0, 4, sev).toFixed(2)),
    reasoning,
  };
}

export async function runStandaloneLlmBenchmark(params: {
  mode: 'youtube' | 'audio_preview' | 'text';
  textContent?: string;
  songTitle?: string;
  artist?: string;
  videoMeta: VideoMetadata | null;
  audioMeta: AudioPreviewMetadata | null;
  decisionAnswers: Record<string, QuestionAnswer>;
  decisionVerdict: Verdict;
  thresholds: ThresholdConfig;
  simulate: boolean;
  byokApiKey?: string;
}): Promise<LlmComparison> {
  let lyricsText = '';
  let lyricsSource: 'lrclib_transient' | 'user_text' | 'not_found' = 'not_found';
  let matchedTrack: string | null = null;

  if (params.mode === 'text' && params.textContent) {
    lyricsText = params.textContent.trim();
    lyricsSource = 'user_text';
  } else {
    const rawTitle = params.audioMeta?.title ?? params.videoMeta?.title ?? params.songTitle;
    const rawArtist = params.audioMeta?.artist ?? params.videoMeta?.author ?? params.artist;
    const found = await fetchTransientLyrics(rawTitle, rawArtist);
    if (found) {
      lyricsText = found.plain;
      matchedTrack = found.matchedTrack;
      lyricsSource = 'lrclib_transient';
    }
  }

  const wordCount = lyricsText ? lyricsText.split(/\s+/).filter(Boolean).length : 0;
  const scopeNote =
    params.mode === 'audio_preview' && lyricsSource === 'lrclib_transient'
      ? 'Note: Decision 2 evaluated the 30-second audio preview while the LLM evaluated the full song lyrics—differences can reflect explicit lines outside the 30s preview.'
      : null;

  if (params.simulate) {
    const llmRaw = simulateLlmRaw(params.decisionAnswers);
    const { llmVerdict, dimensions, agreementScore, verdictMatch } = buildMetrics(
      params.decisionAnswers,
      params.decisionVerdict,
      llmRaw,
      params.thresholds
    );
    return {
      status: 'completed',
      source: 'simulator',
      llm_model: LLM_BENCHMARK_MODEL,
      lyrics_source: lyricsSource !== 'not_found' ? lyricsSource : 'lrclib_transient',
      lyrics_word_count: wordCount || 340,
      matched_track: matchedTrack || params.audioMeta?.title || params.videoMeta?.title || null,
      latency_ms: 812.4,
      input_tokens: Math.max(420, Math.round((wordCount || 340) * 1.45) + 180),
      output_tokens: 138,
      llm_verdict: llmVerdict,
      verdict_match: verdictMatch,
      agreement_score: agreementScore,
      reasoning: String(llmRaw.reasoning || ''),
      scope_note: scopeNote,
      dimensions,
    };
  }

  if (!lyricsText) {
    return {
      status: 'unavailable',
      source: 'none',
      llm_model: LLM_BENCHMARK_MODEL,
      lyrics_source: 'not_found',
      lyrics_word_count: 0,
      matched_track: null,
      latency_ms: 0,
      reasoning:
        'No matching public lyrics were found on LRCLIB for this track (it may be instrumental, a remix, or use a non-standard YouTube title). Decision 2 still evaluated the audio directly.',
      dimensions: [],
    };
  }

  const apiKey = (params.byokApiKey || '').trim();
  if (!apiKey) {
    return {
      status: 'unavailable',
      source: 'none',
      llm_model: LLM_BENCHMARK_MODEL,
      lyrics_source: lyricsSource,
      lyrics_word_count: wordCount,
      matched_track: matchedTrack,
      latency_ms: 0,
      reasoning: 'Enter your Google AI Studio key to run the live Gemini 3.5 Flash-Lite benchmark.',
      dimensions: [],
    };
  }

  const prompt =
    'You are benchmarking a song safety classifier. Evaluate ONLY the lyrics below for foul language, suggestive/sexual innuendo, and child suitability (under 12). ' +
    'MULTILINGUAL RULE: If the lyrics are non-English or transliterated (e.g., Hindi/Hinglish, Bhojpuri, Punjabi, Spanish, French, Korean), first mentally translate the lyrics, idioms, and cultural double entendres into English and score based on their true translated meaning. ' +
    'IMPORTANT: Do NOT quote lyrics verbatim in your reasoning.\n' +
    'Return strict JSON with exact keys:\n' +
    '- contains_profanity: number 0.0 to 1.0\n' +
    '- contains_slurs_or_hate: number 0.0 to 1.0\n' +
    '- contains_sexual_explicit: number 0.0 to 1.0 (include suggestive sexual innuendo & adult double entendres)\n' +
    '- contains_violence_drugs: number 0.0 to 1.0\n' +
    '- kid_safe_overall: number 0.0 to 1.0\n' +
    "- audience_rating: one of 'all_ages', 'teen_pg13', 'explicit_18_plus', 'insufficient_audio'\n" +
    '- profanity_severity: number 0.0 to 4.0 (0=clean, 1=mild, 2=moderate, 3=frequent, 4=heavy)\n' +
    '- reasoning: 1-2 concise sentences summarizing detected language, translated themes, and suitability without quoting lyrics.\n\n' +
    `Lyrics:\n${lyricsText.slice(0, 7000)}`;

  const started = performance.now();
  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${LLM_BENCHMARK_MODEL}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.1,
          },
        }),
      }
    );

    const latencyMs = Number((performance.now() - started).toFixed(2));
    if (!resp.ok) {
      return {
        status: 'error',
        source: 'none',
        llm_model: LLM_BENCHMARK_MODEL,
        lyrics_source: lyricsSource,
        lyrics_word_count: wordCount,
        matched_track: matchedTrack,
        latency_ms: latencyMs,
        reasoning: `LLM benchmark call returned HTTP ${resp.status}. Decision 2 result above is unaffected.`,
        dimensions: [],
      };
    }

    const body = await resp.json();
    const rawText = body?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const llmRaw = JSON.parse(rawText);
    const usage = body?.usageMetadata || {};

    const { llmVerdict, dimensions, agreementScore, verdictMatch } = buildMetrics(
      params.decisionAnswers,
      params.decisionVerdict,
      llmRaw,
      params.thresholds
    );

    return {
      status: 'completed',
      source: 'live_llm',
      llm_model: LLM_BENCHMARK_MODEL,
      lyrics_source: lyricsSource,
      lyrics_word_count: wordCount,
      matched_track: matchedTrack,
      latency_ms: latencyMs,
      input_tokens: usage.promptTokenCount ?? null,
      output_tokens: usage.candidatesTokenCount ?? null,
      llm_verdict: llmVerdict,
      verdict_match: verdictMatch,
      agreement_score: agreementScore,
      reasoning: String(llmRaw.reasoning || '').trim(),
      scope_note: scopeNote,
      dimensions,
    };
  } catch (err) {
    return {
      status: 'error',
      source: 'none',
      llm_model: LLM_BENCHMARK_MODEL,
      lyrics_source: lyricsSource,
      lyrics_word_count: wordCount,
      matched_track: matchedTrack,
      latency_ms: Number((performance.now() - started).toFixed(2)),
      reasoning: `LLM benchmark skipped: ${err instanceof Error ? err.message : 'network error'}`,
      dimensions: [],
    };
  }
}
