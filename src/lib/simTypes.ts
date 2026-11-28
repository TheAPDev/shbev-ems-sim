import type { DpOptions, DpResult } from '../model/dp';
import type { SweepRow } from '../model/experiments';
import type { ForecastReport } from '../model/forecast';
import type { ParamPath } from '../model/parameters';
import type {
  DriveCycle, DutyConfig, DutyResult, Metrics, ScheduledTrip, SimulationInputs, TripResult, WeatherWindow,
} from '../model/types';
import type { DayOutcome, McResult, McSpec, SensitivityRow, SensitivitySpec } from '../model/uncertainty';
import type { ValidationReport } from '../model/validation';

type Req<T extends string, P> = { id: number; task: T } & P;

export type WorkerRequest =
  | Req<'trip', { inputs: SimulationInputs; cycle: DriveCycle }>
  | Req<'range', { inputs: SimulationInputs; cycle: DriveCycle }>
  | Req<'duty', { inputs: SimulationInputs; duty: DutyConfig; weather: WeatherWindow; trips: ScheduledTrip[]; cycles: DriveCycle[] }>
  | Req<'compare', { inputs: SimulationInputs; cycle: DriveCycle }>
  | Req<'dp', { inputs: SimulationInputs; cycle: DriveCycle; options?: Partial<DpOptions> }>
  | Req<'sweep', { inputs: SimulationInputs; cycle: DriveCycle; path: ParamPath; values: number[]; pareto?: { x: string; y: string } }>
  | Req<'forecast', { tsLocal: string[]; ghi: (number | null)[] }>
  | Req<'sensitivity', { inputs: SimulationInputs; cycle: DriveCycle; specs: SensitivitySpec[] }>
  | Req<'monte_carlo', { inputs: SimulationInputs; cycle: DriveCycle; specs: McSpec[]; n: number; seed: number }>
  | Req<'weather_year', { inputs: SimulationInputs; duty: DutyConfig; weather: WeatherWindow; trips: ScheduledTrip[]; cycles: DriveCycle[] }>;

export type WorkerResponse =
  | { id: number; kind: 'progress'; fraction: number }
  | { id: number; kind: 'done'; ok: true; result: unknown; elapsedMs: number }
  | { id: number; kind: 'done'; ok: false; error: string; elapsedMs: number };

export interface TaskResults {
  trip: TripResult & { validation: ValidationReport };
  range: { rangeKm: number; repetitions: number; exhausted: boolean; hydrogenUsedKg: number };
  duty: DutyResult & { validation: ValidationReport };
  compare: { key: string; label: string; note: string; inputs: SimulationInputs; metrics: Metrics }[];
  dp: { dp: DpResult; rule: TripResult; validation: ValidationReport };
  sweep: SweepRow[];
  forecast: ForecastReport;
  sensitivity: { base: Metrics; rows: SensitivityRow[] };
  monte_carlo: McResult;
  weather_year: DayOutcome[];
}

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;
export type TaskPayload<T extends WorkerRequest['task']> = DistributiveOmit<Extract<WorkerRequest, { task: T }>, 'id'>;
