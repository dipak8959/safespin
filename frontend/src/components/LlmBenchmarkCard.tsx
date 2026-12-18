import { CheckCircle2, AlertTriangle, Scale, Sparkles, Lock } from 'lucide-react';
import type { AnalyzeResponse } from '../api/client';

interface LlmBenchmarkCardProps {
  result: AnalyzeResponse;
}

function fmtVal(type: 'noul' | 'choice' | 'score', val: number | string): string {
  if (type === 'noul' && typeof val === 'number') {
    return `${(val * 100).toFixed(1)}%`;
  }
  if (type === 'score' && typeof val === 'number') {
    return `${val.toFixed(2)} / 4.00`;
  }
  return String(val);
}

export function LlmBenchmarkCard({ result }: LlmBenchmarkCardProps) {
  const cmp = result.llm_comparison;
  if (!cmp) return null;

  const agreementPct =
    cmp.agreement_score != null ? `${(cmp.agreement_score * 100).toFixed(1)}%` : '—';

  return (
    <section className="surface-card benchmark-card" aria-label="Decision 2 vs Generative LLM comparison">
      <div className="workbench-header" style={{ marginBottom: '14px' }}>
        <div className="section-head" style={{ marginBottom: 0 }}>
          <h2 style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
            <Scale size={17} />
            Decision 2 vs. Generative LLM Benchmark
          </h2>
          <span className="type-tag">{cmp.llm_model}</span>
        </div>

        {cmp.status === 'completed' && (
          <div
            className={`agreement-pill ${cmp.verdict_match ? 'match' : 'diverge'}`}
          >
            {cmp.verdict_match ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
            <span>
              {agreementPct} Aligned · {cmp.verdict_match ? 'Verdicts Match' : 'Verdicts Diverged'}
            </span>
          </div>
        )}
      </div>

      <div className="lyrics-meta-strip">
        <span className="compliance-note">
          <Lock size={13} />
          {cmp.lyrics_source === 'lrclib_transient'
            ? `Transient full lyrics via LRCLIB (${cmp.lyrics_word_count.toLocaleString()} words — analyzed in memory, never stored or displayed)`
            : cmp.lyrics_source === 'user_text'
              ? `Evaluated your pasted text (${cmp.lyrics_word_count.toLocaleString()} words)`
              : 'No matching public lyrics found on LRCLIB'}
        </span>
        {cmp.matched_track && (
          <span className="type-tag" title="Matched LRCLIB track">
            {cmp.matched_track}
          </span>
        )}
      </div>

      {cmp.scope_note && <div className="scope-note">{cmp.scope_note}</div>}

      {cmp.status !== 'completed' ? (
        <div className="llm-reasoning-box" style={{ marginTop: '12px' }}>
          <Sparkles size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
          <div>{cmp.reasoning}</div>
        </div>
      ) : (
        <>
          <div className="compare-summary-grid">
            <div className="compare-model-box">
              <div className="compare-model-head">
                <strong>Gemini Decision 2</strong>
                <span className={`verdict-mini ${result.verdict.status}`}>
                  {result.verdict.status === 'KID_SAFE'
                    ? 'Kids Safe'
                    : result.verdict.status === 'EXPLICIT'
                      ? 'Explicit'
                      : 'Needs Review'}
                </span>
              </div>
              <div className="compare-model-stats">
                <span>
                  Latency: <strong>{result.latency_ms.toFixed(0)} ms</strong>
                </span>
                <span>
                  In: <strong>{result.input_tokens?.toLocaleString() ?? 'N/A'}</strong>
                </span>
                <span>
                  Out: <strong>0 tokens</strong>
                </span>
              </div>
            </div>

            <div className="compare-model-box">
              <div className="compare-model-head">
                <strong>{cmp.llm_model} (LLM Judge)</strong>
                {cmp.llm_verdict && (
                  <span className={`verdict-mini ${cmp.llm_verdict.status}`}>
                    {cmp.llm_verdict.status === 'KID_SAFE'
                      ? 'Kids Safe'
                      : cmp.llm_verdict.status === 'EXPLICIT'
                        ? 'Explicit'
                        : 'Needs Review'}
                  </span>
                )}
              </div>
              <div className="compare-model-stats">
                <span>
                  Latency: <strong>{cmp.latency_ms.toFixed(0)} ms</strong>
                </span>
                <span>
                  In: <strong>{cmp.input_tokens?.toLocaleString() ?? 'N/A'}</strong>
                </span>
                <span>
                  Out: <strong>{cmp.output_tokens?.toLocaleString() ?? '—'} tokens</strong>
                </span>
              </div>
            </div>
          </div>

          <div className="compare-table-wrap">
            <table className="compare-table">
              <thead>
                <tr>
                  <th>Dimension</th>
                  <th>Decision 2 (Calibrated)</th>
                  <th>{cmp.llm_model} (Lyrics)</th>
                  <th>Alignment</th>
                </tr>
              </thead>
              <tbody>
                {cmp.dimensions.map((row) => (
                  <tr key={row.key}>
                    <td className="dim-cell">
                      <div style={{ fontWeight: 600 }}>{row.label}</div>
                      <span className="dim-type">{row.type}</span>
                    </td>
                    <td className="mono-cell" data-label="Decision 2">
                      <strong>{fmtVal(row.type, row.decision_value)}</strong>
                      <span className="conf-sub">
                        {(row.decision_confidence * 100).toFixed(0)}% conf
                      </span>
                    </td>
                    <td className="mono-cell" data-label="LLM (Lyrics)">
                      <strong>{fmtVal(row.type, row.llm_value)}</strong>
                    </td>
                    <td className="align-cell" data-label="Alignment">
                      <span className={`align-badge ${row.aligned ? 'ok' : 'diff'}`}>
                        {row.delta_label}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {cmp.reasoning && (
            <div className="llm-reasoning-box">
              <Sparkles size={15} style={{ flexShrink: 0, marginTop: '2px', color: 'var(--accent)' }} />
              <div>
                <strong>LLM Rationale (non-verbatim):</strong> {cmp.reasoning}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
