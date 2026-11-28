import { useState } from 'react';
import { saveScenario, type LabConfig } from '../lib/persistence';
import { useLab } from '../state';

/** Saves the current configuration as a named scenario that can be reloaded and re-run later. */
export function SaveScenario({ config }: { config: LabConfig }) {
  const { session } = useLab();
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [state, setState] = useState<{ s: 'idle' | 'saving' | 'saved' | 'error'; msg?: string }>({ s: 'idle' });
  const where = session?.status === 'signed_in' ? 'the database' : 'this browser';

  const save = async () => {
    setState({ s: 'saving' });
    try {
      const row = await saveScenario(name.trim(), desc.trim(), config);
      setState({ s: 'saved', msg: `Saved “${row.name}” to ${row.storage === 'database' ? 'the database' : 'this browser'}. Reload it from Experiments.` });
      setName(''); setDesc('');
    } catch (e) {
      setState({ s: 'error', msg: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <section className="panel">
      <div className="panel-head"><h2>Save as scenario</h2><span className="aside">stores this configuration in {where}, not the results</span></div>
      <div className="panel-body">
          <form className="actions" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void save(); }}>
            <div className="field" style={{ flex: '1 1 200px' }}>
              <label htmlFor="sc-name">Name</label>
              <input id="sc-name" type="text" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Delivery 3W — 60 km/h threshold" />
            </div>
            <div className="field" style={{ flex: '2 1 280px' }}>
              <label htmlFor="sc-desc">Notes (optional)</label>
              <input id="sc-desc" type="text" maxLength={2000} value={desc} onChange={(e) => setDesc(e.target.value)} />
            </div>
            <button className="btn" type="submit" disabled={!name.trim() || state.s === 'saving'} style={{ alignSelf: 'end' }}>
              {state.s === 'saving' ? 'Saving…' : 'Save scenario'}
            </button>
          </form>
        {state.s === 'saved' && <div className="banner ok" style={{ marginTop: 10 }}>{state.msg}</div>}
        {state.s === 'error' && <div className="banner err" style={{ marginTop: 10 }}>{state.msg}</div>}
      </div>
    </section>
  );
}
