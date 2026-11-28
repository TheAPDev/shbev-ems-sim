# Research evidence package — ICISAS 2026 draft

Source paper: Sharma et al. (2026), doi:10.5281/zenodo.21597354. Engine: `shbev-ems@0.1.0` (`../src/model`).
Conference rule (ICISAS 2026): generative AI must not write, revise or rephrase any part of the article. This package contains **evidence, figures, data, verified references and a formatted draft with placeholders only**; all manuscript prose must be written by the authors.

## Contents
| Path | What |
|---|---|
| `manuscript/ICISAS2026_manuscript_DRAFT.pdf` | Draft PDF in the official IEEE A4 template (7 pages, placeholders highlighted) — **not submission-ready** |
| `manuscript/ICISAS2026_manuscript_DRAFT_with_equations.docx` | Editable Word version (native equations) for the authors to write in |
| `manuscript/latex/manuscript_template.tex` | Equivalent LaTeX skeleton (official IEEEtran.cls/.bst); not compiled here |
| `manuscript/submission_checklist.md` · `title_verification.md` · `ai_use_record.md` | Requirements status, title-vs-implementation check, factual AI-use log |
| `manuscript/official_template/` | Official IEEE templates as downloaded (A4 .docx, LaTeX zip, BST zip) |
| `research_figures/` | Fig. 1–7 (PNG 600 dpi, PDF, SVG), `data/` (plotted values), `captions/` (facts for author-written captions) |
| `simulation_results/` | 18 CSVs: inputs (observed / standard / synthetic, labelled) and simulated outputs |
| `validation/` | test, type-check and build logs; `validation_report.md`; `validation_checks.*`; `consistency_audit.md` |
| `references.bib` · `reference_audit.csv` | 19 verified entries; audit incl. 2 unverifiable URLs (excluded) |
| `methodology_record.md` · `dataset_inventory.md` · `results_inventory.md` · `figure_placement_index.md` | Technical records |
| `reproducibility_manifest.json` | Model/dataset versions, request checksums, scenario configs, seed, output file hashes |

## Regenerate everything (from the repository root)
```bash
npm install
npx vitest run --reporter=verbose > research_artifacts/validation/test_log.txt
node scripts/research-artifacts.mjs                      # simulations → simulation_results/, manifest, validation_checks
cd research_artifacts
pip install -r requirements.txt
python make_figures.py                                    # figures + figure data
python verify_references.py                               # Crossref/DataCite/HTTP → references.bib, reference_audit.csv
python manuscript/build_manuscript.py                     # DOCX draft from the official template
powershell -ExecutionPolicy Bypass -File manuscript/render_pdf.ps1   # native equations + PDF (needs MS Word)
python consistency_audit.py                               # 40 traceability checks
```
`scripts/research-artifacts.mjs` needs `../.env.local` with `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (read-only public data). The engine is deterministic; the Monte Carlo seed is 20261013.
