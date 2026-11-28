import { MODEL_VERSION_ID } from '../model/constants';
import { runHash } from '../model/hash';
import { METRIC_BY_KEY } from '../model/metrics';
import { PARAMETER_DEFS, PRESETS, getParam, provenanceFor } from '../model/parameters';
import type { DutyConfig, Ledger, Metrics, SimulationInputs } from '../model/types';
import type { DpOptions } from '../model/dp';
import type { ParamPath } from '../model/parameters';
import type { McSpec, SensitivitySpec } from '../model/uncertainty';
import type { ValidationReport } from '../model/validation';
import { supabase } from './supabase';

export type RunKind = 'trip' | 'duty' | 'dp_benchmark' | 'sweep' | 'forecast' | 'sensitivity' | 'monte_carlo' | 'weather_year';

export type RunConfig =
  | { kind: 'trip'; presetKey: string; inputs: SimulationInputs; cycleKey: string; repetitions?: number }
  | { kind: 'duty'; presetKey: string; inputs: SimulationInputs; duty: DutyConfig }
  | { kind: 'dp_benchmark'; presetKey: string; inputs: SimulationInputs; cycleKey: string; dp: Partial<DpOptions> }
  | { kind: 'sweep'; presetKey: string; inputs: SimulationInputs; cycleKey: string; path: ParamPath; values: number[]; pareto: { x: string; y: string } }
  | { kind: 'sensitivity'; presetKey: string; inputs: SimulationInputs; cycleKey: string; specs: SensitivitySpec[] }
  | { kind: 'monte_carlo'; presetKey: string; inputs: SimulationInputs; cycleKey: string; specs: McSpec[]; n: number; seed: number }
  | { kind: 'weather_year'; presetKey: string; inputs: SimulationInputs; duty: DutyConfig }
  | { kind: 'forecast'; datasetId: string; startDate: string; days: number };

export type LabConfig = Exclude<RunConfig, { kind: 'forecast' }>;

export interface SeriesPayload { resolution: '1s' | '1h' | 'step' | 'day'; columns: Record<string, ArrayLike<number> | string[]> }

/** Everything needed to audit and reproduce a run. Kept in the browser; mirrored to Supabase when a session exists. */
export interface RunRecord {
  id: string;
  kind: RunKind;
  label: string;
  status: 'running' | 'succeeded' | 'failed';
  config: RunConfig;
  inputHash: string;
  modelVersionId: string;
  datasetVersions: Record<string, string | null>;
  timeResolution: string;
  horizonS: number | null;
  seed: number | null;
  startedAt: string;
  finishedAt: string | null;
  error: string | null;
  metrics: Metrics;
  validation: ValidationReport | null;
  assumptions: string[];
  ledger: Ledger | null;
  database: 'saved' | 'not_saved' | 'failed';
  databaseNote?: string;
}

export interface SessionInfo {
  status: 'unconfigured' | 'signed_in' | 'unavailable';
  userId?: string;
  message?: string;
}

let sessionPromise: Promise<SessionInfo> | null = null;

/** Anonymous Supabase session: each browser gets a private owner id for its runs and scenarios. */
export function ensureSession(): Promise<SessionInfo> {
  if (!supabase) return Promise.resolve({ status: 'unconfigured', message: 'Database not configured.' });
  sessionPromise ??= (async () => {
    const { data } = await supabase.auth.getSession();
    if (data.session) return { status: 'signed_in', userId: data.session.user.id } as SessionInfo;
    const { data: d2, error } = await supabase.auth.signInAnonymously();
    if (error || !d2.user) {
      sessionPromise = null;
      return {
        status: 'unavailable',
        message: error?.message.includes('disabled')
          ? 'Database saving is off: anonymous sign-ins are disabled for this Supabase project. Runs are kept in this browser only.'
          : `Sign-in failed (${error?.message ?? 'unknown error'}). Runs are kept in this browser only.`,
      } as SessionInfo;
    }
    return { status: 'signed_in', userId: d2.user.id } as SessionInfo;
  })();
  return sessionPromise;
}

// ---------------------------------------------------------------- browser run log

const LOG_KEY = 'shbev.runs.v2';
const LOG_CAP = 150;
const seriesCache = new Map<string, SeriesPayload>();
type Listener = () => void;
const listeners = new Set<Listener>();

export function onLogChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const emit = () => listeners.forEach((f) => f());

