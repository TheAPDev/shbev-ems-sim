import { LHV_H2_J_PER_KG } from './constants';
import { pvPowerW, solarIncidentW } from './pv';
import { busLoadW, wheelPowerW } from './vehicle';
import type { BatteryParams, EngineState, Ledger, SimulationInputs } from './types';
import { Mode } from './types';

const EPS = 1e-9;

export function emptyLedger(): Ledger {
  return {
    durationS: 0, drivingS: 0, distanceM: 0, solarIncidentJ: 0, pvAvailableJ: 0, pvUsedJ: 0,
    fuelCellJ: 0, hydrogenKg: 0, batteryDischargeBusJ: 0, batteryChargeBusJ: 0,
    batteryDischargeCellJ: 0, batteryChargeCellJ: 0, regenToBusJ: 0, regenRejectedJ: 0,
    tractionInputJ: 0, wheelTractionJ: 0, auxiliaryJ: 0, unmetJ: 0, unmetS: 0, fuelCellOnS: 0,
    fuelCellStarts: 0, rampOverrideS: 0, hydrogenRefuelledKg: 0, refuels: 0, maxResidualW: 0,
  };
}

export function initialState(inputs: SimulationInputs): EngineState {
  return {
    soc: inputs.battery.socInitial,
    hydrogenKg: inputs.fuelCell.tankCapacityKg * inputs.fuelCell.initialFillFraction,
    fuelCellW: 0,
    recovery: false,
  };
}

export const capacityJ = (b: BatteryParams) => b.capacityKwh * 3.6e6;

/** Eq. 3: hydrogen mass for fuel-cell electrical energy P_FC·Δt. */
export function hydrogenForEnergyKg(fuelCellW: number, dtS: number, efficiency: number): number {
  return (fuelCellW * dtS) / (efficiency * LHV_H2_J_PER_KG);
}

export interface Allocation {
  pvUsedW: number;
  fuelCellW: number;
  /** Bus-side battery power, + discharge. */
  batteryW: number;
  unmetW: number;
  /** Surplus that could not be absorbed after shedding FC and curtailing PV (regen → friction brakes). */
  rejectedW: number;
  socNext: number;
}

/**
 * Bus power allocation for one step, given a fuel-cell command. Enforces Eq. 1:
 *   P_load = P_pv,used + P_FC + P_bat + P_unmet − P_rejected
 * and updates SOC with Eq. 2 written in the Eq. 1 sign convention (P_bat > 0 = discharge):
 *   SOC(t+Δt) = SOC(t) − (P_bat / η_dis) · Δt / C      for P_bat ≥ 0
 *   SOC(t+Δt) = SOC(t) + (−P_bat · η_ch) · Δt / C      for P_bat < 0
 * With η_ch = η_dis = 1 this is exactly the paper's Eq. 2 (sign flipped for consistency with Eq. 1).
 */
export function allocate(
  b: BatteryParams,
  capJ: number,
  soc: number,
  loadW: number,
  pvAvailableW: number,
  fuelCellCmdW: number,
  dtS: number,
): Allocation {
  let pvUsedW = pvAvailableW;
  let fuelCellW = fuelCellCmdW;
  const required = loadW - pvUsedW - fuelCellW;
  let batteryW = 0;
  let unmetW = 0;
  let rejectedW = 0;

  if (required > 0) {
    const energyLimitW = Math.max(0, soc - b.socMin) * capJ * b.dischargeEfficiency / dtS;
    batteryW = Math.min(required, b.maxDischargeW, energyLimitW);
    unmetW = required - batteryW;
  } else if (required < 0) {
    const surplus = -required;
    const headroomW = Math.max(0, b.socMax - soc) * capJ / (b.chargeEfficiency * dtS);
    const accepted = Math.min(surplus, b.maxChargeW, headroomW);
    let rejected = surplus - accepted;
    // Shed in order: fuel cell first (avoid wasting H₂), then curtail PV, remainder → friction brakes.
    const fcCut = Math.min(rejected, fuelCellW);
    fuelCellW -= fcCut;
    rejected -= fcCut;
    const pvCut = Math.min(rejected, pvUsedW);
    pvUsedW -= pvCut;
    rejected -= pvCut;
    rejectedW = rejected;
    batteryW = -accepted;
  }

  const dSoc = batteryW >= 0
    ? -(batteryW / b.dischargeEfficiency) * dtS / capJ
    : (-batteryW * b.chargeEfficiency) * dtS / capJ;
  // The power limits above already keep SOC within [socMin, socMax]; the clamp only
  // absorbs floating-point round-off at the boundaries.
  const socNext = Math.min(b.socMax, Math.max(b.socMin, soc + dSoc));
  return { pvUsedW, fuelCellW, batteryW, unmetW, rejectedW, socNext };
}

