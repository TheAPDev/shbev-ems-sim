"""Build the full IEEE-format paper (general IEEE venue, AI use disclosed) from paper_content.py.
NOT for ICISAS 2026, whose guidelines forbid AI-written text. Tables are read from the verified CSVs."""
import copy
import csv
import re
from pathlib import Path

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml.ns import qn
from docx.shared import Inches, Pt

import paper_content as C

HERE = Path(__file__).resolve().parent
ART = HERE.parent
TEMPLATE = HERE / "official_template" / "conference-template-a4_transitional.docx"
OUT = HERE / "IEEE_paper_SHBEV.docx"
F = ART / "research_figures"
RES = ART / "simulation_results"


def read_csv(path):
    rows = [r for r in csv.reader(open(path, encoding="utf-8")) if r and not r[0].startswith("#")]
    return [dict(zip(rows[0], r)) for r in rows[1:]]


# ---------------------------------------------------------------- citations numbered by first appearance
order = []


def cite(text):
    def rep(m):
        nums = []
        for k in [x.strip() for x in m.group(1).split(",")]:
            if k not in order:
                order.append(k)
            nums.append(order.index(k) + 1)
        nums.sort()
        return "[" + "], [".join(map(str, nums)) + "]" if len(nums) <= 2 else f"[{nums[0]}]–[{nums[-1]}]" \
            if nums == list(range(nums[0], nums[-1] + 1)) else "[" + "], [".join(map(str, nums)) + "]"
    return re.sub(r"⟦(.*?)⟧", rep, text)


# ---------------------------------------------------------------- template
doc = Document(TEMPLATE)
body = doc.element.body
sect_prs = [p._p.pPr.sectPr for p in doc.paragraphs if p._p.pPr is not None and p._p.pPr.sectPr is not None]
title_sect = copy.deepcopy(sect_prs[0])
author_sect = copy.deepcopy(sect_prs[1])
final_sect = copy.deepcopy(sect_prs[3])
final_sect.find(qn("w:cols")).set(qn("w:num"), "2")
for child in list(body):
    body.remove(child)
body.append(final_sect)
STYLES = {s.name for s in doc.styles}


def end_section(par, sect_template, cols=None):
    sp = copy.deepcopy(sect_template)
    for t in sp.findall(qn("w:type")):
        sp.remove(t)
    sp.insert(0, sp.makeelement(qn("w:type"), {qn("w:val"): "continuous"}))
    if cols is not None:
        c = sp.find(qn("w:cols"))
        if c is None:
            c = sp.makeelement(qn("w:cols"), {})
            sp.append(c)
        c.set(qn("w:num"), str(cols))
        c.set(qn("w:space"), "720" if cols == 3 else "360")
    par._p.get_or_add_pPr().append(sp)


SUB = re.compile(r"(?<![A-Za-z0-9])(Δ?[A-Za-zα-ω]{1,4})_([A-Za-z0-9]{1,8})(?![A-Za-z0-9])")


def P(text="", style="Body Text"):
    """Paragraph; inline symbols written as X_y are set as italic X with subscript y."""
    par = doc.add_paragraph(style=style if style in STYLES else "Normal")
    rich(par, cite(text))
    return par


def rich(par, text, size=None):
    runs = []
    pos = 0
    for m in SUB.finditer(text):
        runs.append(par.add_run(text[pos:m.start()]))
        r = par.add_run(m.group(1)); r.italic = True; runs.append(r)
        r = par.add_run(m.group(2)); r.font.subscript = True; runs.append(r)
        pos = m.end()
    runs.append(par.add_run(text[pos:]))
    if size:
        for r in runs:
            r.font.size = size
    return runs


t = P(C.TITLE, "paper title")
end_section(t, title_sect, cols=1)

for j, a in enumerate(C.AUTHORS):
    p = P("", "Author")
    p.paragraph_format.space_before = Pt(0)
    for i, line in enumerate(a):
        r = p.add_run(line)
        r.font.size = Pt(10)
        if i < len(a) - 1:
            r.add_break(WD_BREAK.LINE)
    if j < len(C.AUTHORS) - 1:
        p.runs[-1].add_break(WD_BREAK.COLUMN)
