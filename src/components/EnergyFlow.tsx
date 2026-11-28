import { useCallback, useMemo, useRef, useState } from 'react';
import type { Ledger } from '../model/types';
import { LHV_H2_J_PER_KG } from '../model/constants';
import { fmt } from '../lib/format';

type Kind = 'source' | 'carrier' | 'bus' | 'use' | 'loss';
interface NodeDef { id: string; label: string; col: number; kind: Kind; color: string }
interface LinkDef { s: string; t: string; j: number; color: string }

const N = (id: string, label: string, col: number, kind: Kind, color: string): NodeDef => ({ id, label, col, kind, color });

const NODES: NodeDef[] = [
  N('sun', 'Solar on array', 0, 'source', 'var(--c-solar)'),
  N('h2', 'Hydrogen (LHV)', 0, 'source', 'var(--c-hydrogen)'),
  N('cells', 'Battery cells', 0, 'source', 'var(--c-battery)'),
  N('regen', 'Braking energy', 0, 'source', 'var(--c-regen)'),
  N('unmet', 'Unmet demand', 0, 'source', 'var(--c-unmet)'),
  N('pv', 'PV electricity', 1, 'carrier', 'var(--c-solar)'),
  N('pvLoss', 'PV conversion loss', 1, 'loss', 'var(--c-loss)'),
  N('fc', 'Fuel-cell output', 1, 'carrier', 'var(--c-hydrogen)'),
  N('fcLoss', 'Fuel-cell heat', 1, 'loss', 'var(--c-loss)'),
  N('dis', 'Battery output', 1, 'carrier', 'var(--c-battery)'),
  N('disLoss', 'Discharge loss', 1, 'loss', 'var(--c-loss)'),
  N('friction', 'Friction brakes', 1, 'loss', 'var(--c-loss)'),
  N('bus', 'DC bus', 2, 'bus', 'var(--c-load)'),
  N('curtail', 'PV curtailed', 2, 'loss', 'var(--c-curtail)'),
  N('trac', 'Traction drive', 3, 'use', 'var(--c-load)'),
  N('aux', 'Auxiliaries', 3, 'use', 'var(--c-load)'),
  N('chg', 'Battery charging', 3, 'use', 'var(--c-battery)'),
  N('wheels', 'Wheels', 4, 'use', 'var(--c-load)'),
  N('dtLoss', 'Drivetrain loss', 4, 'loss', 'var(--c-loss)'),
  N('stored', 'Stored in cells', 4, 'use', 'var(--c-battery)'),
  N('chLoss', 'Charge loss', 4, 'loss', 'var(--c-loss)'),
];

export function flowLinks(l: Ledger, includePanelLoss: boolean): LinkDef[] {
  const h2J = l.hydrogenKg * LHV_H2_J_PER_KG;
  const L = (s: string, t: string, j: number, color: string): LinkDef => ({ s, t, j: Math.max(0, j), color });
  const links = [
    includePanelLoss ? L('sun', 'pv', l.pvAvailableJ, 'var(--c-solar)') : null,
    includePanelLoss ? L('sun', 'pvLoss', l.solarIncidentJ - l.pvAvailableJ, 'var(--c-loss)') : null,
    L('pv', 'bus', l.pvUsedJ, 'var(--c-solar)'),
    L('pv', 'curtail', l.pvAvailableJ - l.pvUsedJ, 'var(--c-curtail)'),
    L('h2', 'fc', l.fuelCellJ, 'var(--c-hydrogen)'),
    L('h2', 'fcLoss', h2J - l.fuelCellJ, 'var(--c-loss)'),
    L('fc', 'bus', l.fuelCellJ, 'var(--c-hydrogen)'),
    L('cells', 'dis', l.batteryDischargeBusJ, 'var(--c-battery)'),
    L('cells', 'disLoss', l.batteryDischargeCellJ - l.batteryDischargeBusJ, 'var(--c-loss)'),
    L('dis', 'bus', l.batteryDischargeBusJ, 'var(--c-battery)'),
    L('regen', 'bus', l.regenToBusJ - l.regenRejectedJ, 'var(--c-regen)'),
    L('regen', 'friction', l.regenRejectedJ, 'var(--c-loss)'),
    L('unmet', 'bus', l.unmetJ, 'var(--c-unmet)'),
    L('bus', 'trac', l.tractionInputJ, 'var(--c-load)'),
    L('bus', 'aux', l.auxiliaryJ, 'var(--c-load)'),
    L('bus', 'chg', l.batteryChargeBusJ, 'var(--c-battery)'),
    L('trac', 'wheels', l.wheelTractionJ, 'var(--c-load)'),
    L('trac', 'dtLoss', l.tractionInputJ - l.wheelTractionJ, 'var(--c-loss)'),
    L('chg', 'stored', l.batteryChargeCellJ, 'var(--c-battery)'),
    L('chg', 'chLoss', l.batteryChargeBusJ - l.batteryChargeCellJ, 'var(--c-loss)'),
  ];
  return links.filter((x): x is LinkDef => x !== null);
}

