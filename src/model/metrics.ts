import { LHV_H2_J_PER_KG } from './constants';
import { capacityJ } from './engine';
import type { EngineState, Ledger, Metrics, SimulationInputs } from './types';

export interface MetricDef {
  key: string;
  label: string;
  unit: string;
  formula: string;
  boundary: string;
  description: string;
  /** Lower is better (for comparisons/colour). undefined = neutral. */
  lowerIsBetter?: boolean;
  digits: number;
}

const m = (
  key: string, label: string, unit: string, formula: string, boundary: string, description: string,
  digits = 2, lowerIsBetter?: boolean,
): MetricDef => ({ key, label, unit, formula, boundary, description, digits, lowerIsBetter });

const BUS = 'Vehicle DC bus';
const VEH = 'Whole vehicle (onboard sources → wheels)';

export const METRIC_DEFS: MetricDef[] = [
  m('distance_km', 'Distance', 'km', 'Σ ½(vₖ+vₖ₊₁)·Δt / 1000', 'Drive cycle', 'Distance travelled following the speed trace.', 2),
  m('driving_s', 'Driving time', 's', 'Σ Δt while driving', 'Drive cycle', 'Time spent following drive cycles.', 0),
  m('duration_s', 'Simulated time', 's', 'Σ Δt', 'Simulation window', 'Total simulated time including parked intervals.', 0),
  m('wheel_traction_kwh', 'Traction energy at wheels', 'kWh', '∫ max(P_wheel,0) dt', 'Wheels', 'Positive mechanical energy delivered to the road (road-load model).', 3),
  m('traction_input_kwh', 'Traction drive input', 'kWh', '∫ max(P_wheel,0)/η_dt dt', BUS, 'Bus energy into inverter + motor + gearing.', 3),
  m('aux_kwh', 'Auxiliary energy', 'kWh', '∫ P_aux dt (driving only)', BUS, 'HVAC, electronics, thermal management.', 3),
  m('solar_incident_kwh', 'Solar energy on array', 'kWh', '∫ G·A dt, A = P_rated/(1000·η_mod)', 'Array plane', 'Irradiance × array area. Starting point of the solar chain.', 3),
  m('pv_available_kwh', 'PV electricity available', 'kWh', '∫ P_rated·G/1000·PR·(1+γ(T_c−25)) dt', 'PV DC output after MPPT', 'What the array could deliver to the bus.', 3),
  m('pv_used_kwh', 'PV electricity used', 'kWh', '∫ P_pv,used dt', BUS, 'PV energy absorbed by loads or the battery.', 3),
  m('pv_curtailed_kwh', 'PV curtailed', 'kWh', 'PV available − PV used', BUS, 'PV energy discarded because loads and battery could not absorb it.', 3, true),
  m('pv_system_eff_pct', 'PV system efficiency', '%', '100 · PV available / solar incident', 'Array plane → PV DC output', 'Includes module, temperature and derate losses.', 1),
  m('pv_utilization_pct', 'Renewable (PV) utilisation', '%', '100 · PV used / PV available', BUS, 'Share of available PV energy actually used. Undefined if no PV is available.', 1),
  m('solar_share_pct', 'Solar share of supply', '%', '100 · PV used / (PV used + FC out + battery discharge)', BUS, 'Share of bus energy from onboard sources supplied directly by PV (regeneration excluded).', 1),
  m('h2_consumed_kg', 'Hydrogen consumed', 'kg', 'Σ P_FC·Δt / (η_FC·LHV)   [Eq. 3]', 'Tank → fuel cell', 'Paper Eq. 3 integrated over the run.', 4, true),
  m('h2_lhv_kwh', 'Hydrogen energy (LHV)', 'kWh', 'm_H₂ · LHV', 'Tank → fuel cell', 'Chemical energy of hydrogen consumed, LHV = 119.96 MJ/kg.', 3),
  m('h2_per_100km', 'Hydrogen per 100 km', 'kg/100 km', '100 · m_H₂ / distance', 'Tank → fuel cell', 'Undefined below 0.01 km.', 3, true),
  m('h2_soc_corrected_kg', 'SOC-corrected hydrogen', 'kg', 'm_H₂ + ΔE_cell / (η · η_FC · LHV), η = η_ch if ΔE_cell > 0 else 1/η_dis', VEH, 'Hydrogen equivalent of the net battery energy change (ΔE_cell = (SOC₀ − SOC_end)·C), so strategies that deplete or bank charge are compared fairly. Can be negative when PV banks more energy in the battery than the hydrogen consumed (a net credit).', 4, true),
  m('fc_output_kwh', 'Fuel-cell electricity', 'kWh', '∫ P_FC dt', BUS, 'Net fuel-cell electrical output.', 3),
  m('fc_heat_loss_kwh', 'Fuel-cell conversion loss', 'kWh', 'H₂ LHV − FC electricity', 'Fuel cell', 'Heat rejected by the stack and balance of plant.', 3, true),
  m('fc_on_s', 'Fuel-cell on-time', 's', 'Σ Δt where P_FC > 0', 'Fuel cell', 'Operating time.', 0),
  m('fc_starts', 'Fuel-cell starts', 'count', 'count of off → on transitions', 'Fuel cell', 'Start–stop cycling is a known PEM degradation driver (not modelled further).', 0, true),
  m('fc_capacity_factor_pct', 'Fuel-cell capacity factor', '%', '100 · FC electricity / (P_FC,rated · driving time)', 'Fuel cell', 'Utilisation of the installed stack while driving.', 1),
  m('battery_discharge_kwh', 'Battery discharge (bus)', 'kWh', '∫ max(P_bat,0) dt', BUS, 'Energy delivered to the bus by the battery.', 3),
  m('battery_charge_kwh', 'Battery charge (bus)', 'kWh', '∫ max(−P_bat,0) dt', BUS, 'Energy taken from the bus by the battery.', 3),
  m('battery_loss_kwh', 'Battery conversion loss', 'kWh', '(E_dis,cell − E_dis,bus) + (E_ch,bus − E_ch,cell)', 'Battery terminals', 'Charge/discharge losses (constant efficiencies).', 3, true),
  m('efc', 'Equivalent full cycles (D)', 'cycles', '(E_dis,cell + E_ch,cell) / (2·C)', 'Battery cells', 'Throughput-based degradation proxy used as D in Eq. 4. Not a calibrated ageing model.', 4, true),
  m('regen_to_bus_kwh', 'Regeneration offered', 'kWh', '∫ max(−P_wheel,0)·η_regen dt', BUS, 'Braking energy returned to the bus.', 3),
  m('regen_rejected_kwh', 'Regeneration rejected', 'kWh', '∫ P_rejected dt', BUS, 'Braking energy the battery could not accept (dissipated in friction brakes).', 3, true),
  m('drivetrain_loss_kwh', 'Drivetrain loss (traction)', 'kWh', 'Traction input − wheel traction', 'Inverter + motor + gearing', 'Losses while propelling.', 3, true),
  m('unmet_kwh', 'Unmet demand', 'kWh', '∫ P_unmet dt', BUS, 'Demand no source could supply (power or energy limits). Non-zero means the vehicle could not follow the cycle.', 4, true),
  m('unmet_s', 'Unmet-demand time', 's', 'Σ Δt where P_unmet > 0', BUS, 'Seconds with a power shortfall.', 0, true),
  m('soc_start', 'Initial SOC', '%', '100 · SOC(0)', 'Battery', '', 1),
  m('soc_end', 'Final SOC', '%', '100 · SOC(end)', 'Battery', '', 1),
  m('soc_min', 'Minimum SOC', '%', '100 · min SOC', 'Battery', '', 1),
  m('energy_intensity_wh_km', 'Net bus energy intensity', 'Wh/km', '(traction input + aux − regen recovered) / distance', BUS, 'Electrical energy consumption per km at the bus.', 1, true),
  m('onboard_to_wheel_eff_pct', 'Onboard-to-wheel efficiency', '%', '100 · wheel traction / (H₂ LHV + PV used + max(0, ΔE_cell))', VEH, 'Boundary: hydrogen chemical energy, PV electricity used, and net battery cell energy withdrawn → positive wheel energy. Not comparable to tank-to-wheel figures that exclude PV.', 1),
  m('cost_usd', 'Operating cost (C)', 'USD', 'm_H₂·p_H₂ + max(0, ΔE_cell)/η_ch · p_el', VEH, 'Hydrogen purchased plus grid electricity needed to restore net battery depletion. No capital cost.', 3, true),
  m('objective_E', 'E — onboard source energy', 'kWh', 'PV used + FC electricity + battery discharge', BUS, 'E term of Eq. 4 as defined in this implementation (the paper does not define E operationally).', 3, true),
  m('objective_J', 'J = αE + βH + γC + δD', '–', 'α·E[kWh] + β·H[kg] + γ·C[USD] + δ·D[cycles]', VEH, 'Paper Eq. 4 with this implementation\'s term definitions. Only comparable between runs using the same weights.', 4, true),
  m('ramp_override_s', 'Ramp-limit overrides', 's', 'Σ Δt where FC exceeded ramp limit to avoid unmet demand', 'Fuel cell', 'Fail-safe activations of the rule-based EMS.', 0, true),
  m('refuels', 'Refuelling events', 'count', 'count of tank refills at 00:00', 'Tank', 'Duty mode only.', 0),
  m('h2_refuelled_kg', 'Hydrogen refuelled', 'kg', 'Σ refilled mass', 'Tank', 'Duty mode only.', 3),
  m('residual_w', 'Max power-balance residual', 'W', 'max |ΣP_sources − P_load − P_rejected|', BUS, 'Numerical check of Eq. 1. Should be ≈ 0.', 6),
  // Experimental forecasting module (test period, daylight hours)
  m('fcst_rmse_model', 'Forecast RMSE — ridge model', 'W/m²', '√mean((Ĝ − G)²), daylight test hours', 'Day-ahead GHI forecast', 'Held-out chronological test period.', 1, true),
  m('fcst_rmse_persistence', 'Forecast RMSE — persistence', 'W/m²', 'Ĝ(t) = G(t − 24 h)', 'Day-ahead GHI forecast', 'Naive baseline.', 1, true),
  m('fcst_rmse_climatology', 'Forecast RMSE — 7-day climatology', 'W/m²', 'Ĝ(t) = mean G(t − 24d), d = 1…7', 'Day-ahead GHI forecast', 'Naive baseline.', 1, true),
  m('fcst_mae_model', 'Forecast MAE — ridge model', 'W/m²', 'mean|Ĝ − G|, daylight test hours', 'Day-ahead GHI forecast', '', 1, true),
  m('fcst_skill_persistence_pct', 'Skill vs persistence', '%', '100·(1 − RMSE_model / RMSE_persistence)', 'Day-ahead GHI forecast', 'Positive means the model beats persistence on the test period.', 1),
];

