import { useCallback, useEffect, useRef, useState } from 'react';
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
  const [hasSearched, setHasSearched] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const comboboxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const suppressNextSearchRef = useRef(false);
  const savedValueOnFocusRef = useRef<string | null>(null);
  const lastAutoAnalyzedUrlRef = useRef<string>('');
  const searchSeqRef = useRef(0);
  const debounceTimerRef = useRef<number | null>(null);

  const isDirectUrl = YOUTUBE_URL_PATTERN.test(queryOrUrl.trim());
  const topAnalyzable = suggestions.find((s) => Boolean(s.youtube_url || s.audio_preview_url));

  const executeSearch = useCallback(
    async (term: string) => {
      const seq = ++searchSeqRef.current;
      setSearching(true);
      setHasSearched(false);
      setDropdownOpen(true);
      try {
        const res = await searchSongs(term, youtubeApiKey);
        if (seq !== searchSeqRef.current) return;
        setSuggestions(res.suggestions);
        setSearchProvider(res.provider);
        setHasSearched(true);
      } catch {
        if (seq !== searchSeqRef.current) return;
        setSuggestions([]);
        setHasSearched(true);
      } finally {
        if (seq === searchSeqRef.current) {
          setSearching(false);
        }
      }
    },
    [youtubeApiKey]
  );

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
        inputRef.current?.blur();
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
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    if (mode !== 'youtube') return;

    if (suppressNextSearchRef.current) {
      suppressNextSearchRef.current = false;
      setSearching(false);
      setDropdownOpen(false);
      return;
    }

    const trimmed = queryOrUrl.trim();
    if (!trimmed) {
      searchSeqRef.current += 1;
      setSuggestions([]);
      setSearching(false);
      setHasSearched(false);
      setDropdownOpen(false);
      return;
    }

    // Auto-analyze immediately when a valid full YouTube / YouTube Music URL is pasted
    if (isDirectUrl) {
      searchSeqRef.current += 1;
      setSuggestions([]);
      setSearching(false);
      setHasSearched(false);
      setDropdownOpen(false);
      if (
        YOUTUBE_VIDEO_ID_PATTERN.test(trimmed) &&
        trimmed !== lastAutoAnalyzedUrlRef.current
      ) {
        lastAutoAnalyzedUrlRef.current = trimmed;
        savedValueOnFocusRef.current = null;
        inputRef.current?.blur();
        onAnalyzeYoutube(trimmed);
      }
      return;
    }

    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      executeSearch(trimmed);
    }, 260);

    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [queryOrUrl, isDirectUrl, mode, executeSearch]);

  const setInputSilently = (nextVal: string) => {
    searchSeqRef.current += 1;
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    setDropdownOpen(false);
    setSearching(false);
    setHasSearched(false);
    setSuggestions([]);
    if (nextVal !== queryOrUrl) {
      suppressNextSearchRef.current = true;
      setQueryOrUrl(nextVal);
    } else {
      suppressNextSearchRef.current = false;
    }
  };

  const handleSelectSuggestion = (item: SongSuggestion) => {
    savedValueOnFocusRef.current = null;
    if (item.youtube_url) {
      lastAutoAnalyzedUrlRef.current = item.youtube_url;
      setInputSilently(item.youtube_url);
      inputRef.current?.blur();
      onAnalyzeYoutube(item.youtube_url, {
        title: item.title,
        artist: item.artist,
      });
    } else if (item.audio_preview_url) {
      setInputSilently(`${item.title} — ${item.artist}`);
      inputRef.current?.blur();
      onAnalyzeAudioPreview(item);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'youtube') {
      const trimmed = queryOrUrl.trim();
      if (!trimmed) return;
      if (isDirectUrl) {
        setDropdownOpen(false);
        lastAutoAnalyzedUrlRef.current = trimmed;
        onAnalyzeYoutube(trimmed);
        return;
      }
      // If suggestions are already loaded for this query, analyze the top match immediately
      if (suggestions.length > 0 && topAnalyzable) {
        handleSelectSuggestion(topAnalyzable);
        return;
      }
      // Otherwise run an immediate search right now (no waiting for debounce!)
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      executeSearch(trimmed);
    } else if (textInput.trim().length >= 10) {
      onAnalyzeText(textInput.trim());
    }
  };

  const trimmedQuery = queryOrUrl.trim();
  const fallbackYoutubeUrl = trimmedQuery
    ? `https://www.youtube.com/results?search_query=${encodeURIComponent(`${trimmedQuery} official audio`)}`
    : '';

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
                {loading || searching ? (
                  <Loader2 size={17} className="input-icon spin" style={{ color: 'var(--accent)' }} />
                ) : (
                  <Search size={17} className="input-icon" />
                )}
                <input
                  ref={inputRef}
                  id="song-query-input"
                  type="text"
                  enterKeyHint="search"
                  className="text-input text-input-solo"
                  value={queryOrUrl}
                  onFocus={() => {
                    if (queryOrUrl.trim()) {
                      savedValueOnFocusRef.current = queryOrUrl;
                      searchSeqRef.current += 1;
                      if (debounceTimerRef.current !== null) {
                        window.clearTimeout(debounceTimerRef.current);
                        debounceTimerRef.current = null;
                      }
                      setDropdownOpen(false);
                      setSearching(false);
                      setHasSearched(false);
                      setSuggestions([]);
                      suppressNextSearchRef.current = true;
                      setQueryOrUrl('');
                    }
                  }}
                  onBlur={() => {
                    const saved = savedValueOnFocusRef.current;
                    savedValueOnFocusRef.current = null;
                    if (!queryOrUrl.trim() && saved) {
                      suppressNextSearchRef.current = true;
                      setQueryOrUrl(saved);
                    }
                  }}
                  onChange={(e) => {
                    suppressNextSearchRef.current = false;
                    setQueryOrUrl(e.target.value);
                  }}
                  placeholder="Search a song or paste a YouTube URL..."
                  autoComplete="off"
                  aria-expanded={dropdownOpen && (searching || suggestions.length > 0 || hasSearched)}
                  aria-haspopup="listbox"
                />
                {loading ? (
                  <span className="input-status-badge">Evaluating...</span>
                ) : queryOrUrl ? (
                  <button
                    type="button"
                    className="input-clear-btn"
                    aria-label="Clear search"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      savedValueOnFocusRef.current = null;
                      suppressNextSearchRef.current = false;
                      searchSeqRef.current += 1;
                      setQueryOrUrl('');
                      setSuggestions([]);
                      setHasSearched(false);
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
                          onMouseDown={(e) => e.preventDefault()}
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
                        >
                          {clickable ? (
                            <button
                              type="button"
                              className="suggestion-select-btn"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => handleSelectSuggestion(item)}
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

                              <span className={`suggestion-pill ${item.youtube_url ? 'full' : 'preview'}`}>
                                {item.youtube_url ? (
                                  <>
                                    <Play size={12} />
                                    Full Song
                                  </>
                                ) : (
                                  <>
                                    <Headphones size={12} />
                                    30s Preview
                                  </>
                                )}
                              </span>
                            </button>
                          ) : (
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
                          )}

                          {!item.youtube_url && (
                            <div className="suggestion-actions-ext">
                              <a
                                href={item.youtube_search_url}
                                target="_blank"
                                rel="noreferrer"
                                className="btn-secondary btn-compact"
                                title="Open on YouTube to copy full-song URL"
                                onMouseDown={(e) => e.preventDefault()}
                              >
                                {clickable ? 'YouTube' : 'Find on YouTube'}
                                <ExternalLink size={12} />
                              </a>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {dropdownOpen && !searching && hasSearched && suggestions.length === 0 && trimmedQuery && (
                <div className="suggestions-panel" role="status">
                  <div className="suggestions-header">
                    <span>No preview matches returned for &ldquo;{trimmedQuery}&rdquo;</span>
                    <a
                      href={fallbackYoutubeUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-secondary btn-compact"
                    >
                      Find on YouTube &amp; Paste URL
                      <ExternalLink size={12} />
                    </a>
                  </div>
                </div>
              )}
            </div>

            <div className="search-guide-row">
              <span className="search-guide-text">
                Search = <strong>30s preview</strong> · YouTube URL = <strong>full song</strong>
              </span>
            </div>

            <div className="samples-row">
              <span className="samples-label">Suggestions:</span>
              {QUICK_SAMPLES.map((sample) => (
                <button
                  key={sample.url}
                  type="button"
                  className="sample-chip"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    savedValueOnFocusRef.current = null;
                    lastAutoAnalyzedUrlRef.current = sample.url;
                    setInputSilently(sample.url);
                    inputRef.current?.blur();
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
