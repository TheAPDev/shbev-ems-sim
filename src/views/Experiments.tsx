import { useEffect, useMemo, useState } from 'react';
import { HBars } from '../components/charts';
import { Panel, ValidationBadge } from '../components/common';
import { columnsToCsv, download, rowsToCsv, safeName } from '../lib/export';
import { delta, fmt, fmtDuration, fmtMetric, shortHash } from '../lib/format';
import {
  deleteRun, deleteScenario, getRunMetrics, listScenarios, loadSeries, type RunRecord, type ScenarioRow,
} from '../lib/persistence';
import { reproduce, type ReproReport } from '../lib/runners';
import { METRIC_BY_KEY, METRIC_DEFS } from '../model/metrics';
import type { Metrics } from '../model/types';
import { useLab } from '../state';

export const KIND_LABEL: Record<string, string> = {
  trip: 'Trip', duty: 'Duty', dp_benchmark: 'DP benchmark', sweep: 'Sweep', forecast: 'Forecast',
  sensitivity: 'Sensitivity', monte_carlo: 'Monte Carlo', weather_year: 'Weather year',
};
const VIEW_FOR: Record<string, string> = {
  trip: 'lab', duty: 'lab/duty', dp_benchmark: 'ai', sweep: 'ai', sensitivity: 'ai/sensitivity', monte_carlo: 'ai/sensitivity', weather_year: 'ai/sensitivity', forecast: 'ai/forecast',
};

export function exportRunMetrics(r: RunRecord) {
  const rows = Object.entries(r.metrics).map(([k, v]) => {
    const d = METRIC_BY_KEY.get(k);
    return [k, d?.label ?? k, v, d?.unit ?? '', d?.formula ?? '', d?.boundary ?? ''];
  });
  download(`${safeName(r.label)}_${r.id.slice(0, 8)}_metrics.csv`, rowsToCsv(['key', 'metric', 'value', 'unit', 'formula', 'boundary'], rows, [
    `run: ${r.id}`, `label: ${r.label}`, `kind: ${r.kind}`, `status: ${r.status}`, `model: ${r.modelVersionId}`, `input_hash: ${r.inputHash}`,
    `resolution: ${r.timeResolution}`, `horizon_s: ${r.horizonS ?? ''}`, `seed: ${r.seed ?? ''}`, `validation: ${r.validation?.status ?? 'n/a'}`,
    `started: ${r.startedAt}`, `finished: ${r.finishedAt ?? ''}`, 'values: simulated',
  ]));
}

export function exportRunConfig(r: RunRecord) {
  download(`${safeName(r.label)}_${r.id.slice(0, 8)}_config.json`, JSON.stringify({
    run_id: r.id, kind: r.kind, model_version: r.modelVersionId, input_hash: r.inputHash, dataset_versions: r.datasetVersions,
    time_resolution: r.timeResolution, horizon_s: r.horizonS, random_seed: r.seed, started_at: r.startedAt, finished_at: r.finishedAt,
    status: r.status, validation_status: r.validation?.status ?? null, assumptions: r.assumptions, config: r.config,
  }, null, 2), 'application/json');
}

function describe(r: { config: RunRecord['config'] }): string {
  const c = r.config;
  if (c.kind === 'forecast') return c.datasetId;
  const parts = [c.presetKey, c.inputs.ems.strategy.replace(/_/g, ' '), `v_th ${c.inputs.ems.speedThresholdKmh} km/h`];
  if ('cycleKey' in c) parts.push(c.cycleKey + (c.kind === 'trip' && (c.repetitions ?? 1) > 1 ? ` × ${c.repetitions}` : ''));
  if (c.kind === 'duty') parts.push(`${c.duty.weatherDatasetId}, ${c.duty.startDate} + ${c.duty.days} d, G × ${c.duty.irradianceScale}`);
  if (c.kind === 'monte_carlo') parts.push(`n = ${c.n}, seed ${c.seed}`);
  return parts.join(', ');
}

type ReproState = { state: 'loading' } | { state: 'done'; report: ReproReport } | { state: 'error'; msg: string };

