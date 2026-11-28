import { MODEL_VERSION_ID } from '../model/constants';
import { runHash } from '../model/hash';
import { repeatCycle } from '../model/trip';
import type { DriveCycle, Ledger, Metrics } from '../model/types';
import type { ValidationReport } from '../model/validation';
import { summarize } from '../model/uncertainty';
import { CYCLE_SHA256, fetchCycle, fetchDatasets, fetchSchedule, fetchWeather, weatherChecksum, type DatasetMeta } from './data';
import { recordRun, type RecordedRun, type RunConfig, type SeriesPayload } from './persistence';
import { runTask } from './simClient';
import type { TaskResults } from './simTypes';

export interface Execution<T> {
  value: T;
  metrics: Metrics;
  series?: SeriesPayload;
  ledger?: Ledger;
  validation?: ValidationReport;
  elapsedMs: number;
}

interface Plan {
  label: string;
  datasetVersions: Record<string, string | null>;
  timeResolution: string;
  horizonS: number | null;
  seed: number | null;
}

/**
 * Version of the data-access pipeline (queries, paging, parsing). It is recorded with every run and is
 * part of the input hash, so a change in how data reach the engine is detected on reproduction.
 * v2: schedule queries page past PostgREST's 1000-row cap.
 */
export const DATA_PIPELINE_VERSION = 'v2';

let metaCache: Promise<DatasetMeta[]> | null = null;
const metas = () => (metaCache ??= fetchDatasets().catch((e) => { metaCache = null; throw e; }));
const cycleVersion = (k: string) => ({ [k]: CYCLE_SHA256[k] ?? null });

async function loadCycle(key: string, reps = 1): Promise<DriveCycle> {
  return repeatCycle((await fetchCycle(key)).cycle, reps);
}

async function loadDutyInputs(d: { weatherDatasetId: string; scheduleDatasetId: string; startDate: string; days: number }) {
  const [weather, trips, m] = await Promise.all([
    fetchWeather(d.weatherDatasetId, d.startDate, d.days), fetchSchedule(d.scheduleDatasetId, d.startDate, d.days), metas(),
  ]);
  if (weather.tsLocal.length < d.days * 24) throw new Error(`Weather covers only ${weather.tsLocal.length} of ${d.days * 24} hours; choose an earlier start date or fewer days.`);
  const keys = [...new Set(trips.map((t) => t.cycleKey))];
  const cycles = await Promise.all(keys.map((k) => loadCycle(k)));
  const versions: Record<string, string | null> = { [d.weatherDatasetId]: weatherChecksum(m.find((x) => x.id === d.weatherDatasetId)), [d.scheduleDatasetId]: null };
  for (const k of keys) versions[k] = CYCLE_SHA256[k] ?? null;
  return { weather, trips, cycles, versions };
}

/** Plan metadata (label, data versions, resolution, horizon, seed) without executing. */
export async function planFor(config: RunConfig): Promise<Plan> {
  const plan = await planCore(config);
  return { ...plan, datasetVersions: { ...plan.datasetVersions, data_access_pipeline: DATA_PIPELINE_VERSION } };
}

async function planCore(config: RunConfig): Promise<Plan> {
  switch (config.kind) {
    case 'trip': {
      const reps = config.repetitions ?? 1;
      const c = await loadCycle(config.cycleKey, reps);
      return { label: `Trip · ${config.presetKey} · ${c.name} · ${config.inputs.ems.strategy}`, datasetVersions: cycleVersion(config.cycleKey),
        timeResolution: `${c.sampleIntervalS} s`, horizonS: (c.speedKmh.length - 1) * c.sampleIntervalS, seed: null };
    }
    case 'duty':
    case 'weather_year': {
      const d = config.duty;
      const m = await metas();
      const days = config.kind === 'weather_year' ? 366 : d.days;
      return {
        label: config.kind === 'duty' ? `Duty · ${config.presetKey} · ${d.weatherDatasetId} · ${d.startDate} + ${d.days} d` : `Weather year · ${config.presetKey} · ${d.weatherDatasetId}`,
        datasetVersions: { [d.weatherDatasetId]: weatherChecksum(m.find((x) => x.id === d.weatherDatasetId)), [d.scheduleDatasetId]: null },
        timeResolution: '1 h weather; 1 s while driving', horizonS: days * 86400, seed: null,
      };
    }
    case 'dp_benchmark':
    case 'sweep':
    case 'sensitivity':
    case 'monte_carlo': {
      const c = await loadCycle(config.cycleKey);
      const names: Record<string, string> = { dp_benchmark: 'DP benchmark', sweep: `Sweep ${'path' in config ? config.path : ''}`, sensitivity: 'Sensitivity', monte_carlo: 'Monte Carlo' };
      return { label: `${names[config.kind]} · ${config.presetKey} · ${c.name}`, datasetVersions: cycleVersion(config.cycleKey),
        timeResolution: '1 s', horizonS: (c.speedKmh.length - 1) * c.sampleIntervalS, seed: config.kind === 'monte_carlo' ? config.seed : null };
    }
    case 'forecast': {
      const m = await metas();
      return { label: `Forecast · ${config.datasetId}`, datasetVersions: { [config.datasetId]: weatherChecksum(m.find((x) => x.id === config.datasetId)) },
        timeResolution: '1 h', horizonS: config.days * 86400, seed: null };
    }
  }
}

