/** Physical constants. Each carries its source so the UI can show provenance. */

/** Lower heating value of hydrogen, J/kg (≈ 33.3 kWh/kg). */
export const LHV_H2_J_PER_KG = 119.96e6;
export const LHV_H2_SOURCE =
  'Lower heating value of H₂ = 119.96 MJ/kg — Hydrogen Tools (PNNL/US DOE) “Lower and Higher Heating Values of Fuels”.';

/** Standard gravity, m/s² (CGPM 1901 conventional value). */
export const GRAVITY = 9.80665;

/** Air density, kg/m³ — ISA sea level at 15 °C. Treated as fixed in Stage 1. */
export const AIR_DENSITY = 1.225;

export const STC_IRRADIANCE_WM2 = 1000;

export const J_PER_KWH = 3.6e6;

/** Model identifier stored with every run for reproducibility. Bump on any change to src/model. */
export const MODEL_VERSION = '0.1.0';
export const MODEL_NAME = 'shbev-ems';
export const MODEL_VERSION_ID = `${MODEL_NAME}@${MODEL_VERSION}`;