export function Experiments({ navigate }: { navigate: (v: string) => void }) {
  const lab = useLab();
  const [tab, setTab] = useState<'runs' | 'scenarios'>('runs');
  const [scenarios, setScenarios] = useState<ScenarioRow[]>([]);
  const [scErr, setScErr] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [dbMetrics, setDbMetrics] = useState<Record<string, Metrics>>({});
  const [chartKey, setChartKey] = useState('h2_soc_corrected_kg');
  const [repro, setRepro] = useState<Record<string, ReproState>>({});
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    listScenarios().then(setScenarios).catch((e: Error) => setScErr(e.message));
  }, [lab.log]);

  const runs = lab.log.filter((r) => !filter || `${r.label} ${r.kind} ${r.id}`.toLowerCase().includes(filter.toLowerCase()));
  const metricsOf = (r: RunRecord) => (Object.keys(r.metrics).length ? r.metrics : dbMetrics[r.id] ?? {});
  useEffect(() => {
    const need = selected.filter((id) => { const r = lab.log.find((x) => x.id === id); return r && !Object.keys(r.metrics).length && !dbMetrics[id]; });
    if (need.length) getRunMetrics(need).then((m) => setDbMetrics((x) => ({ ...x, ...m }))).catch(() => undefined);
  }, [selected, lab.log, dbMetrics]);

  const sel = useMemo(() => selected.map((id) => lab.log.find((r) => r.id === id)).filter((r): r is RunRecord => !!r), [selected, lab.log]);
  const keys = useMemo(() => {
    const present = new Set(sel.flatMap((r) => Object.keys(metricsOf(r))));
    return METRIC_DEFS.map((d) => d.key).filter((k) => present.has(k));
  }, [sel, dbMetrics]); // metricsOf depends only on these

  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 5 ? s : [...s, id]));
  const doRepro = async (r: RunRecord) => {
    setRepro((x) => ({ ...x, [r.id]: { state: 'loading' } }));
    try {
      const report = await reproduce({ config: r.config, inputHash: r.inputHash, modelVersionId: r.modelVersionId, metrics: metricsOf(r) });
      setRepro((x) => ({ ...x, [r.id]: { state: 'done', report } }));
    } catch (e) {
      setRepro((x) => ({ ...x, [r.id]: { state: 'error', msg: e instanceof Error ? e.message : String(e) } }));
    }
  };
  const exportSeries = async (r: RunRecord) => {
    setBusy(r.id);
    try {
      const s = await loadSeries(r.id);
      if (!s) { alert('This run’s series is not available in this session. Reproduce it first, or open it in the lab and run it again.'); return; }
      download(`${safeName(r.label)}_${r.id.slice(0, 8)}_series.csv`, columnsToCsv(s.columns as Record<string, ArrayLike<unknown>>, [
        `run: ${r.id}`, `label: ${r.label}`, `resolution: ${s.resolution}`, `model: ${r.modelVersionId}`, 'values: simulated',
      ]));
    } finally { setBusy(null); }
  };
  const exportLog = () => {
    const mk = ['distance_km', 'h2_consumed_kg', 'h2_soc_corrected_kg', 'pv_used_kwh', 'solar_share_pct', 'unmet_kwh', 'efc', 'objective_J'];
    download(`experiment_log_${new Date().toISOString().slice(0, 10)}.csv`, rowsToCsv(
      ['run_id', 'kind', 'label', 'status', 'validation', 'model_version', 'input_hash', 'resolution', 'horizon_s', 'seed', 'started_at', 'finished_at', 'storage', ...mk],
      lab.log.map((r) => [r.id, r.kind, r.label, r.status, r.validation?.status ?? '', r.modelVersionId, r.inputHash, r.timeResolution, r.horizonS, r.seed,
        r.startedAt, r.finishedAt, r.database === 'saved' ? 'database+browser' : 'browser', ...mk.map((k) => metricsOf(r)[k])]),
      ['SHBEV Energy Lab experiment log', 'All metric values are simulated'],
    ));
  };

  return (
    <div className="results">
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'runs'} onClick={() => setTab('runs')}>Run history ({lab.log.length})</button>
        <button role="tab" aria-selected={tab === 'scenarios'} onClick={() => setTab('scenarios')}>Saved scenarios ({scenarios.length})</button>
      </div>
      {lab.session?.status !== 'signed_in' && <div className="banner warn">{lab.session?.message ?? 'Checking database session…'} Runs and scenarios below are stored in this browser.</div>}
      {lab.logError && <div className="banner err">{lab.logError}</div>}

      {tab === 'scenarios' && (
        <Panel title="Saved scenarios" aside="configurations you can reload and re-run">
          {scErr && <div className="banner err">{scErr}</div>}
          {scenarios.length === 0 ? <p className="note" style={{ marginTop: 0 }}>No scenarios yet. Use “Save as scenario” under a trip or duty result.</p> : (
            <div className="table-wrap"><table className="data">
              <thead><tr><th>Name</th><th>Type</th><th>Configuration</th><th>Stored in</th><th>Saved</th><th /></tr></thead>
              <tbody>{scenarios.map((s) => (
                <tr key={s.id}>
                  <td>{s.name}{s.description && <div className="sub">{s.description}</div>}</td>
                  <td>{KIND_LABEL[s.kind]}</td>
                  <td className="sub" style={{ whiteSpace: 'normal', textAlign: 'left' }}>{describe(s)}</td>
                  <td>{s.storage === 'database' ? 'database' : 'this browser'}</td>
                  <td>{new Date(s.created_at).toLocaleString()}</td>
                  <td><div className="actions" style={{ justifyContent: 'flex-end' }}>
                    <button className="btn small" onClick={() => { lab.applyConfig(s.config); navigate(VIEW_FOR[s.kind] ?? 'lab'); }}>Load into lab</button>
                    <button className="btn small" onClick={async () => { await deleteScenario(s); setScenarios(await listScenarios()); }}>Delete</button>
                  </div></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </Panel>
      )}

      {tab === 'runs' && (
        <>
          <Panel title="Run history" aside="every run keeps its configuration, data versions, model version and validation result">
            <div className="actions" style={{ marginBottom: 10 }}>
              <input type="text" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by label, type or ID" aria-label="Filter runs" style={{ minWidth: 240 }} />
              <button className="btn small" onClick={exportLog} disabled={!lab.log.length}>Export log as CSV</button>
              <span className="muted">Select up to five runs to compare.</span>
            </div>
            {runs.length === 0 ? (
              <div className="state"><h3>No runs yet</h3><p>Runs from the simulation lab, strategies, sensitivity and forecasting pages are recorded here automatically.</p></div>
            ) : (
              <div className="table-wrap"><table className="data">
                <thead><tr><th>Run</th><th>Type</th><th>Status</th><th>Validation</th><th>Resolution / horizon</th><th>Seed</th><th>Model</th><th>Hash</th><th>Started</th><th /></tr></thead>
                <tbody>{runs.map((r) => {
                  const rp = repro[r.id];
                  return (
                    <tr key={r.id}>
                      <td>
                        <label className="toggle" style={{ alignItems: 'flex-start' }}>
                          <input type="checkbox" checked={selected.includes(r.id)} disabled={r.status !== 'succeeded'} onChange={() => toggle(r.id)} aria-label={`Select ${r.label}`} />
                          <span>{r.label}<div className="sub" style={{ whiteSpace: 'normal' }}>{describe(r)}</div>
                            <div className="sub">{r.id} · {r.database === 'saved' ? 'database + browser' : 'browser only'}</div>
                            {rp?.state === 'loading' && <div className="sub">Re-executing from the saved configuration…</div>}
                            {rp?.state === 'error' && <div className="sub" style={{ color: 'var(--err)' }}>{rp.msg}</div>}
                            {rp?.state === 'done' && (
                              <div className="sub" style={{ color: rp.report.mismatches.length === 0 && rp.report.hashMatches ? 'var(--ok)' : 'var(--err)' }}>
                                {rp.report.mismatches.length === 0 ? `Reproduced: all ${rp.report.compared} stored metrics identical` : `${rp.report.mismatches.length} of ${rp.report.compared} metrics differ (first: ${rp.report.mismatches[0]!.key} ${fmt(rp.report.mismatches[0]!.stored, 6)} → ${fmt(rp.report.mismatches[0]!.fresh, 6)})`}
                                {rp.report.hashMatches ? '; input hash matches' : '; input hash differs (data or configuration changed)'}
                                {rp.report.sameModelVersion ? '' : '; different model version'}.
                              </div>
                            )}
                          </span>
                        </label>
                      </td>
                      <td>{KIND_LABEL[r.kind]}</td>
                      <td><span className="status-line"><i className={`dot ${r.status === 'succeeded' ? 'ok' : r.status === 'failed' ? 'err' : 'warn'}`} />{r.status}</span>{r.error && <div className="sub" title={r.error}>{r.error.slice(0, 50)}</div>}</td>
                      <td>{r.kind === 'trip' || r.kind === 'duty' || r.kind === 'dp_benchmark' ? <ValidationBadge status={r.validation?.status} /> : <span className="muted">n/a</span>}</td>
                      <td>{r.timeResolution}<div className="sub">{r.horizonS != null ? fmtDuration(r.horizonS) : ''}</div></td>
                      <td>{r.seed ?? '—'}</td>
                      <td>{r.modelVersionId}</td>
                      <td title={r.inputHash}>{shortHash(r.inputHash)}</td>
                      <td>{new Date(r.startedAt).toLocaleString()}</td>
                      <td><div className="actions" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                        <button className="btn small" onClick={() => navigate(`report/${r.id}`)} disabled={r.status !== 'succeeded'}>Report</button>
                        <button className="btn small" onClick={() => void doRepro(r)} disabled={r.status !== 'succeeded' || r.kind === 'sweep' || rp?.state === 'loading'} title={r.kind === 'sweep' ? 'Sweeps store per-point series; reopen in the lab to rerun' : undefined}>Reproduce</button>
                        {r.kind !== 'forecast' && <button className="btn small" onClick={() => { lab.applyConfig(r.config); navigate(VIEW_FOR[r.kind] ?? 'lab'); }}>Open in lab</button>}
                        <details className="menu">
                          <summary className="btn small">Export</summary>
                          <div className="menu-items">
                            <button className="btn small" onClick={() => exportRunMetrics(r)} disabled={!Object.keys(metricsOf(r)).length}>Metrics CSV</button>
                            <button className="btn small" onClick={() => void exportSeries(r)} disabled={busy === r.id}>Series CSV</button>
                            <button className="btn small" onClick={() => exportRunConfig(r)}>Config JSON</button>
                          </div>
                        </details>
                        <button className="btn small" onClick={async () => { if (confirm(`Delete run ${r.id.slice(0, 8)}? This cannot be undone.`)) { await deleteRun(r); setSelected((s) => s.filter((x) => x !== r.id)); } }}>Delete</button>
                      </div></td>
                    </tr>
                  );
                })}</tbody>
              </table></div>
            )}
          </Panel>

          {sel.length >= 1 && (
            <>
              <Panel title="Comparison" aside={`Δ against the first selected run (${sel[0]!.id.slice(0, 8)})`}>
                {sel.some((r) => r.kind !== sel[0]!.kind) && <div className="banner warn" style={{ marginBottom: 10 }}>These runs are of different types. Metrics share definitions, but totals over a single cycle and over days of operation are not comparable.</div>}
                <div className="table-wrap"><table className="data">
                  <thead><tr><th>Metric</th>{sel.map((r, i) => <th key={r.id} title={r.label}>{i === 0 ? 'Baseline' : `Run ${i + 1}`}<div className="sub">{r.id.slice(0, 8)}</div></th>)}</tr></thead>
                  <tbody>{keys.map((k) => {
                    const d = METRIC_BY_KEY.get(k)!;
                    const b = metricsOf(sel[0]!)[k];
                    return (
                      <tr key={k}><td>{d.label} <span className="sub">{d.unit}</span></td>
                        {sel.map((r, i) => {
                          const v = metricsOf(r)[k];
                          const dd = i ? delta(b, v) : null;
                          const cls = dd?.abs != null && d.lowerIsBetter != null && Math.abs(dd.abs) > 1e-12 ? ((dd.abs < 0) === d.lowerIsBetter ? 'better' : 'worse') : '';
                          return <td key={r.id} className={cls}>{fmtMetric(k, v)}{dd?.abs != null && <div className="sub">{dd.abs > 0 ? '+' : ''}{fmtMetric(k, dd.abs)}{dd.pct != null ? ` (${dd.pct > 0 ? '+' : ''}${fmt(dd.pct, 1)} %)` : ''}</div>}</td>;
                        })}
                      </tr>
                    );
                  })}</tbody>
                </table></div>
                <div className="actions" style={{ marginTop: 10 }}>
                  <button className="btn small" onClick={() => download(`comparison_${new Date().toISOString().slice(0, 10)}.csv`, rowsToCsv(
                    ['metric', 'unit', ...sel.map((r) => r.id)], keys.map((k) => [METRIC_BY_KEY.get(k)!.label, METRIC_BY_KEY.get(k)!.unit, ...sel.map((r) => metricsOf(r)[k])]),
                    sel.map((r, i) => `${i === 0 ? 'baseline' : `run ${i + 1}`}: ${r.id} ${r.label}`)))}>Export comparison as CSV</button>
                </div>
              </Panel>
              <Panel title="Metric across selected runs" aside={
                <select value={chartKey} onChange={(e) => setChartKey(e.target.value)} aria-label="Metric to chart">
                  {keys.map((k) => <option key={k} value={k}>{METRIC_BY_KEY.get(k)!.label}</option>)}
                </select>}>
                <HBars ariaLabel="Selected metric across runs" unit={METRIC_BY_KEY.get(chartKey)?.unit ?? ''} digits={METRIC_BY_KEY.get(chartKey)?.digits}
                  rows={sel.map((r, i) => ({ label: i === 0 ? `Baseline (${r.id.slice(0, 6)})` : `Run ${i + 1} (${r.id.slice(0, 6)})`, value: metricsOf(r)[chartKey] ?? null }))} />
              </Panel>
            </>
          )}
        </>
      )}
    </div>
  );
}
