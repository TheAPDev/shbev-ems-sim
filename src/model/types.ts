/** Energy-management strategies available to the simulator. */
export type StrategyKey =
  /** Paper §VII-B: PV + battery below the speed threshold, fuel cell at/above it. */
  | 'speed_threshold'
  /** Engineering baseline: fuel cell follows net load at every speed (FCEV-like). */
  | 'fc_load_following'
  /** Engineering baseline: fuel cell never runs (BEV-like, charge depleting). */
  | 'battery_only';

export interface VehicleParams {
  massKg: number;
  dragCoefficient: number;
  frontalAreaM2: number;
  rollingResistance: number;
  /** Bus → wheel efficiency in traction (inverter + motor + transmission). */
  drivetrainEfficiency: number;
  /** Wheel → bus efficiency for regenerative braking. */
  regenEfficiency: number;
  /** Constant auxiliary load on the bus while driving. */
  auxiliaryPowerW: number;
  /** Constant road grade over the cycle, in percent. */
  gradePercent: number;
}

export interface PvParams {
  /** Rated array power at STC (1000 W/m², 25 °C cell). */
  ratedPowerWp: number;
  /** Module efficiency at STC — used only to derive area and incident solar energy. */
  moduleEfficiency: number;
  /** Lumped non-temperature derate: MPPT, wiring, soiling, mismatch, mounting angle. */
  performanceRatio: number;
  /** Power temperature coefficient, 1/°C (negative for c-Si). */
  tempCoeffPerC: number;
  /** Nominal operating cell temperature, °C. */
  noctC: number;
  /** Trip mode: plane-of-array irradiance held constant over the cycle. */
  irradianceWm2: number;
  /** Trip mode: ambient temperature held constant over the cycle. */
  ambientTempC: number;
}

export interface FuelCellParams {
  ratedPowerW: number;
  /** Minimum electrical output while the stack is on. */
  minPowerW: number;
  /** η_FC in Eq. 3 — net system efficiency on an LHV basis. */
  efficiency: number;
  /** Maximum rate of increase of stack output. */
  rampUpWps: number;
  tankCapacityKg: number;
  /** Hydrogen in tank at t = 0, as a fraction of capacity. */
  initialFillFraction: number;
}

export interface BatteryParams {
  capacityKwh: number;
  socInitial: number;
  socMin: number;
  socMax: number;
  maxDischargeW: number;
  maxChargeW: number;
  chargeEfficiency: number;
  dischargeEfficiency: number;
}

export interface EmsParams {
  strategy: StrategyKey;
  /** Paper §VII-B baseline: 40 km/h. */
  speedThresholdKmh: number;
  /** Fail-safe: below this SOC the fuel cell is forced on to recharge. */
  socRecoveryLow: number;
  /** Fail-safe exits once SOC recovers to this level. */
  socRecoveryHigh: number;
  /** Extra fuel-cell output requested for charging while in recovery. */
  recoveryChargeW: number;
  /** When false, PV output is forced to zero (isolates the solar contribution). */
  pvEnabled: boolean;
}

export interface CostParams {
  hydrogenPricePerKg: number;
  electricityPricePerKwh: number;
  /** Eq. 4 weights: J = αE + βH + γC + δD. */
  alpha: number;
  beta: number;
  gamma: number;
  delta: number;
}

export interface SimulationInputs {
  vehicle: VehicleParams;
  pv: PvParams;
  fuelCell: FuelCellParams;
  battery: BatteryParams;
  ems: EmsParams;
  cost: CostParams;
}

export interface DriveCycle {
  key: string;
  name: string;
  /** Speed samples in km/h at sampleIntervalS. */
  speedKmh: ArrayLike<number>;
  sampleIntervalS: number;
}

/** Operating mode chosen by the EMS for one step. */
export const Mode = {
  PvBattery: 0,
  FuelCell: 1,
  Recovery: 2,
  Parked: 3,
  Optimised: 4,
} as const;
export type Mode = (typeof Mode)[keyof typeof Mode];

/** Mutable state carried between steps, trips and days. */
export interface EngineState {
  soc: number;
  hydrogenKg: number;
  fuelCellW: number;
  recovery: boolean;
}

