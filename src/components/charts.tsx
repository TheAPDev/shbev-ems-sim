import { scaleBand, scaleLinear } from 'd3-scale';
import { area, curveStepAfter, line } from 'd3-shape';
import { useCallback, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { fmt } from '../lib/format';

export interface Series {
  key: string;
  label: string;
  color: string;
  values: ArrayLike<number>;
  kind?: 'line' | 'area' | 'step';
  dashed?: boolean;
  /** Format for the hover readout. */
  digits?: number;
  unit?: string;
}

const M = { t: 8, r: 12, b: 24, l: 52 };

/** Measures the container width with a ResizeObserver; returns a callback ref and the width. */
function useWidth(): [(el: HTMLDivElement | null) => void, number] {
  const [w, setW] = useState(720);
  const obs = useRef<ResizeObserver | null>(null);
  const setRef = useCallback((el: HTMLDivElement | null) => {
    obs.current?.disconnect();
    if (!el || typeof ResizeObserver === 'undefined') return;
    obs.current = new ResizeObserver((e) => setW(Math.max(280, Math.floor(e[0]!.contentRect.width))));
    obs.current.observe(el);
  }, []);
  return [setRef, w];
}

function niceTicks(lo: number, hi: number, n: number) {
  return scaleLinear().domain([lo, hi]).nice(n).ticks(n);
}

/**
 * Time-series chart (shared x). Values are plotted exactly as computed — no smoothing or interpolation
 * beyond straight segments between samples (or steps for step series).
 */
export function TimeChart(props: {
  x: ArrayLike<number>;
  series: Series[];
  height?: number;
  yLabel: string;
  xFormat: (v: number) => string;
  yDomain?: [number, number];
  hover: number | null;
  onHover: (i: number | null) => void;
  zeroLine?: boolean;
  ariaLabel: string;
}) {
  const { x, series, height = 180, yLabel, xFormat, hover, onHover } = props;
  const [ref, width] = useWidth();
  const n = x.length;
  const xs = useMemo(() => scaleLinear().domain([x[0] ?? 0, x[n - 1] ?? 1]).range([M.l, width - M.r]), [x, n, width]);
  const [y0, y1] = useMemo(() => {
    if (props.yDomain) return props.yDomain;
    let lo = Infinity, hi = -Infinity;
    for (const s of series) for (let i = 0; i < s.values.length; i++) {
      const v = s.values[i]!;
      if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
    }
    if (!Number.isFinite(lo)) return [0, 1] as [number, number];
    if (lo > 0) lo = 0;
    if (hi === lo) hi = lo + 1;
    return [lo, hi] as [number, number];
  }, [series, props.yDomain]);
  const ys = useMemo(() => scaleLinear().domain([y0, y1]).nice(5).range([height - M.b, M.t]), [y0, y1, height]);
  const clipId = useId();

  const paths = useMemo(() => series.map((s) => {
    const idx = Array.from({ length: Math.min(n, s.values.length) }, (_, i) => i);
    if (s.kind === 'area') {
      return area<number>().x((i) => xs(x[i]!)).y0(ys(0)).y1((i) => ys(s.values[i]!)).curve(curveStepAfter)(idx) ?? '';
    }
    const g = line<number>().x((i) => xs(x[i]!)).y((i) => ys(s.values[i]!)).defined((i) => Number.isFinite(s.values[i]!));
    if (s.kind === 'step') g.curve(curveStepAfter);
    return g(idx) ?? '';
  }), [series, n, xs, ys, x]);

  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * width;
    const xv = xs.invert(px);
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (x[mid]! < xv) lo = mid; else hi = mid; }
    onHover(Math.abs(x[lo]! - xv) <= Math.abs(x[hi]! - xv) ? lo : hi);
  };

  const yt = ys.ticks(5);
  const xt = niceTicks(x[0] ?? 0, x[n - 1] ?? 1, Math.max(3, Math.floor(width / 110)));

  return (
    <div ref={ref}>
      <svg className="chart" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={props.ariaLabel}
        onPointerMove={move} onPointerLeave={() => onHover(null)}>
        <defs><clipPath id={clipId}><rect x={M.l} y={M.t} width={width - M.l - M.r} height={height - M.t - M.b} /></clipPath></defs>
        <g className="grid">{yt.map((t) => <line key={t} x1={M.l} x2={width - M.r} y1={ys(t)} y2={ys(t)} />)}</g>
        <g className="axis">
          {yt.map((t) => <text key={t} x={M.l - 6} y={ys(t)} dy="0.32em" textAnchor="end">{fmt(t, Math.abs(y1 - y0) < 5 ? 1 : 0)}</text>)}
          {xt.map((t) => <text key={t} x={xs(t)} y={height - 6} textAnchor="middle">{xFormat(t)}</text>)}
          <text x={8} y={M.t + 2} transform={`rotate(-90 8 ${M.t + 2})`} textAnchor="end" dy="0.7em">{yLabel}</text>
          <line x1={M.l} x2={width - M.r} y1={height - M.b} y2={height - M.b} />
        </g>
        {props.zeroLine && y0 < 0 && <line x1={M.l} x2={width - M.r} y1={ys(0)} y2={ys(0)} stroke="var(--rule-strong)" />}
        <g clipPath={`url(#${clipId})`}>
          {series.map((s, i) => s.kind === 'area'
            ? <path key={s.key} d={paths[i]} fill={s.color} fillOpacity={0.22} stroke={s.color} strokeWidth={1} />
            : <path key={s.key} d={paths[i]} fill="none" stroke={s.color} strokeWidth={1.4} strokeDasharray={s.dashed ? '4 3' : undefined} />)}
        </g>
        {hover != null && hover < n && (
          <g>
            <line className="hover-line" x1={xs(x[hover]!)} x2={xs(x[hover]!)} y1={M.t} y2={height - M.b} />
            {series.map((s) => Number.isFinite(s.values[hover]!) &&
              <circle key={s.key} cx={xs(x[hover]!)} cy={ys(s.values[hover]!)} r={2.6} fill={s.color} />)}
          </g>
        )}
      </svg>
      <div className="readout" aria-live="polite">
        {hover != null && hover < n ? (
          <>
            <span><b>{xFormat(x[hover]!)}</b></span>
            {series.map((s) => <span key={s.key}><i className="swatch" style={{ background: s.color }} />{s.label} <b>{fmt(s.values[hover]!, s.digits ?? 2)}</b>{s.unit ? ` ${s.unit}` : ''}</span>)}
          </>
        ) : <span className="muted">Hover the chart to read exact values.</span>}
      </div>
    </div>
  );
}

