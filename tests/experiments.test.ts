import { describe, expect, it } from 'vitest';
import { optimiseTrip } from '../src/model/dp';
import { simulateDuty } from '../src/model/duty';
import { compareStrategies, linspace, markPareto, sweepParameter } from '../src/model/experiments';
import { errorStats, fitRidge, runGhiForecast, solveLinear } from '../src/model/forecast';
import { canonicalJson, runHash } from '../src/model/hash';
import { simulateTrip } from '../src/model/trip';
import type { DutyConfig, ScheduledTrip, WeatherWindow } from '../src/model/types';
import { busImbalanceJ, cycle, CYCLES, preset } from './helpers';

/**
 * TEST FIXTURE — synthetic weather, not observations: a clipped half-sine daylight profile.
 * Used only to exercise the duty engine with known, checkable inputs.
 */
function syntheticWeather(startDate: string, days: number, peak = 900): WeatherWindow {
  const tsLocal: string[] = [], ghiWm2: number[] = [], tempC: number[] = [];
  for (let h = 0; h < days * 24; h++) {
    const t = new Date(Date.parse(`${startDate}T00:00:00Z`) + h * 3600e3);
    tsLocal.push(t.toISOString().slice(0, 19));
    const hod = h % 24;
    ghiWm2.push(hod >= 6 && hod < 18 ? peak * Math.sin((Math.PI * (hod - 6 + 0.5)) / 12) : 0);
    tempC.push(25);
  }
  return { tsLocal, ghiWm2, tempC };
}

const duty = (patch: Partial<DutyConfig> = {}): DutyConfig => ({
  weatherDatasetId: 'fixture', scheduleDatasetId: 'fixture', startDate: '2024-03-01', days: 3,
  irradianceScale: 1, temperatureOffsetC: 0, parkedPvCharging: true, refuelBelowFraction: 0, ...patch,
});

const trips = (days: number, hours: string[], key = 'wltc_class1'): ScheduledTrip[] => {
  const out: ScheduledTrip[] = [];
  for (let d = 0; d < days; d++) {
    const date = new Date(Date.parse('2024-03-01T00:00:00Z') + d * 86400e3).toISOString().slice(0, 10);
    for (const h of hours) out.push({ date, startLocal: h, cycleKey: key });
  }
  return out;
};

describe('duty simulation', () => {
  it('hourly series sum to run totals and the bus balance closes', () => {
    const inp = preset('pilot_3w');
    const r = simulateDuty(inp, duty(), syntheticWeather('2024-03-01', 3), trips(3, ['08:10', '12:00', '17:30']), CYCLES);
    const sum = (a: Float64Array) => a.reduce((x, y) => x + y, 0);
    expect(r.hourly.tsLocal).toHaveLength(72);
    expect(r.tripCount).toBe(9);
    expect(sum(r.hourly.pvUsedKwh)).toBeCloseTo(r.metrics.pv_used_kwh!, 9);
    expect(sum(r.hourly.hydrogenKg)).toBeCloseTo(r.metrics.h2_consumed_kg!, 12);
    expect(sum(r.hourly.distanceKm)).toBeCloseTo(r.metrics.distance_km!, 9);
    expect(r.metrics.distance_km!).toBeCloseTo(9 * 11.428, 1);
    expect(Math.abs(busImbalanceJ(r.ledger))).toBeLessThan(1e-3);
    expect(r.metrics.duration_s).toBeCloseTo(72 * 3600, 6);
  });

  it('parked PV charging raises SOC during daylight and is lost when disabled', () => {
    const inp = preset('pilot_3w');
    inp.battery.socInitial = 0.4;
    const w = syntheticWeather('2024-03-01', 1);
    const on = simulateDuty(inp, duty({ days: 1 }), w, [], CYCLES);
    const off = simulateDuty(inp, duty({ days: 1, parkedPvCharging: false }), w, [], CYCLES);
    expect(on.final.soc).toBeGreaterThan(0.4);
    expect(off.final.soc).toBeCloseTo(0.4, 12);
    expect(off.metrics.pv_available_kwh).toBe(0);
  });

  it('curtails PV once the battery is full', () => {
    const inp = preset('pilot_3w');
    inp.battery.socInitial = 0.89;
    const r = simulateDuty(inp, duty({ days: 1 }), syntheticWeather('2024-03-01', 1), [], CYCLES);
    expect(r.final.soc).toBeCloseTo(inp.battery.socMax, 9);
    expect(r.metrics.pv_curtailed_kwh!).toBeGreaterThan(0);
  });

  it('scales PV with the irradiance lever and refuels at midnight', () => {
    const inp = preset('pilot_3w');
    inp.fuelCell.tankCapacityKg = 0.05;
    const w = syntheticWeather('2024-03-01', 3);
    const tr = trips(3, ['08:00', '09:00', '10:00', '11:00', '15:00', '16:00'], 'wltc_class1');
    const half = simulateDuty(inp, duty({ irradianceScale: 0.5 }), w, tr, CYCLES);
    const full = simulateDuty(inp, duty({ irradianceScale: 1 }), w, tr, CYCLES);
    expect(full.metrics.pv_available_kwh!).toBeGreaterThan(half.metrics.pv_available_kwh!);
    const refuel = simulateDuty(inp, duty({ refuelBelowFraction: 0.5 }), w, tr, CYCLES);
    expect(refuel.metrics.refuels!).toBeGreaterThan(0);
    expect(refuel.metrics.h2_refuelled_kg!).toBeGreaterThan(0);
  });

  it('rejects non-contiguous weather and invalid configs', () => {
    const w = syntheticWeather('2024-03-01', 2);
    w.tsLocal.splice(5, 1);
    expect(() => simulateDuty(preset('pilot_3w'), duty({ days: 2 }), w, [], CYCLES)).toThrow(/contiguous|required/);
    expect(() => simulateDuty(preset('pilot_3w'), duty({ days: 0 }), w, [], CYCLES)).toThrow(/days/);
  });
});

