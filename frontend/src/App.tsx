import { useEffect, useState } from 'react';
import { AlertCircle, ExternalLink, KeyRound, Radio, X } from 'lucide-react';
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

const SESSION_GEMINI_KEY = 'song_decision_guard_gemini_key';
const SESSION_YOUTUBE_KEY = 'song_decision_guard_youtube_key';

function readSession(key: string): string {
  try {
    return window.sessionStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function writeSession(key: string, val: string): void {
  try {
    if (val.trim()) {
      window.sessionStorage.setItem(key, val.trim());
    } else {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // sessionStorage unavailable
  }
}

export default function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [simulate, setSimulate] = useState(true);
  const [compareWithLlm, setCompareWithLlm] = useState(true);
  const [byokKey, setByokKey] = useState(() => readSession(SESSION_GEMINI_KEY));
  const [ytKey, setYtKey] = useState(() => readSession(SESSION_YOUTUBE_KEY));
  const [showKeyModal, setShowKeyModal] = useState(false);

  const [mode, setMode] = useState<'youtube' | 'text'>('youtube');
  const [thresholds, setThresholds] = useState<ThresholdConfig>(DEFAULT_THRESHOLDS);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalyzeResponse | null>(null);

  useEffect(() => {
    fetchHealth().then((h) => {
      setHealth(h);
      if (h.runtime === 'fastapi') {
        setSimulate(!h.gemini_configured);
      } else {
        setSimulate(!byokKey.trim());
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
    writeSession(SESSION_GEMINI_KEY, val);
  };

  const handleYtKeyChange = (val: string) => {
    setYtKey(val);
    writeSession(SESSION_YOUTUBE_KEY, val);
  };

  const isStandalone = health?.runtime === 'standalone';
  const hasLiveKey = isStandalone ? Boolean(byokKey.trim()) : Boolean(health?.gemini_configured);
  const hasYoutubeKey = isStandalone ? Boolean(ytKey.trim()) : Boolean(health?.youtube_configured);

  const handleSwitchToLive = () => {
    setSimulate(false);
    if (isStandalone && !byokKey.trim()) {
      setShowKeyModal(true);
    }
  };

  const ensureLiveKeyIfNeeded = (): boolean => {
    if (isStandalone && !simulate && !byokKey.trim()) {
      setShowKeyModal(true);
      setError('Add your free Google AI Studio API key in the API Keys modal (or switch to Simulator Mode).');
      return false;
    }
    return true;
  };

  const handleAnalyzeYoutube = async (
    url: string,
    meta?: { title?: string; artist?: string }
  ) => {
    if (!ensureLiveKeyIfNeeded()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await analyzeSong({
        mode: 'youtube',
        youtube_url: url,
        song_title: meta?.title,
        artist: meta?.artist,
        simulate,
        compare_with_llm: compareWithLlm,
        thresholds,
        byokApiKey: byokKey,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Evaluation failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleAnalyzeAudioPreview = async (item: SongSuggestion) => {
    if (!item.audio_preview_url) return;
    if (!ensureLiveKeyIfNeeded()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await analyzeSong({
        mode: 'audio_preview',
        audio_preview_url: item.audio_preview_url,
        song_title: item.title,
        artist: item.artist,
        thumbnail_url: item.thumbnail_url || undefined,
        youtube_search_url: item.youtube_search_url,
        simulate,
        compare_with_llm: compareWithLlm,
        thresholds,
        byokApiKey: byokKey,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Evaluation failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleAnalyzeText = async (text: string) => {
    if (!ensureLiveKeyIfNeeded()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await analyzeSong({
        mode: 'text',
        text_content: text,
        simulate,
        compare_with_llm: compareWithLlm,
        thresholds,
        byokApiKey: byokKey,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Evaluation failed.');
    } finally {
      setLoading(false);
    }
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

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand-group">
          <div className="brand-title-row">
            <span className="brand-mark" aria-hidden="true">
              <Radio size={18} />
            </span>
            <h1>Song Decision Guard</h1>
          </div>
          <p className="brand-subtitle">
            Educational lab for <strong>Gemini Decision 2</strong> (<code>noul</code>,{' '}
            <code>choice</code>, <code>score</code>) — calibrated profanity &amp; kid-safety
            decisions with fail-closed policy gates.
          </p>
        </div>

        <div className="header-controls">
          <div className="status-chip" title="Gemini Decision 2 runtime status">
            <span className={`status-dot ${hasLiveKey ? 'live' : ''}`} />
            <span>
              {health
                ? `${health.model} · ${
                    hasLiveKey
                      ? isStandalone
                        ? 'Browser Key'
                        : 'Key Ready'
                      : isStandalone
                        ? 'Static Demo'
                        : 'No Key'
                  }`
                : 'Connecting...'}
            </span>
          </div>

          {isStandalone && (
            <button
              id="toggle-keys-btn"
              type="button"
              className="btn-secondary"
              onClick={() => setShowKeyModal(true)}
            >
              <KeyRound size={14} />
              API Keys {hasLiveKey || hasYoutubeKey ? '✓' : ''}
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
              onClick={() => setSimulate(true)}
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

        {simulate && (
          <div className="info-banner">
            <span>
              <strong>Simulator Mode is active</strong> — responses are deterministic mock
              Decision 2 payloads so anyone can explore all 3 safety zones and sliders without a
              key. Switch to <strong>Live API</strong> anytime to call real{' '}
              <code>gemini-decision-2</code>.
            </span>
            <button
              type="button"
              className="btn-secondary"
              onClick={handleSwitchToLive}
            >
              Switch to Live API
            </button>
          </div>
        )}

        {error && (
          <div className="error-banner" role="alert">
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
            <div>{error}</div>
          </div>
        )}

        {result ? (
          <>
            <div className="results-grid">
              <VerdictPanel
                verdict={result.verdict}
                answers={result.answers}
                source={result.source}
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
          </>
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
                  <h2 id="api-keys-modal-title">Browser API Keys (Session Only)</h2>
                  <p>
                    Stored only in this tab&apos;s <code>sessionStorage</code> — never committed to
                    GitHub or sent to any third-party server.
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
                    {hasLiveKey ? 'Saved in session' : 'Not set'}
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
                    {hasYoutubeKey ? 'Saved in session' : 'Optional'}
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
              <button
                id="save-keys-modal-btn"
                type="button"
                className="btn-primary"
                style={{ minHeight: '38px', padding: '0 18px' }}
                onClick={() => {
                  setError(null);
                  setShowKeyModal(false);
                }}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
