import { useCallback, useState, type ReactNode } from 'react';
import { METRIC_BY_KEY } from '../model/metrics';
import type { Metrics } from '../model/types';
import { fmtMetric, shortHash, unitOf } from '../lib/format';
import type { RecordedRun, RunRecord } from '../lib/persistence';

export type Phase<T> =
  | { status: 'idle' }
  | { status: 'loading'; message: string; progress: number | null }
  | { status: 'success'; run: RecordedRun<T> }
  | { status: 'error'; message: string };

/** Drives a run through loading → success/error, keeping the last good result visible while re-running. */
export function useRun<T>() {
  const [phase, setPhase] = useState<Phase<T>>({ status: 'idle' });
  const [last, setLast] = useState<RecordedRun<T> | null>(null);
  const start = useCallback(async (message: string, fn: (progress: (f: number) => void) => Promise<RecordedRun<T>>) => {
    setPhase({ status: 'loading', message, progress: null });
    try {
      const run = await fn((f) => setPhase({ status: 'loading', message, progress: f }));
      setLast(run);
      setPhase({ status: 'success', run });
      return run;
    } catch (e) {
      setPhase({ status: 'error', message: e instanceof Error ? e.message : String(e) });
      return null;
    }
  }, []);
  return { phase, last, start };
}

export function ValidationBadge({ status }: { status: 'pass' | 'warn' | 'fail' | null | undefined }) {
  if (!status) return <span className="tag">not validated</span>;
  const text = { pass: 'checks passed', warn: 'passed with advisories', fail: 'check failed' }[status];
  return <span className={`vbadge ${status}`}>{text}</span>;
}

export function StorageNote({ rec }: { rec: RunRecord }) {
  return rec.database === 'saved'
    ? <span className="status-line"><i className="dot ok" />Saved to database and this browser</span>
    : <span className="status-line" title={rec.databaseNote}><i className="dot warn" />Saved in this browser only</span>;
}

export function RunBar<T>({ phase, onRun, disabled, label, children, onOpenRuns }: {
  phase: Phase<T>; onRun: () => void; disabled?: boolean; label: string; children?: ReactNode; onOpenRuns?: () => void;
}) {
  return (
    <div className="panel">
      <div className="runbar">
        <button className="btn primary" onClick={onRun} disabled={disabled || phase.status === 'loading'}>
          {phase.status === 'success' ? `${label} again` : label}
        </button>
        {children}
        {phase.status === 'loading' && (
          <span className="status-line" role="status">
            <span className="spinner" aria-hidden /> {phase.message}
            {phase.progress != null && <><progress max={1} value={phase.progress} aria-label="Progress" /> {Math.round(100 * phase.progress)} %</>}
          </span>
        )}
        {phase.status === 'success' && (
          <span className="meta">
            <span title={phase.run.record.id}>Run {phase.run.record.id.slice(0, 8)}</span>
            <span>{Math.round(phase.run.elapsedMs)} ms</span>
            <span title={phase.run.record.inputHash}>hash {shortHash(phase.run.record.inputHash)}</span>
            <ValidationBadge status={phase.run.record.validation?.status} />
            <StorageNote rec={phase.run.record} />
            {onOpenRuns && <button className="btn link" onClick={onOpenRuns}>Compare in Experiments</button>}
          </span>
        )}
      </div>
      {phase.status === 'error' && <div style={{ padding: '0 14px 12px' }}><div className="banner err" role="alert">Run failed: {phase.message}</div></div>}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  return <div className="panel"><div className="state"><h3>{title}</h3><p>{children}</p></div></div>;
}

export function KeyFigures({ metrics, items }: { metrics: Metrics; items: { key: string; color?: string; label?: string }[] }) {
  return (
    <div className="figures">
      {items.map(({ key, color, label }) => {
        const def = METRIC_BY_KEY.get(key);
        return (
          <div className="figure" key={key} title={def ? `${def.formula}\nBoundary: ${def.boundary}` : undefined}>
            <div className="k">{color && <i className="swatch" style={{ background: color }} />}{label ?? def?.label ?? key}</div>
            <div className="v">{fmtMetric(key, metrics[key])}<small>{unitOf(key)}</small></div>
          </div>
        );
      })}
    </div>
  );
}

const GROUPS: { title: string; keys: string[] }[] = [
  { title: 'Motion and demand', keys: ['distance_km', 'driving_s', 'duration_s', 'wheel_traction_kwh', 'traction_input_kwh', 'aux_kwh', 'energy_intensity_wh_km'] },
  { title: 'Solar', keys: ['solar_incident_kwh', 'pv_available_kwh', 'pv_used_kwh', 'pv_curtailed_kwh', 'pv_system_eff_pct', 'pv_utilization_pct', 'solar_share_pct'] },
  { title: 'Hydrogen and fuel cell', keys: ['h2_consumed_kg', 'h2_lhv_kwh', 'h2_per_100km', 'h2_soc_corrected_kg', 'fc_output_kwh', 'fc_heat_loss_kwh', 'fc_on_s', 'fc_starts', 'fc_capacity_factor_pct', 'ramp_override_s', 'refuels', 'h2_refuelled_kg'] },
  { title: 'Battery', keys: ['soc_start', 'soc_end', 'soc_min', 'battery_discharge_kwh', 'battery_charge_kwh', 'battery_loss_kwh', 'efc', 'regen_to_bus_kwh', 'regen_rejected_kwh'] },
  { title: 'System', keys: ['drivetrain_loss_kwh', 'unmet_kwh', 'unmet_s', 'onboard_to_wheel_eff_pct', 'cost_usd', 'objective_E', 'objective_J', 'residual_w'] },
];

export function MetricTable({ metrics }: { metrics: Metrics }) {
  return (
    <div className="table-wrap">
      <table className="data">
        <thead><tr><th>Metric</th><th>Value</th><th>Unit</th><th style={{ textAlign: 'left' }}>Definition and boundary</th></tr></thead>
        {GROUPS.map((g) => (
          <tbody key={g.title}>
            <tr><th colSpan={4} style={{ textAlign: 'left', paddingTop: 14 }}>{g.title}</th></tr>
            {g.keys.filter((k) => k in metrics).map((k) => {
              const d = METRIC_BY_KEY.get(k)!;
              return (
                <tr key={k}>
                  <td>{d.label}</td>
                  <td>{fmtMetric(k, metrics[k])}</td>
                  <td>{d.unit}</td>
                  <td style={{ textAlign: 'left', whiteSpace: 'normal' }} className="sub">{d.formula} <span className="muted">— {d.boundary}</span></td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
}

export function Panel({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="panel">
      <div className="panel-head"><h2>{title}</h2>{aside && <span className="aside">{aside}</span>}</div>
      <div className="panel-body">{children}</div>
    </section>
  );
}
