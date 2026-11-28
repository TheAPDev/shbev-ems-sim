import { useEffect, useMemo, useRef, useState } from 'react';
import { EmptyState, Panel } from '../components/common';
import { fmt } from '../lib/format';
import { LHV_H2_J_PER_KG } from '../model/constants';
import type { SimulationInputs } from '../model/types';
import { useLab } from '../state';
import { mmss } from './TripLab';

/** Instantaneous (trip) or hour-mean (duty) state of every flow in the schematic, W. */
interface Frame {
  label: string;
  speedKmh: number | null;
  ghi: number | null;
  pvAvail: number; pvUsed: number; curtailed: number;
  fc: number; fcHeat: number; h2FlowGs: number;
  battery: number; // + discharge
  unmet: number;
  traction: number | null; regen: number | null; wheel: number | null; aux: number | null; friction: number | null;
  loads: number; // all bus demand
  soc: number; h2Kg: number;
  mode: string;
}

const MODE = ['PV + battery', 'Fuel cell', 'Recovery (FC charging)', 'Parked', 'Optimised'];

function tripFrames(inputs: SimulationInputs, s: NonNullable<ReturnType<typeof useLab>['current']['trip']>['result']['series']): Frame[] {
  const { auxiliaryPowerW: aux, drivetrainEfficiency: etaDt, regenEfficiency: etaR } = inputs.vehicle;
  const eta = inputs.fuelCell.efficiency;
  return Array.from(s.tS, (t, k) => {
    const load = s.loadW[k]!;
    const tractionBus = load - aux;
    const sources = s.pvUsedW[k]! + s.fuelCellW[k]! + s.batteryW[k]! + s.unmetW[k]!;
    const fc = s.fuelCellW[k]!;
    return {
      label: mmss(t), speedKmh: s.speedKmh[k]!, ghi: inputs.pv.irradianceWm2,
      pvAvail: s.pvAvailableW[k]!, pvUsed: s.pvUsedW[k]!, curtailed: s.pvAvailableW[k]! - s.pvUsedW[k]!,
      fc, fcHeat: fc * (1 / eta - 1), h2FlowGs: (1000 * fc) / (eta * LHV_H2_J_PER_KG),
      battery: s.batteryW[k]!, unmet: s.unmetW[k]!,
      traction: Math.max(0, tractionBus), regen: Math.max(0, -tractionBus),
      wheel: tractionBus >= 0 ? tractionBus * etaDt : tractionBus / (etaR || 1), aux,
      friction: Math.max(0, sources - load), loads: Math.max(0, load),
      soc: s.soc[k]!, h2Kg: s.hydrogenKg[k]!, mode: MODE[s.mode[k]!] ?? '',
    };
  });
}

function dutyFrames(inputs: SimulationInputs, h: NonNullable<ReturnType<typeof useLab>['current']['duty']>['result']['hourly']): Frame[] {
  const eta = inputs.fuelCell.efficiency;
  return h.tsLocal.map((ts, i) => {
    const W = (kwh: number) => kwh * 1000; // kWh per hour → mean W
    const fc = W(h.fuelCellKwh[i]!);
    const battery = W(h.batteryDischargeKwh[i]! - h.batteryChargeKwh[i]!);
    const pvUsed = W(h.pvUsedKwh[i]!), unmet = W(h.unmetKwh[i]!);
    return {
      label: `${ts.slice(0, 10)} ${ts.slice(11, 13)}:00`, speedKmh: null, ghi: h.ghiWm2[i]!,
      pvAvail: W(h.pvAvailableKwh[i]!), pvUsed, curtailed: W(h.pvCurtailedKwh[i]!),
      fc, fcHeat: fc * (1 / eta - 1), h2FlowGs: (1000 * h.hydrogenKg[i]!) / 3600,
      battery, unmet, traction: null, regen: null, wheel: null, aux: null, friction: null,
      loads: Math.max(0, pvUsed + fc + battery + unmet),
      soc: h.socEnd[i]!, h2Kg: h.hydrogenEndKg[i]!, mode: h.trips[i]! > 0 ? `${h.trips[i]} trip(s) started` : 'Parked',
    };
  });
}

const kW = (w: number) => `${fmt(w / 1000, Math.abs(w) < 10000 ? 2 : 1)} kW`;