export function readLog(): RunRecord[] {
  try {
    const raw = localStorage.getItem(LOG_KEY);
    return raw ? (JSON.parse(raw) as RunRecord[]) : [];
  } catch {
    return [];
  }
}

function writeLog(records: RunRecord[]) {
  try {
    localStorage.setItem(LOG_KEY, JSON.stringify(records.slice(0, LOG_CAP)));
  } catch {
    // Storage full or blocked: keep the most recent half and retry once.
    try { localStorage.setItem(LOG_KEY, JSON.stringify(records.slice(0, Math.floor(LOG_CAP / 2)))); } catch { /* in-memory only */ }
  }
  emit();
}

function upsert(rec: RunRecord) {
  const log = readLog().filter((r) => r.id !== rec.id);
  writeLog([rec, ...log]);
}

export function getSeries(id: string): SeriesPayload | undefined {
  return seriesCache.get(id);
}

export function deleteLocalRun(id: string) {
  seriesCache.delete(id);
  writeLog(readLog().filter((r) => r.id !== id));
}

/** Assumptions attached to every run: parameters not taken from the paper, plus mode-specific simplifications. */
export function runAssumptions(config: RunConfig): string[] {
  if (config.kind === 'forecast') {
    return ['Experimental extension; not part of the paper.', 'Inputs are satellite/reanalysis estimates, not ground measurements.', 'No gap filling; chronological split.'];
  }
  const preset = PRESETS.find((p) => p.key === config.presetKey) ?? PRESETS[0]!;
  const assumed = PARAMETER_DEFS.filter((d) => provenanceFor(preset, d.path).kind === 'assumption')
    .map((d) => `${d.label} = ${+(getParam(config.inputs, d.path) * d.scale).toPrecision(6)} ${d.displayUnit} (assumed)`);
  const modeNotes: Record<string, string[]> = {
    trip: ['Irradiance and ambient temperature held constant over the cycle.', 'Flat regulatory drive cycle unless a grade is set.'],
    duty: ['Hourly NASA POWER weather used without interpolation; horizontal array.', 'Trips use the weather of their starting hour.', 'Synthetic trip schedule.', 'No hydrogen storage losses modelled.'],
    weather_year: ['Each observed day simulated independently from the same initial state.', 'Synthetic trip schedule.'],
    dp_benchmark: ['Experimental extension: non-causal DP optimum; fuel-cell ramp limit ignored.'],
    sweep: ['One-at-a-time variation; other inputs fixed.'],
    sensitivity: ['Local one-at-a-time sensitivity around the baseline; interactions not captured.'],
    monte_carlo: ['Input distributions are ASSUMED, not fitted to data: results show sensitivity to assumptions, not empirical uncertainty.'],
  };
  return [...(modeNotes[config.kind] ?? []), 'Fuel-cell efficiency constant; battery modelled as an energy bucket with constant efficiencies.', ...assumed];
}

export interface RecordedRun<T> {
  value: T;
  record: RunRecord;
  elapsedMs: number;
}

const round = (v: number) => (Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : null);

function encodeColumns(cols: SeriesPayload['columns']) {
  const out: Record<string, (number | null)[] | string[]> = {};
  let n = 0;
  for (const [k, arr] of Object.entries(cols)) {
    out[k] = Array.isArray(arr) && typeof arr[0] === 'string' ? (arr as string[]) : Array.from(arr as ArrayLike<number>, round);
    n = Math.max(n, arr.length);
  }
  return { out, n };
}

/**
 * Run lifecycle: create the audit record (`running`) → execute in the worker → attach metrics, validation,
 * ledger and series → mark `succeeded` or `failed`. The record is always kept in the browser and also
 * written to Supabase when an authenticated session exists.
 */
