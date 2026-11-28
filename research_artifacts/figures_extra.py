"""Flowcharts of the implemented algorithms (Figs. 8-10) and additional result figures (Figs. 11-13).
Flowcharts mirror the code paths named in each docstring; result figures read only simulation_results/ CSVs."""
from matplotlib.patches import FancyBboxPatch, Polygon

import make_figures as mf
from make_figures import C, COL_W, OI, num, plt, read, save


class Flow:
    """Minimal flowchart drawer: process boxes, decision diamonds, terminals, labelled arrows."""

    def __init__(self, w, h, xlim, ylim):
        self.fig, self.ax = plt.subplots(figsize=(w, h))
        self.ax.set_xlim(0, xlim)
        self.ax.set_ylim(0, ylim)
        self.ax.axis("off")

    def box(self, x, y, w, h, text, color=OI["black"], fs=6.3):
        self.ax.add_patch(FancyBboxPatch((x - w / 2, y - h / 2), w, h, boxstyle="round,pad=0.02,rounding_size=0.15", lw=0.8, ec=color, fc="white"))
        self.ax.text(x, y, text, ha="center", va="center", fontsize=fs)

    def term(self, x, y, w, h, text, fs=6.3):
        self.ax.add_patch(FancyBboxPatch((x - w / 2, y - h / 2), w, h, boxstyle=f"round,pad=0.02,rounding_size={h / 2}", lw=0.8, ec=OI["black"], fc="#EEEEEE"))
        self.ax.text(x, y, text, ha="center", va="center", fontsize=fs, weight="bold")

    def diamond(self, x, y, w, h, text, color=OI["blue"], fs=6.1):
        self.ax.add_patch(Polygon([(x, y + h / 2), (x + w / 2, y), (x, y - h / 2), (x - w / 2, y)], closed=True, lw=0.8, ec=color, fc="white"))
        self.ax.text(x, y, text, ha="center", va="center", fontsize=fs)

    def arrow(self, p, q, label="", dx=0.15, dy=0.0):
        self.ax.annotate("", xy=q, xytext=p, arrowprops=dict(arrowstyle="-|>", lw=0.7, color="black", shrinkA=0, shrinkB=0))
        if label:
            self.ax.text((p[0] + q[0]) / 2 + dx, (p[1] + q[1]) / 2 + dy, label, fontsize=5.8, color=OI["vermillion"], va="center")

    def path(self, pts, label="", at=0, dx=0.1, dy=0.15):
        """Polyline with an arrowhead on the last segment."""
        for a, b in zip(pts[:-2], pts[1:-1]):
            self.ax.plot([a[0], b[0]], [a[1], b[1]], lw=0.7, color="black")
        self.arrow(pts[-2], pts[-1])
        if label:
            self.ax.text(pts[at][0] + dx, pts[at][1] + dy, label, fontsize=5.8, color=OI["vermillion"])


