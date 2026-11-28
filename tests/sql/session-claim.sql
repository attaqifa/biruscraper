-- Run on an empty PostgreSQL after tests/sql/auth-fixture.sql and all migrations.
do $$
declare key_a text := repeat('d',64); key_b text := repeat('e',64);
  web_a text := repeat('5',64); web_b text := repeat('6',64); owner_a uuid; owner_b uuid; claimed jsonb;
begin
  if has_function_privilege('authenticated', 'public.birus_session_claim(text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.birus_session_claim(text)', 'EXECUTE')
    or has_function_privilege('service_role', 'birus_private.claim_job(uuid)', 'EXECUTE') then
    raise exception 'Claim functions are exposed beyond the server role';
  end if;

  set local role service_role;
  owner_a := public.birus_campus_owner(key_a);
  owner_b := public.birus_campus_owner(key_b);
  if not public.birus_open_web_session(owner_b, key_b, web_b, 'sealed-fixture-b')
    or not public.birus_open_web_session(owner_a, key_a, web_a, 'sealed-fixture-a') then
    raise exception 'Consenting sign-in did not connect both members';
  end if;
  reset role;
  update birus_private.jobs set run_after = now() - interval '1 minute' where user_id = owner_b;
  set local role service_role;

  if public.birus_session_claim(repeat('9',64)) is not null then raise exception 'Unknown session claimed a job'; end if;
  -- B's job is older, so a general claim would take B first; A's session must still receive only A.
  claimed := public.birus_session_claim(web_a);
  if (claimed->>'user_id')::uuid is distinct from owner_a or claimed->>'sealed' is distinct from 'sealed-fixture-a' then
    raise exception 'Session claim returned another member''s job';
  end if;
  if public.birus_session_claim(web_a) is not null then raise exception 'An active job was claimed twice'; end if;
  claimed := public.birus_claim();
  if (claimed->>'user_id')::uuid is distinct from owner_b or public.birus_claim() is not null then
    raise exception 'General claim no longer takes the remaining due job';
  end if;

  perform public.birus_end_web_session(web_b);
  if public.birus_session_claim(web_b) is not null then raise exception 'Logged-out session claimed a job'; end if;
  reset role;
end $$;

select 'Session claims stay with their owner and the general queue still works' as result;
