import cycles from '../src/data/driveCycles.json';
import { PRESETS } from '../src/model/parameters';
import type { DriveCycle, Ledger, SimulationInputs } from '../src/model/types';

export const CYCLES: Map<string, DriveCycle> = new Map(
  (cycles as { key: string; name: string; speedKmh: number[]; sampleIntervalS: number }[])
    .map((c) => [c.key, { key: c.key, name: c.name, speedKmh: c.speedKmh, sampleIntervalS: c.sampleIntervalS }]),
);

export const cycle = (key: string): DriveCycle => {
  const c = CYCLES.get(key);
  if (!c) throw new Error(key);
  return c;
};

export const preset = (key: string): SimulationInputs =>
  structuredClone(PRESETS.find((p) => p.key === key)!.inputs);

export const constantCycle = (kmh: number, seconds: number): DriveCycle => ({
  key: `const_${kmh}`, name: 'constant', sampleIntervalS: 1, speedKmh: new Array(seconds + 1).fill(kmh),
});

/** Bus sources minus sinks over the run, J. Should be ~0. */
export function busImbalanceJ(l: Ledger): number {
  const sources = l.pvUsedJ + l.fuelCellJ + l.batteryDischargeBusJ + l.regenToBusJ + l.unmetJ;
  const sinks = l.tractionInputJ + l.auxiliaryJ + l.batteryChargeBusJ + l.regenRejectedJ;
  return sources - sinks;
}