export function Legend({ items }: { items: { label: string; color: string; dashed?: boolean }[] }) {
  return (
    <div className="legend">
      {items.map((i) => (
        <span key={i.label}>
          <svg width="16" height="8" aria-hidden><line x1="0" x2="16" y1="4" y2="4" stroke={i.color} strokeWidth="2" strokeDasharray={i.dashed ? '4 3' : undefined} /></svg>
          {i.label}
        </span>
      ))}
    </div>
  );
}

/** Stacked bars (e.g. hourly energy by source). Positive stack above zero, negative below. */
export function StackedBars(props: {
  labels: string[];
  positive: Series[];
  negative?: Series[];
  height?: number;
  yLabel: string;
  tickEvery?: number;
  hover: number | null;
  onHover: (i: number | null) => void;
  ariaLabel: string;
  labelFormat?: (l: string) => string;
}) {
  const { labels, positive, negative = [], height = 200, hover, onHover } = props;
  const [ref, width] = useWidth();
  const n = labels.length;
  const xs = useMemo(() => scaleBand<number>().domain(labels.map((_, i) => i)).range([M.l, width - M.r]).paddingInner(0.15), [labels, width]);
  const { hi, lo } = useMemo(() => {
    let hi = 0, lo = 0;
    for (let i = 0; i < n; i++) {
      let p = 0, q = 0;
      for (const s of positive) p += Math.max(0, s.values[i] ?? 0);
      for (const s of negative) q += Math.max(0, s.values[i] ?? 0);
      hi = Math.max(hi, p); lo = Math.max(lo, q);
    }
    return { hi: hi || 1, lo };
  }, [positive, negative, n]);
  const ys = useMemo(() => scaleLinear().domain([-lo, hi]).nice(5).range([height - M.b, M.t]), [lo, hi, height]);
  const every = props.tickEvery ?? Math.max(1, Math.ceil(n / Math.floor(width / 70)));
  const bw = xs.bandwidth();

  const rects: ReactNode[] = [];
  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (const s of positive) {
      const v = Math.max(0, s.values[i] ?? 0);
      if (v > 0) rects.push(<rect key={`${s.key}${i}`} x={xs(i)} width={bw} y={ys(acc + v)} height={ys(acc) - ys(acc + v)} fill={s.color} />);
      acc += v;
    }
    acc = 0;
    for (const s of negative) {
      const v = Math.max(0, s.values[i] ?? 0);
      if (v > 0) rects.push(<rect key={`${s.key}${i}`} x={xs(i)} width={bw} y={ys(-acc)} height={ys(-acc - v) - ys(-acc)} fill={s.color} fillOpacity={0.75} />);
      acc += v;
    }
  }

  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * width;
    const step = xs.step();
    const i = Math.floor((px - M.l) / step);
    onHover(i >= 0 && i < n ? i : null);
  };

  return (
    <div ref={ref}>
      <svg className="chart" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={props.ariaLabel}
        onPointerMove={move} onPointerLeave={() => onHover(null)}>
        <g className="grid">{ys.ticks(5).map((t) => <line key={t} x1={M.l} x2={width - M.r} y1={ys(t)} y2={ys(t)} />)}</g>
        <g className="axis">
          {ys.ticks(5).map((t) => <text key={t} x={M.l - 6} y={ys(t)} dy="0.32em" textAnchor="end">{fmt(Math.abs(t), hi < 5 ? 1 : 0)}</text>)}
          {labels.map((l, i) => i % every === 0 && <text key={i} x={(xs(i) ?? 0) + bw / 2} y={height - 6} textAnchor="middle">{props.labelFormat ? props.labelFormat(l) : l}</text>)}
          <text x={8} y={M.t + 2} transform={`rotate(-90 8 ${M.t + 2})`} textAnchor="end" dy="0.7em">{props.yLabel}</text>
          <line x1={M.l} x2={width - M.r} y1={ys(0)} y2={ys(0)} />
        </g>
        {hover != null && <rect x={(xs(hover) ?? 0) - 1} width={bw + 2} y={M.t} height={height - M.t - M.b} fill="var(--ink)" fillOpacity={0.06} />}
        {rects}
      </svg>
      <div className="readout" aria-live="polite">
        {hover != null ? (
          <>
            <span><b>{props.labelFormat ? props.labelFormat(labels[hover]!) : labels[hover]}</b></span>
            {[...positive, ...negative].map((s) => <span key={s.key}><i className="swatch" style={{ background: s.color }} />{s.label} <b>{fmt(s.values[hover] ?? 0, s.digits ?? 3)}</b>{s.unit ? ` ${s.unit}` : ''}</span>)}
          </>
        ) : <span className="muted">Hover a bar to read exact values.</span>}
      </div>
    </div>
  );
}