describe('optimised dispatch (DP benchmark)', () => {
  it('is charge-sustaining, meets demand, closes the balance and beats every rule on SOC-corrected hydrogen', () => {
    for (const [p, c] of [['pilot_3w', 'wltc_class1'], ['car_illustrative', 'epa_udds']] as const) {
      const inp = preset(p);
      const dp = optimiseTrip(inp, cycle(c));
      const m = dp.result.metrics;
      expect(m.soc_end!).toBeGreaterThanOrEqual(100 * inp.battery.socInitial - 0.5);
      expect(m.unmet_kwh!).toBeLessThan(1e-9);
      expect(m.residual_w!).toBeLessThan(1e-6);
      for (const s of compareStrategies(inp, cycle(c))) {
        if (s.metrics.unmet_kwh! > 1e-9) continue;
        expect(m.h2_soc_corrected_kg!).toBeLessThanOrEqual(s.metrics.h2_soc_corrected_kg! * 1.001);
      }
    }
  });
  it('requires a positive objective weight', () => {
    const inp = preset('pilot_3w');
    inp.cost = { ...inp.cost, alpha: 0, beta: 0, gamma: 0, delta: 0 };
    expect(() => optimiseTrip(inp, cycle('wltc_class1'))).toThrow(/weight/);
  });
});

describe('sweeps and Pareto front', () => {
  it('marks only non-dominated points', () => {
    const rows = [
      { value: 1, metrics: { x: 1, y: 5 }, pareto: false },
      { value: 2, metrics: { x: 2, y: 2 }, pareto: false },
      { value: 3, metrics: { x: 3, y: 3 }, pareto: false },
      { value: 4, metrics: { x: 4, y: 1 }, pareto: false },
    ];
    markPareto(rows, 'x', 'y');
    expect(rows.map((r) => r.pareto)).toEqual([true, true, false, true]);
  });
  it('a threshold sweep produces distinct outcomes', () => {
    const rows = sweepParameter(preset('car_illustrative'), cycle('wltc_class3b'), 'ems.speedThresholdKmh', linspace(0, 120, 7),
      { x: 'h2_soc_corrected_kg', y: 'efc' });
    expect(new Set(rows.map((r) => r.metrics.fc_on_s)).size).toBeGreaterThan(3);
    expect(rows.some((r) => r.pareto)).toBe(true);
  });
});