function Flow({ x1, y1, x2, y2, w, color, label, reverse = false, maxW }: {
  x1: number; y1: number; x2: number; y2: number; w: number; color: string; label: string; reverse?: boolean; maxW: number;
}) {
  const on = w > 1;
  const width = on ? 1.5 + 12 * Math.min(1, Math.abs(w) / maxW) : 1;
  const [a, b, c, d] = reverse ? [x2, y2, x1, y1] : [x1, y1, x2, y2];
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
  return (
    <g opacity={on ? 1 : 0.35}>
      <line x1={a} y1={b} x2={c} y2={d} stroke={on ? color : 'var(--rule-strong)'} strokeWidth={width} markerEnd={on ? 'url(#arrow)' : undefined}
        strokeDasharray={on ? undefined : '3 4'} />
      {label && <text x={mx} y={my - width / 2 - 5} textAnchor="middle" className="sch-flow">{on ? label : '0'}</text>}
    </g>
  );
}

function Box({ x, y, w = 132, h = 52, title, lines, accent }: { x: number; y: number; w?: number; h?: number; title: string; lines: string[]; accent: string }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={5} fill="var(--surface)" stroke="var(--rule-strong)" />
      <rect x={x} y={y} width={4} height={h} rx={2} fill={accent} />
      <text x={x + 12} y={y + 18} className="sch-title">{title}</text>
      {lines.map((l, i) => <text key={i} x={x + 12} y={y + 34 + i * 14} className="sch-val">{l}</text>)}
    </g>
  );
}

function Gauge({ x, y, frac, color, label }: { x: number; y: number; frac: number; color: string; label: string }) {
  const H = 64;
  return (
    <g>
      <rect x={x} y={y} width={18} height={H} rx={3} fill="var(--surface-2)" stroke="var(--rule-strong)" />
      <rect x={x + 2} y={y + 2 + (H - 4) * (1 - Math.max(0, Math.min(1, frac)))} width={14} height={(H - 4) * Math.max(0, Math.min(1, frac))} rx={2} fill={color} />
      <text x={x + 9} y={y + H + 14} textAnchor="middle" className="sch-val">{label}</text>
    </g>
  );
}