end_section(p, author_sect, cols=3)

ab = P("", "Abstract")
r = ab.add_run("Abstract—"); r.bold = True; r.italic = True
ab.add_run(cite(C.ABSTRACT)).bold = True
kw = P("", "Keywords")
r = kw.add_run("Keywords—"); r.bold = True; r.italic = True
kw.add_run(C.KEYWORDS).bold = True


def figure(stem, caption, width=Inches(3.45)):
    fp = P("", "Normal")
    fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    fp.paragraph_format.keep_with_next = True
    fp.add_run().add_picture(str(F / f"{stem}.png"), width=width)
    P(caption, "figure caption")


def wide_figure(stem, caption):
    brk = P("", "Normal")
    end_section(brk, final_sect)
    figure(stem, caption, width=Inches(7.0))
    end_section(doc.paragraphs[-1], final_sect, cols=1)


def table(title, header, rows, note=None):
    th = P(title, "table head")
    th.paragraph_format.keep_with_next = True
    tb = doc.add_table(rows=1 + len(rows), cols=len(header))
    if "Table Grid" in STYLES:
        tb.style = doc.styles["Table Grid"]
    tb.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, h in enumerate(header):
        c = tb.rows[0].cells[i]; c.text = ""
        run = c.paragraphs[0].add_run(h); run.bold = True; run.font.size = Pt(7)
    for ri, row in enumerate(rows, start=1):
        for ci, v in enumerate(row):
            c = tb.rows[ri].cells[ci]; c.text = ""
            rich(c.paragraphs[0], str(v), Pt(7))
    # IEEE-style rules (top, below header, bottom) and keep the table in one column
    tblPr = tb._tbl.tblPr
    borders = tblPr.makeelement(qn("w:tblBorders"), {})
    for edge in ("top", "bottom", "insideH"):
        e = borders.makeelement(qn(f"w:{edge}"), {qn("w:val"): "single" if edge != "insideH" else "nil", qn("w:sz"): "6", qn("w:color"): "000000"})
        borders.append(e)
    tblPr.append(borders)
    for c in tb.rows[0].cells:
        tcPr = c._tc.get_or_add_tcPr()
        tb_ = tcPr.makeelement(qn("w:tcBorders"), {})
        tb_.append(tb_.makeelement(qn("w:bottom"), {qn("w:val"): "single", qn("w:sz"): "4", qn("w:color"): "000000"}))
        tcPr.append(tb_)
    for row in tb.rows[:-1]:
        for c in row.cells:
            for par in c.paragraphs:
                par.paragraph_format.keep_with_next = True
    if note:
        np_ = P("", "Normal")
        rr = np_.add_run(note); rr.font.size = Pt(6.5); rr.italic = True


def equation(expr, n):
    p = P("", "Normal")
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.add_run(f"§EQ§{expr}#({n})")


# ---------------------------------------------------------------- tables from verified CSVs
names = {"paper_rule": "Speed threshold (rule)", "paper_rule_no_pv": "Threshold, PV off", "fc_following": "FC load-following",
         "battery_only": "Battery + PV only", "dp": "DP optimum"}
params = read_csv(RES / "inputs_parameters.csv")


def t_datasets():
    ds = [["WLTC Class 1", "Regulatory standard", "1,612", "1 s"], ["WLTC Class 3b", "Regulatory standard", "1,801", "1 s"],
          ["EPA UDDS / HWFET", "Regulatory standard", "1,370 / 766", "1 s"],
          ["NASA POWER Hyderabad 2024", "Observed (satellite/reanalysis)", "8,784", "1 h"],
          ["NASA POWER Dubai 2024", "Observed (satellite/reanalysis)", "8,784", "1 h"],
          ["Trip schedules (3 profiles)", "Synthetic", "6,547", "per trip"]]
    table("Datasets Used in the Study", ["Dataset", "Class", "Records", "Resolution"], ds)


