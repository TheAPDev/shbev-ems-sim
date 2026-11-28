import { useEffect, useMemo, useState } from 'react';
import { TimeChart } from '../components/charts';
import { Panel } from '../components/common';
import { decodeQc, queryAll, queryPage, type DatasetMeta, type PageResult } from '../lib/data';
import { columnsToCsv, download, rowsToCsv, safeName } from '../lib/export';
import { fmt } from '../lib/format';
import { loadSeries, type RunRecord, type SeriesPayload } from '../lib/persistence';
import { useLab } from '../state';

const CLASS_TEXT: Record<string, string> = {
  reference_standard: 'regulatory standard', observed_derived: 'observed (satellite/reanalysis)', synthetic: 'synthetic',
  observed: 'observed', derived: 'derived', simulated: 'simulated',
};

const VARS: Record<DatasetMeta['kind'], { key: string; label: string; unit: string }[]> = {
  weather: [
    { key: 'ghi_wm2', label: 'GHI', unit: 'W/m²' }, { key: 'temp_c', label: 'Air temperature (2 m)', unit: '°C' }, { key: 'wind_ms', label: 'Wind speed (10 m)', unit: 'm/s' },
  ],
  drive_cycle: [{ key: 'speed_kmh', label: 'Target speed', unit: 'km/h' }],
  schedule: [{ key: 'start_local', label: 'Trip start (local solar time)', unit: 'hh:mm:ss' }, { key: 'cycle_id', label: 'Drive cycle', unit: '' }],
};
const TIME_COL: Record<DatasetMeta['kind'], string> = { weather: 'ts_local', drive_cycle: 't_s', schedule: 'trip_date' };
const PAGE = 100;

type Source = { type: 'dataset'; meta: DatasetMeta } | { type: 'run'; run: RunRecord };

export function DatasetExplorer() {
  const { datasets, datasetsError, log } = useLab();
  const [search, setSearch] = useState('');
  const [sel, setSel] = useState<string>('nasa_power_hyderabad_2024');
  const source: Source | null = useMemo(() => {
    const d = datasets?.find((x) => x.id === sel);
    if (d) return { type: 'dataset', meta: d };
    const r = log.find((x) => x.id === sel);
    return r ? { type: 'run', run: r } : null;
  }, [sel, datasets, log]);

  const q = search.trim().toLowerCase();
  const dsList = (datasets ?? []).filter((d) => !q || [d.name, d.publisher, d.description, d.id, d.provenance, ...Object.keys(d.units)].join(' ').toLowerCase().includes(q));
  const runList = log.filter((r) => r.status === 'succeeded' && (!q || `${r.label} ${r.kind} simulated`.toLowerCase().includes(q))).slice(0, 30);

  return (
    <div className="workspace">
      <aside className="panel params" aria-label="Sources">
        <div className="panel-head"><h2>Sources</h2></div>
        <div className="panel-body">
          <div className="field">
            <label htmlFor="ds-search">Search datasets and runs</label>
            <input id="ds-search" type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="e.g. irradiance, EPA, synthetic, ghi_wm2" />
          </div>
          {datasetsError && <div className="banner err">{datasetsError}</div>}
          <div className="nav" role="listbox" aria-label="Datasets">
            {dsList.map((d) => (
              <button key={d.id} aria-current={sel === d.id ? 'page' : undefined} onClick={() => setSel(d.id)}>
                <span className="nav-title">{d.name}</span>
                <span className="nav-hint"><span className={`tag ${d.provenance}`}>{CLASS_TEXT[d.provenance]}</span> {d.time_resolution}</span>
              </button>
            ))}
            {!dsList.length && <p className="muted">No datasets match “{search}”.</p>}
          </div>
          <details className="group" open={runList.length > 0}>
            <summary>Simulated runs ({runList.length})</summary>
            <div className="nav" style={{ marginTop: 8 }}>
              {runList.map((r) => (
                <button key={r.id} aria-current={sel === r.id ? 'page' : undefined} onClick={() => setSel(r.id)}>
                  <span className="nav-title">{r.label}</span>
                  <span className="nav-hint"><span className="tag simulated">simulated</span> {new Date(r.startedAt).toLocaleString()}</span>
                </button>
              ))}
              {!runList.length && <p className="muted">Runs you execute appear here with their time series.</p>}
            </div>
          </details>
        </div>
      </aside>
      <div className="results">
        {!source ? <div className="panel"><div className="state"><h3>Choose a source</h3><p>Select a dataset or a simulated run on the left.</p></div></div>
          : source.type === 'dataset' ? <DatasetView key={source.meta.id} meta={source.meta} /> : <RunSeriesView key={source.run.id} run={source.run} />}
      </div>
    </div>
  );
}

