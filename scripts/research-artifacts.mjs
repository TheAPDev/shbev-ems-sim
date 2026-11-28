// Generates the research evidence package in research_artifacts/ by running the SAME engine
// the web app uses (src/model via Vite SSR) on inputs fetched from the Supabase database.
// Usage: node scripts/research-artifacts.mjs
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const ROOT = new URL('../', import.meta.url);
const OUT = new URL('research_artifacts/', ROOT);
const RES = new URL('simulation_results/', OUT);
const VAL = new URL('validation/', OUT);
for (const d of [RES, VAL]) mkdirSync(d, { recursive: true });

// ---------------------------------------------------------------- config & helpers
const env = Object.fromEntries(readFileSync(new URL('.env.local', ROOT), 'utf8').split(/\r?\n/)
  .filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const SB = env.VITE_SUPABASE_URL, KEY = env.VITE_SUPABASE_PUBLISHABLE_KEY;
if (!SB || !KEY) throw new Error('VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY missing in .env.local');
const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
const sha = (s) => createHash('sha256').update(s).digest('hex');
const provenanceLog = [];

async function rest(path) {
  const r = await fetch(`${SB}/rest/v1/${path}`, { headers: H });
  if (!r.ok) throw new Error(`GET ${path}: ${r.status} ${await r.text()}`);
  const t = await r.text();
  provenanceLog.push({ request: `GET /rest/v1/${path.split('?')[0]}`, response_sha256: sha(t), bytes: t.length });
  return JSON.parse(t);
}
async function rpc(fn, body) {
  const r = await fetch(`${SB}/rest/v1/rpc/${fn}`, { method: 'POST', headers: H, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`RPC ${fn}: ${r.status} ${await r.text()}`);
  const t = await r.text();
  provenanceLog.push({ request: `POST /rest/v1/rpc/${fn} ${JSON.stringify(body)}`, response_sha256: sha(t), bytes: t.length });
  return JSON.parse(t);
}
async function paged(path) {
  const out = [];
  for (let off = 0; ; off += 1000) {
    const rows = await rest(`${path}&limit=1000&offset=${off}`);
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

const cell = (v) => (v == null || (typeof v === 'number' && !Number.isFinite(v)) ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
function writeCsv(url, header, rows, preamble = []) {
  const text = [...preamble.map((p) => `# ${p}`), header.join(','), ...rows.map((r) => r.map(cell).join(','))].join('\n') + '\n';
  writeFileSync(url, text);
  return { file: url.pathname.split('/research_artifacts/')[1], rows: rows.length, sha256: sha(text) };
}
const files = [];
const csv = (name, header, rows, preamble) => { const f = writeCsv(new URL(name, RES), header, rows, preamble); files.push(f); return f; };

// ---------------------------------------------------------------- load engine
const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const M = await vite.ssrLoadModule('/src/model/index.ts');
const bundled = JSON.parse(readFileSync(new URL('src/data/driveCycles.json', ROOT), 'utf8'));
await vite.close();

const PRESET = (k) => structuredClone(M.PRESETS.find((p) => p.key === k).inputs);
const started = new Date().toISOString();

// ---------------------------------------------------------------- inputs from the database
console.log('Fetching dataset metadata and inputs from Supabase…');
const datasets = await rest('datasets?select=*&order=id');
const cycles = new Map();
for (const c of bundled) {
  const rows = await paged(`drive_cycle_points?select=t_s,speed_kmh&dataset_id=eq.${c.key}&order=t_s`);
  const speeds = rows.map((r) => r.speed_kmh);
  const maxDiff = Math.max(...speeds.map((v, i) => Math.abs(v - c.speedKmh[i])));
  if (speeds.length !== c.speedKmh.length || maxDiff > 1e-3) throw new Error(`cycle ${c.key}: database and bundled copy differ (max ${maxDiff})`);
  cycles.set(c.key, { key: c.key, name: c.name, speedKmh: speeds, sampleIntervalS: 1, sha256: c.sha256, dbVsBundledMaxAbsDiff: maxDiff });
}
const weather = {};
for (const id of ['nasa_power_hyderabad_2024', 'nasa_power_dubai_2024']) {
  const [w] = await rpc('weather_window', { p_dataset: id, p_from: '2024-01-01T00:00:00', p_to: '2025-01-01T00:00:00' });
  weather[id] = { tsLocal: w.ts_local, ghiWm2: w.ghi_wm2, tempC: w.temp_c, windMs: w.wind_ms, qc: w.qc_flags };
}
const monthly = {};
for (const id of Object.keys(weather)) monthly[id] = await rpc('weather_monthly', { p_dataset: id });
const schedule = (await paged('trip_schedule?select=trip_date,start_local,cycle_id&dataset_id=eq.sched_delivery_3w_2024&order=trip_date,trip_seq'))
  .map((r) => ({ date: r.trip_date, startLocal: r.start_local, cycleKey: r.cycle_id }));
const presetDb = await rest('vehicle_presets?select=id,inputs');
for (const p of presetDb) {
  const local = M.PRESETS.find((x) => x.key === p.id);
  if (local && M.canonicalJson(local.inputs) !== M.canonicalJson(p.inputs)) throw new Error(`preset ${p.id}: database differs from engine`);
}

// ---------------------------------------------------------------- inputs exports (observed / standard / synthetic)
csv('inputs_weather_hourly_2024.csv', ['dataset_id', 'class', 'ts_local_hour_beginning', 'ghi_wm2', 'temp_c', 'wind_ms', 'qc_flags'],
  Object.entries(weather).flatMap(([id, w]) => w.tsLocal.map((t, i) => [id, 'observed (satellite/reanalysis-derived)', t, w.ghiWm2[i], w.tempC[i], w.windMs[i], w.qc[i]])),
  ['Source: NASA POWER hourly API (CERES SYN1deg, MERRA-2) via Supabase table weather_observations', 'Units: GHI W/m2 (hourly mean), temperature degC, wind m/s; local solar time']);
csv('inputs_weather_monthly_2024.csv', ['dataset_id', 'class', 'month', 'days', 'mean_daily_ghi_kwh_m2', 'mean_temp_c', 'max_ghi_wm2', 'max_temp_c', 'missing_hours'],
  Object.entries(monthly).flatMap(([id, m]) => m.map((r) => [id, 'derived from observed', r.month, r.days, r.mean_daily_kwh_m2, r.mean_temp_c, r.max_ghi_wm2, r.max_temp_c, r.missing_hours])),
  ['Derived in-database by public.weather_monthly() from weather_observations']);
csv('inputs_drive_cycles.csv', ['cycle_id', 'class', 't_s', 'speed_kmh'],
  [...cycles.values()].flatMap((c) => c.speedKmh.map((v, i) => [c.key, 'regulatory standard trace', i, v])),
  ['Sources: UNECE GTR 15 via EC JRC wltp (WLTC); US EPA (UDDS, HWFET, mph converted x1.609344)']);
csv('inputs_trip_schedule_delivery_3w_2024.csv', ['dataset_id', 'class', 'trip_date', 'start_local', 'cycle_id'],
  schedule.map((t) => ['sched_delivery_3w_2024', 'SYNTHETIC', t.date, t.startLocal, t.cycleKey]),
  ['SYNTHETIC schedule generated deterministically in-database (md5 hash generator); not observed operations']);
csv('inputs_parameters.csv', ['preset', 'parameter', 'label', 'value', 'unit', 'provenance', 'source'],
  M.PRESETS.flatMap((p) => M.PARAMETER_DEFS.map((d) => {
    const pv = M.provenanceFor(p, d.path);
    return [p.key, d.path, d.label, M.getParam(p.inputs, d.path), d.unit, pv.kind, pv.kind === 'assumption' ? 'implementation assumption' : pv.source];
  })), ['provenance: paper = stated in Sharma et al. 2026 (doi:10.5281/zenodo.21597354); assumption = not in the paper']);

// ---------------------------------------------------------------- scenarios
const validations = [];
const scenarioDefs = [];
const metricRows = [];
function record(id, description, metrics, validation, extra = {}) {
  scenarioDefs.push({ id, description, ...extra });
  for (const [k, v] of Object.entries(metrics)) metricRows.push([id, k, v, M.METRIC_BY_KEY.get(k)?.unit ?? '']);
  if (validation) validations.push({ scenario: id, ...validation });
}

console.log('S1 baseline trip…');
const pilot = PRESET('pilot_3w');
const wltc1 = cycles.get('wltc_class1');
const s1 = M.simulateTrip(pilot, wltc1);
const v1 = M.checkTripRun(pilot, s1);
record('S1', 'Pilot three-wheeler, WLTC Class 1, paper speed-threshold rule (40 km/h), G = 800 W/m2, Ta = 30 degC', s1.metrics, v1,
  { preset: 'pilot_3w', cycle: 'wltc_class1', resolution_s: 1, horizon_s: wltc1.speedKmh.length - 1, inputs: pilot });
const ts = s1.series;
csv('S1_trip_timeseries_1s.csv', ['t_s', 'speed_kmh_input', 'load_w', 'pv_available_w', 'pv_used_w', 'fuel_cell_w', 'battery_w_pos_discharge', 'unmet_w', 'soc', 'hydrogen_kg', 'ems_mode'],
  Array.from(ts.tS, (t, i) => [t, ts.speedKmh[i], ts.loadW[i], ts.pvAvailableW[i], ts.pvUsedW[i], ts.fuelCellW[i], ts.batteryW[i], ts.unmetW[i], ts.soc[i], ts.hydrogenKg[i], ts.mode[i]]),
  ['SIMULATED (model shbev-ems), scenario S1', 'ems_mode: 0 PV+battery, 1 fuel cell, 2 recovery']);

console.log('S2 strategy comparison + DP…');
const strat = M.compareStrategies(pilot, wltc1);
const dp = M.optimiseTrip(pilot, wltc1);
const vdp = M.checkTripRun(pilot, dp.result);
for (const s of strat) record(`S2_${s.key}`, `Strategy comparison on S1 conditions: ${s.label}`, s.metrics, M.checkTripRun(s.inputs, M.simulateTrip(s.inputs, wltc1)));
record('S2_dp', 'EXTENSION: dynamic-programming optimum of Eq. 4 J (non-causal; ramp limit ignored)', dp.result.metrics, vdp,
  { dp_options: dp.options, dp_predicted_cost: dp.predictedCost, dp_evaluations: dp.evaluations });
const STRAT_KEYS = ['h2_consumed_kg', 'h2_soc_corrected_kg', 'soc_end', 'pv_used_kwh', 'solar_share_pct', 'efc', 'fc_on_s', 'fc_starts', 'unmet_kwh', 'cost_usd', 'objective_J'];
csv('S2_strategy_comparison.csv', ['strategy', 'label', ...STRAT_KEYS],
  [...strat.map((s) => [s.key, s.label, ...STRAT_KEYS.map((k) => s.metrics[k])]), ['dp', 'Optimised DP (extension)', ...STRAT_KEYS.map((k) => dp.result.metrics[k])]],
  ['SIMULATED; units: kg, kg, %, kWh, %, cycles, s, count, kWh, USD, dimensionless', 'J = 1*E[kWh] + 1*H[kg] + 1*C[USD] + 1*D[cycles] (preset weights)']);

console.log('S3 passenger-car strategies…');
const car = PRESET('car_illustrative');
const wltc3 = cycles.get('wltc_class3b');
const strat3 = M.compareStrategies(car, wltc3);
const dp3 = M.optimiseTrip(car, wltc3);
for (const s of strat3) record(`S3_${s.key}`, `Illustrative car, WLTC 3b: ${s.label}`, s.metrics, M.checkTripRun(s.inputs, M.simulateTrip(s.inputs, wltc3)));
record('S3_dp', 'EXTENSION: DP optimum, illustrative car, WLTC 3b', dp3.result.metrics, M.checkTripRun(car, dp3.result));
csv('S3_strategy_comparison_car.csv', ['strategy', 'label', ...STRAT_KEYS],
  [...strat3.map((s) => [s.key, s.label, ...STRAT_KEYS.map((k) => s.metrics[k])]), ['dp', 'Optimised DP (extension)', ...STRAT_KEYS.map((k) => dp3.result.metrics[k])]], ['SIMULATED; all car parameters are assumptions']);

console.log('S4 duty week…');
const dutyCfg = { weatherDatasetId: 'nasa_power_hyderabad_2024', scheduleDatasetId: 'sched_delivery_3w_2024', startDate: '2024-04-01', days: 7,
  irradianceScale: 1, temperatureOffsetC: 0, parkedPvCharging: true, refuelBelowFraction: 0.3 };
const wH = weather.nasa_power_hyderabad_2024;
const startIdx = wH.tsLocal.findIndex((t) => t.startsWith('2024-04-01T00'));
const win = { tsLocal: wH.tsLocal.slice(startIdx, startIdx + 168), ghiWm2: wH.ghiWm2.slice(startIdx, startIdx + 168), tempC: wH.tempC.slice(startIdx, startIdx + 168) };
const tripsWeek = schedule.filter((t) => t.date >= '2024-04-01' && t.date < '2024-04-08');
const s4 = M.simulateDuty(pilot, dutyCfg, win, tripsWeek, cycles);
const v4 = M.checkDutyRun(pilot, dutyCfg, s4);
record('S4', 'Pilot three-wheeler, Hyderabad weather 2024-04-01 to 04-07, synthetic delivery schedule, parked PV charging, refuel <30 % at 00:00', s4.metrics, v4,
  { duty: dutyCfg, trips: tripsWeek.length, resolution: '1 h weather, 1 s driving', horizon_s: 7 * 86400 });
const hh = s4.hourly;
csv('S4_duty_hourly.csv', ['ts_local', 'ghi_wm2_input', 'temp_c_input', 'pv_available_kwh', 'pv_used_kwh', 'pv_curtailed_kwh', 'fuel_cell_kwh', 'hydrogen_consumed_kg', 'battery_discharge_kwh', 'battery_charge_kwh', 'unmet_kwh', 'distance_km', 'driving_s', 'soc_end', 'hydrogen_end_kg', 'trips_started'],
  hh.tsLocal.map((t, i) => [t, hh.ghiWm2[i], hh.tempC[i], hh.pvAvailableKwh[i], hh.pvUsedKwh[i], hh.pvCurtailedKwh[i], hh.fuelCellKwh[i], hh.hydrogenKg[i], hh.batteryDischargeKwh[i], hh.batteryChargeKwh[i], hh.unmetKwh[i], hh.distanceKm[i], hh.drivingS[i], hh.socEnd[i], hh.hydrogenEndKg[i], hh.trips[i]]),
  ['ghi/temp are OBSERVED inputs (NASA POWER); all other columns SIMULATED', 'Trip schedule is SYNTHETIC']);

console.log('S5 weather year (366 days)…');
const s5 = M.weatherYear(pilot, { ...dutyCfg, days: 1 }, { tsLocal: wH.tsLocal, ghiWm2: wH.ghiWm2, tempC: wH.tempC }, schedule, cycles);
const DAILY = ['distance_km', 'pv_available_kwh', 'pv_used_kwh', 'pv_curtailed_kwh', 'h2_consumed_kg', 'solar_share_pct', 'soc_end', 'unmet_kwh'];
csv('S5_weather_year_daily.csv', ['date', 'daily_ghi_kwh_m2_observed', 'trips', ...DAILY],
  s5.map((d) => [d.date, d.dailyGhiKwhM2, d.trips, ...DAILY.map((k) => d.metrics[k])]),
  ['Each 2024 day simulated independently from the same initial state (SOC 70 %, full tank)', 'daily_ghi is OBSERVED; trips SYNTHETIC; other columns SIMULATED']);
const s5sum = Object.fromEntries(DAILY.map((k) => [k, M.summarize(s5.map((d) => d.metrics[k]))]));
csv('S5_weather_year_summary.csv', ['metric', 'unit', 'n', 'mean', 'sd', 'p5', 'p50', 'p95', 'min', 'max'],
  DAILY.map((k) => [k, M.METRIC_BY_KEY.get(k).unit, s5sum[k].n, s5sum[k].mean, s5sum[k].sd, s5sum[k].p5, s5sum[k].p50, s5sum[k].p95, s5sum[k].min, s5sum[k].max]),
  ['Empirical distribution over observed 2024 weather days (not parameter uncertainty)']);
let s5Hard = 0;
for (let d = 0; d < 366; d++) {
  const w = { tsLocal: wH.tsLocal.slice(d * 24, d * 24 + 24), ghiWm2: wH.ghiWm2.slice(d * 24, d * 24 + 24), tempC: wH.tempC.slice(d * 24, d * 24 + 24) };
  const date = w.tsLocal[0].slice(0, 10);
  const cfg = { ...dutyCfg, startDate: date, days: 1, refuelBelowFraction: 0 };
  const r = M.simulateDuty(pilot, cfg, w, schedule.filter((t) => t.date === date), cycles);
  if (M.checkDutyRun(pilot, cfg, r).checks.some((c) => c.severity === 'hard' && !c.pass)) s5Hard++;
}
validations.push({ scenario: 'S5', status: s5Hard ? 'fail' : 'pass', checks: [{ key: 'all_days_hard_checks', label: 'Hard validation checks on all 366 day-runs', value: s5Hard, tolerance: 0, unit: 'failing days', pass: s5Hard === 0, severity: 'hard', detail: '' }] });
scenarioDefs.push({ id: 'S5', description: 'All 366 days of 2024 (Hyderabad), pilot three-wheeler, synthetic delivery schedule, each day independent' });

console.log('S6 threshold sweep…');
const vals = M.linspace(0, 70, 15);
const s6 = M.sweepParameter(pilot, wltc1, 'ems.speedThresholdKmh', vals, { x: 'h2_soc_corrected_kg', y: 'efc' });
csv('S6_threshold_sweep.csv', ['speed_threshold_kmh', 'pareto_h2corr_vs_efc', ...STRAT_KEYS], s6.map((r) => [r.value, r.pareto ? 1 : 0, ...STRAT_KEYS.map((k) => r.metrics[k])]),
  ['SIMULATED one-at-a-time sweep of ems.speedThresholdKmh on S1 conditions']);
scenarioDefs.push({ id: 'S6', description: 'Switching-threshold sweep 0-70 km/h (15 points) on S1 conditions' });

console.log('S7 one-at-a-time sensitivity…');
const spans = [
  ['pv.irradianceWm2', 200, 1000], ['pv.ambientTempC', 10, 45], ['fuelCell.efficiency', 0.4, 0.6], ['pv.ratedPowerWp', 607.5, 1822.5],
  ['battery.capacityKwh', 2.5, 7.5], ['vehicle.massKg', 440, 660], ['vehicle.auxiliaryPowerW', 0, 600], ['vehicle.drivetrainEfficiency', 0.8, 0.95],
  ['vehicle.dragCoefficient', 0.3825, 0.5175], ['ems.speedThresholdKmh', 20, 60],
].map(([path, low, high]) => ({ path, low, high }));
const s7 = M.oatSensitivity(pilot, wltc1, spans);
const OUTS = ['h2_soc_corrected_kg', 'h2_consumed_kg', 'pv_used_kwh', 'energy_intensity_wh_km'];
csv('S7_oat_sensitivity.csv', ['parameter', 'label', 'unit', 'base', 'low', 'high', ...OUTS.flatMap((k) => [`${k}_base`, `${k}_at_low`, `${k}_at_high`])],
  s7.rows.map((r) => [r.path, r.label, M.PARAMETER_DEFS.find((d) => d.path === r.path).unit, r.base, r.low, r.high, ...OUTS.flatMap((k) => [s7.base[k], r.outLow[k], r.outHigh[k]])]),
  ['SIMULATED local one-at-a-time sensitivity on S1 conditions; ranges are ASSUMED exploration spans, not measured variability']);
scenarioDefs.push({ id: 'S7', description: 'One-at-a-time sensitivity, 10 parameters, S1 conditions', specs: spans });

console.log('S8 Monte Carlo (assumed distributions)…');
const SEED = 20261013;
const s8 = M.monteCarloParams(pilot, wltc1, spans.map((s) => ({ path: s.path, dist: { kind: 'triangular', low: s.low, mode: M.getParam(pilot, s.path), high: s.high } })), 500, SEED);
csv('S8_monte_carlo_samples.csv', ['sample', ...spans.map((s) => `in:${s.path}`), ...OUTS],
  s8.samples.map((x, i) => [i, ...spans.map((s) => x.inputs[s.path]), ...OUTS.map((k) => x.outputs[k])]),
  [`ASSUMED triangular distributions (low, baseline, high); n=500; seed=${SEED}; mulberry32 PRNG`, 'Expresses sensitivity to assumptions, NOT empirical uncertainty']);
scenarioDefs.push({ id: 'S8', description: 'Monte Carlo over assumed triangular distributions, n = 500', seed: SEED, failures: s8.failures });

// ---------------------------------------------------------------- energy balance evidence
const ledgers = { S1: s1.ledger, S2_dp: dp.result.ledger, S4: s4.ledger };
const LHV = M.LHV_H2_J_PER_KG;
csv('energy_balance_ledgers.csv', ['scenario', 'quantity', 'kwh', 'side'], Object.entries(ledgers).flatMap(([id, l]) => [
  ['solar_incident', l.solarIncidentJ, 'primary'], ['pv_available', l.pvAvailableJ, 'carrier'], ['pv_used', l.pvUsedJ, 'bus_in'], ['pv_curtailed', l.pvAvailableJ - l.pvUsedJ, 'loss'],
  ['h2_lhv_consumed', l.hydrogenKg * LHV, 'primary'], ['fuel_cell_output', l.fuelCellJ, 'bus_in'], ['fuel_cell_heat', l.hydrogenKg * LHV - l.fuelCellJ, 'loss'],
  ['battery_discharge_bus', l.batteryDischargeBusJ, 'bus_in'], ['battery_charge_bus', l.batteryChargeBusJ, 'bus_out'],
  ['battery_conversion_loss', l.batteryDischargeCellJ - l.batteryDischargeBusJ + l.batteryChargeBusJ - l.batteryChargeCellJ, 'loss'],
  ['regen_absorbed', l.regenToBusJ - l.regenRejectedJ, 'bus_in'], ['regen_rejected_friction', l.regenRejectedJ, 'loss'], ['unmet', l.unmetJ, 'bus_in'],
  ['traction_input', l.tractionInputJ, 'bus_out'], ['auxiliaries', l.auxiliaryJ, 'bus_out'], ['wheel_traction', l.wheelTractionJ, 'use'],
  ['drivetrain_loss', l.tractionInputJ - l.wheelTractionJ, 'loss'],
].map(([q, j, side]) => [id, q, j / 3.6e6, side])), ['SIMULATED energy ledger (J converted to kWh)']);

csv('scenario_metrics_long.csv', ['scenario', 'metric', 'value', 'unit'], metricRows, ['SIMULATED outputs of model shbev-ems; definitions in results_inventory.md']);
csv('validation_checks.csv', ['scenario', 'scenario_status', 'check', 'label', 'value', 'tolerance', 'unit', 'severity', 'pass'],
  validations.flatMap((v) => v.checks.map((c) => [v.scenario, v.status, c.key, c.label, c.value, c.tolerance, c.unit, c.severity, c.pass])),
  ['Internal-consistency and physical-bound checks of simulated outputs (verification, not experimental validation)']);
writeFileSync(new URL('validation_checks.json', VAL), JSON.stringify(validations, null, 2));

// ---------------------------------------------------------------- reference checks against published values
const refChecks = [...cycles.values()].map((c) => {
  const ref = { wltc_class1: 11.428, wltc_class3b: 23.266, epa_udds: 11.99, epa_hwfet: 16.51 }[c.key];
  const km = c.speedKmh.reduce((a, b) => a + b, 0) / 3600;
  return [c.key, 'distance_km', km, ref, Math.abs(km - ref), 'published cycle distance (UNECE GTR 15 / EPA)'];
});
csv('reference_checks.csv', ['item', 'quantity', 'computed', 'reference', 'abs_diff', 'reference_source'], refChecks,
  ['Input-data verification against published cycle distances. No measured vehicle data exist for model validation.']);

// ---------------------------------------------------------------- manifest
const manifest = {
  generated_at: started,
  generator: 'scripts/research-artifacts.mjs',
  model: { id: M.MODEL_VERSION_ID, engine: 'TypeScript (src/model), deterministic; executed in Node via Vite SSR', node: process.version },
  paper: { doi: '10.5281/zenodo.21597354', url: 'https://zenodo.org/records/21597354', pdf_md5: '8f377f10bd8de230ea668b1563a93d46' },
  database: { url: SB, project_ref: SB.replace('https://', '').split('.')[0], access: 'publishable key, read-only reference tables' },
  datasets: datasets.map((d) => ({ id: d.id, class: d.provenance, publisher: d.publisher, source_url: d.source_url, license: d.license, retrieved_on: d.retrieved_on,
    version_sha256: d.source_sha256 ?? d.metadata?.response_sha256 ?? null, time_resolution: d.time_resolution, temporal_coverage: d.temporal_coverage })),
  cycle_db_vs_bundled_max_abs_diff_kmh: Object.fromEntries([...cycles.values()].map((c) => [c.key, c.dbVsBundledMaxAbsDiff])),
  data_requests: provenanceLog,
  scenarios: scenarioDefs,
  random_seeds: { S8: SEED },
  outputs: files,
};
writeFileSync(new URL('reproducibility_manifest.json', OUT), JSON.stringify(manifest, null, 2));
console.log(`Done: ${files.length} CSV files, ${validations.length} validated scenarios, hard failures: ${validations.filter((v) => v.status === 'fail').length}`);