/** Bus closure: inflow vs outflow at the DC bus node, J. */
export function busClosure(l: Ledger) {
  const inflow = l.pvUsedJ + l.fuelCellJ + l.batteryDischargeBusJ + (l.regenToBusJ - l.regenRejectedJ) + l.unmetJ;
  const outflow = l.tractionInputJ + l.auxiliaryJ + l.batteryChargeBusJ;
  return { inflow, outflow, residual: inflow - outflow };
}

const LABEL_W = 132;
const NODE_W = 12;
const GAP = 14;

export function EnergyFlow({ ledger, title }: { ledger: Ledger; title: string }) {
  const [panelLoss, setPanelLoss] = useState(false);
  const [unit, setUnit] = useState<'kwh' | 'pct'>('kwh');
  const [focus, setFocus] = useState<string | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  const wrap = useRef<HTMLDivElement | null>(null);
  const [W, setW] = useState(900);
  const obs = useRef<ResizeObserver | null>(null);
  const setWrap = useCallback((el: HTMLDivElement | null) => {
    wrap.current = el;
    obs.current?.disconnect();
    if (!el || typeof ResizeObserver === 'undefined') return;
    obs.current = new ResizeObserver((e) => setW(Math.max(560, Math.floor(e[0]!.contentRect.width))));
    obs.current.observe(el);
  }, []);

  const layout = useMemo(() => {
    const links = flowLinks(ledger, panelLoss).filter((l) => l.j > 1e-3);
    const used = new Set(links.flatMap((l) => [l.s, l.t]));
    // Without panel losses, the PV electricity node itself is the solar source.
    const nodes = NODES.filter((n) => used.has(n.id) && !(n.id === 'sun' && !panelLoss));
    const value = new Map<string, number>();
    for (const n of nodes) {
      const inn = links.filter((l) => l.t === n.id).reduce((a, l) => a + l.j, 0);
      const out = links.filter((l) => l.s === n.id).reduce((a, l) => a + l.j, 0);
      value.set(n.id, Math.max(inn, out));
    }
    const cols = [0, 1, 2, 3, 4].map((c) => nodes.filter((n) => n.col === c));
    const maxTotal = Math.max(...cols.map((c) => c.reduce((a, n) => a + value.get(n.id)!, 0)), 1);
    const maxCount = Math.max(...cols.map((c) => c.length), 1);
    const H = Math.max(320, 46 * maxCount + 120);
    const k = (H - 24 - GAP * (maxCount - 1)) / maxTotal;
    const colX = (c: number) => 8 + (c * (W - LABEL_W - 16 - NODE_W)) / 4;
    const pos = new Map<string, { x: number; y: number; h: number }>();
    for (const col of cols) {
      const total = col.reduce((a, n) => a + Math.max(2, value.get(n.id)! * k), 0) + GAP * (col.length - 1);
      let y = 12 + Math.max(0, (H - 24 - total) / 2);
      for (const n of col) {
        const h = Math.max(2, value.get(n.id)! * k);
        pos.set(n.id, { x: colX(n.col), y, h });
        y += h + GAP;
      }
    }
    const outOff = new Map<string, number>(), inOff = new Map<string, number>();
    const sorted = [...links].sort((a, b) => pos.get(a.t)!.y - pos.get(b.t)!.y);
    const paths = sorted.map((l) => {
      const s = pos.get(l.s)!, t = pos.get(l.t)!;
      const w = Math.max(1, l.j * k);
      const so = outOff.get(l.s) ?? 0, ti = inOff.get(l.t) ?? 0;
      outOff.set(l.s, so + l.j * k); inOff.set(l.t, ti + l.j * k);
      const x0 = s.x + NODE_W, x1 = t.x, y0 = s.y + so, y1 = t.y + ti, mx = (x0 + x1) / 2;
      const d = `M${x0},${y0} C${mx},${y0} ${mx},${y1} ${x1},${y1} L${x1},${y1 + w} C${mx},${y1 + w} ${mx},${y0 + w} ${x0},${y0 + w} Z`;
      return { ...l, d, midY: (y0 + y1) / 2 + w / 2 };
    });
    const inputTotal = nodes.filter((n) => n.col === 0 || (!panelLoss && n.id === 'pv'))
      .reduce((a, n) => a + value.get(n.id)!, 0);
    return { nodes, pos, paths, value, H, inputTotal };
  }, [ledger, panelLoss, W]);

  const show = (j: number) => unit === 'kwh'
    ? `${fmt(j / 3.6e6, j / 3.6e6 < 1 ? 3 : 2)} kWh`
    : `${fmt((100 * j) / (layout.inputTotal || 1), 1)} %`;
  const label = (id: string) => NODES.find((n) => n.id === id)!.label;
  const linked = (l: { s: string; t: string }) => focus != null && (l.s === focus || l.t === focus);
  const closure = busClosure(ledger);
  const empty = layout.paths.length === 0;

  return (
    <section className="panel" aria-labelledby="flow-h">
      <div className="panel-head">
        <h2 id="flow-h">Energy flow — {title}</h2>
        <div className="actions">
          <div className="seg" role="group" aria-label="Units">
            <button aria-pressed={unit === 'kwh'} onClick={() => setUnit('kwh')}>kWh</button>
            <button aria-pressed={unit === 'pct'} onClick={() => setUnit('pct')}>% of input</button>
          </div>
          <label className="toggle"><input type="checkbox" checked={panelLoss} onChange={(e) => setPanelLoss(e.target.checked)} /> Start at incident sunlight</label>
        </div>
      </div>
      <div className="panel-body">
        {empty ? (
          <div className="state"><h3>No energy moved in this run</h3><p>The vehicle was idle with no PV, hydrogen or battery flow. Check the drive cycle and irradiance.</p></div>
        ) : (
          <div className="flow-wrap" ref={setWrap} onPointerLeave={() => setTip(null)} style={{ overflowX: 'auto' }}>
            <svg className={`flow-svg${focus ? ' focused' : ''}`} width={W} height={layout.H} viewBox={`0 0 ${W} ${layout.H}`} role="img"
              aria-label={`Energy flow diagram. ${layout.nodes.map((n) => `${n.label} ${show(layout.value.get(n.id)!)}`).join('; ')}`}>
              <defs>
                <pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <rect width="5" height="5" fill="var(--surface)" /><line x1="0" y1="0" x2="0" y2="5" stroke="var(--c-loss)" strokeWidth="2.2" />
                </pattern>
              </defs>
              {layout.paths.map((p) => (
                <path key={`${p.s}-${p.t}`} d={p.d} className={`flow-link${linked(p) ? ' on' : ''}`}
                  fill={p.color} fillOpacity={0.38} stroke={p.color} strokeOpacity={0.5} strokeWidth={0.5}
                  onPointerMove={(e) => {
                    const r = wrap.current!.getBoundingClientRect();
                    setTip({ x: e.clientX - r.left + 12, y: e.clientY - r.top + 12, text: `${label(p.s)} → ${label(p.t)}: ${show(p.j)}` });
                  }} />
              ))}
              {layout.nodes.map((n) => {
                const p = layout.pos.get(n.id)!;
                return (
                  <g key={n.id} style={{ cursor: 'pointer' }} tabIndex={0} role="button"
                    aria-label={`${n.label}, ${show(layout.value.get(n.id)!)}. Press to highlight its flows.`}
                    onClick={() => setFocus((f) => (f === n.id ? null : n.id))}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setFocus((f) => (f === n.id ? null : n.id)); } }}>
                    <rect x={p.x} y={p.y} width={NODE_W} height={p.h} rx={2}
                      fill={n.kind === 'loss' && n.id !== 'curtail' ? 'url(#hatch)' : n.color}
                      stroke={n.kind === 'loss' ? 'var(--c-loss)' : 'none'} />
                    <text className="flow-node-label" x={p.x + NODE_W + 6} y={p.y + p.h / 2 - 1}>{n.label}</text>
                    <text className="flow-node-value" x={p.x + NODE_W + 6} y={p.y + p.h / 2 + 12}>{show(layout.value.get(n.id)!)}</text>
                  </g>
                );
              })}
            </svg>
            {tip && <div className="flow-tip" style={{ left: tip.x, top: tip.y }}>{tip.text}</div>}
          </div>
        )}
        <p className="note">
          Band widths are energies from this run's ledger. Hatched nodes are losses. Click a node to isolate its flows.
          Bus closure: in {fmt(closure.inflow / 3.6e6, 4)} kWh, out {fmt(closure.outflow / 3.6e6, 4)} kWh, residual {fmt(closure.residual, 3)} J.
          {ledger.hydrogenKg > 0 && ` Hydrogen consumed: ${fmt(ledger.hydrogenKg, 4)} kg.`}
          {' '}No electrolyser is in this system boundary — hydrogen is refuelled, not produced onboard, so a solar-to-hydrogen efficiency is not defined here.
        </p>
      </div>
    </section>
  );
}
