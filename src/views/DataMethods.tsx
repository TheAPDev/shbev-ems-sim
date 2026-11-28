import { useEffect, useState } from 'react';
import { Panel } from '../components/common';
import { fetchDatasetCounts } from '../lib/data';
import { fmt } from '../lib/format';
import { MODEL_VERSION_ID } from '../model/constants';
import { EQUATIONS } from '../model/equations';
import { METRIC_DEFS } from '../model/metrics';
import { PAPER_CITATION, PARAMETER_DEFS, getParam, provenanceFor } from '../model/parameters';
import { useLab } from '../state';

const PROV_TEXT: Record<string, string> = {
  reference_standard: 'regulatory standard',
  observed_derived: 'observed (satellite/reanalysis)',
  synthetic: 'synthetic',
  observed: 'observed',
  derived: 'derived',
  simulated: 'simulated',
};

const LIMITATIONS = [
  'The paper\'s AI layer (deep reinforcement learning, neural-network prediction, MPC, adaptive thresholds) is described but not specified; it is not implemented. The rule-based speed threshold is the paper\'s documented deterministic layer.',
  'Vehicle body, battery and drivetrain parameters are assumptions for both presets; only the pilot\'s 5 kW stack, 0.7 kg tank and 3 × 405 Wp PV come from the paper. Results are not a validation of any physical vehicle.',
  'Fuel-cell efficiency is constant (no polarisation curve, part-load efficiency, warm-up or degradation). Start–stop counts are reported but not penalised.',
  'Battery is an energy-bucket model with constant efficiencies; no voltage, internal resistance, temperature or calibrated ageing. D (equivalent full cycles) is a throughput proxy.',
  'Thermal management, hydrogen safety systems and side-window PV described in the paper are not modelled.',
  'Weather is hourly NASA POWER satellite/reanalysis data for a grid cell, applied to a horizontal array; vehicle shading and orientation are ignored. Trips use the weather of their starting hour.',
  'Drive cycles are regulatory test traces on flat roads, not measured routes. Duty schedules are explicitly synthetic.',
  'The DP optimum is non-causal and ignores the fuel-cell ramp limit; it bounds what a perfect-foresight controller could achieve for J under these assumptions.',
  'No well-to-wheel emissions are reported: defensible hydrogen-pathway and grid factors have not been sourced. Tailpipe CO₂ is zero by construction.',
  'Nothing here constitutes experimental validation; the paper itself reports expected rather than measured outcomes.',
];