export function SystemView({ goLab }: { goLab: () => void }) {
  const { current } = useLab();
  const [source, setSource] = useState<'trip' | 'duty'>(current.trip ? 'trip' : 'duty');
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(10);
  const timer = useRef<number | null>(null);

  const run = source === 'trip' ? current.trip : current.duty;
  const inputs = run?.record.config && 'inputs' in run.record.config ? run.record.config.inputs : null;
  const frames = useMemo<Frame[]>(() => {
    if (!run || !inputs) return [];
    return source === 'trip' && current.trip ? tripFrames(inputs, current.trip.result.series)
      : source === 'duty' && current.duty ? dutyFrames(inputs, current.duty.result.hourly) : [];
  }, [run, inputs, source, current.trip, current.duty]);

  useEffect(() => { setIdx(0); setPlaying(false); }, [source, run?.record.id]);
  useEffect(() => {
    if (!playing || !frames.length) return;
    const step = source === 'trip' ? speed : 1;
    timer.current = window.setInterval(() => setIdx((i) => {
      if (i + step >= frames.length - 1) { setPlaying(false); return frames.length - 1; }
      return i + step;
    }), source === 'trip' ? 100 : 250);
    return () => { if (timer.current) window.clearInterval(timer.current); };
  }, [playing, speed, frames.length, source]);

  const maxW = useMemo(() => Math.max(1, ...frames.map((f) => Math.max(f.pvAvail, f.fc, Math.abs(f.battery), f.loads, f.fcHeat))), [frames]);

  if (!current.trip && !current.duty) {
    return (
      <EmptyState title="Nothing to visualise yet">
        The schematic replays the state computed by a simulation run, so it needs a run first.{' '}
        <button className="btn link" onClick={goLab}>Open the simulation lab</button> and run a trip or duty simulation.
      </EmptyState>
    );
  }
  const f = frames[Math.min(idx, frames.length - 1)];
  if (!f || !inputs) return null;
  const tankFrac = inputs.fuelCell.tankCapacityKg > 0 ? f.h2Kg / inputs.fuelCell.tankCapacityKg : 0;

  return (
    <div className="results" style={{ maxWidth: 1180 }}>
      <Panel title="System schematic" aside={<span className="label-sim">replay of computed simulation state, not live sensor data</span>}>
        <div className="actions" style={{ marginBottom: 10 }}>
          <div className="seg" role="group" aria-label="Run to replay">
            <button aria-pressed={source === 'trip'} disabled={!current.trip} onClick={() => setSource('trip')}>Trip run (1 s)</button>
            <button aria-pressed={source === 'duty'} disabled={!current.duty} onClick={() => setSource('duty')}>Duty run (1 h means)</button>
          </div>
          <span className="muted">{run?.record.label}</span>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <svg viewBox="0 0 900 470" className="schematic" role="img"
            aria-label={`System state at ${f.label}: PV ${kW(f.pvUsed)} used, fuel cell ${kW(f.fc)}, battery ${kW(f.battery)}, SOC ${fmt(100 * f.soc, 1)} %, hydrogen ${fmt(f.h2Kg, 3)} kg, unmet ${kW(f.unmet)}.`}>
            <defs>
              <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" fill="context-stroke" />
              </marker>
            </defs>
            {/* DC bus */}
            <rect x={436} y={40} width={16} height={400} rx={3} fill="var(--c-load)" />
            <text x={444} y={30} textAnchor="middle" className="sch-title">DC bus</text>
            <text x={444} y={458} textAnchor="middle" className="sch-val">{kW(f.loads)} demand</text>

            {/* Solar chain */}
            <Box x={20} y={40} title="PV array + MPPT" accent="var(--c-solar)" lines={[`available ${kW(f.pvAvail)}`, f.ghi != null ? `G = ${fmt(f.ghi, 0)} W/m² (input)` : '']} h={62} />
            <Flow x1={152} y1={70} x2={434} y2={70} w={f.pvUsed} color="var(--c-solar)" label={kW(f.pvUsed)} maxW={maxW} />
            <Flow x1={86} y1={104} x2={86} y2={150} w={f.curtailed} color="var(--c-curtail)" label="" maxW={maxW} />
            <text x={96} y={140} className="sch-loss">curtailed {kW(f.curtailed)}</text>

            {/* Hydrogen chain */}
            <Box x={20} y={190} w={110} title="H₂ tank" accent="var(--c-hydrogen)" lines={[`${fmt(f.h2Kg, 3)} kg`, `of ${fmt(inputs.fuelCell.tankCapacityKg, 2)} kg`]} />
            <Gauge x={140} y={186} frac={tankFrac} color="var(--c-hydrogen)" label={`${fmt(100 * tankFrac, 0)} %`} />
            <Flow x1={162} y1={216} x2={222} y2={216} w={f.fc} color="var(--c-hydrogen)" label={`${fmt(f.h2FlowGs, 3)} g/s`} maxW={maxW} />
            <Box x={224} y={190} title="PEM fuel cell" accent="var(--c-hydrogen)" lines={[`${kW(f.fc)} out`, `η = ${fmt(100 * inputs.fuelCell.efficiency, 0)} %`]} />
            <Flow x1={356} y1={216} x2={434} y2={216} w={f.fc} color="var(--c-hydrogen)" label={kW(f.fc)} maxW={maxW} />
            <Flow x1={290} y1={244} x2={290} y2={290} w={f.fcHeat} color="var(--c-loss)" label="" maxW={maxW} />
            <text x={300} y={284} className="sch-loss">heat {kW(f.fcHeat)}</text>

            {/* Battery */}
            <Box x={20} y={340} w={110} title="Li-ion battery" accent="var(--c-battery)" lines={[`SOC ${fmt(100 * f.soc, 1)} %`, `${fmt(inputs.battery.capacityKwh, 1)} kWh`]} />
            <Gauge x={140} y={336} frac={(f.soc - inputs.battery.socMin) / (inputs.battery.socMax - inputs.battery.socMin)} color="var(--c-battery)" label="usable" />
            <Box x={224} y={340} title="Bidirectional DC/DC" accent="var(--c-battery)" lines={[f.battery >= 0 ? 'discharging' : 'charging', kW(Math.abs(f.battery))]} />
            <Flow x1={356} y1={366} x2={434} y2={366} w={Math.abs(f.battery)} reverse={f.battery < 0} color="var(--c-battery)" label={kW(Math.abs(f.battery))} maxW={maxW} />

            {/* Loads */}
            {f.traction != null ? (
              <>
                <Flow x1={454} y1={110} x2={568} y2={110} w={f.traction || f.regen || 0} reverse={(f.regen ?? 0) > 0} color={(f.regen ?? 0) > 0 ? 'var(--c-regen)' : 'var(--c-load)'}
                  label={(f.regen ?? 0) > 0 ? `regen ${kW(f.regen!)}` : kW(f.traction!)} maxW={maxW} />
                <Box x={570} y={84} title="Inverter + motor" accent="var(--c-load)" lines={[`η_dt ${fmt(100 * inputs.vehicle.drivetrainEfficiency, 0)} %`, `η_regen ${fmt(100 * inputs.vehicle.regenEfficiency, 0)} %`]} />
                <Flow x1={702} y1={110} x2={758} y2={110} w={Math.abs(f.wheel ?? 0)} reverse={(f.wheel ?? 0) < 0} color={(f.wheel ?? 0) < 0 ? 'var(--c-regen)' : 'var(--c-load)'} label={kW(Math.abs(f.wheel ?? 0))} maxW={maxW} />
                <Box x={760} y={84} w={120} title="Wheels" accent="var(--ink-2)" lines={[f.speedKmh != null ? `${fmt(f.speedKmh, 1)} km/h (input)` : '', (f.wheel ?? 0) < 0 ? 'braking' : 'propelling']} />
                <Flow x1={454} y1={230} x2={568} y2={230} w={f.aux ?? 0} color="var(--c-load)" label={kW(f.aux ?? 0)} maxW={maxW} />
                <Box x={570} y={204} title="Auxiliaries" accent="var(--c-load)" lines={['HVAC, electronics']} />
                <Flow x1={454} y1={300} x2={568} y2={300} w={f.friction ?? 0} color="var(--c-loss)" label={kW(f.friction ?? 0)} maxW={maxW} />
                <Box x={570} y={274} title="Friction brakes" accent="var(--c-loss)" lines={['regen not absorbed']} />
              </>
            ) : (
              <>
                <Flow x1={454} y1={160} x2={568} y2={160} w={f.loads} color="var(--c-load)" label={kW(f.loads)} maxW={maxW} />
                <Box x={570} y={134} w={200} title="Vehicle loads (hour mean)" accent="var(--c-load)" lines={['traction + auxiliaries − regeneration']} />
              </>
            )}
            <Flow x1={568} y1={390} x2={454} y2={390} w={f.unmet} color="var(--c-unmet)" label={kW(f.unmet)} maxW={maxW} />
            <Box x={570} y={364} title="Unmet demand" accent="var(--c-unmet)" lines={[f.unmet > 1 ? 'vehicle cannot follow trace' : 'none']} />
          </svg>
        </div>
        <div className="actions" style={{ marginTop: 10 }}>
          <button className="btn small" onClick={() => setPlaying((p) => !p)} aria-pressed={playing}>{playing ? 'Pause' : 'Play'}</button>
          <button className="btn small" onClick={() => setIdx((i) => Math.max(0, i - 1))}>Step back</button>
          <button className="btn small" onClick={() => setIdx((i) => Math.min(frames.length - 1, i + 1))}>Step forward</button>
          {source === 'trip' && (
            <label className="muted">Replay speed{' '}
              <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
                {[1, 10, 30, 60].map((s) => <option key={s} value={s}>{s * 10}× real time</option>)}
              </select>
            </label>
          )}
          <input type="range" min={0} max={frames.length - 1} value={idx} onChange={(e) => setIdx(Number(e.target.value))}
            aria-label="Time step" style={{ flex: '1 1 240px' }} />
          <b>{f.label}</b><span className="muted">{f.mode}</span>
        </div>
        <p className="note">
          Arrow width scales with power relative to the largest flow in this run; arrow direction follows the sign of the computed power
          (battery charging and regenerative braking reverse). Duty replays show hour-mean powers derived from hourly energies.
          Hydrogen flow is P_FC / (η_FC·LHV) (Eq. 3). Losses: grey; unused PV: ochre; unmet demand: red.
        </p>
      </Panel>
    </div>
  );
}
