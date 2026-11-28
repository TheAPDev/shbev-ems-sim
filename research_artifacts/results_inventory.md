# Results inventory (all values SIMULATED unless marked)

Each value is copied from the named CSV in `simulation_results/` (regenerate with `node scripts/research-artifacts.mjs`). Full metric definitions (formula, unit, system boundary) for all 48 metrics: `src/model/metrics.ts`, also in the Supabase table `metric_definitions`. Long-format values for every scenario: `scenario_metrics_long.csv`.

## Scenarios
| ID | Definition | Resolution / horizon | Output files |
|---|---|---|---|
| S1 | Pilot 3-wheeler, WLTC Class 1, paper rule (v_th 40 km/h), G 800 W/m², T_a 30 °C | 1 s / 1,611 s | S1_trip_timeseries_1s.csv, scenario_metrics_long.csv |
| S2 | S1 conditions, 4 rule/baseline strategies + DP optimum (extension) | 1 s | S2_strategy_comparison.csv |
| S3 | Illustrative passenger car (all parameters assumed), WLTC 3b, same strategies | 1 s / 1,800 s | S3_strategy_comparison_car.csv |
| S4 | Pilot 3-wheeler, Hyderabad 2024-04-01…07 observed weather, synthetic delivery schedule (60 trips) | 1 h weather, 1 s driving / 7 d | S4_duty_hourly.csv |
| S5 | All 366 days of 2024 (Hyderabad), each day independent | per day | S5_weather_year_daily.csv, S5_weather_year_summary.csv |
| S6 | Threshold sweep 0–70 km/h (15 points), S1 conditions | 1 s | S6_threshold_sweep.csv |
| S7 | One-at-a-time sensitivity, 10 parameters (assumed ranges) | 1 s | S7_oat_sensitivity.csv |
| S8 | Monte Carlo, assumed triangular distributions, n = 500, seed 20261013 | 1 s | S8_monte_carlo_samples.csv |

## Key verified values
| Quantity | Value | Unit | Definition / method | Source |
|---|---|---|---|---|
| S1 distance | 11.43 | km | Σ v̄Δt | scenario_metrics_long.csv |
| S1 hydrogen consumed | 16.46 | g | Eq. 3 integrated | S2_strategy_comparison.csv (paper_rule) |
| S1 SOC-corrected hydrogen | 19.90 | g | Eq. 7 | same |
| S1 PV used / available | 0.331 / 0.331 | kWh | PV model Eq. 6, constant G | scenario_metrics_long.csv |
| S1 solar share of bus supply | 43.3 | % | PV used / (PV + FC + battery out) | same |
| S1 net bus energy intensity | 56.8 | Wh/km | (traction in + aux − regen absorbed)/distance | same |
| S1 final SOC | 68.9 | % | Eq. 2 | same |
| S1 onboard-to-wheel efficiency | 49.6 | % | wheel / (H₂ LHV + PV used + net cell energy) | same |
| S2 lowest SOC-corrected H₂ | 19.61 (DP), 19.64 (FC following), 19.90 (paper rule) | g | Eq. 7 | S2_strategy_comparison.csv |
| S2 PV-off rule SOC-corrected H₂ | 40.56 | g | Eq. 7 | same |
| S4 distance / H₂ consumed / refuelled | 685.66 / 1.080 / 1.080 | km / kg / kg | duty simulation | scenario_metrics_long.csv |
| S4 PV available / utilisation / curtailed | 38.64 / 59.6 / 15.62 | kWh / % / kWh | | same |
| S4 H₂ per 100 km | 0.158 | kg/100 km | | same |
| S5 median daily solar share (P5–P95) | 43.2 (32.9–100) | % | empirical over 366 observed days | S5_weather_year_summary.csv |
| S5 median daily H₂ (P5–P95) | 0.172 (0–0.225) | kg/day | | same |
| S6 threshold with lowest SOC-corrected H₂ | 35 | km/h | 19.68 g vs 19.90 g at 40 km/h (5 km/h grid) | S6_threshold_sweep.csv |
| Observed annual mean GHI Hyderabad / Dubai | 4.89 / 5.37 | kWh/m²/day | **observed** (NASA POWER) | inputs_weather_monthly_2024.csv |

Notes: battery-only and PV-off cases deplete the battery, so compare hydrogen on the SOC-corrected basis. J (Eq. 4) uses heterogeneous units; it is comparable only between runs with identical weights. The DP row is an offline, non-causal benchmark.
