"""Assemble the ICISAS 2026 manuscript DRAFT in the official IEEE A4 Word template.

Compliance (ICISAS 2026 guidelines): generative AI must not write, revise or rephrase any part of the
article. This script therefore inserts NO manuscript prose. It places only:
  - the authors' proposed title and the author block exactly as in the original paper,
  - section headings from the IEEE template structure,
  - equations as stated in the original paper (and implementation equations, flagged),
  - figures generated from verified simulation output,
  - numeric tables read from verified CSVs,
  - reference entries formatted from verified Crossref/DataCite/HTTP metadata,
  - clearly highlighted placeholders where author-written text is required.
"""
import copy
import csv
import re
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK, WD_COLOR_INDEX
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor

HERE = Path(__file__).resolve().parent
ART = HERE.parent
TEMPLATE = HERE / "official_template" / "conference-template-a4_transitional.docx"
OUT = HERE / "ICISAS2026_manuscript_DRAFT.docx"

TITLE = "AI-Driven Energy Management and Performance Optimization of an Integrated Solar–Hydrogen System: A Simulation-Based Study"

# Author block verbatim from the original paper (Zenodo 10.5281/zenodo.21597354, first page), in its printed order.
AUTHORS = [  # as requested by the authors; affiliation lines verbatim from the original paper
    ["Meghna Mahakul", "B.Tech. Chemical Engineering", "BITS Pilani, Dubai Campus", "Dubai, United Arab Emirates", "meghnamahakul333@gmail.com"],
    ["Deeksha Shashidhar", "Dept. of Electrical and Electronics Engineering; B.Tech. Electronics and Computer Engineering", "BITS Pilani, Dubai Campus", "Dubai, United Arab Emirates", "deekshashashi7@gmail.com"],
    ["Aayushmaan Pandab", "B.Tech. CSE (AI & ML)", "Woxsen University", "Hyderabad, India", "aayushmaanpandab@gmail.com"],
]


def read_csv(path):
    rows = [r for r in csv.reader(open(path, encoding="utf-8")) if r and not r[0].startswith("#")]
    return [dict(zip(rows[0], r)) for r in rows[1:]]


def placeholder(par, text):
    run = par.add_run(f"[AUTHOR-WRITTEN TEXT REQUIRED: {text}]")
    run.font.color.rgb = RGBColor(0xC0, 0x00, 0x00)
    run.font.highlight_color = WD_COLOR_INDEX.YELLOW
    run.bold = True
    return run


def style_or(doc, name, fallback="Normal"):
    names = {s.name for s in doc.styles}
    return name if name in names else fallback


# ---------------------------------------------------------------- template: keep styles + section geometry, drop sample body
doc = Document(TEMPLATE)
body = doc.element.body
sect_prs = [p._p.pPr.sectPr for p in doc.paragraphs if p._p.pPr is not None and p._p.pPr.sectPr is not None]
title_sect = copy.deepcopy(sect_prs[0])     # single column, title page geometry
author_sect = copy.deepcopy(sect_prs[1])    # 3-column author block
final_sect = copy.deepcopy(sect_prs[3])     # the template's 2-column body section (its last section is 1-column)
_c = final_sect.find(qn("w:cols"))
_c.set(qn("w:num"), "2")
for child in list(body):
    body.remove(child)
body.append(final_sect)


def end_section(par, sect_template, cols=None):
    """Make `par` the last paragraph of a section with the given geometry (Word stores section properties there)."""
    sp = copy.deepcopy(sect_template)
    for t in sp.findall(qn("w:type")):
        sp.remove(t)
    tp = sp.makeelement(qn("w:type"), {qn("w:val"): "continuous"})
    sp.insert(0, tp)
    if cols is not None:
        c = sp.find(qn("w:cols"))
        if c is None:
            c = sp.makeelement(qn("w:cols"), {})
            sp.append(c)
        c.set(qn("w:num"), str(cols))
        c.set(qn("w:space"), "720" if cols == 3 else "360")
    par._p.get_or_add_pPr().append(sp)


def P(text="", style="Body Text"):
    return doc.add_paragraph(text, style=style_or(doc, style))


# ---------------------------------------------------------------- title
t = P(TITLE, "paper title")
end_section(t, title_sect, cols=1)

