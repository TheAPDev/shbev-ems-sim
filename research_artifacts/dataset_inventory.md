# Dataset inventory and provenance

Stored in Supabase project `btzbmzjevcasyexmuzny` (tables `datasets`, `drive_cycle_points`, `weather_observations`, `trip_schedule`). Total stored records: **29,664**. Row counts were verified by query; checksums are in `reproducibility_manifest.json`.

| Dataset ID | Class | Records | Resolution | Coverage | Source / URL | Licence | Version (SHA-256) | Preprocessing |
|---|---|---|---|---|---|---|---|---|
| wltc_class1 | **Regulatory standard** (prescribed trace, not a measurement) | 1,612 | 1 s | 1,611 s, 11.428 km | UNECE GTR No. 15 via EC JRC `wltp` repo, commit 18650f3 (raw.githubusercontent.com/JRCSTU/wltp/…/V_class1.txt) | EUPL-1.1 (repo) | f8db1c3b…6fd06 | parsed in file order; t = index |
| wltc_class3b | Regulatory standard | 1,801 | 1 s | 1,800 s, 23.266 km | same, V_class3b.txt | EUPL-1.1 | 3df48abd…eef67 | same |
| epa_udds | Regulatory standard | 1,370 | 1 s | 1,369 s, 11.99 km | epa.gov/sites/default/files/2015-10/uddscol.txt | US Gov. work (public domain) | cc9f3edf…687b6 | mph × 1.609344 |
| epa_hwfet | Regulatory standard | 766 | 1 s | 765 s, 16.51 km | epa.gov/…/hwycol.txt | public domain | e48e278a…fb3e10a | mph × 1.609344 |
| nasa_power_hyderabad_2024 | **Observed (satellite/reanalysis-derived)**, not ground measurements | 8,784 | 1 h | 17.385° N 78.4867° E, 2024 (LST) | NASA POWER hourly API (CERES SYN1deg, MERRA-2), power.larc.nasa.gov | free use, cite POWER | response SHA in manifest | fill −999 → NULL + flag; physical-bound QC; no gap filling (0 gaps, 0 flags) |
| nasa_power_dubai_2024 | Observed (satellite/reanalysis-derived) | 8,784 | 1 h | 25.131° N 55.42° E, 2024 (LST) | same | same | in manifest | same (0 gaps, 0 flags) |
| sched_commuter_2024 | **SYNTHETIC** | 578 | per trip | 2024 | deterministic md5-hash generator (migration 20261013162000) | project output | deterministic | assumed commute pattern |
| sched_taxi_2024 | **SYNTHETIC** | 2,873 | per trip | 2024 | same | project output | deterministic | assumed taxi pattern |
| sched_delivery_3w_2024 | **SYNTHETIC** | 3,096 | per trip | 2024 | same | project output | deterministic | Mon–Sat 8–12 WLTC-1 trips/day |

Verification performed: drive-cycle distances vs published references (`simulation_results/reference_checks.csv`, max |Δ| = 0.0035 km); database copies equal the checksummed bundled copies (max |Δ| = 0 km/h); 0 overlapping trips; monthly irradiation aggregated in-database (`weather_monthly`).

Exported copies: `simulation_results/inputs_*.csv` (each file's header states its class).
Classes: observed = NASA POWER; regulatory standard = drive cycles; synthetic = schedules; derived = monthly aggregates; simulated = everything in `S*_*.csv`, `energy_balance_ledgers.csv`, `scenario_metrics_long.csv`.
