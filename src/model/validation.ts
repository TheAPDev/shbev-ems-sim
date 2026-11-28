import { LHV_H2_J_PER_KG, STC_IRRADIANCE_WM2 } from './constants';
import { capacityJ } from './engine';
import { cellTempC } from './pv';
import type { DutyConfig, DutyResult, Ledger, SimulationInputs, TripResult } from './types';

/**
 * Post-run validation: independent physical identities checked against each run's outputs.
 *
 * Tolerances reflect the numerical method. The engine integrates piecewise-constant powers with
 * explicit Euler steps, so the conservation identities hold to floating-point round-off
 * (relative 1e-9). The bounds use the same constant-power assumption the model itself makes.
 */
export interface ValidationCheck {
  key: string;
  label: string;
  /** Measured discrepancy or quantity. */
  value: number;
  /** Allowed discrepancy (same unit). */
  tolerance: number;
  unit: string;
  pass: boolean;
  /** 'hard' failures mean the model output is inconsistent; 'advisory' flags physically valid but notable outcomes. */
  severity: 'hard' | 'advisory';
  detail: string;
}

export interface ValidationReport {
  status: 'pass' | 'warn' | 'fail';
  checks: ValidationCheck[];
}

const REL = 1e-9;

function check(
  key: string, label: string, value: number, tolerance: number, unit: string, detail: string, severity: 'hard' | 'advisory' = 'hard',
): ValidationCheck {
  return { key, label, value, tolerance, unit, pass: Number.isFinite(value) && Math.abs(value) <= tolerance, severity, detail };
}

function common(inputs: SimulationInputs, l: Ledger, socStart: number, socEnd: number, h2Start: number, h2End: number): ValidationCheck[] {
  const capJ = capacityJ(inputs.battery);
  const sources = l.pvUsedJ + l.fuelCellJ + l.batteryDischargeBusJ + l.regenToBusJ + l.unmetJ;
  const sinks = l.tractionInputJ + l.auxiliaryJ + l.batteryChargeBusJ + l.regenRejectedJ;
  const scale = Math.max(1, sinks);
  const h2Lhv = l.hydrogenKg * LHV_H2_J_PER_KG;
  return [
    check('bus_energy_balance', 'DC-bus energy conservation (Eq. 1 integrated)', (sources - sinks) / scale, REL, 'relative',
      'Σ(PV used + FC + battery out + regeneration + unmet) − Σ(traction + auxiliaries + battery in + rejected regeneration), divided by total sinks.'),
    check('eq1_step_residual', 'Eq. 1 residual at every step', l.maxResidualW, 1e-6, 'W', 'Largest |P_load − ΣP_sources + P_rejected| over all steps.'),
    check('battery_cell_balance', 'Battery cell-energy balance (Eq. 2)', capJ > 0 ? ((l.batteryDischargeCellJ - l.batteryChargeCellJ) - (socStart - socEnd) * capJ) / capJ : 0, REL, 'fraction of C',
      'Net cell energy withdrawn must equal (SOC₀ − SOC_end)·C.'),
    check('battery_conversion_losses', 'Battery losses non-negative', Math.min(0, l.batteryDischargeCellJ - l.batteryDischargeBusJ) + Math.min(0, l.batteryChargeBusJ - l.batteryChargeCellJ), 1e-6, 'J',
      'Cell-side discharge ≥ bus-side discharge and bus-side charge ≥ cell-side charge.'),
    check('fc_h2_consistency', 'Fuel-cell output vs hydrogen consumed (Eq. 3)', h2Lhv > 0 ? (h2Lhv * inputs.fuelCell.efficiency - l.fuelCellJ) / h2Lhv : l.fuelCellJ, REL, 'relative',
      'm_H₂ · η_FC · LHV must equal the fuel-cell electrical energy.'),
    check('h2_inventory_balance', 'Hydrogen inventory balance', h2Start + l.hydrogenRefuelledKg - l.hydrogenKg - h2End, 1e-9, 'kg',
      'Initial + refuelled − consumed − final = 0. Storage losses are not modelled (compressed gas, no boil-off).'),
    check('h2_inventory_bounds', 'Tank inventory within [0, capacity]', Math.max(0, -h2End) + Math.max(0, h2End - inputs.fuelCell.tankCapacityKg), 1e-9, 'kg', ''),
    check('pv_used_le_available', 'PV used ≤ PV available', Math.max(0, l.pvUsedJ - l.pvAvailableJ), 1e-6, 'J', 'Curtailed PV is the non-negative remainder.'),
    check('pv_le_incident', 'PV available ≤ solar energy on array', Math.max(0, l.pvAvailableJ - l.solarIncidentJ), 1e-6, 'J', 'Conversion efficiency cannot exceed 1.'),
    check('drivetrain_losses', 'Drivetrain losses non-negative', Math.max(0, l.wheelTractionJ - l.tractionInputJ), 1e-6, 'J', 'Wheel traction energy cannot exceed traction-drive input.'),
    check('unmet_demand', 'Demand fully met', l.unmetJ / 3.6e6, 1e-9, 'kWh',
      'Non-zero means fuel-cell and battery limits prevented following the speed trace. This is a physical outcome, not a model error.', 'advisory'),
    check('ramp_override', 'Fuel-cell ramp limit respected', l.rampOverrideS, 0, 's', 'Seconds where the fail-safe let the stack exceed its ramp limit.', 'advisory'),
  ];
}

