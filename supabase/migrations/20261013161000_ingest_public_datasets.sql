-- Ingest public datasets directly from their publishers (repeatable, idempotent).
-- Drive cycles are verified against the SHA-256 of the files archived in data/raw/.

create or replace function private.ingest_drive_cycle(
  p_id text, p_url text, p_format text, p_expected_sha256 text
) returns integer
language plpgsql set search_path = '' as $$
declare
  body text;
  got  text;
  n    integer;
begin
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT', '120');
  select content into body from extensions.http_get(p_url);
  got := encode(extensions.digest(convert_to(body, 'UTF8'), 'sha256'), 'hex');
  if got <> p_expected_sha256 then
    raise exception 'checksum mismatch for %: expected %, got %', p_id, p_expected_sha256, got;
  end if;

  if p_format = 'wltc' then
    insert into public.drive_cycle_points (dataset_id, t_s, speed_kmh)
    select p_id, (ord - 1)::int, tok::real
    from regexp_split_to_table(btrim(body, E' \t\r\n'), '\s+') with ordinality as s(tok, ord)
    on conflict do nothing;
  elsif p_format = 'epa_mph' then
    insert into public.drive_cycle_points (dataset_id, t_s, speed_kmh)
    select p_id, split_part(l, E'\t', 1)::int, round((split_part(l, E'\t', 2)::numeric * 1.609344), 4)::real
    from regexp_split_to_table(body, E'\r?\n') with ordinality as s(l, ord)
    where ord > 2 and l ~ '^\d+\t'
    on conflict do nothing;
  else
    raise exception 'unknown format %', p_format;
  end if;

  select count(*) into n from public.drive_cycle_points where dataset_id = p_id;
  return n;
end $$;

create or replace function private.ingest_nasa_power_hourly(
  p_id text, p_lat double precision, p_lon double precision, p_start text, p_end text
) returns integer
language plpgsql set search_path = '' as $$
declare
  url  text;
  body jsonb;
  n    integer;
begin
  url := format(
    'https://power.larc.nasa.gov/api/temporal/hourly/point?parameters=ALLSKY_SFC_SW_DWN,T2M,WS10M'
    '&community=RE&longitude=%s&latitude=%s&start=%s&end=%s&format=JSON&time-standard=LST',
    p_lon, p_lat, p_start, p_end);
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT', '180');
  select content::jsonb into body from extensions.http_get(url);
  if body -> 'properties' -> 'parameter' is null then
    raise exception 'NASA POWER returned no parameter block for %: %', p_id, left(body::text, 500);
  end if;

  with g as (
    select k, nullif(v::real, -999) as ghi
    from jsonb_each_text(body -> 'properties' -> 'parameter' -> 'ALLSKY_SFC_SW_DWN') as e(k, v)
  ), t as (
    select k, nullif(v::real, -999) as temp
    from jsonb_each_text(body -> 'properties' -> 'parameter' -> 'T2M') as e(k, v)
  ), w as (
    select k, nullif(v::real, -999) as wind
    from jsonb_each_text(body -> 'properties' -> 'parameter' -> 'WS10M') as e(k, v)
  ), j as (
    select to_timestamp(g.k, 'YYYYMMDDHH24')::timestamp as ts,
           -- physical-bounds QC: values outside bounds become NULL and are flagged (bit 8)
           case when g.ghi between 0 and 1400 then g.ghi end as ghi,
           case when t.temp between -60 and 60 then t.temp end as temp,
           case when w.wind between 0 and 75 then w.wind end as wind,
           (case when g.ghi is null then 1 else 0 end
            | case when t.temp is null then 2 else 0 end
            | case when w.wind is null then 4 else 0 end
            | case when (g.ghi is not null and g.ghi not between 0 and 1400)
                     or (t.temp is not null and t.temp not between -60 and 60)
                     or (w.wind is not null and w.wind not between 0 and 75) then 8 else 0 end)::smallint as qc
    from g left join t using (k) left join w using (k)
  )
  insert into public.weather_observations (dataset_id, ts_local, ghi_wm2, temp_c, wind_ms, qc_flags)
  select p_id, ts, ghi, temp, wind, qc from j
  on conflict do nothing;

  update public.datasets
     set metadata = metadata || jsonb_build_object(
           'api_header', body -> 'header',
           'api_parameters', body -> 'parameters',
           'request_url', url,
           'response_sha256', encode(extensions.digest(convert_to(body::text, 'UTF8'), 'sha256'), 'hex'),
           'elevation_m', body -> 'geometry' -> 'coordinates' -> 2)
   where id = p_id;

  select count(*) into n from public.weather_observations where dataset_id = p_id;
  return n;
