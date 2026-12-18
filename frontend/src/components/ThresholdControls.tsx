import { RotateCcw, Sliders } from 'lucide-react';
import { DEFAULT_THRESHOLDS, type ThresholdConfig } from '../api/client';

interface ThresholdControlsProps {
  thresholds: ThresholdConfig;
  onChange: (next: ThresholdConfig) => void;
}

export function ThresholdControls({ thresholds, onChange }: ThresholdControlsProps) {
  const update = (key: keyof ThresholdConfig, value: number) => {
    onChange({ ...thresholds, [key]: value });
  };

  return (
    <section className="surface-card">
      <div className="section-head">
        <h2 style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
          <Sliders size={16} />
          Code-Side Policy Thresholds
        </h2>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => onChange(DEFAULT_THRESHOLDS)}
          title="Reset to conservative defaults"
        >
          <RotateCcw size={13} />
          Reset
        </button>
      </div>

      <p style={{ margin: '0 0 14px', fontSize: '0.8rem', color: 'var(--ink-secondary)' }}>
        Adjusting sliders re-runs the deterministic Python policy gate instantly with{' '}
        <strong>zero extra Gemini API calls</strong>.
      </p>

      <div className="slider-list">
        <label className="slider-item">
          <span className="slider-head">
            <span>Max Profanity for Kid-Safe</span>
            <span>{(thresholds.profanity_max_for_safe * 100).toFixed(0)}%</span>
          </span>
          <input
            id="slider-profanity-safe"
            type="range"
            min={0.05}
            max={0.45}
            step={0.05}
            value={thresholds.profanity_max_for_safe}
            onChange={(e) => update('profanity_max_for_safe', Number(e.target.value))}
          />
          <span className="slider-hint">Lower = stricter ceiling before flagging review.</span>
        </label>

        <label className="slider-item">
          <span className="slider-head">
            <span>Min Kid-Safe Probability</span>
            <span>{(thresholds.kid_safe_min * 100).toFixed(0)}%</span>
          </span>
          <input
            id="slider-kidsafe-min"
            type="range"
            min={0.5}
            max={0.95}
            step={0.05}
            value={thresholds.kid_safe_min}
            onChange={(e) => update('kid_safe_min', Number(e.target.value))}
          />
          <span className="slider-hint">
            Minimum <code>kid_safe_overall</code> score required for Green.
          </span>
        </label>

        <label className="slider-item">
          <span className="slider-head">
            <span>Fail-Closed Confidence Floor</span>
            <span>{(thresholds.min_confidence * 100).toFixed(0)}%</span>
          </span>
          <input
            id="slider-min-confidence"
            type="range"
            min={0.5}
            max={0.95}
            step={0.05}
            value={thresholds.min_confidence}
            onChange={(e) => update('min_confidence', Number(e.target.value))}
          />
          <span className="slider-hint">
            Any core answer below this confidence escalates to Human Review.
          </span>
        </label>

        <label className="slider-item">
          <span className="slider-head">
            <span>Explicit Block Trigger</span>
            <span>{(thresholds.explicit_trigger * 100).toFixed(0)}%</span>
          </span>
          <input
            id="slider-explicit-trigger"
            type="range"
            min={0.3}
            max={0.9}
            step={0.05}
            value={thresholds.explicit_trigger}
            onChange={(e) => update('explicit_trigger', Number(e.target.value))}
          />
          <span className="slider-hint">Probability above which track is marked Explicit.</span>
        </label>
      </div>
    </section>
  );
}
