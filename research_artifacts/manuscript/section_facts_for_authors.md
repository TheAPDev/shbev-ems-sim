# Verified facts per section (bullet notes for the authors — not manuscript text)

ICISAS 2026 forbids AI-written, revised or rephrased article text. These are factual notes with sources; the sentences must be the authors' own.

## Introduction / Related work
- Original paper: tri-source vehicle (PV + PEM fuel cell + Li-ion buffer), speed-based switching at 40 km/h, Eq. 1–4; results there are "expected outcomes", not measurements.
- Verified references with relevance notes: `../reference_audit.csv` (15 DOIs, 4 URLs).

## System architecture (Fig. 1, Fig. 2)
- Components and ratings from the paper: 5 kW PEM stack, 0.7 kg H₂ tank, 3 × 405 Wp PV. Battery 5 kWh, mass 550 kg, C_d 0.45 etc. are assumptions (Table II).
- No electrolyser; hydrogen is refuelled.
- EMS logic: Fig. 2 facts (`../research_figures/captions/fig8_facts.md`).

## Mathematical model (Eqs. 1–8)
- (1)–(4) from the paper; (5) road load, (6)–(7) PV with NOCT temperature, (8) SOC-corrected hydrogen are implementation equations.
- Eq. (2) sign convention and η_ch/η_dis: `../methodology_record.md` §2. E, C, D definitions: §4.

## Simulation methodology (Figs. 3–5, Tables I–III)
- Data: 29,664 stored records — 17,568 observed hourly weather (NASA POWER, satellite/reanalysis), 5,549 regulatory drive-cycle samples, 6,547 synthetic trips.
- Explicit forward integration at 1 s (driving), hourly weather without interpolation, 8 scenarios S1–S8 (Table III).

## Results (Figs. 6–13, Tables IV–VII) — key numbers
- S1: 11.43 km; 16.46 g H₂; SOC-corrected 19.90 g; PV 0.331 kWh (43.3 % solar share); 56.8 Wh/km; SOC 70 → 68.9 %.
- S2: SOC-corrected H₂ 19.61 g (DP, extension) < 19.64 g (FC following) < 19.90 g (paper rule) < 21.27 g (battery + PV) < 40.56 g (PV off).
- S3 car (all assumed): paper rule 211.8 g SOC-corrected per WLTC 3b trip; DP 210.2 g.
- S4 week: 685.66 km, 1.080 kg H₂, 2 refuels, PV 38.64 kWh available, 59.6 % used, 15.62 kWh curtailed.
- S5 year: median daily solar share 43.2 % (P5–P95 32.9–100 %); median 0.172 kg H₂/day.
- S6: lowest SOC-corrected H₂ at 35 km/h (19.68 g vs 19.90 g at 40 km/h).
- S7: largest sensitivity spans — PV rating, irradiance, auxiliary load (Table VI).
- S8 (assumed distributions): P5/P50/P95 = 11.27/21.91/33.66 g.

## Verification (Table VIII)
- 59/59 automated tests; 16–17 physical checks per run, all 13 scenarios pass; 366 day-runs pass; drive-cycle distances match published values (max |Δ| 0.0035 km).
- No measured vehicle data: no experimental validation can be claimed.

## Discussion / limitations
- `../methodology_record.md` §8: assumed parameters, constant η_FC, energy-bucket battery, horizontal PV, gridded weather, synthetic schedules, no emissions, DP non-causal.
