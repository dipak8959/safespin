import { useEffect, useRef, useState } from 'react';
import { AlertCircle, ExternalLink, KeyRound, Loader2, Radio, X } from 'lucide-react';
import {
  analyzeSong,
  DEFAULT_THRESHOLDS,
  fetchHealth,
  reEvaluateVerdict,
  type AnalyzeResponse,
  type HealthResponse,
  type SongSuggestion,
  type ThresholdConfig,
} from './api/client';
import { SearchBar } from './components/SearchBar';
import { VerdictPanel } from './components/VerdictPanel';
import { AudioPreviewCard, VideoPreview } from './components/VideoPreview';
import { ThresholdControls } from './components/ThresholdControls';
import { LlmBenchmarkCard } from './components/LlmBenchmarkCard';
import { ApiInspector } from './components/ApiInspector';

const STORAGE_GEMINI_KEY = 'safespin_gemini_key';
const STORAGE_YOUTUBE_KEY = 'safespin_youtube_key';
const LEGACY_GEMINI_KEY = 'song_decision_guard_gemini_key';
const LEGACY_YOUTUBE_KEY = 'song_decision_guard_youtube_key';

type LastAnalysisTarget =
  | { kind: 'youtube'; url: string; meta?: { title?: string; artist?: string } }
  | { kind: 'audio_preview'; item: SongSuggestion }
  | { kind: 'text'; text: string };

function readStoredKey(primaryKey: string, legacyKey: string): string {
  try {
    const localVal = window.localStorage.getItem(primaryKey) || window.localStorage.getItem(legacyKey);
    if (localVal) return localVal;
    // Migrate any key previously entered in sessionStorage
    const sessionVal =
      window.sessionStorage.getItem(primaryKey) || window.sessionStorage.getItem(legacyKey) || '';
    if (sessionVal) {
      window.localStorage.setItem(primaryKey, sessionVal);
      return sessionVal;
    }
    return '';
  } catch {
    return '';
  }
}

function writeStoredKey(primaryKey: string, legacyKey: string, val: string): void {
  const cleaned = val.trim();
  try {
    if (cleaned) {
      window.localStorage.setItem(primaryKey, cleaned);
    } else {
      window.localStorage.removeItem(primaryKey);
      window.localStorage.removeItem(legacyKey);
    }
    window.sessionStorage.removeItem(primaryKey);
    window.sessionStorage.removeItem(legacyKey);
  } catch {
    // storage unavailable
  }
}

