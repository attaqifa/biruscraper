do $$
declare owner_a uuid := '00000000-0000-4000-a000-000000000001'; owner_b uuid := '00000000-0000-4000-a000-000000000002';
  key_a text := repeat('a',64); key_b text := repeat('b',64); key_c text := repeat('c',64);
  web_a text := repeat('1',64); web_b text := repeat('2',64); web_c text := repeat('3',64); new_owner uuid;
  a jsonb; b jsonb; original_version uuid; first_job text;
begin
  if has_table_privilege('authenticated', 'public.birus_assignments', 'SELECT')
    or has_schema_privilege('authenticated', 'birus_private', 'USAGE')
    or has_function_privilege('authenticated', 'public.birus_campus_owner(text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.birus_session_snapshot(text)', 'EXECUTE') then
    raise exception 'Browser roles can access server-owned account data';
  end if;

  set local role service_role;
  if public.birus_campus_owner(key_a) is distinct from owner_a or public.birus_campus_owner(key_b) is distinct from owner_b then
    raise exception 'Existing campus bindings lost their owners';
  end if;
  new_owner := public.birus_campus_owner(key_c);
  if new_owner is null or public.birus_campus_owner(key_c) is distinct from new_owner then
    raise exception 'Repeated campus sign-in changed the owner';
  end if;
  if not public.birus_open_web_session(owner_a, key_a, web_a, null)
    or not public.birus_open_web_session(owner_b, key_b, web_b, null)
    or not public.birus_open_web_session(new_owner, key_c, web_c, null)
    or public.birus_open_web_session(owner_b, key_a, repeat('4',64), null) then
    raise exception 'A session can be opened only for its verified campus owner';
  end if;
  a := public.birus_session_snapshot(web_a);
  b := public.birus_session_snapshot(web_b);
  if jsonb_array_length(a->'assignments') is distinct from 1 or jsonb_array_length(b->'assignments') is distinct from 1
    or a->'assignments'->0->>'submission' is distinct from 'submitted'
    or b->'assignments'->0->>'submission' is distinct from 'not_submitted'
    or public.birus_session_snapshot(repeat('9',64)) is not null
    or public.birus_session_member(web_a, key_b) is not null then raise exception 'Web session does not isolate the member'; end if;
  if (public.birus_session_refresh(web_c)->>'jobId') is not null then raise exception 'Login without opt-in queued a sync'; end if;
  original_version := (public.birus_session_member(web_c, key_c)->>'version')::uuid;
  if not public.birus_session_disconnect(web_c)
    or public.birus_session_link(web_c, key_c, new_owner, original_version, 'stale-fixture') then
    raise exception 'A concurrent disconnect did not fence an older link';
  end if;
  original_version := (public.birus_session_member(web_a, key_a)->>'version')::uuid;
  if public.birus_session_link(web_b, key_a, owner_a, original_version, 'cross-fixture') then raise exception 'Cross-account link accepted'; end if;
  if not public.birus_session_link(web_a, key_a, owner_a, original_version, 'sealed-fixture-a') then raise exception 'Valid link not accepted'; end if;
  first_job := public.birus_session_refresh(web_a)->>'jobId';
  if first_job is null or public.birus_session_refresh(web_a)->>'jobId' is distinct from first_job then
    raise exception 'A second refresh created a new job';
  end if;
  if not public.birus_session_disconnect(web_a) or public.birus_session_refresh(web_a)->>'jobId' is not null
    or public.birus_session_snapshot(web_b)->'account'->>'connection' is distinct from 'connected' then
    raise exception 'Disconnect is not isolated to A';
  end if;
  if public.birus_session_snapshot(web_a)->'assignments'->0->>'submission' is distinct from 'submitted' then
    raise exception 'Disconnect discarded A''s last task data';
  end if;
  perform public.birus_end_web_session(web_a);
  if public.birus_session_snapshot(web_a) is not null or public.birus_session_snapshot(web_b) is null then
    raise exception 'Logout affected the wrong session';
  end if;

  for attempt in 1..5 loop
    if not public.birus_allow_campus_attempt(key_c) then raise exception 'Account rate limit applied early'; end if;
  end loop;
  if public.birus_allow_campus_attempt(key_c) then raise exception 'Account rate limit does not stop repeated login attempts'; end if;
  for attempt in 1..15 loop
    if not public.birus_allow_campus_attempt(lpad(to_hex(attempt),64,'0')) then raise exception 'Global rate limit applied early'; end if;
  end loop;
  if public.birus_allow_campus_attempt(key_b) then raise exception 'Global rate limit does not stop repeated login attempts'; end if;

  reset role;
  if exists (select 1 from auth.users where id = new_owner)
    or exists (select 1 from birus_private.credentials where user_id in (owner_a,new_owner) and sealed is not null)
    or exists (select 1 from birus_private.jobs where user_id in (owner_a,new_owner)) then
    raise exception 'Campus sign-in requires an Auth identity or did not clear credentials on disconnect';
  end if;
  update birus_private.web_sessions set expires_at = now() - interval '1 second' where session_hash = web_b;
  set local role service_role;
  if public.birus_session_snapshot(web_b) is not null or public.birus_session_refresh(web_b) is not null
    or public.birus_session_disconnect(web_b) then raise exception 'Expired web session was accepted'; end if;
  reset role;
end $$;

select 'Campus login upgrade, owner isolation, consent, queue, expiry and logout passed' as result;
