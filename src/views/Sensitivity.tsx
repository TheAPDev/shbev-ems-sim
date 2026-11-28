import { useMemo, useState } from 'react';
import { Scatter } from '../components/charts';
import { Panel, RunBar, useRun } from '../components/common';
import { fmt, fmtMetric } from '../lib/format';
import { runAndRecord } from '../lib/runners';
import type { TaskResults } from '../lib/simTypes';
import { METRIC_BY_KEY, METRIC_DEFS } from '../model/metrics';
import { PARAMETER_DEFS, getParam, type ParamPath } from '../model/parameters';
import { histogram, spearman, summarize, type McSpec } from '../model/uncertainty';
import { useLab } from '../state';
import { CycleSelect } from './TripLab';

interface RangeRow { path: ParamPath; include: boolean; low: number; high: number; mode: number }

/** Default ranges: physically meaningful spans around typical values, stated in display units. */
const DEFAULT_SPANS: { path: ParamPath; low: (b: number) => number; high: (b: number) => number }[] = [
  { path: 'pv.irradianceWm2', low: () => 200, high: () => 1000 },
  { path: 'pv.ambientTempC', low: () => 10, high: () => 45 },
  { path: 'fuelCell.efficiency', low: () => 0.4, high: () => 0.6 },
  { path: 'pv.ratedPowerWp', low: (b) => b * 0.5, high: (b) => b * 1.5 },
  { path: 'battery.capacityKwh', low: (b) => b * 0.5, high: (b) => b * 1.5 },
  { path: 'vehicle.massKg', low: (b) => b * 0.8, high: (b) => b * 1.2 },
  { path: 'vehicle.auxiliaryPowerW', low: () => 0, high: (b) => Math.max(b * 2, 500) },
  { path: 'vehicle.drivetrainEfficiency', low: () => 0.8, high: () => 0.95 },
  { path: 'vehicle.dragCoefficient', low: (b) => b * 0.85, high: (b) => b * 1.15 },
  { path: 'ems.speedThresholdKmh', low: () => 20, high: () => 60 },
];

const OUTPUTS = ['h2_soc_corrected_kg', 'h2_consumed_kg', 'pv_used_kwh', 'solar_share_pct', 'energy_intensity_wh_km', 'efc', 'unmet_kwh', 'objective_J', 'cost_usd'];
const DAILY = ['pv_available_kwh', 'pv_used_kwh', 'pv_curtailed_kwh', 'h2_consumed_kg', 'solar_share_pct', 'soc_end', 'unmet_kwh', 'distance_km'];

function Histogram({ values, unit, digits }: { values: number[]; unit: string; digits: number }) {
  const bins = histogram(values, 24);
  const max = Math.max(1, ...bins.map((b) => b.count));
  const s = summarize(values);
  const W = 640, H = 170, L = 40, B = 30;
  const x = (v: number) => L + ((v - bins[0]!.lo) / (bins[bins.length - 1]!.hi - bins[0]!.lo || 1)) * (W - L - 10);
  if (!bins.length) return <p className="muted">No finite values.</p>;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" style={{ width: '100%', height: 'auto', maxWidth: 760 }} role="img"
      aria-label={`Distribution: median ${fmt(s.p50, digits)} ${unit}, 5th–95th percentile ${fmt(s.p5, digits)}–${fmt(s.p95, digits)} ${unit}`}>
      <rect x={x(s.p5)} y={8} width={Math.max(1, x(s.p95) - x(s.p5))} height={H - B - 8} fill="var(--c-battery)" fillOpacity={0.08} />
      {bins.map((b, i) => {
        const h = ((H - B - 10) * b.count) / max;
        return <rect key={i} x={x(b.lo) + 0.5} width={Math.max(1, x(b.hi) - x(b.lo) - 1)} y={H - B - h} height={h} fill="var(--c-load)" fillOpacity={0.75} />;
      })}
      <line x1={x(s.p50)} x2={x(s.p50)} y1={8} y2={H - B} stroke="var(--c-battery)" strokeWidth={1.5} />
      <line x1={L} x2={W - 10} y1={H - B} y2={H - B} stroke="var(--rule-strong)" />
      {[bins[0]!.lo, s.p5, s.p50, s.p95, bins[bins.length - 1]!.hi].map((v, i) => (
        <text key={i} x={x(v)} y={H - B + 14} textAnchor="middle">{fmt(v, digits)}</text>
      ))}
      <text x={(L + W) / 2} y={H - 2} textAnchor="middle">{unit} · shaded band = 5th–95th percentile, line = median</text>
      <text x={L - 6} y={14} textAnchor="end">{max}</text>
    </svg>
  );
}

