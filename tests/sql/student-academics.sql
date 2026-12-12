-- Run after tests/sql/auth-fixture.sql and all migrations.
do $$
declare
  key_a text := repeat('5', 64);
  key_b text := repeat('6', 64);
  web_a text := repeat('e', 64);
  web_b text := repeat('f', 64);
  owner_a uuid; owner_b uuid; lease_a uuid;
  attendance jsonb := '{"term":"2026/2027 Ganjil","courses":[{"title":"Kelas UJI","unexcused":40,"excused":0,"sick":0}]}';
  krs jsonb := '{"term":"2026/2027 Ganjil","print_starts_on":"2026-08-10","print_ends_on":"2026-09-14"}';
  empty_attendance jsonb := '{"term":"2026/2027 Genap","courses":[]}';
  grades jsonb := '{"official_ipk":null,"terms":[{"term":"2025/2026 Genap","official_ips":null,"courses":[{"code":"MK01","title":"Kelas UJI","credits":3,"letter":"B+","points":null}]}]}';
  saved jsonb;
begin
  if has_schema_privilege('authenticated', 'birus_private', 'USAGE')
    or has_function_privilege('authenticated', 'public.birus_save_academics(uuid,uuid,jsonb,jsonb,jsonb)', 'EXECUTE') then
    raise exception 'Academic data is exposed to browser roles';
  end if;

  set local role service_role;
  owner_a := public.birus_campus_owner(key_a);
  owner_b := public.birus_campus_owner(key_b);
  if not public.birus_open_web_session(owner_a, key_a, web_a, 'sealed-a')
    or not public.birus_open_web_session(owner_b, key_b, web_b, 'sealed-b') then
    raise exception 'Failed to open fixture sessions';
  end if;
  lease_a := (public.birus_session_claim(web_a)->>'token')::uuid;
  if lease_a is null or public.birus_save_academics(owner_b, lease_a, attendance, krs)
    or not public.birus_save_academics(owner_a, lease_a, attendance, krs) then
    raise exception 'Academic data write failed or accepted another owner token';
  end if;

  saved := public.birus_session_snapshot(web_a)->'academics';
  if saved->'attendance'->'data' is distinct from attendance or saved->'krs'->'data' is distinct from krs
    or jsonb_typeof(public.birus_session_snapshot(web_b)->'academics') is distinct from 'null' then
    raise exception 'Academic data is missing or visible to another owner';
  end if;
  if not public.birus_save_academics(owner_a, lease_a, empty_attendance, 'null'::jsonb) then
    raise exception 'Partial academic update failed';
  end if;
  saved := public.birus_session_snapshot(web_a)->'academics';
  if saved->'attendance'->'data' is distinct from empty_attendance or saved->'attendance'->>'failed' is distinct from 'false'
    or saved->'krs'->'data' is distinct from krs or saved->'krs'->>'failed' is distinct from 'true'
    or saved->'krs'->>'checked_at' is null then
    raise exception 'Failed source erased previous snapshot or empty source was marked failed';
  end if;
  if not public.birus_save_academics(owner_a, lease_a, attendance, krs, grades)
    or public.birus_save_academics(owner_b, lease_a, attendance, krs, grades) then
    raise exception 'Grade write failed or accepted another owner token';
  end if;
  if public.birus_session_snapshot(web_a)->'academics'->'grades'->'data' is distinct from grades
    or public.birus_session_snapshot(web_b)->'academics'->'grades' is not null then
    raise exception 'Grades are missing or visible to another owner';
  end if;
  -- A worker that cannot read grades (or predates them) keeps the last grades and marks them failed.
  if not public.birus_save_academics(owner_a, lease_a, attendance, krs) then
    raise exception 'Four-argument academic save failed';
  end if;
  saved := public.birus_session_snapshot(web_a)->'academics'->'grades';
  if saved->'data' is distinct from grades or saved->>'failed' is distinct from 'true' then
    raise exception 'Failed grade read erased previous grades';
  end if;
  -- The compensation checklist belongs to the session owner and survives the worker's academic saves.
  if has_function_privilege('authenticated', 'public.birus_compensation_check(text,text,text,boolean)', 'EXECUTE') then
    raise exception 'Compensation checklist is exposed to browser roles';
  end if;
  if public.birus_compensation_check(repeat('0', 64), '2025/2026 Genap', 'Kelas UJI', true)
    or not public.birus_compensation_check(web_a, '2025/2026 Genap', 'Kelas UJI', true)
    or not public.birus_compensation_check(web_a, '2025/2026 Genap', 'Kelas UJI', true)
    or not public.birus_save_academics(owner_a, lease_a, attendance, krs, grades) then
    raise exception 'Compensation tick failed or accepted an unknown session';
  end if;
  if jsonb_array_length(public.birus_session_snapshot(web_a)->'compensation') <> 1
    or public.birus_session_snapshot(web_a)->'compensation'->0->>'title' is distinct from 'Kelas UJI'
    -- The paid semester is the owner's stored attendance term, which freezes the doubled kompen.
    or public.birus_session_snapshot(web_a)->'compensation'->0->>'paid_term' is distinct from '2026/2027 Ganjil'
    or jsonb_array_length(public.birus_session_snapshot(web_b)->'compensation') <> 0 then
    raise exception 'Compensation tick is missing, duplicated, or visible to another owner';
  end if;
  if not public.birus_compensation_check(web_a, '2025/2026 Genap', 'Kelas UJI', false)
    or jsonb_array_length(public.birus_session_snapshot(web_a)->'compensation') <> 0 then
    raise exception 'Compensation untick failed';
  end if;
  if not public.birus_session_disconnect(web_a) or public.birus_save_academics(owner_a, lease_a, attendance, krs, grades) then
    raise exception 'A revoked lease changed academic data';
  end if;
  reset role;
end $$;

select 'Academic data, grades, and the compensation checklist are owner-only and retain each source on partial scans' as result;
