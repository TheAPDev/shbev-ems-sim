-- Audit metadata for every run, and a server-side aggregate for the solar-resource overview.
-- Additive only: new nullable/defaulted columns; no data is rewritten.

alter table public.simulation_runs
  add column if not exists time_resolution   text,
  add column if not exists horizon_s         double precision check (horizon_s is null or horizon_s >= 0),
  add column if not exists random_seed       bigint,
  add column if not exists dataset_versions  jsonb not null default '{}'::jsonb,
  add column if not exists assumptions       jsonb not null default '[]'::jsonb,
  add column if not exists validation_status text check (validation_status is null or validation_status in ('pass', 'warn', 'fail')),
  add column if not exists validation        jsonb,
  add column if not exists ledger            jsonb check (ledger is null or pg_column_size(ledger) < 16384);

alter type public.run_kind add value if not exists 'sensitivity';
alter type public.run_kind add value if not exists 'monte_carlo';
alter type public.run_kind add value if not exists 'weather_year';

create index if not exists simulation_runs_status_idx on public.simulation_runs (owner_id, status);

-- Validation, ledger and status may be written while the run is 'running'; configuration and
-- audit inputs remain immutable (extends the existing guard).
create or replace function private.guard_run_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status <> 'running' then
    raise exception 'run % is already %', old.id, old.status;
  end if;
  if new.config is distinct from old.config or new.input_hash is distinct from old.input_hash
     or new.model_version_id is distinct from old.model_version_id or new.kind is distinct from old.kind
     or new.owner_id is distinct from old.owner_id or new.started_at is distinct from old.started_at
     or new.time_resolution is distinct from old.time_resolution or new.horizon_s is distinct from old.horizon_s
     or new.random_seed is distinct from old.random_seed or new.dataset_versions is distinct from old.dataset_versions then
    raise exception 'run configuration is immutable';
  end if;
  return new;
end $$;

-- Monthly solar-resource summary computed in the database (12 rows instead of 8,784).
create or replace function public.weather_monthly(p_dataset text)
returns table (month int, days int, mean_daily_kwh_m2 double precision, mean_temp_c double precision,
               max_ghi_wm2 real, max_temp_c real, missing_hours int)
language sql stable security invoker set search_path = '' as $$
  select extract(month from w.ts_local)::int,
         count(distinct w.ts_local::date)::int,
         (sum(w.ghi_wm2) / 1000.0 / count(distinct w.ts_local::date))::double precision,
         avg(w.temp_c)::double precision,
         max(w.ghi_wm2), max(w.temp_c),
         count(*) filter (where w.qc_flags <> 0)::int
  from public.weather_observations w
  where w.dataset_id = p_dataset
  group by 1 order by 1;
$$;
grant execute on function public.weather_monthly(text) to anon, authenticated;
