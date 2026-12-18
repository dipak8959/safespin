import { useEffect, useState } from 'react';
import { AlertCircle, ExternalLink, KeyRound, Radio } from 'lucide-react';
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
  const [showKeyPanel, setShowKeyPanel] = useState(false);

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

  const handleAnalyzeYoutube = async (
    url: string,
    meta?: { title?: string; artist?: string }
  ) => {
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

  const shouldShowKeys = isStandalone && (!simulate || showKeyPanel);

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
              onClick={() => setShowKeyPanel((v) => !v)}
            >
              <KeyRound size={14} />
              API Keys {hasYoutubeKey || hasLiveKey ? '✓' : ''}
            </button>
          )}

          <div className="mode-toggle" role="group" aria-label="Execution mode">
            <button
              id="mode-live-btn"
              type="button"
              className={!simulate ? 'active' : ''}
              onClick={() => setSimulate(false)}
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
        {shouldShowKeys && (
          <section className="byok-bar" aria-label="Browser-only API keys">
            <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div className="byok-row">
                <div className="byok-left">
                  <KeyRound size={16} />
                  <div>
                    <strong>Gemini API Key (Free Tier — for Live Mode)</strong>
                    <span>
                      Stays only in browser <code>sessionStorage</code>; calls Google directly.
                    </span>
                  </div>
                </div>
                <div className="byok-right">
                  <input
                    id="byok-api-key-input"
                    type="password"
                    className="byok-input"
                    value={byokKey}
                    onChange={(e) => handleByokChange(e.target.value)}
                    placeholder="Paste free Google AI Studio key..."
                    autoComplete="off"
                  />
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noreferrer"
                    className="btn-secondary"
                  >
                    Get Gemini Key
                    <ExternalLink size={13} />
                  </a>
                </div>
              </div>

              <div
                className="byok-row"
                style={{ paddingTop: '10px', borderTop: '1px solid var(--border-subtle)' }}
              >
                <div className="byok-left">
                  <KeyRound size={16} />
                  <div>
                    <strong>YouTube Data API v3 Key (Optional — 1-Click Song Search)</strong>
                    <span>
                      Enables direct YouTube search results right in the search dropdown (10,000
                      free units/day).
                    </span>
                  </div>
                </div>
                <div className="byok-right">
                  <input
                    id="byok-youtube-key-input"
                    type="password"
                    className="byok-input"
                    value={ytKey}
                    onChange={(e) => handleYtKeyChange(e.target.value)}
                    placeholder="Paste YouTube Data API v3 key..."
                    autoComplete="off"
                  />
                  <a
                    href="https://console.cloud.google.com/apis/library/youtube.googleapis.com"
                    target="_blank"
                    rel="noreferrer"
                    className="btn-secondary"
                  >
                    Enable YouTube API
                    <ExternalLink size={13} />
                  </a>
                </div>
              </div>
            </div>
          </section>
        )}

        <SearchBar
          mode={mode}
          onModeChange={setMode}
          loading={loading}
          hasYoutubeKey={hasYoutubeKey}
          youtubeApiKey={ytKey}
          compareWithLlm={compareWithLlm}
          onCompareWithLlmChange={setCompareWithLlm}
          onOpenKeyPanel={isStandalone ? () => setShowKeyPanel(true) : undefined}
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
              onClick={() => setSimulate(false)}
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
    </div>
  );
}