# ---------------------------------------------------------------- authors (rows of three, last row single), as in the template's 3-column block
def author_par(a, last_in_row):
    p = P("", "Author")
    p.paragraph_format.space_before = Pt(0)
    for i, line in enumerate(a):
        r = p.add_run(line)
        r.font.size = Pt(10)
        if i < len(a) - 1:
            r.add_break(WD_BREAK.LINE)
    if not last_in_row:
        p.runs[-1].add_break(WD_BREAK.COLUMN)
    return p


for j, a in enumerate(AUTHORS):
    p = author_par(a, j == len(AUTHORS) - 1)
end_section(p, author_sect, cols=3)

# ---------------------------------------------------------------- abstract & keywords
ab = P("", "Abstract")
r = ab.add_run("Abstract—"); r.bold = True; r.italic = True
placeholder(ab, "abstract (authors must write it; see research_artifacts/results_inventory.md for verified numbers).")
kw = P("", "Keywords")
r = kw.add_run("Keywords—"); r.bold = True; r.italic = True
placeholder(kw, "index terms. The original paper used: Solar–hydrogen hybrid vehicle, fuel cell, photovoltaic, battery buffer, AI energy management, speed-based switching, sustainable mobility.")


def H1(text):
    return P(text, "Heading 1")


def H2(text):
    return P(text, "Heading 2")


def figure(path, n, facts, width=Inches(3.45)):
    fp = P("", "Normal")
    fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    fp.add_run().add_picture(str(path), width=width)
    cap = P("", "figure caption")
    placeholder(cap, f"caption. Verified facts: research_artifacts/research_figures/captions/{facts}")


def wide_figure(path, n, facts):
    """Full-width figure: close the 2-column section, insert a 1-column section, then resume 2 columns."""
    brk = P("", "Normal")
    end_section(brk, final_sect)
    figure(path, n, facts, width=Inches(7.0))
    last_par = doc.paragraphs[-1]
    end_section(last_par, final_sect, cols=1)


def table(n, header, rows, note=None, widths=None):
    th = P("", "table head")
    placeholder(th, "table title")
    tb = doc.add_table(rows=1 + len(rows), cols=len(header))
    tb.style = doc.styles["Table Grid"] if "Table Grid" in {s.name for s in doc.styles} else tb.style
    tb.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, h in enumerate(header):
        c = tb.rows[0].cells[i]; c.text = ""
        run = c.paragraphs[0].add_run(h); run.bold = True; run.font.size = Pt(7)
    for ri, row in enumerate(rows, start=1):
        for ci, v in enumerate(row):
            c = tb.rows[ri].cells[ci]; c.text = ""
            run = c.paragraphs[0].add_run(str(v)); run.font.size = Pt(7)
    if note:
        np_ = P("", "Normal")
        rr = np_.add_run(note); rr.font.size = Pt(6.5); rr.italic = True
    return tb


def equation(expr, n, flag=None):
    """UnicodeMath linear form; render_pdf.ps1 converts it into a native Word equation (OMML) numbered (n)."""
    p = P("", "Normal")
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.add_run(f"§EQ§{expr}#({n})")
    if flag:
        q = P("", "Body Text")
        placeholder(q, flag)


F = ART / "research_figures"
RES = ART / "simulation_results"

# ---------------------------------------------------------------- sections
H1("Introduction")
placeholder(P(), "introduction (problem, motivation, research gap, contributions). Must be written by the authors.")

H1("Related Work")
placeholder(P(), "literature review. Verified candidate references with relevance notes: research_artifacts/reference_audit.csv.")

H1("System Architecture")
placeholder(P(), "description of the tri-source architecture (PV + MPPT, PEM fuel cell, Li-ion buffer, DC bus) and the speed-threshold EMS.")
wide_figure(F / "fig1_system_architecture.png", 1, "fig1_facts.md")
H2("Energy-Management Rule")
placeholder(P(), "description of the speed-threshold rule, recovery band and allocation order.")
figure(F / "fig8_ems_decision_flowchart.png", 2, "fig8_facts.md")

H1("Mathematical Model")
placeholder(P(), "text introducing the governing equations. Equations (1)–(4) are from the original paper; (5)–(8) are implementation extensions and must be identified as such.")
equation("P_load=P_solar+P_fuelcell+P_battery", 1)
equation("SOC(t+1)=SOC(t)+(P_battery Δt)/C", 2,
         "state the sign convention used: the implementation treats P_battery > 0 as discharge (as in Eq. 1) and applies η_ch, η_dis; with η = 1 it equals Eq. (2).")
