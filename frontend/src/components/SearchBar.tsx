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
    if (!trimmed || isDirectUrl) {
      setSuggestions([]);
      setSearching(false);
      setDropdownOpen(false);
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
          <label className="compare-toggle" title="Fetch transient lyrics via LRCLIB and compare Decision 2 vs Gemini 3.5 Flash-Lite">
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
              <div className="search-row">
                <div className="input-wrap">
                  <Search size={17} className="input-icon" />
                  <input
                    id="song-query-input"
                    type="text"
                    className="text-input"
                    value={queryOrUrl}
                    onFocus={() => {
                      if (suggestions.length > 0 && !isDirectUrl) {
                        setDropdownOpen(true);
                      }
                    }}
                    onChange={(e) => setQueryOrUrl(e.target.value)}
                    placeholder="Type any song name (instant 30s audio analysis) or paste a full YouTube URL..."
                    autoComplete="off"
                    aria-expanded={dropdownOpen && (searching || suggestions.length > 0)}
                    aria-haspopup="listbox"
                  />
                </div>
                <button
                  id="analyze-submit-btn"
                  type="submit"
                  className="btn-primary"
                  disabled={loading || (!isDirectUrl && !topAnalyzable)}
                >
                  {loading ? (
                    <>
                      <Loader2 size={16} className="spin" />
                      Evaluating...
                    </>
                  ) : (
                    <>
                      <Play size={15} />
                      Analyze Song
                    </>
                  )}
                </button>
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
                        ? 'Official YouTube Matches (Full Track)'
                        : 'Click any song to analyze its official 30s audio preview'}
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
                          Optional: add YouTube Key for full-video search
                        </button>
                      ) : (
                        'Or paste a YouTube URL for full-song analysis'
                      )}
                    </span>
                  </div>
                <ul className="suggestion-list">
                  {suggestions.map((item, idx) => (
                    <li className="suggestion-item" key={`${item.title}-${item.artist}-${idx}`}>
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
                          <button
                            type="button"
                            className="btn-secondary"
                            disabled={loading}
                            onClick={() => handleSelectSuggestion(item)}
                          >
                            <Play size={13} />
                            Analyze Full
                          </button>
                        ) : item.audio_preview_url ? (
                          <>
                            <button
                              type="button"
                              className="btn-secondary"
                              disabled={loading}
                              onClick={() => handleSelectSuggestion(item)}
                              title="Evaluate official 30s Apple audio preview directly with Gemini Decision 2"
                            >
                              <Headphones size={13} />
                              Analyze 30s
                            </button>
                            <a
                              href={item.youtube_search_url}
                              target="_blank"
                              rel="noreferrer"
                              className="btn-secondary"
                              title="Find full song on YouTube"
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
                            className="btn-secondary"
                          >
                            Find on YouTube
                            <ExternalLink size={13} />
                          </a>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
                </div>
              )}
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
                    setQueryOrUrl(sample.url);
                    setSuggestions([]);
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
