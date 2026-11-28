import { describe, expect, it } from 'vitest';
import { AIR_DENSITY, GRAVITY, LHV_H2_J_PER_KG } from '../src/model/constants';
import { allocate, capacityJ, hydrogenForEnergyKg } from '../src/model/engine';
import { pvPowerW } from '../src/model/pv';
import { simulateTrip, rangeTest } from '../src/model/trip';
import { wheelPowerW } from '../src/model/vehicle';
import { ValidationError } from '../src/model/validate';
import { busImbalanceJ, constantCycle, cycle, preset, CYCLES } from './helpers';

describe('datasets', () => {
  it('drive cycles reproduce their published reference distances', () => {
    const ref: Record<string, number> = { wltc_class1: 11.428, wltc_class3b: 23.266, epa_udds: 11.99, epa_hwfet: 16.507 };
    for (const [key, km] of Object.entries(ref)) {
      const c = cycle(key);
      const d = Array.from(c.speedKmh).reduce((a, b) => a + b, 0) / 3600;
      expect(d).toBeCloseTo(km, 2);
    }
  });
});

describe('road load (Ext. 1)', () => {
  it('matches the closed form at constant speed on a flat road', () => {
    const v = preset('car_illustrative').vehicle;
    const s = 20; // m/s
    const expected = s * (v.massKg * GRAVITY * v.rollingResistance + 0.5 * AIR_DENSITY * v.dragCoefficient * v.frontalAreaM2 * s * s);
    expect(wheelPowerW(v, s, 0)).toBeCloseTo(expected, 6);
  });
  it('is zero at standstill and negative when decelerating', () => {
    const v = preset('car_illustrative').vehicle;
    expect(wheelPowerW(v, 0, 0)).toBe(0);
    expect(wheelPowerW(v, 10, -2)).toBeLessThan(0);
  });
  it('grade adds m·g·sinθ·v', () => {
    const v = { ...preset('car_illustrative').vehicle, gradePercent: 5 };
    const flat = { ...v, gradePercent: 0 };
    const theta = Math.atan(0.05);
    const diff = wheelPowerW(v, 10, 0) - wheelPowerW(flat, 10, 0);
    const expected = 10 * v.massKg * GRAVITY * (Math.sin(theta) + v.rollingResistance * (Math.cos(theta) - 1));
    expect(diff).toBeCloseTo(expected, 6);
  });
});

describe('paper equations', () => {
  it('Eq. 2 is reproduced exactly with unit efficiencies (discharge and charge)', () => {
    const b = { ...preset('pilot_3w').battery, chargeEfficiency: 1, dischargeEfficiency: 1 };
    const C = capacityJ(b);
    const dis = allocate(b, C, 0.6, 2000, 0, 0, 1);
    expect(dis.batteryW).toBe(2000);
    expect(dis.socNext).toBeCloseTo(0.6 - 2000 / C, 12);
    const ch = allocate(b, C, 0.6, -1000, 0, 0, 1);
    expect(ch.batteryW).toBe(-1000);
    expect(ch.socNext).toBeCloseTo(0.6 + 1000 / C, 12);
  });

  it('Eq. 3: hydrogen equals FC energy over η_FC·LHV', () => {
    expect(hydrogenForEnergyKg(5000, 3600, 0.5)).toBeCloseTo((5000 * 3600) / (0.5 * LHV_H2_J_PER_KG), 12);
    const inp = preset('car_illustrative');
    const r = simulateTrip(inp, cycle('wltc_class3b'));
    expect(r.metrics.h2_consumed_kg!).toBeCloseTo((r.metrics.fc_output_kwh! * 3.6e6) / (inp.fuelCell.efficiency * LHV_H2_J_PER_KG), 9);
  });

  it('Eq. 1 holds at every step and the run-level bus balance closes', () => {
    for (const key of ['pilot_3w', 'car_illustrative']) {
      for (const c of CYCLES.values()) {
        const r = simulateTrip(preset(key), c);
        expect(r.metrics.residual_w!).toBeLessThan(1e-6);
        const scale = r.ledger.tractionInputJ + r.ledger.auxiliaryJ + 1;
        expect(Math.abs(busImbalanceJ(r.ledger)) / scale).toBeLessThan(1e-9);
      }
    }
  });

  it('battery cell energy change equals SOC change × capacity', () => {
    const inp = preset('car_illustrative');
    const r = simulateTrip(inp, cycle('epa_udds'));
    const dCell = r.ledger.batteryDischargeCellJ - r.ledger.batteryChargeCellJ;
    const dSoc = (inp.battery.socInitial - r.final.soc) * capacityJ(inp.battery);
    expect(dCell).toBeCloseTo(dSoc, 3);
  });

  it('speed-threshold rule: fuel cell is off below the threshold unless in recovery', () => {
    const inp = preset('car_illustrative');
    const r = simulateTrip(inp, cycle('wltc_class3b'));
    for (let k = 0; k < r.series.tS.length; k++) {
      if (r.series.speedKmh[k]! < inp.ems.speedThresholdKmh && r.series.mode[k] === 0) {
        expect(r.series.fuelCellW[k]).toBe(0);
      }
    }
  });
});

