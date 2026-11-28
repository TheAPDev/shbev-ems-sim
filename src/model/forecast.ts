/**
 * EXPERIMENTAL — day-ahead hourly GHI forecasting (not part of the paper's specified method).
 *
 * The paper's AI-EMS "forecasts load" and prioritises PV "when high irradiance is forecast"
 * (§IV-E, §VII-B) but specifies no forecasting model. This module provides a transparent,
 * leakage-free benchmark: a ridge regression on causal features, compared against two naive
 * baselines on the same chronologically held-out test period.
 *
 * Target: GHI at hour t. Information set: observations up to t − 24 h (forecast issued a day ahead).
 * Features: GHI(t−24), GHI(t−48), mean GHI same hour over the previous 7 days, max GHI same hour
 * over the previous 14 days (clear-sky proxy), sin/cos hour of day.
 * Split: chronological 60 % train / 20 % validation (λ selection) / 20 % test, after a 14-day warm-up.
 * Standardisation statistics come from the fitting set only.
 */

export const FEATURE_NAMES = ['ghi_lag24', 'ghi_lag48', 'ghi_mean7d_samehour', 'ghi_max14d_samehour', 'hour_sin', 'hour_cos'];
export const LAMBDAS = [0, 0.1, 1, 10, 100, 1000];
const WARMUP_H = 14 * 24;

export interface ErrorStats {
  n: number;
  mae: number;
  rmse: number;
  mbe: number;
}

export interface ForecastReport {
  horizonH: 24;
  featureNames: string[];
  split: { warmupH: number; nTrain: number; nVal: number; nTest: number; trainRange: [string, string]; valRange: [string, string]; testRange: [string, string] };
  lambdaSelection: { lambda: number; valRmseDaylight: number }[];
  lambda: number;
  coefficients: { name: string; value: number }[];
  test: {
    model: { all: ErrorStats; daylight: ErrorStats };
    persistence: { all: ErrorStats; daylight: ErrorStats };
    climatology: { all: ErrorStats; daylight: ErrorStats };
  };
  /** 1 − RMSE_model / RMSE_persistence on daylight test hours, in %. */
  skillVsPersistencePct: number;
  skillVsClimatologyPct: number;
  testSeries: { tsLocal: string[]; actual: number[]; model: number[]; persistence: number[]; climatology: number[] };
}

function features(ghi: ArrayLike<number>, hourOfDay: number[], t: number): number[] {
  let mean7 = 0;
  for (let d = 1; d <= 7; d++) mean7 += ghi[t - 24 * d]!;
  mean7 /= 7;
  let max14 = 0;
  for (let d = 1; d <= 14; d++) max14 = Math.max(max14, ghi[t - 24 * d]!);
  const h = hourOfDay[t]!;
  return [ghi[t - 24]!, ghi[t - 48]!, mean7, max14, Math.sin((2 * Math.PI * h) / 24), Math.cos((2 * Math.PI * h) / 24)];
}

/** Solves A x = b by Gaussian elimination with partial pivoting (A is small and dense). */
export function solveLinear(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[p]![c]!)) p = r;
    if (Math.abs(M[p]![c]!) < 1e-12) throw new Error('singular system');
    [M[c], M[p]] = [M[p]!, M[c]!];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r]![c]! / M[c]![c]!;
      for (let k = c; k <= n; k++) M[r]![k]! -= f * M[c]![k]!;
    }
  }
  return M.map((row, i) => row[n]! / row[i]!);
}

interface Fitted { mean: number[]; sd: number[]; beta: number[] }

/** Ridge regression with unpenalised intercept on standardised features. */
export function fitRidge(X: number[][], y: number[], lambda: number): Fitted {
  const p = X[0]!.length;
  const mean = Array.from({ length: p }, (_, j) => X.reduce((s, r) => s + r[j]!, 0) / X.length);
  const sd = mean.map((mu, j) => Math.sqrt(X.reduce((s, r) => s + (r[j]! - mu) ** 2, 0) / X.length) || 1);
  const Z = X.map((r) => [1, ...r.map((v, j) => (v - mean[j]!) / sd[j]!)]);
  const q = p + 1;
  const A = Array.from({ length: q }, () => new Array<number>(q).fill(0));
  const rhs = new Array<number>(q).fill(0);
  for (let i = 0; i < Z.length; i++) {
    const z = Z[i]!;
    for (let a = 0; a < q; a++) {
      rhs[a]! += z[a]! * y[i]!;
      for (let c = 0; c < q; c++) A[a]![c]! += z[a]! * z[c]!;
    }
  }
  for (let a = 1; a < q; a++) A[a]![a]! += lambda;
  return { mean, sd, beta: solveLinear(A, rhs) };
}

