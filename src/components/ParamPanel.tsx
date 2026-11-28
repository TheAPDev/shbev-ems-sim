import { useState } from 'react';
import {
  PARAMETER_DEFS, PARAMETER_GROUPS, PRESETS, getParam, provenanceFor, type ParameterDef,
} from '../model/parameters';
import type { StrategyKey } from '../model/types';
import { useLab } from '../state';

const STRATEGY_LABEL: Record<StrategyKey, string> = {
  speed_threshold: 'Speed threshold (paper §VII-B)',
  fc_load_following: 'Fuel-cell load following (baseline)',
  battery_only: 'Battery + PV only (baseline)',
};

const PROV_LABEL = { paper: 'Paper', standard: 'Std', assumption: 'Assumed' } as const;

function ParamInput({ def }: { def: ParameterDef }) {
  const { inputs, preset, setParam, issues } = useLab();
  const stored = getParam(inputs, def.path);
  const shown = +(stored * def.scale).toPrecision(8);
  const [draft, setDraft] = useState<string | null>(null);
  const prov = provenanceFor(preset, def.path);
  const changed = stored !== getParam(preset.inputs, def.path);
  const issue = issues.find((i) => i.path === def.path);
  const id = `p-${def.path}`;

  const commit = (text: string) => {
    const v = Number(text);
    if (text.trim() !== '' && Number.isFinite(v)) setParam(def.path, v / def.scale);
    setDraft(null);
  };

  return (
    <div className="field">
      <div className="param-row">
        <label className="param-label" htmlFor={id} title={def.description}>
          <span className={`prov ${prov.kind}`} title={prov.source}>{PROV_LABEL[prov.kind]}</span>
          <span className="t">{def.label}</span>
        </label>
        <div className={`param-input${changed ? ' changed' : ''}${issue ? ' invalid' : ''}`}>
          <input id={id} inputMode="decimal" value={draft ?? String(shown)} aria-invalid={!!issue}
            aria-describedby={issue ? `${id}-err` : undefined}
            onChange={(e) => setDraft(e.target.value)} onBlur={(e) => commit(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') commit((e.target as HTMLInputElement).value); if (e.key === 'Escape') setDraft(null); }} />
          <span className="u">{def.displayUnit}</span>
        </div>
      </div>
      {issue && <div className="err" id={`${id}-err`}>{issue.message}</div>}
    </div>
  );
}

/** Parameter column: preset, energy-management strategy, and every numeric model input with its provenance. */
export function ParamPanel({ extra, hide = [] }: { extra?: React.ReactNode; hide?: string[] }) {
  const { preset, loadPreset, inputs, setInputs, issues } = useLab();
  const crossIssues = issues.filter((i) => !PARAMETER_DEFS.some((d) => d.path === i.path));
  return (
    <aside className="panel params" aria-label="Configuration">
      <div className="panel-head"><h2>Configuration</h2><button className="btn small" onClick={() => loadPreset(preset.key)}>Reset</button></div>
      <div className="panel-body">
        <div className="field">
          <label htmlFor="preset">Baseline vehicle</label>
          <select id="preset" value={preset.key} onChange={(e) => loadPreset(e.target.value)}>
            {PRESETS.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
          </select>
          <p className="note" style={{ margin: 0 }}>{preset.summary}</p>
        </div>
        {extra}
        <div className="field">
          <label htmlFor="strategy">Energy-management strategy</label>
          <select id="strategy" value={inputs.ems.strategy}
            onChange={(e) => setInputs((i) => ({ ...i, ems: { ...i.ems, strategy: e.target.value as StrategyKey } }))}>
            {(Object.keys(STRATEGY_LABEL) as StrategyKey[]).map((k) => <option key={k} value={k}>{STRATEGY_LABEL[k]}</option>)}
          </select>
          <label className="toggle">
            <input type="checkbox" checked={inputs.ems.pvEnabled}
              onChange={(e) => setInputs((i) => ({ ...i, ems: { ...i.ems, pvEnabled: e.target.checked } }))} />
            PV connected
          </label>
        </div>
        {crossIssues.map((i) => <div key={i.path} className="banner err">{i.path}: {i.message}</div>)}
        {PARAMETER_GROUPS.filter((g) => !hide.includes(g.key)).map((g) => (
          <details key={g.key} className="group" open={g.key === 'ems' || g.key === 'pv'}>
            <summary>{g.label}</summary>
            <div className="group-fields">
              {PARAMETER_DEFS.filter((d) => d.path.startsWith(g.prefix)).map((d) => <ParamInput key={d.path} def={d} />)}
            </div>
          </details>
        ))}
        <p className="note">
          <span className="prov paper">Paper</span> values are stated in the paper.{' '}
          <span className="prov assumption">Assumed</span> values are implementation assumptions. Hover a badge for its source.
          A darker outline marks values changed from the baseline.
        </p>
      </div>
    </aside>
  );
}
