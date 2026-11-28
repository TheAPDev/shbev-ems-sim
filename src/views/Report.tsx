import { useRef } from 'react';
import { EnergyFlow } from '../components/EnergyFlow';
import { download, safeName } from '../lib/export';
import { fmt, fmtDuration, fmtMetric } from '../lib/format';
import { EQUATIONS } from '../model/equations';
import { METRIC_BY_KEY, METRIC_DEFS } from '../model/metrics';
import { PAPER_CITATION, PARAMETER_DEFS, PARAMETER_GROUPS, PRESETS, getParam, provenanceFor } from '../model/parameters';
import { useLab } from '../state';
import { KIND_LABEL, exportRunConfig, exportRunMetrics } from './Experiments';

const CLASS_TEXT: Record<string, string> = {
  reference_standard: 'regulatory standard', observed_derived: 'observed (satellite/reanalysis)', synthetic: 'synthetic', observed: 'observed', simulated: 'simulated',
};

export function Report({ runId, back }: { runId: string; back: () => void }) {
  const { log, datasets } = useLab();
  const doc = useRef<HTMLElement>(null);
  const r = log.find((x) => x.id === runId);
  if (!r) {
    return <div className="panel"><div className="state"><h3>Run not found</h3><p>Run {runId} is not in this browser’s log or the database. <button className="btn link" onClick={back}>Back to Experiments</button></p></div></div>;
  }
  const c = r.config;
  const hasInputs = 'inputs' in c;
  const preset = hasInputs ? PRESETS.find((p) => p.key === c.presetKey) ?? PRESETS[0]! : null;
  const usedMetrics = METRIC_DEFS.filter((m) => r.metrics[m.key] !== undefined);

  const downloadHtml = () => {
    let css = '';
    for (const sheet of Array.from(document.styleSheets)) {
      try { css += Array.from(sheet.cssRules).map((rule) => rule.cssText).join('\n'); } catch { /* cross-origin font sheet */ }
    }
    const html = `<!doctype html><html lang="en" data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Experiment report ${r.id}</title><style>${css}\nbody{background:#fff}.no-print{display:none!important}</style></head><body><main class="main">${doc.current?.outerHTML ?? ''}</main></body></html>`;
    download(`report_${safeName(r.label)}_${r.id.slice(0, 8)}.html`, html, 'text/html;charset=utf-8');
  };

  return (
    <div className="results" style={{ maxWidth: 980 }}>
      <div className="actions no-print">
        <button className="btn" onClick={back}>Back to Experiments</button>
        <button className="btn primary" onClick={() => window.print()}>Print or save as PDF</button>
        <button className="btn" onClick={downloadHtml}>Download HTML report</button>
        <button className="btn" onClick={() => exportRunMetrics(r)}>Metrics CSV</button>
        <button className="btn" onClick={() => exportRunConfig(r)}>Configuration JSON</button>
      </div>

      <article className="report" ref={doc}>
        <header className="report-head">
          <p className="muted">SHBEV Energy Lab · experiment report</p>
          <h1>{r.label}</h1>
          <dl className="kv">
            <dt>Run ID</dt><dd>{r.id}</dd>
            <dt>Type</dt><dd>{KIND_LABEL[r.kind]}</dd>
            <dt>Status</dt><dd>{r.status}{r.validation ? `; validation ${r.validation.status}` : ''}</dd>
            <dt>Executed</dt><dd>{new Date(r.startedAt).toISOString()} → {r.finishedAt ? new Date(r.finishedAt).toISOString() : '—'}</dd>
            <dt>Model version</dt><dd>{r.modelVersionId} (browser Web Worker, deterministic TypeScript engine)</dd>
            <dt>Resolution / horizon</dt><dd>{r.timeResolution}; {r.horizonS != null ? fmtDuration(r.horizonS) : '—'}</dd>
            <dt>Random seed</dt><dd>{r.seed ?? 'not applicable (deterministic)'}</dd>
            <dt>Input hash</dt><dd style={{ fontSize: 12 }}>{r.inputHash}</dd>
            <dt>Stored in</dt><dd>{r.database === 'saved' ? 'Supabase database and this browser' : 'this browser only'}</dd>
          </dl>
          <p className="prose" style={{ fontSize: 14 }}>
            Source paper: {PAPER_CITATION}. All result values in this report are <b>simulated</b>. They are not measurements from a physical vehicle,
            and nothing here constitutes experimental validation.
          </p>
        </header>

        <section>
          <h2>1. Input data and versions</h2>
          <table className="data"><thead><tr><th>Dataset</th><th>Class</th><th>Version (SHA-256)</th><th style={{ textAlign: 'left' }}>Publisher / licence</th></tr></thead>
            <tbody>{Object.entries(r.datasetVersions).map(([id, v]) => {
              const m = datasets?.find((d) => d.id === id);
              if (id === 'data_access_pipeline') return <tr key={id}><td>Data-access pipeline</td><td>software</td><td>{v}</td><td className="sub" style={{ textAlign: 'left' }}>query, paging and parsing code version</td></tr>;
              return <tr key={id}><td>{m?.name ?? id}</td><td>{m ? CLASS_TEXT[m.provenance] : '—'}</td><td style={{ fontSize: 11 }}>{v ?? 'deterministic generator'}</td>
                <td className="sub" style={{ textAlign: 'left', whiteSpace: 'normal' }}>{m ? `${m.publisher}; ${m.license ?? ''}` : ''}</td></tr>;
            })}</tbody>
          </table>
        </section>

        {hasInputs && preset && (
          <section>
            <h2>2. Configuration</h2>
            <p className="sub">Baseline: {preset.name}. Strategy: {c.inputs.ems.strategy.replace(/_/g, ' ')}; PV {c.inputs.ems.pvEnabled ? 'connected' : 'disconnected'}.
              {'cycleKey' in c && ` Drive cycle: ${c.cycleKey}${c.kind === 'trip' && (c.repetitions ?? 1) > 1 ? ` × ${c.repetitions}` : ''}.`}
              {(c.kind === 'duty' || c.kind === 'weather_year') && ` Weather: ${c.duty.weatherDatasetId}; schedule: ${c.duty.scheduleDatasetId}; start ${c.duty.startDate}, ${c.duty.days} d; irradiance × ${c.duty.irradianceScale}; temperature ${c.duty.temperatureOffsetC >= 0 ? '+' : ''}${c.duty.temperatureOffsetC} °C; parked PV charging ${c.duty.parkedPvCharging ? 'on' : 'off'}; refuel below ${Math.round(100 * c.duty.refuelBelowFraction)} %.`}
              {c.kind === 'monte_carlo' && ` Monte Carlo: ${c.n} samples, seed ${c.seed}, triangular distributions on ${c.specs.map((s) => s.path).join(', ')}.`}
            </p>
            {PARAMETER_GROUPS.map((g) => (
              <table key={g.key} className="data" style={{ marginBottom: 8 }}>
                <thead><tr><th>{g.label}</th><th>Value</th><th>Source</th></tr></thead>
                <tbody>{PARAMETER_DEFS.filter((d) => d.path.startsWith(g.prefix)).map((d) => {
                  const p = provenanceFor(preset, d.path);
                  return <tr key={d.path}><td>{d.label}</td><td>{+(getParam(c.inputs, d.path) * d.scale).toPrecision(6)} {d.displayUnit}</td>
                    <td className="sub" style={{ whiteSpace: 'normal' }}>{p.kind === 'paper' ? `paper: ${p.source}` : p.kind === 'standard' ? 'standard' : 'implementation assumption'}</td></tr>;
                })}</tbody>
              </table>
            ))}
          </section>
        )}
        {c.kind === 'forecast' && <section><h2>2. Configuration</h2><p>Day-ahead GHI forecast on {c.datasetId}, {c.startDate} + {c.days} days, chronological 60/20/20 split.</p></section>}

        <section>
          <h2>3. Model</h2>
          <table className="data"><tbody>{EQUATIONS.map((e) => (
            <tr key={e.ref}><td style={{ width: 150 }}>{e.ref} — {e.title}<div className="sub">{e.source === 'paper' ? 'from the paper' : e.source === 'standard' ? 'standard method' : 'extension'}</div></td>
              <td style={{ textAlign: 'left', whiteSpace: 'normal' }}><div className="eq">{e.expression}</div></td></tr>
          ))}</tbody></table>
        </section>

        <section>
          <h2>4. Results <span className="label-sim">simulated</span></h2>
          {r.kind === 'monte_carlo' || r.kind === 'weather_year' ? <p className="sub">Values are medians across samples or days; the full distribution is in the series export.</p> : null}
          {r.kind === 'sensitivity' ? <p className="sub">Values are the baseline run; parameter-range outputs are in the application.</p> : null}
          {usedMetrics.length === 0 ? <p className="muted">This run type stores its results as a series (export the series CSV).</p> : (
            <table className="data"><thead><tr><th>Metric</th><th>Value</th><th>Unit</th><th style={{ textAlign: 'left' }}>Definition / boundary</th></tr></thead>
              <tbody>{usedMetrics.map((m) => (
                <tr key={m.key}><td>{m.label}</td><td>{fmtMetric(m.key, r.metrics[m.key])}</td><td>{m.unit}</td>
                  <td className="sub" style={{ textAlign: 'left', whiteSpace: 'normal' }}>{m.formula} — {m.boundary}</td></tr>
              ))}</tbody>
            </table>
          )}
        </section>

        {r.ledger && (
          <section className="avoid-break">
            <h2>5. Energy flow</h2>
            <EnergyFlow ledger={r.ledger} title={r.label} />
          </section>
        )}

        {r.validation && (
          <section>
            <h2>6. Validation checks</h2>
            <p className="sub">Overall: {r.validation.status}. These are internal-consistency and physical-bound checks of the computed outputs. They are not a comparison with measured vehicle data.</p>
            <table className="data"><thead><tr><th>Check</th><th>Result</th><th>Discrepancy</th><th>Tolerance</th></tr></thead>
              <tbody>{r.validation.checks.map((ch) => (
                <tr key={ch.key}><td>{ch.label}</td><td>{ch.pass ? 'pass' : ch.severity === 'hard' ? 'FAIL' : 'flagged (advisory)'}</td>
                  <td>{Math.abs(ch.value) < 1e-3 && ch.value !== 0 ? ch.value.toExponential(2) : fmt(ch.value, 4)} {ch.unit}</td>
                  <td>{ch.tolerance === 0 ? '0' : ch.tolerance < 1e-3 ? ch.tolerance.toExponential(0) : fmt(ch.tolerance, 3)} {ch.unit}</td></tr>
              ))}</tbody>
            </table>
          </section>
        )}

        <section>
          <h2>7. Assumptions</h2>
          <ul className="prose" style={{ fontSize: 14 }}>{r.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
        </section>

        <section>
          <h2>8. Reproducing this run</h2>
          <ol className="prose" style={{ fontSize: 14 }}>
            <li>Use engine version <b>{r.modelVersionId}</b> and the dataset versions listed in section 1.</li>
            <li>Load the configuration JSON for run {r.id.slice(0, 8)} (Experiments → Export → Config JSON), or choose Reproduce in the run history.</li>
            <li>The SHA-256 hash of the canonical configuration, model version and dataset checksums must equal <code style={{ fontSize: 11 }}>{r.inputHash}</code>.</li>
            <li>The engine is deterministic{r.seed != null ? ` given seed ${r.seed}` : ''}; every stored metric must reproduce to within 1e-9 relative.</li>
          </ol>
          <p className="sub">Metric key reference: {Object.keys(r.metrics).filter((k) => METRIC_BY_KEY.has(k)).length} metrics stored with this run.</p>
        </section>

        <section>
          <h2>9. Limitations</h2>
          <ul className="prose" style={{ fontSize: 14 }}>
            <li>The paper’s AI layer (DRL, neural prediction, MPC) is not specified there and is not implemented. The rule-based speed threshold is the paper’s documented deterministic layer; DP and forecasting are labelled extensions.</li>
            <li>Most vehicle parameters are implementation assumptions (section 2).</li>
            <li>Fuel-cell efficiency is constant, the battery is an energy-bucket model, and thermal and safety systems are not modelled.</li>
            <li>Weather data are gridded satellite/reanalysis estimates; drive cycles are regulatory traces; duty schedules are synthetic.</li>
          </ul>
        </section>
      </article>
    </div>
  );
}