def fig8():
    """EMS decision logic per 1-s step — src/model/engine.ts (ruleCommandW, allocate, driveStep)."""
    F = Flow(3.5, 5.8, 10, 16.5)
    F.term(5, 15.8, 5.4, 0.8, "Step k: $\\bar v$, a, G, T$_a$, SOC, m$_{H_2}$")
    F.box(5, 14.6, 8.0, 0.9, "Road load (5) → P$_{load}$;  PV model (6) → P$_{pv}$")
    F.diamond(5, 13.0, 5.0, 1.5, "SOC < SOC$_{low}$ or\nrecovery active?")
    F.box(8.5, 11.4, 2.9, 1.0, "Recovery: FC on\n+P$_{rec}$ until\nSOC ≥ SOC$_{high}$", OI["purple"], fs=5.6)
    F.diamond(5, 11.0, 5.0, 1.5, "$\\bar v$ ≥ $v_{th}$ ?\n(paper §VII-B)")
    F.box(1.6, 9.3, 2.8, 0.9, "FC off:\nPV + battery", OI["orange"], fs=5.9)
    F.box(5.3, 9.3, 4.4, 1.0, "FC = clamp(P$_{load}$ − P$_{pv}$,\nP$_{min}$, P$_{rated}$), ramp-limited", OI["blue"], fs=5.7)
    F.box(5, 7.8, 8.0, 0.9, "Limit P$_{FC}$ by remaining H$_2$: P$_{FC}$ ≤ m$_{H_2}$ η$_{FC}$ LHV / Δt", fs=5.9)
    F.box(5, 6.4, 8.0, 1.0, "Battery covers the residual P$_{load}$ − P$_{pv}$ − P$_{FC}$\nwithin P$_{dis,max}$, P$_{ch,max}$ and [SOC$_{min}$, SOC$_{max}$]", OI["purple"], fs=5.7)
    F.diamond(4.2, 4.8, 3.8, 1.3, "Shortfall\nremains?", OI["vermillion"])
    F.box(8.3, 4.8, 2.9, 1.0, "FC may exceed ramp\n(fail-safe); remainder\n= unmet demand", OI["vermillion"], fs=5.4)
    F.box(5, 3.2, 8.0, 1.0, "Surplus: shed FC → curtail PV → friction brakes\nupdate SOC (2), m$_{H_2}$ (3); check residual of (1)", OI["green"], fs=5.7)
    F.term(5, 1.9, 5.4, 0.8, "Ledger += energies;  k ← k + 1")
    F.arrow((5, 15.4), (5, 15.05))
    F.arrow((5, 14.15), (5, 13.75))
    F.arrow((7.5, 13.0), (8.5, 11.9), "yes")
    F.arrow((5, 12.25), (5, 11.75), "no")
    F.path([(8.5, 10.9), (8.5, 9.3), (7.5, 9.3)])
    F.arrow((2.5, 11.0), (1.6, 9.75), "no", dx=-0.7)
    F.arrow((5.3, 10.25), (5.3, 9.8), "yes")
    F.path([(1.6, 8.85), (1.6, 8.5), (2.0, 8.25), (2.2, 8.25)][:2] + [(1.6, 8.26)]) if False else F.arrow((1.6, 8.85), (2.4, 8.25))
    F.arrow((5.3, 8.8), (5.3, 8.25))
    F.arrow((5, 7.35), (5, 6.9))
    F.arrow((4.2, 5.9), (4.2, 5.45))
    F.arrow((6.1, 4.8), (6.85, 4.8), "yes", dx=-0.25, dy=0.25)
    F.arrow((4.2, 4.15), (4.2, 3.7), "no")
    F.arrow((8.3, 4.3), (7.6, 3.7))
    F.arrow((5, 2.7), (5, 2.3))
    F.ax.text(9.9, 0.9, "Numbers in parentheses: Eqs. (1)–(6)", fontsize=5.4, ha="right", style="italic")
    save(F.fig, "fig8_ems_decision_flowchart", [["logic", "src/model/engine.ts: ruleCommandW, allocate, driveStep"]], ["content", "source"])


def fig9():
    """Multi-day duty loop — src/model/duty.ts (simulateDuty)."""
    F = Flow(3.5, 4.8, 10, 13.5)
    F.term(5, 12.9, 8.0, 0.8, "Hourly G, T$_a$ (observed) · trip schedule (synthetic)", fs=5.9)
    F.box(5, 11.7, 5.0, 0.8, "for each hour h of D days")
    F.diamond(5, 10.2, 5.4, 1.4, "h at 00:00 and\nm$_{H_2}$ < f · capacity?")
    F.box(8.95, 10.2, 1.8, 0.8, "Refuel to\nfull tank", OI["blue"], fs=5.6)
    F.diamond(5, 8.2, 4.6, 1.4, "Trip starts\nin hour h?")
    F.box(1.8, 6.6, 3.0, 1.1, "Parked until trip:\nPV → battery\n(no traction, aux)", OI["orange"], fs=5.5)
    F.box(5.5, 6.6, 3.2, 1.1, "Drive cycle at 1 s\n(Fig. 8 each step),\nweather of hour h", OI["black"], fs=5.5)
    F.box(5, 4.9, 8.2, 0.9, "Parked rest of hour: PV → battery; PV curtailed at SOC$_{max}$", OI["orange"], fs=5.7)
    F.box(5, 3.6, 8.2, 0.8, "Record hourly energies, SOC, H$_2$ inventory; daily ledger", OI["green"], fs=5.7)
    F.term(5, 2.4, 6.0, 0.8, "48 metrics + 17 verification checks", fs=5.9)
    F.arrow((5, 12.5), (5, 12.1))
    F.arrow((5, 11.3), (5, 10.9))
    F.arrow((7.7, 10.2), (8.05, 10.2), "yes", dx=-0.35, dy=0.3)
    F.arrow((5, 9.5), (5, 8.9), "no", dx=-0.55)
    F.path([(8.95, 9.8), (8.95, 9.2), (5.05, 9.2)])
    F.arrow((2.7, 8.2), (1.8, 7.15), "yes", dx=-0.7)
    F.arrow((3.3, 6.6), (3.9, 6.6))
    F.path([(7.3, 8.2), (9.6, 8.2), (9.6, 4.9), (9.1, 4.9)], "no", 0, dx=0.2)
    F.arrow((5.5, 6.05), (5.5, 5.35))
    F.arrow((5, 4.45), (5, 4.0))
    F.arrow((5, 3.2), (5, 2.8))
    F.path([(0.9, 3.6), (0.4, 3.6), (0.4, 11.7), (2.5, 11.7)], "next h", 2, dx=0.12, dy=-0.9)
    save(F.fig, "fig9_duty_simulation_flowchart", [["logic", "src/model/duty.ts: simulateDuty"]], ["content", "source"])