export default function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [byokKey, setByokKey] = useState(() => readStoredKey(STORAGE_GEMINI_KEY, LEGACY_GEMINI_KEY));
  const [ytKey, setYtKey] = useState(() => readStoredKey(STORAGE_YOUTUBE_KEY, LEGACY_YOUTUBE_KEY));
  const [simulate, setSimulate] = useState(() => !readStoredKey(STORAGE_GEMINI_KEY, LEGACY_GEMINI_KEY).trim());
  const [compareWithLlm, setCompareWithLlm] = useState(true);
  const [showKeyModal, setShowKeyModal] = useState(false);

  const [mode, setMode] = useState<'youtube' | 'text'>('youtube');
  const [thresholds, setThresholds] = useState<ThresholdConfig>(DEFAULT_THRESHOLDS);

  const [loading, setLoading] = useState(false);
  const [evaluatingLabel, setEvaluatingLabel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalyzeResponse | null>(null);
  const [resultRevision, setResultRevision] = useState(0);

  const analyzeSeqRef = useRef(0);
  const lastTargetRef = useRef<LastAnalysisTarget | null>(null);

  useEffect(() => {
    fetchHealth().then((h) => {
      setHealth(h);
      if (h.runtime === 'fastapi') {
        setSimulate(!h.gemini_configured);
      } else {
        setSimulate(!readStoredKey(STORAGE_GEMINI_KEY, LEGACY_GEMINI_KEY).trim());
      }
    });
  }, []);

  // Close API Keys modal on Escape
  useEffect(() => {
    if (!showKeyModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowKeyModal(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [showKeyModal]);

  const handleByokChange = (val: string) => {
    setByokKey(val);
    writeStoredKey(STORAGE_GEMINI_KEY, LEGACY_GEMINI_KEY, val);
    if (val.trim()) {
      setSimulate(false);
    }
  };

  const handleYtKeyChange = (val: string) => {
    setYtKey(val);
    writeStoredKey(STORAGE_YOUTUBE_KEY, LEGACY_YOUTUBE_KEY, val);
  };

  const handleClearStoredKeys = () => {
    setByokKey('');
    setYtKey('');
    writeStoredKey(STORAGE_GEMINI_KEY, LEGACY_GEMINI_KEY, '');
    writeStoredKey(STORAGE_YOUTUBE_KEY, LEGACY_YOUTUBE_KEY, '');
    setSimulate(true);
  };

  const isStandalone = health?.runtime === 'standalone';
  const hasLiveKey = isStandalone ? Boolean(byokKey.trim()) : Boolean(health?.gemini_configured);
  const hasYoutubeKey = isStandalone ? Boolean(ytKey.trim()) : Boolean(health?.youtube_configured);

  const ensureLiveKeyIfNeeded = (nextSimulate: boolean): boolean => {
    if (isStandalone && !nextSimulate && !byokKey.trim()) {
      setShowKeyModal(true);
      setError('Add your free Google AI Studio API key in the API Keys modal (or switch to Simulator Mode).');
      return false;
    }
    return true;
  };

  const runAnalysis = async (target: LastAnalysisTarget, simulateOverride?: boolean) => {
    const effectiveSimulate = simulateOverride ?? simulate;
    if (!ensureLiveKeyIfNeeded(effectiveSimulate)) return;

    const seq = ++analyzeSeqRef.current;
    lastTargetRef.current = target;
    setLoading(true);
    setError(null);

    if (target.kind === 'youtube') {
      setEvaluatingLabel(
        target.meta?.title
          ? `${target.meta.title}${target.meta.artist ? ` — ${target.meta.artist}` : ''}`
          : 'YouTube track'
      );
    } else if (target.kind === 'audio_preview') {
      setEvaluatingLabel(`${target.item.title} — ${target.item.artist}`);
    } else {
      setEvaluatingLabel('Pasted lyrics / text');
    }

    try {
      const res =
        target.kind === 'youtube'
          ? await analyzeSong({
              mode: 'youtube',
              youtube_url: target.url,
              song_title: target.meta?.title,
              artist: target.meta?.artist,
              simulate: effectiveSimulate,
              compare_with_llm: compareWithLlm,
              thresholds,
              byokApiKey: byokKey,
            })
          : target.kind === 'audio_preview'
            ? await analyzeSong({
                mode: 'audio_preview',
                audio_preview_url: target.item.audio_preview_url!,
                song_title: target.item.title,
                artist: target.item.artist,
                thumbnail_url: target.item.thumbnail_url || undefined,
                youtube_search_url: target.item.youtube_search_url,
                demo_profile: target.item.demo_profile,
                simulate: effectiveSimulate,
                compare_with_llm: compareWithLlm,
                thresholds,
                byokApiKey: byokKey,
              })
            : await analyzeSong({
                mode: 'text',
                text_content: target.text,
                simulate: effectiveSimulate,
                compare_with_llm: compareWithLlm,
                thresholds,
                byokApiKey: byokKey,
              });

      if (seq !== analyzeSeqRef.current) return;
      setResult(res);
      setResultRevision((prev) => prev + 1);
    } catch (err) {
      if (seq !== analyzeSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Evaluation failed.');
    } finally {
      if (seq === analyzeSeqRef.current) {
        setLoading(false);
        setEvaluatingLabel(null);
      }
    }
  };

  const handleSwitchToLive = () => {
    setSimulate(false);
    if (isStandalone && !byokKey.trim()) {
      setShowKeyModal(true);
      return;
    }
    if (lastTargetRef.current) {
      void runAnalysis(lastTargetRef.current, false);
    }
  };

  const handleSwitchToSimulator = () => {
    setSimulate(true);
    if (lastTargetRef.current) {
      void runAnalysis(lastTargetRef.current, true);
    }
  };

  const handleAnalyzeYoutube = (
    url: string,
    meta?: { title?: string; artist?: string }
  ) => {
    void runAnalysis({ kind: 'youtube', url, meta });
  };

  const handleAnalyzeAudioPreview = (item: SongSuggestion) => {
    if (!item.audio_preview_url) return;
    void runAnalysis({ kind: 'audio_preview', item });
  };

  const handleAnalyzeText = (text: string) => {
    void runAnalysis({ kind: 'text', text });
  };

  const handleThresholdChange = async (next: ThresholdConfig) => {
    setThresholds(next);
    if (!result) return;
    try {
      const updatedVerdict = await reEvaluateVerdict(result.answers, next);
      setResult((prev) =>
        prev ? { ...prev, verdict: updatedVerdict, thresholds_used: next } : prev
      );
    } catch {
      // ignore transient slider errors
    }
  };

  const currentTrackTitle =
    result?.video_meta?.title ??
    result?.audio_meta?.title ??
    (result ? 'Pasted Text / Lyrics' : null);
  const currentTrackArtist = result?.video_meta?.author ?? result?.audio_meta?.artist ?? null;
  const currentAnalysisKind: 'Full Song' | '30s Preview' | 'Text' | undefined = result?.video_meta
    ? 'Full Song'
    : result?.audio_meta
      ? '30s Preview'
      : result
        ? 'Text'
        : undefined;

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand-group">
          <div className="brand-title-row">
            <span className="brand-mark" aria-hidden="true">
              <Radio size={17} />
            </span>
            <h1>SafeSpin</h1>
          </div>
          <p className="brand-subtitle">
            Calibrated song profanity &amp; kid-safety lab powered by{' '}
            <strong>Gemini Decision 2</strong>.
          </p>
        </div>

        <div className="header-controls">
          {isStandalone && (
            <button
              id="toggle-keys-btn"
              type="button"
              className="btn-secondary"
              onClick={() => setShowKeyModal(true)}
              title={hasLiveKey ? 'Browser API key saved in session' : 'Add your free Gemini API key'}
            >
              <span className={`status-dot ${hasLiveKey ? 'live' : ''}`} />
              <KeyRound size={14} />
              API Keys
            </button>
          )}

          <div className="mode-toggle" role="group" aria-label="Execution mode">
            <button
              id="mode-live-btn"
              type="button"
              className={!simulate ? 'active' : ''}
              onClick={handleSwitchToLive}
            >
              Live API
            </button>
            <button
              id="mode-sim-btn"
              type="button"
              className={simulate ? 'active' : ''}
              onClick={handleSwitchToSimulator}
            >
              Simulator
            </button>
          </div>
        </div>
      </header>

      <main>
        <SearchBar
          mode={mode}
          onModeChange={setMode}
          loading={loading}
          hasYoutubeKey={hasYoutubeKey}
          youtubeApiKey={ytKey}
          compareWithLlm={compareWithLlm}
          onCompareWithLlmChange={setCompareWithLlm}
          onOpenKeyPanel={isStandalone ? () => setShowKeyModal(true) : undefined}
          onAnalyzeYoutube={handleAnalyzeYoutube}
          onAnalyzeAudioPreview={handleAnalyzeAudioPreview}
          onAnalyzeText={handleAnalyzeText}
        />

        {error && (
          <div className="error-banner" role="alert">
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
            <div>{error}</div>
          </div>
        )}

        {loading && !result ? (
          <div className="results-container results-skeleton" role="status" aria-live="polite" aria-label="Analyzing song">
            <div className="results-grid">
              <div className="stack-col">
                <section className="verdict-banner verdict-skeleton">
                  <div className="skeleton-kicker">
                    <Loader2 size={14} className="spin" style={{ color: 'var(--accent)' }} />
                    <span>Analyzing {evaluatingLabel || 'song'}…</span>
                  </div>
                  <div className="skeleton-line skeleton-title" />
                  <div className="verdict-metrics" style={{ marginTop: '16px' }}>
                    <div className="skeleton-metric" />
                    <div className="skeleton-metric" />
                    <div className="skeleton-metric" />
                  </div>
                </section>

                <section className="surface-card card-analyzing-shimmer">
                  <div className="skeleton-line skeleton-heading" />
                  <div className="skeleton-bars">
                    <div className="skeleton-bar-row" />
                    <div className="skeleton-bar-row" />
                    <div className="skeleton-bar-row" />
                    <div className="skeleton-bar-row" />
                    <div className="skeleton-bar-row" />
                  </div>
                </section>
              </div>

              <div className="stack-col">
                <section className="surface-card card-analyzing-shimmer">
                  <div className="skeleton-line skeleton-heading" />
                  <div className="skeleton-media" />
                </section>
                <ThresholdControls
                  thresholds={thresholds}
                  onChange={handleThresholdChange}
                />
              </div>
            </div>
          </div>
        ) : result ? (
          <div
            key={resultRevision}
            className={`results-container ${loading ? 'results-analyzing' : ''}`}
            aria-busy={loading}
          >
            <div className="results-grid">
              <VerdictPanel
                verdict={result.verdict}
                answers={result.answers}
                source={result.source}
                trackTitle={currentTrackTitle}
                trackArtist={currentTrackArtist}
                analysisKind={currentAnalysisKind}
              />

              <div className="stack-col">
                {result.video_meta && <VideoPreview meta={result.video_meta} />}
                {result.audio_meta && <AudioPreviewCard meta={result.audio_meta} />}
                <ThresholdControls
                  thresholds={thresholds}
                  onChange={handleThresholdChange}
                />
              </div>
            </div>

            <LlmBenchmarkCard result={result} />
            <ApiInspector result={result} />
          </div>
        ) : (
          <section className="empty-state" aria-label="How Gemini Decision 2 works">
            <article className="pillar-card">
              <h3>1. Single-Pass Calibrated Decisions</h3>
              <p>
                Evaluates 5 <code>noul</code> checks, 1 <code>choice</code> age rating, and 1{' '}
                <code>score</code> rubric in one forward pass with <strong>0 output tokens</strong>.
              </p>
            </article>
            <article className="pillar-card">
              <h3>2. Fail-Closed Safety Gate</h3>
              <p>
                Applies Buffett &amp; Munger inversion: low confidence or borderline scores never
                default to Kid-Safe — they escalate cleanly to <strong>Needs Review</strong>.
              </p>
            </article>
            <article className="pillar-card">
              <h3>3. Zero-Download Compliance</h3>
              <p>
                100% open-source MIT stack. Strict YouTube URL allowlist, privacy-enhanced{' '}
                <code>youtube-nocookie</code> embeds, and numeric-only TTL caching.
              </p>
            </article>
          </section>
        )}
      </main>

      {isStandalone && showKeyModal && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowKeyModal(false);
          }}
        >
          <div
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="api-keys-modal-title"
          >
            <div className="modal-header">
              <div className="modal-title-group">
                <KeyRound size={18} />
                <div>
                  <h2 id="api-keys-modal-title">API Keys (Saved on This Device)</h2>
                  <p>
                    Saved only in this browser&apos;s <code>localStorage</code> so it survives
                    refreshes &amp; restarts — never committed to GitHub or sent to any third-party
                    server.
                  </p>
                </div>
              </div>
              <button
                id="close-keys-modal-btn"
                type="button"
                className="modal-close-btn"
                aria-label="Close API Keys dialog"
                onClick={() => setShowKeyModal(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="modal-body">
              <div className="modal-field">
                <div className="modal-field-head">
                  <label htmlFor="byok-api-key-input">
                    <strong>Gemini API Key</strong> (Free Tier — for Live Mode &amp; LLM Benchmark)
                  </label>
                  <span className={`key-pill ${hasLiveKey ? 'set' : ''}`}>
                    {hasLiveKey ? 'Saved on device' : 'Not set'}
                  </span>
                </div>
                <div className="modal-input-row">
                  <input
                    id="byok-api-key-input"
                    type="password"
                    className="byok-input modal-input"
                    value={byokKey}
                    onChange={(e) => handleByokChange(e.target.value)}
                    placeholder="Paste free Google AI Studio key..."
                    autoComplete="off"
                    autoFocus
                  />
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noreferrer"
                    className="btn-secondary"
                  >
                    Get Free Key
                    <ExternalLink size={13} />
                  </a>
                </div>
              </div>

              <div className="modal-field">
                <div className="modal-field-head">
                  <label htmlFor="byok-youtube-key-input">
                    <strong>YouTube Data API v3 Key</strong> (Optional — Full-Video Search)
                  </label>
                  <span className={`key-pill ${hasYoutubeKey ? 'set' : ''}`}>
                    {hasYoutubeKey ? 'Saved on device' : 'Optional'}
                  </span>
                </div>
                <div className="modal-input-row">
                  <input
                    id="byok-youtube-key-input"
                    type="password"
                    className="byok-input modal-input"
                    value={ytKey}
                    onChange={(e) => handleYtKeyChange(e.target.value)}
                    placeholder="Paste YouTube Data API v3 key (optional)..."
                    autoComplete="off"
                  />
                  <a
                    href="https://console.cloud.google.com/apis/library/youtube.googleapis.com"
                    target="_blank"
                    rel="noreferrer"
                    className="btn-secondary"
                  >
                    Enable API
                    <ExternalLink size={13} />
                  </a>
                </div>
              </div>
            </div>

            <div className="modal-footer">
              <span className="compliance-note">
                Free tier requires no credit card ($0).
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {(hasLiveKey || hasYoutubeKey) && (
                  <button
                    id="clear-keys-modal-btn"
                    type="button"
                    className="btn-secondary"
                    style={{ minHeight: '38px' }}
                    onClick={handleClearStoredKeys}
                  >
                    Clear Keys
                  </button>
                )}
                <button
                  id="save-keys-modal-btn"
                  type="button"
                  className="btn-primary"
                  style={{ minHeight: '38px', padding: '0 18px' }}
                  onClick={() => {
                    setError(null);
                    setShowKeyModal(false);
                    if (byokKey.trim()) {
                      setSimulate(false);
                      if (lastTargetRef.current && result?.source !== 'live_gemini_decision_2') {
                        void runAnalysis(lastTargetRef.current, false);
                      }
                    }
                  }}
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
