"""Full manuscript content for the general IEEE version (NOT for ICISAS 2026, which forbids AI-written text).
Every number is taken from research_artifacts/simulation_results (see results_inventory.md).
Citations: ⟦key⟧ or ⟦key1,key2⟧ — numbered by first appearance when the document is built."""

TITLE = ("Speed-Threshold Energy Management of a Solar–Hydrogen–Battery Hybrid Electric Vehicle: "
         "A Verified Simulation Study Using Observed Solar Data")

AUTHORS = [
    ["Meghna Mahakul", "B.Tech. Chemical Engineering", "BITS Pilani, Dubai Campus", "Dubai, United Arab Emirates", "meghnamahakul333@gmail.com"],
    ["Deeksha Shashidhar", "Dept. of Electrical and Electronics Engineering; B.Tech. Electronics and Computer Engineering", "BITS Pilani, Dubai Campus", "Dubai, United Arab Emirates", "deekshashashi7@gmail.com"],
    ["Aayushmaan Pandab", "B.Tech. CSE (AI & ML)", "Woxsen University", "Hyderabad, India", "aayushmaanpandab@gmail.com"],
]

ABSTRACT = (
    "Solar-only vehicles cannot generate enough onboard energy for continuous operation, while hydrogen fuel-cell vehicles remain "
    "constrained by fuel cost and refuelling infrastructure. A tri-source architecture that combines rooftop photovoltaics (PV), a "
    "proton-exchange-membrane fuel cell and a lithium-ion buffer under a speed-threshold energy-management system (EMS) has been "
    "proposed to address both limitations, but its behaviour had not been quantified. This paper implements that architecture as a "
    "deterministic, second-resolution simulation and evaluates it with regulatory drive cycles and observed hourly irradiance for "
    "Hyderabad and Dubai in 2024. The model resolves road load, temperature-dependent PV output, the speed-based switching rule, "
    "battery state of charge and hydrogen consumption, and every run is checked against sixteen physical-consistency identities. "
    "For a retrofit three-wheeler with a 5 kW stack, 0.7 kg of hydrogen and 1.215 kWp of PV, the rule consumes 16.5 g of hydrogen "
    "(19.9 g after state-of-charge correction) over the WLTC Class 1 cycle, with PV supplying 43% of onboard energy at 800 W/m². "
    "Disconnecting the PV doubles the corrected hydrogen demand, and a dynamic-programming benchmark improves on the rule by only "
    "1.5%. Over a simulated year of delivery duty, the median daily solar share is 43%, but 21% of the energy budget in a "
    "representative week is lost to PV curtailment once the 5 kWh battery fills. The results identify battery sizing, rather than "
    "the switching rule, as the main lever for improving solar utilisation."
)

KEYWORDS = ("Energy management, fuel-cell hybrid vehicle, photovoltaic, hydrogen consumption, rule-based control, "
            "dynamic programming, simulation, verification")

