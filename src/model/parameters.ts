import type { SimulationInputs } from './types';

/**
 * Provenance classes shown throughout the UI and stored in the database.
 *  - paper:      value stated in Sharma et al. (2026), doi:10.5281/zenodo.21597354
 *  - standard:   published dataset, regulation, or physical constant (cited)
 *  - assumption: engineering assumption made for this implementation — not from the paper
 */
export type Provenance = 'paper' | 'standard' | 'assumption';

export interface ProvenanceNote {
  kind: Provenance;
  source: string;
}

type NumericKeys<T> = { [K in keyof T]: T[K] extends number ? K : never }[keyof T];
type Section = 'vehicle' | 'pv' | 'fuelCell' | 'battery' | 'ems' | 'cost';
export type ParamPath = {
  [S in Section]: `${S}.${NumericKeys<SimulationInputs[S]> & string}`;
}[Section];

export interface ParameterDef {
  path: ParamPath;
  label: string;
  /** Unit of the stored (SI-ish) value. */
  unit: string;
  /** Display transform: shown = stored × scale, in displayUnit. */
  scale: number;
  displayUnit: string;
  min: number;
  max: number;
  step: number;
  description: string;
}

export const PAPER_CITATION =
  'Sharma, Agarwal, Goyal, Sai, Mahakul, Shashidhar, Pandab (2026). Design and Optimization of an AI-Based Solar–Hydrogen–Battery Hybrid Electric Vehicle Energy Management System. Zenodo preprint, doi:10.5281/zenodo.21597354';

const d = (
  path: ParamPath,
  label: string,
  unit: string,
  min: number,
  max: number,
  step: number,
  description: string,
  scale = 1,
  displayUnit = unit,
): ParameterDef => ({ path, label, unit, min, max, step, description, scale, displayUnit });