function MetaCard({ meta }: { meta: DatasetMeta }) {
  const sha = meta.source_sha256 ?? (meta.metadata?.['response_sha256'] as string | undefined);
  return (
    <Panel title={meta.name} aside={<span className={`tag ${meta.provenance}`}>{CLASS_TEXT[meta.provenance]}</span>}>
      <dl className="kv">
        <dt>Description</dt><dd>{meta.description}</dd>
        <dt>Publisher</dt><dd>{meta.publisher}</dd>
        <dt>Source</dt><dd>{meta.source_url ? <a href={meta.source_url} target="_blank" rel="noreferrer">{meta.source_url}</a> : 'Generated in-database (see migration)'}</dd>
        <dt>Licence</dt><dd>{meta.license ?? '—'}</dd>
        <dt>Coverage</dt><dd>{meta.spatial_coverage}; {meta.temporal_coverage}</dd>
        <dt>Resolution</dt><dd>{meta.time_resolution}</dd>
        <dt>Units</dt><dd>{Object.entries(meta.units).map(([k, v]) => `${k}: ${v}`).join('; ')}</dd>
        <dt>Processing</dt><dd>{meta.preprocessing}</dd>
        <dt>Version</dt><dd>{sha ? `sha256 ${sha}` : 'deterministic generator (no external source file)'}{meta.retrieved_on ? `, retrieved ${meta.retrieved_on}` : ''}</dd>
        {typeof meta.metadata?.['caveat'] === 'string' && <><dt>Caveat</dt><dd>{meta.metadata['caveat'] as string}</dd></>}
      </dl>
    </Panel>
  );
}