/** Fetches the data a configuration needs and executes it in the worker. Pure with respect to persistence. */
export async function executeConfig(config: RunConfig, onProgress?: (f: number) => void): Promise<Execution<unknown>> {
  switch (config.kind) {
    case 'trip': {
      const cycle = await loadCycle(config.cycleKey, config.repetitions ?? 1);
      const { result: r, elapsedMs } = await runTask({ task: 'trip', inputs: config.inputs, cycle });
      const s = r.series;
      return {
        value: r, metrics: r.metrics, ledger: r.ledger, validation: r.validation, elapsedMs,
        series: { resolution: '1s', columns: {
          t_s: s.tS, speed_kmh: s.speedKmh, load_w: s.loadW, pv_available_w: s.pvAvailableW, pv_used_w: s.pvUsedW,
          fuel_cell_w: s.fuelCellW, battery_w: s.batteryW, unmet_w: s.unmetW, soc: s.soc, hydrogen_kg: s.hydrogenKg, mode: s.mode,
        } },
      };
    }
    case 'duty': {
      const { weather, trips, cycles } = await loadDutyInputs(config.duty);
      const { result: r, elapsedMs } = await runTask({ task: 'duty', inputs: config.inputs, duty: config.duty, weather, trips, cycles });
      const h = r.hourly;
      return {
        value: r, metrics: r.metrics, ledger: r.ledger, validation: r.validation, elapsedMs,
        series: { resolution: '1h', columns: {
          ts_local: h.tsLocal, ghi_wm2: h.ghiWm2, temp_c: h.tempC, pv_available_kwh: h.pvAvailableKwh, pv_used_kwh: h.pvUsedKwh,
          pv_curtailed_kwh: h.pvCurtailedKwh, fuel_cell_kwh: h.fuelCellKwh, hydrogen_kg: h.hydrogenKg,
          battery_discharge_kwh: h.batteryDischargeKwh, battery_charge_kwh: h.batteryChargeKwh, unmet_kwh: h.unmetKwh,
          distance_km: h.distanceKm, driving_s: h.drivingS, soc_end: h.socEnd, hydrogen_end_kg: h.hydrogenEndKg, trips: h.trips,
        } },
      };
    }
    case 'dp_benchmark': {
      const cycle = await loadCycle(config.cycleKey);
      const [c, d] = await Promise.all([runTask({ task: 'compare', inputs: config.inputs, cycle }), runTask({ task: 'dp', inputs: config.inputs, cycle, options: config.dp })]);
      const dp = d.result.dp;
      return {
        value: { rows: c.result, dp }, metrics: dp.result.metrics, ledger: dp.result.ledger, validation: d.result.validation,
        elapsedMs: c.elapsedMs + d.elapsedMs,
        series: { resolution: '1s', columns: { fc_command_w: dp.schedule, soc: dp.result.series.soc, speed_kmh: dp.result.series.speedKmh } },
      };
    }
    case 'sweep': {
      const cycle = await loadCycle(config.cycleKey);
      const { result, elapsedMs } = await runTask({ task: 'sweep', inputs: config.inputs, cycle, path: config.path, values: config.values, pareto: config.pareto });
      const cols: Record<string, number[]> = { value: result.map((r) => r.value), pareto: result.map((r) => (r.pareto ? 1 : 0)) };
      for (const k of Object.keys(result[0]?.metrics ?? {})) cols[k] = result.map((r) => r.metrics[k] ?? Number.NaN);
      return { value: result, metrics: {}, elapsedMs, series: { resolution: 'step', columns: cols } };
    }
    case 'sensitivity': {
      const cycle = await loadCycle(config.cycleKey);
      const { result, elapsedMs } = await runTask({ task: 'sensitivity', inputs: config.inputs, cycle, specs: config.specs }, onProgress);
      return { value: result, metrics: result.base, elapsedMs };
    }
    case 'monte_carlo': {
      const cycle = await loadCycle(config.cycleKey);
      const { result, elapsedMs } = await runTask({ task: 'monte_carlo', inputs: config.inputs, cycle, specs: config.specs, n: config.n, seed: config.seed }, onProgress);
      const keys = Object.keys(result.samples[0]?.outputs ?? {});
      const metrics: Metrics = {};
      for (const k of keys) metrics[k] = summarize(result.samples.map((s) => s.outputs[k] ?? NaN)).p50;
      const cols: Record<string, number[]> = {};
      for (const s of config.specs) cols[`in:${s.path}`] = result.samples.map((x) => x.inputs[s.path] ?? NaN);
      for (const k of keys) cols[k] = result.samples.map((x) => x.outputs[k] ?? NaN);
      return { value: result, metrics, elapsedMs, series: { resolution: 'step', columns: cols } };
    }
    case 'weather_year': {
      const { weather, trips, cycles } = await loadDutyInputs({ ...config.duty, startDate: '2024-01-01', days: 366 });
      const { result, elapsedMs } = await runTask({ task: 'weather_year', inputs: config.inputs, duty: config.duty, weather, trips, cycles }, onProgress);
      const keys = Object.keys(result[0]?.metrics ?? {});
      const metrics: Metrics = {};
      for (const k of keys) metrics[k] = summarize(result.map((d) => d.metrics[k] ?? NaN)).p50;
      const cols: Record<string, number[] | string[]> = { date: result.map((d) => d.date), daily_ghi_kwh_m2: result.map((d) => d.dailyGhiKwhM2), trips: result.map((d) => d.trips) };
      for (const k of keys) cols[k] = result.map((d) => d.metrics[k] ?? NaN);
      return { value: result, metrics, elapsedMs, series: { resolution: 'day', columns: cols } };
    }
    case 'forecast': {
      const wx = await fetchWeather(config.datasetId, config.startDate, config.days);
      const { result, elapsedMs } = await runTask({ task: 'forecast', tsLocal: wx.tsLocal, ghi: wx.ghiWm2 });
      const t = result.test;
      return {
        value: result, elapsedMs,
        metrics: {
          fcst_rmse_model: t.model.daylight.rmse, fcst_rmse_persistence: t.persistence.daylight.rmse, fcst_rmse_climatology: t.climatology.daylight.rmse,
          fcst_mae_model: t.model.daylight.mae, fcst_skill_persistence_pct: result.skillVsPersistencePct,
        },
        series: { resolution: '1h', columns: {
          ts_local: result.testSeries.tsLocal, actual: result.testSeries.actual, model: result.testSeries.model,
          persistence: result.testSeries.persistence, climatology: result.testSeries.climatology,
        } },
      };
    }
  }
}

