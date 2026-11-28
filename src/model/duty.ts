import { capacityJ, driveStep, emptyLedger, initialState, parkedInterval, subLedgers } from './engine';
import { computeMetrics } from './metrics';
import { assertValid, validateDuty, validateInputs } from './validate';
import type {
  DriveCycle, DutyConfig, DutyResult, HourlySeries, Ledger, ScheduledTrip, SimulationInputs, WeatherWindow,
} from './types';

const HOUR_S = 3600;
/** Fallback ambient temperature for missing observations (STC cell reference). Counted and reported. */
const MISSING_TEMP_C = 25;

function isoHour(startDate: string, h: number): string {
  const t = new Date(Date.parse(`${startDate}T00:00:00Z`) + h * HOUR_S * 1000);
  return t.toISOString().slice(0, 13) + ':00:00';
}

function parseHms(s: string): number {
  const [hh = '0', mm = '0', ss = '0'] = s.split(':');
  return Number(hh) * 3600 + Number(mm) * 60 + Number(ss);
}

const DIFF_KEYS = [
  'pvAvailableJ', 'pvUsedJ', 'fuelCellJ', 'hydrogenKg', 'batteryDischargeBusJ', 'batteryChargeBusJ',
  'unmetJ', 'distanceM', 'drivingS',
] as const;

/**
 * Multi-day duty simulation on hourly weather observations.
 *
 *  - Each hour uses that hour's mean GHI and air temperature (no interpolation).
 *  - Trips follow their drive cycle at 1 Hz; a trip uses the weather of the hour it starts in,
 *    even if it runs into the next hour (disclosed simplification).
 *  - Between trips the vehicle is parked: no traction or auxiliary load; PV may charge the battery
 *    (extension `parkedPvCharging`). The fuel cell is off while parked.
 *  - Optional refuelling at 00:00 when the tank is below `refuelBelowFraction` of capacity.
 */
