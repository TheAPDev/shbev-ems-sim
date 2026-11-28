# Fig. 3 — facts for the author-written caption
- (a) OBSERVED: monthly mean daily global horizontal irradiation 2024, Hyderabad (17.385 N, 78.487 E) and Dubai (25.131 N, 55.42 E), NASA POWER hourly (CERES SYN1deg + MERRA-2), aggregated in-database. Annual means 4.89 and 5.37 kWh/m²/day.
- (b) SIMULATED: daily PV available and PV used vs observed daily irradiation, all 366 days, Hyderabad, pilot 3-wheeler, synthetic delivery schedule; each day independent from SOC 70 %.
- Interpretation facts: PV used < available when the battery reaches SOC_max (curtailment). The cluster at ≈1.04 kWh PV used = days without trips (Sundays): PV can only charge the battery from 70 % to 90 % (0.2 × 5 kWh / 0.96).
- Data: data/fig3_solar_resource_pv_data.csv ← inputs_weather_monthly_2024.csv, S5_weather_year_daily.csv.
