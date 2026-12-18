import { useState } from 'react';
import { Code2, Copy, Check } from 'lucide-react';
import type { AnalyzeResponse } from '../api/client';

interface ApiInspectorProps {
  result: AnalyzeResponse;
}

export function ApiInspector({ result }: ApiInspectorProps) {
  const [tab, setTab] = useState<'response' | 'request'>('response');
  const [copied, setCopied] = useState(false);

  const estCostUsd =
    result.input_tokens && !result.cached
      ? ((result.input_tokens / 1_000_000) * 0.1).toFixed(6)
      : '0.000000';

  const jsonPayload = JSON.stringify(
    tab === 'response' ? result.raw_response : result.raw_request,
    null,
    2
  );

  const copyJson = async () => {
    try {
      await navigator.clipboard.writeText(jsonPayload);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <section className="surface-card inspector-card">
      <div className="workbench-header">
        <div className="section-head" style={{ marginBottom: 0 }}>
          <h2 style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
            <Code2 size={17} />
            Decisions API Learning Inspector
          </h2>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <div className="tab-strip">
            <button
              type="button"
              className={tab === 'response' ? 'active' : ''}
              onClick={() => setTab('response')}
            >
              Raw Response
            </button>
            <button
              type="button"
              className={tab === 'request' ? 'active' : ''}
              onClick={() => setTab('request')}
            >
              Request Schema
            </button>
          </div>
          <button type="button" className="btn-secondary" onClick={copyJson}>
            {copied ? <Check size={13} /> : <Copy size={13} />}
            {copied ? 'Copied' : 'Copy JSON'}
          </button>
        </div>
      </div>

      <div className="telemetry-strip">
        <div className="telemetry-cell">
          <div className="label">Model</div>
          <div className="val">{result.model}</div>
        </div>
        <div className="telemetry-cell">
          <div className="label">Latency</div>
          <div className="val">{result.latency_ms.toFixed(1)} ms</div>
        </div>
        <div className="telemetry-cell">
          <div className="label">Input Tokens</div>
          <div className="val">{result.input_tokens?.toLocaleString() ?? 'N/A'}</div>
        </div>
        <div className="telemetry-cell">
          <div className="label">Output Tokens</div>
          <div className="val">{result.output_tokens} (always 0)</div>
        </div>
        <div className="telemetry-cell">
          <div className="label">Est. Call Cost</div>
          <div className="val">${estCostUsd}</div>
        </div>
        <div className="telemetry-cell">
          <div className="label">Cache</div>
          <div className="val">{result.cached ? 'HIT (0 tokens)' : 'MISS'}</div>
        </div>
      </div>

      <pre className="code-viewer">{jsonPayload}</pre>
    </section>
  );
}