export const PARAMETER_DEFS: ParameterDef[] = [
  // Vehicle
  d('vehicle.massKg', 'Vehicle test mass', 'kg', 100, 40000, 10, 'Kerb mass plus payload used for inertial, rolling and grade forces.'),
  d('vehicle.dragCoefficient', 'Drag coefficient C_d', '–', 0.15, 1.2, 0.01, 'Aerodynamic drag coefficient.'),
  d('vehicle.frontalAreaM2', 'Frontal area A', 'm²', 0.5, 12, 0.05, 'Projected frontal area.'),
  d('vehicle.rollingResistance', 'Rolling resistance C_rr', '–', 0.004, 0.03, 0.0005, 'Tyre rolling-resistance coefficient.'),
  d('vehicle.drivetrainEfficiency', 'Drivetrain efficiency', '–', 0.5, 1, 0.01, 'Bus → wheel efficiency in traction (inverter, motor, gearing).', 100, '%'),
  d('vehicle.regenEfficiency', 'Regenerative braking efficiency', '–', 0, 1, 0.01, 'Fraction of negative wheel power returned to the DC bus. 0 disables regeneration.', 100, '%'),
  d('vehicle.auxiliaryPowerW', 'Auxiliary load', 'W', 0, 20000, 50, 'Constant HVAC, electronics and thermal-management load on the bus.', 0.001, 'kW'),
  d('vehicle.gradePercent', 'Road grade', '%', -10, 10, 0.5, 'Constant grade applied over the whole cycle. Standard cycles are flat (0 %).'),
  // PV
  d('pv.ratedPowerWp', 'PV rated power', 'Wp', 0, 10000, 5, 'Array rating at STC.', 0.001, 'kWp'),
  d('pv.moduleEfficiency', 'Module efficiency (STC)', '–', 0.05, 0.4, 0.005, 'Used only to derive array area and the incident solar energy at the panel boundary.', 100, '%'),
  d('pv.performanceRatio', 'PV derate (non-thermal)', '–', 0, 1, 0.01, 'Lumped MPPT, wiring, soiling, mismatch and mounting-angle losses. Temperature is modelled separately.', 100, '%'),
  d('pv.tempCoeffPerC', 'Power temperature coefficient', '1/°C', -0.01, 0, 0.0001, 'Relative power change per °C of cell temperature above 25 °C.', 100, '%/°C'),
  d('pv.noctC', 'NOCT', '°C', 35, 60, 0.5, 'Nominal operating cell temperature for the cell-temperature model.'),
  d('pv.irradianceWm2', 'Plane-of-array irradiance (trip)', 'W/m²', 0, 1400, 10, 'Trip mode only: held constant over the cycle. Duty mode uses hourly observations.'),
  d('pv.ambientTempC', 'Ambient temperature (trip)', '°C', -30, 55, 0.5, 'Trip mode only. Duty mode uses hourly observations.'),
  // Fuel cell
  d('fuelCell.ratedPowerW', 'Fuel-cell rated power', 'W', 0, 300000, 500, 'Maximum net electrical output of the PEM stack.', 0.001, 'kW'),
  d('fuelCell.minPowerW', 'Fuel-cell minimum on-power', 'W', 0, 100000, 100, 'Lowest output while the stack is on.', 0.001, 'kW'),
  d('fuelCell.efficiency', 'Fuel-cell efficiency η_FC', '–', 0.2, 0.7, 0.01, 'Net system efficiency on an LHV basis (Eq. 3). Held constant in Stage 1.', 100, '%'),
  d('fuelCell.rampUpWps', 'Fuel-cell ramp-up limit', 'W/s', 50, 100000, 50, 'Maximum rate of increase of stack output; the battery covers the difference.', 0.001, 'kW/s'),
  d('fuelCell.tankCapacityKg', 'H₂ tank capacity', 'kg', 0, 100, 0.05, 'Usable compressed-hydrogen mass.'),
  d('fuelCell.initialFillFraction', 'Initial tank fill', '–', 0, 1, 0.01, 'Hydrogen in the tank at t = 0.', 100, '%'),
  // Battery
  d('battery.capacityKwh', 'Battery capacity C', 'kWh', 0.1, 500, 0.1, 'Nominal energy capacity used in Eq. 2.'),
  d('battery.socInitial', 'Initial SOC', '–', 0, 1, 0.01, 'State of charge at t = 0.', 100, '%'),
  d('battery.socMin', 'Minimum SOC', '–', 0, 1, 0.01, 'Lower operating limit.', 100, '%'),
  d('battery.socMax', 'Maximum SOC', '–', 0, 1, 0.01, 'Upper operating limit.', 100, '%'),
  d('battery.maxDischargeW', 'Max discharge power', 'W', 0, 500000, 500, 'Bus-side discharge limit.', 0.001, 'kW'),
  d('battery.maxChargeW', 'Max charge power', 'W', 0, 500000, 500, 'Bus-side charge limit (also caps regeneration).', 0.001, 'kW'),
  d('battery.chargeEfficiency', 'Charge efficiency', '–', 0.5, 1, 0.005, 'Bus → cell. Set both efficiencies to 100 % to recover Eq. 2 exactly.', 100, '%'),
  d('battery.dischargeEfficiency', 'Discharge efficiency', '–', 0.5, 1, 0.005, 'Cell → bus.', 100, '%'),
  // EMS
  d('ems.speedThresholdKmh', 'Switching speed threshold', 'km/h', 0, 150, 1, 'Below: PV + battery. At or above: fuel cell (paper §VII-B baseline 40 km/h).'),
  d('ems.socRecoveryLow', 'Recovery entry SOC', '–', 0, 1, 0.01, 'Fail-safe: fuel cell forced on below this SOC.', 100, '%'),
  d('ems.socRecoveryHigh', 'Recovery exit SOC', '–', 0, 1, 0.01, 'Fail-safe releases once SOC reaches this level.', 100, '%'),
  d('ems.recoveryChargeW', 'Recovery charge power', 'W', 0, 200000, 100, 'Additional fuel-cell output requested for charging during recovery.', 0.001, 'kW'),
  // Cost / objective
  d('cost.hydrogenPricePerKg', 'Hydrogen price', 'USD/kg', 0, 50, 0.1, 'Delivered hydrogen price.'),
  d('cost.electricityPricePerKwh', 'Electricity price', 'USD/kWh', 0, 2, 0.01, 'Grid price used to value net battery depletion.'),
  d('cost.alpha', 'α — energy weight', 'per kWh', 0, 1000, 0.1, 'Weight on E in J = αE + βH + γC + δD.'),
  d('cost.beta', 'β — hydrogen weight', 'per kg', 0, 1000, 0.1, 'Weight on H.'),
  d('cost.gamma', 'γ — cost weight', 'per USD', 0, 1000, 0.1, 'Weight on C.'),
  d('cost.delta', 'δ — degradation weight', 'per cycle', 0, 10000, 1, 'Weight on D (equivalent full cycles).'),
];

