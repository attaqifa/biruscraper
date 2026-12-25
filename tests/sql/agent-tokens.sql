begin;

do $$
declare
  key_a text := repeat('a', 64); key_b text := repeat('b', 64);
  web_a text := repeat('1', 64); web_b text := repeat('2', 64);
  agent_a text := repeat('c', 64); agent_b text := repeat('d', 64); agent_a2 text := repeat('e', 64);
  owner_a uuid; owner_b uuid;
begin
  if has_function_privilege('anon', 'public.birus_agent_snapshot(text)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.birus_agent_assignment_access(text,text)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.birus_issue_agent_token(text,text,text)', 'EXECUTE') then
    raise exception 'Browser roles can execute agent RPCs';
  end if;

  owner_a := public.birus_campus_owner(key_a);
  owner_b := public.birus_campus_owner(key_b);
  perform public.birus_open_web_session(owner_a, key_a, web_a, 'sealed-a');
  perform public.birus_open_web_session(owner_b, key_b, web_b, 'sealed-b');
  insert into public.birus_courses (user_id, course_key, name, state, checked_at)
  values (owner_a, 'moodle:10', 'Kelas A', 'complete', now()), (owner_b, 'moodle:20', 'Kelas B', 'complete', now());
  insert into public.birus_assignments (user_id, id, course_key, title, submission, status_text, checked_at, archived_at)
  values (owner_a, '100', 'moodle:10', 'Tugas A', 'not_submitted', 'No attempt', now(), null),
    (owner_a, '101', 'moodle:10', 'Tugas lama', 'not_submitted', 'No attempt', now(), now()),
    (owner_b, '200', 'moodle:20', 'Tugas B', 'not_submitted', 'No attempt', now(), null);

  set local role service_role;
  if public.birus_issue_agent_token(repeat('9', 64), agent_a) is not null then
    raise exception 'An unknown web session issued an agent token';
  end if;
  perform public.birus_issue_agent_token(web_a, agent_a);
  perform public.birus_issue_agent_token(web_b, agent_b);

  if jsonb_array_length(public.birus_agent_snapshot(agent_a)->'assignments') <> 1
    or public.birus_agent_snapshot(agent_a)->'assignments'->0->>'id' is distinct from '100'
    or public.birus_agent_snapshot(agent_b)->'assignments'->0->>'id' is distinct from '200'
    or public.birus_agent_snapshot(agent_a)::text like '%sealed%' then
    raise exception 'Agent snapshot did not respect ownership, archiving, or secrecy';
  end if;
  if public.birus_agent_assignment_access(agent_a, '100')->>'sealed' is distinct from 'sealed-a'
    or public.birus_agent_assignment_access(agent_b, '100')->>'courseId' is not null
    or public.birus_agent_assignment_access(agent_b, '100')->>'sealed' is not null
    or public.birus_agent_assignment_access(agent_a, '101')->>'sealed' is not null then
    raise exception 'Agent assignment access crossed members or exposed archived tasks';
  end if;
  if public.birus_agent_token_status(web_a)->'token' = 'null'::jsonb then
    raise exception 'Token status missing';
  end if;

  -- Logging out of the dashboard keeps the agent token; replacing it invalidates the old one.
  perform public.birus_end_web_session(web_a);
  if public.birus_agent_snapshot(agent_a) is null then raise exception 'Logout revoked the agent token'; end if;
  perform public.birus_open_web_session(owner_a, key_a, web_a, 'sealed-a');
  perform public.birus_issue_agent_token(web_a, agent_a2);
  if public.birus_agent_snapshot(agent_a) is not null or public.birus_agent_snapshot(agent_a2) is null then
    raise exception 'Replacing a token did not invalidate the previous one';
  end if;

  perform public.birus_session_disconnect(web_a);
  if public.birus_agent_assignment_access(agent_a2, '100')->>'sealed' is not null then
    raise exception 'A disconnected account still exposes a credential to the agent';
  end if;

  if not public.birus_revoke_agent_token(web_a) then raise exception 'Revoking a token failed'; end if;
  if public.birus_agent_snapshot(agent_a2) is not null
    or public.birus_agent_snapshot(agent_b) is null then
    raise exception 'Revoking one token failed or affected another member';
  end if;

  reset role;
  update birus_private.agent_tokens set expires_at = now() - interval '1 second' where user_id = owner_b;
  set local role service_role;
  if public.birus_agent_snapshot(agent_b) is not null or public.birus_agent_token_status(web_b)->'token' <> 'null'::jsonb then
    raise exception 'An expired agent token is still accepted';
  end if;
end;
$$;

rollback;