function predict(m: Fitted, x: number[]): number {
  let s = m.beta[0]!;
  for (let j = 0; j < x.length; j++) s += m.beta[j + 1]! * ((x[j]! - m.mean[j]!) / m.sd[j]!);
  return s;
}

export function errorStats(actual: number[], pred: number[], mask?: boolean[]): ErrorStats {
  let n = 0, ae = 0, se = 0, e = 0;
  for (let i = 0; i < actual.length; i++) {
    if (mask && !mask[i]) continue;
    const d = pred[i]! - actual[i]!;
    n++; ae += Math.abs(d); se += d * d; e += d;
  }
  return n ? { n, mae: ae / n, rmse: Math.sqrt(se / n), mbe: e / n } : { n: 0, mae: NaN, rmse: NaN, mbe: NaN };
}

export function runGhiForecast(tsLocal: string[], ghiIn: (number | null)[]): ForecastReport {
  if (tsLocal.length !== ghiIn.length) throw new Error('length mismatch');
  if (tsLocal.length < WARMUP_H + 24 * 30) throw new Error('need at least ~44 days of hourly data');
  if (ghiIn.some((v) => v == null)) throw new Error('missing GHI values — gap filling is not performed');
  const ghi = ghiIn as number[];
  const hour = tsLocal.map((t) => Number(t.slice(11, 13)));

  const idx: number[] = [];
  for (let t = WARMUP_H; t < ghi.length; t++) idx.push(t);
  const nTrain = Math.floor(idx.length * 0.6);
  const nVal = Math.floor(idx.length * 0.2);
  const trainIdx = idx.slice(0, nTrain);
  const valIdx = idx.slice(nTrain, nTrain + nVal);
  const testIdx = idx.slice(nTrain + nVal);

  const X = (ids: number[]) => ids.map((t) => features(ghi, hour, t));
  const Y = (ids: number[]) => ids.map((t) => ghi[t]!);
  const daylight = (Xs: number[][]) => Xs.map((x) => x[3]! > 0);
  const post = (x: number[], v: number) => (x[3]! > 0 ? Math.max(0, v) : 0);

  const Xtr = X(trainIdx), ytr = Y(trainIdx), Xva = X(valIdx), yva = Y(valIdx);
  const lambdaSelection = LAMBDAS.map((lambda) => {
    const m = fitRidge(Xtr, ytr, lambda);
    const pv = Xva.map((x) => post(x, predict(m, x)));
    return { lambda, valRmseDaylight: errorStats(yva, pv, daylight(Xva)).rmse };
  });
  const lambda = lambdaSelection.reduce((a, b) => (b.valRmseDaylight < a.valRmseDaylight ? b : a)).lambda;

  // Refit on train + validation with the chosen λ; the test period is never seen during fitting.
  const fitIdx = [...trainIdx, ...valIdx];
  const model = fitRidge(X(fitIdx), Y(fitIdx), lambda);

  const Xte = X(testIdx), yte = Y(testIdx);
  const mask = daylight(Xte);
  const pModel = Xte.map((x) => post(x, predict(model, x)));
  const pPers = Xte.map((x) => x[0]!);
  const pClim = Xte.map((x) => x[2]!);
  const s = (p: number[]) => ({ all: errorStats(yte, p), daylight: errorStats(yte, p, mask) });
  const test = { model: s(pModel), persistence: s(pPers), climatology: s(pClim) };
  const range = (ids: number[]): [string, string] => [tsLocal[ids[0]!]!, tsLocal[ids[ids.length - 1]!]!];

  return {
    horizonH: 24,
    featureNames: FEATURE_NAMES,
    split: { warmupH: WARMUP_H, nTrain, nVal, nTest: testIdx.length, trainRange: range(trainIdx), valRange: range(valIdx), testRange: range(testIdx) },
    lambdaSelection,
    lambda,
    coefficients: [{ name: 'intercept', value: model.beta[0]! }, ...FEATURE_NAMES.map((name, j) => ({ name, value: model.beta[j + 1]! }))],
    test,
    skillVsPersistencePct: 100 * (1 - test.model.daylight.rmse / test.persistence.daylight.rmse),
    skillVsClimatologyPct: 100 * (1 - test.model.daylight.rmse / test.climatology.daylight.rmse),
    testSeries: { tsLocal: testIdx.map((t) => tsLocal[t]!), actual: yte, model: pModel, persistence: pPers, climatology: pClim },
  };
}
