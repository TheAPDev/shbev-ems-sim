"""Final consistency audit: figures, tables, references and validation are traced back to their sources.
Writes validation/consistency_audit.md and exits non-zero if any check fails."""
import csv
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
RES = HERE / "simulation_results"
FIG = HERE / "research_figures"
results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))


def rows(p):
    r = [x for x in csv.reader(open(p, encoding="utf-8")) if x and not x[0].startswith("#")]
    return [dict(zip(r[0], x)) for x in r[1:]]


# 1. figures
figs = ["fig1_system_architecture", "fig2_computational_workflow", "fig3_solar_resource_pv", "fig4_hydrogen_inventory",
        "fig5_energy_balance_losses", "fig6_strategy_comparison", "fig7_sensitivity", "fig8_ems_decision_flowchart",
        "fig9_duty_simulation_flowchart", "fig10_data_reproducibility_pipeline", "fig11_trip_timeseries",
        "fig12_car_strategy_comparison", "fig13_distributions"]
for i, f in enumerate(figs, start=1):
    missing = [ext for ext in ("png", "pdf", "svg") if not (FIG / f"{f}.{ext}").exists()]
    check(f"Fig. {i} files (png/pdf/svg)", not missing, f"missing: {missing}" if missing else f)
    check(f"Fig. {i} underlying data", (FIG / "data" / f"{f}_data.csv").exists())
    check(f"Fig. {i} facts sheet", (FIG / "captions" / f"fig{i}_facts.md").exists())

# 2. figure data equals simulation CSVs (spot checks on every data-bearing figure)
s2 = rows(RES / "S2_strategy_comparison.csv")
f6 = rows(FIG / "data" / "fig6_strategy_comparison_data.csv")
check("Fig. 6 data == S2 CSV", all(abs(float(a["h2_soc_corrected_g"]) - 1000 * float(b["h2_soc_corrected_kg"])) < 1e-9 for a, b in zip(f6, s2)))
s4 = rows(RES / "S4_duty_hourly.csv")
f4 = rows(FIG / "data" / "fig4_hydrogen_inventory_data.csv")
check("Fig. 4 data == S4 CSV", len(f4) == len(s4) and all(abs(float(a["hydrogen_end_kg"]) - float(b["hydrogen_end_kg"])) < 1e-12 for a, b in zip(f4, s4)))
led = {(r["scenario"], r["quantity"]): float(r["kwh"]) for r in rows(RES / "energy_balance_ledgers.csv")}
f5 = rows(FIG / "data" / "fig5_energy_balance_losses_data.csv")
check("Fig. 5 data == ledger CSV", all(abs(float(r["kwh"]) - led[(r["scenario"], r["quantity"])]) < 1e-12 for r in f5))
f1 = rows(FIG / "data" / "fig1_system_architecture_data.csv")
check("Fig. 1 labels == S1 ledger", all(abs(float(r["kwh"]) - led[("S1", r["quantity_S1"])]) < 1e-12 for r in f1))
s6 = rows(RES / "S6_threshold_sweep.csv")
best = min(s6, key=lambda r: float(r["h2_soc_corrected_kg"]))
check("Sweep minimum stated as 35 km/h", float(best["speed_threshold_kmh"]) == 35.0, f"min at {best['speed_threshold_kmh']} km/h")

# 3. DOCX tables equal CSV values
try:
    import docx
    d = docx.Document(HERE / "manuscript" / "ICISAS2026_manuscript_DRAFT.docx")
    t3 = [[c.text for c in r.cells] for r in d.tables[3].rows][1:]
    exp = [[f"{1000 * float(r['h2_consumed_kg']):.2f}", f"{1000 * float(r['h2_soc_corrected_kg']):.2f}", f"{float(r['soc_end']):.1f}"] for r in s2]
    check("DOCX Table IV (strategies) == S2 CSV", [r[1:4] for r in t3] == exp)
    params = {r["label"]: r for r in rows(RES / "inputs_parameters.csv") if r["preset"] == "pilot_3w"}
    t2 = [[c.text for c in r.cells] for r in d.tables[1].rows][1:]
    check("DOCX Table II == parameter CSV", all(f"{float(params[r[0]]['value']):g}" == r[1] for r in t2))
    vc = [r for r in rows(RES / "validation_checks.csv") if r["scenario"] == "S1"]
    t4 = [[c.text for c in r.cells] for r in d.tables[7].rows][1:]
    check("DOCX Table VIII rows == S1 checks", len(t4) == len(vc) and all(a[0] == b["label"] for a, b in zip(t4, vc)))
    text = "\n".join(p.text for p in d.paragraphs)
    n_ph = text.count("AUTHOR-WRITTEN TEXT REQUIRED")
    n_ph += sum(c.text.count("AUTHOR-WRITTEN TEXT REQUIRED") for t in d.tables for r in t.rows for c in r.cells)
    check("Author placeholders remaining (expected > 0: draft)", n_ph > 0, f"{n_ph} placeholders")
    refs = [p for p in d.paragraphs if p.style.name == "references"]
except ImportError:
    check("python-docx available", False, "install requirements.txt")
    refs = []

# 4. LaTeX table values equal CSV
tex = (HERE / "manuscript" / "latex" / "manuscript_template.tex").read_text(encoding="utf-8")
for r in s2:
    check(f"LaTeX Table strategies row {r['strategy']}", f"{1000 * float(r['h2_soc_corrected_kg']):.2f}" in tex)

# 5. references
bib = (HERE / "references.bib").read_text(encoding="utf-8")
keys = re.findall(r"@\w+\{([^,]+),", bib)
audit = rows(HERE / "reference_audit.csv")
ok_status = {r["key"]: r["status"] for r in audit}
check("Every .bib entry verified in audit", all(ok_status.get(k) in ("VERIFIED", "URL_OK") for k in keys), f"{len(keys)} entries")
check("Unverified references excluded from .bib", all(r["key"] not in keys for r in audit if r["status"] not in ("VERIFIED", "URL_OK")))
check("DOCX reference list == .bib entries", len(refs) == len(keys), f"{len(refs)} vs {len(keys)}")

# 6. validation evidence
val = json.loads((HERE / "validation" / "validation_checks.json").read_text(encoding="utf-8"))
check("No scenario with a failed hard check", all(v["status"] != "fail" for v in val), f"{len(val)} scenarios")
log = (HERE / "validation" / "test_log.txt").read_text(encoding="utf-8", errors="replace")
m = re.search(r"Tests\s+(\d+) passed \((\d+)\)", log)
check("Test log: all tests passed", bool(m) and m.group(1) == m.group(2), m.group(0) if m else "no summary")

# report
lines = ["# Consistency audit", "", f"Run by `consistency_audit.py`. {sum(ok for _, ok, _ in results)}/{len(results)} checks passed.", "",
         "| Check | Result | Detail |", "|---|---|---|"]
lines += [f"| {n} | {'pass' if ok else 'FAIL'} | {d} |" for n, ok, d in results]
(HERE / "validation" / "consistency_audit.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
print("\n".join(lines))
sys.exit(0 if all(ok for _, ok, _ in results) else 1)