def fig10():
    """Data and reproducibility pipeline — supabase/migrations, scripts/research-artifacts.mjs, src/lib/runners.ts."""
    F = Flow(3.5, 4.5, 10, 12.6)
    F.box(1.8, 11.6, 3.3, 1.0, "NASA POWER API\n(hourly G, T, wind)", OI["orange"], fs=5.7)
    F.box(5.0, 11.6, 2.7, 1.0, "UNECE/JRC, EPA\ndrive cycles", OI["black"], fs=5.7)
    F.box(8.2, 11.6, 3.3, 1.0, "Deterministic md5\nschedule generator", OI["grey"], fs=5.7)
    F.box(5, 9.8, 9.4, 1.1, "In-database ingestion (SQL migrations): SHA-256 check of cycle files,\nfill value → NULL + QC flag, physical bounds, no gap filling", OI["blue"], fs=5.6)
    F.box(5, 8.2, 9.4, 0.9, "PostgreSQL (Supabase, row-level security): 29,664 records with provenance", OI["blue"], fs=5.6)
    F.box(5, 6.7, 9.4, 0.9, "Engine shbev-ems@0.1.0: deterministic TypeScript (browser worker or Node)", OI["black"], fs=5.6)
    F.box(5, 5.2, 9.4, 0.9, "Run record: configuration + model version + dataset SHA-256 → input hash", OI["purple"], fs=5.6)
    F.box(2.6, 3.6, 4.4, 1.0, "Verification checks\n(16–17 per run)", OI["green"], fs=5.7)
    F.box(7.4, 3.6, 4.4, 1.0, "CSV results, figures\nand tables", OI["vermillion"], fs=5.7)
    F.box(5, 2.0, 9.4, 0.9, "Reproduce: re-execute configuration, compare hash and every metric", OI["green"], fs=5.6)
    for x in (1.8, 5.0, 8.2):
        F.arrow((x, 11.1), (x, 10.35))
    F.arrow((5, 9.25), (5, 8.65))
    F.arrow((5, 7.75), (5, 7.15))
    F.arrow((5, 6.25), (5, 5.65))
    F.arrow((3.6, 4.75), (2.6, 4.1))
    F.arrow((6.4, 4.75), (7.4, 4.1))
    F.arrow((2.6, 3.1), (3.6, 2.45))
    F.arrow((7.4, 3.1), (6.4, 2.45))
    save(F.fig, "fig10_data_reproducibility_pipeline", [["logic", "supabase/migrations; scripts/research-artifacts.mjs; src/lib/runners.ts"]], ["content", "source"])


def fig11():
    """S1 trip time series at 1 s."""
    t = read("S1_trip_timeseries_1s.csv")
    x = [num(r["t_s"]) / 60 for r in t]
    fig, (a, b, c) = plt.subplots(3, 1, figsize=(COL_W, 4.4), sharex=True, gridspec_kw={"height_ratios": [0.8, 1.6, 0.9]})
    a.plot(x, [num(r["speed_kmh_input"]) for r in t], color=OI["black"], lw=0.7)
    a.axhline(40, color=C["loss"], lw=0.6, ls="--")
    a.text(0.3, 44, "$v_{th}$ = 40 km/h", fontsize=6)
    a.set_ylabel("Speed\n(km/h)")
    a.set_title("(a) WLTC Class 1 speed trace (input)", loc="left")
    b.plot(x, [num(r["load_w"]) / 1000 for r in t], color=OI["black"], lw=0.5, label="bus demand")
    b.plot(x, [num(r["fuel_cell_w"]) / 1000 for r in t], color=C["h2"], lw=0.8, label="fuel cell")
    b.plot(x, [num(r["battery_w_pos_discharge"]) / 1000 for r in t], color=C["battery"], lw=0.6, label="battery (+ discharge)")
    b.plot(x, [num(r["pv_used_w"]) / 1000 for r in t], color=C["solar"], lw=1.0, label="PV used")
    b.axhline(0, color="black", lw=0.4)
    b.set_ylabel("Power (kW)")
    b.set_ylim(-3.2, 10.5)
    b.legend(frameon=False, ncol=2, fontsize=5.8, loc="upper left")
    b.set_title("(b) Bus power by source (simulated)", loc="left")
    c.plot(x, [100 * num(r["soc"]) for r in t], color=C["battery"], lw=0.9)
    c.set_ylabel("SOC (%)")
    c.set_xlabel("Time (min)")
    c.set_title("(c) Battery state of charge", loc="left")
    fig.tight_layout(h_pad=0.4)
    save(fig, "fig11_trip_timeseries", [[r["t_s"], r["speed_kmh_input"], r["load_w"], r["fuel_cell_w"], r["battery_w_pos_discharge"], r["pv_used_w"], r["soc"]] for r in t],
         ["t_s", "speed_kmh", "load_w", "fuel_cell_w", "battery_w", "pv_used_w", "soc"])