equation("H=P_FC/(η_FC LHV)", 3)
equation("J=αE+βH+γC+δD", 4, "define E, H, C, D as implemented (see methodology_record.md §4).")
equation("P_wheel=v(ma+mgC_rr cos⁡θ+1/2 ρC_d Av^2+mg sin⁡θ)", 5)
equation("P_pv=P_STC (G/1000) PR[1+γ_T (T_c-25)]", 6)
equation("T_c=T_a+(NOCT-20) G/800", 7)
equation("m_(H_2,corr)=m_(H_2)+(ΔE_cell)/(η η_FC LHV)", 8)

H1("Simulation Methodology")
placeholder(P(), "methodology text (data, scenarios, resolution, verification approach).")
figure(F / "fig2_computational_workflow.png", 3, "fig2_facts.md")
H2("Multi-Day Duty Simulation")
placeholder(P(), "description of the duty-cycle procedure (hourly weather, parking, refuelling).")
figure(F / "fig9_duty_simulation_flowchart.png", 4, "fig9_facts.md")
H2("Data Pipeline and Reproducibility")
placeholder(P(), "description of data ingestion, quality control, run records and reproduction.")
figure(F / "fig10_data_reproducibility_pipeline.png", 5, "fig10_facts.md")

ds = [
    ["WLTC Class 1", "Regulatory standard", "1 612", "1 s", "UNECE GTR 15 via EC JRC"],
    ["WLTC Class 3b", "Regulatory standard", "1 801", "1 s", "UNECE GTR 15 via EC JRC"],
    ["EPA UDDS / HWFET", "Regulatory standard", "1 370 / 766", "1 s", "US EPA"],
    ["NASA POWER Hyderabad 2024", "Observed (satellite/reanalysis)", "8 784", "1 h", "NASA LaRC POWER"],
    ["NASA POWER Dubai 2024", "Observed (satellite/reanalysis)", "8 784", "1 h", "NASA LaRC POWER"],
    ["Trip schedules (3 profiles)", "Synthetic", "6 547", "per trip", "Deterministic generator"],
]
table("I", ["Dataset", "Class", "Records", "Resolution", "Source"], ds, "Row counts verified against the Supabase database (research_artifacts/dataset_inventory.md).")

params = read_csv(RES / "inputs_parameters.csv")
keep = ["fuelCell.ratedPowerW", "fuelCell.tankCapacityKg", "pv.ratedPowerWp", "fuelCell.efficiency", "battery.capacityKwh", "vehicle.massKg",
        "vehicle.dragCoefficient", "vehicle.frontalAreaM2", "vehicle.rollingResistance", "vehicle.drivetrainEfficiency", "ems.speedThresholdKmh"]
prow = [[r["label"], f"{float(r['value']):g}", r["unit"], "paper" if r["provenance"] == "paper" else "assumed"]
        for r in params if r["preset"] == "pilot_3w" and r["parameter"] in keep]
table("II", ["Parameter (pilot 3-wheeler)", "Value", "Unit", "Source"], prow, "'paper' = stated in the original paper; 'assumed' = implementation assumption.")

scen = [
    ["S1", "Pilot 3W, WLTC Class 1, paper rule, G = 800 W/m², Tₐ = 30 °C", "1 s / 1,611 s"],
    ["S2", "S1 conditions; 4 strategies + DP optimum (ext.)", "1 s"],
    ["S3", "Illustrative car (assumed), WLTC Class 3b; same strategies", "1 s / 1,800 s"],
    ["S4", "Pilot 3W, Hyderabad 1–7 Apr 2024 (observed), 60 synthetic trips", "1 h + 1 s / 7 d"],
    ["S5", "All 366 days of 2024, each day independent", "per day"],
    ["S6", "Threshold sweep 0–70 km/h, 15 points", "1 s"],
    ["S7", "One-at-a-time sensitivity, 10 parameters", "1 s"],
    ["S8", "Monte Carlo, assumed triangular inputs, n = 500, seed 20261013", "1 s"],
]
table("III", ["ID", "Scenario definition", "Resolution / horizon"], scen, "Source: reproducibility_manifest.json (scenarios).")

