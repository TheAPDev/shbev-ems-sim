-- Clarify that SOC-corrected hydrogen can be negative (net credit from PV charging).
update public.metric_definitions
   set description = 'Hydrogen equivalent of the net battery energy change (ΔE_cell = (SOC₀ − SOC_end)·C), so strategies that deplete or bank charge are compared fairly. Can be negative when PV banks more energy in the battery than the hydrogen consumed (a net credit).'
 where key = 'h2_soc_corrected_kg';
