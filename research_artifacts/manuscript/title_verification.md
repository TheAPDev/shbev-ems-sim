# Title verification (factual check — not a rewrite)

ICISAS 2026 guidelines: *"Generative artificial intelligence (AI) tools … must not be used to write, revise, or rephrase any part of the research article."*
The title is part of the article. No alternative title is proposed here. This file only compares the authors' proposed title with what the implementation contains, so the authors can decide.

**Proposed title (typeset verbatim in the draft):**
"AI-Driven Energy Management and Performance Optimization of an Integrated Solar–Hydrogen System: A Simulation-Based Study"

| Title element | What the implementation actually contains | Evidence | Match |
|---|---|---|---|
| "AI-Driven Energy Management" | The verified EMS is the paper's **rule-based speed-threshold** controller (§VII-B, v_th = 40 km/h) plus a low-SOC recovery band. The paper's AI layer (deep RL, neural prediction, MPC, adaptive thresholds) is **not specified in the paper and not implemented**. The only machine-learning component is an *experimental* ridge-regression day-ahead GHI forecaster that does **not** drive dispatch (skill vs persistence on held-out data: +2.2 % RMSE). | `src/model/engine.ts` (`ruleCommandW`), `src/model/equations.ts` ("Rule"), `src/model/forecast.ts`, `simulation_results/S2_strategy_comparison.csv` | **Not supported as implemented** |
| "Performance Optimization" | A dynamic-programming optimum of the paper's Eq. (4) objective J exists as a labelled **extension** (offline, non-causal benchmark; fuel-cell ramp limit ignored). Parameter sweeps and one-at-a-time sensitivity are implemented. | `src/model/dp.ts`, S2/S3/S6/S7 CSVs | Partially (extension, not the vehicle's controller) |
| "Integrated Solar–Hydrogen System" | Tri-source **vehicle**: rooftop PV + MPPT, PEM fuel cell on stored compressed H₂, Li-ion battery buffer, DC bus, traction drive. **No electrolyser** — hydrogen is refuelled, not produced. The title does not mention the vehicle or the battery; "solar–hydrogen system" is commonly read as solar-driven H₂ production. | `methodology_record.md` §1; Fig. 1 | Ambiguous / incomplete |
| "A Simulation-Based Study" | All results are simulated; verification is internal-consistency checks; no measured vehicle data. | `validation/validation_report.md` | Supported |

Reviewer/AI-detection risk: a title claiming "AI-driven" management for a rule-based controller may be judged an over-claim. Decision and wording belong to the authors.
