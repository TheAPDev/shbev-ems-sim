# Factual record of AI-assisted work (input for the authors' own AI-use declaration)

ICISAS 2026 requires authors to **declare AI use** and permits AI only for "grammar correction, formatting, or reference management".
This is a factual log of what an AI coding assistant (Claude, Anthropic) did in this project, so the authors can write an accurate declaration themselves. It is not the declaration.

## Software and analysis (not manuscript text)
- Implemented the simulation software (TypeScript engine, web application, Supabase schema/migrations) from the equations and parameters in the authors' original paper (doi:10.5281/zenodo.21597354), plus documented engineering extensions.
- Wrote and ran automated tests; ran the simulations; exported CSV results.
- Wrote plotting code that generated Figures 1–7 from the simulation CSVs (Python/matplotlib).
- Retrieved public datasets (NASA POWER, EPA, UNECE/JRC drive cycles) and generated the explicitly synthetic trip schedules.

## Formatting and reference management (permitted categories)
- Downloaded the official IEEE A4 Word template and the LaTeX template from the IEEE templates page linked by ICISAS.
- Placed title, author block (copied verbatim from the original paper), section headings, equations, figures, numeric tables and placeholders into the template; rendered the PDF.
- Verified reference metadata via Crossref/DataCite/HTTP and formatted reference entries in IEEE style.

## NOT done (by design, to comply with the policy)
- No abstract, introduction, literature review, contribution statements, results interpretation, discussion, conclusion, figure captions or table titles were written. All are marked "[AUTHOR-WRITTEN TEXT REQUIRED …]".
- The title was not rephrased (see `title_verification.md`).

The authors remain responsible for the intellectual content and must decide how to describe the software/analysis assistance above in their declaration, consulting the IEEE AI policy linked from the ICISAS guidelines (https://www.ieee.org/publications/rights/plagiarism/plagiarism.html).
