import { useMemo, useState } from 'react';
import { HBars, Legend, TimeChart } from '../components/charts';
import { EmptyState, Panel } from '../components/common';
import { busClosure } from '../components/EnergyFlow';
import { delta, fmt, fmtMetric } from '../lib/format';
import { LHV_H2_J_PER_KG } from '../model/constants';
import { METRIC_BY_KEY } from '../model/metrics';
import type { Ledger, SimulationInputs } from '../model/types';
import { useLab } from '../state';
import { mmss } from './TripLab';

const kwh = (j: number) => j / 3.6e6;

function efficiencies(l: Ledger, inputs: SimulationInputs) {
  const pct = (a: number, b: number) => (b > 1e-9 ? (100 * a) / b : null);
  return [
    { label: 'PV system (array → DC)', value: pct(l.pvAvailableJ, l.solarIncidentJ), def: 'PV available / solar on array' },
    { label: 'PV utilisation', value: pct(l.pvUsedJ, l.pvAvailableJ), def: 'PV used / PV available' },
    { label: 'Fuel cell (H₂ LHV → DC)', value: pct(l.fuelCellJ, l.hydrogenKg * LHV_H2_J_PER_KG), def: 'FC electricity / H₂ LHV (equals η_FC by Eq. 3)' },
    { label: 'Fuel-cell capacity factor', value: pct(l.fuelCellJ, inputs.fuelCell.ratedPowerW * l.drivingS), def: 'FC energy / (rated × driving time)' },
    { label: 'Fuel-cell on-time', value: pct(l.fuelCellOnS, l.drivingS), def: 'FC on / driving time' },
    { label: 'Battery discharge path', value: pct(l.batteryDischargeBusJ, l.batteryDischargeCellJ), def: 'bus side / cell side' },
    { label: 'Battery charge path', value: pct(l.batteryChargeCellJ, l.batteryChargeBusJ), def: 'cell side / bus side' },
    { label: 'Drivetrain (traction)', value: pct(l.wheelTractionJ, l.tractionInputJ), def: 'wheel energy / traction input' },
    { label: 'Regeneration accepted', value: pct(l.regenToBusJ - l.regenRejectedJ, l.regenToBusJ), def: 'regen absorbed / regen offered' },
  ];
}

