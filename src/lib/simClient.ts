import type { TaskPayload, TaskResults, WorkerRequest, WorkerResponse } from './simTypes';

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, {
  resolve: (v: { result: unknown; elapsedMs: number }) => void;
  reject: (e: Error) => void;
  onProgress?: (f: number) => void;
}>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
    const m = ev.data;
    const p = pending.get(m.id);
    if (!p) return;
    if (m.kind === 'progress') { p.onProgress?.(m.fraction); return; }
    pending.delete(m.id);
    if (m.ok) p.resolve({ result: m.result, elapsedMs: m.elapsedMs });
    else p.reject(new Error(m.error));
  };
  worker.onerror = (ev) => {
    for (const p of pending.values()) p.reject(new Error(ev.message || 'Simulation worker crashed'));
    pending.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

/** Runs a simulation task in the Web Worker so the UI thread never blocks. Long tasks report progress (0–1). */
export function runTask<T extends WorkerRequest['task']>(
  payload: TaskPayload<T> & { task: T },
  onProgress?: (fraction: number) => void,
): Promise<{ result: TaskResults[T]; elapsedMs: number }> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: { result: unknown; elapsedMs: number }) => void, reject, onProgress });
    getWorker().postMessage({ ...payload, id } as WorkerRequest);
  });
}
