import { getParam, setParam, type ParamPath } from './parameters';
import { simulateTrip } from './trip';
import type { DriveCycle, Metrics, SimulationInputs, StrategyKey } from './types';

export interface StrategyVariant {
  key: string;
  label: string;
  note: string;
  apply: (inputs: SimulationInputs) => SimulationInputs;
}

const withEms = (patch: Partial<SimulationInputs['ems']>) => (i: SimulationInputs): SimulationInputs => ({
  ...i, ems: { ...i.ems, ...patch },
});

export const STRATEGY_VARIANTS: StrategyVariant[] = [
  { key: 'paper_rule', label: 'Speed-threshold EMS (paper)', note: 'Paper §VII-B rule at the configured threshold.',
    apply: withEms({ strategy: 'speed_threshold' as StrategyKey, pvEnabled: true }) },
  { key: 'paper_rule_no_pv', label: 'Speed-threshold, PV off', note: 'Same rule with PV disabled — isolates the solar contribution.',
    apply: withEms({ strategy: 'speed_threshold' as StrategyKey, pvEnabled: false }) },
  { key: 'fc_following', label: 'FC load-following', note: 'Engineering baseline: fuel cell tracks net load at all speeds (FCEV-like).',
    apply: withEms({ strategy: 'fc_load_following' as StrategyKey }) },
  { key: 'battery_only', label: 'Battery + PV only', note: 'Engineering baseline: fuel cell never runs (charge depleting).',
    apply: withEms({ strategy: 'battery_only' as StrategyKey }) },
];

export function compareStrategies(inputs: SimulationInputs, cycle: DriveCycle) {
  return STRATEGY_VARIANTS.map((v) => {
    const vi = v.apply(inputs);
    const r = simulateTrip(vi, cycle);
    return { key: v.key, label: v.label, note: v.note, inputs: vi, metrics: r.metrics };
  });
}

export interface SweepRow {
  value: number;
  metrics: Metrics;
  pareto: boolean;
}

/** One-at-a-time parameter sweep with all other inputs held fixed. */
export function sweepParameter(
  inputs: SimulationInputs,
  cycle: DriveCycle,
  path: ParamPath,
  values: number[],
  pareto?: { x: string; y: string },
): SweepRow[] {
  const rows: SweepRow[] = values.map((value) => ({
    value,
    metrics: simulateTrip(setParam(inputs, path, value), cycle).metrics,
    pareto: false,
  }));
  if (pareto) markPareto(rows, pareto.x, pareto.y);
  return rows;
}

/** Marks rows not dominated in (x, y), both minimised. Rows with null metrics are excluded. */
export function markPareto(rows: SweepRow[], x: string, y: string): void {
  for (const r of rows) {
    const rx = r.metrics[x];
    const ry = r.metrics[y];
    if (rx == null || ry == null) { r.pareto = false; continue; }
    r.pareto = !rows.some((o) => {
      const ox = o.metrics[x];
      const oy = o.metrics[y];
      return o !== r && ox != null && oy != null && ox <= rx && oy <= ry && (ox < rx || oy < ry);
    });
  }
}

export function linspace(a: number, b: number, n: number): number[] {
  if (n <= 1) return [a];
  return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
}

export { getParam };