/** Fuel-cell command from the rule-based EMS (paper §VII-B plus documented baselines). */
export function ruleCommandW(
  inputs: SimulationInputs,
  state: EngineState,
  speedKmh: number,
  netLoadW: number,
  dtS: number,
): { cmdW: number; mode: Mode } {
  const { ems, fuelCell: fc } = inputs;
  if (state.soc < ems.socRecoveryLow) state.recovery = true;
  else if (state.soc >= ems.socRecoveryHigh) state.recovery = false;

  if (ems.strategy === 'battery_only' || fc.ratedPowerW <= 0 || state.hydrogenKg <= EPS) {
    return { cmdW: 0, mode: Mode.PvBattery };
  }
  const recovery = state.recovery;
  const wanted =
    ems.strategy === 'speed_threshold'
      ? speedKmh >= ems.speedThresholdKmh || recovery
      : netLoadW > 0 || recovery;
  if (!wanted) return { cmdW: 0, mode: Mode.PvBattery };

  const target = Math.min(fc.ratedPowerW, Math.max(fc.minPowerW, netLoadW + (recovery ? ems.recoveryChargeW : 0)));
  const ramped = Math.min(target, state.fuelCellW + fc.rampUpWps * dtS);
  return { cmdW: Math.max(0, ramped), mode: recovery ? Mode.Recovery : Mode.FuelCell };
}

function hydrogenLimitW(inputs: SimulationInputs, state: EngineState, dtS: number): number {
  return (state.hydrogenKg * inputs.fuelCell.efficiency * LHV_H2_J_PER_KG) / dtS;
}

export interface StepOut {
  loadW: number;
  pvAvailableW: number;
  alloc: Allocation;
  mode: Mode;
}

/**
 * One driving step between speed samples v0 → v1 (m/s), under irradiance G and ambient T.
 * If `fcCommandW` is given, it replaces the rule-based EMS (used by the DP optimiser).
 */
export function driveStep(
  inputs: SimulationInputs,
  capJ: number,
  state: EngineState,
  v0: number,
  v1: number,
  dtS: number,
  irradianceWm2: number,
  ambientC: number,
  ledger: Ledger,
  fcCommandW?: number,
): StepOut {
  const vMean = 0.5 * (v0 + v1);
  const accel = (v1 - v0) / dtS;
  const wheelW = wheelPowerW(inputs.vehicle, vMean, accel);
  const loadW = busLoadW(inputs.vehicle, wheelW);
  const pvAvailableW = inputs.ems.pvEnabled ? pvPowerW(inputs.pv, irradianceWm2, ambientC) : 0;
  const incidentW = inputs.ems.pvEnabled ? solarIncidentW(inputs.pv, irradianceWm2) : 0;

  let cmdW: number;
  let mode: Mode;
  if (fcCommandW !== undefined) {
    cmdW = fcCommandW;
    mode = Mode.Optimised;
  } else {
    ({ cmdW, mode } = ruleCommandW(inputs, state, vMean * 3.6, loadW - pvAvailableW, dtS));
  }
  cmdW = Math.min(cmdW, hydrogenLimitW(inputs, state, dtS));

  let alloc = allocate(inputs.battery, capJ, state.soc, loadW, pvAvailableW, cmdW, dtS);

  // Rule-based EMS fail-safe: if the battery cannot cover a transient, let the fuel cell
  // exceed its ramp limit (up to rated power and H₂ availability) rather than drop the load.
  if (fcCommandW === undefined && alloc.unmetW > EPS && inputs.ems.strategy !== 'battery_only'
      && inputs.fuelCell.ratedPowerW > 0 && state.hydrogenKg > EPS) {
    const ceiling = Math.min(inputs.fuelCell.ratedPowerW, hydrogenLimitW(inputs, state, dtS));
    const boosted = Math.min(ceiling, alloc.fuelCellW + alloc.unmetW);
    if (boosted > alloc.fuelCellW + EPS) {
      alloc = allocate(inputs.battery, capJ, state.soc, loadW, pvAvailableW, boosted, dtS);
      ledger.rampOverrideS += dtS;
      if (mode === Mode.PvBattery) mode = Mode.FuelCell;
    }
  }

  // Bookkeeping
  const h2 = hydrogenForEnergyKg(alloc.fuelCellW, dtS, inputs.fuelCell.efficiency);
  if (alloc.fuelCellW > EPS && state.fuelCellW <= EPS) ledger.fuelCellStarts += 1;
  if (alloc.fuelCellW > EPS) ledger.fuelCellOnS += dtS;
  state.fuelCellW = alloc.fuelCellW;
  state.hydrogenKg = Math.max(0, state.hydrogenKg - h2);
  state.soc = alloc.socNext;

  const tractionInputW = wheelW > 0 ? wheelW / inputs.vehicle.drivetrainEfficiency : 0;
  const regenToBusW = wheelW < 0 ? -wheelW * inputs.vehicle.regenEfficiency : 0;
  record(ledger, dtS, {
    incidentW, pvAvailableW, alloc, h2, tractionInputW, wheelTractionW: Math.max(0, wheelW),
    regenToBusW, auxW: inputs.vehicle.auxiliaryPowerW, battery: inputs.battery,
  });
  ledger.drivingS += dtS;
  ledger.distanceM += vMean * dtS;
  // Eq. 1 residual: sources − sinks on the bus.
  const residual = alloc.pvUsedW + alloc.fuelCellW + alloc.batteryW + alloc.unmetW - alloc.rejectedW - loadW;
  ledger.maxResidualW = Math.max(ledger.maxResidualW, Math.abs(residual));

  return { loadW, pvAvailableW, alloc, mode };
}