function SummaryRow({ label, values, k }: { label: string; values: number[]; k: string }) {
  const s = summarize(values);
  return <tr><td>{label}</td><td>{s.n}</td>{[s.mean, s.sd, s.p5, s.p50, s.p95, s.min, s.max].map((v, i) => <td key={i}>{fmtMetric(k, v)}</td>)}</tr>;
}

export function Sensitivity() {
  const lab = useLab();
  const [rows, setRows] = useState<RangeRow[]>(() => DEFAULT_SPANS.map((d) => {
    const b = getParam(lab.inputs, d.path);
    return { path: d.path, include: true, low: d.low(b), high: d.high(b), mode: b };
  }));
  const [output, setOutput] = useState('h2_soc_corrected_kg');
  const oat = useRun<TaskResults['sensitivity']>();
  const mc = useRun<TaskResults['monte_carlo']>();
  const wy = useRun<TaskResults['weather_year']>();
  const [mcN, setMcN] = useState(300);
  const [seed, setSeed] = useState(20261013);
  const [mcOut, setMcOut] = useState('h2_soc_corrected_kg');
  const [dailyKey, setDailyKey] = useState('pv_used_kwh');

  const resetRanges = () => setRows(DEFAULT_SPANS.map((d) => {
    const b = getParam(lab.inputs, d.path);
    return { path: d.path, include: true, low: d.low(b), high: d.high(b), mode: b };
  }));
  const included = rows.filter((r) => r.include);
  const rangeErrors = included.map((r) => {
    const d = PARAMETER_DEFS.find((x) => x.path === r.path)!;
    if (!(r.high > r.low)) return `${d.label}: high must exceed low`;
    if (r.low < d.min || r.high > d.max) return `${d.label}: range must stay within ${d.min * d.scale}–${d.max * d.scale} ${d.displayUnit}`;
    if (!(r.mode >= r.low && r.mode <= r.high)) return `${d.label}: most likely value must lie within [low, high]`;
    return null;
  }).filter(Boolean) as string[];

  const runOat = () => oat.start('One-at-a-time sensitivity…', (p) => runAndRecord({
    kind: 'sensitivity', presetKey: lab.preset.key, inputs: lab.inputs, cycleKey: lab.cycleKey,
    specs: included.map((r) => ({ path: r.path, low: r.low, high: r.high })),
  }, p));

  const runMc = () => mc.start(`Monte Carlo, ${mcN} samples…`, (p) => runAndRecord({
    kind: 'monte_carlo', presetKey: lab.preset.key, inputs: lab.inputs, cycleKey: lab.cycleKey, n: mcN, seed,
    specs: included.map<McSpec>((r) => ({ path: r.path, dist: { kind: 'triangular', low: r.low, mode: r.mode, high: r.high } })),
  }, p));

  const runWy = () => wy.start('Simulating all 366 observed days…', (p) => runAndRecord({
    kind: 'weather_year', presetKey: lab.preset.key, inputs: lab.inputs, duty: lab.duty,
  }, p));

  const tornado = useMemo(() => {
    const v = oat.last?.value;
    if (!v) return null;
    const b = v.base[output] ?? NaN;
    return {
      base: b,
      rows: v.rows.map((r) => ({ ...r, lo: r.outLow[output] ?? NaN, hi: r.outHigh[output] ?? NaN }))
        .sort((a, c) => Math.abs(c.hi - c.lo) - Math.abs(a.hi - a.lo)),
    };
  }, [oat.last, output]);

  const mcRes = mc.last?.value;
  const wyRes = wy.last?.value;
  const metricOpts = METRIC_DEFS.filter((m) => OUTPUTS.includes(m.key));

  return (
    <div className="results" style={{ maxWidth: 1180 }}>
      <Panel title="Inputs and ranges" aside="ranges apply to both the one-at-a-time and Monte Carlo analyses">
        <div className="two">
          <CycleSelect />
          <div className="field">
            <label htmlFor="sens-out">Output to analyse</label>
            <select id="sens-out" value={output} onChange={(e) => setOutput(e.target.value)}>
              {metricOpts.map((m) => <option key={m.key} value={m.key}>{m.label} ({m.unit})</option>)}
            </select>
          </div>
        </div>
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table className="data">
            <thead><tr><th>Parameter</th><th>Include</th><th>Baseline</th><th>Low</th><th>Most likely (MC)</th><th>High</th></tr></thead>
            <tbody>{rows.map((r, i) => {
              const d = PARAMETER_DEFS.find((x) => x.path === r.path)!;
              const set = (patch: Partial<RangeRow>) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
              const num = (v: number, k: 'low' | 'high' | 'mode') => (
                <input type="number" value={+(v * d.scale).toPrecision(6)} step="any" aria-label={`${d.label} ${k}`} style={{ width: 92, textAlign: 'right' }}
                  onChange={(e) => set({ [k]: Number(e.target.value) / d.scale })} />
              );
              return (
                <tr key={r.path}>
                  <td>{d.label} <span className="sub">{d.displayUnit}</span></td>
                  <td><input type="checkbox" checked={r.include} onChange={(e) => set({ include: e.target.checked })} aria-label={`Include ${d.label}`} /></td>
                  <td>{fmt(getParam(lab.inputs, r.path) * d.scale, 3)}</td>
                  <td>{num(r.low, 'low')}</td><td>{num(r.mode, 'mode')}</td><td>{num(r.high, 'high')}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
        <div className="actions" style={{ marginTop: 8 }}>
          <button className="btn small" onClick={resetRanges}>Reset ranges to the current baseline</button>
          {rangeErrors.map((e) => <span key={e} className="banner err">{e}</span>)}
        </div>
        <p className="note">The default spans are engineering judgement for exploration (for example η_FC 40–60 %, irradiance 200–1000 W/m²). None is derived from measured variability of this vehicle.</p>
      </Panel>

      <Panel title="One-at-a-time sensitivity" aside="local, around the current baseline; interactions are not captured">
        <RunBar phase={oat.phase} onRun={runOat} label="Run sensitivity" disabled={!included.length || rangeErrors.length > 0 || lab.issues.length > 0} />
        {tornado && (
          <div style={{ marginTop: 12 }}>
            <svg viewBox={`0 0 720 ${tornado.rows.length * 30 + 40}`} className="chart" style={{ width: '100%', height: 'auto' }} role="img" aria-label="Tornado chart">
              {(() => {
                const vals = tornado.rows.flatMap((r) => [r.lo, r.hi, tornado.base]).filter(Number.isFinite);
                const lo = Math.min(...vals), hi = Math.max(...vals);
                const x = (v: number) => 230 + ((v - lo) / (hi - lo || 1)) * 380;
                return (
                  <>
                    <line x1={x(tornado.base)} x2={x(tornado.base)} y1={10} y2={tornado.rows.length * 30 + 14} stroke="var(--ink)" />
                    <text x={x(tornado.base)} y={tornado.rows.length * 30 + 30} textAnchor="middle">baseline {fmtMetric(output, tornado.base)} {METRIC_BY_KEY.get(output)?.unit}</text>
                    {tornado.rows.map((r, i) => {
                      const d = PARAMETER_DEFS.find((p) => p.path === r.path)!;
                      const y = 14 + i * 30;
                      return (
                        <g key={r.path}>
                          <text x={222} y={y + 11} textAnchor="end" style={{ fill: 'var(--ink-2)' }}>{d.label}</text>
                          <rect x={Math.min(x(tornado.base), x(r.lo))} y={y} height={9} width={Math.abs(x(r.lo) - x(tornado.base))} fill="var(--c-hydrogen)" />
                          <rect x={Math.min(x(tornado.base), x(r.hi))} y={y + 10} height={9} width={Math.abs(x(r.hi) - x(tornado.base))} fill="var(--c-solar)" />
                          <text x={616} y={y + 8} style={{ fontSize: 10.5 }}>low {fmt(r.low * d.scale, 3)} → {fmtMetric(output, r.lo)}</text>
                          <text x={616} y={y + 19} style={{ fontSize: 10.5 }}>high {fmt(r.high * d.scale, 3)} → {fmtMetric(output, r.hi)}</text>
                        </g>
                      );
                    })}
                  </>
                );
              })()}
            </svg>
            <p className="note">Teal: output with the parameter at its low value; ochre: at its high value. Sorted by the width of the output range. Each bar is one full simulation of the selected cycle.</p>
          </div>
        )}
      </Panel>

      <Panel title="Monte Carlo over assumed distributions" aside={<span className="tag experimental">sensitivity to assumptions, not empirical uncertainty</span>}>
        <div className="actions">
          <label className="muted" htmlFor="mc-n">Samples</label>
          <input id="mc-n" type="number" min={10} max={2000} step={10} value={mcN} onChange={(e) => setMcN(Math.round(Number(e.target.value)))} style={{ width: 90 }} />
          <label className="muted" htmlFor="mc-seed">Random seed</label>
          <input id="mc-seed" type="number" value={seed} onChange={(e) => setSeed(Math.round(Number(e.target.value)) >>> 0)} style={{ width: 120 }} />
          <label className="muted" htmlFor="mc-out">Output</label>
          <select id="mc-out" value={mcOut} onChange={(e) => setMcOut(e.target.value)}>
            {metricOpts.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
          </select>
        </div>
        <p className="note">Each included parameter is drawn independently from a triangular distribution (low, most likely, high) using the seeded mulberry32 generator. The same seed reproduces the same samples.</p>
        <RunBar phase={mc.phase} onRun={runMc} label="Run Monte Carlo" disabled={!included.length || rangeErrors.length > 0 || lab.issues.length > 0 || !(mcN >= 10 && mcN <= 2000)} />
        {mcRes && (() => {
          const vals = mcRes.samples.map((s) => s.outputs[mcOut] ?? NaN);
          const def = METRIC_BY_KEY.get(mcOut)!;
          return (
            <div style={{ marginTop: 12 }}>
              <Histogram values={vals} unit={def.unit} digits={def.digits} />
              <div className="table-wrap"><table className="data">
                <thead><tr><th>Output</th><th>n</th><th>mean</th><th>sd</th><th>P5</th><th>P50</th><th>P95</th><th>min</th><th>max</th></tr></thead>
                <tbody>{OUTPUTS.map((k) => <SummaryRow key={k} k={k} label={METRIC_BY_KEY.get(k)!.label} values={mcRes.samples.map((s) => s.outputs[k] ?? NaN)} />)}</tbody>
              </table></div>
              <table className="data" style={{ marginTop: 10 }}>
                <thead><tr><th>Input</th><th>Spearman ρ with {def.label}</th></tr></thead>
                <tbody>{included.map((r) => (
                  <tr key={r.path}><td>{PARAMETER_DEFS.find((d) => d.path === r.path)!.label}</td>
                    <td>{fmt(spearman(mcRes.samples.map((s) => s.inputs[r.path] ?? NaN), vals), 3)}</td></tr>
                ))}</tbody>
              </table>
              <p className="note">Seed {mcRes.seed}; {mcRes.samples.length} successful samples{mcRes.failures ? `, ${mcRes.failures} rejected because a drawn combination violated a cross-parameter constraint` : ''}. Percentiles describe the spread implied by the assumed ranges only.</p>
            </div>
          );
        })()}
      </Panel>

      <Panel title="Empirical weather variability" aside={<span className="label-obs">driven by observed 2024 weather</span>}>
        <p className="note" style={{ marginTop: 0 }}>
          Simulates every day of 2024 at the duty-lab site ({lab.duty.weatherDatasetId}) with that day's scheduled trips ({lab.duty.scheduleDatasetId}, synthetic), each day starting
          from the same initial state. The spread is the observed day-to-day weather variability, which is real data, combined with a synthetic schedule. It is not parameter uncertainty.
        </p>
        <RunBar phase={wy.phase} onRun={runWy} label="Simulate all observed days" disabled={lab.issues.length > 0} />
        {wyRes && (() => {
          const def = METRIC_BY_KEY.get(dailyKey)!;
          const vals = wyRes.map((d) => d.metrics[dailyKey] ?? NaN);
          return (
            <div style={{ marginTop: 12 }}>
              <div className="actions" style={{ marginBottom: 8 }}>
                <label className="muted" htmlFor="wy-k">Daily output</label>
                <select id="wy-k" value={dailyKey} onChange={(e) => setDailyKey(e.target.value)}>
                  {DAILY.map((k) => <option key={k} value={k}>{METRIC_BY_KEY.get(k)!.label}</option>)}
                </select>
              </div>
              <Histogram values={vals} unit={`${def.unit} per day`} digits={def.digits} />
              <Scatter ariaLabel="Daily irradiation versus selected output" xLabel="Daily irradiation (kWh/m², observed)" yLabel={`${def.label} (${def.unit})`} xDigits={2} yDigits={def.digits}
                points={wyRes.map((d) => ({ x: d.dailyGhiKwhM2, y: d.metrics[dailyKey] ?? NaN, label: `${d.date} (${d.trips} trips)` }))} />
              <div className="table-wrap"><table className="data">
                <thead><tr><th>Daily output (366 days)</th><th>n</th><th>mean</th><th>sd</th><th>P5</th><th>P50</th><th>P95</th><th>min</th><th>max</th></tr></thead>
                <tbody>{DAILY.map((k) => <SummaryRow key={k} k={k} label={METRIC_BY_KEY.get(k)!.label} values={wyRes.map((d) => d.metrics[k] ?? NaN)} />)}</tbody>
              </table></div>
            </div>
          );
        })()}
      </Panel>
    </div>
  );
}
