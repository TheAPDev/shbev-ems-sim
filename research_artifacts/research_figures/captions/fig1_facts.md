# Fig. 1 — facts for the author-written caption (not a caption)
- Content: architecture of the implemented system (PV array 3 × 405 Wp [paper], MPPT, H₂ tank 0.7 kg [paper], PEM fuel cell 5 kW [paper], Li-ion battery 5 kWh [ASSUMED], bidirectional DC/DC, DC bus, inverter + motor, wheels, auxiliaries, friction brakes) and the EMS rule (paper §VII-B, v_th = 40 km/h).
- Arrow labels: SIMULATED energies (kWh) for scenario S1 (pilot 3-wheeler, WLTC Class 1, G = 800 W/m², T_a = 30 °C): PV used 0.331, H₂ LHV 0.549, FC out 0.274, FC heat 0.274, battery out 0.160 / in 0.116, traction input 0.545, wheels 0.463, auxiliaries 0.134, regeneration absorbed 0.030, friction 0.000.
- Dashed lines: control signals (not energy). No electrolyser exists in this system.
- Data: data/fig1_system_architecture_data.csv ← simulation_results/energy_balance_ledgers.csv (S1).