/** Scatter with optional highlighted subset joined by a line (Pareto front). */
export function Scatter(props: {
  points: { x: number; y: number; label: string; highlight?: boolean }[];
  xLabel: string;
  yLabel: string;
  height?: number;
  ariaLabel: string;
  xDigits?: number;
  yDigits?: number;
}) {
  const { points, height = 260 } = props;
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const finite = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  const xe = [Math.min(...finite.map((p) => p.x)), Math.max(...finite.map((p) => p.x))];
  const ye = [Math.min(...finite.map((p) => p.y)), Math.max(...finite.map((p) => p.y))];
  const pad = (a: number[]) => (a[0] === a[1] ? [a[0]! - 1, a[1]! + 1] : [a[0]! - (a[1]! - a[0]!) * 0.06, a[1]! + (a[1]! - a[0]!) * 0.06]);
  const m = { ...M, b: 38, l: 60 };
  const xs = scaleLinear().domain(pad(xe)).nice(5).range([m.l, width - m.r]);
  const ys = scaleLinear().domain(pad(ye)).nice(5).range([height - m.b, m.t]);
  const front = finite.filter((p) => p.highlight).sort((a, b) => a.x - b.x);
  const frontPath = line<{ x: number; y: number }>().x((p) => xs(p.x)).y((p) => ys(p.y))(front) ?? '';
  return (
    <div ref={ref}>
      <svg className="chart" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={props.ariaLabel}>
        <g className="grid">{ys.ticks(5).map((t) => <line key={t} x1={m.l} x2={width - m.r} y1={ys(t)} y2={ys(t)} />)}</g>
        <g className="axis">
          {ys.ticks(5).map((t) => <text key={t} x={m.l - 6} y={ys(t)} dy="0.32em" textAnchor="end">{fmt(t, props.yDigits ?? 3)}</text>)}
          {xs.ticks(5).map((t) => <text key={t} x={xs(t)} y={height - m.b + 14} textAnchor="middle">{fmt(t, props.xDigits ?? 3)}</text>)}
          <text x={(m.l + width - m.r) / 2} y={height - 4} textAnchor="middle">{props.xLabel}</text>
          <text x={10} y={m.t} transform={`rotate(-90 10 ${m.t})`} textAnchor="end" dy="0.7em">{props.yLabel}</text>
          <line x1={m.l} x2={width - m.r} y1={height - m.b} y2={height - m.b} />
        </g>
        {front.length > 1 && <path d={frontPath} fill="none" stroke="var(--c-hydrogen)" strokeWidth={1.4} />}
        {finite.map((p, i) => (
          <g key={i} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
            <circle cx={xs(p.x)} cy={ys(p.y)} r={hover === i ? 6 : 4.2}
              fill={p.highlight ? 'var(--c-hydrogen)' : 'var(--surface)'} stroke={p.highlight ? 'var(--c-hydrogen)' : 'var(--ink-3)'} strokeWidth={1.4} />
            <circle cx={xs(p.x)} cy={ys(p.y)} r={12} fill="transparent" />
          </g>
        ))}
      </svg>
      <div className="readout">
        {hover != null ? <span><b>{finite[hover]!.label}</b> · {props.xLabel} <b>{fmt(finite[hover]!.x, props.xDigits ?? 3)}</b> · {props.yLabel} <b>{fmt(finite[hover]!.y, props.yDigits ?? 3)}</b></span>
          : <span className="muted">Filled points are Pareto-optimal (no other point is better on both axes).</span>}
      </div>
    </div>
  );
}

