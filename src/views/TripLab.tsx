import { useState } from 'react';
import { EnergyFlow } from '../components/EnergyFlow';
import { Legend, TimeChart } from '../components/charts';
import { EmptyState, KeyFigures, MetricTable, Panel, RunBar, useRun } from '../components/common';
import { ParamPanel } from '../components/ParamPanel';
import { SaveScenario } from '../components/SaveScenario';
import { ValidationTable } from '../components/ValidationTable';
import { BUNDLED_CYCLES, fetchCycle } from '../lib/data';
import { fmt, fmtDuration } from '../lib/format';
import type { RunConfig } from '../lib/persistence';
import { runAndRecord, type TripValue } from '../lib/runners';
import { runTask } from '../lib/simClient';
import { useLab } from '../state';

export const mmss = (s: number) => (s >= 3600
  ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(Math.round(s % 60)).padStart(2, '0')}`
  : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`);

export function CycleSelect({ withHorizon = false }: { withHorizon?: boolean }) {
  const { cycleKey, setCycleKey, repetitions, setRepetitions } = useLab();
  const c = BUNDLED_CYCLES.find((x) => x.key === cycleKey);
  const horizon = c ? (c.speedKmh.length - 1) * repetitions : 0;
  return (
    <>
      <div className="field">
        <label htmlFor="cycle">Drive cycle <span className="tag reference_standard">regulatory standard</span></label>
        <select id="cycle" value={cycleKey} onChange={(e) => setCycleKey(e.target.value)}>
          {BUNDLED_CYCLES.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}
        </select>
      </div>
      {withHorizon && (
        <div className="field">
          <div className="param-row">
            <label className="param-label" htmlFor="reps"><span className="t">Repetitions (horizon)</span></label>
            <div className={`param-input${repetitions < 1 || repetitions > 50 ? ' invalid' : ''}`}>
              <input id="reps" type="number" min={1} max={50} step={1} value={repetitions}
                onChange={(e) => setRepetitions(Math.max(1, Math.min(50, Math.round(Number(e.target.value) || 1))))} />
              <span className="u">×</span>
            </div>
          </div>
          <p className="note" style={{ margin: 0 }}>Horizon {fmtDuration(horizon)} at the cycle's native 1 s resolution. State (SOC, H₂) carries across repetitions.</p>
        </div>
      )}
    </>
  );
}

