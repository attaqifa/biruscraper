-- Run after tests/sql/auth-fixture.sql and all migrations.
do $$
declare
  key_a text := repeat('7', 64); key_b text := repeat('8', 64);
  web_a text := repeat('a', 64); web_b text := repeat('b', 64);
  owner_a uuid; owner_b uuid; lease_a uuid;
  first_week jsonb := '{"term":"2026/2027 Ganjil","class_name":"UJI-A","meetings":[{"starts_at":"08:00","room":"Lab A"}]}';
  revised_week jsonb := '{"term":"2026/2027 Ganjil","class_name":"UJI-A","meetings":[{"starts_at":"09:00","room":"Lab B"}]}';
  saved jsonb;
begin
  if has_schema_privilege('authenticated', 'birus_private', 'USAGE')
    or has_function_privilege('authenticated', 'public.birus_save_schedule(uuid,uuid,jsonb)', 'EXECUTE')
    or has_function_privilege('anon', 'public.birus_save_schedule(uuid,uuid,jsonb)', 'EXECUTE') then
    raise exception 'Schedule storage is exposed to browser roles';
  end if;

  set local role service_role;
  owner_a := public.birus_campus_owner(key_a);
  owner_b := public.birus_campus_owner(key_b);
  if not public.birus_open_web_session(owner_a, key_a, web_a, 'sealed-test-a')
    or not public.birus_open_web_session(owner_b, key_b, web_b, 'sealed-test-b') then
    raise exception 'Failed to open fixture sessions';
  end if;
  lease_a := (public.birus_session_claim(web_a)->>'token')::uuid;
  if lease_a is null or public.birus_save_schedule(owner_b, lease_a, first_week)
    or not public.birus_save_schedule(owner_a, lease_a, first_week) then
    raise exception 'Schedule is not restricted to the worker lease';
  end if;

  if (public.birus_session_snapshot(web_a)->'schedule'->'week') is distinct from first_week
    or jsonb_typeof(public.birus_session_snapshot(web_b)->'schedule') is distinct from 'null'
    or public.birus_session_snapshot(repeat('9', 64)) is not null then
    raise exception 'Schedule is not restricted to its owner';
  end if;

  if not public.birus_save_schedule(owner_a, lease_a, revised_week)
    or not public.birus_save_schedule(owner_a, lease_a, revised_week)
    or not public.birus_save_schedule(owner_a, lease_a, null) then
    raise exception 'Failed to apply a revision or record a failed read';
  end if;
  saved := public.birus_session_snapshot(web_a)->'schedule';
  if saved->'week' is distinct from revised_week or saved->>'failed' is distinct from 'true'
    or saved->>'checked_at' is null then
    raise exception 'Revision did not replace the week or survive a failed read';
  end if;
  if not public.birus_session_disconnect(web_a) or public.birus_save_schedule(owner_a, lease_a, first_week) then
    raise exception 'A revoked lease changed the schedule';
  end if;
  reset role;
end $$;

select 'Weekly schedule is owner-only, replaces revisions, and preserves the last successful read' as result;