export const PARAMETER_GROUPS: { key: string; label: string; prefix: string }[] = [
  { key: 'vehicle', label: 'Vehicle & road load', prefix: 'vehicle.' },
  { key: 'pv', label: 'Photovoltaic', prefix: 'pv.' },
  { key: 'fuelCell', label: 'PEM fuel cell & H₂ storage', prefix: 'fuelCell.' },
  { key: 'battery', label: 'Battery buffer', prefix: 'battery.' },
  { key: 'ems', label: 'Energy management', prefix: 'ems.' },
  { key: 'cost', label: 'Cost & objective (Eq. 4)', prefix: 'cost.' },
];

export function getParam(inputs: SimulationInputs, path: ParamPath): number {
  const [section, key] = path.split('.') as [keyof SimulationInputs, string];
  return (inputs[section] as unknown as Record<string, number>)[key]!;
}

export function setParam(inputs: SimulationInputs, path: ParamPath, value: number): SimulationInputs {
  const [section, key] = path.split('.') as [keyof SimulationInputs, string];
  return { ...inputs, [section]: { ...inputs[section], [key]: value } };
}

export interface Preset {
  key: string;
  name: string;
  summary: string;
  defaultCycleKey: string;
  inputs: SimulationInputs;
  /** Per-parameter provenance. Anything not listed is an assumption. */
  provenance: Partial<Record<ParamPath, ProvenanceNote>>;
  /** Fallback source text for unlisted (assumed) parameters. */
  assumptionNote: string;
}

const paper = (source: string): ProvenanceNote => ({ kind: 'paper', source });

/** Defaults shared by both presets for the EMS and objective. */
const sharedProvenance: Partial<Record<ParamPath, ProvenanceNote>> = {
  'ems.speedThresholdKmh': paper('§VII-B: “thresholds shift the 40 km/h baseline by route and conditions”.'),
  'cost.hydrogenPricePerKg': paper('§III-C cites a $10–15/kg fuel price for Indian FCEV adoption [13]; §XI gives present LCOH $2.5–6/kg. Lower bound of the pump-price range used.'),
};