describe('forecasting (experimental)', () => {
  it('solves linear systems and recovers an exact linear relationship', () => {
    expect(solveLinear([[2, 1], [1, 3]], [3, 5]).map((v) => +v.toFixed(9))).toEqual([0.8, 1.4]);
    const X = Array.from({ length: 50 }, (_, i) => [i, (i * 7) % 11]);
    const y = X.map(([a, b]) => 3 + 2 * a! - 0.5 * b!);
    const m = fitRidge(X, y, 0);
    expect(errorStats(y, X.map((x) => m.beta[0]! + m.beta[1]! * (x[0]! - m.mean[0]!) / m.sd[0]! + m.beta[2]! * (x[1]! - m.mean[1]!) / m.sd[1]!)).rmse).toBeLessThan(1e-8);
  });

  it('uses a chronological split and never sees the test period', () => {
    // TEST FIXTURE — synthetic, not observations.
    const w = syntheticWeather('2024-01-01', 120);
    const ghi = w.ghiWm2.map((g, i) => (g ?? 0) * (0.6 + 0.4 * Math.abs(Math.sin(i / 37))));
    const a = runGhiForecast(w.tsLocal, ghi);
    // Perturb only test-period targets: fitted coefficients and λ must be unchanged.
    const testStart = w.tsLocal.indexOf(a.split.testRange[0]);
    const perturbed = ghi.map((g, i) => (i >= testStart ? g * 3 : g));
    const b = runGhiForecast(w.tsLocal, perturbed);
    expect(b.lambda).toBe(a.lambda);
    expect(b.coefficients).toEqual(a.coefficients);
    expect(a.split.trainRange[1] < a.split.valRange[0]).toBe(true);
    expect(a.split.valRange[1] < a.split.testRange[0]).toBe(true);
    expect(a.split.nTest).toBeGreaterThan(0);
  });

  it('refuses data with gaps instead of silently filling them', () => {
    const w = syntheticWeather('2024-01-01', 60);
    const ghi: (number | null)[] = [...w.ghiWm2];
    ghi[500] = null;
    expect(() => runGhiForecast(w.tsLocal, ghi)).toThrow(/missing/);
  });
});

describe('reproducibility', () => {
  it('identical inputs and model version give identical outputs and hashes', async () => {
    const inp = preset('car_illustrative');
    const a = simulateTrip(inp, cycle('wltc_class3b'));
    const b = simulateTrip(structuredClone(inp), cycle('wltc_class3b'));
    expect(b.metrics).toEqual(a.metrics);
    expect(Array.from(b.series.soc)).toEqual(Array.from(a.series.soc));
    const h1 = await runHash('shbev-ems@0.1.0', { inputs: inp, cycle: 'wltc_class3b' }, { wltc_class3b: 'abc' });
    const h2 = await runHash('shbev-ems@0.1.0', JSON.parse(JSON.stringify({ cycle: 'wltc_class3b', inputs: inp })), { wltc_class3b: 'abc' });
    expect(h2).toBe(h1);
    const changed = { ...inp, vehicle: { ...inp.vehicle, massKg: inp.vehicle.massKg + 1 } };
    expect(await runHash('shbev-ems@0.1.0', { inputs: changed, cycle: 'wltc_class3b' }, { wltc_class3b: 'abc' })).not.toBe(h1);
    expect(await runHash('shbev-ems@0.2.0', { inputs: inp, cycle: 'wltc_class3b' }, { wltc_class3b: 'abc' })).not.toBe(h1);
  });
  it('canonical JSON is key-order independent and rejects non-finite numbers', () => {
    expect(canonicalJson({ b: 1, a: { d: [1, 2], c: null } })).toBe(canonicalJson({ a: { c: null, d: [1, 2] }, b: 1 }));
    expect(() => canonicalJson({ x: Number.POSITIVE_INFINITY })).toThrow();
  });
  it('the DP benchmark is deterministic', () => {
    const a = optimiseTrip(preset('pilot_3w'), cycle('wltc_class1'), { socGridPoints: 41, fcLevels: 9 });
    const b = optimiseTrip(preset('pilot_3w'), cycle('wltc_class1'), { socGridPoints: 41, fcLevels: 9 });
    expect(Array.from(b.schedule)).toEqual(Array.from(a.schedule));
  });
});
