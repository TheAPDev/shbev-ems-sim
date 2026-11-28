import { STC_IRRADIANCE_WM2 } from './constants';
import type { PvParams } from './types';

/**
 * PV model (engineering extension — the paper describes MPPT-conditioned rooftop PV
 * but gives no generation equation).
 *
 *   T_cell = T_amb + (NOCT − 20) / 800 · G                    (NOCT cell-temperature model)
 *   P_pv   = P_rated · G / 1000 · PR · max(0, 1 + γ (T_cell − 25))
 *   A      = P_rated / (1000 · η_module)                       (area at STC)
 *   P_inc  = G · A                                             (solar power incident on the array)
 */
export function cellTempC(pv: PvParams, irradianceWm2: number, ambientC: number): number {
  return ambientC + ((pv.noctC - 20) / 800) * irradianceWm2;
}

export function pvPowerW(pv: PvParams, irradianceWm2: number, ambientC: number): number {
  if (irradianceWm2 <= 0 || pv.ratedPowerWp <= 0) return 0;
  const thermal = Math.max(0, 1 + pv.tempCoeffPerC * (cellTempC(pv, irradianceWm2, ambientC) - 25));
  return pv.ratedPowerWp * (irradianceWm2 / STC_IRRADIANCE_WM2) * pv.performanceRatio * thermal;
}

export function pvAreaM2(pv: PvParams): number {
  return pv.ratedPowerWp > 0 ? pv.ratedPowerWp / (STC_IRRADIANCE_WM2 * pv.moduleEfficiency) : 0;
}

export function solarIncidentW(pv: PvParams, irradianceWm2: number): number {
  return Math.max(0, irradianceWm2) * pvAreaM2(pv);
}
