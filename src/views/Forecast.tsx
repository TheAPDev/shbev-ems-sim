import { useMemo, useState } from 'react';
import { Legend, TimeChart } from '../components/charts';
import { EmptyState, Panel, RunBar, useRun } from '../components/common';
import { fmt } from '../lib/format';
import { runAndRecord } from '../lib/runners';
import type { TaskResults } from '../lib/simTypes';
import { useLab } from '../state';

type Report = TaskResults['forecast'];

export function Forecast() {
  const lab = useLab();
  const { phase, last, start } = useRun<Report>();
  const [dataset, setDataset] = useState('nasa_power_hyderabad_2024');
  const [week, setWeek] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const sites = lab.datasets?.filter((d) => d.kind === 'weather') ?? [];

  const run = () => start('Loading a year of hourly GHI and fitting…', async () => {
    const rec = await runAndRecord<Report>({ kind: 'forecast', datasetId: dataset, startDate: '2024-01-01', days: 366 });
    setWeek(0);
    return rec;
  });

  const r = last?.value;
  const weeks = r ? Math.ceil(r.testSeries.tsLocal.length / 168) : 0;
  const slice = useMemo(() => {
    if (!r) return null;
    const a = week * 168, b = Math.min(a + 168, r.testSeries.tsLocal.length);
    return {
      x: Float64Array.from({ length: b - a }, (_, i) => i),
      ts: r.testSeries.tsLocal.slice(a, b),
      actual: r.testSeries.actual.slice(a, b), model: r.testSeries.model.slice(a, b),
      pers: r.testSeries.persistence.slice(a, b), clim: r.testSeries.climatology.slice(a, b),
    };
  }, [r, week]);

  return (
    <div className="results" style={{ maxWidth: 1180 }}>
      <Panel title="Day-ahead solar forecasting" aside={<span className="tag experimental">experimental extension — not in the paper</span>}>
        <p className="note" style={{ marginTop: 0 }}>
          The paper says the EMS prioritises PV “when high irradiance is forecast” but does not specify a forecaster. This module fits a ridge regression
          on information available 24 h ahead (lagged GHI, 7-day same-hour mean, 14-day same-hour maximum, hour of day) and scores it on a chronologically
          held-out test period against two naive baselines. Nothing from the test period is used for fitting, scaling or choosing λ.
        </p>
        <div className="actions" style={{ marginTop: 8 }}>
          <label htmlFor="fc-ds" className="muted">Site</label>
          <select id="fc-ds" value={dataset} onChange={(e) => setDataset(e.target.value)}>
            {(sites.length ? sites : [{ id: dataset, name: dataset }]).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </div>
      </Panel>
      <RunBar phase={phase} onRun={run} label="Fit and evaluate" />
      {!r ? (
        <EmptyState title="No forecast evaluated yet">Fitting uses the full 2024 hourly series for one site (8,784 hours) and takes about a second.</EmptyState>
      ) : (
        <>
          <Panel title="Held-out test performance" aside={`test period ${r.split.testRange[0].slice(0, 10)} to ${r.split.testRange[1].slice(0, 10)} · ${r.split.nTest} h`}>
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>Forecast</th><th>RMSE, daylight</th><th>MAE, daylight</th><th>Bias, daylight</th><th>RMSE, all hours</th><th>n daylight</th></tr></thead>
                <tbody>
                  {([['Ridge regression', r.test.model], ['Persistence (t − 24 h)', r.test.persistence], ['Climatology (7-day same hour)', r.test.climatology]] as const).map(([label, s]) => (
                    <tr key={label}><td>{label}</td><td>{fmt(s.daylight.rmse, 1)} W/m²</td><td>{fmt(s.daylight.mae, 1)} W/m²</td><td>{fmt(s.daylight.mbe, 1)} W/m²</td><td>{fmt(s.all.rmse, 1)} W/m²</td><td>{s.daylight.n}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="note">
              Skill versus persistence: <b>{fmt(r.skillVsPersistencePct, 1)} %</b>; versus climatology: <b>{fmt(r.skillVsClimatologyPct, 1)} %</b> (RMSE on daylight hours; positive = better than the baseline).
              {r.skillVsClimatologyPct <= 0 && ' The model does not beat the climatology baseline on this site, so it adds nothing over a 7-day average here.'}
              {' '}Daylight hours are defined causally: those whose same-hour maximum over the previous 14 days is above zero.
              The input data are satellite/reanalysis estimates, so these scores describe agreement with NASA POWER, not with ground measurements.
            </p>
          </Panel>
          <Panel title="Forecast vs observed" aside="one test week at a time">
            <div className="actions" style={{ marginBottom: 8 }}>
              <button className="btn small" disabled={week === 0} onClick={() => setWeek((w) => w - 1)}>Previous week</button>
              <span className="muted">Week {week + 1} of {weeks} · from {slice?.ts[0]?.slice(0, 10)}</span>
              <button className="btn small" disabled={week >= weeks - 1} onClick={() => setWeek((w) => w + 1)}>Next week</button>
            </div>
            <Legend items={[{ label: 'Observed GHI', color: 'var(--c-solar)' }, { label: 'Ridge', color: 'var(--c-hydrogen)' }, { label: 'Persistence', color: 'var(--ink-3)', dashed: true }, { label: 'Climatology', color: 'var(--c-battery)', dashed: true }]} />
            {slice && (
              <TimeChart x={slice.x} hover={hover} onHover={setHover} xFormat={(i) => { const t = slice.ts[Math.round(i)]; return t ? `${t.slice(5, 10)} ${t.slice(11, 13)}h` : ''; }}
                yLabel="W/m²" ariaLabel="Forecast and observed GHI for one test week" height={240}
                series={[
                  { key: 'obs', label: 'Observed', color: 'var(--c-solar)', values: slice.actual, digits: 0, unit: 'W/m²' },
                  { key: 'm', label: 'Ridge', color: 'var(--c-hydrogen)', values: slice.model, digits: 0, unit: 'W/m²' },
                  { key: 'p', label: 'Persistence', color: 'var(--ink-3)', values: slice.pers, dashed: true, digits: 0, unit: 'W/m²' },
                  { key: 'c', label: 'Climatology', color: 'var(--c-battery)', values: slice.clim, dashed: true, digits: 0, unit: 'W/m²' },
                ]} />
            )}
          </Panel>
          <div className="two">
            <Panel title="Split" aside="chronological, no shuffling">
              <dl className="kv">
                <dt>Warm-up</dt><dd>{r.split.warmupH} h (features need 14 days of history)</dd>
                <dt>Train</dt><dd>{r.split.trainRange[0].slice(0, 10)} – {r.split.trainRange[1].slice(0, 10)} ({r.split.nTrain} h)</dd>
                <dt>Validation</dt><dd>{r.split.valRange[0].slice(0, 10)} – {r.split.valRange[1].slice(0, 10)} ({r.split.nVal} h)</dd>
                <dt>Test</dt><dd>{r.split.testRange[0].slice(0, 10)} – {r.split.testRange[1].slice(0, 10)} ({r.split.nTest} h)</dd>
                <dt>λ selected</dt><dd>{r.lambda} (lowest validation RMSE; then refit on train + validation)</dd>
              </dl>
              <table className="data" style={{ marginTop: 10 }}>
                <thead><tr><th>λ</th><th>Validation RMSE, daylight</th></tr></thead>
                <tbody>{r.lambdaSelection.map((l) => <tr key={l.lambda} className={l.lambda === r.lambda ? 'best' : ''}><td>{l.lambda}</td><td>{fmt(l.valRmseDaylight, 2)} W/m²</td></tr>)}</tbody>
              </table>
            </Panel>
            <Panel title="Coefficients" aside="on standardised features, W/m² per SD">
              <table className="data"><tbody>{r.coefficients.map((c) => <tr key={c.name}><td>{c.name}</td><td>{fmt(c.value, 2)}</td></tr>)}</tbody></table>
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