# Blocks: ("h1", text) ("h2", text) ("p", text) ("eq", unicode_math, n) ("fig", file_stem, caption, wide)
#         ("table", key) ("bullets", [items])
BODY = [
    ("h1", "Introduction"),
    ("p", "Road transport remains heavily dependent on fossil fuels, and each of the main zero-emission alternatives carries a structural "
          "limitation. Battery-electric vehicles are constrained by charging time and infrastructure, hydrogen fuel-cell electric vehicles "
          "by fuel cost and the sparsity of refuelling stations, and solar vehicles by the small collecting area of a car body ⟦qi2025fchevems,oluwalana2025solarev⟧. "
          "Reviews of vehicle-integrated photovoltaics consistently conclude that PV is a viable supplementary source rather than a primary "
          "one ⟦oluwalana2025solarev,tamba2025solarcharging⟧."),
    ("p", "These observations motivated a tri-source design in which rooftop PV, a proton-exchange-membrane (PEM) fuel cell and a lithium-ion "
          "battery share a common DC bus ⟦sharma2026shbev⟧. Its energy-management system (EMS) uses a speed threshold: below 40 km/h the "
          "vehicle runs on PV and battery, and at or above it the fuel cell supplies sustained power while the battery absorbs transients. "
          "The original study formulated the governing power-balance, state-of-charge (SOC), hydrogen-consumption and multi-objective cost "
          "relations, but reported expected rather than computed outcomes ⟦sharma2026shbev⟧. Without a quantitative model it is not possible "
          "to say how much hydrogen the rule consumes, how much the PV actually contributes, or how close the rule is to an optimal policy."),
    ("p", "This paper closes that gap with a transparent simulation of the proposed system. The contributions are:"),
    ("bullets", [
        "a deterministic, second-resolution implementation of the architecture and EMS of ⟦sharma2026shbev⟧, including the relations needed to "
        "connect it to drive cycles and weather (road load and temperature-dependent PV output);",
        "an evaluation driven by regulatory drive cycles and observed 2024 hourly irradiance and temperature for Hyderabad and Dubai, covering "
        "single trips, a week of delivery duty and every day of a year;",
        "a comparison of the speed-threshold rule with load-following and battery-only baselines and with a dynamic-programming (DP) "
        "optimum of the original multi-objective cost;",
        "one-at-a-time sensitivity and Monte Carlo analyses that separate sensitivity to assumed parameters from observed weather variability;",
        "a verification layer of sixteen physical-consistency checks per run and a reproducibility record (configuration, data checksums "
        "and model version) for every result reported.",
    ]),
    ("p", "Section II reviews related work. Section III describes the architecture and EMS, Section IV the mathematical model and Section V "
          "the simulation methodology. Results are presented in Section VI, verification in Section VII, and Sections VIII and IX discuss "
          "the findings and conclude."),

    ("h1", "Related Work"),
    ("h2", "Energy Management of Hybrid Vehicles"),
    ("p", "Energy-management strategies for hybrid vehicles are usually grouped into rule-based, optimisation-based and learning-based "
          "families ⟦energies2024hevems⟧. Rule-based methods are simple and real-time capable but do not adapt to unseen conditions; "
          "optimisation-based methods such as dynamic programming and model-predictive control approach optimal fuel use but are "
          "computationally demanding or require knowledge of the future; learning-based methods adapt online but raise data and "
          "verification concerns ⟦energies2024hevems,qi2025fchevems⟧. Dynamic programming is widely used offline as a benchmark against "
          "which implementable controllers are judged ⟦guzzella2013vps,sundstrom2009dpm⟧."),
    ("h2", "Fuel-Cell Vehicles and Intelligent Control"),
    ("p", "Recent reviews link hydrogen production, fuel-cell vehicle technology and artificial-intelligence-based energy management "
          "⟦taghizad2025h2ai⟧. Combinations of deep reinforcement learning and fuzzy supervision have been demonstrated for fuel-cell, "
          "battery and ultracapacitor load sharing ⟦rakhtala2024drlfuzzy⟧, and an AI-supported hydrogen fuel-cell prototype has been "
          "developed for urban transport ⟦kun2024h2prototype⟧. Data-driven methods are also being applied to battery management and "
          "predictive maintenance ⟦energies2025aibattery⟧, building on accurate SOC and state-of-health estimation ⟦energies2025socsoh⟧."),
    ("h2", "Solar Augmentation and Thermal Constraints"),
    ("p", "Solar energy enters electric mobility both onboard and through charging infrastructure ⟦tripathi2025pvcharging,tamba2025solarcharging⟧. "
          "Onboard PV output depends strongly on irradiance and cell temperature ⟦skoplaki2009pvtemp⟧, and battery thermal management "
          "remains a design constraint for multi-source vehicles ⟦zhu2026btms⟧. To the authors' knowledge, the speed-threshold tri-source "
          "concept of ⟦sharma2026shbev⟧ has not previously been evaluated with observed solar data and verified simulation."),

    ("h1", "System Architecture"),
    ("p", "Fig. 1 shows the architecture as implemented. Three sources feed a common DC bus: a rooftop PV array conditioned by a maximum-power-point "
          "tracking (MPPT) converter, a PEM fuel cell supplied from a compressed-hydrogen tank through a unidirectional DC/DC converter, and a "
          "lithium-ion battery connected through a bidirectional DC/DC converter. The bus supplies the traction inverter and motor and the "
          "auxiliary loads; braking energy returns to the bus and charges the battery, and regeneration that the battery cannot accept is "
          "dissipated in the friction brakes. Hydrogen is stored and refuelled, so the system contains no electrolyser. The component ratings "
          "follow the retrofit pilot of ⟦sharma2026shbev⟧: a 5 kW stack, a 0.7 kg tank and three 405 Wp panels."),
    ("fig", "fig1_system_architecture", "Architecture of the solar–hydrogen–battery vehicle with simulated energy flows (kWh) for one WLTC Class 1 trip "
          "of the pilot three-wheeler (scenario S1, 800 W/m², 30 °C). Dashed lines denote control signals from the energy-management rule.", True),
    ("h2", "Energy-Management Rule"),
    ("p", "The EMS evaluated here is the deterministic speed-threshold layer of ⟦sharma2026shbev⟧, shown step by step in Fig. 2. At each "
          "one-second step, the bus demand and the available PV power are computed. If the mean speed over the step is below the threshold "
          "v_th (40 km/h), the fuel cell is off and PV and battery supply the load. At or above v_th, the fuel cell follows the net load, "
          "clamped between a minimum on-power and its rating and limited by a ramp-up rate, while the battery covers the remainder. Two "
          "safeguards complete the rule. A recovery band forces the fuel cell on when SOC falls below 30% and releases it at 50%, and if "
          "the battery cannot cover a transient the stack may exceed its ramp limit before any demand is recorded as unmet. Surplus power "
          "is shed in the order fuel cell, PV, friction brakes. The original study also describes an adaptive layer based on deep "
          "reinforcement learning and model-predictive control ⟦sharma2026shbev⟧; because that layer is not specified in enough detail to "
          "reproduce, it is not simulated here, and the rule is compared instead with a DP benchmark (Section V-F)."),
    ("fig", "fig8_ems_decision_flowchart", "Per-step decision logic of the speed-threshold energy-management rule as implemented. Numbers in "
          "parentheses refer to (1)–(6).", False),

    ("h1", "Mathematical Model"),
    ("p", "The model uses the four governing relations of ⟦sharma2026shbev⟧ and four additional relations needed to drive them from drive "
          "cycles and weather. Power balances on the DC bus at every step:"),
    ("eq", "P_load=P_solar+P_fuelcell+P_battery", 1),
    ("p", "where P_battery > 0 denotes discharge. Two slack terms are tracked explicitly so that (1) closes exactly: unmet demand when no "
          "source can supply the load, and rejected regeneration when the battery cannot absorb surplus braking power. The SOC evolves as"),
    ("eq", "SOC(t+1)=SOC(t)+(P_battery Δt)/C", 2),
    ("p", "with battery capacity C. Because (1) treats P_battery as a source, the implementation subtracts discharge and adds charge, applying "
          "charge and discharge efficiencies η_ch and η_dis (0.96 each); with unit efficiencies it reduces exactly to (2). Hydrogen "
          "consumption follows from the stack output, its efficiency η_FC and the lower heating value of hydrogen (LHV = 119.96 MJ/kg):"),
    ("eq", "H=P_FC/(η_FC LHV)", 3),
    ("p", "integrated over each step. The controller objective is the weighted cost"),
    ("eq", "J=αE+βH+γC+δD", 4),
    ("p", "in which E is the energy delivered to the bus by the onboard sources (kWh), H the hydrogen consumed (kg), C the operating cost (the "
          "hydrogen cost plus the grid cost of restoring any net battery depletion, USD) and D a throughput-based degradation proxy expressed "
          "in equivalent full cycles. The original formulation names these terms without defining them operationally ⟦sharma2026shbev⟧; the "
          "definitions above are therefore part of this implementation, and J is only compared between runs that share the same weights "
          "(here α = β = γ = δ = 1)."),
    ("p", "The bus demand is obtained from the standard longitudinal road-load model ⟦guzzella2013vps⟧,"),
    ("eq", "P_wheel=v(ma+mgC_rr cos⁡θ+1/2 ρC_d Av^2+mg sin⁡θ)", 5),
    ("p", "with P_load = P_wheel/η_dt + P_aux when propelling and P_load = η_regen P_wheel + P_aux when braking. PV output uses the nominal "
          "operating cell temperature (NOCT) model ⟦skoplaki2009pvtemp⟧,"),
    ("eq", "P_pv=P_STC (G/1000) PR[1+γ_T (T_c-25)]", 6),
    ("eq", "T_c=T_a+(NOCT-20) G/800", 7),
    ("p", "where G is plane-of-array irradiance, PR a lumped non-thermal derate (0.85), γ_T the power temperature coefficient "
          "(−0.35%/°C) and NOCT = 45 °C. Finally, strategies that end a trip with different SOC are compared on a hydrogen-equivalent basis,"),
    ("eq", "m_(H_2,corr)=m_(H_2)+(ΔE_cell)/(η η_FC LHV)", 8),
    ("p", "where ΔE_cell is the net cell energy withdrawn and η is η_ch for depletion or 1/η_dis for a gain. The corrected value can be "
          "negative when PV banks more energy than the hydrogen consumed."),

    ("h1", "Simulation Methodology"),
    ("h2", "Data"),
    ("p", "Table I lists the datasets, all stored with their provenance in a PostgreSQL database (29,664 records). Hourly global horizontal "
          "irradiance, 2 m air temperature and 10 m wind speed for 2024 were retrieved from the NASA POWER service ⟦nasapower⟧ for "
          "Hyderabad (17.385° N, 78.487° E) and Dubai (25.131° N, 55.420° E). These are satellite- and reanalysis-derived estimates rather "
          "than ground measurements. Quality control replaced fill values by missing markers and checked physical bounds, and no gaps or "
          "flagged values occurred in either series. Speed traces are the WLTC Class 1 and Class 3b cycles from the European Commission "
          "reference implementation ⟦jrc_wltp⟧ and the EPA UDDS and HWFET schedules ⟦epa_schedules⟧. Each file was verified against a "
          "SHA-256 checksum, and the computed cycle distances agree with the published values to within 0.004 km. Trip schedules for three "
          "duty profiles are explicitly synthetic and were generated by a deterministic hash function."),
    ("table", "datasets"),
    ("h2", "Vehicle Parameters"),
    ("p", "Table II lists the pilot three-wheeler parameters. Only the stack rating, tank capacity and PV rating come from ⟦sharma2026shbev⟧; "
          "the remaining values are assumptions typical of a loaded electric three-wheeler and are examined in the sensitivity analysis. "
          "A second, illustrative passenger-car parameter set (1,900 kg, 90 kW stack, 5.6 kg tank, 12 kWh battery, 1 kWp PV) is used only "
          "to show how the conclusions scale; it does not represent any production vehicle."),
    ("table", "params"),
    ("h2", "Numerical Scheme"),
    ("p", "Fig. 3 summarises the computational workflow. Each drive cycle is integrated with explicit forward steps of 1 s using the mean "
          "speed and constant acceleration of each interval, which makes the inertial work exactly equal to the change in kinetic energy. "
          "Within a step all powers are constant, so the energy ledger satisfies (1) and the battery and hydrogen balances to floating-point "
          "precision. All reported metrics, including every term of (4), are computed from this ledger."),
    ("fig", "fig2_computational_workflow", "Computational workflow of the simulation engine, from input data to verified and recorded results.", False),
    ("h2", "Multi-Day Duty Simulation"),
    ("p", "For duty cycles the engine steps through observed hourly weather (Fig. 4). Each trip is driven at 1 s using the irradiance and "
          "temperature of the hour in which it starts; between trips the vehicle is parked, its fuel cell is off and PV charges the battery "
          "until SOC reaches its 90% limit, after which further PV is curtailed. At midnight the tank is refilled if it holds less than 30% "
          "of capacity. Hourly values are used as given, without interpolation within the hour."),
    ("fig", "fig9_duty_simulation_flowchart", "Procedure of the multi-day duty simulation using observed hourly weather and a synthetic trip schedule.", False),
    ("h2", "Scenarios"),
    ("p", "Table III defines the eight scenarios. S1 is the reference trip. S2 and S3 compare strategies for the three-wheeler and the car. "
          "S4 is one week of delivery duty in Hyderabad (1–7 April 2024, 60 trips), and S5 simulates every day of 2024 independently from "
          "the same initial state. S6–S8 explore sensitivity."),
    ("table", "scenarios"),
    ("h2", "Optimal-Dispatch Benchmark"),
    ("p", "To judge how far the rule is from optimal, (4) was minimised over each drive cycle by dynamic programming ⟦guzzella2013vps,sundstrom2009dpm⟧. "
          "The state is SOC on a 121-point grid with linear interpolation of the cost-to-go, and the control is the fuel-cell power, chosen "
          "from zero or 21 levels between the minimum on-power and the rating. A soft terminal constraint requires the final SOC to be at "
          "least the initial value, and unmet demand is penalised. The benchmark knows the entire speed trace in advance and ignores the "
          "ramp limit, so it is a reference point rather than an implementable controller. Its optimal command sequence is re-simulated "
          "with the same engine so that all strategies are scored identically."),
    ("h2", "Sensitivity and Uncertainty"),
    ("p", "Three analyses with different interpretations are used. One-at-a-time sensitivity (S7) varies ten parameters across stated "
          "exploration ranges. A Monte Carlo analysis (S8) propagates 500 samples from triangular distributions over the same ranges using "
          "a seeded generator; because these distributions are assumptions, its spread measures sensitivity to the assumptions rather than "
          "empirical uncertainty. Only the weather-year analysis (S5) reflects observed variability, since it uses the measured day-to-day "
          "sequence of 2024 irradiance."),
    ("h2", "Verification and Reproducibility"),
    ("p", "Every run is checked against sixteen identities (seventeen for duty runs), including bus energy conservation, the step residual of "
          "(1), the battery cell-energy balance, consistency of hydrogen with (3), the hydrogen inventory balance, and SOC, power and PV "
          "bounds. Each run is stored with its full configuration, the model version, the checksums of its input data and a SHA-256 hash "
          "of all three, and can be re-executed to confirm that every metric is reproduced (Fig. 5). The engine also passes 59 automated "
          "tests, including closed-form reference cases."),
    ("fig", "fig10_data_reproducibility_pipeline", "Data ingestion, quality control, run recording and reproduction pipeline.", False),

    ("h1", "Results"),
    ("h2", "Solar Resource and PV Generation"),
    ("p", "The observed 2024 irradiation averaged 4.89 kWh/m²/day in Hyderabad and 5.37 kWh/m²/day in Dubai (Fig. 6a). Hyderabad peaks before "
          "the monsoon, reaching 6.23 kWh/m²/day in May, and falls to 3.81 kWh/m²/day in July. Dubai peaks at 6.99 kWh/m²/day in May and "
          "6.90 kWh/m²/day in June and stays above 5.7 kWh/m²/day through September. Fig. 6b shows the simulated daily PV energy over the "
          "year. PV available to the vehicle grows almost linearly with daily irradiation, reaching 6.86 kWh, but the energy actually "
          "used saturates near 4–4.7 kWh on sunny days because the battery fills. The cluster near 1.04 kWh corresponds to days without "
          "trips, on which PV can only raise SOC from 70% to its 90% limit."),
    ("fig", "fig3_solar_resource_pv", "(a) Observed monthly mean daily irradiation in 2024 for Hyderabad and Dubai (NASA POWER). (b) Simulated "
          "daily PV energy available and used by the pilot three-wheeler on each day of 2024 in Hyderabad.", False),
    ("h2", "Trip-Level Behaviour"),
    ("p", "Fig. 7 shows the reference trip (S1). The fuel cell operates only while the speed exceeds 40 km/h, mainly in the medium-speed phase, "
          "where it reaches its 5 kW rating, while the battery covers the low-speed segments and absorbs braking power down to "
          "−2.84 kW. PV contributes a constant 0.74 kW under the fixed irradiance of this scenario. Over the 11.43 km trip the vehicle "
          "consumes 16.46 g of hydrogen, and SOC falls from 70% to 68.9%; correcting for that depletion gives 19.90 g. PV supplies 0.331 kWh, "
          "43.3% of the energy delivered by the onboard sources, and the net bus energy intensity is 56.8 Wh/km. The onboard-to-wheel "
          "efficiency, which relates positive wheel energy to hydrogen, PV and net battery energy, is 49.6%. Demand was met at every step."),
    ("fig", "fig11_trip_timeseries", "Reference trip S1 at 1 s resolution: (a) WLTC Class 1 speed trace and switching threshold, (b) bus power "
          "by source, (c) battery state of charge.", False),
    ("h2", "Hydrogen Inventory over a Duty Week"),
    ("p", "During the duty week (S4) the three-wheeler covers 685.66 km in 60 trips and consumes 1.080 kg of hydrogen, or 0.158 kg/100 km "
          "(Fig. 8a). The tank falls to about 0.16 kg on two occasions and is refilled at midnight on 4 and 7 April, replacing exactly the "
          "hydrogen consumed. Parked PV charging keeps the end-of-hour SOC between 70% and 90% (Fig. 8b), so the recovery band is never triggered, and "
          "the fuel cell runs at a 13.4% capacity factor over the driving time."),
    ("fig", "fig4_hydrogen_inventory", "Duty week S4 (1–7 April 2024, Hyderabad): (a) hydrogen in the tank and hourly consumption, "
          "(b) battery state of charge with operating limits.", False),
    ("h2", "Energy Balance and Conversion Losses"),
    ("p", "Fig. 9 breaks down where the energy goes. On the reference trip, 48.0% of the end uses and losses is positive traction work, "
          "13.9% auxiliaries, 8.5% drivetrain loss and 28.4% fuel-cell heat; battery conversion losses are 1.2%. Over the duty week the "
          "picture changes. The shares of traction (36.8%) and fuel-cell heat (23.9%) shrink because PV curtailment appears and accounts "
          "for 20.7% of the total. Of 38.64 kWh of PV available during the week, only 59.6% is used; 15.62 kWh is discarded because the "
          "5 kWh battery is already full while the vehicle is parked."),
    ("fig", "fig5_energy_balance_losses", "Shares of energy end uses and losses for the reference trip (S1) and the duty week (S4).", False),
    ("h2", "Energy-Management Strategy Comparison"),
    ("p", "Table IV and Fig. 10 compare strategies under the S1 conditions. Raw hydrogen consumption is misleading here because strategies "
          "end with different SOC: the battery-only strategy uses no hydrogen but depletes the battery to 63.2%, whereas load-following "
          "ends at 72.1% after consuming 25.80 g. On the SOC-corrected basis, the paper's rule (19.90 g) is within 1.5% of the DP optimum "
          "(19.61 g) and within 1.3% of load-following (19.64 g), and it uses fewer fuel-cell starts than either (9 versus 21 and 31). "
          "Disconnecting the PV raises the corrected consumption to 40.56 g, about double, which shows that on this short, low-power cycle "
          "the solar contribution matters more than the choice of dispatch rule. The DP optimum achieves its small advantage with 21 starts "
          "because the objective carries no start-up penalty."),
    ("fig", "fig6_strategy_comparison", "Strategy comparison for the reference trip: (a) hydrogen consumed and SOC-corrected hydrogen, "
          "(b) final state of charge relative to the initial 70%.", False),
    ("table", "strategies"),
    ("p", "For the illustrative passenger car on WLTC Class 3b (Table V, Fig. 11), PV supplies only 6.3% of onboard energy, because the "
          "same irradiance must now cover a much larger traction demand. The paper's rule (211.8 g corrected) again lies close to the DP "
          "optimum (210.2 g) and to load-following (212.7 g), while disconnecting the PV raises consumption to 230.5 g, an increase of 8.8%."),
    ("fig", "fig12_car_strategy_comparison", "Hydrogen consumed and SOC-corrected hydrogen per WLTC Class 3b trip for the illustrative "
          "passenger car (all parameters assumed).", False),
    ("table", "car"),
    ("h2", "Sensitivity and Variability"),
    ("p", "Table VI and Fig. 12a rank the parameters by their effect on corrected hydrogen. PV rating has the largest influence (30.12 g at "
          "607.5 Wp to 10.10 g at 1,822.5 Wp), followed by irradiance (34.93 g at 200 W/m² to 15.44 g at 1,000 W/m²) and auxiliary load "
          "(11.89 g at 0 W to 28.19 g at 600 W). Fuel-cell efficiency, mass, drivetrain efficiency and drag have intermediate effects. "
          "Battery capacity has no effect on a single trip, because SOC never approaches its limits within one cycle; its importance "
          "appears only over longer duty, through curtailment. The threshold sweep in Fig. 12b shows that raw hydrogen falls steadily "
          "as v_th rises, reaching zero above the 64.4 km/h maximum of the cycle, whereas corrected hydrogen is nearly flat, with a "
          "shallow minimum of 19.68 g at 35 km/h against 19.90 g at the paper's 40 km/h. The threshold therefore mainly shifts energy "
          "between hydrogen and the battery rather than changing total consumption."),
    ("fig", "fig7_sensitivity", "(a) One-at-a-time sensitivity of SOC-corrected hydrogen per trip over the stated parameter ranges. "
          "(b) Raw and SOC-corrected hydrogen as functions of the switching threshold.", False),
    ("table", "sensitivity"),
    ("p", "The Monte Carlo analysis (Fig. 13b) gives a median corrected consumption of 21.91 g, with 5th and 95th percentiles of 11.27 g "
          "and 33.66 g. The rank correlations agree with the one-at-a-time ranking: PV rating (ρ = −0.53), auxiliary load (ρ = 0.49) and "
          "irradiance (ρ = −0.48) dominate. Because the input distributions are assumed, this spread should be read as sensitivity to "
          "assumptions, not as a confidence interval. Observed weather variability is captured by the year-long simulation (Table VII, "
          "Fig. 13a). On the 314 days with trips, the daily solar share ranges from 15.3% to 47.8% with a median of 42.7%, and the median "
          "day consumes 0.172 kg of hydrogen."),
    ("fig", "fig13_distributions", "(a) Daily solar share over the 314 days of 2024 with scheduled trips (observed weather). (b) Distribution of "
          "SOC-corrected hydrogen per trip from the assumed-parameter Monte Carlo analysis, with 5th, 50th and 95th percentiles.", False),
    ("table", "weatheryear"),

    ("h1", "Verification"),
    ("p", "All 13 checked scenarios passed every hard check, and so did all 366 single-day runs of the weather-year analysis (Table VIII). "
          "The bus energy balance and the battery and hydrogen balances close to within 10⁻⁹ relative error, the expected round-off for "
          "piecewise-constant integration, and no SOC, power or PV bound was violated. No scenario reported here produced unmet demand. "
          "Re-executing stored runs reproduced every metric and input hash, and the same engine produced identical results in a web "
          "browser and in a command-line environment. These checks establish internal consistency and correct implementation of the "
          "stated equations. They are not an experimental validation: no measurements from a physical vehicle of this design were "
          "available for comparison."),
    ("table", "verification"),

    ("h1", "Discussion"),
    ("p", "Three findings stand out. First, the simple speed-threshold rule is close to the DP optimum of the original cost function: within "
          "1.5% for the three-wheeler and 0.8% for the car. The adaptive AI layer envisaged in ⟦sharma2026shbev⟧ can therefore improve "
          "trip-level hydrogen consumption only marginally under these conditions, although it might reduce fuel-cell cycling or respond to "
          "route information, which the present objective does not reward. Second, PV is a significant contributor for a light vehicle and a "
          "minor one for a passenger car: disconnecting it doubles the corrected hydrogen use of the three-wheeler but raises the car's by "
          "8.8%. This agrees with reviews that treat vehicle-integrated PV as supplementary ⟦oluwalana2025solarev⟧, while showing that the "
          "supplement is substantial for low-power urban vehicles. Third, battery capacity determines how much of the solar resource is "
          "actually used. A single-trip analysis suggests that the battery does not matter, yet over a week of duty 40% of the available PV "
          "is curtailed because the 5 kWh battery fills while the vehicle is parked. Sizing the battery, or adding an outlet for surplus PV, "
          "is therefore a more effective lever than refining the switching rule."),
    ("p", "The study has limitations that bound these conclusions. Most vehicle parameters are assumptions rather than measurements of the "
          "retrofit platform. Fuel-cell efficiency is constant, without a polarisation curve, part-load efficiency, warm-up or start-up "
          "losses. The battery is an energy-balance model without voltage, internal resistance or calibrated ageing, so the degradation term "
          "is only a throughput proxy. Thermal management and side-window PV are not modelled. The weather data are gridded satellite and "
          "reanalysis estimates applied to a horizontal array, the drive cycles are flat regulatory traces, and the duty schedules are "
          "synthetic. Emissions are not assessed because the hydrogen production pathway is outside the system boundary."),

    ("h1", "Conclusion"),
    ("p", "A verified, second-resolution simulation of a solar–hydrogen–battery hybrid vehicle with speed-threshold energy management was "
          "developed and evaluated with regulatory drive cycles and observed 2024 irradiance for Hyderabad and Dubai. For a retrofit "
          "three-wheeler, the rule consumes 19.9 g of SOC-corrected hydrogen per WLTC Class 1 trip, within 1.5% of a dynamic-programming "
          "optimum. PV supplies 43% of onboard energy, and removing it doubles hydrogen demand. Over a year of delivery duty the median "
          "daily solar share is 43%, but battery saturation curtails up to 40% of the available PV in a representative week. Future work "
          "should calibrate the model against measurements from the retrofit prototype, add fuel-cell part-load and degradation models, "
          "include start-up costs and route information in the objective, and co-optimise battery size with the energy-management policy."),
]

ACKNOWLEDGMENT = (
    "The authors used an AI assistant (Claude, Anthropic) to implement the simulation software, run the simulations, generate the figures "
    "and tables, verify reference metadata, and draft the text of this manuscript from the verified simulation outputs. The authors "
    "reviewed the content and take full responsibility for it. This disclosure follows the IEEE policy on the use of AI-generated content."
)
