import { PARAMETER_DEFS, getParam } from './parameters';
import type { DriveCycle, DutyConfig, SimulationInputs, StrategyKey } from './types';

export interface ValidationIssue {
  path: string;
  message: string;
}

export class ValidationError extends Error {
  constructor(public issues: ValidationIssue[]) {
    super(`Invalid inputs: ${issues.map((i) => `${i.path}: ${i.message}`).join('; ')}`);
    this.name = 'ValidationError';
  }
}

const STRATEGIES: StrategyKey[] = ['speed_threshold', 'fc_load_following', 'battery_only'];

export function validateInputs(inputs: SimulationInputs): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const def of PARAMETER_DEFS) {
    const v = getParam(inputs, def.path);
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      issues.push({ path: def.path, message: 'must be a finite number' });
    } else if (v < def.min || v > def.max) {
      issues.push({ path: def.path, message: `must be between ${def.min} and ${def.max} ${def.unit}` });
    }
  }
  const { battery: b, fuelCell: fc, ems, vehicle } = inputs;
  if (!(b.socMin < b.socMax)) issues.push({ path: 'battery.socMin', message: 'minimum SOC must be below maximum SOC' });
  if (b.socInitial < b.socMin || b.socInitial > b.socMax)
    issues.push({ path: 'battery.socInitial', message: 'initial SOC must lie within [min, max]' });
  if (fc.minPowerW > fc.ratedPowerW)
    issues.push({ path: 'fuelCell.minPowerW', message: 'minimum on-power cannot exceed rated power' });
  if (!(ems.socRecoveryLow < ems.socRecoveryHigh))
    issues.push({ path: 'ems.socRecoveryLow', message: 'recovery entry SOC must be below exit SOC' });
  if (ems.socRecoveryHigh > b.socMax)
    issues.push({ path: 'ems.socRecoveryHigh', message: 'recovery exit SOC must not exceed maximum SOC' });
  if (vehicle.drivetrainEfficiency <= 0) issues.push({ path: 'vehicle.drivetrainEfficiency', message: 'must be > 0' });
  if (!STRATEGIES.includes(ems.strategy)) issues.push({ path: 'ems.strategy', message: 'unknown strategy' });
  if (typeof ems.pvEnabled !== 'boolean') issues.push({ path: 'ems.pvEnabled', message: 'must be boolean' });
  return issues;
}

export function validateCycle(cycle: DriveCycle): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (cycle.speedKmh.length < 2) issues.push({ path: 'cycle', message: 'needs at least two samples' });
  if (!(cycle.sampleIntervalS > 0)) issues.push({ path: 'cycle.sampleIntervalS', message: 'must be > 0' });
  for (let i = 0; i < cycle.speedKmh.length; i++) {
    const v = cycle.speedKmh[i]!;
    if (!Number.isFinite(v) || v < 0 || v > 250) {
      issues.push({ path: `cycle.speedKmh[${i}]`, message: 'speed must be within 0–250 km/h' });
      break;
    }
  }
  return issues;
}

export function validateDuty(cfg: DutyConfig): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cfg.startDate) || Number.isNaN(Date.parse(`${cfg.startDate}T00:00:00Z`)))
    issues.push({ path: 'duty.startDate', message: 'must be an ISO date YYYY-MM-DD' });
  if (!Number.isInteger(cfg.days) || cfg.days < 1 || cfg.days > 31)
    issues.push({ path: 'duty.days', message: 'must be an integer between 1 and 31' });
  if (!(cfg.irradianceScale >= 0 && cfg.irradianceScale <= 1.5))
    issues.push({ path: 'duty.irradianceScale', message: 'must be between 0 and 1.5' });
  if (!(cfg.temperatureOffsetC >= -15 && cfg.temperatureOffsetC <= 15))
    issues.push({ path: 'duty.temperatureOffsetC', message: 'must be between −15 and +15 °C' });
  if (!(cfg.refuelBelowFraction >= 0 && cfg.refuelBelowFraction <= 1))
    issues.push({ path: 'duty.refuelBelowFraction', message: 'must be between 0 and 1' });
  return issues;
}

export function assertValid(issues: ValidationIssue[]): void {
  if (issues.length) throw new ValidationError(issues);
}
