import {
  evaluateVerdictLocal,
  standaloneAnalyzeSong,
  standaloneSearchSongs,
} from '../engine/standalone';

export interface ThresholdConfig {
  profanity_max_for_safe: number;
  slurs_max_for_safe: number;
  sexual_max_for_safe: number;
  violence_max_for_safe: number;
  kid_safe_min: number;
  min_confidence: number;
  explicit_trigger: number;
  slurs_explicit_trigger: number;
  severity_explicit_trigger: number;
}

export const DEFAULT_THRESHOLDS: ThresholdConfig = {
  profanity_max_for_safe: 0.15,
  slurs_max_for_safe: 0.1,
  sexual_max_for_safe: 0.15,
  violence_max_for_safe: 0.25,
  kid_safe_min: 0.85,
  min_confidence: 0.75,
  explicit_trigger: 0.5,
  slurs_explicit_trigger: 0.35,
  severity_explicit_trigger: 2.0,
};

export interface VideoMetadata {
  video_id: string;
  canonical_url: string;
  embed_url: string;
  title: string;
  author?: string | null;
  thumbnail_url: string;
  duration_seconds?: number | null;
}

export interface AudioPreviewMetadata {
  preview_url: string;
  title: string;
  artist: string;
  thumbnail_url?: string | null;
  youtube_search_url?: string | null;
}

export interface QuestionAnswer {
  key: string;
  label: string;
  type: 'noul' | 'choice' | 'score';
  value: number | string;
  confidence: number;
  probabilities?: Record<string, number> | null;
  legend?: string[] | null;
  description: string;
}

export interface Verdict {
  status: 'KID_SAFE' | 'NEEDS_REVIEW' | 'EXPLICIT';
  headline: string;
  reasons: string[];
  kid_safe_probability: number;
  profanity_probability: number;
  min_confidence_observed: number;
  fail_closed_triggered: boolean;
}

export interface LlmDimensionComparison {
  key: string;
  label: string;
  type: 'noul' | 'choice' | 'score';
  decision_value: number | string;
  decision_confidence: number;
  llm_value: number | string;
  delta_label: string;
  aligned: boolean;
}

export interface LlmComparison {
  status: 'completed' | 'unavailable' | 'error';
  source: 'live_llm' | 'simulator' | 'none';
  llm_model: string;
  lyrics_source: 'lrclib_transient' | 'user_text' | 'not_found';
  lyrics_word_count: number;
  matched_track?: string | null;
  latency_ms: number;
  input_tokens?: number | null;
  output_tokens?: number | null;
  llm_verdict?: Verdict | null;
  verdict_match?: boolean | null;
  agreement_score?: number | null;
  reasoning: string;
  scope_note?: string | null;
  dimensions: LlmDimensionComparison[];
}

export interface AnalyzeResponse {
  source: 'live_gemini_decision_2' | 'simulator';
  cached: boolean;
  model: string;
  latency_ms: number;
  input_tokens?: number | null;
  output_tokens: number;
  video_meta?: VideoMetadata | null;
  audio_meta?: AudioPreviewMetadata | null;
  verdict: Verdict;
  answers: Record<string, QuestionAnswer>;
  llm_comparison?: LlmComparison | null;
  thresholds_used: ThresholdConfig;
  raw_request: Record<string, unknown>;
  raw_response: Record<string, unknown>;
}

export interface SongSuggestion {
  title: string;
  artist: string;
  source: 'youtube_api' | 'itunes_metadata' | 'curated_demo';
  video_id?: string | null;
  youtube_url?: string | null;
  audio_preview_url?: string | null;
  youtube_search_url: string;
  thumbnail_url?: string | null;
  duration_seconds?: number | null;
  channel_title?: string | null;
  demo_profile?: 'clean' | 'explicit' | 'borderline' | null;
}

export interface SearchResponse {
  query: string;
  provider: 'youtube_api' | 'open_metadata';
  has_youtube_api_key: boolean;
  suggestions: SongSuggestion[];
}

export interface HealthResponse {
  status: 'ok';
  runtime: 'fastapi' | 'standalone';
  model: string;
  api_version: string;
  gemini_configured: boolean;
  youtube_configured: boolean;
  max_video_duration_seconds: number;
  rate_limit_rpm: number;
}

const IS_STATIC_HOST =
  typeof window !== 'undefined' &&
  (window.location.hostname.endsWith('.github.io') || window.location.protocol === 'file:');

let useStandaloneMode = IS_STATIC_HOST;

async function parseApiResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body && typeof body.detail === 'string') {
        detail = body.detail;
      }
    } catch {
      // keep status message
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export async function fetchHealth(): Promise<HealthResponse> {
  if (!IS_STATIC_HOST) {
    try {
      const res = await fetch('/api/health');
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = await res.json();
        if (data && data.status === 'ok') {
          useStandaloneMode = false;
          return { ...data, runtime: 'fastapi' };
        }
      }
    } catch {
      // No backend present (e.g. static deployment)
    }
  }

  useStandaloneMode = true;
  return {
    status: 'ok',
    runtime: 'standalone',
    model: 'gemini-decision-2',
    api_version: 'v1beta',
    gemini_configured: false,
    youtube_configured: false,
    max_video_duration_seconds: 600,
    rate_limit_rpm: 15,
  };
}

export async function searchSongs(
  query: string,
  youtubeApiKey?: string
): Promise<SearchResponse> {
  if (useStandaloneMode) {
    return standaloneSearchSongs(query, youtubeApiKey);
  }
  const res = await fetch(`/api/search?q=${encodeURIComponent(query)}&limit=8`);
  return parseApiResponse<SearchResponse>(res);
}

export async function analyzeSong(payload: {
  mode: 'youtube' | 'audio_preview' | 'text';
  youtube_url?: string;
  audio_preview_url?: string;
  text_content?: string;
  song_title?: string;
  artist?: string;
  thumbnail_url?: string;
  youtube_search_url?: string;
  demo_profile?: 'clean' | 'explicit' | 'borderline' | null;
  simulate: boolean;
  compare_with_llm?: boolean;
  thresholds: ThresholdConfig;
  byokApiKey?: string;
}): Promise<AnalyzeResponse> {
  if (useStandaloneMode) {
    return standaloneAnalyzeSong(payload);
  }
  const { byokApiKey: _unusedKey, demo_profile: _unusedProfile, ...backendPayload } = payload;
  const res = await fetch('/api/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(backendPayload),
  });
  return parseApiResponse<AnalyzeResponse>(res);
}

export async function reEvaluateVerdict(
  answers: Record<string, QuestionAnswer>,
  thresholds: ThresholdConfig
): Promise<Verdict> {
  if (useStandaloneMode) {
    return evaluateVerdictLocal(answers, thresholds);
  }
  const res = await fetch('/api/re-evaluate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ answers, thresholds }),
  });
  return parseApiResponse<Verdict>(res);
}
