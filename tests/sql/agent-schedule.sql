begin;

do $$
declare
  key_a text := repeat('a', 64); key_b text := repeat('b', 64);
  web_a text := repeat('1', 64); web_b text := repeat('2', 64);
  agent_a text := repeat('c', 64); agent_b text := repeat('d', 64);
  owner_a uuid; owner_b uuid;
begin
  if has_function_privilege('anon', 'public.birus_agent_schedule(text)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.birus_agent_schedule(text)', 'EXECUTE') then
    raise exception 'Browser roles can read the agent schedule';
  end if;

  owner_a := public.birus_campus_owner(key_a);
  owner_b := public.birus_campus_owner(key_b);
  perform public.birus_open_web_session(owner_a, key_a, web_a, 'sealed-a');
  perform public.birus_open_web_session(owner_b, key_b, web_b, 'sealed-b');
  insert into birus_private.weekly_schedules (user_id, week, checked_at, failed)
  values (owner_a, '{"term":"A","meetings":[]}', now(), false), (owner_b, '{"term":"B","meetings":[]}', now(), false);

  set local role service_role;
  perform public.birus_issue_agent_token(web_a, agent_a);
  perform public.birus_issue_agent_token(web_b, agent_b);

  if public.birus_agent_schedule(agent_a)->'schedule'->'week'->>'term' is distinct from 'A'
    or public.birus_agent_schedule(agent_b)->'schedule'->'week'->>'term' is distinct from 'B'
    or public.birus_agent_schedule(agent_a)::text like '%sealed%'
    or public.birus_agent_schedule(repeat('9', 64)) is not null then
    raise exception 'Agent schedule did not respect ownership or secrecy';
  end if;

  -- A key issued before course materials existed still reads the schedule.
  reset role;
  update birus_private.agent_tokens set materials_enabled = false where user_id = owner_a;
  set local role service_role;
  if public.birus_agent_schedule(agent_a)->'schedule'->'week'->>'term' is distinct from 'A' then
    raise exception 'An old agent token cannot read the schedule';
  end if;

  reset role;
  update birus_private.agent_tokens set expires_at = now() - interval '1 second' where user_id = owner_b;
  set local role service_role;
  if public.birus_agent_schedule(agent_b) is not null then
    raise exception 'An expired agent token can read the schedule';
  end if;
end;
$$;

rollback;
