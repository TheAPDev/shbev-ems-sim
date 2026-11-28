-- Drive cycles are prescribed regulatory speed traces, not field observations.
-- Add a dedicated provenance class and relabel them (no rows deleted).
alter type public.provenance_class add value if not exists 'reference_standard';