def fig12():
    """S3 illustrative passenger car, WLTC Class 3b."""
    s = read("S3_strategy_comparison_car.csv")
    labels = ["Paper rule", "Rule, PV off", "FC following", "Battery+PV", "DP (ext.)"]
    raw = [num(r["h2_consumed_kg"]) * 1000 for r in s]
    cor = [num(r["h2_soc_corrected_kg"]) * 1000 for r in s]
    fig, ax = plt.subplots(figsize=(COL_W, 2.2))
    xs = list(range(len(s)))
    w = 0.38
    ax.bar([i - w / 2 for i in xs], raw, w, color=C["alt"], label="H$_2$ consumed")
    ax.bar([i + w / 2 for i in xs], cor, w, color=C["h2"], label="SOC-corrected H$_2$")
    ax.set_xticks(xs, labels, fontsize=6.3)
    ax.set_ylabel("Hydrogen per trip (g)")
    ax.set_ylim(0, 330)
    ax.legend(frameon=False, ncol=2, loc="upper center")
    save(fig, "fig12_car_strategy_comparison", [[l, a, b] for l, a, b in zip(labels, raw, cor)], ["strategy", "h2_g", "h2_soc_corrected_g"])


def fig13():
    """(a) S5 empirical distribution over observed days; (b) S8 assumed-parameter Monte Carlo."""
    d = read("S5_weather_year_daily.csv")
    mc = read("S8_monte_carlo_samples.csv")
    share = [num(r["solar_share_pct"]) for r in d if num(r["trips"]) > 0]
    h2c = [1000 * num(r["h2_soc_corrected_kg"]) for r in mc]
    srt = sorted(h2c)
    pct = {q: srt[int(round(q * (len(srt) - 1)))] for q in (0.05, 0.5, 0.95)}
    fig, (a, b) = plt.subplots(2, 1, figsize=(COL_W, 3.6))
    a.hist(share, bins=24, color=C["solar"], ec="white", lw=0.3)
    a.set_xlabel("Daily solar share of bus supply (%)")
    a.set_ylabel("Days")
    a.set_title(f"(a) Empirical: {len(share)} observed 2024 days with trips", loc="left")
    b.hist(h2c, bins=30, color=C["h2"], ec="white", lw=0.3)
    for q, ls in ((0.05, ":"), (0.5, "-"), (0.95, ":")):
        b.axvline(pct[q], color="black", lw=0.6, ls=ls)
    b.set_xlabel("SOC-corrected H$_2$ per WLTC Class 1 trip (g)")
    b.set_ylabel("Samples")
    b.set_title("(b) Assumed-parameter Monte Carlo, n = 500 (P5, P50, P95)", loc="left")
    fig.tight_layout(h_pad=0.8)
    save(fig, "fig13_distributions", [["daily_solar_share_pct", v] for v in share] + [["mc_h2corr_g", v] for v in h2c] +
         [["mc_p5_p50_p95_g", f"{pct[0.05]};{pct[0.5]};{pct[0.95]}"]], ["series", "value"])


if __name__ == "__main__":
    for f in (fig8, fig9, fig10, fig11, fig12, fig13):
        f()
        print("ok", f.__name__)
    mf.FIG.joinpath("figures_manifest.json").write_text(__import__("json").dumps(sorted(p.name for p in mf.FIG.iterdir() if p.is_file()), indent=1))
