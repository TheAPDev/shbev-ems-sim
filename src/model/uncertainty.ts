import { PARAMETER_DEFS, getParam, setParam, type ParamPath } from './parameters';
import { simulateDuty } from './duty';
import { simulateTrip } from './trip';
import type { DriveCycle, DutyConfig, Metrics, ScheduledTrip, SimulationInputs, WeatherWindow } from './types';

export type Progress = (fraction: number) => void;

/** mulberry32 — small, fast, seedable PRNG. Same seed ⇒ same sequence on every platform. */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Summary {
  n: number;
  mean: number;
  sd: number;
  min: number;
  p5: number;
  p25: number;
  p50: number;
  p75: number;
  p95: number;
  max: number;
}

/** Linear-interpolation percentile (type 7), p in [0, 1]. */
export function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return Number.NaN;
  const h = (sorted.length - 1) * p;
  const lo = Math.floor(h);
  const hi = Math.ceil(h);
  return sorted[lo]! + (h - lo) * (sorted[hi]! - sorted[lo]!);
}

export function summarize(values: number[]): Summary {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  const n = v.length;
  const mean = v.reduce((a, b) => a + b, 0) / (n || 1);
  const sd = n > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0;
  return {
    n, mean, sd, min: v[0] ?? NaN, p5: percentile(v, 0.05), p25: percentile(v, 0.25), p50: percentile(v, 0.5),
    p75: percentile(v, 0.75), p95: percentile(v, 0.95), max: v[n - 1] ?? NaN,
  };
}

export function histogram(values: number[], bins = 20): { lo: number; hi: number; count: number }[] {
  const v = values.filter(Number.isFinite);
  if (!v.length) return [];
  let lo = Math.min(...v), hi = Math.max(...v);
  if (hi === lo) { lo -= 0.5; hi += 0.5; }
  const w = (hi - lo) / bins;
  const out = Array.from({ length: bins }, (_, i) => ({ lo: lo + i * w, hi: lo + (i + 1) * w, count: 0 }));
  for (const x of v) out[Math.min(bins - 1, Math.floor((x - lo) / w))]!.count++;
  return out;
}

/** Spearman rank correlation. */
export function spearman(x: number[], y: number[]): number {
  const rank = (a: number[]) => {
    const idx = a.map((v, i) => [v, i] as const).sort((p, q) => p[0] - q[0]);
    const r = new Array<number>(a.length);
    for (let i = 0; i < idx.length;) {
      let j = i;
      while (j + 1 < idx.length && idx[j + 1]![0] === idx[i]![0]) j++;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) r[idx[k]![1]] = avg;
      i = j + 1;
    }
    return r;
  };
  const rx = rank(x), ry = rank(y);
  const n = x.length;
  const mx = rx.reduce((a, b) => a + b, 0) / n, my = ry.reduce((a, b) => a + b, 0) / n;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) { num += (rx[i]! - mx) * (ry[i]! - my); dx += (rx[i]! - mx) ** 2; dy += (ry[i]! - my) ** 2; }
  return dx > 0 && dy > 0 ? num / Math.sqrt(dx * dy) : 0;
}

// ---------------------------------------------------------------- one-at-a-time sensitivity

export interface SensitivitySpec { path: ParamPath; low: number; high: number }
export interface SensitivityRow {
  path: ParamPath;
  label: string;
  base: number;
  low: number;
  high: number;
  outLow: Metrics;
  outHigh: Metrics;
}

/** One-at-a-time (local) sensitivity: each parameter set to its low and high value, all others at baseline. */
export function oatSensitivity(inputs: SimulationInputs, cycle: DriveCycle, specs: SensitivitySpec[], onProgress?: Progress) {
  const base = simulateTrip(inputs, cycle).metrics;
  const rows: SensitivityRow[] = specs.map((s, i) => {
    const def = PARAMETER_DEFS.find((d) => d.path === s.path)!;
    const clamp = (v: number) => Math.min(def.max, Math.max(def.min, v));
    const low = clamp(s.low), high = clamp(s.high);
    const outLow = simulateTrip(setParam(inputs, s.path, low), cycle).metrics;
    const outHigh = simulateTrip(setParam(inputs, s.path, high), cycle).metrics;
    onProgress?.((i + 1) / specs.length);
    return { path: s.path, label: def.label, base: getParam(inputs, s.path), low, high, outLow, outHigh };
  });
  return { base, rows };
}