export function TripLab({ onOpenRuns }: { onOpenRuns: () => void }) {
  const lab = useLab();
  const { phase, last, start } = useRun<TripValue>();
  const [hover, setHover] = useState<number | null>(null);
  const [range, setRange] = useState<{ status: 'idle' | 'loading' | 'done' | 'error'; text?: string }>({ status: 'idle' });

  const config: RunConfig = { kind: 'trip', presetKey: lab.preset.key, inputs: lab.inputs, cycleKey: lab.cycleKey, repetitions: lab.repetitions };
  const run = () => start('Simulating at 1 s resolution…', async () => {
    const rec = await runAndRecord<TripValue>(config);
    lab.setCurrentTrip({ record: rec.record, result: rec.value });
    return rec;
  });

  const runRange = async () => {
    setRange({ status: 'loading' });
    try {
      const { cycle } = await fetchCycle(lab.cycleKey);
      const { result } = await runTask({ task: 'range', inputs: lab.inputs, cycle });
      setRange({ status: 'done', text: result.exhausted
        ? `${fmt(result.rangeKm, 0)} km over ${result.repetitions} repetitions, using ${fmt(result.hydrogenUsedKg, 3)} kg H₂, before onboard energy ran out.`
        : `Not exhausted after ${fmt(result.rangeKm, 0)} km (${result.repetitions} repetitions): PV at the trip irradiance keeps topping up the battery. Set irradiance to 0 for a conservative range.` });
    } catch (e) {
      setRange({ status: 'error', text: e instanceof Error ? e.message : String(e) });
    }
  };

  const r = last?.value;
  const kw = (a: Float64Array) => Array.from(a, (v) => v / 1000);

  return (
    <div className="workspace">
      <ParamPanel extra={<CycleSelect withHorizon />} />
      <div className="results">
        <RunBar phase={phase} onRun={run} disabled={lab.issues.length > 0} label="Run trip simulation" onOpenRuns={onOpenRuns}>
          {lab.issues.length > 0 && <span className="banner err">Fix {lab.issues.length} invalid input{lab.issues.length > 1 ? 's' : ''} first.</span>}
        </RunBar>
        {!r || !last ? (
          <EmptyState title="No trip simulated yet">
            Choose a baseline vehicle, drive cycle and horizon, adjust any parameter, then run. The run is computed in a background worker,
            validated against physical identities, recorded with its configuration and model version, and can be reproduced from Experiments.
          </EmptyState>
        ) : (
          <>
            <section className="panel">
              <div className="panel-head">
                <h2>Outcome <span className="label-sim">simulated</span></h2>
                <span className="aside">{last.record.timeResolution} resolution · horizon {fmtDuration(last.record.horizonS ?? 0)} · irradiance {lab.inputs.pv.irradianceWm2} W/m² held constant (input)</span>
              </div>
              <div style={{ marginTop: 10 }}>
                <KeyFigures metrics={r.metrics} items={[
                  { key: 'distance_km' }, { key: 'h2_consumed_kg', color: 'var(--c-hydrogen)' }, { key: 'h2_per_100km', color: 'var(--c-hydrogen)' },
                  { key: 'pv_used_kwh', color: 'var(--c-solar)' }, { key: 'solar_share_pct', color: 'var(--c-solar)' },
                  { key: 'soc_end', color: 'var(--c-battery)' }, { key: 'energy_intensity_wh_km' }, { key: 'unmet_kwh', color: 'var(--c-unmet)' },
                ]} />
              </div>
              {r.metrics.unmet_kwh! > 1e-6 && (
                <div className="panel-body"><div className="banner warn">The vehicle could not follow the cycle for {fmt(r.metrics.unmet_s, 0)} s: demand exceeded what the fuel cell and battery could supply.</div></div>
              )}
            </section>

            <EnergyFlow ledger={r.ledger} title={last.record.label.replace(/^Trip · /, '')} />

            <Panel title="Power on the DC bus" aside="kW, 1 s resolution, simulated">
              <Legend items={[
                { label: 'Bus demand', color: 'var(--c-load)', dashed: true }, { label: 'PV used', color: 'var(--c-solar)' },
                { label: 'Fuel cell', color: 'var(--c-hydrogen)' }, { label: 'Battery (+ discharge)', color: 'var(--c-battery)' },
                { label: 'Unmet', color: 'var(--c-unmet)' },
              ]} />
              <TimeChart x={r.series.tS} hover={hover} onHover={setHover} xFormat={mmss} yLabel="kW" zeroLine ariaLabel="Bus power by source over time"
                series={[
                  { key: 'load', label: 'Demand', color: 'var(--c-load)', values: kw(r.series.loadW), dashed: true, unit: 'kW' },
                  { key: 'pv', label: 'PV', color: 'var(--c-solar)', values: kw(r.series.pvUsedW), unit: 'kW' },
                  { key: 'fc', label: 'FC', color: 'var(--c-hydrogen)', values: kw(r.series.fuelCellW), unit: 'kW' },
                  { key: 'bat', label: 'Battery', color: 'var(--c-battery)', values: kw(r.series.batteryW), unit: 'kW' },
                  { key: 'unmet', label: 'Unmet', color: 'var(--c-unmet)', values: kw(r.series.unmetW), unit: 'kW' },
                ]} height={230} />
              <TimeChart x={r.series.tS} hover={hover} onHover={setHover} xFormat={mmss} yLabel="km/h" ariaLabel="Vehicle speed (input drive cycle)"
                series={[{ key: 'v', label: 'Speed (input)', color: 'var(--ink-2)', values: r.series.speedKmh, digits: 1, unit: 'km/h' }]} height={120} />
              <div className="two">
                <TimeChart x={r.series.tS} hover={hover} onHover={setHover} xFormat={mmss} yLabel="SOC %" ariaLabel="Battery state of charge"
                  yDomain={[100 * lab.inputs.battery.socMin, 100 * lab.inputs.battery.socMax]}
                  series={[{ key: 'soc', label: 'SOC', color: 'var(--c-battery)', values: Array.from(r.series.soc, (v) => 100 * v), digits: 2, unit: '%' }]} height={140} />
                <TimeChart x={r.series.tS} hover={hover} onHover={setHover} xFormat={mmss} yLabel="H₂ kg" ariaLabel="Hydrogen in tank"
                  series={[{ key: 'h2', label: 'H₂ in tank', color: 'var(--c-hydrogen)', values: r.series.hydrogenKg, digits: 4, unit: 'kg' }]} height={140} />
              </div>
              <p className="note">Under the paper's rule the fuel cell runs at or above {lab.inputs.ems.speedThresholdKmh} km/h, or when SOC falls below {Math.round(100 * lab.inputs.ems.socRecoveryLow)} % (recovery fail-safe).</p>
            </Panel>

            <ValidationTable report={r.validation} />

            <Panel title="Range estimate" aside="repeats the cycle until onboard energy runs out; not recorded">
              <div className="actions">
                <button className="btn" onClick={runRange} disabled={range.status === 'loading' || lab.issues.length > 0}>Estimate range on this cycle</button>
                {range.status === 'loading' && <span className="status-line"><span className="spinner" aria-hidden /> Driving repeated cycles…</span>}
                {range.status === 'done' && <span>{range.text}</span>}
                {range.status === 'error' && <span className="banner err">{range.text}</span>}
              </div>
            </Panel>

            <Panel title="All metrics" aside="definitions, units and system boundaries">
              <MetricTable metrics={r.metrics} />
            </Panel>
            <SaveScenario config={config} />
          </>
        )}
      </div>
    </div>
  );
}
