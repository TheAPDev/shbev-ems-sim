import { LHV_H2_J_PER_KG } from './constants';
import { allocate, capacityJ, initialState } from './engine';
import { pvPowerW } from './pv';
import { simulateTrip } from './trip';
import { assertValid, validateCycle, validateInputs } from './validate';
import { busLoadW, wheelPowerW } from './vehicle';
import type { DriveCycle, SimulationInputs, TripResult } from './types';

/**
 * EXPERIMENTAL — offline optimal dispatch by deterministic dynamic programming (Bellman recursion).
 *
 * The paper lists optimisation-based EMS (dynamic programming, MPC) as a family (§III-A) and states
 * that "minimising J subject to (1)–(3) and physical limits defines the optimal allocation policy"
 * (§VI-D) but gives no algorithm. This module computes that policy for a *known* drive cycle:
 *
 *   min Σₖ [ α·Eₖ + β·Hₖ + γ·Cₖ + δ·Dₖ + λ_u·Unmetₖ ]   s.t. Eq. 1–3, battery/FC limits,
 *   terminal constraint SOC_N ≥ SOC_0 (charge-sustaining, soft with penalty λ_T).
 *
 * State: SOC on a uniform grid (linear interpolation of cost-to-go). Control: fuel-cell power from
 * {0} ∪ linspace(P_min, P_rated, K). It is a non-causal benchmark (requires the full future speed
 * trace) and ignores the fuel-cell ramp-rate limit, so it is an approximate lower bound for the
 * rule-based EMS under the same J — not an implementable controller.
 */
export interface DpOptions {
  socGridPoints: number;
  fcLevels: number;
  /** Penalty per kWh of unmet demand (in J units). */
  unmetPenaltyPerKwh: number;
  /** Penalty per kWh of terminal SOC deficit (in J units). */
  terminalPenaltyPerKwh: number;
}

export const DEFAULT_DP: DpOptions = {
  socGridPoints: 121,
  fcLevels: 21,
  unmetPenaltyPerKwh: 1000,
  terminalPenaltyPerKwh: 1000,
};

export interface DpResult {
  result: TripResult;
  schedule: Float64Array;
  predictedCost: number;
  options: DpOptions;
  evaluations: number;
}

export function optimiseTrip(inputs: SimulationInputs, cycle: DriveCycle, options: Partial<DpOptions> = {}): DpResult {
  assertValid([...validateInputs(inputs), ...validateCycle(cycle)]);
  const o = { ...DEFAULT_DP, ...options };
  const { alpha, beta, gamma, delta, hydrogenPricePerKg } = inputs.cost;
  if (alpha + beta + gamma + delta <= 0) throw new Error('DP needs at least one positive weight in J');
  if (o.socGridPoints < 3 || o.fcLevels < 1) throw new Error('DP grid too coarse');

  const b = inputs.battery;
  const capJ = capacityJ(b);
  const dt = cycle.sampleIntervalS;
  const n = cycle.speedKmh.length - 1;
  const N = o.socGridPoints;
  const socLo = b.socMin;
  const socHi = b.socMax;
  const dSoc = (socHi - socLo) / (N - 1);
  const grid = Float64Array.from({ length: N }, (_, i) => socLo + i * dSoc);

  const fc = inputs.fuelCell;
  const controls: number[] = [0];
  if (fc.ratedPowerW > 0 && inputs.ems.strategy !== 'battery_only') {
    for (let j = 0; j < o.fcLevels; j++) {
      controls.push(o.fcLevels === 1 ? fc.ratedPowerW : fc.minPowerW + (j * (fc.ratedPowerW - fc.minPowerW)) / (o.fcLevels - 1));
    }
  }

  const loadW = new Float64Array(n);
  const pvW = inputs.ems.pvEnabled ? pvPowerW(inputs.pv, inputs.pv.irradianceWm2, inputs.pv.ambientTempC) : 0;
  for (let k = 0; k < n; k++) {
    const v0 = cycle.speedKmh[k]! / 3.6;
    const v1 = cycle.speedKmh[k + 1]! / 3.6;
    loadW[k] = busLoadW(inputs.vehicle, wheelPowerW(inputs.vehicle, 0.5 * (v0 + v1), (v1 - v0) / dt));
  }

  const soc0 = initialState(inputs).soc;
  const capKwh = b.capacityKwh;
  // V[k*N + i] = optimal cost-to-go from grid point i at step k.
  const V = new Float64Array((n + 1) * N);
  for (let i = 0; i < N; i++) {
    const deficit = Math.max(0, soc0 - grid[i]! - 1e-6);
    V[n * N + i] = o.terminalPenaltyPerKwh * deficit * capKwh;
  }

  const interp = (k: number, soc: number): number => {
    const x = (soc - socLo) / dSoc;
    const i = Math.min(N - 2, Math.max(0, Math.floor(x)));
    const w = Math.min(1, Math.max(0, x - i));
    return (1 - w) * V[k * N + i]! + w * V[k * N + i + 1]!;
  };

  const stage = (k: number, soc: number, u: number) => {
    const a = allocate(b, capJ, soc, loadW[k]!, pvW, u, dt);
    const h2 = (a.fuelCellW * dt) / (fc.efficiency * LHV_H2_J_PER_KG);
    const E = ((a.pvUsedW + a.fuelCellW + Math.max(0, a.batteryW)) * dt) / 3.6e6;
    const cellJ = a.batteryW >= 0 ? (a.batteryW / b.dischargeEfficiency) * dt : -a.batteryW * b.chargeEfficiency * dt;
    const D = cellJ / (2 * capJ);
    const unmetKwh = (a.unmetW * dt) / 3.6e6;
    const cost = alpha * E + beta * h2 + gamma * h2 * hydrogenPricePerKg + delta * D + o.unmetPenaltyPerKwh * unmetKwh;
    return { cost, next: a.socNext };
  };

  let evaluations = 0;
  for (let k = n - 1; k >= 0; k--) {
    for (let i = 0; i < N; i++) {
      let best = Infinity;
      for (const u of controls) {
        const s = stage(k, grid[i]!, u);
        const total = s.cost + interp(k + 1, s.next);
        evaluations++;
        if (total < best) best = total;
      }
      V[k * N + i] = best;
    }
  }

  // Forward pass from the true (off-grid) SOC, re-optimising each step against V.
  const schedule = new Float64Array(n);
  let soc = soc0;
  for (let k = 0; k < n; k++) {
    let best = Infinity;
    let bestU = 0;
    let bestNext = soc;
    for (const u of controls) {
      const s = stage(k, soc, u);
      const total = s.cost + interp(k + 1, s.next);
      if (total < best - 1e-12) {
        best = total;
        bestU = u;
        bestNext = s.next;
      }
    }
    schedule[k] = bestU;
    soc = bestNext;
  }

  const result = simulateTrip(inputs, cycle, { fcSchedule: schedule });
  return { result, schedule, predictedCost: interp(0, soc0), options: o, evaluations };
}