describe('physical bounds', () => {
  it('SOC stays within limits and hydrogen never goes negative', () => {
    for (const key of ['pilot_3w', 'car_illustrative']) {
      const inp = preset(key);
      for (const c of CYCLES.values()) {
        const r = simulateTrip(inp, c);
        for (let k = 0; k < r.series.soc.length; k++) {
          expect(r.series.soc[k]!).toBeGreaterThanOrEqual(inp.battery.socMin - 1e-12);
          expect(r.series.soc[k]!).toBeLessThanOrEqual(inp.battery.socMax + 1e-12);
          expect(r.series.hydrogenKg[k]!).toBeGreaterThanOrEqual(0);
          expect(r.series.fuelCellW[k]!).toBeLessThanOrEqual(inp.fuelCell.ratedPowerW + 1e-9);
          expect(r.series.batteryW[k]!).toBeLessThanOrEqual(inp.battery.maxDischargeW + 1e-9);
          expect(-r.series.batteryW[k]!).toBeLessThanOrEqual(inp.battery.maxChargeW + 1e-9);
          expect(r.series.pvUsedW[k]!).toBeLessThanOrEqual(r.series.pvAvailableW[k]! + 1e-9);
        }
      }
    }
  });

  it('PV output is zero at night and falls with cell temperature', () => {
    const pv = preset('pilot_3w').pv;
    expect(pvPowerW(pv, 0, 25)).toBe(0);
    expect(pvPowerW(pv, 800, 40)).toBeLessThan(pvPowerW(pv, 800, 10));
    // At STC conditions with PR = 1 and T_c = 25 °C the array delivers its rating.
    const stc = { ...pv, performanceRatio: 1, noctC: 20 };
    expect(pvPowerW(stc, 1000, 25)).toBeCloseTo(pv.ratedPowerWp, 9);
  });

  it('a stationary vehicle travels nowhere and only auxiliaries draw power', () => {
    const inp = preset('pilot_3w');
    inp.pv.irradianceWm2 = 0;
    const r = simulateTrip(inp, constantCycle(0, 600));
    expect(r.metrics.distance_km).toBe(0);
    expect(r.metrics.wheel_traction_kwh).toBe(0);
    expect(r.metrics.aux_kwh!).toBeCloseTo((inp.vehicle.auxiliaryPowerW * 600) / 3.6e6, 12);
  });

  it('flags unmet demand when power limits are exceeded instead of violating them', () => {
    const inp = preset('pilot_3w'); // 5 kW stack, 15 kW battery
    inp.battery.maxDischargeW = 2000;
    const r = simulateTrip(inp, cycle('wltc_class3b')); // 131 km/h peak — far beyond a 3-wheeler
    expect(r.metrics.unmet_kwh!).toBeGreaterThan(0);
    expect(r.metrics.unmet_s!).toBeGreaterThan(0);
  });
});

