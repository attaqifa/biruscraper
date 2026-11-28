insert into auth.users values ('00000000-0000-4000-a000-000000000001'), ('00000000-0000-4000-a000-000000000002'),
  ('00000000-0000-4000-a000-000000000003');
insert into public.birus_accounts (user_id) select id from auth.users where id <> '00000000-0000-4000-a000-000000000003';

do $$
declare member_a uuid := '00000000-0000-4000-a000-000000000001'; member_b uuid := '00000000-0000-4000-a000-000000000002';
  version_a uuid; version_b uuid; claim_a jsonb; claim_b jsonb; retry_a jsonb; token_a uuid; token_b uuid; retry_token uuid;
  course jsonb := '{"key":"moodle:10","name":"Kelas contoh","state":"complete","listed":["42"],"assignments":[{"id":"42","title":"Tugas contoh","submission":"submitted","status_text":"Submitted for grading","checked_at":"2026-11-28T10:00:00Z"}]}'::jsonb;
  course_b jsonb; empty_course jsonb; job_a uuid;
begin
  if has_schema_privilege('authenticated', 'birus_private', 'USAGE') or has_schema_privilege('service_role', 'birus_private', 'USAGE')
    or has_table_privilege('anon', 'public.birus_assignments', 'SELECT')
    or has_table_privilege('authenticated', 'public.birus_assignments', 'UPDATE')
    or has_function_privilege('authenticated', 'public.birus_disconnect(uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.birus_request_sync(uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.birus_link(uuid,uuid,text,text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.birus_claim()', 'EXECUTE') then
    raise exception 'Member roles have unexpected privileges';
  end if;
  select version into version_a from public.birus_accounts where user_id = member_a;
  select version into version_b from public.birus_accounts where user_id = member_b;
  set local role service_role;
  if not public.birus_link(member_a, version_a, repeat('a', 64), 'synthetic-sealed-a') then raise exception 'Cannot link A'; end if;
  if public.birus_link(member_b, version_b, repeat('a', 64), 'duplicate') then raise exception 'Duplicate campus identity accepted'; end if;
  if not public.birus_link(member_b, version_b, repeat('b', 64), 'synthetic-sealed-b') then raise exception 'Cannot link B'; end if;
  if public.birus_link(member_a, version_a, repeat('a', 64), 'stale') then raise exception 'Stale link accepted'; end if;
  job_a := public.birus_request_sync(member_a);
  if job_a is null or job_a is distinct from public.birus_request_sync(member_a) then raise exception 'Requests did not coalesce'; end if;
  claim_a := public.birus_claim();
  claim_b := public.birus_claim();
  if (claim_a->>'user_id')::uuid is distinct from member_a or (claim_b->>'user_id')::uuid is distinct from member_b
    or public.birus_claim() is not null then raise exception 'Claims overlap or misroute'; end if;
  token_a := (claim_a->>'token')::uuid;
  token_b := (claim_b->>'token')::uuid;
  if public.birus_save_course(member_b, token_a, course) then raise exception 'Cross-account token accepted'; end if;
  if not public.birus_save_course(member_a, token_a, course) then raise exception 'Checkpoint A failed'; end if;
  course_b := jsonb_set(jsonb_set(course, '{assignments,0,submission}', '"not_submitted"'), '{assignments,0,status_text}', '"No attempt"');
  if not public.birus_save_course(member_b, token_b, course_b) then raise exception 'Checkpoint B failed'; end if;
  if not public.birus_finish(member_b, token_b, 'complete') then raise exception 'Finish B failed'; end if;

  reset role;
  update birus_private.jobs set lease_until = now() - interval '1 second' where user_id = member_a;
  set local role service_role;
  retry_a := public.birus_claim();
  retry_token := (retry_a->>'token')::uuid;
  if retry_token is null or retry_token = token_a or not ((retry_a->'completed_courses') ? 'moodle:10') then
    raise exception 'Expired job did not recover from checkpoint';
  end if;
  if public.birus_save_course(member_a, token_a, course) or public.birus_finish(member_a, token_a, 'complete') then
    raise exception 'Expired lease was allowed to write';
  end if;
  empty_course := jsonb_set(jsonb_set(course, '{assignments}', '[]'), '{listed}', '[]');
  if not public.birus_save_course(member_a, retry_token, jsonb_set(empty_course, '{state}', '"partial"')) then
    raise exception 'Partial checkpoint failed';
  end if;
  if not public.birus_disconnect(member_a) or public.birus_lease_active(member_a, retry_token)
    or public.birus_finish(member_a, retry_token, 'complete') or public.birus_request_sync(member_a) is not null then
    raise exception 'Disconnected account is still runnable';
  end if;
  reset role;
  if (select sealed from birus_private.credentials where user_id = member_a) is not null then raise exception 'Credential remains after disconnect'; end if;
  if exists (select 1 from public.birus_assignments where user_id = member_a and archived_at is not null) then
    raise exception 'Incomplete class archived an assignment';
  end if;
end $$;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-4000-a000-000000000001';
do $$
declare snapshot jsonb := public.birus_snapshot();
begin
  if (select count(*) from public.birus_assignments) <> 1
    or (select count(*) from public.birus_courses) <> 1
    or (select count(*) from public.birus_accounts) <> 1
    or snapshot->'account'->>'connection' is distinct from 'disconnected'
    or snapshot->'assignments'->0->>'submission' is distinct from 'submitted'
    or snapshot->'account' ? 'version' or snapshot::text like '%synthetic-sealed%' then
    raise exception 'Member A snapshot is incomplete or leaks data';
  end if;
end $$;

set request.jwt.claim.sub = '00000000-0000-4000-a000-000000000002';
do $$
declare snapshot jsonb := public.birus_snapshot();
begin
  if (select count(*) from public.birus_assignments) <> 1
    or snapshot->'assignments'->0->>'submission' is distinct from 'not_submitted'
    or snapshot->'account'->>'connection' is distinct from 'connected'
    or snapshot->'account'->>'sync' is distinct from 'complete'
    or snapshot->'account'->>'last_complete_at' is null then raise exception 'Member B was altered by A'; end if;
end $$;

set request.jwt.claim.sub = '00000000-0000-4000-a000-000000000003';
do $$ begin
  if public.birus_snapshot() is not null or exists (select 1 from public.birus_assignments) then
    raise exception 'Non-member can see data';
  end if;
end $$;
reset role;

select 'M3 SQL isolation, queue, recovery, and disconnect passed' as result;
