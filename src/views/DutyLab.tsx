import { useMemo, useState } from 'react';
import { EnergyFlow } from '../components/EnergyFlow';
import { Legend, StackedBars, TimeChart } from '../components/charts';
import { EmptyState, KeyFigures, MetricTable, Panel, RunBar, useRun } from '../components/common';
import { ParamPanel } from '../components/ParamPanel';
import { SaveScenario } from '../components/SaveScenario';
import { fmt } from '../lib/format';
import type { RunConfig } from '../lib/persistence';
import { runAndRecord, type DutyValue } from '../lib/runners';
import { ValidationTable } from '../components/ValidationTable';
import { validateDuty } from '../model/validate';
import { useLab } from '../state';


function DutyControls() {
  const { duty, setDuty, datasets } = useLab();
  const weather = datasets?.filter((d) => d.kind === 'weather') ?? [];
  const schedules = datasets?.filter((d) => d.kind === 'schedule') ?? [];
  const issues = validateDuty(duty);
  const err = (p: string) => issues.find((i) => i.path === p)?.message;
  return (
    <>
      <div className="field">
        <label htmlFor="wx">Weather <span className="tag observed_derived">observed, satellite/reanalysis</span></label>
        <select id="wx" value={duty.weatherDatasetId} onChange={(e) => setDuty({ weatherDatasetId: e.target.value })}>
          {weather.length === 0 && <option value={duty.weatherDatasetId}>{duty.weatherDatasetId}</option>}
          {weather.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor="sch">Duty schedule <span className="tag synthetic">synthetic</span></label>
        <select id="sch" value={duty.scheduleDatasetId} onChange={(e) => setDuty({ scheduleDatasetId: e.target.value })}>
          {schedules.length === 0 && <option value={duty.scheduleDatasetId}>{duty.scheduleDatasetId}</option>}
          {schedules.map((d) => <option key={d.id} value={d.id}>{d.name.replace('Synthetic schedule — ', '')}</option>)}
        </select>
      </div>
      <div className="param-row">
        <label className="param-label" htmlFor="d-start"><span className="t">Start date (2024)</span></label>
        <div className={`param-input${err('duty.startDate') ? ' invalid' : ''}`}>
          <input id="d-start" type="date" min="2024-01-01" max="2024-12-31" value={duty.startDate} onChange={(e) => setDuty({ startDate: e.target.value })} />
        </div>
      </div>
      {([
        ['days', 'Days to simulate', '', 1, 1],
        ['irradianceScale', 'Irradiance scaling', '×', 0.05, 1],
        ['temperatureOffsetC', 'Temperature offset', '°C', 0.5, 1],
        ['refuelBelowFraction', 'Refuel at 00:00 below', '%', 1, 100],
      ] as const).map(([k, label, unit, step, scale]) => (
        <div className="field" key={k}>
          <div className="param-row">
            <label className="param-label" htmlFor={`d-${k}`}><span className="prov assumption" title="Scenario lever chosen by the researcher">Lever</span><span className="t">{label}</span></label>
            <div className={`param-input${err(`duty.${k}`) ? ' invalid' : ''}`}>
              <input id={`d-${k}`} type="number" step={step} value={+(duty[k] * scale).toPrecision(6)}
                onChange={(e) => setDuty({ [k]: Number(e.target.value) / scale })} />
              <span className="u">{unit}</span>
            </div>
          </div>
          {err(`duty.${k}`) && <div className="err">{err(`duty.${k}`)}</div>}
        </div>
      ))}
      <label className="toggle"><input type="checkbox" checked={duty.parkedPvCharging} onChange={(e) => setDuty({ parkedPvCharging: e.target.checked })} /> PV charges the battery while parked</label>
    </>
  );
}

export function DutyLab({ onOpenRuns }: { onOpenRuns: () => void }) {
  const lab = useLab();
  const { phase, last, start } = useRun<DutyValue>();
  const [hover, setHover] = useState<number | null>(null);
  const [day, setDay] = useState<number | 'all'>('all');
  const dutyIssues = validateDuty(lab.duty);

  const config: RunConfig = { kind: 'duty', presetKey: lab.preset.key, inputs: lab.inputs, duty: lab.duty };
  const run = () => start('Loading weather and schedule, then simulating…', async () => {
    const rec = await runAndRecord<DutyValue>(config);
    lab.setCurrentDuty({ record: rec.record, result: rec.value });
    setDay('all');
    return rec;
  });

  const r = last?.value;
  const idx = useMemo(() => (r ? Float64Array.from(r.hourly.tsLocal, (_, i) => i) : new Float64Array()), [r]);
  const fmtHour = (i: number) => {
    const t = r?.hourly.tsLocal[Math.round(i)];
    return t ? `${t.slice(5, 10)} ${t.slice(11, 13)}h` : '';
  };
  const days = r ? r.dailyLedgers.length : 0;
  const ledger = r ? (day === 'all' ? r.ledger : r.dailyLedgers[day]!) : null;

  return (
    <div className="workspace">
      <ParamPanel extra={<DutyControls />} hide={[]} />
      <div className="results">
        <RunBar phase={phase} onRun={run} disabled={lab.issues.length > 0 || dutyIssues.length > 0} label="Run duty simulation" onOpenRuns={onOpenRuns}>
          <span className="muted">Horizon {lab.duty.days} d · weather 1 h · driving 1 s</span>
        </RunBar>
        {!r ? (
          <EmptyState title="No duty period simulated yet">
            A duty run drives the vehicle through a schedule of trips across consecutive days, using the observed hourly irradiance and
            air temperature for the chosen site. Between trips the vehicle is parked and, if enabled, PV charges the battery.
          </EmptyState>
        ) : (
          <>
            <section className="panel">
              <div className="panel-head"><h2>Outcome over {days} day{days > 1 ? 's' : ''} <span className="label-sim">simulated</span></h2>
                <span className="aside">{r.tripCount} trips · weather gaps {r.weatherMissingHours} h</span></div>
              <div style={{ marginTop: 10 }}>
                <KeyFigures metrics={r.metrics} items={[
                  { key: 'distance_km' }, { key: 'h2_consumed_kg', color: 'var(--c-hydrogen)' }, { key: 'h2_refuelled_kg', color: 'var(--c-hydrogen)' },
                  { key: 'pv_available_kwh', color: 'var(--c-solar)' }, { key: 'pv_utilization_pct', color: 'var(--c-solar)' },
                  { key: 'pv_curtailed_kwh', color: 'var(--c-curtail)' }, { key: 'soc_end', color: 'var(--c-battery)' }, { key: 'unmet_kwh', color: 'var(--c-unmet)' },
                ]} />
              </div>
            </section>

            <div className="panel">
              <div className="runbar">
                <label htmlFor="day-sel" className="muted">Energy flow for</label>
                <select id="day-sel" value={String(day)} onChange={(e) => setDay(e.target.value === 'all' ? 'all' : Number(e.target.value))}>
                  <option value="all">All {days} days</option>
                  {r.dailyLedgers.map((_, i) => <option key={i} value={i}>{r.hourly.tsLocal[i * 24]!.slice(0, 10)}</option>)}
                </select>
              </div>
            </div>
            {ledger && <EnergyFlow ledger={ledger} title={day === 'all' ? `${days}-day total` : r.hourly.tsLocal[day * 24]!.slice(0, 10)} />}

            <Panel title="Hourly energy by source" aside="simulated kWh per hour; below the axis: battery charging and curtailed PV">
              <Legend items={[
                { label: 'PV used', color: 'var(--c-solar)' }, { label: 'Fuel cell', color: 'var(--c-hydrogen)' },
                { label: 'Battery discharge', color: 'var(--c-battery)' }, { label: 'Battery charge', color: 'var(--c-battery)' },
                { label: 'PV curtailed', color: 'var(--c-curtail)' }, { label: 'Unmet', color: 'var(--c-unmet)' },
              ]} />
              <StackedBars labels={r.hourly.tsLocal} hover={hover} onHover={setHover} yLabel="kWh" ariaLabel="Hourly energy supplied by source"
                labelFormat={(l) => `${l.slice(5, 10)} ${l.slice(11, 13)}h`}
                positive={[
                  { key: 'pv', label: 'PV used', color: 'var(--c-solar)', values: r.hourly.pvUsedKwh, unit: 'kWh' },
                  { key: 'fc', label: 'Fuel cell', color: 'var(--c-hydrogen)', values: r.hourly.fuelCellKwh, unit: 'kWh' },
                  { key: 'dis', label: 'Battery out', color: 'var(--c-battery)', values: r.hourly.batteryDischargeKwh, unit: 'kWh' },
                  { key: 'unmet', label: 'Unmet', color: 'var(--c-unmet)', values: r.hourly.unmetKwh, unit: 'kWh' },
                ]}
                negative={[
                  { key: 'chg', label: 'Battery in', color: 'var(--c-battery)', values: r.hourly.batteryChargeKwh, unit: 'kWh' },
                  { key: 'cur', label: 'Curtailed', color: 'var(--c-curtail)', values: r.hourly.pvCurtailedKwh, unit: 'kWh' },
                ]} height={220} />
              <div className="two">
                <TimeChart x={idx} hover={hover} onHover={setHover} xFormat={fmtHour} yLabel="SOC %" ariaLabel="State of charge at end of each hour"
                  yDomain={[100 * lab.inputs.battery.socMin, 100 * lab.inputs.battery.socMax]}
                  series={[{ key: 'soc', label: 'SOC', color: 'var(--c-battery)', values: Array.from(r.hourly.socEnd, (v) => 100 * v), kind: 'step', digits: 1, unit: '%' }]} height={150} />
                <TimeChart x={idx} hover={hover} onHover={setHover} xFormat={fmtHour} yLabel="H₂ kg" ariaLabel="Hydrogen inventory at end of each hour"
                  series={[{ key: 'h2', label: 'H₂ in tank', color: 'var(--c-hydrogen)', values: r.hourly.hydrogenEndKg, kind: 'step', digits: 3, unit: 'kg' }]} height={150} />
              </div>
              <TimeChart x={idx} hover={hover} onHover={setHover} xFormat={fmtHour} yLabel="W/m²" ariaLabel="Observed hourly irradiance (input)"
                series={[{ key: 'ghi', label: 'GHI input (observed × scaling)', color: 'var(--c-solar)', values: r.hourly.ghiWm2, kind: 'step', digits: 0, unit: 'W/m²' }]} height={120} />
              <p className="note">
                Hourly means from NASA POWER, used as-is: no interpolation inside the hour. GHI is applied to a horizontal roof array (plane-of-array = GHI).
                A trip uses the weather of the hour it starts in. Hydrogen storage losses (permeation, venting) are not modelled; compressed-gas boil-off is not applicable.
                {r.weatherMissingHours > 0 && ` ${r.weatherMissingHours} hours had missing observations and were treated as zero irradiance / 25 °C.`}
              </p>
            </Panel>

            <ValidationTable report={r.validation} />

            <Panel title="All metrics" aside={`${fmt(r.metrics.duration_s! / 3600, 0)} h simulated, of which ${fmt(r.metrics.driving_s! / 3600, 1)} h driving`}>
              <MetricTable metrics={r.metrics} />
            </Panel>
            <SaveScenario config={config as Extract<RunConfig, { kind: 'duty' }>} />
          </>
        )}
      </div>
    </div>
  );
}