export const PRESETS: Preset[] = [
  {
    key: 'pilot_3w',
    name: 'Retrofit pilot — three-wheeler',
    summary: 'The paper’s §IX-B pilot: 5 kW PEM fuel cell, 0.7 kg H₂, three 405 Wp panels. Body, battery and drivetrain values are assumptions.',
    defaultCycleKey: 'wltc_class1',
    inputs: {
      vehicle: {
        massKg: 550,
        dragCoefficient: 0.45,
        frontalAreaM2: 1.7,
        rollingResistance: 0.012,
        drivetrainEfficiency: 0.85,
        regenEfficiency: 0.6,
        auxiliaryPowerW: 300,
        gradePercent: 0,
      },
      pv: { ratedPowerWp: 1215, moduleEfficiency: 0.2, performanceRatio: 0.85, tempCoeffPerC: -0.0035, noctC: 45, irradianceWm2: 800, ambientTempC: 30 },
      fuelCell: {
        ratedPowerW: 5000,
        minPowerW: 500,
        efficiency: 0.5,
        rampUpWps: 500,
        tankCapacityKg: 0.7,
        initialFillFraction: 1,
      },
      battery: {
        capacityKwh: 5,
        socInitial: 0.7,
        socMin: 0.2,
        socMax: 0.9,
        maxDischargeW: 15000,
        maxChargeW: 7500,
        chargeEfficiency: 0.96,
        dischargeEfficiency: 0.96,
      },
      ems: {
        strategy: 'speed_threshold',
        speedThresholdKmh: 40,
        socRecoveryLow: 0.3,
        socRecoveryHigh: 0.5,
        recoveryChargeW: 1500,
        pvEnabled: true,
      },
      cost: { hydrogenPricePerKg: 10, electricityPricePerKwh: 0.1, alpha: 1, beta: 1, gamma: 1, delta: 1 },
    },
    provenance: {
      ...sharedProvenance,
      'fuelCell.ratedPowerW': paper('§IX-B: “a three-wheeler with a 5 kW PEM fuel cell”.'),
      'fuelCell.tankCapacityKg': paper('§IX-B: “0.7 kg H₂ tank”.'),
      'pv.ratedPowerWp': paper('§IX-B: “three 405 Wp PV panels” → 1215 Wp.'),
    },
    assumptionNote:
      'Not given in the paper. Set by the implementers as plausible values for a loaded electric three-wheeler; replace with measured values from the retrofit platform.',
  },
  {
    key: 'car_illustrative',
    name: 'Passenger-car scale — illustrative',
    summary: 'A generic mid-size FCEV-class car with rooftop PV. Every vehicle value is an assumption; it is not a model of any production vehicle.',
    defaultCycleKey: 'wltc_class3b',
    inputs: {
      vehicle: {
        massKg: 1900,
        dragCoefficient: 0.29,
        frontalAreaM2: 2.3,
        rollingResistance: 0.009,
        drivetrainEfficiency: 0.88,
        regenEfficiency: 0.65,
        auxiliaryPowerW: 800,
        gradePercent: 0,
      },
      pv: { ratedPowerWp: 1000, moduleEfficiency: 0.2, performanceRatio: 0.85, tempCoeffPerC: -0.0035, noctC: 45, irradianceWm2: 800, ambientTempC: 30 },
      fuelCell: {
        ratedPowerW: 90000,
        minPowerW: 5000,
        efficiency: 0.5,
        rampUpWps: 10000,
        tankCapacityKg: 5.6,
        initialFillFraction: 1,
      },
      battery: {
        capacityKwh: 12,
        socInitial: 0.7,
        socMin: 0.2,
        socMax: 0.9,
        maxDischargeW: 80000,
        maxChargeW: 40000,
        chargeEfficiency: 0.96,
        dischargeEfficiency: 0.96,
      },
      ems: {
        strategy: 'speed_threshold',
        speedThresholdKmh: 40,
        socRecoveryLow: 0.3,
        socRecoveryHigh: 0.5,
        recoveryChargeW: 15000,
        pvEnabled: true,
      },
      cost: { hydrogenPricePerKg: 10, electricityPricePerKwh: 0.1, alpha: 1, beta: 1, gamma: 1, delta: 1 },
    },
    provenance: { ...sharedProvenance },
    assumptionNote:
      'Illustrative order-of-magnitude values chosen by the implementers for a mid-size passenger car; not from the paper and not a specification of any production vehicle.',
  },
];

export function provenanceFor(preset: Preset, path: ParamPath): ProvenanceNote {
  return preset.provenance[path] ?? { kind: 'assumption', source: preset.assumptionNote };
}