/**
 * Parked interval (duty mode). PV may charge the battery; no traction or auxiliary load.
 * The fuel cell is off. Uses the same allocation function with P_load = 0.
 */
export function parkedInterval(
  inputs: SimulationInputs,
  capJ: number,
  state: EngineState,
  durationS: number,
  irradianceWm2: number,
  ambientC: number,
  pvCharging: boolean,
  ledger: Ledger,
): void {
  if (durationS <= 0) return;
  const enabled = inputs.ems.pvEnabled && pvCharging;
  const pvAvailableW = enabled ? pvPowerW(inputs.pv, irradianceWm2, ambientC) : 0;
  const incidentW = enabled ? solarIncidentW(inputs.pv, irradianceWm2) : 0;
  const alloc = allocate(inputs.battery, capJ, state.soc, 0, pvAvailableW, 0, durationS);
  // SOC update over a long interval at constant power is exact for the piecewise-linear model
  // because allocate() caps power by the remaining headroom over the whole interval.
  state.soc = alloc.socNext;
  state.fuelCellW = 0;
  record(ledger, durationS, {
    incidentW, pvAvailableW, alloc, h2: 0, tractionInputW: 0, wheelTractionW: 0,
    regenToBusW: 0, auxW: 0, battery: inputs.battery,
  });
}

function record(
  ledger: Ledger,
  dtS: number,
  x: {
    incidentW: number; pvAvailableW: number; alloc: Allocation; h2: number; tractionInputW: number;
    wheelTractionW: number; regenToBusW: number; auxW: number; battery: BatteryParams;
  },
): void {
  const { alloc } = x;
  ledger.durationS += dtS;
  ledger.solarIncidentJ += x.incidentW * dtS;
  ledger.pvAvailableJ += x.pvAvailableW * dtS;
  ledger.pvUsedJ += alloc.pvUsedW * dtS;
  ledger.fuelCellJ += alloc.fuelCellW * dtS;
  ledger.hydrogenKg += x.h2;
  if (alloc.batteryW >= 0) {
    ledger.batteryDischargeBusJ += alloc.batteryW * dtS;
    ledger.batteryDischargeCellJ += (alloc.batteryW / x.battery.dischargeEfficiency) * dtS;
  } else {
    ledger.batteryChargeBusJ += -alloc.batteryW * dtS;
    ledger.batteryChargeCellJ += -alloc.batteryW * x.battery.chargeEfficiency * dtS;
  }
  ledger.regenToBusJ += x.regenToBusW * dtS;
  ledger.regenRejectedJ += alloc.rejectedW * dtS;
  ledger.tractionInputJ += x.tractionInputW * dtS;
  ledger.wheelTractionJ += x.wheelTractionW * dtS;
  ledger.auxiliaryJ += x.auxW * dtS;
  ledger.unmetJ += alloc.unmetW * dtS;
  if (alloc.unmetW > 1e-6) ledger.unmetS += dtS;
}

export function addLedgers(a: Ledger, b: Ledger): Ledger {
  const out = emptyLedger();
  for (const k of Object.keys(out) as (keyof Ledger)[]) {
    out[k] = k === 'maxResidualW' ? Math.max(a[k], b[k]) : a[k] + b[k];
  }
  return out;
}

/** a − b for every additive ledger field (maxResidualW keeps a's value). */
export function subLedgers(a: Ledger, b: Ledger): Ledger {
  const out = emptyLedger();
  for (const k of Object.keys(out) as (keyof Ledger)[]) {
    out[k] = k === 'maxResidualW' ? a[k] : a[k] - b[k];
  }
  return out;
}