describe('parameter sensitivity (physically expected directions)', () => {
  const c = cycle('epa_udds');
  it('more irradiance → more PV used and less SOC-corrected hydrogen', () => {
    const lo = preset('car_illustrative'); lo.pv.irradianceWm2 = 100;
    const hi = preset('car_illustrative'); hi.pv.irradianceWm2 = 1000;
    const a = simulateTrip(lo, c).metrics, b = simulateTrip(hi, c).metrics;
    expect(b.pv_used_kwh!).toBeGreaterThan(a.pv_used_kwh!);
    expect(b.h2_soc_corrected_kg!).toBeLessThan(a.h2_soc_corrected_kg!);
  });
  it('more mass → more traction energy', () => {
    const lo = preset('car_illustrative');
    const hi = preset('car_illustrative'); hi.vehicle.massKg += 500;
    expect(simulateTrip(hi, c).metrics.wheel_traction_kwh!).toBeGreaterThan(simulateTrip(lo, c).metrics.wheel_traction_kwh!);
  });
  it('higher fuel-cell efficiency → less hydrogen for the same dispatch', () => {
    const lo = preset('car_illustrative'); lo.fuelCell.efficiency = 0.45;
    const hi = preset('car_illustrative'); hi.fuelCell.efficiency = 0.6;
    const a = simulateTrip(lo, c).metrics, b = simulateTrip(hi, c).metrics;
    expect(b.fc_output_kwh!).toBeCloseTo(a.fc_output_kwh!, 9);
    expect(b.h2_consumed_kg!).toBeLessThan(a.h2_consumed_kg!);
  });
  it('raising the switching threshold reduces fuel-cell on-time', () => {
    const lo = preset('car_illustrative'); lo.ems.speedThresholdKmh = 20;
    const hi = preset('car_illustrative'); hi.ems.speedThresholdKmh = 70;
    const r = cycle('wltc_class3b');
    expect(simulateTrip(hi, r).metrics.fc_on_s!).toBeLessThan(simulateTrip(lo, r).metrics.fc_on_s!);
  });
  it('disabling PV zeroes every PV quantity; battery-only uses no hydrogen', () => {
    const a = preset('car_illustrative'); a.ems.pvEnabled = false;
    const ma = simulateTrip(a, c).metrics;
    expect(ma.pv_available_kwh).toBe(0);
    expect(ma.solar_incident_kwh).toBe(0);
    const b = preset('car_illustrative'); b.ems.strategy = 'battery_only';
    expect(simulateTrip(b, c).metrics.h2_consumed_kg).toBe(0);
  });
  it('higher regenerative efficiency recovers more braking energy', () => {
    const lo = preset('car_illustrative'); lo.vehicle.regenEfficiency = 0.2;
    const hi = preset('car_illustrative'); hi.vehicle.regenEfficiency = 0.7;
    expect(simulateTrip(hi, c).metrics.regen_to_bus_kwh!).toBeGreaterThan(simulateTrip(lo, c).metrics.regen_to_bus_kwh!);
  });
});

describe('invalid inputs', () => {
  it('rejects inconsistent or out-of-range parameters', () => {
    const bad = preset('pilot_3w'); bad.battery.socMin = 0.95;
    expect(() => simulateTrip(bad, cycle('epa_udds'))).toThrow(ValidationError);
    const neg = preset('pilot_3w'); neg.vehicle.massKg = -5;
    expect(() => simulateTrip(neg, cycle('epa_udds'))).toThrow(/vehicle.massKg/);
    const nan = preset('pilot_3w'); nan.fuelCell.efficiency = Number.NaN;
    expect(() => simulateTrip(nan, cycle('epa_udds'))).toThrow(/finite/);
    const fc = preset('pilot_3w'); fc.fuelCell.minPowerW = 9000;
    expect(() => simulateTrip(fc, cycle('epa_udds'))).toThrow(/minimum on-power/);
  });
  it('rejects malformed drive cycles', () => {
    expect(() => simulateTrip(preset('pilot_3w'), { key: 'x', name: 'x', sampleIntervalS: 1, speedKmh: [0] })).toThrow();
    expect(() => simulateTrip(preset('pilot_3w'), { key: 'x', name: 'x', sampleIntervalS: 1, speedKmh: [0, -3, 2] })).toThrow(/speed/);
  });
});

describe('range test', () => {
  it('terminates when onboard energy is exhausted and scales with tank size', () => {
    const a = preset('pilot_3w'); a.pv.irradianceWm2 = 0;
    const b = preset('pilot_3w'); b.pv.irradianceWm2 = 0; b.fuelCell.tankCapacityKg = 1.4;
    const ra = rangeTest(a, cycle('wltc_class1'));
    const rb = rangeTest(b, cycle('wltc_class1'));
    expect(ra.exhausted).toBe(true);
    expect(ra.hydrogenUsedKg).toBeCloseTo(0.7, 3);
    expect(rb.rangeKm).toBeGreaterThan(1.8 * ra.rangeKm);
  });
});
