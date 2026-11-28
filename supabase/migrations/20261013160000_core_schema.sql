-- Core schema for the SHBEV energy-management simulation platform.
-- Idempotent: safe to re-run. Never drops tables or data.

create extension if not exists http with schema extensions;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ---------------------------------------------------------------- enums
do $$ begin
  create type public.provenance_class as enum
    ('observed', 'observed_derived', 'synthetic', 'derived', 'simulated');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.dataset_kind as enum ('drive_cycle', 'weather', 'schedule');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.run_status as enum ('running', 'succeeded', 'failed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.run_kind as enum ('trip', 'duty', 'dp_benchmark', 'sweep', 'forecast');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------- model versions
create table if not exists public.model_versions (
  id           text primary key,                       -- e.g. 'shbev-ems@0.2.0'
  name         text not null,
  version      text not null check (version ~ '^\d+\.\d+\.\d+$'),
  description  text not null,
  equations    jsonb not null default '[]'::jsonb,       -- [{ref, latex, source}]
  created_at   timestamptz not null default now(),
  unique (name, version)
);

-- ---------------------------------------------------------------- datasets & provenance
create table if not exists public.datasets (
  id                 text primary key check (id ~ '^[a-z0-9_]{3,64}$'),
  kind               public.dataset_kind not null,
  name               text not null,
  description        text not null,
  provenance         public.provenance_class not null,
  publisher          text not null,
  source_url         text,
  license            text,
  retrieved_on       date,
  source_sha256      text check (source_sha256 is null or source_sha256 ~ '^[0-9a-f]{64}$'),
  spatial_coverage   text,
  temporal_coverage  text,
  time_resolution    text not null,
  units              jsonb not null default '{}'::jsonb,
  preprocessing      text not null,
  metadata           jsonb not null default '{}'::jsonb,
  created_at         timestamptz not null default now()
);

create table if not exists public.drive_cycle_points (
  dataset_id  text not null references public.datasets(id) on delete restrict,
  t_s         integer not null check (t_s >= 0),
  speed_kmh   real not null check (speed_kmh >= 0 and speed_kmh <= 200),
  primary key (dataset_id, t_s)
);

create table if not exists public.weather_observations (
  dataset_id  text not null references public.datasets(id) on delete restrict,
  ts_local    timestamp not null,                     -- local solar time, hour-beginning
  ghi_wm2     real check (ghi_wm2 is null or (ghi_wm2 >= 0 and ghi_wm2 <= 1400)),
  temp_c      real check (temp_c is null or (temp_c >= -60 and temp_c <= 60)),
  wind_ms     real check (wind_ms is null or (wind_ms >= 0 and wind_ms <= 75)),
  qc_flags    smallint not null default 0,            -- bit 1: ghi missing, 2: temp missing, 4: wind missing
  primary key (dataset_id, ts_local)
);

-- Synthetic duty schedules (explicitly synthetic; generator is deterministic, see migration 3).
create table if not exists public.trip_schedule (
  dataset_id     text not null references public.datasets(id) on delete restrict,
  trip_date      date not null,
  trip_seq       smallint not null check (trip_seq >= 0),
  start_local    time not null,
  cycle_id       text not null references public.datasets(id) on delete restrict,
  primary key (dataset_id, trip_date, trip_seq)
);
create index if not exists trip_schedule_cycle_idx on public.trip_schedule (cycle_id);

-- ---------------------------------------------------------------- parameters & presets
create table if not exists public.parameter_definitions (
  path         text primary key check (path ~ '^[a-zA-Z]+\.[a-zA-Z0-9]+$'),
  section      text not null,
  label        text not null,
  unit         text not null,
  min_value    double precision not null,
  max_value    double precision not null,
  description  text not null,
  check (min_value <= max_value)
);

create table if not exists public.vehicle_presets (
  id                 text primary key check (id ~ '^[a-z0-9_]{3,64}$'),
  name               text not null,
  summary            text not null,
  default_cycle_id   text references public.datasets(id) on delete restrict,
  inputs             jsonb not null,
  provenance         jsonb not null default '{}'::jsonb,
  assumption_note    text not null,
  created_at         timestamptz not null default now()
);
create index if not exists vehicle_presets_cycle_idx on public.vehicle_presets (default_cycle_id);

create table if not exists public.metric_definitions (
  key          text primary key check (key ~ '^[a-zA-Z0-9_]+$'),
  label        text not null,
  unit         text not null,
  formula      text not null,
  boundary     text not null,
  description  text not null
);

-- ---------------------------------------------------------------- scenarios & runs
create table if not exists public.scenarios (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 120),
  description  text check (description is null or char_length(description) <= 2000),
  kind         public.run_kind not null,
  preset_id    text references public.vehicle_presets(id) on delete set null,
  config       jsonb not null check (pg_column_size(config) < 65536),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists scenarios_owner_idx on public.scenarios (owner_id, created_at desc);
create index if not exists scenarios_preset_idx on public.scenarios (preset_id);

create table if not exists public.simulation_runs (
  id                uuid primary key default gen_random_uuid(),
  owner_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  scenario_id       uuid references public.scenarios(id) on delete set null,
  model_version_id  text not null references public.model_versions(id) on delete restrict,
  kind              public.run_kind not null,
  status            public.run_status not null default 'running',
  label             text check (label is null or char_length(label) <= 200),
  config            jsonb not null check (pg_column_size(config) < 65536),
  input_hash        text not null check (input_hash ~ '^[0-9a-f]{64}$'),
  dataset_ids       text[] not null default '{}',
  engine            text not null default 'browser-worker',
  error             text check (error is null or char_length(error) <= 4000),
  started_at        timestamptz not null default now(),
  finished_at       timestamptz,
  created_at        timestamptz not null default now(),
  check ((status = 'running') = (finished_at is null))
);
create index if not exists simulation_runs_owner_idx on public.simulation_runs (owner_id, created_at desc);
create index if not exists simulation_runs_scenario_idx on public.simulation_runs (scenario_id);
create index if not exists simulation_runs_model_idx on public.simulation_runs (model_version_id);
create index if not exists simulation_runs_hash_idx on public.simulation_runs (input_hash);

create table if not exists public.run_metrics (
  run_id      uuid not null references public.simulation_runs(id) on delete cascade,
  metric_key  text not null references public.metric_definitions(key) on delete restrict,
  value       double precision,                         -- null = not applicable / undefined
  primary key (run_id, metric_key)
);
create index if not exists run_metrics_metric_idx on public.run_metrics (metric_key);

-- One row per run: column-oriented arrays. Runs are deterministic, so this is a cache
-- for audit/plotting, not the source of truth — the config + model version is.
create table if not exists public.run_series (
  run_id      uuid primary key references public.simulation_runs(id) on delete cascade,
  resolution  text not null check (resolution in ('1s', '1h', 'step')),
  n_points    integer not null check (n_points >= 0 and n_points <= 200000),
  columns     jsonb not null check (pg_column_size(columns) < 4000000)
);

-- ---------------------------------------------------------------- updated_at trigger
create or replace function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

drop trigger if exists scenarios_touch on public.scenarios;
create trigger scenarios_touch before update on public.scenarios
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------- RLS
alter table public.model_versions        enable row level security;
alter table public.datasets              enable row level security;
alter table public.drive_cycle_points    enable row level security;
alter table public.weather_observations  enable row level security;
alter table public.trip_schedule         enable row level security;
alter table public.parameter_definitions enable row level security;
alter table public.vehicle_presets       enable row level security;
alter table public.metric_definitions    enable row level security;
alter table public.scenarios             enable row level security;
alter table public.simulation_runs       enable row level security;
alter table public.run_metrics           enable row level security;
alter table public.run_series            enable row level security;

-- Reference data: world-readable, written only by migrations (no write policies).
do $$
declare t text;
begin
  foreach t in array array['model_versions','datasets','drive_cycle_points','weather_observations',
                           'trip_schedule','parameter_definitions','vehicle_presets','metric_definitions']
  loop
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to anon, authenticated using (true)', t || '_read', t);
  end loop;
end $$;

-- Scenarios and runs: owner-scoped (anonymous Supabase sessions count as owners).
drop policy if exists scenarios_owner_all on public.scenarios;
create policy scenarios_owner_all on public.scenarios for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

drop policy if exists runs_owner_select on public.simulation_runs;
create policy runs_owner_select on public.simulation_runs for select to authenticated
  using (owner_id = (select auth.uid()));
drop policy if exists runs_owner_insert on public.simulation_runs;
create policy runs_owner_insert on public.simulation_runs for insert to authenticated
  with check (owner_id = (select auth.uid()) and status = 'running');
drop policy if exists runs_owner_update on public.simulation_runs;
create policy runs_owner_update on public.simulation_runs for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
drop policy if exists runs_owner_delete on public.simulation_runs;
create policy runs_owner_delete on public.simulation_runs for delete to authenticated
  using (owner_id = (select auth.uid()));

drop policy if exists run_metrics_owner on public.run_metrics;
create policy run_metrics_owner on public.run_metrics for all to authenticated
  using (exists (select 1 from public.simulation_runs r where r.id = run_id and r.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.simulation_runs r where r.id = run_id and r.owner_id = (select auth.uid())));

drop policy if exists run_series_owner on public.run_series;
create policy run_series_owner on public.run_series for all to authenticated
  using (exists (select 1 from public.simulation_runs r where r.id = run_id and r.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.simulation_runs r where r.id = run_id and r.owner_id = (select auth.uid())));

-- Run config is immutable once written; only status/finish fields may change, and only from 'running'.
create or replace function private.guard_run_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status <> 'running' then
    raise exception 'run % is already %', old.id, old.status;
  end if;
  if new.config is distinct from old.config or new.input_hash is distinct from old.input_hash
     or new.model_version_id is distinct from old.model_version_id or new.kind is distinct from old.kind
     or new.owner_id is distinct from old.owner_id or new.started_at is distinct from old.started_at then
    raise exception 'run configuration is immutable';
  end if;
  return new;
end $$;
drop trigger if exists simulation_runs_guard on public.simulation_runs;
create trigger simulation_runs_guard before update on public.simulation_runs
  for each row execute function private.guard_run_update();

-- ---------------------------------------------------------------- read RPC
-- Returns a weather window as parallel arrays (one round-trip, server-side filtered).
create or replace function public.weather_window(p_dataset text, p_from timestamp, p_to timestamp)
returns table (ts_local timestamp[], ghi_wm2 real[], temp_c real[], wind_ms real[], qc_flags smallint[])
language sql stable security invoker set search_path = '' as $$
  select array_agg(w.ts_local order by w.ts_local),
         array_agg(w.ghi_wm2  order by w.ts_local),
         array_agg(w.temp_c   order by w.ts_local),
         array_agg(w.wind_ms  order by w.ts_local),
         array_agg(w.qc_flags order by w.ts_local)
  from public.weather_observations w
  where w.dataset_id = p_dataset and w.ts_local >= p_from and w.ts_local < p_to
    and p_to - p_from <= interval '367 days';
$$;
grant execute on function public.weather_window(text, timestamp, timestamp) to anon, authenticated;
