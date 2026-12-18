import { useEffect, useState } from 'react';
import {
  ExternalLink,
  FileText,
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
  onOpenKeyPanel?: () => void;
  onAnalyzeYoutube: (url: string, meta?: { title?: string; artist?: string }) => void;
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
  onOpenKeyPanel,
  onAnalyzeYoutube,
  onAnalyzeText,
}: SearchBarProps) {
  const [queryOrUrl, setQueryOrUrl] = useState('');
  const [textInput, setTextInput] = useState('');
  const [suggestions, setSuggestions] = useState<SongSuggestion[]>([]);
  const [searchProvider, setSearchProvider] = useState<string>('open_metadata');
  const [searching, setSearching] = useState(false);

  const isDirectUrl = YOUTUBE_URL_PATTERN.test(queryOrUrl.trim());

  useEffect(() => {
    if (mode !== 'youtube') return;
    const trimmed = queryOrUrl.trim();
    if (!trimmed || isDirectUrl) {
      setSuggestions([]);
      return;
    }

    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await searchSongs(trimmed, youtubeApiKey);
        setSuggestions(res.suggestions);
        setSearchProvider(res.provider);
      } catch {
        setSuggestions([]);
      } finally {
        setSearching(false);
      }
    }, 280);

    return () => window.clearTimeout(timer);
  }, [queryOrUrl, isDirectUrl, mode, youtubeApiKey]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'youtube') {
      const trimmed = queryOrUrl.trim();
      if (!trimmed) return;
      if (isDirectUrl) {
        onAnalyzeYoutube(trimmed);
        return;
      }
      // If the top suggestion already has a canonical YouTube URL, analyze it directly
      const firstWithUrl = suggestions.find((s) => s.youtube_url);
      if (firstWithUrl?.youtube_url) {
        setQueryOrUrl(firstWithUrl.youtube_url);
        onAnalyzeYoutube(firstWithUrl.youtube_url, {
          title: firstWithUrl.title,
          artist: firstWithUrl.artist,
        });
      }
    } else {
      if (textInput.trim().length >= 10) {
        onAnalyzeText(textInput.trim());
      }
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
            YouTube Song / URL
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

        <span className="compliance-note">
          <ShieldCheck size={15} />
          Hosted URLs &amp; official embeds only — zero downloading
        </span>
      </div>

      <form onSubmit={handleSubmit}>
        {mode === 'youtube' ? (
          <>
            <div className="search-row">
              <div className="input-wrap">
                <Search size={17} className="input-icon" />
                <input
                  id="song-query-input"
                  type="text"
                  className="text-input"
                  value={queryOrUrl}
                  onChange={(e) => setQueryOrUrl(e.target.value)}
                  placeholder="Search a song title (e.g. Here Comes The Sun) or paste a YouTube / YouTube Music URL..."
                  autoComplete="off"
                />
              </div>
              <button
                id="analyze-submit-btn"
                type="submit"
                className="btn-primary"
                disabled={
                  loading ||
                  (!isDirectUrl && !suggestions.some((s) => Boolean(s.youtube_url)))
                }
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

            {searching && (
              <div className="suggestions-panel">
                <div className="suggestions-header">Searching music catalog...</div>
              </div>
            )}

            {!searching && suggestions.length > 0 && (
              <div className="suggestions-panel">
                <div className="suggestions-header">
                  <span>
                    {searchProvider === 'youtube_api'
                      ? 'Official YouTube Data API v3 Matches'
                      : 'Open Music Metadata Matches'}
                  </span>
                  <span>
                    {hasYoutubeKey ? (
                      'Click Analyze on any track'
                    ) : onOpenKeyPanel ? (
                      <button
                        type="button"
                        onClick={onOpenKeyPanel}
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
                        Add YouTube API Key for 1-click search
                      </button>
                    ) : (
                      'Add YOUTUBE_API_KEY in .env for direct YouTube search, or open & paste URL'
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
                            onClick={() => {
                              setQueryOrUrl(item.youtube_url || '');
                              setSuggestions([]);
                              onAnalyzeYoutube(item.youtube_url!, {
                                title: item.title,
                                artist: item.artist,
                              });
                            }}
                          >
                            <Play size={13} />
                            Analyze
                          </button>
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

            <div className="samples-row">
              <span className="samples-label">Try a sample track:</span>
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
              placeholder="Paste sample lyrics, a poem, or spoken-word transcript here to test Gemini Decision 2 directly on text (useful when a YouTube video is private or region-locked)..."
            />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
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
