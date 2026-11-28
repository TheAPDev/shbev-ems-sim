import { describe, expect, it } from 'vitest';
import { AIR_DENSITY, GRAVITY, LHV_H2_J_PER_KG } from '../src/model/constants';
import { simulateDuty } from '../src/model/duty';
import { allocate, capacityJ, driveStep, emptyLedger, initialState } from '../src/model/engine';
import { cellTempC, pvPowerW } from '../src/model/pv';
import { repeatCycle, simulateTrip } from '../src/model/trip';
import {
  histogram, monteCarloParams, oatSensitivity, percentile, prng, spearman, summarize, weatherYear,
} from '../src/model/uncertainty';
import { checkDutyRun, checkTripRun } from '../src/model/validation';
import { wheelPowerW } from '../src/model/vehicle';
import type { WeatherWindow } from '../src/model/types';
import { constantCycle, cycle, CYCLES, preset } from './helpers';

/** TEST FIXTURE — synthetic half-sine irradiance; not observations. */
function fixtureWeather(start: string, days: number): WeatherWindow {
  const tsLocal: string[] = [], ghiWm2: number[] = [], tempC: number[] = [];
  for (let h = 0; h < days * 24; h++) {
    tsLocal.push(new Date(Date.parse(`${start}T00:00:00Z`) + h * 3600e3).toISOString().slice(0, 19));
    const hod = h % 24;
    ghiWm2.push(hod >= 6 && hod < 18 ? 850 * Math.sin((Math.PI * (hod - 5.5)) / 12) * (0.6 + 0.4 * ((Math.floor(h / 24) % 3) / 2)) : 0);
    tempC.push(20 + 10 * Math.sin((Math.PI * hod) / 24));
  }
  return { tsLocal, ghiWm2, tempC };
}

describe('analytical reference cases', () => {
  it('constant-acceleration inertial work equals ½·m·v² exactly (trapezoidal mean speed)', () => {
    const v = { ...preset('car_illustrative').vehicle, dragCoefficient: 0, rollingResistance: 0 };
    let work = 0;
    const speeds = Array.from({ length: 21 }, (_, i) => i * 1.25); // 0 → 25 m/s over 20 s
    for (let k = 0; k < 20; k++) work += wheelPowerW(v, (speeds[k]! + speeds[k + 1]!) / 2, speeds[k + 1]! - speeds[k]!);
    expect(work).toBeCloseTo(0.5 * v.massKg * 25 ** 2, 6);
  });

  it('steady 72 km/h cruise for one hour: distance 72 km and traction energy from the closed form', () => {
    const inp = preset('car_illustrative');
    inp.pv.irradianceWm2 = 0;
    const r = simulateTrip(inp, constantCycle(72, 3600));
    const vel = 20;
    const fRoad = inp.vehicle.massKg * GRAVITY * inp.vehicle.rollingResistance + 0.5 * AIR_DENSITY * inp.vehicle.dragCoefficient * inp.vehicle.frontalAreaM2 * vel ** 2;
    expect(r.metrics.distance_km).toBeCloseTo(72, 9);
    expect(r.metrics.wheel_traction_kwh!).toBeCloseTo((fRoad * vel * 3600) / 3.6e6, 9);
    expect(r.metrics.traction_input_kwh!).toBeCloseTo(r.metrics.wheel_traction_kwh! / inp.vehicle.drivetrainEfficiency, 9);
  });

  it('steady fuel-cell operation: hydrogen = P·t / (η·LHV)', () => {
    const inp = preset('car_illustrative');
    inp.pv.irradianceWm2 = 0;
    inp.ems.strategy = 'fc_load_following';
    inp.battery.socInitial = inp.battery.socMax; // battery cannot absorb surplus; FC follows load exactly after ramp
    const r = simulateTrip(inp, constantCycle(72, 3600));
    expect(r.metrics.h2_consumed_kg!).toBeCloseTo((r.metrics.fc_output_kwh! * 3.6e6) / (inp.fuelCell.efficiency * LHV_H2_J_PER_KG), 12);
    // After the ramp, the stack supplies the whole constant load, so FC energy ≈ total bus demand minus the battery's start-up share.
    expect(r.metrics.fc_output_kwh! + r.metrics.battery_discharge_kwh!).toBeCloseTo(r.metrics.traction_input_kwh! + r.metrics.aux_kwh!, 9);
  });

  it('constant battery discharge: ΔSOC = P·t / (η_dis·C)', () => {
    const b = preset('pilot_3w').battery;
    const C = capacityJ(b);
    let soc = 0.8;
    for (let k = 0; k < 600; k++) soc = allocate(b, C, soc, 3000, 0, 0, 1).socNext;
    expect(soc).toBeCloseTo(0.8 - (3000 * 600) / (b.dischargeEfficiency * C), 12);
  });

  it('PV: NOCT conditions give T_cell = NOCT; STC with PR = 1 gives rated power', () => {
    const pv = preset('pilot_3w').pv;
    expect(cellTempC(pv, 800, 20)).toBeCloseTo(pv.noctC, 12);
    expect(pvPowerW({ ...pv, performanceRatio: 1, noctC: 20 }, 1000, 25)).toBeCloseTo(pv.ratedPowerWp, 9);
  });

  it('an empty tank caps fuel-cell output at what the remaining hydrogen can deliver', () => {
    const inp = preset('pilot_3w');
    inp.fuelCell.initialFillFraction = 0.0001; // 0.07 g
    const st = initialState(inp);
    const l = emptyLedger();
    for (let k = 0; k < 400; k++) driveStep(inp, capacityJ(inp.battery), st, 60 / 3.6, 60 / 3.6, 1, 0, 25, l);
    expect(st.hydrogenKg).toBeGreaterThanOrEqual(0);
    expect(l.hydrogenKg).toBeCloseTo(0.7 * 0.0001, 12);
  });
});

