import { useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  FileText,
  Headphones,
  Loader2,
  Music,
  Play,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { searchSongs, type SongSuggestion } from '../api/client';

interface SearchBarProps {
  mode: 'youtube' | 'text';
  onModeChange: (mode: 'youtube' | 'text') => void;
  loading: boolean;
  hasYoutubeKey: boolean;
  youtubeApiKey?: string;
  compareWithLlm: boolean;
  onCompareWithLlmChange: (val: boolean) => void;
  onOpenKeyPanel?: () => void;
  onAnalyzeYoutube: (url: string, meta?: { title?: string; artist?: string }) => void;
  onAnalyzeAudioPreview: (item: SongSuggestion) => void;
  onAnalyzeText: (text: string) => void;
}

const YOUTUBE_URL_PATTERN = /(youtube\.com|youtu\.be|music\.youtube\.com)/i;
const YOUTUBE_VIDEO_ID_PATTERN =
  /(?:youtube\.com\/(?:watch\?.*v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i;

const QUICK_SAMPLES = [
  {
    label: 'Never Gonna Give You Up (Clean)',
    tag: 'clean' as const,
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    artist: 'Rick Astley',
  },
  {
    label: 'Bohemian Rhapsody (Borderline)',
    tag: 'borderline' as const,
    url: 'https://www.youtube.com/watch?v=fJ9rUzIMcZQ',
    artist: 'Queen',
  },
  {
    label: 'Lose Yourself (Explicit)',
    tag: 'explicit' as const,
    url: 'https://www.youtube.com/watch?v=_Yhyp-_hX2s',
    artist: 'Eminem',
  },
];

function formatDuration(sec?: number | null): string {
  if (!sec || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function SearchBar({
  mode,
  onModeChange,
  loading,
  hasYoutubeKey,
  youtubeApiKey,
  compareWithLlm,
  onCompareWithLlmChange,
  onOpenKeyPanel,
  onAnalyzeYoutube,
  onAnalyzeAudioPreview,
  onAnalyzeText,
}: SearchBarProps) {
  const [queryOrUrl, setQueryOrUrl] = useState('');
  const [textInput, setTextInput] = useState('');
  const [suggestions, setSuggestions] = useState<SongSuggestion[]>([]);
  const [searchProvider, setSearchProvider] = useState<string>('open_metadata');
  const [searching, setSearching] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const comboboxRef = useRef<HTMLDivElement>(null);
  const suppressNextSearchRef = useRef(false);
  const lastAutoAnalyzedUrlRef = useRef<string>('');

  const isDirectUrl = YOUTUBE_URL_PATTERN.test(queryOrUrl.trim());
  const topAnalyzable = suggestions.find((s) => Boolean(s.youtube_url || s.audio_preview_url));

  // Close floating dropdown on outside click or Escape key
  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      if (comboboxRef.current && !comboboxRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  useEffect(() => {
    if (mode !== 'youtube') return;
    if (suppressNextSearchRef.current) {
      suppressNextSearchRef.current = false;
      setSearching(false);
      setDropdownOpen(false);
      return;
    }

    const trimmed = queryOrUrl.trim();
    if (!trimmed) {
      setSuggestions([]);
      setSearching(false);
      setDropdownOpen(false);
      lastAutoAnalyzedUrlRef.current = '';
      return;
    }

    // Auto-analyze immediately when a valid full YouTube / YouTube Music URL is pasted
    if (isDirectUrl) {
      setSuggestions([]);
      setSearching(false);
      setDropdownOpen(false);
      if (
        YOUTUBE_VIDEO_ID_PATTERN.test(trimmed) &&
        trimmed !== lastAutoAnalyzedUrlRef.current &&
        !loading
      ) {
        lastAutoAnalyzedUrlRef.current = trimmed;
        onAnalyzeYoutube(trimmed);
      }
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      if (cancelled) return;
      setSearching(true);
      setDropdownOpen(true);
      try {
        const res = await searchSongs(trimmed, youtubeApiKey);
        if (cancelled) return;
        setSuggestions(res.suggestions);
        setSearchProvider(res.provider);
      } catch {
        if (!cancelled) setSuggestions([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [queryOrUrl, isDirectUrl, mode, youtubeApiKey]);

  const handleSelectSuggestion = (item: SongSuggestion) => {
    suppressNextSearchRef.current = true;
    setDropdownOpen(false);
    setSearching(false);
    setSuggestions([]);
    if (item.youtube_url) {
      lastAutoAnalyzedUrlRef.current = item.youtube_url;
      setQueryOrUrl(item.youtube_url);
      onAnalyzeYoutube(item.youtube_url, {
        title: item.title,
        artist: item.artist,
      });
    } else if (item.audio_preview_url) {
      setQueryOrUrl(`${item.title} — ${item.artist}`);
      onAnalyzeAudioPreview(item);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setDropdownOpen(false);
    if (mode === 'youtube') {
      const trimmed = queryOrUrl.trim();
      if (!trimmed) return;
      if (isDirectUrl) {
        lastAutoAnalyzedUrlRef.current = trimmed;
        onAnalyzeYoutube(trimmed);
        return;
      }
      if (topAnalyzable) {
        handleSelectSuggestion(topAnalyzable);
      }
    } else if (textInput.trim().length >= 10) {
      onAnalyzeText(textInput.trim());
    }
  };

  return (
    <section className="surface-card" aria-label="Song analysis input">
      <div className="workbench-header">
        <div className="tab-strip" role="tablist">
          <button
            id="tab-youtube-mode"
            type="button"
            role="tab"
            aria-selected={mode === 'youtube'}
            className={mode === 'youtube' ? 'active' : ''}
            onClick={() => onModeChange('youtube')}
          >
            <Music size={15} />
            Song Search / YouTube URL
          </button>
          <button
            id="tab-text-mode"
            type="button"
            role="tab"
            aria-selected={mode === 'text'}
            className={mode === 'text' ? 'active' : ''}
            onClick={() => onModeChange('text')}
          >
            <FileText size={15} />
            Text / Lyrics Fallback
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
          <label
            className="compare-toggle"
            title="Fetch transient lyrics via LRCLIB and compare Decision 2 vs Gemini 3.5 Flash-Lite"
          >
            <input
              id="toggle-llm-compare"
              type="checkbox"
              checked={compareWithLlm}
              onChange={(e) => onCompareWithLlmChange(e.target.checked)}
            />
            <span>Compare vs. LLM (Lyrics)</span>
          </label>
          <span className="compliance-note">
            <ShieldCheck size={15} />
            Zero downloading or lyrics storage
          </span>
        </div>
      </div>

      <form onSubmit={handleSubmit}>
        {mode === 'youtube' ? (
          <>
            <div className="search-combobox" ref={comboboxRef}>
              <div className="input-wrap">
                {loading ? (
                  <Loader2 size={17} className="input-icon spin" style={{ color: 'var(--accent)' }} />
                ) : (
                  <Search size={17} className="input-icon" />
                )}
                <input
                  id="song-query-input"
                  type="text"
                  className="text-input text-input-solo"
                  value={queryOrUrl}
                  onFocus={() => {
                    if (suggestions.length > 0 && !isDirectUrl) {
                      setDropdownOpen(true);
                    }
                  }}
                  onChange={(e) => setQueryOrUrl(e.target.value)}
                  placeholder="Search any song title (30s preview) or paste a YouTube URL (full song)..."
                  autoComplete="off"
                  aria-expanded={dropdownOpen && (searching || suggestions.length > 0)}
                  aria-haspopup="listbox"
                />
                {loading ? (
                  <span className="input-status-badge">Evaluating...</span>
                ) : queryOrUrl ? (
                  <button
                    type="button"
                    className="input-clear-btn"
                    aria-label="Clear search"
                    onClick={() => {
                      setQueryOrUrl('');
                      setSuggestions([]);
                      setDropdownOpen(false);
                      lastAutoAnalyzedUrlRef.current = '';
                    }}
                  >
                    <X size={15} />
                  </button>
                ) : null}
              </div>

              {dropdownOpen && searching && (
                <div className="suggestions-panel" role="status">
                  <div className="suggestions-header">Searching music catalog...</div>
                </div>
              )}

              {dropdownOpen && !searching && suggestions.length > 0 && (
                <div className="suggestions-panel" role="listbox" aria-label="Song suggestions">
                  <div className="suggestions-header">
                    <span>
                      {searchProvider === 'youtube_api'
                        ? 'Select a song to analyze full YouTube track'
                        : 'Select a song to analyze its 30s audio preview'}
                    </span>
                    <span>
                      {hasYoutubeKey ? (
                        'Full YouTube search active'
                      ) : onOpenKeyPanel ? (
                        <button
                          type="button"
                          onClick={() => {
                            setDropdownOpen(false);
                            onOpenKeyPanel();
                          }}
                          style={{
                            border: 'none',
                            background: 'transparent',
                            color: 'var(--accent)',
                            fontWeight: 600,
                            fontSize: 'inherit',
                            textTransform: 'none',
                            cursor: 'pointer',
                            textDecoration: 'underline',
                            padding: 0,
                          }}
                        >
                          Want full songs from search? Add YouTube Key
                        </button>
                      ) : (
                        'Paste a YouTube URL for full-song analysis'
                      )}
                    </span>
                  </div>
                  <ul className="suggestion-list">
                    {suggestions.map((item, idx) => {
                      const clickable = Boolean(item.youtube_url || item.audio_preview_url);
                      return (
                        <li
                          className={`suggestion-item ${clickable ? 'is-clickable' : ''}`}
                          key={`${item.title}-${item.artist}-${idx}`}
                          role="option"
                          aria-selected={false}
                          onClick={() => {
                            if (clickable && !loading) handleSelectSuggestion(item);
                          }}
                        >
                          <div className="suggestion-left">
                            {item.thumbnail_url ? (
                              <img
                                src={item.thumbnail_url}
                                alt=""
                                className="suggestion-thumb"
                                loading="lazy"
                              />
                            ) : (
                              <div className="suggestion-thumb" />
                            )}
                            <div className="suggestion-meta">
                              <div className="suggestion-title">{item.title}</div>
                              <div className="suggestion-artist">
                                {item.artist}
                                {item.duration_seconds
                                  ? ` · ${formatDuration(item.duration_seconds)}`
                                  : ''}
                              </div>
                            </div>
                          </div>

                          <div className="suggestion-actions">
                            {item.youtube_url ? (
                              <span className="suggestion-pill full">
                                <Play size={12} />
                                Full Song
                              </span>
                            ) : item.audio_preview_url ? (
                              <>
                                <span className="suggestion-pill preview">
                                  <Headphones size={12} />
                                  30s Preview
                                </span>
                                <a
                                  href={item.youtube_search_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="btn-secondary btn-compact"
                                  title="Open on YouTube to copy full-song URL"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  YouTube
                                  <ExternalLink size={12} />
                                </a>
                              </>
                            ) : (
                              <a
                                href={item.youtube_search_url}
                                target="_blank"
                                rel="noreferrer"
                                className="btn-secondary btn-compact"
                                onClick={(e) => e.stopPropagation()}
                              >
                                Find on YouTube
                                <ExternalLink size={12} />
                              </a>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>

            <div className="search-guide-row">
              <span className="search-guide-text">
                <strong>30s Preview:</strong> select from search · <strong>Full Song:</strong> paste
                any YouTube / YouTube Music URL
                {!hasYoutubeKey && onOpenKeyPanel && (
                  <>
                    {' '}
                    or{' '}
                    <button
                      type="button"
                      className="inline-link-btn"
                      onClick={onOpenKeyPanel}
                    >
                      add a free YouTube API key
                    </button>
                  </>
                )}
                .
              </span>
            </div>

            <div className="samples-row">
              <span className="samples-label">Try a full YouTube sample:</span>
              {QUICK_SAMPLES.map((sample) => (
                <button
                  key={sample.url}
                  type="button"
                  className="sample-chip"
                  disabled={loading}
                  onClick={() => {
                    suppressNextSearchRef.current = true;
                    lastAutoAnalyzedUrlRef.current = sample.url;
                    setQueryOrUrl(sample.url);
                    setSuggestions([]);
                    setDropdownOpen(false);
                    onAnalyzeYoutube(sample.url, {
                      title: sample.label,
                      artist: sample.artist,
                    });
                  }}
                >
                  <span className={`dot-mini ${sample.tag}`} />
                  {sample.label}
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <textarea
              id="text-fallback-input"
              className="lyrics-textarea"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder="Paste sample lyrics, a poem, or spoken-word transcript here to test Gemini Decision 2 directly on text..."
            />
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '12px',
                flexWrap: 'wrap',
              }}
            >
              <div className="samples-row" style={{ marginTop: 0 }}>
                <span className="samples-label">Quick text:</span>
                <button
                  type="button"
                  className="sample-chip"
                  onClick={() =>
                    setTextInput(
                      'Morning sunshine through the window pane, dancing down the garden lane, laughing with friends in the summer rain.'
                    )
                  }
                >
                  <span className="dot-mini clean" />
                  Clean Verse
                </button>
                <button
                  type="button"
                  className="sample-chip"
                  onClick={() =>
                    setTextInput(
                      'What the hell went wrong last night, walking home with a broken heart and a damn heavy shadow.'
                    )
                  }
                >
                  <span className="dot-mini borderline" />
                  Mild / PG-13
                </button>
              </div>

              <button
                id="analyze-text-btn"
                type="submit"
                className="btn-primary"
                disabled={loading || textInput.trim().length < 10}
              >
                {loading ? (
                  <>
                    <Loader2 size={16} className="spin" />
                    Evaluating...
                  </>
                ) : (
                  <>
                    <Play size={15} />
                    Evaluate Text
                  </>
                )}
              </button>
            </div>
          </>
        )}
      </form>
    </section>
  );
}