export async function recordRun<T>(
  args: {
    config: RunConfig; label: string; datasetVersions: Record<string, string | null>;
    timeResolution: string; horizonS: number | null; seed?: number | null; scenarioId?: string | null;
  },
  execute: () => Promise<{ value: T; metrics: Metrics; series?: SeriesPayload; ledger?: Ledger; validation?: ValidationReport; elapsedMs: number }>,
): Promise<RecordedRun<T>> {
  const inputHash = await runHash(MODEL_VERSION_ID, args.config, args.datasetVersions);
  const rec: RunRecord = {
    id: crypto.randomUUID(), kind: args.config.kind, label: args.label.slice(0, 200), status: 'running', config: args.config,
    inputHash, modelVersionId: MODEL_VERSION_ID, datasetVersions: args.datasetVersions, timeResolution: args.timeResolution,
    horizonS: args.horizonS, seed: args.seed ?? null, startedAt: new Date().toISOString(), finishedAt: null, error: null,
    metrics: {}, validation: null, assumptions: runAssumptions(args.config), ledger: null, database: 'not_saved',
  };
  const session = await ensureSession();
  let dbOk = false;
  if (supabase && session.status === 'signed_in') {
    const { error } = await supabase.from('simulation_runs').insert({
      id: rec.id, kind: rec.kind, status: 'running', label: rec.label, config: rec.config, input_hash: inputHash,
      model_version_id: MODEL_VERSION_ID, dataset_ids: Object.keys(args.datasetVersions), dataset_versions: args.datasetVersions,
      scenario_id: args.scenarioId ?? null, engine: 'browser-worker', time_resolution: rec.timeResolution,
      horizon_s: rec.horizonS, random_seed: rec.seed, assumptions: rec.assumptions,
    });
    if (error) { rec.database = 'failed'; rec.databaseNote = error.message; } else dbOk = true;
  } else {
    rec.databaseNote = session.message;
  }
  upsert(rec);

  let out: Awaited<ReturnType<typeof execute>>;
  try {
    out = await execute();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    Object.assign(rec, { status: 'failed', error: msg.slice(0, 4000), finishedAt: new Date().toISOString() });
    if (supabase && dbOk) await supabase.from('simulation_runs').update({ status: 'failed', error: rec.error, finished_at: rec.finishedAt }).eq('id', rec.id);
    upsert(rec);
    throw e;
  }

  Object.assign(rec, {
    status: 'succeeded', finishedAt: new Date().toISOString(), metrics: out.metrics,
    validation: out.validation ?? null, ledger: out.ledger ?? null,
  });
  if (out.series) seriesCache.set(rec.id, out.series);

  if (supabase && dbOk) {
    try {
      const metricRows = Object.entries(out.metrics).filter(([k]) => METRIC_BY_KEY.has(k))
        .map(([metric_key, v]) => ({ run_id: rec.id, metric_key, value: v == null || !Number.isFinite(v) ? null : v }));
      if (metricRows.length) {
        const { error } = await supabase.from('run_metrics').insert(metricRows);
        if (error) throw new Error(`metrics: ${error.message}`);
      }
      if (out.series) {
        const { out: cols, n } = encodeColumns(out.series.columns);
        const resolution = out.series.resolution === 'day' ? 'step' : out.series.resolution;
        const { error } = await supabase.from('run_series').insert({ run_id: rec.id, resolution, n_points: n, columns: cols });
        if (error) throw new Error(`series: ${error.message}`);
      }
      const { error } = await supabase.from('simulation_runs').update({
        status: 'succeeded', finished_at: rec.finishedAt, validation: rec.validation, validation_status: rec.validation?.status ?? null, ledger: rec.ledger,
      }).eq('id', rec.id);
      if (error) throw new Error(`status: ${error.message}`);
      rec.database = 'saved';
    } catch (e) {
      rec.database = 'failed';
      rec.databaseNote = e instanceof Error ? e.message : String(e);
      await supabase.from('simulation_runs').update({ status: 'failed', error: `Persistence: ${rec.databaseNote}`, finished_at: rec.finishedAt }).eq('id', rec.id);
    }
  }
  upsert(rec);
  return { value: out.value, record: rec, elapsedMs: out.elapsedMs };
}

// ---------------------------------------------------------------- database-side history

interface DbRunRow {
  id: string; kind: RunKind; status: RunRecord['status']; label: string | null; config: RunConfig; input_hash: string;
  model_version_id: string; dataset_versions: Record<string, string | null>; error: string | null; started_at: string;
  finished_at: string | null; time_resolution: string | null; horizon_s: number | null; random_seed: number | null;
  assumptions: string[]; validation: ValidationReport | null; ledger: Ledger | null;
}