describe('run validation checks', () => {
  it('every preset × cycle × strategy passes all hard checks', () => {
    for (const p of ['pilot_3w', 'car_illustrative']) {
      for (const c of CYCLES.values()) {
        for (const s of ['speed_threshold', 'fc_load_following', 'battery_only'] as const) {
          const inp = preset(p); inp.ems.strategy = s;
          const rep = checkTripRun(inp, simulateTrip(inp, c));
          const hard = rep.checks.filter((x) => x.severity === 'hard' && !x.pass);
          expect(hard, `${p}/${c.key}/${s}: ${hard.map((h) => `${h.key}=${h.value}`).join(', ')}`).toEqual([]);
          expect(rep.status).not.toBe('fail');
        }
      }
    }
  });

  it('flags unmet demand as an advisory warning, not a failure', () => {
    const inp = preset('pilot_3w'); inp.battery.maxDischargeW = 2000;
    const rep = checkTripRun(inp, simulateTrip(inp, cycle('wltc_class3b')));
    expect(rep.status).toBe('warn');
    expect(rep.checks.find((c) => c.key === 'unmet_demand')!.pass).toBe(false);
  });

  it('detects a corrupted ledger (energy conservation violated)', () => {
    const inp = preset('car_illustrative');
    const r = simulateTrip(inp, cycle('epa_udds'));
    r.ledger.fuelCellJ *= 1.01;
    const rep = checkTripRun(inp, r);
    expect(rep.status).toBe('fail');
    expect(rep.checks.find((c) => c.key === 'bus_energy_balance')!.pass).toBe(false);
    expect(rep.checks.find((c) => c.key === 'fc_h2_consistency')!.pass).toBe(false);
  });

  it('duty runs pass hydrogen-inventory, PV-bound and SOC checks, including refuelling', () => {
    const inp = preset('pilot_3w');
    inp.fuelCell.tankCapacityKg = 0.1;
    const cfg = { weatherDatasetId: 'fixture', scheduleDatasetId: 'fixture', startDate: '2024-05-01', days: 4,
      irradianceScale: 1, temperatureOffsetC: 0, parkedPvCharging: true, refuelBelowFraction: 0.5 };
    const trips = Array.from({ length: 4 }, (_, d) => ['08:40', '11:10', '13:55', '17:20']
      .map((t) => ({ date: `2024-05-0${d + 1}`, startLocal: t, cycleKey: 'wltc_class1' }))).flat();
    const r = simulateDuty(inp, cfg, fixtureWeather('2024-05-01', 4), trips, CYCLES);
    const rep = checkDutyRun(inp, cfg, r);
    expect(rep.checks.filter((c) => c.severity === 'hard' && !c.pass)).toEqual([]);
    expect(r.metrics.refuels!).toBeGreaterThan(0);
  });
});

describe('horizon control', () => {
  it('repeating a cycle multiplies distance and duration', () => {
    const c = cycle('epa_udds');
    const r3 = repeatCycle(c, 3);
    expect(r3.speedKmh.length).toBe(3 * (c.speedKmh.length - 1) + 1);
    const a = simulateTrip(preset('car_illustrative'), c).metrics.distance_km!;
    const b = simulateTrip(preset('car_illustrative'), r3).metrics.distance_km!;
    expect(b).toBeCloseTo(3 * a, 9);
    expect(() => repeatCycle(c, 0)).toThrow();
  });
});