function finalize(checks: ValidationCheck[]): ValidationReport {
  const hardFail = checks.some((c) => c.severity === 'hard' && !c.pass);
  const advisory = checks.some((c) => c.severity === 'advisory' && !c.pass);
  return { status: hardFail ? 'fail' : advisory ? 'warn' : 'pass', checks };
}

export function checkTripRun(inputs: SimulationInputs, r: TripResult): ValidationReport {
  const s = r.series;
  const b = inputs.battery;
  const n = s.soc.length;
  let socViol = 0, fcViol = 0, batViol = 0, pvBoundViol = 0;
  const thermal = Math.max(0, 1 + inputs.pv.tempCoeffPerC * (cellTempC(inputs.pv, inputs.pv.irradianceWm2, inputs.pv.ambientTempC) - 25));
  const pvBound = inputs.ems.pvEnabled ? inputs.pv.ratedPowerWp * (inputs.pv.irradianceWm2 / STC_IRRADIANCE_WM2) * inputs.pv.performanceRatio * thermal : 0;
  for (let k = 0; k < n; k++) {
    socViol = Math.max(socViol, b.socMin - s.soc[k]!, s.soc[k]! - b.socMax);
    fcViol = Math.max(fcViol, s.fuelCellW[k]! - inputs.fuelCell.ratedPowerW, -s.fuelCellW[k]!);
    batViol = Math.max(batViol, s.batteryW[k]! - b.maxDischargeW, -s.batteryW[k]! - b.maxChargeW);
    pvBoundViol = Math.max(pvBoundViol, s.pvAvailableW[k]! - pvBound);
  }
  const socStart = inputs.battery.socInitial;
  const h2Start = inputs.fuelCell.tankCapacityKg * inputs.fuelCell.initialFillFraction;
  return finalize([
    ...common(inputs, r.ledger, socStart, r.final.soc, h2Start, r.final.hydrogenKg),
    check('soc_bounds', 'SOC within [SOC_min, SOC_max] at every step', Math.max(0, socViol), 1e-12, 'SOC', ''),
    check('fc_power_bounds', 'Fuel-cell power within [0, P_rated]', Math.max(0, fcViol), 1e-6, 'W', ''),
    check('battery_power_bounds', 'Battery power within charge/discharge limits', Math.max(0, batViol), 1e-6, 'W', ''),
    check('pv_model_bound', 'PV power ≤ P_rated·G/1000·PR·f_T', Math.max(0, pvBoundViol), 1e-6, 'W', 'Upper bound from the stated irradiance, derate and NOCT temperature factor.'),
  ]);
}

export function checkDutyRun(inputs: SimulationInputs, cfg: DutyConfig, r: DutyResult): ValidationReport {
  const b = inputs.battery;
  const h = r.hourly;
  let socViol = 0;
  let pvBoundJ = 0;
  let peakPvW = 0;
  for (let i = 0; i < h.socEnd.length; i++) {
    socViol = Math.max(socViol, b.socMin - h.socEnd[i]!, h.socEnd[i]! - b.socMax);
    const G = h.ghiWm2[i]!;
    const f = Math.max(0, 1 + inputs.pv.tempCoeffPerC * (cellTempC(inputs.pv, G, h.tempC[i]!) - 25));
    const p = inputs.ems.pvEnabled ? inputs.pv.ratedPowerWp * (G / STC_IRRADIANCE_WM2) * inputs.pv.performanceRatio * f : 0;
    pvBoundJ += p * 3600;
    peakPvW = Math.max(peakPvW, p);
  }
  // A trip that runs past the end of its starting hour keeps that hour's weather, so the overrun
  // seconds can carry more PV than the next hour allows. Bound that by driving time × peak PV power.
  const margin = r.ledger.drivingS * peakPvW;
  const socStart = b.socInitial;
  const h2Start = inputs.fuelCell.tankCapacityKg * inputs.fuelCell.initialFillFraction;
  const fcBound = inputs.fuelCell.ratedPowerW * r.ledger.drivingS;
  return finalize([
    ...common(inputs, r.ledger, socStart, r.final.soc, h2Start, r.final.hydrogenKg),
    check('soc_bounds', 'Hourly end-of-hour SOC within limits', Math.max(0, socViol), 1e-12, 'SOC', ''),
    check('pv_model_bound', 'PV energy ≤ Σ hourly P_rated·G/1000·PR·f_T·1 h', Math.max(0, r.ledger.pvAvailableJ - pvBoundJ - margin) / 3.6e6, 1e-9, 'kWh',
      cfg.parkedPvCharging ? 'Bound from the observed hourly irradiance and temperature.' : 'PV counted only while driving.'),
    check('fc_energy_bound', 'Fuel-cell energy ≤ P_rated × driving time', Math.max(0, r.ledger.fuelCellJ - fcBound) / 3.6e6, 1e-9, 'kWh', 'The stack is off while parked.'),
    check('weather_completeness', 'Weather observations complete', r.weatherMissingHours, 0, 'h', 'Missing hours are treated as zero irradiance and 25 °C.', 'advisory'),
  ]);
}