// ---------------------------------------------------------------- Monte Carlo over assumed parameter distributions

export type Distribution =
  | { kind: 'uniform'; low: number; high: number }
  | { kind: 'triangular'; low: number; mode: number; high: number };

export interface McSpec { path: ParamPath; dist: Distribution }

function sample(d: Distribution, u: number): number {
  if (d.kind === 'uniform') return d.low + u * (d.high - d.low);
  const { low: a, mode: c, high: b } = d;
  const f = (c - a) / (b - a);
  return u < f ? a + Math.sqrt(u * (b - a) * (c - a)) : b - Math.sqrt((1 - u) * (b - a) * (b - c));
}

export interface McResult {
  seed: number;
  n: number;
  samples: { inputs: Record<string, number>; outputs: Metrics }[];
  failures: number;
}

/**
 * Seeded Monte Carlo propagation of ASSUMED parameter distributions through a trip simulation.
 * This expresses sensitivity to stated assumptions; it is not empirically established uncertainty.
 */
export function monteCarloParams(
  inputs: SimulationInputs, cycle: DriveCycle, specs: McSpec[], n: number, seed: number, onProgress?: Progress,
): McResult {
  if (!Number.isInteger(n) || n < 10 || n > 2000) throw new Error('Monte Carlo sample count must be an integer between 10 and 2000');
  for (const s of specs) {
    const d = s.dist;
    if (!(d.high > d.low)) throw new Error(`${s.path}: high must exceed low`);
    if (d.kind === 'triangular' && !(d.mode >= d.low && d.mode <= d.high)) throw new Error(`${s.path}: mode must lie within [low, high]`);
    const def = PARAMETER_DEFS.find((x) => x.path === s.path)!;
    if (d.low < def.min || d.high > def.max) throw new Error(`${s.path}: distribution must stay within ${def.min}–${def.max} ${def.unit}`);
  }
  const rand = prng(seed);
  const samples: McResult['samples'] = [];
  let failures = 0;
  for (let i = 0; i < n; i++) {
    let x = inputs;
    const drawn: Record<string, number> = {};
    for (const s of specs) {
      const v = sample(s.dist, rand());
      drawn[s.path] = v;
      x = setParam(x, s.path, v);
    }
    try {
      samples.push({ inputs: drawn, outputs: simulateTrip(x, cycle).metrics });
    } catch {
      failures++; // e.g. a drawn combination violates a cross-parameter constraint
    }
    if (i % 10 === 9) onProgress?.((i + 1) / n);
  }
  return { seed, n, samples, failures };
}

// ---------------------------------------------------------------- empirical weather variability (all observed days)

export interface DayOutcome { date: string; trips: number; dailyGhiKwhM2: number; metrics: Metrics }

/**
 * Simulates every day of the observed weather year independently (same initial state each day),
 * driving that date's scheduled trips. The spread across days reflects observed day-to-day
 * weather variability combined with the (synthetic) schedule — it is an empirical distribution
 * of the inputs, not a parameter uncertainty.
 */
export function weatherYear(
  inputs: SimulationInputs, base: DutyConfig, weather: WeatherWindow, trips: ScheduledTrip[], cycles: Map<string, DriveCycle>, onProgress?: Progress,
): DayOutcome[] {
  const days = Math.floor(weather.tsLocal.length / 24);
  const byDate = new Map<string, ScheduledTrip[]>();
  for (const t of trips) byDate.set(t.date, [...(byDate.get(t.date) ?? []), t]);
  const out: DayOutcome[] = [];
  for (let d = 0; d < days; d++) {
    const date = weather.tsLocal[d * 24]!.slice(0, 10);
    const w: WeatherWindow = {
      tsLocal: weather.tsLocal.slice(d * 24, d * 24 + 24),
      ghiWm2: weather.ghiWm2.slice(d * 24, d * 24 + 24),
      tempC: weather.tempC.slice(d * 24, d * 24 + 24),
    };
    const dayTrips = byDate.get(date) ?? [];
    const r = simulateDuty(inputs, { ...base, startDate: date, days: 1, refuelBelowFraction: 0 }, w, dayTrips, cycles);
    const ghi = w.ghiWm2.reduce((a: number, b) => a + (b ?? 0), 0) / 1000;
    out.push({ date, trips: dayTrips.length, dailyGhiKwhM2: ghi * base.irradianceScale, metrics: r.metrics });
    if (d % 10 === 9) onProgress?.((d + 1) / days);
  }
  return out;
}
