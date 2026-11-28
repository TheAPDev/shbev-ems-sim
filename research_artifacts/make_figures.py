"""Generate publication figures from the verified CSVs in simulation_results/.

Every plotted number is read from those CSVs (produced by scripts/research-artifacts.mjs);
the exact data behind each figure is re-saved to research_figures/data/figN_*.csv.
Run:  python make_figures.py      (requires matplotlib, numpy — see requirements.txt)
"""
import csv
import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch

HERE = Path(__file__).resolve().parent
RES = HERE / "simulation_results"
FIG = HERE / "research_figures"
DATA = FIG / "data"
DATA.mkdir(parents=True, exist_ok=True)

# Okabe–Ito colourblind-safe palette
OI = {"orange": "#E69F00", "sky": "#56B4E9", "green": "#009E73", "yellow": "#F0E442",
      "blue": "#0072B2", "vermillion": "#D55E00", "purple": "#CC79A7", "black": "#000000", "grey": "#999999"}
C = {"solar": OI["orange"], "h2": OI["blue"], "battery": OI["purple"], "regen": OI["green"], "loss": OI["grey"],
     "load": OI["black"], "unmet": OI["vermillion"], "curtail": OI["yellow"], "alt": OI["sky"]}

plt.rcParams.update({
    "font.family": "serif", "font.serif": ["Times New Roman", "Times", "DejaVu Serif"], "mathtext.fontset": "stix",
    "font.size": 8, "axes.titlesize": 8, "axes.labelsize": 8, "xtick.labelsize": 7, "ytick.labelsize": 7, "legend.fontsize": 7,
    "axes.linewidth": 0.6, "lines.linewidth": 1.0, "savefig.bbox": "tight", "savefig.pad_inches": 0.02, "pdf.fonttype": 42, "svg.fonttype": "none",
})
COL_W = 3.5  # IEEE single-column width, inches


def read(name):
    rows = []
    with open(RES / name, newline="", encoding="utf-8") as f:
        for r in csv.reader(f):
            if r and not r[0].startswith("#"):
                rows.append(r)
    header, body = rows[0], rows[1:]
    return [dict(zip(header, r)) for r in body]


def num(x):
    return float(x) if x not in ("", None) else float("nan")


