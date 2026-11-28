import { capacityJ, driveStep, emptyLedger, initialState } from './engine';
import { computeMetrics } from './metrics';
import { assertValid, validateCycle, validateInputs } from './validate';
import type { DriveCycle, EngineState, SimulationInputs, TripResult, TripSeries } from './types';

function allocSeries(n: number): TripSeries {
  const f = () => new Float64Array(n);
  return {
    tS: f(), speedKmh: f(), loadW: f(), pvAvailableW: f(), pvUsedW: f(), fuelCellW: f(),
    batteryW: f(), unmetW: f(), soc: f(), hydrogenKg: f(), mode: new Uint8Array(n),
  };
}

/**
 * Simulate one drive cycle at its native resolution (1 Hz for all bundled cycles).
 * Irradiance and ambient temperature are held constant (inputs.pv.irradianceWm2 / ambientTempC).
 * `fcSchedule` (optional) replaces the rule-based EMS with a precomputed fuel-cell command per step.
 */
export function simulateTrip(
  inputs: SimulationInputs,
  cycle: DriveCycle,
  opts: { state?: EngineState; fcSchedule?: ArrayLike<number> } = {},
): TripResult {
  assertValid([...validateInputs(inputs), ...validateCycle(cycle)]);
  const dt = cycle.sampleIntervalS;
  const n = cycle.speedKmh.length - 1;
  const capJ = capacityJ(inputs.battery);
  const state: EngineState = { ...(opts.state ?? initialState(inputs)) };
  const start = { ...state };
  const ledger = emptyLedger();
  const series = allocSeries(n);
  let socMin = state.soc;

  for (let k = 0; k < n; k++) {
    const v0 = cycle.speedKmh[k]! / 3.6;
    const v1 = cycle.speedKmh[k + 1]! / 3.6;
    const out = driveStep(inputs, capJ, state, v0, v1, dt, inputs.pv.irradianceWm2, inputs.pv.ambientTempC,
      ledger, opts.fcSchedule ? opts.fcSchedule[k]! : undefined);
    series.tS[k] = k * dt;
    series.speedKmh[k] = 0.5 * (cycle.speedKmh[k]! + cycle.speedKmh[k + 1]!);
    series.loadW[k] = out.loadW;
    series.pvAvailableW[k] = out.pvAvailableW;
    series.pvUsedW[k] = out.alloc.pvUsedW;
    series.fuelCellW[k] = out.alloc.fuelCellW;
    series.batteryW[k] = out.alloc.batteryW;
    series.unmetW[k] = out.alloc.unmetW;
    series.soc[k] = state.soc;
    series.hydrogenKg[k] = state.hydrogenKg;
    series.mode[k] = out.mode;
    if (state.soc < socMin) socMin = state.soc;
  }

  return {
    kind: 'trip',
    cycleKey: cycle.key,
    series,
    ledger,
    metrics: computeMetrics(inputs, ledger, start, state, socMin),
    final: state,
  };
}

/**
 * Range test: repeat the cycle (carrying state) until onboard energy is exhausted — the first
 * step with unmet demand while the tank is empty (or the strategy never uses H₂) and the battery
 * is at its minimum SOC. Irradiance is held at the trip value throughout, which overstates PV
 * for multi-hour drives; set irradiance to 0 for a conservative estimate.
 */
export function rangeTest(
  inputs: SimulationInputs,
  cycle: DriveCycle,
  maxRepetitions = 400,
): { rangeKm: number; repetitions: number; exhausted: boolean; hydrogenUsedKg: number } {
  assertValid([...validateInputs(inputs), ...validateCycle(cycle)]);
  const dt = cycle.sampleIntervalS;
  const n = cycle.speedKmh.length - 1;
  const capJ = capacityJ(inputs.battery);
  const state = initialState(inputs);
  const ledger = emptyLedger();
  const usesH2 = inputs.ems.strategy !== 'battery_only' && inputs.fuelCell.ratedPowerW > 0;
  for (let rep = 0; rep < maxRepetitions; rep++) {
    for (let k = 0; k < n; k++) {
      const out = driveStep(inputs, capJ, state, cycle.speedKmh[k]! / 3.6, cycle.speedKmh[k + 1]! / 3.6, dt,
        inputs.pv.irradianceWm2, inputs.pv.ambientTempC, ledger);
      const tankEmpty = !usesH2 || state.hydrogenKg <= 1e-9;
      if (out.alloc.unmetW > 1e-6 && tankEmpty && state.soc <= inputs.battery.socMin + 1e-6) {
        return { rangeKm: ledger.distanceM / 1000, repetitions: rep, exhausted: true, hydrogenUsedKg: ledger.hydrogenKg };
      }
    }
  }
  return { rangeKm: ledger.distanceM / 1000, repetitions: maxRepetitions, exhausted: false, hydrogenUsedKg: ledger.hydrogenKg };
}

/** Concatenates a cycle n times (the end of one repetition is the start of the next). Sets the trip horizon. */
export function repeatCycle(cycle: DriveCycle, n: number): DriveCycle {
  if (!Number.isInteger(n) || n < 1 || n > 50) throw new Error('repetitions must be an integer between 1 and 50');
  if (n === 1) return cycle;
  const base = Array.from(cycle.speedKmh);
  const speeds = [...base];
  for (let i = 1; i < n; i++) speeds.push(...base.slice(1));
  return { ...cycle, key: cycle.key, name: `${cycle.name} × ${n}`, speedKmh: speeds };
}