H1("Results")
placeholder(P(), "results description and interpretation (authors only). All numbers below are traceable to research_artifacts/simulation_results/.")
H2("Solar Resource and PV Generation")
placeholder(P(), "results text.")
figure(F / "fig3_solar_resource_pv.png", 6, "fig3_facts.md")
H2("Trip-Level Behaviour")
placeholder(P(), "results text.")
figure(F / "fig11_trip_timeseries.png", 7, "fig11_facts.md")
H2("Hydrogen Inventory over a Duty Week")
placeholder(P(), "results text.")
figure(F / "fig4_hydrogen_inventory.png", 8, "fig4_facts.md")
H2("Energy Balance and Conversion Losses")
placeholder(P(), "results text.")
figure(F / "fig5_energy_balance_losses.png", 9, "fig5_facts.md")
H2("Energy-Management Strategy Comparison")
placeholder(P(), "results text.")
figure(F / "fig6_strategy_comparison.png", 10, "fig6_facts.md")

s2 = read_csv(RES / "S2_strategy_comparison.csv")
names = {"paper_rule": "Speed threshold (paper)", "paper_rule_no_pv": "Threshold, PV off", "fc_following": "FC load-following",
         "battery_only": "Battery + PV only", "dp": "DP optimum (ext.)"}
srows = [[names[r["strategy"]], f"{1000 * float(r['h2_consumed_kg']):.2f}", f"{1000 * float(r['h2_soc_corrected_kg']):.2f}",
          f"{float(r['soc_end']):.1f}", f"{float(r['efc']):.4f}", r["fc_starts"], f"{float(r['objective_J']):.3f}"] for r in s2]
table("IV", ["Strategy", "H₂ (g)", "SOC-corr. H₂ (g)", "Final SOC (%)", "EFC", "FC starts", "J"], srows,
      "Scenario S1: pilot 3-wheeler, WLTC Class 1, G = 800 W/m², Tₐ = 30 °C. Source: S2_strategy_comparison.csv.")

s3 = read_csv(RES / "S3_strategy_comparison_car.csv")
crow = [[names[r["strategy"]], f"{1000 * float(r['h2_consumed_kg']):.1f}", f"{1000 * float(r['h2_soc_corrected_kg']):.1f}",
         f"{float(r['soc_end']):.1f}", f"{float(r['solar_share_pct']):.1f}", r["fc_starts"]] for r in s3]
figure(F / "fig12_car_strategy_comparison.png", 11, "fig12_facts.md")
table("V", ["Strategy (car, WLTC 3b)", "H₂ (g)", "SOC-corr. H₂ (g)", "Final SOC (%)", "Solar share (%)", "FC starts"], crow,
      "All passenger-car parameters are assumptions. Source: S3_strategy_comparison_car.csv.")

H2("Sensitivity and Variability")
placeholder(P(), "results text (distinguish assumed-range sensitivity from observed-weather variability).")
figure(F / "fig7_sensitivity.png", 12, "fig7_facts.md")
s7 = read_csv(RES / "S7_oat_sensitivity.csv")
pdef = {r["parameter"]: r for r in read_csv(RES / "inputs_parameters.csv") if r["preset"] == "pilot_3w"}
srows7 = sorted([[r["label"], f"{float(r['low']):g} – {float(r['high']):g} {r['unit']}",
                  f"{1000 * float(r['h2_soc_corrected_kg_at_low']):.2f}", f"{1000 * float(r['h2_soc_corrected_kg_at_high']):.2f}",
                  f"{1000 * abs(float(r['h2_soc_corrected_kg_at_high']) - float(r['h2_soc_corrected_kg_at_low'])):.2f}"] for r in s7],
                key=lambda x: -float(x[4]))
table("VI", ["Parameter", "Range (assumed)", "SOC-corr. H₂ at low (g)", "at high (g)", "Span (g)"], srows7,
      "One-at-a-time, S1 conditions, baseline 19.90 g. Source: S7_oat_sensitivity.csv.")
figure(F / "fig13_distributions.png", 13, "fig13_facts.md")
s5 = read_csv(RES / "S5_weather_year_summary.csv")
lab5 = {"distance_km": "Distance (km)", "pv_available_kwh": "PV available (kWh)", "pv_used_kwh": "PV used (kWh)", "pv_curtailed_kwh": "PV curtailed (kWh)",
        "h2_consumed_kg": "H₂ consumed (kg)", "solar_share_pct": "Solar share (%)", "soc_end": "Final SOC (%)", "unmet_kwh": "Unmet demand (kWh)"}
