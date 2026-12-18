import { ExternalLink, Lock } from 'lucide-react';
import type { VideoMetadata } from '../api/client';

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