function DatasetView({ meta }: { meta: DatasetMeta }) {
  const vars = VARS[meta.kind];
  const [shown, setShown] = useState<string[]>(vars.map((v) => v.key));
  const defaults = meta.kind === 'weather' ? { from: '2024-01-01T00:00', to: '2024-01-07T23:00' } : meta.kind === 'schedule' ? { from: '2024-01-01', to: '2024-01-31' } : { from: '', to: '' };
  const [from, setFrom] = useState(defaults.from);
  const [to, setTo] = useState(defaults.to);
  const [qc, setQc] = useState<'all' | 'clean' | 'flagged'>('all');
  const [cycleId, setCycleId] = useState('');
  const [desc, setDesc] = useState(false);
  const [page, setPage] = useState(0);
  const [state, setState] = useState<{ s: 'loading' } | { s: 'ok'; r: PageResult } | { s: 'error'; msg: string }>({ s: 'loading' });
  const [exporting, setExporting] = useState<string | null>(null);
  const [chartVar, setChartVar] = useState(vars[0]!.key);
  const [hover, setHover] = useState<number | null>(null);

  const filter = useMemo(() => ({
    datasetId: meta.id, kind: meta.kind, from: from || undefined, to: to || undefined, qc, cycleId: cycleId || undefined, descending: desc,
  }), [meta, from, to, qc, cycleId, desc]);

  useEffect(() => { setPage(0); }, [filter]);
  useEffect(() => {
    let alive = true;
    setState({ s: 'loading' });
    queryPage({ ...filter, page, pageSize: PAGE })
      .then((r) => alive && setState({ s: 'ok', r }))
      .catch((e: Error) => alive && setState({ s: 'error', msg: e.message }));
    return () => { alive = false; };
  }, [filter, page]);

  const exportCsv = async () => {
    setExporting('Fetching rows…');
    try {
      const { rows, truncated } = await queryAll(filter);
      const tcol = TIME_COL[meta.kind];
      const cols = [tcol, ...(meta.kind === 'schedule' ? ['trip_seq'] : []), ...shown, ...(meta.kind === 'weather' ? ['qc_flags'] : [])];
      const csv = rowsToCsv(cols, rows.map((r) => cols.map((c) => r[c])), [
        `dataset: ${meta.id} (${meta.name})`, `class: ${CLASS_TEXT[meta.provenance]}`, `publisher: ${meta.publisher}`,
        `source: ${meta.source_url ?? 'in-database generator'}`, `licence: ${meta.license ?? ''}`,
        `units: ${Object.entries(meta.units).map(([k, v]) => `${k}=${v}`).join('; ')}`,
        `filter: from=${from || '-'} to=${to || '-'} qc=${qc}${cycleId ? ` cycle=${cycleId}` : ''}`,
        `exported: ${new Date().toISOString()}${truncated ? ' (TRUNCATED at 20000 rows)' : ''}`,
      ]);
      download(`${safeName(meta.id)}_${safeName(from || 'start')}_${safeName(to || 'end')}.csv`, csv);
      setExporting(truncated ? 'Exported the first 20,000 rows; narrow the time range for the rest.' : `Exported ${rows.length.toLocaleString()} rows.`);
    } catch (e) {
      setExporting(e instanceof Error ? e.message : String(e));
    }
  };

  const r = state.s === 'ok' ? state.r : null;
  const pages = r ? Math.max(1, Math.ceil(r.count / PAGE)) : 1;
  const tcol = TIME_COL[meta.kind];
  const plottable = meta.kind !== 'schedule' && r && r.rows.length > 1;
  const chartRows = plottable ? (desc ? [...r!.rows].reverse() : r!.rows) : [];
  const v = vars.find((x) => x.key === chartVar) ?? vars[0]!;

  return (
    <>
      <MetaCard meta={meta} />
      <Panel title="Filter" aside="queries run in the database; only the current page is downloaded">
        <div className="actions" style={{ alignItems: 'end' }}>
          <div className="field">
            <label htmlFor="f-from">{meta.kind === 'drive_cycle' ? 'From t (s)' : 'From'}</label>
            <input id="f-from" type={meta.kind === 'weather' ? 'datetime-local' : meta.kind === 'schedule' ? 'date' : 'number'} value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="f-to">{meta.kind === 'drive_cycle' ? 'To t (s)' : 'To'}</label>
            <input id="f-to" type={meta.kind === 'weather' ? 'datetime-local' : meta.kind === 'schedule' ? 'date' : 'number'} value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          {meta.kind === 'weather' && (
            <div className="field">
              <label htmlFor="f-qc">Quality</label>
              <select id="f-qc" value={qc} onChange={(e) => setQc(e.target.value as typeof qc)}>
                <option value="all">All rows</option><option value="clean">Clean only (no flags)</option><option value="flagged">Flagged only</option>
              </select>
            </div>
          )}
          {meta.kind === 'schedule' && (
            <div className="field">
              <label htmlFor="f-cyc">Drive cycle</label>
              <select id="f-cyc" value={cycleId} onChange={(e) => setCycleId(e.target.value)}>
                <option value="">Any</option>{['wltc_class1', 'wltc_class3b', 'epa_udds', 'epa_hwfet'].map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          )}
          <label className="toggle"><input type="checkbox" checked={desc} onChange={(e) => setDesc(e.target.checked)} /> Newest first</label>
          <button className="btn small" onClick={() => { setFrom(''); setTo(''); setQc('all'); setCycleId(''); }}>Clear filters</button>
        </div>
        <div className="actions" style={{ marginTop: 10 }}>
          <span className="muted">Variables</span>
          {vars.map((x) => (
            <label key={x.key} className="toggle"><input type="checkbox" checked={shown.includes(x.key)}
              onChange={(e) => setShown((s) => (e.target.checked ? [...s, x.key] : s.filter((k) => k !== x.key)))} />{x.label}{x.unit && ` (${x.unit})`}</label>
          ))}
        </div>
      </Panel>

      {plottable && (
        <Panel title="Current page" aside={<select value={chartVar} onChange={(e) => setChartVar(e.target.value)} aria-label="Variable to plot">{vars.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select>}>
          <TimeChart x={Float64Array.from(chartRows, (_, i) => i)} hover={hover} onHover={setHover} height={150}
            xFormat={(i) => String(chartRows[Math.round(i)]?.[tcol] ?? '').replace('T', ' ').slice(0, 16)} yLabel={v.unit} ariaLabel={`${v.label} on the current page`}
            series={[{ key: v.key, label: v.label, color: meta.kind === 'weather' && v.key === 'ghi_wm2' ? 'var(--c-solar)' : 'var(--ink-2)', kind: meta.kind === 'weather' ? 'step' : 'line',
              values: chartRows.map((row) => (row[v.key] == null ? NaN : Number(row[v.key]))), unit: v.unit, digits: 2 }]} />
          <p className="note">Plotted exactly as stored, {meta.kind === 'weather' ? 'one step per hourly mean (no interpolation)' : 'one point per second'}; gaps would show as breaks.</p>
        </Panel>
      )}

      <Panel title="Rows" aside={r ? `${r.count.toLocaleString()} matching · page ${page + 1} of ${pages}` : state.s === 'loading' ? 'loading…' : ''}>
        <div className="actions" style={{ marginBottom: 10 }}>
          <button className="btn small" disabled={page === 0} onClick={() => setPage(0)}>First</button>
          <button className="btn small" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</button>
          <button className="btn small" disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)}>Next</button>
          <button className="btn small" disabled={page >= pages - 1} onClick={() => setPage(pages - 1)}>Last</button>
          <button className="btn" onClick={() => void exportCsv()} disabled={!r?.count}>Export filtered rows as CSV</button>
          {exporting && <span className="muted">{exporting}</span>}
        </div>
        {state.s === 'error' && <div className="banner err" role="alert">{state.msg}</div>}
        {state.s === 'loading' && <p className="status-line"><span className="spinner" aria-hidden /> Querying…</p>}
        {r && r.count === 0 && <div className="state"><h3>No rows match</h3><p>Widen the time range or clear the filters.</p></div>}
        {r && r.count > 0 && (
          <div className="table-wrap"><table className="data">
            <thead><tr>
              <th>{meta.kind === 'weather' ? 'Timestamp (local solar time, hour-beginning)' : meta.kind === 'drive_cycle' ? 't (s)' : 'Date'}</th>
              {meta.kind === 'schedule' && <th>#</th>}
              {vars.filter((x) => shown.includes(x.key)).map((x) => <th key={x.key}>{x.label}<div className="sub">{x.unit}</div></th>)}
              {meta.kind === 'weather' && <th>Quality</th>}
              <th>Class</th>
            </tr></thead>
            <tbody>{r.rows.map((row, i) => (
              <tr key={i}>
                <td>{String(row[tcol]).replace('T', ' ')}</td>
                {meta.kind === 'schedule' && <td>{String(row.trip_seq)}</td>}
                {vars.filter((x) => shown.includes(x.key)).map((x) => <td key={x.key}>{row[x.key] == null ? <span className="muted">missing</span> : typeof row[x.key] === 'number' ? fmt(row[x.key] as number, 2) : String(row[x.key])}</td>)}
                {meta.kind === 'weather' && <td className={row.qc_flags ? 'worse' : ''}>{decodeQc(Number(row.qc_flags))}</td>}
                <td><span className={`tag ${meta.provenance}`}>{CLASS_TEXT[meta.provenance]}</span></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Panel>
    </>
  );
}

function RunSeriesView({ run }: { run: RunRecord }) {
  const [series, setSeries] = useState<SeriesPayload | null | 'loading'>('loading');
  const [err, setErr] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  useEffect(() => { loadSeries(run.id).then(setSeries).catch((e: Error) => { setErr(e.message); setSeries(null); }); }, [run.id]);
  const cols = series && series !== 'loading' ? Object.keys(series.columns) : [];
  const n = series && series !== 'loading' ? Math.max(0, ...cols.map((c) => series.columns[c]!.length)) : 0;
  const pages = Math.max(1, Math.ceil(n / PAGE));
  return (
    <>
      <Panel title={run.label} aside={<span className="tag simulated">simulated</span>}>
        <dl className="kv">
          <dt>Run</dt><dd>{run.id}</dd>
          <dt>Model</dt><dd>{run.modelVersionId}</dd>
          <dt>Resolution</dt><dd>{run.timeResolution}</dd>
          <dt>Input data</dt><dd>{Object.entries(run.datasetVersions).map(([k, v]) => `${k}${v ? ` (sha256 ${v.slice(0, 12)}…)` : ''}`).join('; ')}</dd>
          <dt>Input hash</dt><dd>{run.inputHash}</dd>
        </dl>
      </Panel>
      <Panel title="Output series" aside={n ? `${n.toLocaleString()} rows · page ${page + 1} of ${pages}` : ''}>
        {err && <div className="banner err">{err}</div>}
        {series === 'loading' && <p className="status-line"><span className="spinner" aria-hidden /> Loading…</p>}
        {series === null && !err && (
          <div className="state"><h3>Series not available</h3><p>Time series are kept in memory for runs made in this session and in the database for saved runs. Reproduce the run from Experiments to regenerate it.</p></div>
        )}
        {series && series !== 'loading' && (
          <>
            <div className="actions" style={{ marginBottom: 10 }}>
              <button className="btn small" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</button>
              <button className="btn small" disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)}>Next</button>
              <button className="btn" onClick={() => download(`${safeName(run.label)}_${run.id.slice(0, 8)}_series.csv`, columnsToCsv(series.columns as Record<string, ArrayLike<unknown>>, [
                `run: ${run.id}`, `label: ${run.label}`, 'class: simulated', `model: ${run.modelVersionId}`, `resolution: ${run.timeResolution}`, `input_hash: ${run.inputHash}`,
              ]))}>Export series as CSV</button>
            </div>
            <div className="table-wrap"><table className="data">
              <thead><tr>{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
              <tbody>{Array.from({ length: Math.min(PAGE, n - page * PAGE) }, (_, i) => page * PAGE + i).map((i) => (
                <tr key={i}>{cols.map((c) => { const v = (series.columns[c] as ArrayLike<unknown>)[i]; return <td key={c}>{typeof v === 'number' ? fmt(v, 4) : String(v ?? '')}</td>; })}</tr>
              ))}</tbody>
            </table></div>
          </>
        )}
      </Panel>
    </>
  );
}
