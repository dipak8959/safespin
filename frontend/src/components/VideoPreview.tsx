import { ExternalLink, Headphones, Lock } from 'lucide-react';
import type { AudioPreviewMetadata, VideoMetadata } from '../api/client';

interface VideoPreviewProps {
  meta: VideoMetadata;
}

export function VideoPreview({ meta }: VideoPreviewProps) {
  return (
    <section className="surface-card">
      <div className="section-head">
        <h2>Hosted YouTube Preview</h2>
        <span className="type-tag">youtube-nocookie</span>
      </div>

      <div className="video-frame-wrap">
        <iframe
          key={meta.video_id}
          src={meta.embed_url}
          title={meta.title}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
      </div>

      <p className="video-caption">{meta.title}</p>
      <p className="video-subcaption">
        {meta.author ? `${meta.author} · ` : ''}
        Video ID: <code style={{ fontFamily: 'var(--font-mono)' }}>{meta.video_id}</code>
      </p>

      <div
        style={{
          marginTop: '12px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          flexWrap: 'wrap',
        }}
      >
        <span className="compliance-note">
          <Lock size={13} />
          Streamed directly from YouTube (no audio stored)
        </span>
        <a
          href={meta.canonical_url}
          target="_blank"
          rel="noreferrer"
          className="btn-secondary"
        >
          Open YouTube
          <ExternalLink size={13} />
        </a>
      </div>
    </section>
  );
}

interface AudioPreviewCardProps {
  meta: AudioPreviewMetadata;
}

export function AudioPreviewCard({ meta }: AudioPreviewCardProps) {
  return (
    <section className="surface-card">
      <div className="section-head">
        <h2 style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
          <Headphones size={16} />
          30s Audio Preview
        </h2>
        <span className="type-tag">audio/m4a · ~1K tok</span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '14px' }}>
        {meta.thumbnail_url && (
          <img
            src={meta.thumbnail_url}
            alt={meta.title}
            style={{
              width: '68px',
              height: '68px',
              borderRadius: '10px',
              objectFit: 'cover',
              flexShrink: 0,
            }}
          />
        )}
        <div style={{ minWidth: 0 }}>
          <p className="video-caption">{meta.title}</p>
          <p className="video-subcaption">{meta.artist}</p>
        </div>
      </div>

      <audio
        key={meta.preview_url}
        controls
        preload="none"
        src={meta.preview_url}
        style={{ width: '100%', marginBottom: '12px' }}
      />

      <p style={{ margin: '0 0 12px', fontSize: '0.78rem', color: 'var(--ink-secondary)' }}>
        <strong>30-second preview analyzed</strong> via <code>gemini-decision-2</code>. Want{' '}
        <strong>full-song coverage</strong>? Open on YouTube below, copy the video link, and paste
        it into the search box above — it starts automatically.
      </p>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          flexWrap: 'wrap',
        }}
      >
        <span className="compliance-note">
          <Lock size={13} />
          Official hosted preview (no audio stored)
        </span>
        {meta.youtube_search_url && (
          <a
            href={meta.youtube_search_url}
            target="_blank"
            rel="noreferrer"
            className="btn-secondary"
          >
            Find Full Song on YouTube
            <ExternalLink size={13} />
          </a>
        )}
      </div>
    </section>
  );
}