export const METRIC_BY_KEY = new Map(METRIC_DEFS.map((d) => [d.key, d]));

const kwh = (j: number) => j / 3.6e6;
const pct = (num: number, den: number) => (den > 1e-12 ? (100 * num) / den : null);

export function computeMetrics(
  inputs: SimulationInputs,
  ledger: Ledger,
  start: EngineState,
  end: EngineState,
  socMin: number,
): Metrics {
  const capJ = capacityJ(inputs.battery);
  const { chargeEfficiency: etaCh, dischargeEfficiency: etaDis } = inputs.battery;
  const etaFc = inputs.fuelCell.efficiency;
  const distanceKm = ledger.distanceM / 1000;
  const h2LhvJ = ledger.hydrogenKg * LHV_H2_J_PER_KG;
  const deltaCellJ = (start.soc - end.soc) * capJ; // > 0 means net depletion
  const h2Corr = ledger.hydrogenKg + (deltaCellJ > 0
    ? deltaCellJ / (etaCh * etaFc * LHV_H2_J_PER_KG)
    : (deltaCellJ * etaDis) / (etaFc * LHV_H2_J_PER_KG));
  const regenRecoveredJ = ledger.regenToBusJ - ledger.regenRejectedJ;
  const E = kwh(ledger.pvUsedJ + ledger.fuelCellJ + ledger.batteryDischargeBusJ);
  const H = ledger.hydrogenKg;
  const C = H * inputs.cost.hydrogenPricePerKg
    + (deltaCellJ > 0 ? kwh(deltaCellJ) / etaCh : 0) * inputs.cost.electricityPricePerKwh;
  const D = capJ > 0 ? (ledger.batteryDischargeCellJ + ledger.batteryChargeCellJ) / (2 * capJ) : 0;
  const { alpha, beta, gamma, delta } = inputs.cost;

  return {
    distance_km: distanceKm,
    driving_s: ledger.drivingS,
    duration_s: ledger.durationS,
    wheel_traction_kwh: kwh(ledger.wheelTractionJ),
    traction_input_kwh: kwh(ledger.tractionInputJ),
    aux_kwh: kwh(ledger.auxiliaryJ),
    solar_incident_kwh: kwh(ledger.solarIncidentJ),
    pv_available_kwh: kwh(ledger.pvAvailableJ),
    pv_used_kwh: kwh(ledger.pvUsedJ),
    pv_curtailed_kwh: kwh(ledger.pvAvailableJ - ledger.pvUsedJ),
    pv_system_eff_pct: pct(ledger.pvAvailableJ, ledger.solarIncidentJ),
    pv_utilization_pct: pct(ledger.pvUsedJ, ledger.pvAvailableJ),
    solar_share_pct: pct(ledger.pvUsedJ, ledger.pvUsedJ + ledger.fuelCellJ + ledger.batteryDischargeBusJ),
    h2_consumed_kg: H,
    h2_lhv_kwh: kwh(h2LhvJ),
    h2_per_100km: distanceKm >= 0.01 ? (100 * H) / distanceKm : null,
    h2_soc_corrected_kg: h2Corr,
    fc_output_kwh: kwh(ledger.fuelCellJ),
    fc_heat_loss_kwh: kwh(h2LhvJ - ledger.fuelCellJ),
    fc_on_s: ledger.fuelCellOnS,
    fc_starts: ledger.fuelCellStarts,
    fc_capacity_factor_pct: pct(ledger.fuelCellJ, inputs.fuelCell.ratedPowerW * ledger.drivingS),
    battery_discharge_kwh: kwh(ledger.batteryDischargeBusJ),
    battery_charge_kwh: kwh(ledger.batteryChargeBusJ),
    battery_loss_kwh: kwh(ledger.batteryDischargeCellJ - ledger.batteryDischargeBusJ
      + ledger.batteryChargeBusJ - ledger.batteryChargeCellJ),
    efc: D,
    regen_to_bus_kwh: kwh(ledger.regenToBusJ),
    regen_rejected_kwh: kwh(ledger.regenRejectedJ),
    drivetrain_loss_kwh: kwh(ledger.tractionInputJ - ledger.wheelTractionJ),
    unmet_kwh: kwh(ledger.unmetJ),
    unmet_s: ledger.unmetS,
    soc_start: 100 * start.soc,
    soc_end: 100 * end.soc,
    soc_min: 100 * socMin,
    energy_intensity_wh_km: distanceKm >= 0.01
      ? (1000 * kwh(ledger.tractionInputJ + ledger.auxiliaryJ - regenRecoveredJ)) / distanceKm : null,
    onboard_to_wheel_eff_pct: pct(ledger.wheelTractionJ, h2LhvJ + ledger.pvUsedJ + Math.max(0, deltaCellJ)),
    cost_usd: C,
    objective_E: E,
    objective_J: alpha * E + beta * H + gamma * C + delta * D,
    ramp_override_s: ledger.rampOverrideS,
    refuels: ledger.refuels,
    h2_refuelled_kg: ledger.hydrogenRefuelledKg,
    residual_w: ledger.maxResidualW,
  };
}
