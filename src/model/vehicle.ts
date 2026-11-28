import { AIR_DENSITY, GRAVITY } from './constants';
import type { VehicleParams } from './types';

/**
 * Longitudinal road-load model (standard textbook formulation, e.g. Guzzella &
 * Sciarretta, "Vehicle Propulsion Systems"). Not specified in the paper — it is
 * the engineering link from a drive cycle to P_load in Eq. 1.
 *
 * Returns wheel power in W for one step with mean speed vMs and acceleration aMs2.
 */
export function wheelPowerW(v: VehicleParams, vMs: number, aMs2: number): number {
  const theta = Math.atan(v.gradePercent / 100);
  const inertia = v.massKg * aMs2;
  const rolling = vMs > 0 ? v.massKg * GRAVITY * v.rollingResistance * Math.cos(theta) : 0;
  const aero = 0.5 * AIR_DENSITY * v.dragCoefficient * v.frontalAreaM2 * vMs * vMs;
  const grade = v.massKg * GRAVITY * Math.sin(theta);
  return (inertia + rolling + aero + grade) * vMs;
}

/**
 * DC-bus demand (P_load in Eq. 1). Positive = power required from sources.
 * Negative = regenerated power offered to the bus.
 */
export function busLoadW(v: VehicleParams, wheelW: number): number {
  const traction = wheelW >= 0 ? wheelW / v.drivetrainEfficiency : wheelW * v.regenEfficiency;
  return traction + v.auxiliaryPowerW;
}
