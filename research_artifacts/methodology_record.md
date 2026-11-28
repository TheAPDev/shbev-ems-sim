# Methodology record — what is actually implemented

Engine `shbev-ems@0.1.0` (TypeScript, `src/model/`), deterministic. Source paper: Sharma et al. (2026), doi:10.5281/zenodo.21597354 (PDF md5 `8f377f10bd8de230ea668b1563a93d46`).
Every statement below is traceable to code. **[P]** = from the paper; **[S]** = standard engineering method; **[E]** = implementation extension/assumption.

## 1. System boundary
Tri-source road vehicle on a common DC bus [P]: rooftop PV with MPPT, PEM fuel cell fed from a compressed-H₂ tank, Li-ion battery buffer, traction inverter/motor, auxiliaries. Hydrogen is refuelled; **there is no electrolyser**, so onboard H₂ production and solar-to-hydrogen efficiency are outside the boundary. Thermal management, safety systems and transparent side-window PV (described in the paper) are **not modelled**.

## 2. Governing equations
| # | Equation | Origin | Code |
|---|---|---|---|
| 1 | P_load = P_solar + P_fuelcell + P_battery (+ P_unmet − P_rejected slack terms) | [P] §VI-A | `engine.ts` `allocate()` |
| 2 | SOC(t+Δt) = SOC(t) − P_bat·Δt/(η_dis·C) (discharge) ; + \|P_bat\|·η_ch·Δt/C (charge) | [P] §VI-B, sign convention of Eq. 1; reduces to the paper's form with η = 1 (unit-tested) | `allocate()` |
| 3 | ṁ_H₂ = P_FC/(η_FC·LHV), LHV = 119.96 MJ/kg, integrated per step | [P] §VI-C | `hydrogenForEnergyKg()` |
| 4 | J = αE + βH + γC + δD | [P] §VI-D; E, C, D defined in §4 below [E] | `metrics.ts` |
| 5 | P_wheel = v(m a + m g C_rr cos θ + ½ ρ C_d A v² + m g sin θ); P_load = P_wheel/η_dt + P_aux (traction), P_wheel·η_regen + P_aux (braking) | [S] longitudinal vehicle dynamics (Guzzella & Sciarretta 2013) | `vehicle.ts` |
| 6 | P_pv = P_STC (G/1000) PR [1 + γ_T (T_c − 25)], T_c = T_a + (NOCT − 20) G/800 | [S] NOCT cell-temperature model (cf. Skoplaki & Palyvos 2009) | `pv.ts` |
| 7 | m_H₂,corr = m_H₂ + ΔE_cell/(η·η_FC·LHV), η = η_ch if ΔE_cell > 0 else 1/η_dis | [E] SOC-corrected hydrogen for fair comparison | `metrics.ts` |

Constants: g = 9.80665 m/s²; ρ_air = 1.225 kg/m³ (ISA sea level, fixed); STC 1000 W/m².

## 3. Energy-management algorithm
- **Speed-threshold rule [P] §VII-B:** v̄ < v_th → fuel cell off, PV + battery supply; v̄ ≥ v_th → fuel cell follows net load clamped to [P_min, P_rated] with ramp-up limit; surplus charges battery. v_th = 40 km/h baseline.
- **Recovery fail-safe [E]:** SOC < SOC_low forces the FC on (+P_recovery) until SOC ≥ SOC_high (paper mentions a fail-safe, §VII-C, without logic).
- **Ramp override [E]:** if the battery cannot cover a transient, the FC may exceed its ramp limit up to P_rated (counted).
- **Allocation order on surplus [E]:** shed FC first, then curtail PV, remainder dissipated in friction brakes.
- **Baselines [E]:** FC load-following at all speeds; battery + PV only.
- **Not implemented:** the paper's DRL / neural prediction / MPC / adaptive thresholds (not specified in the paper).

## 4. Objective-term definitions [E]
E = PV used + FC electricity + battery discharge (kWh, bus side); H = hydrogen (kg); C = H·p_H₂ + max(0, ΔE_cell)/η_ch · p_el (USD); D = equivalent full cycles = (E_dis,cell + E_ch,cell)/(2C). Preset weights α = β = γ = δ = 1 (dimensionally heterogeneous; J only comparable at equal weights).

## 5. Numerical method
Explicit forward integration, piecewise-constant power per step. Trip mode: Δt = 1 s on the drive-cycle samples (mean speed of the interval, a = Δv/Δt). Duty mode: hourly weather; 1 s steps while driving; parked intervals integrated in one step per sub-hour interval (PV → battery only). No interpolation of weather inside the hour.

## 6. Extensions (labelled experimental)
- **DP optimum:** Bellman recursion on a 121-point SOC grid × {0} ∪ 21 FC levels, linear interpolation of cost-to-go, soft terminal SOC ≥ SOC₀ (penalty 1000/kWh), unmet penalty 1000/kWh; non-causal; ramp limit ignored (`dp.ts`).
- **Forecast:** ridge regression, day-ahead hourly GHI, chronological 60/20/20 split, λ ∈ {0, 0.1, 1, 10, 100, 1000} chosen on validation; baselines persistence and 7-day climatology (`forecast.ts`).
- **Sensitivity:** one-at-a-time ranges; Monte Carlo over **assumed** triangular distributions (seeded mulberry32, seed 20261013, n = 500); empirical weather-day enumeration over 366 observed days (`uncertainty.ts`).

## 7. Boundary/initial conditions of the reported scenarios
Pilot three-wheeler preset: SOC₀ = 0.70, SOC ∈ [0.20, 0.90], tank full (0.7 kg), G = 800 W/m², T_a = 30 °C (trip), flat road. Full parameter list with provenance: `simulation_results/inputs_parameters.csv`. Scenario definitions: `reproducibility_manifest.json` → `scenarios`.

## 8. Limitations
Most vehicle parameters are assumptions (only the 5 kW stack, 0.7 kg tank and 3 × 405 Wp PV are from the paper); constant η_FC (no polarisation/part-load curve, no start-up penalty); energy-bucket battery (no voltage, resistance, temperature, calibrated ageing); horizontal PV, gridded satellite/reanalysis weather; regulatory flat drive cycles; synthetic schedules; no well-to-wheel emissions; **no experimental validation** (no measured vehicle data).
