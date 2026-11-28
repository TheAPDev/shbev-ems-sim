-- Separate migration: a new enum value cannot be used in the transaction that adds it.
update public.datasets set provenance = 'reference_standard'
 where kind = 'drive_cycle' and provenance = 'observed';
