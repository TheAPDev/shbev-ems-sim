# Fig. 10 (draft Fig. 5) — data and reproducibility pipeline: facts for the author-written caption
- Sources: NASA POWER hourly API (observed, satellite/reanalysis); UNECE GTR 15 via EC JRC and US EPA drive cycles (regulatory standards); deterministic md5 schedule generator (synthetic).
- Ingestion in SQL migrations: SHA-256 verification of cycle files, fill value −999 → NULL + QC flag, physical-bound checks, no gap filling. Stored in PostgreSQL (Supabase, row-level security): 29,664 records.
- Engine shbev-ems@0.1.0 (deterministic TypeScript, browser worker or Node). Each run stores configuration, model version, dataset SHA-256 and an input hash; 16–17 verification checks; reproduction re-executes the configuration and compares the hash and every metric (≤ 1e-9 relative).