export function simulateDuty(
  inputs: SimulationInputs,
  cfg: DutyConfig,
  weather: WeatherWindow,
  trips: ScheduledTrip[],
  cycles: Map<string, DriveCycle>,
): DutyResult {
  assertValid([...validateInputs(inputs), ...validateDuty(cfg)]);
  const nHours = cfg.days * 24;
  if (weather.tsLocal.length < nHours) {
    throw new Error(`weather window has ${weather.tsLocal.length} hours; ${nHours} required`);
  }
  for (let h = 0; h < nHours; h++) {
    const expected = isoHour(cfg.startDate, h);
    if (weather.tsLocal[h]!.slice(0, 19).replace(' ', 'T') !== expected) {
      throw new Error(`weather not contiguous at hour ${h}: expected ${expected}, got ${weather.tsLocal[h]}`);
    }
  }

  // Bucket trips by hour index.
  const startMs = Date.parse(`${cfg.startDate}T00:00:00Z`);
  const byHour = new Map<number, { offsetS: number; cycle: DriveCycle }[]>();
  let tripCount = 0;
  for (const t of trips) {
    const cycle = cycles.get(t.cycleKey);
    if (!cycle) throw new Error(`unknown drive cycle ${t.cycleKey}`);
    const dayIdx = Math.round((Date.parse(`${t.date}T00:00:00Z`) - startMs) / 86400000);
    if (dayIdx < 0 || dayIdx >= cfg.days) continue;
    const sec = parseHms(t.startLocal);
    const h = dayIdx * 24 + Math.floor(sec / HOUR_S);
    const list = byHour.get(h) ?? [];
    list.push({ offsetS: sec % HOUR_S, cycle });
    byHour.set(h, list);
    tripCount++;
  }
  for (const list of byHour.values()) list.sort((a, b) => a.offsetS - b.offsetS);

  const capJ = capacityJ(inputs.battery);
  const state = initialState(inputs);
  const start = { ...state };
  const ledger = emptyLedger();
  let socMin = state.soc;
  let missing = 0;
  let carryS = 0;
  const dailyLedgers: Ledger[] = [];
  let dayStart: Ledger = { ...ledger };

  const f = () => new Float64Array(nHours);
  const hourly: HourlySeries = {
    tsLocal: [], ghiWm2: f(), tempC: f(), pvAvailableKwh: f(), pvUsedKwh: f(), pvCurtailedKwh: f(),
    fuelCellKwh: f(), hydrogenKg: f(), batteryDischargeKwh: f(), batteryChargeKwh: f(), unmetKwh: f(),
    distanceKm: f(), drivingS: f(), socEnd: f(), hydrogenEndKg: f(), trips: new Uint16Array(nHours),
  };

  for (let h = 0; h < nHours; h++) {
    if (h % 24 === 0 && cfg.refuelBelowFraction > 0) {
      const cap = inputs.fuelCell.tankCapacityKg;
      if (state.hydrogenKg < cfg.refuelBelowFraction * cap) {
        ledger.hydrogenRefuelledKg += cap - state.hydrogenKg;
        ledger.refuels += 1;
        state.hydrogenKg = cap;
      }
    }
    const ghiObs = weather.ghiWm2[h];
    const tObs = weather.tempC[h];
    if (ghiObs == null || tObs == null) missing++;
    const G = Math.max(0, (ghiObs ?? 0) * cfg.irradianceScale);
    const T = (tObs ?? MISSING_TEMP_C) + cfg.temperatureOffsetC;
    const before: Ledger = { ...ledger };

    let cursor = Math.min(carryS, HOUR_S);
    carryS = Math.max(0, carryS - HOUR_S);
    for (const trip of byHour.get(h) ?? []) {
      const tripStart = Math.max(trip.offsetS, cursor);
      parkedInterval(inputs, capJ, state, tripStart - cursor, G, T, cfg.parkedPvCharging, ledger);
      const c = trip.cycle;
      const n = c.speedKmh.length - 1;
      for (let k = 0; k < n; k++) {
        driveStep(inputs, capJ, state, c.speedKmh[k]! / 3.6, c.speedKmh[k + 1]! / 3.6, c.sampleIntervalS, G, T, ledger);
        if (state.soc < socMin) socMin = state.soc;
      }
      cursor = tripStart + n * c.sampleIntervalS;
      hourly.trips[h] = hourly.trips[h]! + 1;
    }
    if (cursor < HOUR_S) {
      parkedInterval(inputs, capJ, state, HOUR_S - cursor, G, T, cfg.parkedPvCharging, ledger);
    } else {
      carryS += cursor - HOUR_S;
    }
    if (state.soc < socMin) socMin = state.soc;

    hourly.tsLocal.push(weather.tsLocal[h]!);
    hourly.ghiWm2[h] = G;
    hourly.tempC[h] = T;
    const d = (k: (typeof DIFF_KEYS)[number]) => ledger[k] - before[k];
    hourly.pvAvailableKwh[h] = d('pvAvailableJ') / 3.6e6;
    hourly.pvUsedKwh[h] = d('pvUsedJ') / 3.6e6;
    hourly.pvCurtailedKwh[h] = (d('pvAvailableJ') - d('pvUsedJ')) / 3.6e6;
    hourly.fuelCellKwh[h] = d('fuelCellJ') / 3.6e6;
    hourly.hydrogenKg[h] = d('hydrogenKg');
    hourly.batteryDischargeKwh[h] = d('batteryDischargeBusJ') / 3.6e6;
    hourly.batteryChargeKwh[h] = d('batteryChargeBusJ') / 3.6e6;
    hourly.unmetKwh[h] = d('unmetJ') / 3.6e6;
    hourly.distanceKm[h] = d('distanceM') / 1000;
    hourly.drivingS[h] = d('drivingS');
    hourly.socEnd[h] = state.soc;
    hourly.hydrogenEndKg[h] = state.hydrogenKg;
    if (h % 24 === 23) {
      dailyLedgers.push(subLedgers(ledger, dayStart));
      dayStart = { ...ledger };
    }
  }

  return {
    kind: 'duty',
    hourly,
    ledger,
    dailyLedgers,
    metrics: computeMetrics(inputs, ledger, start, state, socMin),
    tripCount,
    weatherMissingHours: missing,
    final: state,
  };
}
