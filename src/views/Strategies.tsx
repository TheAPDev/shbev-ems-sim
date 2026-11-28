import { useState } from 'react';
import { HBars, Legend, Scatter, TimeChart } from '../components/charts';
import { EmptyState, Panel, RunBar, useRun } from '../components/common';
import { ParamPanel } from '../components/ParamPanel';
import { delta, fmt, fmtMetric } from '../lib/format';
import { runAndRecord } from '../lib/runners';
import type { TaskResults } from '../lib/simTypes';
import { linspace } from '../model/experiments';
import { METRIC_BY_KEY, METRIC_DEFS } from '../model/metrics';
import { PARAMETER_DEFS, getParam, type ParamPath } from '../model/parameters';
import { useLab } from '../state';
import { CycleSelect } from './TripLab';

const COMPARE_KEYS = ['h2_consumed_kg', 'h2_soc_corrected_kg', 'soc_end', 'pv_used_kwh', 'solar_share_pct', 'efc', 'fc_on_s', 'fc_starts', 'unmet_kwh', 'cost_usd', 'objective_J'];

interface CompareValue {
  rows: TaskResults['compare'];
  dp: TaskResults['dp']['dp'];
}

export function Strategies() {
  const lab = useLab();
  const cmp = useRun<CompareValue>();
  const sw = useRun<TaskResults['sweep']>();
  const [grid, setGrid] = useState({ socGridPoints: 121, fcLevels: 21 });
  const [hover, setHover] = useState<number | null>(null);
  const [sweepPath, setSweepPath] = useState<ParamPath>('ems.speedThresholdKmh');
  const def = PARAMETER_DEFS.find((d) => d.path === sweepPath)!;
  const [range, setRange] = useState({ lo: 0, hi: 120, n: 13 });
  const [axes, setAxes] = useState({ x: 'h2_soc_corrected_kg', y: 'efc' });

  const runCompare = () => cmp.start('Running four strategies and the DP optimum…', () => runAndRecord<CompareValue>(
    { kind: 'dp_benchmark', presetKey: lab.preset.key, inputs: lab.inputs, cycleKey: lab.cycleKey, dp: grid }));

  const runSweep = () => sw.start(`Sweeping ${def.label}…`, () => runAndRecord<TaskResults['sweep']>({
    kind: 'sweep', presetKey: lab.preset.key, inputs: lab.inputs, cycleKey: lab.cycleKey, path: sweepPath, pareto: axes,
    values: linspace(range.lo / def.scale, range.hi / def.scale, Math.max(2, Math.min(41, Math.round(range.n)))),
  }));

  const c = cmp.last?.value;
  const rows = c ? [...c.rows, { key: 'dp', label: 'Optimised (DP, experimental)', note: 'Offline optimum of J for this known cycle; ignores the fuel-cell ramp limit.', metrics: c.dp.result.metrics }] : [];
  const base = rows[0]?.metrics;
  const best = (k: string) => {
    const vals = rows.filter((r) => (r.metrics.unmet_kwh ?? 0) < 1e-9).map((r) => r.metrics[k]).filter((v): v is number => v != null);
    return METRIC_BY_KEY.get(k)?.lowerIsBetter ? Math.min(...vals) : undefined;
  };
  const sweep = sw.last?.value;
  const lowerMetrics = METRIC_DEFS.filter((m) => m.lowerIsBetter && !m.key.startsWith('fcst'));

  return (
    <div className="workspace">
      <ParamPanel extra={<CycleSelect />} />
      <div className="results">
        <Panel title="Strategy comparison and optimised dispatch" aside="same vehicle, cycle and weather for every row">
          <p className="note" style={{ marginTop: 0 }}>
            The paper's AI-EMS (DRL with MPC) is not specified closely enough to implement. This page compares the paper's documented speed-threshold rule against two
            engineering baselines and an <span className="tag experimental">experimental</span> dynamic-programming optimum of the paper's own objective J = αE + βH + γC + δD,
            using the weights in the configuration panel.
          </p>
          <div className="actions" style={{ marginTop: 10 }}>
            <label className="muted" htmlFor="dp-g">SOC grid points</label>
            <input id="dp-g" type="number" min={21} max={401} step={10} value={grid.socGridPoints} style={{ width: 80 }} className="btn small"
              onChange={(e) => setGrid((g) => ({ ...g, socGridPoints: Math.max(21, Math.min(401, Number(e.target.value))) }))} />
            <label className="muted" htmlFor="dp-l">Fuel-cell power levels</label>
            <input id="dp-l" type="number" min={3} max={61} step={2} value={grid.fcLevels} style={{ width: 70 }} className="btn small"
              onChange={(e) => setGrid((g) => ({ ...g, fcLevels: Math.max(3, Math.min(61, Number(e.target.value))) }))} />
          </div>
        </Panel>
        <RunBar phase={cmp.phase} onRun={runCompare} disabled={lab.issues.length > 0} label="Compare strategies" />
        {!c ? (
          <EmptyState title="No comparison yet">Run the comparison to simulate every strategy on the selected drive cycle and solve the DP benchmark.</EmptyState>
        ) : (
          <>
            <Panel title="Results by strategy" aside="Δ relative to the paper's rule; bold = best among rows that met demand">
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr><th>Metric</th>{rows.map((r) => <th key={r.key} title={r.note}>{r.label}</th>)}</tr>
                  </thead>
                  <tbody>
                    {COMPARE_KEYS.map((k) => {
                      const d = METRIC_BY_KEY.get(k)!;
                      const b = best(k);
                      return (
                        <tr key={k}>
                          <td title={`${d.formula} — ${d.boundary}`}>{d.label} <span className="sub">{d.unit}</span></td>
                          {rows.map((r, i) => {
                            const v = r.metrics[k];
                            const dd = i === 0 ? null : delta(base?.[k], v);
                            const cls = dd?.abs != null && d.lowerIsBetter != null && Math.abs(dd.abs) > 1e-12
                              ? ((dd.abs < 0) === d.lowerIsBetter ? 'better' : 'worse') : '';
                            return (
                              <td key={r.key} className={`${cls}${b != null && v === b ? ' best' : ''}`}>
                                {fmtMetric(k, v)}
                                {dd?.pct != null && <div className="sub">{dd.pct > 0 ? '+' : ''}{fmt(dd.pct, 1)} %</div>}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="note">
                Compare hydrogen use on the SOC-corrected row. Raw J rewards strategies that end with a depleted battery because the
                implementation values battery depletion only at grid-electricity prices. The DP row is charge-sustaining by construction, so its J is not
                directly comparable to depleting runs. It is also non-causal (it knows the whole future speed trace) and has no start-up cost, which explains its
                high start count. Treat it as a benchmark bound, not a controller.
              </p>
            </Panel>
            <Panel title="Objective, constraints and feasibility" aside={<span className="tag experimental">DP is an extension, not the paper's method</span>}>
              <dl className="kv">
                <dt>Objective (paper Eq. 4)</dt>
                <dd>J = {lab.inputs.cost.alpha}·E + {lab.inputs.cost.beta}·H + {lab.inputs.cost.gamma}·C + {lab.inputs.cost.delta}·D, with E [kWh], H [kg], C [USD], D [equivalent full cycles]</dd>
                <dt>Constraints</dt>
                <dd>
                  Eq. 1 power balance at every second; SOC ∈ [{Math.round(100 * lab.inputs.battery.socMin)} %, {Math.round(100 * lab.inputs.battery.socMax)} %];
                  battery power ≤ {fmt(lab.inputs.battery.maxDischargeW / 1000, 1)} kW out / {fmt(lab.inputs.battery.maxChargeW / 1000, 1)} kW in;
                  fuel cell 0 or [{fmt(lab.inputs.fuelCell.minPowerW / 1000, 1)}, {fmt(lab.inputs.fuelCell.ratedPowerW / 1000, 1)}] kW;
                  DP only: final SOC ≥ initial SOC (soft, penalty {c.dp.options.terminalPenaltyPerKwh}/kWh) and unmet demand penalised at {c.dp.options.unmetPenaltyPerKwh}/kWh.
                </dd>
                <dt>DP objective</dt>
                <dd>Predicted on the grid {fmt(c.dp.predictedCost, 4)}; re-simulated J {fmt(c.dp.result.metrics.objective_J, 4)}. The difference is SOC-grid interpolation error.</dd>
                <dt>Feasible strategies</dt>
                <dd>{rows.map((r) => `${r.label}: ${(r.metrics.unmet_kwh ?? 0) < 1e-9 ? 'meets demand' : `infeasible, ${fmt(r.metrics.unmet_kwh, 4)} kWh unmet`}`).join('; ')}.</dd>
              </dl>
              <p className="note">The optimum is optimal only for this cycle, these weights and this simplified model. It is not evidence of the best real-world design or controller.</p>
            </Panel>
            <Panel title="SOC-corrected hydrogen" aside="kg — lower is better">
              <HBars ariaLabel="SOC-corrected hydrogen by strategy" unit="kg" digits={4}
                rows={rows.map((r) => ({ label: r.label, value: r.metrics.h2_soc_corrected_kg ?? null, color: r.key === 'dp' ? 'var(--c-hydrogen)' : 'var(--c-load)' }))} />
            </Panel>
            <Panel title="Optimised fuel-cell command (DP)" aside={`${c.dp.evaluations.toLocaleString()} stage evaluations · grid ${c.dp.options.socGridPoints} × ${c.dp.options.fcLevels + 1}`}>
              <Legend items={[{ label: 'Fuel-cell command', color: 'var(--c-hydrogen)' }, { label: 'SOC', color: 'var(--c-battery)' }]} />
              <TimeChart x={Float64Array.from(c.dp.schedule, (_, i) => i)} hover={hover} onHover={setHover} xFormat={(s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`}
                yLabel="kW" ariaLabel="DP fuel-cell command" height={170}
                series={[{ key: 'fc', label: 'FC command', color: 'var(--c-hydrogen)', values: Array.from(c.dp.schedule, (v) => v / 1000), kind: 'step', unit: 'kW' }]} />
              <TimeChart x={Float64Array.from(c.dp.schedule, (_, i) => i)} hover={hover} onHover={setHover} xFormat={(s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`}
                yLabel="SOC %" ariaLabel="DP state of charge" height={130}
                yDomain={[100 * lab.inputs.battery.socMin, 100 * lab.inputs.battery.socMax]}
                series={[{ key: 'soc', label: 'SOC', color: 'var(--c-battery)', values: Array.from(c.dp.result.series.soc, (v) => 100 * v), unit: '%' }]} />
            </Panel>
          </>
        )}

        <Panel title="Trade-off explorer" aside="one parameter varied, everything else held fixed">
          <div className="actions" style={{ alignItems: 'end' }}>
            <div className="field" style={{ minWidth: 240 }}>
              <label htmlFor="sw-p">Parameter</label>
              <select id="sw-p" value={sweepPath} onChange={(e) => {
                const p = e.target.value as ParamPath; const d2 = PARAMETER_DEFS.find((x) => x.path === p)!;
                const cur = getParam(lab.inputs, p) * d2.scale;
                setSweepPath(p);
                setRange({ lo: +(Math.max(d2.min * d2.scale, cur * 0.5)).toPrecision(4), hi: +(Math.min(d2.max * d2.scale, cur * 1.5 || d2.max * d2.scale)).toPrecision(4), n: 11 });
              }}>
                {PARAMETER_DEFS.filter((d) => !d.path.startsWith('cost.')).map((d) => <option key={d.path} value={d.path}>{d.label}</option>)}
              </select>
            </div>
            <div className="field"><label htmlFor="sw-lo">From ({def.displayUnit})</label><input id="sw-lo" type="number" value={range.lo} onChange={(e) => setRange((r) => ({ ...r, lo: Number(e.target.value) }))} style={{ width: 100 }} /></div>
            <div className="field"><label htmlFor="sw-hi">To ({def.displayUnit})</label><input id="sw-hi" type="number" value={range.hi} onChange={(e) => setRange((r) => ({ ...r, hi: Number(e.target.value) }))} style={{ width: 100 }} /></div>
            <div className="field"><label htmlFor="sw-n">Points</label><input id="sw-n" type="number" min={2} max={41} value={range.n} onChange={(e) => setRange((r) => ({ ...r, n: Number(e.target.value) }))} style={{ width: 70 }} /></div>
            <div className="field"><label htmlFor="sw-x">x (minimise)</label>
              <select id="sw-x" value={axes.x} onChange={(e) => setAxes((a) => ({ ...a, x: e.target.value }))}>{lowerMetrics.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</select></div>
            <div className="field"><label htmlFor="sw-y">y (minimise)</label>
              <select id="sw-y" value={axes.y} onChange={(e) => setAxes((a) => ({ ...a, y: e.target.value }))}>{lowerMetrics.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</select></div>
          </div>
          {(range.lo < def.min * def.scale || range.hi > def.max * def.scale) && <div className="banner err" style={{ marginTop: 10 }}>Range must stay within {def.min * def.scale}–{def.max * def.scale} {def.displayUnit}.</div>}
        </Panel>
        <RunBar phase={sw.phase} onRun={runSweep} label="Run sweep"
          disabled={lab.issues.length > 0 || range.lo < def.min * def.scale || range.hi > def.max * def.scale || !(range.hi > range.lo)} />
        {sweep && (
          <>
            <Panel title={`${METRIC_BY_KEY.get(axes.x)!.label} vs ${METRIC_BY_KEY.get(axes.y)!.label}`} aside={`each point is one simulation; labels give ${def.label}`}>
              <Scatter ariaLabel="Pareto scatter of sweep results" xLabel={`${METRIC_BY_KEY.get(axes.x)!.label} (${METRIC_BY_KEY.get(axes.x)!.unit})`}
                yLabel={`${METRIC_BY_KEY.get(axes.y)!.label} (${METRIC_BY_KEY.get(axes.y)!.unit})`} xDigits={4} yDigits={4}
                points={sweep.map((r) => ({ x: r.metrics[axes.x] ?? NaN, y: r.metrics[axes.y] ?? NaN, highlight: r.pareto, label: `${def.label} = ${fmt(r.value * def.scale, 2)} ${def.displayUnit}` }))} />
            </Panel>
            <Panel title="Sweep table">
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th>{def.label} ({def.displayUnit})</th>{COMPARE_KEYS.map((k) => <th key={k}>{METRIC_BY_KEY.get(k)!.label}<div className="sub">{METRIC_BY_KEY.get(k)!.unit}</div></th>)}<th>Pareto</th></tr></thead>
                  <tbody>{sweep.map((r) => (
                    <tr key={r.value}><td>{fmt(r.value * def.scale, 3)}</td>{COMPARE_KEYS.map((k) => <td key={k}>{fmtMetric(k, r.metrics[k])}</td>)}<td>{r.pareto ? 'yes' : ''}</td></tr>
                  ))}</tbody>
                </table>
              </div>
            </Panel>
          </>
        )}
      </div>
    </div>
  );
}