def save(fig, name, data_rows=None, data_header=None):
    for ext in ("png", "pdf", "svg"):
        fig.savefig(FIG / f"{name}.{ext}", dpi=600 if ext == "png" else None)
    plt.close(fig)
    if data_rows is not None:
        with open(DATA / f"{name}_data.csv", "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f)
            w.writerow(data_header)
            w.writerows(data_rows)


def ledger(scenario):
    return {r["quantity"]: num(r["kwh"]) for r in read("energy_balance_ledgers.csv") if r["scenario"] == scenario}


# ---------------------------------------------------------------- Fig. 1 architecture + S1 energy flows
def fig1():
    L = ledger("S1")
    fig, ax = plt.subplots(figsize=(7.16, 3.6))
    ax.set_xlim(0, 100); ax.set_ylim(-2, 48); ax.axis("off")

    def box(x, y, w, h, text, color, fs=7.2):
        ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0.25,rounding_size=0.8", lw=0.8, ec=color, fc="white"))
        ax.add_patch(FancyBboxPatch((x, y), 0.9, h, boxstyle="square,pad=0", lw=0, fc=color))
        ax.text(x + w / 2 + 0.4, y + h / 2, text, ha="center", va="center", fontsize=fs)

    def arrow(p, q, color, label="", lw=1.4, both=False, dy=1.0, below=False):
        ax.add_patch(FancyArrowPatch(p, q, arrowstyle=("<|-|>" if both else "-|>"), mutation_scale=8, lw=lw, color=color, shrinkA=0, shrinkB=0))
        if label:
            ax.text((p[0] + q[0]) / 2, (p[1] + q[1]) / 2 + (-dy if below else dy), label, ha="center", va="top" if below else "bottom", fontsize=6.2)

    # sources and converters (left)
    box(1, 38, 14, 6, "PV array\n(3 × 405 Wp)", C["solar"])
    box(20, 38, 12, 6, "MPPT\nconverter", C["solar"])
    box(1, 24, 14, 6, "H$_2$ tank\n(0.7 kg)", C["h2"])
    box(20, 24, 12, 6, "PEM fuel\ncell (5 kW)", C["h2"])
    box(1, 10, 14, 6, "Li-ion battery\n(5 kWh, assumed)", C["battery"])
    box(20, 10, 12, 6, "Bidirectional\nDC/DC", C["battery"])
    # DC bus
    ax.add_patch(FancyBboxPatch((50, 7), 2.4, 38, boxstyle="square,pad=0", fc=C["load"], lw=0))
    ax.text(51.2, 46, "DC bus", ha="center", va="bottom", fontsize=7.2, weight="bold")
    # loads (right)
    box(62, 32, 15, 6, "Inverter +\ntraction motor", C["load"])
    box(85, 32, 13, 6, "Wheels", C["load"])
    box(62, 20, 15, 6, "Auxiliaries", C["load"])
    box(62, 8, 15, 6, "Friction brakes", C["loss"])

    arrow((15.4, 41), (20, 41), C["solar"])
    arrow((32.4, 41), (50, 41), C["solar"], f"PV used {L['pv_used']:.3f} kWh")
    arrow((15.4, 27), (20, 27), C["h2"])
    ax.text(1.5, 22.8, f"H$_2$ {L['h2_lhv_consumed']:.3f} kWh (LHV)", ha="left", va="top", fontsize=6.0)
    arrow((32.4, 28), (50, 28), C["h2"], f"FC out {L['fuel_cell_output']:.3f} kWh")
    arrow((26, 24), (26, 19.5), C["loss"], lw=0.8)
    ax.text(25.4, 18.6, f"heat {L['fuel_cell_heat']:.3f} kWh", fontsize=6.0, color="#444", ha="right", va="top")
    arrow((15.4, 13), (20, 13), C["battery"], both=True)
    arrow((32.4, 14), (50, 14), C["battery"], "", both=True)
    ax.text(43.5, 15.0, f"out {L['battery_discharge_bus']:.3f} / in {L['battery_charge_bus']:.3f} kWh", ha="center", va="bottom", fontsize=6.2)
    arrow((52.4, 35), (62, 35), C["load"], f"{L['traction_input']:.3f}")
    arrow((77.4, 35), (85, 35), C["load"], f"{L['wheel_traction']:.3f}")
    arrow((62, 33), (52.6, 30.5), C["regen"], f"regen {L['regen_absorbed']:.3f}", lw=1.0, below=True, dy=1.6)
    arrow((52.4, 23), (62, 23), C["load"], f"{L['auxiliaries']:.3f}")
    arrow((52.4, 11), (62, 11), C["loss"], f"{L['regen_rejected_friction']:.3f}", lw=0.8)
    ax.text(57, 5.2, "all values in kWh, scenario S1 (simulated)", fontsize=5.8, ha="center", style="italic", color="#444")

    # EMS (bottom-left); dashed control links to the two controllable converters
    ems_text = "\n".join([r"EMS rule (paper §VII-B): $v < v_{th}$ → PV + battery;",
                          r"$v \geq v_{th}$ → fuel cell; $v_{th}$ = 40 km/h;", "low-SOC recovery band"])
    box(1, -1.5, 31, 7.6, ems_text, OI["sky"], fs=5.9)
    ax.plot([32.6, 36, 36], [2.3, 2.3, 25.5], ls="--", lw=0.6, color=OI["blue"])
    ax.annotate("", xy=(32.6, 25.5), xytext=(36, 25.5), arrowprops=dict(arrowstyle="-|>", lw=0.6, ls="--", color=OI["blue"]))
    ax.annotate("", xy=(32.6, 11.5), xytext=(36, 11.5), arrowprops=dict(arrowstyle="-|>", lw=0.6, ls="--", color=OI["blue"]))
    ax.text(36.6, 6.5, "control", fontsize=5.8, color=OI["blue"], style="italic")
    save(fig, "fig1_system_architecture", [[k, v] for k, v in L.items()], ["quantity_S1", "kwh"])


# ---------------------------------------------------------------- Fig. 2 computational workflow
def fig2():
    fig, ax = plt.subplots(figsize=(3.5, 4.6))
    ax.set_xlim(0, 10); ax.set_ylim(0, 24); ax.axis("off")
    steps = [
        ("Inputs", "Drive cycle (WLTC/EPA, 1 s) · hourly GHI, T (NASA POWER)\nsynthetic trip schedule · vehicle parameters", OI["grey"]),
        ("Road load", "$P_{wheel} = v\\,(ma + mgC_{rr}\\cos\\theta + \\frac{1}{2}\\rho C_dAv^2 + mg\\sin\\theta)$", OI["black"]),
        ("PV model", "$P_{pv} = P_{STC}\\,(G/1000)\\,PR\\,[1+\\gamma(T_c-25)]$", OI["orange"]),
        ("EMS rule", "Speed threshold $v_{th}$ + SOC recovery band\n→ fuel-cell command (ramp-limited)", OI["sky"]),
        ("Allocation", "Eq. (1) power balance · Eq. (2) SOC · Eq. (3) H$_2$\nlimits: SOC, battery power, $P_{FC}$, tank", OI["blue"]),
        ("Ledger + metrics", "Energy ledger (J) → 48 metrics, Eq. (4) $J$", OI["purple"]),
        ("Verification", "16 physical-identity checks per run", OI["green"]),
        ("Record", "Config + model/data versions + SHA-256 hash", OI["vermillion"]),
    ]
    y = 23
    for i, (head, body, col) in enumerate(steps):
        h = 2.2
        ax.add_patch(FancyBboxPatch((0.3, y - h), 9.4, h, boxstyle="round,pad=0.08,rounding_size=0.3", lw=0.7, ec=col, fc="white"))
        ax.text(0.6, y - 0.55, head, fontsize=7.2, weight="bold", va="center")
        ax.text(0.6, y - 1.45, body, fontsize=6.1, va="center")
        if i < len(steps) - 1:
            ax.annotate("", xy=(5, y - h - 0.55), xytext=(5, y - h - 0.05), arrowprops=dict(arrowstyle="-|>", lw=0.7, color="black"))
        y -= h + 0.65
    ax.text(9.6, 0.3, "loop: every 1 s step (trip) or hour (duty, parked)", fontsize=5.6, ha="right", style="italic")
    save(fig, "fig2_computational_workflow", [[s[0], s[1].replace("\n", " ")] for s in steps], ["step", "content"])


# ---------------------------------------------------------------- Fig. 3 solar resource and PV
def fig3():
    mon = read("inputs_weather_monthly_2024.csv")
    days = read("S5_weather_year_daily.csv")
    fig, (a, b) = plt.subplots(2, 1, figsize=(COL_W, 3.9), gridspec_kw={"height_ratios": [1, 1.15]})
    months = list(range(1, 13))
    hyd = [num(r["mean_daily_ghi_kwh_m2"]) for r in mon if r["dataset_id"] == "nasa_power_hyderabad_2024"]
    dub = [num(r["mean_daily_ghi_kwh_m2"]) for r in mon if r["dataset_id"] == "nasa_power_dubai_2024"]
    w = 0.38
    a.bar([m - w / 2 for m in months], hyd, w, color=C["solar"], label="Hyderabad")
    a.bar([m + w / 2 for m in months], dub, w, color=C["alt"], label="Dubai", hatch="///", ec="white", lw=0)
    a.set_xticks(months, ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"])
    a.set_ylabel("GHI (kWh m$^{-2}$ d$^{-1}$)"); a.set_ylim(0, 8); a.legend(ncol=2, frameon=False, loc="upper right")
    a.set_title("(a) Observed monthly mean daily irradiation, 2024", loc="left")
    ghi = [num(d["daily_ghi_kwh_m2_observed"]) for d in days]
    pva = [num(d["pv_available_kwh"]) for d in days]
    pvu = [num(d["pv_used_kwh"]) for d in days]
    b.scatter(ghi, pva, s=5, color=C["solar"], label="PV available", lw=0)
    b.scatter(ghi, pvu, s=5, color=C["h2"], marker="^", label="PV used", lw=0)
    b.set_xlabel("Daily irradiation, Hyderabad (kWh m$^{-2}$)"); b.set_ylabel("Daily PV energy (kWh)")
    b.set_title("(b) Simulated daily PV, 366 days, pilot three-wheeler", loc="left")
    b.legend(frameon=False, loc="upper left", markerscale=2)
    fig.tight_layout(h_pad=0.8)
    rows = [[m, h, d] for m, h, d in zip(months, hyd, dub)]
    save(fig, "fig3_solar_resource_pv", rows + [["", "", ""]] + [[d["date"], g, p, u] for d, g, p, u in zip(days, ghi, pva, pvu)],
         ["month_or_date", "hyderabad_ghi_kwh_m2_d_or_daily_ghi", "dubai_ghi_kwh_m2_d_or_pv_available_kwh", "pv_used_kwh"])


# ---------------------------------------------------------------- Fig. 4 hydrogen inventory (duty week)
def fig4():
    h = read("S4_duty_hourly.csv")
    x = list(range(len(h)))
    inv = [num(r["hydrogen_end_kg"]) for r in h]
    cons = [1000 * num(r["hydrogen_consumed_kg"]) for r in h]
    soc = [100 * num(r["soc_end"]) for r in h]
    fig, (a, b) = plt.subplots(2, 1, figsize=(COL_W, 3.2), sharex=True)
    a.step(x, inv, where="post", color=C["h2"], label="H$_2$ in tank")
    a2 = a.twinx()
    a2.bar(x, cons, width=1.0, color=C["alt"], alpha=0.8, label="consumed per hour")
    a.set_ylabel("Inventory (kg)"); a2.set_ylabel("Consumption (g h$^{-1}$)")
    a.set_ylim(0, 0.75); a.set_zorder(a2.get_zorder() + 1); a.patch.set_visible(False)
    a.set_title("(a) Hydrogen inventory and hourly consumption", loc="left")
    b.step(x, soc, where="post", color=C["battery"])
    b.set_ylabel("SOC (%)"); b.set_ylim(15, 95)
    b.axhline(20, color=C["loss"], lw=0.5, ls="--"); b.axhline(90, color=C["loss"], lw=0.5, ls="--")
    b.set_title("(b) Battery state of charge (limits dashed)", loc="left")
    ticks = list(range(0, len(h), 24))
    b.set_xticks(ticks, [h[t]["ts_local"][5:10] for t in ticks]); b.set_xlabel("Date, 2024 (local solar time)")
    fig.tight_layout(h_pad=0.6)
    save(fig, "fig4_hydrogen_inventory", [[r["ts_local"], i, c, s] for r, i, c, s in zip(h, inv, cons, soc)],
         ["ts_local", "hydrogen_end_kg", "hydrogen_consumed_g", "soc_end_pct"])


# ---------------------------------------------------------------- Fig. 5 energy balance and losses
def fig5():
    cats = [("wheel_traction", "Wheels (traction)", C["load"]), ("auxiliaries", "Auxiliaries", "#555555"),
            ("drivetrain_loss", "Drivetrain loss", OI["grey"]), ("fuel_cell_heat", "Fuel-cell heat", C["h2"]),
            ("battery_conversion_loss", "Battery loss", C["battery"]), ("pv_curtailed", "PV curtailed", C["curtail"]),
            ("regen_rejected_friction", "Friction braking", OI["vermillion"])]
    scen = [("S1", "S1 trip\n(WLTC 1)"), ("S4", "S4 duty\n(7 days)")]
    fig, ax = plt.subplots(figsize=(COL_W, 2.3))
    rows = []
    for j, (sid, lab) in enumerate(scen):
        L = ledger(sid)
        total = sum(L[k] for k, _, _ in cats)
        left = 0
        for k, name, col in cats:
            v = 100 * L[k] / total
            ax.barh(j, v, left=left, color=col, edgecolor="white", lw=0.4, label=name if j == 0 else None,
                    hatch="//" if k == "pv_curtailed" else None)
            if v > 6:
                ax.text(left + v / 2, j, f"{v:.0f}", ha="center", va="center", fontsize=6, color="white" if col not in (C["curtail"],) else "black")
            rows.append([sid, k, L[k], v])
            left += v
    ax.set_yticks([0, 1], [s[1] for s in scen]); ax.invert_yaxis()
    ax.set_xlabel("Share of energy end uses and losses (%)"); ax.set_xlim(0, 100)
    ax.legend(ncol=3, frameon=False, fontsize=6, loc="upper center", bbox_to_anchor=(0.45, -0.3))
    save(fig, "fig5_energy_balance_losses", rows, ["scenario", "quantity", "kwh", "share_pct"])


# ---------------------------------------------------------------- Fig. 6 strategy comparison
def fig6():
    s = read("S2_strategy_comparison.csv")
    labels = ["Paper rule", "Rule, PV off", "FC following", "Battery+PV", "DP (ext.)"]
    raw = [1000 * num(r["h2_consumed_kg"]) for r in s]
    cor = [1000 * num(r["h2_soc_corrected_kg"]) for r in s]
    soc = [num(r["soc_end"]) for r in s]
    fig, (a, b) = plt.subplots(2, 1, figsize=(COL_W, 3.3), sharex=True, gridspec_kw={"height_ratios": [1.3, 1]})
    x = range(len(s)); w = 0.38
    a.bar([i - w / 2 for i in x], raw, w, color=C["alt"], label="H$_2$ consumed")
    a.bar([i + w / 2 for i in x], cor, w, color=C["h2"], label="SOC-corrected H$_2$")
    a.set_ylabel("Hydrogen (g)"); a.set_ylim(0, 52); a.legend(frameon=False, ncol=2, loc="upper center")
    a.set_title("(a) Hydrogen per WLTC Class 1 trip", loc="left")
    b.bar(x, soc, 0.55, color=C["battery"])
    b.axhline(70, color="black", lw=0.6, ls="--"); b.text(4.45, 70.4, "initial", fontsize=6, ha="right")
    b.set_ylim(55, 75); b.set_ylabel("Final SOC (%)"); b.set_title("(b) Final state of charge", loc="left")
    b.set_xticks(list(x), labels, rotation=0, fontsize=6.3)
    fig.tight_layout(h_pad=0.6)
    save(fig, "fig6_strategy_comparison", [[l, r_, c_, s_] for l, r_, c_, s_ in zip(labels, raw, cor, soc)], ["strategy", "h2_g", "h2_soc_corrected_g", "soc_end_pct"])


# ---------------------------------------------------------------- Fig. 7 sensitivity
def fig7():
    t = read("S7_oat_sensitivity.csv")
    sw = read("S6_threshold_sweep.csv")
    key = "h2_soc_corrected_kg"
    base = 1000 * num(t[0][f"{key}_base"])
    rows = sorted(t, key=lambda r: abs(num(r[f"{key}_at_high"]) - num(r[f"{key}_at_low"])))
    fig, (a, b) = plt.subplots(2, 1, figsize=(COL_W, 4.2), gridspec_kw={"height_ratios": [1.5, 1]})
    short = {"pv.irradianceWm2": "Irradiance 200–1000 W/m²", "pv.ambientTempC": "Ambient T 10–45 °C", "fuelCell.efficiency": "η$_{FC}$ 0.40–0.60",
             "pv.ratedPowerWp": "PV rating ±50 %", "battery.capacityKwh": "Battery C ±50 %", "vehicle.massKg": "Mass ±20 %",
             "vehicle.auxiliaryPowerW": "Auxiliary 0–600 W", "vehicle.drivetrainEfficiency": "η$_{dt}$ 0.80–0.95",
             "vehicle.dragCoefficient": "C$_d$ ±15 %", "ems.speedThresholdKmh": "$v_{th}$ 20–60 km/h"}
    data = []
    for i, r in enumerate(rows):
        lo, hi = 1000 * num(r[f"{key}_at_low"]), 1000 * num(r[f"{key}_at_high"])
        a.barh(i, lo - base, left=base, color=C["alt"], height=0.38, align="edge")
        a.barh(i - 0.38, hi - base, left=base, color=C["solar"], height=0.38, align="edge")
        data.append([r["parameter"], num(r["low"]), num(r["high"]), lo, hi, base])
    a.axvline(base, color="black", lw=0.6)
    a.set_yticks([i - 0.0 for i in range(len(rows))], [short.get(r["parameter"], r["parameter"]) for r in rows], fontsize=6.3)
    a.set_xlabel("SOC-corrected hydrogen per trip (g)")
    a.bar([0], [0], color=C["alt"], label="parameter at low value"); a.bar([0], [0], color=C["solar"], label="parameter at high value")
    a.legend(frameon=False, fontsize=6, loc="lower left")
    a.set_title("(a) One-at-a-time sensitivity (S1 conditions)", loc="left")
    th = [num(r["speed_threshold_kmh"]) for r in sw]
    b.plot(th, [1000 * num(r["h2_consumed_kg"]) for r in sw], color=C["alt"], marker="o", ms=2.5, label="H$_2$ consumed")
    b.plot(th, [1000 * num(r["h2_soc_corrected_kg"]) for r in sw], color=C["h2"], marker="s", ms=2.5, label="SOC-corrected H$_2$")
    b.axvline(40, color=C["loss"], lw=0.6, ls="--"); b.text(41, b.get_ylim()[1] * 0.92 if b.get_ylim()[1] else 30, "paper baseline", fontsize=6)
    b.set_xlabel("Switching threshold $v_{th}$ (km/h)"); b.set_ylabel("Hydrogen (g)"); b.legend(frameon=False, fontsize=6)
    b.set_title("(b) Threshold sweep, WLTC Class 1 (max 64.4 km/h)", loc="left")
    fig.tight_layout(h_pad=0.7)
    save(fig, "fig7_sensitivity", data + [["", "", "", "", "", ""]] + [[r["speed_threshold_kmh"], "", "", 1000 * num(r["h2_consumed_kg"]), 1000 * num(r["h2_soc_corrected_kg"]), ""] for r in sw],
         ["parameter_or_threshold_kmh", "low", "high", "h2corr_g_at_low_or_h2_g", "h2corr_g_at_high_or_h2corr_g", "base_g"])


if __name__ == "__main__":
    for f in (fig1, fig2, fig3, fig4, fig5, fig6, fig7):
        f()
        print("ok", f.__name__)
    (FIG / "figures_manifest.json").write_text(json.dumps(sorted(p.name for p in FIG.iterdir() if p.is_file()), indent=1))
