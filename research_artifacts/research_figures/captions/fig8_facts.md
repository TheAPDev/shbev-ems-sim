# Fig. 8 (draft Fig. 2) — EMS decision flowchart: facts for the author-written caption
- Per-step logic actually executed by the engine (src/model/engine.ts: ruleCommandW, allocate, driveStep), Δt = 1 s.
- Order: road load (Eq. 5) and PV (Eq. 6) → recovery check (SOC < SOC_low = 30 %, released at SOC_high = 50 %) → speed rule v̄ ≥ v_th (paper §VII-B, 40 km/h) → FC command clamp(P_load − P_pv, P_min, P_rated) with ramp limit → H₂ availability limit → battery covers residual within power and SOC limits → shortfall: FC may exceed ramp (fail-safe), remainder recorded as unmet → surplus: shed FC, curtail PV, friction brakes → update SOC (Eq. 2) and H₂ (Eq. 3), check Eq. 1 residual.
- Recovery band, ramp override and shedding order are implementation extensions (not specified in the paper).