describe('sensitivity and uncertainty', () => {
  it('PRNG is deterministic per seed and statistics are correct on known data', () => {
    const a = prng(42), b = prng(42), c = prng(43);
    const sa = Array.from({ length: 5 }, a), sb = Array.from({ length: 5 }, b), sc = Array.from({ length: 5 }, c);
    expect(sa).toEqual(sb);
    expect(sa).not.toEqual(sc);
    expect(percentile([1, 2, 3, 4, 5], 0.5)).toBe(3);
    expect(percentile([0, 10], 0.25)).toBe(2.5);
    const s = summarize([2, 4, 4, 4, 5, 5, 7, 9]);
    expect(s.mean).toBe(5);
    expect(s.sd).toBeCloseTo(2.13809, 5);
    expect(spearman([1, 2, 3, 4], [10, 20, 30, 40])).toBeCloseTo(1, 12);
    expect(spearman([1, 2, 3, 4], [4, 3, 2, 1])).toBeCloseTo(-1, 12);
    expect(histogram([0, 1, 2, 3], 2).map((h) => h.count)).toEqual([2, 2]);
  });

  it('one-at-a-time sensitivity moves outputs in physically expected directions', () => {
    const { rows } = oatSensitivity(preset('car_illustrative'), cycle('epa_udds'), [
      { path: 'fuelCell.efficiency', low: 0.4, high: 0.6 },
      { path: 'vehicle.massKg', low: 1500, high: 2300 },
    ]);
    const eta = rows[0]!, mass = rows[1]!;
    expect(eta.outHigh.h2_consumed_kg!).toBeLessThan(eta.outLow.h2_consumed_kg!);
    expect(mass.outHigh.wheel_traction_kwh!).toBeGreaterThan(mass.outLow.wheel_traction_kwh!);
  });

  it('Monte Carlo is reproducible from its seed and respects parameter bounds', () => {
    const spec = [{ path: 'fuelCell.efficiency' as const, dist: { kind: 'triangular' as const, low: 0.45, mode: 0.5, high: 0.55 } }];
    const a = monteCarloParams(preset('pilot_3w'), cycle('wltc_class1'), spec, 40, 7);
    const b = monteCarloParams(preset('pilot_3w'), cycle('wltc_class1'), spec, 40, 7);
    const c = monteCarloParams(preset('pilot_3w'), cycle('wltc_class1'), spec, 40, 8);
    expect(a.samples.map((s) => s.outputs.h2_consumed_kg)).toEqual(b.samples.map((s) => s.outputs.h2_consumed_kg));
    expect(a.samples.map((s) => s.inputs['fuelCell.efficiency'])).not.toEqual(c.samples.map((s) => s.inputs['fuelCell.efficiency']));
    for (const s of a.samples) {
      expect(s.inputs['fuelCell.efficiency']!).toBeGreaterThanOrEqual(0.45);
      expect(s.inputs['fuelCell.efficiency']!).toBeLessThanOrEqual(0.55);
    }
    // Higher efficiency → less hydrogen: rank correlation must be strongly negative.
    const rho = spearman(a.samples.map((s) => s.inputs['fuelCell.efficiency']!), a.samples.map((s) => s.outputs.h2_consumed_kg!));
    expect(rho).toBeLessThan(-0.99);
    expect(() => monteCarloParams(preset('pilot_3w'), cycle('wltc_class1'), spec, 5, 1)).toThrow();
    expect(() => monteCarloParams(preset('pilot_3w'), cycle('wltc_class1'),
      [{ path: 'fuelCell.efficiency', dist: { kind: 'uniform', low: 0.1, high: 0.5 } }], 20, 1)).toThrow(/within/);
  });

  it('weather-year enumeration simulates every day and sunnier days yield more PV', () => {
    const inp = preset('pilot_3w');
    const base = { weatherDatasetId: 'fixture', scheduleDatasetId: 'fixture', startDate: '2024-05-01', days: 1,
      irradianceScale: 1, temperatureOffsetC: 0, parkedPvCharging: true, refuelBelowFraction: 0 };
    inp.battery.socInitial = 0.3; // headroom so PV is not curtailed
    const days = weatherYear(inp, base, fixtureWeather('2024-05-01', 6), [], CYCLES);
    expect(days).toHaveLength(6);
    const sorted = [...days].sort((x, y) => x.dailyGhiKwhM2 - y.dailyGhiKwhM2);
    expect(sorted[sorted.length - 1]!.metrics.pv_available_kwh!).toBeGreaterThan(sorted[0]!.metrics.pv_available_kwh!);
  });
});
