/// <reference lib="webworker" />
import { optimiseTrip } from '../model/dp';
import { simulateDuty } from '../model/duty';
import { compareStrategies, sweepParameter } from '../model/experiments';
import { runGhiForecast } from '../model/forecast';
import { rangeTest, simulateTrip } from '../model/trip';
import { monteCarloParams, oatSensitivity, weatherYear } from '../model/uncertainty';
import { checkDutyRun, checkTripRun } from '../model/validation';
import type { WorkerRequest, WorkerResponse } from './simTypes';

const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  const req = ev.data;
  const t0 = performance.now();
  let lastSent = 0;
  const progress = (fraction: number) => {
    const now = performance.now();
    if (now - lastSent < 80 && fraction < 1) return;
    lastSent = now;
    ctx.postMessage({ id: req.id, kind: 'progress', fraction } satisfies WorkerResponse);
  };
  try {
    let result: unknown;
    switch (req.task) {
      case 'trip': {
        const r = simulateTrip(req.inputs, req.cycle);
        result = { ...r, validation: checkTripRun(req.inputs, r) };
        break;
      }
      case 'range':
        result = rangeTest(req.inputs, req.cycle);
        break;
      case 'duty': {
        const r = simulateDuty(req.inputs, req.duty, req.weather, req.trips, new Map(req.cycles.map((c) => [c.key, c])));
        result = { ...r, validation: checkDutyRun(req.inputs, req.duty, r) };
        break;
      }
      case 'compare':
        result = compareStrategies(req.inputs, req.cycle);
        break;
      case 'dp': {
        const dp = optimiseTrip(req.inputs, req.cycle, req.options);
        result = { dp, rule: simulateTrip(req.inputs, req.cycle), validation: checkTripRun(req.inputs, dp.result) };
        break;
      }
      case 'sweep':
        result = sweepParameter(req.inputs, req.cycle, req.path, req.values, req.pareto);
        break;
      case 'forecast':
        result = runGhiForecast(req.tsLocal, req.ghi);
        break;
      case 'sensitivity':
        result = oatSensitivity(req.inputs, req.cycle, req.specs, progress);
        break;
      case 'monte_carlo':
        result = monteCarloParams(req.inputs, req.cycle, req.specs, req.n, req.seed, progress);
        break;
      case 'weather_year':
        result = weatherYear(req.inputs, req.duty, req.weather, req.trips, new Map(req.cycles.map((c) => [c.key, c])), progress);
        break;
    }
    ctx.postMessage({ id: req.id, kind: 'done', ok: true, result, elapsedMs: performance.now() - t0 } satisfies WorkerResponse);
  } catch (e) {
    ctx.postMessage({ id: req.id, kind: 'done', ok: false, error: e instanceof Error ? e.message : String(e), elapsedMs: performance.now() - t0 } satisfies WorkerResponse);
  }
};