/**
 * Energy ledger in joules (masses in kg). Every term of the bus balance is tracked so
 * the energy-flow diagram is built from the same numbers that drive the simulation.
 */
export interface Ledger {
  durationS: number;
  drivingS: number;
  distanceM: number;
  solarIncidentJ: number;
  pvAvailableJ: number;
  pvUsedJ: number;
  fuelCellJ: number;
  hydrogenKg: number;
  /** Bus-side battery discharge (energy delivered to the bus). */
  batteryDischargeBusJ: number;
  /** Bus-side battery charge (energy taken from the bus). */
  batteryChargeBusJ: number;
  /** Cell-side energy removed / added — differs from bus side by conversion losses. */
  batteryDischargeCellJ: number;
  batteryChargeCellJ: number;
  /** Regenerated energy offered to the bus (after regen efficiency). */
  regenToBusJ: number;
  regenRejectedJ: number;
  /** Bus energy into the traction drive (positive wheel demand / η_dt). */
  tractionInputJ: number;
  /** Positive mechanical energy at the wheels. */
  wheelTractionJ: number;
  auxiliaryJ: number;
  unmetJ: number;
  unmetS: number;
  fuelCellOnS: number;
  fuelCellStarts: number;
  rampOverrideS: number;
  hydrogenRefuelledKg: number;
  refuels: number;
  /** Max |bus balance residual| observed, W. Should be ~0. */
  maxResidualW: number;
}

/** Column-oriented 1 Hz trip series. */
export interface TripSeries {
  tS: Float64Array;
  speedKmh: Float64Array;
  loadW: Float64Array;
  pvAvailableW: Float64Array;
  pvUsedW: Float64Array;
  fuelCellW: Float64Array;
  /** Bus-side battery power. Positive = discharge (Eq. 1 convention). */
  batteryW: Float64Array;
  unmetW: Float64Array;
  soc: Float64Array;
  hydrogenKg: Float64Array;
  mode: Uint8Array;
}

export type Metrics = Record<string, number | null>;

export interface TripResult {
  kind: 'trip';
  cycleKey: string;
  series: TripSeries;
  ledger: Ledger;
  metrics: Metrics;
  final: EngineState;
}

/** Duty-cycle simulation configuration (multi-day, hourly weather). */
export interface DutyConfig {
  weatherDatasetId: string;
  scheduleDatasetId: string;
  /** ISO date YYYY-MM-DD (local solar time). */
  startDate: string;
  days: number;
  /** Scenario lever: multiplies observed GHI (1 = as observed). */
  irradianceScale: number;
  /** Scenario lever: added to observed ambient temperature, °C. */
  temperatureOffsetC: number;
  /** Extension: PV keeps charging the battery while parked. */
  parkedPvCharging: boolean;
  /** At 00:00, refill the tank if below this fraction (0 = never refuel). */
  refuelBelowFraction: number;
}

export interface WeatherWindow {
  /** ISO local timestamps (hour-beginning), contiguous hourly. */
  tsLocal: string[];
  ghiWm2: (number | null)[];
  tempC: (number | null)[];
}

export interface ScheduledTrip {
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM[:SS] local solar time */
  startLocal: string;
  cycleKey: string;
}

export interface HourlySeries {
  tsLocal: string[];
  ghiWm2: Float64Array;
  tempC: Float64Array;
  pvAvailableKwh: Float64Array;
  pvUsedKwh: Float64Array;
  pvCurtailedKwh: Float64Array;
  fuelCellKwh: Float64Array;
  hydrogenKg: Float64Array;
  batteryDischargeKwh: Float64Array;
  batteryChargeKwh: Float64Array;
  unmetKwh: Float64Array;
  distanceKm: Float64Array;
  drivingS: Float64Array;
  socEnd: Float64Array;
  hydrogenEndKg: Float64Array;
  trips: Uint16Array;
}

export interface DutyResult {
  kind: 'duty';
  hourly: HourlySeries;
  ledger: Ledger;
  /** One ledger per simulated day — feeds the per-day energy-flow view. */
  dailyLedgers: Ledger[];
  metrics: Metrics;
  tripCount: number;
  weatherMissingHours: number;
  final: EngineState;
}