/** Browser log merged with database runs (database rows win; their metrics are fetched on demand). */
export async function listRuns(): Promise<RunRecord[]> {
  const local = readLog();
  if (!supabase) return local;
  const session = await ensureSession();
  if (session.status !== 'signed_in') return local;
  const { data, error } = await supabase.from('simulation_runs')
    .select('id,kind,status,label,config,input_hash,model_version_id,dataset_versions,error,started_at,finished_at,time_resolution,horizon_s,random_seed,assumptions,validation,ledger')
    .order('started_at', { ascending: false }).limit(150);
  if (error) throw new Error(`Could not load runs: ${error.message}`);
  const byId = new Map(local.map((r) => [r.id, r]));
  for (const d of data as DbRunRow[]) {
    const l = byId.get(d.id);
    byId.set(d.id, {
      id: d.id, kind: d.kind, label: d.label ?? d.id, status: d.status, config: d.config, inputHash: d.input_hash,
      modelVersionId: d.model_version_id, datasetVersions: d.dataset_versions ?? {}, timeResolution: d.time_resolution ?? '—',
      horizonS: d.horizon_s, seed: d.random_seed, startedAt: d.started_at, finishedAt: d.finished_at, error: d.error,
      metrics: l?.metrics ?? {}, validation: d.validation, assumptions: d.assumptions ?? [], ledger: d.ledger, database: 'saved',
    });
  }
  return [...byId.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export async function getRunMetrics(ids: string[]): Promise<Record<string, Metrics>> {
  if (!supabase || !ids.length) return {};
  const { data, error } = await supabase.from('run_metrics').select('run_id,metric_key,value').in('run_id', ids);
  if (error) throw new Error(`Could not load metrics: ${error.message}`);
  const out: Record<string, Metrics> = {};
  for (const r of data as { run_id: string; metric_key: string; value: number | null }[]) (out[r.run_id] ??= {})[r.metric_key] = r.value;
  return out;
}

export async function loadSeries(id: string): Promise<SeriesPayload | null> {
  const local = seriesCache.get(id);
  if (local) return local;
  if (!supabase) return null;
  const { data, error } = await supabase.from('run_series').select('resolution,columns').eq('run_id', id).maybeSingle();
  if (error) throw new Error(`Could not load series: ${error.message}`);
  return data ? { resolution: data.resolution, columns: data.columns } as SeriesPayload : null;
}

export async function deleteRun(r: RunRecord): Promise<void> {
  deleteLocalRun(r.id);
  if (supabase && r.database === 'saved') {
    const { error } = await supabase.from('simulation_runs').delete().eq('id', r.id);
    if (error) throw new Error(`Could not delete run from the database: ${error.message}`);
  }
}

// ---------------------------------------------------------------- scenarios

export interface ScenarioRow {
  id: string;
  name: string;
  description: string | null;
  kind: RunKind;
  preset_id: string | null;
  config: LabConfig;
  created_at: string;
  storage: 'database' | 'browser';
}

const SC_KEY = 'shbev.scenarios.v1';
const readScenarios = (): ScenarioRow[] => { try { return JSON.parse(localStorage.getItem(SC_KEY) ?? '[]') as ScenarioRow[]; } catch { return []; } };
const writeScenarios = (s: ScenarioRow[]) => { try { localStorage.setItem(SC_KEY, JSON.stringify(s.slice(0, 200))); } catch { /* ignore */ } emit(); };

export async function saveScenario(name: string, description: string, config: LabConfig): Promise<ScenarioRow> {
  const session = await ensureSession();
  if (supabase && session.status === 'signed_in') {
    const { data, error } = await supabase.from('scenarios').insert({
      name, description: description || null, kind: config.kind, preset_id: config.presetKey, config,
    }).select('*').single();
    if (error) throw new Error(`Could not save scenario: ${error.message}`);
    emit();
    return { ...(data as ScenarioRow), storage: 'database' };
  }
  const row: ScenarioRow = {
    id: crypto.randomUUID(), name, description: description || null, kind: config.kind, preset_id: config.presetKey,
    config, created_at: new Date().toISOString(), storage: 'browser',
  };
  writeScenarios([row, ...readScenarios()]);
  return row;
}

export async function listScenarios(): Promise<ScenarioRow[]> {
  const local = readScenarios();
  if (!supabase) return local;
  const session = await ensureSession();
  if (session.status !== 'signed_in') return local;
  const { data, error } = await supabase.from('scenarios').select('*').order('created_at', { ascending: false }).limit(200);
  if (error) throw new Error(`Could not load scenarios: ${error.message}`);
  return [...(data as ScenarioRow[]).map((r) => ({ ...r, storage: 'database' as const })), ...local];
}

export async function deleteScenario(s: ScenarioRow): Promise<void> {
  if (s.storage === 'browser') { writeScenarios(readScenarios().filter((x) => x.id !== s.id)); return; }
  if (!supabase) return;
  const { error } = await supabase.from('scenarios').delete().eq('id', s.id);
  if (error) throw new Error(`Could not delete scenario: ${error.message}`);
  emit();
}
