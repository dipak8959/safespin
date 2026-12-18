import { AlertTriangle, CheckCircle2, Music, ShieldAlert } from 'lucide-react';
import type { QuestionAnswer, Verdict } from '../api/client';

interface VerdictPanelProps {
  verdict: Verdict;
  answers: Record<string, QuestionAnswer>;
  source: 'live_gemini_decision_2' | 'simulator';
  trackTitle?: string | null;
  trackArtist?: string | null;
  analysisKind?: 'Full Song' | '30s Preview' | 'Text';
}

function pct(val: number): string {
  return `${(val * 100).toFixed(1)}%`;
}

function barTone(key: string, val: number): 'safe' | 'warn' | 'danger' {
  if (key === 'kid_safe_overall') {
    if (val >= 0.85) return 'safe';
    if (val >= 0.5) return 'warn';
    return 'danger';
  }
  if (val <= 0.15) return 'safe';
  if (val < 0.5) return 'warn';
  return 'danger';
}

function formatVerdictLabel(status: Verdict['status']): string {
  if (status === 'KID_SAFE') return 'Kids Safe';
  if (status === 'EXPLICIT') return 'Explicit';
  return 'Needs Review';
}

export function VerdictPanel({
  verdict,
  answers,
  trackTitle,
  trackArtist,
  analysisKind,
}: VerdictPanelProps) {
  const noulAnswers = Object.values(answers).filter((a) => a.type === 'noul');
  const choiceAnswer = answers.audience_rating;
  const scoreAnswer = answers.profanity_severity;

  const VerdictIcon =
    verdict.status === 'KID_SAFE'
      ? CheckCircle2
      : verdict.status === 'EXPLICIT'
        ? ShieldAlert
        : AlertTriangle;

  return (
    <div className="stack-col">
      <section className={`verdict-banner ${verdict.status}`} aria-live="polite">
        <div className="verdict-top">
          <div style={{ minWidth: 0, width: '100%' }}>
            <div className="verdict-kicker">
              <VerdictIcon size={15} />
              <span>{formatVerdictLabel(verdict.status)}</span>
              {verdict.fail_closed_triggered && (
                <span>· Fail-Closed Confidence Gate Active</span>
              )}
            </div>
            <h2 className="verdict-headline">{verdict.headline}</h2>
            {trackTitle && (
              <div className="verdict-track-row">
                <Music size={13} style={{ flexShrink: 0 }} />
                <span className="verdict-track-name">
                  {trackTitle}
                  {trackArtist ? ` — ${trackArtist}` : ''}
                </span>
                {analysisKind && <span className="verdict-track-kind">{analysisKind}</span>}
              </div>
            )}
          </div>
        </div>

        <div className="verdict-metrics">
          <div className="metric-box">
            <div className="metric-label">Kid-Safe Prob</div>
            <div className="metric-value">{pct(verdict.kid_safe_probability)}</div>
          </div>
          <div className="metric-box">
            <div className="metric-label">Profanity Prob</div>
            <div className="metric-value">{pct(verdict.profanity_probability)}</div>
          </div>
          <div className="metric-box">
            <div className="metric-label">Min Confidence</div>
            <div className="metric-value">{pct(verdict.min_confidence_observed)}</div>
          </div>
        </div>

        <ul className="verdict-reasons">
          {verdict.reasons.map((reason, idx) => (
            <li key={idx}>{reason}</li>
          ))}
        </ul>
      </section>

      <section className="surface-card">
        <div className="section-head">
          <h2>Calibrated Binary Decisions</h2>
          <span className="type-tag">type: noul · [0.0, 1.0]</span>
        </div>

        <div className="noul-list">
          {noulAnswers.map((item) => {
            const prob = typeof item.value === 'number' ? item.value : 0;
            return (
              <div className="noul-row" key={item.key}>
                <div className="noul-meta">
                  <span className="noul-label">{item.label}</span>
                  <span className="noul-numbers">
                    <strong>{pct(prob)}</strong>
                    <span>conf {pct(item.confidence)}</span>
                  </span>
                </div>
                <div className="bar-track">
                  <div
                    className={`bar-fill ${barTone(item.key, prob)}`}
                    style={{ width: `${Math.max(2, Math.min(100, prob * 100))}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div className="subgrid-two">
          {choiceAnswer && (
            <div>
              <div className="section-head" style={{ marginBottom: '8px' }}>
                <h2>Audience Rating</h2>
                <span className="type-tag">choice</span>
              </div>
              <div style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
                Top pick:{' '}
                <strong style={{ fontFamily: 'var(--font-mono)', color: 'var(--ink-primary)' }}>
                  {String(choiceAnswer.value)}
                </strong>{' '}
                ({pct(choiceAnswer.confidence)} conf)
              </div>
              {choiceAnswer.probabilities && (
                <div className="mini-dist">
                  {Object.entries(choiceAnswer.probabilities).map(([opt, p]) => (
                    <div className="mini-dist-row" key={opt}>
                      <span className="mini-dist-key" title={opt}>
                        {opt}
                      </span>
                      <div className="bar-track" style={{ height: '7px' }}>
                        <div
                          className="bar-fill neutral"
                          style={{ width: `${Math.max(1, p * 100)}%` }}
                        />
                      </div>
                      <span className="mini-dist-val">{pct(p)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {scoreAnswer && (
            <div>
              <div className="section-head" style={{ marginBottom: '8px' }}>
                <h2>Profanity Severity</h2>
                <span className="type-tag">score · 0–4</span>
              </div>
              <div style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
                Expected:{' '}
                <strong style={{ fontFamily: 'var(--font-mono)', color: 'var(--ink-primary)' }}>
                  {typeof scoreAnswer.value === 'number'
                    ? scoreAnswer.value.toFixed(2)
                    : scoreAnswer.value}
                  /4.00
                </strong>{' '}
                (spread conf {pct(scoreAnswer.confidence)})
              </div>
              {scoreAnswer.probabilities && (
                <div className="mini-dist">
                  {Object.entries(scoreAnswer.probabilities).map(([lvl, p]) => (
                    <div className="mini-dist-row" key={lvl}>
                      <span className="mini-dist-key">Level {lvl}</span>
                      <div className="bar-track" style={{ height: '7px' }}>
                        <div
                          className={`bar-fill ${
                            Number(lvl) >= 2 ? 'danger' : Number(lvl) === 1 ? 'warn' : 'safe'
                          }`}
                          style={{ width: `${Math.max(1, p * 100)}%` }}
                        />
                      </div>
                      <span className="mini-dist-val">{pct(p)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
