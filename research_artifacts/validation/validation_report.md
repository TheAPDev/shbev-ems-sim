# Validation and verification report

Generated 2026-10-14. All checks below were **executed**; raw logs are in this folder.

## 1. Automated tests
| Item | Result | Evidence |
|---|---|---|
| Unit/integration tests (vitest) | **59 passed, 0 failed** (5 files) | `test_log.txt` |
| TypeScript type check | exit 0 | `typecheck_log.txt` |
| Production build | exit 0 | `build_log.txt` |

Test coverage includes analytical reference cases (closed-form ½mv² inertial work; steady 72 km/h cruise energy; H₂ = P·t/(η·LHV); constant-discharge ΔSOC; NOCT/STC PV), physical bounds (SOC, FC/battery power, PV ≤ available), parameter-sensitivity directions, invalid-input rejection, Monte Carlo seed reproducibility, forecast leakage (perturbing test-period targets leaves fitted coefficients unchanged), reproducibility hashing and CSV export quoting.

## 2. Per-run physical-consistency checks (verification)
16 checks per trip run, 17 per duty run (`src/model/validation.ts`). Results for all 13 validated scenarios: `validation_checks.csv` / `validation_checks.json`.

| Check | Tolerance | Outcome (all scenarios) |
|---|---|---|
| DC-bus energy conservation (Eq. 1 integrated) | 1e-9 relative | pass |
| Eq. 1 residual at every step | 1e-6 W | pass |
| Battery cell-energy balance (Eq. 2) | 1e-9 of C | pass |
| Fuel-cell output vs H₂ (Eq. 3) | 1e-9 relative | pass |
| H₂ inventory balance (initial + refuelled − consumed − final) | 1e-9 kg | pass |
| SOC, FC power, battery power, PV-model bounds | 1e-12 / 1e-6 | pass |
| Unmet demand (advisory) | 0 | none in reported scenarios |
| S5: hard checks on all 366 day-runs | 0 failures | pass |

Tolerances reflect explicit forward integration with piecewise-constant power: the identities hold to floating-point round-off.

## 3. Comparison with reference data
- **Input data:** computed drive-cycle distances vs published values: WLTC 1 11.4277 vs 11.428 km; WLTC 3b 23.2663 vs 23.266 km; UDDS 11.9902 vs 11.99 km; HWFET 16.5065 vs 16.51 km (`reference_checks.csv`).
- **Model outputs:** **no measured data exist** for the proposed vehicle (the paper reports expected, not measured, outcomes). No experimental validation is claimed. Figure 8 ("validation against reference data") was therefore **omitted**.
- **Cross-platform reproducibility:** the Node-based evidence run reproduced the browser-application values exactly (e.g. S1 H₂ 0.016461884874 kg; S4 685.66 km, 1.080246 kg).

## 4. Errors found and fixed during verification
- Trip schedules were truncated at 1,000 rows (PostgREST cap): fixed by paging; detected by the reproduce check (33/43 metrics differed on a pre-fix run).
- Data-access pipeline version added to the run hash so such changes are flagged.

## 5. Limitations
See `methodology_record.md` §8.