export function Analytics({ goLab }: { goLab: () => void }) {
  const { current, log } = useLab();
  const [source, setSource] = useState<'trip' | 'duty'>(current.trip ? 'trip' : 'duty');
  const [hover, setHover] = useState<number | null>(null);
  const run = source === 'trip' ? current.trip : current.duty;
  const [baselineId, setBaselineId] = useState<string>('');

  const candidates = useMemo(() => log.filter((r) => r.kind === source && r.status === 'succeeded' && r.id !== run?.record.id && Object.keys(r.metrics).length), [log, source, run]);

  if (!current.trip && !current.duty) {
    return <EmptyState title="No run to analyse">Analytics are computed from a trip or duty run in this session. <button className="btn link" onClick={goLab}>Open the simulation lab</button> and run one.</EmptyState>;
  }
  if (!run) return null;
  const inputs = (run.record.config as { inputs: SimulationInputs }).inputs;
  const l = run.result.ledger;
  const m = run.result.metrics;
  const closure = busClosure(l);
  const base = candidates.find((c) => c.id === baselineId);

  // Operating-limit events
  const events: { label: string; value: string; note: string }[] = [];
  if (source === 'trip' && current.trip) {
    const s = current.trip.result.series;
    const b = inputs.battery;
    let atMin = 0, atMax = 0, disLim = 0, chLim = 0, fcRated = 0;
    for (let k = 0; k < s.soc.length; k++) {
      if (s.soc[k]! <= b.socMin + 1e-6) atMin++;
      if (s.soc[k]! >= b.socMax - 1e-6) atMax++;
      if (s.batteryW[k]! >= b.maxDischargeW - 1e-6) disLim++;
      if (-s.batteryW[k]! >= b.maxChargeW - 1e-6) chLim++;
      if (s.fuelCellW[k]! >= inputs.fuelCell.ratedPowerW - 1e-6 && inputs.fuelCell.ratedPowerW > 0) fcRated++;
    }
    events.push(
      { label: 'Unmet demand', value: `${fmt(m.unmet_s, 0)} s, ${fmt(m.unmet_kwh, 4)} kWh`, note: 'Power or energy limits prevented following the trace.' },
      { label: 'SOC at minimum', value: `${atMin} s`, note: 'Battery cannot discharge further.' },
      { label: 'SOC at maximum', value: `${atMax} s`, note: 'Battery cannot accept charge; PV may be curtailed.' },
      { label: 'Battery at discharge limit', value: `${disLim} s`, note: `${fmt(inputs.battery.maxDischargeW / 1000, 1)} kW` },
      { label: 'Battery at charge limit', value: `${chLim} s`, note: `${fmt(inputs.battery.maxChargeW / 1000, 1)} kW (also caps regeneration)` },
      { label: 'Fuel cell at rated power', value: `${fcRated} s`, note: `${fmt(inputs.fuelCell.ratedPowerW / 1000, 1)} kW` },
      { label: 'Ramp-limit overrides', value: `${fmt(m.ramp_override_s, 0)} s`, note: 'Fail-safe exceeded the ramp limit to avoid unmet demand.' },
      { label: 'PV curtailed', value: `${fmt(m.pv_curtailed_kwh, 4)} kWh`, note: 'Available PV not absorbed.' },
      { label: 'Regeneration rejected', value: `${fmt(m.regen_rejected_kwh, 4)} kWh`, note: 'Dissipated in friction brakes.' },
    );
  } else if (current.duty) {
    const h = current.duty.result.hourly;
    const b = inputs.battery;
    let curtH = 0, unmetH = 0, fullH = 0, emptyH = 0;
    for (let i = 0; i < h.tsLocal.length; i++) {
      if (h.pvCurtailedKwh[i]! > 1e-6) curtH++;
      if (h.unmetKwh[i]! > 1e-9) unmetH++;
      if (h.socEnd[i]! >= b.socMax - 1e-6) fullH++;
      if (h.socEnd[i]! <= b.socMin + 1e-6) emptyH++;
    }
    events.push(
      { label: 'Hours with unmet demand', value: `${unmetH} h, ${fmt(m.unmet_kwh, 4)} kWh`, note: '' },
      { label: 'Hours with PV curtailment', value: `${curtH} h, ${fmt(m.pv_curtailed_kwh, 3)} kWh`, note: 'Battery full while the sun shone.' },
      { label: 'Hours ending at maximum SOC', value: `${fullH} h`, note: '' },
      { label: 'Hours ending at minimum SOC', value: `${emptyH} h`, note: '' },
      { label: 'Refuelling events', value: `${fmt(m.refuels, 0)} (${fmt(m.h2_refuelled_kg, 3)} kg)`, note: 'At 00:00 when below the threshold.' },
      { label: 'Ramp-limit overrides', value: `${fmt(m.ramp_override_s, 0)} s`, note: '' },
    );
  }

  const balance = [
    { side: 'in', label: 'PV used', j: l.pvUsedJ, color: 'var(--c-solar)' },
    { side: 'in', label: 'Fuel-cell output', j: l.fuelCellJ, color: 'var(--c-hydrogen)' },
    { side: 'in', label: 'Battery discharge', j: l.batteryDischargeBusJ, color: 'var(--c-battery)' },
    { side: 'in', label: 'Regeneration absorbed', j: l.regenToBusJ - l.regenRejectedJ, color: 'var(--c-regen)' },
    { side: 'in', label: 'Unmet demand (shortfall)', j: l.unmetJ, color: 'var(--c-unmet)' },
    { side: 'out', label: 'Traction drive input', j: l.tractionInputJ, color: 'var(--c-load)' },
    { side: 'out', label: 'Auxiliaries', j: l.auxiliaryJ, color: 'var(--c-load)' },
    { side: 'out', label: 'Battery charging', j: l.batteryChargeBusJ, color: 'var(--c-battery)' },
  ];
  const losses = [
    { label: 'PV conversion (incl. temperature)', j: l.solarIncidentJ - l.pvAvailableJ },
    { label: 'PV curtailed', j: l.pvAvailableJ - l.pvUsedJ },
    { label: 'Fuel-cell heat', j: l.hydrogenKg * LHV_H2_J_PER_KG - l.fuelCellJ },
    { label: 'Battery conversion', j: l.batteryDischargeCellJ - l.batteryDischargeBusJ + l.batteryChargeBusJ - l.batteryChargeCellJ },
    { label: 'Drivetrain', j: l.tractionInputJ - l.wheelTractionJ },
    { label: 'Friction braking (rejected regen)', j: l.regenRejectedJ },
  ];
  const totalIn = balance.filter((b) => b.side === 'in').reduce((a, b) => a + b.j, 0);

  const trip = source === 'trip' ? current.trip?.result : null;
  const duty = source === 'duty' ? current.duty?.result : null;
  const dIdx = duty ? Float64Array.from(duty.hourly.tsLocal, (_, i) => i) : null;
  const fmtH = (i: number) => { const t = duty?.hourly.tsLocal[Math.round(i)]; return t ? `${t.slice(5, 10)} ${t.slice(11, 13)}h` : ''; };
  const KEYS = ['distance_km', 'h2_consumed_kg', 'h2_soc_corrected_kg', 'pv_available_kwh', 'pv_used_kwh', 'pv_curtailed_kwh', 'solar_share_pct', 'efc', 'unmet_kwh', 'energy_intensity_wh_km', 'onboard_to_wheel_eff_pct', 'cost_usd'];

  return (
    <div className="results" style={{ maxWidth: 1180 }}>
      <div className="panel">
        <div className="runbar">
          <div className="seg" role="group" aria-label="Run">
            <button aria-pressed={source === 'trip'} disabled={!current.trip} onClick={() => setSource('trip')}>Current trip run</button>
            <button aria-pressed={source === 'duty'} disabled={!current.duty} onClick={() => setSource('duty')}>Current duty run</button>
          </div>
          <span className="muted">{run.record.label} · run {run.record.id.slice(0, 8)}</span>
          <span className="label-sim">all values simulated</span>
        </div>
      </div>

      <Panel title="Solar generation and demand" aside={trip ? 'kW, 1 s' : 'kWh per hour'}>
        {trip && (
          <>
            <Legend items={[{ label: 'PV available', color: 'var(--c-curtail)', dashed: true }, { label: 'PV used', color: 'var(--c-solar)' }, { label: 'Bus demand', color: 'var(--c-load)' }]} />
            <TimeChart x={trip.series.tS} hover={hover} onHover={setHover} xFormat={mmss} yLabel="kW" zeroLine ariaLabel="PV and demand"
              series={[
                { key: 'pva', label: 'PV available', color: 'var(--c-curtail)', values: Array.from(trip.series.pvAvailableW, (v) => v / 1000), dashed: true, unit: 'kW' },
                { key: 'pvu', label: 'PV used', color: 'var(--c-solar)', values: Array.from(trip.series.pvUsedW, (v) => v / 1000), unit: 'kW' },
                { key: 'dem', label: 'Demand', color: 'var(--c-load)', values: Array.from(trip.series.loadW, (v) => v / 1000), unit: 'kW' },
              ]} height={200} />
          </>
        )}
        {duty && dIdx && (
          <>
            <Legend items={[{ label: 'PV available', color: 'var(--c-curtail)', dashed: true }, { label: 'PV used', color: 'var(--c-solar)' }, { label: 'Onboard supply (PV + FC + battery)', color: 'var(--c-load)' }]} />
            <TimeChart x={dIdx} hover={hover} onHover={setHover} xFormat={fmtH} yLabel="kWh/h" ariaLabel="Hourly PV and supply"
              series={[
                { key: 'pva', label: 'PV available', color: 'var(--c-curtail)', values: duty.hourly.pvAvailableKwh, dashed: true, kind: 'step', digits: 3, unit: 'kWh' },
                { key: 'pvu', label: 'PV used', color: 'var(--c-solar)', values: duty.hourly.pvUsedKwh, kind: 'step', digits: 3, unit: 'kWh' },
                { key: 'sup', label: 'Supply', color: 'var(--c-load)', kind: 'step', digits: 3, unit: 'kWh',
                  values: Array.from(duty.hourly.pvUsedKwh, (v, i) => v + duty.hourly.fuelCellKwh[i]! + duty.hourly.batteryDischargeKwh[i]!) },
              ]} height={200} />
          </>
        )}
      </Panel>

      <Panel title="Hydrogen inventory" aside="tank contents; refuelling appears as steps up">
        {trip && <TimeChart x={trip.series.tS} hover={hover} onHover={setHover} xFormat={mmss} yLabel="kg" ariaLabel="Hydrogen inventory"
          series={[{ key: 'h2', label: 'H₂ in tank', color: 'var(--c-hydrogen)', values: trip.series.hydrogenKg, digits: 4, unit: 'kg' }]} height={150} />}
        {duty && dIdx && <TimeChart x={dIdx} hover={hover} onHover={setHover} xFormat={fmtH} yLabel="kg" ariaLabel="Hydrogen inventory"
          series={[{ key: 'h2', label: 'H₂ in tank', color: 'var(--c-hydrogen)', values: duty.hourly.hydrogenEndKg, kind: 'step', digits: 3, unit: 'kg' },
            { key: 'h2c', label: 'Consumed this hour', color: 'var(--ink-3)', values: duty.hourly.hydrogenKg, kind: 'step', digits: 4, unit: 'kg' }]} height={150} />}
        <p className="note">Consumed {fmt(m.h2_consumed_kg, 4)} kg (Eq. 3); refuelled {fmt(m.h2_refuelled_kg, 3)} kg. No hydrogen is produced onboard in this system; storage losses are not modelled.</p>
      </Panel>

      <div className="two">
        <Panel title="Component efficiencies and utilisation" aside="% — computed from this run's ledger">
          <HBars ariaLabel="Component efficiencies" unit="%" digits={1}
            rows={efficiencies(l, inputs).map((e) => ({ label: e.label, value: e.value, color: 'var(--c-load)' }))} />
          <p className="note">Ratios with no energy through them are shown as n/a rather than 0 %.</p>
        </Panel>
        <Panel title="Operating limits and violations">
          <table className="data"><tbody>{events.map((e) => (
            <tr key={e.label}><td>{e.label}{e.note && <div className="sub">{e.note}</div>}</td><td>{e.value}</td></tr>
          ))}</tbody></table>
        </Panel>
      </div>

      <Panel title="Energy-balance breakdown" aside={`bus closure residual ${fmt(closure.residual, 3)} J`}>
        <div className="two">
          <table className="data">
            <thead><tr><th>Into the DC bus</th><th>kWh</th><th>share</th></tr></thead>
            <tbody>{balance.filter((b) => b.side === 'in').map((b) => (
              <tr key={b.label}><td><i className="swatch" style={{ background: b.color, display: 'inline-block', marginRight: 6 }} />{b.label}</td><td>{fmt(kwh(b.j), 4)}</td><td>{fmt(totalIn ? (100 * b.j) / totalIn : 0, 1)} %</td></tr>
            ))}<tr><td><b>Total</b></td><td><b>{fmt(kwh(closure.inflow), 4)}</b></td><td /></tr></tbody>
          </table>
          <table className="data">
            <thead><tr><th>Out of the DC bus</th><th>kWh</th><th>share</th></tr></thead>
            <tbody>{balance.filter((b) => b.side === 'out').map((b) => (
              <tr key={b.label}><td>{b.label}</td><td>{fmt(kwh(b.j), 4)}</td><td>{fmt(totalIn ? (100 * b.j) / totalIn : 0, 1)} %</td></tr>
            ))}<tr><td><b>Total</b></td><td><b>{fmt(kwh(closure.outflow), 4)}</b></td><td /></tr></tbody>
          </table>
        </div>
        <table className="data" style={{ marginTop: 12 }}>
          <thead><tr><th>Losses and unused energy (outside the bus)</th><th>kWh</th></tr></thead>
          <tbody>{losses.map((x) => <tr key={x.label}><td>{x.label}</td><td>{fmt(kwh(x.j), 4)}</td></tr>)}</tbody>
        </table>
      </Panel>

      <Panel title="Baseline versus this run" aside="choose any earlier run of the same type from the experiment log">
        <div className="actions" style={{ marginBottom: 10 }}>
          <label htmlFor="bl" className="muted">Baseline</label>
          <select id="bl" value={baselineId} onChange={(e) => setBaselineId(e.target.value)} style={{ maxWidth: 520 }}>
            <option value="">Select a run…</option>
            {candidates.map((c) => <option key={c.id} value={c.id}>{c.label} ({new Date(c.startedAt).toLocaleString()})</option>)}
          </select>
          {!candidates.length && <span className="muted">No other {source} runs yet. Change a parameter in the lab and run again to compare.</span>}
        </div>
        {base && (
          <div className="table-wrap"><table className="data">
            <thead><tr><th>Metric</th><th>Baseline</th><th>This run</th><th>Change</th></tr></thead>
            <tbody>{KEYS.map((k) => {
              const d = METRIC_BY_KEY.get(k)!;
              const dd = delta(base.metrics[k], m[k]);
              const cls = dd.abs != null && d.lowerIsBetter != null && Math.abs(dd.abs) > 1e-12 ? ((dd.abs < 0) === d.lowerIsBetter ? 'better' : 'worse') : '';
              return (
                <tr key={k}><td>{d.label} <span className="sub">{d.unit}</span></td><td>{fmtMetric(k, base.metrics[k])}</td><td>{fmtMetric(k, m[k])}</td>
                  <td className={cls}>{dd.abs == null ? '—' : `${dd.abs > 0 ? '+' : ''}${fmtMetric(k, dd.abs)}${dd.pct != null ? ` (${dd.pct > 0 ? '+' : ''}${fmt(dd.pct, 1)} %)` : ''}`}</td></tr>
              );
            })}</tbody>
          </table></div>
        )}
      </Panel>
    </div>
  );
}