end $$;

-- ---------------------------------------------------------------- dataset metadata
insert into public.datasets (id, kind, name, description, provenance, publisher, source_url, license,
  retrieved_on, source_sha256, spatial_coverage, temporal_coverage, time_resolution, units, preprocessing, metadata)
values
 ('wltc_class1', 'drive_cycle', 'WLTC Class 1',
  'Worldwide harmonized Light vehicles Test Cycle for low-power vehicles (PMR ≤ 22 W/kg): Low–Medium–Low phases.',
  'observed', 'European Commission JRC — wltp reference implementation (values from UNECE GTR No. 15)',
  'https://raw.githubusercontent.com/JRCSTU/wltp/18650f372044371ed994a161a93473a75e76d2a9/wltp/cycles/V_class1.txt',
  'EUPL-1.1 (repository); regulation text UNECE GTR No. 15', '2026-10-13',
  'f8db1c3b74937d6ca18bcf9b3d8d59806819f6a95d93428928f0fab056b6fd06',
  'Regulatory test cycle (not location-specific)', '1611 s', '1 s', '{"speed_kmh":"km/h","t_s":"s"}',
  'Whitespace-separated speeds parsed in file order; t_s = index. No resampling or smoothing.',
  '{"reference_distance_km": 11.428, "note": "Prescribed target speed trace — a regulatory standard, not a field measurement."}'),
 ('wltc_class3b', 'drive_cycle', 'WLTC Class 3b',
  'Worldwide harmonized Light vehicles Test Cycle for passenger cars (PMR > 34 W/kg, v_max ≥ 120 km/h).',
  'observed', 'European Commission JRC — wltp reference implementation (values from UNECE GTR No. 15)',
  'https://raw.githubusercontent.com/JRCSTU/wltp/18650f372044371ed994a161a93473a75e76d2a9/wltp/cycles/V_class3b.txt',
  'EUPL-1.1 (repository); regulation text UNECE GTR No. 15', '2026-10-13',
  '3df48abd608c5b01abf5c0d8c64a4e5c030f164b3bd98d4073361b46eb6fef67',
  'Regulatory test cycle (not location-specific)', '1800 s', '1 s', '{"speed_kmh":"km/h","t_s":"s"}',
  'Whitespace-separated speeds parsed in file order; t_s = index. No resampling or smoothing.',
  '{"reference_distance_km": 23.266, "note": "Prescribed target speed trace — a regulatory standard, not a field measurement."}'),
 ('epa_udds', 'drive_cycle', 'EPA UDDS (urban)',
  'Urban Dynamometer Driving Schedule (FTP-72 city cycle).',
  'observed', 'U.S. Environmental Protection Agency',
  'https://www.epa.gov/sites/default/files/2015-10/uddscol.txt',
  'U.S. Government work (public domain)', '2026-10-13',
  'cc9f3edf2f0626976a6552d9f5c88867e1805ed3f321df9ec943a3e0353687b6',
  'Regulatory test cycle (not location-specific)', '1369 s', '1 s', '{"speed_kmh":"km/h","t_s":"s"}',
  'Two header lines skipped; mph × 1.609344 → km/h, rounded to 4 dp.',
  '{"reference_distance_km": 11.99, "note": "Prescribed target speed trace — a regulatory standard, not a field measurement."}'),
 ('epa_hwfet', 'drive_cycle', 'EPA HWFET (highway)',
  'Highway Fuel Economy Test driving schedule.',
  'observed', 'U.S. Environmental Protection Agency',
  'https://www.epa.gov/sites/default/files/2015-10/hwycol.txt',
  'U.S. Government work (public domain)', '2026-10-13',
  'e48e278a40312dfe84d31b5f448b601e7046c72487a6a20d3db1d4f85fb3e10a',
  'Regulatory test cycle (not location-specific)', '765 s', '1 s', '{"speed_kmh":"km/h","t_s":"s"}',
  'Two header lines skipped; mph × 1.609344 → km/h, rounded to 4 dp.',
  '{"reference_distance_km": 16.51, "note": "Prescribed target speed trace — a regulatory standard, not a field measurement."}'),
 ('nasa_power_hyderabad_2024', 'weather', 'NASA POWER hourly — Hyderabad, 2024',
  'Hourly all-sky surface shortwave downward irradiance (GHI), 2 m air temperature and 10 m wind speed for Hyderabad, Telangana (authors'' institution region).',
  'observed_derived', 'NASA Langley Research Center — POWER Project (sources: CERES SYN1deg satellite, MERRA-2 reanalysis)',
  'https://power.larc.nasa.gov/api/temporal/hourly/point',
  'NASA POWER data are freely available; cite the POWER Project (see power.larc.nasa.gov/docs/referencing)', '2026-10-13', null,
  'Point 17.3850° N, 78.4867° E (native grid cell ~0.5°×0.625° MERRA-2 / 1° CERES)', '2024-01-01 to 2024-12-31 (LST)', '1 h',
  '{"ghi_wm2":"W/m² (hourly mean; API unit Wh/m² per hour)","temp_c":"°C","wind_ms":"m/s"}',
  'API values keyed YYYYMMDDHH in local solar time, hour-beginning. Fill value −999 → NULL with qc bit (1 GHI, 2 T, 4 wind). Values outside physical bounds → NULL with qc bit 8. No gap filling or interpolation.',
  '{"latitude": 17.385, "longitude": 78.4867, "caveat": "Satellite- and reanalysis-derived gridded estimates, not ground-station measurements."}'),
 ('nasa_power_dubai_2024', 'weather', 'NASA POWER hourly — Dubai, 2024',
  'Hourly all-sky surface shortwave downward irradiance (GHI), 2 m air temperature and 10 m wind speed for Dubai (BITS Pilani Dubai Campus region).',
  'observed_derived', 'NASA Langley Research Center — POWER Project (sources: CERES SYN1deg satellite, MERRA-2 reanalysis)',
  'https://power.larc.nasa.gov/api/temporal/hourly/point',
  'NASA POWER data are freely available; cite the POWER Project (see power.larc.nasa.gov/docs/referencing)', '2026-10-13', null,
  'Point 25.1310° N, 55.4200° E (native grid cell ~0.5°×0.625° MERRA-2 / 1° CERES)', '2024-01-01 to 2024-12-31 (LST)', '1 h',
  '{"ghi_wm2":"W/m² (hourly mean; API unit Wh/m² per hour)","temp_c":"°C","wind_ms":"m/s"}',
  'API values keyed YYYYMMDDHH in local solar time, hour-beginning. Fill value −999 → NULL with qc bit (1 GHI, 2 T, 4 wind). Values outside physical bounds → NULL with qc bit 8. No gap filling or interpolation.',
  '{"latitude": 25.131, "longitude": 55.42, "caveat": "Satellite- and reanalysis-derived gridded estimates, not ground-station measurements."}')