def t_params():
    keep = ["fuelCell.ratedPowerW", "fuelCell.tankCapacityKg", "pv.ratedPowerWp", "fuelCell.efficiency", "fuelCell.minPowerW",
            "fuelCell.rampUpWps", "battery.capacityKwh", "battery.socMin", "battery.socMax", "vehicle.massKg", "vehicle.dragCoefficient",
            "vehicle.frontalAreaM2", "vehicle.rollingResistance", "vehicle.drivetrainEfficiency", "vehicle.regenEfficiency",
            "vehicle.auxiliaryPowerW", "ems.speedThresholdKmh", "cost.hydrogenPricePerKg"]
    rows = [[r["label"], f"{float(r['value']):g}", r["unit"], cite("⟦sharma2026shbev⟧") if r["provenance"] == "paper" else "Assumed"]
            for r in params if r["preset"] == "pilot_3w" and r["parameter"] in keep]
    table("Pilot Three-Wheeler Parameters", ["Parameter", "Value", "Unit", "Source"], rows)


def t_scenarios():
    scen = [["S1", "Pilot 3W, WLTC Class 1, speed-threshold rule, G = 800 W/m², Tₐ = 30 °C"],
            ["S2", "S1 conditions; four strategies and DP optimum"],
            ["S3", "Illustrative car (assumed), WLTC Class 3b; same strategies"],
            ["S4", "Pilot 3W, Hyderabad 1–7 Apr 2024 (observed weather), 60 trips"],
            ["S5", "Each of the 366 days of 2024, simulated independently"],
            ["S6", "Switching-threshold sweep, 0–70 km/h, 15 points"],
            ["S7", "One-at-a-time sensitivity, 10 parameters"],
            ["S8", "Monte Carlo, triangular inputs, n = 500, seed 20261013"]]
    table("Simulation Scenarios", ["ID", "Definition"], scen)


def t_strategies():
    s2 = read_csv(RES / "S2_strategy_comparison.csv")
    rows = [[names[r["strategy"]], f"{1000 * float(r['h2_consumed_kg']):.2f}", f"{1000 * float(r['h2_soc_corrected_kg']):.2f}",
             f"{float(r['soc_end']):.1f}", f"{float(r['efc']):.4f}", r["fc_starts"], f"{float(r['objective_J']):.3f}"] for r in s2]
    table("Strategy Comparison for the Pilot Three-Wheeler (S2)",
          ["Strategy", "H₂ (g)", "Corr. H₂ (g)", "Final SOC (%)", "EFC", "FC starts", "J"], rows,
          "WLTC Class 1, G = 800 W/m², Tₐ = 30 °C, initial SOC 70%.")


def t_car():
    s3 = read_csv(RES / "S3_strategy_comparison_car.csv")
    rows = [[names[r["strategy"]], f"{1000 * float(r['h2_consumed_kg']):.1f}", f"{1000 * float(r['h2_soc_corrected_kg']):.1f}",
             f"{float(r['soc_end']):.1f}", f"{float(r['solar_share_pct']):.1f}", r["fc_starts"]] for r in s3]
    table("Strategy Comparison for the Illustrative Passenger Car (S3)",
          ["Strategy", "H₂ (g)", "Corr. H₂ (g)", "Final SOC (%)", "Solar share (%)", "FC starts"], rows,
          "WLTC Class 3b; all car parameters are assumed.")


def t_sensitivity():
    s7 = read_csv(RES / "S7_oat_sensitivity.csv")
    rows = sorted([[r["label"], f"{float(r['low']):g}–{float(r['high']):g} {r['unit']}",
                    f"{1000 * float(r['h2_soc_corrected_kg_at_low']):.2f}", f"{1000 * float(r['h2_soc_corrected_kg_at_high']):.2f}",
                    f"{1000 * abs(float(r['h2_soc_corrected_kg_at_high']) - float(r['h2_soc_corrected_kg_at_low'])):.2f}"] for r in s7],
                  key=lambda x: -float(x[4]))
    table("One-at-a-Time Sensitivity of SOC-Corrected Hydrogen (S7)",
          ["Parameter", "Range", "At low (g)", "At high (g)", "Span (g)"], rows, "Baseline (S1): 19.90 g.")