/** Execute and record a run (browser log always; Supabase when a session exists). */
export async function runAndRecord<T>(config: RunConfig, onProgress?: (f: number) => void): Promise<RecordedRun<T>> {
  const plan = await planFor(config);
  return recordRun<T>({ config, ...plan }, async () => (await executeConfig(config, onProgress)) as Execution<T>);
}

export type TripValue = TaskResults['trip'];
export type DutyValue = TaskResults['duty'];

export interface ReproReport {
  hashMatches: boolean;
  sameModelVersion: boolean;
  compared: number;
  mismatches: { key: string; stored: number | null; fresh: number | null }[];
  validationStatus: ValidationReport['status'] | null;
}

/** Re-executes a stored configuration through the identical code path and compares hash and every stored metric. */
export async function reproduce(stored: { config: RunConfig; inputHash: string; modelVersionId: string; metrics: Metrics }): Promise<ReproReport> {
  const plan = await planFor(stored.config);
  const fresh = await executeConfig(stored.config);
  const hash = await runHash(MODEL_VERSION_ID, stored.config, plan.datasetVersions);
  const mismatches: ReproReport['mismatches'] = [];
  let compared = 0;
  for (const [key, a] of Object.entries(stored.metrics)) {
    const b = fresh.metrics[key] ?? null;
    compared++;
    const same = a == null || b == null ? (a == null) === (b == null) : Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a));
    if (!same) mismatches.push({ key, stored: a, fresh: b });
  }
  return { hashMatches: hash === stored.inputHash, sameModelVersion: stored.modelVersionId === MODEL_VERSION_ID, compared, mismatches, validationStatus: fresh.validation?.status ?? null };
}
