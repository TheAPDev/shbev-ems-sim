import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { PRESETS, setParam as setParamPure, type ParamPath, type Preset } from './model/parameters';
import type { DutyConfig, SimulationInputs } from './model/types';
import { validateInputs, type ValidationIssue } from './model/validate';
import { fetchDatasets, type DatasetMeta } from './lib/data';
import { ensureSession, listRuns, onLogChange, type RunConfig, type RunRecord, type SessionInfo } from './lib/persistence';
import type { DutyValue, TripValue } from './lib/runners';

export const DEFAULT_DUTY: Record<string, DutyConfig> = {
  pilot_3w: {
    weatherDatasetId: 'nasa_power_hyderabad_2024', scheduleDatasetId: 'sched_delivery_3w_2024', startDate: '2024-04-01',
    days: 7, irradianceScale: 1, temperatureOffsetC: 0, parkedPvCharging: true, refuelBelowFraction: 0.3,
  },
  car_illustrative: {
    weatherDatasetId: 'nasa_power_dubai_2024', scheduleDatasetId: 'sched_taxi_2024', startDate: '2024-04-01',
    days: 7, irradianceScale: 1, temperatureOffsetC: 0, parkedPvCharging: true, refuelBelowFraction: 0.3,
  },
};

export interface CurrentRuns {
  trip?: { record: RunRecord; result: TripValue };
  duty?: { record: RunRecord; result: DutyValue };
}

interface LabState {
  preset: Preset;
  inputs: SimulationInputs;
  issues: ValidationIssue[];
  cycleKey: string;
  repetitions: number;
  duty: DutyConfig;
  session: SessionInfo | null;
  datasets: DatasetMeta[] | null;
  datasetsError: string | null;
  log: RunRecord[];
  logError: string | null;
  current: CurrentRuns;
  loadPreset: (key: string) => void;
  setParam: (path: ParamPath, value: number) => void;
  setInputs: (fn: (i: SimulationInputs) => SimulationInputs) => void;
  setCycleKey: (k: string) => void;
  setRepetitions: (n: number) => void;
  setDuty: (patch: Partial<DutyConfig>) => void;
  applyConfig: (c: RunConfig) => void;
  setCurrentTrip: (v: CurrentRuns['trip']) => void;
  setCurrentDuty: (v: CurrentRuns['duty']) => void;
  refreshLog: () => void;
}

const Ctx = createContext<LabState | null>(null);

export function LabProvider({ children }: { children: ReactNode }) {
  const [preset, setPreset] = useState<Preset>(PRESETS[0]!);
  const [inputs, setInputsState] = useState<SimulationInputs>(structuredClone(PRESETS[0]!.inputs));
  const [cycleKey, setCycleKey] = useState(PRESETS[0]!.defaultCycleKey);
  const [repetitions, setRepetitions] = useState(1);
  const [duty, setDutyState] = useState<DutyConfig>(DEFAULT_DUTY[PRESETS[0]!.key]!);
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [datasets, setDatasets] = useState<DatasetMeta[] | null>(null);
  const [datasetsError, setDatasetsError] = useState<string | null>(null);
  const [log, setLog] = useState<RunRecord[]>([]);
  const [logError, setLogError] = useState<string | null>(null);
  const [current, setCurrent] = useState<CurrentRuns>({});

  const refreshLog = useCallback(() => {
    listRuns().then((l) => { setLog(l); setLogError(null); }).catch((e: Error) => setLogError(e.message));
  }, []);

  useEffect(() => {
    ensureSession().then((s) => { setSession(s); refreshLog(); });
    fetchDatasets().then(setDatasets).catch((e: Error) => setDatasetsError(e.message));
    return onLogChange(refreshLog);
  }, [refreshLog]);

  const loadPreset = useCallback((key: string) => {
    const p = PRESETS.find((x) => x.key === key);
    if (!p) return;
    setPreset(p);
    setInputsState(structuredClone(p.inputs));
    setCycleKey(p.defaultCycleKey);
    setRepetitions(1);
    setDutyState(DEFAULT_DUTY[p.key] ?? DEFAULT_DUTY.pilot_3w!);
  }, []);

  const applyConfig = useCallback((c: RunConfig) => {
    if (c.kind === 'forecast') return;
    const p = PRESETS.find((x) => x.key === c.presetKey) ?? PRESETS[0]!;
    setPreset(p);
    setInputsState(structuredClone(c.inputs));
    if ('cycleKey' in c) setCycleKey(c.cycleKey);
    setRepetitions(c.kind === 'trip' ? c.repetitions ?? 1 : 1);
    if (c.kind === 'duty' || c.kind === 'weather_year') setDutyState(c.duty);
  }, []);

  const value = useMemo<LabState>(() => ({
    preset, inputs, issues: validateInputs(inputs), cycleKey, repetitions, duty, session, datasets, datasetsError, log, logError, current,
    loadPreset,
    setParam: (path, v) => setInputsState((i) => setParamPure(i, path, v)),
    setInputs: (fn) => setInputsState((i) => fn(i)),
    setCycleKey,
    setRepetitions,
    setDuty: (patch) => setDutyState((d) => ({ ...d, ...patch })),
    applyConfig,
    setCurrentTrip: (v) => setCurrent((c) => ({ ...c, trip: v })),
    setCurrentDuty: (v) => setCurrent((c) => ({ ...c, duty: v })),
    refreshLog,
  }), [preset, inputs, cycleKey, repetitions, duty, session, datasets, datasetsError, log, logError, current, loadPreset, applyConfig, refreshLog]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLab(): LabState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useLab outside provider');
  return v;
}
