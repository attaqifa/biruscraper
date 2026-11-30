-- Run after tests/sql/auth-fixture.sql and all migrations.
do $$
declare
  key_a text := repeat('3', 64);
  key_b text := repeat('4', 64);
  web_a text := repeat('c', 64);
  web_b text := repeat('d', 64);
  owner_a uuid; owner_b uuid; lease_a uuid;
  course jsonb := '{"key":"moodle:1","name":"Kelas UJI","state":"complete","listed":[],"assignments":[]}';
  quizzes jsonb := '{"quizzes":{"complete":true,"items":[{"id":"11","title":"Kuis UJI","availability":"closed",
    "attempt":"submitted","closes_at":"2026-11-28T08:00:00Z","checked_at":"2026-11-28T10:00:00Z"}]}}';
  saved jsonb;
begin
  if has_schema_privilege('authenticated', 'birus_private', 'USAGE')
    or has_function_privilege('authenticated', 'public.birus_save_course(uuid,uuid,jsonb)', 'EXECUTE') then
    raise exception 'Quiz storage is exposed to browser roles';
  end if;

  set local role service_role;
  owner_a := public.birus_campus_owner(key_a);
  owner_b := public.birus_campus_owner(key_b);
  if not public.birus_open_web_session(owner_a, key_a, web_a, 'sealed-a')
    or not public.birus_open_web_session(owner_b, key_b, web_b, 'sealed-b') then
    raise exception 'Failed to open fixture sessions';
  end if;
  lease_a := (public.birus_session_claim(web_a)->>'token')::uuid;
  if lease_a is null or public.birus_save_course(owner_b, lease_a, course || quizzes)
    or not public.birus_save_course(owner_a, lease_a, course || quizzes)
    or not public.birus_save_course(owner_a, lease_a, course || quizzes) then
    raise exception 'Quiz writes failed or were accepted outside the worker lease';
  end if;

  saved := public.birus_session_snapshot(web_a)->'quizzes';
  if jsonb_array_length(saved) <> 1 or saved->0->>'attempt' is distinct from 'submitted'
    or public.birus_session_snapshot(web_b)->'quizzes' is distinct from '[]'::jsonb then
    raise exception 'Quiz data is duplicated, missing or visible to another owner';
  end if;
  if not public.birus_save_course(owner_a, lease_a, course || '{"quizzes":{"complete":false,"items":[]}}')
    or not public.birus_save_course(owner_a, lease_a, course) then
    raise exception 'Partial or legacy course save failed';
  end if;
  if public.birus_session_snapshot(web_a)->'quizzes' is distinct from saved
    or public.birus_session_snapshot(web_a)->'courses'->0->>'quiz_scan_complete' is distinct from 'false' then
    raise exception 'Partial or legacy scans overwrote previously saved quizzes';
  end if;
  if not public.birus_save_course(owner_a, lease_a, course || '{"quizzes":{"complete":true,"items":[]}}') then
    raise exception 'Complete course save failed';
  end if;
  if public.birus_session_snapshot(web_a)->'quizzes' is distinct from '[]'::jsonb then
    raise exception 'Quizzes removed from a completely read course remained in the snapshot';
  end if;
  if not public.birus_session_disconnect(web_a) or public.birus_save_course(owner_a, lease_a, course || quizzes) then
    raise exception 'A revoked lease changed quiz data';
  end if;
  reset role;
end $$;

select 'Quiz storage is owner-only and retains data on partial scans' as result;
