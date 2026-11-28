-- Metric definitions for the experimental forecasting module.
-- (Also present in the regenerated 20261013163000_reference_data.sql; both are idempotent upserts.)
insert into public.metric_definitions (key, label, unit, formula, boundary, description) values
  ('fcst_rmse_model', 'Forecast RMSE — ridge model', 'W/m²', '√mean((Ĝ − G)²), daylight test hours', 'Day-ahead GHI forecast', 'Held-out chronological test period.'),
  ('fcst_rmse_persistence', 'Forecast RMSE — persistence', 'W/m²', 'Ĝ(t) = G(t − 24 h)', 'Day-ahead GHI forecast', 'Naive baseline.'),
  ('fcst_rmse_climatology', 'Forecast RMSE — 7-day climatology', 'W/m²', 'Ĝ(t) = mean G(t − 24d), d = 1…7', 'Day-ahead GHI forecast', 'Naive baseline.'),
  ('fcst_mae_model', 'Forecast MAE — ridge model', 'W/m²', 'mean|Ĝ − G|, daylight test hours', 'Day-ahead GHI forecast', ''),
  ('fcst_skill_persistence_pct', 'Skill vs persistence', '%', '100·(1 − RMSE_model / RMSE_persistence)', 'Day-ahead GHI forecast', 'Positive means the model beats persistence on the test period.')
on conflict (key) do update set label = excluded.label, unit = excluded.unit, formula = excluded.formula,
  boundary = excluded.boundary, description = excluded.description;