on conflict (id) do nothing;

-- ---------------------------------------------------------------- run ingestion
select private.ingest_drive_cycle('wltc_class1',
  'https://raw.githubusercontent.com/JRCSTU/wltp/18650f372044371ed994a161a93473a75e76d2a9/wltp/cycles/V_class1.txt',
  'wltc', 'f8db1c3b74937d6ca18bcf9b3d8d59806819f6a95d93428928f0fab056b6fd06');
select private.ingest_drive_cycle('wltc_class3b',
  'https://raw.githubusercontent.com/JRCSTU/wltp/18650f372044371ed994a161a93473a75e76d2a9/wltp/cycles/V_class3b.txt',
  'wltc', '3df48abd608c5b01abf5c0d8c64a4e5c030f164b3bd98d4073361b46eb6fef67');
select private.ingest_drive_cycle('epa_udds', 'https://www.epa.gov/sites/default/files/2015-10/uddscol.txt',
  'epa_mph', 'cc9f3edf2f0626976a6552d9f5c88867e1805ed3f321df9ec943a3e0353687b6');
select private.ingest_drive_cycle('epa_hwfet', 'https://www.epa.gov/sites/default/files/2015-10/hwycol.txt',
  'epa_mph', 'e48e278a40312dfe84d31b5f448b601e7046c72487a6a20d3db1d4f85fb3e10a');
select private.ingest_nasa_power_hourly('nasa_power_hyderabad_2024', 17.3850, 78.4867, '20240101', '20241231');
select private.ingest_nasa_power_hourly('nasa_power_dubai_2024', 25.1310, 55.4200, '20240101', '20241231');