export function DataMethods() {
  const lab = useLab();
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const [countErr, setCountErr] = useState<string | null>(null);
  useEffect(() => { fetchDatasetCounts().then(setCounts).catch((e: Error) => setCountErr(e.message)); }, []);
  const total = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : null;
  const byProv: Record<string, number> = {};
  if (counts && lab.datasets) for (const d of lab.datasets) byProv[d.provenance] = (byProv[d.provenance] ?? 0) + (counts[d.id] ?? 0);

  return (
    <div className="results" style={{ maxWidth: 1180 }}>
      <Panel title="Source paper" aside={`engine ${MODEL_VERSION_ID}`}>
        <div className="prose">
          <p>{PAPER_CITATION}. <a href="https://zenodo.org/records/21597354" target="_blank" rel="noreferrer">zenodo.org/records/21597354</a></p>
          <p>
            The paper proposes a tri-source vehicle — rooftop PV, a PEM fuel cell fed from compressed hydrogen, and a lithium-ion buffer on a common DC bus —
            governed by a speed-based energy-management rule and a multi-objective cost. It states four relationships (Eq. 1–4) and a 40 km/h switching baseline,
            and reports expected rather than measured outcomes. Hydrogen is stored and refuelled; there is no onboard electrolyser.
          </p>
        </div>
      </Panel>

      <Panel title="Datasets and provenance" aside={total != null ? `${total.toLocaleString()} stored records` : countErr ? 'counts unavailable' : 'counting…'}>
        {lab.datasetsError && <div className="banner err">{lab.datasetsError}</div>}
        {counts && (
          <p className="note" style={{ marginTop: 0 }}>
            Composition: {Object.entries(byProv).map(([k, v]) => `${v.toLocaleString()} ${PROV_TEXT[k] ?? k}`).join(', ')}.
            Simulated outputs are stored per run (metrics and series) under Runs and are owner-private.
          </p>
        )}
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Dataset</th><th>Class</th><th>Rows</th><th>Resolution</th><th style={{ textAlign: 'left' }}>Coverage</th><th style={{ textAlign: 'left' }}>Publisher, licence, checksum</th></tr></thead>
            <tbody>{(lab.datasets ?? []).map((d) => (
              <tr key={d.id}>
                <td>{d.name}<div className="sub" style={{ whiteSpace: 'normal' }}>{d.description}</div><div className="sub" style={{ whiteSpace: 'normal' }}>Processing: {d.preprocessing}</div></td>
                <td><span className={`tag ${d.provenance}`}>{PROV_TEXT[d.provenance]}</span></td>
                <td>{counts?.[d.id]?.toLocaleString() ?? '…'}</td>
                <td>{d.time_resolution}</td>
                <td className="sub" style={{ textAlign: 'left', whiteSpace: 'normal' }}>{d.spatial_coverage}<br />{d.temporal_coverage}</td>
                <td className="sub" style={{ textAlign: 'left', whiteSpace: 'normal', maxWidth: 320 }}>
                  {d.publisher}{d.source_url && <> — <a href={d.source_url} target="_blank" rel="noreferrer">source</a></>}<br />
                  {d.license}{d.retrieved_on && `, retrieved ${d.retrieved_on}`}<br />
                  {(d.source_sha256 ?? (d.metadata?.['response_sha256'] as string | undefined)) && <span title="SHA-256 of the downloaded source">sha256 {(d.source_sha256 ?? (d.metadata['response_sha256'] as string)).slice(0, 16)}…</span>}
                  {typeof d.metadata?.['caveat'] === 'string' && <><br />{d.metadata['caveat'] as string}</>}
                </td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Equations evaluated by the engine" aside="paper, standard or implementation extension">
        <div className="table-wrap"><table className="data">
          <tbody>{EQUATIONS.map((e) => (
            <tr key={e.ref}>
              <td style={{ width: 170 }}><b>{e.ref}</b> {e.title}<div><span className={`tag ${e.source === 'paper' ? 'reference_standard' : e.source === 'extension' ? 'experimental' : ''}`}>{e.source === 'paper' ? 'from the paper' : e.source === 'standard' ? 'standard method' : 'extension'}</span></div></td>
              <td style={{ textAlign: 'left', whiteSpace: 'normal' }}><div className="eq">{e.expression}</div><div className="sub">{e.note}</div></td>
            </tr>
          ))}</tbody>
        </table></div>
      </Panel>

      <Panel title={`Parameter provenance — ${lab.preset.name}`} aside="current values in the lab">
        <div className="table-wrap"><table className="data">
          <thead><tr><th>Parameter</th><th>Value</th><th>Allowed range</th><th>Class</th><th style={{ textAlign: 'left' }}>Source</th></tr></thead>
          <tbody>{PARAMETER_DEFS.map((d) => {
            const p = provenanceFor(lab.preset, d.path);
            return (
              <tr key={d.path}>
                <td>{d.label}</td>
                <td>{fmt(getParam(lab.inputs, d.path) * d.scale, 4).replace(/\.?0+$/, '')} {d.displayUnit}</td>
                <td className="sub">{fmt(d.min * d.scale, 2).replace(/\.?0+$/, '')}–{fmt(d.max * d.scale, 2).replace(/\.?0+$/, '')}</td>
                <td><span className={`prov ${p.kind}`}>{p.kind === 'paper' ? 'Paper' : p.kind === 'standard' ? 'Std' : 'Assumed'}</span></td>
                <td className="sub" style={{ textAlign: 'left', whiteSpace: 'normal' }}>{p.kind === 'assumption' ? 'Implementation assumption — see preset note.' : p.source}</td>
              </tr>
            );
          })}</tbody>
        </table></div>
        <p className="note">{lab.preset.assumptionNote}</p>
      </Panel>

      <Panel title="Metric definitions" aside={`${METRIC_DEFS.length} metrics, stored in metric_definitions`}>
        <div className="table-wrap"><table className="data">
          <thead><tr><th>Metric</th><th>Unit</th><th style={{ textAlign: 'left' }}>Formula</th><th style={{ textAlign: 'left' }}>Boundary</th></tr></thead>
          <tbody>{METRIC_DEFS.map((m) => (
            <tr key={m.key}><td>{m.label}{m.description && <div className="sub" style={{ whiteSpace: 'normal' }}>{m.description}</div>}</td><td>{m.unit}</td>
              <td style={{ textAlign: 'left', whiteSpace: 'normal' }}>{m.formula}</td><td className="sub" style={{ textAlign: 'left', whiteSpace: 'normal' }}>{m.boundary}</td></tr>
          ))}</tbody>
        </table></div>
      </Panel>

      <Panel title="Known limitations">
        <ul className="prose" style={{ paddingLeft: 20, fontSize: 15 }}>{LIMITATIONS.map((l) => <li key={l} style={{ marginBottom: 6 }}>{l}</li>)}</ul>
      </Panel>
    </div>
  );
}