def t_weatheryear():
    s5 = read_csv(RES / "S5_weather_year_summary.csv")
    lab = {"distance_km": "Distance (km)", "pv_available_kwh": "PV available (kWh)", "pv_used_kwh": "PV used (kWh)",
           "pv_curtailed_kwh": "PV curtailed (kWh)", "h2_consumed_kg": "H₂ consumed (kg)", "solar_share_pct": "Solar share (%)",
           "soc_end": "Final SOC (%)", "unmet_kwh": "Unmet demand (kWh)"}
    rows = [[lab[r["metric"]], f"{float(r['mean']):.3f}", f"{float(r['p5']):.3f}", f"{float(r['p50']):.3f}", f"{float(r['p95']):.3f}"]
            for r in s5]
    table("Daily Outputs over the 2024 Weather Year, Hyderabad (S5)", ["Daily output", "Mean", "P5", "P50", "P95"], rows,
          "All 366 days, including days without trips.")


def t_verification():
    vc = [r for r in read_csv(RES / "validation_checks.csv") if r["scenario"] == "S1"]
    rows = [[r["label"], f"{float(r['value']):.2e}" if r["value"] not in ("", "0") else "0",
             f"{float(r['tolerance']):.0e}" if float(r["tolerance"]) else "0", r["unit"],
             "pass" if r["pass"] == "true" else ("advisory" if r["severity"] == "advisory" else "fail")] for r in vc]
    table("Verification Checks for the Reference Trip (S1)", ["Check", "Discrepancy", "Tolerance", "Unit", "Result"], rows)


TABLES = {"datasets": t_datasets, "params": t_params, "scenarios": t_scenarios, "strategies": t_strategies, "car": t_car,
          "sensitivity": t_sensitivity, "weatheryear": t_weatheryear, "verification": t_verification}

# ---------------------------------------------------------------- body
for blk in C.BODY:
    kind = blk[0]
    if kind == "h1":
        P(blk[1], "Heading 1")
    elif kind == "h2":
        P(blk[1], "Heading 2")
    elif kind == "p":
        P(blk[1])
    elif kind == "bullets":
        for item in blk[1]:
            bp = P("•\u2002" + item)
            bp.paragraph_format.left_indent = Pt(10)
            bp.paragraph_format.first_line_indent = Pt(-8)
    elif kind == "eq":
        equation(blk[1], blk[2])
    elif kind == "fig":
        (wide_figure if blk[3] else figure)(blk[1], blk[2])
    elif kind == "table":
        TABLES[blk[1]]()

P("Acknowledgment", "Heading 5" if "Heading 5" in STYLES else "Heading 1")
P(C.ACKNOWLEDGMENT)

# ---------------------------------------------------------------- references (cited only, in order of first citation)
P("References", "Heading 5" if "Heading 5" in STYLES else "Heading 1")
bib = (ART / "references.bib").read_text(encoding="utf-8")
entries = {k: (t, b) for t, k, b in re.findall(r"@(\w+)\{([^,]+),\n(.*?)\n\}", bib, re.S)}


def field(blob, name):
    m = re.search(rf"\b{name} = \{{(.*?)\}},?\n", blob + "\n", re.S)
    return m.group(1).strip("{} ") if m else ""


def initials(author):
    if "," not in author:
        return author
    fam, given = [x.strip() for x in author.split(",", 1)]
    return f"{' '.join(f'{g[0]}.' for g in re.split(r'[\s-]+', given) if g)} {fam}".strip()


for key in order:
    etype, blob = entries[key]
    title = field(blob, "title").replace("\\&", "&")
    url = re.search(r"\\url\{(.*?)\}", blob)
    doi = field(blob, "doi")
    if url and not doi:
        accessed = field(blob, "note").replace("Accessed ", "")
        org = field(blob, "author").replace("\\&", "&").strip("{}")
        P(f"{org + ', ' if org else ''}“{title}.” [Online]. Available: {url.group(1)} (accessed {accessed}).", "references")
        continue
    authors = [initials(a.strip()) for a in field(blob, "author").replace("\\&", "&").split(" and ") if a.strip()]
    a_str = f"{authors[0]} et al." if len(authors) > 6 else (", ".join(authors[:-1]) + " and " + authors[-1] if len(authors) > 1 else (authors[0] if authors else ""))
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

missing = [k for k in order if k not in entries]
assert not missing, missing
doc.save(OUT)
print("saved", OUT, "| references cited:", len(order), order)