rows5 = [[lab5[r["metric"]], f"{float(r['mean']):.3f}", f"{float(r['p5']):.3f}", f"{float(r['p50']):.3f}", f"{float(r['p95']):.3f}"] for r in s5]
table("VII", ["Daily output (366 days)", "Mean", "P5", "P50", "P95"], rows5,
      "Empirical distribution over observed 2024 Hyderabad weather with the synthetic schedule. Source: S5_weather_year_summary.csv.")

H1("Verification")
placeholder(P(), "verification text. Note: these are internal-consistency checks; no measured vehicle data exist for experimental validation.")
vc = read_csv(RES / "validation_checks.csv")
s1 = [r for r in vc if r["scenario"] == "S1"]
vrows = [[r["label"], f"{float(r['value']):.2e}" if r["value"] not in ("", "0") else "0", f"{float(r['tolerance']):.0e}" if float(r["tolerance"]) else "0",
          r["unit"], "pass" if r["pass"] == "true" else ("flag" if r["severity"] == "advisory" else "FAIL")] for r in s1]
table("VIII", ["Check (scenario S1)", "Discrepancy", "Tolerance", "Unit", "Result"], vrows,
      f"All 13 validated scenarios pass every hard check (validation_checks.csv); automated tests: 59/59 passed (validation/test_log.txt).")

H1("Discussion")
placeholder(P(), "discussion, including limitations (see methodology_record.md §8).")
H1("Conclusion")
placeholder(P(), "conclusion.")

H1("Declaration of AI Use")
placeholder(P(), "AI-use declaration required by ICISAS 2026. A factual record of AI-assisted activities is in research_artifacts/manuscript/ai_use_record.md.")
ack = P("Acknowledgment", style_or(doc, "Heading 5", "Heading 1"))
placeholder(P(), "acknowledgment (optional).")

# ---------------------------------------------------------------- references from verified metadata
H1("References")
note = P("", "Body Text")
placeholder(note, "keep only references cited in the text and order them by first citation. Entries below are formatted from verified metadata (reference_audit.csv).")
bib = (ART / "references.bib").read_text(encoding="utf-8")
entries = re.findall(r"@(\w+)\{([^,]+),\n(.*?)\n\}", bib, re.S)


def field(blob, name):
    m = re.search(rf"\b{name} = \{{(.*?)\}},?\n", blob + "\n", re.S)
    return m.group(1).strip("{} ") if m else ""


def initials(author):
    if "," not in author:
        return author
    fam, given = [x.strip() for x in author.split(",", 1)]
    ini = " ".join(f"{g[0]}." for g in re.split(r"[\s-]+", given) if g)
    return f"{ini} {fam}".strip()


# The template's 'references' style auto-numbers [n]; entries are formatted in IEEE order from verified fields.
for etype, key, blob in entries:
    title = field(blob, "title").replace("\\&", "&")
    url = re.search(r"\\url\{(.*?)\}", blob)
    doi = field(blob, "doi")
    if url and not doi:
        accessed = field(blob, "note").replace("Accessed ", "")
        P(f"“{title}.” [Online]. Available: {url.group(1)} (accessed {accessed}).", "references")
        continue
    authors = [initials(a.strip()) for a in field(blob, "author").replace("\\&", "&").split(" and ") if a.strip()]
    if len(authors) > 6:
        a_str = f"{authors[0]} et al."
    elif len(authors) > 1:
        a_str = ", ".join(authors[:-1]) + " and " + authors[-1]
    else:
        a_str = authors[0] if authors else ""
    venue = (field(blob, "journal") or field(blob, "booktitle") or field(blob, "publisher") or field(blob, "howpublished")).replace("\\&", "&")
    bits = [venue] if venue else []
    if field(blob, "volume"):
        bits.append(f"vol. {field(blob, 'volume')}")
    if field(blob, "number"):
        bits.append(f"no. {field(blob, 'number')}")
    pg = field(blob, "pages")
    if pg:
        bits.append(f"pp. {pg.replace('--', '–')}" if "--" in pg else f"art. no. {pg}")
    if field(blob, "year"):
        bits.append(field(blob, "year"))
    P(f"{a_str}, “{title},” " + ", ".join(bits) + (f", doi: {doi}." if doi else "."), "references")

doc.save(OUT)
print("saved", OUT)
