# Fig. 9 (draft Fig. 4) — duty-simulation flowchart: facts for the author-written caption
- Procedure of src/model/duty.ts (simulateDuty): hourly loop over D days using observed hourly G and T_a (NASA POWER) and the synthetic trip schedule.
- At 00:00, refuel to full if H₂ < f·capacity (f = 30 % in scenario S4). Trips run at 1 s with the Fig. 8 logic, using the weather of their starting hour. Parked intervals: PV charges the battery only; PV curtailed at SOC_max = 90 %; no traction or auxiliary load; FC off.
- Outputs: hourly energies, SOC, H₂ inventory, daily ledgers → 48 metrics and 17 verification checks.
