import { METRIC_BY_KEY } from '../model/metrics';

export function fmt(v: number | null | undefined, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  if (abs !== 0 && (abs < 10 ** -digits || abs >= 1e7)) return v.toExponential(2);
  return v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function fmtMetric(key: string, v: number | null | undefined): string {
  return fmt(v, METRIC_BY_KEY.get(key)?.digits ?? 2);
}

export function unitOf(key: string): string {
  const u = METRIC_BY_KEY.get(key)?.unit ?? '';
  return u === '–' || u === 'count' ? '' : u;
}

/** Absolute and relative change. Relative change is undefined when the baseline is ~0. */
export function delta(base: number | null | undefined, v: number | null | undefined) {
  if (base == null || v == null || !Number.isFinite(base) || !Number.isFinite(v)) return { abs: null, pct: null };
  return { abs: v - base, pct: Math.abs(base) > 1e-9 ? (100 * (v - base)) / Math.abs(base) : null };
}

export const fmtDuration = (s: number) => {
  if (!Number.isFinite(s)) return '—';
  if (s < 90) return `${Math.round(s)} s`;
  if (s < 5400) return `${(s / 60).toFixed(1)} min`;
  return `${(s / 3600).toFixed(1)} h`;
};

export const shortHash = (h: string) => h.slice(0, 10);
