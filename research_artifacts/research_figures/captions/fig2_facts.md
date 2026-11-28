# Fig. 2 — facts for the author-written caption
- Computational workflow of the implemented engine (src/model): inputs → road load (Eq. 5) → PV model (Eq. 6) → EMS rule → allocation with Eq. 1–3 and limits → energy ledger and 48 metrics incl. Eq. 4 → 16 verification checks → run record (config, model/data versions, SHA-256 input hash).
- Loop: each 1 s driving step (trip) or parked interval (duty, hourly weather).
- Data: data/fig2_computational_workflow_data.csv.