/** Horizontal bars comparing one metric across runs/strategies. */
export function HBars(props: { rows: { label: string; value: number | null; color?: string }[]; unit: string; digits?: number; ariaLabel: string }) {
  const [ref, width] = useWidth();
  const rowH = 26;
  const labelW = Math.min(220, width * 0.38);
  const vals = props.rows.map((r) => r.value ?? 0);
  const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals) || 1;
  const xs = scaleLinear().domain([lo, hi]).range([labelW + 8, width - 70]);
  const height = props.rows.length * rowH + 8;
  return (
    <div ref={ref}>
      <svg className="chart" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={props.ariaLabel}>
        {props.rows.map((r, i) => (
          <g key={r.label} transform={`translate(0 ${i * rowH + 4})`}>
            <text x={labelW} y={rowH / 2} dy="0.32em" textAnchor="end" style={{ fill: 'var(--ink-2)' }}>{r.label}</text>
            {r.value != null && <rect x={Math.min(xs(0), xs(r.value))} y={5} height={rowH - 10} width={Math.abs(xs(r.value) - xs(0))} fill={r.color ?? 'var(--c-load)'} rx={2} />}
            <text x={(r.value != null ? Math.max(xs(0), xs(r.value)) : xs(0)) + 6} y={rowH / 2} dy="0.32em" style={{ fill: 'var(--ink)' }}>
              {r.value == null ? 'n/a' : `${fmt(r.value, props.digits ?? 3)} ${props.unit}`}
            </text>
          </g>
        ))}
        <line x1={xs(0)} x2={xs(0)} y1={0} y2={height} stroke="var(--rule-strong)" />
      </svg>
    </div>
  );
}
