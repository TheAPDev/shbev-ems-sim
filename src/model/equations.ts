export interface EquationDoc {
  ref: string;
  title: string;
  expression: string;
  source: 'paper' | 'standard' | 'extension';
  note: string;
}

/** Every relationship the engine evaluates, tagged by origin. Rendered in the Methods view and stored with the model version. */
export const EQUATIONS: EquationDoc[] = [
  { ref: 'Eq. 1', title: 'Power balance', source: 'paper',
    expression: 'P_load = P_solar + P_fuelcell + P_battery',
    note: 'Paper §VI-A. Implemented on the DC bus with two explicit slack terms: P_unmet (demand no source can meet) and P_rejected (regeneration the battery cannot absorb, dissipated by friction brakes). Residual is checked every step.' },
  { ref: 'Eq. 2', title: 'Battery state of charge', source: 'paper',
    expression: 'SOC(t+1) = SOC(t) + (P_battery · Δt) / C',
    note: 'Paper §VI-B. The paper uses P_battery as a source in Eq. 1 (positive = discharge) but as charging power in Eq. 2. This implementation keeps the Eq. 1 convention: SOC(t+Δt) = SOC(t) − P_bat·Δt/(η_dis·C) when discharging and + |P_bat|·η_ch·Δt/C when charging. With η_ch = η_dis = 1 it reduces exactly to Eq. 2.' },
  { ref: 'Eq. 3', title: 'Hydrogen consumption', source: 'paper',
    expression: 'H = P_FC / (η_FC · LHV)',
    note: 'Paper §VI-C, integrated per step: m_H₂ = Σ P_FC·Δt/(η_FC·LHV), LHV = 119.96 MJ/kg. η_FC is constant in this version (no polarisation or part-load curve).' },
  { ref: 'Eq. 4', title: 'Multi-objective cost', source: 'paper',
    expression: 'J = αE + βH + γC + δD',
    note: 'Paper §VI-D. The paper names E (energy consumption), H (hydrogen), C (operating cost), D (battery degradation) without operational definitions. Here: E = PV used + FC out + battery discharge [kWh]; H = hydrogen [kg]; C = H·p_H₂ + grid cost to restore net battery depletion [USD]; D = equivalent full cycles. Weights are user inputs.' },
  { ref: 'Rule', title: 'Speed-based switching', source: 'paper',
    expression: 'v < v_th → PV + battery;  v ≥ v_th → fuel cell (+ battery for transients)',
    note: 'Paper §VII-B, v_th = 40 km/h baseline. The paper\'s adaptive threshold, DRL and MPC layers are not specified and are not implemented; the threshold is a user parameter. Fuel-cell output follows net load within [P_min, P_rated] with a ramp-up limit; surplus charges the battery.' },
  { ref: 'Ext. 1', title: 'Road load', source: 'standard',
    expression: 'P_wheel = v·(m·a + m·g·C_rr·cosθ + ½·ρ·C_d·A·v² + m·g·sinθ)',
    note: 'Standard longitudinal vehicle model (e.g. Guzzella & Sciarretta). Converts the drive cycle into P_load: P_load = P_wheel/η_dt + P_aux (traction), P_wheel·η_regen + P_aux (braking). Rotational inertia and wheel slip are neglected.' },
  { ref: 'Ext. 2', title: 'PV generation with cell temperature', source: 'standard',
    expression: 'P_pv = P_rated · G/1000 · PR · (1 + γ(T_c − 25)),   T_c = T_amb + (NOCT − 20)·G/800',
    note: 'Widely used NOCT model. The paper describes MPPT-conditioned rooftop PV and transparent PV windows but gives no generation equation; side-window PV is not modelled separately (fold it into P_rated).' },
  { ref: 'Ext. 3', title: 'Recovery fail-safe', source: 'extension',
    expression: 'SOC < SOC_low → FC on (+ P_recovery) until SOC ≥ SOC_high',
    note: 'The paper mentions a rule-based fail-safe (§VII-C) but not its logic. Hysteresis band chosen by the implementers and configurable.' },
  { ref: 'Ext. 4', title: 'Ramp-limit override', source: 'extension',
    expression: 'if P_unmet > 0: P_FC ← min(P_rated, P_FC + P_unmet)',
    note: 'If the battery cannot cover a transient, the rule-based EMS lets the stack exceed its ramp limit rather than drop the load. Counted as ramp_override_s.' },
  { ref: 'Ext. 5', title: 'Dynamic-programming benchmark', source: 'extension',
    expression: 'V_k(s) = min_u [ αE_k + βH_k + γC_k + δD_k + λ_u·Unmet_k + V_{k+1}(s′) ]',
    note: 'Experimental. Offline optimum of the paper\'s J for a known cycle, SOC-grid DP with linear interpolation, soft charge-sustaining terminal constraint. Ignores the FC ramp limit; non-causal.' },
  { ref: 'Ext. 6', title: 'Day-ahead GHI forecast', source: 'extension',
    expression: 'Ĝ(t) = β₀ + Σ βⱼ·zⱼ(t),  z from information ≤ t − 24 h;  ridge penalty λ‖β‖²',
    note: 'Experimental. Evaluated on a chronologically held-out test period against persistence and 7-day climatology baselines.' },
];
